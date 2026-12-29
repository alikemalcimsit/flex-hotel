import { APPROVAL_EXPORT_KINDS, EXPORT_APPROVAL_HOURS, PERSONAL_EXPORT_KINDS } from '@hotelos/hotel-contracts';
import { runWithContext } from '@hotelos/core';
import { prisma } from '../../db.js';
import { AppError, ConflictError, NotFoundError } from '../../lib/errors.js';
import { eventBus } from '../../lib/events.js';
import { PERMISSIONS, assertRequestPermission } from '../../lib/permissions.js';
import { requireRecentAuth } from '../../lib/sessions.js';
import { findActiveStaffByEmail } from '../../lib/staff.js';
import { writeWithEvents } from '../../lib/write.js';
import { requestApproval } from '../approvals/service.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { EXPORT_ROUTES } from './export-routes.js';

/**
 * Kişisel veri dosyası indirme kapısı (modül 71).
 *
 * - Kişisel veri taşıyan her dosyada (`PERSONAL_EXPORT_KINDS`) şifre son 10 dakikada doğrulanmış olmalı.
 * - Otel kuralı açtıysa (`exportApproval`) toplu dosyalar (`APPROVAL_EXPORT_KINDS`) ikinci bir yetkilinin onayını bekler: onay
 *   türü `DATA_EXPORT`, isteyen kendi isteğini onaylayamaz. Onay yalnız isteyen kişiye, yalnız o kayda, 24 saatliğine geçer.
 */

const APPROVAL_TYPE = 'DATA_EXPORT';
const ENTITY_TYPE = 'DataExport';
const HOUR_MS = 60 * 60 * 1000;

/** @type {Record<string, { param: string, permission: string, contents: string, link: (id: string) => string, label: (hotelId: string, id: string) => Promise<string | null> }>} */
const RESOURCES = {
  PAYROLL: {
    param: 'runId',
    permission: PERMISSIONS.PAYROLL_VIEW,
    contents: 'Personelin adı, kimlik ve banka bilgisi, maaşı',
    link: (id) => `/bordro/${id}`,
    label: async (hotelId, id) => {
      const run = await prisma.payrollRun.findFirst({ where: { id, hotelId }, select: { number: true } });
      return run && `Bordro ${run.number}`;
    },
  },
  ACCOUNTING: {
    param: 'id',
    permission: PERMISSIONS.LEDGER_VIEW,
    contents: 'Cari hesapların adı, vergi / kimlik numarası, hareketleri',
    link: () => '/genel-muhasebe/dis-aktarim',
    label: async (hotelId, id) => {
      const batch = await prisma.accountingExportBatch.findFirst({ where: { id, hotelId }, select: { number: true } });
      return batch && `Muhasebe aktarımı ${batch.number}`;
    },
  },
  AGENCY_BONUS: {
    param: 'bonusId',
    permission: PERMISSIONS.AGENCY_BONUS_VIEW,
    contents: 'Misafir adları, konaklama tarihleri ve tutarları',
    link: (id) => `/acente-primleri/hak-edis/${id}`,
    label: async (hotelId, id) => {
      const bonus = await prisma.agencyBonus.findFirst({ where: { id, hotelId }, select: { agency: { select: { name: true } } } });
      return bonus && `Acente primi dökümü: ${bonus.agency.name}`;
    },
  },
};

const entityIdOf = (kind, resourceId) => `${kind}:${resourceId}`;

async function labelOf(hotelId, kind, resourceId) {
  const label = await RESOURCES[kind].label(hotelId, resourceId);
  if (!label) throw new NotFoundError();
  return label;
}

async function approvalRequired(hotelId) {
  const policy = await prisma.hotelSecurityPolicy.findUnique({ where: { hotelId }, select: { exportApproval: true } });
  return policy?.exportApproval ?? false;
}

/** Kişinin bu dosya için bekleyen ya da süresi geçmemiş onaylı isteği. @param {any} client */
function openApproval(client, hotelId, email, kind, resourceId, now = new Date()) {
  return client.approval.findFirst({
    where: {
      hotelId,
      type: APPROVAL_TYPE,
      entityType: ENTITY_TYPE,
      entityId: entityIdOf(kind, resourceId),
      requestedBy: email,
      OR: [
        { status: 'GRANTED', decidedAt: { gt: new Date(now.getTime() - EXPORT_APPROVAL_HOURS * HOUR_MS) } },
        // Süresi dolmuş ama taramanın henüz kapatmadığı istek "bekliyor" sayılmaz.
        { status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      ],
    },
    // Aynı dosya için eski bir bekleyen istek yeni onayın önüne geçmesin.
    orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
    select: { id: true, status: true, createdAt: true },
  });
}

/** İkinci kişinin onayı yok. Ekran `details` ile onay isteme penceresini açar. */
export class ExportApprovalRequiredError extends AppError {
  /** @param {{ kind: string, resourceId: string, label: string, requestedAt: string | null }} details */
  constructor(details) {
    super(details.requestedAt ? 'Bu dosya ikinci bir yetkilinin onayını bekliyor' : 'Bu dosyayı indirmek için ikinci bir yetkilinin onayı gerekiyor', {
      statusCode: 403,
      code: 'EXPORT_APPROVAL_REQUIRED',
      details,
    });
  }
}

/** Dosya ucunun kapısı: izin guard'ından ve şema doğrulamasından sonra çalışır. @param {import('fastify').FastifyRequest} request */
async function exportGate(request) {
  const kind = EXPORT_ROUTES.get(request.routeOptions?.url ?? '');
  if (!kind || !PERSONAL_EXPORT_KINDS.includes(kind)) return;
  await requireRecentAuth(request);
  const { hotelId, email } = /** @type {any} */ (request.auth);
  if (!APPROVAL_EXPORT_KINDS.includes(kind) || !(await approvalRequired(hotelId))) return;

  const resourceId = /** @type {any} */ (request.params)[RESOURCES[kind].param];
  const approval = await openApproval(prisma, hotelId, email, kind, resourceId);
  if (approval?.status === 'GRANTED') return;
  throw new ExportApprovalRequiredError({ kind, resourceId, label: await labelOf(hotelId, kind, resourceId), requestedAt: approval?.createdAt.toISOString() ?? null });
}

/** `buildApp` içinde bir kez, hiçbir rotadan önce. @param {import('fastify').FastifyInstance} app */
export function registerExportGate(app) {
  app.addHook('preHandler', exportGate);
}

/**
 * Onay ister; aynı dosya için açık istek varsa onu döner.
 * @param {import('fastify').FastifyRequest} request
 * @param {{ kind: string, resourceId: string, reason: string }} input
 */
export async function requestExportApproval(request, { kind, resourceId, reason }) {
  const { hotelId, email } = /** @type {any} */ (request.auth);
  const { permission, contents } = RESOURCES[kind];
  assertRequestPermission(request, permission);
  if (!(await approvalRequired(hotelId))) throw new ConflictError('Bu otelde dosya indirmek için onay gerekmiyor; dosyayı yeniden indirin', 'EXPORT_APPROVAL_OFF');
  const label = await labelOf(hotelId, kind, resourceId);

  return writeWithEvents(async (tx, stage) => {
    // Çift tıklama ya da iki sekme: aynı kişi, aynı dosya için tek istek.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`data-export:${hotelId}:${email}:${entityIdOf(kind, resourceId)}`}, 0))`;
    const open = await openApproval(tx, hotelId, email, kind, resourceId);
    if (open) return { approvalId: open.id, status: open.status, requestedAt: open.createdAt.toISOString() };
    const { approvalId, status } = await requestApproval(tx, stage, {
      hotelId,
      type: APPROVAL_TYPE,
      summary: `Dosya indirme: ${label}`,
      reason,
      data: { Dosya: label, İçerik: contents, Geçerlilik: `Onaydan sonra ${EXPORT_APPROVAL_HOURS} saat, yalnız isteyen kişi` },
      requestedBy: email,
      entityType: ENTITY_TYPE,
      entityId: entityIdOf(kind, resourceId),
    });
    return { approvalId, status, requestedAt: new Date().toISOString() };
  });
}

/* ─────────────── Karar ─────────────── */

const OUTCOMES = Object.freeze({
  'approval.granted': { title: 'Dosya indirme onaylandı', severity: 'INFO' },
  'approval.denied': { title: 'Dosya indirme reddedildi', severity: 'WARNING' },
  'approval.expired': { title: 'Dosya indirme onayının süresi doldu', severity: 'WARNING' },
});

/** Kararı isteyenin ziline yazar. @param {{ hotelId: string, approvalId: string, type: string }} payload @param {{ name: string }} envelope */
export async function applyExportDecision(payload, envelope) {
  if (payload?.type !== APPROVAL_TYPE) return { handled: false };
  const { hotelId, approvalId } = payload;
  const approval = await prisma.approval.findFirst({
    where: { id: approvalId, hotelId, type: APPROVAL_TYPE },
    select: { summary: true, requestedBy: true, decidedBy: true, note: true, entityId: true },
  });
  const requester = approval && (await findActiveStaffByEmail(prisma, hotelId, approval.requestedBy.toLowerCase()));
  if (!requester) return { handled: true };
  const [kind, resourceId] = approval.entityId.split(':');
  const outcome = OUTCOMES[envelope.name];
  const bodies = {
    'approval.granted': `${approval.decidedBy} onayladı. ${EXPORT_APPROVAL_HOURS} saat içinde indirebilirsiniz.`,
    'approval.denied': approval.note ? `${approval.decidedBy}: ${approval.note}` : `${approval.decidedBy} reddetti.`,
    'approval.expired': 'Zamanında karar verilmedi; gerekiyorsa yeniden isteyin.',
  };
  await writeWithEvents((tx, stage) =>
    raiseStaffAlert(tx, stage, {
      hotelId,
      kind: 'APPROVAL_DECIDED',
      severity: outcome.severity,
      title: `${outcome.title}: ${approval.summary.replace(/^Dosya indirme: /, '')}`,
      body: bodies[envelope.name],
      link: RESOURCES[kind].link(resourceId),
      userId: requester.id,
      entityType: 'Approval',
      entityId: approvalId,
      dedupeKey: `data-export-decided:${approvalId}`,
    }),
  );
  return { handled: true };
}

/** @type {Array<() => void>} */
let unsubscribers = [];

/** İdempotent: `buildApp()` birden fazla kez çağrılabilir. */
export function registerExportApprovalSubscribers() {
  for (const unsubscribe of unsubscribers) unsubscribe();
  unsubscribers = [
    eventBus.subscribeMany(Object.keys(OUTCOMES), 'security:export-approval', (payload, envelope) =>
      runWithContext({ correlationId: envelope.correlationId, causationId: envelope.id, actor: payload.decidedBy ?? 'system' }, () => applyExportDecision(payload, envelope)),
    ),
  ];
}

import { currentActor } from '@hotelos/core';
import { ACCOUNTING_EXPORT_READINESS, ACCOUNTING_EXPORT_TARGETS, ACCOUNTING_EXPORT_TARGET_LABELS } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { StaleWriteError, ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { iso } from '../ledger/shared.js';

/**
 * Dış muhasebe aktarımının ayarı ve eşlemesi (modül 96).
 */

const DEFAULTS = Object.freeze({ target: 'GENERIC_CSV', autoAfterNightAudit: false });

/** @param {any} client @param {string} hotelId */
export async function loadExportSettings(client, hotelId) {
  const row = await client.accountingExportSettings.findUnique({ where: { hotelId } });
  return row ? { target: row.target, autoAfterNightAudit: row.autoAfterNightAudit, updatedAt: iso(row.updatedAt) } : { ...DEFAULTS, updatedAt: null };
}

/** @param {string} hotelId */
export async function getExportSettings(hotelId) {
  return {
    settings: await loadExportSettings(prisma, hotelId),
    targets: ACCOUNTING_EXPORT_TARGETS.map((code) => ({ code, label: ACCOUNTING_EXPORT_TARGET_LABELS[code], readiness: ACCOUNTING_EXPORT_READINESS[code] })),
  };
}

/** @param {string} hotelId @param {{ target: string, autoAfterNightAudit: boolean, expectedUpdatedAt?: Date | null }} input */
export async function saveExportSettings(hotelId, input) {
  if (ACCOUNTING_EXPORT_READINESS[input.target] === 'DOCS_PENDING') {
    throw new ValidationError(
      `${ACCOUNTING_EXPORT_TARGET_LABELS[input.target]} aktarım biçimi doküman bekliyor; şimdilik "Genel tablo (CSV)"yu seçip programın Excel aktarımıyla yükleyin`,
      { field: 'target' },
    );
  }
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const before = await tx.accountingExportSettings.findUnique({ where: { hotelId } });
    if (before && input.expectedUpdatedAt && before.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new StaleWriteError();
    const data = { target: input.target, autoAfterNightAudit: input.autoAfterNightAudit, updatedBy: actor };
    await tx.accountingExportSettings.upsert({ where: { hotelId }, create: { hotelId, ...data }, update: data });
    await recordAudit(tx, {
      hotelId,
      entity: 'AccountingExportSettings',
      entityId: hotelId,
      action: before ? 'UPDATE' : 'CREATE',
      before: before ? { target: before.target, autoAfterNightAudit: before.autoAfterNightAudit } : null,
      after: { target: data.target, autoAfterNightAudit: data.autoAfterNightAudit },
    });
    await stage('accounting.export.changed', { hotelId, batchId: null, change: 'SETTINGS' });
  });
  return getExportSettings(hotelId);
}

/**
 * Eşleme ekranı: fişlerde kullanılan (ya da eşlemesi olan) hesaplar ve cariler, hedef kodlarıyla.
 * @param {string} hotelId
 */
export async function getExportMappings(hotelId) {
  const [accounts, ledgers, mappings] = await Promise.all([
    prisma.glAccount.findMany({
      where: { hotelId, OR: [{ lines: { some: {} } }, { isPostable: true, isActive: true }] },
      select: { id: true, code: true, name: true, isPostable: true, _count: { select: { lines: true } } },
      orderBy: { code: 'asc' },
    }),
    prisma.ledgerAccount.findMany({
      where: { hotelId, journalLines: { some: {} } },
      select: { id: true, code: true, name: true, type: true, taxNumber: true },
      orderBy: { code: 'asc' },
    }),
    prisma.accountingExportMapping.findMany({ where: { hotelId }, select: { kind: true, sourceId: true, targetCode: true } }),
  ]);
  const target = new Map(mappings.map((row) => [`${row.kind}:${row.sourceId}`, row.targetCode]));
  return {
    accounts: accounts
      .filter((row) => row.isPostable)
      .map((row) => ({ id: row.id, code: row.code, name: row.name, used: row._count.lines > 0, targetCode: target.get(`ACCOUNT:${row.id}`) ?? null })),
    ledgers: ledgers.map((row) => ({ id: row.id, code: row.code, name: row.name, type: row.type, taxNumber: row.taxNumber, targetCode: target.get(`LEDGER:${row.id}`) ?? null })),
  };
}

/**
 * Eşlemeyi yazar: hedef kod boşsa eşleme silinir (hesap kendi koduyla gider). Kaynak otelin hesabı / carisi olmalı.
 * @param {string} hotelId @param {{ mappings: Array<{ kind: 'ACCOUNT' | 'LEDGER', sourceId: string, targetCode: string | null }> }} input
 */
export async function saveExportMappings(hotelId, input) {
  const actor = currentActor();
  const ids = (kind) => [...new Set(input.mappings.filter((row) => row.kind === kind).map((row) => row.sourceId))];
  const [accounts, ledgers] = await Promise.all([
    prisma.glAccount.count({ where: { hotelId, id: { in: ids('ACCOUNT') } } }),
    prisma.ledgerAccount.count({ where: { hotelId, id: { in: ids('LEDGER') } } }),
  ]);
  if (accounts !== ids('ACCOUNT').length || ledgers !== ids('LEDGER').length) throw new ValidationError('Eşlemedeki hesap ya da cari bulunamadı', { field: 'mappings' });
  await writeWithEvents(async (tx, stage) => {
    for (const row of input.mappings) {
      const where = { hotelId_kind_sourceId: { hotelId, kind: row.kind, sourceId: row.sourceId } };
      if (row.targetCode) await tx.accountingExportMapping.upsert({ where, create: { hotelId, kind: row.kind, sourceId: row.sourceId, targetCode: row.targetCode, updatedBy: actor }, update: { targetCode: row.targetCode, updatedBy: actor } });
      else await tx.accountingExportMapping.deleteMany({ where: { hotelId, kind: row.kind, sourceId: row.sourceId } });
    }
    await recordAudit(tx, { hotelId, entity: 'AccountingExportMapping', entityId: hotelId, action: 'UPDATE', after: { changed: input.mappings.length } });
    await stage('accounting.export.changed', { hotelId, batchId: null, change: 'MAPPING' });
  });
  return getExportMappings(hotelId);
}

/** Partinin eşlemesi: hesap → hedef kod, cari → hedef kod. @param {any} client @param {string} hotelId */
export async function loadMappingMaps(client, hotelId) {
  const rows = await client.accountingExportMapping.findMany({ where: { hotelId }, select: { kind: true, sourceId: true, targetCode: true } });
  const pick = (kind) => new Map(rows.filter((row) => row.kind === kind).map((row) => [row.sourceId, row.targetCode]));
  return { accountMap: pick('ACCOUNT'), ledgerMap: pick('LEDGER') };
}

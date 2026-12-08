import { randomUUID } from 'node:crypto';
import { calendarDateInTimeZone, currentActor, toIsoDay } from '@hotelos/core';
import {
  EDEFTER_REGENERATABLE,
  edefterFileName,
  edefterMonthBounds,
  edefterPeriodLabel,
  edefterProviderSends,
  edefterShiftPeriod,
} from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { removeFiles, saveFile } from '../../lib/file-storage.js';
import { StaleWriteError, ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { unpostedCounts } from '../ledger/journalize.js';
import { ledgerContext } from '../ledger/shared.js';
import { buildMonthlyBook } from './book.js';
import { checkEntity, checkEntries, checkPeriod, checkReport } from './checks.js';
import { day, fileKey, invoiceSeller, iso, loadEdefterSettings, loadMonthEntries, prisma, resolveEntity, sha256Hex, startingCounters } from './shared.js';
import { centsText, toCentsStrict } from './xml.js';

/**
 * e-Defter ayları (modül 49): liste, kontrol raporu, oluşturma. Gönderim ve berat `delivery.js`'te.
 *
 * Oluşturma: kontrol raporunda hata yoksa ayın fişleri numaralanır, parçalara bölünür; Y, K, YB, KB taslakları ve DR
 * dosya deposuna **üretim kimliğiyle ayrı klasöre** yazılır (eşzamanlı iki üretim birbirinin dosyasını ezmez), kayıt
 * tek işlemde güncellenir, eski üretimin dosyaları sonra silinir.
 */

/** Listede gösterilen ay sayısı (başlangıç ayı yoksa). */
const DEFAULT_MONTHS = 12;
/** Listede en çok bu kadar ay. */
const MAX_MONTHS = 120;

/** @param {any} row */
export function periodView(row) {
  if (!row) return null;
  return {
    id: row.id,
    period: row.period,
    status: row.status,
    provider: row.provider,
    environment: row.environment,
    taxNumber: row.taxNumber,
    entryCount: row.entryCount,
    lineCount: row.lineCount,
    entryCounterFrom: row.entryCounterFrom,
    entryCounterTo: row.entryCounterTo,
    lineCounterFrom: row.lineCounterFrom,
    lineCounterTo: row.lineCounterTo,
    documentSequenceFrom: row.documentSequenceFrom,
    documentSequenceTo: row.documentSequenceTo,
    reportSequence: row.reportSequence,
    totalDebit: centsText(toCentsStrict(String(row.totalDebit))),
    totalCredit: centsText(toCentsStrict(String(row.totalCredit))),
    parts: (row.parts ?? []).map((part) => ({
      part: part.part,
      start: part.start,
      end: part.end,
      entryFrom: part.entryFrom,
      entryTo: part.entryTo,
      lineFrom: part.lineFrom,
      lineTo: part.lineTo,
      entryCount: part.entryCount,
      uniqueIds: part.uniqueIds,
      tax: part.tax,
      files: fileList(part.files),
      signed: fileList(part.signed),
      gib: fileList(part.gib),
    })),
    report: { file: fileList({ DR: row.files?.DR }), signed: fileList({ DR: row.files?.signedDR }) },
    checks: row.checks ?? null,
    creationDate: day(row.creationDate),
    providerRef: row.providerRef,
    lastError: row.lastError,
    sentAt: iso(row.sentAt),
    beratReceivedAt: iso(row.beratReceivedAt),
    generatedBy: row.generatedBy,
    updatedAt: iso(row.updatedAt),
  };
}

/** @param {Record<string, { name: string, size: number, sha256: string } | undefined> | undefined} files */
function fileList(files) {
  if (!files) return [];
  return Object.entries(files)
    .filter(([, file]) => file)
    .map(([kind, file]) => ({ kind, name: file.name, size: file.size, sha256: file.sha256 }));
}

/**
 * Aylar: başlangıç ayından (yoksa son 12 aydan) geçen aya kadar, yeniden eskiye; her ayın kaydı (varsa), kilit durumu.
 * @param {string} hotelId
 */
export async function listPeriods(hotelId) {
  const [settings, context, rows] = await Promise.all([
    loadEdefterSettings(prisma, hotelId),
    ledgerContext(hotelId),
    prisma.eDefterPeriod.findMany({ where: { hotelId }, orderBy: { period: 'desc' }, take: MAX_MONTHS }),
  ]);
  const lastMonth = edefterShiftPeriod(context.today.slice(0, 7), -1);
  const firstMonth = settings.startPeriod ?? edefterShiftPeriod(lastMonth, -(DEFAULT_MONTHS - 1));
  const byPeriod = new Map(rows.map((row) => [row.period, row]));
  const months = [];
  for (let period = lastMonth; period >= firstMonth && months.length < MAX_MONTHS; period = edefterShiftPeriod(period, -1)) months.push(period);
  for (const row of rows) if (!months.includes(row.period)) months.push(row.period);
  months.sort((a, b) => (a < b ? 1 : -1));
  return {
    today: context.today,
    lockedThrough: context.lockedThrough,
    startPeriod: settings.startPeriod,
    provider: settings.provider,
    items: months.map((period) => {
      const row = byPeriod.get(period);
      const { last } = edefterMonthBounds(period);
      return {
        period,
        label: edefterPeriodLabel(period),
        status: row?.status ?? 'NOT_GENERATED',
        isLocked: Boolean(context.lockedThrough && context.lockedThrough >= last),
        beforeStart: Boolean(settings.startPeriod && period < settings.startPeriod),
        entryCount: row?.entryCount ?? null,
        partCount: row ? row.documentSequenceTo - row.documentSequenceFrom + 1 : null,
        totalDebit: row ? centsText(toCentsStrict(String(row.totalDebit))) : null,
        sentAt: iso(row?.sentAt),
        beratReceivedAt: iso(row?.beratReceivedAt),
        lastError: row?.lastError ?? null,
        updatedAt: iso(row?.updatedAt),
      };
    }),
  };
}

/**
 * Ayın kontrol raporu için bütün girdiler (yazmaz).
 * @param {string} hotelId @param {string} period
 */
export async function prepare(hotelId, period) {
  const { first } = edefterMonthBounds(period);
  const [settings, seller, context, current, previous, month] = await Promise.all([
    loadEdefterSettings(prisma, hotelId),
    invoiceSeller(hotelId),
    ledgerContext(hotelId),
    prisma.eDefterPeriod.findUnique({ where: { hotelId_period: { hotelId, period } } }),
    prisma.eDefterPeriod.findUnique({ where: { hotelId_period: { hotelId, period: edefterShiftPeriod(period, -1) } } }),
    loadMonthEntries(hotelId, period),
  ]);
  const unposted = await unpostedCounts(hotelId, first > context.startDate ? first : context.startDate);
  const entity = resolveEntity(settings, seller);
  const report = checkReport(
    checkPeriod({
      period,
      today: context.today,
      lockedThrough: context.lockedThrough,
      startPeriod: settings.startPeriod,
      previousStatus: previous?.status ?? null,
      currentStatus: current?.status ?? null,
      entryCount: month.entries.length,
      unposted: unposted.ledgerEntries + unposted.treasuryMovements,
    }),
    checkEntity(entity),
    checkEntries(month.entries, period),
  );
  return { settings, entity, context, current, previous, ...month, report };
}

/** Ayın kaydı + (yeniden oluşturulabiliyorsa) güncel kontrol raporu. @param {string} hotelId @param {string} period */
export async function getPeriod(hotelId, period) {
  const prepared = await prepare(hotelId, period);
  const counters = startingCounters(period, prepared.settings, prepared.previous);
  const stale = Boolean(prepared.current && prepared.current.sourceHash !== prepared.sourceHash);
  return {
    period,
    label: edefterPeriodLabel(period),
    record: periodView(prepared.current),
    check: prepared.report,
    preview: { entryCount: prepared.entries.length, lineCount: prepared.entries.reduce((sum, entry) => sum + entry.lines.length, 0), startsAt: { entry: counters.entry + 1, line: counters.line + 1, documentSequence: counters.documentSequence + 1 } },
    sourceChanged: stale,
    canGenerate: !prepared.current || EDEFTER_REGENERATABLE.includes(prepared.current.status),
    canSend: Boolean(prepared.current && EDEFTER_REGENERATABLE.includes(prepared.current.status) && edefterProviderSends(prepared.settings.provider)),
    provider: prepared.settings.provider,
  };
}

/**
 * Ayın defterini oluşturur (ya da GİB'e ulaşmamışsa yeniden oluşturur).
 * @param {string} hotelId @param {string} period @param {{ expectedUpdatedAt?: Date | null, maxPartMegabytes?: number | null }} input
 */
export async function generatePeriod(hotelId, period, input) {
  const prepared = await prepare(hotelId, period);
  if (!prepared.report.ok) {
    throw new ValidationError(`${edefterPeriodLabel(period)} defteri oluşturulamadı: kontrol raporunda ${prepared.report.errors.length} hata var`, { report: prepared.report });
  }
  const current = prepared.current;
  if (current && input.expectedUpdatedAt && current.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new StaleWriteError('Bu ayın defteri bu arada değişti; yenileyip tekrar deneyin');
  const counters = startingCounters(period, prepared.settings, prepared.previous);
  // Belgenin oluşturma günü gerçek gündür (iş günü gün kapanışı gecikince geride kalır); ayın bitip bitmediği iş gününe bakar.
  const creationDate = toIsoDay(calendarDateInTimeZone(prepared.context.timezone));
  const book = buildMonthlyBook({
    entity: prepared.entity,
    period,
    creationDate,
    entries: prepared.entries,
    counters,
    uuid: randomUUID,
    ...(input.maxPartMegabytes ? { maxPartBytes: input.maxPartMegabytes * 1024 * 1024 } : {}),
  });
  const generation = randomUUID();
  const written = [];
  const store = async (name, xml) => {
    const key = fileKey(hotelId, period, `${generation}/${name}`);
    await saveFile(key, Buffer.from(xml, 'utf8'));
    written.push(key);
    return { name, key, size: Buffer.byteLength(xml), sha256: sha256Hex(xml) };
  };
  const taxNumber = prepared.entity.taxNumber;
  try {
    const parts = [];
    for (const part of book.parts) {
      const files = {};
      for (const kind of /** @type {const} */ (['Y', 'K', 'YB', 'KB'])) {
        files[kind] = await store(edefterFileName({ taxNumber, period, kind, part: part.part }), part.xml[kind]);
      }
      const { xml, ...meta } = part;
      parts.push({ ...meta, files });
    }
    const report = await store(edefterFileName({ taxNumber, period, kind: 'DR', part: '000000' }), /** @type {string} */ (book.report.xml));
    const data = {
      status: /** @type {const} */ ('GENERATED'),
      provider: prepared.settings.provider,
      environment: prepared.settings.environment,
      taxNumber,
      entryCount: book.totals.entries,
      lineCount: book.totals.lines,
      entryCounterFrom: counters.entry + 1,
      entryCounterTo: book.counters.entry,
      lineCounterFrom: counters.line + 1,
      lineCounterTo: book.counters.line,
      documentSequenceFrom: counters.documentSequence + 1,
      documentSequenceTo: book.counters.documentSequence,
      reportSequence: book.counters.reportSequence,
      totalDebit: centsText(book.totals.debit),
      totalCredit: centsText(book.totals.credit),
      sourceHash: prepared.sourceHash,
      parts,
      files: { generation, entity: prepared.entity, DR: report, reportMeta: { uniqueId: book.report.uniqueId, uuid: book.report.uuid } },
      checks: { warnings: prepared.report.warnings, checkedAt: new Date().toISOString() },
      creationDate: new Date(`${creationDate}T00:00:00.000Z`),
      providerRef: null,
      lastError: null,
      sentAt: null,
      beratReceivedAt: null,
      generatedBy: currentActor(),
    };
    const saved = await writeWithEvents(async (tx, stage) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`edefter:${hotelId}:${period}`}))`;
      const fresh = await tx.eDefterPeriod.findUnique({ where: { hotelId_period: { hotelId, period } } });
      if (fresh && !EDEFTER_REGENERATABLE.includes(fresh.status)) throw new StaleWriteError(`${edefterPeriodLabel(period)} defteri bu arada gönderildi; yeniden oluşturulamaz`);
      if (fresh && current && fresh.updatedAt.getTime() !== current.updatedAt.getTime()) throw new StaleWriteError('Bu ayın defteri bu arada yeniden oluşturuldu; yenileyip tekrar deneyin');
      if (fresh && !current) throw new StaleWriteError('Bu ayın defteri bu arada oluşturuldu; yenileyip tekrar deneyin');
      const row = await tx.eDefterPeriod.upsert({ where: { hotelId_period: { hotelId, period } }, create: { hotelId, period, ...data }, update: data });
      await recordAudit(tx, {
        hotelId,
        entity: 'EDefterPeriod',
        entityId: row.id,
        action: current ? 'UPDATE' : 'CREATE',
        after: { period, entries: data.entryCount, parts: parts.length, entryCounter: `${data.entryCounterFrom}-${data.entryCounterTo}`, total: data.totalDebit },
      });
      await stage('edefter.changed', { hotelId, period, change: 'GENERATED' });
      return row;
    });
    if (current) await removeFiles(storedKeys(current));
    return { record: periodView(saved), warnings: prepared.report.warnings };
  } catch (error) {
    await removeFiles(written);
    throw error;
  }
}

/** Kaydın depodaki bütün dosyaları. @param {any} row */
export function storedKeys(row) {
  const keys = [];
  for (const part of row.parts ?? []) {
    for (const group of [part.files, part.signed, part.gib]) for (const file of Object.values(group ?? {})) if (file?.key) keys.push(file.key);
  }
  for (const name of ['DR', 'signedDR']) if (row.files?.[name]?.key) keys.push(row.files[name].key);
  return keys;
}


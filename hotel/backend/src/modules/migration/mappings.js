import { Prisma } from '@prisma/client';
import { BOARD_TYPES, IMPORT_CELLS, MIGRATION_MAPPED_FIELDS, MIGRATION_NEW_AGENCY, isBoardTarget, suggestMigrationTarget } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertEditable, assertNoPendingCommit, loadProject } from './service.js';

/**
 * Kod eşleştirme (modül 69): kaynağın oda tipi / pansiyon / acente kodları → bizdeki kayıt. Ekran dosyadaki farklı
 * kodları, kayıtlı eşlemeyi ve öneriyi birlikte görür. Oda tipi ve pansiyon kodu satır denetimindeki gibi büyük harfe
 * çevrilir ("dbl std" = "DBL_STD"); acente adı olduğu gibi (kırpılmış).
 */

const MAX_DISTINCT = 500;
const { codeOf } = IMPORT_CELLS;

/** Adla eşlenen alanlar (anahtar kırpılmış metin); oda tipi ve pansiyon kodla (büyük harf). */
const TEXT_DOMAINS = new Set(['AGENCY', 'ACCOUNT', 'TREASURY']);

/** Ham hücre → eşleme anahtarı. @param {string} domain @param {unknown} value */
export const mappingKey = (domain, value) => {
  const text = String(value ?? '').trim();
  if (!text) return null;
  return TEXT_DOMAINS.has(domain) ? text.slice(0, 120) : codeOf(text);
};

/** Dosyalardaki farklı kaynak kodları (eşleme alanı başına; varlıkların eşlenen alanlarından). @param {string} projectId */
async function distinctSourceCodes(projectId) {
  /** @type {Record<string, Set<string>>} */
  const result = { ROOM_TYPE: new Set(), BOARD: new Set(), AGENCY: new Set(), ACCOUNT: new Set(), TREASURY: new Set() };
  for (const [entity, fields] of Object.entries(MIGRATION_MAPPED_FIELDS)) {
    for (const [field, domain] of Object.entries(fields)) {
      const rows = await prisma.$queryRaw`
        SELECT DISTINCT "data"->>${field} AS value FROM "MigrationRow"
         WHERE "projectId" = ${projectId} AND "entity" = ${entity}::"MigrationEntity" AND coalesce("data"->>${field}, '') <> ''
         LIMIT ${MAX_DISTINCT}`;
      for (const row of rows) {
        const key = mappingKey(domain, row.value);
        if (key) result[domain].add(key);
      }
    }
  }
  return Object.fromEntries(Object.entries(result).map(([domain, codes]) => [domain, [...codes].sort()]));
}

/**
 * Eşleme hedefleri: oda tipleri, acenteler, pansiyonlar; çek / senet için ön muhasebedeki cariler ve banka hesapları
 * (ön muhasebe başlamamışsa boş — ekran uyarır).
 * @param {string} hotelId
 */
async function mappingTargets(hotelId) {
  const [roomTypes, agencies, accounts, banks] = await Promise.all([
    prisma.roomType.findMany({ where: { hotelId, deletedAt: null }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    prisma.agency.findMany({ where: { hotelId }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.ledgerAccount.findMany({ where: { hotelId, isActive: true }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.treasuryAccount.findMany({ where: { hotelId, kind: 'BANK', isActive: true }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  return { ROOM_TYPE: roomTypes, AGENCY: agencies, ACCOUNT: accounts, TREASURY: banks, BOARD: BOARD_TYPES.map((code) => ({ id: code, code, name: code })) };
}

/**
 * Eşleme ekranı: her alan için dosyadaki kodlar, kayıtlı hedef (yoksa öneri) ve seçilebilecek hedefler.
 * @param {string} hotelId @param {string} projectId
 */
export async function getMappings(hotelId, projectId) {
  await loadProject(hotelId, projectId);
  const [codes, targets, saved] = await Promise.all([
    distinctSourceCodes(projectId),
    mappingTargets(hotelId),
    prisma.migrationMapping.findMany({ where: { projectId } }),
  ]);
  const savedBy = new Map(saved.map((row) => [`${row.domain}:${row.sourceCode}`, row]));
  const domains = Object.entries(codes).map(([domain, sourceCodes]) => ({
    domain,
    targets: targets[domain],
    rows: sourceCodes.map((sourceCode) => {
      const stored = savedBy.get(`${domain}:${sourceCode}`);
      return stored
        ? { sourceCode, target: stored.target, saved: true, suggested: false }
        : { sourceCode, target: suggestMigrationTarget(domain, sourceCode, targets[domain]), saved: false, suggested: true };
    }),
  }));
  return { domains };
}

/**
 * Eşlemeleri kaydeder. Hedef otelin kaydı olmalı (başka otelin oda tipi yazılamaz). Acentede null = doğrudan satış,
 * `MIGRATION_NEW_AGENCY` = aktarımda yeni acente kartı açılır;
 * oda tipi / pansiyonda null kaydedilmez (satır hatası kalır).
 * @param {string} hotelId @param {string} projectId @param {{ mappings: Array<{ domain: string, sourceCode: string, target: string | null }> }} input
 */
export async function saveMappings(hotelId, projectId, input) {
  const project = await loadProject(hotelId, projectId);
  assertEditable(project);
  await assertNoPendingCommit(hotelId, projectId);
  const targets = await mappingTargets(hotelId);
  const valid = Object.fromEntries(['ROOM_TYPE', 'AGENCY', 'ACCOUNT', 'TREASURY'].map((domain) => [domain, new Set(targets[domain].map((row) => row.id))]));
  const problems = {};
  input.mappings.forEach((mapping, index) => {
    if (mapping.target === null) {
      if (mapping.domain !== 'AGENCY') problems[`mappings.${index}.target`] = `${mapping.sourceCode}: karşılığını seçin`;
      return;
    }
    const ok =
      mapping.domain === 'BOARD' ? isBoardTarget(mapping.target) : valid[mapping.domain].has(mapping.target) || (mapping.domain === 'AGENCY' && mapping.target === MIGRATION_NEW_AGENCY);
    if (!ok) problems[`mappings.${index}.target`] = `${mapping.sourceCode}: geçersiz seçim`;
  });
  if (Object.keys(problems).length) throw new ValidationError('Eşlemelerde hata var', { fields: problems });

  return writeWithEvents(async (tx) => {
    for (const mapping of input.mappings) {
      const sourceCode = mappingKey(mapping.domain, mapping.sourceCode);
      await tx.migrationMapping.upsert({
        where: { projectId_domain_sourceCode: { projectId, domain: mapping.domain, sourceCode } },
        create: { projectId, domain: mapping.domain, sourceCode, target: mapping.target },
        update: { target: mapping.target },
      });
    }
    // Eşleme değişti: prova ve mutabakat bayatladı.
    await tx.migrationProject.update({ where: { id: projectId }, data: { status: 'DRAFT', reconciliation: Prisma.DbNull } });
    await recordAudit(tx, { hotelId, entity: 'MigrationProject', entityId: projectId, action: 'UPDATE', after: { mappings: input.mappings.length } });
    return { saved: input.mappings.length };
  });
}

/**
 * Prova ve aktarımın kullandığı eşleme tablosu: `${domain}:${kaynak kod}` → hedef (acentede null = doğrudan).
 * @param {string} projectId
 * @returns {Promise<Map<string, string | null>>}
 */
export async function mappingTable(projectId) {
  const rows = await prisma.migrationMapping.findMany({ where: { projectId } });
  return new Map(rows.map((row) => [`${row.domain}:${row.sourceCode}`, row.target]));
}

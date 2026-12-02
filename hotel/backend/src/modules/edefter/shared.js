import { createHash } from 'node:crypto';
import { EDEFTER_DEFAULT_SOURCE_APPLICATION, JOURNAL_SOURCE_LABELS, edefterMonthBounds, edefterShiftPeriod } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { openFile } from '../../lib/file-storage.js';
import { toCentsStrict } from './xml.js';

/**
 * e-Defter'in ortak parçaları (modül 49): ayar (satır yoksa varsayılan), defter sahibi bilgisinin çözümü (boş alanlar fatura
 * ayarındaki satıcıdan), ayın yevmiye fişlerinin defter girdisine çevrilmesi, kaynak özeti, numara devri, dosya okuma.
 */

export { prisma };

/** @param {Date | null | undefined} value */
export const iso = (value) => (value ? value.toISOString() : null);
/** @param {Date | null | undefined} value */
export const day = (value) => (value ? value.toISOString().slice(0, 10) : null);

/** @param {import('@prisma/client').Prisma.TransactionClient | typeof prisma} client @param {string} hotelId */
export async function loadEdefterSettings(client, hotelId) {
  const row = await client.eDefterSettings.findUnique({ where: { hotelId } });
  return {
    provider: row?.provider ?? 'TEST',
    environment: row?.environment ?? 'TEST',
    username: row?.username ?? null,
    credentialsSealed: row?.credentialsSealed ?? null,
    taxNumber: row?.taxNumber ?? null,
    title: row?.title ?? null,
    buildingNumber: row?.buildingNumber ?? null,
    street: row?.street ?? null,
    street2: row?.street2 ?? null,
    city: row?.city ?? null,
    postalCode: row?.postalCode ?? null,
    country: row?.country ?? null,
    phone: row?.phone ?? null,
    fax: row?.fax ?? null,
    email: row?.email ?? null,
    website: row?.website ?? null,
    naceCode: row?.naceCode ?? null,
    creatorName: row?.creatorName ?? null,
    sourceApplication: row?.sourceApplication ?? null,
    startPeriod: row?.startPeriod ?? null,
    carryEntryCounter: row?.carryEntryCounter ?? 0,
    carryLineCounter: row?.carryLineCounter ?? 0,
    carryDocumentSequence: row?.carryDocumentSequence ?? 0,
    accountants: /** @type {any[]} */ (Array.isArray(row?.accountants) ? row.accountants : []),
    isDefault: !row,
    updatedAt: iso(row?.updatedAt),
    updatedBy: row?.updatedBy ?? null,
  };
}

/** Ekrana giden ayar (kimlik bilgisi yok). @param {Awaited<ReturnType<typeof loadEdefterSettings>>} settings */
export function settingsView(settings) {
  const { credentialsSealed, ...rest } = settings;
  return { ...rest, hasCredentials: Boolean(credentialsSealed) };
}

/** Fatura ayarındaki satıcı (defter sahibi alanlarının varsayılanı). @param {string} hotelId */
export async function invoiceSeller(hotelId) {
  const row = await prisma.invoiceSettings.findUnique({
    where: { hotelId },
    select: { legalName: true, taxNumber: true, street: true, district: true, city: true, postalCode: true, country: true, phone: true, email: true, website: true },
  });
  return row
    ? { taxNumber: row.taxNumber, title: row.legalName, street: row.street, street2: row.district, city: row.city, postalCode: row.postalCode, country: row.country, phone: row.phone, email: row.email, website: row.website }
    : {};
}

/**
 * Defter sahibi: e-Defter ayarı, boşsa fatura ayarı.
 * @param {Awaited<ReturnType<typeof loadEdefterSettings>>} settings @param {Record<string, string | null | undefined>} seller
 * @returns {import('./xbrl.js').BookEntity}
 */
export function resolveEntity(settings, seller) {
  const pick = (field) => settings[field] || seller[field] || null;
  return {
    taxNumber: pick('taxNumber') ?? '',
    title: pick('title') ?? '',
    phone: pick('phone'),
    fax: settings.fax,
    email: pick('email'),
    website: pick('website'),
    buildingNumber: settings.buildingNumber,
    street: pick('street'),
    street2: pick('street2'),
    city: pick('city'),
    postalCode: pick('postalCode'),
    country: pick('country') ?? 'Türkiye',
    naceCode: settings.naceCode,
    creatorName: settings.creatorName,
    sourceApplication: settings.sourceApplication || EDEFTER_DEFAULT_SOURCE_APPLICATION,
    accountants: settings.accountants,
  };
}

/** Otomatik fişi "giren": aktör (e-posta) personelse adı, değilse sistem. */
const SYSTEM_AUTHOR = 'HotelOS otomatik fiş';

/**
 * Ayın yevmiye fişleri defter girdisi olarak (gün, fiş no sırasıyla) ve kaynak özeti. İptal edilen fiş de ters kaydı da
 * yevmiyede kalır (ikisi de kendi gününde işlenmiş maddedir).
 * @param {string} hotelId @param {string} period
 */
export async function loadMonthEntries(hotelId, period) {
  const { first, last } = edefterMonthBounds(period);
  const [rows, accounts] = await Promise.all([
    prisma.journalEntry.findMany({
      where: { hotelId, date: { gte: new Date(`${first}T00:00:00.000Z`), lte: new Date(`${last}T00:00:00.000Z`) } },
      select: {
        id: true,
        number: true,
        type: true,
        date: true,
        description: true,
        reference: true,
        source: true,
        total: true,
        createdBy: true,
        updatedAt: true,
        lines: { select: { debit: true, credit: true, description: true, accountId: true, account: { select: { code: true, name: true } } }, orderBy: { sortOrder: 'asc' } },
      },
      orderBy: [{ date: 'asc' }, { number: 'asc' }],
    }),
    prisma.glAccount.findMany({ where: { hotelId }, select: { code: true, name: true } }),
  ]);
  const names = new Map(accounts.map((account) => [account.code, account.name]));
  const authors = await authorNames(hotelId, rows.filter((row) => row.type === 'MANUAL').map((row) => row.createdBy));
  const hash = createHash('sha256');
  /** @type {import('./xbrl.js').BookEntry[]} */
  const entries = rows.map((row) => {
    hash.update(`${row.id}|${row.number}|${day(row.date)}|${row.total}|${iso(row.updatedAt)}|`);
    const date = /** @type {string} */ (day(row.date));
    return {
      number: row.number,
      date,
      description: row.description,
      enteredBy: row.type === 'MANUAL' ? (authors.get(row.createdBy) ?? row.createdBy) : SYSTEM_AUTHOR,
      document: row.reference ? { type: row.source === 'INVOICE' ? 'invoice' : 'other', description: `${JOURNAL_SOURCE_LABELS[row.source] ?? 'Muhasebe'} belgesi`, number: row.reference, date } : null,
      lines: row.lines.map((line) => {
        hash.update(`${line.accountId}:${line.debit}:${line.credit};`);
        const mainCode = line.account.code.split('.')[0];
        return {
          code: line.account.code,
          name: line.account.name,
          mainCode,
          mainName: names.get(mainCode) ?? '',
          debitCents: toCentsStrict(String(line.debit)),
          creditCents: toCentsStrict(String(line.credit)),
          description: line.description,
        };
      }),
    };
  });
  return { entries, sourceHash: hash.digest('hex') };
}

/** @param {string} hotelId @param {string[]} actors */
async function authorNames(hotelId, actors) {
  const unique = [...new Set(actors)];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { hotelId, email: { in: unique } }, select: { email: true, name: true } });
  return new Map(users.map((user) => [user.email, user.name]));
}

/**
 * Ayın başlangıç numaraları: yeni yılın ilk ayında 0; e-Defter başlangıç ayında (yıl ortasıysa) ayardaki devreden; diğer
 * aylarda önceki ayın kaydından.
 * @param {string} period @param {Awaited<ReturnType<typeof loadEdefterSettings>>} settings
 * @param {{ entryCounterTo: number, lineCounterTo: number, documentSequenceTo: number, reportSequence: number } | null} previous
 * @returns {import('./book.js').BookCounters}
 */
export function startingCounters(period, settings, previous) {
  const { month } = edefterMonthBounds(period);
  if (month === 1) return { entry: 0, line: 0, documentSequence: 0, reportSequence: 0 };
  if (period === settings.startPeriod || !previous) {
    return { entry: settings.carryEntryCounter, line: settings.carryLineCounter, documentSequence: settings.carryDocumentSequence, reportSequence: month - 1 };
  }
  return { entry: previous.entryCounterTo, line: previous.lineCounterTo, documentSequence: previous.documentSequenceTo, reportSequence: previous.reportSequence };
}

/** Önceki ay. @param {string} period */
export const previousPeriod = (period) => edefterShiftPeriod(period, -1);

/** Dosya saklama anahtarı. @param {string} hotelId @param {string} period @param {string} name */
export const fileKey = (hotelId, period, name) => `edefter/${hotelId}/${period}/${name}`;

/** Saklanan dosyayı metin olarak okur. @param {string} key */
export async function readStoredText(key) {
  const file = await openFile(key);
  if (!file) throw new Error(`e-Defter dosyası bulunamadı: ${key}`);
  const chunks = [];
  for await (const chunk of file.stream) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

/** @param {string} text */
export const sha256Hex = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

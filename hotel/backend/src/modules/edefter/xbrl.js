import { EDEFTER_TAX_DETAIL_ACCOUNTS, edefterMonthBounds } from '@hotelos/hotel-contracts';
import { centsText, countItem, digits, escapeXml, group, item, moneyItem } from './xml.js';

/**
 * e-Defter XBRL-GL belgeleri (modül 49): yevmiye (Y), büyük defter (K), berat (YB / KB) ve defter raporu (DR).
 * Saf: veritabanı, saat, rastgelelik yok — her şey girdiden. Öğe sırası ve adları GİB paketindeki örneklerle ve şemayla
 * (gl-cor / gl-bus 2006-10-25, edefter.xsd) birebir; iş kuralları Schematron'daki karşılıklarıyla `checks.js`'te.
 *
 * @typedef {{
 *   taxNumber: string, title: string, phone: string | null, fax: string | null, email: string | null, website: string | null,
 *   buildingNumber: string | null, street: string | null, street2: string | null, city: string | null, postalCode: string | null,
 *   country: string | null, naceCode: string | null, creatorName: string | null, sourceApplication: string,
 *   accountants: Array<{ name: string, engagement: string, buildingNumber?: string | null, street?: string | null, street2?: string | null,
 *     city?: string | null, postalCode?: string | null, country?: string | null, phone?: string | null, fax?: string | null, email?: string | null }>,
 * }} BookEntity
 * @typedef {{ code: string, name: string, mainCode: string, mainName: string, debitCents: bigint, creditCents: bigint, description: string | null }} BookLine
 * @typedef {{
 *   number: string, date: string, description: string, enteredBy: string,
 *   document: { type: string, description: string | null, number: string, date: string } | null,
 *   lines: BookLine[],
 * }} BookEntry
 * @typedef {BookEntry & { counter: number, lineNumbers: number[] }} NumberedEntry
 */

export const CONTEXT = Object.freeze({ Y: 'journal_context', K: 'ledger_context', DR: 'now' });
const ENTRIES_TYPE = Object.freeze({ Y: 'journal', K: 'ledger', DR: 'trialbalance' });
const UNIQUE_PREFIX = Object.freeze({ Y: 'YEV', K: 'KEB', DR: 'EDR' });
const BOOK_NAME = Object.freeze({ Y: 'yevmiye defteri', K: 'büyük defter', DR: 'defter raporu' });
const STYLESHEET = Object.freeze({ Y: 'yevmiye.xslt', K: 'kebir.xslt', B: 'berat.xslt', DR: 'defterraporu.xslt' });

const ROOT_NAMESPACES =
  'xmlns:edefter="http://www.edefter.gov.tr" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" ' +
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.edefter.gov.tr ../xsd/edefter.xsd"';
const XBRL_OPEN =
  '<xbrli:xbrl xmlns:gl-bus="http://www.xbrl.org/int/gl/bus/2006-10-25" xmlns:gl-cor="http://www.xbrl.org/int/gl/cor/2006-10-25" ' +
  'xmlns:gl-plt="http://www.xbrl.org/int/gl/plt/2006-10-25" xmlns:iso4217="http://www.xbrl.org/2003/iso4217" xmlns:iso639="http://www.xbrl.org/2005/iso639" ' +
  'xmlns:link="http://www.xbrl.org/2003/linkbase" xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
  'xsi:schemaLocation="http://www.xbrl.org/int/gl/plt/2006-10-25 ../xsd/2006-10-25/plt/case-c-b/gl-plt-2006-10-25.xsd">' +
  '<link:schemaRef xlink:href="../xsd/2006-10-25/plt/case-c-b/gl-plt-2006-10-25.xsd" xlink:type="simple"/>';
const UNITS = '<xbrli:unit id="try"><xbrli:measure>iso4217:TRY</xbrli:measure></xbrli:unit><xbrli:unit id="countable"><xbrli:measure>xbrli:pure</xbrli:measure></xbrli:unit>';

/** "YEV202604000003": önek + dönem + 6 hane yıl içi sıra. @param {'Y' | 'K' | 'DR'} kind @param {string} period @param {number} sequence */
export const uniqueIdOf = (kind, period, sequence) => `${UNIQUE_PREFIX[kind]}${edefterMonthBounds(period).compact}${String(sequence).padStart(6, '0')}`;

/** "1 Nisan 2026 - 30 Nisan 2026". @param {string} start @param {string} end */
function spanText(start, end) {
  const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const text = (day) => `${Number(day.slice(8, 10))} ${months[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
  return `${text(start)} - ${text(end)}`;
}

/* ─────────────── Ortak bölümler ─────────────── */

/**
 * `xbrli:context`: kimlik (VKN / TCKN) ve belge oluşturma günü; beratta `segment` (madde sayısı, UUID, defter boyutu).
 * @param {string} context @param {string} taxNumber @param {string} creationDate
 * @param {{ numberOfEntries?: number, uuid: string, megabytes?: string } | null} segment
 */
function contextBlock(context, taxNumber, creationDate, segment) {
  const segmentXml = segment
    ? `<xbrli:segment>${segment.numberOfEntries !== undefined ? `<gl-bus:numberOfEntries contextRef="${context}" unitRef="countable">${segment.numberOfEntries}</gl-bus:numberOfEntries>` : ''}` +
      `<gl-cor:uniqueID contextRef="${context}">${segment.uuid}</gl-cor:uniqueID>` +
      `${segment.megabytes !== undefined ? `<gl-bus:measurableQuantity contextRef="${context}" unitRef="countable">${segment.megabytes}</gl-bus:measurableQuantity>` : ''}</xbrli:segment>`
    : '';
  return (
    `<xbrli:context id="${context}"><xbrli:entity><xbrli:identifier scheme="http://www.gib.gov.tr">${escapeXml(taxNumber)}</xbrli:identifier>${segmentXml}</xbrli:entity>` +
    `<xbrli:period><xbrli:instant>${creationDate}</xbrli:instant></xbrli:period></xbrli:context>`
  );
}

/**
 * `documentInfo`. @param {'Y' | 'K' | 'DR'} kind
 * @param {{ entity: BookEntity, uniqueId: string, creationDate: string, start: string, end: string, comment: string }} input
 */
function documentInfo(kind, { entity, uniqueId, creationDate, start, end, comment }) {
  const c = CONTEXT[kind];
  return group('gl-cor:documentInfo', [
    item('gl-cor:entriesType', c, ENTRIES_TYPE[kind]),
    item('gl-cor:uniqueID', c, uniqueId),
    item('gl-cor:language', c, 'iso639:tr'),
    item('gl-cor:creationDate', c, creationDate),
    item('gl-bus:creator', c, entity.creatorName),
    item('gl-cor:entriesComment', c, comment),
    item('gl-cor:periodCoveredStart', c, start),
    item('gl-cor:periodCoveredEnd', c, end),
    item('gl-bus:sourceApplication', c, entity.sourceApplication),
  ]);
}

/** `entityInformation`: defter sahibi, adres, NACE, hesap dönemi, SM / SMMM / YMM. @param {string} c @param {BookEntity} entity @param {number} year */
function entityInformation(c, entity, year) {
  const isPerson = entity.taxNumber.length === 11;
  const accountants = entity.accountants.map((accountant) =>
    group('gl-bus:accountantInformation', [
      item('gl-bus:accountantName', c, accountant.name),
      group('gl-bus:accountantAddress', [
        item('gl-bus:accountantBuildingNumber', c, accountant.buildingNumber),
        item('gl-bus:accountantStreet', c, accountant.street),
        item('gl-bus:accountantAddressStreet2', c, accountant.street2),
        item('gl-bus:accountantCity', c, accountant.city),
        item('gl-bus:accountantCountry', c, accountant.country),
        item('gl-bus:accountantZipOrPostalCode', c, accountant.postalCode),
      ]),
      item('gl-bus:accountantEngagementTypeDescription', c, accountant.engagement),
      group('gl-bus:accountantContactInformation', [
        accountant.phone ? group('gl-bus:accountantContactPhone', [item('gl-bus:accountantContactPhoneNumberDescription', c, 'bookkeeper'), item('gl-bus:accountantContactPhoneNumber', c, digits(accountant.phone))]) : '',
        accountant.fax ? group('gl-bus:accountantContactFax', [item('gl-bus:accountantContactFaxNumber', c, digits(accountant.fax))]) : '',
        accountant.email ? group('gl-bus:accountantContactEmail', [item('gl-bus:accountantContactEmailAddress', c, accountant.email)]) : '',
      ]),
    ]),
  );
  return group('gl-cor:entityInformation', [
    group('gl-bus:entityPhoneNumber', [item('gl-bus:phoneNumberDescription', c, 'main'), item('gl-bus:phoneNumber', c, digits(entity.phone), { keepEmpty: true })]),
    entity.fax ? group('gl-bus:entityFaxNumberStructure', [item('gl-bus:entityFaxNumber', c, digits(entity.fax))]) : '',
    group('gl-bus:entityEmailAddressStructure', [item('gl-bus:entityEmailAddress', c, entity.email, { keepEmpty: true })]),
    group('gl-bus:organizationIdentifiers', [item('gl-bus:organizationIdentifier', c, entity.title), item('gl-bus:organizationDescription', c, isPerson ? 'Adı Soyadı' : 'Kurum Unvanı')]),
    group('gl-bus:organizationAddress', [
      item('gl-bus:organizationBuildingNumber', c, entity.buildingNumber),
      item('gl-bus:organizationAddressStreet', c, entity.street),
      item('gl-bus:organizationAddressStreet2', c, entity.street2),
      item('gl-bus:organizationAddressCity', c, entity.city),
      item('gl-bus:organizationAddressZipOrPostalCode', c, entity.postalCode),
      item('gl-bus:organizationAddressCountry', c, entity.country),
    ]),
    group('gl-bus:entityWebSite', [item('gl-bus:webSiteURL', c, entity.website, { keepEmpty: true })]),
    item('gl-bus:businessDescription', c, entity.naceCode),
    item('gl-bus:fiscalYearStart', c, `${year}-01-01`),
    item('gl-bus:fiscalYearEnd', c, `${year}-12-31`),
    ...accountants,
  ]);
}

/** Hesap öğesi: ana hesap (3 hane), alt hesap varsa tam koduyla. @param {string} c @param {BookLine} line */
function accountBlock(c, line) {
  const sub = line.code !== line.mainCode ? group('gl-cor:accountSub', [item('gl-cor:accountSubDescription', c, line.name), item('gl-cor:accountSubID', c, line.code)]) : '';
  return group('gl-cor:account', [item('gl-cor:accountMainID', c, line.mainCode), item('gl-cor:accountMainDescription', c, line.mainName), sub]);
}

/**
 * Yevmiye / kebir satırı (`entryDetail`). Kebirde de yevmiye satır no ve madde no taşınır (Büyük Defter Kılavuzu).
 * @param {string} c @param {NumberedEntry} entry @param {number} index satırın fişteki sırası
 */
function detailBlock(c, entry, index) {
  const line = entry.lines[index];
  const debit = line.debitCents > 0n;
  const document = entry.document;
  return group('gl-cor:entryDetail', [
    item('gl-cor:lineNumber', c, entry.lineNumbers[index]),
    countItem('gl-cor:lineNumberCounter', c, entry.counter),
    accountBlock(c, line),
    moneyItem('gl-cor:amount', c, centsText(debit ? line.debitCents : line.creditCents)),
    item('gl-cor:debitCreditCode', c, debit ? 'D' : 'C'),
    item('gl-cor:postingDate', c, entry.date),
    document ? item('gl-cor:documentType', c, document.type) : '',
    document?.type === 'other' ? item('gl-cor:documentTypeDescription', c, document.description) : '',
    document ? item('gl-cor:documentNumber', c, document.number) : '',
    item('gl-cor:documentReference', c, entry.number),
    document ? item('gl-cor:documentDate', c, document.date) : '',
    item('gl-cor:detailComment', c, line.description || entry.description),
  ]);
}

/** Yevmiye maddesi (`entryHeader`). @param {NumberedEntry} entry */
export function journalEntryXml(entry) {
  const c = CONTEXT.Y;
  let debit = 0n;
  let credit = 0n;
  for (const line of entry.lines) {
    debit += line.debitCents;
    credit += line.creditCents;
  }
  return group('gl-cor:entryHeader', [
    item('gl-cor:enteredBy', c, entry.enteredBy),
    item('gl-cor:enteredDate', c, entry.date),
    item('gl-cor:entryNumber', c, entry.number),
    item('gl-cor:entryComment', c, entry.description),
    moneyItem('gl-bus:totalDebit', c, centsText(debit)),
    moneyItem('gl-bus:totalCredit', c, centsText(credit)),
    countItem('gl-cor:entryNumberCounter', c, entry.counter),
    ...entry.lines.map((_, index) => detailBlock(c, entry, index)),
  ]);
}

/** Kebir satırı (bölme hesabı için ayrı da ölçülür). @param {NumberedEntry} entry @param {number} index */
export const ledgerDetailXml = (entry, index) => detailBlock(CONTEXT.K, entry, index);

/**
 * Kebir hesap başlıkları: her yaprak hesap (alt hesap) bir `entryHeader`; ana hesap koduna göre sıralı (Schematron
 * `fct:isSorted`), içinde satırlar yevmiye sırasında. Toplam: borç − alacak farkı pozitifse borçta, değilse alacakta.
 * @param {NumberedEntry[]} entries
 */
export function ledgerHeaders(entries) {
  /** @type {Map<string, { line: BookLine, details: string[], debit: bigint, credit: bigint }>} */
  const accounts = new Map();
  for (const entry of entries) {
    entry.lines.forEach((line, index) => {
      const bucket = accounts.get(line.code) ?? { line, details: [], debit: 0n, credit: 0n };
      bucket.details.push(ledgerDetailXml(entry, index));
      bucket.debit += line.debitCents;
      bucket.credit += line.creditCents;
      accounts.set(line.code, bucket);
    });
  }
  const c = CONTEXT.K;
  return [...accounts.values()]
    .sort((a, b) => (a.line.mainCode < b.line.mainCode ? -1 : a.line.mainCode > b.line.mainCode ? 1 : compareSubCodes(a.line.code, b.line.code)))
    .map((bucket) => {
      const net = bucket.debit - bucket.credit;
      return group('gl-cor:entryHeader', [
        moneyItem('gl-bus:totalDebit', c, centsText(net > 0n ? net : 0n)),
        moneyItem('gl-bus:totalCredit', c, centsText(net < 0n ? -net : 0n)),
        ...bucket.details,
      ]);
    });
}

/** Alt kodları parça parça sayısal sıralar ("120.2" < "120.10"). @param {string} a @param {string} b */
function compareSubCodes(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let index = 0; index < Math.max(pa.length, pb.length); index += 1) {
    if (pa[index] === undefined) return -1;
    if (pb[index] === undefined) return 1;
    if (pa[index] !== pb[index]) return pa[index] - pb[index];
  }
  return 0;
}

/* ─────────────── Belgeler ─────────────── */

/**
 * Defter (Y ya da K) belgesi; imzasız. İmza (mali mühür / e-imza, XAdES-BES, enveloped) `edefter:defter`in son öğesi olarak
 * imzalayıcı tarafından eklenir.
 * @param {'Y' | 'K'} kind
 * @param {{ entity: BookEntity, period: string, uniqueId: string, creationDate: string, start: string, end: string, body: string[] }} input
 */
export function bookXml(kind, input) {
  const c = CONTEXT[kind];
  const year = Number(input.period.slice(0, 4));
  const comment = `${spanText(input.start, input.end)} arası ${input.entity.title} ${BOOK_NAME[kind]}.`;
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<?xml-stylesheet type="text/xsl" href="${STYLESHEET[kind]}"?>\n` +
    `<edefter:defter ${ROOT_NAMESPACES}>${XBRL_OPEN}${contextBlock(c, input.entity.taxNumber, input.creationDate, null)}${UNITS}` +
    `<gl-cor:accountingEntries>${documentInfo(kind, { ...input, comment })}${entityInformation(c, input.entity, year)}${input.body.join('')}</gl-cor:accountingEntries>` +
    `</xbrli:xbrl></edefter:defter>`
  );
}

/**
 * Vergi detayı: 391, 191, 600, 601, 602 ana hesaplarının (alt hesaplar dahil) dönem içi borç / alacak toplamı; hareket
 * yoksa 0. Beratta her zaman 10 satır (Versiyonlar.txt 08.08.2017: bu hesaplar planda varsa vergi detayı zorunlu).
 * @param {NumberedEntry[]} entries
 */
export function taxDetail(entries) {
  const sums = new Map(EDEFTER_TAX_DETAIL_ACCOUNTS.map(([code]) => [code, { debit: 0n, credit: 0n }]));
  for (const entry of entries) {
    for (const line of entry.lines) {
      const sum = sums.get(line.mainCode);
      if (!sum) continue;
      sum.debit += line.debitCents;
      sum.credit += line.creditCents;
    }
  }
  return EDEFTER_TAX_DETAIL_ACCOUNTS.map(([code, name]) => ({ code, name, debit: centsText(sums.get(code).debit), credit: centsText(sums.get(code).credit) }));
}

/**
 * Berat (YB / KB): defterin `xbrl` öğesi madde / hesap başlıkları çıkarılarak kopyalanır, `segment`e madde sayısı (yalnız
 * yevmiye), UUID ve defter boyutu (MB) eklenir; tek başlıkta vergi detayı. Defter imzalıysa imza değeri (`ds:SignatureValue`)
 * eklenir; beratın kendi imzası imzalayıcıdan gelir.
 * @param {'Y' | 'K'} kind
 * @param {{ entity: BookEntity, period: string, uniqueId: string, creationDate: string, start: string, end: string, uuid: string,
 *   numberOfEntries: number, megabytes: string, tax: Array<{ code: string, name: string, debit: string, credit: string }>, signatureValue: string | null }} input
 */
export function beratXml(kind, input) {
  const c = CONTEXT[kind];
  const year = Number(input.period.slice(0, 4));
  const comment = `${spanText(input.start, input.end)} arası ${input.entity.title} ${BOOK_NAME[kind]} beratı.`;
  const segment = { ...(kind === 'Y' ? { numberOfEntries: input.numberOfEntries } : {}), uuid: input.uuid, megabytes: input.megabytes };
  let lineNumber = 0;
  const details = input.tax.flatMap((row) =>
    [
      ['D', row.debit],
      ['C', row.credit],
    ].map(([code, amount]) => {
      lineNumber += 1;
      return group('gl-cor:entryDetail', [
        item('gl-cor:lineNumber', c, lineNumber),
        group('gl-cor:account', [item('gl-cor:accountMainID', c, row.code), item('gl-cor:accountMainDescription', c, row.name)]),
        moneyItem('gl-cor:amount', c, amount),
        item('gl-cor:debitCreditCode', c, code),
        group('gl-cor:xbrlInfo', [item('gl-cor:xbrlInclude', c, 'period_change')]),
      ]);
    }),
  );
  const header = group('gl-cor:entryHeader', [item('gl-cor:qualifierEntry', c, 'standard'), ...details]);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<?xml-stylesheet type="text/xsl" href="${STYLESHEET.B}"?>\n` +
    `<edefter:berat ${ROOT_NAMESPACES}>${XBRL_OPEN}${contextBlock(c, input.entity.taxNumber, input.creationDate, segment)}${UNITS}` +
    `<gl-cor:accountingEntries>${documentInfo(kind, { ...input, comment })}${entityInformation(c, input.entity, year)}${header}</gl-cor:accountingEntries>` +
    `</xbrli:xbrl>${input.signatureValue ? `<ds:SignatureValue>${input.signatureValue}</ds:SignatureValue>` : ''}</edefter:berat>`
  );
}

/**
 * Defter raporu (DR): ayın bütün kebir parçalarının birleşimi; her ana hesap için borç ve alacak dönem içi toplamı ve
 * işlem sayısı (`documentApplyToNumber`). Tek parça ("000000"), bağlam "now", belge türü trialbalance.
 * @param {{ entity: BookEntity, period: string, uniqueId: string, creationDate: string, uuid: string, entries: NumberedEntry[] }} input
 */
export function reportXml(input) {
  const c = CONTEXT.DR;
  const { first, last, year } = edefterMonthBounds(input.period);
  /** @type {Map<string, { name: string, debit: bigint, credit: bigint, debitCount: number, creditCount: number }>} */
  const accounts = new Map();
  for (const entry of input.entries) {
    for (const line of entry.lines) {
      const row = accounts.get(line.mainCode) ?? { name: line.mainName, debit: 0n, credit: 0n, debitCount: 0, creditCount: 0 };
      if (line.debitCents > 0n) {
        row.debit += line.debitCents;
        row.debitCount += 1;
      } else {
        row.credit += line.creditCents;
        row.creditCount += 1;
      }
      accounts.set(line.mainCode, row);
    }
  }
  let lineNumber = 0;
  const details = [...accounts.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .flatMap(([code, row]) =>
      [
        ['D', row.debit, row.debitCount],
        ['C', row.credit, row.creditCount],
      ].map(([side, cents, count]) => {
        lineNumber += 1;
        return group('gl-cor:entryDetail', [
          item('gl-cor:lineNumber', c, lineNumber),
          group('gl-cor:account', [item('gl-cor:accountMainID', c, code), item('gl-cor:accountMainDescription', c, row.name)]),
          moneyItem('gl-cor:amount', c, centsText(/** @type {bigint} */ (cents))),
          item('gl-cor:debitCreditCode', c, side),
          item('gl-cor:documentApplyToNumber', c, count, { keepEmpty: true }),
          group('gl-cor:xbrlInfo', [item('gl-cor:xbrlInclude', c, 'period_change')]),
        ]);
      }),
    );
  const comment = `${spanText(first, last)} arası ${input.entity.title} Berat (Defter Raporu).`;
  const header = group('gl-cor:entryHeader', [item('gl-cor:qualifierEntry', c, 'standard'), ...details]);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<?xml-stylesheet type="text/xsl" href="${STYLESHEET.DR}"?>\n` +
    `<edefter:defterraporu ${ROOT_NAMESPACES}>${XBRL_OPEN}${contextBlock(c, input.entity.taxNumber, input.creationDate, { uuid: input.uuid })}${UNITS}` +
    `<gl-cor:accountingEntries>${documentInfo('DR', { ...input, start: first, end: last, comment })}${entityInformation(c, input.entity, year)}${header}</gl-cor:accountingEntries>` +
    `</xbrli:xbrl></edefter:defterraporu>`
  );
}

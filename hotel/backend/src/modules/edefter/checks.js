import { EDEFTER_PERIOD_STATUS_LABELS, edefterMonthBounds, edefterPeriodLabel, edefterShiftPeriod, isEdefterTaxNumber } from '@hotelos/hotel-contracts';

/**
 * e-Defter kontrol raporu (modül 49). Saf. GİB Schematron kurallarının (edefter_yevmiye.sch, edefter_kebir.sch,
 * edefter_berat.sch, edefter_rapor.sch) bizim veriden doğabilecek ihlalleri **üretimden önce** Türkçe açıklama ve
 * düzeltme yoluyla çıkar; ayrıca Teknik Kılavuz'un yazılıma koyduğu kısıtlar (ay atlanmaz, gönderilmiş ay yeniden
 * oluşturulmaz, boş ay defteri olmaz, ay bitmeden defter yok).
 *
 * Hata varsa defter oluşturulmaz; uyarı oluşturmayı durdurmaz.
 *
 * @typedef {{ level: 'ERROR' | 'WARNING', code: string, message: string, hint: string | null, ref?: string | null }} CheckItem
 */

const SETTINGS_HINT = 'Genel muhasebe → e-Defter → Ayarlar';

/**
 * Defter sahibi bilgileri (documentInfo / entityInformation kuralları).
 * @param {import('./xbrl.js').BookEntity} entity @returns {CheckItem[]}
 */
export function checkEntity(entity) {
  /** @type {CheckItem[]} */
  const items = [];
  const error = (code, message, hint = SETTINGS_HINT) => items.push({ level: 'ERROR', code, message, hint });
  if (!isEdefterTaxNumber(entity.taxNumber)) error('ENTITY_TAX_NUMBER', 'Defter sahibinin VKN (10 hane) ya da TCKN (11 hane) numarası yok ya da hatalı (xbrli:identifier).');
  if (!entity.title || entity.title.trim().length < 2) error('ENTITY_TITLE', entity.taxNumber?.length === 11 ? 'Defter sahibinin adı soyadı yazılmamış ("Adı Soyadı", en az 2 karakter).' : 'Kurum unvanı yazılmamış ("Kurum Unvanı", ticaret sicilindeki gibi kısaltmasız).');
  if (!entity.phone) error('ENTITY_PHONE', 'İşletme telefonu zorunlu (gl-bus:phoneNumber).');
  if (!entity.email) error('ENTITY_EMAIL', 'İşletme e-posta adresi zorunlu (gl-bus:entityEmailAddress).');
  const address = [
    ['buildingNumber', 'bina / kapı no'],
    ['street', 'cadde'],
    ['city', 'şehir'],
    ['postalCode', 'posta kodu'],
    ['country', 'ülke'],
  ].filter(([field]) => !entity[field]);
  if (address.length) error('ENTITY_ADDRESS', `Adreste eksik: ${address.map(([, label]) => label).join(', ')} (gl-bus:organizationAddress).`);
  if (!entity.naceCode) error('ENTITY_NACE', 'Faaliyet konusunun NACE kodu zorunlu (gl-bus:businessDescription; konaklama için ör. 55.10.02).');
  if (!entity.sourceApplication) error('ENTITY_SOURCE_APPLICATION', 'Kaynak uygulama adı boş olamaz (gl-bus:sourceApplication).');
  if (entity.accountants.length === 0) error('ENTITY_ACCOUNTANT', 'En az bir SM / SMMM / YMM bilgisi zorunlu (gl-bus:accountantInformation: adı ve sözleşme bilgisi).');
  entity.accountants.forEach((accountant, index) => {
    if (!accountant.name?.trim()) error('ENTITY_ACCOUNTANT', `${index + 1}. meslek mensubunun adı boş.`);
    if (!accountant.engagement?.trim()) error('ENTITY_ACCOUNTANT', `${index + 1}. meslek mensubunun sözleşme bilgisi boş ("SMMM sözleşmesi, 2026-01-01, M10120").`);
  });
  if (!entity.website) items.push({ level: 'WARNING', code: 'ENTITY_WEBSITE', message: 'Web sitesi boş; öğe boş yazılır (GİB öğenin varlığını ister, değerini zorunlu tutmaz).', hint: SETTINGS_HINT });
  if (!entity.creatorName) items.push({ level: 'WARNING', code: 'ENTITY_CREATOR', message: 'Defteri oluşturan kişinin adı boş (gl-bus:creator).', hint: SETTINGS_HINT });
  return items;
}

/**
 * Ay kısıtları.
 * @param {{ period: string, today: string, lockedThrough: string | null, startPeriod: string | null,
 *   previousStatus: string | null, currentStatus: string | null, entryCount: number, unposted: number }} input
 * @returns {CheckItem[]}
 */
export function checkPeriod(input) {
  /** @type {CheckItem[]} */
  const items = [];
  const { last } = edefterMonthBounds(input.period);
  const label = edefterPeriodLabel(input.period);
  const error = (code, message, hint) => items.push({ level: 'ERROR', code, message, hint });
  if (!input.startPeriod) error('START_PERIOD', 'e-Defter başlangıç ayı seçilmemiş.', SETTINGS_HINT);
  else if (input.period < input.startPeriod) error('BEFORE_START', `${label}, e-Defter başlangıcından (${edefterPeriodLabel(input.startPeriod)}) önce.`, null);
  if (input.today <= last) error('MONTH_OPEN', `${label} henüz bitmedi. Ay bitmeden (kıst dönem) defter oluşturulmaz.`, null);
  if (!input.lockedThrough || input.lockedThrough < last) {
    error('PERIOD_NOT_LOCKED', `${label} dönem kilidiyle kapatılmamış: kilit ${last} gününü kapsamalı. Kilitsiz ay değişebilir; defter fişlerle tutarsız kalır.`, 'Genel muhasebe → Ayarlar → Dönem kilidi');
  }
  if (input.startPeriod && input.period > input.startPeriod && input.previousStatus !== 'BERAT_RECEIVED') {
    const previous = edefterShiftPeriod(input.period, -1);
    error('PREVIOUS_MONTH', `Önceki ayın (${edefterPeriodLabel(previous)}) beratı alınmamış (durum: ${EDEFTER_PERIOD_STATUS_LABELS[input.previousStatus ?? 'NOT_GENERATED']}). GİB kuralı: ay atlanmaz.`, null);
  }
  if (input.currentStatus && !['GENERATED', 'FAILED'].includes(input.currentStatus)) {
    error('ALREADY_SENT', `${label} defteri GİB'e gönderilmiş (${EDEFTER_PERIOD_STATUS_LABELS[input.currentStatus]}); yeniden oluşturulamaz.`, null);
  }
  if (input.entryCount === 0) error('EMPTY_MONTH', `${label} içinde yevmiye fişi yok. GİB bütün ayın boş defter olarak oluşturulmasına izin vermez.`, 'Genel muhasebe → Yevmiye');
  if (input.unposted > 0) {
    items.push({ level: 'WARNING', code: 'UNPOSTED', message: `Fişlenmemiş ${input.unposted} ön muhasebe hareketi var. Kilitli aya düşemez; fişlenince kilit sonrasındaki ilk güne yazılır.`, hint: 'Genel muhasebe → Ayarlar → Eşitle' });
  }
  return items;
}

/**
 * Fiş kuralları (entryHeader / entryDetail Schematron karşılıkları).
 * @param {import('./xbrl.js').BookEntry[]} entries @param {string} period @returns {CheckItem[]}
 */
export function checkEntries(entries, period) {
  /** @type {CheckItem[]} */
  const items = [];
  const { first, last } = edefterMonthBounds(period);
  const error = (ref, code, message, hint = null) => items.push({ level: 'ERROR', code, message, hint, ref });
  let previousDate = '';
  for (const entry of entries) {
    const ref = entry.number;
    if (entry.date < first || entry.date > last) error(ref, 'ENTRY_DATE', `${ref}: tarih (${entry.date}) dönem dışında.`);
    if (entry.date < previousDate) error(ref, 'ENTRY_ORDER', `${ref}: yevmiye tarihe göre sıralı olmalı.`);
    previousDate = entry.date;
    if (!entry.enteredBy || entry.enteredBy.trim().length < 2) error(ref, 'ENTRY_CREATOR', `${ref}: girişi yapanın adı en az 2 karakter olmalı (gl-cor:enteredBy).`);
    if (entry.lines.length < 2) error(ref, 'ENTRY_LINES', `${ref}: yevmiye maddesinde en az iki satır olmalı.`);
    let debit = 0n;
    let credit = 0n;
    for (const line of entry.lines) {
      debit += line.debitCents;
      credit += line.creditCents;
      if ((line.debitCents > 0n) === (line.creditCents > 0n) || line.debitCents < 0n || line.creditCents < 0n) {
        error(ref, 'LINE_SIDE', `${ref}: ${line.code} satırında borç ya da alacaktan yalnız biri sıfırdan büyük olmalı (gl-cor:amount > 0).`);
      }
      if (!/^[0-9]{3,4}$/.test(line.mainCode)) error(ref, 'ACCOUNT_MAIN', `${ref}: ${line.code} hesabının ana hesap kodu 3–4 haneli sayı değil (gl-cor:accountMainID).`, 'Genel muhasebe → Hesap planı');
      if (!line.code.startsWith(line.mainCode)) error(ref, 'ACCOUNT_SUB', `${ref}: alt hesap kodu ${line.code} ana hesap koduyla başlamıyor.`, 'Genel muhasebe → Hesap planı');
      if (!line.mainName) error(ref, 'ACCOUNT_NAME', `${ref}: ${line.mainCode} ana hesabının adı boş.`, 'Genel muhasebe → Hesap planı');
    }
    if (debit !== credit) error(ref, 'ENTRY_BALANCE', `${ref}: borç toplamı alacak toplamına eşit değil.`);
    const document = entry.document;
    if (document) {
      if (!document.number?.trim() || !document.date) error(ref, 'DOCUMENT', `${ref}: belge türü "${document.type}" için belge numarası ve tarihi zorunlu.`);
      if (document.type === 'other' && !document.description?.trim()) error(ref, 'DOCUMENT', `${ref}: belge türü "other" için belge türü açıklaması zorunlu.`);
    }
  }
  return items;
}

/** Bütün maddeleri birleştirir: önce hatalar. @param {CheckItem[][]} lists */
export function checkReport(...lists) {
  const items = lists.flat();
  const errors = items.filter((item) => item.level === 'ERROR');
  return { ok: errors.length === 0, errors, warnings: items.filter((item) => item.level === 'WARNING') };
}

/**
 * Misafirin iletişim formu (107, paket C): kart → form → sözleşme gövdesi ve sıra işlemleri. Satırların `key`'i yalnız
 * ekran içindir (sıra değişince yazılan metin yanlış satıra kaymasın), sunucuya gitmez.
 */

const text = (value) => value ?? '';
const rowKey = () => crypto.randomUUID();
const ADDRESS_TEXTS = Object.freeze(['companyName', 'taxOffice', 'taxNumber', 'street', 'district', 'city', 'postalCode', 'country']);

/** @param {any} guest misafir kartı */
export function contactsForm(guest) {
  const list = (rows) => rows.map((row) => ({ key: rowKey(), value: row.value, label: text(row.label) }));
  return {
    phone: text(guest.phone),
    email: text(guest.email),
    phones: list(guest.phones),
    emails: list(guest.emails),
    addresses: guest.addresses.map((row) => ({ key: row.id, id: row.id, kind: row.kind, toCompany: Boolean(row.companyName), ...Object.fromEntries(ADDRESS_TEXTS.map((field) => [field, text(row[field])])) })),
    isContactPerson: guest.isContactPerson,
    company: text(guest.company),
    jobTitle: text(guest.jobTitle),
  };
}

/** Yeni adres: ilki ev, sonrakiler fatura olarak açılır. @param {any[]} addresses */
export function blankAddress(addresses) {
  return { key: rowKey(), id: null, kind: addresses.length === 0 ? 'HOME' : 'BILLING', toCompany: false, ...Object.fromEntries(ADDRESS_TEXTS.map((field) => [field, ''])), country: 'TR' };
}

const filled = (row) => row.value.trim() !== '';

/**
 * @param {ReturnType<typeof contactsForm>} form @param {string} expectedUpdatedAt kartın sürümü
 */
export function contactsBody(form, expectedUpdatedAt) {
  const list = (rows) => rows.filter(filled).map(({ value, label }) => ({ value, label }));
  return {
    expectedUpdatedAt,
    phone: form.phone,
    email: form.email,
    phones: list(form.phones),
    emails: list(form.emails),
    // Şirket kutusu kaldırıldıysa ünvan ve vergi bilgisi gönderilmez.
    addresses: form.addresses.map(({ key: _key, toCompany, ...row }) => (toCompany ? row : { ...row, companyName: '', taxOffice: '', taxNumber: '' })),
    isContactPerson: form.isContactPerson,
    company: form.company,
    jobTitle: form.jobTitle,
  };
}

/**
 * "Fatura şirkete kesilsin" seçili ama ünvanı yazılmamış adresler. Sunucu bunu göremez (kutu gönderilmez): uyarılmazsa
 * fatura sessizce kişiye kesilirdi.
 * @param {ReturnType<typeof contactsForm>} form @returns {string[]} hatalı alanların yolu
 */
export const missingLegalNames = (form) => form.addresses.flatMap((row, index) => (row.toCompany && !row.companyName.trim() ? [`addresses.${index}.companyName`] : []));

/** Satırın gönderilen listedeki sırası: boş satırlar gönderilmediği için hata yolu ona göre gelir. @param {any[]} rows @param {number} index */
export const sentIndexOf = (rows, index) => rows.slice(0, index).filter(filled).length;

/** @template T @param {T[]} rows @param {number} index @param {number} step @returns {T[]} */
export function moveItem(rows, index, step) {
  const target = index + step;
  if (target < 0 || target >= rows.length) return rows;
  const next = [...rows];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/**
 * Ek numarayı (e-postayı) asıl yapar; eski asıl onun yerine ek olarak geçer.
 * @param {any} form @param {'phone' | 'email'} kind @param {number} index
 */
export function makePrimary(form, kind, index) {
  const list = kind === 'phone' ? 'phones' : 'emails';
  const chosen = form[list][index];
  const previous = form[kind].trim();
  const rows = previous
    ? form[list].map((row, at) => (at === index ? { key: row.key, value: previous, label: '' } : row))
    : form[list].filter((_, at) => at !== index);
  return { [kind]: chosen.value, [list]: rows };
}

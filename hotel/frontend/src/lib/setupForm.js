import { normalizeDecimalInput, parseRoomRanges, SETUP_MAX_ROOMS, setupOpensRooms, setupTemplate } from '@hotelos/hotel-contracts';

/**
 * Kurulum sihirbazının form mantığı (modül 105): şablondan varsayılan değerler, kayıtlı taslağın üstüne bindirme, adım
 * yüklerinin kurulması. Saf fonksiyonlar — ekran yalnız bunları çağırır.
 */

/** Yılın son çeyreğinde kurulan otel sezonları bir sonraki yıl için kurar. */
const NEXT_YEAR_FROM_MONTH = 9;

/** @param {Date} [now] */
export function defaultSetupYear(now = new Date()) {
  return now.getMonth() >= NEXT_YEAR_FROM_MONTH ? now.getFullYear() + 1 : now.getFullYear();
}

/**
 * @param {Record<string, any>} template şablon (`setupTemplate`)
 * @param {number} year
 * @param {{ name?: string, address?: string | null, phone?: string | null, email?: string | null, timezone?: string, currency?: string } | null} [current]
 *   tesisin mevcut bilgileri (zincirden açılan otel adıyla, para birimiyle gelir; sihirbaz bunları sıfırlamasın)
 */
export function defaultsFor(template, year, current = null) {
  return {
    HOTEL: {
      name: text(current?.name),
      address: text(current?.address),
      phone: text(current?.phone),
      email: text(current?.email),
      timezone: current?.timezone ?? 'Europe/Istanbul',
      currency: current?.currency ?? 'TRY',
      checkInTime: template.checkInTime,
      checkOutTime: template.checkOutTime,
    },
    ROOMS: {
      roomTypes: template.roomTypes.map((type) => ({ code: type.code, name: type.name, capacityAdults: type.capacityAdults, capacityChildren: type.capacityChildren, basePrice: String(type.basePrice) })),
      groups: [],
    },
    SEASONS: { year, seasons: template.seasons.map((season) => ({ ...season })) },
    USERS: { users: [] },
    MODULES: { modules: [...template.suggestedModules] },
  };
}

const text = (value) => (value === null || value === undefined ? '' : String(value));

/**
 * Kayıtlı taslağı varsayılanın üstüne bindirir (sunucudaki `null` alanlar kutuda boş metin olur).
 * @param {Record<string, any>} template
 * @param {Record<string, any>} draft oturumun taslağı
 * @param {number} year
 * @param {Parameters<typeof defaultsFor>[2]} [current] tesisin mevcut bilgileri
 */
export function hydrateForm(template, draft, year, current = null) {
  const form = defaultsFor(template, year, current);
  if (draft.HOTEL) {
    const saved = draft.HOTEL;
    form.HOTEL = { ...form.HOTEL, ...saved, address: text(saved.address), phone: text(saved.phone), email: text(saved.email) };
  }
  if (draft.ROOMS) {
    form.ROOMS = {
      roomTypes: draft.ROOMS.roomTypes.map((type) => ({ ...type, basePrice: text(type.basePrice) })),
      groups: draft.ROOMS.groups.map((group) => ({ roomTypeCode: group.roomTypeCode, range: group.range, floor: text(group.floor) })),
    };
  }
  if (draft.SEASONS) form.SEASONS = { year: draft.SEASONS.year, seasons: draft.SEASONS.seasons.map((season) => ({ ...season, multiplier: text(season.multiplier) })) };
  if (draft.USERS) form.USERS = { users: draft.USERS.users.map((user) => ({ ...user })) };
  if (draft.MODULES) form.MODULES = { modules: [...draft.MODULES.modules] };
  return form;
}

/**
 * Bir adımın sunucuya giden gövdesi.
 * @param {string} step
 * @param {ReturnType<typeof defaultsFor>} form
 * @param {string | null} templateKey
 */
export function stepPayload(step, form, templateKey) {
  switch (step) {
    case 'TYPE':
      return { templateKey };
    case 'HOTEL':
      return { ...form.HOTEL };
    case 'ROOMS':
      return {
        roomTypes: form.ROOMS.roomTypes.map((type) => ({
          code: type.code,
          name: type.name,
          capacityAdults: Number(type.capacityAdults),
          capacityChildren: Number(type.capacityChildren),
          basePrice: normalizeDecimalInput(type.basePrice),
        })),
        // Yurt / marinada numara gitmez: yataklar ve bağlama yerleri kendi ekranında açılır.
        groups: setupOpensRooms(setupTemplate(templateKey)?.vertical ?? 'HOTEL')
          ? form.ROOMS.groups
              .filter((group) => group.range.trim() !== '')
              .map((group) => ({ roomTypeCode: group.roomTypeCode, range: group.range, ...(String(group.floor).trim() !== '' ? { floor: Number(group.floor) } : {}) }))
          : [],
      };
    case 'SEASONS':
      return { year: Number(form.SEASONS.year), seasons: form.SEASONS.seasons.map((season) => ({ ...season, multiplier: String(season.multiplier).replace(',', '.') })) };
    case 'USERS':
      return { users: form.USERS.users.filter((user) => user.name.trim() !== '' || user.email.trim() !== '') };
    case 'MODULES':
      return { modules: form.MODULES.modules };
    default:
      throw new Error(`Girdi adımı değil: ${step}`);
  }
}

/**
 * Excel'den yapıştırılan satırları oda gruplarına çevirir. Her satır: `numara <TAB> oda tipi kodu [<TAB> kat]` (tab, noktalı
 * virgül ya da virgül ayırıcı; ilk satır başlıksa atlanır). Aynı tip + kat bir grupta toplanır. Hatalı satırda hiçbir şey
 * döndürülmez: kullanıcı satır numarasıyla hatayı düzeltip yeniden yapıştırır.
 *
 * @param {string} text
 * @param {readonly string[]} typeCodes tanımlı oda tipi kodları (büyük harf)
 * @returns {{ groups: { roomTypeCode: string, range: string, floor: string }[], count: number, error: string | null }}
 */
export function groupsFromPaste(text, typeCodes) {
  const fail = (error) => ({ groups: [], count: 0, error });
  const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return fail('Yapıştırılacak satır yok');

  const byKey = new Map();
  const seen = new Set();
  let total = 0;
  for (const [index, line] of lines.entries()) {
    const [number = '', code = '', floor = ''] = line.split(/\t|;|,/).map((cell) => cell.trim());
    if (!/^[A-Za-z]*\d+$/.test(number)) {
      if (index === 0) continue;
      return fail(`Satır ${index + 1}: geçersiz oda numarası "${number}"`);
    }
    const type = code.toUpperCase();
    if (!typeCodes.includes(type)) return fail(`Satır ${index + 1}: tanımsız oda tipi "${code}"`);
    if (floor !== '' && !/^-?\d{1,3}$/.test(floor)) return fail(`Satır ${index + 1}: kat sayı olmalı`);
    if (seen.has(number)) return fail(`Satır ${index + 1}: oda numarası tekrar ediyor (${number})`);
    seen.add(number);
    total += 1;
    if (total > SETUP_MAX_ROOMS) return fail(`En fazla ${SETUP_MAX_ROOMS} oda yapıştırılabilir`);
    const key = `${type}|${floor}`;
    byKey.set(key, [...(byKey.get(key) ?? []), number]);
  }
  if (total === 0) return fail('Yapıştırılacak oda satırı yok');
  const groups = [...byKey].map(([key, numbers]) => {
    const [roomTypeCode, floor] = key.split('|');
    return { roomTypeCode, range: numbers.join(', '), floor };
  });
  return { groups, count: total, error: null };
}

/**
 * Oda gruplarının toplam oda sayısı (canlı önizleme). İlk hatalı aralıkta hata metni döner.
 * @param {{ range: string, floor?: string | number }[]} groups
 */
export function roomCountOf(groups) {
  let count = 0;
  for (const group of groups) {
    if (group.range.trim() === '') continue;
    const floor = String(group.floor ?? '').trim();
    const parsed = parseRoomRanges(group.range, floor === '' ? {} : { floor: Number(floor) });
    if (parsed.error) return { count: 0, error: parsed.error };
    count += parsed.rooms.length;
  }
  return { count, error: null };
}

/**
 * Önerilen modüller; kiracı kendi kurulumunda lisansının dışına çıkamaz, platform kurulumunda (`licensed === null`) hepsi.
 * @param {Record<string, any>} template
 * @param {readonly string[] | null} licensed
 */
export function suggestedModulesFor(template, licensed) {
  return licensed === null ? [...template.suggestedModules] : template.suggestedModules.filter((key) => licensed.includes(key));
}

export { setupTemplate };

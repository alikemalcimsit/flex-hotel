import { parseRoomRanges, setupTemplate } from '@hotelos/hotel-contracts';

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
 */
export function defaultsFor(template, year) {
  return {
    HOTEL: { name: '', address: '', phone: '', email: '', timezone: 'Europe/Istanbul', currency: 'TRY', checkInTime: template.checkInTime, checkOutTime: template.checkOutTime },
    ROOMS: {
      roomTypes: template.roomTypes.map((type) => ({ code: type.code, name: type.name, capacityAdults: type.capacityAdults, capacityChildren: type.capacityChildren, basePrice: String(type.basePrice) })),
      groups: [],
    },
    SEASONS: { year, seasons: template.seasons.map((season) => ({ ...season })) },
    MODULES: { modules: [...template.suggestedModules] },
  };
}

const text = (value) => (value === null || value === undefined ? '' : String(value));

/**
 * Kayıtlı taslağı varsayılanın üstüne bindirir (sunucudaki `null` alanlar kutuda boş metin olur).
 * @param {Record<string, any>} template
 * @param {Record<string, any>} draft oturumun taslağı
 * @param {number} year
 */
export function hydrateForm(template, draft, year) {
  const form = defaultsFor(template, year);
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
          basePrice: String(type.basePrice).replace(',', '.'),
        })),
        groups: form.ROOMS.groups
          .filter((group) => group.range.trim() !== '')
          .map((group) => ({ roomTypeCode: group.roomTypeCode, range: group.range, ...(String(group.floor).trim() !== '' ? { floor: Number(group.floor) } : {}) })),
      };
    case 'SEASONS':
      return { year: Number(form.SEASONS.year), seasons: form.SEASONS.seasons.map((season) => ({ ...season, multiplier: String(season.multiplier).replace(',', '.') })) };
    case 'MODULES':
      return { modules: form.MODULES.modules };
    default:
      throw new Error(`Girdi adımı değil: ${step}`);
  }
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

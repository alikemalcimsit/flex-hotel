import { MODULE_KEYS, dependentsOf, effectiveModules, getModule, isCoreModule, moduleClosure } from '@hotelos/hotel-contracts';

/**
 * Paket / lisans ekranlarının saf mantığı (modül 72): kategoriler, durum etiketleri, bağımlılık yardımcıları.
 * React yok; testte yüklenir. FİYAT yoktur: paket = hangi modüllerin açık olduğu.
 */

/** Ekranda modüllerin gruplandığı kategoriler (sıra = gösterim sırası). Çekirdek ayrı grup. */
export const MODULE_CATEGORIES = Object.freeze(['core', 'guest', 'operations', 'sales', 'fnb', 'finance', 'people', 'platform', 'vertical']);

const CATEGORY_OF = Object.freeze({
  messaging: 'guest', 'conversational-booking': 'guest', 'guest-portal': 'guest', surveys: 'guest', reviews: 'guest', loyalty: 'guest',
  housekeeping: 'operations', extras: 'operations', maintenance: 'operations', 'lost-items': 'operations', spa: 'operations', devices: 'operations', kbs: 'operations',
  reports: 'sales', budget: 'sales', agencies: 'sales', promotions: 'sales', 'booking-engine': 'sales', 'channel-manager': 'sales',
  'dynamic-pricing': 'sales', 'agency-bonus': 'sales', 'sales-crm': 'sales', banquet: 'sales',
  recipes: 'fnb', pos: 'fnb', stock: 'fnb', purchasing: 'fnb',
  invoicing: 'finance', accounting: 'finance', ledger: 'finance', 'accounting-export': 'finance', 'payment-gateway': 'finance', assets: 'finance',
  personnel: 'people', hr: 'people',
  integrations: 'platform', chain: 'platform',
  apartment: 'vertical', dormitory: 'vertical', timeshare: 'vertical', marina: 'vertical', clinic: 'vertical',
});

/** @param {string} key modül anahtarı @returns {string} kategori kimliği (bilinmeyen: `operations`) */
export function categoryOf(key) {
  if (isCoreModule(key)) return 'core';
  return CATEGORY_OF[key] ?? 'operations';
}

/** Kategorisi tanımsız lisanslanabilir modül anahtarları (test bunun boş olmasını ister). */
export const uncategorizedModuleKeys = () => MODULE_KEYS.filter((key) => !isCoreModule(key) && !(key in CATEGORY_OF));

/**
 * Modülleri kategoriye göre gruplar; boş grup atılır, grup içi sıra korunur.
 * @template {{ key: string }} M
 * @param {readonly M[]} modules
 * @returns {Array<{ category: string, modules: M[] }>}
 */
export function groupModules(modules) {
  const groups = new Map(MODULE_CATEGORIES.map((category) => [category, []]));
  for (const module of modules) groups.get(categoryOf(module.key))?.push(module);
  return MODULE_CATEGORIES.map((category) => ({ category, modules: groups.get(category) })).filter((group) => group.modules.length > 0);
}

/* ─────────────── Durum ─────────────── */

/** Efektif durum → rozet tonu. */
const STATE_TONE = Object.freeze({ LEGACY: 'info', TRIAL: 'warning', ACTIVE: 'success', NOT_STARTED: 'neutral', EXPIRED: 'danger', SUSPENDED: 'danger', CANCELLED: 'neutral' });

/**
 * Otel tarafı durum rozeti: `license.state` (hesaplanan) → sözlük anahtarı + ton.
 * @param {{ state?: string } | null | undefined} license
 * @returns {{ key: string, tone: string }}
 */
export function licenseStateView(license) {
  const state = license?.state && license.state in STATE_TONE ? license.state : 'LEGACY';
  return { key: `license.state.${state}`, tone: STATE_TONE[state] };
}

/**
 * Kalan gün metni için anahtar + değişken. Bitiş yoksa `null` (süresiz).
 * @param {{ daysLeft?: number | null, endsAt?: string | null, full?: boolean } | null | undefined} license
 * @returns {{ key: string, vars: { days: number } } | null}
 */
export function daysLeftView(license) {
  if (!license?.endsAt) return null;
  const days = license.daysLeft;
  if (typeof days !== 'number') return null;
  if (days < 0 || license.full === false) return { key: 'license.days.ended', vars: { days: Math.abs(days) } };
  if (days === 0) return { key: 'license.days.today', vars: { days: 0 } };
  return { key: 'license.days.left', vars: { days } };
}

/** "Bitiş yaklaşıyor" uyarısı için eşik (gün). */
export const LICENSE_WARN_DAYS = 7;

/** @param {{ daysLeft?: number | null, full?: boolean } | null | undefined} license */
export const isLicenseEndingSoon = (license) => license?.full !== false && typeof license?.daysLeft === 'number' && license.daysLeft <= LICENSE_WARN_DAYS;

/* ─────────────── Bağımlılık yardımcıları (paket / abonelik seçici) ─────────────── */

/**
 * Bir modül işaretlenince bağımlılıklarıyla birlikte eklenir (çekirdek yazılmaz — pakette çekirdek tutulmaz).
 * @param {readonly string[]} selected @param {string} key
 * @returns {{ next: string[], added: string[] }} `added`: kullanıcının işaretlediği dışında otomatik eklenenler
 */
export function addWithDependencies(selected, key) {
  const before = new Set(selected);
  const next = moduleClosure([...selected, key]).filter((candidate) => !isCoreModule(candidate));
  const added = next.filter((candidate) => !before.has(candidate) && candidate !== key);
  return { next, added };
}

/**
 * Bir modülün işareti kaldırılırken ona dayanan, seçili modüller. `cascade` doğruysa onlar da kaldırılır.
 * @param {readonly string[]} selected @param {string} key
 * @returns {{ dependents: string[], next: string[] }} `next`: yalnız `key` kaldırılmış hali değil, bağımlıları da kaldırılmış hali
 */
export function removeWithDependents(selected, key) {
  const dependents = dependentsOf(key, selected);
  const drop = new Set([key, ...dependents]);
  return { dependents, next: selected.filter((candidate) => !drop.has(candidate)) };
}

/**
 * "X için Y gerekir" satırları: modülün doğrudan bağımlılıkları (çekirdek hariç değil — hepsi gösterilir).
 * @param {string} key @returns {string[]}
 */
export function dependencyKeys(key) {
  return [...(getModule(key)?.dependsOn ?? [])];
}

/** Aboneliğin / paketin modül kümesi → görünen etkin kümeye. */
export const effectiveOf = ({ packageModules = [], extraModules = [], removedModules = [] }) => effectiveModules({ packageModules, extraModules, removedModules });

/**
 * Yeni etkin küme eskisine göre hangi modülleri kaybediyor?
 * @param {readonly string[]} before @param {readonly string[]} after @returns {string[]}
 */
export function lostModules(before, after) {
  const kept = new Set(after);
  return before.filter((key) => !kept.has(key) && !isCoreModule(key));
}

/** @param {readonly string[]} before @param {readonly string[]} after @returns {string[]} */
export function gainedModules(before, after) {
  const had = new Set(before);
  return after.filter((key) => !had.has(key) && !isCoreModule(key));
}

/** Bu durumlarda otel yalnız çekirdek modülleri kullanır. */
const CORE_ONLY_STATUSES = new Set(['SUSPENDED', 'CANCELLED']);

/**
 * Kaydetmeden önce onay gerekir mi, ve otel neyi kaybedecek?
 *
 * - Askıya alma / iptal: otelin şu an kullandığı bütün çekirdek dışı modüller gider (`STATUS`).
 * - Modül kaybı: otel şu an tam lisanslıysa (etkin, deneme ya da eski kayıt) ve yeni küme bir modülü kaldırıyorsa (`MODULES`).
 * - Şu an zaten kapalı (askıda, süresi dolmuş) otelde kayıp yoktur; onay istenmez.
 *
 * @param {{ previousStatus: string | null, nextStatus: string, previousEffective: readonly string[], nextEffective: readonly string[], previousFull?: boolean }} input
 *   `previousStatus`: kayıtlı abonelik durumu (`null` = abonelik yok, eski kayıt); `previousFull`: lisans şu an tam mı (`license.full`)
 * @returns {{ required: boolean, reason: 'STATUS' | 'MODULES' | null, lost: string[] }}
 */
export function saveImpact({ previousStatus, nextStatus, previousEffective, nextEffective, previousFull = true }) {
  if (!previousFull) return { required: false, reason: null, lost: [] };
  if (CORE_ONLY_STATUSES.has(nextStatus) && previousStatus !== nextStatus) {
    const lost = lostModules(previousEffective, []);
    return { required: lost.length > 0, reason: lost.length > 0 ? 'STATUS' : null, lost };
  }
  const lost = lostModules(previousEffective, nextEffective);
  return { required: lost.length > 0, reason: lost.length > 0 ? 'MODULES' : null, lost };
}

/**
 * 422 `details.problems` → modül anahtarına göre ilk mesaj (seçicide satır satır göstermek için).
 * @param {unknown} details @returns {Record<string, string>}
 */
export function problemsByModule(details) {
  const problems = Array.isArray(details?.problems) ? details.problems : [];
  const map = {};
  for (const problem of problems) {
    if (problem?.module && !(problem.module in map)) map[problem.module] = String(problem.message ?? problem.code ?? '');
  }
  return map;
}

/** @param {unknown} details @returns {Array<{ code: string, module: string, missing?: string[], message: string }>} */
export const problemList = (details) => (Array.isArray(details?.problems) ? details.problems : []);

/* ─────────────── Biçim yardımcıları ─────────────── */

/**
 * ISO tarih / zaman → `<input type="date">` değeri (YYYY-AA-GG, UTC).
 * @param {string | null | undefined} value
 */
export function toDateInput(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/** Boş metin → `null`. @param {string} value */
export const emptyToNull = (value) => (value && value.trim() ? value.trim() : null);

/** Aynı kümeyi katalog sırasına dizer. @param {Iterable<string>} keys */
export function inCatalogOrder(keys) {
  const set = new Set(keys);
  return MODULE_KEYS.filter((key) => set.has(key));
}

/**
 * Modülün görünen adı: Türkçede `name`, diğer dillerde `nameEn` (katalogda yalnız bu iki ad var).
 * @param {{ name: string, nameEn?: string } | undefined} module @param {string} locale @param {string} [fallback]
 */
export function moduleLabel(module, locale, fallback = '') {
  if (!module) return fallback;
  return locale === 'tr' ? module.name : module.nameEn || module.name;
}

import { isCoreModule } from '@hotelos/hotel-contracts';

/**
 * Lisans (modül 72): oturumdaki açık modül listesinin saf tarafı (React / Vite yok; testte de yüklenir).
 *
 * `modules`: otelin açık modül anahtarları; `null` / `undefined` = oturum henüz bilmiyor (eski kayıtlı oturum) → hepsi açık sayılır.
 * Sunucu lisanssız modülün uçlarını zaten 403 ile reddeder; arayüz yalnız menüyü gizler.
 */

/** @type {readonly string[] | null} */
let current = null;

/** Oturum deposu her değişimde çağırır: menü fonksiyonları (`layout/navigation.js`) istek anında buradan okur. @param {readonly string[] | null | undefined} modules */
export function setLicensedModules(modules) {
  current = Array.isArray(modules) ? modules : null;
}

export const getLicensedModules = () => current;

/**
 * @param {readonly string[] | null | undefined} modules
 * @param {string} key
 */
export function hasModuleKey(modules, key) {
  if (!Array.isArray(modules)) return true;
  return isCoreModule(key) || modules.includes(key);
}

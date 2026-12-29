/**
 * Bu telefonda bildirimin durumu (modül 73) — saf karar; tarayıcıya dokunan kısım `push.js`'te.
 */

export const PUSH = Object.freeze({
  /** Henüz bilinmiyor (sunucu cevabı bekleniyor). */
  LOADING: 'LOADING',
  /** Sunucuda kurulu değil. */
  UNAVAILABLE: 'UNAVAILABLE',
  /** iPhone: önce ana ekrana eklenmeli; Safari sekmesinde bildirim yoktur. */
  NEEDS_INSTALL: 'NEEDS_INSTALL',
  /** Tarayıcı bildirimi hiç desteklemiyor. */
  UNSUPPORTED: 'UNSUPPORTED',
  /** Kişi tarayıcıda izni kapatmış; yeniden sorulamaz, telefonun ayarlarından açılır. */
  DENIED: 'DENIED',
  OFF: 'OFF',
  ON: 'ON',
});

/**
 * @param {{
 *   isSupported: boolean, needsInstall: boolean, permission: string | null,
 *   deviceEndpoint: string | null | undefined, server: { available: boolean, endpoint: string | null } | undefined,
 * }} input `deviceEndpoint`: tarayıcıdaki kayıt (`undefined` = henüz okunmadı)
 * @returns {string}
 */
export function pushStateOf({ isSupported, needsInstall, permission, deviceEndpoint, server }) {
  if (server && !server.available) return PUSH.UNAVAILABLE;
  if (needsInstall) return PUSH.NEEDS_INSTALL;
  if (!isSupported) return PUSH.UNSUPPORTED;
  if (permission === 'denied') return PUSH.DENIED;
  if (!server || deviceEndpoint === undefined) return PUSH.LOADING;
  // İkisi de aynı adresi bilmeli: çıkış yapılıp girilmişse sunucuda kayıt yoktur, tarayıcı adresi yenilediyse eskidir.
  return permission === 'granted' && deviceEndpoint && deviceEndpoint === server.endpoint ? PUSH.ON : PUSH.OFF;
}

/** Bu tarayıcıda bildirimi açan kişi: aynı telefona başka biri girince onun adına kendiliğinden açılmaz. */
const OWNER_KEY = 'hotelos.push.owner';

/** @param {Storage} storage */
export const pushOwner = (storage) => ({
  read: () => {
    try {
      return storage.getItem(OWNER_KEY);
    } catch {
      return null;
    }
  },
  /** @param {string | null} userId */
  write: (userId) => {
    try {
      if (userId) storage.setItem(OWNER_KEY, userId);
      else storage.removeItem(OWNER_KEY);
    } catch {
      // Depo kapalıysa yalnız kendiliğinden yenileme çalışmaz.
    }
  },
});

/** base64url açık anahtar → tarayıcının istediği bayt dizisi. @param {string} text */
export function keyBytes(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** @param {ArrayBuffer | null | undefined} current @param {Uint8Array} wanted */
export function sameKey(current, wanted) {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === wanted.length && bytes.every((byte, index) => byte === wanted[index]);
}

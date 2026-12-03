/**
 * Hem personel (`api.js`) hem platform (`platformApi.js`) istemcisinin ortak parçası: taban adres ve hata tipi.
 * Oturum / token bilgisi BİLEREK burada yok: iki istemci birbirinin token'ını görmez (modül 72).
 */

export const API_URL = import.meta.env?.VITE_API_URL ?? 'http://localhost:3000';

/**
 * Backend'in hata zarfını taşıyan hata tipi.
 *
 * `code` alanı ekranların dallanması içindir: "başkası değiştirdi" (STALE_WRITE)
 * ile "kullanımda olduğu için silinemez" (IN_USE) kullanıcıya bambaşka şeyler
 * söylemeli. Mesaj metnine göre dallanmak kırılgan olurdu.
 */
export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, fields?: Record<string, string>, details?: unknown, status?: number }} [meta]
   */
  constructor(message, { code = 'ERROR', fields, details, status } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.fields = fields ?? {};
    this.details = details;
    this.status = status;
  }
}

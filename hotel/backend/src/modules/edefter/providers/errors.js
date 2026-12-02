/** e-Defter sağlayıcı hatası: `retryable` geçici (ağ, zaman aşımı), değilse kalıcı (reddedildi, bağlı değil). */
export class EdefterProviderError extends Error {
  /** @param {string} message @param {{ code?: string, retryable?: boolean }} [options] */
  constructor(message, { code = 'EDEFTER_PROVIDER', retryable = false } = {}) {
    super(message);
    this.name = 'EdefterProviderError';
    this.code = code;
    this.retryable = retryable;
  }
}

/**
 * Adaptör hatası (modül 62). `retryable`: geçici (ağ, cihaz meşgul, bağlantı yok — kuyruk yeniden dener); değilse kalıcı
 * (oda tanımsız, istek reddedildi — personel bakar). `code` cihazın / protokolün kodu (ör. FIAS `AS` değeri, Salto hata kodu).
 */
export class DeviceAdapterError extends Error {
  /** @param {string} message @param {{ code?: string, retryable?: boolean }} [options] */
  constructor(message, { code = 'DEVICE_ERROR', retryable = false } = {}) {
    super(message);
    this.name = 'DeviceAdapterError';
    this.code = code;
    this.retryable = retryable;
  }
}

/** Bilinmeyen hatayı (soket, zaman aşımı) adaptör hatasına çevirir: ağ hataları geçicidir. @param {unknown} error */
export function asAdapterError(error) {
  if (error instanceof DeviceAdapterError) return error;
  const err = /** @type {any} */ (error);
  const network = ['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN', 'TIMEOUT'];
  const code = typeof err?.code === 'string' ? err.code : 'DEVICE_ERROR';
  return new DeviceAdapterError(String(err?.message ?? err), { code, retryable: network.includes(code) });
}

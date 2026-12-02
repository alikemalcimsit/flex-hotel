import { EdefterProviderError } from './errors.js';

/**
 * Elle yükleme / mali müşavir (modül 49): bağlantı yok. Dosyalar (imzasız defter, berat taslakları, defter raporu) indirilir;
 * mali mühür / e-imza aracıyla imzalanıp GİB e-Defter uygulamasına (edefter.gib.gov.tr) yüklenir; GİB onaylı berat
 * (GIB-…-YB / KB) e-Defter ekranından geri yüklenir ve ay kapanır.
 *
 * @type {import('./index.js').EdefterProvider}
 */
export const manualEdefterProvider = Object.freeze({
  name: 'MANUAL',
  async testConnection() {
    return { ok: true, message: 'Elle yüklemede bağlantı gerekmez: dosyaları indirip imzalayın, GİB onaylı beratı geri yükleyin.' };
  },
  async send() {
    throw new EdefterProviderError('Elle yüklemede gönderim yok: dosyaları indirip GİB e-Defter uygulamasına yükleyin, onaylı beratı buraya yükleyin.', { code: 'MANUAL_PROVIDER' });
  },
  async status() {
    throw new EdefterProviderError('Elle yüklemede durum sorgusu yok.', { code: 'MANUAL_PROVIDER' });
  },
});

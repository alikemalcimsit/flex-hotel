import { EDEFTER_PROVIDER_LABELS } from '@hotelos/hotel-contracts';
import { EdefterProviderError } from './errors.js';

/**
 * Özel entegratör adaptörleri (modül 49) — **bağlı değil, doküman bekliyor** (`EDEFTER_PROVIDER_STATUS = DOCS_PENDING`).
 *
 * Bu firmaların e-Defter servisleri herkese açık değildir: otelin entegratörle sözleşmesi, test hesabı ve firmanın verdiği
 * servis dokümanı (adres, kimlik doğrulama, istek / cevap şeması, hata kodları) gerekir. Doküman olmadan uç **uydurulmaz**;
 * her adaptör aynı arayüzü uygular ve şimdilik açıkça "bağlı değil" der. Doküman gelince yalnız ilgili adaptör yazılır:
 *
 * - `testConnection(context)`: `context.credentials` (kullanıcı adı, parola, varsa API anahtarı) ile oturum açma denemesi.
 * - `send(context, bundle)`: `bundle.parts[*].files.{Y,K,YB,KB}` (imzasız XML; mali mühür entegratörde saklanıyorsa
 *   entegratör imzalar) ve `bundle.report` (DR). Entegratörün imzaladığı defter / berat dönerse `signed`, GİB onaylı berat
 *   dönerse `berats` doldurulur; dönmezse `state: 'SENT'` ve `ref` ile durum sorgusu beklenir.
 * - `status(context, { ref })`: GİB onayı geldiyse `{ state: 'BERAT_RECEIVED', berats }`, reddedildiyse `EdefterProviderError`.
 * - Geçici hata (ağ, 5xx, zaman aşımı) `retryable: true`.
 *
 * Ardından sözleşmede o sağlayıcının durumu `READY` yapılır; ekranda "doküman bekliyor" rozeti kalkar ve canlı ortam açılır.
 */

/** @param {string} name @returns {import('./index.js').EdefterProvider} */
function docsPending(name) {
  const label = EDEFTER_PROVIDER_LABELS[name];
  const message = `${label} e-Defter bağlantısı henüz yazılmadı: entegratörün servis dokümanı ve test hesabı bekleniyor. Şimdilik "Elle yükleme / mali müşavir" ile çalışın.`;
  return Object.freeze({
    name,
    async testConnection() {
      return { ok: false, message };
    },
    async send() {
      throw new EdefterProviderError(message, { code: 'DOCS_PENDING' });
    },
    async status() {
      throw new EdefterProviderError(message, { code: 'DOCS_PENDING' });
    },
  });
}

export const turkcellEdefterProvider = docsPending('TURKCELL');
export const uyumsoftEdefterProvider = docsPending('UYUMSOFT');
export const izibizEdefterProvider = docsPending('IZIBIZ');
export const logoEdefterProvider = docsPending('LOGO');
export const sovosEdefterProvider = docsPending('SOVOS');
export const edmEdefterProvider = docsPending('EDM');

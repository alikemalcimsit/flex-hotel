import { z } from './locale.js';
import { expectedUpdatedAt } from './fields.js';

/**
 * Kurumsal hesapla giriş (modül 71): Google Workspace ve Microsoft Entra, OpenID Connect ile. Kişi e-postasıyla eşleşir; rol ve
 * izin panelde kalır, sağlayıcıdan alınmaz.
 */

export const SSO_PROVIDERS = Object.freeze(['GOOGLE', 'MICROSOFT']);
/** Marka adları; çevrilmez. */
export const SSO_PROVIDER_LABELS = Object.freeze({ GOOGLE: 'Google', MICROSOFT: 'Microsoft' });

/** Sağlayıcının sayfasında geçirilebilecek süre (dakika). */
export const SSO_FLOW_TTL_MINUTES = 10;

const DOMAIN_MAX_LENGTH = 253;
/** `otelim.com`, `mail.otelim.com.tr`; protokol, yol ya da e-posta değil. */
const DOMAIN_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

const provider = z.enum(SSO_PROVIDERS, { error: 'Geçersiz giriş yöntemi' });

export const ssoStartSchema = z.object({ provider });

/** Sağlayıcıdan dönen kod ile girişi başlatan tarayıcının elindeki belirteç. */
export const ssoCallbackSchema = z.object({
  flowToken: z.string({ error: 'Giriş oturumu zorunlu' }).min(1, 'Giriş oturumu zorunlu').max(2000, 'Giriş oturumu geçersiz'),
  code: z.string({ error: 'Giriş kodu zorunlu' }).min(1, 'Giriş kodu zorunlu').max(4000, 'Giriş kodu geçersiz'),
  state: z.string({ error: 'Giriş oturumu zorunlu' }).min(1, 'Giriş oturumu zorunlu').max(200, 'Giriş oturumu geçersiz'),
});

/** Yapıştırılan `https://www.otelim.com/` ya da `ad@otelim.com` da kabul edilir; Türkçe harfli alan adı ağdaki yazımına çevrilir. @param {unknown} value */
export function normalizeDomain(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return '';
  try {
    return new URL(/^[a-z]+:\/\//.test(text) ? text : `https://${text}`).hostname.replace(/^www\./, '');
  } catch {
    return text;
  }
}

/** Otelin kurumsal giriş ayarı. `expectedUpdatedAt`: hiç kaydedilmemişse null. */
export const ssoSettingsSchema = z
  .object({
    googleEnabled: z.boolean({ error: 'Google seçimi zorunlu' }),
    microsoftEnabled: z.boolean({ error: 'Microsoft seçimi zorunlu' }),
    microsoftDomain: z.string({ error: 'Alan adı metin olmalı' }).max(DOMAIN_MAX_LENGTH, 'Alan adı çok uzun').transform(normalizeDomain),
    trusted: z.boolean({ error: 'İkinci adım seçimi zorunlu' }),
    expectedUpdatedAt: expectedUpdatedAt.nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.microsoftEnabled && !DOMAIN_PATTERN.test(value.microsoftDomain)) {
      ctx.addIssue({ code: 'custom', path: ['microsoftDomain'], message: 'Şirketinizin alan adını yazın (örnek: otelim.com)' });
    }
  })
  .transform((value) => ({
    ...value,
    microsoftDomain: value.microsoftEnabled ? value.microsoftDomain : '',
    // Açık yöntem yoksa bu kuralın karşılığı yok.
    trusted: value.trusted && (value.googleEnabled || value.microsoftEnabled),
  }));

import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { SSO_PROVIDERS, SSO_PROVIDER_LABELS } from '@hotelos/hotel-contracts';
import { AppError, UnauthorizedError, ValidationError } from '../../lib/errors.js';
import { panelUrl } from '../../lib/panel-url.js';

/**
 * Google ve Microsoft ile konuşan katman (modül 71): OpenID Connect, yetki kodu akışı + PKCE. Kimlik belirtecinin imzası, muhatabı,
 * süresi ve bu girişe ait olduğu (`nonce`) burada denetlenir; kişinin panele girip giremeyeceğine `sso.js` karar verir.
 *
 * Uygulama kaydı FlexHotel'indir, otelin değil: sunucuya bir kez girilir (`SSO_GOOGLE_*`, `SSO_MICROSOFT_*`), oteller yalnız açar.
 */

const REQUEST_TIMEOUT_MS = 10_000;
/** Sunucu ile sağlayıcının saati arasındaki kabul edilen fark. */
const CLOCK_SKEW_SECONDS = 60;
const KEYS_TTL_MS = 60 * 60 * 1000;
/** Bilinmeyen anahtar kimliğiyle gelen istekler sağlayıcıyı yormasın. */
const KEYS_REFRESH_MIN_MS = 60_000;
const SIGNATURE_ALGORITHM = 'RS256';
const SCOPE = 'openid email profile';
const CALLBACK_PATH = '/giris/kurumsal';

const MICROSOFT = 'https://login.microsoftonline.com';
/** Kişisel Microsoft hesaplarının (Outlook, Hotmail) ortak kurumu: şirketi temsil etmez. */
const MICROSOFT_PERSONAL_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const TENANT_ISSUER = new RegExp(`^${MICROSOFT.replaceAll('.', '\\.')}/(${UUID})/v2\\.0$`);

/**
 * @typedef {{ provider: 'GOOGLE' | 'MICROSOFT', subject: string, emails: string[], tenantId: string | null }} SsoAccount
 *   `emails`: sağlayıcının bu kişiye ait olduğunu güvenle söyleyebildiği adresler; yoksa boş
 */

/** @param {any} value */
const emailOf = (value) => (typeof value === 'string' && value.includes('@') ? value.trim().toLowerCase() : null);

const PROVIDERS = Object.freeze({
  GOOGLE: Object.freeze({
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    keysUrl: 'https://www.googleapis.com/oauth2/v3/certs',
    issuerOk: (claims) => claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com',
    /** Google yalnız Gmail ve Workspace (`hd`) adreslerinin sahibini bilir; başka adresle açılmış hesap eskiden doğrulanmış olabilir. */
    account(claims) {
      const email = emailOf(claims.email);
      const owned = claims.email_verified === true && email !== null && (/@(gmail|googlemail)\.com$/.test(email) || Boolean(claims.hd));
      return { subject: claims.sub, emails: owned ? [email] : [], tenantId: null };
    },
  }),
  MICROSOFT: Object.freeze({
    authorizeUrl: `${MICROSOFT}/organizations/oauth2/v2.0/authorize`,
    tokenUrl: `${MICROSOFT}/organizations/oauth2/v2.0/token`,
    keysUrl: `${MICROSOFT}/organizations/discovery/v2.0/keys`,
    issuerOk: (claims) => TENANT_ISSUER.exec(claims.iss)?.[1] === claims.tid,
    /** E-postayı kurumun yöneticisi yazar; bu yüzden yalnız otelin seçtiği kurumdan (`tid`) geldiyse geçerlidir (`ssoAllowed`). */
    account(claims) {
      const emails = [emailOf(claims.preferred_username), emailOf(claims.email)].filter(Boolean);
      return { subject: `${claims.tid}:${claims.oid ?? claims.sub}`, emails: [...new Set(emails)], tenantId: claims.tid };
    },
  }),
});

const clientOf = (provider) => ({ id: process.env[`SSO_${provider}_CLIENT_ID`]?.trim(), secret: process.env[`SSO_${provider}_CLIENT_SECRET`]?.trim() });

/** Sunucuda kurulu yöntemler. Canlıda `PANEL_URL` de gerekir: sağlayıcı kişiyi o adrese geri yollar. */
export function configuredProviders() {
  if (!process.env.PANEL_URL && process.env.NODE_ENV === 'production') return [];
  return SSO_PROVIDERS.filter((provider) => {
    const { id, secret } = clientOf(provider);
    return Boolean(id && secret);
  });
}

/** 5xx değil: o yanıtların metni kişiye gösterilmez, oysa burada ne yapacağı yazıyor. */
export class SsoUnavailableError extends AppError {
  /** @param {string} provider @param {string} reason sunucu günlüğü için */
  constructor(provider, reason) {
    super(`${SSO_PROVIDER_LABELS[provider]} şu an yanıt vermiyor. Biraz sonra deneyin ya da şifrenizle girin.`, { statusCode: 409, code: 'SSO_UNAVAILABLE', details: { provider } });
    this.reason = reason;
  }
}

/** Kod kullanılmış, belirteç bozuk ya da başka bir girişe ait: baştan. */
export class SsoFailedError extends UnauthorizedError {
  /** @param {string} reason sunucu günlüğü için */
  constructor(reason) {
    super('Giriş tamamlanamadı. Giriş ekranından yeniden deneyin.');
    this.reason = reason;
  }
}

const random = (bytes) => randomBytes(bytes).toString('base64url');
const redirectUri = () => `${panelUrl()}${CALLBACK_PATH}`;

/**
 * Girişi başlatır. `flow` tarayıcıda imzalı belirteç olarak bekler; dönüşte aynı tarayıcı geri verir.
 * @param {'GOOGLE' | 'MICROSOFT'} provider
 */
export function startFlow(provider) {
  if (!configuredProviders().includes(provider)) {
    throw new AppError(`${SSO_PROVIDER_LABELS[provider]} ile giriş bu sunucuda kurulu değil`, { statusCode: 409, code: 'SSO_NOT_CONFIGURED' });
  }
  const flow = { provider, state: random(24), nonce: random(24), verifier: random(32) };
  const query = new URLSearchParams({
    client_id: clientOf(provider).id,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: SCOPE,
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    // Resepsiyonun ortak bilgisayarında önceki kişinin hesabıyla sessizce girilmesin.
    prompt: 'select_account',
  });
  return { url: `${PROVIDERS[provider].authorizeUrl}?${query}`, flow };
}

/** @param {string} provider @param {string} url @param {RequestInit} [init] */
async function request(provider, url, init = {}) {
  let response;
  let body;
  try {
    response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    body = await response.json();
  } catch (error) {
    throw new SsoUnavailableError(provider, `${new URL(url).host}: ${error.name}`);
  }
  if (response.status >= 500 || response.status === 429) throw new SsoUnavailableError(provider, `${new URL(url).host}: ${response.status}`);
  return { ok: response.ok, body };
}

/** @type {Map<string, { at: number, keys: Map<string, import('node:crypto').KeyObject> }>} */
const keyCache = new Map();

/** Yalnız testler. */
export const clearSsoKeyCache = () => keyCache.clear();

/** Sağlayıcının imza anahtarı; anahtarlar döndüğünde yeniden okunur. @param {'GOOGLE' | 'MICROSOFT'} provider @param {string} kid */
async function signingKey(provider, kid) {
  const cached = keyCache.get(provider);
  const age = cached ? Date.now() - cached.at : Infinity;
  const known = cached?.keys.get(kid);
  if (known && age < KEYS_TTL_MS) return known;
  if (cached && !known && age < KEYS_REFRESH_MIN_MS) return null;
  const { ok, body } = await request(provider, PROVIDERS[provider].keysUrl);
  if (!ok || !Array.isArray(body.keys)) throw new SsoUnavailableError(provider, 'imza anahtarları okunamadı');
  const keys = new Map(body.keys.filter((jwk) => jwk.kty === 'RSA' && jwk.kid).map((jwk) => [jwk.kid, createPublicKey({ key: jwk, format: 'jwk' })]));
  keyCache.set(provider, { at: Date.now(), keys });
  return keys.get(kid) ?? null;
}

const decodePart = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/**
 * Kimlik belirtecini doğrular.
 * @param {'GOOGLE' | 'MICROSOFT'} provider @param {unknown} idToken @param {string} nonce @param {Date} [now]
 * @returns {Promise<any>} iddialar
 */
export async function verifyIdToken(provider, idToken, nonce, now = new Date()) {
  const parts = typeof idToken === 'string' ? idToken.split('.') : [];
  if (parts.length !== 3) throw new SsoFailedError('kimlik belirteci yok');
  let header;
  let claims;
  try {
    [header, claims] = [decodePart(parts[0]), decodePart(parts[1])];
  } catch {
    throw new SsoFailedError('kimlik belirteci okunamadı');
  }
  // Algoritma belirteçten alınmaz: "none" ya da simetrik imza kabul edilmez.
  if (header?.alg !== SIGNATURE_ALGORITHM || typeof header.kid !== 'string') throw new SsoFailedError('imza türü beklenmiyor');
  const key = await signingKey(provider, header.kid);
  if (!key || !verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'))) throw new SsoFailedError('imza geçersiz');

  const seconds = now.getTime() / 1000;
  if (!PROVIDERS[provider].issuerOk(claims)) throw new SsoFailedError('yayınlayan beklenmiyor');
  if (claims.aud !== clientOf(provider).id) throw new SsoFailedError('başka bir uygulamanın belirteci');
  if (!(Number(claims.exp) > seconds - CLOCK_SKEW_SECONDS)) throw new SsoFailedError('süresi dolmuş');
  if (!(Number(claims.iat) < seconds + CLOCK_SKEW_SECONDS)) throw new SsoFailedError('gelecekte verilmiş');
  if (claims.nonce !== nonce) throw new SsoFailedError('başka bir girişin belirteci');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new SsoFailedError('kişi kimliği yok');
  return claims;
}

/**
 * Dönen kodu kimliğe çevirir. Kod sağlayıcıda tek kullanımlıktır.
 * @param {{ provider: 'GOOGLE' | 'MICROSOFT', nonce: string, verifier: string }} flow @param {string} code
 * @returns {Promise<SsoAccount>}
 */
export async function exchangeCode({ provider, nonce, verifier }, code) {
  const { id, secret } = clientOf(provider);
  if (!id || !secret) throw new SsoUnavailableError(provider, 'ayar kaldırılmış');
  const { ok, body } = await request(provider, PROVIDERS[provider].tokenUrl, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), client_id: id, client_secret: secret, code_verifier: verifier }),
  });
  if (!ok) {
    // `invalid_grant`: kod kullanılmış ya da süresi geçmiş. Ötekiler (yanlış sır, kayıtsız adres) sunucunun ayarıdır.
    if (body?.error === 'invalid_grant') throw new SsoFailedError('invalid_grant');
    throw new SsoUnavailableError(provider, `belirteç alınamadı: ${body?.error}`);
  }
  const claims = await verifyIdToken(provider, body.id_token, nonce);
  return { provider, ...PROVIDERS[provider].account(claims) };
}

/**
 * Şirketin alan adından Microsoft kurum kimliğini bulur: otel uzun kimlik numarasını aramak zorunda kalmasın.
 * @param {string} domain sözleşmede doğrulanmış alan adı
 */
export async function lookupTenant(domain) {
  const { ok, body } = await request('MICROSOFT', `${MICROSOFT}/${domain}/v2.0/.well-known/openid-configuration`);
  const tenantId = ok ? TENANT_ISSUER.exec(body.issuer)?.[1] : null;
  if (!tenantId || tenantId === MICROSOFT_PERSONAL_TENANT) {
    throw new ValidationError('Bu alan adı bir Microsoft 365 / Entra kurumuna bağlı değil. Bilgi işlem sorumlunuza sorun.', { field: 'microsoftDomain' });
  }
  return tenantId;
}

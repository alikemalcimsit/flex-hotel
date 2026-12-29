import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';

/**
 * Testler için sahte Google / Microsoft: `fetch`'in yerine geçer, gerçek adreslere istek gitmez. Kimlik belirteçleri gerçek RSA
 * anahtarıyla imzalanır; doğrulama kodu olduğu gibi çalışır.
 */

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'test-anahtari';

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** @param {object} claims @param {{ key?: any, header?: object }} [options] */
export function signIdToken(claims, { key = privateKey, header = {} } = {}) {
  const body = `${encode({ alg: 'RS256', kid: KID, typ: 'JWT', ...header })}.${encode(claims)}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}

/** @param {'GOOGLE' | 'MICROSOFT'} provider @param {string} clientId @param {object} [claims] */
export function identityClaims(provider, clientId, claims = {}) {
  const now = Math.floor(Date.now() / 1000);
  const common = { aud: clientId, sub: randomUUID(), iat: now, exp: now + 3600 };
  if (provider === 'GOOGLE') return { ...common, iss: 'https://accounts.google.com', email_verified: true, hd: 'otelim.com', ...claims };
  const tid = claims.tid ?? randomUUID();
  return { ...common, iss: `https://login.microsoftonline.com/${tid}/v2.0`, oid: randomUUID(), tid, ...claims };
}

/**
 * @param {{ tenants?: Record<string, string> }} [options] alan adı → kurum kimliği
 */
export function createFakeIdentityProvider({ tenants = {} } = {}) {
  /** @type {Map<string, { idToken: string, challenge: string }>} */
  const codes = new Map();
  /** @type {Array<{ url: string, body: URLSearchParams | null }>} */
  const requests = [];
  let failure = null;
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  return {
    requests,
    /** Bir sonraki istek düşsün. @param {number | null} status */
    failWith(status) {
      failure = status;
    },
    /**
     * Kişi sağlayıcının sayfasında giriş yaptı: dönüş adresindeki kod.
     * @param {{ challenge: string, idToken: string }} grant
     */
    grant({ challenge, idToken }) {
      const code = randomUUID();
      codes.set(code, { idToken, challenge });
      return code;
    },
    /** @type {typeof globalThis.fetch} */
    async fetch(input, init = {}) {
      const url = new URL(String(input));
      const body = init.body instanceof URLSearchParams ? init.body : null;
      requests.push({ url: url.href, body });
      if (failure) return json(failure, { error: 'server_error' });
      if (url.pathname.endsWith('/certs') || url.pathname.endsWith('/keys')) return json(200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, use: 'sig', alg: 'RS256' }] });
      if (url.pathname.endsWith('/token')) {
        const grant = codes.get(body.get('code'));
        codes.delete(body.get('code'));
        const proof = createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url');
        return grant && grant.challenge === proof ? json(200, { id_token: grant.idToken }) : json(400, { error: 'invalid_grant' });
      }
      const domain = /^\/([^/]+)\/v2\.0\/\.well-known\/openid-configuration$/.exec(url.pathname)?.[1];
      if (domain) return tenants[domain] ? json(200, { issuer: `https://login.microsoftonline.com/${tenants[domain]}/v2.0` }) : json(400, { error: 'invalid_tenant' });
      throw new Error(`Beklenmeyen istek: ${url.href}`);
    },
  };
}

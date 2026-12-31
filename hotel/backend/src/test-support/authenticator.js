import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const sha256 = (value) => createHash('sha256').update(value).digest();
const encode = (value) => Buffer.from(value).toString('base64url');

const KEY_TYPES = {
  ES256: () => generateKeyPairSync('ec', { namedCurve: 'prime256v1' }),
  EdDSA: () => generateKeyPairSync('ed25519'),
  RS256: () => generateKeyPairSync('rsa', { modulusLength: 2048 }),
};

/**
 * Testlerde telefonun yerine geçen yazılım cihazı: tarayıcının `navigator.credentials` ile döndürdüğü alanları üretir.
 * @param {{ origin: string, rpId: string, type?: keyof typeof KEY_TYPES, counts?: boolean }} options `counts`: imza sayacı tutan cihaz (Windows Hello)
 */
export function createAuthenticator({ origin, rpId, type = 'ES256', counts = false }) {
  const { publicKey, privateKey } = KEY_TYPES[type]();
  const id = randomBytes(20);
  let count = 0;

  const clientData = (kind, challenge, overrides) => encode(JSON.stringify({ type: `webauthn.${kind}`, challenge, origin, crossOrigin: false, ...overrides }));
  const header = (flags, site) => {
    const head = Buffer.alloc(37);
    sha256(site).copy(head);
    head[32] = flags;
    head.writeUInt32BE(count, 33);
    return head;
  };

  return {
    id: encode(id),
    /** Sayacı geri alır: anahtarı kopyalanmış cihaz. */
    rewind: () => {
      count = 0;
    },
    /** @param {string} challenge @param {{ clientData?: object, flags?: number, rpId?: string }} [overrides] */
    create(challenge, overrides = {}) {
      const length = Buffer.alloc(2);
      length.writeUInt16BE(id.length);
      const authenticatorData = Buffer.concat([header(overrides.flags ?? 0x5d, overrides.rpId ?? rpId), Buffer.alloc(16), length, id, randomBytes(77)]);
      return {
        id: encode(id),
        clientDataJSON: clientData('create', challenge, overrides.clientData),
        authenticatorData: encode(authenticatorData),
        publicKey: encode(publicKey.export({ format: 'der', type: 'spki' })),
      };
    },
    /** @param {string} challenge @param {{ clientData?: object, flags?: number, rpId?: string }} [overrides] */
    get(challenge, overrides = {}) {
      if (counts) count += 1;
      const clientDataJSON = clientData('get', challenge, overrides.clientData);
      const authenticatorData = header(overrides.flags ?? 0x1d, overrides.rpId ?? rpId);
      const signed = Buffer.concat([authenticatorData, sha256(Buffer.from(clientDataJSON, 'base64url'))]);
      return { id: encode(id), clientDataJSON, authenticatorData: encode(authenticatorData), signature: encode(sign(type === 'EdDSA' ? null : 'sha256', signed, privateKey)) };
    },
  };
}

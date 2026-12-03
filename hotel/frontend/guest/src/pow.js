/**
 * Online sipariş sayfasının işlem sorusu (captcha yerine; modül 42'nin public sayfası): `sha256("<soru>:<sayı>")`
 * özeti istenen sayıda sıfır bitle başlayan sayıyı bulur. Ortalama 2^bit deneme (16 bitte ~65 bin; telefonda ~1 sn).
 * Ekran donmasın diye her 2000 denemede bir tarayıcıya nefes aldırır. Üçüncü taraf servis / çerez yok.
 */

/** @param {Uint8Array} bytes */
export function leadingZeroBits(bytes) {
  let bits = 0;
  for (const byte of bytes) {
    if (byte === 0) {
      bits += 8;
      continue;
    }
    return bits + Math.clz32(byte) - 24;
  }
  return bits;
}

const BATCH = 2000;
const encoder = new TextEncoder();

/**
 * @param {{ token: string, bits: number }} challenge
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ token: string, nonce: string }>}
 */
export async function solveChallenge(challenge, { signal } = {}) {
  let nonce = 0;
  for (;;) {
    for (let index = 0; index < BATCH; index += 1, nonce += 1) {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(`${challenge.token}:${nonce}`)));
      if (leadingZeroBits(digest) >= challenge.bits) return { token: challenge.token, nonce: String(nonce) };
    }
    if (signal?.aborted) throw new DOMException('İptal', 'AbortError');
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

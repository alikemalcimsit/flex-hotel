/**
 * FlexHotel demo formunun ağ ve iş kanıtı mantığı. Sitenin arka ucu yok; istekler otel panelinin API'sine gider
 * (`VITE_DEMO_API_URL`, ör. https://hotel.flexai.tr/api). Adres yoksa form "şu an kapalı" der.
 */

/** Sunucunun sorduğu iş kanıtı: `sha256(token:nonce)` en az `bits` sıfır bitle başlamalı. */
const MAX_ATTEMPTS = 50_000_000

/** @param {Uint8Array} bytes @returns {number} baştaki sıfır bit sayısı */
export function leadingZeroBits(bytes) {
  let bits = 0
  for (const byte of bytes) {
    if (byte === 0) {
      bits += 8
      continue
    }
    return bits + Math.clz32(byte) - 24
  }
  return bits
}

/**
 * İş kanıtını çözer. `digest` enjekte edilir (tarayıcıda `crypto.subtle`, testte node:crypto).
 *
 * @param {{ token: string, bits: number }} challenge
 * @param {(text: string) => Promise<Uint8Array>} digest
 * @returns {Promise<{ token: string, nonce: string }>}
 */
export async function solveChallenge(challenge, digest) {
  for (let nonce = 0; nonce < MAX_ATTEMPTS; nonce += 1) {
    if (leadingZeroBits(await digest(`${challenge.token}:${nonce}`)) >= challenge.bits) {
      return { token: challenge.token, nonce: String(nonce) }
    }
  }
  throw new Error('Doğrulama çözülemedi')
}

/** Tarayıcıdaki özet fonksiyonu. */
export const browserDigest = async (text) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))

/** @returns {string | null} API adresi (sonunda / olmadan); tanımsızsa `null` */
export function demoApiUrl(env = import.meta.env) {
  const url = env?.VITE_DEMO_API_URL
  return url ? String(url).replace(/\/+$/, '') : null
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown }} [options]
 * @returns {Promise<any>} sunucunun `data` alanı; hatada `{ message, fields }` taşıyan Error
 */
async function call(path, { method = 'GET', body } = {}) {
  const base = demoApiUrl()
  if (!base) throw new Error('Demo şu an kapalı; lütfen bize e-posta ile yazın.')
  let response
  try {
    response = await fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.')
  }
  const json = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(json?.error ?? json?.message ?? 'İşlem yapılamadı')
    error.code = json?.code
    error.fields = json?.details?.fields ?? {}
    throw error
  }
  return json?.data
}

export const fetchChallenge = () => call('/demo/challenge')
export const submitDemoRequest = (body) => call('/demo/requests', { method: 'POST', body })
export const verifyDemoToken = (token) => call('/demo/verify', { method: 'POST', body: { token } })

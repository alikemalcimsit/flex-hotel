import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { describe, it } from 'node:test'
import { demoApiUrl, leadingZeroBits, solveChallenge } from './demoApi.js'

const nodeDigest = async (text) => new Uint8Array(createHash('sha256').update(text).digest())

describe('leadingZeroBits', () => {
  it('baştaki sıfır bitleri sayar', () => {
    assert.equal(leadingZeroBits(new Uint8Array([0b10000000])), 0)
    assert.equal(leadingZeroBits(new Uint8Array([0b00010000])), 3)
    assert.equal(leadingZeroBits(new Uint8Array([0, 0b00100000])), 10)
    assert.equal(leadingZeroBits(new Uint8Array([0, 0])), 16)
  })
})

describe('solveChallenge', () => {
  it('sunucunun doğruladığı biçimde çözer: sha256(token:nonce) yeterli sıfır bitle başlar', async () => {
    const challenge = { token: 'ornek.jeton.imza', bits: 12 }
    const answer = await solveChallenge(challenge, nodeDigest)
    assert.equal(answer.token, challenge.token)
    assert.match(answer.nonce, /^\d+$/)
    assert.ok(leadingZeroBits(await nodeDigest(`${challenge.token}:${answer.nonce}`)) >= 12)
  })

  it('0 bit hemen çözülür', async () => {
    assert.equal((await solveChallenge({ token: 'x', bits: 0 }, nodeDigest)).nonce, '0')
  })
})

describe('demoApiUrl', () => {
  it('sondaki eğik çizgiyi atar; tanımsızsa null', () => {
    assert.equal(demoApiUrl({ VITE_DEMO_API_URL: 'https://hotel.flexai.tr/api/' }), 'https://hotel.flexai.tr/api')
    assert.equal(demoApiUrl({}), null)
  })
})

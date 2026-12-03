import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { ONLINE_ORDER_TRACK_STEPS, onlineTrackStepIndex, powLeadingZeroBits } from '@hotelos/hotel-contracts';
import { leadingZeroBits, solveChallenge } from '../../guest/src/pow.js';
import { TRACK_STEPS, stepIndex } from '../../guest/src/onlineOrder.js';

/**
 * Misafir uygulamasının online sipariş parçaları (modül 42'nin public sayfası) sözleşmeyle aynı kuralı izler: işlem
 * sorusunun çözümü sunucunun doğrulamasından geçer, takip çizgisi sunucunun adım sırasıyla aynıdır.
 */
describe('misafir uygulaması — online sipariş', () => {
  it('bayt sayımı sözleşmenin onaltılık sayımıyla aynı', () => {
    for (const hex of ['ff', '0f', '00ff', '001f', '0000ff', '000000']) {
      assert.equal(leadingZeroBits(Uint8Array.from(Buffer.from(hex, 'hex'))), powLeadingZeroBits(hex), hex);
    }
  });

  it('tarayıcının çözdüğü sayı sunucunun özetinden geçer', async () => {
    const challenge = { token: '1800000000000.abc.imza', bits: 10 };
    const answer = await solveChallenge(challenge);
    assert.ok(powLeadingZeroBits(createHash('sha256').update(`${answer.token}:${answer.nonce}`).digest('hex')) >= 10);
  });

  it('takip çizgisi sözleşmeyle aynı sırada', () => {
    assert.deepEqual([...TRACK_STEPS], [...ONLINE_ORDER_TRACK_STEPS]);
    for (const status of ['PENDING_PAYMENT', 'PAID', 'PENDING_CONFIRMATION', 'RECEIVED', 'PREPARING', 'READY', 'ON_THE_WAY', 'DELIVERED', 'CANCELLED']) {
      assert.equal(stepIndex(status), onlineTrackStepIndex(status), status);
    }
  });
});

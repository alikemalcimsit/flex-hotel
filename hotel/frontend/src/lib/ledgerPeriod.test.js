import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ledgerPeriodEnd } from './ledgerPeriod.js';

describe('muhasebe dönem sonu varsayılanı', () => {
  it('gün kapanışı gece yarısından önce yapıldıysa iş günü (yarın) kullanılır', () => {
    assert.equal(ledgerPeriodEnd('2026-12-04', '2026-12-05'), '2026-12-05');
  });

  it('kapanış henüz yapılmadıysa takvim günü kullanılır', () => {
    assert.equal(ledgerPeriodEnd('2026-12-05', '2026-12-04'), '2026-12-05');
  });

  it('iş günü bilinmiyorsa takvim günü', () => {
    assert.equal(ledgerPeriodEnd('2026-12-04', undefined), '2026-12-04');
  });
});

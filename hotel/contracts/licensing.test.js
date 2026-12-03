import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { licenseState, licensePackageInputSchema, subscriptionInputSchema } from './licensing.js';

const NOW = new Date('2026-12-03T10:00:00Z');

describe('licenseState', () => {
  it('abonelik yoksa sınırsız (legacy)', () => {
    assert.deepEqual(licenseState(null, NOW), { state: 'LEGACY', full: true, endsAt: null, daysLeft: null });
  });

  it('süresiz etkin abonelik tam erişim', () => {
    const result = licenseState({ status: 'ACTIVE', validFrom: '2026-01-01T00:00:00Z' }, NOW);
    assert.equal(result.state, 'ACTIVE');
    assert.equal(result.full, true);
    assert.equal(result.daysLeft, null);
  });

  it('etkin abonelik bitişe kadar tam, sonra süresi doldu', () => {
    assert.equal(licenseState({ status: 'ACTIVE', validTo: '2026-12-10T10:00:00Z' }, NOW).daysLeft, 7);
    const expired = licenseState({ status: 'ACTIVE', validTo: '2026-12-03T09:00:00Z' }, NOW);
    assert.equal(expired.state, 'EXPIRED');
    assert.equal(expired.full, false);
  });

  it('deneme bitişe kadar tam, sonra süresi doldu', () => {
    assert.equal(licenseState({ status: 'TRIAL', trialEndsAt: '2026-12-05T00:00:00Z' }, NOW).state, 'TRIAL');
    assert.equal(licenseState({ status: 'TRIAL', trialEndsAt: '2026-12-02T00:00:00Z' }, NOW).state, 'EXPIRED');
  });

  it('askıda, iptal ve başlamamış yalnız çekirdek', () => {
    assert.equal(licenseState({ status: 'SUSPENDED' }, NOW).full, false);
    assert.equal(licenseState({ status: 'CANCELLED' }, NOW).full, false);
    assert.equal(licenseState({ status: 'ACTIVE', validFrom: '2027-01-01T00:00:00Z' }, NOW).state, 'NOT_STARTED');
  });
});

describe('şemalar', () => {
  it('paket anahtarı büyük harfe çevrilir, modüller tekilleşir ve bilinmeyen reddedilir', () => {
    const ok = licensePackageInputSchema.parse({ key: 'mini', name: 'Mini', modules: ['spa', 'spa'] });
    assert.equal(ok.key, 'MINI');
    assert.deepEqual(ok.modules, ['spa']);
    assert.equal(licensePackageInputSchema.safeParse({ key: 'MINI', name: 'x', modules: ['ghost'] }).success, false);
  });

  it('deneme durumunda bitiş tarihi zorunlu', () => {
    assert.equal(subscriptionInputSchema.safeParse({ status: 'TRIAL' }).success, false);
    assert.equal(subscriptionInputSchema.safeParse({ status: 'TRIAL', trialEndsAt: '2026-12-31' }).success, true);
    assert.equal(subscriptionInputSchema.safeParse({ status: 'ACTIVE' }).success, true);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isLoyalGuest } from './standing.js';

describe('sadık misafir', () => {
  const member = (tierCode, status = 'ACTIVE') => ({ tags: [], loyaltyAccount: { status, tierCode } });

  it('"Sadık" etiketi ya da giriş seviyesinin üstündeki etkin üyelik', () => {
    assert.equal(isLoyalGuest({ tags: ['Sadık'], loyaltyAccount: null }, 'BRONZE'), true);
    assert.equal(isLoyalGuest(member('GOLD'), 'BRONZE'), true);
  });

  it('kendiliğinden üye olmuş misafir (giriş seviyesi), donmuş üyelik ve kartsız kayıt sadık sayılmaz', () => {
    assert.equal(isLoyalGuest(member('BRONZE'), 'BRONZE'), false);
    assert.equal(isLoyalGuest(member('GOLD', 'SUSPENDED'), 'BRONZE'), false);
    assert.equal(isLoyalGuest(null, 'BRONZE'), false);
    assert.equal(isLoyalGuest({ tags: ['Balayı'], loyaltyAccount: null }, null), false);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { netOfTaxes } from './net-spend.js';

describe('vergi hariç harcama', () => {
  const taxes = [
    { rate: '20', isIncluded: true, appliesTo: ['SPA', 'OTHER'] },
    { rate: '2', isIncluded: false, appliesTo: ['ROOM'] },
  ];

  it('ödenen toplamdan kategorinin vergileri düşülür (dahil ya da hariç fark etmez: ödenen tutar vergili)', () => {
    assert.equal(netOfTaxes('2400.00', taxes, 'SPA'), '2000.00');
    assert.equal(netOfTaxes('1020.00', taxes, 'ROOM'), '1000.00');
  });

  it('vergisi olmayan kategoride tutar aynen kalır', () => {
    assert.equal(netOfTaxes('500.00', taxes, 'MINIBAR'), '500.00');
  });
});

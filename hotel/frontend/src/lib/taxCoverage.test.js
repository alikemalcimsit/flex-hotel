import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { untaxedCategories } from './taxCoverage.js';

describe('vergisiz kalan kalemler', () => {
  it('hiçbir verginin uygulanmadığı kalemleri sırasıyla döndürür', () => {
    const taxes = [{ appliesTo: ['ROOM', 'FNB'] }];
    assert.deepEqual(untaxedCategories(taxes), ['MINIBAR', 'LAUNDRY', 'SPA', 'OTHER']);
  });

  it('bütün kalemler bir vergiyle kaplıysa boş döner', () => {
    const taxes = [{ appliesTo: ['ROOM', 'FNB', 'MINIBAR'] }, { appliesTo: ['LAUNDRY', 'SPA', 'OTHER'] }];
    assert.deepEqual(untaxedCategories(taxes), []);
  });

  it('hiç vergi yoksa boş döner (boş liste ayrıca anlatılıyor)', () => {
    assert.deepEqual(untaxedCategories([]), []);
  });
});

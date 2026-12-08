import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { weekdayShort } from './weekday.js';

describe('kısa gün adı', () => {
  it('1 = pazartesi … 7 = pazar; pazartesi ile pazar karışmaz', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(weekdayShort), ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']);
  });
});

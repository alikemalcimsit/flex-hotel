import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { expandHours, groupHours, hoursSummary, minutesLeft, onlineOrderActions } from './onlineOrder.js';

describe('online sipariş — panodaki işlemler', () => {
  it('kapıda ödemeli: onayla / reddet; ödenmiş: mutfağa gönder; ödeme bekleyen (sürse de) iptal edilir', () => {
    const access = { canOperate: true };
    assert.deepEqual(onlineOrderActions({ status: 'PENDING_CONFIRMATION', linkStatus: null }, access), ['confirm', 'reject']);
    assert.deepEqual(onlineOrderActions({ status: 'PAID', linkStatus: 'PAID' }, access), ['send']);
    assert.deepEqual(onlineOrderActions({ status: 'PENDING_PAYMENT', linkStatus: 'OPEN' }, access), ['reject']);
    assert.deepEqual(onlineOrderActions({ status: 'PENDING_PAYMENT', linkStatus: 'PROCESSING' }, access), ['reject']);
    assert.deepEqual(onlineOrderActions({ status: 'PENDING_CONFIRMATION', linkStatus: null }, { canOperate: false }), []);
  });

  it('kalan dakika yukarı yuvarlanır, geçince 0', () => {
    const now = Date.parse('2026-12-02T10:00:00Z');
    assert.equal(minutesLeft('2026-12-02T10:11:30Z', now), 12);
    assert.equal(minutesLeft('2026-12-02T09:59:00Z', now), 0);
    assert.equal(minutesLeft(null, now), null);
  });
});

describe('online sipariş — açık saatler', () => {
  const hours = [
    ...[1, 2, 3, 4, 5].map((day) => ({ day, from: '11:00', to: '22:00' })),
    { day: 6, from: '12:00', to: '23:00' },
    { day: 7, from: '12:00', to: '23:00' },
  ];

  it('özet aynı aralığı birleştirir; boşsa her zaman', () => {
    assert.equal(hoursSummary(hours), 'Pzt–Cum 11:00–22:00 · Cmt, Paz 12:00–23:00');
    assert.equal(hoursSummary([]), 'Açık vardiya varken her zaman');
  });

  it('form satırları ↔ ayar biçimi birebir', () => {
    const rows = groupHours(hours);
    assert.deepEqual(rows, [
      { days: [1, 2, 3, 4, 5], from: '11:00', to: '22:00' },
      { days: [6, 7], from: '12:00', to: '23:00' },
    ]);
    assert.deepEqual(expandHours(rows), hours);
  });
});

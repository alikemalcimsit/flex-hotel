import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canResize, dayIndexAt, decideDrop, ghostFor, minimumCheckOut, nightsBetween } from './dateDrag.js';

/** 10–23 Aralık penceresi (14 gece). */
const DATES = Array.from({ length: 14 }, (_, index) => `2026-12-${String(10 + index).padStart(2, '0')}`);
const TODAY = '2026-12-12';

/** 15–18 Aralık, oda r1, kesin; 16'sından (pencerede 6. sütun) tutuldu. */
const stay = (overrides = {}) => ({
  mode: 'MOVE',
  roomId: 'r1',
  checkIn: '2026-12-15',
  checkOut: '2026-12-18',
  status: 'CONFIRMED',
  grabIndex: 6,
  ...overrides,
});

describe('dayIndexAt — fare konumu → gece sütunu', () => {
  const row = { rowLeft: 100, rowWidth: 188 + 14 * 60, roomColumnPx: 188, dayCount: 14 };

  it('oda sütunundan sonraki ilk 60 px ilk gecedir', () => {
    assert.equal(dayIndexAt({ ...row, clientX: 100 + 188 }), 0);
    assert.equal(dayIndexAt({ ...row, clientX: 100 + 188 + 59 }), 0);
    assert.equal(dayIndexAt({ ...row, clientX: 100 + 188 + 60 }), 1);
  });

  it('oda sütununun üstü sütun değildir; sağ kenar son geceye sıkışır', () => {
    assert.equal(dayIndexAt({ ...row, clientX: 150 }), null);
    assert.equal(dayIndexAt({ ...row, clientX: 100 + 188 + 14 * 60 + 5 }), 13);
  });

  it('boş pencerede ya da genişlik yokken null', () => {
    assert.equal(dayIndexAt({ ...row, dayCount: 0, clientX: 400 }), null);
    assert.equal(dayIndexAt({ ...row, rowWidth: 100, clientX: 400 }), null);
  });
});

describe('decideDrop — kaydırma', () => {
  it('aynı satırda 2 gece sağa: 15–18 → 17–20, uzunluk korunur', () => {
    const decision = decideDrop({ payload: stay(), roomId: 'r1', dropIndex: 8, dates: DATES, today: TODAY });
    assert.deepEqual(decision, { type: 'DATES', mode: 'SHIFT', checkIn: '2026-12-17', checkOut: '2026-12-20' });
    assert.equal(nightsBetween(decision.checkIn, decision.checkOut), 3);
  });

  it('aynı satırda aynı sütun: hiçbir şey olmaz (tıklama gibi)', () => {
    assert.deepEqual(decideDrop({ payload: stay(), roomId: 'r1', dropIndex: 6, dates: DATES, today: TODAY }), { type: 'NONE' });
  });

  it('başka satır, gün farkı yok: oda değişikliği (eski davranış)', () => {
    assert.deepEqual(decideDrop({ payload: stay(), roomId: 'r2', dropIndex: 6, dates: DATES, today: TODAY }), { type: 'ROOM' });
  });

  it('başka satır ve başka gün: reddedilir (önce biri, sonra öteki)', () => {
    assert.deepEqual(decideDrop({ payload: stay(), roomId: 'r2', dropIndex: 9, dates: DATES, today: TODAY }), {
      type: 'REFUSED',
      reason: 'ROOM_AND_DATES',
    });
  });

  it('oda bekleyenler şeridinden gelen kart her zaman oda atamasıdır', () => {
    const payload = stay({ roomId: null, grabIndex: undefined });
    assert.deepEqual(decideDrop({ payload, roomId: 'r2', dropIndex: 3, dates: DATES, today: TODAY }), { type: 'ROOM' });
  });

  it('içerideki misafir kaydırılamaz (giriş tarihi kilitli)', () => {
    const payload = stay({ status: 'CHECKED_IN', checkIn: '2026-12-11' });
    assert.deepEqual(decideDrop({ payload, roomId: 'r1', dropIndex: 8, dates: DATES, today: TODAY }), {
      type: 'REFUSED',
      reason: 'IN_HOUSE_SHIFT',
    });
  });

  it('bitmiş konaklama kaydırılamaz', () => {
    const payload = stay({ status: 'CHECKED_OUT' });
    assert.equal(decideDrop({ payload, roomId: 'r1', dropIndex: 8, dates: DATES, today: TODAY }).reason, 'ENDED');
  });

  it('girişi otelin bugününden öncesine çekilemez', () => {
    // 15 → 11 (bugün 12)
    assert.equal(decideDrop({ payload: stay(), roomId: 'r1', dropIndex: 2, dates: DATES, today: TODAY }).reason, 'PAST_ARRIVAL');
    // 15 → 12 olur
    assert.equal(decideDrop({ payload: stay(), roomId: 'r1', dropIndex: 3, dates: DATES, today: TODAY }).type, 'DATES');
  });
});

describe('decideDrop — uzatma / kısaltma', () => {
  const resize = (overrides) => stay({ mode: 'RESIZE', grabIndex: null, ...overrides });

  it('bırakılan sütun son gece olur: 15–18 → 15–20 (19 sütununa bırakıldı)', () => {
    assert.deepEqual(decideDrop({ payload: resize(), roomId: 'r1', dropIndex: 9, dates: DATES, today: TODAY }), {
      type: 'DATES',
      mode: 'RESIZE',
      checkIn: '2026-12-15',
      checkOut: '2026-12-20',
    });
  });

  it('kısaltma: 15–18 → 15–16', () => {
    assert.equal(decideDrop({ payload: resize(), roomId: 'r1', dropIndex: 5, dates: DATES, today: TODAY }).checkOut, '2026-12-16');
  });

  it('çıkış girişten sonra kalmalı', () => {
    const decision = decideDrop({ payload: resize(), roomId: 'r1', dropIndex: 4, dates: DATES, today: TODAY });
    assert.deepEqual(decision, { type: 'REFUSED', reason: 'CHECKOUT_TOO_EARLY', minCheckOut: '2026-12-16' });
  });

  it('içerideki misafir: çıkış otelin bugününden sonra kalmalı; uzatma serbest', () => {
    const inHouse = resize({ status: 'CHECKED_IN', checkIn: '2026-12-10', checkOut: '2026-12-14' });
    assert.equal(decideDrop({ payload: inHouse, roomId: 'r1', dropIndex: 1, dates: DATES, today: TODAY }).reason, 'CHECKOUT_TOO_EARLY');
    assert.equal(decideDrop({ payload: inHouse, roomId: 'r1', dropIndex: 2, dates: DATES, today: TODAY }).checkOut, '2026-12-13');
    assert.equal(decideDrop({ payload: inHouse, roomId: 'r1', dropIndex: 5, dates: DATES, today: TODAY }).checkOut, '2026-12-16');
  });

  it('aynı çıkış: hiçbir şey olmaz; başka satır: reddedilir', () => {
    assert.deepEqual(decideDrop({ payload: resize(), roomId: 'r1', dropIndex: 7, dates: DATES, today: TODAY }), { type: 'NONE' });
    assert.equal(decideDrop({ payload: resize(), roomId: 'r2', dropIndex: 9, dates: DATES, today: TODAY }).reason, 'OTHER_ROOM_RESIZE');
  });

  it('minimumCheckOut: max(giriş, bugün) + 1', () => {
    assert.equal(minimumCheckOut({ checkIn: '2026-12-15' }, TODAY), '2026-12-16');
    assert.equal(minimumCheckOut({ checkIn: '2026-12-01' }, TODAY), '2026-12-13');
  });

  it('pencereden taşan bar uzatılamaz (görünen kenar gerçek çıkış değil); bitmiş ve taşınmış dilim de', () => {
    assert.equal(canResize({ status: 'CONFIRMED' }), true);
    assert.equal(canResize({ status: 'CONFIRMED', continuesAfter: true }), false);
    assert.equal(canResize({ status: 'CHECKED_IN', movedOut: true }), false);
    assert.equal(canResize({ status: 'CHECKED_OUT' }), false);
  });
});

describe('ghostFor — sürüklerken hedef bar', () => {
  it('geçerli kaydırmada pencere içi konum', () => {
    assert.deepEqual(ghostFor({ payload: stay(), roomId: 'r1', dropIndex: 8, dates: DATES, today: TODAY }), {
      startIndex: 7,
      span: 3,
      checkIn: '2026-12-17',
      checkOut: '2026-12-20',
    });
  });

  it('pencereden taşan kısım kırpılır', () => {
    const ghost = ghostFor({ payload: stay(), roomId: 'r1', dropIndex: 13, dates: DATES, today: TODAY });
    assert.deepEqual([ghost.startIndex, ghost.span], [12, 2]);
  });

  it('geçersiz bırakmada hayalet yok', () => {
    assert.equal(ghostFor({ payload: stay(), roomId: 'r2', dropIndex: 8, dates: DATES, today: TODAY }), null);
    assert.equal(ghostFor({ payload: stay(), roomId: 'r1', dropIndex: 6, dates: DATES, today: TODAY }), null);
  });
});

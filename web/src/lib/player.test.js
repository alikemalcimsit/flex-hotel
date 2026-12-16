import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bufferedEnd, clamp, formatClock, keyAction, ratioFromPointer, SEEK_STEP, SEEK_STEP_LONG } from './player.js'

const key = (k, extra = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...extra })

test('formatClock dakika ve saat biçimi', () => {
  assert.equal(formatClock(0), '0:00')
  assert.equal(formatClock(5.9), '0:05')
  assert.equal(formatClock(65), '1:05')
  assert.equal(formatClock(125.312), '2:05')
  assert.equal(formatClock(3725), '1:02:05')
})

test('formatClock geçersiz değerde 0:00 (meta veri gelmeden)', () => {
  assert.equal(formatClock(NaN), '0:00')
  assert.equal(formatClock(Infinity), '0:00')
  assert.equal(formatClock(-3), '0:00')
  assert.equal(formatClock(undefined), '0:00')
})

test('clamp sınırları', () => {
  assert.equal(clamp(1.3, 0, 1), 1)
  assert.equal(clamp(-0.2, 0, 1), 0)
  assert.equal(clamp(0.4, 0, 1), 0.4)
})

test('ratioFromPointer çubuğun dışında da 0–1 arasında kalır', () => {
  const rect = { left: 100, width: 400 }
  assert.equal(ratioFromPointer(100, rect), 0)
  assert.equal(ratioFromPointer(300, rect), 0.5)
  assert.equal(ratioFromPointer(900, rect), 1)
  assert.equal(ratioFromPointer(20, rect), 0)
  assert.equal(ratioFromPointer(300, { left: 0, width: 0 }), 0)
  assert.equal(ratioFromPointer(300, null), 0)
})

test('bufferedEnd şu anki konumu içeren aralığın sonunu verir', () => {
  const ranges = (list) => ({ length: list.length, start: (i) => list[i][0], end: (i) => list[i][1] })
  assert.equal(bufferedEnd(ranges([[0, 20], [40, 60]]), 10), 20)
  assert.equal(bufferedEnd(ranges([[0, 20], [40, 60]]), 45), 60)
  assert.equal(bufferedEnd(ranges([[0, 20], [40, 60]]), 30), 0)
  assert.equal(bufferedEnd(ranges([[10.2, 20]]), 10), 20, 'yarım saniyelik pay')
  assert.equal(bufferedEnd(null, 3), 0)
})

test('keyAction oynat/durdur ve sarma tuşları', () => {
  assert.deepEqual(keyAction(key(' ')), { type: 'toggle' })
  assert.deepEqual(keyAction(key('K')), { type: 'toggle' }, 'büyük harf de çalışır')
  assert.deepEqual(keyAction(key('ArrowRight')), { type: 'seek', by: SEEK_STEP })
  assert.deepEqual(keyAction(key('ArrowLeft')), { type: 'seek', by: -SEEK_STEP })
  assert.deepEqual(keyAction(key('l')), { type: 'seek', by: SEEK_STEP_LONG })
  assert.deepEqual(keyAction(key('j')), { type: 'seek', by: -SEEK_STEP_LONG })
  assert.deepEqual(keyAction(key('m')), { type: 'mute' })
  assert.deepEqual(keyAction(key('f')), { type: 'fullscreen' })
  assert.deepEqual(keyAction(key('N', { shiftKey: true })), { type: 'next' })
  assert.deepEqual(keyAction(key('7')), { type: 'seekTo', ratio: 0.7 })
  assert.deepEqual(keyAction(key('0')), { type: 'seekTo', ratio: 0 })
})

test('keyAction ↑/↓ ve Home/End yalnız oynatıcının içinde', () => {
  assert.equal(keyAction(key('ArrowUp')), null)
  assert.equal(keyAction(key('End')), null)
  assert.equal(keyAction(key('ArrowUp'), { insidePlayer: true }).type, 'volume')
  assert.ok(keyAction(key('ArrowDown'), { insidePlayer: true }).by < 0)
  assert.deepEqual(keyAction(key('End'), { insidePlayer: true }), { type: 'seekTo', ratio: 1 })
})

test('keyAction kısayol tuşlarıyla birlikte ve bilinmeyen tuşta null', () => {
  assert.equal(keyAction(key('f', { ctrlKey: true })), null, 'Ctrl+F tarayıcının araması kalır')
  assert.equal(keyAction(key('r', { metaKey: true })), null)
  assert.equal(keyAction(key('Tab')), null)
  assert.equal(keyAction(key('x')), null)
  assert.equal(keyAction(key('Enter')), null, 'Enter düğmelerin kendi işi')
  assert.equal(keyAction({}), null)
})

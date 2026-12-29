import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dayTiles, greetingOf, tilesForRole } from './dayView.js';
import { isAppleHandheld, startPath } from './device.js';

const formatPercent = (value) => `%${value}`;
const frontDesk = { arrivals: { expected: 12, checkedIn: 3 }, departures: { expected: 1001, overdue: 1, checkedOut: 4 }, inHouse: 80, countCap: 1000 };

describe('ana ekranın sayıları', () => {
  it('yalnız verisi gelen alanlar; izni olmayanın kutusu yok', () => {
    assert.deepEqual(dayTiles({ formatPercent, messages: null, approvals: null }), []);
    const ids = dayTiles({ formatPercent, frontDesk, requests: { count: 2, urgent: false } }).map((tile) => tile.id);
    assert.deepEqual(ids, ['arrivals', 'departures', 'inHouse', 'requests']);
  });
  it('kesilen sayım "+" ile, geciken çıkış acil', () => {
    const departures = dayTiles({ formatPercent, frontDesk })[1];
    assert.deepEqual([departures.value, departures.isUrgent, departures.detail], ['1000+', true, 4]);
  });
  it('sıfır iş acil sayılmaz', () => {
    assert.equal(dayTiles({ formatPercent, tasks: { count: 0, urgent: true } })[0].isUrgent, false);
  });
  it('kat görevlisi kendi listesine, şef panoya gider', () => {
    const housekeeping = { open: 5, issues: 0, done: 9 };
    assert.equal(dayTiles({ formatPercent, housekeeping, isCleaner: true })[0].to, '/kat-hizmetleri/gorevlerim');
    assert.equal(dayTiles({ formatPercent, housekeeping })[0].to, '/kat-hizmetleri/gorevler');
  });
  it('doluluk dilin yüzde biçimiyle', () => {
    assert.deepEqual(dayTiles({ formatPercent, dashboard: { today: { occupancyPct: 71, available: 12 } } })[0], { id: 'occupancy', to: '/', value: '%71', detail: 12, isUrgent: false });
  });
});

it('rolün asıl işi başa gelir, eksik sayı sırayı bozmaz', () => {
  const tiles = ['arrivals', 'departures', 'housekeeping', 'tasks'].map((id) => ({ id }));
  assert.deepEqual(tilesForRole(tiles, 'HOUSEKEEPING').map((tile) => tile.id), ['housekeeping', 'tasks', 'arrivals', 'departures']);
  assert.deepEqual(tilesForRole(tiles, 'ADMIN'), tiles);
  assert.deepEqual(tilesForRole(tiles, undefined), tiles);
});

it('selamlama otelin saatine göre', () => {
  assert.deepEqual([4, 5, 11, 12, 17, 18, 0].map(greetingOf), ['evening', 'morning', 'morning', 'day', 'day', 'evening', 'evening']);
});

it('iPad masaüstü gibi görünse de tanınır, Mac tanınmaz', () => {
  const nav = (userAgent, platform = '', maxTouchPoints = 0) => /** @type {any} */ ({ userAgent, platform, maxTouchPoints });
  assert.equal(isAppleHandheld(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')), true);
  assert.equal(isAppleHandheld(nav('Mozilla/5.0 (Macintosh)', 'MacIntel', 5)), true);
  assert.equal(isAppleHandheld(nav('Mozilla/5.0 (Macintosh)', 'MacIntel', 0)), false);
  assert.equal(isAppleHandheld(nav('Mozilla/5.0 (Linux; Android 15)')), false);
});

it('derin bağlantı yalnız uygulamanın içine döner', () => {
  assert.equal(startPath('?p=%2Fmobil%2Fuyari%2F1%3Fotel%3Dh'), '/mobil/uyari/1?otel=h');
  for (const search of ['', '?p=https://kotu.site', '?p=//kotu.site', '?p=/ayarlar', '?p=/mobil', '?p=/mobil/index.html']) assert.equal(startPath(search), '/mobil/', search);
});

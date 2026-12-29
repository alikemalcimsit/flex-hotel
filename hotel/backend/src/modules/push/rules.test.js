import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PUSH_DEFAULTS, pushPreferencesSchema, pushSubscribeSchema } from '@hotelos/hotel-contracts';
import { PUSH_TTL_MS, nextPushAttempt, pushPayload, shouldPush } from './rules.js';

const alert = (extra = {}) => ({ id: 'u1', hotelId: 'h1', kind: 'GUEST_MESSAGE', severity: 'INFO', userId: null, title: 'Ayşe Yılmaz yazdı', body: 'Havlu istiyor', ...extra });
const preferences = (extra = {}) => ({ ...PUSH_DEFAULTS, mutedKinds: [], ...extra });
/** İstanbul 14:00 ve 02:30. */
const day = { now: new Date('2027-01-05T11:00:00Z'), timeZone: 'Europe/Istanbul' };
const night = { now: new Date('2027-01-05T23:30:00Z'), timeZone: 'Europe/Istanbul' };

describe('uyarı telefona gider mi', () => {
  it('varsayılan: bana gelenler ve dikkat isteyenler gelir, bilgi amaçlı genel uyarı gelmez', () => {
    assert.equal(shouldPush(alert(), preferences(), day), false);
    assert.equal(shouldPush(alert({ userId: 'ben' }), preferences(), day), true);
    assert.equal(shouldPush(alert({ severity: 'WARNING' }), preferences(), day), true);
  });

  it('"hepsi" ve "yalnız acil"', () => {
    assert.equal(shouldPush(alert(), preferences({ level: 'ALL' }), day), true);
    assert.equal(shouldPush(alert({ severity: 'WARNING', userId: 'ben' }), preferences({ level: 'URGENT' }), day), false);
    assert.equal(shouldPush(alert({ severity: 'CRITICAL' }), preferences({ level: 'URGENT' }), day), true);
  });

  it('zilde kapatılan tür acil olsa da gelmez', () => {
    assert.equal(shouldPush(alert({ severity: 'CRITICAL' }), preferences({ level: 'ALL', mutedKinds: ['GUEST_MESSAGE'] }), day), false);
  });

  it('sessiz saat otelin saatiyle ve gece yarısını aşarak; acil olan istenirse geçer', () => {
    const quiet = { level: 'ALL', quietFrom: '22:00', quietTo: '07:00' };
    assert.equal(shouldPush(alert(), preferences(quiet), day), true);
    assert.equal(shouldPush(alert(), preferences(quiet), night), false);
    assert.equal(shouldPush(alert({ severity: 'CRITICAL' }), preferences(quiet), night), true);
    assert.equal(shouldPush(alert({ severity: 'CRITICAL' }), preferences({ ...quiet, urgentInQuiet: false }), night), false);
  });
});

describe('telefona giden içerik', () => {
  it('ayrıntı gizliyse misafirin adı ve metin hiç gönderilmez', () => {
    const open = pushPayload(alert(), { hideDetails: false, locale: 'tr', hotelName: null });
    assert.deepEqual([open.title, open.body, open.tag], ['Ayşe Yılmaz yazdı', 'Havlu istiyor', 'u1']);
    const hidden = pushPayload(alert(), { hideDetails: true, locale: 'tr', hotelName: 'Liman' });
    assert.ok(!JSON.stringify(hidden).includes('Ayşe') && !JSON.stringify(hidden).includes('Havlu'));
    assert.deepEqual([hidden.kind, hidden.hotelName, hidden.url], ['GUEST_MESSAGE', 'Liman', '/mobil/uyari/u1?otel=h1']);
  });
});

describe('yeniden deneme', () => {
  const now = new Date('2027-01-05T11:00:00Z');
  it('aralık artar, servisin istediği bekleme kısaltılmaz, üç denemeden sonra durur', () => {
    const wait = (attempts, retryAfterMs) => nextPushAttempt({ attempts, occurredAt: now, now, retryAfterMs })?.getTime() - now.getTime();
    assert.deepEqual([wait(1), wait(2), wait(3)], [30_000, 120_000, 600_000]);
    assert.equal(wait(1, 300_000), 300_000);
    assert.equal(nextPushAttempt({ attempts: 4, occurredAt: now, now }), null);
  });
  it('eskiyen uyarı denenmez', () => {
    assert.equal(nextPushAttempt({ attempts: 1, occurredAt: new Date(now.getTime() - PUSH_TTL_MS), now }), null);
  });
});

describe('istek doğrulaması', () => {
  const message = (result) => result.error?.issues[0].message;
  it('sessiz saat ikisi birlikte ve farklı yazılır', () => {
    const base = { ...PUSH_DEFAULTS };
    assert.ok(pushPreferencesSchema.safeParse(base).success);
    assert.ok(pushPreferencesSchema.safeParse({ ...base, quietFrom: '22:00', quietTo: '07:00' }).success);
    assert.match(message(pushPreferencesSchema.safeParse({ ...base, quietFrom: '22:00' })), /birlikte/);
    assert.match(message(pushPreferencesSchema.safeParse({ ...base, quietFrom: '22:00', quietTo: '22:00' })), /aynı olamaz/);
    assert.match(message(pushPreferencesSchema.safeParse({ ...base, quietFrom: '25:00', quietTo: '07:00' })), /SS:DD/);
  });
  it('cihaz kaydı yalnız https adres ve doğru uzunlukta anahtarla', () => {
    const good = { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } };
    assert.ok(pushSubscribeSchema.safeParse(good).success);
    assert.ok(!pushSubscribeSchema.safeParse({ ...good, endpoint: 'http://fcm.googleapis.com/x' }).success);
    assert.ok(!pushSubscribeSchema.safeParse({ ...good, keys: { ...good.keys, auth: 'kisa' } }).success);
  });
});

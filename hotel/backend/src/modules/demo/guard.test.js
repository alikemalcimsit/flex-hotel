import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEMO_QUOTAS, DEMO_RESTRICTED_PREFIXES, demoQuotaDemand, demoQuotaKind, isRestrictedDemoRequest } from './guard.js';

describe('demo koruması (saf kurallar)', () => {
  it('dış bağlantı ayarlarına yazma kısıtlı, okuma serbest', () => {
    assert.equal(isRestrictedDemoRequest('PUT', '/kbs/settings'), true);
    assert.equal(isRestrictedDemoRequest('POST', '/payment-gateway/settings/test'), true);
    assert.equal(isRestrictedDemoRequest('POST', '/devices/lock'), true);
    assert.equal(isRestrictedDemoRequest('GET', '/kbs/settings'), false);
    assert.equal(isRestrictedDemoRequest('HEAD', '/kbs/settings'), false);
  });

  it('yol önekleri segment bazında eşleşir: /kbs/settings-x kısıtlı değil, /rooms etkilenmez', () => {
    assert.equal(isRestrictedDemoRequest('PUT', '/kbs/settings-baska'), false);
    assert.equal(isRestrictedDemoRequest('POST', '/rooms'), false);
    assert.equal(isRestrictedDemoRequest('PUT', '/kbs/settings?x=1'), true);
  });

  it('kısıt listesi zincir ve açık API\'yi de kapsar', () => {
    for (const prefix of ['/chain', '/integrations', '/ai/settings']) assert.ok(DEMO_RESTRICTED_PREFIXES.includes(prefix), prefix);
  });

  it('kota yalnız oda ve kullanıcı oluşturmaya uygulanır', () => {
    assert.equal(demoQuotaKind('POST', '/rooms'), 'rooms');
    assert.equal(demoQuotaKind('POST', '/rooms/'), 'rooms');
    assert.equal(demoQuotaKind('POST', '/users?x=1'), 'users');
    assert.equal(demoQuotaKind('GET', '/rooms'), null);
    assert.equal(demoQuotaKind('PUT', '/rooms/abc'), null);
    assert.equal(demoQuotaKind('POST', '/rooms/abc/status'), null);
    assert.ok(DEMO_QUOTAS.rooms >= 60, 'en büyük örnek tesis (61+ → 60 oda) kotaya takılmaz');
  });

  it('yurt yatağı ve marina bağlama yeri açan uçlar da oda kotasına girer', () => {
    for (const pattern of ['/dormitory/rooms', '/dormitory/rooms/:id/beds', '/marina/berths', '/marina/berths/bulk']) {
      assert.equal(demoQuotaKind('POST', pattern), 'rooms', pattern);
    }
    assert.equal(demoQuotaKind('GET', '/dormitory/rooms'), null);
    assert.equal(demoQuotaKind('PATCH', '/marina/berths/:id'), null);
  });

  it('toplu açılış gövdedeki adet kadar kota tüketir; okunamayan adet 1 sayılır', () => {
    assert.equal(demoQuotaDemand('/rooms', {}), 1);
    assert.equal(demoQuotaDemand('/dormitory/rooms', { bedCount: 4 }), 4);
    assert.equal(demoQuotaDemand('/dormitory/rooms/:id/beds', { count: '3' }), 3);
    assert.equal(demoQuotaDemand('/marina/berths/bulk', { count: 150 }), 150);
    assert.equal(demoQuotaDemand('/marina/berths/bulk', { count: 'x' }), 1);
    assert.equal(demoQuotaDemand('/marina/berths/bulk', null), 1);
    assert.equal(demoQuotaDemand('/marina/berths', { count: 50 }), 1, 'tekli uçta adet alanı yok sayılır');
  });
});

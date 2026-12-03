import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { isLicenseExempt, routeOwner, subscriberOwner } from '@hotelos/hotel-contracts';
import { buildApp } from '../../app.js';
import { actorCatalog } from '../../lib/actors.js';
import { eventBus } from '../../lib/events.js';
import { hasPublicResolver } from './gate.js';

/**
 * Lisans kapısı kapsama testi (modül 72): kapı yalnız kataloğa yazılmış uçları denetler. Kataloğa sahibi yazılmamış yeni bir
 * uç, aktör ya da dinleyici lisanssız oteller için SESSİZCE açık kalır; bu test onu açılışta kırar.
 */

/** Modülsüz altyapı dinleyicileri: önbellek tazeleyiciler; her otelde çalışır. Yeni dinleyici buraya ya da kataloğa yazılmalı. */
const UNOWNED_SUBSCRIBERS = Object.freeze(['settings-cache', 'license-cache']);
const UNOWNED_SUBSCRIBER_PREFIXES = Object.freeze(['live-version:']);

describe('lisans kapısı kapsamı', () => {
  let app;
  before(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  after(() => app.close());

  it('kayıtlı her uç muaf ya da TAM BİR modüle ait (sahipsiz uç yok)', () => {
    const unmapped = [...new Set(app.registeredRoutes.map((route) => route.url))].filter((url) => !isLicenseExempt(url) && !routeOwner(url));
    assert.deepEqual(unmapped, [], `Sahibi olmayan uçlar (hotel/contracts/modules.js'e ekleyin): ${unmapped.join(', ')}`);
  });

  it('kapıdan geçen her herkese açık ön ekin oteli çözen işlevi var', () => {
    const publicPrefixes = new Set(
      app.registeredRoutes
        .map((route) => routeOwner(route.url))
        .filter((owner) => owner?.kind === 'public')
        .map((owner) => owner.prefix),
    );
    for (const prefix of publicPrefixes) assert.ok(hasPublicResolver(prefix), `${prefix} için otel çözücü yok (gate.js PUBLIC_RESOLVERS)`);
  });

  it('kapıdan geçmeyen (ungated) uçlar katalogda bilinçli olarak yazılı', () => {
    const ungated = [...new Set(app.registeredRoutes.map((route) => routeOwner(route.url)).filter((owner) => owner?.kind === 'ungated').map((owner) => owner.prefix))];
    assert.deepEqual(ungated.sort(), ['/channel-ical', '/device-bridge', '/v1', '/v1/dorm', '/webchat', '/webhooks/channex', '/webhooks/whatsapp']);
  });

  it('her aktörün bildirgedeki modülü katalogdaki sahibiyle aynı', () => {
    for (const { manifest } of actorCatalog()) {
      assert.ok(manifest.module, `${manifest.name}: bildirgede module yok`);
      assert.equal(subscriberOwner(manifest.name), manifest.module, `${manifest.name}: katalogdaki sahibi farklı`);
    }
  });

  it('her olay dinleyicisi katalogda sahipli ya da bilinçli olarak modülsüz', () => {
    const names = new Set(Object.values(eventBus.subscriptions()).flat());
    const unowned = [...names].filter(
      (name) => !subscriberOwner(name) && !UNOWNED_SUBSCRIBERS.includes(name) && !UNOWNED_SUBSCRIBER_PREFIXES.some((prefix) => name.startsWith(prefix)),
    );
    assert.deepEqual(unowned, [], `Sahibi olmayan dinleyiciler (modules.js subscribers'a ekleyin): ${unowned.join(', ')}`);
  });
});

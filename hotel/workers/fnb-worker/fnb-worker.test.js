import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ActorRegistry } from '@hotelos/actor-kit';
import { createFnbWorker, fnbWorkerManifest } from './index.js';

/**
 * Restoran aktörünün karar mantığı: ödenen online sipariş servise gider; iş kuralı hatası (vardiya yok) tekrar
 * denenmez ve "Restoran" manuel görevine düşer; kapalıyken iş personele düşer; aynı olay iki kez gelse de bir kez
 * işlenir (sahte bus + olay kimliği defteri). Veritabanı yok — servis sahte, davranış gerçek.
 */

const HOTEL = '11111111-1111-4111-8111-111111111111';
const ORDER = '22222222-2222-4222-8222-222222222222';
const LINK = '33333333-3333-4333-8333-333333333333';

const paid = { hotelId: HOTEL, onlineOrderId: ORDER, linkId: LINK, number: 'PS-2026-000042', amount: '485.00', currency: 'TRY' };
const envelope = (id = 'evt-1') => ({ id, name: 'fnb.online_order.paid', correlationId: 'zincir', hop: 1 });

function makeHarness({ release, isEnabled = async () => true } = {}) {
  const calls = { manualTasks: [], activity: [], service: [] };
  const processed = new Set();
  const worker = createFnbWorker(
    {
      releasePaidOnlineOrder: async (hotelId, payload) => {
        calls.service.push({ hotelId, payload });
        if (release) return release(hotelId, payload);
        return { released: true, message: 'Online sipariş PS-2026-000042 mutfağa düştü (485.00 TRY ön ödeme)', deliveryOrderId: 'd1' };
      },
    },
    {
      isProcessed: async (actor, eventId) => processed.has(`${actor}|${eventId}`),
      markProcessed: async (actor, eventId) => processed.add(`${actor}|${eventId}`),
      isEnabled,
      logActivity: async (entry) => calls.activity.push(entry),
      createManualTask: async (task) => calls.manualTasks.push(task),
      sleep: async () => {},
      logger: { warn: () => {}, error: () => {} },
    },
  );
  return { worker, calls };
}

/** Dağıtırken dinleyicinin dönüşünü bekleyen küçük bus. */
function makeBus() {
  const handlers = new Map();
  return {
    subscribe(name, _subscriber, handler) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
      return () => {};
    },
    async publish(name, payload, id) {
      for (const handler of handlers.get(name) ?? []) await handler(payload, { id, name, correlationId: 'z', hop: 0 });
    },
  };
}

describe('manifest', () => {
  it('yalnız ödenen online siparişi dinler; mutfak / stok / folyo olaylarını başka aktörlere bırakır', () => {
    assert.deepEqual([...fnbWorkerManifest.subscribes], ['fnb.online_order.paid']);
    for (const owned of ['fnb.order.placed', 'fnb.order.paid', 'fnb.order.charged']) assert.equal(fnbWorkerManifest.subscribes.includes(owned), false);
    assert.equal(fnbWorkerManifest.fallbackModule, 'Restoran');
    assert.equal(fnbWorkerManifest.type, 'worker');
  });
});

describe('fnb.online_order.paid', () => {
  it('servise siparişi verir, sonucu okunur yazar', async () => {
    const { worker, calls } = makeHarness();
    await worker.handle(paid, envelope());
    assert.deepEqual(calls.service, [{ hotelId: HOTEL, payload: paid }]);
    assert.equal(calls.activity.at(-1).level, 'INFO');
    assert.match(calls.activity.at(-1).message, /mutfağa düştü/);
    assert.equal(calls.activity.at(-1).meta.deliveryOrderId, 'd1');
    assert.equal(calls.manualTasks.length, 0);
  });

  it('iptal edilmiş siparişe ödeme: düşürmez, iade bilgisi izde', async () => {
    const { worker, calls } = makeHarness({ release: async () => ({ released: false, refundNeeded: true, message: 'Sipariş PS-2026-000042 iptal edilmişti; ödeme iadesi için zil çalındı' }) });
    await worker.handle(paid, envelope());
    assert.equal(calls.activity.at(-1).meta.refundNeeded, true);
    assert.equal(calls.manualTasks.length, 0);
  });

  it('iş kuralı hatası (açık vardiya yok) tekrar denenmez; "Restoran" görevine düşer', async () => {
    let attempts = 0;
    const failure = Object.assign(new Error('Açık garson vardiyası yok'), { statusCode: 409 });
    const { worker, calls } = makeHarness({
      release: async () => {
        attempts += 1;
        throw failure;
      },
    });
    await worker.handle(paid, envelope());
    assert.equal(attempts, 1);
    assert.equal(calls.manualTasks.length, 1);
    assert.equal(calls.manualTasks[0].module, 'Restoran');
    assert.match(calls.manualTasks[0].title, /Online sipariş PS-2026-000042 ödendi \(485.00 TRY\); mutfağa gönderin/);
    assert.equal(calls.activity.at(-1).level, 'ERROR');
  });

  it('geçici hata yeniden denenir', async () => {
    let attempts = 0;
    const { worker, calls } = makeHarness({
      release: async () => {
        attempts += 1;
        if (attempts < 2) throw new Error('bağlantı koptu');
        return { released: true, message: 'ok', deliveryOrderId: 'd1' };
      },
    });
    await worker.handle(paid, envelope());
    assert.equal(attempts, 2);
    assert.equal(calls.manualTasks.length, 0);
  });

  it('aktör kapalıyken iş personele düşer (servis çağrılmaz)', async () => {
    const { worker, calls } = makeHarness({ isEnabled: async () => false });
    await worker.handle(paid, envelope());
    assert.equal(calls.service.length, 0);
    assert.equal(calls.manualTasks.length, 1);
    assert.match(calls.manualTasks[0].description, /kapalı/i);
  });
});

describe('sahte bus ile', () => {
  it('kayıt defterine bağlanır; aynı olay kimliği iki kez gelse de bir kez işlenir', async () => {
    const registry = new ActorRegistry();
    const { worker, calls } = makeHarness();
    registry.register(worker);
    const bus = makeBus();
    registry.bindAll(bus);
    await bus.publish('fnb.online_order.paid', paid, '00000000-0000-4000-8000-000000000001');
    await bus.publish('fnb.online_order.paid', paid, '00000000-0000-4000-8000-000000000001');
    await bus.publish('fnb.order.placed', { hotelId: HOTEL }, '00000000-0000-4000-8000-000000000002');
    await registry.idle?.();
    assert.equal(calls.service.length, 1);
  });
});

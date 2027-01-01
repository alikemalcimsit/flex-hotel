import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { createMemoryBackend } from '../offlineSnapshot.js';
import { ABANDONED_AFTER_MS, MAX_ATTEMPTS, MAX_ITEMS, createWorkQueue, isWorthWaiting } from './queue.js';
import { createSealedStore } from './stores.js';

/**
 * İnternetsiz yapılan işlerin sırası (modül 73): iş kaybolmaz, iki kez gitmez, sırası bozulmaz, geri çevrilen iş kişiye sorulur.
 */

const OWNER = { userId: 'u1', hotelId: 'h1' };
const HOUR = 60 * 60_000;
const offline = () => Object.assign(new Error('ağ yok'), { code: 'NETWORK' });
const refusal = (code, details, status = 409) => Object.assign(new Error(code), { code, status, details });

/** Sıraya alan basit kilit (tarayıcıda `navigator.locks`). */
function createLock() {
  const tails = new Map();
  return (name, work) => {
    const next = (tails.get(name) ?? Promise.resolve()).then(work, work);
    tails.set(name, next.catch(() => {}));
    return next;
  };
}

let backend, store, clock, calls, answer, settled, queue, current;
const build = () =>
  createWorkQueue({
    store,
    lock: createLock(),
    now: () => clock,
    isCurrent: (owner) => owner.userId === current.userId && owner.hotelId === current.hotelId,
    send: async (item) => {
      calls.push({ id: item.requestId, version: item.body.expectedUpdatedAt });
      return answer(item);
    },
    onSettled: (item, outcome) => settled.push([item.requestId, 'error' in outcome ? (outcome.error?.code ?? 'TOO_OLD') : 'SENT']),
  });
const add = (requestId, entityId = 'g1', version = 'v1', owner = OWNER) => queue.add(owner, { requestId, action: 'housekeeping.start', entityId, title: 'Oda 204', body: { expectedUpdatedAt: version } });
const ids = async (owner = OWNER) => (await queue.list(owner)).map((item) => item.requestId);

beforeEach(() => {
  backend = createMemoryBackend();
  store = createSealedStore(backend);
  clock = Date.parse('2027-01-04T10:00:00Z');
  calls = [];
  settled = [];
  current = OWNER;
  answer = (item) => ({ updatedAt: `${item.requestId}-sonrası` });
  queue = build();
});

describe('iş sırası', () => {
  it('bağlantı yokken iş durur, gelince yapıldığı sırayla gider; sonraki iş öncekinin sürümünü alır', async () => {
    answer = () => { throw offline(); };
    await add('başladım');
    await add('bitti');
    await add('başka', 'g2');
    await queue.drain(OWNER);
    assert.deepEqual(await ids(), ['başladım', 'bitti', 'başka']);
    assert.equal(calls.length, 1, 'ilk iş gidemeyince ötekiler denenmez');

    answer = (item) => ({ updatedAt: `${item.requestId}-sonrası` });
    calls = [];
    await queue.drain(OWNER);
    assert.deepEqual(calls, [{ id: 'başladım', version: 'v1' }, { id: 'bitti', version: 'başladım-sonrası' }, { id: 'başka', version: 'v1' }]);
    assert.deepEqual(await ids(), []);
  });

  it('uygulama kapanıp açılınca iş aynı numarayla durur; depoda okunur yazı yoktur', async () => {
    await add('başladım');
    queue = build();
    assert.deepEqual(await ids(), ['başladım']);
    const [name] = await store.names();
    assert.doesNotMatch(new TextDecoder().decode((await backend.get(name)).data), /204/);
  });

  it('geri çevrilen iş yalnız kendi kaydının sonraki işlerini bekletir; "yine de gönder" yeni sürümle gider', async () => {
    answer = (item) => {
      if (item.requestId === 'başladım' && item.body.expectedUpdatedAt === 'v1') throw refusal('STALE_WRITE', { currentUpdatedAt: 'v7' });
      return { updatedAt: `${item.requestId}-sonrası` };
    };
    await add('başladım');
    await add('bitti');
    await add('başka', 'g2');
    await queue.drain(OWNER);
    assert.deepEqual(await ids(), ['başladım', 'bitti']);
    assert.deepEqual((await queue.list(OWNER))[0].problem, { code: 'STALE_WRITE', message: 'STALE_WRITE', version: 'v7', canRetry: true });
    assert.deepEqual(settled, [['başladım', 'STALE_WRITE'], ['başka', 'SENT']]);

    calls = [];
    await queue.drain(OWNER);
    assert.deepEqual(calls, [], 'kişi karar vermeden yeniden denenmez');
    await queue.retry(OWNER, 'g1');
    await queue.drain(OWNER);
    assert.deepEqual(calls, [{ id: 'başladım', version: 'v7' }, { id: 'bitti', version: 'başladım-sonrası' }]);
  });

  it('geri alınan işle birlikte aynı kaydın sonraki işleri de düşer, öncekiler kalır', async () => {
    await add('başladım');
    await add('sorun');
    await add('bitti');
    await add('başka', 'g2');
    assert.equal(await queue.withdraw(OWNER, 'sorun'), true);
    assert.deepEqual(await ids(), ['başladım', 'başka']);
    assert.equal(await queue.withdraw(OWNER, 'sorun'), false);
  });

  it('gönderilirken geri alınan iş için "geri alındı" denmez', async () => {
    let release;
    answer = () => new Promise((resolve) => { release = resolve; });
    await add('başladım');
    const drain = queue.drain(OWNER);
    while (!release) await new Promise((resolve) => setImmediate(resolve));
    const withdrawal = queue.withdraw(OWNER, 'başladım');
    release({ updatedAt: 'v2' });
    assert.equal(await withdrawal, false);
    await drain;
  });

  it('ekran tazelenmeden yapılan ikinci iş az önce yazılan sürümle gider', async () => {
    await add('başladım');
    await queue.drain(OWNER);
    await add('bitti', 'g1', 'v1');
    await queue.drain(OWNER);
    assert.equal(calls.at(-1).version, 'başladım-sonrası');
    await add('sorun', 'g1', 'v1');
    await queue.drain(OWNER);
    assert.equal(calls.at(-1).version, 'bitti-sonrası');
    // Başkasının yazdığı sürüm bizimkiyle değiştirilmez.
    await add('sonra', 'g1', 'v9');
    await queue.drain(OWNER);
    assert.equal(calls.at(-1).version, 'v9');
  });

  it('gönderim sürerken eklenen iş aynı turda gider, hiçbiri iki kez gitmez', async () => {
    answer = async (item) => {
      if (item.requestId === 'a') await add('b', 'g2');
      return { updatedAt: 'x' };
    };
    await add('a');
    await Promise.all([queue.drain(OWNER), queue.drain(OWNER)]);
    assert.deepEqual(calls.map((call) => call.id), ['a', 'b']);
  });

  it('sunucu hatası veren iş sırayı sonsuza kadar tıkamaz', async () => {
    answer = (item) => { if (item.requestId === 'bozuk') throw refusal('INTERNAL', undefined, 500); return {}; };
    await add('bozuk');
    await add('başka', 'g2');
    for (let turn = 1; turn < MAX_ATTEMPTS; turn += 1) await queue.drain(OWNER);
    assert.deepEqual(await ids(), ['bozuk', 'başka']);
    await queue.drain(OWNER);
    assert.deepEqual(await ids(), ['bozuk']);
    assert.deepEqual([(await queue.list(OWNER))[0].problem.code, (await queue.list(OWNER))[0].problem.canRetry], ['SERVER', true]);
  });

  it('üç günden eski iş sorulmadan gönderilmez', async () => {
    await add('eski');
    clock += 73 * HOUR;
    await queue.drain(OWNER);
    assert.deepEqual(calls, []);
    assert.deepEqual(settled, [['eski', 'TOO_OLD']]);
    await queue.retry(OWNER, 'g1');
    await queue.drain(OWNER);
    assert.deepEqual(calls.map((call) => call.id), ['eski']);
  });

  it('başka otele geçilince o otelin işi yanlış oturumla gönderilmez', async () => {
    await add('başladım');
    current = { userId: 'u1', hotelId: 'h2' };
    await queue.drain(OWNER);
    assert.deepEqual(calls, []);
    assert.equal(await queue.count('u1'), 1);
  });

  it('kişinin bütün otellerindeki işler sayılır; artık girmeyenin işi bir hafta sonra düşer', async () => {
    const other = { userId: 'u2', hotelId: 'h1' };
    await add('benim');
    await add('ikinci otel', 'g5', 'v1', { userId: 'u1', hotelId: 'h2' });
    await add('onun', 'g9', 'v1', other);
    assert.equal(await queue.count('u1'), 2);
    await queue.forgetAbandoned('u1');
    assert.deepEqual(await ids(other), ['onun']);
    clock += ABANDONED_AFTER_MS + HOUR;
    await queue.forgetAbandoned('u1');
    assert.deepEqual(await ids(other), []);
    assert.equal(await queue.count('u1'), 2, 'şu anki kişinin işi süreyle silinmez');
  });

  it('kabul edilmeyen iş yalnız kaldırılabilir; başka iş gönderilirken de kaldırılır', async () => {
    let release;
    answer = (item) => {
      if (item.requestId === 'bitti') throw refusal('INVALID_TRANSITION');
      return new Promise((resolve) => { release = resolve; });
    };
    await add('bitti');
    await add('başka', 'g2');
    const drain = queue.drain(OWNER);
    while (!release) await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await queue.list(OWNER))[0].problem.canRetry, false);
    assert.equal(await queue.withdraw(OWNER, 'bitti'), true);
    assert.deepEqual(await ids(), ['başka']);
    release({});
    await drain;
    assert.deepEqual(await ids(), []);
  });

  it('sıra sınırsız büyümez', async () => {
    await store.write('work:u1:h1', Array.from({ length: MAX_ITEMS }, (_, index) => ({ requestId: String(index), entityId: 'x', at: clock, body: {}, problem: null })));
    await assert.rejects(add('fazla'), /WORK_QUEUE_FULL/);
    assert.equal((await ids()).length, MAX_ITEMS);
  });

  it('oturum, kilit ve yoğunluk işin suçu sayılmaz', () => {
    for (const error of [offline(), { code: 'TIMEOUT' }, { status: 401 }, { status: 423, code: 'SESSION_LOCKED' }, { status: 429 }, { status: 503 }, { status: 409, code: 'REQUEST_IN_PROGRESS' }]) assert.ok(isWorthWaiting(error));
    for (const error of [{ status: 409, code: 'STALE_WRITE' }, { status: 403, code: 'FORBIDDEN' }, { status: 404 }, { status: 422 }, new TypeError('x')]) assert.ok(!isWorthWaiting(error));
  });
});

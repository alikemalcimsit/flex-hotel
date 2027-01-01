import assert from 'node:assert/strict';
import { beforeEach, it } from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { MAX_AGE_MS, createSeenCache } from './seenRecord.js';

/** Son görülen bilgilerin kaydı: yalnız sahibine, yalnız bir gün, yalnız izin verilen bilgiler. */

const KEPT = [['mobile', 'home'], ['staff-alerts']];
let records, clock, owner;
const store = {
  read: async (name) => (records[name] ? JSON.parse(records[name]) : null),
  write: async (name, data) => { records[name] = JSON.stringify(data); },
  remove: async (name) => { delete records[name]; },
};
const open = (build = 'v1') => {
  const client = new QueryClient();
  return { client, cache: createSeenCache({ store, client, build, kept: KEPT, ownerOf: () => owner, now: () => clock }) };
};

beforeEach(() => {
  records = {};
  clock = Date.now();
  owner = 'u1|h1';
});

async function seed() {
  const { client, cache } = open();
  client.setQueryData(['mobile', 'home', 'dashboard'], { doluluk: 71 }, { updatedAt: clock - 1000 });
  client.setQueryData(['guests', 'list'], ['Ayşe Yılmaz'], { updatedAt: clock });
  await cache.save();
}

it('bilgi son görüldüğü saatle geri gelir; listede olmayan bilgi hiç yazılmaz', async () => {
  await seed();
  assert.doesNotMatch(records.seen, /Ayşe/);
  const { client, cache } = open();
  await cache.restore();
  assert.deepEqual(client.getQueryData(['mobile', 'home', 'dashboard']), { doluluk: 71 });
  assert.equal(client.getQueryState(['mobile', 'home', 'dashboard']).dataUpdatedAt, clock - 1000);
});

it('başkasının, başka otelin ve eski sürümün kaydı okunmaz, silinir', async () => {
  for (const [who, build] of [['u2|h1', 'v1'], ['u1|h2', 'v1'], [null, 'v1'], ['u1|h1', 'v2']]) {
    owner = 'u1|h1';
    await seed();
    owner = who;
    const { client, cache } = open(build);
    await cache.restore();
    assert.equal(client.getQueryCache().getAll().length, 0);
    assert.deepEqual(records, {});
  }
});

it('bir günden eski bilgi kullanılmaz, yenisinin üzerine de yazılmaz', async () => {
  await seed();
  const fresh = open();
  fresh.client.setQueryData(['mobile', 'home', 'dashboard'], { doluluk: 80 });
  await fresh.cache.restore();
  assert.deepEqual(fresh.client.getQueryData(['mobile', 'home', 'dashboard']), { doluluk: 80 });
  clock += MAX_AGE_MS;
  const late = open();
  await late.cache.restore();
  assert.equal(late.client.getQueryCache().getAll().length, 0);
});

it('çıkış yapılmışken kayıt yazılmaz', async () => {
  owner = null;
  await seed();
  assert.deepEqual(records, {});
});

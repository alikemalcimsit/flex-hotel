import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SNAPSHOT_TTL_MS, createMemoryBackend, createSnapshotStore, openSnapshot, sealSnapshot, createSessionKey } from './offlineSnapshot.js';

const NOW = new Date('2026-12-14T10:00:00Z');
const later = (ms) => new Date(NOW.getTime() + ms);
const SNAPSHOT = { hotelName: 'Deniz Otel', inHouse: [{ guest: 'Ali Yılmaz', roomNumber: '101' }] };

describe('çevrimdışı anlık görüntü', () => {
  it('şifreli saklanır; düz metin depoda görünmez; başka anahtarla açılmaz', async () => {
    const key = await createSessionKey();
    const sealed = await sealSnapshot(key, SNAPSHOT);
    assert.ok(!new TextDecoder().decode(sealed.data).includes('Ali'));
    assert.deepEqual(await openSnapshot(key, sealed), SNAPSHOT);
    await assert.rejects(openSnapshot(await createSessionKey(), sealed));
  });

  it('anahtar dışarı alınamaz', async () => {
    const key = await createSessionKey();
    assert.equal(key.extractable, false);
  });

  it('depo: kaydeder, aynı kullanıcı ve otel için açar, kayıt zamanını verir', async () => {
    const store = createSnapshotStore(createMemoryBackend());
    await store.save({ userId: 'u1', hotelId: 'h1' }, SNAPSHOT, NOW);
    const loaded = await store.load({ userId: 'u1', hotelId: 'h1' }, later(60_000));
    assert.deepEqual(loaded, { savedAt: NOW.toISOString(), data: SNAPSHOT });
    assert.equal(await store.load({ userId: 'u2', hotelId: 'h1' }, later(60_000)), null, 'başka kullanıcı');
    assert.equal(await store.load({ userId: 'u1', hotelId: 'h2' }, later(60_000)), null, 'başka otel');
  });

  it('24 saatten eski görüntü açılmaz ve silinir', async () => {
    const backend = createMemoryBackend();
    const store = createSnapshotStore(backend);
    await store.save({ userId: 'u1', hotelId: 'h1' }, SNAPSHOT, NOW);
    assert.equal(await store.load({ userId: 'u1', hotelId: 'h1' }, later(SNAPSHOT_TTL_MS + 1)), null);
    assert.equal(await backend.get('snapshot:h1'), undefined);
  });

  it('çıkışta anahtar ve görüntüler silinir: yeni anahtarla eski görüntü açılamaz', async () => {
    const backend = createMemoryBackend();
    const store = createSnapshotStore(backend);
    await store.save({ userId: 'u1', hotelId: 'h1' }, SNAPSHOT, NOW);
    await store.clear();
    assert.equal(await backend.get('key'), undefined);
    assert.equal(await store.load({ userId: 'u1', hotelId: 'h1' }, NOW), null);
  });

  it('bozuk ya da çözülemeyen kayıt null döner ve silinir', async () => {
    const backend = createMemoryBackend();
    const store = createSnapshotStore(backend);
    await store.save({ userId: 'u1', hotelId: 'h1' }, SNAPSHOT, NOW);
    await backend.put('key', await createSessionKey());
    assert.equal(await store.load({ userId: 'u1', hotelId: 'h1' }, NOW), null);
    assert.equal(await backend.get('snapshot:h1'), undefined);
  });
});

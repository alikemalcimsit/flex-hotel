import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBridge, executeCommand, httpTransport } from './bridge.js';
import { createAdapter } from './adapters/index.js';
import { ACTION_CAPABILITY } from './capabilities.js';

/** Köprü istemcisi: ayar çekme, uzun bekleme turu, komut → yetenek → sonuç, durum değişimi, olay kuyruğu, süre aşımı. */

const LOCK = { id: 'd1', name: 'Kilit', adapter: 'TEST_LOCK', config: { behavior: 'ACCEPT' }, secrets: {} };

/** Sahte sunucu: çağrıları kaydeder, sıradaki cevapları verir. */
function fakeServer({ devices = [LOCK], commands = [] } = {}) {
  const calls = [];
  let queue = [...commands];
  let configVersion = 'v1';
  const transport = async (method, path, body) => {
    calls.push({ method, path, body });
    if (path === '/device-bridge/config') return { configVersion, devices };
    if (path === '/device-bridge/poll') {
      const next = queue;
      queue = [];
      return { configVersion, commands: next };
    }
    if (path.startsWith('/device-bridge/commands/')) return { ok: true };
    throw new Error(`beklenmeyen ${path}`);
  };
  return { transport, calls, push: (command) => queue.push(command), setVersion: (value) => (configVersion = value) };
}

describe('köprü istemcisi', () => {
  it('ayarı çeker, komutu yeteneğe göre çalıştırır, sonucu bildirir', async () => {
    const server = fakeServer({ commands: [{ id: 'c1', deviceId: 'd1', action: 'ENCODE_KEY', payload: { roomNumber: '204', keyCount: 2, validTo: '2026-12-05T12:00' } }] });
    const bridge = createBridge({ transport: server.transport, hostname: 'resepsiyon-pc' });
    const [result] = await bridge.runOnce({ wait: 0 });
    assert.equal(result.ok, true);
    assert.match(result.message, /2 yeni kart/);
    const poll = server.calls.find((call) => call.path === '/device-bridge/poll');
    assert.deepEqual([poll.body.hostname, poll.body.configVersion, poll.body.wait, poll.body.version], ['resepsiyon-pc', 'v1', 0, '0.1.0']);
    const report = server.calls.find((call) => call.path === '/device-bridge/commands/c1/result');
    assert.equal(report.body.ok, true);
    assert.equal(report.body.data.keys, 2);
  });

  it('cihaz hatası kodu ve geçicilik bilgisiyle döner; bilinmeyen cihazda ayarı tazeler', async () => {
    const server = fakeServer({ devices: [{ ...LOCK, config: { behavior: 'UNAVAILABLE' } }] });
    const bridge = createBridge({ transport: server.transport });
    await bridge.syncConfig();
    server.push({ id: 'c2', deviceId: 'd1', action: 'REVOKE_KEY', payload: { roomNumber: '204' } });
    server.push({ id: 'c3', deviceId: 'yok', action: 'REVOKE_KEY', payload: { roomNumber: '204' } });
    const [failed, missing] = await bridge.runOnce({ wait: 0 });
    assert.deepEqual([failed.ok, failed.code, failed.retryable], [false, 'T-UNAVAILABLE', true]);
    assert.deepEqual([missing.ok, missing.code], [false, 'NO_ADAPTER']);
    assert.equal(server.calls.filter((call) => call.path === '/device-bridge/config').length, 2, 'bilinmeyen cihaz için ayar yeniden çekildi');
  });

  it('ayar sürümü değişince adaptör yeniden kurulur; durum yalnız değişince gider; olaylar sonraki turda', async () => {
    let status = { status: 'OFFLINE', message: 'bekleniyor' };
    let emit = () => {};
    const factory = (key, options) => {
      emit = options.onEvent;
      const adapter = createAdapter('TEST_PBX', options);
      return { ...adapter, status: () => status };
    };
    const server = fakeServer({ devices: [{ id: 'p1', name: 'Santral', adapter: 'FIAS_PBX', config: {}, secrets: {} }] });
    const bridge = createBridge({ transport: server.transport, adapterFactory: factory });
    await bridge.runOnce({ wait: 0 });
    await bridge.runOnce({ wait: 0 });
    status = { status: 'ONLINE', message: 'etkin' };
    emit({ type: 'CALL_RECORD', roomNumber: '204', amountMinor: '1050', at: '2026-12-02T16:00:00' });
    await bridge.runOnce({ wait: 0 });
    const polls = server.calls.filter((call) => call.path === '/device-bridge/poll').map((call) => call.body);
    assert.deepEqual(polls.map((body) => body.statuses.map((row) => row.status)), [['OFFLINE'], [], ['ONLINE']]);
    assert.deepEqual(polls[2].events.map((event) => [event.type, event.deviceId, event.occurredAt]), [['CALL_RECORD', 'p1', '2026-12-02T16:00:00']]);
    server.setVersion('v2');
    await bridge.runOnce({ wait: 0 });
    assert.equal(server.calls.filter((call) => call.path === '/device-bridge/config').length, 2);
  });

  it('sunucuya ulaşılamazsa olaylar kaybolmaz', async () => {
    let fail = true;
    let emit = () => {};
    const factory = (key, options) => {
      emit = options.onEvent;
      return createAdapter('TEST_PBX', options);
    };
    const inner = fakeServer({ devices: [{ id: 'p1', name: 'Santral', adapter: 'TEST_PBX', config: {}, secrets: {} }] });
    const transport = async (method, path, body) => {
      if (fail && path === '/device-bridge/poll') throw Object.assign(new Error('ağ yok'), { code: 'ECONNREFUSED' });
      return inner.transport(method, path, body);
    };
    const bridge = createBridge({ transport, adapterFactory: factory });
    await bridge.syncConfig();
    emit({ type: 'WAKEUP_RESULT', roomNumber: '204' });
    await assert.rejects(bridge.runOnce({ wait: 0 }));
    fail = false;
    await bridge.runOnce({ wait: 0 });
    const poll = inner.calls.find((call) => call.path === '/device-bridge/poll');
    assert.equal(poll.body.events.length, 1);
  });

  it('süresi geçmiş komut çalıştırılmaz; bilinmeyen eylem; her eylemin yeteneği var', async () => {
    const adapter = createAdapter('TEST_PBX', { config: {} });
    const expired = await executeCommand(adapter, { action: 'WAKEUP_CALL', payload: { extension: '204', at: '2026-12-03T07:30', notAfter: '2026-12-03T07:45' } }, { now: () => '2026-12-03T08:00:00' });
    assert.deepEqual([expired.ok, expired.code], [false, 'EXPIRED']);
    assert.equal((await executeCommand(adapter, { action: 'NOPE' })).code, 'UNKNOWN_ACTION');
    assert.equal((await executeCommand(adapter, { action: 'ENCODE_KEY', payload: {} })).code, 'UNSUPPORTED');
    assert.ok(Object.values(ACTION_CAPABILITY).every((capability) => typeof capability === 'string'));
  });

  it('HTTPS taşıyıcı zarfı açar, hatada durum kodunu taşır', async () => {
    const seen = [];
    const fetchImpl = async (url, init) => {
      seen.push([String(url), init.headers.authorization]);
      if (String(url).endsWith('/poll')) return new Response(JSON.stringify({ success: false, error: 'Köprü anahtarı geçersiz', code: 'UNAUTHORIZED' }), { status: 401 });
      return new Response(JSON.stringify({ success: true, data: { ok: 1 } }), { status: 200 });
    };
    const transport = httpTransport({ baseUrl: 'https://otel.example.com/api', token: 'fdb_x', fetchImpl });
    assert.deepEqual(await transport('GET', '/device-bridge/config'), { ok: 1 });
    await assert.rejects(transport('POST', '/device-bridge/poll', {}), (error) => error.status === 401 && error.code === 'UNAUTHORIZED');
    assert.deepEqual(seen[0], ['https://otel.example.com/api/device-bridge/config', 'Bearer fdb_x']);
  });
});

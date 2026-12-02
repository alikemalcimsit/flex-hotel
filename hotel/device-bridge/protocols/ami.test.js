import assert from 'node:assert/strict';
import net from 'node:net';
import { after, describe, it } from 'node:test';
import { createAsteriskAmiAdapter } from '../adapters/asterisk-ami.js';
import { AmiStreamParser, encodeAmiAction, safeAmiKey } from './ami.js';

/** Asterisk AMI çerçevesi ve sahte AMI sunucusu (Login, DBPut, DBDel, Originate, Logoff). */

describe('AMI çerçevesi', () => {
  it('eylem paketi boş satırla biter, satır sonu değerden atılır', () => {
    assert.equal(encodeAmiAction({ Action: 'DBPut', Family: 'HOTEL', Key: '204/name', Val: 'Ali\r\nKaya', Skip: null }), 'Action: DBPut\r\nFamily: HOTEL\r\nKey: 204/name\r\nVal: Ali Kaya\r\n\r\n');
  });

  it('karşılama satırı ve parçalı paketler', () => {
    const parser = new AmiStreamParser();
    assert.deepEqual(parser.push('Asterisk Call Manager/7.0.3\r\nResponse: Succ'), []);
    assert.equal(parser.banner, 'Asterisk Call Manager/7.0.3');
    assert.deepEqual(parser.push('ess\r\nActionID: 1\r\nMessage: Authentication accepted\r\n\r\nEvent: FullyBooted\r\n\r\n'), [
      { Response: 'Success', ActionID: '1', Message: 'Authentication accepted' },
      { Event: 'FullyBooted' },
    ]);
    assert.deepEqual([safeAmiKey('204'), safeAmiKey('2/04'), safeAmiKey('')], [true, false, false]);
  });
});

/** Sahte Asterisk: kullanıcı / şifre denetler, her eylemi kaydeder; `failOn` eylemine hata döner. */
async function fakeAsterisk({ secret = 'gizli', failOn = null } = {}) {
  const actions = [];
  const server = net.createServer((socket) => {
    const parser = new AmiStreamParser();
    parser.banner = '';
    socket.write('Asterisk Call Manager/7.0.3\r\n');
    socket.on('data', (chunk) => {
      for (const packet of parser.push(chunk)) {
        actions.push(packet);
        const respond = (ok, message) => socket.write(encodeAmiAction({ Response: ok ? 'Success' : 'Error', ActionID: packet.ActionID, Message: message }));
        if (packet.Action === 'Login') respond(packet.Secret === secret, packet.Secret === secret ? 'Authentication accepted' : 'Authentication failed');
        else if (packet.Action === 'Logoff') {
          socket.write(encodeAmiAction({ Response: 'Goodbye', ActionID: packet.ActionID }));
          socket.end();
        } else if (packet.Action === failOn) respond(false, 'Permission denied');
        else if (packet.Action === 'DBDel' && packet.Key === '999') respond(false, 'Database entry not found');
        else respond(true, 'ok');
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: /** @type {net.AddressInfo} */ (server.address()).port, actions };
}

describe('Asterisk AMI adaptörü (sahte santral)', () => {
  const servers = [];
  after(() => servers.forEach((server) => server.close()));

  it('hat aç / taşı / kapat AstDB ile; DND; uyandırma Originate; Ping', async () => {
    const fake = await fakeAsterisk();
    servers.push(fake.server);
    const ami = createAsteriskAmiAdapter({ config: { host: '127.0.0.1', port: fake.port, username: 'flexhotel', defaultLineClass: '3' }, secrets: { secret: 'gizli' } });
    assert.match((await ami.execute('testConnection')).message, /Asterisk Call Manager\/7\.0\.3/);
    await ami.execute('openLine', { extension: '204', roomNumber: '204', guestName: 'Ayşe Yılmaz', language: 'tr' });
    await ami.execute('moveLine', { extension: '305', previousExtension: '204', roomNumber: '305', guestName: 'Ayşe Yılmaz', language: 'tr', lineClass: '1' });
    await ami.execute('setDnd', { extension: '305', enabled: true });
    await ami.execute('wakeupCall', { extension: '305', roomNumber: '305', at: '2026-12-03T07:30' });
    await ami.execute('closeLine', { extension: '999' });
    const meaningful = fake.actions.filter((packet) => !['Login', 'Logoff'].includes(packet.Action)).map((packet) => [packet.Action, packet.Family ?? packet.Channel ?? '', packet.Key ?? packet.Context ?? '', packet.Val ?? '']);
    assert.deepEqual(meaningful, [
      ['Ping', '', '', ''],
      ['DBPut', 'HOTEL', '204/state', 'open'],
      ['DBPut', 'HOTEL', '204/class', '3'],
      ['DBPut', 'HOTEL', '204/name', 'Ayse Yilmaz'],
      ['DBPut', 'HOTEL', '204/lang', 'tr'],
      ['DBDel', 'DND', '204', ''],
      ['DBPut', 'HOTEL', '204/state', 'closed'],
      ['DBPut', 'HOTEL', '204/class', '0'],
      ['DBDel', 'HOTEL', '204/name', ''],
      ['DBDel', 'DND', '204', ''],
      ['DBPut', 'HOTEL', '305/state', 'open'],
      ['DBPut', 'HOTEL', '305/class', '1'],
      ['DBPut', 'HOTEL', '305/name', 'Ayse Yilmaz'],
      ['DBPut', 'HOTEL', '305/lang', 'tr'],
      ['DBDel', 'DND', '305', ''],
      ['DBPut', 'DND', '305', 'YES'],
      ['Originate', 'Local/305@from-internal', 'hotel-wakeup', ''],
      ['DBPut', 'HOTEL', '999/state', 'closed'],
      ['DBPut', 'HOTEL', '999/class', '0'],
      ['DBDel', 'HOTEL', '999/name', ''],
      ['DBDel', 'DND', '999', ''],
    ], 'olmayan DND anahtarını silmek hata sayılmaz');
    assert.equal(fake.actions.find((packet) => packet.Action === 'Login').Username, 'flexhotel');
  });

  it('yanlış şifre ve reddedilen eylem kalıcı; geçersiz dahili; ulaşılamayan santral geçici', async () => {
    const fake = await fakeAsterisk({ failOn: 'Originate' });
    servers.push(fake.server);
    const wrong = createAsteriskAmiAdapter({ config: { host: '127.0.0.1', port: fake.port, username: 'flexhotel' }, secrets: { secret: 'yanlis' } });
    await assert.rejects(wrong.execute('testConnection'), (error) => error.code === 'AMI_AUTH' && !error.retryable);
    const ami = createAsteriskAmiAdapter({ config: { host: '127.0.0.1', port: fake.port, username: 'flexhotel' }, secrets: { secret: 'gizli' } });
    await assert.rejects(ami.execute('wakeupCall', { extension: '204', at: '2026-12-03T07:30' }), (error) => error.code === 'AMI_ACTION' && /Permission denied/.test(error.message));
    await assert.rejects(ami.execute('openLine', { extension: '20/4' }), (error) => error.code === 'BAD_PAYLOAD');
    const closed = net.createServer();
    await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const port = /** @type {net.AddressInfo} */ (closed.address()).port;
    await new Promise((resolve) => closed.close(resolve));
    const down = createAsteriskAmiAdapter({ config: { host: '127.0.0.1', port, username: 'x' }, secrets: { secret: 'y' } });
    await assert.rejects(down.execute('testConnection'), (error) => error.code === 'ECONNREFUSED' && error.retryable);
  });
});

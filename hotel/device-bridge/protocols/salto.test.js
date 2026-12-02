import assert from 'node:assert/strict';
import net from 'node:net';
import { after, describe, it } from 'node:test';
import { createSaltoAdapter } from '../adapters/salto.js';
import { encodeSaltoMessage, frameSaltoMessage, parseSaltoFrame, SALTO_ACK, SALTO_ENQ, SALTO_NAK, saltoDateTime, saltoEncodeFields, saltoLrc } from './salto.js';

/** Salto PMS Industry Standard çerçevesi (başvuru: github.com/bookingexperts/salto) ve sahte Salto sunucusu. */

describe('Salto çerçevesi', () => {
  it('LRC: spesifikasyon örneği gibi ETX dahil, STX hariç XOR; ayırıcı 0xB3', () => {
    // FIAS / Salto ortak LRC örneği: "12345" + ETX → '2'.
    assert.equal(String.fromCharCode(saltoLrc(Buffer.from('12345'))), '2');
    const message = encodeSaltoMessage(['CN', 'Online Encoder 1']);
    assert.deepEqual([...message.subarray(0, 1)], [0xb3]);
    assert.equal(message.toString('latin1'), '³CN³Online Encoder 1³');
    const frame = frameSaltoMessage(message);
    assert.deepEqual([frame[0], frame.at(-2)], [0x02, 0x03]);
    assert.deepEqual(parseSaltoFrame(frame), ['CN', 'Online Encoder 1']);
    assert.equal(frameSaltoMessage(message, { skipLrc: true }).at(-1), 0x0d);
    const broken = Buffer.from(frame);
    broken[broken.length - 1] ^= 0xff;
    assert.throws(() => parseSaltoFrame(broken), /LRC/);
  });

  it('kart mesajı başvuru istemcisindeki alan düzeninde', () => {
    assert.equal(saltoDateTime('2026-12-05T12:00'), '1200051226');
    const fields = saltoEncodeFields({ command: 'CN', count: 2, encoder: 'Encoder 1', rooms: ['204'], validFrom: '2026-12-02T15:04', validTo: '2026-12-05T12:00', operator: 'FlexHotel', printLines: ['Ayse Yilmaz'], eject: 'R' });
    assert.deepEqual(fields, ['CN2', 'Encoder 1', 'R', '204', '', '', '', '', '', '1504021226', '1200051226', 'FlexHotel', 'Ayse Yilmaz', '', '', '2']);
    assert.equal(saltoEncodeFields({ command: 'CC', count: 1, encoder: '1', rooms: ['1'], validFrom: '2026-01-01', validTo: '2026-01-02' })[0], 'CC');
  });
});

/** Sahte Salto arayüzü: ENQ → ACK; mesaja ACK + cevap (kural fonksiyonu alanlardan cevap alanları üretir). */
async function fakeSalto(answer) {
  const received = [];
  const server = net.createServer((socket) => {
    socket.on('data', (chunk) => {
      if (chunk[0] === SALTO_ENQ) return socket.write(Buffer.from([SALTO_ACK]));
      const fields = parseSaltoFrame(chunk);
      received.push(fields);
      const reply = answer(fields);
      if (reply === 'NAK') return socket.write(Buffer.from([SALTO_NAK]));
      socket.write(Buffer.concat([Buffer.from([SALTO_ACK]), frameSaltoMessage(encodeSaltoMessage(reply))]));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: /** @type {net.AddressInfo} */ (server.address()).port, received };
}

describe('Salto adaptörü (sahte sunucu)', () => {
  const servers = [];
  after(() => servers.forEach((server) => server.close()));

  it('bağlantı denemesi, yeni / kopya kart, çıkış; hata kodları geçici / kalıcı', async () => {
    const fake = await fakeSalto((fields) => {
      if (fields[3] === '999') return ['TD'];
      if (fields[3] === '555') return ['NC'];
      return fields[0] === 'CO' ? ['CO'] : [fields[0], '0123ABCD', '0123ABCE'];
    });
    servers.push(fake.server);
    const salto = createSaltoAdapter({ config: { host: '127.0.0.1', port: fake.port, defaultEncoder: 'Resepsiyon 1', timeoutSeconds: 2 } });
    assert.match((await salto.execute('testConnection')).message, /hazır/);
    const payload = { roomNumber: '204', validFrom: '2026-12-02T15:04', validTo: '2026-12-05T12:00', keyCount: 2, guestName: 'Ayşe Yılmaz' };
    const encoded = await salto.execute('encodeKey', payload);
    assert.deepEqual(encoded.data, { keys: 2, serials: ['0123ABCD', '0123ABCE'] });
    assert.deepEqual(fake.received[0].slice(0, 4), ['CN2', 'Resepsiyon 1', 'E', '204']);
    assert.equal(fake.received[0][12], 'Ayse Yilmaz', 'kart üstü ad ASCII');
    await salto.execute('duplicateKey', { ...payload, keyCount: 1, encoderCode: 'Arka ofis' });
    assert.deepEqual(fake.received[1].slice(0, 2), ['CC', 'Arka ofis']);
    await salto.execute('revokeKey', { roomNumber: '204' });
    assert.deepEqual(fake.received[2], ['CO', '0', '204']);
    await assert.rejects(salto.execute('encodeKey', { ...payload, roomNumber: '999' }), (error) => error.code === 'SALTO_TD' && !error.retryable && /tanımlı değil/.test(error.message));
    await assert.rejects(salto.execute('encodeKey', { ...payload, roomNumber: '555' }), (error) => error.code === 'SALTO_NC' && error.retryable);
    await assert.rejects(salto.execute('moveKey', payload), (error) => error.code === 'UNSUPPORTED');
  });

  it('ulaşılamayan sunucu geçici hata; eksik ayar kalıcı', async () => {
    const closed = net.createServer();
    await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const port = /** @type {net.AddressInfo} */ (closed.address()).port;
    await new Promise((resolve) => closed.close(resolve));
    const salto = createSaltoAdapter({ config: { host: '127.0.0.1', port, defaultEncoder: '1', timeoutSeconds: 1 } });
    await assert.rejects(salto.execute('revokeKey', { roomNumber: '1' }), (error) => error.code === 'ECONNREFUSED' && error.retryable);
    await assert.rejects(createSaltoAdapter({ config: {} }).execute('testConnection'), (error) => error.code === 'CONFIG' && !error.retryable);
  });
});

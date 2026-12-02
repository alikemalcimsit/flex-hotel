import assert from 'node:assert/strict';
import net from 'node:net';
import { after, describe, it } from 'node:test';
import { createFiasLockAdapter } from '../adapters/fias-lock.js';
import { FiasLink } from '../adapters/fias-link.js';
import { createFiasPbxAdapter } from '../adapters/fias-pbx.js';
import { encodeFiasRecord, fiasClock, fiasDate, fiasLanguage, fiasReservationNumber, fiasTime, FiasStreamParser, frameFiasRecord, parseFiasRecord, splitFieldList } from './fias.js';

/** FIAS kayıt biçimi ve PMS tarafı bağlantı (sahte kilit / santral istemcisiyle; donanım yok). */

const NOW = '2026-12-02T15:04:05';

describe('FIAS kayıt biçimi', () => {
  it('spesifikasyondaki örnek kayıtları birebir üretir ve çözer', () => {
    assert.equal(encodeFiasRecord('GI', [['RN', '103'], ['GN', 'Mr. Rogers']]), 'GI|RN103|GNMr. Rogers|');
    assert.equal(encodeFiasRecord('LR', [['RI', 'GI'], ['FL', 'RNG#GNGLGVGGGSSF']]), 'LR|RIGI|FLRNG#GNGLGVGGGSSF|');
    assert.equal(encodeFiasRecord('GI', [['RN', '1'], ['SF', ''], ['GN', null]]), 'GI|RN1|SF|', 'boş değer alan kimliği olarak kalır, null yazılmaz');
    const parsed = parseFiasRecord('GC|RN9327|GSN|G#12345|GNGuest, Mr.|RO2781|GSY|');
    assert.equal(parsed.id, 'GC');
    assert.deepEqual([parsed.fields.RN, parsed.fields.RO, parsed.fields.GS], ['9327', '2781', 'N'], 'tekrarlanan alanın ilki');
    assert.deepEqual(parsed.list.filter(([id]) => id === 'GS').map(([, value]) => value), ['N', 'Y']);
  });

  it('denetim karakterini ve ayırıcıyı atar, Türkçe harfleri katlar, uzunluğu kırpar', () => {
    assert.equal(encodeFiasRecord('GI', [['GN', 'Şükrü|Öztürk\u0002'], ['RN', '123456789']]), 'GI|GNSukru Ozturk|RN12345678|');
  });

  it('STX / ETX çerçevesi ve parçalı akış', () => {
    const frame = frameFiasRecord('LA|DA261202|TI150405|');
    assert.deepEqual([frame[0], frame.at(-1)], [0x02, 0x03]);
    const parser = new FiasStreamParser();
    const both = Buffer.concat([Buffer.from([0x06]), frameFiasRecord('KA|ASOK|'), frameFiasRecord('LA|')]);
    assert.deepEqual(parser.push(both.subarray(0, 5)), []);
    assert.deepEqual(parser.push(both.subarray(5)), ['KA|ASOK|', 'LA|']);
  });

  it('tarih / saat / dil / rezervasyon numarası', () => {
    assert.deepEqual([fiasDate(NOW), fiasTime(NOW), fiasClock('2026-12-05T12:00')], ['261202', '150405', '12:00']);
    assert.deepEqual([fiasLanguage('en'), fiasLanguage('de'), fiasLanguage('tr'), fiasLanguage(null)], ['EA', 'GE', 'TR', null]);
    assert.equal(fiasReservationNumber('12345'), '12345');
    const hashed = fiasReservationNumber('9b1f2c3d-aaaa-4bbb-8ccc-1234567890ab');
    assert.match(hashed, /^\d{1,10}$/);
    assert.equal(hashed, fiasReservationNumber('9b1f2c3d-aaaa-4bbb-8ccc-1234567890ab'), 'kararlı');
    assert.deepEqual(splitFieldList('RNG#GNGL'), ['RN', 'G#', 'GN', 'GL']);
  });
});

/**
 * Sahte karşı sistem: bağlanır, LS'yi bekler, LD / LR / LA gönderir; gelen kayıtları toplar, kurala göre cevaplar.
 * @param {number} port @param {string[]} linkRecords @param {(record: string, reply: (text: string) => void) => void} [onRecord]
 */
async function vendor(port, linkRecords, onRecord = () => {}) {
  const socket = net.connect(port, '127.0.0.1');
  const parser = new FiasStreamParser();
  const received = [];
  const reply = (text) => socket.write(frameFiasRecord(text));
  socket.on('data', (chunk) => {
    for (const record of parser.push(chunk)) {
      received.push(record);
      if (record.startsWith('LS|')) {
        reply('LD|DA261202|TI150406|V#9.1|IFDL|');
        for (const lr of linkRecords) reply(lr);
        reply('LA|DA261202|TI150407|');
      } else if (!record.startsWith('LA|')) onRecord(record, reply);
    }
  });
  await new Promise((resolve) => socket.once('connect', resolve));
  return { socket, received };
}

const waitFor = async (predicate, ms = 2000) => {
  const until = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > until) throw new Error('beklenen durum gelmedi');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

describe('FIAS bağlantısı (PMS tarafı sunucu)', () => {
  /** @type {Array<() => Promise<void>>} */
  const cleanups = [];
  after(async () => {
    for (const fn of cleanups) await fn();
  });

  it('el sıkışma, LR süzgeci, kart iste (N + D) ve sil; meşgul cevabı geçici, ret kalıcı', async () => {
    const link = new FiasLink({ port: 0, host: '127.0.0.1', answerTimeoutMs: 1000, now: () => NOW });
    const lock = createFiasLockAdapter({ config: { workstation: 'FO1', defaultEncoder: '2' }, link, now: () => NOW });
    const port = await lock.start();
    cleanups.push(() => lock.stop());
    await assert.rejects(lock.execute('testConnection'), (error) => error.code === 'FIAS_LINK_DOWN' && error.retryable);

    let busy = false;
    const peer = await vendor(port, ['LR|RIKR|FLKCKTRNGAGDG#GNWS|', 'LR|RIKD|FLKCRNG#WS|', 'LR|RIKA|FLASCTKCWS|'], (record, reply) => {
      if (busy) return reply('KA|WSFO1|KC2|ASBY|CTEncoder busy|');
      if (record.includes('RN999')) return reply('KA|WSFO1|KC2|ASUR|CTUnknown room|');
      reply('KA|WSFO1|KC2|ASOK|CTKey created|$2ABCD|');
    });
    cleanups.push(async () => peer.socket.destroy());
    await waitFor(() => lock.status().status === 'ONLINE');
    assert.ok(peer.received[0].startsWith('LS|DA261202|TI150405|'));
    assert.ok(peer.received.includes('LA|DA261202|TI150405|'), 'LA ile cevap verildi');
    assert.match((await lock.execute('testConnection')).message, /etkin.*DL/);

    const payload = { roomNumber: '204', validFrom: '2026-12-02T15:04', validTo: '2026-12-05T12:00', keyCount: 2, guestName: 'Ayşe Yılmaz', reservationRef: '4711' };
    const result = await lock.execute('encodeKey', payload);
    assert.deepEqual(result.data, { keys: 2, track2: ['ABCD', 'ABCD'] });
    const requests = peer.received.filter((record) => record.startsWith('KR|'));
    assert.deepEqual(requests, ['KR|WSFO1|KC2|RN204|KTN|GA261202|GD261205|G#4711|GNAyse Yilmaz|', 'KR|WSFO1|KC2|RN204|KTD|GA261202|GD261205|G#4711|GNAyse Yilmaz|'], 'yalnız LR\'deki alanlar (K#, DT, DA, TI istenmedi)');

    await lock.execute('revokeKey', { roomNumber: '204', reservationRef: '4711' });
    assert.equal(peer.received.at(-1), 'KD|WSFO1|KC2|RN204|G#4711|');
    await assert.rejects(lock.execute('moveKey', { ...payload, previousRoomNumber: '101' }), (error) => error.code === 'FIAS_NOT_REQUESTED' && !error.retryable);
    await assert.rejects(lock.execute('encodeKey', { ...payload, roomNumber: '999', keyCount: 1 }), (error) => error.code === 'FIAS_UR' && !error.retryable && /Unknown room/.test(error.message));
    busy = true;
    await assert.rejects(lock.execute('encodeKey', { ...payload, keyCount: 1 }), (error) => error.code === 'FIAS_BY' && error.retryable);
  });

  it('kısmi kodlama kalıcı hatadır; cevap gelmezse zaman aşımı geçicidir', async () => {
    const link = new FiasLink({ port: 0, host: '127.0.0.1', answerTimeoutMs: 150, now: () => NOW });
    const lock = createFiasLockAdapter({ config: {}, link, now: () => NOW });
    const port = await lock.start();
    cleanups.push(() => lock.stop());
    let count = 0;
    const peer = await vendor(port, ['LR|RIKR|FLKCKTRN|', 'LR|RIKA|FLAS|'], (record, reply) => {
      count += 1;
      if (count === 1) reply('KA|ASOK|');
      else if (count === 2) reply('KA|ASDN|');
    });
    cleanups.push(async () => peer.socket.destroy());
    await waitFor(() => lock.status().status === 'ONLINE');
    const payload = { roomNumber: '1', validFrom: '2026-12-02T15:00', validTo: '2026-12-03T12:00', keyCount: 2, reservationRef: '1' };
    await assert.rejects(lock.execute('encodeKey', payload), (error) => error.code === 'PARTIAL' && !error.retryable && /1 \/ 2 kart/.test(error.message));
    await assert.rejects(lock.execute('encodeKey', { ...payload, keyCount: 1 }), (error) => error.code === 'FIAS_TIMEOUT' && error.retryable);
  });

  it('santral: GI / GO, oda taşıma GC (RO istenmişse), hat sınıfı RE ile, DND, uyandırma; PS → PA ve konuşma kaydı', async () => {
    const events = [];
    const link = new FiasLink({ port: 0, host: '127.0.0.1', now: () => NOW });
    const pbx = createFiasPbxAdapter({ config: { defaultLineClass: '2' }, link, onEvent: (event) => events.push(event), now: () => NOW });
    const port = await pbx.start();
    cleanups.push(() => pbx.stop());
    const peer = await vendor(port, ['LR|RIGI|FLRNG#GNGLGS|', 'LR|RIGO|FLRNG#GS|', 'LR|RIGC|FLRNG#GNROGS|', 'LR|RIRE|FLRNCSDN|', 'LR|RIWR|FLRNDATI|', 'LR|RIPS|FLRNTADDDUDATIP#PT|', 'LR|RIPA|FLRNASP#DATI|']);
    cleanups.push(async () => peer.socket.destroy());
    await waitFor(() => pbx.status().status === 'ONLINE');
    await pbx.execute('openLine', { roomNumber: '204', reservationRef: '4711', guestName: 'Ali Kaya', language: 'en' });
    await pbx.execute('moveLine', { roomNumber: '305', previousRoomNumber: '204', reservationRef: '4711', guestName: 'Ali Kaya', language: 'en' });
    await pbx.execute('setDnd', { roomNumber: '305', enabled: true });
    await pbx.execute('wakeupCall', { roomNumber: '305', at: '2026-12-03T07:30' });
    await pbx.execute('closeLine', { roomNumber: '305', reservationRef: '4711' });
    peer.socket.write(frameFiasRecord('PS|RN305|PTC|TA1050|DD004989920920|DU000345|DA261202|TI160000|P#17|'));
    await waitFor(() => events.length === 1 && peer.received.some((record) => record.startsWith('PA|')));
    const sent = peer.received.filter((record) => !record.startsWith('L'));
    assert.deepEqual(sent, [
      'GI|RN204|G#4711|GNAli Kaya|GLEA|GSN|',
      'RE|RN204|CS2|',
      'GC|RN305|G#4711|GNAli Kaya|GSN|RO204|',
      'RE|RN305|CS2|',
      'RE|RN305|DNY|',
      'WR|RN305|DA261203|TI073000|',
      'GO|RN305|G#4711|GSN|',
      'PA|RN305|ASOK|P#17|DA261202|TI160000|',
    ]);
    assert.deepEqual(events[0], { type: 'CALL_RECORD', roomNumber: '305', dialed: '004989920920', duration: '000345', amountMinor: '1050', pulses: null, postingType: 'C', sequence: '17', at: '2026-12-02T16:00:00' });
  });
});

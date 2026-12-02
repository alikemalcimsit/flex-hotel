import net from 'node:net';
import { encodeSaltoMessage, frameSaltoMessage, parseSaltoFrame, SALTO_ACK, SALTO_ENQ, SALTO_ERRORS, SALTO_ETX, SALTO_NAK, saltoCheckoutFields, saltoEncodeFields } from '../protocols/salto.js';
import { defineAdapter, required } from './define.js';
import { asAdapterError, DeviceAdapterError } from './errors.js';

/**
 * Salto kapı kilidi adaptörü (modül 62) — "PMS Industry Standard" TCP/IP arayüzü (Salto HAMS / ProAccess Space'te otel
 * arayüzü). Protokol notu ve kaynak `protocols/salto.js`'te. Her komut için bağlanır, mesajı gönderir, ACK'tan sonra cevabı
 * okur, kapatır (başvuru istemcisi de böyle çalışır). NAK gelirse ENQ ile hazır olması beklenip 3 kez denenir.
 *
 * Yetenekler: yeni kart (CN), kopya kart (CC), çıkış / iptal (CO). Oda taşıma komutu yok: kuyruk eski odayı iptal edip
 * yeni oda için kart ister. Kart okuma (LT) bu sürümde yok.
 */

const CONNECT_TIMEOUT_MS = 10_000;
const MAX_TRIES = 3;

/**
 * Tek istek: bağlan, yaz, ACK / NAK oku, ACK ise cevabı ETX + LRC'ye kadar oku.
 * @param {{ host: string, port: number, timeoutMs: number }} target @param {Buffer} payload @param {{ expectMessage: boolean }} options
 * @returns {Promise<{ ack: boolean, frame: Buffer | null }>}
 */
export function saltoExchange({ host, port, timeoutMs }, payload, { expectMessage }) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let buffer = Buffer.alloc(0);
    let tries = 1;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(Object.assign(new Error(`Salto ${Math.round(timeoutMs / 1000)} sn içinde cevap vermedi`), { code: 'TIMEOUT' })), timeoutMs);
    socket.on('connect', () => socket.write(payload));
    socket.on('error', (error) => finish(error));
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (buffer.length === 0) return;
        const first = buffer[0];
        if (first === SALTO_NAK) {
          buffer = buffer.subarray(1);
          if (!expectMessage || tries >= MAX_TRIES) return finish(null, { ack: false, frame: null });
          tries += 1;
          socket.write(Buffer.from([SALTO_ENQ]));
          setTimeout(() => socket.write(payload), 200);
          continue;
        }
        if (first === SALTO_ACK) {
          // ENQ'ya verilen ACK ile mesaja verilen ACK aynı bayt: mesaj bekliyorsak ACK'tan sonra cevap gelecek.
          if (!expectMessage) return finish(null, { ack: true, frame: null });
          buffer = buffer.subarray(1);
          continue;
        }
        if (first === 0x02) {
          const end = buffer.indexOf(SALTO_ETX, 1);
          if (end < 0 || end + 1 >= buffer.length) return;
          return finish(null, { ack: true, frame: buffer.subarray(0, end + 2) });
        }
        buffer = buffer.subarray(1);
      }
    });
  });
}

/**
 * @param {{ config: Record<string, any>, exchange?: typeof saltoExchange }} options
 * @returns {import('./define.js').DeviceAdapter}
 */
export function createSaltoAdapter({ config, exchange = saltoExchange }) {
  const target = { host: String(config.host ?? ''), port: Number(config.port ?? 0), timeoutMs: Number(config.timeoutSeconds ?? 45) * 1000 };
  const skipLrc = Boolean(config.skipLrc);
  const encoderOf = (payload) => String(payload.encoderCode || config.defaultEncoder || '');

  /** @param {Array<string | number>} fields @param {string} what */
  async function send(fields, what) {
    if (!target.host || !target.port) throw new DeviceAdapterError('Salto sunucusunun adresi / portu girilmemiş', { code: 'CONFIG' });
    let reply;
    try {
      reply = await exchange(target, frameSaltoMessage(encodeSaltoMessage(fields), { skipLrc }), { expectMessage: true });
    } catch (error) {
      throw asAdapterError(error);
    }
    if (!reply.ack || !reply.frame) throw new DeviceAdapterError(`${what}: Salto mesajı kabul etmedi (NAK)`, { code: 'SALTO_NAK', retryable: true });
    let answer;
    try {
      answer = parseSaltoFrame(reply.frame);
    } catch (error) {
      throw new DeviceAdapterError(`${what}: ${/** @type {Error} */ (error).message}`, { code: 'SALTO_FRAME', retryable: true });
    }
    const head = answer[0] ?? '';
    const known = SALTO_ERRORS[head];
    if (known) {
      const detail = head === 'EG' && answer.at(-1) ? ` — ${answer.at(-1)}` : '';
      throw new DeviceAdapterError(`${what}: ${known.text}${detail} (${head})`, { code: `SALTO_${head}`, retryable: known.retryable });
    }
    return answer;
  }

  /** @param {Record<string, any>} payload @param {'CN' | 'CC'} command */
  async function encode(payload, command) {
    const encoder = encoderOf(payload);
    if (!encoder) throw new DeviceAdapterError('Kodlayıcı seçilmemiş (Salto kodlayıcı adı / numarası)', { code: 'CONFIG' });
    const count = Math.max(1, Number(payload.keyCount ?? 1));
    const answer = await send(
      saltoEncodeFields({
        command,
        count,
        encoder,
        rooms: [required(payload, 'roomNumber')],
        validFrom: required(payload, 'validFrom'),
        validTo: required(payload, 'validTo'),
        operator: config.operator || 'FlexHotel',
        printLines: payload.guestName ? [payload.guestName] : [],
        eject: config.eject || 'E',
      }),
      command === 'CN' ? 'Kart kodlanamadı' : 'Kopya kart kodlanamadı',
    );
    return { message: `${count} ${command === 'CN' ? 'yeni' : 'kopya'} kart kodlandı (oda ${payload.roomNumber}, kodlayıcı ${encoder})`, data: { keys: count, serials: answer.slice(1).filter(Boolean) } };
  }

  return defineAdapter({
    capabilities: ['encodeKey', 'duplicateKey', 'revokeKey'],
    async testConnection() {
      if (!target.host || !target.port) throw new DeviceAdapterError('Salto sunucusunun adresi / portu girilmemiş', { code: 'CONFIG' });
      let reply;
      try {
        reply = await exchange({ ...target, timeoutMs: CONNECT_TIMEOUT_MS }, Buffer.from([SALTO_ENQ]), { expectMessage: false });
      } catch (error) {
        throw asAdapterError(error);
      }
      if (!reply.ack) throw new DeviceAdapterError('Salto arayüzü hazır değil (ENQ → NAK)', { code: 'SALTO_NAK', retryable: true });
      return { message: `Salto arayüzü ${target.host}:${target.port} hazır (ENQ → ACK)` };
    },
    handlers: {
      encodeKey: (payload) => encode(payload, 'CN'),
      duplicateKey: (payload) => encode(payload, 'CC'),
      async revokeKey(payload) {
        await send(saltoCheckoutFields(required(payload, 'roomNumber')), 'Çıkış yapılamadı');
        return { message: `Oda ${payload.roomNumber} kartları iptal edildi (CO)` };
      },
    },
  });
}

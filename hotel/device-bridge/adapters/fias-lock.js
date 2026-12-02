import { FIAS_ANSWER_TEXT, fiasClock, fiasDate, fiasReservationNumber, fiasRetryable, fiasTime } from '../protocols/fias.js';
import { localWallNow } from '../protocols/text.js';
import { defineAdapter, required } from './define.js';
import { DeviceAdapterError } from './errors.js';
import { FiasLink } from './fias-link.js';

/**
 * FIAS kapı kilidi arayüzü (modül 62): "Key Services" kayıtları — KR (kart iste), KD (kart sil), KM (kart verisini
 * değiştir: oda taşıma), KZ (kart oku), cevap KA (spesifikasyon bölüm 6 "Key Services").
 *
 * Oracle FIAS / Opera arayüzü olan kilit sistemleri (lisansına bağlı: ASSA ABLOY Vingcard Visionline, Salto ProAccess,
 * dormakaba Ambiance, Onity…) bu adaptörle bağlanır: kilit sunucusundaki arayüz "PMS = Fidelio / Opera, TCP/IP" olarak
 * köprünün IP'si ve bu porta yönlendirilir.
 *
 * Kurallar (spesifikasyondan):
 * - Yeni kart `KT=N` aynı odanın eski kartlarını geçersiz kılar; kopya `KT=D` kılmaz. Birden çok kart: ilk istek N, sonrakiler
 *   D; `K#` her istekte 1 ("K# always 1; several keys → several commands").
 * - Oda taşıma çevrim içi sistemlerde KM (`RO` eski oda) ile yapılır; karşı sistem KM'yi istemediyse (LR) kuyruk eski
 *   odayı silip yeni oda için kart ister.
 * - `AS=OK` başarılı; `BY` (kodlayıcı meşgul) geçici; diğerleri kalıcı — personel görür.
 *
 * Sahada doğrulanmalı: kodlayıcı numarası (`KC`), iş istasyonu (`WS`), kart üstü yazı (`CT` yerine `GN`), zaman aşımı.
 */

/** @param {{ id: string, fields: Record<string, string> }} answer @param {string} what */
function assertOk(answer, what) {
  const status = answer.fields.AS ?? '';
  if (status === 'OK') return answer;
  const text = answer.fields.CT || FIAS_ANSWER_TEXT[status] || 'Bilinmeyen cevap';
  throw new DeviceAdapterError(`${what}: ${text} (${status || 'AS yok'})`, { code: `FIAS_${status || 'NO_AS'}`, retryable: fiasRetryable(status) });
}

/**
 * @param {{ config: Record<string, any>, logger?: any, link?: FiasLink, now?: () => string }} options
 * @returns {import('./define.js').DeviceAdapter}
 */
export function createFiasLockAdapter({ config, logger, link: injected, now = () => localWallNow() }) {
  const link = injected ?? new FiasLink({ port: Number(config.listenPort ?? 5010), host: config.bindAddress || '0.0.0.0', answerTimeoutMs: Number(config.answerTimeoutSeconds ?? 60) * 1000, logger, now });
  const workstation = config.workstation || 'FLEXHOTEL';
  const coder = (payload) => String(payload.encoderCode || config.defaultEncoder || '1');
  const stamp = () => [['DA', fiasDate(now())], ['TI', fiasTime(now())]];

  /** @param {Record<string, any>} payload @param {'N' | 'D'} type */
  const keyRequest = (payload, type) => [
    ['WS', workstation],
    ['KC', coder(payload)],
    ['RN', required(payload, 'roomNumber')],
    ['KT', type],
    ['K#', '1'],
    ['GA', fiasDate(required(payload, 'validFrom'))],
    ['GD', fiasDate(required(payload, 'validTo'))],
    ['DT', fiasClock(payload.validTo)],
    ['G#', fiasReservationNumber(required(payload, 'reservationRef'))],
    ['GN', payload.guestName ?? null],
    ...stamp(),
  ];

  /** İlk kart `first` türünde, sonrakiler kopya. @param {Record<string, any>} payload @param {'N' | 'D'} first */
  async function cutKeys(payload, first) {
    const count = Math.max(1, Number(payload.keyCount ?? 1));
    const track2 = [];
    for (let index = 0; index < count; index += 1) {
      try {
        const answer = assertOk(await link.request('KR', keyRequest(payload, index === 0 ? first : 'D'), 'KA'), 'Kart kodlanamadı');
        if (answer.fields.$2) track2.push(answer.fields.$2);
      } catch (error) {
        if (index === 0) throw error;
        // Bir kısmı kodlandı: yeniden denemek yeni kart (N) isteyip kodlananları geçersiz kılardı — kalıcı hata, personel
        // kalan kartları "Kart kopyala" ile kodlar.
        throw new DeviceAdapterError(`${index} / ${count} kart kodlandı; kalanlar için "Kart kopyala"yı kullanın. ${/** @type {Error} */ (error).message}`, { code: 'PARTIAL', retryable: false });
      }
    }
    return { message: `${count} kart kodlandı (oda ${payload.roomNumber}, kodlayıcı ${coder(payload)})`, data: { keys: count, track2 } };
  }

  return defineAdapter({
    capabilities: ['encodeKey', 'duplicateKey', 'revokeKey', 'moveKey', 'readKey'],
    start: () => link.start(),
    stop: () => link.stop(),
    status: () => link.status(),
    async testConnection() {
      const state = link.status();
      if (state.status !== 'ONLINE') throw new DeviceAdapterError(state.message, { code: 'FIAS_LINK_DOWN', retryable: true });
      const missing = ['KR', 'KD'].filter((id) => !link.wants(id));
      return { message: `${state.message}.${missing.length ? ` Uyarı: karşı sistem ${missing.join(', ')} kaydını istemedi.` : ' Kart isteme / silme kayıtları tanımlı.'}`, data: { records: [...link.linkRecords.keys()] } };
    },
    handlers: {
      encodeKey: (payload) => cutKeys(payload, 'N'),
      duplicateKey: (payload) => cutKeys(payload, 'D'),
      async revokeKey(payload) {
        assertOk(
          await link.request('KD', [['WS', workstation], ['KC', coder(payload)], ['RN', required(payload, 'roomNumber')], ['G#', fiasReservationNumber(required(payload, 'reservationRef'))], ...stamp()], 'KA'),
          'Kart silinemedi',
        );
        return { message: `Oda ${payload.roomNumber} kartları geçersiz kılındı` };
      },
      async moveKey(payload) {
        if (!link.wants('KM')) throw new DeviceAdapterError('Karşı sistem oda taşıma kaydını (KM) istemedi', { code: 'FIAS_NOT_REQUESTED' });
        assertOk(
          await link.request(
            'KM',
            [
              ['WS', workstation],
              ['KC', coder(payload)],
              ['RN', required(payload, 'roomNumber')],
              ['RO', required(payload, 'previousRoomNumber')],
              ['GA', fiasDate(required(payload, 'validFrom'))],
              ['GD', fiasDate(required(payload, 'validTo'))],
              ['DT', fiasClock(payload.validTo)],
              ['G#', fiasReservationNumber(required(payload, 'reservationRef'))],
              ['GN', payload.guestName ?? null],
              ...stamp(),
            ],
            'KA',
          ),
          'Kart taşınamadı',
        );
        return { message: `Kartlar oda ${payload.previousRoomNumber} → ${payload.roomNumber} taşındı` };
      },
      async readKey(payload) {
        const answer = assertOk(await link.request('KZ', [...stamp(), ['KC', coder(payload)], ['WS', workstation]], 'KZ'), 'Kart okunamadı');
        return { message: `Kart: oda ${answer.fields.RN ?? '?'}${answer.fields.GN ? ` · ${answer.fields.GN}` : ''}${answer.fields.GD ? ` · çıkış ${answer.fields.GD}` : ''}`, data: { roomNumber: answer.fields.RN ?? null, guestName: answer.fields.GN ?? null, departure: answer.fields.GD ?? null } };
      },
    },
  });
}

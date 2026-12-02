import { fiasDate, fiasLanguage, fiasReservationNumber, fiasTime, fromFiasDateTime } from '../protocols/fias.js';
import { localWallNow } from '../protocols/text.js';
import { defineAdapter, required } from './define.js';
import { DeviceAdapterError } from './errors.js';
import { FiasLink } from './fias-link.js';

/**
 * FIAS santral arayüzü (modül 62): "Guest Data" (GI giriş, GO çıkış, GC değişiklik / oda taşıma), "Room Data" (RE: DND,
 * hat sınıfı CS), "Wakeup" (WR) ve santralden gelen "Posting Simple" (PS: konuşma ücreti) — spesifikasyon bölüm 6.
 *
 * FIAS konuşan santraller (Fidelio / Opera arayüzü olanlar): Alcatel-Lucent OmniPCX, Panasonic KX-NS / NSX, Avaya, 3CX Otel
 * Modülü (Fidelio uyumlu), Yeastar P serisi, Grandstream UCM, Wildix… Santralin otel arayüzü "PMS = Fidelio / FIAS,
 * TCP/IP" olarak köprünün IP'si ve bu porta yönlendirilir.
 *
 * - Giriş (GI) hattı açar: spesifikasyon "Check-in kaydı varsayılan olarak hattı açar" der; hat sınıfı (CS 0 yalnız iç
 *   arama … 3 sınırsız) santral GI'de CS istemişse orada, yoksa RE ile gönderilir.
 * - Oda taşıma: santral GC'de `RO` istemişse tek GC; istemediyse eski odaya GO + yeni odaya GI.
 * - GI / GO / GC / RE / WR'ye cevap beklenmez (spesifikasyon); başarı = etkin bağlantıda kaydın gitmesi.
 * - PS (santralden ücret) → PA ile onaylanır, köprü arka uca "konuşma kaydı" olarak bildirir (folyoya işleme sonraki adım).
 *
 * Sahada doğrulanmalı: dil kodları (GL), hat sınıfı anlamları, PS tutar biçimi (ondalıksız, para birimine göre).
 */

/**
 * @param {{ config: Record<string, any>, logger?: any, onEvent?: (event: Record<string, any>) => void, link?: FiasLink, now?: () => string }} options
 * @returns {import('./define.js').DeviceAdapter}
 */
export function createFiasPbxAdapter({ config, logger, onEvent, link: injected, now = () => localWallNow() }) {
  const link = injected ?? new FiasLink({ port: Number(config.listenPort ?? 5011), host: config.bindAddress || '0.0.0.0', answerTimeoutMs: 30_000, logger, now });
  const stamp = () => [['DA', fiasDate(now())], ['TI', fiasTime(now())]];
  const lineClass = (payload) => String(payload.lineClass ?? config.defaultLineClass ?? '3');

  link.on('record', (record) => {
    if (record.id === 'PS') {
      const { fields } = record;
      // Spesifikasyon: her PS'ye PA ile cevap; santral PA gelmeden sonrakini göndermez.
      if (link.wants('PA')) link.send('PA', [['RN', fields.RN], ['AS', 'OK'], ['P#', fields['P#']], ['DA', fields.DA], ['TI', fields.TI]]);
      onEvent?.({
        type: 'CALL_RECORD',
        roomNumber: fields.RN ?? null,
        dialed: fields.DD ?? null,
        duration: fields.DU ?? null,
        amountMinor: fields.TA ?? null,
        pulses: fields.MP ?? null,
        postingType: fields.PT ?? null,
        sequence: fields['P#'] ?? null,
        at: fromFiasDateTime(fields.DA, fields.TI),
      });
    } else if (record.id === 'WA') {
      onEvent?.({ type: 'WAKEUP_RESULT', roomNumber: record.fields.RN ?? null, status: record.fields.AS ?? null, at: fromFiasDateTime(record.fields.DA, record.fields.TI) });
    } else if (record.id === 'RE' && record.fields.RS) {
      onEvent?.({ type: 'ROOM_STATUS', roomNumber: record.fields.RN ?? null, status: record.fields.RS });
    }
  });

  /** @param {Record<string, any>} payload */
  const guestFields = (payload) => [
    ['RN', required(payload, 'roomNumber')],
    ['G#', fiasReservationNumber(required(payload, 'reservationRef'))],
    ['GN', payload.guestName ?? null],
    ['GL', fiasLanguage(payload.language)],
    ['GA', payload.arrival ? fiasDate(payload.arrival) : null],
    ['GD', payload.departure ? fiasDate(payload.departure) : null],
    ['GS', 'N'],
    ['CS', lineClass(payload)],
    ...stamp(),
  ];

  /** Hat sınıfı GI'de istenmediyse RE ile. @param {Record<string, any>} payload @param {string} recordId */
  function classIfSeparate(payload, recordId) {
    if (!link.wantsField(recordId, 'CS') && link.wantsField('RE', 'CS')) link.send('RE', [['RN', payload.roomNumber], ['CS', lineClass(payload)]]);
  }

  /** @param {Record<string, any>} payload */
  function checkIn(payload) {
    link.send('GI', guestFields(payload));
    classIfSeparate(payload, 'GI');
  }

  /** @param {string} roomNumber @param {string} reservationRef */
  function checkOut(roomNumber, reservationRef) {
    link.send('GO', [['RN', roomNumber], ['G#', fiasReservationNumber(reservationRef)], ['GS', 'N'], ...stamp()]);
  }

  return defineAdapter({
    capabilities: ['openLine', 'closeLine', 'moveLine', 'setDnd', 'wakeupCall', 'callRecords'],
    start: () => link.start(),
    stop: () => link.stop(),
    status: () => link.status(),
    async testConnection() {
      const state = link.status();
      if (state.status !== 'ONLINE') throw new DeviceAdapterError(state.message, { code: 'FIAS_LINK_DOWN', retryable: true });
      const missing = ['GI', 'GO'].filter((id) => !link.wants(id));
      return { message: `${state.message}.${missing.length ? ` Uyarı: santral ${missing.join(', ')} kaydını istemedi.` : ' Giriş / çıkış kayıtları tanımlı.'}${link.wants('PS') ? ' Santral konuşma ücreti (PS) gönderebilir.' : ''}`, data: { records: [...link.linkRecords.keys()] } };
    },
    handlers: {
      async openLine(payload) {
        checkIn(payload);
        return { message: `Oda ${payload.roomNumber} hattı açıldı (GI)` };
      },
      async closeLine(payload) {
        checkOut(required(payload, 'roomNumber'), required(payload, 'reservationRef'));
        return { message: `Oda ${payload.roomNumber} hattı kapatıldı (GO)` };
      },
      async moveLine(payload) {
        const previous = required(payload, 'previousRoomNumber');
        if (link.wantsField('GC', 'RO')) {
          link.send('GC', [...guestFields(payload), ['RO', previous]]);
          classIfSeparate(payload, 'GC');
          return { message: `Hat oda ${previous} → ${payload.roomNumber} taşındı (GC)` };
        }
        checkOut(previous, required(payload, 'reservationRef'));
        checkIn(payload);
        return { message: `Oda ${previous} kapatıldı, oda ${payload.roomNumber} açıldı (GO + GI)` };
      },
      async setDnd(payload) {
        link.send('RE', [['RN', required(payload, 'roomNumber')], ['DN', payload.enabled ? 'Y' : 'N']]);
        return { message: `Oda ${payload.roomNumber} rahatsız etmeyin ${payload.enabled ? 'açık' : 'kapalı'}` };
      },
      async wakeupCall(payload) {
        const at = required(payload, 'at');
        link.send('WR', [['RN', required(payload, 'roomNumber')], ['DA', fiasDate(at)], ['TI', fiasTime(at)]]);
        return { message: `Oda ${payload.roomNumber} için uyandırma santrale iletildi (${at.replace('T', ' ')})` };
      },
    },
  });
}

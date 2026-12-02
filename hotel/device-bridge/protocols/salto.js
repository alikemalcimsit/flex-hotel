import { cleanField, wallParts } from './text.js';

/**
 * Salto "PMS Industry Standard" protokolü, TCP/IP (modül 62).
 *
 * **Kaynak ve dürüstlük notu:** Salto'nun resmî arayüz dokümanı (SHIP / PMS Industry Standard) herkese açık değildir; Salto
 * iş ortaklarına verilir. Bu kodlayıcı, protokolü uygulayan herkese açık, MIT lisanslı istemciye göre yazıldı:
 * https://github.com/bookingexperts/salto (lib/salto/client.rb, message.rb, messages/encode_card.rb, checkout.rb,
 * support/card_details.rb). Otelde Salto'nun dokümanıyla ve gerçek kodlayıcıyla doğrulanmalı.
 *
 * Çerçeve: `<STX>` + mesaj + `<ETX>` + LRC. LRC: STX hariç, ETX dahil bütün baytların XOR'u (tohum 0); hesaplamak
 * istemeyen taraf LRC yerine 0x0D gönderebilir. Alan ayırıcı 0xB3 (mesaj ayırıcıyla başlar ve biter). Sunucu önce tek bayt
 * ACK (0x06) / NAK (0x15) döner, ardından cevap mesajını. ENQ (0x05) → ACK: arayüz hazır.
 *
 * Mesajlar: `CN<adet>` yeni kart (eski kartlar geçersiz), `CC<adet>` kopya kart, `CO` çıkış (oda kartlarını iptal).
 * CN / CC alanları: komut, kodlayıcı, çıkarma (E / R / T), oda 1–4, izinli / yasak ek yetkiler, başlangıç, bitiş (SSDDGGAAYY),
 * operatör, kart üstü 3 satır, seri no dönüşü (0 / 1 / 2).
 */

export const SALTO_STX = 0x02;
export const SALTO_ETX = 0x03;
export const SALTO_ENQ = 0x05;
export const SALTO_ACK = 0x06;
export const SALTO_NAK = 0x15;
export const SALTO_LRC_SKIP = 0x0d;
export const SALTO_SEPARATOR = 0xb3;

/** Salto hata cevapları (ilk alan) ve anlamları; geçici olanlar kuyrukta yeniden denenir. */
export const SALTO_ERRORS = Object.freeze({
  ES: { text: 'Sözdizimi hatası (Salto mesajı tanımadı)', retryable: false },
  NC: { text: 'Kodlayıcı cevap vermiyor (kapalı ya da bağlı değil)', retryable: true },
  NF: { text: 'Salto arayüzünün veritabanı dosyası bozuk / bulunamadı', retryable: false },
  OV: { text: 'Kodlayıcı önceki işi bitirmedi (meşgul)', retryable: true },
  EP: { text: 'Kart bulunamadı ya da kodlayıcıya yanlış takıldı', retryable: false },
  EF: { text: 'Kart başka sistemde kodlanmış ya da bozuk', retryable: false },
  TD: { text: 'Oda Salto\'da tanımlı değil', retryable: false },
  ED: { text: 'Kart takılması beklenirken süre doldu', retryable: false },
  EA: { text: 'Oda çıkış yapmış; kopya kart kodlanamaz', retryable: false },
  OS: { text: 'Oda kullanım dışı', retryable: false },
  EO: { text: 'Kart başka istasyonda kodlanıyor', retryable: true },
  EV: { text: 'Takılan kart geçerli bir personel kartı', retryable: false },
  EG: { text: 'Genel hata', retryable: false },
});

/** LRC: ETX dahil, STX hariç XOR. @param {Buffer} message STX/ETX'siz mesaj */
export function saltoLrc(message) {
  let lrc = 0;
  for (const byte of message) lrc ^= byte;
  return lrc ^ SALTO_ETX;
}

/**
 * Alanlardan mesaj baytları (ayırıcıyla başlar ve biter). Boş alan boş kalır (konumlar sabit).
 * @param {Array<string | number | null | undefined>} fields
 */
export function encodeSaltoMessage(fields) {
  const separator = Buffer.from([SALTO_SEPARATOR]);
  const parts = fields.map((field) => Buffer.from(cleanField(field ?? '', { separator: '³', max: 64 }), 'latin1'));
  return Buffer.concat([separator, ...parts.flatMap((part) => [part, separator])]);
}

/** Çerçeve: STX + mesaj + ETX + LRC (ya da 0x0D). @param {Buffer} message @param {{ skipLrc?: boolean }} [options] */
export function frameSaltoMessage(message, { skipLrc = false } = {}) {
  return Buffer.concat([Buffer.from([SALTO_STX]), message, Buffer.from([SALTO_ETX, skipLrc ? SALTO_LRC_SKIP : saltoLrc(message)])]);
}

/**
 * Çerçeveli cevabı çözer ve LRC'yi denetler.
 * @param {Buffer} frame STX … ETX LRC
 * @returns {string[]} alanlar
 */
export function parseSaltoFrame(frame) {
  if (frame[0] !== SALTO_STX) throw new Error('Salto cevabı STX ile başlamıyor');
  const end = frame.indexOf(SALTO_ETX, 1);
  if (end < 0 || end + 1 >= frame.length) throw new Error('Salto cevabı eksik (ETX / LRC yok)');
  const message = frame.subarray(1, end);
  const lrc = frame[end + 1];
  if (lrc !== SALTO_LRC_SKIP && lrc !== saltoLrc(message)) throw new Error('Salto cevabının LRC denetimi tutmadı');
  const text = message.toString('latin1');
  const separator = String.fromCharCode(SALTO_SEPARATOR);
  return text.split(separator).slice(1, -1);
}

/** Duvar saati → Salto tarih-saat (SSDDGGAAYY: saat, dakika, gün, ay, yıl). @param {string} wallTime */
export function saltoDateTime(wallTime) {
  const { year, month, day, hour, minute } = wallParts(wallTime);
  return `${hour}${minute}${day}${month}${year.slice(2)}`;
}

/**
 * Kart kodlama mesajı (CN yeni / CC kopya).
 * @param {{ command: 'CN' | 'CC', count: number, encoder: string, rooms: string[], validFrom: string, validTo: string,
 *   operator?: string | null, printLines?: string[], eject?: 'E' | 'R' | 'T' }} input
 */
export function saltoEncodeFields({ command, count, encoder, rooms, validFrom, validTo, operator = null, printLines = [], eject = 'E' }) {
  const fields = new Array(16).fill('');
  fields[0] = `${command}${count > 1 ? count : ''}`;
  fields[1] = encoder;
  fields[2] = eject;
  rooms.slice(0, 4).forEach((room, index) => {
    fields[3 + index] = String(room).slice(0, 24);
  });
  fields[9] = saltoDateTime(validFrom);
  fields[10] = saltoDateTime(validTo);
  fields[11] = String(operator ?? '').slice(0, 24);
  printLines.slice(0, 3).forEach((line, index) => {
    fields[12 + index] = line;
  });
  // Kodlanan bütün kartların seri numarası dönsün.
  fields[15] = '2';
  return fields;
}

/** Çıkış: odanın kartlarını iptal. @param {string} room */
export const saltoCheckoutFields = (room) => ['CO', '0', room];

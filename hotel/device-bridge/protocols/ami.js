/**
 * Asterisk Manager Interface (AMI) çerçevesi (modül 62).
 *
 * Kaynak (herkese açık): https://docs.asterisk.org/Configuration/Interfaces/Asterisk-Manager-Interface-AMI/ ve eylem
 * başvurusu https://docs.asterisk.org/Asterisk_22_Documentation/API_Documentation/AMI_Actions/ (Login, Logoff, Ping, DBPut,
 * DBDel, Originate).
 *
 * - TCP (varsayılan 5038). Bağlanınca sunucu tek satırlık karşılama yollar: `Asterisk Call Manager/<sürüm>\r\n`.
 * - Her paket `Anahtar: Değer\r\n` satırlarından oluşur ve boş satırla (`\r\n\r\n`) biter. İstemci `Action:` paketleri
 *   gönderir; `ActionID` cevabı (`Response: Success | Error`) isteğe bağlar. Sunucu ayrıca `Event:` paketleri yollar.
 */

/**
 * Eylem paketi. Değerlerdeki satır sonları atılır (paket bölünmesin).
 * @param {Record<string, string | number | boolean | null | undefined>} fields `Action` ilk anahtar olmalı
 */
export function encodeAmiAction(fields) {
  const lines = [];
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined) continue;
    lines.push(`${key}: ${String(value).replace(/[\r\n]+/g, ' ')}`);
  }
  return `${lines.join('\r\n')}\r\n\r\n`;
}

/** AMI akışını paketlere ayırır; ilk satır karşılama (banner) ise ayrıca verir. */
export class AmiStreamParser {
  constructor() {
    this.text = '';
    /** @type {string | null} */
    this.banner = null;
  }

  /** @param {Buffer | string} chunk @returns {Array<Record<string, string>>} */
  push(chunk) {
    this.text += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    if (this.banner === null) {
      const lineEnd = this.text.indexOf('\r\n');
      if (lineEnd < 0) return [];
      this.banner = this.text.slice(0, lineEnd);
      this.text = this.text.slice(lineEnd + 2);
    }
    const packets = [];
    for (;;) {
      const end = this.text.indexOf('\r\n\r\n');
      if (end < 0) break;
      const block = this.text.slice(0, end);
      this.text = this.text.slice(end + 4);
      if (block.trim() === '') continue;
      /** @type {Record<string, string>} */
      const packet = {};
      for (const line of block.split('\r\n')) {
        const colon = line.indexOf(':');
        if (colon < 0) continue;
        const key = line.slice(0, colon).trim();
        if (!(key in packet)) packet[key] = line.slice(colon + 1).trim();
      }
      packets.push(packet);
    }
    return packets;
  }
}

/** Oda / dahili numara AstDB anahtarında güvenli mi (yalnız rakam, harf, *, #, -). @param {string} value */
export const safeAmiKey = (value) => /^[A-Za-z0-9*#_-]{1,32}$/.test(String(value ?? ''));

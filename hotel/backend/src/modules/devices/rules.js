import { DEFAULT_DOOR_KEYS, MAX_DEVICE_NOTE_LENGTH, deviceRetryAt, extensionFor } from '@hotelos/hotel-contracts';

/**
 * Donanım kuralları (modül 62) — veritabanısız, birim testli.
 *
 * - **Konaklamanın cihaz durumu** komut geçmişinden okunur: kilitte son "durum" komutu (yeni kart, taşı, iptal), santralde
 *   (hat aç, taşı, kapat). Kopya kart durumu değiştirmez; oda arkadaşına (paket C) girişte verilen kopya hariç: o misafirin
 *   ilk kartıdır. İptal edilenler sayılmaz; yapılamayanlar sayılır (çıkışta iptal yine
 *   gönderilir — zararsızdır, elle kodlanmış kart da geçersiz olsun).
 * - **Geçerlilik** otelin duvar saatiyle: başlangıç şimdi, bitiş çıkış günü + otelin çıkış saati.
 */

export const STATE_ACTIONS = Object.freeze({
  LOCK: Object.freeze({ open: 'ENCODE_KEY', move: 'MOVE_KEY', close: 'REVOKE_KEY' }),
  PBX: Object.freeze({ open: 'OPEN_LINE', move: 'MOVE_LINE', close: 'CLOSE_LINE' }),
});

/** Oda arkadaşına girişte verilen kopya kart: ilk misafirin kartını geçersiz kılmaz ama bu misafirin "açma" kaydıdır. @param {any} command */
export const isRoommateKey = (command) => command?.action === 'DUPLICATE_KEY' && command.payload?.roommate === true;

/** @param {Date | null | undefined} value */
export const iso = (value) => (value ? value.toISOString() : null);

/**
 * Konaklamanın bu cihazdaki durumu.
 * @param {Array<{ action: string, status: string, roomNumber: string | null, payload?: any }>} commands oluşma sırasıyla
 * @param {'LOCK' | 'PBX'} category
 * @returns {{ activeRoom: string | null, last: any | null, lastOpen: any | null }}
 */
export function stayDeviceState(commands, category) {
  const actions = STATE_ACTIONS[category];
  if (!actions) return { activeRoom: null, last: null, lastOpen: null };
  const relevant = commands.filter((command) => command.status !== 'CANCELLED' && (Object.values(actions).includes(command.action) || (category === 'LOCK' && isRoommateKey(command))));
  const last = relevant.at(-1) ?? null;
  const lastOpen = [...relevant].reverse().find((command) => command.action !== actions.close) ?? null;
  return { activeRoom: last && last.action !== actions.close ? last.roomNumber : null, last, lastOpen };
}

/**
 * Kart geçerliliği (otelin duvar saati, "YYYY-AA-GGTSS:dd").
 * @param {{ nowWall: string, checkOutDay: string, checkOutTime: string }} input
 */
export function keyValidity({ nowWall, checkOutDay, checkOutTime }) {
  const end = `${checkOutDay}T${/^\d{2}:\d{2}$/.test(checkOutTime ?? '') ? checkOutTime : '12:00'}`;
  // Çıkış günü geçmişse (geç çıkış) kart en az bir saat geçerli kalsın.
  return { validFrom: nowWall, validTo: end > nowWall ? end : nowWall };
}

/** Uyruktan santralin sesli mesaj dili (yaklaşık). @param {string | null | undefined} nationality */
export function languageFor(nationality) {
  const code = String(nationality ?? '').toUpperCase();
  if (code === 'TR' || code === '') return 'tr';
  if (['DE', 'AT', 'CH', 'LI'].includes(code)) return 'de';
  if (['FR', 'BE', 'LU', 'MC'].includes(code)) return 'fr';
  if (['RU', 'BY', 'KZ', 'KG'].includes(code)) return 'ru';
  if (['IT', 'SM'].includes(code)) return 'it';
  if (['ES', 'MX', 'AR', 'CO', 'CL', 'PE'].includes(code)) return 'es';
  if (['SA', 'AE', 'QA', 'KW', 'BH', 'OM', 'JO', 'EG', 'IQ', 'LB'].includes(code)) return 'ar';
  return 'en';
}

/**
 * Cihazın ekrandan düzenlenen seçenekleri (satırdaki JSON güvenle okunur).
 * @param {any} options
 * @returns {{ defaultKeyCount: number, encoders: Array<{ code: string, label: string }>, extensionPattern: string, autoOnStay: boolean, callCharging: boolean, callRatePerMinute: string, callMarkupPercent: number }}
 */
export function deviceOptions(options) {
  const value = options && typeof options === 'object' ? options : {};
  const count = Number(value.defaultKeyCount);
  return {
    defaultKeyCount: Number.isInteger(count) && count >= 0 ? count : DEFAULT_DOOR_KEYS,
    encoders: Array.isArray(value.encoders) ? value.encoders.filter((row) => row && typeof row.code === 'string').map((row) => ({ code: row.code, label: String(row.label ?? row.code) })) : [],
    extensionPattern: typeof value.extensionPattern === 'string' && value.extensionPattern.includes('{room}') ? value.extensionPattern : '{room}',
    autoOnStay: value.autoOnStay !== false,
    callCharging: value.callCharging === true,
    callRatePerMinute: typeof value.callRatePerMinute === 'string' && /^\d+(\.\d{1,2})?$/.test(value.callRatePerMinute) ? value.callRatePerMinute : '0.00',
    callMarkupPercent: Number.isInteger(value.callMarkupPercent) && value.callMarkupPercent >= 0 ? value.callMarkupPercent : 0,
  };
}

/** @param {ReturnType<typeof deviceOptions>} options @param {string} roomNumber */
export const extensionOf = (options, roomNumber) => extensionFor(options.extensionPattern, roomNumber);

/**
 * Cihaz sonucu → komutun yeni durumu. Başarı → tamam; geçici hata + hak var → sıraya (artan bekleme); diğer → yapılamadı.
 * @param {{ ok: boolean, retryable?: boolean }} outcome @param {number} attempts bu denemeyle yapılan deneme @param {Date} now
 * @returns {{ status: 'DONE' | 'PENDING' | 'FAILED', nextAttemptAt: Date | null }}
 */
export function outcomeTransition(outcome, attempts, now) {
  if (outcome.ok) return { status: 'DONE', nextAttemptAt: null };
  const retryAt = outcome.retryable ? deviceRetryAt(attempts, now) : null;
  return retryAt ? { status: 'PENDING', nextAttemptAt: retryAt } : { status: 'FAILED', nextAttemptAt: null };
}

/** Görev / zil metni için komutun kısa adı. @param {{ action: string, roomNumber: string | null, previousRoomNumber?: string | null }} command */
export function commandSubject(command) {
  const room = command.previousRoomNumber && command.roomNumber ? `oda ${command.previousRoomNumber} → ${command.roomNumber}` : command.roomNumber ? `oda ${command.roomNumber}` : '';
  const what = {
    ENCODE_KEY: 'Kapı kartı kodlanamadı',
    DUPLICATE_KEY: 'Kopya kart kodlanamadı',
    REVOKE_KEY: 'Kapı kartları iptal edilemedi',
    MOVE_KEY: 'Kapı kartı yeni odaya taşınamadı',
    READ_KEY: 'Kart okunamadı',
    OPEN_LINE: 'Oda telefonu açılamadı',
    CLOSE_LINE: 'Oda telefonu kapatılamadı',
    MOVE_LINE: 'Oda telefonu taşınamadı',
    SET_DND: 'Rahatsız etmeyin ayarlanamadı',
    WAKEUP_CALL: 'Uyandırma yapılamadı',
    CHARGE_CARD: 'Kartla ödeme alınamadı',
    TEST_CONNECTION: 'Bağlantı denemesi başarısız',
  }[command.action] ?? command.action;
  return room ? `${what} (${room})` : what;
}

/** Elle yapılacak işin tarifi (görev açıklaması). @param {{ action: string }} command */
export function manualInstruction(command) {
  if (['ENCODE_KEY', 'DUPLICATE_KEY', 'MOVE_KEY'].includes(command.action)) return 'Kartı kilit sisteminin kendi programından elle kodlayın; sonra Donanım → Komutlar\'da "Elle yapıldı" işaretleyin ya da sorun giderildiyse "Tekrar dene"ye basın.';
  if (command.action === 'REVOKE_KEY') return 'Kilit sisteminin programından odanın misafir kartlarını iptal edin (çıkış); sonra "Elle yapıldı" işaretleyin.';
  if (['OPEN_LINE', 'CLOSE_LINE', 'MOVE_LINE', 'SET_DND'].includes(command.action)) return 'Santralin yönetim ekranından oda telefonunu elle ayarlayın (dış arama aç / kapat); sonra "Elle yapıldı" işaretleyin.';
  if (command.action === 'WAKEUP_CALL') return 'Misafiri telefonla elle uyandırın; sonra "Elle yapıldı" işaretleyin.';
  return 'Cihazın kendi ekranından elle yapın; sonra "Elle yapıldı" işaretleyin.';
}

/** @param {string} text */
export const clipNote = (text) => String(text ?? '').slice(0, MAX_DEVICE_NOTE_LENGTH);

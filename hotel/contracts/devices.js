import { expectedUpdatedAt, paginationQuerySchema } from './fields.js';
import { z } from './locale.js';
import { normalizeDecimalInput } from './decimal.js';

/**
 * Donanım entegrasyonları sözleşmeleri (modül 62): kapı kilidi, santral, POS cihazı.
 *
 * Kararlar:
 * - **Yetenek (capability) tabanlı arayüz:** sabit yöntem listesi yok. Her sağlayıcı yapabildiklerini bildirir
 *   (`encodeKey`, `openLine`, `chargeCard`…); kuyruk bir eylemi ancak cihaz o yeteneği taşıyorsa gönderir, taşımıyorsa
 *   eşdeğerini kurar (oda taşıma yoksa eski odayı kapat + yeni odayı aç). 2.0'da yazarkasa ÖKC (modül 74) ve oda yönetim
 *   sistemi GRMS (modül 89) yeni kategori ve yeteneklerle aynı çerçeveye eklenir; sesli santral (101) çağrı devri için
 *   santral adaptörüne yetenek ekler.
 * - **Köprü:** kilit sunucusu / santral otelin yerel ağındadır, buluttan erişilemez. Otel bir bilgisayarda küçük bir köprü
 *   (`@hotelos/device-bridge`) çalıştırır; köprü dışarı doğru bağlanır, komut çeker, sonucu bildirir. Yalnız Test cihazları
 *   köprüsüz (arka uçta) çalışabilir.
 * - **Dürüst sağlayıcı listesi:** protokolü herkese açık belgelenmiş olanlar yazıldı ("saha denemesi bekliyor" — gerçek
 *   donanımla doğrulanmadı); dokümanı üreticiden istenmesi gerekenler aynı listede **doküman bekliyor** olarak durur ve
 *   açık (canlı) cihaza seçilemez. Uydurma uç nokta yok.
 * - **Cihaz olayları durum değişince yazılır** (cihaz çevrim içi / dışı, komut durumu), ham akış değil.
 * - **Girişi engellemez:** kart / hat komutu sıraya girer; başaramazsa yeniden denenir, hak bitince "elle yapılmalı" görevi
 *   ve zil. Personel tekrar dener ya da elle yapıp işaretler.
 */

/* ─────────────── Kategoriler, eylemler, yetenekler ─────────────── */

export const DEVICE_CATEGORIES = Object.freeze(['LOCK', 'PBX', 'PAYMENT_TERMINAL']);
export const DEVICE_CATEGORY_LABELS = Object.freeze({
  LOCK: 'Kapı kilidi (kart kodlama)',
  PBX: 'Santral (oda telefonu)',
  PAYMENT_TERMINAL: 'POS cihazı (kart ödemesi)',
});

/** Eylem → adaptör yeteneği. Köprü paketinde (`@hotelos/device-bridge` → capabilities.js) birebir kopyası var. */
export const DEVICE_ACTION_CAPABILITY = Object.freeze({
  TEST_CONNECTION: 'testConnection',
  ENCODE_KEY: 'encodeKey',
  DUPLICATE_KEY: 'duplicateKey',
  REVOKE_KEY: 'revokeKey',
  MOVE_KEY: 'moveKey',
  READ_KEY: 'readKey',
  OPEN_LINE: 'openLine',
  CLOSE_LINE: 'closeLine',
  MOVE_LINE: 'moveLine',
  SET_DND: 'setDnd',
  WAKEUP_CALL: 'wakeupCall',
  CHARGE_CARD: 'chargeCard',
});
export const DEVICE_ACTIONS = Object.freeze(Object.keys(DEVICE_ACTION_CAPABILITY));
export const DEVICE_ACTION_LABELS = Object.freeze({
  TEST_CONNECTION: 'Bağlantı denemesi',
  ENCODE_KEY: 'Kart kodla (yeni)',
  DUPLICATE_KEY: 'Kart kopyala',
  REVOKE_KEY: 'Kartları iptal et',
  MOVE_KEY: 'Kartı yeni odaya taşı',
  READ_KEY: 'Kart oku',
  OPEN_LINE: 'Hattı aç',
  CLOSE_LINE: 'Hattı kapat',
  MOVE_LINE: 'Hattı taşı',
  SET_DND: 'Rahatsız etmeyin',
  WAKEUP_CALL: 'Uyandırma',
  CHARGE_CARD: 'Kartla ödeme',
});

/** Kategorinin yetenekleri (sağlayıcının yetenekleri bunların alt kümesi). `callRecords`: santralden konuşma kaydı gelir. */
export const DEVICE_CATEGORY_CAPABILITIES = Object.freeze({
  LOCK: Object.freeze(['encodeKey', 'duplicateKey', 'revokeKey', 'moveKey', 'readKey']),
  PBX: Object.freeze(['openLine', 'closeLine', 'moveLine', 'setDnd', 'wakeupCall', 'callRecords']),
  PAYMENT_TERMINAL: Object.freeze(['chargeCard']),
});
export const DEVICE_CAPABILITY_LABELS = Object.freeze({
  testConnection: 'Bağlantı denemesi',
  encodeKey: 'Yeni kart',
  duplicateKey: 'Kopya kart',
  revokeKey: 'Kart iptali',
  moveKey: 'Oda taşıma',
  readKey: 'Kart okuma',
  openLine: 'Hat açma',
  closeLine: 'Hat kapatma',
  moveLine: 'Hat taşıma',
  setDnd: 'Rahatsız etmeyin',
  wakeupCall: 'Uyandırma',
  callRecords: 'Konuşma kaydı',
  chargeCard: 'Kartla ödeme',
});

/* ─────────────── Sağlayıcı kataloğu ─────────────── */

export const DEVICE_PROVIDER_STATUSES = Object.freeze(['READY', 'BETA', 'DOCS_PENDING']);
export const DEVICE_PROVIDER_STATUS_LABELS = Object.freeze({
  READY: 'Hazır',
  BETA: 'Yazıldı — saha denemesi bekliyor',
  DOCS_PENDING: 'Doküman bekliyor',
});

const BEHAVIOR_FIELD = Object.freeze({
  key: 'behavior',
  label: 'Test davranışı',
  type: 'select',
  default: 'ACCEPT',
  options: [
    { value: 'ACCEPT', label: 'Kabul eder' },
    { value: 'REJECT', label: 'Reddeder (kalıcı hata → elle yapılacak görevi)' },
    { value: 'UNAVAILABLE', label: 'Ulaşılamaz (geçici hata, yeniden denenir)' },
  ],
});
const LINE_CLASS_OPTIONS = [
  { value: '0', label: '0 — yalnız iç arama' },
  { value: '1', label: '1 — şehir içi' },
  { value: '2', label: '2 — yurt içi' },
  { value: '3', label: '3 — sınırsız' },
];
const LISTEN_FIELDS = (port) => [
  { key: 'listenPort', label: 'Köprünün dinleyeceği port', type: 'number', required: true, default: port, min: 1, max: 65535, hint: 'Karşı sistemin FIAS arayüzü bu porta (köprünün bilgisayarının IP\'si) bağlanacak şekilde ayarlanır.' },
  { key: 'bindAddress', label: 'Dinleme adresi', type: 'text', default: '0.0.0.0', hint: 'Boş ya da 0.0.0.0: bilgisayarın bütün ağ kartları.' },
];

/**
 * Sağlayıcılar. `adapter`: köprü paketindeki adaptör anahtarı (null = doküman bekliyor). `runsIn`: CLOUD (arka uç çalıştırır,
 * köprü gerekmez) / BRIDGE. `fields`: bağlantı formu (`secret` alanlar şifreli saklanır, ekrana dönmez). `schedulesWakeup`:
 * uyandırmayı cihaz zamanlar (hemen gönderilir); değilse FlexHotel uyandırma saatinde gönderir.
 * @type {ReadonlyArray<{ code: string, category: string, label: string, vendor: string, status: string, adapter: string | null,
 *   runsIn: string[], capabilities: string[], fields: any[], note: string, source: string | null, schedulesWakeup?: boolean }>}
 */
export const DEVICE_PROVIDERS = Object.freeze([
  {
    code: 'TEST_LOCK',
    category: 'LOCK',
    label: 'Test kilit sistemi',
    vendor: 'FlexHotel',
    status: 'READY',
    adapter: 'TEST_LOCK',
    runsIn: ['CLOUD', 'BRIDGE'],
    capabilities: ['encodeKey', 'duplicateKey', 'revokeKey', 'moveKey', 'readKey'],
    fields: [BEHAVIOR_FIELD],
    note: 'Donanım olmadan bütün akışı dener: girişte kart kodlanır, çıkışta iptal olur. Hiçbir yere bağlanmaz.',
    source: null,
  },
  {
    code: 'SALTO',
    category: 'LOCK',
    label: 'Salto (PMS Industry Standard, TCP/IP)',
    vendor: 'Salto Systems',
    status: 'BETA',
    adapter: 'SALTO_PMS',
    runsIn: ['BRIDGE'],
    capabilities: ['encodeKey', 'duplicateKey', 'revokeKey'],
    fields: [
      { key: 'host', label: 'Salto sunucusu (IP)', type: 'text', required: true, placeholder: '192.168.1.120' },
      { key: 'port', label: 'Port', type: 'number', required: true, min: 1, max: 65535, hint: 'Salto\'da otel (PMS) arayüzü için açılan TCP portu.' },
      { key: 'defaultEncoder', label: 'Varsayılan kodlayıcı', type: 'text', required: true, placeholder: 'Online Encoder 1', hint: 'Salto\'daki kodlayıcı adı / numarası; girişte başka kodlayıcı seçilebilir.' },
      { key: 'operator', label: 'Operatör adı', type: 'text', default: 'FlexHotel' },
      { key: 'eject', label: 'Kart çıkarma', type: 'select', default: 'E', options: [{ value: 'E', label: 'Kodlayınca çıkar (E)' }, { value: 'R', label: 'Bekletme (R)' }] },
      { key: 'timeoutSeconds', label: 'Kart bekleme süresi (sn)', type: 'number', default: 45, min: 10, max: 120 },
      { key: 'skipLrc', label: 'LRC hesaplama (Salto ayarında kapalıysa işaretleyin)', type: 'boolean', default: false },
    ],
    note: 'Salto\'nun resmî arayüz dokümanı iş ortaklarına verilir; adaptör protokolün herkese açık MIT lisanslı istemcisine göre yazıldı. Yeni kart, kopya, çıkış. Oda taşımada eski oda iptal edilip yeni oda için kart istenir. Salto\'da FIAS lisansı varsa "FIAS kilit arayüzü" de seçilebilir.',
    source: 'https://github.com/bookingexperts/salto',
  },
  {
    code: 'FIAS_LOCK',
    category: 'LOCK',
    label: 'FIAS kilit arayüzü (Oracle / Fidelio uyumlu)',
    vendor: 'Kilit sistemi FIAS arayüzü olan her marka',
    status: 'BETA',
    adapter: 'FIAS_LOCK',
    runsIn: ['BRIDGE'],
    capabilities: ['encodeKey', 'duplicateKey', 'revokeKey', 'moveKey', 'readKey'],
    fields: [
      ...LISTEN_FIELDS(5010),
      { key: 'workstation', label: 'İş istasyonu (WS)', type: 'text', default: 'FLEXHOTEL' },
      { key: 'defaultEncoder', label: 'Varsayılan kodlayıcı (KC)', type: 'text', default: '1' },
      { key: 'answerTimeoutSeconds', label: 'Cevap bekleme (sn)', type: 'number', default: 60, min: 10, max: 180 },
    ],
    note: 'Oracle\'ın herkese açık FIAS 2.20.25 spesifikasyonundaki kart kayıtları (KR yeni / kopya, KD sil, KM taşı, KZ oku). Vingcard Visionline, Salto, dormakaba Ambiance, Onity gibi sistemlerin "Fidelio / Opera" arayüzü (lisansı varsa) bununla bağlanır. Köprü Oracle arayüzünün yerini alır: kilit sistemi köprüye bağlanır.',
    source: 'https://docs.oracle.com/cd/E94145_01/docs/HGBU-HPI-IFC8-FIAS-Specification2.25.pdf',
  },
  {
    code: 'VINGCARD_VISIONLINE',
    category: 'LOCK',
    label: 'ASSA ABLOY Vingcard Visionline (doğrudan)',
    vendor: 'ASSA ABLOY Global Solutions',
    status: 'DOCS_PENDING',
    adapter: null,
    runsIn: ['BRIDGE'],
    capabilities: [],
    fields: [],
    note: 'Visionline\'ın doğrudan arayüzü iş ortağı programıyla verilir; doküman bekleniyor. Visionline\'da FIAS (Opera) arayüz lisansı varsa bugün "FIAS kilit arayüzü"nü seçin.',
    source: null,
  },
  {
    code: 'DORMAKABA',
    category: 'LOCK',
    label: 'dormakaba Ambiance / Saflok (doğrudan)',
    vendor: 'dormakaba',
    status: 'DOCS_PENDING',
    adapter: null,
    runsIn: ['BRIDGE'],
    capabilities: [],
    fields: [],
    note: 'dormakaba\'nın PMS arayüz dokümanı üreticiden istenmeli. Sistemde FIAS arayüzü varsa bugün "FIAS kilit arayüzü"nü seçin.',
    source: null,
  },
  {
    code: 'ONITY',
    category: 'LOCK',
    label: 'Onity (doğrudan)',
    vendor: 'Onity',
    status: 'DOCS_PENDING',
    adapter: null,
    runsIn: ['BRIDGE'],
    capabilities: [],
    fields: [],
    note: 'Onity\'nin PMS arayüz dokümanı üreticiden istenmeli. Sistemde FIAS arayüzü varsa bugün "FIAS kilit arayüzü"nü seçin.',
    source: null,
  },
  {
    code: 'TEST_PBX',
    category: 'PBX',
    label: 'Test santrali',
    vendor: 'FlexHotel',
    status: 'READY',
    adapter: 'TEST_PBX',
    runsIn: ['CLOUD', 'BRIDGE'],
    capabilities: ['openLine', 'closeLine', 'moveLine', 'setDnd', 'wakeupCall'],
    fields: [BEHAVIOR_FIELD],
    note: 'Donanım olmadan dener: girişte hat açılır, çıkışta kapanır. Hiçbir yere bağlanmaz.',
    source: null,
  },
  {
    code: 'ASTERISK_AMI',
    category: 'PBX',
    label: 'Asterisk / FreePBX / Issabel (AMI)',
    vendor: 'Asterisk tabanlı santraller',
    status: 'BETA',
    adapter: 'ASTERISK_AMI',
    runsIn: ['BRIDGE'],
    capabilities: ['openLine', 'closeLine', 'moveLine', 'setDnd', 'wakeupCall'],
    fields: [
      { key: 'host', label: 'Santral (IP)', type: 'text', required: true, placeholder: '192.168.1.10' },
      { key: 'port', label: 'AMI portu', type: 'number', default: 5038, required: true, min: 1, max: 65535 },
      { key: 'username', label: 'AMI kullanıcı adı', type: 'text', required: true, hint: 'manager.conf\'ta tanımlı kullanıcı (FreePBX: Settings → Asterisk Manager Users).' },
      { key: 'secret', label: 'AMI şifresi', type: 'password', required: true, secret: true },
      { key: 'defaultLineClass', label: 'Hat sınıfı (girişte)', type: 'select', default: '3', options: LINE_CLASS_OPTIONS },
      { key: 'dbFamily', label: 'AstDB ailesi', type: 'text', default: 'HOTEL', hint: 'Arama planı HOTEL/<dahili>/state anahtarını okur (kılavuzdaki kod parçası).' },
      { key: 'dndFamily', label: 'Rahatsız etmeyin ailesi', type: 'text', default: 'DND', hint: 'FreePBX: DND.' },
      { key: 'wakeupContext', label: 'Uyandırma bağlamı', type: 'text', default: 'hotel-wakeup' },
      { key: 'wakeupChannel', label: 'Uyandırma kanalı kalıbı', type: 'text', default: 'Local/{ext}@from-internal' },
    ],
    note: 'Asterisk\'in herkese açık AMI belgesine göre (Login, DBPut / DBDel, Originate). Hat durumu Asterisk veritabanına yazılır; otelin arama planına kılavuzdaki kod parçası eklenir. Konuşma ücretleri (CDR) bu sürümde gelmez.',
    source: 'https://docs.asterisk.org/Configuration/Interfaces/Asterisk-Manager-Interface-AMI/',
  },
  {
    code: 'FIAS_PBX',
    category: 'PBX',
    label: 'FIAS santral arayüzü (Alcatel, Panasonic, Avaya, Yeastar, Grandstream…)',
    vendor: 'Fidelio / Opera arayüzü olan santraller',
    status: 'BETA',
    adapter: 'FIAS_PBX',
    runsIn: ['BRIDGE'],
    capabilities: ['openLine', 'closeLine', 'moveLine', 'setDnd', 'wakeupCall', 'callRecords'],
    schedulesWakeup: true,
    fields: [...LISTEN_FIELDS(5011), { key: 'defaultLineClass', label: 'Hat sınıfı (girişte)', type: 'select', default: '3', options: LINE_CLASS_OPTIONS }],
    note: 'Oracle FIAS 2.20.25: GI / GO / GC (giriş, çıkış, oda taşıma), RE (rahatsız etmeyin, hat sınıfı), WR (uyandırma), santralden PS (konuşma ücreti → PA). Santralin otel arayüzü "Fidelio / FIAS, TCP/IP" seçilip köprüye yönlendirilir.',
    source: 'https://docs.oracle.com/cd/E94145_01/docs/HGBU-HPI-IFC8-FIAS-Specification2.25.pdf',
  },
  {
    code: 'THREECX',
    category: 'PBX',
    label: '3CX Otel Modülü (Fidelio / FIAS uyumlu)',
    vendor: '3CX',
    status: 'BETA',
    adapter: 'FIAS_PBX',
    runsIn: ['BRIDGE'],
    capabilities: ['openLine', 'closeLine', 'moveLine', 'setDnd', 'wakeupCall', 'callRecords'],
    schedulesWakeup: true,
    fields: [...LISTEN_FIELDS(5011), { key: 'defaultLineClass', label: 'Hat sınıfı (girişte)', type: 'select', default: '3', options: LINE_CLASS_OPTIONS }],
    note: '3CX Otel Modülü PMS bağlantısında Fidelio uyumlu arayüzü destekler (3CX belgesi); FIAS santral adaptörüyle bağlanır. 3CX\'te PMS türü Fidelio, adres köprünün bilgisayarı seçilir.',
    source: 'https://www.3cx.com/docs/hotel-pbx/',
  },
  {
    code: 'KAREL',
    category: 'PBX',
    label: 'Karel (MS / DS serisi otel arayüzü)',
    vendor: 'Karel',
    status: 'DOCS_PENDING',
    adapter: null,
    runsIn: ['BRIDGE'],
    capabilities: [],
    fields: [],
    note: 'Karel\'in otel (PMS) arayüz dokümanı herkese açık değil; Karel\'den istenmeli. Santralde FIAS arayüzü varsa bugün "FIAS santral arayüzü"nü seçin.',
    source: null,
  },
  {
    code: 'TEST_PAYMENT',
    category: 'PAYMENT_TERMINAL',
    label: 'Test POS cihazı',
    vendor: 'FlexHotel',
    status: 'READY',
    adapter: 'TEST_PAYMENT',
    runsIn: ['CLOUD', 'BRIDGE'],
    capabilities: ['chargeCard'],
    fields: [BEHAVIOR_FIELD],
    note: 'Gerçek POS cihazı (banka / marka) kararı bekliyor: arayüzde yalnız "kartla ödeme" yeteneği ve bu test cihazı var. Karttan para çekilmez.',
    source: null,
  },
]);

export const DEVICE_PROVIDER_CODES = Object.freeze(DEVICE_PROVIDERS.map((provider) => provider.code));

/** @param {string} code */
export const deviceProvider = (code) => DEVICE_PROVIDERS.find((provider) => provider.code === code) ?? null;

/** Açık (canlı) cihaza seçilebilir mi? Doküman bekleyen sağlayıcının adaptörü yoktur. @param {string} code */
export const deviceProviderSelectable = (code) => {
  const provider = deviceProvider(code);
  return Boolean(provider && provider.status !== 'DOCS_PENDING' && provider.adapter);
};

/** Bu sağlayıcı bu yeteneği taşıyor mu? @param {string} code @param {string} capability */
export const deviceSupports = (code, capability) => capability === 'testConnection' || Boolean(deviceProvider(code)?.capabilities.includes(capability));

/* ─────────────── Durumlar, kuyruk ─────────────── */

export const DEVICE_STATUSES = Object.freeze(['UNKNOWN', 'ONLINE', 'OFFLINE', 'ERROR']);
export const DEVICE_STATUS_LABELS = Object.freeze({ UNKNOWN: 'Bilinmiyor', ONLINE: 'Çevrim içi', OFFLINE: 'Çevrim dışı', ERROR: 'Hata' });

export const DEVICE_BRIDGE_STATUSES = Object.freeze(['NEW', 'ONLINE', 'OFFLINE', 'REVOKED']);
export const DEVICE_BRIDGE_STATUS_LABELS = Object.freeze({ NEW: 'Henüz bağlanmadı', ONLINE: 'Çevrim içi', OFFLINE: 'Çevrim dışı', REVOKED: 'İptal edildi' });

export const DEVICE_COMMAND_STATUSES = Object.freeze(['PENDING', 'SENT', 'DONE', 'FAILED', 'CANCELLED', 'MANUAL']);
export const DEVICE_COMMAND_STATUS_LABELS = Object.freeze({
  PENDING: 'Sırada',
  SENT: 'Cihazda',
  DONE: 'Tamam',
  FAILED: 'Yapılamadı',
  CANCELLED: 'İptal (gerek kalmadı)',
  MANUAL: 'Elle yapıldı',
});
export const DEVICE_COMMAND_OPEN_STATUSES = Object.freeze(['PENDING', 'SENT', 'FAILED']);

/** Geçici hatada yeniden deneme aralıkları: 15 sn, 1 dk, 5 dk; sonra "yapılamadı" + görev + zil. */
export const DEVICE_RETRY_DELAYS_MS = Object.freeze([15_000, 60_000, 300_000]);
/** Köprüye gönderilip sonucu bu kadar sürede gelmeyen komut (köprü kapandı) yeniden sıraya. Kart bekleme ~1–2 dk sürebilir. */
export const DEVICE_SENT_STALE_MS = 5 * 60_000;
/** Bu kadar süredir haber vermeyen köprü çevrim dışı sayılır. */
export const DEVICE_BRIDGE_OFFLINE_AFTER_MS = 90_000;
/** Köprünün uzun bekleme süresi (sn). */
export const DEVICE_BRIDGE_MAX_WAIT_SECONDS = 25;
/** Uyandırma bu kadar gecikirse çalıştırılmaz (misafiri öğlen uyandırmayalım). */
export const DEVICE_WAKEUP_GRACE_MS = 15 * 60_000;

export const MAX_DOOR_KEYS = 6;
export const DEFAULT_DOOR_KEYS = 2;
export const MAX_DEVICE_ENCODERS = 10;
export const MAX_DEVICE_NOTE_LENGTH = 300;
/** Görevin modülü (manuel görev ekranı ve izni). */
export const DEVICE_MANUAL_TASK_MODULE = 'Donanım';

/**
 * Geçici hatadan sonraki deneme zamanı; hak bittiyse null.
 * @param {number} attempts bu denemeyle birlikte yapılan deneme sayısı (1'den başlar) @param {Date} now
 */
export function deviceRetryAt(attempts, now) {
  const delay = DEVICE_RETRY_DELAYS_MS[attempts - 1];
  return delay === undefined ? null : new Date(now.getTime() + delay);
}

/**
 * Oda numarasından santral dahili numarası: kalıptaki `{room}` oda numarasıyla değişir (ör. "2{room}" → 2204).
 * @param {string} pattern @param {string} roomNumber
 */
export const extensionFor = (pattern, roomNumber) => String(pattern || '{room}').replaceAll('{room}', String(roomNumber));

/* ─────────────── Konuşma ücreti (santral → folyo) ─────────────── */

/** Kâr payı üst sınırı (%): yazım hatasıyla 10 katı ücret yazılmasın. */
export const MAX_CALL_MARKUP_PERCENT = 300;
const SECONDS_PER_MINUTE = 60;
const PERCENT = 100;

/**
 * Santralin bildirdiği konuşma süresi saniye olarak: FIAS `DU` alanı SSDDss (HHMMSS); düz sayı saniye sayılır.
 * @param {unknown} value @returns {number}
 */
export function callDurationSeconds(value) {
  const text = String(value ?? '').trim();
  if (/^\d{6}$/.test(text)) return Number(text.slice(0, 2)) * 3600 + Number(text.slice(2, 4)) * 60 + Number(text.slice(4, 6));
  return /^\d+$/.test(text) ? Number(text) : 0;
}

/** "2.50" → 250 kuruş. @param {string} value */
const toMinor = (value) => {
  const [whole, fraction = ''] = String(value).split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
};
/** 1250 → "12.50". @param {number} minor */
const fromMinor = (minor) => `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;

/**
 * Konuşma kaydının misafire yansıyacak ücreti ("12.50") ya da ücret doğmuyorsa null. Santral tutar gönderdiyse (kuruş) o
 * esas alınır; göndermediyse başlayan her dakika tarifeyle sayılır. Kâr payı ikisine de eklenir, kuruş yukarı yuvarlanır.
 * @param {{ amountMinor?: unknown, duration?: unknown }} call
 * @param {{ callCharging: boolean, callRatePerMinute: string, callMarkupPercent: number }} tariff
 * @returns {string | null}
 */
export function callChargeOf(call, tariff) {
  if (!tariff.callCharging) return null;
  const markup = PERCENT + (tariff.callMarkupPercent ?? 0);
  const pbxMinor = /^\d+$/.test(String(call.amountMinor ?? '')) ? Number(call.amountMinor) : 0;
  if (pbxMinor > 0) return fromMinor(Math.ceil((pbxMinor * markup) / PERCENT));
  const seconds = callDurationSeconds(call.duration);
  const rateMinor = toMinor(tariff.callRatePerMinute ?? '0');
  if (seconds === 0 || rateMinor === 0) return null;
  const minutes = Math.ceil(seconds / SECONDS_PER_MINUTE);
  return fromMinor(Math.ceil((minutes * rateMinor * markup) / PERCENT));
}

/* ─────────────── Köprü anahtarı ─────────────── */

/** `fdb_<8 harf önek>_<43 karakter sır>`; veritabanında yalnız SHA-256 özeti tutulur, ekranda bir kez gösterilir. */
export const DEVICE_BRIDGE_TOKEN_PATTERN = /^fdb_([a-z0-9]{8})_([A-Za-z0-9_-]{43})$/;
/** @param {string} token @returns {{ prefix: string } | null} */
export function parseBridgeToken(token) {
  const match = DEVICE_BRIDGE_TOKEN_PATTERN.exec(String(token ?? ''));
  return match ? { prefix: match[1] } : null;
}

/* ─────────────── Bağlantı formu denetimi ─────────────── */

/**
 * Sağlayıcının bağlantı alanlarını denetler. Sır alanı boş gönderilirse kayıtlı olan kalır (`secretsKept`).
 * @param {string} providerCode
 * @param {Record<string, unknown>} config
 * @param {Record<string, unknown>} secrets yeni girilen sırlar
 * @param {string[]} [secretsKept] kayıtlı sırların anahtarları
 * @returns {Record<string, string>} alan → hata
 */
export function deviceConfigProblems(providerCode, config, secrets = {}, secretsKept = []) {
  const provider = deviceProvider(providerCode);
  /** @type {Record<string, string>} */
  const problems = {};
  if (!provider) return { provider: 'Sağlayıcı tanınmıyor' };
  for (const field of provider.fields) {
    const source = field.secret ? secrets : config;
    const value = source?.[field.key];
    const empty = value === null || value === undefined || value === '';
    const path = `${field.secret ? 'secrets' : 'config'}.${field.key}`;
    if (empty) {
      if (field.required && field.default === undefined && !(field.secret && secretsKept.includes(field.key))) problems[path] = `${field.label} gerekli`;
      continue;
    }
    if (field.type === 'number') {
      const number = Number(value);
      if (!Number.isInteger(number) || (field.min !== undefined && number < field.min) || (field.max !== undefined && number > field.max)) problems[path] = `${field.label} ${field.min ?? ''}–${field.max ?? ''} arası tam sayı olmalı`;
    } else if (field.type === 'select') {
      if (!field.options.some((option) => option.value === String(value))) problems[path] = `${field.label}: geçersiz seçim`;
    } else if (field.type === 'boolean') {
      if (typeof value !== 'boolean') problems[path] = `${field.label}: evet / hayır olmalı`;
    } else if (String(value).length > 200) problems[path] = `${field.label} en fazla 200 karakter`;
  }
  return problems;
}

/**
 * Sağlayıcı alanlarının varsayılanlarıyla doldurulmuş ayar (yalnız tanımlı alanlar; sırlar hariç).
 * @param {string} providerCode @param {Record<string, unknown>} config
 */
export function deviceConfigWithDefaults(providerCode, config = {}) {
  const provider = deviceProvider(providerCode);
  if (!provider) return {};
  return Object.fromEntries(
    provider.fields
      .filter((field) => !field.secret)
      .map((field) => {
        const value = config[field.key];
        const empty = value === null || value === undefined || value === '';
        if (empty) return [field.key, field.default ?? null];
        return [field.key, field.type === 'number' ? Number(value) : value];
      }),
  );
}

/* ─────────────── Şemalar ─────────────── */

const nameField = (label, max = 80) => z.string({ error: `${label} yazın` }).trim().min(2, `${label} en az 2 karakter`).max(max, `${label} en fazla ${max} karakter`);
const uuid = (message) => z.string().uuid({ message });

export const deviceBridgeCreateSchema = z.object({ name: nameField('Köprü adı') });
export const deviceBridgeUpdateSchema = z.object({ expectedUpdatedAt, name: nameField('Köprü adı') });
export const deviceBridgeParamsSchema = z.object({ bridgeId: uuid('Geçersiz köprü') });
export const deviceParamsSchema = z.object({ deviceId: uuid('Geçersiz cihaz') });
export const deviceCommandParamsSchema = z.object({ commandId: uuid('Geçersiz komut') });
export const deviceReservationParamsSchema = z.object({ reservationId: uuid('Geçersiz rezervasyon') });

const configValue = z.union([z.string().max(200), z.number(), z.boolean(), z.null()]);

export const deviceEncoderSchema = z.object({
  code: z.string().trim().min(1, 'Kodlayıcı kodu yazın').max(24, 'Kodlayıcı kodu en fazla 24 karakter'),
  label: z.string().trim().min(1, 'Kodlayıcı adı yazın').max(60, 'Kodlayıcı adı en fazla 60 karakter'),
});

/**
 * Cihaz kaydı. Sır alanları yalnız yazılır: `secrets` içinde gönderilmeyen / null olan kayıtlı kalır, `clearSecrets` siler.
 * Açık cihaz: sağlayıcı seçilebilir olmalı; köprüsüz çalışamayan sağlayıcıda köprü seçilmeli.
 */
export const deviceSaveSchema = z
  .object({
    expectedUpdatedAt: expectedUpdatedAt.nullable().default(null),
    name: nameField('Cihaz adı'),
    category: z.enum(DEVICE_CATEGORIES, { error: 'Cihaz türünü seçin' }),
    provider: z.enum(DEVICE_PROVIDER_CODES, { error: 'Sistemi seçin' }),
    bridgeId: uuid('Geçersiz köprü').nullish().transform((value) => value ?? null),
    isEnabled: z.boolean().default(false),
    config: z.record(z.string(), configValue).default({}),
    secrets: z.record(z.string(), z.string().max(200).nullable()).default({}),
    clearSecrets: z.boolean().default(false),
    /** Kilit: girişte varsayılan kart sayısı ve kodlayıcılar (resepsiyon 1, arka ofis…). */
    defaultKeyCount: z.coerce.number().int().min(0, 'En az 0').max(MAX_DOOR_KEYS, `En fazla ${MAX_DOOR_KEYS}`).default(DEFAULT_DOOR_KEYS),
    encoders: z.array(deviceEncoderSchema).max(MAX_DEVICE_ENCODERS, `En fazla ${MAX_DEVICE_ENCODERS} kodlayıcı`).default([]),
    /** Santral: oda → dahili numara kalıbı. */
    extensionPattern: z
      .string()
      .trim()
      .max(20, 'En fazla 20 karakter')
      .refine((value) => value === '' || (value.includes('{room}') && /^[0-9*#{}a-z]*$/.test(value)), { message: 'Kalıpta {room} olmalı; yalnız rakam (ör. 2{room})' })
      .transform((value) => value || '{room}')
      .default('{room}'),
    /** Girişte / çıkışta kendiliğinden komut (kapalıysa yalnız elle). */
    autoOnStay: z.boolean().default(true),
    /** Santral: konuşma ücreti içerideki misafirin folyosuna kendiliğinden işlensin. */
    callCharging: z.boolean().default(false),
    /** Santral tutar göndermezse dakika ücreti (başlayan dakika tam sayılır). */
    callRatePerMinute: z
      .union([z.string(), z.number()], { error: 'Dakika ücreti geçersiz' })
      .transform((value) => normalizeDecimalInput(value))
      .refine((value) => /^\d{1,6}(\.\d{1,2})?$/.test(value), { message: 'Dakika ücreti geçersiz (ör. 2,50)' })
      .transform((value) => Number(value).toFixed(2))
      .default('0.00'),
    /** Santral tutarına ya da tarifeye eklenen kâr payı (%). */
    callMarkupPercent: z.coerce.number().int('Tam sayı yazın').min(0, 'En az 0').max(MAX_CALL_MARKUP_PERCENT, `En fazla %${MAX_CALL_MARKUP_PERCENT}`).default(0),
  })
  .superRefine((value, ctx) => {
    const provider = deviceProvider(value.provider);
    if (!provider) return;
    if (provider.category !== value.category) ctx.addIssue({ code: 'custom', path: ['provider'], message: 'Bu sistem seçilen cihaz türüne ait değil' });
    if (value.isEnabled && !deviceProviderSelectable(value.provider)) {
      ctx.addIssue({ code: 'custom', path: ['provider'], message: `${provider.label}: doküman bekleniyor, canlıda kullanılamaz. Kapalı kaydedebilir ya da FIAS / Test seçebilirsiniz.` });
    }
    if (value.isEnabled && !provider.runsIn.includes('CLOUD') && !value.bridgeId) {
      ctx.addIssue({ code: 'custom', path: ['bridgeId'], message: 'Bu sistem otelin ağında; açmak için bir köprü seçin' });
    }
    if (value.isEnabled) {
      // Şema kayıtlı sırları bilmez: silinmedikçe var sayılır; arka uç kayıtlı sırlarla yeniden denetler.
      const kept = value.clearSecrets ? [] : provider.fields.filter((field) => field.secret).map((field) => field.key);
      const problems = deviceConfigProblems(value.provider, value.config, value.secrets, kept);
      for (const [path, message] of Object.entries(problems)) ctx.addIssue({ code: 'custom', path: path.split('.'), message });
    }
    const codes = value.encoders.map((encoder) => encoder.code);
    if (new Set(codes).size !== codes.length) ctx.addIssue({ code: 'custom', path: ['encoders'], message: 'Kodlayıcı kodları tekrar ediyor' });
  });

export const deviceCommandListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(DEVICE_COMMAND_STATUSES).optional(),
  /** "Açık" = sırada, cihazda ya da yapılamadı. */
  open: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
  deviceId: z.string().uuid().optional(),
  reservationId: z.string().uuid().optional(),
  action: z.enum(DEVICE_ACTIONS).optional(),
});

export const deviceManualSchema = z.object({
  note: z.string({ error: 'Not yazın' }).trim().min(3, 'Nasıl yapıldığını yazın (ör. kart elle kodlandı)').max(MAX_DEVICE_NOTE_LENGTH, `En fazla ${MAX_DEVICE_NOTE_LENGTH} karakter`),
});

/** İçerideki misafire kart: kopya (eskiler geçerli kalır) ya da yeniden kodla (eski kartlar geçersiz). */
export const deviceKeyActionSchema = z.object({
  action: z.enum(['DUPLICATE_KEY', 'ENCODE_KEY'], { error: 'Kopya ya da yeniden kodla seçin' }),
  keyCount: z.coerce.number().int().min(1, 'En az 1 kart').max(MAX_DOOR_KEYS, `En fazla ${MAX_DOOR_KEYS} kart`).default(1),
  encoderCode: z.string().trim().max(24).nullish().transform((value) => value || null),
});

/** İçerideki misafirin hattı: rahatsız etmeyin ya da uyandırma (otelin duvar saatiyle "YYYY-AA-GGTSS:dd"). */
export const devicePhoneActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('SET_DND'), enabled: z.boolean() }),
  z.object({ action: z.literal('WAKEUP_CALL'), at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Uyandırma zamanı YYYY-AA-GG SS:dd') }),
]);

/** Girişte kart: sayı (0 = kart verilmedi) ve kodlayıcı. Kilit tanımlı değilse yok sayılır. */
export const checkInDoorKeysSchema = z.object({
  count: z.coerce.number().int().min(0, 'En az 0').max(MAX_DOOR_KEYS, `En fazla ${MAX_DOOR_KEYS} kart`),
  encoderCode: z.string().trim().max(24).nullish().transform((value) => value || null),
});

/* ─────────────── Köprü protokolü ─────────────── */

export const DEVICE_EVENT_TYPES = Object.freeze(['CALL_RECORD', 'WAKEUP_RESULT', 'ROOM_STATUS']);
export const DEVICE_EVENT_TYPE_LABELS = Object.freeze({ CALL_RECORD: 'Konuşma kaydı', WAKEUP_RESULT: 'Uyandırma sonucu', ROOM_STATUS: 'Oda durumu (santralden)' });

export const deviceBridgePollSchema = z.object({
  version: z.string().max(40).default('?'),
  hostname: z.string().max(120).nullish(),
  configVersion: z.string().max(80).nullish(),
  wait: z.coerce.number().int().min(0).max(DEVICE_BRIDGE_MAX_WAIT_SECONDS).default(DEVICE_BRIDGE_MAX_WAIT_SECONDS),
  statuses: z.array(z.object({ deviceId: z.string().uuid(), status: z.enum(['ONLINE', 'OFFLINE', 'ERROR']), message: z.string().max(300).default('') })).max(100).default([]),
  events: z
    .array(
      z.object({
        deviceId: z.string().uuid(),
        type: z.enum(DEVICE_EVENT_TYPES),
        roomNumber: z.string().max(20).nullish(),
        occurredAt: z.string().max(40).nullish(),
      }).passthrough(),
    )
    .max(200)
    .default([]),
});

export const deviceCommandResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), message: z.string().max(500), data: z.record(z.string(), z.unknown()).nullish() }),
  z.object({ ok: z.literal(false), code: z.string().max(60), message: z.string().max(500), retryable: z.boolean() }),
]);

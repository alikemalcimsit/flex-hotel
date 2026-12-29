import {
  APPROVAL_EVENTS,
  CASH_EVENTS,
  BUDGET_EVENTS,
  AGENCY_EVENTS,
  AGENCY_BONUS_EVENTS,
  BANQUET_EVENTS,
  KITCHEN_EVENTS,
  POS_EVENTS,
  PURCHASE_EVENTS,
  RECIPE_EVENTS,
  STOCK_EVENTS,
  ASSET_EVENTS,
  REPORT_CHAT_EVENTS,
  ACCOUNTING_EVENTS,
  LEDGER_EVENTS,
  INVOICE_EVENTS,
  PAYROLL_EVENTS,
  HR_EVENTS,
  LOYALTY_EVENTS,
  KBS_EVENTS,
  DEVICE_EVENTS,
  PAYMENT_GATEWAY_EVENTS,
  REVIEW_EVENTS,
  DORM_EVENTS,
  MARINA_EVENTS,
  APARTMENT_EVENTS,
  TIMESHARE_EVENTS,
  CLINIC_EVENTS,
  GUEST_PORTAL_EVENTS,
  SURVEY_EVENTS,
  SPA_EVENTS,
  PROMOTION_EVENTS,
  CHANNEL_EVENTS as CHANNEL_MANAGER_EVENTS,
  EXTRAS_EVENTS,
  FORECAST_EVENTS,
  HOUSEKEEPING_EVENTS,
  LOST_ITEM_EVENTS,
  FOLIO_EVENTS,
  GUEST_CARD_EVENTS,
  LIVE_VIEW_EVENTS,
  PAYMENT_EVENTS,
  MANUAL_TASK_EVENTS,
  MESSAGING_CHANGED_EVENTS,
  NOTIFICATIONS_CHANGED_EVENTS,
  REQUESTS_CHANGED_EVENTS,
  RESERVATIONS_CHANGED_EVENTS,
  STAFF_ALERT_EVENTS,
} from '@hotelos/core';
import { SECURITY_EVENT_GROUPS, SECURITY_EVENT_NAMES } from '@hotelos/hotel-contracts';
import { onActivity } from './activity-stream.js';
import { eventBus } from './events.js';

/**
 * Canlı yayın köprüsü: event bus → socket.io.
 *
 * Oda planı (modül 5) açık duran bir ekran: resepsiyonist saatlerce ona bakar.
 * Sorguyu saniyede bir yenilemek (polling) hem sunucuyu hem veritabanını
 * boşuna yorar; bunun yerine bir şey **gerçekten değiştiğinde** ilgili otelin
 * odasına tek satır düşer, panel de yalnızca o zaman tazeler.
 *
 * ### Neden yükün kendisi gönderilmiyor
 *
 * Yayınlanan mesaj "şu otelde şu değişti" bilgisidir; ekranın gösterdiği veri
 * değil. Socket üzerinden tam DTO göndermek üç sorun getirirdi: (1) yetkisi
 * olmayan bir istemciye veri sızabilir — socket'te henüz kimlik doğrulama yok,
 * (2) her ekran farklı pencere/filtre görüyor, gönderilen parça çoğu istemciye
 * uymaz, (3) iki kaynak (HTTP + socket) arasında tutarsızlık doğar. İstemci
 * haberi alır, kendi sorgusunu tazeler — tek doğruluk kaynağı HTTP kalır.
 *
 * ### Kime gider
 *
 * Kanal haberi yalnızca o kanala abone panellere (`channelRoom`), zil haberi
 * yalnızca muhatabına (`userRoom` / `permissionRoom`) gider. 2500 panelli
 * otelde her değişikliği herkese göndermek hem ağı hem tarayıcıları yorardı.
 *
 * ### Bağlantı kesilirse
 *
 * Panel tarafında socket kopukken ekran "canlı değil" rozetine döner ve
 * periyodik tazelemeye geçer; yeniden bağlanınca bir kez tam tazeleme yapar.
 * Yani canlı yayın bir hızlandırıcıdır, doğruluğun şartı değil.
 */

/** Oda planı ve oda listesi kanalı. */
export const INVENTORY_CHANNEL = 'inventory.changed';

/** Gelen kutusu kanalı. */
export const MESSAGING_CHANNEL = 'messaging.changed';

/** Misafir istekleri kanalı. */
export const REQUESTS_CHANNEL = 'requests.changed';

/** Bildirim geçmişi kanalı. */
export const NOTIFICATIONS_CHANNEL = 'notifications.changed';

/**
 * Zil kanalı. Haber, uyarının kime gittiğini (`userId` / `permission`)
 * taşır; panel yalnızca kendini ilgilendirene tepki verir.
 */
export const STAFF_ALERTS_CHANNEL = 'staff.alerts';

/** Onay kuyruğu kanalı (üst bar sayacı ve onay listesi). */
export const APPROVALS_CHANNEL = 'approvals.changed';

/** Rezervasyon listesi, detayı ve bekleme listesi kanalı. */
export const RESERVATIONS_CHANNEL = 'reservations.changed';

/** Manuel görev listesi ve yan menü rozeti kanalı (modül 12). */
export const MANUAL_TASKS_CHANNEL = 'manual-tasks.changed';

/** Aktör paneli kanalı: bir yönetici aktörü açıp kapatınca diğer açık paneller tazelenir. */
export const ACTORS_CHANNEL = 'actors.changed';

/** Folyo ekranı, folyo listesi ve bakiyeler (modül 15); ödemeler de bakiyeyi değiştirir (17). */
export const FOLIOS_CHANNEL = 'folios.changed';

/** Kasa görünümü ve kur ekranı (modül 17). */
export const CASH_CHANNEL = 'cash.changed';

/** Minibar kayıtları, çamaşır panosu ve fiyat listeleri (modül 19). */
export const EXTRAS_CHANNEL = 'extras.changed';

/** Kat hizmeti görev listesi, kat haritası ve kontrol ekranı (modül 14). */
export const HOUSEKEEPING_CHANNEL = 'housekeeping.changed';

/** Kayıp eşya listesi ve eşya ekranı (modül 21). */
export const LOST_ITEMS_CHANNEL = 'lost-items.changed';

/** Bütçe ve sapma raporu (modül 27): sürüm, gider kalemi, gerçekleşen, AI yorumu. */
export const BUDGET_CHANNEL = 'budget.changed';

/** Acente ve kontrat (modül 29): kart, kontrat, fiyat, stop-sale. */
export const AGENCY_CHANNEL = 'agencies.changed';

/** Acente bonusu (modül 35): prim kuralı, hak ediş (hesap, onay, ödeme), kademe ve ilerleme özeti. */
export const AGENCY_BONUS_CHANNEL = 'agency-bonus.changed';

/** Banket / etkinlik (modül 37): salon, ekipman, müşteri, politika, etkinlik dosyası, belge, ödeme; salon takvimi. */
export const BANQUET_CHANNEL = 'banquet.changed';

/** Restoran POS (modül 39): masa planı, adisyon, sipariş turu, ödeme, vardiya, tanımlar. */
export const POS_CHANNEL = 'pos.changed';

/** Mutfak ekranı (modül 40 KDS): yeni tur, durum ilerlemesi, kapanan adisyon. */
export const KITCHEN_CHANNEL = 'kitchen.changed';

/** Reçete ve malzeme kartı (modül 43): reçete, malzeme, birim maliyet — banket F&B ekranlarının maliyeti de. */
export const RECIPES_CHANNEL = 'recipes.changed';

/** Satın alma (modül 43 / 45): talep, tedarikçi, teklif turu, sipariş, mal kabul; banket ihtiyacının "talep edildi" sütunu. */
export const PURCHASING_CHANNEL = 'purchasing.changed';

/** Stok (modül 45 / 44): depo bazında mevcut, hareketler, minimum seviye, depo tanımları. */
export const STOCK_CHANNEL = 'stock.changed';

/** Demirbaş ve amortisman (modül 46): liste, kart, sayım, amortisman tablosu, garanti, tanımlar. */
export const ASSETS_CHANNEL = 'assets.changed';

/** Rapor asistanı (modül 24): soru cevaplandı, kayıtlı rapor değişti. */
export const REPORT_CHAT_CHANNEL = 'report-chat.changed';

/** Ön muhasebe (modül 47): cariler ve ekstre, kasa / banka hareketleri, çek / senet, fişler, ayar ve eşleme. */
export const ACCOUNTING_CHANNEL = 'accounting.changed';
/** Genel muhasebe (modül 48): yevmiye, hesap planı, kurallar, mizan. */
export const LEDGER_CHANNEL = 'ledger.changed';

/** Fatura ve e-belge (modül 16 / 49): faturalanacaklar, faturalar, e-belge durumu. */
export const INVOICES_CHANNEL = 'invoices.changed';

/** Personel ve bordro (modül 51). */
export const PAYROLL_CHANNEL = 'payroll.changed';
/** İK (modül 52): izinler, vardiya, puantaj, belgeler. */
export const HR_CHANNEL = 'hr.changed';
/** Sadakat (modül 56): üyeler, puan hareketleri, seviye, ayar. */
export const LOYALTY_CHANNEL = 'loyalty.changed';
/** KBS (modül 58): kimlik bildirimleri, mutabakat, ayar. */
export const KBS_CHANNEL = 'kbs.changed';
/** Donanım (modül 62): cihazlar, köprüler, kart / hat komutları. */
export const DEVICE_CHANNEL = 'devices.changed';
/** Sanal POS (modül 50): ödeme linkleri ve işlemler. */
export const PAYMENT_GATEWAY_CHANNEL = 'payment-gateway.changed';
/** Misafir yorumları (modül 54). */
export const REVIEWS_CHANNEL = 'reviews.changed';
/** Öğrenci yurdu (modül 65): oda / yatak, öğrenci, dönem, kayıt, kapı, izin, yemek, ayar. */
export const DORMITORY_CHANNEL = 'dormitory.changed';
/** Marina (modül 67). */
export const MARINA_CHANNEL = 'marina.changed';
/** Apart / rezidans (modül 64). */
export const APARTMENT_CHANNEL = 'apartment.changed';
/** Devremülk (modül 66). */
export const TIMESHARE_CHANNEL = 'timeshare.changed';
/** Klinik (modül 68): yalnız alan ve kimlik (hasta adı / klinik bilgi yok). */
export const CLINIC_CHANNEL = 'clinic.changed';

/** Misafir portalı ve online check-in (modül 53). */
export const GUEST_PORTAL_CHANNEL = 'guest-portal.changed';

/** Anket ve memnuniyet (modül 55). */
export const SURVEY_CHANNEL = 'surveys.changed';

/** Spa ve spor salonu (modül 57): takvim, randevu, ders, ödeme, tanımlar. */
export const SPA_CHANNEL = 'spa.changed';

/** Promosyon ve kupon (modül 31): promosyon, kupon üretimi / kapatma. */
export const PROMOTION_CHANNEL = 'promotions.changed';

/** Kanal yönetimi (modül 33): kanal ayarı, eşleştirme, stop-sale, senkron logu, kanal rezervasyonları. */
export const CHANNEL_MANAGER_CHANNEL = 'channel-manager.changed';
/** Uzun işler (modül 69): ilerleme çubukları bununla tazelenir (`jobId`). */
export const JOBS_CHANNEL = 'jobs.changed';

/** Destek erişimi (modül 71): istek, onay, kapanış — panel şeridi ve Ayarlar › Güvenlik kartı. */
export const SUPPORT_ACCESS_CHANNEL = 'support-access.changed';
/** Güvenlik olayları ekranı (modül 71). */
export const SECURITY_CHANNEL = 'security.changed';
/** Kişisel veriler ekranı (modül 71). */
export const PRIVACY_CHANNEL = 'privacy.changed';

/**
 * Aktivite akışı kanalı (modül 10). Olaydan değil aktivite satırından beslenir
 * (bkz. `registerActivityBridge`); yalnızca akış ekranı açık paneller abone olur.
 */
export const ACTIVITY_CHANNEL = 'activity.changed';

/**
 * Kanal → o kanala haber düşüren event'ler. Ekran yalnızca ilgilendiği kanalı
 * dinler; gelen kutusu açık olmayan panel envanter haberleriyle uğraşmaz.
 */
const CHANNEL_EVENTS = Object.freeze({
  // Günlük durum bu kanalı dinler: tahminin eşikleri değişince açık ekranlar da yeniden işaretler.
  // Misafir işareti (VIP, sorunlu, sadık) oda planındaki barlarda görünür.
  [INVENTORY_CHANNEL]: [...LIVE_VIEW_EVENTS, ...FORECAST_EVENTS, ...GUEST_CARD_EVENTS],
  [MESSAGING_CHANNEL]: MESSAGING_CHANGED_EVENTS,
  [REQUESTS_CHANNEL]: REQUESTS_CHANGED_EVENTS,
  [NOTIFICATIONS_CHANNEL]: NOTIFICATIONS_CHANGED_EVENTS,
  [STAFF_ALERTS_CHANNEL]: STAFF_ALERT_EVENTS,
  [APPROVALS_CHANNEL]: APPROVAL_EVENTS,
  [RESERVATIONS_CHANNEL]: RESERVATIONS_CHANGED_EVENTS,
  [MANUAL_TASKS_CHANNEL]: MANUAL_TASK_EVENTS,
  [ACTORS_CHANNEL]: ['actor.setting.changed'],
  [FOLIOS_CHANNEL]: [...FOLIO_EVENTS, ...PAYMENT_EVENTS],
  [CASH_CHANNEL]: CASH_EVENTS,
  [EXTRAS_CHANNEL]: EXTRAS_EVENTS,
  [HOUSEKEEPING_CHANNEL]: HOUSEKEEPING_EVENTS,
  [LOST_ITEMS_CHANNEL]: LOST_ITEM_EVENTS,
  [BUDGET_CHANNEL]: BUDGET_EVENTS,
  [AGENCY_CHANNEL]: AGENCY_EVENTS,
  [AGENCY_BONUS_CHANNEL]: AGENCY_BONUS_EVENTS,
  [BANQUET_CHANNEL]: BANQUET_EVENTS,
  [POS_CHANNEL]: POS_EVENTS,
  [KITCHEN_CHANNEL]: KITCHEN_EVENTS,
  [RECIPES_CHANNEL]: RECIPE_EVENTS,
  [PURCHASING_CHANNEL]: PURCHASE_EVENTS,
  [STOCK_CHANNEL]: STOCK_EVENTS,
  [ASSETS_CHANNEL]: ASSET_EVENTS,
  [REPORT_CHAT_CHANNEL]: REPORT_CHAT_EVENTS,
  [ACCOUNTING_CHANNEL]: ACCOUNTING_EVENTS,
  [LEDGER_CHANNEL]: LEDGER_EVENTS,
  [INVOICES_CHANNEL]: INVOICE_EVENTS,
  [PAYROLL_CHANNEL]: PAYROLL_EVENTS,
  [HR_CHANNEL]: HR_EVENTS,
  [LOYALTY_CHANNEL]: LOYALTY_EVENTS,
  [KBS_CHANNEL]: KBS_EVENTS,
  [DEVICE_CHANNEL]: DEVICE_EVENTS,
  [PAYMENT_GATEWAY_CHANNEL]: PAYMENT_GATEWAY_EVENTS,
  [REVIEWS_CHANNEL]: REVIEW_EVENTS,
  [DORMITORY_CHANNEL]: DORM_EVENTS,
  [MARINA_CHANNEL]: MARINA_EVENTS,
  [APARTMENT_CHANNEL]: APARTMENT_EVENTS,
  [TIMESHARE_CHANNEL]: TIMESHARE_EVENTS,
  [CLINIC_CHANNEL]: CLINIC_EVENTS,
  [GUEST_PORTAL_CHANNEL]: GUEST_PORTAL_EVENTS,
  [SURVEY_CHANNEL]: SURVEY_EVENTS,
  [SPA_CHANNEL]: SPA_EVENTS,
  [PROMOTION_CHANNEL]: PROMOTION_EVENTS,
  [CHANNEL_MANAGER_CHANNEL]: CHANNEL_MANAGER_EVENTS,
  [JOBS_CHANNEL]: ['job.changed'],
  [SUPPORT_ACCESS_CHANNEL]: SECURITY_EVENT_GROUPS.SUPPORT,
  [SECURITY_CHANNEL]: SECURITY_EVENT_NAMES,
  [PRIVACY_CHANNEL]: ['privacy.request.changed', 'privacy.policy.updated', 'privacy.guest.erased'],
});

/** @param {string} hotelId */
export const hotelRoom = (hotelId) => `hotel:${hotelId}`;

/**
 * Kanal odası: yalnızca o ekranı açık tutan paneller katılır.
 *
 * @param {string} hotelId
 * @param {string} channel
 */
export const channelRoom = (hotelId, channel) => `hotel:${hotelId}:ch:${channel}`;

/**
 * @param {string} hotelId
 * @param {string} userId
 */
export const userRoom = (hotelId, userId) => `hotel:${hotelId}:user:${userId}`;

/**
 * @param {string} hotelId
 * @param {string} permission
 */
export const permissionRoom = (hotelId, permission) => `hotel:${hotelId}:perm:${permission}`;

/** Bir oturumun (modül 71) bütün sekmeleri: oturum kapatılınca hepsi birden kesilir. @param {string} sessionId */
export const sessionRoom = (sessionId) => `session:${sessionId}`;

/**
 * Kapatılan oturumların sekmelerinin bağlantısını keser. Panel, sunucunun kestiği bağlantıda oturumunu yenilemeyi dener;
 * reddedilince giriş ekranına döner.
 * @param {import('socket.io').Server} io @param {string[]} sessionIds @param {{ warn: Function }} logger
 */
export function dropSessionSockets(io, sessionIds, logger = console) {
  try {
    io.in(sessionIds.map(sessionRoom)).disconnectSockets(true);
  } catch (error) {
    logger.warn({ err: error }, 'Kapatılan oturumun soketi kesilemedi');
  }
}

/** İstemcinin abone olabileceği kanallar (zil kimlikten gelir, abonelikle değil). */
export const SUBSCRIBABLE_CHANNELS = Object.freeze([
  ...Object.keys(CHANNEL_EVENTS).filter((channel) => channel !== STAFF_ALERTS_CHANNEL),
  ACTIVITY_CHANNEL,
]);

/**
 * Yayılma süresi. Aynı haber 2500 panele aynı milisaniyede düşer; hepsi
 * birlikte tazelerse sunucu o an boğulur. Sunucu odadaki panel sayısına göre
 * "tazelemeni bu süreye rastgele yay" der: kalabalık odada daha geniş pencere.
 */
const SPREAD_PER_SOCKET_MS = 2;
const MAX_SPREAD_MS = 8_000;

/**
 * @param {any} io
 * @param {string} room
 */
export function spreadFor(io, room) {
  const size = io.sockets?.adapter?.rooms?.get(room)?.size ?? 0;
  return Math.min(MAX_SPREAD_MS, size * SPREAD_PER_SOCKET_MS);
}

/**
 * Haberin gideceği oda. Zil uyarısı otelin tamamına değil, yalnızca
 * muhatabına (kişi ya da izin) gider.
 *
 * @param {string} channel
 * @param {string} hotelId
 * @param {{ userId?: string | null, permission?: string | null }} payload
 */
function targetRoom(channel, hotelId, payload) {
  if (channel !== STAFF_ALERTS_CHANNEL) return channelRoom(hotelId, channel);
  if (payload.userId) return userRoom(hotelId, payload.userId);
  if (payload.permission) return permissionRoom(hotelId, payload.permission);
  return null;
}

/** @type {Array<() => void>} */
let unsubscribers = [];

/**
 * Köprüyü kurar. İdempotent: ikinci çağrıda önceki abonelik kapatılır, yoksa
 * her yeniden kurulumda aynı olay iki kez yayınlanır.
 *
 * @param {{ to: (room: string) => { emit: Function } }} io socket.io sunucusu
 * @param {{ warn?: Function }} [logger]
 * @returns {() => void} aboneliği kapatır
 */
export function registerRealtimeBridge(io, logger = console) {
  stopRealtimeBridge();

  unsubscribers = Object.entries(CHANNEL_EVENTS).map(([channel, events]) =>
    eventBus.subscribeMany(events, `socket-bridge:${channel}`, (payload, envelope) => {
      const hotelId = payload?.hotelId;
      if (!hotelId) {
        logger.warn?.({ event: envelope?.name }, 'hotelId taşımayan event yayınlanmadı');
        return;
      }
      const room = targetRoom(channel, hotelId, payload);
      if (!room) {
        logger.warn?.({ event: envelope?.name }, 'Muhatabı olmayan uyarı yayınlanmadı');
        return;
      }

      io.to(room).emit(channel, {
        event: envelope?.name ?? null,
        // Yalnızca kimlikler: içerik (misafir adı, mesaj metni) socket'e çıkmaz.
        roomId: payload.roomId ?? null,
        reservationId: payload.reservationId ?? null,
        conversationId: payload.conversationId ?? null,
        requestId: payload.requestId ?? null,
        notificationId: payload.notificationId ?? null,
        approvalId: payload.approvalId ?? null,
        folioId: payload.folioId ?? null,
        // Müşteri hesabı (paket B): hesap ekranı yalnız kendi folyosunun haberiyle tazelenir.
        houseAccountId: payload.houseAccountId ?? null,
        waitlistId: payload.waitlistId ?? null,
        taskId: payload.taskId ?? null,
        // Kayıp eşya (modül 21): eşya ekranı yalnızca kendi eşyasının haberiyle tazelenir.
        itemId: payload.itemId ?? null,
        // Uzun iş (modül 69): ilerleme çubuğu yalnız kendi işinin haberiyle tazelenir.
        jobId: payload.jobId ?? null,
        actorName: payload.actorName ?? null,
        // Zil: uyarı kimliği, türü ve kime gittiği (içerik yok).
        alertId: payload.alertId ?? null,
        kind: payload.kind ?? null,
        userId: payload.userId ?? null,
        permission: payload.permission ?? null,
        // Ekran "kim yaptı" bilgisini kendi yaptığı değişikliği ayırmak için
        // kullanabilir (kendi tıklamasında ikinci bir tazeleme gereksiz).
        actor: envelope?.actor ?? null,
        at: envelope?.occurredAt ?? new Date().toISOString(),
        spreadMs: spreadFor(io, room),
      });
    }),
  );

  return stopRealtimeBridge;
}

/** Aktivite haberlerinin toplanıp gönderildiği aralık. */
export const ACTIVITY_FLUSH_MS = 500;
/** Tek haberdeki en fazla satır kimliği; fazlasında panel listeyi baştan yükler. */
export const ACTIVITY_SIGNAL_MAX_IDS = 200;

/**
 * Aktivite satırı → akış kanalı.
 *
 * Yoğun otelde saniyede onlarca satır yazılır; her biri için ayrı socket
 * mesajı panelin tarayıcısını ve ağı yorar. Haberler otel başına
 * `ACTIVITY_FLUSH_MS` boyunca toplanır, tek mesajda gider: yeni satırların
 * **kimlikleri** ve seviye sayıları (içerik yok — socket kimliği henüz
 * doğrulanmıyor; panel satırları yetkili HTTP isteğiyle çeker). Kimlik
 * sınırı aşılırsa `overflow`: panel listeyi baştan yükler. Kimse akışı
 * izlemiyorsa (oda boş) toplama bile yapılmaz.
 *
 * @param {any} io
 * @param {{ flushMs?: number }} [options]
 * @returns {() => void} köprüyü söker
 */
export function registerActivityBridge(io, { flushMs = ACTIVITY_FLUSH_MS } = {}) {
  /** @type {Map<string, { ids: string[], count: number, warnings: number, errors: number }>} */
  const pending = new Map();
  let timer = null;

  const flush = () => {
    timer = null;
    for (const [hotelId, batch] of pending) {
      io.to(channelRoom(hotelId, ACTIVITY_CHANNEL)).emit(ACTIVITY_CHANNEL, {
        ids: batch.ids,
        count: batch.count,
        warnings: batch.warnings,
        errors: batch.errors,
        overflow: batch.count > batch.ids.length,
      });
    }
    pending.clear();
  };

  const stop = onActivity((signal) => {
    const room = channelRoom(signal.hotelId, ACTIVITY_CHANNEL);
    if (!io.sockets?.adapter?.rooms?.get(room)?.size) return;
    const batch = pending.get(signal.hotelId) ?? { ids: [], count: 0, warnings: 0, errors: 0 };
    batch.count += 1;
    if (batch.ids.length < ACTIVITY_SIGNAL_MAX_IDS) batch.ids.push(signal.id);
    if (signal.level === 'WARN') batch.warnings += 1;
    if (signal.level === 'ERROR') batch.errors += 1;
    pending.set(signal.hotelId, batch);
    if (!timer) {
      timer = setTimeout(flush, flushMs);
      timer.unref?.();
    }
  });

  return () => {
    stop();
    if (timer) clearTimeout(timer);
    timer = null;
    pending.clear();
  };
}

/** Testler ve kapanış için: köprüyü söker. */
export function stopRealtimeBridge() {
  for (const unsubscribe of unsubscribers) unsubscribe();
  unsubscribers = [];
}

/** Tek istekte abone olunabilecek en fazla kanal. */
const MAX_SUBSCRIBE_CHANNELS = 10;

/**
 * @param {unknown} channels
 * @returns {string[]}
 */
function validChannels(channels) {
  const list = Array.isArray(channels) ? channels.slice(0, MAX_SUBSCRIBE_CHANNELS) : [channels];
  return [...new Set(list.filter((channel) => SUBSCRIBABLE_CHANNELS.includes(channel)))];
}

/**
 * Bağlanan istemcinin bağlamı ve abonelikleri.
 *
 * - Kimlik ve otel el sıkışmadaki erişim token'ından (`auth.token`) çözülür (modül 63; eskiden istemcinin söylediği
 *   e-posta ve sunucunun tek oteliydi): kişi o otelin odasına, kendi kişi odasına ve o oteldeki rolünün izin
 *   odalarına katılır — zil yalnızca oraya düşer. Zincirde başka otele geçen panel yeniden bağlanır, yeni otelin
 *   odalarına katılır.
 * - Token'sız / geçersiz bağlantı hiçbir odaya katılmaz: başka bir otelin canlı haberi kimliksiz kimseye gitmez.
 *   Panel "canlı değil"i görüp periyodik tazelemeye düşer.
 * - Ekran açıldıkça `subscribe`, kapandıkça `unsubscribe`: kanal haberi
 *   yalnızca o ekranı açık tutan panele gider. Olay dinleyicileri bağlamı
 *   beklemeden kurulur; bağlantı anında gelen abonelik kaybolmaz.
 * - `ready` bağlamı ve otel odasının yayılma süresini taşır; yeniden
 *   bağlanan panel tam tazelemesini buna göre yayar.
 *
 * Rol / erişim değişikliği yeniden bağlanınca geçerli olur (erişimi değişen kişinin soketi sunucuda kesilir).
 *
 * @param {any} io
 * @param {{
 *   authenticate: (token: string) => Promise<{ hotelId: string, userId: string, permissions: readonly string[] } | null>,
 *   logger?: { error?: Function },
 * }} deps
 */
export function registerSocketHandlers(io, { authenticate, logger = console }) {
  /** @param {any} socket */
  async function joinContext(socket) {
    const token = socket.handshake?.auth?.token;
    const identity = typeof token === 'string' && token ? await authenticate(token) : null;
    if (!identity) {
      socket.emit('ready', { hotelId: null, userId: null, spreadMs: 0 });
      return null;
    }
    const { hotelId, userId, sessionId, permissions } = identity;
    const rooms = [hotelRoom(hotelId), userRoom(hotelId, userId), ...(sessionId ? [sessionRoom(sessionId)] : []), ...permissions.map((permission) => permissionRoom(hotelId, permission))];
    await socket.join(rooms);
    socket.emit('ready', { hotelId, userId, spreadMs: spreadFor(io, hotelRoom(hotelId)) });
    return { hotelId };
  }

  io.on('connection', (socket) => {
    const ready = joinContext(socket).catch((error) => {
      logger.error?.({ err: error }, 'Socket otel bağlamına katılamadı');
      // Katılamayan istemci sessizce "canlı" sanmasın: panel bunu görünce
      // periyodik tazelemeye düşer.
      socket.emit('ready', { hotelId: null, userId: null, spreadMs: 0 });
      return null;
    });

    socket.on('subscribe', async (channels, ack) => {
      const context = await ready;
      const list = context ? validChannels(channels) : [];
      if (list.length > 0) await socket.join(list.map((channel) => channelRoom(context.hotelId, channel)));
      if (typeof ack === 'function') ack({ ok: Boolean(context), channels: list });
    });

    socket.on('unsubscribe', async (channels) => {
      const context = await ready;
      if (!context) return;
      for (const channel of validChannels(channels)) await socket.leave(channelRoom(context.hotelId, channel));
    });
  });
}

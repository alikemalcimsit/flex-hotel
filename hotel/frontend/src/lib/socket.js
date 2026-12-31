import { io } from 'socket.io-client';
import { API_URL, REFRESH, ensureFreshAccessToken, refreshSession } from './api.js';
import { useAppLock } from '../store/appLock.js';
import { useAuthStore } from '../store/auth.js';

/**
 * Tek socket bağlantısı — canlı ekranlar (oda planı, gelen kutusu, istekler,
 * zil) bunu paylaşır.
 *
 * Yeniden bağlanma açık ve üstel geri çekilmeli: sunucu yeniden başlatıldığında
 * ya da ağ bir an koptuğunda panel kendiliğinden toparlanmalı, ama kapalı bir
 * sunucuya saniyede onlarca kez vurmamalı. Bekleme rastgele saptırılır:
 * sunucu açılırken 2500 panel aynı saniyede kapıya yığılmasın.
 */
/**
 * ⚠️ Adresin yalnızca kökü verilir, yolu değil.
 *
 * `io('https://hotel.flexai.tr/api')` çağrısında socket.io `/api` kısmını
 * **namespace** sayar ve sunucuda olmayan bir namespace'e bağlanmaya çalışır;
 * bağlantı sessizce kurulmaz (panel "canlı değil"de kalır, üretimde tam olarak
 * bu oldu). Taşıma yolu her iki ortamda da kökteki `/socket.io`: üretimde
 * nginx'in websocket yükseltmesi tanımlı olan konumu burasıdır.
 */
const apiOrigin = new URL(API_URL, globalThis.location?.origin ?? 'http://localhost').origin;

/**
 * Soketin kimi, hangi oteli ve hangi oturumu temsil ettiği: biri değişince (çıkış, başka kullanıcı, otel geçişi) yeniden
 * bağlanılır. İki adımlı giriş kurulana kadar token sınırlıdır ve kanal açmaz; kurulum bitince de yeniden bağlanılır.
 */
function sessionKey({ user, hotel, security }) {
  if (!user?.id) return null;
  return [user.id, hotel?.id, security?.sessionId, security?.twoFactor?.setupRequired ? 'setup' : 'panel'].join(':');
}

/** Destek oturumu (modül 71) canlı akışa bağlanamaz: sunucu yalnız kayda geçen istekleri açar, ekranlar aralıklı yenilenir. */
const isSupportSession = () => useAuthStore.getState().support !== null;

export const socket = io(apiOrigin, {
  autoConnect: !isSupportSession(),
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 10_000,
  randomizationFactor: 0.5,
  // Sunucu kişiyi ve oteli erişim token'ından tanır (modül 63; eskiden istemcinin
  // söylediği e-postaydı): odalar, zil ve kanallar yalnız o otelin. Her bağlantı
  // denemesinde taze token gider — süresi dolmak üzereyse önce yenilenir.
  auth: (callback) => {
    ensureFreshAccessToken().then(
      (token) => callback({ token }),
      () => callback({ token: null }),
    );
  },
});

/** Backend'in canlı değişiklik kanalları (bkz. backend `lib/realtime.js`). */
export const INVENTORY_CHANNEL = 'inventory.changed';
export const MESSAGING_CHANNEL = 'messaging.changed';
export const REQUESTS_CHANNEL = 'requests.changed';
export const RESERVATIONS_CHANNEL = 'reservations.changed';
export const NOTIFICATIONS_CHANNEL = 'notifications.changed';
export const STAFF_ALERTS_CHANNEL = 'staff.alerts';
export const APPROVALS_CHANNEL = 'approvals.changed';
/** Aktivite akışı (modül 10): yeni satırların kimlikleri, içerik değil. */
export const ACTIVITY_CHANNEL = 'activity.changed';
/** Manuel görevler ve rozeti (modül 12). */
export const MANUAL_TASKS_CHANNEL = 'manual-tasks.changed';
/** Aktör paneli (modül 12): biri aktörü açıp kapatınca. */
export const ACTORS_CHANNEL = 'actors.changed';
/** Folyo (modül 15): kalem işlendi, iptal / aktarma / kapanış; bakiyeler ve ödemeler (17). */
export const FOLIOS_CHANNEL = 'folios.changed';
/** Kasa ve kurlar (modül 17): ödeme işlendi / onaya gitti, kur girildi. */
export const CASH_CHANNEL = 'cash.changed';
/** Minibar ve çamaşırhane (modül 19): fiş girildi, sipariş durumu, fiyat listesi. */
export const EXTRAS_CHANNEL = 'extras.changed';
/** Kat hizmetleri (modül 14): görev açıldı / atandı / başladı / bitti, kontrol, sorun. */
export const HOUSEKEEPING_CHANNEL = 'housekeeping.changed';
/** Kayıp eşya (modül 21): kayıt, fotoğraf, eşleşme, teslim, saklama süresi. */
export const LOST_ITEMS_CHANNEL = 'lost-items.changed';
/** Bütçe (modül 27): sürüm, gider kalemi, gerçekleşen gider, AI yorumu. */
export const BUDGET_CHANNEL = 'budget.changed';
/** Acente ve kontrat (modül 29): kart, kontrat, fiyat, stop-sale. */
export const AGENCY_CHANNEL = 'agencies.changed';
/** Acente bonusu (modül 35): prim kuralı, hak ediş, kademe ve ilerleme özeti. */
export const AGENCY_BONUS_CHANNEL = 'agency-bonus.changed';
/** Promosyon ve kupon (modül 31): promosyon, kupon üretimi / kapatma. */
export const PROMOTION_CHANNEL = 'promotions.changed';
/** Banket / etkinlik (modül 37): salon takvimi, etkinlik dosyası, belge, ödeme ve tanımlar. */
export const BANQUET_CHANNEL = 'banquet.changed';
/** Restoran POS (modül 39): masa planı, adisyon, sipariş turu, ödeme, vardiya ve tanımlar. */
export const POS_CHANNEL = 'pos.changed';
/** Mutfak ekranı (modül 40 KDS): yeni tur, durum ilerlemesi, kapanan / iptal edilen adisyon. */
export const KITCHEN_CHANNEL = 'kitchen.changed';
/** Reçete ve malzeme kartı (modül 43): reçete, malzeme, birim maliyet. */
export const RECIPES_CHANNEL = 'recipes.changed';
/** Satın alma (modül 43 / 45): talep, tedarikçi, teklif turu, sipariş, mal kabul. */
export const PURCHASING_CHANNEL = 'purchasing.changed';
/** Stok (modül 45 / 44): depo bazında mevcut, hareketler, minimum seviye, depolar. */
export const STOCK_CHANNEL = 'stock.changed';
/** Demirbaş ve amortisman (modül 46): kart, Excel yüklemesi, sayım, yıl amortismanı, kategori / alan tanımları. */
export const ASSETS_CHANNEL = 'assets.changed';
/** Rapor asistanı (modül 24): soru cevaplandı, kayıtlı rapor değişti. */
export const REPORT_CHAT_CHANNEL = 'report-chat.changed';
/** Ön muhasebe (modül 47): cari, kasa / banka, çek / senet, fiş ekranları. */
export const ACCOUNTING_CHANNEL = 'accounting.changed';
/** Genel muhasebe (modül 48): yevmiye fişleri, hesap planı, kurallar, mizan. */
export const LEDGER_CHANNEL = 'ledger.changed';
/** Fatura ve e-belge (modül 16 / 49): faturalanacaklar, faturalar, e-belge durumu, fatura ayarı. */
export const INVOICES_CHANNEL = 'invoices.changed';
/** Kanal yönetimi (modül 33): kanal ayarı, eşleştirme, stop-sale, senkron logu, kanal rezervasyonları. */
export const CHANNEL_MANAGER_CHANNEL = 'channel-manager.changed';
/** Personel ve bordro (modül 51): personel kartı, puantaj, kalemler, bordro hesabı / onayı / ödemesi, ayarlar. */
export const PAYROLL_CHANNEL = 'payroll.changed';
/** İK (modül 52): izin talebi / kararı, vardiya çizelgesi, puantaj, özlük belgeleri, ayar. */
export const HR_CHANNEL = 'hr.changed';
/** Sadakat (modül 56): puan hareketi, seviye, üyelik, ayar. */
export const LOYALTY_CHANNEL = 'loyalty.changed';
/** KBS (modül 58): kimlik bildirimi kuyruğu, mutabakat, ayar. */
export const KBS_CHANNEL = 'kbs.changed';
/** Donanım (modül 62): cihazlar, köprüler, kart / santral komutları. */
export const DEVICE_CHANNEL = 'devices.changed';
/** Sanal POS (modül 50): ödeme linkleri, işlemler, ayar. */
export const PAYMENT_GATEWAY_CHANNEL = 'payment-gateway.changed';
/** Misafir yorumları (modül 54): yorum, AI etiketi, yükleme, anomali. */
export const REVIEWS_CHANNEL = 'reviews.changed';
/** Öğrenci yurdu (modül 65). */
export const DORMITORY_CHANNEL = 'dormitory.changed';
/** Marina (modül 67). */
export const MARINA_CHANNEL = 'marina.changed';
/** Apart / rezidans (modül 64). */
export const APARTMENT_CHANNEL = 'apartment.changed';
/** Devremülk (modül 66). */
export const TIMESHARE_CHANNEL = 'timeshare.changed';
/** Klinik (modül 68): randevu, hasta, onay, plan, seans, transfer, tanımlar (yalnız alan ve kimlik). */
export const CLINIC_CHANNEL = 'clinic.changed';
/** Misafir portalı ve online check-in (modül 53): gönderim, onay, düzeltme, giriş, bağlantı, ayar. */
export const GUEST_PORTAL_CHANNEL = 'guest-portal.changed';
/** Anket ve memnuniyet (modül 55): cevap, takip, AI etiketi / özeti, tasarım, ayar. */
export const SURVEY_CHANNEL = 'surveys.changed';
/** Spa ve spor salonu (modül 57): randevu, ders, ödeme, tanım. */
export const SPA_CHANNEL = 'spa.changed';
/** Uzun işler (modül 69): ilerleme çubukları (`jobId`). */
export const JOBS_CHANNEL = 'jobs.changed';
/** Süreli destek erişimi (modül 71): istek, onay, kapanış. */
export const SUPPORT_ACCESS_CHANNEL = 'support-access.changed';
/** Güvenlik olayları (modül 71): giriş, yetki, dosya indirme. */
export const SECURITY_CHANNEL = 'security.changed';
/** Kişisel veriler (modül 71): başvuru, saklama kuralı, silme. */
export const PRIVACY_CHANNEL = 'privacy.changed';

/**
 * Kanal aboneliği sayacı. Aynı kanalı birden fazla bileşen dinleyebilir
 * (yan menü rozeti + açık sayfa); sunucuya abonelik ilk dinleyicide gider,
 * son dinleyici ayrılınca bırakılır. Yeniden bağlanınca hepsi tekrar istenir.
 * Zil kanalı abonelik istemez: sunucu onu kimliğe göre yollar.
 *
 * @type {Map<string, number>}
 */
const retained = new Map();

/** @param {string} channel */
export function retainChannel(channel) {
  const count = retained.get(channel) ?? 0;
  retained.set(channel, count + 1);
  if (count === 0 && socket.connected) socket.emit('subscribe', [channel]);
}

/** @param {string} channel */
export function releaseChannel(channel) {
  const count = retained.get(channel) ?? 0;
  if (count > 1) {
    retained.set(channel, count - 1);
    return;
  }
  retained.delete(channel);
  if (count === 1 && socket.connected) socket.emit('unsubscribe', [channel]);
}

socket.on('connect', () => {
  if (retained.size > 0) socket.emit('subscribe', [...retained.keys()]);
});

/**
 * Sunucunun son bildirdiği yayılma süresi (otelde kaç panel bağlı). Yeniden
 * bağlanınca yapılan tam tazeleme bu süreye rastgele yayılır.
 */
let readySpreadMs = 0;
socket.on('ready', (payload) => {
  readySpreadMs = Number(payload?.spreadMs) || 0;
});

/** @returns {number} */
export const connectSpreadMs = () => readySpreadMs;

/** Sunucunun kestiği bağlantı yeniden kurulmadan önce beklenen süre (rastgele yayılır). */
const RECONNECT_DELAY_MS = 1000;

/**
 * Bağlantıyı sunucu kestiyse socket.io kendiliğinden bağlanmaz. İki sebebi var (modül 71): kişinin rolü değişti (yenileme
 * yeni izinleri getirir, menü hemen güncellenir) ya da oturum başka yerden kapatıldı (yenileme reddedilir, panel de çıkar).
 */
socket.on('disconnect', async (reason) => {
  if (reason !== 'io server disconnect' || !useAuthStore.getState().user) return;
  const result = await refreshSession();
  if (!useAuthStore.getState().user) return;
  if (result === REFRESH.ENDED) {
    useAuthStore.getState().logout({ expired: true });
    return;
  }
  // Kilitliyken taze token yoktur; kilit açılınca aşağıda bağlanır.
  if (result === REFRESH.LOCKED) return;
  setTimeout(() => socket.connect(), RECONNECT_DELAY_MS * (1 + Math.random()));
});

/** Uygulama kilidi açıldı (modül 73): kilitliyken kopan bağlantı yeniden kurulur. */
useAppLock.subscribe((state, previous) => {
  if (previous.isLocked && !state.isLocked && useAuthStore.getState().user && !isSupportSession() && !socket.connected) socket.disconnect().connect();
});

/** Oturum açan kişi ya da açık otel değişince odalar yeniden kurulsun (otel geçişinde eski otelin haberi gelmesin). */
let lastSession = sessionKey(useAuthStore.getState());
useAuthStore.subscribe((state) => {
  const key = sessionKey(state);
  if (key === lastSession) return;
  lastSession = key;
  if (socket.connected || socket.active) {
    socket.disconnect();
    socket.connect();
  }
});

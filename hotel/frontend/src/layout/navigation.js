import {
  MANUAL_TASK_FALLBACK_PERMISSION,
  MANUAL_TASK_MODULE_PERMISSIONS,
  PERMISSIONS,
  ROLE_LABELS,
  isCoreModule,
  navOwner,
} from '@hotelos/hotel-contracts';
import { getLicensedModules } from '../lib/licensedModules.js';

/** Manuel görev görebilen izinler: işin modülüne yetkili olan görevleri görür (modül 12). */
const MANUAL_TASK_PERMISSIONS = Object.freeze([
  ...new Set([...Object.values(MANUAL_TASK_MODULE_PERMISSIONS), MANUAL_TASK_FALLBACK_PERMISSION]),
]);

/**
 * Menü yapısı — tek kaynak.
 *
 * Yan menü, üst bardaki konum satırı ve bölüm sayfalarındaki sekmeler
 * (Odalar, Ayarlar) aynı listeden beslenir; bir alt sayfa eklenince üç yer
 * ayrı ayrı güncellenmez.
 *
 * `roles` dolu olan girdiler yalnızca o rollere, `permission` taşıyanlar
 * yalnızca o izne, `anyPermission` taşıyanlar bu izinlerden en az birine sahip
 * kullanıcılara gösterilir (alt sayfalar da kendi izniyle süzülür). İzinler giriş yapan kullanıcının oturumundan gelir (modül 2).
 * `badge` yan menüde sayı rozeti gösterilecek maddeyi işaretler. Bölümün `id`'si çeviri anahtarıdır (`nav.section.<id>`);
 * etiketler Türkçe kalır, İngilizcesi `src/i18n/en/nav.js`'te yola göre (modül 60).
 * Lisans (modül 72): menü yolunun sahibi modül `navOwner(to)` ile bulunur (`hotel/contracts/modules.js`); otelin lisansında yoksa madde
 * gizlenir, çekirdek modül her zaman görünür.
 * Not: bu görsel bir kısıt; gerçek yetki kontrolü sunucuda.
 */
export const NAV_SECTIONS = Object.freeze([
  {
    id: 'general',
    title: 'Genel',
    items: [
      { label: 'Panel', to: '/', icon: 'dashboard', end: true },
      // Aktörün yapamadığı işler: herkes kendi modülününkini görür.
      { label: 'Görevler', to: '/gorevler', icon: 'wrench', badge: 'tasks', anyPermission: MANUAL_TASK_PERMISSIONS },
      // Kılavuz: yeni başlayan için kullanım rehberi + "arka planda ne oluyor"; herkese açık.
      { label: 'Kılavuz', to: '/kilavuz', icon: 'bookOpen' },
    ],
  },
  {
    // Öğrenci yurdu (modül 65, dikey paket): yalnız türü "yurt" olan tesiste görünür (`verticals`).
    id: 'dormitory',
    title: 'Yurt',
    verticals: ['DORMITORY'],
    items: [
      { label: 'Öğrenciler', to: '/yurt/ogrenciler', icon: 'users', permission: PERMISSIONS.DORM_VIEW },
      {
        label: 'Kayıt ve taksit',
        to: '/yurt/kayit',
        icon: 'wallet',
        permission: PERMISSIONS.DORM_VIEW,
        children: [
          { label: 'Kayıtlar', to: '/yurt/kayit/liste', icon: 'clipboard' },
          { label: 'Taksitler', to: '/yurt/kayit/taksitler', icon: 'coins' },
          { label: 'Dönemler', to: '/yurt/kayit/donemler', icon: 'calendar' },
        ],
      },
      {
        label: 'Kapı ve yoklama',
        to: '/yurt/kapi',
        icon: 'key',
        anyPermission: [PERMISSIONS.DORM_VIEW, PERMISSIONS.DORM_ACCESS],
        children: [
          { label: 'Kart okut', to: '/yurt/kapi/okut', icon: 'creditCard', permission: PERMISSIONS.DORM_ACCESS },
          { label: 'Yoklama', to: '/yurt/kapi/yoklama', icon: 'checkCheck', permission: PERMISSIONS.DORM_VIEW },
          { label: 'Giriş-çıkış kaydı', to: '/yurt/kapi/kayitlar', icon: 'list', permission: PERMISSIONS.DORM_VIEW },
          { label: 'İzinler', to: '/yurt/kapi/izinler', icon: 'calendar', permission: PERMISSIONS.DORM_VIEW },
        ],
      },
      { label: 'Yemek listesi', to: '/yurt/yemek', icon: 'utensils', anyPermission: [PERMISSIONS.DORM_VIEW, PERMISSIONS.DORM_MEALS] },
      { label: 'Odalar ve yataklar', to: '/yurt/odalar', icon: 'bed', permission: PERMISSIONS.DORM_VIEW },
    ],
  },
  {
    // Apart / rezidans (modül 64, dikey paket): yalnız türü "apart" olan tesiste görünür (`verticals`).
    id: 'apartment',
    title: 'Apart',
    verticals: ['APARTMENT'],
    items: [
      { label: 'Daireler', to: '/apart/daireler', icon: 'building', permission: PERMISSIONS.APARTMENT_VIEW },
      { label: 'Kira sözleşmeleri', to: '/apart/sozlesmeler', icon: 'fileText', permission: PERMISSIONS.APARTMENT_VIEW },
      { label: 'Sayaçlar', to: '/apart/sayaclar', icon: 'zap', permission: PERMISSIONS.APARTMENT_VIEW },
      { label: 'Apart ayarı', to: '/apart/ayar', icon: 'settings', permission: PERMISSIONS.APARTMENT_MANAGE },
    ],
  },
  {
    // Klinik (modül 68, dikey paket): yalnız türü "klinik" olan tesiste görünür (`verticals`).
    id: 'clinic',
    title: 'Klinik',
    verticals: ['CLINIC'],
    items: [
      { label: 'Randevu takvimi', to: '/klinik/takvim', icon: 'calendar', permission: PERMISSIONS.CLINIC_VIEW },
      { label: 'Hastalar', to: '/klinik/hastalar', icon: 'users', permission: PERMISSIONS.CLINIC_VIEW },
      { label: 'Tedavi planları', to: '/klinik/tedavi-planlari', icon: 'clipboard', permission: PERMISSIONS.CLINIC_VIEW },
      { label: 'Hizmetler & hekimler', to: '/klinik/tanimlar', icon: 'list', permission: PERMISSIONS.CLINIC_VIEW },
      { label: 'Klinik ayarı', to: '/klinik/ayar', icon: 'settings', permission: PERMISSIONS.CLINIC_MANAGE },
    ],
  },
  {
    // Devremülk (modül 66, dikey paket): yalnız türü "devremülk" olan tesiste görünür (`verticals`).
    id: 'timeshare',
    title: 'Devremülk',
    verticals: ['TIMESHARE'],
    items: [
      { label: 'Malikler', to: '/devremulk/malikler', icon: 'users', permission: PERMISSIONS.TIMESHARE_VIEW },
      { label: 'Haklar takvimi', to: '/devremulk/takvim', icon: 'calendar', permission: PERMISSIONS.TIMESHARE_VIEW },
      { label: 'Takas talepleri', to: '/devremulk/takas', icon: 'rotateCcw', permission: PERMISSIONS.TIMESHARE_VIEW },
      { label: 'Puanlı konaklamalar', to: '/devremulk/puan', icon: 'star', permission: PERMISSIONS.TIMESHARE_VIEW },
      { label: 'Aidat', to: '/devremulk/aidat', icon: 'wallet', permission: PERMISSIONS.TIMESHARE_VIEW },
      { label: 'Devremülk ayarı', to: '/devremulk/ayar', icon: 'settings', permission: PERMISSIONS.TIMESHARE_VIEW },
    ],
  },
  {
    // Marina (modül 67, dikey paket): yalnız türü "marina" olan tesiste görünür (`verticals`).
    id: 'marina',
    title: 'Marina',
    verticals: ['MARINA'],
    items: [
      { label: 'İskele planı', to: '/marina/plan', icon: 'calendar', permission: PERMISSIONS.MARINA_VIEW },
      { label: 'Tekneler', to: '/marina/tekneler', icon: 'anchor', permission: PERMISSIONS.MARINA_VIEW },
      { label: 'Sözleşmeler', to: '/marina/sozlesmeler', icon: 'fileText', permission: PERMISSIONS.MARINA_VIEW },
      {
        label: 'Sayaç okuma',
        to: '/marina/sayac',
        icon: 'zap',
        permission: PERMISSIONS.MARINA_VIEW,
        children: [
          { label: 'Okuma turu', to: '/marina/sayac/tur', icon: 'checkCheck', permission: PERMISSIONS.MARINA_OPERATE },
          { label: 'Okumalar', to: '/marina/sayac/gecmis', icon: 'list', permission: PERMISSIONS.MARINA_VIEW },
        ],
      },
      { label: 'Kara hizmetleri', to: '/marina/hizmetler', icon: 'truck', permission: PERMISSIONS.MARINA_VIEW },
      {
        label: 'Tanımlar',
        to: '/marina/tanimlar',
        icon: 'sliders',
        permission: PERMISSIONS.MARINA_VIEW,
        children: [
          { label: 'İskeleler ve yerler', to: '/marina/tanimlar/iskeleler', icon: 'anchor' },
          { label: 'Tarifeler', to: '/marina/tanimlar/tarifeler', icon: 'coins' },
          { label: 'Hizmet listesi', to: '/marina/tanimlar/hizmet-listesi', icon: 'list' },
          { label: 'Ayarlar', to: '/marina/tanimlar/ayarlar', icon: 'settings' },
        ],
      },
    ],
  },
  {
    id: 'frontOffice',
    title: 'Ön büro',
    items: [
      {
        label: 'Giriş / çıkış',
        to: '/on-buro',
        icon: 'key',
        permission: PERMISSIONS.STAYS_VIEW,
        children: [
          { label: 'Gelecekler', to: '/on-buro/gelecekler', icon: 'arrowRight' },
          { label: 'Gidecekler', to: '/on-buro/gidecekler', icon: 'logout' },
          { label: 'Konaklayanlar', to: '/on-buro/konaklayanlar', icon: 'bed' },
          { label: 'Online check-in', to: '/on-buro/online-check-in', icon: 'globe', permission: PERMISSIONS.GUEST_PORTAL_VIEW },
        ],
      },
      {
        label: 'Rezervasyonlar',
        to: '/rezervasyonlar',
        icon: 'bookOpen',
        permission: PERMISSIONS.RESERVATIONS_VIEW,
        children: [
          { label: 'Liste', to: '/rezervasyonlar/liste', icon: 'list' },
          {
            label: 'Yeni rezervasyon',
            to: '/rezervasyonlar/yeni',
            icon: 'plus',
            permission: PERMISSIONS.RESERVATIONS_MANAGE,
          },
          { label: 'Bekleme listesi', to: '/rezervasyonlar/bekleme-listesi', icon: 'clock' },
          // Grup dosyaları (modül 30): rooming list, toplu oda atama / giriş / çıkış.
          { label: 'Gruplar', to: '/gruplar', icon: 'users' },
        ],
      },
      { label: 'Oda planı', to: '/oda-plani', icon: 'calendar' },
      {
        label: 'Odalar',
        to: '/odalar',
        icon: 'bed',
        children: [
          { label: 'Oda listesi', to: '/odalar/liste', icon: 'list' },
          { label: 'Müsaitlik', to: '/odalar/musaitlik', icon: 'calendar' },
          { label: 'Oda atama', to: '/odalar/atama', icon: 'key' },
        ],
      },
      // Misafir CRM (modül 22): kart, tercih, geçmiş, birleştirme.
      { label: 'Misafirler', to: '/misafirler', icon: 'users', permission: PERMISSIONS.GUESTS_VIEW },
      // Konaklamaların hesabı (modül 15): kat hizmetleri görmez.
      { label: 'Folyolar', to: '/folyolar', icon: 'fileText', permission: PERMISSIONS.FOLIO_VIEW },
      // Otelde kalmayanın hesabı ve grup ana hesapları (paket B).
      { label: 'Müşteri hesapları', to: '/musteri-hesaplari', icon: 'clipboard', permission: PERMISSIONS.FOLIO_VIEW },
      // Tahsilat ve döviz kuru (modül 17): kasayı gören ya da kuru giren.
      {
        label: 'Kasa',
        to: '/kasa',
        icon: 'wallet',
        anyPermission: [PERMISSIONS.CASH_VIEW, PERMISSIONS.EXCHANGE_RATES_MANAGE],
        children: [
          { label: 'Günlük kasa', to: '/kasa/gun', icon: 'banknote', permission: PERMISSIONS.CASH_VIEW },
          { label: 'Döviz kurları', to: '/kasa/kurlar', icon: 'coins' },
        ],
      },
      // Sanal POS (modül 50): kartla ödeme linkleri, karta iade, sağlayıcı ayarları.
      { label: 'Sanal POS', to: '/sanal-pos', icon: 'creditCard', permission: PERMISSIONS.PAYMENT_GATEWAY_VIEW },
      // KBS kimlik bildirimi (modül 58): Emniyet / Jandarma bildirim kuyruğu, mutabakat, ayarlar.
      { label: 'KBS', to: '/kbs', icon: 'send', permission: PERMISSIONS.KBS_VIEW },
      {
        label: 'Mesajlar',
        to: '/mesajlar',
        icon: 'message',
        badge: 'messages',
        permission: PERMISSIONS.MESSAGES_VIEW,
      },
      {
        label: 'İstekler',
        to: '/istekler',
        icon: 'clipboard',
        badge: 'requests',
        permission: PERMISSIONS.REQUESTS_VIEW,
      },
      // Gün kapanış / night audit (modül 18): gece görevlisi günü kapatır, günlük özet çıkar.
      {
        label: 'Gün kapanış',
        to: '/gun-kapanis',
        icon: 'alarm',
        permission: PERMISSIONS.NIGHT_AUDIT_VIEW,
        children: [
          { label: 'Kapanış', to: '/gun-kapanis', icon: 'checkCircle', end: true },
          { label: 'Geçmiş', to: '/gun-kapanis/gecmis', icon: 'list' },
        ],
      },
    ],
  },
  {
    id: 'operations',
    title: 'Kat ve teknik',
    items: [
      // Kat hizmetleri (modül 14): görev panosu, görevlinin telefonu, şef kontrolü, kat haritası.
      {
        label: 'Kat hizmetleri',
        to: '/kat-hizmetleri',
        icon: 'sparkles',
        permission: PERMISSIONS.HOUSEKEEPING_VIEW,
        children: [
          { label: 'Görev panosu', to: '/kat-hizmetleri/gorevler', icon: 'list' },
          { label: 'Görevlerim', to: '/kat-hizmetleri/gorevlerim', icon: 'user', permission: PERMISSIONS.HOUSEKEEPING_OPERATE },
          { label: 'Kontrol', to: '/kat-hizmetleri/kontrol', icon: 'checkCircle', permission: PERMISSIONS.HOUSEKEEPING_INSPECT },
          { label: 'Kat haritası', to: '/kat-hizmetleri/harita', icon: 'layers' },
        ],
      },
      // Minibar sayımı ve çamaşırhane (modül 19): kat hizmetleri ve resepsiyon.
      {
        label: 'Minibar & çamaşır',
        to: '/ek-hizmetler',
        icon: 'utensils',
        anyPermission: [PERMISSIONS.EXTRAS_VIEW, PERMISSIONS.MINIBAR_POST, PERMISSIONS.LAUNDRY_POST, PERMISSIONS.EXTRAS_MANAGE],
        children: [
          { label: 'Minibar girişi', to: '/ek-hizmetler/minibar', icon: 'plus', permission: PERMISSIONS.MINIBAR_POST },
          { label: 'Minibar kayıtları', to: '/ek-hizmetler/minibar-kayitlari', icon: 'list', permission: PERMISSIONS.EXTRAS_VIEW },
          { label: 'Çamaşırhane', to: '/ek-hizmetler/camasir', icon: 'layers', permission: PERMISSIONS.EXTRAS_VIEW },
          { label: 'Günlük rapor', to: '/ek-hizmetler/rapor', icon: 'fileText', permission: PERMISSIONS.EXTRAS_VIEW },
          { label: 'Fiyat listeleri', to: '/ek-hizmetler/fiyatlar', icon: 'sliders', permission: PERMISSIONS.EXTRAS_MANAGE },
        ],
      },
      // Oda servisi tepsileri (modül 41): kat görevlisi ve oda servisi toplar.
      {
        label: 'Toplanacak tepsiler',
        to: '/oda-servisi/tepsiler',
        icon: 'checkCheck',
        anyPermission: [PERMISSIONS.POS_OPERATE, PERMISSIONS.REQUESTS_MANAGE],
      },
      {
        label: 'Kayıp eşya',
        to: '/kayip-esya',
        icon: 'package',
        permission: PERMISSIONS.LOST_ITEMS_VIEW,
      },
      // Teknik servis / arıza-bakım (modül 20): arıza bileti, teknisyen, periyodik bakım.
      {
        label: 'Teknik servis',
        to: '/teknik-servis',
        icon: 'wrench',
        permission: PERMISSIONS.MAINTENANCE_VIEW,
        children: [
          { label: 'Arızalar', to: '/teknik-servis', icon: 'list', end: true },
          { label: 'Bana atananlar', to: '/teknik-servis/benim', icon: 'user' },
          { label: 'Planlama', to: '/teknik-servis/planlama', icon: 'calendar', permission: PERMISSIONS.MAINTENANCE_MANAGE },
        ],
      },
    ],
  },
  {
    id: 'sales',
    title: 'Satış ve pazarlama',
    items: [
      // Satış CRM (modül 36): fırsat panosu, arama günlüğü, teklifler.
      { label: 'Satış CRM', to: '/satis', icon: 'phone', permission: PERMISSIONS.SALES_VIEW },
      // Acente ve kontrat (modül 29): müdür düzenler, muhasebe görür.
      {
        label: 'Acenteler',
        to: '/acenteler',
        icon: 'building',
        permission: PERMISSIONS.AGENCIES_VIEW,
      },
      // Acente bonusu (modül 35): müdür kural / hak ediş hazırlar, muhasebe izler ve ödendi işaretler.
      {
        label: 'Acente primleri',
        to: '/acente-primleri',
        icon: 'coins',
        permission: PERMISSIONS.AGENCY_BONUS_VIEW,
      },
      // Kanal yönetimi (modül 33): OTA (Channex) ve iCal takvimleri; müdürün.
      {
        label: 'Kanallar',
        to: '/kanallar',
        icon: 'globe',
        permission: PERMISSIONS.CHANNEL_MANAGER_VIEW,
      },
      // Promosyon ve kupon (modül 31): müdür düzenler, muhasebe kullanım raporunu görür.
      {
        label: 'Promosyonlar',
        to: '/promosyonlar',
        icon: 'percent',
        permission: PERMISSIONS.PROMOTIONS_VIEW,
      },
      // Sadakat programı (modül 56): üyeler, puan, seviye, ayarlar.
      { label: 'Sadakat', to: '/sadakat', icon: 'star', permission: PERMISSIONS.LOYALTY_VIEW },
      // Anket ve memnuniyet (modül 55): NPS, cevaplar, düşük puan takibi.
      {
        label: 'Anketler',
        to: '/anketler',
        icon: 'star',
        permission: PERMISSIONS.SURVEYS_VIEW,
      },
      // Misafir yorumları (modül 54): platform yorumları, AI duygu / konu etiketi, cevap, trend.
      {
        label: 'Yorumlar',
        to: '/yorumlar',
        icon: 'message',
        permission: PERMISSIONS.REVIEWS_VIEW,
      },
    ],
  },
  {
    id: 'foodBeverage',
    title: 'Yiyecek, içecek ve etkinlik',
    items: [
      // Restoran POS (modül 39): garson masa planı ve adisyon; şef garson düzeltme; muhasebe rapor; müdür tanımlar.
      {
        label: 'Restoran',
        to: '/pos',
        icon: 'utensils',
        anyPermission: [PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT, PERMISSIONS.POS_SETUP],
        children: [
          { label: 'Masa planı', to: '/pos/masalar', icon: 'utensils', permission: PERMISSIONS.POS_OPERATE },
          { label: 'Mutfak ekranı', to: '/pos/mutfak-ekrani', icon: 'bell', permission: PERMISSIONS.POS_OPERATE },
          { label: 'Oda servisi', to: '/pos/oda-servisi', icon: 'bed', anyPermission: [PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT] },
          { label: 'Paket servis', to: '/pos/paket', icon: 'truck', anyPermission: [PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT] },
          { label: 'Adisyonlar', to: '/pos/adisyonlar', icon: 'list', anyPermission: [PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT] },
          { label: 'Vardiyalar', to: '/pos/vardiyalar', icon: 'clock', anyPermission: [PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT] },
          { label: 'Satış raporu', to: '/pos/rapor', icon: 'chart', permission: PERMISSIONS.POS_REPORT },
          { label: 'Menü ve tanımlar', to: '/pos/tanimlar', icon: 'settings', permission: PERMISSIONS.POS_SETUP },
        ],
      },
      // Mutfak (modül 43): şef reçete ve malzeme maliyetini yönetir, muhasebe maliyeti izler.
      {
        label: 'Mutfak',
        to: '/mutfak',
        icon: 'bookOpen',
        permission: PERMISSIONS.RECIPES_VIEW,
        children: [
          { label: 'Reçeteler', to: '/mutfak', icon: 'bookOpen', end: true },
          { label: 'Malzeme kartları', to: '/mutfak/malzemeler', icon: 'package' },
        ],
      },
      // Banket / etkinlik (modül 37): satış dosya açar, ön büro / muhasebe ödeme alır, mutfak programı görür.
      {
        label: 'Etkinlikler',
        to: '/etkinlikler',
        icon: 'calendar',
        permission: PERMISSIONS.BANQUET_VIEW,
      },
      // Spa ve spor salonu (modül 57): terapist takvimi, randevular, grup dersleri.
      {
        label: 'Spa',
        to: '/spa',
        icon: 'sparkles',
        permission: PERMISSIONS.SPA_VIEW,
      },
    ],
  },
  {
    id: 'finance',
    title: 'Finans ve raporlar',
    items: [
      // Faturalar (modül 16 / 49): ön büro folyo faturasını keser, muhasebe e-belgeyi izler, müdür ayarlar.
      {
        label: 'Faturalar',
        to: '/faturalar',
        icon: 'fileText',
        permission: PERMISSIONS.INVOICES_VIEW,
        children: [
          { label: 'Faturalanacaklar', to: '/faturalar/faturalanacaklar', icon: 'inbox' },
          { label: 'Taslaklar', to: '/faturalar/taslaklar', icon: 'pencil' },
          { label: 'Kesilenler', to: '/faturalar/liste', icon: 'fileText' },
        ],
      },
      // Ön muhasebe (modül 47): cariler, kasa / banka, çek / senet, fişler.
      {
        label: 'Ön muhasebe',
        to: '/muhasebe',
        icon: 'wallet',
        permission: PERMISSIONS.ACCOUNTING_VIEW,
        children: [
          { label: 'Cariler', to: '/muhasebe/cariler', icon: 'users' },
          { label: 'Kasa / banka', to: '/muhasebe/kasa-banka', icon: 'wallet' },
          { label: 'Çek / senet', to: '/muhasebe/cek-senet', icon: 'fileText' },
          { label: 'Fişler', to: '/muhasebe/fisler', icon: 'clipboard' },
        ],
      },
      // Genel muhasebe (modül 48): mizan, yevmiye fişleri, hesap planı.
      {
        label: 'Genel muhasebe',
        to: '/genel-muhasebe',
        icon: 'bookOpen',
        permission: PERMISSIONS.LEDGER_VIEW,
        children: [
          { label: 'Mizan', to: '/genel-muhasebe/mizan', icon: 'chart' },
          { label: 'Yevmiye', to: '/genel-muhasebe/yevmiye', icon: 'clipboard' },
          { label: 'Hesap planı', to: '/genel-muhasebe/hesap-plani', icon: 'list' },
          { label: 'e-Defter', to: '/genel-muhasebe/e-defter', icon: 'fileText' },
          { label: 'Muhasebe aktarımı', to: '/genel-muhasebe/dis-aktarim', icon: 'download' },
        ],
      },
      // Bütçe ve sapma (modül 27): müdür ve muhasebe.
      {
        label: 'Bütçe',
        to: '/butce/plan',
        icon: 'wallet',
        permission: PERMISSIONS.BUDGET_VIEW,
      },
      // Raporlar: gelir raporları (modül 23), rapor asistanı (modül 24, AI), rapor tasarımcısı (modül 26) ve kayıtlı
      // raporlar (ikisi birlikte; AI'sız çalışır).
      {
        label: 'Raporlar',
        to: '/raporlar',
        icon: 'chart',
        anyPermission: [PERMISSIONS.REPORTS_VIEW, PERMISSIONS.REPORTS_ASK],
        children: [
          { label: 'Gelir raporları', to: '/raporlar/gelir', icon: 'chart', permission: PERMISSIONS.REPORTS_VIEW },
          { label: 'Rapor asistanı', to: '/raporlar/asistan', icon: 'sparkles', permission: PERMISSIONS.REPORTS_ASK },
          { label: 'Rapor tasarımcısı', to: '/raporlar/tasarim', icon: 'sliders', permission: PERMISSIONS.REPORTS_VIEW },
          { label: 'Kayıtlı raporlar', to: '/raporlar/kayitli', icon: 'fileText', permission: PERMISSIONS.REPORTS_VIEW },
        ],
      },
    ],
  },
  {
    id: 'purchasing',
    title: 'Satın alma ve stok',
    items: [
      // Satın alma (modül 43 / 45): talep → teklif karşılaştırma → sipariş → mal kabul.
      {
        label: 'Satın alma',
        to: '/satin-alma',
        icon: 'truck',
        permission: PERMISSIONS.PURCHASING_VIEW,
        children: [
          { label: 'Talepler', to: '/satin-alma/talepler', icon: 'clipboard' },
          { label: 'Teklif turları', to: '/satin-alma/teklif-turlari', icon: 'layers' },
          { label: 'Siparişler', to: '/satin-alma/siparisler', icon: 'truck' },
          { label: 'Mal kabul', to: '/satin-alma/mal-kabul', icon: 'package' },
          { label: 'Tedarikçiler', to: '/satin-alma/tedarikciler', icon: 'users' },
        ],
      },
      // Stok (modül 45 + 44): mevcut, hareketler (çıkış / fire / transfer / satış düşümü), sayım, maliyet raporu, depolar.
      {
        label: 'Stok',
        to: '/stok',
        icon: 'package',
        permission: PERMISSIONS.STOCK_VIEW,
        children: [
          { label: 'Mevcut', to: '/stok', icon: 'package', end: true },
          { label: 'Hareketler', to: '/stok/hareketler', icon: 'list' },
          { label: 'Sayım', to: '/stok/sayim', icon: 'clipboard' },
          { label: 'Maliyet raporu', to: '/stok/maliyet', icon: 'chart' },
          { label: 'Depolar', to: '/stok/depolar', icon: 'building' },
        ],
      },
      // Demirbaş (modül 46): sicil, QR etiket, sayım, VUK amortismanı, garanti; sayımı etiket okutan personel de yapar.
      {
        label: 'Demirbaş',
        to: '/demirbas',
        icon: 'layers',
        anyPermission: [PERMISSIONS.ASSETS_VIEW, PERMISSIONS.ASSETS_COUNT],
        children: [
          { label: 'Demirbaşlar', to: '/demirbas', icon: 'layers', end: true, permission: PERMISSIONS.ASSETS_VIEW },
          { label: 'Sayım', to: '/demirbas/sayim', icon: 'clipboard', permission: PERMISSIONS.ASSETS_COUNT },
          { label: 'Amortisman', to: '/demirbas/amortisman', icon: 'chart', permission: PERMISSIONS.ASSETS_VIEW },
          { label: 'Garanti', to: '/demirbas/garanti', icon: 'alarm', permission: PERMISSIONS.ASSETS_VIEW },
          { label: 'Tanımlar', to: '/demirbas/tanimlar', icon: 'settings', permission: PERMISSIONS.ASSETS_VIEW },
        ],
      },
    ],
  },
  {
    id: 'people',
    title: 'Personel',
    items: [
      // Personel (modül 51): kartlar; ücret ve bordro bilgisi yetkiye göre.
      {
        label: 'Personel',
        to: '/personel',
        icon: 'users',
        anyPermission: [PERMISSIONS.EMPLOYEES_VIEW, PERMISSIONS.PAYROLL_VIEW],
      },
      // Bordro (modül 51): bordrolar, puantaj ve kalemler, servis payı, ayarlar.
      {
        label: 'Bordro',
        to: '/bordro',
        icon: 'banknote',
        permission: PERMISSIONS.PAYROLL_VIEW,
        children: [
          { label: 'Bordrolar', to: '/bordro', icon: 'fileText', end: true },
          { label: 'Puantaj ve kalemler', to: '/bordro/puantaj', icon: 'calendar' },
          { label: 'Servis payı', to: '/bordro/servis-payi', icon: 'coins' },
          { label: 'Ayarlar', to: '/bordro/ayarlar', icon: 'settings' },
        ],
      },
      // İK (modül 52): izinler, vardiya çizelgesi, günlük puantaj, özlük belgeleri.
      {
        label: 'İK',
        to: '/ik',
        icon: 'calendar',
        permission: PERMISSIONS.HR_VIEW,
        children: [
          { label: 'İzinler', to: '/ik/izinler', icon: 'sun' },
          { label: 'Vardiya', to: '/ik/vardiya', icon: 'clock' },
          { label: 'Puantaj', to: '/ik/puantaj', icon: 'checkCheck' },
          { label: 'Belgeler', to: '/ik/belgeler', icon: 'fileText' },
        ],
      },
      // Kendi izinlerim (modül 52): her personel; İK yetkisi olmayan yalnız bunu görür.
      { label: 'İzinlerim', to: '/ik/benim', icon: 'sun', permission: PERMISSIONS.HR_SELF },
    ],
  },
  {
    id: 'admin',
    title: 'Yönetim',
    items: [
      {
        label: 'Onaylar',
        to: '/onaylar',
        icon: 'checkCheck',
        badge: 'approvals',
        permission: PERMISSIONS.APPROVALS_VIEW,
        children: [
          { label: 'Bekleyen', to: '/onaylar/bekleyen', icon: 'clock' },
          { label: 'Geçmiş', to: '/onaylar/gecmis', icon: 'list' },
        ],
      },
      {
        label: 'Fiyat önerileri',
        to: '/fiyat-onerileri',
        icon: 'chart',
        permission: PERMISSIONS.APPROVALS_VIEW,
      },
      {
        label: 'Bildirimler',
        to: '/bildirimler',
        icon: 'bell',
        permission: PERMISSIONS.NOTIFICATIONS_VIEW,
        children: [
          { label: 'Gönderim geçmişi', to: '/bildirimler/gecmis', icon: 'clock' },
          {
            label: 'Şablonlar',
            to: '/bildirimler/sablonlar',
            icon: 'fileText',
            permission: PERMISSIONS.NOTIFICATIONS_MANAGE,
          },
          {
            label: 'Kanallar',
            to: '/bildirimler/kanallar',
            icon: 'send',
            permission: PERMISSIONS.NOTIFICATIONS_MANAGE,
          },
        ],
      },
      {
        label: 'Aktivite',
        to: '/aktivite',
        icon: 'zap',
        permission: PERMISSIONS.ACTIVITY_VIEW,
        children: [
          { label: 'Canlı akış', to: '/aktivite/akis', icon: 'zap' },
          { label: 'Olaylar', to: '/aktivite/olaylar', icon: 'list' },
          { label: 'Denetim kaydı', to: '/aktivite/denetim', icon: 'fileText', permission: PERMISSIONS.AUDIT_VIEW },
        ],
      },
      // Excel'den toplu yükleme (modül 26): misafir listesi (misafir yönetimi), fiyat planı (ayar yönetimi).
      {
        label: "Excel'den yükle",
        to: '/ice-aktar',
        icon: 'upload',
        anyPermission: [PERMISSIONS.GUESTS_MANAGE, PERMISSIONS.SETTINGS_MANAGE],
      },
      // Eski sistemden geçiş (modül 69): misafir ve gelecek rezervasyonların aktarımı (prova + mutabakat).
      {
        label: 'Eski sistemden geçiş',
        to: '/goc',
        icon: 'database',
        permission: PERMISSIONS.SETTINGS_MANAGE,
      },
      // Zincir konsolu (modül 63): birden çok otel tek panelden.
      {
        label: 'Zincir',
        to: '/zincir',
        icon: 'building',
        permission: PERMISSIONS.CHAIN_VIEW,
        children: [
          { label: 'Pano', to: '/zincir/pano', icon: 'dashboard' },
          { label: 'Rapor', to: '/zincir/rapor', icon: 'chart' },
          { label: 'Oteller', to: '/zincir/oteller', icon: 'building' },
          { label: 'Kullanıcılar', to: '/zincir/kullanicilar', icon: 'users', permission: PERMISSIONS.CHAIN_USERS },
        ],
      },
      // Donanım (modül 62): kapı kilidi, santral, POS cihazı; otelin ağındaki köprüler; kart / hat komut kuyruğu.
      {
        label: 'Donanım',
        to: '/donanim',
        icon: 'key',
        permission: PERMISSIONS.DEVICES_VIEW,
        children: [
          { label: 'Cihazlar', to: '/donanim/cihazlar', icon: 'key' },
          { label: 'Köprüler', to: '/donanim/kopruler', icon: 'server' },
          { label: 'Komutlar', to: '/donanim/komutlar', icon: 'list' },
        ],
      },
      // Entegrasyon (modül 61): dış sistemlerin API anahtarları ve webhook abonelikleri.
      {
        label: 'Entegrasyon',
        to: '/entegrasyonlar',
        icon: 'link',
        permission: PERMISSIONS.INTEGRATIONS_VIEW,
        children: [
          { label: 'Uygulamalar', to: '/entegrasyonlar/uygulamalar', icon: 'server' },
          { label: 'Webhook teslimatları', to: '/entegrasyonlar/teslimatlar', icon: 'send' },
        ],
      },
      {
        label: 'Aktörler',
        to: '/aktorler',
        icon: 'server',
        permission: PERMISSIONS.ACTORS_VIEW,
      },
      // KVKK (modül 71): misafirin veri başvuruları, saklama süreleri, silme tutanakları.
      { label: 'Kişisel veriler (KVKK)', to: '/kvkk', icon: 'lock', permission: PERMISSIONS.PRIVACY_VIEW },
      {
        label: 'Ayarlar',
        to: '/ayarlar',
        icon: 'settings',
        roles: ['ADMIN'],
        children: [
          { label: 'Otel bilgileri', to: '/ayarlar/otel', icon: 'building' },
          { label: 'Oda tipleri', to: '/ayarlar/oda-tipleri', icon: 'layers' },
          { label: 'Vergiler', to: '/ayarlar/vergiler', icon: 'percent' },
          { label: 'Sezonlar', to: '/ayarlar/sezonlar', icon: 'sun' },
          { label: 'Fiyat planları', to: '/ayarlar/fiyat-planlari', icon: 'coins' },
          { label: 'Paketler', to: '/ayarlar/paketler', icon: 'package' },
          { label: 'Dinamik fiyat', to: '/ayarlar/dinamik-fiyat', icon: 'zap' },
          { label: 'Genel parametreler', to: '/ayarlar/genel', icon: 'sliders' },
          { label: 'Kullanıcılar', to: '/ayarlar/kullanicilar', icon: 'user', permission: PERMISSIONS.USERS_VIEW },
          { label: 'Roller & İzinler', to: '/ayarlar/roller', icon: 'lock', permission: PERMISSIONS.ROLES_MANAGE },
          // Güvenlik (modül 71): iki adımlı giriş zorunluluğu, kimler kurmadı, en kısa şifre.
          { label: 'Güvenlik', to: '/ayarlar/guvenlik', icon: 'key', permission: PERMISSIONS.USERS_VIEW },
          // Kim girdi, kimin yetkisi değişti, ne indirildi, destek ne yaptı (modül 71).
          { label: 'Güvenlik olayları', to: '/ayarlar/guvenlik-olaylari', icon: 'eye', permission: PERMISSIONS.AUDIT_VIEW },
          { label: 'AI asistanı', to: '/ayarlar/ai', icon: 'bot', permission: PERMISSIONS.SETTINGS_VIEW },
          { label: 'Mesaj kanalları', to: '/ayarlar/mesaj-kanallari', icon: 'message', permission: PERMISSIONS.SETTINGS_VIEW },
          // Paketim (modül 72): lisans özeti, salt okunur. Çekirdek (`settings`) modülüne ait: lisans ekranı hiç gizlenmez.
          { label: 'Paketim', to: '/ayarlar/paketim', icon: 'package', permission: PERMISSIONS.SETTINGS_VIEW },
        ],
      },
      // Ayarlar menüsünü görmeyen ama ayar görüntüleme izni olan roller (müdür, muhasebe) Paketim'e doğrudan buradan girer.
      {
        label: 'Paketim',
        to: '/ayarlar/paketim',
        icon: 'package',
        keyId: 'rol',
        roles: ['MANAGER', 'ACCOUNTING'],
        permission: PERMISSIONS.SETTINGS_VIEW,
      },
    ],
  },
]);

export { ROLE_LABELS };

/** Yalnız otel personelinin işi olan sayfalar: destek oturumunda sunucu da kapatır (`support-gate.js`). */
const STAFF_ONLY_PATHS = Object.freeze(['/gorevler']);

/**
 * Bu menü yolu otelin lisansında var mı? `modules` yoksa (`null` / `undefined`: oturum henüz bilmiyor) hepsi görünür;
 * sahibi katalogda bulunamayan yol da görünür (kapsama testi bunun olmamasını sağlar).
 * @param {string} path
 * @param {readonly string[] | null | undefined} modules otelin açık modül anahtarları
 */
export function isPathLicensed(path, modules) {
  if (!Array.isArray(modules)) return true;
  const owner = navOwner(path);
  return !owner || isCoreModule(owner) || modules.includes(owner);
}

/** Çağıran `modules` vermediyse oturumdaki lisans (`lib/licensedModules.js`, istek anında okunur). */
const currentModules = (modules) => (modules === undefined ? getLicensedModules() : modules);

/**
 * Bir menü girdisi bu rol + izinlerle ve lisansla görünür mü?
 * @param {string | undefined} role
 * @param {readonly string[]} granted Giriş yapan kullanıcının etkin izinleri
 * @param {readonly string[] | null | undefined} [modules] otelin açık modülleri
 */
function allowedFor(role, granted, modules) {
  const set = granted ?? [];
  return (entry) =>
    isPathLicensed(entry.to, modules) &&
    (!entry.roles || entry.roles.includes(role)) &&
    (!entry.permission || set.includes(entry.permission)) &&
    (!entry.anyPermission || entry.anyPermission.some((permission) => set.includes(permission)));
}

/**
 * Rol + izinlere ve tesisin türüne göre görünür bölümler; içi boşalan bölüm hiç çizilmez. `verticals` taşıyan bölüm
 * (dikey paket, modül 65) yalnız o türdeki tesiste görünür.
 * @param {string | undefined} role
 * @param {readonly string[]} [granted]
 * @param {string | null | undefined} [vertical] tesisin türü (`HOTEL`, `DORMITORY`); bilinmiyorsa otel sayılır
 * @param {readonly string[] | null | undefined} [modules] otelin açık modülleri (verilmezse oturumdaki)
 * @param {{ isSupport?: boolean }} [options] destek oturumu (modül 71): personelin iş listesi görünmez
 */
export function visibleSections(role, granted, vertical = 'HOTEL', modules = undefined, { isSupport = false } = {}) {
  const permitted = allowedFor(role, granted, currentModules(modules));
  const allowed = (entry) => permitted(entry) && !(isSupport && STAFF_ONLY_PATHS.includes(entry.to));
  return NAV_SECTIONS.filter((section) => !section.verticals || section.verticals.includes(vertical ?? 'HOTEL')).map((section) => ({
    ...section,
    items: section.items
      .filter(allowed)
      .map((item) => (item.children ? { ...item, children: item.children.filter(allowed) } : item)),
  })).filter((section) => section.items.length > 0);
}

/**
 * Bir bölümün alt sayfaları (sekmeler için). Rol verilirse yalnızca o rol +
 * izinlerin görebildikleri; rol verilmezse hepsi.
 * @param {string} to
 * @param {string} [role]
 * @param {readonly string[]} [granted]
 * @param {readonly string[] | null | undefined} [modules] otelin açık modülleri (verilmezse oturumdaki)
 */
export function childrenOf(to, role, granted, modules = undefined) {
  for (const section of NAV_SECTIONS) {
    const item = section.items.find((entry) => entry.to === to);
    if (!item) continue;
    const children = item.children ?? [];
    // Rol verilmeyen çağrı (ayarlar / odalar sekmeleri) izin süzmez ama lisans süzer: lisanssız modülün sekmesi çıkmaz.
    return role === undefined ? children.filter((child) => isPathLicensed(child.to, currentModules(modules))) : children.filter(allowedFor(role, granted, currentModules(modules)));
  }
  return [];
}

/** @param {string} pathname @param {string} to */
function isUnder(pathname, to) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

/**
 * Adrese karşılık gelen bölüm, menü maddesi ve varsa alt sayfa — konum satırı
 * için. Kök (`/`) yalnızca tam eşleşir, yoksa her adresin sahibi olurdu.
 *
 * @param {string} pathname
 * @returns {{ section: { id: string, title: string }, item: object, child: object | null } | null}
 */
export function findLocation(pathname) {
  // En özel (en uzun yollu) madde kazanır: "/ik/benim" hem "İK" (/ik) hem "İzinlerim" (/ik/benim) altında.
  let best = null;
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      const matches = item.end ? pathname === item.to : isUnder(pathname, item.to);
      if (!matches || (best && best.item.to.length >= item.to.length)) continue;
      const child = (item.children ?? []).find((entry) => isUnder(pathname, entry.to)) ?? null;
      best = { section, item, child };
    }
  }
  return best;
}

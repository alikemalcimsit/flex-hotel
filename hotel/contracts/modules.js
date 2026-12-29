/**
 * Modül kataloğu (modül 72) — hangi özelliğin hangi izin grubuna, uca, menüye, aktöre ve olaya ait olduğunun TEK kaynağı.
 *
 * Kod içinde ve sürümlüdür (olay kataloğu gibi): paket / lisans bu anahtarlara bakar, veritabanında modül listesi tutulmaz.
 * Bir otelin görebildiği modüller = çekirdek + paketin modülleri + ek modüller − çıkarılanlar (`effectiveModules`).
 * Lisansı olmayan modülün uçları 403 `MODULE_NOT_LICENSED` döner, menüsü gizlenir, aktörü ve olay dinleyicisi o otelde
 * çalışmaz (bkz. `hotel/backend/src/modules/licensing`). Bu dosya tarayıcıda da çalışır.
 *
 * ### Yeni modül eklerken
 *
 * Yeni bir izin grubu, uç öneki, aktör ya da menü yolu eklendiğinde ilgili modülün satırına eklenir; unutulursa kapsama
 * testleri (`modules.test.js`, backend `licensing/coverage.test.js`, frontend `navigation.test.js`) kırılır: her izin
 * grubu, her kayıtlı uç, her aktör ve her menü yolu TAM BİR modüle ait olmalıdır.
 *
 * ### Alanlar
 *
 * - `key`: kebab-case sabit anahtar (lisansta saklanır — değiştirmeyin).
 * - `number` / `includes`: GOREVLER.md modül numarası; birlikte satılan numaralar `includes`'te.
 * - `core`: her otelde her zaman açık (lisanstan çıkarılamaz).
 * - `dependsOn`: bu modül açıkken açık olması gereken modüller (lisans yazarken denetlenir).
 * - `permissionGroups`: `PERMISSION_GROUPS` anahtarları.
 * - `routePrefixes`: personel uçları (JWT'li) — kapıdan geçer. Yol öneki segment bazında eşleşir, en uzun önek kazanır
 *   (`/pricing/suggestions` → dynamic-pricing, `/pricing` → settings); `:param` her segmentle eşleşir.
 * - `publicPrefixes`: misafir / oturumsuz uçlar — kapı oteli bağlantıdan / otel kodundan çözer.
 * - `ungatedPrefixes`: modüle ait ama anahtar / gizli bilgiyle gelen dış uçlar (köprü, webhook, açık API); kapıdan geçmez,
 *   iş modülün aktörü / dinleyicisi / panel uçlarıyla kapanır.
 * - `navPaths`: menü yolu önekleri (`hotel/frontend/src/layout/navigation.js`).
 * - `actors`: aktör adları (`hotel/contracts/actors.js` / worker bildirgeleri).
 * - `subscribers`: süreç içi olay dinleyicisi adları; `önek:` biçimi o önekle başlayanların hepsi.
 * - `eventPrefixes`: olay adı önekleri (bilgi amaçlı).
 * - `vertical`: gerektirdiği tesis türü (`HOTEL_VERTICALS`); yoksa otelde de anlamlıdır.
 */

/**
 * @typedef {{
 *   key: string, number: number, includes: readonly number[], name: string, nameEn: string, description: string,
 *   core: boolean, dependsOn: readonly string[], permissionGroups: readonly string[], routePrefixes: readonly string[],
 *   publicPrefixes: readonly string[], ungatedPrefixes: readonly string[], navPaths: readonly string[],
 *   actors: readonly string[], subscribers: readonly string[], eventPrefixes: readonly string[], vertical: string | null,
 * }} ModuleDef
 */

/**
 * @param {Partial<ModuleDef> & { key: string, number: number, name: string, nameEn: string, description: string }} def
 * @returns {ModuleDef}
 */
function defineModule(def) {
  const freeze = (list) => Object.freeze([...(list ?? [])]);
  return Object.freeze({
    key: def.key,
    number: def.number,
    includes: freeze(def.includes),
    name: def.name,
    nameEn: def.nameEn,
    description: def.description,
    core: def.core ?? false,
    dependsOn: freeze(def.dependsOn),
    permissionGroups: freeze(def.permissionGroups),
    routePrefixes: freeze(def.routePrefixes),
    publicPrefixes: freeze(def.publicPrefixes),
    ungatedPrefixes: freeze(def.ungatedPrefixes),
    navPaths: freeze(def.navPaths),
    actors: freeze(def.actors),
    subscribers: freeze(def.subscribers),
    eventPrefixes: freeze(def.eventPrefixes),
    vertical: def.vertical ?? null,
  });
}

/**
 * Çekirdek (her zaman açık) modüller — gerekçe: bunlar olmadan tesis açılamaz ya da lisans ekranı bile çalışmaz.
 * ayarlar + fiyat planları, kullanıcı / rol, oda + oda planı, rezervasyon, ön büro, folyo + ödeme + kasa + döviz, gün sonu,
 * bildirim merkezi, onaylar, aktivite / denetim, aktör paneli + manuel görevler, günlük panel + tahmin, misafir kartı,
 * kılavuz. Her biri en az bir başkasının bağımlılığıdır; çıkarılırsa "paket" kavramı bozulur.
 */
const CORE = [
  defineModule({
    key: 'settings', number: 1, includes: [28, 60], name: 'Ayarlar ve fiyat planları', nameEn: 'Settings and rate plans',
    description: 'Otel bilgileri, oda tipleri, vergiler, sezonlar, fiyat planları, paketler, genel parametreler, dil / para birimi, veri aktarımı, kılavuz.',
    core: true, permissionGroups: ['settings'], routePrefixes: ['/settings', '/pricing', '/imports', '/setup', '/jobs', '/migration'],
    navPaths: ['/ayarlar', '/ice-aktar', '/kilavuz', '/kurulum', '/goc'], eventPrefixes: ['settings', 'pricing', 'rate', 'data', 'setup', 'job'],
    // Göçü canlıya alma onayının sonucu (modül 69).
    subscribers: ['migration:commit-decision'],
  }),
  defineModule({
    key: 'access', number: 2, name: 'Kullanıcı, rol ve yetki', nameEn: 'Users, roles and permissions',
    description: 'Personel hesapları, roller ve izin matrisi; iki adımlı giriş, oturumlar, güvenlik kuralı; kişisel veriler (KVKK).', core: true, permissionGroups: ['admin', 'privacy'],
    routePrefixes: ['/users', '/roles', '/security', '/privacy'], navPaths: ['/ayarlar/kullanicilar', '/ayarlar/roller', '/ayarlar/guvenlik', '/ayarlar/guvenlik-olaylari', '/kvkk'],
    // Dosya indirme onayının sonucu (modül 71).
    subscribers: ['security:export-approval'], eventPrefixes: ['security', 'privacy'],
  }),
  defineModule({
    key: 'rooms', number: 3, includes: [5], name: 'Odalar ve oda planı', nameEn: 'Rooms and room plan',
    description: 'Oda listesi, müsaitlik, oda atama, oda planı / takvim.', core: true, permissionGroups: ['rooms'],
    routePrefixes: ['/rooms', '/plan'], navPaths: ['/odalar', '/oda-plani'], actors: ['room-worker'],
    eventPrefixes: ['room', 'inventory'],
  }),
  defineModule({
    key: 'reservations', number: 4, includes: [30], name: 'Rezervasyon', nameEn: 'Reservations',
    description: 'Rezervasyon, bekleme listesi, gruplar.', core: true, permissionGroups: ['reservations'],
    routePrefixes: ['/reservations'], navPaths: ['/rezervasyonlar', '/gruplar'], actors: ['reservation-worker'],
    subscribers: ['reservations:'], eventPrefixes: ['reservation', 'waitlist'],
  }),
  defineModule({
    key: 'front-desk', number: 6, name: 'Ön büro (giriş / çıkış)', nameEn: 'Front desk (check-in / check-out)',
    description: 'Gelecekler, gidecekler, konaklayanlar; giriş ve çıkış işlemleri.', core: true, permissionGroups: ['stays'],
    routePrefixes: ['/front-desk'], navPaths: ['/on-buro'], eventPrefixes: ['guest'],
  }),
  defineModule({
    key: 'folios', number: 15, includes: [17], name: 'Folyo, ödeme ve kasa', nameEn: 'Folios, payments and cash',
    description: 'Konaklama hesabı, tahsilat, iade, günlük kasa, döviz kurları.', core: true,
    permissionGroups: ['folios', 'payments'], routePrefixes: ['/folios', '/house-accounts', '/payments', '/exchange-rates'],
    navPaths: ['/folyolar', '/musteri-hesaplari', '/kasa'], actors: ['billing-worker'], subscribers: ['folios:', 'payments:'],
    eventPrefixes: ['folio', 'payment', 'exchange_rate'],
  }),
  defineModule({
    key: 'night-audit', number: 18, name: 'Gün sonu kapanışı', nameEn: 'Night audit',
    description: 'Gün kapanışı ve geçmişi.', core: true, permissionGroups: ['night_audit'],
    routePrefixes: ['/night-audit'], navPaths: ['/gun-kapanis'], eventPrefixes: ['night'],
  }),
  defineModule({
    key: 'notifications', number: 9, name: 'Bildirim merkezi', nameEn: 'Notification center',
    description: 'Şablonlar, kanallar, gönderim geçmişi, personel zili.', core: true, permissionGroups: ['notifications'],
    routePrefixes: ['/notifications', '/staff-alerts', '/push'], navPaths: ['/bildirimler'], actors: ['notification-worker'],
    subscribers: ['notification-dispatcher', 'staff-alerts:', 'push:'], eventPrefixes: ['notification', 'staff'],
  }),
  defineModule({
    key: 'approvals', number: 11, name: 'Onay kuyruğu', nameEn: 'Approvals',
    description: 'Dört göz kuralı ve bekleyen onaylar.', core: true, permissionGroups: ['approvals'],
    routePrefixes: ['/approvals'], navPaths: ['/onaylar'], subscribers: ['approvals:'], eventPrefixes: ['approval'],
  }),
  defineModule({
    key: 'activity', number: 10, name: 'Aktivite akışı ve denetim kaydı', nameEn: 'Activity feed and audit log',
    description: 'Canlı akış, olaylar, denetim kaydı.', core: true, permissionGroups: ['monitoring'],
    routePrefixes: ['/activity', '/audit'], navPaths: ['/aktivite'],
  }),
  defineModule({
    key: 'actors', number: 12, name: 'Aktör paneli ve görevler', nameEn: 'Actor panel and tasks',
    description: 'Aktörleri açıp kapatma, aktörün yapamadığı işler (manuel görev).', core: true, permissionGroups: ['actors'],
    routePrefixes: ['/actors', '/manual-tasks'], navPaths: ['/aktorler', '/gorevler'], eventPrefixes: ['actor', 'manual_task'],
  }),
  defineModule({
    key: 'dashboard', number: 13, includes: [25], name: 'Günlük durum ve tahmin', nameEn: 'Daily status and forecast',
    description: 'Ana panel, haftalık görünüm, doluluk tahmini.', core: true, permissionGroups: ['dashboard'],
    routePrefixes: ['/dashboard', '/forecast'], navPaths: ['/'], eventPrefixes: ['forecast'],
  }),
  defineModule({
    key: 'guests', number: 22, name: 'Misafir kartı (CRM)', nameEn: 'Guest profiles (CRM)',
    description: 'Misafir kartı, arama, birleştirme.', core: true, permissionGroups: ['guests'],
    routePrefixes: ['/guests'], navPaths: ['/misafirler'],
  }),
];

/** Lisanslanabilir modüller. */
const OPTIONAL = [
  defineModule({
    key: 'messaging', number: 7, name: 'Misafir mesajları ve istekleri', nameEn: 'Guest messages and requests',
    description: 'Gelen kutusu, misafir istekleri ve takibi.', permissionGroups: ['guest'],
    routePrefixes: ['/messaging', '/guest-requests'], navPaths: ['/mesajlar', '/istekler'], eventPrefixes: ['conversation', 'guest.message', 'guest.request'],
  }),
  defineModule({
    key: 'conversational-booking', number: 8, name: 'WhatsApp / web chat ve AI asistan', nameEn: 'WhatsApp / web chat and AI assistant',
    description: 'WhatsApp ve web chat kanalları, yönlendirici ve concierge ajanları.', dependsOn: ['messaging'],
    routePrefixes: ['/ai', '/messaging-channels'], ungatedPrefixes: ['/webchat', '/webhooks/whatsapp'],
    navPaths: ['/ayarlar/ai', '/ayarlar/mesaj-kanallari'],
    actors: ['router-agent', 'concierge-agent', 'whatsapp-gateway', 'webchat-gateway'],
  }),
  defineModule({
    key: 'housekeeping', number: 14, name: 'Kat hizmetleri', nameEn: 'Housekeeping',
    description: 'Temizlik görevleri, kat haritası, kontrol.', permissionGroups: ['housekeeping'],
    routePrefixes: ['/housekeeping'], navPaths: ['/kat-hizmetleri'], actors: ['housekeeping-worker'], eventPrefixes: ['housekeeping'],
  }),
  defineModule({
    key: 'invoicing', number: 16, includes: [49], name: 'Fatura ve e-belge', nameEn: 'Invoicing and e-documents',
    description: 'Fatura kesme, e-Fatura / e-Arşiv gönderimi.', permissionGroups: ['invoices'],
    routePrefixes: ['/invoices'], navPaths: ['/faturalar'], subscribers: ['invoicing:'], eventPrefixes: ['invoice'],
  }),
  defineModule({
    key: 'extras', number: 19, name: 'Minibar ve çamaşırhane', nameEn: 'Minibar and laundry',
    description: 'Minibar girişi, çamaşırhane, ek hizmet fiyat listeleri.', permissionGroups: ['extras'],
    routePrefixes: ['/extras'], navPaths: ['/ek-hizmetler'], eventPrefixes: ['extras', 'minibar', 'laundry'],
  }),
  defineModule({
    key: 'maintenance', number: 20, name: 'Teknik servis', nameEn: 'Maintenance',
    description: 'Arıza kayıtları ve planlı bakım.', permissionGroups: ['maintenance'],
    routePrefixes: ['/maintenance'], navPaths: ['/teknik-servis'], subscribers: ['housekeeping:issue-to-maintenance'], eventPrefixes: ['maintenance'],
  }),
  defineModule({
    key: 'lost-items', number: 21, name: 'Kayıp eşya', nameEn: 'Lost and found',
    description: 'Kayıp eşya kaydı ve iadesi.', permissionGroups: ['lost_items'],
    routePrefixes: ['/lost-items'], navPaths: ['/kayip-esya'], eventPrefixes: ['lost_item', 'lost_items'],
  }),
  defineModule({
    key: 'reports', number: 23, includes: [24, 26], name: 'Raporlar', nameEn: 'Reports',
    description: 'Gelir raporları, rapor asistanı (doğal dil), rapor tasarımcısı.', permissionGroups: ['reports'],
    routePrefixes: ['/reports', '/report-chat', '/report-designer'], navPaths: ['/raporlar'], actors: ['report-agent'], eventPrefixes: ['report'],
  }),
  defineModule({
    key: 'budget', number: 27, name: 'Bütçe', nameEn: 'Budget',
    description: 'Yıllık bütçe, gerçekleşen, sapma yorumu.', permissionGroups: ['budget'],
    routePrefixes: ['/budgets'], navPaths: ['/butce'], actors: ['budget-agent'], eventPrefixes: ['budget'],
  }),
  defineModule({
    key: 'agencies', number: 29, name: 'Acente ve kontrat', nameEn: 'Agencies and contracts',
    description: 'Acente kartı, kontrat, allotment.', permissionGroups: ['agencies'],
    routePrefixes: ['/agencies'], navPaths: ['/acenteler'], eventPrefixes: ['agency'],
  }),
  defineModule({
    key: 'promotions', number: 31, name: 'Promosyon ve kupon', nameEn: 'Promotions and coupons',
    description: 'Promosyon kuralları ve kupon raporu.', permissionGroups: ['promotions'],
    routePrefixes: ['/promotions'], navPaths: ['/promosyonlar'], eventPrefixes: ['promotion'],
  }),
  defineModule({
    key: 'booking-engine', number: 32, name: 'Online rezervasyon motoru', nameEn: 'Online booking engine',
    description: 'Otel sitesine gömülen rezervasyon widget\'ı.', dependsOn: ['conversational-booking'],
    publicPrefixes: ['/public/booking'],
  }),
  defineModule({
    key: 'channel-manager', number: 33, name: 'Kanal yönetimi', nameEn: 'Channel manager',
    description: 'OTA / iCal kanalları, eşleme, stop-sale, senkron.', permissionGroups: ['channel_manager'],
    routePrefixes: ['/channel-manager'], ungatedPrefixes: ['/webhooks/channex', '/channel-ical'], navPaths: ['/kanallar'],
    actors: ['channel-sync-worker'], eventPrefixes: ['channel'],
  }),
  defineModule({
    key: 'dynamic-pricing', number: 34, name: 'Dinamik fiyat (yield)', nameEn: 'Dynamic pricing (yield)',
    description: 'Fiyat önerileri, yield kuralları, fiyat ajanı.',
    routePrefixes: ['/pricing/suggestions', '/pricing/history', '/pricing/yield-settings'],
    navPaths: ['/fiyat-onerileri', '/ayarlar/dinamik-fiyat'], actors: ['pricing-agent'], subscribers: ['pricing-suggestions'],
  }),
  defineModule({
    key: 'agency-bonus', number: 35, name: 'Acente primi', nameEn: 'Agency bonus',
    description: 'Prim kademeleri ve hak edişler.', dependsOn: ['agencies'], permissionGroups: ['agency_bonus'],
    routePrefixes: ['/agency-bonus'], navPaths: ['/acente-primleri'], subscribers: ['agency-bonus:'],
  }),
  defineModule({
    key: 'sales-crm', number: 36, name: 'Satış CRM', nameEn: 'Sales CRM',
    description: 'Potansiyel müşteriler, teklifler, takip.', permissionGroups: ['sales'],
    routePrefixes: ['/sales'], navPaths: ['/satis'], eventPrefixes: ['sales'],
  }),
  defineModule({
    key: 'banquet', number: 37, includes: [43], name: 'Banket ve etkinlik', nameEn: 'Banquet and events',
    description: 'Etkinlik, salon, menü, depozito ve banket F&B planı.', permissionGroups: ['banquet'],
    routePrefixes: ['/banquet'], navPaths: ['/etkinlikler'], subscribers: ['banquet:'], eventPrefixes: ['banquet'],
  }),
  defineModule({
    key: 'recipes', number: 38, name: 'Menü, reçete ve QR menü', nameEn: 'Menu, recipes and QR menu',
    description: 'Reçeteler, malzeme kartları, herkese açık QR menü.', permissionGroups: ['recipes'],
    routePrefixes: ['/recipes'], publicPrefixes: ['/public/menu'], navPaths: ['/mutfak'], eventPrefixes: ['recipe'],
  }),
  defineModule({
    key: 'pos', number: 39, includes: [40, 41, 42], name: 'Restoran POS, mutfak, oda servisi, paket sipariş',
    nameEn: 'Restaurant POS, kitchen, room service, online orders',
    description: 'Adisyon, masa planı, mutfak ekranı, oda servisi (QR dahil), paket / online sipariş.', permissionGroups: ['pos'],
    routePrefixes: ['/pos'], publicPrefixes: ['/public/room-service', '/public/online-order'],
    navPaths: ['/pos', '/oda-servisi'], actors: ['fnb-worker'], subscribers: ['pos:'], eventPrefixes: ['pos', 'fnb'],
  }),
  defineModule({
    key: 'stock', number: 44, name: 'Stok ve maliyet', nameEn: 'Stock and costing',
    description: 'Depolar, hareketler, sayım, maliyet raporu.', permissionGroups: ['stock'],
    routePrefixes: ['/stock'], navPaths: ['/stok'], actors: ['inventory-worker'], eventPrefixes: ['stock'],
  }),
  defineModule({
    key: 'purchasing', number: 45, name: 'Satın alma', nameEn: 'Purchasing',
    description: 'Talep, teklif turu, sipariş, mal kabul, tedarikçi.', dependsOn: ['stock'], permissionGroups: ['purchasing'],
    routePrefixes: ['/purchasing'], navPaths: ['/satin-alma'], subscribers: ['purchasing:'], eventPrefixes: ['purchase'],
  }),
  defineModule({
    key: 'assets', number: 46, name: 'Demirbaş ve amortisman', nameEn: 'Fixed assets and depreciation',
    description: 'Demirbaş kartı, sayım, amortisman, garanti.', permissionGroups: ['assets'],
    routePrefixes: ['/assets'], navPaths: ['/demirbas'], eventPrefixes: ['asset'],
  }),
  defineModule({
    key: 'accounting', number: 47, name: 'Ön muhasebe', nameEn: 'Accounts and treasury',
    description: 'Cariler, kasa / banka, çek / senet, fişler.', permissionGroups: ['accounting'],
    routePrefixes: ['/accounting'], navPaths: ['/muhasebe'], actors: ['accounting-worker'], subscribers: ['accounting:'], eventPrefixes: ['accounting'],
  }),
  defineModule({
    key: 'ledger', number: 48, name: 'Genel muhasebe ve e-Defter', nameEn: 'General ledger and e-Ledger',
    description: 'Hesap planı, yevmiye, mizan, e-Defter.', dependsOn: ['accounting'], permissionGroups: ['ledger'],
    routePrefixes: ['/ledger', '/edefter'], navPaths: ['/genel-muhasebe'], subscribers: ['ledger:'], eventPrefixes: ['ledger', 'edefter'],
  }),
  defineModule({
    key: 'accounting-export', number: 96, name: 'Dış muhasebe aktarımı', nameEn: 'Accounting software export',
    description: 'Yevmiye fişlerini Logo / Mikro / Netsis / Luca içe aktarma dosyası olarak verir.', dependsOn: ['ledger'],
    routePrefixes: ['/accounting-export'], navPaths: ['/genel-muhasebe/dis-aktarim'], eventPrefixes: ['accounting.export'],
  }),
  defineModule({
    key: 'payment-gateway', number: 50, name: 'Sanal POS', nameEn: 'Online payments (virtual POS)',
    description: 'Ödeme bağlantısı, online tahsilat, iade.', permissionGroups: ['payment_gateway'],
    routePrefixes: ['/payment-gateway'], publicPrefixes: ['/public/pay'], navPaths: ['/sanal-pos'],
    subscribers: ['payment-gateway:'], eventPrefixes: ['payment_gateway'],
  }),
  defineModule({
    key: 'personnel', number: 51, name: 'Personel ve bordro', nameEn: 'Personnel and payroll',
    description: 'Personel kartı, puantaj, bordro, servis payı.', permissionGroups: ['employees', 'payroll'],
    routePrefixes: ['/payroll'], navPaths: ['/personel', '/bordro'], subscribers: ['payroll:'], eventPrefixes: ['employee', 'payroll'],
  }),
  defineModule({
    key: 'hr', number: 52, name: 'İnsan kaynakları', nameEn: 'Human resources',
    description: 'İzin, vardiya, puantaj, özlük belgeleri.', dependsOn: ['personnel'], permissionGroups: ['hr'],
    routePrefixes: ['/hr'], navPaths: ['/ik'], subscribers: ['hr:'], eventPrefixes: ['hr'],
  }),
  defineModule({
    key: 'guest-portal', number: 53, name: 'Misafir portalı ve online check-in', nameEn: 'Guest portal and online check-in',
    description: 'Temassız portal: online check-in, folyo, istek.', permissionGroups: ['guest_portal'],
    routePrefixes: ['/guest-portal'], publicPrefixes: ['/public/portal'], navPaths: ['/on-buro/online-check-in'],
    subscribers: ['guest-portal:'], eventPrefixes: ['guest_portal', 'online_checkin'],
  }),
  defineModule({
    key: 'surveys', number: 55, name: 'Anket ve memnuniyet', nameEn: 'Surveys and satisfaction',
    description: 'Anket tasarımı, yanıtlar, takip, geri bildirim ajanı.', permissionGroups: ['surveys'],
    routePrefixes: ['/surveys'], publicPrefixes: ['/public/survey'], navPaths: ['/anketler'], actors: ['insight-agent'], eventPrefixes: ['survey'],
  }),
  defineModule({
    key: 'reviews', number: 54, name: 'Misafir yorumları', nameEn: 'Guest reviews',
    description: 'Yorum sitesi yorumları, duygu analizi.', dependsOn: ['surveys'], permissionGroups: ['reviews'],
    routePrefixes: ['/reviews'], navPaths: ['/yorumlar'], eventPrefixes: ['review', 'reviews'],
  }),
  defineModule({
    key: 'loyalty', number: 56, name: 'Sadakat programı', nameEn: 'Loyalty program',
    description: 'Puan, seviye, ödül.', permissionGroups: ['loyalty'],
    routePrefixes: ['/loyalty'], navPaths: ['/sadakat'], actors: ['loyalty-worker'], eventPrefixes: ['loyalty'],
  }),
  defineModule({
    key: 'spa', number: 57, name: 'Spa ve spor salonu', nameEn: 'Spa and gym',
    description: 'Randevu, ders, terapist, spa kasası.', permissionGroups: ['spa'],
    routePrefixes: ['/spa'], publicPrefixes: ['/public/portal/:token/spa'], navPaths: ['/spa'], subscribers: ['spa:'], eventPrefixes: ['spa'],
  }),
  defineModule({
    key: 'kbs', number: 58, includes: [59], name: 'KBS kimlik bildirimi', nameEn: 'Police ID reporting (KBS)',
    description: 'Emniyet kimlik bildirimi ve kimlik okuma.', permissionGroups: ['kbs'],
    routePrefixes: ['/kbs'], navPaths: ['/kbs'], actors: ['kbs-worker'], eventPrefixes: ['kbs'],
  }),
  defineModule({
    key: 'integrations', number: 61, name: 'Webhook ve açık API', nameEn: 'Webhooks and open API',
    description: 'Dış sistemler için API anahtarı ve webhook.', permissionGroups: ['integrations'],
    routePrefixes: ['/integrations'], ungatedPrefixes: ['/v1'], navPaths: ['/entegrasyonlar'], subscribers: ['webhook-outbox'],
  }),
  defineModule({
    key: 'devices', number: 62, name: 'Donanım entegrasyonları', nameEn: 'Hardware integrations',
    description: 'Kapı kilidi, santral, cihaz köprüsü.', permissionGroups: ['devices'],
    routePrefixes: ['/devices'], ungatedPrefixes: ['/device-bridge'], navPaths: ['/donanim'], subscribers: ['devices:'], eventPrefixes: ['device'],
  }),
  defineModule({
    key: 'chain', number: 63, name: 'Zincir konsolu', nameEn: 'Chain console',
    description: 'Çok otelli yönetim: pano, rapor, otel ve kullanıcı yönetimi.', permissionGroups: ['chain'],
    routePrefixes: ['/chain'], navPaths: ['/zincir'],
  }),
  defineModule({
    key: 'apartment', number: 64, name: 'Apart / rezidans', nameEn: 'Serviced apartments',
    description: 'Daire, kira sözleşmesi, sayaç, aylık dönem.', permissionGroups: ['apartment'], vertical: 'APARTMENT',
    routePrefixes: ['/apartment'], navPaths: ['/apart'], eventPrefixes: ['apartment'],
  }),
  defineModule({
    key: 'dormitory', number: 65, name: 'Yurt yönetimi', nameEn: 'Dormitory management',
    description: 'Öğrenci, kayıt, taksit, giriş-çıkış, yoklama, yemek.', permissionGroups: ['dormitory'], vertical: 'DORMITORY',
    routePrefixes: ['/dormitory'], ungatedPrefixes: ['/v1/dorm'], navPaths: ['/yurt'], eventPrefixes: ['dormitory'],
  }),
  defineModule({
    key: 'timeshare', number: 66, name: 'Devremülk', nameEn: 'Timeshare',
    description: 'Malik, hisse, hak takvimi, takas, puan, aidat.', permissionGroups: ['timeshare'], vertical: 'TIMESHARE',
    routePrefixes: ['/timeshare'], navPaths: ['/devremulk'], eventPrefixes: ['timeshare'],
  }),
  defineModule({
    key: 'marina', number: 67, name: 'Marina', nameEn: 'Marina',
    description: 'İskele planı, tekne, sözleşme, sayaç, kara hizmetleri.', permissionGroups: ['marina'], vertical: 'MARINA',
    routePrefixes: ['/marina'], navPaths: ['/marina'], eventPrefixes: ['marina'],
  }),
  defineModule({
    key: 'clinic', number: 68, name: 'Klinik', nameEn: 'Clinic',
    description: 'Hasta, hekim takvimi, randevu, tedavi planı, sağlık turizmi.', permissionGroups: ['clinic'], vertical: 'CLINIC',
    routePrefixes: ['/clinic'], navPaths: ['/klinik'], eventPrefixes: ['clinic'],
  }),
];

export const MODULE_CATALOG = Object.freeze([...CORE, ...OPTIONAL]);

/** Katalog sürümü: lisans / paket ekranı "hangi katalogla çalışıyoruz" diye gösterebilir. Modül eklenince artar. */
export const MODULE_CATALOG_VERSION = 1;

export const MODULE_KEYS = Object.freeze(MODULE_CATALOG.map((module) => module.key));
export const CORE_MODULE_KEYS = Object.freeze(MODULE_CATALOG.filter((module) => module.core).map((module) => module.key));

/** Kapının hiç sormadığı uçlar: kimlik, sağlık, lisansın kendisi, platform alanı, bulunamadı yakalayıcısı. */
export const LICENSE_EXEMPT_PREFIXES = Object.freeze(['/health', '/auth', '/license', '/platform', '/demo', '/*']);

/** Fastify'ın "bulunamadı" yakalayıcısı bu yollarla kaydedilir. */
const NOT_FOUND_PATHS = Object.freeze(['*', '/*']);

const BY_KEY = new Map(MODULE_CATALOG.map((module) => [module.key, module]));

/** @param {string} key @returns {ModuleDef | undefined} */
export function getModule(key) {
  return BY_KEY.get(key);
}

/** @param {string} key */
export function isModuleKey(key) {
  return BY_KEY.has(key);
}

/** @param {string} key @returns {string} bilinmeyen anahtarda anahtarın kendisi */
export function moduleName(key) {
  return BY_KEY.get(key)?.name ?? key;
}

/** @param {string} key @returns {boolean} */
export function isCoreModule(key) {
  return BY_KEY.get(key)?.core === true;
}

/**
 * Modülleri ve (dolaylı) bağımlılıklarını toplar.
 * @param {Iterable<string>} keys
 * @returns {string[]} katalog sırasında, tekrarsız
 */
export function moduleClosure(keys) {
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key)) return;
    const module = BY_KEY.get(key);
    if (!module) return;
    seen.add(key);
    module.dependsOn.forEach(visit);
  };
  for (const key of keys) visit(key);
  return MODULE_KEYS.filter((key) => seen.has(key));
}

/**
 * Verilen kümede açık olup bağımlılığı kümede olmayan modüller.
 * @param {Iterable<string>} keys
 * @returns {Array<{ module: string, missing: string[] }>}
 */
export function missingDependencies(keys) {
  const set = new Set(keys);
  const problems = [];
  for (const key of MODULE_KEYS) {
    if (!set.has(key)) continue;
    const missing = BY_KEY.get(key).dependsOn.filter((dependency) => !set.has(dependency));
    if (missing.length > 0) problems.push({ module: key, missing });
  }
  return problems;
}

/**
 * Verilen kümedeki hangi modüller `key`'e (doğrudan ya da dolaylı) bağlı.
 * @param {string} key
 * @param {Iterable<string>} [within] yalnız bu kümedekiler; verilmezse katalogun hepsi
 * @returns {string[]}
 */
export function dependentsOf(key, within = MODULE_KEYS) {
  const candidates = new Set(within);
  const result = new Set();
  const visit = (target) => {
    for (const module of MODULE_CATALOG) {
      if (result.has(module.key) || !module.dependsOn.includes(target)) continue;
      result.add(module.key);
      visit(module.key);
    }
  };
  visit(key);
  return MODULE_KEYS.filter((candidate) => result.has(candidate) && candidates.has(candidate));
}

/**
 * Otelin görebildiği modüller: çekirdek + paket + ek modüller − çıkarılanlar. Çekirdek çıkarılamaz; katalogda olmayan anahtar
 * yok sayılır (katalogdan kalkmış eski modül lisansı yüzünden hata atılmaz).
 *
 * @param {{ packageModules?: Iterable<string>, extraModules?: Iterable<string>, removedModules?: Iterable<string> }} [input]
 * @returns {string[]} katalog sırasında
 */
export function effectiveModules({ packageModules = [], extraModules = [], removedModules = [] } = {}) {
  const granted = new Set([...CORE_MODULE_KEYS, ...packageModules, ...extraModules]);
  for (const key of removedModules) {
    if (!isCoreModule(key)) granted.delete(key);
  }
  return MODULE_KEYS.filter((key) => granted.has(key));
}

/**
 * Bu kümeyle lisans yazılabilir mi? Bilinmeyen anahtar, çıkarılmaya çalışılan çekirdek ve bağımlılığı eksik modül hata.
 * `removedModules` yalnız çekirdek olmayanlardan olabilir ve başkasının bağımlılığı olamaz.
 *
 * @param {{ packageModules?: Iterable<string>, extraModules?: Iterable<string>, removedModules?: Iterable<string> }} input
 * @returns {Array<{ code: 'UNKNOWN_MODULE' | 'CORE_REMOVAL' | 'MISSING_DEPENDENCY', module: string, missing?: string[], message: string }>}
 */
export function validateLicenseModules({ packageModules = [], extraModules = [], removedModules = [] } = {}) {
  const problems = [];
  for (const key of [...packageModules, ...extraModules, ...removedModules]) {
    if (!isModuleKey(key)) problems.push({ code: 'UNKNOWN_MODULE', module: key, message: `Bilinmeyen modül: ${key}` });
  }
  for (const key of removedModules) {
    if (isCoreModule(key)) problems.push({ code: 'CORE_REMOVAL', module: key, message: `Çekirdek modül çıkarılamaz: ${moduleName(key)}` });
  }
  const effective = effectiveModules({ packageModules, extraModules, removedModules });
  for (const { module, missing } of missingDependencies(effective)) {
    problems.push({
      code: 'MISSING_DEPENDENCY', module, missing,
      message: `${moduleName(module)} için önce şu modül(ler) gerekli: ${missing.map(moduleName).join(', ')}`,
    });
  }
  return problems;
}

const segmentsOf = (path) => String(path).split('?')[0].split('/').filter(Boolean);

/**
 * `prefix` yol `path`'in başı mı (segment bazında; `:param` her segmentle eşleşir)?
 * @param {string} path @param {string} prefix
 */
export function pathHasPrefix(path, prefix) {
  const target = segmentsOf(path);
  const wanted = segmentsOf(prefix);
  if (wanted.length > target.length) return false;
  return wanted.every((segment, index) => segment.startsWith(':') || segment === target[index]);
}

/** Bütün (önek, modül, tür) satırları, en uzun önek önce. */
const ROUTE_ENTRIES = MODULE_CATALOG.flatMap((module) => [
  ...module.routePrefixes.map((prefix) => ({ prefix, module: module.key, kind: 'staff' })),
  ...module.publicPrefixes.map((prefix) => ({ prefix, module: module.key, kind: 'public' })),
  ...module.ungatedPrefixes.map((prefix) => ({ prefix, module: module.key, kind: 'ungated' })),
]).sort((a, b) => segmentsOf(b.prefix).length - segmentsOf(a.prefix).length);

/**
 * Uç yolunu (Fastify kalıbı ya da gerçek yol) sahibi modüle çevirir. Hiçbir önek eşleşmezse `null` (sahipsiz uç).
 * @param {string} url
 * @returns {{ module: string, kind: 'staff' | 'public' | 'ungated', prefix: string } | null}
 */
export function routeOwner(url) {
  const found = ROUTE_ENTRIES.find((entry) => pathHasPrefix(url, entry.prefix));
  return found ? { module: found.module, kind: found.kind, prefix: found.prefix } : null;
}

/** @param {string} url */
export function isLicenseExempt(url) {
  if (NOT_FOUND_PATHS.includes(url)) return true;
  return LICENSE_EXEMPT_PREFIXES.filter((prefix) => prefix !== '/*').some((prefix) => pathHasPrefix(url, prefix));
}

const NAV_ENTRIES = MODULE_CATALOG.flatMap((module) => module.navPaths.map((prefix) => ({ prefix, module: module.key }))).sort(
  (a, b) => segmentsOf(b.prefix).length - segmentsOf(a.prefix).length,
);

/**
 * Menü yolunun modülü. `/` yalnız tam eşleşir (yoksa her yolun sahibi olurdu).
 * @param {string} path
 * @returns {string | null}
 */
export function navOwner(path) {
  if (path === '/') return 'dashboard';
  return NAV_ENTRIES.filter((entry) => entry.prefix !== '/').find((entry) => pathHasPrefix(path, entry.prefix))?.module ?? null;
}

/**
 * Olay dinleyicisi / aktör adının modülü; eşleşme yoksa `null` (çekirdek altyapı: her otelde çalışır).
 * @param {string} name
 * @returns {string | null}
 */
export function subscriberOwner(name) {
  for (const module of MODULE_CATALOG) {
    if (module.actors.includes(name)) return module.key;
    if (module.subscribers.some((entry) => (entry.endsWith(':') ? name.startsWith(entry) : entry === name))) return module.key;
  }
  return null;
}

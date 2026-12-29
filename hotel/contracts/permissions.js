/**
 * RBAC izin kataloğu — tek kaynak.
 *
 * İzin adları hem sunucuda (`requirePermission`, rol→izin çözümü) hem tarayıcıda
 * (`useCan`, menü gizleme) kullanılır. Eskiden backend ve frontend `lib/permissions.js`
 * içinde iki kez tanımlıydı; kayması kaçınılmazdı. Artık ikisi de buradan okur.
 *
 * Yeni bir modül izin eklerken: `PERMISSIONS`'a değeri, `PERMISSION_LABELS`'a
 * Türkçe karşılığını, `PERMISSION_GROUPS`'a hangi başlık altında görüneceğini,
 * `DEFAULT_ROLE_PERMISSIONS`'a hangi rollerin varsayılan aldığını ekleyin.
 */

/** İzin değerleri. Değer stringleri veritabanına (RolePermission.permission) yazılır — değiştirmeyin. */
export const PERMISSIONS = Object.freeze({
  SETTINGS_VIEW: 'settings.view',
  SETTINGS_MANAGE: 'settings.manage',

  ROOMS_VIEW: 'rooms.view',
  ROOMS_MANAGE: 'rooms.manage',
  ROOMS_OPERATE: 'rooms.operate',

  /** Rezervasyon listesi/detayı — görüntüleme. */
  RESERVATIONS_VIEW: 'reservations.view',
  /** Rezervasyon açma/düzenleme/iptal/no-show, grup ve bekleme listesi. */
  RESERVATIONS_MANAGE: 'reservations.manage',
  /** Sistem fiyatı yerine toplamı elle girmek (gerekçeyle). Yönetim işi. */
  RESERVATIONS_PRICE_OVERRIDE: 'reservations.price_override',

  /** Ön büro listeleri (gelecekler, gidecekler, konaklayanlar) — görüntüleme. */
  STAYS_VIEW: 'stays.view',
  /** Check-in / check-out ve aynı gün geri alma. */
  STAYS_MANAGE: 'stays.manage',
  /** Folyo bakiyesi kapanmadan çıkışa izin vermek (gerekçeyle). Yönetim işi. */
  STAYS_OPEN_BALANCE: 'stays.checkout_open_balance',

  MESSAGES_VIEW: 'messages.view',
  MESSAGES_REPLY: 'messages.reply',
  REQUESTS_VIEW: 'requests.view',
  REQUESTS_MANAGE: 'requests.manage',

  NOTIFICATIONS_VIEW: 'notifications.view',
  NOTIFICATIONS_MANAGE: 'notifications.manage',

  APPROVALS_VIEW: 'approvals.view',
  APPROVALS_DECIDE: 'approvals.decide',

  /** Kullanıcı listesini görmek. */
  USERS_VIEW: 'users.view',
  /** Kullanıcı ekleme/düzenleme/pasife alma/şifre sıfırlama. */
  USERS_MANAGE: 'users.manage',
  /** Rol → izin matrisini düzenlemek. */
  ROLES_MANAGE: 'roles.manage',

  /** Aktivite akışı, olaylar ve işlem zincirleri (modül 10). */
  ACTIVITY_VIEW: 'activity.view',
  /** Denetim kaydı: kim hangi kaydı ne zaman nasıl değiştirdi (eski/yeni değerle). */
  AUDIT_VIEW: 'audit.view',

  /** Günlük durum ekranı (modül 13): doluluk, gelecek / gidecek, oda geliri, ADR. */
  DASHBOARD_VIEW: 'dashboard.view',
  /** Tahminin kritik gün eşikleri (modül 25; tahminin kendisi günlük durumla görülür). */
  FORECAST_MANAGE: 'forecast.manage',

  /** Folyoları ve kalemlerini görmek (modül 15). Kat hizmetleri görmez. */
  FOLIO_VIEW: 'folio.view',
  /** Harcama işlemek, kalem aktarmak, folyo bölmek / birleştirmek / kapatmak, iptal istemek (iptal onaya gider). */
  FOLIO_POST: 'folio.post',
  /** İndirim uygulamak, kapanmış folyoyu yeniden açmak. Yönetim / muhasebe işi. */
  FOLIO_ADJUST: 'folio.adjust',

  /** Ödeme almak: tahsilat, ön ödeme / depozito (modül 17). Eşik üstü ödeme onaya gider. */
  PAYMENT_RECEIVE: 'payment.receive',
  /** İade ve ödeme iptali (hatalı giriş) istemek. Her ikisi de ikinci bir yetkilinin onayına gider. */
  PAYMENT_REFUND: 'payment.refund',
  /** Kasa görünümü: günün yöntem bazında tahsilat / iade toplamları ve hareketleri. */
  CASH_VIEW: 'cash.view',
  /** Günlük döviz kurunu girmek. Döviz ödemeleri bu kurla çevrilir. */
  EXCHANGE_RATES_MANAGE: 'exchange_rates.manage',

  /** Minibar tüketimlerini, çamaşır siparişlerini ve günlük raporu görmek (modül 19). */
  EXTRAS_VIEW: 'extras.view',
  /** Odada minibar tüketimi girmek (kat görevlisi). Folyoya otomatik yansır. */
  MINIBAR_POST: 'minibar.post',
  /** Çamaşır siparişi almak, parça sayımını düzeltmek, durumunu ilerletmek / teslim etmek. */
  LAUNDRY_POST: 'laundry.post',
  /** Minibar ve çamaşırhane fiyat listeleri, ekspres farkı. */
  EXTRAS_MANAGE: 'extras.manage',

  /** Kat hizmeti görev listesini, kat haritasını ve günlük özeti görmek (modül 14). */
  HOUSEKEEPING_VIEW: 'housekeeping.view',
  /** Görevli işlemleri: görevi başlatmak, bitirmek, sorun bildirmek (modül 14). */
  HOUSEKEEPING_OPERATE: 'housekeeping.operate',
  /** Görev açmak, toplu atama yapmak, görevi iptal etmek (kat şefi, modül 14). */
  HOUSEKEEPING_MANAGE: 'housekeeping.manage',
  /** Temizlenen odayı kontrol edip onaylamak / reddetmek (kat şefi, modül 14). */
  HOUSEKEEPING_INSPECT: 'housekeeping.inspect',

  /** Kayıp eşya listesini ve kayıtlarını görmek (modül 21). Misafirin iletişim bilgisi teslim yetkisiyle görünür. */
  LOST_ITEMS_VIEW: 'lost_items.view',
  /** Bulunan eşyayı fotoğrafıyla kaydetmek, bilgilerini düzeltmek. */
  LOST_ITEMS_RECORD: 'lost_items.record',
  /** Eşyayı misafirle eşleştirmek, misafirle iletişim notu yazmak, teslim etmek / kargolamak. */
  LOST_ITEMS_RELEASE: 'lost_items.release',
  /** Sahibi çıkmayan eşyayı kapatmak (bağış, imha, polis) ve saklama sürelerini ayarlamak. */
  LOST_ITEMS_MANAGE: 'lost_items.manage',

  /** Gelir raporları (modül 23): doluluk, ADR, RevPAR, oda geliri, kırılımlar, geçen yıl. */
  REPORTS_VIEW: 'reports.view',
  /** Doğal dil raporlama (modül 24): rapor asistanına soru sor (AI; otelin günlük AI bütçesinden), raporu kaydet / paylaş. */
  REPORTS_ASK: 'reports.ask',

  /** Bütçe (modül 27): bütçeyi ve sapma raporunu görmek. */
  BUDGET_VIEW: 'budget.view',
  /** Taslağı düzenlemek, gider kalemleri ve gerçekleşenleri, AI yorumu istemek. */
  BUDGET_MANAGE: 'budget.manage',
  /** Bütçeyi onaylamak (kilit) ve revize açmak. */
  BUDGET_APPROVE: 'budget.approve',

  /** Acente ve kontrat (modül 29): acente kartı, kontrat fiyatları, komisyon ve cari özetini görmek. */
  AGENCIES_VIEW: 'agencies.view',

  /** Satış CRM (modül 36): fırsat, arama kaydı, teklif. */
  SALES_VIEW: 'sales.view',
  SALES_MANAGE: 'sales.manage',
  /** Acente kartı ve kontratı düzenlemek: fiyat, stop-sale, satışa açma, sonlandırma. */
  AGENCIES_MANAGE: 'agencies.manage',

  /** Promosyon ve kupon (modül 31): promosyonları, kuponları ve kullanım raporunu görmek. */
  PROMOTIONS_VIEW: 'promotions.view',
  /** Promosyon açmak / düzenlemek / yayına almak, kupon üretmek ve kapatmak. */
  PROMOTIONS_MANAGE: 'promotions.manage',

  /** Acente bonusu (modül 35): hedef / prim kuralları, ilerleme paneli ve hak ediş raporu. */
  AGENCY_BONUS_VIEW: 'agency_bonus.view',
  /** Kural açmak / düzenlemek / yürürlüğe almak, hak edişi hesaplamak, onaya göndermek, yeniden açmak. */
  AGENCY_BONUS_MANAGE: 'agency_bonus.manage',
  /** Onaylı hak edişi "ödendi" işaretlemek ve işareti gerekçeyle geri almak. */
  AGENCY_BONUS_PAY: 'agency_bonus.pay',

  /** Banket / etkinlik (modül 37): etkinlik dosyaları, salon takvimi, belgeler ve ödemeleri görmek. */
  BANQUET_VIEW: 'banquet.view',
  /** Etkinlik açmak / düzenlemek, opsiyon, kesinleştirme, iptal, teklif / sözleşme / proforma üretmek. */
  BANQUET_MANAGE: 'banquet.manage',
  /** Salon, ekipman, fiyat ve banket politikası (opsiyon süresi, depozito, iptal kademeleri). */
  BANQUET_SETUP: 'banquet.setup',
  /** Etkinlik depozitosu ve ödemesi almak, iade / iptal istemek. */
  BANQUET_PAYMENT: 'banquet.payment',

  /** Restoran POS (modül 39): vardiya açmak, adisyon açmak, sipariş göndermek, ödeme almak, odaya yazmak. */
  POS_OPERATE: 'pos.operate',
  /** Şef garson / müdür: ikram, indirim, gönderilmiş kalemin iptali, adisyonu başka garsona devretmek, kapanmış adisyonu açmak, ürünü "tükendi" yapmak. */
  POS_SUPERVISE: 'pos.supervise',
  /** Satış noktası, masa, menü (grup / ürün / fiyat) ve POS politikası. */
  POS_SETUP: 'pos.setup',
  /** Vardiya raporları, kapanmış adisyonlar, garson performansı. */
  POS_REPORT: 'pos.report',

  /** Reçete ve malzeme kartı (modül 38'in reçete kısmı, 43'te kuruldu): reçeteleri, malzemeleri, maliyet ve kâr marjını görmek. */
  RECIPES_VIEW: 'recipes.view',
  /** Reçete ve malzeme kartı düzenlemek: satırlar, fire, birim maliyet, alerjen. */
  RECIPES_MANAGE: 'recipes.manage',

  /** Satın alma (modül 45'in talep kısmı, 43'te kuruldu): talepleri görmek. */
  PURCHASING_VIEW: 'purchasing.view',
  /** Satın alma talebi açmak (banket ihtiyacından, elle, minimum stoktan) ve iptal etmek. */
  PURCHASING_REQUEST: 'purchasing.request',
  /** Satın alma (modül 45): tedarikçi kartı, teklif turu ve teklifler, kazanan seçimi (sipariş), sipariş iptali, satın alma politikası. */
  PURCHASING_MANAGE: 'purchasing.manage',
  /** Mal kabul / irsaliye: gelen miktarı depoya almak (stok girer). */
  PURCHASING_RECEIVE: 'purchasing.receive',

  /** Stok (44'ün çekirdeği, 45'te kuruldu): depo bazında mevcut, hareketler, stok değeri. */
  STOCK_VIEW: 'stock.view',
  /** Depo tanımları ve malzemenin minimum seviyesi. */
  STOCK_MANAGE: 'stock.manage',

  /** Ön muhasebe (modül 47): cariler ve ekstre, kasa / banka hareketleri, çek / senet portföyü, fişler. */
  ACCOUNTING_VIEW: 'accounting.view',
  /** Fiş girmek (tahsilat, ödeme, virman, kasa / banka giriş-çıkış), çek / senet işlemleri, cari kartı, eksik kayıtları eşitlemek. */
  ACCOUNTING_MANAGE: 'accounting.manage',
  /** Kasa / banka tanımları, yöntem eşlemesi, başlangıç günü ve onay eşiği, açılış bakiyeleri, fiş iptali. */
  ACCOUNTING_SETUP: 'accounting.setup',

  /** Genel muhasebe (modül 48): hesap planı, yevmiye fişleri, mizan ve hesap ekstresi. */
  LEDGER_VIEW: 'ledger.view',
  /** Elle yevmiye fişi girmek, fişlenmemiş hareketleri eşitlemek. */
  LEDGER_MANAGE: 'ledger.manage',
  /** Hesap planını düzenlemek, otomatik fiş kurallarını değiştirmek, dönem kilidi, fiş iptali. */
  LEDGER_SETUP: 'ledger.setup',

  /** Fatura ve e-belge (modül 16 çekirdeği + 49): faturalanacaklar, faturalar, PDF, GİB durumu. */
  INVOICES_VIEW: 'invoices.view',
  /** Folyo / etkinlik faturası: taslak aç, alıcıyı düzenle, kes; e-belgeyi tekrar gönder. */
  INVOICES_ISSUE: 'invoices.issue',
  /** Cariye serbest fatura; fatura iptali istemek (onay kuyruğu). */
  INVOICES_MANAGE: 'invoices.manage',
  /** Fatura ayarları: satıcı bilgileri, seriler, faturalama başlangıcı, vergi kodları, entegratör ve test mükellefleri. */
  INVOICES_SETUP: 'invoices.setup',

  /** Personel listesi ve kartı (modül 51) — ücret, IBAN ve bordro hariç; kimlik numarası maskeli. */
  EMPLOYEES_VIEW: 'employees.view',
  /** Personel kartı ekle / düzenle, departman ata, işten çıkış (hakların hesabı ücret izni ister). */
  EMPLOYEES_MANAGE: 'employees.manage',
  /** Ücretler, IBAN, bordrolar, pusulalar ve çıktılar. */
  PAYROLL_VIEW: 'payroll.view',
  /** Ücret tanımı, puantaj, ek ödeme / kesinti, avans, icra, teşvik, servis payı; bordro hesaplama ve onaya gönderme. */
  PAYROLL_MANAGE: 'payroll.manage',
  /** Maaş ve avans ödemesi (kasa / bankadan çıkış). */
  PAYROLL_PAY: 'payroll.pay',
  /** Yasal parametreler (teyit dahil), kalem türleri, departmanlar, işyeri ayarları. */
  PAYROLL_SETUP: 'payroll.setup',

  /** İK (modül 52): bütün personelin izinleri, bakiyeleri, vardiya çizelgesi, günlük puantaj ve özlük belgeleri. */
  HR_VIEW: 'hr.view',
  /** İzin onayı / iptali ve personel adına talep, bakiye düzeltmesi, çizelge ve puantaj yazmak, bordroya aktarmak, belge yüklemek, İK ayarları. */
  HR_MANAGE: 'hr.manage',
  /** Kendi izin talebini girmek; kendi izinlerini, bakiyesini ve vardiyalarını görmek (kullanıcı hesabı personel kartına bağlıysa). */
  HR_SELF: 'hr.self',

  /** Sadakat (modül 56): üyeler, bakiye ve hareketler; misafir kartında ve rezervasyonda puan. */
  LOYALTY_VIEW: 'loyalty.view',
  /** Konaklamanın folyosunda puan kullanmak (indirim), misafiri üye yapmak. */
  LOYALTY_REDEEM: 'loyalty.redeem',
  /** Program ayarları (oranlar, seviyeler), elle puan düzeltmesi. */
  LOYALTY_MANAGE: 'loyalty.manage',

  /** KBS (modül 58): kimlik bildirimlerinin listesi, mutabakat. */
  KBS_VIEW: 'kbs.view',
  /** Hatalı bildirimi tekrar göndermek, elle bildirildi işaretlemek. */
  KBS_SEND: 'kbs.send',
  /** KBS ayarları (tesis kodu, kullanıcı, parola, zorunlu alanlar), bağlantı denemesi. */
  KBS_MANAGE: 'kbs.manage',

  /** Donanım (modül 62): cihazlar, köprüler, komut kuyruğu (salt okunur). */
  DEVICES_VIEW: 'devices.view',
  /** İçerideki misafire kart kopyala / yeniden kodla, rahatsız etmeyin / uyandırma; yapılamayan komutu tekrar dene, elle yapıldı. */
  DEVICES_OPERATE: 'devices.operate',
  /** Cihaz ve köprü tanımları (sistem seçimi, bağlantı bilgileri, köprü anahtarı), bağlantı denemesi. */
  DEVICES_MANAGE: 'devices.manage',

  /** Sanal POS (modül 50): ödeme linkleri ve işlemler. */
  PAYMENT_GATEWAY_VIEW: 'payment_gateway.view',
  /** Ödeme linki oluşturmak, misafire göndermek, iptal etmek. */
  PAYMENT_GATEWAY_SEND: 'payment_gateway.send',
  /** Sanal POS ayarları (sağlayıcı, anahtarlar, widget ön ödemesi). */
  PAYMENT_GATEWAY_SETUP: 'payment_gateway.setup',

  /** Misafir yorumları (modül 54): liste, ayrıntı, trend. */
  REVIEWS_VIEW: 'reviews.view',
  /** Yoruma cevap taslağı yazmak, "cevaplandı / cevap gerekmiyor" işaretlemek. */
  REVIEWS_REPLY: 'reviews.reply',
  /** Yorum eklemek, dosyadan yüklemek, etiketi düzeltmek, silmek, yeniden analiz. */
  REVIEWS_MANAGE: 'reviews.manage',
  /** Online check-in listesi ve ayrıntısı (pasaport fotoğrafları dahil), misafir portalı bağlantıları (modül 53). */
  GUEST_PORTAL_VIEW: 'guest_portal.view',
  /** Online check-in onayı / düzeltme isteği; portal bağlantısı ver / iptal et, daveti gönder. */
  GUEST_PORTAL_MANAGE: 'guest_portal.manage',
  /** Portal ayarları: davet ve açılış günleri, belge saklama süresi, misafire gösterilen metinler. */
  GUEST_PORTAL_SETUP: 'guest_portal.setup',
  /** Anket cevapları, NPS raporu, takip kayıtları, AI özetleri (modül 55). */
  SURVEYS_VIEW: 'surveys.view',
  /** Düşük puanın takibi: üstlen, misafirle görüşmeyi yaz, kapat. */
  SURVEYS_FOLLOW_UP: 'surveys.follow_up',
  /** Anket tasarımı (sorular), gönderim ayarları, yorum bağlantıları; AI dönem özeti isteme. */
  SURVEYS_SETUP: 'surveys.setup',
  /** Spa takvimi, randevular, dersler ve rapor (modül 57). */
  SPA_VIEW: 'spa.view',
  /** Randevu aç / değiştir / tamamla / iptal et; derse kayıt; ücreti oda hesabına yaz. */
  SPA_BOOK: 'spa.book',
  /** Spa kasasında tahsilat; iade ve hatalı giriş iptali iste (onayı başka bir yetkili verir). */
  SPA_PAYMENT: 'spa.payment',
  /** Fiyatı elle belirle (ikram, paket), geç iptal / gelmedi bedelini sil. */
  SPA_SUPERVISE: 'spa.supervise',
  /** Hizmetler, terapistler, odalar, izin / bakım blokları, ders programı ve spa ayarları. */
  SPA_SETUP: 'spa.setup',

  /** Kanal yönetimi (modül 33): kanallar, eşleştirme, senkron logu, kanal rezervasyonları. */
  CHANNEL_MANAGER_VIEW: 'channel_manager.view',
  /** Kanal bağlamak / düzenlemek / senkrona almak, eşleştirme, stop-sale, elle senkron. */
  CHANNEL_MANAGER_MANAGE: 'channel_manager.manage',

  /** Açık API ve webhook (modül 61): uygulamalar, anahtarların listesi (sır değil), abonelikler, teslimat logu. */
  INTEGRATIONS_VIEW: 'integrations.view',
  /** Uygulama aç / kapat, API anahtarı oluştur / iptal et, webhook aboneliği kur / değiştir, teslimatı yeniden gönder. */
  INTEGRATIONS_MANAGE: 'integrations.manage',

  /**
   * Zincir konsolu (modül 63): zincir panosu ve raporu, zincirin otel listesi. Rakamlar yalnız kişinin O OTELDE de bu
   * izni taşıdığı otellerden gelir (izin her otelin kendi matrisinden).
   */
  CHAIN_VIEW: 'chain.view',
  /** Zincir kurma / adlandırma, yeni otel sihirbazı, var olan oteli zincire ekleme / çıkarma (o otelde yöneticilik de gerekir). */
  CHAIN_MANAGE: 'chain.manage',
  /** Merkezi kullanıcı yönetimi: zincirin kişileri, otel erişimi verme / kaldırma (hedef otelde kullanıcı yönetme izni de gerekir). */
  CHAIN_USERS: 'chain.users',

  /**
   * Öğrenci yurdu (modül 65, yalnız türü "yurt" olan tesiste): öğrenci kartları, kayıtlar, taksit durumu, yoklama,
   * giriş-çıkış kaydı ve yemek listesi.
   */
  DORM_VIEW: 'dormitory.view',
  /** Öğrenci kartı ve veliler, dönemlik kayıt, taksit planı, izin. */
  DORM_ENROLL: 'dormitory.enroll',
  /** Kapı: kart okutma ve elle giriş-çıkış kaydı. */
  DORM_ACCESS: 'dormitory.access',
  /** Yurt odaları ve yataklar, dönemler ve ücretler, indirim, yurt ayarları. */
  DORM_MANAGE: 'dormitory.manage',
  /** Haftalık yemek listesini düzenleme. */
  DORM_MEALS: 'dormitory.meals',

  /** Marina (modül 67, yalnız türü "marina" olan tesiste): iskele planı, tekneler, sözleşmeler, sayaç ve hizmet kayıtları. */
  MARINA_VIEW: 'marina.view',
  /** Tekne kartı ve bağlama sözleşmesi (indirim için `marina.manage` de gerekir). */
  MARINA_CONTRACT: 'marina.contract',
  /** Sayaç okuma ve kara hizmeti siparişi / tamamlama (folyoya kalem düşer). */
  MARINA_OPERATE: 'marina.operate',
  /** İskeleler ve bağlama yerleri, tarifeler, hizmet listesi, marina ayarı; sözleşmede indirim. */
  MARINA_MANAGE: 'marina.manage',

  /** Apart / rezidans (modül 64, yalnız türü "apart" olan tesiste): daireler, kira sözleşmeleri, dönemler, sayaç. */
  APARTMENT_VIEW: 'apartment.view',
  /** Kira sözleşmesi açmak, sayaç okumak (folyoya kalem düşer). */
  APARTMENT_LEASE: 'apartment.lease',
  /** Daire bilgileri, sayaç birim fiyatları, otomatik döngü ayarı, döngüyü elle çalıştırma. */
  APARTMENT_MANAGE: 'apartment.manage',

  /** Devremülk (modül 66, yalnız türü "devremülk" olan tesiste): malikler, hisseler, haklar takvimi, takas, puan, aidat. */
  TIMESHARE_VIEW: 'timeshare.view',
  /** Malik kartı ve hisse kaydı, haftayı kiraya verme / geri alma, takas talebi ve karşı malik cevabı, puanla konaklama. */
  TIMESHARE_OPERATE: 'timeshare.operate',
  /** Takas onayı / reddi, yıllık dağıtım, aidat tahakkuku, puan düzeltmesi, devremülk ayarı. */
  TIMESHARE_MANAGE: 'timeshare.manage',

  /** Klinik (modül 68, yalnız türü "klinik" olan tesiste): takvim, randevular, hastalar (idari), planlar, hizmet / hekim listesi. */
  CLINIC_VIEW: 'clinic.view',
  /** Randevu aç / taşı / durum değiştir, hasta kartı (idari), KVKK onayı kaydı, plan kabulü, sağlık turizmi paketi, seans / transfer işleme. */
  CLINIC_SCHEDULE: 'clinic.schedule',
  /** Klinik veri (özel nitelikli): alerji, ilaç, kronik hastalık, muayene notları; tedavi planı yazma; erişim izi. */
  CLINIC_CLINICAL: 'clinic.clinical',
  /** Hizmetler, hekimler ve çalışma saatleri, uzmanlıklar, cihazlar, klinik ayarı (KVKK metni, saklama süresi), veri imhası. */
  CLINIC_MANAGE: 'clinic.manage',

  /** Aktör paneli (modül 12): aktörlerin durumu, bildirgesi, LLM harcaması. */
  ACTORS_VIEW: 'actors.view',
  /** Aktörü bu otelde açmak / kapatmak (kapalı aktörün işi personele düşer). */
  ACTORS_MANAGE: 'actors.manage',

  /** Gün kapanış (modül 18): kapanış durumu, önizleme, kapanış geçmişi ve günlük özet. */
  NIGHT_AUDIT_VIEW: 'night_audit.view',
  /** Günü kapatmak: gelmeyenleri düş, oda ücretlerini bas, kasayı say, günü ilerlet. */
  NIGHT_AUDIT_CLOSE: 'night_audit.close',

  /** Teknik servis (modül 20): arıza listesi, bilet ayrıntısı, bakım planı. */
  MAINTENANCE_VIEW: 'maintenance.view',
  /** Arıza bileti aç, başla, çöz, fotoğraf ekle (teknisyen / bildiren personel). */
  MAINTENANCE_OPERATE: 'maintenance.operate',
  /** Bilete teknisyen ata, iptal et, odayı arızaya al, periyodik bakım planı. */
  MAINTENANCE_MANAGE: 'maintenance.manage',

  /** CRM (modül 22): misafir listesi, kart, geçmiş, tercih ve notlar. */
  GUESTS_VIEW: 'guests.view',
  /** Misafir kartını düzenle, tercih / not / etiket ekle. */
  GUESTS_MANAGE: 'guests.manage',
  /** Mükerrer kartları birleştir (geri alınamaz). */
  GUESTS_MERGE: 'guests.merge',

  /** KVKK (modül 71): başvurular, veri envanteri, silme kayıtları. */
  PRIVACY_VIEW: 'privacy.view',
  /** Başvuruyu yanıtla, misafirin verisini kalıcı sil, saklama sürelerini değiştir. */
  PRIVACY_MANAGE: 'privacy.manage',

  /** Demirbaş (modül 46): liste, kart, hareket geçmişi, amortisman tablosu, garanti listesi. */
  ASSETS_VIEW: 'assets.view',
  /** Demirbaş sayımında etiket okut (sayım ekranı). */
  ASSETS_COUNT: 'assets.count',
  /** Kart aç / düzelt, Excel ile yükle, taşı, zimmetle, etiket bas, sayım aç / kapat, kategori ve alan tanımları. */
  ASSETS_MANAGE: 'assets.manage',
  /** Yıl amortismanını kaydet / geri al, demirbaşı elden çıkar (satış, hurda, kayıp). */
  ASSETS_FINANCE: 'assets.finance',
});

/** Tüm izinlerin düz listesi (doğrulama ve "ADMIN her şeyi görür" için). */
export const PERMISSION_VALUES = Object.freeze(Object.values(PERMISSIONS));

/** İzinlerin kullanıcıya gösterilen Türkçe adları (matris ekranı başlıkları). */
export const PERMISSION_LABELS = Object.freeze({
  [PERMISSIONS.SETTINGS_VIEW]: 'Ayarları görüntüle',
  [PERMISSIONS.SETTINGS_MANAGE]: 'Ayarları yönet',
  [PERMISSIONS.ROOMS_VIEW]: 'Odaları görüntüle',
  [PERMISSIONS.ROOMS_MANAGE]: 'Oda envanterini yönet',
  [PERMISSIONS.ROOMS_OPERATE]: 'Oda işlemleri (atama, durum)',
  [PERMISSIONS.RESERVATIONS_VIEW]: 'Rezervasyonları görüntüle',
  [PERMISSIONS.RESERVATIONS_MANAGE]: 'Rezervasyonları yönet',
  [PERMISSIONS.RESERVATIONS_PRICE_OVERRIDE]: 'Fiyatı elle belirle',
  [PERMISSIONS.STAYS_VIEW]: 'Giriş / çıkış listelerini görüntüle',
  [PERMISSIONS.STAYS_MANAGE]: 'Giriş / çıkış yap',
  [PERMISSIONS.STAYS_OPEN_BALANCE]: 'Bakiyesi kapanmadan çıkışa izin ver',
  [PERMISSIONS.MESSAGES_VIEW]: 'Mesajları görüntüle',
  [PERMISSIONS.MESSAGES_REPLY]: 'Mesaj yaz / yönet',
  [PERMISSIONS.REQUESTS_VIEW]: 'İstekleri görüntüle',
  [PERMISSIONS.REQUESTS_MANAGE]: 'İstekleri yönet',
  [PERMISSIONS.NOTIFICATIONS_VIEW]: 'Bildirimleri görüntüle',
  [PERMISSIONS.NOTIFICATIONS_MANAGE]: 'Bildirim ayarlarını yönet',
  [PERMISSIONS.APPROVALS_VIEW]: 'Onay kuyruğunu görüntüle',
  [PERMISSIONS.APPROVALS_DECIDE]: 'Onayla / reddet',
  [PERMISSIONS.USERS_VIEW]: 'Kullanıcıları görüntüle',
  [PERMISSIONS.USERS_MANAGE]: 'Kullanıcıları yönet',
  [PERMISSIONS.ROLES_MANAGE]: 'Rolleri ve izinleri yönet',
  [PERMISSIONS.ACTIVITY_VIEW]: 'Aktivite akışını ve zincirleri görüntüle',
  [PERMISSIONS.AUDIT_VIEW]: 'Denetim kaydını görüntüle',
  [PERMISSIONS.DASHBOARD_VIEW]: 'Günlük durumu görüntüle (doluluk, gelir)',
  [PERMISSIONS.FORECAST_MANAGE]: 'Tahminin kritik gün eşiklerini ayarla',
  [PERMISSIONS.FOLIO_VIEW]: 'Folyoları görüntüle',
  [PERMISSIONS.FOLIO_POST]: 'Folyoya harcama işle, aktar, böl, birleştir',
  [PERMISSIONS.FOLIO_ADJUST]: 'İndirim uygula, kapanmış folyoyu yeniden aç',
  [PERMISSIONS.PAYMENT_RECEIVE]: 'Ödeme al (tahsilat, ön ödeme)',
  [PERMISSIONS.PAYMENT_REFUND]: 'İade / ödeme iptali iste (onaya gider)',
  [PERMISSIONS.CASH_VIEW]: 'Kasayı görüntüle',
  [PERMISSIONS.EXCHANGE_RATES_MANAGE]: 'Günlük döviz kurunu gir',
  [PERMISSIONS.EXTRAS_VIEW]: 'Minibar / çamaşır kayıtlarını ve günlük raporu görüntüle',
  [PERMISSIONS.MINIBAR_POST]: 'Minibar tüketimi gir',
  [PERMISSIONS.LAUNDRY_POST]: 'Çamaşır siparişi al, durumunu güncelle',
  [PERMISSIONS.EXTRAS_MANAGE]: 'Minibar / çamaşır fiyat listelerini yönet',
  [PERMISSIONS.HOUSEKEEPING_VIEW]: 'Kat hizmeti görevlerini ve haritayı görüntüle',
  [PERMISSIONS.HOUSEKEEPING_OPERATE]: 'Temizlik görevini başlat / bitir, sorun bildir',
  [PERMISSIONS.HOUSEKEEPING_MANAGE]: 'Temizlik görevi aç, ata, iptal et',
  [PERMISSIONS.HOUSEKEEPING_INSPECT]: 'Temizlenen odayı kontrol et (onay / ret)',
  [PERMISSIONS.LOST_ITEMS_VIEW]: 'Kayıp eşyaları görüntüle',
  [PERMISSIONS.LOST_ITEMS_RECORD]: 'Bulunan eşya kaydet',
  [PERMISSIONS.LOST_ITEMS_RELEASE]: 'Kayıp eşyayı misafirle eşleştir, teslim et',
  [PERMISSIONS.LOST_ITEMS_MANAGE]: 'Sahibi çıkmayan eşyayı kapat, saklama süresini ayarla',
  [PERMISSIONS.REPORTS_VIEW]: 'Gelir raporlarını görüntüle (doluluk, ADR, RevPAR)',
  [PERMISSIONS.REPORTS_ASK]: 'Rapor asistanına soru sor (AI), raporu kaydet ve paylaş',
  [PERMISSIONS.BUDGET_VIEW]: 'Bütçeyi ve sapma raporunu görüntüle',
  [PERMISSIONS.BUDGET_MANAGE]: 'Bütçe taslağını, gider kalemlerini ve gerçekleşen giderleri düzenle',
  [PERMISSIONS.BUDGET_APPROVE]: 'Bütçeyi onayla ve revize aç',
  [PERMISSIONS.AGENCIES_VIEW]: 'Acente, kontrat fiyatı ve cari özetini görüntüle',
  [PERMISSIONS.SALES_VIEW]: 'Satış fırsatlarını, arama kayıtlarını ve teklifleri görüntüle',
  [PERMISSIONS.SALES_MANAGE]: 'Fırsat ve arama kaydı aç, teklif hazırla / gönder / sonuçlandır',
  [PERMISSIONS.AGENCIES_MANAGE]: 'Acente kartı ve kontratı düzenle (fiyat, stop-sale, satışa aç)',
  [PERMISSIONS.PROMOTIONS_VIEW]: 'Promosyonları, kuponları ve kullanım raporunu görüntüle',
  [PERMISSIONS.PROMOTIONS_MANAGE]: 'Promosyon aç, düzenle, yayına al; kupon üret ve kapat',
  [PERMISSIONS.AGENCY_BONUS_VIEW]: 'Acente hedef / prim kurallarını, ilerlemeyi ve hak ediş raporunu görüntüle',
  [PERMISSIONS.AGENCY_BONUS_MANAGE]: 'Prim kuralı aç, düzenle, yürürlüğe al; hak edişi hesapla ve onaya gönder',
  [PERMISSIONS.AGENCY_BONUS_PAY]: 'Onaylı prim hak edişini ödendi işaretle',
  [PERMISSIONS.BANQUET_VIEW]: 'Etkinlik dosyalarını, salon takvimini, belgeleri ve ödemeleri görüntüle',
  [PERMISSIONS.BANQUET_MANAGE]: 'Etkinlik aç, opsiyonla, kesinleştir, iptal et; teklif / sözleşme / proforma üret',
  [PERMISSIONS.BANQUET_SETUP]: 'Salon, ekipman, fiyat ve banket politikasını düzenle',
  [PERMISSIONS.BANQUET_PAYMENT]: 'Etkinlik depozitosu / ödemesi al, iade ve iptal iste',
  [PERMISSIONS.POS_OPERATE]: 'POS: vardiya aç / kapat, adisyon aç, sipariş gönder, ödeme al, odaya yaz',
  [PERMISSIONS.POS_SUPERVISE]: 'POS: ikram, indirim, gönderilmiş kalemi iptal et, adisyonu devret / yeniden aç, ürünü tükendi yap',
  [PERMISSIONS.POS_SETUP]: 'POS: satış noktası, masa, menü ve politikayı düzenle',
  [PERMISSIONS.POS_REPORT]: 'POS: vardiya raporlarını ve kapanmış adisyonları görüntüle',
  [PERMISSIONS.RECIPES_VIEW]: 'Reçeteleri, malzeme kartlarını, maliyet ve kâr marjını görüntüle',
  [PERMISSIONS.RECIPES_MANAGE]: 'Reçete ve malzeme kartı düzenle (satır, fire, birim maliyet, alerjen)',
  [PERMISSIONS.PURCHASING_VIEW]: 'Satın alma taleplerini görüntüle',
  [PERMISSIONS.PURCHASING_REQUEST]: 'Satın alma talebi aç (banket, elle, minimum stok) ve iptal et',
  [PERMISSIONS.PURCHASING_MANAGE]: 'Tedarikçi, teklif turu, kazanan seçimi / sipariş, sipariş iptali, satın alma politikası',
  [PERMISSIONS.PURCHASING_RECEIVE]: 'Mal kabul / irsaliye gir (stok girer)',
  [PERMISSIONS.STOCK_VIEW]: 'Stok mevcudu, hareketleri ve stok değerini görüntüle',
  [PERMISSIONS.STOCK_MANAGE]: 'Depo tanımları, minimum stok seviyesi, elle hareket (çıkış / fire / transfer), sayım, satış noktası → depo eşlemesi',
  [PERMISSIONS.ACCOUNTING_VIEW]: 'Cariler ve ekstre, kasa / banka hareketleri, çek / senet portföyü ve fişleri görüntüle',
  [PERMISSIONS.ACCOUNTING_MANAGE]: 'Tahsilat / ödeme / virman fişi gir, çek / senet işlemleri, cari kartı aç ve düzenle',
  [PERMISSIONS.ACCOUNTING_SETUP]: 'Kasa / banka tanımları, yöntem eşlemesi, başlangıç günü ve onay eşiği, açılış bakiyesi, fiş iptali',
  [PERMISSIONS.LEDGER_VIEW]: 'Hesap planı, yevmiye fişleri, mizan ve hesap ekstresini görüntüle',
  [PERMISSIONS.LEDGER_MANAGE]: 'Elle yevmiye fişi gir, fişlenmemiş hareketleri eşitle',
  [PERMISSIONS.LEDGER_SETUP]: 'Hesap planı ve otomatik fiş kuralları, dönem kilidi, yevmiye fişi iptali',
  [PERMISSIONS.INVOICES_VIEW]: "Faturalanacakları, faturaları, PDF'leri ve GİB durumunu görüntüle",
  [PERMISSIONS.INVOICES_ISSUE]: 'Folyo / etkinlik faturası kes (taslak, alıcı, kesim), e-belgeyi tekrar gönder',
  [PERMISSIONS.INVOICES_MANAGE]: 'Cariye serbest fatura kes, fatura iptali iste (onay kuyruğu)',
  [PERMISSIONS.INVOICES_SETUP]: 'Fatura ayarları: satıcı bilgileri, seriler, faturalama başlangıcı, vergi kodları, entegratör, test mükellefleri',
  [PERMISSIONS.NIGHT_AUDIT_VIEW]: 'Gün kapanışını ve günlük özeti görüntüle',
  [PERMISSIONS.NIGHT_AUDIT_CLOSE]: 'Günü kapat (night audit)',
  [PERMISSIONS.MAINTENANCE_VIEW]: 'Arıza / bakım taleplerini görüntüle',
  [PERMISSIONS.MAINTENANCE_OPERATE]: 'Arıza bileti aç, başla, çöz, fotoğraf ekle',
  [PERMISSIONS.MAINTENANCE_MANAGE]: 'Arıza atama / iptal, odayı arızaya alma, bakım planı',
  [PERMISSIONS.GUESTS_VIEW]: 'Misafir kartlarını görüntüle (CRM)',
  [PERMISSIONS.GUESTS_MANAGE]: 'Misafir kartı düzenle, tercih / not / etiket',
  [PERMISSIONS.GUESTS_MERGE]: 'Mükerrer misafir kartlarını birleştir',
  [PERMISSIONS.PRIVACY_VIEW]: 'KVKK başvurularını ve silme kayıtlarını gör',
  [PERMISSIONS.PRIVACY_MANAGE]: 'KVKK başvurusunu yanıtla, misafir verisini kalıcı sil, saklama sürelerini belirle',
  [PERMISSIONS.ASSETS_VIEW]: 'Demirbaşları, hareketlerini, amortisman tablosunu ve garanti listesini görüntüle',
  [PERMISSIONS.ASSETS_COUNT]: 'Demirbaş sayımında etiket okut',
  [PERMISSIONS.ASSETS_MANAGE]: 'Demirbaş kartı aç / düzelt, Excel ile yükle, taşı, zimmetle, etiket bas, sayım aç / kapat, tanımlar',
  [PERMISSIONS.ASSETS_FINANCE]: 'Yıl amortismanını kaydet / geri al, demirbaşı elden çıkar',
  [PERMISSIONS.EMPLOYEES_VIEW]: 'Personel listesini ve kartlarını görüntüle (ücret hariç)',
  [PERMISSIONS.EMPLOYEES_MANAGE]: 'Personel kartı ekle / düzenle, işten çıkış yap',
  [PERMISSIONS.PAYROLL_VIEW]: 'Ücretleri, bordroları, pusulaları ve çıktıları görüntüle',
  [PERMISSIONS.PAYROLL_MANAGE]: 'Ücret, puantaj, ek ödeme / kesinti, avans, icra, teşvik, servis payı; bordro hesapla ve onaya gönder',
  [PERMISSIONS.PAYROLL_PAY]: 'Maaş ve avans öde (kasa / banka)',
  [PERMISSIONS.PAYROLL_SETUP]: 'Bordro ayarları: yasal parametreler ve teyidi, kalem türleri, departmanlar, işyeri bilgileri',
  [PERMISSIONS.HR_VIEW]: 'İzinler ve bakiyeler, vardiya çizelgesi, günlük puantaj ve özlük belgelerini görüntüle',
  [PERMISSIONS.HR_MANAGE]: 'İzin onayla / iptal et, çizelge ve puantaj yaz, bordroya aktar, belge yükle, İK ayarları',
  [PERMISSIONS.HR_SELF]: 'Kendi izin talebini gir; kendi izinlerini, bakiyesini ve vardiyalarını gör',
  [PERMISSIONS.LOYALTY_VIEW]: 'Sadakat üyelerini, puan bakiyesini ve hareketlerini görüntüle',
  [PERMISSIONS.LOYALTY_REDEEM]: 'Folyoda puan kullan (indirim), misafiri sadakat programına üye yap',
  [PERMISSIONS.LOYALTY_MANAGE]: 'Sadakat programı ayarları ve seviyeler, elle puan düzeltmesi',
  [PERMISSIONS.KBS_VIEW]: 'KBS kimlik bildirimlerini ve mutabakatı görüntüle',
  [PERMISSIONS.KBS_SEND]: 'Hatalı KBS bildirimini tekrar gönder, elle bildirildi olarak işaretle',
  [PERMISSIONS.KBS_MANAGE]: 'KBS ayarları (tesis kodu, kullanıcı, parola, zorunlu alanlar) ve bağlantı denemesi',
  [PERMISSIONS.DEVICES_VIEW]: 'Donanım: cihazları, köprüleri ve kart / santral komutlarını görüntüle',
  [PERMISSIONS.DEVICES_OPERATE]: 'Misafire kart kopyala / yeniden kodla, rahatsız etmeyin ve uyandırma; yapılamayan komutu tekrar dene ya da elle yapıldı işaretle',
  [PERMISSIONS.DEVICES_MANAGE]: 'Donanım tanımları: kilit / santral / POS sistemi, bağlantı bilgileri, köprü anahtarı ve bağlantı denemesi',
  [PERMISSIONS.PAYMENT_GATEWAY_VIEW]: 'Sanal POS ödeme linklerini ve işlemlerini görüntüle',
  [PERMISSIONS.PAYMENT_GATEWAY_SEND]: 'Ödeme linki oluştur, misafire gönder, iptal et',
  [PERMISSIONS.PAYMENT_GATEWAY_SETUP]: 'Sanal POS ayarları: sağlayıcı, anahtarlar, widget ön ödemesi',
  [PERMISSIONS.REVIEWS_VIEW]: 'Misafir yorumlarını, AI etiketlerini ve trendi görüntüle',
  [PERMISSIONS.REVIEWS_REPLY]: 'Yoruma cevap taslağı yaz, cevaplandı olarak işaretle',
  [PERMISSIONS.REVIEWS_MANAGE]: 'Yorum ekle / dosyadan yükle, etiketi düzelt, sil, yeniden analiz et',
  [PERMISSIONS.GUEST_PORTAL_VIEW]: 'Online check-in\'leri ve pasaport fotoğraflarını gör, misafir portalı bağlantısını gör',
  [PERMISSIONS.GUEST_PORTAL_MANAGE]: 'Online check-in onayla / düzeltme iste; portal bağlantısı ver, iptal et, davet gönder',
  [PERMISSIONS.GUEST_PORTAL_SETUP]: 'Misafir portalı ayarları: davet ve açılış günleri, belge saklama süresi, metinler',
  [PERMISSIONS.SURVEYS_VIEW]: 'Anket cevaplarını, NPS raporunu, takipleri ve AI özetlerini gör',
  [PERMISSIONS.SURVEYS_FOLLOW_UP]: 'Düşük puan takibi: üstlen, görüşme / not yaz, kapat',
  [PERMISSIONS.SURVEYS_SETUP]: 'Anket soruları, gönderim ayarları ve yorum bağlantıları; AI dönem özeti iste',
  [PERMISSIONS.SPA_VIEW]: 'Spa takvimini, randevuları, dersleri ve raporu gör',
  [PERMISSIONS.SPA_BOOK]: 'Randevu aç, değiştir, tamamla, iptal et; derse kaydet; ücreti oda hesabına yaz',
  [PERMISSIONS.SPA_PAYMENT]: 'Spa kasasında tahsilat al; iade ve hatalı giriş iptali iste',
  [PERMISSIONS.SPA_SUPERVISE]: 'Randevu fiyatını elle belirle; geç iptal / gelmedi bedelini sil',
  [PERMISSIONS.SPA_SETUP]: 'Spa hizmetleri, terapistler, odalar, bloklar, ders programı ve ayarlar',
  [PERMISSIONS.CHANNEL_MANAGER_VIEW]: 'Kanalları, senkron logunu ve kanal rezervasyonlarını görüntüle',
  [PERMISSIONS.CHANNEL_MANAGER_MANAGE]: 'Kanal bağla, eşleştir, stop-sale koy, elle senkronla',
  [PERMISSIONS.INTEGRATIONS_VIEW]: 'API uygulamalarını, anahtar listesini, webhook aboneliklerini ve teslimat logunu görüntüle',
  [PERMISSIONS.INTEGRATIONS_MANAGE]: 'API uygulaması ve anahtarı oluştur / iptal et, webhook aboneliği kur, teslimatı yeniden gönder',
  [PERMISSIONS.CHAIN_VIEW]: 'Zincir panosunu, zincir raporunu ve zincirin otellerini görüntüle',
  [PERMISSIONS.CHAIN_MANAGE]: 'Zincir kur, yeni otel aç (ayar kopyasıyla), oteli zincire ekle / çıkar',
  [PERMISSIONS.CHAIN_USERS]: 'Zincirin kullanıcılarını yönet: otel erişimi ver / kaldır, zincirden kullanıcı aç',
  [PERMISSIONS.DORM_VIEW]: 'Yurt: öğrencileri, kayıtları, taksit durumunu, yoklamayı, giriş-çıkışı ve yemek listesini gör',
  [PERMISSIONS.DORM_ENROLL]: 'Yurt: öğrenci kartı ve veli, dönemlik kayıt, taksit planı, izin',
  [PERMISSIONS.DORM_ACCESS]: 'Yurt: kapıda kart okut, elle giriş-çıkış kaydet',
  [PERMISSIONS.DORM_MANAGE]: 'Yurt: oda ve yataklar, dönem ve ücretler, indirim, ayarlar',
  [PERMISSIONS.DORM_MEALS]: 'Yurt: haftalık yemek listesini düzenle',
  [PERMISSIONS.MARINA_VIEW]: 'Marina: iskele planını, tekneleri, sözleşmeleri, sayaç ve hizmet kayıtlarını gör',
  [PERMISSIONS.MARINA_CONTRACT]: 'Marina: tekne kartı ve bağlama sözleşmesi',
  [PERMISSIONS.MARINA_OPERATE]: 'Marina: sayaç oku, kara hizmeti siparişi ver ve tamamla (folyoya kalem)',
  [PERMISSIONS.MARINA_MANAGE]: 'Marina: iskele ve bağlama yerleri, tarifeler, hizmet listesi, ayar, indirim',
  [PERMISSIONS.APARTMENT_VIEW]: 'Apart: daireleri, kira sözleşmelerini, aylık dönemleri ve sayaç okumalarını gör',
  [PERMISSIONS.APARTMENT_LEASE]: 'Apart: kira sözleşmesi aç, sayaç oku (folyoya kalem)',
  [PERMISSIONS.APARTMENT_MANAGE]: 'Apart: daire bilgileri, sayaç fiyatları, otomatik döngü, döngüyü elle çalıştır',
  [PERMISSIONS.TIMESHARE_VIEW]: 'Devremülk: malikleri, hisseleri, haklar takvimini, takasları, puanları ve aidatları gör',
  [PERMISSIONS.TIMESHARE_OPERATE]: 'Devremülk: malik ve hisse kaydı, haftayı kiraya ver / geri al, takas talebi, puanla konaklama',
  [PERMISSIONS.TIMESHARE_MANAGE]: 'Devremülk: takas onayı, yıllık dağıtım, aidat tahakkuku, puan düzeltmesi, ayar',
  [PERMISSIONS.CLINIC_VIEW]: 'Klinik: randevu takvimini, hastaların idari kartını, tedavi planlarını ve hizmet / hekim listesini gör (klinik not hariç)',
  [PERMISSIONS.CLINIC_SCHEDULE]: 'Klinik: randevu aç / taşı / durumunu değiştir, hasta kartı ve KVKK onayı, plan kabulü, turizm paketi, seans / transfer',
  [PERMISSIONS.CLINIC_CLINICAL]: 'Klinik: sağlık verisini (alerji, ilaç, muayene notu) gör ve yaz, tedavi planı hazırla; her okuma erişim izine yazılır',
  [PERMISSIONS.CLINIC_MANAGE]: 'Klinik: hizmetler, hekimler ve çalışma saatleri, uzmanlık, cihaz, klinik ayarı (KVKK metni, saklama), veri imhası',
  [PERMISSIONS.ACTORS_VIEW]: 'Aktör panelini görüntüle',
  [PERMISSIONS.ACTORS_MANAGE]: 'Aktörleri aç / kapat',
});

/**
 * Matris ekranında izinlerin gruplandığı başlıklar. Satır=rol, sütun=izin
 * matrisi bu gruplara bölünerek okunur olur.
 */
export const PERMISSION_GROUPS = Object.freeze([
  { key: 'settings', label: 'Ayarlar', permissions: [PERMISSIONS.SETTINGS_VIEW, PERMISSIONS.SETTINGS_MANAGE] },
  {
    key: 'rooms',
    label: 'Odalar',
    permissions: [PERMISSIONS.ROOMS_VIEW, PERMISSIONS.ROOMS_MANAGE, PERMISSIONS.ROOMS_OPERATE],
  },
  {
    key: 'reservations',
    label: 'Rezervasyonlar',
    permissions: [PERMISSIONS.RESERVATIONS_VIEW, PERMISSIONS.RESERVATIONS_MANAGE, PERMISSIONS.RESERVATIONS_PRICE_OVERRIDE],
  },
  {
    key: 'stays',
    label: 'Giriş / çıkış',
    permissions: [PERMISSIONS.STAYS_VIEW, PERMISSIONS.STAYS_MANAGE, PERMISSIONS.STAYS_OPEN_BALANCE],
  },
  {
    key: 'guest',
    label: 'Misafir iletişimi',
    permissions: [
      PERMISSIONS.MESSAGES_VIEW,
      PERMISSIONS.MESSAGES_REPLY,
      PERMISSIONS.REQUESTS_VIEW,
      PERMISSIONS.REQUESTS_MANAGE,
    ],
  },
  {
    key: 'notifications',
    label: 'Bildirimler',
    permissions: [PERMISSIONS.NOTIFICATIONS_VIEW, PERMISSIONS.NOTIFICATIONS_MANAGE],
  },
  { key: 'approvals', label: 'Onaylar', permissions: [PERMISSIONS.APPROVALS_VIEW, PERMISSIONS.APPROVALS_DECIDE] },
  {
    key: 'admin',
    label: 'Yönetim',
    permissions: [PERMISSIONS.USERS_VIEW, PERMISSIONS.USERS_MANAGE, PERMISSIONS.ROLES_MANAGE],
  },
  { key: 'dashboard', label: 'Günlük durum', permissions: [PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.FORECAST_MANAGE] },
  {
    key: 'folios',
    label: 'Folyo',
    permissions: [PERMISSIONS.FOLIO_VIEW, PERMISSIONS.FOLIO_POST, PERMISSIONS.FOLIO_ADJUST],
  },
  {
    key: 'payments',
    label: 'Ödeme ve kasa',
    permissions: [PERMISSIONS.PAYMENT_RECEIVE, PERMISSIONS.PAYMENT_REFUND, PERMISSIONS.CASH_VIEW, PERMISSIONS.EXCHANGE_RATES_MANAGE],
  },
  {
    key: 'extras',
    label: 'Minibar ve çamaşır',
    permissions: [PERMISSIONS.EXTRAS_VIEW, PERMISSIONS.MINIBAR_POST, PERMISSIONS.LAUNDRY_POST, PERMISSIONS.EXTRAS_MANAGE],
  },
  {
    key: 'housekeeping',
    label: 'Kat hizmetleri',
    permissions: [
      PERMISSIONS.HOUSEKEEPING_VIEW,
      PERMISSIONS.HOUSEKEEPING_OPERATE,
      PERMISSIONS.HOUSEKEEPING_MANAGE,
      PERMISSIONS.HOUSEKEEPING_INSPECT,
    ],
  },
  {
    key: 'lost_items',
    label: 'Kayıp eşya',
    permissions: [PERMISSIONS.LOST_ITEMS_VIEW, PERMISSIONS.LOST_ITEMS_RECORD, PERMISSIONS.LOST_ITEMS_RELEASE, PERMISSIONS.LOST_ITEMS_MANAGE],
  },
  { key: 'reports', label: 'Raporlar', permissions: [PERMISSIONS.REPORTS_VIEW, PERMISSIONS.REPORTS_ASK] },
  { key: 'night_audit', label: 'Gün kapanış', permissions: [PERMISSIONS.NIGHT_AUDIT_VIEW, PERMISSIONS.NIGHT_AUDIT_CLOSE] },
  { key: 'maintenance', label: 'Teknik servis', permissions: [PERMISSIONS.MAINTENANCE_VIEW, PERMISSIONS.MAINTENANCE_OPERATE, PERMISSIONS.MAINTENANCE_MANAGE] },
  { key: 'guests', label: 'Misafir CRM', permissions: [PERMISSIONS.GUESTS_VIEW, PERMISSIONS.GUESTS_MANAGE, PERMISSIONS.GUESTS_MERGE] },
  { key: 'privacy', label: 'Kişisel veriler (KVKK)', permissions: [PERMISSIONS.PRIVACY_VIEW, PERMISSIONS.PRIVACY_MANAGE] },
  { key: 'budget', label: 'Bütçe', permissions: [PERMISSIONS.BUDGET_VIEW, PERMISSIONS.BUDGET_MANAGE, PERMISSIONS.BUDGET_APPROVE] },
  { key: 'agencies', label: 'Acente ve kontrat', permissions: [PERMISSIONS.AGENCIES_VIEW, PERMISSIONS.AGENCIES_MANAGE] },
  { key: 'sales', label: 'Satış CRM', permissions: [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_MANAGE] },
  { key: 'promotions', label: 'Promosyon ve kupon', permissions: [PERMISSIONS.PROMOTIONS_VIEW, PERMISSIONS.PROMOTIONS_MANAGE] },
  {
    key: 'banquet',
    label: 'Banket ve etkinlik',
    permissions: [PERMISSIONS.BANQUET_VIEW, PERMISSIONS.BANQUET_MANAGE, PERMISSIONS.BANQUET_SETUP, PERMISSIONS.BANQUET_PAYMENT],
  },
  {
    key: 'pos',
    label: 'Restoran POS ve menü',
    permissions: [PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_SUPERVISE, PERMISSIONS.POS_SETUP, PERMISSIONS.POS_REPORT],
  },
  { key: 'recipes', label: 'Reçete ve maliyet', permissions: [PERMISSIONS.RECIPES_VIEW, PERMISSIONS.RECIPES_MANAGE] },
  {
    key: 'purchasing',
    label: 'Satın alma',
    permissions: [PERMISSIONS.PURCHASING_VIEW, PERMISSIONS.PURCHASING_REQUEST, PERMISSIONS.PURCHASING_MANAGE, PERMISSIONS.PURCHASING_RECEIVE],
  },
  { key: 'stock', label: 'Stok ve depo', permissions: [PERMISSIONS.STOCK_VIEW, PERMISSIONS.STOCK_MANAGE] },
  { key: 'assets', label: 'Demirbaş', permissions: [PERMISSIONS.ASSETS_VIEW, PERMISSIONS.ASSETS_COUNT, PERMISSIONS.ASSETS_MANAGE, PERMISSIONS.ASSETS_FINANCE] },
  { key: 'accounting', label: 'Ön muhasebe', permissions: [PERMISSIONS.ACCOUNTING_VIEW, PERMISSIONS.ACCOUNTING_MANAGE, PERMISSIONS.ACCOUNTING_SETUP] },
  { key: 'ledger', label: 'Genel muhasebe', permissions: [PERMISSIONS.LEDGER_VIEW, PERMISSIONS.LEDGER_MANAGE, PERMISSIONS.LEDGER_SETUP] },
  { key: 'invoices', label: 'Fatura ve e-belge', permissions: [PERMISSIONS.INVOICES_VIEW, PERMISSIONS.INVOICES_ISSUE, PERMISSIONS.INVOICES_MANAGE, PERMISSIONS.INVOICES_SETUP] },
  { key: 'employees', label: 'Personel', permissions: [PERMISSIONS.EMPLOYEES_VIEW, PERMISSIONS.EMPLOYEES_MANAGE] },
  { key: 'payroll', label: 'Bordro', permissions: [PERMISSIONS.PAYROLL_VIEW, PERMISSIONS.PAYROLL_MANAGE, PERMISSIONS.PAYROLL_PAY, PERMISSIONS.PAYROLL_SETUP] },
  { key: 'hr', label: 'İK', permissions: [PERMISSIONS.HR_VIEW, PERMISSIONS.HR_MANAGE, PERMISSIONS.HR_SELF] },
  { key: 'loyalty', label: 'Sadakat programı', permissions: [PERMISSIONS.LOYALTY_VIEW, PERMISSIONS.LOYALTY_REDEEM, PERMISSIONS.LOYALTY_MANAGE] },
  { key: 'kbs', label: 'KBS kimlik bildirimi', permissions: [PERMISSIONS.KBS_VIEW, PERMISSIONS.KBS_SEND, PERMISSIONS.KBS_MANAGE] },
  { key: 'devices', label: 'Donanım (kilit, santral, POS cihazı)', permissions: [PERMISSIONS.DEVICES_VIEW, PERMISSIONS.DEVICES_OPERATE, PERMISSIONS.DEVICES_MANAGE] },
  { key: 'payment_gateway', label: 'Sanal POS', permissions: [PERMISSIONS.PAYMENT_GATEWAY_VIEW, PERMISSIONS.PAYMENT_GATEWAY_SEND, PERMISSIONS.PAYMENT_GATEWAY_SETUP] },
  { key: 'reviews', label: 'Misafir yorumları', permissions: [PERMISSIONS.REVIEWS_VIEW, PERMISSIONS.REVIEWS_REPLY, PERMISSIONS.REVIEWS_MANAGE] },
  { key: 'guest_portal', label: 'Misafir portalı ve online check-in', permissions: [PERMISSIONS.GUEST_PORTAL_VIEW, PERMISSIONS.GUEST_PORTAL_MANAGE, PERMISSIONS.GUEST_PORTAL_SETUP] },
  { key: 'surveys', label: 'Anket ve memnuniyet', permissions: [PERMISSIONS.SURVEYS_VIEW, PERMISSIONS.SURVEYS_FOLLOW_UP, PERMISSIONS.SURVEYS_SETUP] },
  { key: 'spa', label: 'Spa ve spor salonu', permissions: [PERMISSIONS.SPA_VIEW, PERMISSIONS.SPA_BOOK, PERMISSIONS.SPA_PAYMENT, PERMISSIONS.SPA_SUPERVISE, PERMISSIONS.SPA_SETUP] },
  {
    key: 'agency_bonus',
    label: 'Acente primi',
    permissions: [PERMISSIONS.AGENCY_BONUS_VIEW, PERMISSIONS.AGENCY_BONUS_MANAGE, PERMISSIONS.AGENCY_BONUS_PAY],
  },
  {
    key: 'channel_manager',
    label: 'Kanal yönetimi',
    permissions: [PERMISSIONS.CHANNEL_MANAGER_VIEW, PERMISSIONS.CHANNEL_MANAGER_MANAGE],
  },
  { key: 'integrations', label: 'Entegrasyon (API ve webhook)', permissions: [PERMISSIONS.INTEGRATIONS_VIEW, PERMISSIONS.INTEGRATIONS_MANAGE] },
  { key: 'chain', label: 'Zincir', permissions: [PERMISSIONS.CHAIN_VIEW, PERMISSIONS.CHAIN_MANAGE, PERMISSIONS.CHAIN_USERS] },
  {
    key: 'dormitory',
    label: 'Öğrenci yurdu',
    permissions: [PERMISSIONS.DORM_VIEW, PERMISSIONS.DORM_ENROLL, PERMISSIONS.DORM_ACCESS, PERMISSIONS.DORM_MANAGE, PERMISSIONS.DORM_MEALS],
  },
  {
    key: 'marina',
    label: 'Marina',
    permissions: [PERMISSIONS.MARINA_VIEW, PERMISSIONS.MARINA_CONTRACT, PERMISSIONS.MARINA_OPERATE, PERMISSIONS.MARINA_MANAGE],
  },
  { key: 'apartment', label: 'Apart / rezidans', permissions: [PERMISSIONS.APARTMENT_VIEW, PERMISSIONS.APARTMENT_LEASE, PERMISSIONS.APARTMENT_MANAGE] },
  { key: 'timeshare', label: 'Devremülk', permissions: [PERMISSIONS.TIMESHARE_VIEW, PERMISSIONS.TIMESHARE_OPERATE, PERMISSIONS.TIMESHARE_MANAGE] },
  { key: 'clinic', label: 'Klinik', permissions: [PERMISSIONS.CLINIC_VIEW, PERMISSIONS.CLINIC_SCHEDULE, PERMISSIONS.CLINIC_CLINICAL, PERMISSIONS.CLINIC_MANAGE] },
  { key: 'monitoring', label: 'İzleme', permissions: [PERMISSIONS.ACTIVITY_VIEW, PERMISSIONS.AUDIT_VIEW] },
  { key: 'actors', label: 'Aktörler', permissions: [PERMISSIONS.ACTORS_VIEW, PERMISSIONS.ACTORS_MANAGE] },
]);

/** Roller (Prisma `UserRole` enum'uyla birebir). */
export const ROLES = Object.freeze(['ADMIN', 'MANAGER', 'FRONT_DESK', 'HOUSEKEEPING', 'ACCOUNTING', 'FNB']);

/** Rollerin kullanıcıya gösterilen Türkçe adları. */
export const ROLE_LABELS = Object.freeze({
  ADMIN: 'Yönetici',
  MANAGER: 'Müdür',
  FRONT_DESK: 'Ön büro',
  HOUSEKEEPING: 'Kat hizmetleri',
  ACCOUNTING: 'Muhasebe',
  FNB: 'Yiyecek & İçecek',
});

/**
 * Varsayılan rol → izin eşlemesi. Bir otelin `RolePermission` tablosunda hiç
 * satırı yoksa çözüm buna düşer; matris kaydedilince DB kaynak olur.
 *
 * ADMIN listelenmez: kod her zaman ADMIN'e tüm izinleri verir (matris ekranından
 * kilitlenme koruması). Bu tablo diğer roller için başlangıç noktasıdır.
 */
export const DEFAULT_ROLE_PERMISSIONS = Object.freeze({
  ADMIN: PERMISSION_VALUES,
  MANAGER: Object.freeze([
    // KVKK (modül 71): başvuruya 30 günde cevap müdürün işidir.
    PERMISSIONS.PRIVACY_VIEW,
    PERMISSIONS.PRIVACY_MANAGE,
    // Sadakat (modül 56): program ayarı, düzeltme ve puan kullanımı.
    PERMISSIONS.LOYALTY_VIEW,
    PERMISSIONS.LOYALTY_REDEEM,
    PERMISSIONS.LOYALTY_MANAGE,
    PERMISSIONS.KBS_VIEW,
    PERMISSIONS.KBS_SEND,
    PERMISSIONS.KBS_MANAGE,
    // Donanım (modül 62): cihaz / köprü tanımları ve kart / santral işlemleri.
    PERMISSIONS.DEVICES_VIEW,
    PERMISSIONS.DEVICES_OPERATE,
    PERMISSIONS.DEVICES_MANAGE,
    PERMISSIONS.PAYMENT_GATEWAY_VIEW,
    PERMISSIONS.PAYMENT_GATEWAY_SEND,
    PERMISSIONS.PAYMENT_GATEWAY_SETUP,
    PERMISSIONS.REVIEWS_VIEW,
    PERMISSIONS.REVIEWS_REPLY,
    PERMISSIONS.REVIEWS_MANAGE,
    PERMISSIONS.SETTINGS_VIEW,
    PERMISSIONS.ROOMS_VIEW,
    PERMISSIONS.ROOMS_MANAGE,
    PERMISSIONS.ROOMS_OPERATE,
    PERMISSIONS.RESERVATIONS_VIEW,
    PERMISSIONS.RESERVATIONS_MANAGE,
    PERMISSIONS.RESERVATIONS_PRICE_OVERRIDE,
    PERMISSIONS.STAYS_VIEW,
    PERMISSIONS.STAYS_MANAGE,
    PERMISSIONS.STAYS_OPEN_BALANCE,
    PERMISSIONS.MESSAGES_VIEW,
    PERMISSIONS.MESSAGES_REPLY,
    PERMISSIONS.REQUESTS_VIEW,
    PERMISSIONS.REQUESTS_MANAGE,
    PERMISSIONS.NOTIFICATIONS_VIEW,
    PERMISSIONS.NOTIFICATIONS_MANAGE,
    PERMISSIONS.APPROVALS_VIEW,
    PERMISSIONS.APPROVALS_DECIDE,
    PERMISSIONS.USERS_VIEW,
    PERMISSIONS.ACTIVITY_VIEW,
    PERMISSIONS.AUDIT_VIEW,
    // Müdür aktörleri görür; açıp kapatmak (otomasyonu durdurmak) yöneticinin kararı.
    PERMISSIONS.ACTORS_VIEW,
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.FOLIO_VIEW,
    PERMISSIONS.FOLIO_POST,
    PERMISSIONS.FOLIO_ADJUST,
    PERMISSIONS.PAYMENT_RECEIVE,
    PERMISSIONS.PAYMENT_REFUND,
    PERMISSIONS.CASH_VIEW,
    PERMISSIONS.EXCHANGE_RATES_MANAGE,
    PERMISSIONS.EXTRAS_VIEW,
    PERMISSIONS.MINIBAR_POST,
    PERMISSIONS.LAUNDRY_POST,
    PERMISSIONS.EXTRAS_MANAGE,
    // Kat hizmetinin tüm akışı yöneticide: görev açar, dağıtır, kontrol eder.
    PERMISSIONS.HOUSEKEEPING_VIEW,
    PERMISSIONS.HOUSEKEEPING_OPERATE,
    PERMISSIONS.HOUSEKEEPING_MANAGE,
    PERMISSIONS.HOUSEKEEPING_INSPECT,
    PERMISSIONS.LOST_ITEMS_VIEW,
    PERMISSIONS.LOST_ITEMS_RECORD,
    PERMISSIONS.LOST_ITEMS_RELEASE,
    PERMISSIONS.LOST_ITEMS_MANAGE,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_ASK,
    PERMISSIONS.FORECAST_MANAGE,
    // Gün kapanışı (night audit) gece müdürünün / yönetimin işi.
    PERMISSIONS.NIGHT_AUDIT_VIEW,
    PERMISSIONS.NIGHT_AUDIT_CLOSE,
    // Teknik servisin tüm akışı yöneticide: bilet, atama, oda kapatma, bakım planı.
    PERMISSIONS.MAINTENANCE_VIEW,
    PERMISSIONS.MAINTENANCE_OPERATE,
    PERMISSIONS.MAINTENANCE_MANAGE,
    // Misafir CRM: kart, tercih, not, birleştirme.
    PERMISSIONS.GUESTS_VIEW,
    PERMISSIONS.GUESTS_MANAGE,
    PERMISSIONS.GUESTS_MERGE,
    // Bütçeyi müdür onaylar.
    PERMISSIONS.BUDGET_VIEW,
    PERMISSIONS.BUDGET_MANAGE,
    PERMISSIONS.BUDGET_APPROVE,
    // Acente sözleşmesi ve kontrat fiyatı ticari karar: müdürün.
    PERMISSIONS.AGENCIES_VIEW,
    PERMISSIONS.AGENCIES_MANAGE,
    PERMISSIONS.SALES_VIEW,
    PERMISSIONS.SALES_MANAGE,
    // İndirim kampanyası fiyat kararıdır: müdürün.
    PERMISSIONS.PROMOTIONS_VIEW,
    PERMISSIONS.PROMOTIONS_MANAGE,
    // Hangi kanalda hangi fiyattan satılacağı ticari karar: müdürün.
    PERMISSIONS.CHANNEL_MANAGER_VIEW,
    PERMISSIONS.CHANNEL_MANAGER_MANAGE,
    // Dış sistem bağlantıları (modül 61): müdür görür; anahtar açmak / abonelik kurmak (otelin verisini dışarı açmak) yöneticinin.
    PERMISSIONS.INTEGRATIONS_VIEW,
    // Zincir (modül 63): müdür kendi otelinin ve erişimi olan otellerin zincir rakamlarını görür; otel açmak / kişilere
    // otel erişimi vermek yöneticinin.
    PERMISSIONS.CHAIN_VIEW,
    // Acente hedef primi ticari söz: kuralı ve hak edişi müdür hazırlar; onayı (dört göz) başka
    // bir yetkili verir. Ödeme işaretini muhasebe yapar ama müdür de yapabilir (küçük otel).
    PERMISSIONS.AGENCY_BONUS_VIEW,
    PERMISSIONS.AGENCY_BONUS_MANAGE,
    PERMISSIONS.AGENCY_BONUS_PAY,
    // Satış / banket müdürlüğü: etkinlik satışı, salon ve fiyat tanımları, tahsilat.
    PERMISSIONS.BANQUET_VIEW,
    PERMISSIONS.BANQUET_MANAGE,
    PERMISSIONS.BANQUET_SETUP,
    PERMISSIONS.BANQUET_PAYMENT,
    // F&B müdürlüğü: servis, ikram / indirim / iptal yetkisi, menü ve fiyat, vardiya raporları.
    PERMISSIONS.POS_OPERATE,
    PERMISSIONS.POS_SUPERVISE,
    PERMISSIONS.POS_SETUP,
    PERMISSIONS.POS_REPORT,
    // Reçete ve maliyet F&B müdürlüğünün (şef reçeteyi yazar; matristen F&B'ye açılabilir).
    PERMISSIONS.RECIPES_VIEW,
    PERMISSIONS.RECIPES_MANAGE,
    // Satın alma müdürün: talep, teklif turu, kazanan seçimi, mal kabul; eşik üstü siparişi başka yetkili onaylar.
    PERMISSIONS.PURCHASING_VIEW,
    PERMISSIONS.PURCHASING_REQUEST,
    PERMISSIONS.PURCHASING_MANAGE,
    PERMISSIONS.PURCHASING_RECEIVE,
    PERMISSIONS.STOCK_VIEW,
    PERMISSIONS.STOCK_MANAGE,
    // Demirbaş sicili, sayım ve amortisman: müdür hepsini görür ve yapar.
    PERMISSIONS.ASSETS_VIEW,
    PERMISSIONS.ASSETS_COUNT,
    PERMISSIONS.ASSETS_MANAGE,
    PERMISSIONS.ASSETS_FINANCE,
    // Ön muhasebe müdürün de işi (küçük otel); eşik üstü ödeme fişini başka bir yetkili onaylar.
    PERMISSIONS.ACCOUNTING_VIEW,
    PERMISSIONS.ACCOUNTING_MANAGE,
    PERMISSIONS.ACCOUNTING_SETUP,
    // Genel muhasebe (modül 48): müdür mizanı görür, elle fiş girebilir; hesap planı ve kurallar da onun (küçük otel).
    PERMISSIONS.LEDGER_VIEW,
    PERMISSIONS.LEDGER_MANAGE,
    PERMISSIONS.LEDGER_SETUP,
    // Fatura müdürün: ayarlar ve serbest fatura dahil; iptali başka bir yetkili onaylar.
    PERMISSIONS.INVOICES_VIEW,
    PERMISSIONS.INVOICES_ISSUE,
    PERMISSIONS.INVOICES_MANAGE,
    PERMISSIONS.INVOICES_SETUP,
    // Personel listesini müdür görür; ücret ve bordro muhasebenin (bordronun onayı başka bir yetkilinin).
    PERMISSIONS.EMPLOYEES_VIEW,
    // İK (modül 52): müdür izin onaylar, çizelge ve puantajı yönetir; kendi izni de olabilir.
    PERMISSIONS.HR_VIEW,
    PERMISSIONS.HR_MANAGE,
    PERMISSIONS.HR_SELF,
    // Misafir portalı ve online check-in (modül 53): ayarlar dahil.
    PERMISSIONS.GUEST_PORTAL_VIEW,
    PERMISSIONS.GUEST_PORTAL_MANAGE,
    PERMISSIONS.GUEST_PORTAL_SETUP,
    // Anket ve memnuniyet (modül 55): tasarım, ayar ve AI özeti dahil.
    PERMISSIONS.SURVEYS_VIEW,
    PERMISSIONS.SURVEYS_FOLLOW_UP,
    PERMISSIONS.SURVEYS_SETUP,
    // Spa ve spor salonu (modül 57): tanımlar, ayar, fiyat / bedel kararı dahil; iade ve ödeme iptalini başka bir yetkili onaylar.
    PERMISSIONS.SPA_VIEW,
    PERMISSIONS.SPA_BOOK,
    PERMISSIONS.SPA_PAYMENT,
    PERMISSIONS.SPA_SUPERVISE,
    PERMISSIONS.SPA_SETUP,
    // Öğrenci yurdu (modül 65): yurt müdürü her şeyi yapar (oda / yatak, dönem ücreti, indirim, ayar dahil).
    PERMISSIONS.DORM_VIEW,
    PERMISSIONS.DORM_ENROLL,
    PERMISSIONS.DORM_ACCESS,
    PERMISSIONS.DORM_MANAGE,
    PERMISSIONS.DORM_MEALS,
    // Marina (modül 67): marina müdürü her şeyi yapar (iskele, tarife, hizmet listesi, indirim dahil).
    PERMISSIONS.MARINA_VIEW,
    PERMISSIONS.MARINA_CONTRACT,
    PERMISSIONS.MARINA_OPERATE,
    PERMISSIONS.MARINA_MANAGE,
    // Apart (modül 64): müdür her şeyi yapar.
    PERMISSIONS.APARTMENT_VIEW,
    PERMISSIONS.APARTMENT_LEASE,
    PERMISSIONS.APARTMENT_MANAGE,
    // Devremülk (modül 66): müdür her şeyi yapar.
    PERMISSIONS.TIMESHARE_VIEW,
    PERMISSIONS.TIMESHARE_OPERATE,
    PERMISSIONS.TIMESHARE_MANAGE,
    // Klinik (modül 68): müdür her şeyi yapar (klinik veri dahil; hekimin rolüne `clinic.clinical` matristen verilir).
    PERMISSIONS.CLINIC_VIEW,
    PERMISSIONS.CLINIC_SCHEDULE,
    PERMISSIONS.CLINIC_CLINICAL,
    PERMISSIONS.CLINIC_MANAGE,
  ]),
  FRONT_DESK: Object.freeze([
    // Apart (modül 64): sözleşme açar, sayaç okur.
    PERMISSIONS.APARTMENT_VIEW,
    PERMISSIONS.APARTMENT_LEASE,
    // Devremülk (modül 66): malik / hisse kaydı, kiraya verme, takas talebi, puanla konaklama.
    PERMISSIONS.TIMESHARE_VIEW,
    PERMISSIONS.TIMESHARE_OPERATE,
    // Klinik (modül 68): sekreterya randevu ve hasta kartını yönetir; klinik notları görmez.
    PERMISSIONS.CLINIC_VIEW,
    PERMISSIONS.CLINIC_SCHEDULE,
    // Sadakat (modül 56): misafirin puanını görür, folyoda kullanır, üye yapar.
    PERMISSIONS.KBS_VIEW,
    PERMISSIONS.KBS_SEND,
    // Donanım (modül 62): misafire kart kopyala / yeniden kodla, uyandırma; yapılamayan kart / hat işini tekrar dener.
    PERMISSIONS.DEVICES_VIEW,
    PERMISSIONS.DEVICES_OPERATE,
    PERMISSIONS.PAYMENT_GATEWAY_VIEW,
    PERMISSIONS.PAYMENT_GATEWAY_SEND,
    PERMISSIONS.REVIEWS_VIEW,
    PERMISSIONS.REVIEWS_REPLY,
    PERMISSIONS.LOYALTY_VIEW,
    PERMISSIONS.LOYALTY_REDEEM,
    // İK (modül 52): kendi izin talebi, bakiyesi ve vardiyası.
    PERMISSIONS.HR_SELF,
    PERMISSIONS.ROOMS_VIEW,
    PERMISSIONS.ROOMS_OPERATE,
    PERMISSIONS.RESERVATIONS_VIEW,
    PERMISSIONS.RESERVATIONS_MANAGE,
    PERMISSIONS.SALES_VIEW,
    PERMISSIONS.SALES_MANAGE,
    PERMISSIONS.STAYS_VIEW,
    PERMISSIONS.STAYS_MANAGE,
    PERMISSIONS.MESSAGES_VIEW,
    PERMISSIONS.MESSAGES_REPLY,
    PERMISSIONS.REQUESTS_VIEW,
    PERMISSIONS.REQUESTS_MANAGE,
    PERMISSIONS.NOTIFICATIONS_VIEW,
    // Resepsiyon hesabı görür, harcama işler; indirim ve yeniden açma yönetimde.
    PERMISSIONS.FOLIO_VIEW,
    PERMISSIONS.FOLIO_POST,
    // Tahsilat ve kendi kasası resepsiyonun işi; iade / iptal isteyebilir (onaylayamaz).
    PERMISSIONS.PAYMENT_RECEIVE,
    PERMISSIONS.PAYMENT_REFUND,
    PERMISSIONS.CASH_VIEW,
    // Resepsiyon misafirin çamaşırını alır, çıkışta minibarı sorar.
    PERMISSIONS.EXTRAS_VIEW,
    PERMISSIONS.MINIBAR_POST,
    PERMISSIONS.LAUNDRY_POST,
    // Misafir eşyasını resepsiyona sorar: eşleştirme, iletişim ve teslim resepsiyonda.
    PERMISSIONS.LOST_ITEMS_VIEW,
    PERMISSIONS.LOST_ITEMS_RECORD,
    PERMISSIONS.LOST_ITEMS_RELEASE,
    // Resepsiyon odanın temizlik kuyruğunu görür ("104 ne zaman hazır olur?").
    PERMISSIONS.HOUSEKEEPING_VIEW,
    // Resepsiyon salon takvimini görür (bugün balo salonunda ne var) ve depozito alabilir.
    PERMISSIONS.BANQUET_VIEW,
    PERMISSIONS.BANQUET_PAYMENT,
    // Çıkışta folyonun faturasını resepsiyon keser (alıcı bilgisi masada alınır); serbest fatura ve iptal muhasebede.
    PERMISSIONS.INVOICES_VIEW,
    PERMISSIONS.INVOICES_ISSUE,
    // Online check-in'i girişten önce resepsiyon inceler (belgeyi görür, onaylar ya da düzeltme ister); bağlantıyı verir.
    PERMISSIONS.GUEST_PORTAL_VIEW,
    PERMISSIONS.GUEST_PORTAL_MANAGE,
    // İçerideki misafirin düşük ara anketi resepsiyona düşer: görür, ilgilenir, kapatır.
    PERMISSIONS.SURVEYS_VIEW,
    PERMISSIONS.SURVEYS_FOLLOW_UP,
    // Resepsiyon / concierge misafir adına spa randevusu alır ve takvimi görür; tahsilat spa kasasında.
    PERMISSIONS.SPA_VIEW,
    PERMISSIONS.SPA_BOOK,
    // Gece vardiyasında günü resepsiyon kapatır (night audit).
    PERMISSIONS.NIGHT_AUDIT_VIEW,
    PERMISSIONS.NIGHT_AUDIT_CLOSE,
    // Resepsiyon arızayı görür ve bilet açar (teknisyene gider).
    PERMISSIONS.MAINTENANCE_VIEW,
    PERMISSIONS.MAINTENANCE_OPERATE,
    // Misafir kartı resepsiyonun işi: tercih, not, mükerrer birleştirme.
    PERMISSIONS.GUESTS_VIEW,
    PERMISSIONS.GUESTS_MANAGE,
    PERMISSIONS.GUESTS_MERGE,
    // Yurtta ön büro: öğrenci kaydı, veli, izin ve kapı; ücret / indirim / oda tanımı müdürün.
    PERMISSIONS.DORM_VIEW,
    PERMISSIONS.DORM_ENROLL,
    PERMISSIONS.DORM_ACCESS,
    // Marinada ofis: tekne kartı, sözleşme, sayaç ve hizmet; tarife / iskele / indirim müdürün.
    PERMISSIONS.MARINA_VIEW,
    PERMISSIONS.MARINA_CONTRACT,
    PERMISSIONS.MARINA_OPERATE,
  ]),
  HOUSEKEEPING: Object.freeze([
    // İK (modül 52): kendi izin talebi, bakiyesi ve vardiyası.
    PERMISSIONS.HR_SELF,
    // Marinada iskele görevlisi (marinero): planı görür, sayaç okur, kara hizmetini yapar.
    PERMISSIONS.MARINA_VIEW,
    PERMISSIONS.MARINA_OPERATE,
    PERMISSIONS.ROOMS_VIEW,
    PERMISSIONS.ROOMS_OPERATE,
    // Gidecekler listesi: hangi oda bugün boşalacak (temizlik sırası).
    PERMISSIONS.STAYS_VIEW,
    PERMISSIONS.REQUESTS_VIEW,
    PERMISSIONS.REQUESTS_MANAGE,
    // Kat hizmetinin kendi modülü (14): görevli başlatır/bitirir; kat şefi aynı
    // rolde — görev açma, dağıtma ve kontrol varsayılan açık, dört göz kuralı
    // kişinin kendi temizliğini onaylamasını zaten engelliyor. Oteli isterse
    // rol matrisinden şef ve görevliyi ayırır.
    PERMISSIONS.HOUSEKEEPING_VIEW,
    PERMISSIONS.HOUSEKEEPING_OPERATE,
    PERMISSIONS.HOUSEKEEPING_MANAGE,
    PERMISSIONS.HOUSEKEEPING_INSPECT,
    // Minibar sayımı ve çamaşırhane kat hizmetlerinin işi; fiyat listesi yönetimde.
    PERMISSIONS.EXTRAS_VIEW,
    PERMISSIONS.MINIBAR_POST,
    PERMISSIONS.LAUNDRY_POST,
    // Eşyayı en çok oda temizliğinde kat görevlisi bulur; sahibine teslim resepsiyonun işi.
    PERMISSIONS.LOST_ITEMS_VIEW,
    PERMISSIONS.LOST_ITEMS_RECORD,
    // Arızayı temizlikte görür ve bilet açar / teknisyense çözer.
    PERMISSIONS.MAINTENANCE_VIEW,
    PERMISSIONS.MAINTENANCE_OPERATE,
  ]),
  ACCOUNTING: Object.freeze([
    PERMISSIONS.APARTMENT_VIEW,
    // Devremülk (modül 66): aidat ve malik carilerini izler.
    PERMISSIONS.TIMESHARE_VIEW,
    // Klinik (modül 68): plan tutarlarını ve hesapları izler (klinik veri yok).
    PERMISSIONS.CLINIC_VIEW,
    PERMISSIONS.PAYMENT_GATEWAY_VIEW,
    // Sadakat (modül 56): puan yükümlülüğünü ve indirimleri izler.
    PERMISSIONS.LOYALTY_VIEW,
    PERMISSIONS.SETTINGS_VIEW,
    PERMISSIONS.ROOMS_VIEW,
    PERMISSIONS.STAYS_VIEW,
    PERMISSIONS.NOTIFICATIONS_VIEW,
    PERMISSIONS.APPROVALS_VIEW,
    // Gelir ve ADR muhasebenin günlük işi.
    PERMISSIONS.DASHBOARD_VIEW,
    // Hesap düzeltmesi, açık bakiye takibi muhasebenin işi.
    PERMISSIONS.FOLIO_VIEW,
    PERMISSIONS.FOLIO_POST,
    PERMISSIONS.FOLIO_ADJUST,
    // Tahsilat, kasa mutabakatı ve günlük kur muhasebenin işi.
    PERMISSIONS.PAYMENT_RECEIVE,
    PERMISSIONS.PAYMENT_REFUND,
    PERMISSIONS.CASH_VIEW,
    PERMISSIONS.EXCHANGE_RATES_MANAGE,
    // Ek hizmet geliri ve fiyat listesi muhasebenin de işi.
    PERMISSIONS.EXTRAS_VIEW,
    PERMISSIONS.EXTRAS_MANAGE,
    // Gelir raporları muhasebenin aylık işi.
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_ASK,
    // Bütçeyi muhasebe hazırlar ve gerçekleşen giderleri girer; onay müdürün.
    PERMISSIONS.BUDGET_VIEW,
    PERMISSIONS.BUDGET_MANAGE,
    // Acente carisi ve komisyon muhasebenin takibi; kontratı düzenlemez.
    PERMISSIONS.AGENCIES_VIEW,
    // Verilen indirimin geliri ne kadar düşürdüğünü muhasebe izler; promosyonu düzenlemez.
    PERMISSIONS.PROMOTIONS_VIEW,
    // Acente priminin hak edişini muhasebe izler ve ödendi işaretler; kuralı düzenlemez.
    PERMISSIONS.AGENCY_BONUS_VIEW,
    PERMISSIONS.AGENCY_BONUS_PAY,
    // Etkinlik tahsilatı, depozito takibi ve proforma muhasebenin işi; satışı düzenlemez.
    PERMISSIONS.BANQUET_VIEW,
    PERMISSIONS.BANQUET_PAYMENT,
    // Restoran vardiya kasası ve adisyonları muhasebe izler; servis yapmaz.
    PERMISSIONS.POS_REPORT,
    // Spa gelirini, açık bakiyeleri ve kasa hareketlerini muhasebe izler; randevu almaz.
    PERMISSIONS.SPA_VIEW,
    // Maliyet kontrolü: reçete maliyeti ve gıda maliyeti yüzdesini izler; reçeteyi düzenlemez.
    PERMISSIONS.RECIPES_VIEW,
    // Satın alma taleplerini ve siparişleri izler (tedarikçi borcu 47'de); stok değeri muhasebenin işi.
    PERMISSIONS.PURCHASING_VIEW,
    PERMISSIONS.STOCK_VIEW,
    // Cari, kasa, banka, çek / senet ve fişler muhasebenin işi; kasa / banka tanımı, açılış bakiyesi ve fiş iptali müdürün.
    PERMISSIONS.ACCOUNTING_VIEW,
    PERMISSIONS.ACCOUNTING_MANAGE,
    // Genel muhasebe muhasebecinin asıl işi: hesap planı, fiş kuralları, yevmiye, mizan, dönem kilidi.
    PERMISSIONS.LEDGER_VIEW,
    PERMISSIONS.LEDGER_MANAGE,
    PERMISSIONS.LEDGER_SETUP,
    // Faturalar ve e-belge takibi muhasebenin işi; fatura ayarları müdürün.
    PERMISSIONS.INVOICES_VIEW,
    PERMISSIONS.INVOICES_ISSUE,
    PERMISSIONS.INVOICES_MANAGE,
    // Personel ve bordro muhasebenin işi: kart, puantaj, hesap, ödeme; yasal parametre teyidi yöneticinin.
    PERMISSIONS.EMPLOYEES_VIEW,
    PERMISSIONS.EMPLOYEES_MANAGE,
    PERMISSIONS.PAYROLL_VIEW,
    PERMISSIONS.PAYROLL_MANAGE,
    PERMISSIONS.PAYROLL_PAY,
    // İK (modül 52): küçük otelde izin, puantaj ve özlük muhasebenin işi; bordroya aktarımı da o yapar.
    PERMISSIONS.HR_VIEW,
    PERMISSIONS.HR_MANAGE,
    PERMISSIONS.HR_SELF,
    // Demirbaş sicili ve amortisman muhasebenin işi (sabit kıymet defteri); sayımı da yürütür.
    PERMISSIONS.ASSETS_VIEW,
    PERMISSIONS.ASSETS_COUNT,
    PERMISSIONS.ASSETS_MANAGE,
    PERMISSIONS.ASSETS_FINANCE,
    // Yurtta taksit takibi muhasebenin işi (tahsilat folyodan / kasadan).
    PERMISSIONS.DORM_VIEW,
    // Marinada sözleşme ve folyo kalemlerini muhasebe izler.
    PERMISSIONS.MARINA_VIEW,
  ]),
  FNB: Object.freeze([
    // İK (modül 52): kendi izin talebi, bakiyesi ve vardiyası.
    PERMISSIONS.HR_SELF,
    // Yurtta yemek listesini mutfak hazırlar.
    PERMISSIONS.DORM_MEALS,
    PERMISSIONS.ROOMS_VIEW,
    // Mutfak ve servis etkinlik programını, kişi sayısını ve menü kalemlerini görür.
    PERMISSIONS.BANQUET_VIEW,
    PERMISSIONS.REQUESTS_VIEW,
    PERMISSIONS.REQUESTS_MANAGE,
    // Restoranda / havuz barında unutulan eşyayı kaydeder.
    PERMISSIONS.LOST_ITEMS_VIEW,
    PERMISSIONS.LOST_ITEMS_RECORD,
    // Garson: vardiya, adisyon, sipariş, ödeme, odaya yaz. İkram / indirim / iptal şef garson
    // yetkisidir (`pos.supervise`); otel rol matrisinden F&B'ye açabilir.
    PERMISSIONS.POS_OPERATE,
    // Mutfak reçeteyi okuyarak pişirir, banket malzemesini talep eder. Reçete düzenlemek
    // (`recipes.manage`) müdürde; otel şef için matristen açar.
    PERMISSIONS.RECIPES_VIEW,
    PERMISSIONS.PURCHASING_VIEW,
    PERMISSIONS.PURCHASING_REQUEST,
    // Mutfak / ambar malı teslim alır ve stoğu görür; tedarikçi seçimi ve sipariş müdürde.
    PERMISSIONS.PURCHASING_RECEIVE,
    PERMISSIONS.STOCK_VIEW,
  ]),
});

/**
 * Bir rolün varsayılan izinleri (salt okuma yardımcı). Bilinmeyen rol → boş.
 * @param {string | null | undefined} role
 * @returns {readonly string[]}
 */
export function defaultPermissionsForRole(role) {
  return DEFAULT_ROLE_PERMISSIONS[role] ?? [];
}

/**
 * Dikey paketler (GOREVLER §10): aynı çekirdeğin (oda, rezervasyon, folyo, kasa, fatura, KBS) başka işletme türlerine
 * uyarlanması. Bir tesisin **tek** türü vardır (`Hotel.vertical`); tür yalnız ekranları ve adlandırmayı değiştirir, veri
 * modeli aynıdır. Her paketin bildirgesi (manifest) buradadır: adı, menü bölümü, çekirdek kavramların yeni adları.
 *
 * Yeni bir paket (64 apart, 66 devremülk, 67 marina, 68 klinik) buraya kendi girdisini ekler; Prisma `HotelVertical`
 * enum'una aynı değer migration ile eklenir. Bu dosya tarayıcıda da çalışır.
 */

export const HOTEL_VERTICALS = Object.freeze(['HOTEL', 'DORMITORY', 'MARINA', 'APARTMENT', 'TIMESHARE', 'CLINIC']);

export const HOTEL_VERTICAL_LABELS = Object.freeze({
  HOTEL: 'Otel',
  DORMITORY: 'Öğrenci yurdu',
  MARINA: 'Marina',
  APARTMENT: 'Apart / rezidans',
  TIMESHARE: 'Devremülk',
  CLINIC: 'Klinik',
});

export const HOTEL_VERTICAL_HINTS = Object.freeze({
  HOTEL: 'Konaklama tesisi: oda, rezervasyon, ön büro.',
  DORMITORY:
    'Yatak bazında öğrenci yurdu: odalar yataklara bölünür, öğrenci kartı (okul, veli), dönemlik kayıt ve taksit, ' +
    'giriş-çıkış ve yoklama, haftalık yemek listesi. Rezervasyon, folyo, kasa, fatura ve KBS aynen çalışır.',
  MARINA:
    'Yat limanı: iskeleler ve bağlama yerleri (boy / en sınırı), tekne kartı, günlük / aylık / sezonluk bağlama sözleşmesi ' +
    '(metre başına tarife), iskele planı, elektrik / su sayacı ve kara hizmetleri folyoya. Rezervasyon, folyo, kasa ve fatura aynen çalışır.',
  APARTMENT:
    'Uzun dönem kiralık daireler: daire bilgileri, en çok 12 aylık kira sözleşmesi (kira ay ay), her ay aidat + sayaç ve ' +
    'kiracının carisine aktarılıp faturalanan aylık dönem, kiracı portalı. Rezervasyon, folyo, kasa, fatura ve KBS aynen çalışır.',
  TIMESHARE:
    'Devremülk tesisi: malik kartı, hisse (daire + yılın haftası, sezon sınıfı), her yıl malikin haftasına 0 TL rezervasyon, ' +
    'kiralama havuzu (gelir payı malikin carisine), tesis içi hafta takası (onaylı), isteğe bağlı puan / kulüp sistemi, yıllık aidat ' +
    've gecikme engeli, malik portalı. Rezervasyon, folyo, kasa, fatura ve KBS aynen çalışır.',
  CLINIC:
    'Ayakta tedavi + sağlık turizmi (muayenehane, poliklinik, diş, estetik, fizik tedavi): muayene odaları / yataklar, hasta ' +
    'kartı (klinik bilgi şifreli, KVKK onayı ve erişim izi), hekim takvimi ve randevu, tedavi planı (teklif → kabul → depozito ' +
    '→ seanslar), sağlık turizminde konaklama + transfer. Folyo, ödeme ve fatura aynen çalışır. Medula / e-Nabız bağlantısı yok.',
});

/**
 * Paket bildirgeleri.
 *
 * - `navSection`: türe özgü menü bölümünün kimliği (`layout/navigation.js`'te `verticals` taşıyan bölüm).
 * - `navLabels`: çekirdek menü maddelerinin bu türdeki adı (yol → ad). Ekran içerikleri çekirdeğin adlandırmasıyla kalır;
 *   menü, konum satırı ve kısayollar yeni adı gösterir.
 * - `unit` / `units`: satılan birimin adı (otelde oda, yurtta yatak).
 * - `chargeLabel`: gün kapanışının folyoya yazdığı gecelik ücret kaleminin adı ("Oda ücreti · 12.12.2026 gecesi").
 * - `skipsStayoverCleaning`: konaklayan birimler için günlük temizlik görevi açılmaz (yurtta oda öğrencinindir; yatak
 *   başına günlük görev kat hizmetlerini boğar; marinada bağlı teknenin yeri temizlenmez). Ayrılışta görev yine açılır:
 *   yurtta oda hazırlığı, marinada yer kontrolü (halat, usturmaça, enerji kutusu).
 */
export const VERTICAL_MANIFESTS = Object.freeze({
  HOTEL: Object.freeze({
    navSection: null,
    navLabels: Object.freeze({}),
    unit: 'Oda',
    units: 'Odalar',
    chargeLabel: 'Oda ücreti',
    skipsStayoverCleaning: false,
  }),
  DORMITORY: Object.freeze({
    navSection: 'dormitory',
    navLabels: Object.freeze({
      '/odalar': 'Yataklar',
      '/oda-plani': 'Yatak planı',
    }),
    unit: 'Yatak',
    units: 'Yataklar',
    chargeLabel: 'Yurt ücreti',
    skipsStayoverCleaning: true,
  }),
  MARINA: Object.freeze({
    navSection: 'marina',
    navLabels: Object.freeze({
      '/odalar': 'Bağlama yerleri',
      '/oda-plani': 'Bağlama takvimi',
    }),
    unit: 'Bağlama yeri',
    units: 'Bağlama yerleri',
    chargeLabel: 'Bağlama ücreti',
    skipsStayoverCleaning: true,
  }),
  APARTMENT: Object.freeze({
    navSection: 'apartment',
    navLabels: Object.freeze({
      '/odalar': 'Daireler',
      '/oda-plani': 'Daire takvimi',
    }),
    unit: 'Daire',
    units: 'Daireler',
    chargeLabel: 'Kira',
    skipsStayoverCleaning: true,
  }),
  TIMESHARE: Object.freeze({
    navSection: 'timeshare',
    navLabels: Object.freeze({
      '/odalar': 'Daireler',
      '/oda-plani': 'Daire takvimi',
    }),
    unit: 'Daire',
    units: 'Daireler',
    chargeLabel: 'Konaklama',
    skipsStayoverCleaning: false,
  }),
  CLINIC: Object.freeze({
    navSection: 'clinic',
    navLabels: Object.freeze({
      '/odalar': 'Muayene odaları',
      '/oda-plani': 'Oda / yatak planı',
    }),
    unit: 'Oda',
    units: 'Muayene odaları',
    chargeLabel: 'Hizmet bedeli',
    skipsStayoverCleaning: true,
  }),
});

/**
 * Bir türün bildirgesi; bilinmeyen / boş tür otel sayılır.
 * @param {string | null | undefined} vertical
 */
export function verticalManifest(vertical) {
  return VERTICAL_MANIFESTS[vertical ?? 'HOTEL'] ?? VERTICAL_MANIFESTS.HOTEL;
}

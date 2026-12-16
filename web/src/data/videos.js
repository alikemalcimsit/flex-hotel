/**
 * FlexHotel tanıtım videoları (FlexHotel sayfasındaki "Tanıtım" bölümü).
 *
 * Dosyalar `public/videolar/<slug>.mp4` ve kapakları `<slug>.jpg`. Videolar
 * depoya girmez (toplam ~300 MB, bkz. .gitignore); sunucuya ayrıca kopyalanır.
 * Kapaklar küçük olduğu için depoda. Süre saniye cinsinden (dosyanın süresi, aşağı yuvarlanmış: oynatıcının
 * gösterdiğiyle aynı olsun), oynatıcı yüklenmeden listede gösterilebilsin diye burada.
 */
export const VIDEO_DIR = '/videolar'

/** Bölümler; sırası sayfadaki sekmelerin ve "sıradaki video"nun sırası. */
export const CATEGORIES = [
  { key: 'genel', label: 'Genel bakış' },
  { key: 'on-buro', label: 'Ön büro ve satış' },
  { key: 'operasyon', label: 'Misafir ve operasyon' },
  { key: 'yonetim', label: 'Finans ve yönetim' },
  { key: 'kisa', label: 'Kısa videolar', note: 'Telefon için dikey, yarım dakikalık' },
  { key: 'english', label: 'In English', note: 'İngilizce anlatım, İngilizce ekranlar' },
]

/** `vertical`: 9:16 kısa video (sosyal medya). `lang`: Türkçe değilse başlık/özet dili (ekran okuyucu için). Liste bölüm sırasıyla dizili olmalı (bkz. videos.test.js). */
export const VIDEOS = [
  { category: 'genel', slug: '00-flexhotel-nedir', title: 'FlexHotel nedir?', summary: 'Otelin tamamı tek yazılımda: ön büro, satış, restoran, muhasebe ve misafir aynı veriden.', seconds: 125 },
  { category: 'genel', slug: '14-misafirin-yolculugu', title: 'Bir misafirin yolculuğu', summary: 'Gece gelen bir mesajdan çıkıştaki faturaya, bir misafirin otelinizdeki bütün yolculuğu.', seconds: 101 },
  { category: 'genel', slug: '15-otel-sahibi', title: 'Otel sahibine', summary: 'Bugün ne kazandık, kasada ne var, kim neyi değiştirdi? Otel sahibinin soruları tek ekranda.', seconds: 72 },
  { category: 'genel', slug: '17-eskiden-simdi', title: 'Eskiden ve şimdi', summary: 'Aynı otelin aynı günü: bir telefon, kâğıt ve Excel ile, bir de FlexHotel ile.', seconds: 53 },
  { category: 'genel', slug: '16-yapay-zeka', title: 'Yapay zekâ, ama iş gören cinsten', summary: 'Misafire anında cevap, rapora düz Türkçe soru, yorumlara otomatik etiket. Son söz yine sizde.', seconds: 58 },
  { category: 'on-buro', slug: '01-rezervasyon-oda-plani', title: 'Rezervasyon ve oda planı', summary: 'Bütün otel tek takvimde; fiyat ve müsaitlik canlı, son oda iki kez satılmaz.', seconds: 59 },
  { category: 'on-buro', slug: '02-online-check-in', title: 'Online check-in', summary: 'Misafir formu telefondan doldurur, kimlik taranır, giriş tek tıkla.', seconds: 62 },
  { category: 'on-buro', slug: '03-sohbetten-rezervasyon', title: 'Sohbetten rezervasyon', summary: 'WhatsApp ve web sitesinde yapay zekâ asistanı; misafir onaylayınca rezervasyon açılır.', seconds: 61 },
  { category: 'on-buro', slug: '05-kanallar-ve-fiyat', title: 'Satış kanalları ve fiyat', summary: 'Kanal yöneticisi, fiyat planları, acenteler ve onaylı dinamik fiyat.', seconds: 66 },
  { category: 'operasyon', slug: '18-misafirin-telefonu', title: 'Otel, misafirin cebinde', summary: 'Oda servisi, hesap, istek ve spa misafirin telefonunda; istek o an resepsiyonun ekranında.', seconds: 63 },
  { category: 'operasyon', slug: '07-kat-ve-teknik', title: 'Kat hizmetleri ve teknik servis', summary: 'Temiz, kirli, arıza; oda durumu ve misafir istekleri canlı.', seconds: 55 },
  { category: 'operasyon', slug: '08-restoran-ve-mutfak', title: 'Restoran, mutfak ve oda servisi', summary: 'Masadan mutfağa, mutfaktan misafirin hesabına.', seconds: 47 },
  { category: 'operasyon', slug: '09-banket-ve-etkinlik', title: 'Banket ve etkinlik', summary: 'Tekliften menü maliyetine ve mutfağın üretim planına tek akış.', seconds: 55 },
  { category: 'operasyon', slug: '10-spa-ve-misafir', title: 'Spa ve misafir deneyimi', summary: 'Randevu, misafir portalı, anket ve sadakat; misafirini tanıyan otel.', seconds: 58 },
  { category: 'yonetim', slug: '04-folyo-kasa-fatura', title: 'Folyo, kasa ve e-Fatura', summary: 'Misafirin hesabından e-Faturaya ve muhasebe fişine, elle taşınan kayıt yok.', seconds: 66 },
  { category: 'yonetim', slug: '06-yonetici-ekrani', title: 'Yönetici ekranı ve raporlar', summary: 'Doluluk, gelir, tahmin ve bütçe; rapor asistanına doğal dille soru.', seconds: 60 },
  { category: 'yonetim', slug: '11-muhasebe-ve-personel', title: 'Muhasebe, personel ve satın alma', summary: 'Arka ofis de aynı veriden çalışır; kimse aynı rakamı iki kez girmez.', seconds: 63 },
  { category: 'yonetim', slug: '12-guven-ve-kontrol', title: 'Güven, yetki ve denetim', summary: 'Dört göz onayı, rol matrisi ve denetim kaydı; önemli kararlar onayınızdan geçer.', seconds: 49 },
  { category: 'yonetim', slug: '13-zincir-ve-dikey', title: 'Otel zinciri, yurt ve marina', summary: 'Birden çok otel, öğrenci yurdu ve marina aynı çekirdekte.', seconds: 55 },
  { category: 'kisa', slug: '20-kisa-gece-rezervasyon', title: 'Gece gelen rezervasyon', summary: 'Gece ikiye geliyor, resepsiyon kapalı. Misafir yine de cevap alıyor.', seconds: 26, vertical: true },
  { category: 'kisa', slug: '21-kisa-kuyruk-yok', title: 'Resepsiyonda kuyruk yok', summary: 'Girişi misafir daha yoldayken halledin.', seconds: 26, vertical: true },
  { category: 'kisa', slug: '22-kisa-son-oda', title: 'Son oda iki kez satılmaz', summary: 'Son odanız, siz izin vermeden iki misafire birden satılmaz.', seconds: 27, vertical: true },
  { category: 'kisa', slug: '23-kisa-bugun-ne-kazandik', title: 'Bugün ne kazandık?', summary: 'Cevabı ay sonunu beklemiyor.', seconds: 26, vertical: true },
  { category: 'kisa', slug: '24-kisa-oda-hazir-mi', title: 'Oda hazır mı?', summary: 'Resepsiyon artık kat görevlisini aramadan biliyor.', seconds: 26, vertical: true },
  { category: 'kisa', slug: '25-kisa-kacan-hesap-yok', title: 'Kaçan hesap yok', summary: 'Restorandan odaya yazılan hiçbir hesap kaybolmaz.', seconds: 26, vertical: true },
  { category: 'english', slug: '30-en-what-is-flexhotel', title: 'What is FlexHotel?', summary: 'Your whole hotel in one system: front office, sales, restaurant, accounting and guests on the same data.', seconds: 133, lang: 'en' },
]

/** 125 -> "2:05" */
export function formatDuration(seconds) {
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

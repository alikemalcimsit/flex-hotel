/**
 * FlexHotel tanıtım videoları (FlexHotel sayfasındaki "Tanıtım" bölümü).
 *
 * Dosyalar `public/videolar/<slug>.mp4` ve kapakları `<slug>.jpg`. Videolar
 * depoya girmez (toplam ~200 MB, bkz. .gitignore); sunucuya ayrıca kopyalanır.
 * Kapaklar küçük olduğu için depoda. Süre saniye cinsinden (dosyanın süresi, aşağı yuvarlanmış: oynatıcının
 * gösterdiğiyle aynı olsun), oynatıcı yüklenmeden listede gösterilebilsin diye burada.
 */
export const VIDEO_DIR = '/videolar'

export const VIDEOS = [
  { slug: '00-flexhotel-nedir', title: 'FlexHotel nedir?', summary: 'Otelin tamamı tek yazılımda: ön büro, satış, restoran, muhasebe ve misafir aynı veriden.', seconds: 125 },
  { slug: '01-rezervasyon-oda-plani', title: 'Rezervasyon ve oda planı', summary: 'Bütün otel tek takvimde; fiyat ve müsaitlik canlı, son oda iki kez satılmaz.', seconds: 59 },
  { slug: '02-online-check-in', title: 'Online check-in', summary: 'Misafir formu telefondan doldurur, kimlik taranır, giriş tek tıkla.', seconds: 62 },
  { slug: '03-sohbetten-rezervasyon', title: 'Sohbetten rezervasyon', summary: 'WhatsApp ve web sitesinde yapay zekâ asistanı; misafir onaylayınca rezervasyon açılır.', seconds: 61 },
  { slug: '04-folyo-kasa-fatura', title: 'Folyo, kasa ve e-Fatura', summary: 'Misafirin hesabından e-Faturaya ve muhasebe fişine, elle taşınan kayıt yok.', seconds: 66 },
  { slug: '05-kanallar-ve-fiyat', title: 'Satış kanalları ve fiyat', summary: 'Kanal yöneticisi, fiyat planları, acenteler ve onaylı dinamik fiyat.', seconds: 66 },
  { slug: '06-yonetici-ekrani', title: 'Yönetici ekranı ve raporlar', summary: 'Doluluk, gelir, tahmin ve bütçe; rapor asistanına doğal dille soru.', seconds: 60 },
  { slug: '07-kat-ve-teknik', title: 'Kat hizmetleri ve teknik servis', summary: 'Temiz, kirli, arıza; oda durumu ve misafir istekleri canlı.', seconds: 55 },
  { slug: '08-restoran-ve-mutfak', title: 'Restoran, mutfak ve oda servisi', summary: 'Masadan mutfağa, mutfaktan misafirin hesabına.', seconds: 47 },
  { slug: '09-banket-ve-etkinlik', title: 'Banket ve etkinlik', summary: 'Tekliften menü maliyetine ve mutfağın üretim planına tek akış.', seconds: 55 },
  { slug: '10-spa-ve-misafir', title: 'Spa ve misafir deneyimi', summary: 'Randevu, misafir portalı, anket ve sadakat; misafirini tanıyan otel.', seconds: 58 },
  { slug: '11-muhasebe-ve-personel', title: 'Muhasebe, personel ve satın alma', summary: 'Arka ofis de aynı veriden çalışır; kimse aynı rakamı iki kez girmez.', seconds: 63 },
  { slug: '12-guven-ve-kontrol', title: 'Güven, yetki ve denetim', summary: 'Dört göz onayı, rol matrisi ve denetim kaydı; önemli kararlar onayınızdan geçer.', seconds: 49 },
  { slug: '13-zincir-ve-dikey', title: 'Otel zinciri, yurt ve marina', summary: 'Birden çok otel, öğrenci yurdu ve marina aynı çekirdekte.', seconds: 55 },
]

/** 125 -> "2:05" */
export function formatDuration(seconds) {
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

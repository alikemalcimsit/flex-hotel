# FlexHotel 1.0 — Eksikler ve dış bağımlılıklar

Hazırlanma: 3 Aralık 2026. Kaynak: `GOREVLER.md` modül notları ve bu çalışma sırasında yapılan testler.

**Özet:** 1–68 arası bütün görev maddeleri tamamlandı ve canlıda. Bu belge, **yazılımın tek başına çözemediği** kalanları listeler:
bir firmadan alınacak doküman / hesap, sahada yapılacak deneme ya da bilinçli olarak bırakılan kapsam. Hiçbiri mevcut
özelliklerin çalışmasını engellemiyor; her biri bir entegrasyonu "gerçek dünyada canlıya" almak için gerekli.

Okuma rehberi:

- **Kim yapar:** `Otel` = otelin kendi başvurusu / sözleşmesi, `Biz` = geliştirme, `Firma` = üçüncü taraf doküman ya da hesap vermeli.
- **Durum:** `Test ortamı` = sistemde sahte sağlayıcıyla çalışıyor, dışarı göndermiyor.

Bu belgedeki ücret ve başvuru süreçleri doğrulanmadı; ilgili kurumdan / firmadan teyit edin.

---

## 1. Resmî kurumlar

### 1.1 KBS — Emniyet / Jandarma kimlik bildirimi (Modül 58)

**Şimdi:** Kuyruk, ekranlar, check-in alanları, tekrar deneme, elle bildirildi ve mutabakat hazır. Yalnız **Test ortamı** seçilebilir (dışarı göndermez).
**Eksik:** Gerçek servis bağlantısı. Emniyet KBS ve Jandarma JKBS herkese açık değil.
**Gerekenler**

| Ne | Kim | Not |
|---|---|---|
| Tesis kodu, kullanıcı adı, parola | Otel | İl emniyet müdürlüğünden (jandarma bölgesindeyse jandarmadan) alınır |
| Servis dokümanı: adres, SOAP / XML şeması, hata kodları | Firma (kurum) | Yazılım firmalarına kurum verir; bu belge gelmeden uç yazılamaz, uydurmuyoruz |
| `kbs/providers/official.js` yazılması ve `KBS_PROVIDER_READY` açılması | Biz | Doküman gelince tek dosya; kuyruk ve ekranlar değişmez |
| Test tesis kodu ile uçtan uca deneme | Biz + Otel | Önce kurumun test ortamı varsa onda |

### 1.2 e-Defter (Modül 49)

**Şimdi:** Genel muhasebe yevmiyesinden aylık yevmiye (Y), kebir (K), berat taslakları (YB / KB) ve defter raporu (DR) üretiliyor; GİB'in resmî XSD'siyle doğrulanıyor, Türkçe kontrol raporu var. **Test** sağlayıcısı baştan sona çalışıyor. **Elle yükleme / mali müşavir** yolu canlıda kullanılabilir.
**Eksik**

| Ne | Kim | Not |
|---|---|---|
| Canlı gönderim için bir entegratörle sözleşme (Turkcell e-Şirket, Uyumsoft, İzibiz, Logo, Sovos, EDM …) | Otel | Çoğu firma e-Fatura + e-Arşiv + e-Defter'i tek pakette satar |
| Seçilen firmanın API dokümanı ve test hesabı | Firma | Turkcell geliştirici sayfası hesap istiyor; çözüm ortaklığı / NDA gerekebilir |
| Adaptörün yazılıp test ortamında denenmesi | Biz | Şu an altı firma "doküman bekliyor" etiketiyle listede, gönderim yapmaz |
| Mali mühür (şirket) ya da nitelikli e-imza (şahıs) | Otel | İmza otelin / entegratörün tarafında; bizde yok |
| **Alternatif:** HotelOS'un kendisinin GİB'den "e-Defter uyumlu yazılım" onayı alması | Biz | Onaylı olunca otel entegratörsüz, kendi mührüyle doğrudan GİB'e gönderebilir; uzun resmî süreç |
| Elle yüklenen GİB beratında imza şifreleme ile doğrulanmıyor | Biz | Şu an yalnız dosya adı, VKN, dönem, parça, numara ve sayılar denetleniyor |
| Envanter defteri (E / EB, yıl sonu) | Biz | Üretilmiyor; paket Eylül 2025'te ekledi, başlangıç dönemi belirsiz, mali müşavirle teyit |
| Kıst dönem (ay ortası) defteri | Biz | Yok |
| Gönderim süresi takibi ve otomatik üretim | Biz | Yok (zamanlayıcı gerekir) |

### 1.3 e-Fatura / e-Arşiv entegratörü (Modül 49 ilk kısmı)

**Şimdi:** Fatura taslağı, kesim, iptal, PDF, seriler ve **test entegratörü** çalışıyor.
**Eksik:** Gerçek entegratör adaptörü (`send`, `status`, `cancel`, `checkTaxpayer`), canlı ortam. e-Defter ile **aynı firma** seçilirse tek sözleşme ikisini de açar.
**Gerekenler:** Otel firmayla sözleşme yapar → firma API dokümanı ve test hesabı verir → biz adaptörü yazar → test ortamında deneriz. Döviz faturası: otel para birimi TRY değilse kesim şimdilik durur (bilinçli).

---

## 2. Ödeme

### 2.1 Sanal POS — iyzico (Modül 50)

**Şimdi:** İmza ve istek biçimleri iyzico'nun resmî test vektörleriyle sınandı; Test ortamı çalışıyor.
**Eksik**

| Ne | Kim |
|---|---|
| iyzico **sandbox** hesabı ve anahtarları (sandbox-merchant.iyzipay.com, ücretsiz) | Biz / Otel |
| Sandbox'ta uçtan uca deneme: ödeme linki, 3D, geri bildirim, iade | Biz |
| Canlı: otelin kendi iyzico üye işyeri hesabı ve anahtarları | Otel |
| Başka sağlayıcılar (PayTR, Param, bankalar) | Biz — istenirse yeni adaptör |

**Ek:** Online ödemelerin muhasebeye düşmesi için "Restoran ve oda servisi → Sanal POS" hesap eşlemesinin bir banka hesabına yapılması gerekiyor (Otel muhasebesi). Yapılmazsa her online ödeme muhasebede elle yapılacak göreve düşer.

### 2.2 POS cihazı (kartlı ödeme terminali, Modül 62)

**Şimdi:** Yalnız arayüzdeki `chargeCard` yeteneği ve test adaptörü var.
**Eksik:** Karar verilmedi. Banka POS'ları kapalı SDK ister; Android yazarkasa-POS'lar (Pavo, Beko, Ingenico) cihaz ve SDK gerektirir ve 2.0'daki yazarkasa (ÖKC, 74) ile çakışır. 74 ile birlikte karara bağlanmalı.

---

## 3. Donanım (Modül 62)

**Genel durum:** Hepsi **sahte cihaz sunucularıyla** test edildi; gerçek cihazda hiçbiri denenmedi. Sahada otelde bir bilgisayarda "cihaz köprüsü" çalışır (`hotel/device-bridge`, `node cli.js`); henüz Windows servisi kurulumu yok.

| Alan | Sağlayıcı | Durum | Yapılacak |
|---|---|---|---|
| Kapı kilidi | FIAS lock | Yazıldı (Oracle FIAS 2.20.25) | Gerçek kilit sunucusunda deneme; kilit firmasında FIAS arayüz lisansı var mı teyit |
| Kapı kilidi | Salto PMS | Yazıldı, açık kaynak bir istemciden | **Salto'nun kendi belgesiyle teyit** (belge iş ortağına açık); sahada deneme — **önce bunu denemek önerilir** |
| Kapı kilidi | Vingcard (Visionline) doğrudan | Doküman bekliyor | Firmadan arayüz dokümanı / iş ortaklığı |
| Kapı kilidi | dormakaba (Saflok / Ambiance) doğrudan | Doküman bekliyor | Firmadan doküman / iş ortaklığı |
| Kapı kilidi | Onity doğrudan | Doküman bekliyor | Firmadan doküman / iş ortaklığı |
| Santral | Asterisk / FreePBX / Issabel (AMI) | Yazıldı | Gerçek santralde deneme — **önce bunu denemek önerilir**; santrale kılavuzdaki ayar parçası eklenmeli |
| Santral | FIAS PBX (Alcatel, Panasonic, 3CX otel modülü …) | Yazıldı | Gerçek santralde deneme; modelin FIAS desteği teyit |
| Santral | Karel | Doküman bekliyor | Karel'den otel arayüzü (PMS protokolü) dokümanı |
| Ödeme terminali | Yok (yalnız test) | Karar yok | Bkz. 2.2 |

Ayrıca:

- Santral arama kayıtlarının folyoya işlenmesi: FIAS santralde yapıldı (tarife + kâr payı). Asterisk CDR için kalıcı AMI bağlantısı gerekir.
- Dijital (mobil) anahtar yok: portaldaki "Dijital anahtar" kutusu pasif.
- Köprü için Windows servisi kurucusu yok; şimdilik klasörü kopyalayıp çalıştırmak.

---

## 4. Mesajlaşma ve yapay zekâ

| Alan | Şimdi | Eksik / yapılacak | Kim |
|---|---|---|---|
| Yapay zekâ modeli (concierge, rapor asistanı, insight-agent, fiyat önerisi) | Sahte modelle test edildi; kural tabanlı yield modelsiz çalışır | Sunucuda `OPENAI_API_KEY` ve Ayarlar → AI; gerçek modelle canlıda deneme (rezervasyon konuşması, rapor asistanı, yorum analizi) | Biz + Otel |
| WhatsApp | Geçit ve webhook hazır | Meta uygulaması + WhatsApp Business hesabı, webhook adresi (nginx `/webhooks/`, `/webchat/`, `/socket.io/`) | Otel |
| SMS | Netgsm adaptörü (uzunluk, teslim raporu) | Otelin Netgsm hesabı; başka sağlayıcı istenirse adaptör | Otel / Biz |
| E-posta | SMTP adaptörü | Otelin SMTP bilgileri, SPF / DKIM | Otel |
| Telefonda sesli yapay zekâ | Yok (2.0, Modül 101) | Santral adaptörü (62) hazır, sahada denenmeli | — |

---

## 5. Dağıtım ve satış kanalları

### 5.1 Kanal yöneticisi (Modül 33)

**Şimdi:** OTA bağlantısı **Channex.io** üzerinden (Booking.com, Expedia, Airbnb, Agoda …), iCal da var; stop-sale, eşleştirme, senkron günlüğü çalışıyor.
**Eksik:** Her otelin Channex hesabı ve her kanal için kendi onayı (Otel); Booking'e doğrudan bağlantı Connectivity Partner sertifikası ister (yapmıyoruz). Canlı kanalla uçtan uca deneme gerçek bir Channex mülküyle yapılmalı.

### 5.2 Yemek platformları (Modül 42)

Yemeksepeti, Getir Yemek, Trendyol Yemek, Migros Yemek: listede "doküman bekliyor". Platformlardan API / entegrasyon başvurusu ve dokümanı gerekir (Otel + Firma). Platform siparişi enjeksiyonu (test) fnb-worker'ın ikinci işi olarak sonraya kaldı.

### 5.3 Misafir yorumları (Modül 54)

Google / Booking'den **otomatik çekme yok** (API erişimi şart). Yorumlar elle ya da Excel / CSV ile giriliyor. Google Business Profile API erişimi ve Booking'in yorum arayüzü için başvuru gerekir (Otel + Firma).

---

## 6. Diğer entegrasyonlar

| Alan | Durum | Eksik |
|---|---|---|
| Kimlik / pasaport okuma (Modül 59) | OCR gerçek (tarayıcıda) çalışıyor | Farklı belge türleri ve cihazlı okuyucular (USB tarayıcı) denenmedi |
| TCMB kurları (Modül 60) | Çalışıyor | — |
| Bordro (Modül 51) | Hesap motoru, SGK ve vergi dilimleri parametrik | Resmî e-bildirge / SGK dosya formatları üretilmiyor; yıllık asgari ücret / tavan parametreleri her yıl elle güncellenir |
| Klinik (Modül 68) | Hekim takvimi, plan, KVKK | Medula / SGK provizyon, e-Nabız, e-Reçete **yok** (bilinçli); resmî sağlık sistemleri ayrı modül olur |
| Dış muhasebe aktarımı (Logo, Mikro, Netsis, Luca) | Planlı (2.0, Modül 96) | Firmalardan dosya şablonları |

---

## 7. Test ve doğrulama borçları

- **Ekranlar tarayıcıda elle denenmedi.** Doğrulama otomatik test ve derlemeyle yapıldı. Yeni gelen ekranların (devremülk, klinik, online sipariş, donanım, e-Defter, apart, oda planında tarih sürükleme) biri tarafından gerçek gözle gözden geçirilmesi gerekir. Özellikle: sürükle-bırak hareketleri, çok pencereli ödeme, iki dilde ekran görünümü.
- **Dil:** Personel paneli TR + EN. Sunucudan gelen hata mesajları, rapor sütun başlıkları ve **kılavuz Türkçe**; İngilizcesi yapılmadı. Misafir portalı TR / EN / DE / RU.
- **Aralıklı düşen test:** Rezervasyon setinde bekleme listesi testi tam set içinde ara sıra düşüyor, tek başına her zaman geçiyor.
- **Yük testi:** 2.500 eşzamanlı panel hedefi için önbellek ve yayılma tasarımı var; gerçek yük altında ölçülmedi.
- **Demo verisi:** Demo betikleri var; canlıda demo veri temizliği (Modül 15 notu) yapılmalı.

---

## 8. Ürün kapsamı olarak bilinçli bırakılanlar

- Envanter defteri, kıst dönem e-Defter (bkz. 1.2).
- Online ödemede SMS doğrulama kodu (OTP): bildirimler rezervasyona bağlı olduğu için yok; yerine iş kanıtı + tuzak alan + hız sınırı + personel onayı kullanılıyor. 2.0'da gelecek.
- Mobil (telefon) kapı anahtarı.
- Sağlık sistemlerine (Medula / e-Nabız) bağlantı.
- Dış takas ağları (RCI / Interval) devremülkte: takas yalnız tesis içi.
- Kılavuzun ve sunucu mesajlarının İngilizcesi.

---

## 9. Önerilen sıra (satış ve sahaya çıkış için)

1. **Entegratör seçimi** (tek firma: e-Fatura + e-Arşiv + e-Defter) → doküman + test hesabı → adaptör. En çok iş açan başlık.
2. **iyzico sandbox anahtarı** → sanal POS'u uçtan uca denemek (küçük iş).
3. **KBS:** otelin tesis kodu başvurusunu başlatmak (kurum süresi uzun olabilir).
4. **Sahada deneme:** Salto + FreePBX ile gerçek bir otelde kapı kartı ve oda telefonu.
5. **OpenAI anahtarı** → yapay zekâ özelliklerini canlıda denemek.
6. **WhatsApp Business / Netgsm / SMTP** hesapları otel kurulumunda.
7. Vingcard, dormakaba, Onity, Karel ve yemek platformları için firmalardan doküman talebi (müşteri çıktıkça).
8. Yeni ekranların elle gözden geçirilmesi (gerçek kullanıcıyla).

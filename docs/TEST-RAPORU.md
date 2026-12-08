# Modül modül test raporu

Ortam: yerel (`hotelos_local`, canlının kopyası), panel http://localhost:5173, yönetici admin@hotel.local. Canlıya dokunulmaz.

Durum: ✅ sorunsuz · ⚠️ çalışıyor, not / küçük sorun · ❌ hata (düzeltildi / açık) · ⏳ sırada

| # | Modül | Ekranlar | Durum | Bulgular |
|---|---|---|---|---|
| 1 | Ayarlar ve fiyat planları (çekirdek) | /ayarlar /ice-aktar /kilavuz /kurulum /goc | ⏳ | |
| 2 | Kullanıcı, rol ve yetki (çekirdek) | /ayarlar/kullanicilar /ayarlar/roller | ✅ | Ekrandan müdür hesabı açıldı, rol seçimi; müdürle giriş (kalınan sayfaya dönüş) ve dört göz onayı. |
| 3 | Odalar ve oda planı (çekirdek) | /odalar /oda-plani | ❌→✅ | Otomatik atama, çıkışı gecikmiş misafirin odasını veriyordu (düzeltildi, test eklendi). Oda planı ekranı ayrıca denenecek. |
| 4 | Rezervasyon (çekirdek) | /rezervasyonlar /gruplar | ⚠️ | Yeni rezervasyon: müsaitlik, gece gece fiyat, KDV, iptal politikası, mükerrer misafir sorusu çalışıyor. Liste tablosunda "Durum" sütunu 1280 px'te kesiliyor. |
| 5 | Ön büro (giriş / çıkış) (çekirdek) | /on-buro | ✅ | Gecikmiş çıkış (ödeme → çıkış, oda kirliye düşer); giriş: önceki misafir içerideyse engel + başka oda seçimi, pasaport. |
| 6 | Folyo, ödeme ve kasa (çekirdek) | /folyolar /kasa | ✅ | Harcama (hazır açıklama, KDV önizleme, boş açıklama reddi), kartla kısmi ödeme (slip no zorunlu), bakiye doğru. Kasa ekranları ayrıca denenecek. |
| 7 | Gün sonu kapanışı (çekirdek) | /gun-kapanis | ❌→✅ ⚠️ | Kapanış çalışıyor (223 gelmedi, oda ücreti, kasa farkı, devir notu, geçmiş). Kasa sayımında "11.496,25" NaN veriyordu (düzeltildi). Uzun kapanışta ekran zaman aşımı diyor (açık), gecikmiş çıkışlara gece ücreti yazılmıyor (karar bekliyor). |
| 8 | Bildirim merkezi (çekirdek) | /bildirimler | ⏳ | |
| 9 | Onay kuyruğu (çekirdek) | /onaylar | ✅ | İade onayı: isteyen kendi isteğini onaylayamaz; müdür onayladı, bakiye sıfırlandı. Tür süzgeci, ayrıntı penceresi. |
| 10 | Aktivite akışı ve denetim kaydı (çekirdek) | /aktivite | ⏳ | |
| 11 | Aktör paneli ve görevler (çekirdek) | /aktorler /gorevler | ⏳ | |
| 12 | Günlük durum ve tahmin (çekirdek) | / | ⏳ | |
| 13 | Misafir kartı (CRM) (çekirdek) | /misafirler | ⏳ | |
| 14 | Misafir mesajları ve istekleri | /mesajlar /istekler | ⏳ | |
| 15 | WhatsApp / web chat ve AI asistan | /ayarlar/ai /ayarlar/mesaj-kanallari | ❌→✅ | Gerçek OpenAI (gpt-4.1 / 4.1-mini) ile web chat: müsaitlik + fiyat doğru, havuz sorusu yalnız otel bilgisinden, "evet" ile rezervasyon (WEBCHAT kaynaklı, oda atandı). Onay mesajında tutar "10500.00" yazıyordu → Türkçe biçim (düzeltildi). |
| 16 | Kat hizmetleri | /kat-hizmetleri | ⏳ | |
| 17 | Fatura ve e-belge | /faturalar | ⏳ | |
| 18 | Minibar ve çamaşırhane | /ek-hizmetler | ⏳ | |
| 19 | Teknik servis | /teknik-servis | ⏳ | |
| 20 | Kayıp eşya | /kayip-esya | ⏳ | |
| 21 | Raporlar | /raporlar | ⏳ | |
| 22 | Bütçe | /butce | ⏳ | |
| 23 | Acente ve kontrat | /acenteler | ⏳ | |
| 24 | Promosyon ve kupon | /promosyonlar | ⏳ | |
| 25 | Online rezervasyon motoru |  | ⏳ | |
| 26 | Kanal yönetimi | /kanallar | ⏳ | |
| 27 | Dinamik fiyat (yield) | /fiyat-onerileri /ayarlar/dinamik-fiyat | ⏳ | |
| 28 | Acente primi | /acente-primleri | ⏳ | |
| 29 | Satış CRM | /satis | ⏳ | |
| 30 | Banket ve etkinlik | /etkinlikler | ⏳ | |
| 31 | Menü, reçete ve QR menü | /mutfak | ⏳ | |
| 32 | Restoran POS, mutfak, oda servisi, paket sipariş | /pos /oda-servisi | ⏳ | |
| 33 | Stok ve maliyet | /stok | ⏳ | |
| 34 | Satın alma | /satin-alma | ⏳ | |
| 35 | Demirbaş ve amortisman | /demirbas | ⏳ | |
| 36 | Ön muhasebe | /muhasebe | ⏳ | |
| 37 | Genel muhasebe ve e-Defter | /genel-muhasebe | ⏳ | |
| 38 | Sanal POS | /sanal-pos | ⏳ | |
| 39 | Personel ve bordro | /personel /bordro | ⏳ | |
| 40 | İnsan kaynakları | /ik | ⏳ | |
| 41 | Misafir portalı ve online check-in | /on-buro/online-check-in | ⏳ | |
| 42 | Anket ve memnuniyet | /anketler | ⏳ | |
| 43 | Misafir yorumları | /yorumlar | ⏳ | |
| 44 | Sadakat programı | /sadakat | ⏳ | |
| 45 | Spa ve spor salonu | /spa | ⏳ | |
| 46 | KBS kimlik bildirimi | /kbs | ⏳ | |
| 47 | Webhook ve açık API | /entegrasyonlar | ⏳ | |
| 48 | Donanım entegrasyonları | /donanim | ⏳ | |
| 49 | Zincir konsolu | /zincir | ⏳ | |
| 50 | Apart / rezidans | /apart | ⏳ | |
| 51 | Yurt yönetimi | /yurt | ⏳ | |
| 52 | Devremülk | /devremulk | ⏳ | |
| 53 | Marina | /marina | ⏳ | |
| 54 | Klinik | /klinik | ⏳ | |

## Ayrıntılar

## Ayrıntılar

### Genel (ilk tur, 4 Ara)

- ❌→✅ **Girişten sonra kalınan sayfaya dönülmüyordu**: oturum düşünce kullanıcı panele atılıyordu. Düzeltildi (`lib/returnTo.js`, yalnız site içi yol).
- ✅ **Yan menü** bölümlere ayrıldı (kullanıcı kararı): Ön büro · Kat ve teknik · Satış ve pazarlama · Yiyecek, içecek ve etkinlik · Finans ve raporlar · Satın alma ve stok · Personel · Yönetim.
- ⚠️ Ödeme penceresinde tutar kutusu "11546.25" gösteriyor; başka yerlerde Türkçe biçim (11.546,25).
- ℹ️ Kasa vardiyası açık değilken nakit ödeme alınabiliyor — Kasa modülünde bakılacak.
- ℹ️ Yerel kopyanın verisi eski: 46 gecikmiş çıkış, bazı odalarda misafirsiz "dolu" işareti (demo tohumu). Yazılım hatası değil.
- ℹ️ Muhasebe aktörü nakit ödemeyi kasaya işleyemeyip görev açtı ("Ön büro · Nakit · TRY için kasa / banka eşlemesi yok") — yapılandırma eksiği; mesaj nereden düzeltileceğini söylüyor.
- ℹ️ Yerelde sayfa geçişleri birkaç saniye: tünel üzerinden uzak veritabanı (canlıda yok).

### 3. Odalar — otomatik oda atama

- ❌→✅ Bugün girecek misafire, çıkış günü geçmiş ama hâlâ içeride olan misafirin odası atanıyordu (envanter o geceyi boş sayıyor). Giriş ekranı engelliyordu ama resepsiyon her seferinde oda değiştirmek zorunda kalırdı. Düzeltildi: bugünkü gelişte içeride misafiri olan oda aday değil; regresyon testi eklendi (oda servisi 60/60).

### 6. Kasa — döviz kurları

- ✅ "TCMB'den şimdi çek": 03.12.2026 bülteni, USD 50,7936 · EUR 54,9925 · GBP 65,7879 yazıldı.
- ✅ "TCMB'den otomatik çek" artık varsayılan **açık** (kullanıcı kararı): ayarı hiç kaydedilmemiş otel de saatlik turda kur alır; kapatan otel almaz. Test eklendi.

### 15. AI asistan (gerçek model)

- Ayar: AI açık, sınıflandırma gpt-4.1-mini, konuşma gpt-4.1, günlük bütçe 3 $, otel bilgisi girildi. Web chat balonu + rezervasyon motoru açık, izinli site http://localhost:8765.
- Konuşma: "20–23 Aralık 2 yetişkin, fiyat, havuz?" → üç oda tipi ve doğru 3 gecelik fiyatlar; "açık havuz bu dönemde kapalı" (otel bilgisinden). Ad / telefon / e-posta → özet + onay sorusu; "Evet" → DEMO-VJEYFX, kesin, oda 201.
- ❌→✅ Onay mesajında tutar "10500.00 TRY" → "10.500,00 TRY" (İngilizcede 10,500.00).

### 7. Gün kapanışı

- ❌→✅ Kasa sayımına Türkçe tutar ("11.496,25" ya da "11496,25") yazınca fark ekranı **NaN TRY** gösteriyordu; sunucu da virgüllü tutarı kabul etmezdi. Ortak çözümleyici (`lib/amountInput.js`) eklendi; okunamayan tutarda alan uyarısı ve "İleri" kapalı.
- ❌→✅ Kapanış geçmişinde React anahtar uyarısı (satırlarda kimlik yoktu).
- ❌→✅ **Uzun kapanış zaman aşımına düşüyordu** (223 gelmeyen, ~3 dk; ekran 20 sn'de "yanıt vermedi" dedi, kapanış arka planda bitti). Kullanıcı kararıyla kapanış arka plan işine taşındı: ilerleme çubuğu, sayfa yenilense de sürer, bitince özet açılır; gelmeyenler 50'lik partilerle.
- ❌→✅ **Gecikmiş çıkışlar** kapanışta sayılmıyordu (gece ücreti yok, uyarı yok → gelir kaçağı). Kullanıcı kararı "kapanışı durdur": sihirbazın ilk adımı **Çıkışlar**; liste boşalmadan ilerlenemez, sunucu `OVERDUE_DEPARTURES` ile reddeder. Yerelde 45 konaklama listelendi.
- ℹ️ Gelmeyen listesi sayfasız (223 satır). Tarihler artık Türkçe ("16 Eyl 2026").

### 14. Kat hizmetleri

- ❌→✅ Başlatılan (temizleniyor) görev listenin ikinci sayfasına düşüyordu (durum sırası: bekliyor < temizleniyor). Artık en üstte; test eklendi.
- ✅ Bitir → kontrol kuyruğu; dört göz kuralı (temizleyen kendi işini onaylayamaz) uyarısı çıkıyor.

### 39. Restoran

- ✅ Masa aç → sipariş (tükenen ürün eklenemiyor) → mutfağa gönder → odaya yaz (oda no ile arama) → folyoya restoran kalemi, adisyon numarasıyla.
- ⚠️ **Alkollü içecek vergisi**: vergi kategorilerinde "alkol" yok; rakı / şarap / bira yemekle aynı %10 KDV'ye giriyordu (Türkiye'de %20). Kullanıcı kararı: şimdilik **Diğer** kategorisi + %20 (kılavuza yazıldı). Demo menüsünde alkoller hâlâ Restoran kategorisinde.
- ℹ️ Odaya yaz penceresinde çıkış tarihi ham ("2026-12-07"); tutar kutusu "1880.00".

### 34. Dinamik fiyat ve fiyat ajanı

- ℹ️ Kural tabanlı yield bu otelde kapalıydı, AI bütçesi yoktu → hiç öneri yoktu (yapılandırma). Açınca kural 4, AI ajanı 5 öneri üretti; onaylanan −%15 gecelere işlendi.
- ❌→✅ Onay penceresinde fiyatlar "2500.00 TRY" → "2.500,00 TRY".
- ❌→✅ AI ajanı bugünkü doluluğu geçen yılın **gece sonunda varılan** dolulukla kıyaslıyordu; ileri tarihler hep "düşük" görünüp −%30–35 öneriyordu (yılbaşı Suit: geçen yıl "%58–67"). Artık geçen yıl **aynı gün elde olan** (pace: o ana kadar açılmış, o anda iptal edilmemiş) ayrı veriliyor, istem yalnız onunla kıyaslatıyor. Gerçek modelle yeniden: yılbaşı Suit kıyası %17, öneriler −%20–25. Testler: birim + entegrasyon + istem.

### 15. AI asistan — devam

- ✅ Şikâyet niyeti → AI özür + personele devir; Mesajlar ekranında konuşma rezervasyon / odayla eşli, "Niyet: Şikâyet"; personel cevabı misafirin balonuna anında düştü.

### 24. Rapor asistanı

- ✅ Gerçek modelle "bu ayın haftalık doluluğu geçen yılla" → tablo + grafik; yorum rakamlarla tutarlı. Eski (AI anahtarı yokken kalan) yorumlar rakamlarla çelişiyor — eski kayıt, yeni sorularda yok.

### 6. Folyo — dövizle ödeme

- ❌→✅ **Dövize geçince tutar çevrilmiyordu**: 4.581 TL bakiyeli ödeme penceresinde para birimi EUR seçilince tutar "4581.00" kalıyor, folyoya **251.920,64 TL** girecekti. Artık elle değiştirilmemiş tutar günün kuruyla dövize çevrilir ve kuruşa **aşağı** yuvarlanır (83,30 EUR): yukarı yuvarlansaydı folyoda 0,43 TL alacak kalıyor, kapatmak için onaylı iade gerekiyordu (denendi: iade → müdür onayı → çıkış).
- ✅ Erken ayrılışta çıkış penceresi bırakılan geceleri ve düşen tutarı gösteriyor; bakiye sıfır değilse çıkış yok.
- ℹ️ Ön büro kasası vardiyasız (iş günü bazlı; sayım gün sonunda); vardiya yalnız restoranda. Vardiyasız nakit ödeme hata değil.

### 16 / 49. Fatura

- ℹ️ Fatura ayarı girilmemiş otelde kapanan folyonun taslağı açılmıyor; ekranlar nedenini söylüyor (yapılandırma). Ayar girildikten sonra: faturalanacaklar (yasal süre: hizmetten 7 gün; 312 "32 gün gecikti"), taslak → alıcı (yabancı uyruklu, pasaport) → e-Arşiv **DEA2026000000001** → test entegratörü kabul etti.
- ❌→✅ Yabancı misafirin taslağında **Ülke** boştu (kesim için zorunlu): artık uyruktan Türkçe adıyla dolar (DE → Almanya).
- ℹ️ Otelin vergi tanımında konaklama vergisi (%2) yok — yapılandırma.

### 47. Ön muhasebe

- ✅ Kasa / banka hesabı (IBAN denetim hanesi doğrulanıyor), tahsilat eşlemesi kendiliğinden öneriliyor, eşitleme 4 belgeyi işledi; bakiyeler doğru (kasa 16.127,25, banka 500).
- ❌→✅ Eşitleme belgeleri işliyor ama onlar için açılmış **"Ön muhasebe" görevleri açık kalıyordu** (personel yapılmış işi elle kapatmak zorundaydı). Artık eşitleme bu görevleri yeniden dener; işlenen kapanır ("Eşitlemede işlendi"), işlenemeyen açık kalır ve sebebi sonuçta yazar. Yerelde 5 görev kapandı.
- ℹ️ Eşitleme ve kasa hareketlerinin "Bitiş" varsayılanı takvim günü; gün kapanışı gece yarısından önce yapılırsa o akşamki hareketler (ertesi iş günü) varsayılan listede görünmüyor.
- ℹ️ Restoran adisyonu stoktan düşülemedi: depo tanımlı değil (yapılandırma; görev açıklaması nedenini söylüyor).

### 43 / 44 / 45. Mutfak, satın alma, stok

- ✅ Uçtan uca (sıfır veriden): depo → malzeme kartı (Dana kıyma 520 TL/kg) → tedarikçi → talep STR-2026-0001 (20 kg) → teklif turu TKT-2026-0001 (495 TL/kg, KDV %1: 9.999 TL) → sipariş SAS-2026-0001 → mal kabul MKB-2026-0001 (19,5 kg, "kalanı gelmeyecek" ile eksik kapandı; 9.749,03 TL) → stok 19,5 kg × 495 = 9.652,50 TL, tedarikçi carisi −9.749,03 TL.
- ✅ Reçete: Izgara köfte 0,18 kg net, %10 fire → brüt 0,2 kg, maliyet 99 TL; menü ürünüyle eşlenince kâr marjı (KDV hariç satış 436,36, gıda maliyeti %22,7). 2 köfte satılıp nakit kapatılınca stok 19,1 kg (reçeteden düşüm), para üstü 40 TL.
- ℹ️ Teklif satırında KDV varsayılanı %10; temel gıdada (et, süt…) %1 — satır başına seçilebiliyor.
- ⚠️ Vardiyası kapalı garson masaya tıklayınca hiçbir şey olmuyor (üstte "Vardiyanız kapalı" uyarısı var ama tıklamaya tepki yok).
- ❌→✅ **Binlik ayırıcı** (kullanıcı kararı: Türkçe yazım kabul): kasa avansına "1.000" yazınca "en fazla 2 ondalık" hatası çıkıyordu; sistem genelinde "1.234" ve "1.250,00" reddediliyordu. Artık ortak `normalizeDecimalInput` (sözleşmeler, ~30 alan + ön yüz): virgül varsa noktalar binlik; virgülsüz "1.000" yalnız 2 ondalıklı alanda bin; kg / oran gibi 3+ ondalıklı alanlarda yorum değişmedi. Tarayıcıda: vardiya kapanışında "1.960,00" okundu, kasa farkı 0.

### 51 / 52. Personel, bordro, İK

- ✅ Departman (Bordro → Ayarlar) → personel kartı (Ayşe Kaya, P-0001, T.C. kimlik doğrulaması, IBAN, resepsiyon kullanıcısına bağlı). Departman yokken form ne yapılacağını söylüyor. Personel kartını muhasebe yönetir (müdür yalnız görür) — rol tasarımı.
- ✅ İzinlerim: 1 yılı dolan çalışana 14 gün hak (4857 md. 53); 21–25 Ara talebi 5 iş günü sayıldı, kalan 9 (bekleyen düşülmüş); onay kuyruğunda müdür onayladı.
- ❌→✅ Brüt ücrete "35.000,00" yazınca reddediliyordu: ortak `decimalField` Türkçe yazımı okumuyordu (binlik ayırıcı kararının kaçan yeri). Düzeltildi; bordro ve ayar entegrasyonları yeşil.
- ❌→✅ "Personel" bölümüyle "Personel" maddesi konum satırında yinelenip React anahtar uyarısı veriyordu (benim menü bölmemin yan etkisi). Aynı adlar tek yazılıyor.
- ❌→✅ Konum satırı /ik/benim'de "İK" diyordu (ilk eşleşen madde); artık en özel madde ("İzinlerim").
- ❌→✅ Çıkış yapıp başka hesapla girince önceki kişinin son sayfasına gidiliyordu (giriş sonrası dönüş özelliğinin yan etkisi). Dönüş artık yalnız oturum süresi dolunca.
- ℹ️ Gözlem: resepsiyon hesabıyla (şifre "123456") girdikten sonra iki kez fare ve klavye girdisi sayfaya hiç ulaşmadı; JavaScript tıklaması çalıştı, tarayıcı kapatılıp açılınca düzeldi. Sayfada inert / pointer-events yok. Chrome'un zayıf / sızdırılmış şifre uyarı penceresinin girdiyi tutmasıyla uyumlu — test tarayıcısı kaynaklı. Canlıda demo hesaplarının zayıf şifreleri değiştirilmeli.

### 37. Banket / etkinlik

- ✅ Yeni dosya (ETK-2026-0012) + yeni kurumsal müşteri → oturum (Ankara Toplantı Odası, 40 kişi; "Sınıf" düzeninde kapasite 30 uyarısı) → 1. opsiyon (son gün) → kalemler (salon 15.000 + kişi başı 750 × 35 garanti = 26.250; toplam 41.250, KDV 2.386,36) → sözleşme SZL-2026-0006 (PDF düzgün: program, kalemler, vergi, iptal kademeleri, imza) → imzalandı → kesinleştirme (koşul listesi; imzasız sözleşmede "Kesinleşemez") → havale tahsilatı "12.375,00" → kalan 28.875.
- ❌→✅ Kalem satırı önizlemesi "15.000,00" için "—" gösteriyordu (kendi sayı okuyucusu); ortak kurala bağlandı, test eklendi.
- ℹ️ Salon kirası varsayılan "Diğer" vergi kategorisinde; bu otelde "Diğer"e vergi tanımlı değil → vergisiz (yapılandırma; salon kirasında KDV %20).
- ℹ️ Demo verisinde tarihi geçmiş ama "Kesin" / "Talep" duran dosyalar var (veri durumu).

### Saatli giriş / çıkış (gün sonu, kat hizmetleri)

- ❌→✅ Kayıtların çoğu giriş / çıkışı saatli tutuyor (14:00 giriş = 11:00Z, 12:00 çıkış = 09:00Z); arayüzden ve göçten açılanlar 00:00. Sorgular "≤ iş günü 00:00" karşılaştırdığı için:
  - gün kapanışı bugün gelmeyen saatli rezervasyonu **gelmedi saymıyordu** (Pierre Dubois, 4 Ara; kapanıştan sonra da onaylı kaldı) ve bugün giren saatli konaklamayı "içeride" saymıyordu, bugün çıkanı sayıyordu;
  - kat haritası bugün 12:00'de çıkacak odayı "bugün çıkış" işaretlemiyordu;
  - sabah konaklama temizliği bugün çıkacak odaya da açılıyordu (görevli aynı odaya iki kez gider).
  Hepsi gün bazına çevrildi; her biri için önce kırmızı test (gün sonu 8/8, kat hizmeti birim 9/9, entegrasyon 16/16). Diğer tarih karşılaştırmaları gözden geçirildi (geç geliş, gecikmiş çıkış, gelecek konaklama sayımları zaten doğru).

### Sadakat / KBS / oda planı

- ℹ️ Sadakat programı bu otelde hiç kurulmamıştı ("kaydedilip açılana kadar puan kazanılmaz" uyarısı) — açıldı. KBS kapalı ve test ortamında; ekran nasıl açılacağını söylüyor.
- ✅ Oda planı: bekleyen kartı "Otomatik ata" ile 211'e atandı (içeride misafir yok).
- ✅ Tutar okuma ortak kurala bağlanan diğer ekranlar: banket kalem önizlemesi (15.000,00 "—" gösteriyordu, düzeltildi), marina / apart sayaç okuma, demirbaş satış fiyatı, marina hizmet tahmini.

### Tarama (227 rota, yönetici)

- ✅ Çökme ya da React hatası yok. 26 rota yurt / apart / klinik / marina / devremülk: bu tesis türü otel olduğu için sunucu 409 döner, ekran "Bu tesis marina değil … Ayarlar → Otel bilgileri → Tesis türü" der (beklenen). /ik/benim: yöneticinin personel kartı yok → açıklayıcı boş durum (beklenen).

### Spa

- ✅ Sıfırdan kurulum: terapist (Elif Yıldız, kadın, haftalık saatler) → oda (Masaj 1) → hizmet (Klasik masaj 60 dk, "2.500,00" Türkçe yazımla doğru kaydedildi; terapist / oda seçilmeden kaydetmede açık hata).
- ✅ Randevu: oda numarasıyla misafir bulundu (211, Pierre Dubois) → yalnız boş ve mesai içi saatler seçilebilir (geçmiş saat ve kapanışı aşan 17:15+ kapalı) → yeniden planlama (15:00 → 13:30) → "Tamamla" saat gelmeden kapalı → oda hesabına yazıldı: folyoda "Spa · Klasik masaj 60 dk (SPA-2026-00001)" 2.500,00.
- ℹ️ Demo verisinde "içeride" görünen 45 konaklamanın çıkışı Ekim sonunda geçmiş (gecikmiş çıkış); spa bunları haklı olarak listelemiyor. Gerçek içeride misafir için Dubois'nın girişi yapıldı.
- ✅ Geç gelen misafirin kaçan gecesi kaybolmuyor: kapanış ve çıkış işlenmemiş bütün geceleri yazar.

### Vergi ayarları

- ⚠️→✅ Demo otelde tek vergi var (KDV %10: Oda, Restoran); spa, minibar, çamaşırhane ve "Diğer" folyoya vergisiz düşüyordu ve ekran bunu hiç söylemiyordu. Vergiler sayfası artık vergisiz kalan kalemleri uyarıyla listeliyor (test eklendi). "SPA" etiketi "Spa" oldu.
- 👉 Canlı otelde: spa, minibar, çamaşırhane ve diğer hizmetler için KDV %20 tanımlanmalı (oda / yiyecek %10).

### Teknik servis

- ✅ Oda 211 → "Klima çalışmıyor" (ısıtma / soğutma, öncelik 2) → bana ata → başla → çözüm notuyla kapat.
- ❌→✅ Bilet ayrıntısında "Atanan" alanı ham kullanıcı kimliği (UUID) gösteriyordu; sunucu artık adı da döndürüyor (test eklendi). Benzer alanlar tarandı: diğerleri e-posta tuttuğu için okunur.

### Kayıp eşya

- ✅ 211'de bulunan şarj cihazı kaydı (LF-7FMU7V; elektronik → varsayılan "değerli", 365 gün saklama) → sahibini bul → teslim: kimlik onayı olmadan "Değerli eşya teslim alanın kimliği görülmeden verilmez" → onayla teslim edildi.
- ❌→✅ Sahip önerisi o an odada kalan misafiri bulmuyordu ("son 7 günde konaklama yok"): giriş saatli tutulduğu (14:00) için 13:28'de erken giren misafir "eşyadan sonra gelmiş" sayılıyordu. Sorgu bir gün payla okuyor, gerçek giriş anına kural bakıyor (test eklendi, 17/17).

### Kanallar

- ✅ iCal kanalı: dışa aktarma adresi geçerli takvim döndürüyor; yalnız tamamen dolu (satılamaz) günleri yazıyor — Deluxe'te dolu gün olmadığı için boş (doğru). İçe aktarma adresi girilmemiş tipler ekranda açıkça uyarılıyor.

### Demirbaş

- ✅ Mevcut kayıtların amortismanı VUK usulüne uygun (45.000 / 5 yıl → 2 yılda net 27.000). Yeni kayıt "28.750,00" Türkçe tutarla: 4 yıl, yıllık 7.187,50, aylık 598,96, garanti 728 gün.

### Bütçe

- ❌→✅ Bütçe tablosunda ADR (ortalama oda fiyatı) satırının "YIL" sütunu 12 ayın fiyatını topluyordu (43.496). Hedef satırlarının (doluluk, ADR) yıllık toplamı artık yok (sunucu ve ekran; test eklendi). Sapma raporu ADR'yi zaten gece ağırlıklı hesaplıyor.

### Genel muhasebe

- ✅ Mizan dengeli; banket havalesi (YEV-2026-00010, 12.375), restoran ve ön büro tahsilatları, mal kabul fişleri doğru hesaplarda.
- ❌→✅ Gün kapanışı gece yarısından önce yapılınca iş günü yarına geçiyor ama mizanın varsayılan dönemi takvim gününde bitiyordu: yeni iş gününün fişleri (banka 12.375 dahil) mizanda görünmüyordu. Otel bağlamı iş gününü de döndürüyor, mizan ikisinden geç olanı kullanıyor, kapanış bitince bağlam tazeleniyor (test eklendi).

### Anket ve memnuniyet (uçtan uca, gerçek e-posta ve OpenAI ile)

- Kurulum: anket ayarı açıldı → ekran iki eksiği açıkça söyledi (portal adresi yok, açık bildirim kanalı yok). Yerel SMTP yakalayıcısıyla e-posta kanalı kuruldu, test iletisi ulaştı (Türkçe karakterler doğru).
- ✅ Davetler zamanlanmış işle gitti: çıkış sonrası anket ve online check-in davetleri misafirin diline göre (TR / EN).
- ✅ Misafir anketi (ayrı misafir uygulaması): NPS 3, puanlar 3-2-4-1-2, iki yorum → teşekkür + Google yorum bağlantısı (puandan bağımsız gösterilir — Google kuralı).
- ✅ Düşük puan takibi: kayıt açıldı (NPS 3, 2,4 / 5, hedef 48 saat) → üstlen → görüşme notu → "Telafi edildi" ile kapat; değişmez kayıt.
- ✅ Rapor: NPS −100, bölüm puanları, AI konu etiketleri ("kahvaltı" → yiyecek-içecek), AI özeti (gpt-4.1) temalar, alıntılar, öneriler.
- ❌→✅ AI özeti "Çıkışta 40 dakika bekledim" temasını "Nötr" etiketliyordu ve ondalığı "2.4" yazıyordu: isteme tema tonu ve Türkçe ondalık tarifi eklendi, gerçek modelle doğrulandı ("Olumsuz", "2,4").
- ❌→✅ Özet ekranı bitişi yalnız canlı olaydan öğreniyordu; olay kaçınca (sunucu yeniden başladı) özet hazır olduğu hâlde "Yazılıyor…"da takılı kaldı. Yazılırken 4 sn'de bir yoklanıyor; takılı ekran kendiliğinden düzeldi.
- ⚠️→✅ Misafir portalı ayarında adres alanı boşken panelin adresiyle önerilir ama kaydedilmemişti — ekran kayıtlıymış gibi görünüyordu (anketler bu yüzden gitmiyordu). Öneri olduğu ve kaydedilene kadar davet / anket gitmeyeceği yazıyor.
- ℹ️ Yerel geliştirmede `/misafir/...` bağlantıları panel sunucusunda açılmaz (misafir uygulaması ayrı sunucuda, `npm run dev:guest`, :5176); canlıda `dist/misafir` aynı alan adında — sorun yok.
- ℹ️ Fatma Yıldız'ın anketi 25–27 Ekim konaklamasını anıyor: demo verisindeki gecikmiş çıkış bugün kapatıldığı için.

### Güvenlik: SMTP ile iç ağ erişimi (SSRF)

- ❌→✅ Bildirim kanallarında SMTP sunucusu olarak 127.0.0.1 kabul ediliyordu ve canlıda da engel yoktu: çok otelli sistemde bir otel yöneticisi bu alanla sunucunun iç ağını / bulut meta-veri adresini yoklayabilirdi. Webhook ve iCal'deki koruma SMTP'ye de uygulandı: canlıda iç adres reddedilir ("SMTP sunucusu iç ağ adresine çıkıyor"), bağlantı çözülen adrese kurulur (DNS yeniden bağlama aradan geçemez), TLS sertifikası girilen adla doğrulanır (testler eklendi). Diğer dış bağlantıların adresleri sabit (iyzico, Channex, TCMB, Netgsm).

### Fiyat ajanı

- ❌→✅ 30 günden ileri bir dönem için öneri onaya gönderilirken onay süresi 30 gün sınırını aşıyordu ("expiresInMs çok büyük") ve öneri hiç oluşmuyordu — ajanın uzak tarih (bayram, sezon) önerileri sessizce kayboluyordu. Süre en fazla 30 gün (test eklendi).

### Satış CRM

- ✅ Telefon talebi → fırsat (aile, 20–23 Ara, Deluxe, 2+1) → teklif (fırsattan dolu gelir, fiyat gece gece kilitlenir: 3 × 3.500 = 10.500) → gönderildi → kabul → rezervasyon teklif fiyatıyla açıldı (oda 202 atandı, misafir kartı açıldı), fırsat "Kazanıldı".
- ❌→✅ Teklif PDF'inde **toplam yoktu** (metin "bu toplam ile açılır" diyordu): toplam satırı yanlış biçimde veriliyordu, hiç çizilmiyordu. Düzeltildi.
- ❌→✅ Teklif, gün kapanış ve bordro PDF'leri altlık yüzünden fazladan **boş sayfa** açıyordu (altlık alt kenar boşluğuna sığmayınca pdfkit yeni sayfa açar). Ortak altlık yardımcısı; sayfa sayısını ölçen test eklendi.
- ❌→✅ Kabulde açılan misafir kartı fırsata bağlanmıyordu (dosyada "Misafir kartı: —"). Bağlanıyor (test eklendi).
- 💡 "Gönder" e-posta göndermiyor, yalnız "gönderildi" işaretliyor (PDF elle iletilir). E-posta kanalı kurulu otelde doğrudan e-postayla gönderme eklenebilir.

### Acenteler

- ✅ Atlas Tur kontratı (Aralık DLX BB 2.730): acente adına rezervasyonda fiyat kontrattan (Deluxe 8.190, Standart 5.850, Suit 14.010 — 3 gece), kupon / promosyon kapalı, komisyon %12 = 982,80, vade çıkış + 30 gün (22 Oca 2027) cari listesinde doğru.
- ❌→✅ Gün gece yarısından önce kapatılınca yeni rezervasyon formu **dünü** varsayılan alıyor ve açılır açılmaz "Geçmiş tarihe rezervasyon açılamaz" diyordu (gece vardiyasında tam rezervasyon saatleri). Otelin "işlem günü" (takvim ile iş gününden geç olanı) ortak hâle getirildi; form ve mizan bunu kullanıyor.
- ❌→✅ Yeni rezervasyonda gönderim reddedilince hatalı alan (ör. telefon) sayfanın 1.000 px yukarısında kalıyordu; düğmeye basan kullanıcı "hiçbir şey olmadı" görüyordu. İlk hatalı alana kayılıp odaklanılıyor.
- ✅ (karar) Acente satışında yeni misafir yalnız ad soyadla açılır — iletişim acentede; diğer kaynaklarda telefon ya da e-posta zorunlu kalır (sözleşme ve entegrasyon testi; ekranda iletişimsiz acente rezervasyonu açıldı).
- ℹ️ Cari özeti "bu yıl" dönemini, liste ise bütün rezervasyonları gösteriyor (tarih süzgeci boşken); cariye aktarılan ekstralar dahil olduğu için satıştan büyük olabilir.

### Promosyonlar

- ✅ Erken rezervasyon %15 (≥ 45 gün, ≥ 2 gece) telefon satışında kendiliğinden: Deluxe 3 gece 10.500 → 8.925.
- ✅ HOSGELDIN (%20) daha avantajlı → kupon uygulanır: 8.400, "324 kullanım hakkı var" (500 − 176). Sadık Misafir 750 TL kuponu daha az avantajlı → "Kupon geçerli ama Erken Rezervasyon %15 daha avantajlı; kupon kullanılmaz". Olmayan kod → "kupon bulunamadı". Kupon "×" ile kaldırılır.

### Zincir

- ✅ Zincir kuruldu → yeni otel (DEMO-KAP; küçük harf kod büyütüldü) sihirbazı: kopyalanacaklar açıkça listeli (odalar, kullanıcılar, şifreler kopyalanmaz) → 3 oda tipi, 1 vergi, 1 sezon kopyalandı → otele geçiş → rezervasyon, misafir, folyo, acente, fiş listeleri boş (veri ayrık) → otel seçiciyle geri dönüş.
- ❌→✅ Zincir panosunda otel satırının doluluğu "%8,0", toplam kart "%7,7" (4 / 52) gösteriyordu: satır ana sayfanın tam sayı yuvarlamasını alıyordu. Aynı tek ondalıklı oran (test eklendi).

### Entegrasyon (genel API)

- ✅ Uygulama + 30 günlük anahtar (yalnız bir kez gösterilir, e-postayla gönderme uyarısı). Gerçek çağrılar: otel / rezervasyon / müsaitlik 200; kapsam dışı misafir okuma ve rezervasyon açma 403 "SCOPE_REQUIRED"; anahtarsız ve sahte anahtar 401; dakikada 10 sınırında 11. istek 429 "21 sn sonra tekrar deneyin". Rezervasyon okuma misafirin yalnız adını verir (telefon / e-posta sızmıyor).

### Aktörler / görevler

- ✅ Aktör paneli sağlıklı; LLM günlük maliyeti ($0,28 / $3) görünüyor. Hata sayıları açıklanabilir: fiyat ajanının 8 hatası düzeltilen onay süresi hatası (görevler gerekçeyle kapatılabilir); stok aktörünün 1 hatası depo tanımlanmadan kapanan sabahki adisyon (iş kaybolmamış, göreve düşmüş).
- 💡 Fiyat ajanı panelde "pricing-agent" olarak görünüyor (diğer ajanların Türkçe adı var).

### Donanım

- ✅ Test kapı kilidi eklendi → giriş penceresinde kart sayısı ve kodlayıcı çıktı → giriş (Defne Arslan, oda 312) → komut DONE: "2 yeni kart kodlandı (oda 312, geçerlilik 6 Ara 12:00)". Odada önceki misafir içerideyken giriş penceresi uyardı, başka oda seçildi.
- ℹ️ Demo verisinde 4 oda içeride misafir olmadan "dolu" işaretli (üretici çıkışları doğrudan veritabanına yazmış); oda önerisi bunlardan birini (205, dolu-kirli) aynı tip diye boş-temiz üst sınıfın önüne koydu. Gerçek kullanımda bayrak çıkışla düzelir; öneri sıralaması "dolu" bayrağını da cezalandırabilir.

### Satış teklifi — e-posta ve promosyon (yeni)

- ✅ (yeni) "Gönder" penceresi: **E-postayla gönder (PDF ekli)** — fırsatın adresi dolu gelir — ya da **Yalnız gönderildi işaretle**. E-posta otelin e-posta kanalından gider; teklifin "gönderildi" olması ile e-postanın kuyruğa yazılması aynı işlemde (biri olmazsa ikisi de olmaz). Kanal kapalıysa reddedilir, teklif taslakta kalır. PDF gönderim anında üretilir (veritabanında kopya tutulmaz); "Yeniden gönder" eki de yeniden üretir. Gönderim geçmişinde "Satış teklifi" kaynağıyla görünür. Uçtan uca doğrulandı: yerel SMTP'ye Türkçe kapak metni + 22 KB geçerli PDF eki geldi.
- ✅ (karar) Teklif fiyatı doğrudan satıştaki en avantajlı otomatik promosyonu kilitler: aynı Mart Suit 3 gece 18.000 yerine 15.300 (Erken Rezervasyon %15, resepsiyonla aynı). PDF'te liste fiyatı / indirim / toplam, e-postada indirim notu, ekranda indirim satırı. Kabulde rezervasyon indirimli toplamla açılır. Kupon teklifte yok.

### Kalan testler (9 madde) — 1. Roller ve yetkiler

- Hazırlık: altı rolün her biri için kullanıcı (kat, muhasebe, garson ekrandan / API'den açıldı).
- ❌→✅ **Zayıf şifre**: yalnız uzunluk denetleniyordu; "12345678" kabul edildi. Çok bilinen şifreler, tek karakter tekrarı, ardışık diziler (12345678, abcdefgh, 87654321) ve e-postayla aynı şifre reddediliyor (kullanıcı, sıfırlama, zincir kullanıcısı; test eklendi). Eski kuralla açılan kat görevlisi şifresi sıfırlandı.
- ✅ Okuma taraması: yöneticinin gezdiği 230 sayfadaki 107 okuma isteği beş rolle tekrarlandı (rol × modül tablosu). Kat görevlisi kasa, folyo, misafir CRM, muhasebe, bordro görmüyor; garson rezervasyon / misafir görmüyor; resepsiyon muhasebe, bordro, İK görmüyor. Müdürün bordro dönemlerini görmemesi tasarım (bordro muhasebede; onay kuyruktan).
- ❌→✅ **KVKK**: kat görevlisi geliş / gidiş / konaklayan listesinde misafirin telefonunu, kimlik özetini, plakasını ve konaklama tutarını görüyordu (liste ona "hangi oda boşalıyor" için açık). Satırlar görenin iznine göre ayıklanıyor: kişisel ayrıntı yalnız ön büro / misafir CRM yetkisine, tutarlar yalnız folyo / ödeme / kasa yetkisine (muhasebe tutarı görür, telefonu görmez). Ekranda bakiye hücresi "—".
- ✅ **Yazma taraması (kalıcı test)**: 1.175 uçtan 1.072'si izinli; her izinli uç × her rol için yetkisi olmayan istek denendi — **3.308 isteğin hepsi 403** (müdür 112, resepsiyon 660, kat 972, muhasebe 639, garson 925). İzin guard'ı artık istediği izni taşıyor; yeni bir uç yanlış korunursa test kırmızı olur.
- ✅ İzin guard'ı olmayan 103 uç kimliksiz denendi: yalnız 5'i 200 (sağlık, demo doğrulama sorusu, API dokümanı, iki widget betiği — kasıtlı); platform, görevler, işler 401; misafir bağlantıları belirteç denetimine takılıyor.
- ✅ Görevler (modül izniyle): garson fiyatlandırma görevini listede görmüyor, okuyamıyor, üstlenemiyor, kapatamıyor (403).

### 3. Sadakat (uçtan uca)

- ✅ Çıkış (kart ödemesi slip numarası zorunlu) → folyo kapandı → otomatik üyelik SDK-000001 (Klasik).
- ❌→✅ **Puan vergiler dahil hesaplanıyordu**: kural "vergiler hariç harcama ÷ 10" ama fiyata dahil KDV düşülmüyordu (3.934 TL folyo → 393 puan; doğrusu 3.576,36 → 357). Puan kalemlerin vergi hariç tutarından; spa kasası ödemesi de vergi hariç (test eklendi). Yerel kayıt eşitlemeyle 357'ye düzeldi (−36 düzeltme kaydıyla iz kaldı). **Canlıda program açık otelde daha önce yazılmış puanlar fazla olabilir** — gerekirse aynı eşitleme çalıştırılır.
- ❌→✅ Ödeme penceresinde tutar "3934.00" (makine biçimi) dolu geliyordu; Türkçe ekranda artık "3.934,00" (test eklendi).

### 4. KBS kimlik bildirimi (test sağlayıcısıyla — dışarı bir şey gitmez)

- ✅ Bağlantı testi başarılı (test ortamı). KBS açıkken girişte cinsiyet ve doğum tarihi zorunlu: eksikse pencere "KBS bildirimi için eksik bilgi — Mert Yılmaz: Cinsiyet, Doğum tarihi" diyor, alanlar "KBS bildirimi için zorunlu" işaretli.
- ❌→✅ **Kimlik politikası çelişkisi**: otelin politikası "yalnız rezervasyon sahibi" iken giriş penceresi bunu yazıyor, sunucu ise KBS yüzünden bütün yetişkinlerin kimliğini isteyip girişi reddediyordu. Pencere artık KBS açıkken "bütün yetişkinler" diyor; ret mesajı sebebi söylüyor: "KBS açık: her yetişkin Emniyete bildirilir: 1 yetişkinin kimliği eksik." (test eklendi).
- ✅ Giriş → kişi başına bildirim kuyruğa düştü ve gönderildi. Sağlayıcı reddedince (REJECT) satır hatalı kaldı, "Yeniden dene" ile gitti (ref TKBS-B2202A4D).
- ✅ Elle bildirildi işaretleme: not yazılmadan reddediliyor; notla "Elle bildirildi" oluyor ve iz kaydına düşüyor.

### 5. Misafir yorumları

- ✅ Elle ekleme (Booking, Almanca, 5,8/10): AI etiketi (karışık, konular / departmanlar) doğru, Almanca cevap önerisi uygun; "Cevaplandı" işaretlendi.
- ✅ Google CSV (3 satır) içe aktarıldı; trend: haftalık sayı / ortalama puan doğru (2/5 ve 4/5 → %60), konu ve departman dağılımı tutarlı.
- ❌→✅ **Dosya sütunlarında büyük "I"**: başlıklar Türkçe küçültüldüğü için "Review ID" → "review ıd" oluyor, "Yorum no" eşleşmiyordu. Kullanıcı elle eşlemeyi unutursa aynı dosyanın ikinci yüklemesi yorumları **mükerrer** yazacaktı (kimliksiz satırın anahtarı içerikten çıkar, kimlikli kayıtla tutmaz). Başlık karşılaştırması "ı/i" farkını yok sayıyor; aynı dosya artık "3 zaten var" diyor. Demirbaş Excel'i de aynı ortak karşılaştırmayı kullanıyor ("KATEGORI" eşleşir). Testler eklendi.
- ❌→✅ **Trend ve artış zili iş gününe bakıyordu**: gün kapanışı gecikince (yerelde 05.12'de kalmış) bu haftanın yorumları trendde ve olumsuz konu artışı hesabında yoktu — bugün girilen yorum görünmüyordu. Yorum girişi zaten takvim gününe göreydi; trend ve zil de artık takvim günü (test eklendi).
- ❌→✅ **Testler gerçek OpenAI'ye gidiyordu**: `.env`'de anahtar varsa uygulama ajanları gerçek sağlayıcıyla kuruyor, testin sahte modeli devreye girmiyordu — yorum / konsiyerj / bütçe / rapor sohbeti testleri yerelde kırmızı ve test verisi dışarı gidiyordu. Bu testler başlarken anahtarı düşürüyor (CI'da anahtar olmadığından orada görünmüyordu).
- ℹ️ Aynı platformun yorumu bir kez kimlikli, bir kez kimliksiz yüklenirse ikisi ayrı sayılır (anahtarlar farklı). Kimlik sütunu artık otomatik eşleştiği için pratikte nadir.

### 2. Misafir tarafı (telefon boyutu, 390 px)

- ✅ Personel "Bağlantı ver" → bağlantı + QR + davet / yenile / iptal. Misafir portalı (Pierre Dubois, FR → İngilizce): konaklama kartı, oda 211, hesabım, istek, oda servisi, otel iletişim.
- ✅ Hesabım: spa kalemi + bakiye (oda geceleri gün kapanışında düşer).
- ✅ İstek: "Towels / amenities" → personelde kaynak "Portal", kategori AMENITY, 1 saat hedefli açık talep.
- ✅ Oda servisi: köfte + ayran + servis ücreti = 635 TL → mutfak onayı → hazır → yola çıktı → teslim (odaya yaz) → folyoda "Oda Servisi · OS-2026-000083" 635 TL; köfte reçetesiyle dana kıyma 19,1 → 18,9 kg. "Tükendi" ürünü eklenemiyor.
- ❌→✅ **Oda servisi / paket servis panosu**: pencere açıkken sipariş ilerlerse (ör. hazır oldu) pencere açılıştaki sürümle gönderiyor, sunucu her denemede "siz bakarken değişti, ekran yenilendi" diyordu — pencere eski sürümde kaldığı için sonsuz döngü. Pencereler artık panodaki güncel siparişi kullanıyor (test eklendi; iki pano).
- ✅ Online check-in (John Smith, 2 yetişkin): kimlik + doğum tarihi + belge fotoğrafı ×2 → varış saati, ödeme tercihi, not → kurallar / aydınlatma / fotoğraf rızası + parmakla imza (onaysız gönderim geçmedi) → "gönderildi", numaralar maskeli (533••••87). Personel: inceleme bekleyen 1 → belgeler, fotoğraflar, imza, rızalar, not → Onayla.
- ℹ️ Veri: menü ve oda tipi adlarının İngilizce çevirisi girilmemiş (portal İngilizceyken "Deluxe Oda", "Izgara köfte"). Demo'da açık garson vardiyaları kullanıcısı olmayan e-postalarla (garson.ali…) — "götüren" listesinde görünüp seçilince reddediliyor (gerçek kullanımda vardiyayı giriş yapan kişi açar).
- ℹ️ Yerel geliştirmede belge okuma (MRZ) modülü Vite önbelleği eski olduğu için yüklenmedi (504 "Outdated Optimize Dep"); hata uyarı olarak gösteriliyor. Canlıda paket derlenmiş geldiği için geçerli değil.
- ℹ️ Oda servisi kartında 560 TL (ürünler), teslim penceresinde 635 TL (servis ücreti dahil) — kartta toplamın da gösterilmesi düşünülebilir.

### 6. Diğer tesis türleri (yurt, marina, apart, devremülk, klinik)

Zincire yeni tesis açıp kurulum sihirbazıyla (şablonu olanlar) ya da Ayarlar › Tesis türü ile kuruldu.

- ❌→✅ **Kurulum sihirbazı tesisin bilgilerini sıfırlıyordu**: zincirden açılan tesiste "Tesis adı" boş, para birimi her zaman TRY geliyordu — EUR açılan tesis farkına varılmadan kurulumda TRY'ye dönecekti. Bilgiler adımı artık tesisin mevcut adı, adresi, iletişimi, saat dilimi ve para birimiyle başlıyor (test eklendi; EUR apart kurulumda EUR kaldı).
- ❌→✅ **Yurt ve marinada sihirbazın açtığı odalar boşa gidiyordu** (karar: numara adımı atlanır): yatak ve bağlama yerleri kendi ekranında (cinsiyet / yatak harfi, iskele / boy-en ile) açılıyor; sihirbazın açtığı 8 "oda" marina planında görünmüyor ama ön büroda satılabilir sayılıyordu. Bu iki türde sihirbaz artık yalnız tipleri ve fiyatları kuruyor, yönlendirme notu gösteriyor; numara gönderilirse sunucu reddediyor (testler eklendi). Apart etkilenmiyor (daire bilgisi var olan odaya eklenir).
- ✅ **Yurt**: kız odası + 2 yatak → öğrenci (veli ile) → dönem (ücret "24.000,50" Türkçe yazımla doğru) → kayıt, 4 taksit (6.000,14 + 3 × 6.000,12 = 24.000,50) → 8.000 TL havale: 1. taksit kapandı, 2.'si 1.999,86 kısmi → yerleşme (cinsiyet öğrenci kartından geldi) → kart okutma ("kart1001" de tanındı, 20 sn çift okutma koruması, tanımsız kart "Red") → yoklama "İçeride", veli telefonu listede. Erkek öğrenciye kız odası yatağı ekranda önerilmiyor, API'den de reddediliyor. Kayıt süren yurtta tesis türü değiştirilemiyor.
- ✅ **Marina**: iskele + toplu bağlama yeri ("10,5 × 3,8 m") → tarife (1.250 TL/m/ay) → 11,2 m tekneye 10,5 m'lik yer önerilmedi; 15 m'lik yerde 3 ay = 12 m (tam metreye yuvarlanır) × 1.250 × 3 = 45.000 TL, boşluk 3,8 m → ön büroda giriş → elektrik ilk okuma (boş yer: başlangıç değeri) ve ikinci okuma 35 kWh × 4,75 = 166,25 TL teknenin folyosunda.
- ✅ **Apart**: sihirbazın odaları doğrudan daire; kira 650 € / aidat 80 € → 12 aylık sözleşme, kısmi aylar doğru (24/31 → 503,23 €; 7/31 → 146,77 €; toplam 7.800 € + 960 € aidat).
- ✅ **Devremülk**: malik (cari ile) → iki sabit hafta hissesi (101 · 28., 102 · 30.) → 2027 dağıtımı: 2 hafta "malik kullanımı" rezervasyonu.
- ✅ **Klinik**: uzmanlık, hizmet (1.500 TL, vergi "Diğer"), hekim (çalışma saatleri) → sağlık turizmi hastası → KVKK açık rıza olmadan klinik bilgi yazılamıyor; ıslak imzalı onay kaydedildi → randevu.
- ❌→✅ **Kısa gün adları**: hekim saat özeti ve İK hafta başlığı adın ilk üç harfini alıyordu — pazartesi de pazar da "Paz". Artık sözlükteki kısa adlar (Pzt … Paz; test eklendi; mevcut test hatayı "doğru" diye kilitlemişti).
- ❌→✅ **Klinikte geçmiş güne randevu açılabiliyordu** (dün 15:00 kabul edildi): gelmedi işi beş dakika içinde onu "gelmedi" yapıp ayardaki bedeli folyoya yazardı. Spa'daki kuralla aynı: bugünün geçmiş saatine (sonradan girilen hasta) açılır, önceki güne açılmaz / taşınmaz (test eklendi).
- ℹ️ Küçükler: veli telefonu biçimlenmeden saklanıyor (öğrencininki +90…); yurt panosunda otel terimleri (ADR, RevPAR, "satılabilir oda" = yatak); elektriği olmayan bağlama yeri elektrik okuma turunda listeleniyor; sihirbaz marina / yurtta da "oda tipi" diyor; apart daire düzenlemede kat ve tip (oda tipinden belli) boş geliyor; apart kiracı ve klinik hasta formunda uyruk serbest metin (diğer ekranlarda ülke listesi); klinik randevu penceresi bugün için 09:00'la açılıyor (geçmiş saat; boş saat önerileri 13:30'dan başlıyor).

### 7. Ayarlar

- ✅ **Rol / izin matrisi**: ön büronun "Rezervasyonları yönet" izni kaldırıldı → aynı oturumla rezervasyon açma 403, liste 200; izin geri verilince **aynı belirteçle** hemen geçti (yeniden giriş gerekmiyor). Müdür matrisi göremiyor ve değiştiremiyor (403 / 403; yalnız `roles.manage`, varsayılanda yönetici) — kendi yetkisini büyütemez. Yöneticinin satırı kilitli.
- ✅ **Sezonlar**: çakışan sezon sebebiyle reddedildi ("'Yaz' sezonuyla çakışıyor"); "1,6" çarpanı doğru okundu; teklif 3.500 × 1,6 = 5.600 "Yaz 2027".
- ✅ **Fiyat planı**: "4.200,00" Türkçe yazımla; plan geceleri sezon çarpanının yerine geçiyor; 3. yetişkin +500 satır toplamına yansıyor (oda tipi kartı 2 kişilik liste fiyatını gösteriyor).
- ❌→✅ **Fiyat planının "En az konaklama"sı hiçbir yerde uygulanmıyordu** (karar: kısa konaklama reddedilir): Temmuz planına "en az 3 gece" yazıldı ama resepsiyon da web sitesi de 1 gece satıyordu. Artık web sitesi / API / resepsiyon satışında plan gecesine düşen kısa konaklama reddediliyor ("Bu tarihlerde en az 3 gece konaklama gerekir ("Temmuz kahvaltılı" fiyat planı); seçilen 1 gece."); resepsiyon formu fiyat önizlemesinde uyarı ve "Fiyatı elle gir" ile gerekçeli istisna; web sitesi aracında oda kartı "Bu tarihlerde en az N gece" yazıp seçtirmiyor. Kanaldan gelen (satılmış) ve eski sistemden aktarılan rezervasyonlar takılmıyor; acente kontratı ve paket fiyatına uygulanmıyor (testler eklendi). **Açık:** en az gece kanal yöneticisine (OTA'lara) kısıt olarak gönderilmiyor — OTA'da kısa konaklama satılabilir, gelirse kabul edilir.
- ❌→✅ **Düzenleme formlarında tutar makine biçimindeydi** ("6500.00"): oda tipi taban fiyatı, fiyat planı (gecelik / ek yetişkin / çocuk), paket, spa hizmeti, menü ürünü artık Türkçe ekranda "6.500,00" ile açılıyor (okuma iki yazımı da zaten doğru anlıyordu; kayıt değişmeden kaydedilince tutar korunuyor).
- ✅ **Paketler**: "6.500,00" HB paket, bileşen ("Çift masaj 50 dk"). ℹ️ Bileşen yalnız düzenlemede ekleniyor (yeni paket penceresinde alan yok).

### 8. Küçük ekranlar

- ❌→✅ **Aktivite / aktör paneli**: dinamik fiyat ajanının Türkçe adı yoktu ("pricing-agent" görünüyordu). "Dinamik fiyat ajanı" eklendi; her aktörün Türkçe adı olduğunu denetleyen test eklendi.
- ✅ **Excel'den yükle (misafir)**: Türkçe klavyesiz büyük harf başlıklar ("ADI", "SOYADI", "TC KIMLIK NO", "DOGUM TARIHI") kendiliğinden eşleşti (yorum içe aktarmadaki "ı/i" düzeltmesi burada da işe yaradı; önceden "tc kımlık no" eşleşmezdi). Telefon biçimleri birleşti ("+90 (533) 222-33-44" → +905332223344); aynı belge noluk kayıt "zaten var"; geçersiz e-posta ve 31.02 tarihi satır numarasıyla reddedildi, hatalı satır varken yükleme kapalı.
- ❌→✅ **TC kimlik sağlaması Excel'de atlanıyordu**: "Belge türü" sütunu yoksa tür "Diğer" sayılıyor, "TC KIMLIK NO" sütunundaki geçersiz numara (12345678901) kabul ediliyordu — KBS'ye yanlış numara giderdi. Belge türü yoksa TR uyruklu 11 haneli numara TC kimlik sayılıyor: sağlaması denetleniyor, tür doğru yazılıyor (test eklendi).
- ❌→✅ **Eski sistemden geçiş**: aktarılmış projenin sayfası boş ekrana düşüyordu (beyaz sayfa). Sonradan eklenen veri türleri (içerideki konaklamalar, acente bakiyeleri, çek / senet) eski projenin raporunda yok; sayfa olmayan sayıyı okuyup çöküyordu. Raporda olmayan tür atlanıyor (test eklendi). Mutabakat: 25 rezervasyon, 75 oda-gece, 337.512,50 TL, 40 misafir — fark 0.
- ✅ **e-Defter**: eksik ayar / kilitsiz ay varken "Oluştur" kapalı, kontrol raporu her eksiği yeriyle söylüyor (7 → 1 → 0 hata); Kasım 2026 kilitlenip oluşturuldu: yevmiye, kebir, iki berat, defter raporu (GİB adlandırması `VKN-202611-Y-000000.xml`), borç = alacak.
- ❌→✅ **e-Defter oluşturma günü iş gününden alınıyordu** (gün kapanışı 05.12'de kaldığı için belgeye 05.12 yazıldı, bugün 08.12): belgenin oluşturma tarihi artık gerçek gün; "ay bitti mi" denetimi bilerek iş gününde kaldı (kapanışı yapılmamış günün geliri deftere girmemiş olurdu). Test eklendi.
- ✅ **Sanal POS ödeme bağlantısı** (test sağlayıcısı): rezervasyondan 3.900 TL ön ödeme linki → misafir sayfası (390 px; ad maskeli, tutar, son gün) → test kartıyla ödeme → "Ödendi · kart •••• 0008", folyoda 3.900 TL sanal POS ödemesi, listede ödenen 1.
- ❌→✅ **Tutar alanları (devamı)**: ödeme linki, karta iade, restoran adisyon ödemesi, muhasebe onay eşiği, marina hizmet fiyatı da "3900.00" yerine "3.900,00" ile açılıyor. **Restoran ödeme penceresinde gerçek hata**: garson tutarı Türkçe yazınca ("1.250,50") para üstü hesaplanamıyor, "verilen para yetmiyor" hatası çıkıyordu; tutar artık Türkçe yazımla okunuyor.
- ℹ️ Yerelde misafir uygulaması ayrı adreste (5176) olduğu için ödeme sonrası dönüş personel paneline düştü; canlıda ikisi aynı adreste — sorun değil. Taklit ödeme sayfası tutarı "3900.00" yazıyor (yalnız test sağlayıcısı). Ödenmiş linkte başlık hâlâ "Ödenecek tutar". e-Defter ayarlarında defter sahibi bilgileri otel bilgilerinden dolmuyor.

### 9. Telefon ekranı (360 px)

- ❌→✅ **Kat görevlisi "Görevlerim" yana kayıyordu** (sayfa 497 px): kart düğmeleri ("Üstlen ve başla · Bitti · Sorun var") tek satıra sığmıyor, "Sorun var" ekran dışına taşıyordu; misafir isteği tek satırlık rozette uzun metinle ekranı genişletiyordu. Düğmeler dar ekranda alt satıra iniyor, misafir isteği satır kıran not olarak görünüyor; sayfa 360 px.
- ✅ Kat görevlisi: görev panosu, kat haritası, kontrol, kayıp eşya, teknik servis — yatay taşma yok. Garson: masa planı, adisyonlar, oda servisi, paket servis, vardiyalar, mutfak ekranı — yatay taşma yok.

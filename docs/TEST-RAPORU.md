# Modül modül test raporu

Ortam: yerel (`hotelos_local`, canlının kopyası), panel http://localhost:5173, yönetici admin@hotel.local. Canlıya dokunulmaz.

Durum: ✅ sorunsuz · ⚠️ çalışıyor, not / küçük sorun · ❌ hata (düzeltildi / açık) · ⏳ sırada

| # | Modül | Ekranlar | Durum | Bulgular |
|---|---|---|---|---|
| 1 | Ayarlar ve fiyat planları (çekirdek) | /ayarlar /ice-aktar /kilavuz /kurulum /goc | ⏳ | |
| 2 | Kullanıcı, rol ve yetki (çekirdek) | /ayarlar/kullanicilar /ayarlar/roller | ⏳ | |
| 3 | Odalar ve oda planı (çekirdek) | /odalar /oda-plani | ❌→✅ | Otomatik atama, çıkışı gecikmiş misafirin odasını veriyordu (düzeltildi, test eklendi). Oda planı ekranı ayrıca denenecek. |
| 4 | Rezervasyon (çekirdek) | /rezervasyonlar /gruplar | ⚠️ | Yeni rezervasyon: müsaitlik, gece gece fiyat, KDV, iptal politikası, mükerrer misafir sorusu çalışıyor. Liste tablosunda "Durum" sütunu 1280 px'te kesiliyor. |
| 5 | Ön büro (giriş / çıkış) (çekirdek) | /on-buro | ✅ | Gecikmiş çıkış (ödeme → çıkış, oda kirliye düşer); giriş: önceki misafir içerideyse engel + başka oda seçimi, pasaport. |
| 6 | Folyo, ödeme ve kasa (çekirdek) | /folyolar /kasa | ✅ | Harcama (hazır açıklama, KDV önizleme, boş açıklama reddi), kartla kısmi ödeme (slip no zorunlu), bakiye doğru. Kasa ekranları ayrıca denenecek. |
| 7 | Gün sonu kapanışı (çekirdek) | /gun-kapanis | ⏳ | |
| 8 | Bildirim merkezi (çekirdek) | /bildirimler | ⏳ | |
| 9 | Onay kuyruğu (çekirdek) | /onaylar | ⏳ | |
| 10 | Aktivite akışı ve denetim kaydı (çekirdek) | /aktivite | ⏳ | |
| 11 | Aktör paneli ve görevler (çekirdek) | /aktorler /gorevler | ⏳ | |
| 12 | Günlük durum ve tahmin (çekirdek) | / | ⏳ | |
| 13 | Misafir kartı (CRM) (çekirdek) | /misafirler | ⏳ | |
| 14 | Misafir mesajları ve istekleri | /mesajlar /istekler | ⏳ | |
| 15 | WhatsApp / web chat ve AI asistan | /ayarlar/ai /ayarlar/mesaj-kanallari | ⏳ | |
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
- ⚠️ **Yan menü**: "Ön büro" başlığı altında 40'tan fazla madde (restoran, muhasebe, İK, bordro, stok…). Bölümlere ayırma kararı kullanıcıda.
- ⚠️ Ödeme penceresinde tutar kutusu "11546.25" gösteriyor; başka yerlerde Türkçe biçim (11.546,25).
- ℹ️ Kasa vardiyası açık değilken nakit ödeme alınabiliyor — Kasa modülünde bakılacak.
- ℹ️ Yerel kopyanın verisi eski: 46 gecikmiş çıkış, bazı odalarda misafirsiz "dolu" işareti (demo tohumu). Yazılım hatası değil.
- ℹ️ Muhasebe aktörü nakit ödemeyi kasaya işleyemeyip görev açtı ("Ön büro · Nakit · TRY için kasa / banka eşlemesi yok") — yapılandırma eksiği; mesaj nereden düzeltileceğini söylüyor.
- ℹ️ Yerelde sayfa geçişleri birkaç saniye: tünel üzerinden uzak veritabanı (canlıda yok).

### 3. Odalar — otomatik oda atama

- ❌→✅ Bugün girecek misafire, çıkış günü geçmiş ama hâlâ içeride olan misafirin odası atanıyordu (envanter o geceyi boş sayıyor). Giriş ekranı engelliyordu ama resepsiyon her seferinde oda değiştirmek zorunda kalırdı. Düzeltildi: bugünkü gelişte içeride misafiri olan oda aday değil; regresyon testi eklendi (oda servisi 60/60).

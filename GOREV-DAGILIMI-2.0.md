# FlexAI 2.0 — Görev dağılımı ve güncel durum

Tarih: 8 Aralık 2026. Bu dosya "kim, neyi, hangi sırayla" sorusunun tek cevabıdır. İki tarafın agent'ı da işe
başlamadan önce okur. Ayrıntılı maddeler [GOREVLER.md](GOREVLER.md)'de, mimari [FLEXAI-2.0.md](FLEXAI-2.0.md)'de.

**Dağılım:** **tek numara = Ahmet · çift numara = Ali Kemal** (değişmedi).

## Çakışmayı önleme kuralları

69 numaralı modül iki tarafta birden yazıldı ve birinin emeği boşa gitti. Tekrarlanmasın:

1. Yalnız **kendi numaranı** yap. Karşı tarafın modülünü devralmak ancak ikinizin kararıyla olur ve aşağıdaki tabloya
   yazılır.
2. Bir modüle başlamadan **önce** `main`'i çek, tablodaki "Üstlenen / başlangıç" hücresini doldurup yalnız bu dosyayı
   push et. Hücre doluysa o modüle dokunma.
3. Modül bitince GOREVLER'deki kutuları ve bu tabloyu aynı push'ta güncelle.
4. Ortak dosyalarda (`schema.prisma`, `contracts/index.js`, `permissions.js`, `events/catalog.js`, `modules.js`,
   `navigation.js`) küçük commit at, sık çek.
5. Yeni uç, aktör, olay ya da menü `hotel/contracts/modules.js` kataloğuna girmek zorunda (kapsama testleri kırılır),
   kılavuz aynı commit'te güncellenir.

## Şu an durum

| | |
|---|---|
| FlexAI 1.0 (1–68) | GOREVLER'de açık madde yok. Dış bağlantılar: [EKSIKLER-VE-DIS-BAGIMLILIKLAR.md](EKSIKLER-VE-DIS-BAGIMLILIKLAR.md) |
| 69 Göç sihirbazı | Bitti; yalnız Elektraweb adaptörü örnek dosyayı bekliyor |
| 72 Gözlem, yayın, paketleme | Yarısı bitti: katalog, paket, lisans, kullanım |
| 105 Kurulum sihirbazı + demo | Bitti (Ali; ilk 2.0 planında yoktu) |
| 96 Dış muhasebe aktarımı | Bitti (Ali · 14 Ara 2026; kullanıcı öne aldı). Logo ve Mikro biçimi örnek dosya bekliyor; Luca / Netsis ilk aktarımda doğrulanacak |
| 70 Kesintisiz çalışma | Sürüyor (Ali): sürekli yedek (aynı sunucu), aylık tatbikat, kurtarma kitabı, platformda Sistem sağlığı + alarm, tahliye listesi, çevrimdışı ön büro canlıda. Kalan: iki süreç (+ yedek sunucu) |
| 71 Güvenlik ve kimlik | Üç parça da yazıldı (Ahmet), kalan yalnız bağımsız sızma testi ve bağımlılık taraması. 1. parça giriş güvenliği (2FA, oturumlar, hesap kilidi, yeniden doğrulama, şifremi unuttum) main'de. **Canlıya almadan önce** sunucuda `SETTINGS_SECRET_KEY` tanımlı olmalı; "Şifremi unuttum" için `PLATFORM_SMTP_URL` ve `PLATFORM_MAIL_FROM` doldurulmalı (23 Aralık'ta boştu); ortak demo yönetici hesabı 14 gün sonra kurulum ister (o otelde Ayarlar → Güvenlik'ten rolü kapatın). 2. parça (destek erişimi, platform hesabına 2FA, güvenlik olayları ve uyarılar) yazıldı, 24 Aralık. **Ali'ye:** bu parça canlıya çıkınca platform hesabına ilk girişte telefonla iki adımlı giriş kurulur (2 dk), açık platform oturumları bir kez düşer. 2. parça 27 Aralık'ta canlıya çıktı. 3. parça (KVKK: başvuru, saklama ve silme, dosya onayı; Google / Microsoft ile giriş) yazıldı, 29 Aralık. **Ali'ye:** yeni kişisel veri alanı ekleyen modül onu `contracts/privacy-inventory.js`'e ve silme koduna yazar, yoksa test kırılır |
| 107 Otelci geri bildirimi | Bitti (Ahmet): A rezervasyon kartı ve misafir, B folyo ve çıkış, C kongre, satış ve panel. Açık kalan: vergi muafiyeti (mali müşavir cevabı bekleniyor) |
| 73 Mobil temel | Tamamlandı (Ahmet): 1. parça (telefona kurulan uygulama + anlık bildirim) canlıda, 29 Aralık. 2. parça (yüz / parmak iziyle giriş + uygulama kilidi) canlıda, 31 Aralık. 3. parça (internetsiz çalışma + ortak kamera, fotoğraf, imza) yazıldı, 31 Aralık. **Ali'ye:** zile uyarı açan modül ek iş yapmadan telefona da bildirim yollar; 76'nın ekranları `hotel/mobile`'a eklenir. **73 bitti, 76'ya başlayabilirsin**; internetsiz iş eklemenin üç adımı GOREVLER 73'ün 3. parça notunda |
| 74–95, 97–104 | Başlanmadı |

## Sıradaki işler

### Ahmet

| Sıra | Modül | Ne | Üstlenen / başlangıç |
|---|---|---|---|
| 1 | **69 kalanları** | Aşağıdaki liste | Ahmet · 11 Ara 2026 |
| 2 | **71 Güvenlik ve kimlik** | 2FA, SSO, oturumlar, socket kimliği, destek erişimi, KVKK altyapısı. 72, 77–79, 94 ve 100 buna bağlı | Ahmet · 23 Ara 2026 (3 parça: giriş güvenliği → destek erişimi + güvenlik olayları → KVKK + SSO) |
| 3 | **107 Otelci geri bildirimi** | Bitti. **Ali'ye:** VIP seviyesi 80'den öne alındı, 80 başlarken 107'nin notunu okuyun; bir oda artık iki rezervasyona ait olabilir (`shareId`), oda sayan sorgular paylaşımı bir kez saymalı | Ahmet · 26 Ara 2026 |
| 4 | **73 Mobil temel** | PWA kabuk, anlık bildirim, çevrimdışı kuyruk. 75 ve Ali'nin 76'sı buna bağlı | Ahmet · 29 Ara 2026 (3 parça: uygulama + bildirim → parmak izi / yüz → çevrimdışı + ortak parçalar) |

**69** (`modules/migration` Ahmet'te): kontrat ve yeni acente kartı aktarımı, kesme günü (kanal duraklatma + tam
senkron, delta), para birimi, ölçek ölçümü yapıldı (ayrıntı GOREVLER 69 durum notunda). Oda / oda tipi kurulum
sihirbazının (105) işi. **Kalan:** Elektraweb adaptörü — örnek dışa aktarım dosyası gelmeden yazılamaz.

**71 için not:** platform hesabı (`PlatformUser`, ayrı giriş, `PlatformAudit`) 72 içinde zaten yazıldı. Yeniden
kurulmaz; 71 yalnız **süreli destek erişimini** ve platform hesabına 2FA'yı ekler.

### Ali Kemal

| Sıra | Modül | Ne | Üstlenen / başlangıç |
|---|---|---|---|
| 1 | **70 Kesintisiz çalışma** | Sürekli yedek, geri yükleme tatbikatı, iki süreç, çevrimdışı ön büro. Bağımlılığı yok, ilk gerçek otelden önce şart | Ali · 14 Ara 2026 (yedek hedefi: aynı sunucu — kullanıcı kararı) |
| 2 | **72 kalanları** | Metrikler, ön yüz hata yakalama, durum sayfası, özellik bayrakları, yayın kapısı, sürüm notları, platform ekranı | |
| 3 | **74 ÖKC + e-Adisyon** | GMP3 adaptörü (TEST + 1 marka). Marka kararı ve cihaz gerekiyor; TEST adaptörüyle başlanabilir | |
| 4 | **76 Personel mobil** | **73 bitmeden başlamaz** | |
| — | **96 Dış muhasebe aktarımı** | Kullanıcı kararıyla öne alındı (14 Ara 2026). Bitti; kalan: Logo / Mikro adaptörü örnek dosya gelince | Ali · 14 Ara 2026 |

## Aşama aşama tam liste

Aşama sırayla ilerler. Aynı aşamada iki hat paralel çalışır.

| Aşama | Ahmet | Ali Kemal | Bekleme |
|---|---|---|---|
| 1 Sağlam zemin | 69, 71, 73 | 70, 72, 74 | 72'nin destek erişimine bağlı kısmı 71'i bekler |
| 2 Sahip ve okul | 75, 77, 79 | 76, 78 | 76 → 73 · 78 → 77 · 79 → 72 ve 77 |
| 3 Lüks misafir deneyimi | 81, 83 | 80, 82, 84 | 82 → 76 ve 80 |
| 4 Otonom operasyon | 85, 87, 89 | 86, 88 | 86 → 79 · 87 → 75 |
| 5 Gelir ve kârlılık | 91, 93 | 90, 92 | 92 → 87, 89 (Ahmet) ve 88, 90 |
| 6 Uyum ve finans | 95, 97 | 94, 96 | 94 → 71 ve 85 |
| 7 Resort ve dağıtım | 99, 101 | 98, 100 | 101 → 79 ve 86 · 100 → 71 |
| 8 Kalite, çevre, ağ | 103 | 102, 104 | 103 → 102 |

## Kod dışında bekleyen kararlar

Bunlar gelmeden ilgili modül TEST adaptörüyle yazılır, canlıya bağlanamaz:

- 69: Elektraweb'den örnek dışa aktarım dosyası.
- 70: yedek hedefi (bölge, nesne depolama) ve bütçesi.
- 71: sızma testi firması.
- 74: ÖKC markası ve cihaz; e-Adisyon kapsamı (mali müşavir).
- 96: Logo'dan dışa aktarılmış muhasebe fişi XML'i; Mikro'nun Excel aktarım şablonu.
- Sahaya çıkış: e-Fatura entegratörü, KBS tesis yetkisi, iyzico anahtarı.

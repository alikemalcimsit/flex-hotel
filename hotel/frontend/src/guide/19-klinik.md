# Klinik

Bu bölüm, türü **Klinik** olan tesisin ekranlarını anlatır: **Randevu takvimi**, **Hastalar** (hasta kartı, KVKK onayları, klinik bilgi), **Tedavi planları** (teklif, kabul, depozito, seanslar, sağlık turizmi), **Hizmetler & hekimler** ve **Klinik ayarı**; ayrıca hastanın **misafir portalında** gördüğü **Randevularım ve tedavi planım** kartını. Menüde **Klinik** bölümü yalnız klinik türündeki tesiste görünür; otelde, yurtta, marinada, apartta hiç çıkmaz.

Klinik paketi **ayakta tedavi + sağlık turizmi** içindir: muayenehane, poliklinik, diş kliniği, estetik / saç ekimi merkezi, fizik tedavi merkezi. Yatışlı hastane (servis, ameliyathane, ilaç orderı, hemşire gözlemi) bu paketin kapsamında değildir.

> **Dürüst not — dış bağlantılar yok:** Medula (SGK provizyon / fatura), e-Nabız, e-Reçete, MHRS ve Sağlık Bakanlığı bildirimleri **bağlı değildir**. Klinik bugün özel ücretli hasta (ve sağlık turizmi) için randevu, klinik kayıt, tedavi planı, tahsilat ve faturayı yönetir. SGK anlaşmalı hizmet veriyorsanız Medula işlemlerini kendi Medula yazılımınızda sürdürün.

Her ekran aynı düzende anlatılır: **nerede bulunur**, **ne yapar**, **ekranda gördüğünüz alanlar**, **adım adım**, **arka planda ne olur** ve **dikkat edilecekler**. Bölümün sonunda baştan sona işlenmiş örnekler (diş kliniğinde implant planı, estetik sağlık turizmi hastası, gelmeyen hasta, KVKK onayı ve klinik notu kimin gördüğü), izin tablosu ve sık sorulanlar vardır.

## Önce bilinmesi gereken kavramlar

### Tesis türü

Tesis türü Ayarlar → Otel bilgileri → **Tesis türü** alanından seçilir (Otel, Öğrenci yurdu, Marina, Apart / rezidans, Devremülk, **Klinik**). Tür menüyü ve adlandırmayı değiştirir; veri modeli aynıdır. Klinikte:

- Menüdeki "Odalar" **Muayene odaları**, "Oda planı" **Oda / yatak planı** adını alır. Muayene odaları, tedavi odaları, gözlem yatakları çekirdeğin **odalarıdır** (Ön büro → Muayene odaları ekranından açılır).
- Gün kapanışının folyoya yazdığı gecelik kalemin adı **Hizmet bedeli**'dir (yalnız yatak / konaklama rezervasyonlarında oluşur; ayakta tedavide gece kalemi yoktur).
- Odalar için **günlük temizlik görevi açılmaz** (muayene odasının temizliği randevu akışındadır); bir rezervasyon (ör. gözlem yatağı) çıkış yapınca çıkış temizliği görevi yine açılır.
- Klinikte **açık (gelmemiş) randevu ya da süren tedavi planı** varken tür değiştirilemez ("Klinikte açık 12 randevu / tedavi planı var"): hatırlatmalar ve seans faturalaması sessizce dururdu.

Rezervasyon, folyo, ödeme, kasa, fatura (e-Arşiv / e-Fatura), ön muhasebe ve misafir portalı klinikte **aynen** çalışır. Klinik paketi bunların üstüne kurulur; hiçbirini değiştirmez.

### Hasta = misafir kartı + hasta kartı

- **Hasta**, çekirdeğin **misafir kartıdır** (ad, soyad, telefon, e-posta, uyruk, kimlik; CRM'deki kart). Klinik bu karta bir **hasta kartı** ekler: **dosya no** (H-2026-00001 biçiminde, yıl yıl artar), doğum günü, cinsiyet, **sağlık turizmi hastası** işareti, **tercüman dili**, **idari not**.
- Aynı kişinin ikinci hasta kartı açılmaz: aynı misafir kartıyla tekrar "Yeni hasta" denirse var olan kart açılır.
- Yeni hasta formu çekirdeğin eşleştirme kuralını kullanır: aynı ad + aynı telefon / e-posta varsa **var olan misafir kartı** kullanılır; telefon / e-posta başka adlı bir karttaysa "Bu iletişim bilgisi başka bir karta kayıtlı" uyarısı çıkar, isterseniz **Yine de yeni kart aç** dersiniz.
- İki misafir kartı birleştirilirken (CRM → birleştir) yalnız birinde hasta kartı varsa hasta kartı kalan karta taşınır; **ikisinde de varsa birleştirme reddedilir** (iki ayrı klinik dosyası — onaylar, klinik veri, planlar — kendiliğinden birleştirilemez).

### İdari bilgi ile klinik bilgi ayrıdır (KVKK)

Sağlık verisi KVKK'da **özel nitelikli kişisel veridir**. Bu yüzden hasta kartı iki katmandır:

| Katman | İçerik | Kim görür |
| --- | --- | --- |
| **İdari** | Ad, iletişim, dosya no, doğum günü, randevular, tedavi planları (kalem ve tutar), hesaplar, KVKK onay durumu, idari not | `clinic.view` (sekreterya, muhasebe, müdür) |
| **Klinik** | Kan grubu, **alerjiler**, **kullandığı ilaçlar**, **kronik hastalıklar**, genel klinik not, **muayene notları** (şikâyet, bulgular, tanı + ICD-10 kodu, tedavi / öneri) | Yalnız `clinic.clinical` (hekim, başhekim) |

Klinik katman için dört kural vardır:

1. **Şifreli saklanır.** Veritabanında düz metin yoktur: alanlar AES-256-GCM ile mühürlenir, anahtar sunucunun ortamındadır (`SETTINGS_SECRET_KEY`, SMTP / SMS parolalarıyla aynı anahtar). Veritabanı yedeği ya da bir SQL sızıntısı tanı ve notları açmaz. Anahtar tanımlı değilse klinik veri yazılamaz ve okunamaz ("Sunucuda şifreleme anahtarı tanımlı değil" — 503); idari ekranlar çalışmaya devam eder.
2. **Her okuma izlenir.** Klinik bölümü açan herkesin adı, zamanı ve ne yaptığı **erişim izine** yazılır (Klinik bilgiyi görüntüledi / değiştirdi / not ekledi / imha etti). Bu iz silinmez; hastanın KVKK başvurusunda "verime kim baktı" sorusunun cevabıdır. Değişiklik denetim kaydında (Yönetim → Aktivite) yalnız "hangi alanlar değişti" görünür, **içerik görünmez**.
3. **Onaysız yazılmaz.** Klinik bilgi ya da muayene notu yazmadan önce hastadan güncel sürümde **KVKK aydınlatma metni (okundu)** ve **sağlık verisi için açık rıza** alınmış olmalıdır. Yoksa kaydet düğmesi "Klinik veri için hastanın güncel (sürüm 2) KVKK aydınlatma ve açık rıza onayı alınmalı" uyarısıyla durur.
4. **Saklama süresi vardır.** Klinik veri, hastanın son işleminden itibaren ayardaki yıl kadar (varsayılan 15) saklanır; süresi dolan veri yönetimin onayıyla imha edilir (bkz. Klinik ayarı).

Ekranlar da bu ayrıma uyar: takvim, randevu ve portal klinik bilgi göstermez; randevu notu alanı "İdari not (klinik bilgi yazmayın)" diye uyarır; canlı ekran tazeleme haberleri hasta adı ya da klinik içerik taşımaz.

### Hekim, hizmet, oda, cihaz

- **Hekim:** takvimde bir sütundur. Unvan (Dt., Uzm. Dr., Fzt.), uzmanlık, varsayılan muayene odası, renk, sıra ve **haftalık çalışma saatleri** (bir güne birden çok dilim: öğle arası için 09:00–12:30 + 13:30–18:00). İsteğe bağlı olarak bir personel hesabına bağlanır (bilgi amaçlı; yetkiyi rol matrisi verir).
- **İstisna:** hekimin güne özel **izni** (bütün gün ya da saat aralığı) ya da **ek çalışması** (ör. cumartesi 10:00–14:00). İzin, o saatte açık randevusu olan hekime verilemez.
- **Hizmet:** randevuda ya da planda seçilen işlem: ad, **süre**, **fiyat**, **vergi kategorisi**, uzmanlık, isteğe bağlı **cihaz**.
- **Muayene odası / yatak:** çekirdeğin odası. Randevu bir odayı tutar; aynı oda aynı saatte iki randevuya verilemez.
- **Cihaz:** lazer, röntgen, ünit, ultrason gibi paylaşılan ekipman. Hizmete bağlanırsa randevu cihazı da tutar; aynı cihaz aynı saatte iki randevuya verilemez.

### Hasta hesabı — para nerede durur?

Çekirdekte folyo (hesap) bir **rezervasyona** bağlıdır; ayakta tedavide ise konaklama yoktur. Bu yüzden klinik her hasta için çekirdekte **odasız, gecesiz, 0 TL'lik bir "hasta hesabı" rezervasyonu** açar:

- **Planın hesabı:** her tedavi planı kabul edilince kendi hesabını açar. Planın depozitosu, seans bedelleri ve transferleri buraya yazılır.
- **Genel hesap:** hastanın plansız işleri (tek seferlik muayene, gelmedi bedeli) için hastanın genel hesabı. İlk ücretli işte kendiliğinden açılır.

Hesap rezervasyonları "KLINIK-HESAP" kodlu, **odası olmayan** bir oda tipinde, **opsiyonlu** durumda açılır ve notunda "Klinik hasta hesabı — H-2026-00012 (konaklama değildir)" yazar. Bu yüzden: envanteri, doluluğu ve oda planını etkilemez; misafire "rezervasyon onayı" bildirimi gitmez; ön büronun **Gelecekler** listesinde görünmez; gün kapanışı onu **gelmedi** yapmaz. Bu oda tipine oda eklemeyin, satışa açmayın ve hesap rezervasyonlarını rezervasyon ekranından iptal etmeyin (iptal edilen hesaba kalem yazılamaz; klinik bir sonraki işte yeni genel hesap açar).

Ödeme, iade, folyo ve fatura **çekirdeğin ekranlarıdır** (Folyo, kasa ve ek hizmetler bölümü): hasta kartı → Hesaplar → **Folyo / ödeme** bağlantısı hastanın folyosunu açar. Bakiye sıfırlanıp folyo kapanınca fatura taslağı kendiliğinden açılır (fatura ayarlarında otomatik taslak açıksa); fatura e-Arşiv / e-Fatura olarak çekirdekten kesilir.

### Fiyat ve vergi

Hizmet fiyatı **otelin vergi ayarına göre** yorumlanır: vergi kategorisi (sağlık hizmetleri için genellikle **Diğer**) Ayarlar → Vergiler'de bir orana bağlanır. Vergi **dahil** tanımlıysa girdiğiniz fiyat hastanın ödeyeceğidir; **hariç** tanımlıysa fiyat matrahtır ve vergi üstüne eklenir (1.000 TL + %10 KDV = 1.100 TL). Klinik ekranlarındaki "esas tutar" girilen fiyattır; "toplam (vergili)" hastanın ödeyeceğidir. Folyoya yazılan kalemin toplamı ile planın teklif toplamı **kuruşu kuruşuna aynıdır** (her seans folyonun vergi motoruyla hesaplanır).

> KDV oranı hizmete göre değişir (muayene / tedavi, estetik işlem, ürün satışı). Doğru oranı mali müşavirinizle belirleyin; farklı oranlar için ayrı vergi kategorisi kullanın (ör. estetik işlemleri "SPA" kategorisine bağlayıp %20'yi oraya tanımlamak).

## Randevu takvimi

**Nerede:** Klinik → **Randevu takvimi** (`/klinik/takvim`). Adres `?gun=2026-12-07` ile belli bir güne açılır (zildeki bağlantılar böyle açar).

**Ne yapar:** günün randevularını **hekim sütunları × saat** ızgarasında gösterir. Boş hücreye tıklayınca o hekim ve saatle yeni randevu, randevuya tıklayınca ayrıntı (durum düğmeleri, taşıma) açılır.

**Ekranda:**

- Üstte **Önceki gün / Sonraki gün / Bugün**, gün seçici, **Hekim** süzgeci (tek hekimin günü), **İptal / gelmedi de göster** kutusu.
- Her hekim sütununun başında adı (hekimin rengiyle) ve uzmanlığı ya da o günkü çalışma saatleri; hekim o gün çalışmıyorsa "Bugün çalışmıyor".
- **Gri hücreler** hekimin o saatte çalışmadığını gösterir (öğle arası, mesai dışı, izin). Beyaz hücreler boş, randevu kutuları dolu saatlerdir.
- Randevu kutusu: başlangıç saati, hasta adı, hizmet ya da plan seansı ("TP-2026-0007 · İmplant seansı 2/3"), oda, durum. Renk duruma göre: planlandı beyaz, teyitli mavi, geldi / muayenede sarı, tamamlandı yeşil, gelmedi kırmızı, iptal soluk.
- Izgaranın adımı ve görünen saat aralığı Klinik ayarındadır (ör. 15 dakika, 08:00–20:00).

**Adım adım — yeni randevu:**

1. Boş hücreye tıklayın (ya da **Yeni randevu**). Hekim, gün ve saat dolu gelir.
2. **Hasta:** ad, soyad, dosya no ya da telefonla arayın ve seçin. Hasta yoksa önce Hastalar ekranından kart açın.
3. **Hizmet:** seçince süre, fiyat ve (varsa) cihaz hizmetten gelir. Hizmet seçmezseniz **Süre (dakika)** girin.
4. **Tedavi planı / Seans** (yalnız hastanın kabul edilmiş planı varsa görünür): plan seansına randevu vermek için planı ve bekleyen seansı seçin. Seans randevusunun fiyatı plandadır (randevuda fiyat yazmaz).
5. **Muayene odası:** boş bırakılırsa hekimin varsayılan odası. **Cihaz:** boş bırakılırsa hizmetin cihazı.
6. **Boş saatler** satırı seçilen hekim, gün ve sürede uygun başlangıçları gösterir (çalışma saati içinde, hekim / oda / cihaz boş, bugünse şu andan sonra). Birine tıklamak saati doldurur.
7. **İdari not:** "Refakatçiyle gelecek", "Tekerlekli sandalye" gibi. **Klinik bilgi yazmayın** (şikâyet, tanı); bu alan şifrelenmez ve takvimi gören herkes görür.
8. **Hekimin çalışma saati dışında** kutusu: hekimle konuşulmuş mesai dışı randevu için (ör. 18:30). İşaretlenmezse çalışma saati dışındaki randevu reddedilir.
9. **Kaydet.** Hastaya (kanal ve şablon varsa) **randevu bildirimi** gider.

**Arka planda:**

- **Çakışma iki kez denetlenir:** önce kayıt okunur ve anlaşılır mesaj verilir ("Hekim bu saatte başka bir randevuda (10:00–10:30). Başka bir saat ya da kaynak seçin."); iki sekreter aynı saniyede aynı saati verirse veritabanının kendi kuralı ikinciyi reddeder — çift randevu oluşmaz. Aynı hekim, aynı oda ve aynı cihaz ayrı ayrı denetlenir. **İptal ve gelmedi yer tutmaz**; o saat yeniden verilebilir. Bitişik randevular (10:00–10:30 ve 10:30–11:00) çakışmaz.
- **Çalışma saati:** randevu hekimin o günkü dilimlerinden **birinin içinde bütünüyle** kalmalıdır; öğle arasına taşan 12:15–12:45 randevusu reddedilir ("Randevu hekimin çalışma saati dışında").
- Form açılırken üretilen istek kimliği sayesinde çift tıklama ikinci randevu açmaz.
- Randevu denetim kaydına yazılır; açık takvimler kendiliğinden tazelenir.

**Adım adım — randevu ayrıntısı ve durumlar:**

Randevuya tıklayınca ayrıntı açılır: hasta (karta bağlantı), gün / saat, hekim, hizmet, oda / cihaz, fiyat, hesaba yazıldı mı, not. Düğmeler yalnız izinli geçişler için görünür:

| Durum | Anlamı | Buradan gidilebilecek |
| --- | --- | --- |
| **Planlandı** | Randevu verildi | Teyit edildi, Geldi, Gelmedi, İptal |
| **Teyit edildi** | Hasta telefonla / mesajla teyit etti | Geldi, Gelmedi, İptal |
| **Geldi (bekliyor)** | Hasta kayıt bankosunda / bekleme salonunda | Muayenede, Tamamlandı, İptal |
| **Muayenede** | Hekim muayeneye başladı | Tamamlandı |
| **Tamamlandı** | Muayene / seans bitti; bedel hesaba yazıldı | — |
| **Gelmedi** | Hasta gelmedi (elle ya da kendiliğinden) | — |
| **İptal** | Gerekçeyle iptal (gerekçe zorunlu) | — |

- **Tamamlandı** olunca: plansız randevuda hizmet bedeli hastanın **genel hesabına**; plan seansında seans **yapıldı** olur ve seans bedeli **planın hesabına** yazılır (depozito alınmamışsa reddedilir — bkz. Tedavi planları). Hastanın "son işlem" günü güncellenir (saklama süresi buna göre işler).
- **Gelmedi:** Klinik ayarında gelmedi bedeli varsa (ör. 500 TL) hastanın genel hesabına "Gelmedi bedeli · 2026-12-07" yazılır. Ayrıntıdaki **Gelmedi bedelini yazma** kutusuyla bedel bu randevu için silinir.
- Kapanmış randevu (tamamlandı, gelmedi, iptal) değiştirilemez; hasta yine gelirse yeni randevu açılır.
- **Taşı:** yalnız gelmemiş (planlandı / teyitli) randevu taşınır; hekim, oda, cihaz, gün, saat ve süre değişebilir. Saat değişince hastaya yeni bildirim gider ve hatırlatma yeniden kurulur.

**Dikkat:**

- Takvim herkese (`clinic.view`) açıktır; randevu açma, taşıma ve durum `clinic.schedule` ister (varsayılan ön büro / sekreterya ve müdür).
- Takvimde ve ayrıntıda **klinik bilgi yoktur**. Muayene notu hasta kartının Klinik bölümünden yazılır.
- Hekimin saatleri değişince var olan randevular **taşınmaz**; yeni saatlerin dışında kalan randevular takvimde gri alanda görünür, elle taşıyın.

## Hastalar

**Nerede:** Klinik → **Hastalar** (`/klinik/hastalar`); hasta kartı `/klinik/hastalar/:id`.

**Ne yapar:** hasta listesi (dosya no, ad, iletişim, doğum günü, yerel / sağlık turizmi, son işlem), arama (ad, soyad, dosya no, telefon, e-posta) ve yeni hasta kartı.

**Adım adım — yeni hasta (sekreterya):**

1. **Yeni hasta**'ya basın.
2. Ad, soyad, **telefon ya da e-posta** (en az biri; bildirimler buraya gider), uyruk (ülke kodu: TR, DE, GB…), doğum günü, cinsiyet.
3. Yurt dışından gelen hasta için **Sağlık turizmi hastası** kutusu ve **Tercüman dili** (Almanca, Arapça, Rusça…).
4. **İdari not:** ulaşım, refakatçi, ödeme tercihi. Klinik bilgi yazmayın.
5. **Kartı aç.** Dosya no verilir (H-2026-00042) ve kart açılır.
6. Hemen ardından kartın **KVKK onayları** bölümünden aydınlatma + açık rızayı kaydedin (aşağıda).

**Hasta kartının bölümleri:**

- **İdari bilgi:** telefon, e-posta, uyruk, **maskeli kimlik no** (son üç hane), doğum günü, cinsiyet, tercüman, **klinik veri saklama bitişi** (son işlem + saklama yılı), idari not. Ad, iletişim ve kimlik misafir kartındadır; değişiklik CRM'deki misafir kartından yapılır.
- **KVKK onayları:** güncel metin sürümü, durum rozeti (**Güncel onay var** / **Onay eksik** / **Açık rıza geri çekildi**), hastaya verilecek metinler (**Metinleri göster**), onay kaydı ve geçmişi.
- **Randevular:** bütün randevuları (gün, hekim, hizmet, durum).
- **Tedavi planları:** planlar (durum, seans ilerlemesi, toplam); klinik yetkisi olan **Yeni plan →** ile bu hastaya plan açar.
- **Hesaplar:** hastanın genel hesabı ve planlarının hesapları: hesap kodu (rezervasyon onay kodu), borç, ödenen, **bakiye**; **Folyo / ödeme →** çekirdeğin folyo ekranına gider (folyo görme yetkisiyle).
- **Klinik bilgi (özel nitelikli veri):** yalnız `clinic.clinical` olanlara görünür; diğerleri "Klinik bilgi gizli" kutusunu görür (kayıt olup olmadığı yazar, içerik yazmaz).

**Adım adım — KVKK onayı (sekreterya):**

1. Kartta **KVKK onayları** → **Metinleri göster**: aydınlatma metnini ve açık rıza metnini hastaya okutun / yazdırıp imzalatın (tablette elektronik onay da olur).
2. **Nasıl alındı:** **Islak imzalı form** ya da **Elektronik onay (tablet / portal)**.
3. **Aydınlatma + açık rızayı kaydet**. Kayıt metnin **sürüm numarasıyla**, kaydeden kişi ve zamanla saklanır. Islak imzalı formu dosyalayın.
4. Hasta açık rızasını geri çekerse (KVKK 11. madde başvurusu): **Açık rızayı geri çek** → başvuru / gerekçe → **Geri çek**. Bundan sonra yeni klinik veri yazılamaz; var olan veri yasal saklama süresince saklanır ve yetkili hekim okuyabilir (okuma yine izlenir). Hasta yeniden rıza verirse **Hasta yeniden rıza verdi — kaydet**.

**Adım adım — klinik bilgi ve muayene notu (hekim):**

1. Kartın en altında **Klinik bilgiyi göster**. Açtığınız anda okuma sizin adınızla erişim izine yazılır; bu yüzden bölüm kendiliğinden açılmaz ve ekran canlı tazelemede kendini yeniden okumaz (**Yenile** ile okursunuz, **Gizle** ile kapatırsınız).
2. **Bilgiyi düzenle:** kan grubu, alerjiler ("Penisilin — ürtiker"), kullandığı ilaçlar ("Metformin 1000 mg 2×1"), kronik hastalıklar, genel klinik not → **Kaydet**.
3. **Muayene notu ekle:** hekim, ICD-10 kodu (K04.0 gibi; isteğe bağlı), şikâyet, bulgular, tanı, tedavi / öneri → **Notu kaydet (silinemez)**. Notlar silinmez ve değiştirilmez; düzeltme yeni notla yapılır (tıbbi kayıt bütünlüğü).
4. **Erişim izi:** bu hastanın klinik verisine kim, ne zaman, ne yaptı (görüntüledi, değiştirdi, not ekledi, imha etti). Klinik yetkisi ya da klinik yönetimi görür.

**Dikkat:**

- Onay eksikse klinik bilgi ve not **kaydedilmez** (409 "Klinik veri için hastanın güncel (sürüm 1) KVKK aydınlatma ve açık rıza onayı alınmalı").
- KVKK metni Klinik ayarında değişirse **sürüm artar**: eski sürümde verilmiş onay yeni veri yazmaya yetmez; hasta bir sonraki gelişinde yeni metni onaylar.
- Ekran görüntüsü, çıktı ve e-postayla klinik bilgi paylaşmak sistem dışıdır; erişim izi yalnız ekrandaki okumaları kaydeder.

## Tedavi planları

**Nerede:** Klinik → **Tedavi planları** (`/klinik/tedavi-planlari`); plan sayfası `/klinik/tedavi-planlari/:id`.

**Ne yapar:** birden çok seans ya da işlemden oluşan tedaviyi teklif olarak hazırlar; hasta kabul edince seansları açar, depozitoyu ve seansları hastanın plan hesabına bağlar; sağlık turizminde konaklama, transfer ve tercümanı plana bağlar.

**Akış:**

| Adım | Kim | Ne olur |
| --- | --- | --- |
| **Taslak** | Hekim (`clinic.clinical`) | Kalemler (hizmet × seans × seans fiyatı), indirim %, depozito % (boşsa ayardaki), hekim, not. Kaydedince plan no verilir (TP-2026-0007) ve tutarlar hesaplanır. |
| **Teklif ver** | Hekim | Plan "Teklif verildi" olur; geçerlilik = bugün + ayardaki gün (varsayılan 30). Kalemler değişirse plan taslağa döner, yeniden teklif verilir. |
| **Hasta kabul etti** | Sekreterya (`clinic.schedule`) | Teklif geçerliyse plan "Kabul edildi (tedavide)" olur: her kalem için seans sayısı kadar **seans** açılır, **planın hesabı** açılır. Geçerliliği dolmuş teklif kabul edilmez ("yeniden teklif verin"). |
| **Depozito al** | Kasa yetkisi (`payment.receive`) | Çekirdeğin ödeme formu açılır; tutar kalan depozitoyla dolar. Ödeme planın hesabına (folyosuna) düşer. Eşik üstü tutar çekirdeğin büyük ödeme onayına gider. |
| **Seanslar** | Sekreterya | Seansa randevu verilir; randevu **Tamamlandı** yapılınca seans **yapıldı** olur ve bedeli hesaba yazılır. Randevusuz seans için **Yapıldı** düğmesi. |
| **Tamamlandı** | Kendiliğinden | Bekleyen seans kalmayınca plan tamamlanır. |
| **Kapanış ve fatura** | Kasa / muhasebe | Kalan bakiye ödenir, folyo kapanır (çekirdek), fatura taslağı açılır ve kesilir. |

**Tutarlar nasıl hesaplanır:**

- Kalem tutarı = seans fiyatı × seans sayısı × (1 − indirim). Kalemin tutarı **seanslara eşit bölünür**, kuruş farkı **son seansa** yazılır (1.000,00 × 3 seans × %7,5 indirim = 2.775,00 → 925,00 + 925,00 + 925,00; 100,01 × 3 × %50 = 150,02 → 50,00 + 50,00 + 50,02).
- **Esas toplam** = kalem tutarlarının toplamı. **Toplam (vergili)** = her seansın vergili tutarının toplamı (hastanın ödeyeceği). **Depozito** = vergili toplam × depozito % (kuruşa yuvarlanır).
- Seanslar yapıldıkça folyoya yazılan kalemlerin toplamı **teklifteki vergili toplamla kuruşu kuruşuna aynıdır**.

**Depozito kuralı:** plan kabul edildikten sonra seans randevusu verilebilir, ama **depozito alınmadan hiçbir seans "yapıldı" olmaz** ("Depozito alınmadan seans yapılamaz: kalan depozito 4.904,00. Plan → Depozito al."). Depozito yüzdesi 0 olan planda bu koşul yoktur. Depozito durumu plan sayfasındaki **Hesap ve depozito** bölümünde yazar: "Depozito alındı; seanslar işlenebilir." ya da "Kalan depozito …".

**Plan sayfasında:**

- **Teklif:** kalemler, indirim, esas ve vergili toplam, depozito, teklif günü, geçerlilik, kabul (kim, ne zaman); **Düzenle** / **Teklif ver** / **Hasta kabul etti** / **İptal**.
- **Hesap ve depozito:** hesap kodu, yazılan, ödenen, bakiye; **Depozito al** (depozito tamamsa **Ödeme al**), **Folyo / fatura →**. Hesap bir aksilikle açılamadıysa **Hesabı aç** düğmesi çıkar.
- **Seanslar:** her seans (ör. "İmplant seansı 2/3"), esas tutarı, randevusu (gün, saat, hekim) ya da yapıldığı zaman ve kişi, durum; **Randevu ver**, **Yapıldı**.
- **Sağlık turizmi:** tercüman, konaklama (rezervasyona bağlantı), transferler; **Konaklama / transfer ekle**.

**İptal:** gerekçe zorunlu. Bekleyen seanslar iptal olur; seansların **gelmemiş randevuları da iptal edilir**. Hastası şu an klinikte (geldi / muayenede) olan bir seans varsa plan iptal edilmez. Yapılmış seansların bedeli hesapta kalır; iade gerekiyorsa çekirdeğin folyo / ödeme ekranından **iade** istenir (dört göz onaylı).

**Dikkat:**

- Kabul edilmiş plan **değiştirilemez** (seanslar ve hesap açıldı). Tedavi değişirse planı iptal edip yeni plan açın ya da ek işlem için ek plan açın.
- Plan kalemine katalogdan hizmet seçmek zorunlu değildir ("Serbest kalem": özel protez, laboratuvar ücreti).
- Fiyatı kalemde değiştirmek hizmet kataloğunu değiştirmez.

### Sağlık turizmi paketi

Plan sayfasında **Konaklama / transfer ekle**:

- **Otel konaklaması:** oda tipi (kendi oteliniz ya da anlaşmalı otel için tanımladığınız oda tipi: ör. "Anlaşmalı otel — standart"), giriş, çıkış, kişi, isteğe bağlı **paket fiyatı** (boşsa tarife fiyatı; elle fiyatta not zorunlu). Kaydedince hastanın misafir kartıyla **çekirdekte onaylı bir rezervasyon** açılır ve plana bağlanır. Bu gerçek bir konaklamadır: kendi folyosu, gece ücreti, giriş / çıkış, KBS kimlik bildirimi ve rezervasyon onayı bildirimi çekirdekte işler. Bir plana bir konaklama bağlanır; değişiklik rezervasyon ekranından yapılır.
- **Transferler:** yön (karşılama: havalimanı → otel; uğurlama; diğer: otel ↔ klinik), gün / saat, nereden, nereye, uçuş no, fiyat. Transfer **Yapıldı** işaretlenince fiyatı planın hesabına yazılır ("Transfer · İstanbul Havalimanı → Otel (2026-12-09 14:30)"); **İptal** edilen transfer yazılmaz.
- **Tercüman dili ve notu:** plana ve hasta kartına yazılır; hasta "sağlık turizmi hastası" olarak işaretlenir.

> Anlaşmalı otel başka bir firmaysa, onların sistemine erişim yoktur: anlaşmalı oteldeki odaları kendi tesisinizde bir oda tipi + odalar olarak tanımlayın (kontenjanınız kadar), konaklamayı bu tipte açın; otelin size kestiği fatura ön muhasebede gider olarak işlenir.

## Hizmetler & hekimler

**Nerede:** Klinik → **Hizmetler & hekimler** (`/klinik/tanimlar`).

**Ne yapar:** hizmet kataloğu, hekimler ve çalışma saatleri, hekim izni / ek çalışma, uzmanlıklar, cihazlar.

**Adım adım — hizmet (klinik yönetimi):** **Hizmet ekle** → ad ("İmplant seansı"), süre (5–600 dk), fiyat, vergi kategorisi, uzmanlık, cihaz (randevuda tutulur), etkin → **Kaydet**. Fiyat değişikliği yalnız yeni randevu ve planlara yansır; açık randevu kendi fiyatını taşır. Pasif hizmet formlarda çıkmaz.

**Adım adım — hekim (klinik yönetimi):** **Hekim ekle** → unvan, ad soyad, uzmanlık, varsayılan oda, personel hesabı (isteğe bağlı), renk, sıra, etkin; **Haftalık çalışma saatleri**: her satır bir gün + başlangıç + bitiş; öğle arası için aynı güne iki satır. Aynı günde çakışan dilim kaydedilmez. Pasif hekim takvimde sütun olmaz ve randevu almaz.

**Adım adım — izin / ek çalışma (sekreterya ya da yönetim):** hekimin satırında **İzin / ek çalışma** → gün, tür (**İzin / kapalı** ya da **Ek çalışma**), **Bütün gün** ya da saat aralığı, not → **Ekle**. İzin verilen aralıkta açık randevu varsa kayıt reddedilir ("Hekimin bu aralıkta 3 açık randevusu var; önce randevuları taşıyın ya da iptal edin."). Bütün gün izin, o günün ek çalışmasını da kapatır. Silmek için **Sil**.

**Uzmanlıklar ve cihazlar:** adla eklenir; **Pasif yap** ile listeden kalkar (geçmiş kayıtlar bozulmaz).

## Klinik ayarı

**Nerede:** Klinik → **Klinik ayarı** (`/klinik/ayar`, klinik yönetimi).

| Alan | Varsayılan | Etkisi |
| --- | --- | --- |
| Takvim adımı | 15 dk | Izgara ve boş saat önerisinin adımı (5, 10, 15, 20, 30, 60) |
| Takvim başlangıcı / bitişi | 08:00 / 20:00 | Takvimde görünen saat aralığı |
| Hatırlatma | 24 saat | Randevudan bu kadar önce hatırlatma (0 = gönderilmez) |
| Gelmedi için bekleme | 30 dk | Bitişten bu kadar sonra gelinmemiş (planlandı / teyitli) randevu **kendiliğinden** "Gelmedi" olur (0 = yalnız elle) |
| Gelmedi bedeli | 0 | Gelmedide hastanın genel hesabına yazılır (0 = yok) |
| Varsayılan depozito % | 30 | Yeni planın depozito yüzdesi (planda değiştirilebilir) |
| Teklif geçerliliği | 30 gün | Teklif verilince geçerlilik bitişi |
| KVKK aydınlatma metni / açık rıza metni | Örnek metin | Hastaya verilen metinler; **değişince sürüm artar** |
| Klinik veri saklama | 15 yıl | Son işlemden itibaren saklama süresi |

**Saklama süresi ve imha:** ayar sayfası saklama süresi dolan hastaları sayar ("4 hastanın klinik verisinin saklama süresi doldu"). **Süresi dolanları imha et** (onaylı) şifreli klinik bilgiyi ve muayene notlarının içeriğini kalıcı olarak siler; hastanın kimliği, randevuları, folyosu ve faturası (yasal muhasebe kaydı) kalır; işlem erişim izine "imha etti" olarak yazılır. İmha kendiliğinden yapılmaz: yasal süreyi (hasta dosyası saklama yükümlülüğü) hukuk danışmanınızla teyit edin.

## Arka planda çalışanlar

| İş | Sıklık | Ne yapar |
| --- | --- | --- |
| Gelmedi + hatırlatma | 5 dakikada bir | Bekleme süresi dolan açık randevuları "Gelmedi" yapar (bedel ayarına göre) ve **Klinik** zilini çalar ("3 randevu kendiliğinden gelmedi işaretlendi" — bağlantı o günün takvimine); hatırlatma zamanı gelen randevulara hatırlatma kuyruğa yazar (bir kez; saat değişirse yeniden) |

**Bildirimler** (Yönetim → Bildirimler → Şablonlar): **Klinik randevu bildirimi** (randevu açılınca / taşınınca) ve **Klinik randevu hatırlatması**. Değişkenler: `{misafirAdi}`, `{hizmetAdi}`, `{hekimAdi}`, `{randevuTarihi}`, `{randevuSaati}`, `{otelAdi}`, `{otelTelefonu}`. Şablonlar ilk kullanımda Türkçe ve İngilizce hazır gelir; e-posta ve SMS kanalı açık değilse gönderilmez (randevu bozulmaz). Mesajlarda **klinik bilgi yoktur**; şablona tanı / tedavi yazmayın.

## Misafir portalı: Randevularım ve tedavi planım

Hastanın portal bağlantısı (rezervasyondan gönderilen bağlantı; sağlık turizmi konaklamasının ya da hasta hesabının) açıldığında **Randevularım ve tedavi planım** kartı görünür: dosya no, yaklaşan randevular (gün, saat, hekim, hizmet, teyit durumu), tedavi planları (ad, durum, seans ilerlemesi, toplam, ödenen, kalan depozito, teklifin geçerlilik günü). **Tıbbi bilgi (tanı, not, alerji) gösterilmez.** Randevu değişikliği portaldan yapılmaz; hasta kliniği arar. Kart Türkçe, İngilizce, Almanca ve Rusça görünür.

## İzinler

| İzin | Ne verir | Varsayılan roller |
| --- | --- | --- |
| `clinic.view` | Takvim, boş saat, randevular, hastaların idari kartı (onay durumu, hesaplar), tedavi planları, tanımlar, ayarın okunması | Müdür, Ön büro, Muhasebe |
| `clinic.schedule` | Randevu aç / taşı / durum; hasta kartı (idari) ve KVKK onayı; plan kabulü ve iptali; seans "yapıldı"; sağlık turizmi paketi ve transfer; hekim izni / ek çalışma | Müdür, Ön büro |
| `clinic.clinical` | Klinik bilgi (alerji, ilaç, kronik hastalık, kan grubu) ve muayene notlarını okuma / yazma — her okuma erişim izine; tedavi planı hazırlama ve teklif; erişim izi | Müdür |
| `clinic.manage` | Hizmetler, hekimler ve çalışma saatleri, uzmanlık, cihaz, klinik ayarı (KVKK metni, saklama), veri imhası, erişim izi | Müdür |
| `payment.receive` (çekirdek) | Depozito ve ödeme almak | Ön büro, Müdür, Muhasebe |
| `folio.view` (çekirdek) | Hasta hesabının folyosunu görmek | Ön büro, Müdür, Muhasebe |

**Hekimler için rol:** sistemde sabit roller vardır (Yönetici, Müdür, Ön büro, Kat hizmetleri, Muhasebe, Yiyecek & İçecek); ayrı bir "Hekim" rolü yoktur ve kişiye özel izin verilmez. Hekimlere klinik veriyi açmak için hekim kullanıcılarını bir role toplayıp o role **Yönetim → Roller ve izinler** matrisinden `clinic.clinical` (ve `clinic.view`) verin. Örnek düzen: başhekim ve hekimler **Müdür** rolünde (bütün klinik izinleri varsayılan); sekreterya **Ön büro** (klinik veri yok); muhasebe **Muhasebe** (yalnız görür). Klinikte hiç kullanılmayan bir rolü (ör. Yiyecek & İçecek) "hekim rolü" olarak ayırıp ona `clinic.view` + `clinic.schedule` + `clinic.clinical` vermek de olur — o rolün eski izinlerini matristen kaldırmayı unutmayın.

## Örnekler

### Örnek 1 — Diş kliniği: implant planı (3 seans + kontrol, %10 indirim, %30 depozito)

**Kurulum (bir kez):** Ayarlar → Vergiler: "KDV %10", **hariç**, uygulandığı kalem **Diğer**. Hizmetler & hekimler: uzmanlık "Ağız ve diş sağlığı"; hekim **Dt. Ayşe Demir** (varsayılan oda M1, Pzt–Cmt 09:00–12:30 + 13:30–18:00); hizmetler **Muayene** (30 dk, 1.000 TL) ve **İmplant seansı** (60 dk, 15.000 TL).

1. **Pazartesi 10:00** — sekreter hastayı açar: Deniz Yılmaz, +90 555 123 45 67 → dosya **H-2026-00042**. KVKK onayları → metni imzalatır → **Islak imzalı form** → kaydet. Rozet "Güncel onay var".
2. Takvimde Dt. Ayşe'nin 10:30 hücresi → hasta Deniz Yılmaz, hizmet **Muayene** (30 dk, 1.000 TL), oda boş (M1 gelir) → kaydet. Hastaya SMS: "Flex Diş: 07.12.2026 10:30 randevunuz alındı (Dt. Ayşe Demir)".
3. Hasta gelir: **Geldi** → Dt. Ayşe çağırır: **Muayenede**. Hekim kartta **Klinik bilgiyi göster** (erişim izine "Dt. Ayşe · görüntüledi") → alerji "Lateks", ilaç "Yok" → kaydet; **Muayene notu**: şikâyet "Sol alt 36 numara eksik", bulgu "Kemik yeterli (panoramik)", tanı "K08.1 diş kaybı", tedavi "İmplant planlandı" → kaydet.
4. Muayene biter: **Tamamlandı** → hastanın genel hesabına "Muayene · Dt. Ayşe Demir" **1.100,00 TL** (1.000 + %10). Sekreter kartta Hesaplar → **Folyo / ödeme →** → kartla 1.100 TL alır; folyo kapanır, e-Arşiv taslağı açılır.
5. Dt. Ayşe **Yeni plan**: "Sol alt implant", kalemler **İmplant seansı × 3 × 15.000** ve **Kontrol muayenesi × 1 × 1.000**, indirim **%10**, depozito **%30** → kaydet → **TP-2026-0007**:
   - indirimsiz 46.000,00; indirim 4.600,00; **esas toplam 41.400,00**;
   - **vergili toplam 45.540,00** (41.400 + %10);
   - **depozito 13.662,00** (45.540 × %30).
   Ardından **Teklif ver** (geçerlilik 30 gün → 6 Ocak 2027).
6. Hasta düşünür, ertesi hafta kabul eder: sekreter **Hasta kabul etti** → seanslar açılır: İmplant seansı 1/3, 2/3, 3/3 (her biri **13.500,00** esas) ve Kontrol 1/1 (**900,00** esas); planın hesabı açılır.
7. Sekreter **Depozito al** → tutar 13.662,00 dolu gelir → kart → kaydet. "Depozito alındı; seanslar işlenebilir."
8. Seans 1/3'e randevu (Seans: İmplant seansı 1/3; süre 60 dk hizmetten) → seans günü Geldi → Muayenede → **Tamamlandı**: planın hesabına "TP-2026-0007 · İmplant seansı (seans 1/3)" **14.850,00 TL** (13.500 + %10).
   - Depozito alınmamış olsaydı **Tamamlandı** "Depozito alınmadan seans yapılamaz" uyarısıyla dururdu.
9. Seans 2/3 ve 3/3 aynı şekilde; kontrol muayenesi (randevusuz yapıldıysa seans satırında **Yapıldı**) → plan **Tamamlandı**, seans 4/4. Hesapta yazılan **45.540,00**, ödenen 13.662,00, **bakiye 31.878,00**.
10. Hasta son seansta kalan 31.878,00'i öder → folyo bakiyesi sıfır → folyo kapanır → **fatura taslağı** (45.540,00) → muhasebe e-Arşiv olarak keser.

### Örnek 2 — Estetik sağlık turizmi: Almanya'dan rinoplasti hastası (4 gece otel + havalimanı transferi)

**Kurulum:** anlaşmalı otelle 5 odalık kontenjan: Ayarlar → Oda tipleri "OTEL — Anlaşmalı otel standart" (taban fiyat 3.000 TL), 5 oda (H-201…H-205). Hizmet "Rinoplasti operasyonu" (180 dk, 100.000 TL, vergi kategorisi estetik için tanımladığınız oran).

1. Hasta Anna Müller, uyruk **DE**, e-posta → **Sağlık turizmi hastası**, tercüman **Almanca** → **H-2026-00051**. KVKK metninin Almanca çevirisini **Elektronik onay (tablet)** ile onaylatır.
2. Uzm. Dr. Mert Kaya (video görüşmeden sonra) plan: "Rinoplasti paketi", **Rinoplasti operasyonu × 1 × 100.000**, **Kontrol muayenesi × 2 × 0** (pakete dahil), depozito **%20** → **Teklif ver**. Hasta e-postayla kabul eder → sekreter **Hasta kabul etti**.
3. Hasta depozitoyu havaleyle gönderir → **Depozito al** → yöntem **Havale / EFT** → tutar → kaydet.
4. Plan → **Konaklama / transfer ekle**:
   - Otel konaklaması: oda tipi **Anlaşmalı otel standart**, giriş 9 Aralık, çıkış 13 Aralık (4 gece), 1 kişi, paket fiyatı **12.000** + not "Anlaşmalı otel paketi" → çekirdekte Anna Müller adına **onaylı rezervasyon** açılır (onay kodu, kendi folyosu; otel bildirimi gider).
   - Transfer 1: **Karşılama**, 9 Aralık 14:30, İstanbul Havalimanı → Otel, uçuş **LH1300**, **1.500 TL**.
   - Transfer 2: **Uğurlama**, 13 Aralık 10:00, Otel → İstanbul Havalimanı, 1.500 TL.
   - Tercüman notu: "Operasyon ve kontrollerde yanında".
5. 9 Aralık: şoför hastayı alır → transfer 1 **Yapıldı** → planın hesabına "Transfer · İstanbul Havalimanı → Otel (2026-12-09 14:30)" 1.500 TL (+ vergi). Ön büro konaklamanın **girişini** yapar (KBS bildirimi çekirdekte).
6. 10 Aralık operasyon randevusu → **Tamamlandı** → operasyon bedeli planın hesabına. 11 ve 12 Aralık kontroller (0 TL; seans yapıldı olur, folyoya kalem düşmez).
7. 13 Aralık: konaklamanın çıkışı (otel folyosu: 4 gece paket 12.000 TL, ayrı ödenir / plan hesabına aktarılmaz), transfer 2 **Yapıldı**. Plan **Tamamlandı**; kalan bakiye kartla ödenir → plan folyosu kapanır → fatura (yabancı uyruklu hasta: e-Arşiv; fatura TL, isterseniz döviz karşılığı notu).
8. Portal: Anna konaklama bağlantısını açar → **Randevularım ve tedavi planım** kartı Almanca: kontrol randevuları, plan ilerlemesi, ödenen ve kalan. Lateks alerjisi gibi tıbbi bilgi portalda görünmez.

### Örnek 3 — Gelmeyen hasta

Ayarda gelmedi bekleme süresi **30 dk**, gelmedi bedeli **500 TL**.

1. Selin Kara'nın 9 Aralık 09:00–09:30 randevusu (Planlandı). Hatırlatma 8 Aralık 09:00'da gitti.
2. Hasta gelmez, kimse işaretlemez. 10:00'dan sonraki ilk turda (5 dk'da bir) randevu kendiliğinden **Gelmedi** olur; hastanın genel hesabına "Gelmedi bedeli · 2026-12-09" 500 TL (+ vergi ayarına göre) yazılır; **Klinik** zili: "1 randevu kendiliğinden gelmedi işaretlendi" (bağlantı o günün takvimine).
3. Hasta 10:15'te gelir ("trafik"): sekreter yeni randevu açar (09:00 yeri boşalmıştır; gelmedi yer tutmaz). Bedeli silmek isterse: hastanın genel hesabının folyosunda kalemi çekirdeğin iptal (void) akışıyla iptal eder (onaylı).
4. Elle işaretlemede bedeli baştan yazmamak için: randevu ayrıntısı → **Gelmedi** → **Gelmedi bedelini yazma** kutusu → işaretle.
5. Plan seansına ait randevu gelmedi olursa seans **bekliyor** kalır; yeni randevu verilir (seans iki kez faturalanmaz).

### Örnek 4 — KVKK: onay, sürüm ve klinik notu kim görür

1. Sekreter **Ön büro** rolündedir: hasta kartında idari bilgiyi, onay durumunu, randevuları, planları ve hesapları görür; **Klinik bilgi gizli** kutusunu görür. Klinik uca doğrudan gitse bile 403 alır.
2. Muhasebe **Muhasebe** rolündedir: kartı ve plan tutarlarını görür, randevu açamaz, klinik veriyi göremez.
3. Dt. Ayşe **Müdür** rolündedir (`clinic.clinical`): **Klinik bilgiyi göster** → okuma erişim izine yazılır. Onay eksik bir hastaya not yazmaya çalışınca "Klinik veri için hastanın güncel (sürüm 1) KVKK aydınlatma ve açık rıza onayı alınmalı".
4. Yönetim KVKK metnini günceller (Klinik ayarı → metin → Kaydet): "Kaydedildi; KVKK metni sürüm 2 — hastalardan yeni onay alınmalı". Eski hastaların rozeti **Onay eksik** olur; bir sonraki gelişlerinde yeni metni onaylarlar. Var olan klinik veri okunmaya devam eder.
5. Hasta "verilerime kimler baktı?" diye başvurur: klinik yetkili kartta **Erişim izi** → liste (ör. "Klinik bilgiyi görüntüledi · ayse@klinik · 07.12.2026 10:42", "Klinik not ekledi · …"). Başvuruya cevap bu listeye göre yazılır.
6. Hasta açık rızasını geri çeker → sekreter **Açık rızayı geri çek** (gerekçe: "Yazılı başvuru 12.12.2026") → yeni not yazılamaz; mevcut kayıt yasal süre boyunca saklanır.

## Sık sorulanlar

**Hasta hesabı neden rezervasyon listesinde görünüyor?** Folyo, ödeme ve fatura çekirdekte rezervasyona bağlıdır; hasta hesabı odasız, 0 TL'lik, opsiyonlu bir rezervasyondur (notunda "Klinik hasta hesabı" yazar). Envanteri ve doluluğu etkilemez, ön büronun gelecekler listesinde ve gün kapanışının gelmedi işinde yer almaz. Rezervasyon ekranından iptal etmeyin.

**Depozitoyu aldım ama "depozito alınmadan seans yapılamaz" diyor.** Ödeme onaya gitmiş olabilir (büyük ödeme eşiği): onaylanana kadar bakiyeye girmez. Ya da ödeme başka bir folyoya alınmıştır (hastanın genel hesabı); plan sayfasındaki **Depozito al** düğmesini kullanın.

**Randevu "çalışma saati dışında" diyor ama hekim o gün çalışıyor.** Randevu hekimin dilimlerinden birinin içinde **bütünüyle** kalmalıdır: 12:15'te başlayan 30 dakikalık randevu 12:30'daki öğle arasına taşar. Hekimin o gün izni olabilir (İzin / ek çalışma). Hekimle konuşulduysa **Hekimin çalışma saati dışında** kutusunu işaretleyin.

**Aynı saate iki hasta vermem gerekiyor (ör. çift ünit).** Aynı hekim aynı anda iki açık randevu alamaz. Çift ünitli çalışma için iki ayrı oda tanımlayın ve hekimin yardımcısını ikinci "hekim" olarak ekleyin ya da randevuları ardışık verin.

**Hekim notu yanlış yazdı, nasıl silerim?** Muayene notları silinmez ve değiştirilmez (tıbbi kayıt bütünlüğü). Doğrusunu yeni not olarak "Düzeltme: …" diye ekleyin.

**Sekreter tanıyı görebilir mi?** Hayır. Klinik bilgi yalnız `clinic.clinical` iznine açılır; takvim, randevu notu, portal ve bildirimler klinik bilgi taşımaz. Randevunun "idari not" alanına tanı yazılmamalıdır.

**Şifreleme anahtarı kaybolursa ne olur?** Klinik veri açılamaz. `SETTINGS_SECRET_KEY` sunucu yedeğinin parçasıdır; anahtarı güvenli bir yerde ayrıca saklayın, değiştirmeyin.

**Medula / e-Nabız / e-Reçete var mı?** Hayır (bkz. bölüm başındaki not). SGK provizyonu ve e-Reçete kendi yazılımınızda; bu sistem ücretli hasta ve sağlık turizmi içindir.

**Hasta portalından randevu alabilir mi?** Şimdilik hayır; portal kartı randevuları ve planı yalnız gösterir. Randevu sekreterya tarafından verilir.

**Plan kabul edildikten sonra fiyat değişti.** Kabul edilmiş plan değişmez (hasta o teklifi onayladı). Fark için ek plan açın ya da planı iptal edip yeni plan hazırlayın; yapılmış seansların bedeli hesapta kalır.

**Klinik veriyi ne zaman silmeliyim?** Ayardaki saklama süresi (varsayılan son işlemden itibaren 15 yıl) dolunca Klinik ayarı → **Süresi dolanları imha et**. Süreyi yürürlükteki mevzuata göre hukuk danışmanınızla belirleyin; imha geri alınamaz.

**Tesis türünü klinikten otele çeviremiyorum.** Açık randevu ya da süren (teklif / kabul edilmiş) plan varken tür değişmez. Randevuları kapatın / iptal edin, planları tamamlayın ya da iptal edin.

# Marina

Bu bölüm, türü **Marina** olan tesisin ekranlarını anlatır: **İskele planı**, **Tekneler**, **Sözleşmeler** (bağlama sözleşmesi), **Sayaç okuma** (elektrik / su), **Kara hizmetleri** (çekme, indirme, yıkama …) ve **Tanımlar** (iskeleler ve bağlama yerleri, tarifeler, hizmet listesi, ayarlar). Menüde **Marina** bölümü yalnız marina türündeki tesiste görünür; otelde ve yurtta hiç çıkmaz.

Her ekran aynı düzende anlatılır: **nerede bulunur**, **ne yapar**, **ekranda gördüğünüz alanlar**, **adım adım**, **arka planda ne olur** ve **dikkat edilecekler**.

## Önce bilinmesi gereken kavramlar

### Tesis türü

Tesis türü Ayarlar → Otel bilgileri → **Tesis türü** alanından seçilir (Otel, Öğrenci yurdu, Marina, Apart / rezidans). Tür menüyü ve adlandırmayı değiştirir; veri modeli aynıdır. Marinada menüdeki "Odalar" **Bağlama yerleri**, "Oda planı" **Bağlama takvimi** adını alır. Rezervasyon, folyo, kasa, fatura ve KBS kimlik bildirimi marinada da aynen çalışır.

- Marinada süren ya da başlayacak bağlama sözleşmesi varken tür değiştirilemez (sayaç, kara hizmeti ve sözleşme uyarıları sessizce dururdu).

### İskele, bağlama yeri, tekne, sözleşme

- **İskele:** kodu (A, B, P1 — 1–4 harf / rakam) ve adı olan iskele ya da ponton. Bir iskelede en fazla 200 bağlama yeri olur.
- **Bağlama yeri:** çekirdekte bir **odadır**; numarası iskele kodu + numaradır: **A-12**. Oda tipi **bağlama sınıfıdır** (ör. "12 m'ye kadar"). Yerin **en büyük boyu**, **en büyük eni**, varsa **derinliği** (en büyük su çekimi), **elektriği** (amper), **suyu** ve sayaç numaraları vardır. Listeler doğal sırayla gösterilir (A-2, A-10'dan önce).
- **Tekne kartı:** ad, tür (yelkenli, motoryat, gulet, katamaran, şişme bot), **boy (LOA)**, **en**, **su çekimi**, **bayrak**, ruhsat no, bağlama limanı, kaptan ve **sigorta** (şirket, poliçe, bitiş). Teknenin **sahibi bir misafir kartıdır**: iletişim, kimlik, KBS ve folyo onun adına.
- **Bağlama sözleşmesi:** teknenin bir bağlama yerine **günlük**, **aylık** ya da **sezonluk** bağlanmasıdır. Sözleşme açılınca o yere sözleşme süresince bir **rezervasyon** açılır (sahip misafirdir); tutarı gecelere dağılır, gün kapanışı her gece tahakkuk eder. Teknenin gelişi ön büroda **giriş** (bağlandı), ayrılışı **çıkış** (ayrıldı) olarak yapılır.

### Fiyat nasıl hesaplanır

**Tutar = metre fiyatı × faturalanan boy × birim** (gün / ay / sezon). Faturalanan boy, tekne boyunun yukarı yuvarlanmışıdır (ayara göre bir üst metreye ya da yarım metreye) ve tarifenin **en küçük faturalanan boyundan** az olamaz.

Örnek: aylık tarife 400 € / m / ay, tekne 11,2 m → faturalanan boy 12 m. İki aylık sözleşme: 400 × 12 × 2 = **9.600 €**. Marina müdürü "uzun dönem" gerekçesiyle 600 € indirim yaparsa sözleşme tutarı 9.000 € olur.

- **Sezonluk** sözleşme tarifenin sezonunu (ör. 1 Kasım – 30 Nisan, kışlama) kapsar; sezon başladıktan sonra açılırsa form kalan geceye düşen tutarı **öneri** olarak gösterir (uygulamak indirimdir, yetki ister).
- Tarife **değişmez**: yeni fiyat için yeni tarife açılır, eskisi pasife alınır. Açılmış sözleşme kendi metre fiyatını, boyunu ve tutarını taşır.

## İskele planı

**Nerede:** Marina → **İskele planı** (`/marina/plan`).

**Ne yapar:** bir iskelenin bağlama yerlerini satır, günleri sütun olarak gösterir; her sözleşme teknenin adı ve boyuyla bir şerittir.

**Ekranda:** üstte bugünün özeti (**bağlama yeri**, **bağlı**, **kapalı** — arıza / bakım, **boş**), iskele seçimi, pencere (14 / 31 / 62 gün), önceki / sonraki hafta ve **Bugün**. Şerit renkleri: yeşil **bağlı**, mavi **gelecek**, gri **ayrıldı**, çizgili kırmızı **arıza / bakım** (yer kapatma). Satırın başında yerin numarası, en büyük boyu × eni ve elektriği.

**Adım adım:** şeride basın → sözleşmenin sayfası açılır. Boş bir yere tekne bağlamak için **Yeni sözleşme** (form tekneye uygun boş yerleri önerir).

**Dikkat:** yer kapatma (arıza, bakım, rezerve) ön büronun oda ekranından yapılır: Ön büro → **Bağlama yerleri** → yer → arızaya / hizmet dışına al. Kapalı yer sözleşme önerisinde çıkmaz.

## Tekneler

**Nerede:** Marina → **Tekneler** (`/marina/tekneler`).

**Ne yapar:** tekne kartlarını listeler; yeni kart açılır, teknenin sayfasından sözleşme açılır.

**Ekranda:** süzgeç (**Tümü**, **Bağlı**, **Sözleşmesi süren / başlayacak**, **Sözleşmesi yok**, **Sigortası girilmemiş, bitmiş ya da 30 gün içinde bitecek**), arama (tekne adı, ruhsat no, sahibin adı), boy × en, sahip, şu anki yeri ve tarihleri, durum rozetleri (bağlı / gelmedi, sigorta).

**Adım adım — yeni tekne:**

1. **Yeni tekne**'ye basın.
2. **Sahip:** ad, soyad, telefon ya da e-posta, uyruk. Aynı telefon / e-postada başka adlı bir misafir kartı varsa ekran adayları gösterir: aynı kişiyse o kartı seçin, farklıysa "yeni kart aç" deyin.
3. **Tekne:** ad, tür, **boy**, **en** (zorunlu; virgül kabul edilir: 12,4), su çekimi, **bayrak**, ruhsat no, bağlama limanı, kaptan.
4. **Sigorta:** şirket, poliçe no, bitiş günü.
5. **Tekne kartını aç**.

**Teknenin sayfası:** kart (düzenle), sahip (misafir kartına bağlantı), sigorta durumu, bağlama sözleşmeleri ve kara hizmetleri. **Bağlama sözleşmesi** düğmesi formu bu tekneyle açar.

**Dikkat:** teknenin ölçüsü büyütülürse bağlı olduğu / sözleşmeli olduğu yere sığmalıdır; sığmıyorsa kayıt reddedilir, önce yeri değiştirin. Kartın ölçüsü değişince açılmış sözleşmenin faturalanan boyu değişmez. Süren / gelecek sözleşmesi ya da planlanmış kara hizmeti olan tekne silinmez.

## Sözleşmeler

**Nerede:** Marina → **Sözleşmeler** (`/marina/sozlesmeler`).

**Ne yapar:** bağlama sözleşmelerini listeler; yeni sözleşme açılır.

**Ekranda:** süzgeç (**Süren ve başlayacak**, **Gelmedi**, **Bağlı**, **Ayrıldı**, **İptal**, **Tümü**), tür ve iskele, arama (tekne, sahip, yer), tarih, durum, tutar ve **bakiye** (folyolardan; borç kırmızı).

**Adım adım — yeni sözleşme:**

1. **Yeni sözleşme**'ye basın; tekneyi arayın (teknenin sayfasından açtıysanız tekne seçilidir).
2. **Tarife**yi seçin: günlükse **ayrılış günü**, aylıksa **ay sayısı**; sezonluk tarife sezonun tarihlerini kendisi getirir. İsterseniz iskeleyi daraltın.
3. Form **uygun bağlama yerlerini** listeler: tekneye sığan (boy, en, su çekimi), tarifenin sınıfında, tarihlerde boş ve kapalı olmayan yerler — **en küçük uygun yer önce** (büyük yerler büyük teknelere kalsın). Her yerde boşluk (yerin boyu − teknenin boyu), elektrik ve su görünür.
4. Yeri seçin; fiyat dökümü görünür (metre fiyatı × faturalanan boy × birim).
5. Marina müdürüyseniz **indirim** ve gerekçesini girin.
6. **Sözleşmeyi aç**.

**Arka planda:** sözleşme ile rezervasyon **tek işlemde** açılır; biri açılamazsa hiçbiri açılmaz. Tekne kilitlenir: aynı tekneye eşzamanlı iki sözleşme açılamaz; teknenin aynı tarihlerde süren başka sözleşmesi varsa reddedilir. Ardışık sözleşme serbesttir (biri bittiği gün diğeri başlar). Yer bu arada dolduysa ekran yerleri tazeler. Aynı form iki kez gönderilirse ikinci sözleşme açılmaz.

**Sözleşmenin sayfası:** durum, sözleşme tutarı, **folyo bakiyesi**, tekne ve sahip, fiyat dökümü (tarife, metre fiyatı, faturalanan boy, birim, liste tutarı, indirim), folyolar, bu sözleşmeye yazılan sayaç okumaları ve kara hizmetleri. **Ön büroda aç** rezervasyon ekranına götürür: teknenin gelişi (giriş), ayrılışı (çıkış), iptal, tarih değişikliği, ödeme ve fatura oradadır.

**Dikkat:** sözleşmeli bir tekne ön büroda (oda planı, oda değişikliği) **sığmadığı bir yere taşınamaz** ve bağlama yeri olmayan bir odaya taşınamaz. Sözleşmeli yerin sınıfı (oda tipi) değiştirilemez. Tekne ayrıldıktan sonra yerde **yer kontrolü** görevi açılır (kat hizmetleri panosunda "çıkış temizliği": halat, usturmaça, enerji kutusu); bağlı teknenin yeri için günlük görev açılmaz.

## Sayaç okuma

**Nerede:** Marina → **Sayaç okuma** (`/marina/sayac`): **Okuma turu** (`/marina/sayac/tur`) ve **Okumalar** (`/marina/sayac/gecmis`).

**Ne yapar:** bağlama yerlerinin elektrik / su sayacı okunur; tüketim önceki okumadan hesaplanır ve **yerde bağlı teknenin folyosuna** kalem yazılır.

**Okuma turu — ekranda:** sayaç türü (**Elektrik** / **Su**), iskele, birim fiyat (ayardan), her yerin sayaç numarası, **son okuması** ve yerdeki tekne. Yeni değeri yazınca satır tüketimi ve folyoya yazılacak tutarı gösterir.

**Adım adım:**

1. Sayaç türünü ve iskeleyi seçin.
2. Her yerin yeni değerini yazıp **Kaydet**'e basın (ya da Enter).
3. Sayaç değiştiyse (yeni sayaç sıfırdan başlar) **Sayaç değişti** kutusunu işaretleyin.

**Arka planda:** okuma yerin satırını kilitler; aynı sayacın iki okuması sıraya girer, "önceki okuma" hep tutarlıdır. Birim fiyat okuma anında okumaya yazılır (sonraki fiyat değişikliği eski okumayı etkilemez). Yer boşsa okuma **başlangıç değeri** olur (kimseye yazılmaz). Değer önceki okumadan küçükse ya da tüketim olağan dışı yüksekse kaydedilmez. Aynı okuma iki kez gönderilirse ikinci okuma ve ikinci kalem yazılmaz.

Örnek: elektrik fiyatı 0,4550 € / kWh, son okuma 15.000, yeni değer 15.165,5 → tüketim 165,5 kWh → folyoya **75,30 €** ("Elektrik A-12: 165,5 kWh × 0,4550").

**Okumalar — ekranda:** zaman, yer, sayaç, değer (önceki), tüketim ve folyoya yazılan tutar; tür ve gün aralığı süzgeci. Marina müdürü sayacın **son okumasını** gerekçeyle **geri alabilir** (yanlış yazılan değer): folyo kalemi ters kayıtla düşer, sonraki okuma bir öncekinden hesaplanır.

**Dikkat:** tüketim yerdeki **bağlı** tekneye yazılır; tekne ayrılmadan önce son okumayı alın. Ayrılmış teknenin folyosu kapandıysa kalem yazılmaz (folyoyu ön büroda yeniden açıp kalemi elle işleyin).

## Kara hizmetleri

**Nerede:** Marina → **Kara hizmetleri** (`/marina/hizmetler`).

**Ne yapar:** karaya alma (travel lift), denize indirme, yıkama, karada bekleme gibi hizmetlerin siparişi; "yapıldı" denince tutar folyoya yazılır.

**Ekranda:** durum süzgeci (**Planlandı**, **Yapıldı**, **İptal**, **Tümü**), gün aralığı, plan günü (geçmiş günde bekleyen sipariş vurgulanır), hizmet, tekne ve yeri, tutar (yapıldıysa) ya da birim fiyat.

**Adım adım:**

1. **Yeni sipariş**: tekne, hizmet, gün ve adet (günlük hizmette gün sayısı) → **Planla**. Form tahmini tutarı gösterir.
2. İş bitince satırdaki **Yapıldı** → tutar hesaplanır, teknenin **bugünkü sözleşmesinin** folyosuna yazılır.
3. Vazgeçilirse çarpı düğmesiyle gerekçeli **iptal**.

**Arka planda:** hizmetin birimi **adet başına** ya da **tekne metresi başına**dır. Metre başına hizmette sözleşmenin faturalanan boyu kullanılır (18,50 € / m × 12 m = 222 €). Birim fiyat sipariş açılırken siparişe yazılır. Sipariş kilitlenir; iki kişi aynı siparişe aynı anda "yapıldı" diyemez, ikinci kalem yazılmaz.

**Dikkat:** teknenin bugün geçerli sözleşmesi yoksa "yapıldı" reddedilir (kalemin yazılacağı folyo yoktur) — önce sözleşme açın (yalnız hizmet için gelen tekneye günlük sözleşme). Yapılmış siparişin iptali marina müdüründedir ve kalemi ters kayıtla düşürür.

## Tanımlar

**Nerede:** Marina → **Tanımlar** (`/marina/tanimlar`): **İskeleler ve yerler** (`/marina/tanimlar/iskeleler`), **Tarifeler** (`/marina/tanimlar/tarifeler`), **Hizmet listesi** (`/marina/tanimlar/hizmet-listesi`), **Ayarlar** (`/marina/tanimlar/ayarlar`).

**İskeleler ve yerler:** iskele aç / düzenle / sil (yalnız boş iskele silinir); iskelenin bağlama yerleri, ölçüleri, elektrik / su, sayaç numaraları ve şu an yerdeki tekne. **Toplu ekle** aynı ölçüde bir dizi yer açar (A-1 … A-40); tek yer de açılır. Bağlama sınıfı Ayarlar → **Oda tipleri**'nden gelir.

- İskele kodu değişince yerlerin numarası da değişir (A-12 → P-12).
- Yerin ölçüsü küçültülürse yerdeki / sözleşmeli tekneye sığmalıdır; sözleşmeli yerin sınıfı değişmez.
- Süren / gelecek sözleşmesi ya da açık arıza kaydı olan yer kaldırılmaz; kaldırılan yerin geçmiş sözleşmeleri ve okumaları durur.

**Tarifeler:** ad, tür (günlük / aylık / sezonluk), **metre fiyatı**, bağlama sınıfı (boşsa bütün sınıflar), en küçük faturalanan boy, sezon başı ve sonu (sezonlukta). Etkin / pasif anahtarı; pasif tarife yeni sözleşmede seçilmez.

**Hizmet listesi:** ad, fiyat birimi (**adet başına** / **tekne metresi başına**), fiyat, etkin. Yeni fiyat yalnız yeni siparişlere uygulanır.

**Ayarlar:** elektrik ve su **birim fiyatı** (4 ondalığa kadar: 0,4550), **faturalanan boy** yuvarlaması (bir üst metre / bir üst yarım metre) ve **bitecek sözleşme uyarısı** (kaç gün önce; 0 = kapalı).

**Günlük uyarı (zil):** günde bir kez marina yetkililerine iki zil düşebilir: **bitecek sözleşmeler** (ayardaki gün içinde biten ve yenilenmemiş — aynı tekneye sonrası için sözleşme açılmışsa uyarılmaz) ve **sigortası olmayan / bitmiş bağlı tekneler**. Zil bağlantısı ilgili listeyi açar.

## Sık sorulanlar

- **"Tekne bu yere sığmıyor" diyor ama yer büyük görünüyor.** Boy, en ve (girilmişse) su çekimi ayrı ayrı denetlenir; hata mesajı hangisinin aştığını yazar (ör. "en 4,6 m > 4,2 m").
- **"Bu tarihlerde zaten sözleşmeli" diyor.** Teknenin aynı tarihlerde süren / gelecek başka sözleşmesi var; mesaj yerini ve tarihlerini yazar. Uzatma için ön büroda rezervasyonun tarihini değiştirin ya da bittiği gün başlayan yeni sözleşme açın.
- **Okuma "önceki okumadan küçük" diye reddediliyor.** Sayaç değiştiyse **Sayaç değişti**'yi işaretleyin; yanlış yazılmış bir önceki okuma varsa marina müdürü onu geri alır.
- **Kara hizmeti "geçerli sözleşme yok" diyor.** Tekne bugün bağlı değil ve bugünü kapsayan bir sözleşmesi yok; kalemin yazılacağı folyo yok. Günlük sözleşme açıp tekrar deneyin.

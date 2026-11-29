# Öğrenci yurdu

Bu bölüm, türü **Öğrenci yurdu** olan tesisin ekranlarını anlatır: **Öğrenciler** (öğrenci kartı ve veliler), **Kayıt ve taksit** (dönemlik kayıt, taksit durumu, dönemler), **Kapı ve yoklama** (kart okutma, yoklama, giriş-çıkış kaydı, izinler), **Yemek listesi** ve **Odalar ve yataklar**. Menüde **Yurt** bölümü yalnız yurt türündeki tesiste görünür; otelde hiç çıkmaz.

Her ekran aynı düzende anlatılır: **nerede bulunur**, **ne yapar**, **ekranda gördüğünüz alanlar**, **adım adım**, **arka planda ne olur** ve **dikkat edilecekler**.

## Önce bilinmesi gereken kavramlar

### Tesis türü

Her tesisin bir türü vardır: **Otel** ya da **Öğrenci yurdu** (Ayarlar → Otel bilgileri → **Tesis türü**). Tür yalnız menüyü ve adlandırmayı değiştirir; veri modeli aynıdır. Yurtta menüdeki "Odalar" **Yataklar**, "Oda planı" **Yatak planı** adını alır. Rezervasyon, folyo, kasa, fatura ve KBS kimlik bildirimi yurtta da aynen çalışır.

- Yurtta süren ya da başlayacak kayıt varken tür değiştirilemez (öğrencilerin kapı geçişi, yoklaması ve taksit takibi sessizce dururdu).
- Zincirde yurttan açılan yeni tesis (yeni otel sihirbazı, genel parametreler) yine yurt olur.

### Yatak, oda, kayıt

- **Yurt odası:** numara (101), kat, blok, **kız / erkek / karma**. Oda yataklara bölünür.
- **Yatak:** çekirdekte bir odadır ve numarası odanın numarası + harftir: **101-A**, **101-B**. Oda planı, kat hizmetleri, rezervasyon ve müsaitlik yatağı tek tek görür. Yatağın **tipi** (ör. "4 kişilik oda yatağı") Ayarlar → Oda tipleri'ndendir ve dönem ücretini belirler.
- **Dönem:** kayıt dönemi (ör. 2026-2027 Güz): başlangıç (yerleşme), bitiş (ayrılış günü), pansiyon (varsayılan yarım pansiyon), varsayılan taksit planı ve yatak tipine göre **dönem ücreti**.
- **Dönemlik kayıt:** öğrencinin bir dönem için bir yatağa kaydıdır. Kayıt açılınca o yatağa dönem boyunca bir **rezervasyon** açılır; tutarı dönem ücreti − indirimdir ve gecelere dağılır (gün kapanışı her gece tahakkuk eder). Yerleşme ve ayrılış ön büroda (giriş / çıkış) yapılır; KBS bildirimi o an gider.
- **Taksit planı:** dönem ücretinin ne zaman ne kadar ödeneceği. Ödemeler folyoya alınır (kasa, kart, havale, sanal POS); taksitler ödemelerden kendiliğinden kapanır — en eski vade önce. Ayrı bir "taksit tahsilatı" ekranı yoktur.

Örnek: 4 kişilik oda yatağının güz ücreti 40.000 TL, 4 taksit, ilk vade 15 Eylül. Kardeş indirimi 4.000 TL → kayıt tutarı 36.000 TL; taksitler 15 Eylül, 15 Ekim, 15 Kasım, 15 Aralık, her biri 9.000 TL. Öğrenci 13.500 TL öderse ilk taksit kapanır, ikincinin 4.500 TL'si ödenmiş olur; 16 Ekim'de ikinci taksit **Gecikmiş** görünür.

### Taksit durumları

| Durum | Anlamı |
| --- | --- |
| **Ödendi** | Taksitin tamamı ödemelerle kapandı |
| **Bugün** | Vadesi bugün, kalanı var |
| **Gecikmiş** | Vadesi geçti, kalanı var (gecikme zili günde bir kez) |
| **Kısmen ödendi** | Vadesi gelmedi, bir kısmı ödendi |
| **Vadesi gelmedi** | Vadesi gelmedi, ödeme yok |

### Giriş saati sınırı ve yoklama

Yurdun **giriş saati sınırı** (varsayılan 23:00) vardır. Sınırdan sonra (ve sabah 06:00'ya kadar) yapılan girişler **geç giriş** işaretlenir; o an süren izni olan öğrencinin dönüşü geç sayılmaz. Sınır geçince yurtta yerleşik olup içeride olmayan ve izni olmayan öğrenci varsa yurt yetkililerine **zil** düşer (gecede bir).

## Öğrenciler

**Nerede:** Yurt → **Öğrenciler** (`/yurt/ogrenciler`).

**Ne yapar:** Öğrenci kartlarını listeler; yeni kart açılır, öğrencinin sayfasından kayıt, veli ve izin yönetilir.

**Ekranda:** süzgeç (**Kaydı süren / başlayacak**, **Yurtta**, **Aktif kaydı yok**, **Tümü**), arama (ad, soyad, öğrenci no, okul, kart numarası), şu anki yatak ve dönem, kayıt durumu, yurttaysa kapıdaki son durum (İçeride / Dışarıda), kartı olmayanlar için "Kart yok".

**Adım adım — yeni öğrenci:**

1. **Yeni öğrenci**'ye basın.
2. Ad, soyad, telefon ya da e-posta, **cinsiyet** (oda kız / erkek olduğu için zorunlu), okul, varsa bölüm, öğrenci no, sınıf, beslenme / alerji notu.
3. **Giriş kartı numarası:** kartı USB okuyucuyla okutun ya da yazın (boşluk ve iki nokta atılır, büyük harfe çevrilir; bir kart tek öğrencinin).
4. **Veli / yakın:** en az bir, en fazla dört; biri **ilk aranacak**.
5. **Öğrenci kartını aç**.

**Arka planda:** öğrenci bir **misafir kartıdır**: ad, iletişim, kimlik ve cinsiyet misafir kartına; okul, kart ve veliler öğrenci kartına yazılır. Aynı telefon / e-postada başka adlı bir misafir kartı varsa ekran adayları gösterir: aynı kişiyse o kartı seçin (konaklama geçmişi birleşik kalır), farklıysa "yeni kart aç" deyin.

**Öğrencinin sayfası:** kart bilgileri (düzenle), veliler (ekle / düzenle / sil — son veli silinmez; ilk aranacak silinirse en eski kalan ilk aranacak olur), izinler, dönemlik kayıtlar (taksit özetiyle), son giriş-çıkışlar. Ad, iletişim ve kimlik **misafir kartında** düzenlenir (bağlantı sayfada).

**Dikkat:** cinsiyet değiştirilirse öğrencinin süren / gelecek kaydının odası buna uymuyorsa reddedilir; önce yatağını değiştirin. Kimlik eksikse yerleşmede (ön büro girişinde) istenir.

## Kayıt ve taksit

**Nerede:** Yurt → **Kayıt ve taksit** (`/yurt/kayit`); sekmeler **Kayıtlar**, **Taksitler**, **Dönemler**.

### Kayıtlar

**Nerede:** Kayıt ve taksit → Kayıtlar (`/yurt/kayit/liste`).

**Ekranda:** dönem seçimi, durum süzgeci (süren ve başlayacak, yerleşmedi, yurtta, ayrıldı, iptal), arama (öğrenci, öğrenci no, yatak); her kayıtta yatak, tarih, durum, tutar, ödenen, taksit durumu ve sıradaki vade.

**Adım adım — dönemlik kayıt** (öğrencinin sayfasından **Dönemlik kayıt** ya da burada **Yeni kayıt**):

1. Öğrenciyi seçin (öğrenci sayfasından açıldıysa hazırdır) ve **dönemi** seçin (yalnız kayda açık dönemler).
2. **Yerleşme günü** isteğe bağlı: boşsa dönem başı, dönem başladıysa bugün.
3. **Yatak:** liste öğrencinin cinsiyetine uygun (kız / erkek / karma), bu dönemde ücreti girilmiş ve tarihlerde boş yatakları gösterir; her yatakta kat, blok, ücret ve **oda arkadaşları** yazar.
4. **Ücret:** dönem başladıktan sonraki kayıtta ekran kalan geceye düşen ücreti önerir. **İndirim** yalnız yurt müdüründe açıktır ve gerekçe ister (burs, kardeş indirimi).
5. **Taksit planı:** taksit sayısı, ilk vade, ay aralığı; önizleme anında hesaplanır. Vadesi bugünden önceye düşen taksitler bugüne birleşir.
6. **Kaydı aç**.

**Arka planda:** sunucu yatağa dönem boyunca rezervasyon açar (elle fiyat, gerekçe "Yurt dönem ücreti") ve aynı işlemde kayıt ile taksit planını yazar: biri yazılamazsa hiçbiri yazılmaz. Öğrencinin aynı dönemde süren başka kaydı varsa, yatak bu arada dolduysa ya da dönem kayda kapatıldıysa kayıt açılmaz ve sebebi yazılır. Formun çift gönderimi ikinci kayıt açmaz.

**Kayıt sayfası** (`/yurt/kayit/` + kayıt): durum, tutar (ücret − indirim), ödenen, gecikmiş; taksit planı satır satır (vade, tutar, ödenen, kalan, durum); folyolar ve bakiyeleri. Buradan **Rezervasyon** (yerleşme / ayrılış / iptal ön büroda) ve **Folyo ve ödeme** (tahsilat) açılır. **Planı değiştir** taksit planını kaydın güncel tutarıyla yeniden kurar; alınmış ödemeler korunur.

**Dikkat:** konaklama ön büroda kısaltılır / uzatılırsa ya da fiyat düzeltilirse kaydın tutarı değişir; plan uyuşmazsa sayfa uyarır ("Planı yeniden kur"). İptal ve ayrılış ön büronun işidir; iptal edilen kaydın taksitleri gecikme hesabına girmez.

### Taksitler

**Nerede:** Kayıt ve taksit → Taksitler (`/yurt/kayit/taksitler`).

**Ne yapar:** Bir dönemin bütün kayıtlarının taksit durumunu gösterir; tahsilat takibi buradan yapılır.

**Ekranda:** özet (kayıt sayısı, planlanan, ödenen, gecikmiş tutar ve öğrenci sayısı), süzgeç (**Gecikmiş**, **7 gün içinde vadesi gelecek**, **Borcu olan**, **Tamamı ödenmiş**, **Tümü**), arama; her satırda öğrenci, yatak, **ilk aranacak velinin telefonu** (tıklayınca arar), plan, ödenen, gecikmiş tutar ve gün sayısı, sıradaki vade.

**Arka planda:** her yarım saatte bir iş, günde bir kez, vadesi geçmiş ve ödenmemiş taksiti olan öğrenci varsa "Gecikmiş taksit: 12 öğrenci, toplam 54.000" gibi bir zil çalar (Yurt ayarlarından kapatılabilir).

Örnek: 7 Kasım'da süzgeç **Gecikmiş**: 3 öğrenci, 21.500 TL. En eski gecikme önce gelir; veliyi arayıp ödemeyi kasada alınca satır kendiliğinden **Ödendi**'ye geçer.

### Dönemler

**Nerede:** Kayıt ve taksit → Dönemler (`/yurt/kayit/donemler`).

**Adım adım:** **Yeni dönem** → ad, başlangıç (yerleşme), bitiş (ayrılış günü), pansiyon, varsayılan taksit planı (sayı, ilk vade, ay aralığı), her yatak tipinin dönem ücreti → **Kaydet**. **Kaydı kapat** dönemi yeni kayda kapatır (var olan kayıtlar sürer).

**Dikkat:** ücret ve plan yalnız yeni kayıtlara uygulanır. Kaydı olan dönemin tarihi ve pansiyonu değiştirilemez (kayıtların konaklaması bunlara göre açıldı). Dönem en fazla 366 gecedir.

## Kapı ve yoklama

**Nerede:** Yurt → **Kapı ve yoklama** (`/yurt/kapi`); sekmeler **Kart okut**, **Yoklama**, **Giriş-çıkış kaydı**, **İzinler**.

### Kart okut

**Nerede:** Kapı ve yoklama → Kart okut (`/yurt/kapi/okut`). Kapıdaki bilgisayarda açık kalır.

**Ne yapar:** USB kart okuyucu klavye gibi kart numarasını yazıp Enter'a basar; ekran sonucu büyük yazar: **Giriş** / **Çıkış** (yeşil; geç girişse sarı) ya da **Geçemez** (kırmızı) ve sebebi.

**Ekranda:** kart kutusu (her okutmadan sonra boşalır, odakta kalır), **Yön** (Otomatik — öğrencinin son durumuna göre; Yalnız giriş; Yalnız çıkış), **Kapı adı** (bu bilgisayar hatırlar), **Kartsız giriş-çıkış** (kartını unutan öğrenciyi arayıp giriş / çıkış yazma), sağda bu ekrandaki son okutmalar.

**Arka planda:**

- Yalnız yurtta **yerleşik** (girişi yapılmış) kaydı olan öğrenci geçer. Kayıt başlamamışsa, bittiyse ya da yerleşme yapılmadıysa: "Yurtta yerleşik kaydı yok".
- Tanımsız kart: "Kart tanımlı değil". Reddedilen denemeler de kayda geçer.
- Aynı kart 20 saniye içinde yeniden okutulursa ikinci kayıt açılmaz ("az önce okutuldu").
- Turnike açık API ile de bağlanabilir (Entegrasyon → anahtar kapsamı **Yurt kapısı: kart okutma**); cevapta öğrencinin yalnız adı döner.

### Yoklama

**Nerede:** Kapı ve yoklama → Yoklama (`/yurt/kapi/yoklama`).

**Ne yapar:** Yurtta yerleşik her öğrencinin şu anki durumu: **İçeride** (son kapı kaydı giriş), **İzinli** (süren izni var), **Yok (izinsiz)**. Eksikler önce; her dakika tazelenir.

**Ekranda:** özet kutuları (yerleşik, içeride, izinli, yok — tıklayınca süzer), arama, her satırda yatak, son kapı kaydı, izin bitişi, öğrencinin ve ilk aranacak velinin telefonu; eksik öğrenciye **İzin yaz**. **Ayarlar** (yurt müdürü): giriş saati sınırı, geç giriş hoşgörüsü (dakika), yoklama zili, gecikmiş taksit zili.

Örnek: sınır 23:00. 23:05'te zil: "Yoklama: 2 öğrenci giriş saatinden (23:00) sonra yurtta değil — Elif Demir (101-A), Zeynep Kaya (204-C)". Görevli veliyi arar; öğrenci 23:40'ta girer ve kayıtta **Geç** işaretlenir.

### Giriş-çıkış kaydı

**Nerede:** Kapı ve yoklama → Giriş-çıkış kaydı (`/yurt/kapi/kayitlar`). Tarih aralığı, sonuç (geçti / reddedildi) ve **yalnız geç girişler** süzgeci; her satırda zaman, öğrenci (ya da tanımsız kart numarası), yön, geç işareti, nasıl (kart, elle, turnike), kapı ve kaydı yazan.

### İzinler

**Nerede:** Kapı ve yoklama → İzinler (`/yurt/kapi/izinler`).

**Adım adım:** **İzin ver** → öğrenci, çıkış ve dönüş (otelin saati), sebep, gideceği yer, **veli bilgilendirildi** → **İzni kaydet**. Öğrenci erken dönerse ya da gitmezse **İptal et**.

**Dikkat:** aynı öğrenciye çakışan iki izin yazılmaz; izin en fazla 30 gün.

## Yemek listesi

**Nerede:** Yurt → **Yemek listesi** (`/yurt/yemek`).

**Ne yapar:** Haftanın (pazartesi–pazar) kahvaltı, öğle ve akşam menüsü. Mutfak ve yurt müdürü düzenler; yurt personeli görür.

**Adım adım:** hücreye tıklayın → her satıra bir kalem (en fazla 12), isteğe bağlı kalori ve not → **Kaydet**; kalemleri silip kaydetmek öğünü siler. **Geçen haftayı kopyala** boş öğünleri geçen haftanınkiyle doldurur (istenirse üzerine yazar). **Yazdır** panoya asılacak listeyi basar.

**Dikkat:** iki kişi aynı öğünü aynı anda düzenlerse ikincisi "başkası değiştirdi" uyarısı alır; sayfa tazelenir.

## Odalar ve yataklar

**Nerede:** Yurt → **Odalar ve yataklar** (`/yurt/odalar`).

**Ekranda:** her oda kartında numara, kat, blok, kız / erkek / karma, dolu yatak sayısı; her yatakta bugün kalan öğrenci (ayrılış günüyle) ya da sıradaki gelen. Süzgeç: kız / erkek / karma; arama: oda numarası ya da blok.

**Adım adım — oda aç:** **Oda aç** → numara, kat, blok, oda (kız / erkek / karma), yatak tipi, yatak sayısı (en fazla 12) → **Kaydet**: oda ve yatakları (101-A, 101-B…) birlikte açılır. Odayı düzenle: numara değişince yataklar da yeniden adlanır (102-A…); **Yatak ekle** boş harfleri doldurur; boş yatak çöp kutusuyla kaldırılır; **Odayı sil**.

**Dikkat:** yatakta süren ya da gelecek kayıt varken yatak kaldırılamaz, oda silinemez; oda cinsiyeti oradaki öğrencilerle çelişecek şekilde değiştirilemez. Yurtta yatak başına günlük konaklama temizliği görevi açılmaz (oda öğrencinindir); çıkış temizliği açılır.

## Sık sorulanlar

**Öğrenci kartı okutuldu ama "Yurtta yerleşik kaydı yok" dedi.** Kaydı başlamamış (yerleşme günü gelmemiş), bitmiş ya da ön büroda girişi yapılmamış. Kayıt sayfasından rezervasyonu açıp girişi yapın.

**Taksit ödendiği hâlde gecikmiş görünüyor.** Ödeme bu kaydın folyosuna değil başka bir folyoya alınmış olabilir. Kayıt sayfasındaki folyolara bakın; ödeme doğru folyoya alınınca taksit kendiliğinden kapanır.

**Dönem ortasında gelen öğrenciye ne kadar ücret?** Kayıt formu kalan geceye düşen ücreti önerir; yurt müdürü "İndirim olarak uygula" ile uygular.

**Menüde Yurt bölümü yok.** Tesisin türü otel; Ayarlar → Otel bilgileri → Tesis türü. İzinler: Ayarlar → Roller & İzinler → **Öğrenci yurdu** grubu.

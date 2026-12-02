# Apart / rezidans

Bu bölüm, türü **Apart / rezidans** olan tesisin ekranlarını anlatır: **Daireler**, **Kira sözleşmeleri**, **Sayaçlar** ve **Apart ayarı**; ayrıca her ay kendiliğinden çalışan **aylık döngüyü** (aidat, kiracının carisine aktarım, folyo kapanışı, fatura taslağı) ve kiracının **misafir portalında** gördüğü **Kira sözleşmem** kartını. Menüde **Apart** bölümü yalnız apart türündeki tesiste görünür; otelde, yurtta ve marinada hiç çıkmaz.

Her ekran aynı düzende anlatılır: **nerede bulunur**, **ne yapar**, **ekranda gördüğünüz alanlar**, **adım adım**, **arka planda ne olur** ve **dikkat edilecekler**. Bölümün sonunda baştan sona işlenmiş örnekler ve sık sorulanlar vardır.

## Önce bilinmesi gereken kavramlar

### Tesis türü

Tesis türü Ayarlar → Otel bilgileri → **Tesis türü** alanından seçilir (Otel, Öğrenci yurdu, Marina, Apart / rezidans). Tür menüyü ve adlandırmayı değiştirir; veri modeli aynıdır. Apartta menüdeki "Odalar" **Daireler**, "Oda planı" **Daire takvimi** adını alır; gün kapanışının folyoya yazdığı gecelik kalemin adı "Oda ücreti" değil **Kira**'dır. Rezervasyon, giriş / çıkış, folyo, kasa, fatura, ön muhasebe ve KBS kimlik bildirimi apartta da aynen çalışır.

- Apartta süren ya da başlayacak kira sözleşmesi varken tür değiştirilemez ("Apartta süren ya da başlayacak 3 kira sözleşmesi var"): aylık döngü sessizce dururdu.
- Konaklayan daireler için günlük temizlik görevi açılmaz (daire kiracınındır). Kiracı çıkınca daire için **çıkış temizliği** görevi yine açılır.

### Daire, kira sözleşmesi, dönem, cari

- **Daire:** çekirdekte bir **odadır** (numarası ön büronun Daireler ekranında açılır: "B-12", "1203"). Oda tipi dairenin sınıfıdır (ör. "2+1 Standart"). Apart, odaya bir **daire bilgisi** ekler: blok, kat, tip (1+0 … 5+1), brüt / net m², eşyalı mı, dört sayacın numarası (elektrik, su, doğalgaz, ısınma pay ölçeri), **varsayılan aylık kira ve aidat**, not.
- **Kira sözleşmesi:** daireye, sözleşme süresince açılan bir **rezervasyondur**. Kiracı bir **misafir kartıdır** (iletişim, kimlik, KBS onun adına). Sözleşme en çok **12 ay** sürer; uzatma, bittiği gün başlayan **yeni (ardışık) sözleşmeyle** yapılır. Kiracının gelişi ön büroda **giriş**, ayrılışı **çıkış**tır.
- **Dönem:** sözleşmenin her **takvim ayı** ile kesişimi. 15 Aralık'ta başlayan sözleşmenin ilk dönemi 15–31 Aralık (17 gece), sonraki dönemler tam aylar, son dönem son ayın 1'inden çıkış gününe kadardır.
- **Kiracı carisi:** sözleşme açılınca kiracı için ön muhasebede bir **şahıs carisi** açılır (kodu KIS-…; TC vatandaşıysa TC kimlik no vergi no olarak yazılır). Aynı kiracının sonraki sözleşmeleri **aynı cariyi** kullanır. Her dönemin borcu bu cariye aktarılır; kiracının ödemeleri ön muhasebede bu cariye tahsil edilir.

### Kira nasıl hesaplanır

**Tam ay = aylık kira. Kısmi ay = aylık kira × dönemin gecesi / ayın gün sayısı** (kuruşa yuvarlanır). Dönemin tutarı gecelerine eşit dağılır; kuruş farkı dönemin **son gecesine** yazılır. Gün kapanışı her gece o gecenin **Kira** kalemini folyoya yazar (çekirdeğin oda ücreti gibi).

Orantı **takvim ayına** göredir, 30 güne göre değil. Örnek: 15 Ocak – 15 Şubat sözleşmesinde, 15.000 TL kirayla Ocak 17 / 31 = 8.225,81 TL, Şubat 14 / 28 = 7.500,00 TL, toplam **15.725,81 TL** — bir aylık kiradan biraz fazla. Şubat'ı kesen kısa sözleşmeler bu yüzden bir aylık kiranın biraz üstünde ya da altında çıkar. Bu bilinçlidir: fatura takvim ayına kesilir, her ayın faturası o ayın günlerini taşır.

**Aidat** aynı kuralla orantılanır ama gece gece değil, **dönem kapanırken tek kalem** olarak yazılır ("Aidat 2026-12 (17 gün)").

## Daireler

**Nerede:** Apart → **Daireler** (`/apart/daireler`).

**Ne yapar:** tesisin bütün dairelerini (odalarını) daire bilgisiyle ve dairede **oturan** / **sıradaki** kiracıyla listeler.

**Ekranda:** daire numarası ve oda tipi; bilgi özeti ("2+1 · B blok · 3. kat · 95 m² net · eşyalı" — bilgi girilmemişse "Daire bilgisi girilmemiş" sarı yazar); varsayılan kira ve aidat; kiracı sütununda **Oturuyor:** (girişi yapılmış sözleşme) ve **Sıradaki:** (başlayacak sözleşme), adları sözleşmeye bağlantıdır; ikisi de yoksa **Boş** rozeti. Üstte daire numarasıyla arama.

**Adım adım — daire bilgisi girmek (apart yönetimi):**

1. Dairenin satırındaki **Düzenle**'ye basın.
2. **Daire:** blok, kat (−5 ile 200 arası; bodrum için eksi), tip, brüt ve net m² (virgül olur: 95,5), **Eşyalı** kutusu.
3. **Varsayılan ücret:** aylık kira ve aylık aidat. Yeni sözleşme formu daire seçilince bu tutarlarla dolar.
4. **Sayaç numaraları:** elektrik, su, doğalgaz, ısınma. Sayaç ekranında okuma girilirken numara gösterilir (okuyan kişi doğru sayaca baktığını görür).
5. **Kaydet**.

**Arka planda:** kayıt sürüm damgalıdır: iki kişi aynı daireyi aynı anda düzenlerse ikincisine "başkası değiştirdi, yenileyin" denir. Değişiklik denetim kaydına yazılır ve açık ekranlar kendiliğinden tazelenir.

**Dikkat:**

- Yeni daire, daire numarası, oda tipi, arıza / bakım kapatması **ön büronun** Daireler (oda) ekranındadır (Ön büro → **Daireler**). Apart → Daireler yalnız apart bilgisini tutar.
- Varsayılan kira değişince **açılmış sözleşmenin kirası değişmez**; sözleşme kendi kirasını taşır.
- Daire bilgisini yalnız apart yönetimi (`apartment.manage`, varsayılan müdür) düzenler; diğerleri listeyi görür.

## Kira sözleşmeleri

**Nerede:** Apart → **Kira sözleşmeleri** (`/apart/sozlesmeler`); bir sözleşmenin sayfası `/apart/sozlesmeler/:id` (zil bağlantıları da buraya açılır).

**Ne yapar:** sözleşmeleri listeler; yeni sözleşme açılır; sözleşmenin sayfasında aylık dönemler, folyolar, fatura ve sayaç okumaları görünür.

**Liste — ekranda:** süzgeç (**Oturuyor**, **Başlamadı**, **Bitti**, **İptal**, **Tümü**), arama (kiracının adı ya da soyadı, daire numarası — numara tam yazılır), daire, kiracı ve iletişimi, tarih, durum, aylık kira / aidat ve kiracının **cari bakiyesi** (borç kırmızı) ile cari kodu. Liste 50'şer sayfalanır.

**Durumlar:** sözleşmenin durumu rezervasyonun durumundan gelir — opsiyonlu / kesin: **Başlamadı**; içeride: **Oturuyor**; çıkış yapılmış: **Bitti**; iptal / gelmedi: **İptal**.

### Yeni sözleşme — adım adım

1. **Yeni sözleşme**'ye basın (`apartment.lease`: müdür ve ön büro).
2. **Daire**yi seçin. Listede dolu daireler "dolu (… bitiş)" diye işaretlidir; daire seçilince altında oturan ve sıradaki kiracı yazar. Dairenin varsayılan kira ve aidatı forma dolar.
3. **Kiracı**yı arayın: adı soyadı (en az 3 harfli kelime), telefonu ya da e-postasıyla. Sonuçta kaç kez kaldığı ve son konaklaması görünür; seçince misafir kartı özeti açılır.
   - Kiracı sistemde yoksa **Yeni misafir**'e basıp ad, soyad, **telefon ya da e-posta** (en az biri zorunlu) ve uyruğu girin; misafir kartı sözleşmeyle birlikte açılır.
   - Girdiğiniz telefon / e-posta **başka ada kayıtlı** bir kartta varsa form sözleşmeyi açmaz, aday kartları gösterir: "Bu telefon / e-posta başka bir misafir kartında var". Aynı kişiyse **Aynı kişi, bu kartı kullan** (konaklama, folyo ve cari geçmişi tek kartta kalır; sözleşme hemen o kartla açılır); farklı kişiyse (aile, şirket telefonu) **Farklı kişi, yeni kart aç**. Aynı adla kayıtlı kart varsa sorulmadan o kart kullanılır.
4. **Başlangıç (giriş)** gününü seçin (varsayılan bugün; geçmiş gün seçilemez).
5. **Süre:** **Ay sayısı** (1–12) ya da **Bitiş günü** (çıkış günü). Ay sayısında bitiş, başlangıçla aynı gün numarasıdır; ay sonu taşarsa ayın son gününe çekilir (31 Ocak + 1 ay = 28 Şubat).
6. **Aylık kira**, **aylık aidat**, **depozito** (depozito aşağıdaki uyarıya bakın).
   - Kira, dairenin **varsayılan kirasıyla** dolar. Varsayılandan farklı kira yazmak (ya da varsayılan kirası girilmemiş daireye sözleşme açmak) **apart yönetimi** (`apartment.manage`) ya da **fiyatı elle belirleme** (`reservations.price_override`) yetkisi ister; ikisi de yoksa kira kutusu kilitlidir ve form "Varsayılan kira dışında kira için apart yönetimi ya da fiyat yetkisi gerekir" der. Varsayılan kirası olmayan dairede önce yönetici kirayı girmelidir (Apart → Daireler → **Düzenle**). Yetkisiz bir istek sunucuda da reddedilir.
7. Form **Dönemler** tablosunu gösterir: her dönemin tarihi, gecesi ("tam ay" ya da "17 / 31"), kirası ve aidatı; altta toplam kira ve toplam aidat. Alt çubukta toplam kira ve dönem sayısı.
8. İsterseniz **Not** yazın, **Sözleşmeyi aç**.

**Arka planda:** sözleşme ile rezervasyon **tek işlemde** açılır; biri açılamazsa hiçbiri açılmaz. Rezervasyon kesin (**Kesin**) açılır, daireye atanır, fiyatı elle belirlenmiş sayılır (gece gece kira tutarları yukarıdaki kuralla yazılır; fiyat notu "Aylık kira 15000.00 (kısmi ay orantılı)"). Kiracı kartı kilitlenir: aynı kiracıya aynı tarihlerde iki sözleşme açılamaz ("… bu tarihlerde zaten kiracı (B-12, 2026-12-15 – 2027-03-15)"). Ardışık sözleşme serbesttir (biri bittiği gün diğeri başlar). Daire o tarihlerde doluysa ya da kapalıysa çekirdeğin kuralıyla reddedilir. Aynı form iki kez gönderilirse ikinci sözleşme açılmaz (istek kimliği). Kiracının carisi yoksa açılır.

### Sözleşmenin sayfası

- **Başlık:** daire · kiracı; tarih ve onay kodu. **Ön büroda aç** rezervasyon ekranına götürür: giriş, çıkış (erken çıkış dahil), iptal, ödeme ve folyo oradadır. Sözleşmeli rezervasyonun **tarihi, oda tipi ve fiyatı** ön büro ekranından değiştirilemez ("LEASE_MANAGED": sözleşme apart tarafından yönetilir): uzatma ardışık **yeni sözleşme**yle, erken bitiş ön büroda **erken çıkış**la yapılır. **Döngüyü şimdi çalıştır** (yalnız apart yönetimi) aşağıda.
- **Kırmızı uyarı:** bir dönem kapanamadıysa ("… dönemi kapanamadı — elle bakılmalı") sebebiyle birlikte en üstte görünür.
- **Özet kutuları:** durum; aylık kira (aidat, depozito, toplam kira ipucunda); **cari bakiye** (pozitif: kiracının borcu; negatif: kiracının alacağı).
- **Kiracı:** ad, telefon, e-posta, **cari kodu** (ön muhasebe yetkisi varsa cari sayfasına bağlantı), misafir kartına bağlantı.
- **Sözleşme:** daire, tarih, kira, aidat, depozito "(folyoya alınmaz)", toplam kira, kaç dönemin kapandığı.
- **Folyolar:** her ayın folyosu (pencere numarası, açık / kapalı, borç, ödenen, bakiye) ve folyo ekranına bağlantı.
- **Aylık dönemler:** dönem, tarih ve gece, **durum** — **Sürüyor / bekliyor** (henüz kapanmadı), **Faturaya hazır** (kapandı), **Elle bakılmalı** (kapanamadı; sebep altında kırmızı) —, aidat, dönem toplamı (folyonun bütün kalemleri), cariye aktarılan ve **fatura** (numarası; taslaksa "Taslak"; fatura yetkisi varsa faturaya bağlantı).
- **Sayaç okumaları:** bu sözleşmenin folyosuna yazılan son 24 okuma (gün, değer, tüketim × birim fiyat, tutar).

## Aylık döngü (arka planda)

Aylık döngü, **otomatik** açıkken 30 dakikada bir bütün sözleşmelere bakan zamanlanmış iştir (Apart ayarı). Bir dönem şu olunca **vadesi gelmiş** sayılır: dönemin son gecesinin **gün kapanışı yapılmış** (iş günü, dönemin bittiği güne — sonraki ayın 1'ine — geçmiş), son dönem için ayrıca **kiracı çıkmış**. Dönemler sırayla işlenir; bir dönem kapanmadan sonraki başlamaz. Döngü geç kaldıysa (ör. sunucu kapalıydı) birikmiş dönemleri sırayla yetiştirir.

Bir dönem kapanırken, **tek işlemde**:

1. **Aidat:** dönemin aidatı (kısmi ayda orantılı) dönemin son günü tarihiyle dönem folyosuna yazılır — kaynağı **Apart (aidat / sayaç)**, vergi kategorisi Diğer. Aynı dönemin aidatı iki kez yazılmaz (anahtarlı kalem).
2. **Yeni ayın folyosu:** kiracı içerideyse sonraki ay için yeni bir folyo penceresi açılır. Döngü geç çalıştıysa ve dönem folyosuna yeni aya ait kalemler (ör. 1 Ocak gecesinin kirası) düşmüşse, onlar yeni folyoya taşınır.
3. **Cariye aktarım:** dönem folyosunun bakiyesi kiracının carisine aktarılır: folyoya **Acente / cari** yöntemiyle, sistem aktarımı olarak bir ödeme yazılır (kasaya para girmez, büyük ödeme onayına gitmez; notu "Kira dönemi 2026-12 — kiracı carisine"). Folyo bakiyesi sıfırlanır, cari borçlanır.
4. **Folyo kapanır** → çekirdeğin `folio.closed` olayı → Faturalar ayarında **otomatik taslak** açıksa **fatura taslağı** açılır. Taslak kesilince fatura numarası dönem satırında ve kiracının portalında görünür.
5. Dönem satırı **Faturaya hazır** olur; ekranlar tazelenir.

**Kural hatası olursa** (aşağıdaki fazla ödeme gibi) dönem **Elle bakılmalı** işaretlenir, sebep yazılır ve apart yetkililerine **zil** çalar ("Kira dönemi kapanamadı: B-12 2026-12"; bağlantı sözleşmenin sayfası). Aynı sebep için zil bir kez çalar. Sonraki dönemler bu dönemi bekler. Sebep giderilince döngü bir sonraki çalışmada (ya da **Döngüyü şimdi çalıştır** ile) dönemi yeniden dener.

**Döngüyü şimdi çalıştır** (sözleşme sayfası, `apartment.manage`): o sözleşmenin vadesi gelmiş dönemlerini hemen işler — otomatik döngü kapalıyken de. Sonuç bildirimde yazar: "Aralık 2026 dönemi kapandı; bakiye kiracının carisine aktarıldı", vadesi gelmiş dönem yoksa "Vadesi gelmiş dönem yok", hata varsa sebebi.

### Çıkıştan sonra

Kiracının çıkışı için folyo bakiyesinin sıfır olması **gerekmez**: kalan (artı) bakiyeyi aylık döngü çıkıştan sonra kiracının carisine taşır; "bakiyesi kapanmadan çıkış" izni gerekmez. Yalnız **eksi** bakiye (fazla ödeme) çıkışı engeller — önce iade edin ya da aktarın. Çıkıştan sonra kalan her dönem **kendi folyosunda** kapanır: döngü, sonraki dönemin gecelerini yeni bir folyo penceresine taşır, sonra dönemi kapatır.

### Folyolarla ilgili kurallar

- Sözleşmenin folyolarını **bölmeyin, yönlendirmeyin** (kalemleri başka pencereye ya da şirket / acente penceresine yöneltmeyin). Döngü her dönemde **en küçük pencereli açık folyoyu** dönem folyosu sayar ve onu kapatır; elle bölünmüş folyolar dönemin yanlış folyoda kapanmasına yol açar.
- 12 aylık bir sözleşmede **13'e kadar folyo penceresi** oluşur (kısmi ilk ay + tam aylar + kısmi son ay). Bu olağandır; 8 pencere sınırı yalnız personelin elle yaptığı bölmeler içindir.

### Depozito neden folyoya ödeme olarak alınmaz

Döngü dönem folyosunu bakiyesi **sıfır** ya da **borçlu** iken kapatabilir. Folyoda **fazla ödeme** (eksi bakiye) varsa dönem kapanmaz: "Dönem folyosunda fazla ödeme var (30000.00); iade edin ya da sonraki aya mahsup için folyodan elle aktarın." → **Elle bakılmalı** + zil. Depozito folyoya ödeme olarak alınırsa ilk dönemin folyosu tam olarak bu duruma düşer (17 gecelik kira 8.225,81 TL, ödeme 30.000 TL → bakiye −21.774,19 TL).

**Doğrusu:** depozito sözleşmede yalnız **bilgi** olarak tutulur. Parasını ön muhasebede (Ön muhasebe → **Fişler**) tahsilat fişiyle kaydedin:

- Depozitonun kiraya mahsup edilmesi istenmiyorsa (olağan durum) ayrı bir **"Depozitolar"** carisi (Diğer türü) açıp tahsilatı oraya işleyin; çıkışta iadeyi ya da kesintiyi o cariden yapın.
- Kiracının carisine işlerseniz cari depozito kadar **alacaklı** görünür ve ilk dönemlerin borcunu kendiliğinden karşılar; bunu yalnız depozito gerçekten ön kira sayılacaksa yapın.

**Yanlışlıkla folyoya alındıysa düzeltme:** sözleşme sayfasındaki kırmızı uyarı ya da zilden sözleşmeyi açın → **Ön büroda aç** → folyo ekranında fazla ödemeyi (a) misafire iade edin, ya da (b) fazla kısmı sonraki ayın açık folyosuna **aktarın** — bu, folyoları bölme yasağının tek istisnasıdır ve yalnız düzeltme içindir. Dönem folyosunun bakiyesi sıfır ya da artı olunca **Döngüyü şimdi çalıştır**'a basın (ya da 30 dakika bekleyin): dönem kapanır, uyarı kalkar.

### Diğer "elle bakılmalı" sebepleri

- Folyoda bekleyen **onay** (ör. büyük indirim, iade) ya da bekleyen iptal varsa folyo kapanamaz: onayı karara bağlayın.
- Kiracı çıkmış ve folyosu kapanmışsa son dönemin aidatı için yeni folyo açılır; kapanmış folyoda kalem varsa dönem satırına "Folyo çıkışta kapanmıştı; dönem kalemleri o folyoda" notu düşer.

## Sayaçlar

**Nerede:** Apart → **Sayaçlar** (`/apart/sayaclar`).

**Ne yapar:** daire daire **elektrik**, **su**, **doğalgaz** ve **ısınma (pay ölçer)** okuması girilir; tüketim önceki okumadan hesaplanır, tutar **okuma günü dairede oturan kiracının folyosuna** yazılır. Geçmiş güne girilen okuma, **o gün** dairede oturan kiracıya (giriş günü ≤ okuma günü ≤ çıkış günü) yazılır — bugün başka biri otursa da.

**Okuma gir — ekranda (`apartment.lease`: müdür, ön büro):** daire (listede oturan kiracının adı ya da "boş"), sayaç türü, **yeni değer** (iki ondalık; virgül olur), **okuma günü** (varsayılan bugün; ileri gün seçilemez), **Sayaç değişti** kutusu. Daire seçilince altında sayaç numarası, **son okuma** (değer ve günü; yoksa "bu okuma başlangıç değeri olur"), birim fiyat, dairede oturan ve değeri yazınca **tüketim** ile folyoya yazılacak tutar görünür.

**Adım adım:**

1. Daireyi ve sayaç türünü seçin.
2. Yeni değeri yazın; tüketim önizlemesini kontrol edin.
3. Okuma geçmiş bir güne aitse (ör. ayın son günü okundu, bugün giriliyor) **okuma günü**nü düzeltin.
4. Sayaç değiştiyse (yeni sayaç sıfırdan başlar) **Sayaç değişti**'yi işaretleyin: tüketim yeni değerin kendisidir.
5. **Okumayı kaydet**.

**Hesap:** tüketim = yeni değer − önceki okuma; tutar = tüketim × birim fiyat (Apart ayarı, 4 ondalık), kuruşa yuvarlanır. Kalemin adı "Elektrik 165.50 kWh × 3.2000", kaynağı **Apart (aidat / sayaç)**, tarihi okuma günüdür.

**Arka planda:** okuma dairenin satırını kilitler; aynı sayacın iki okuması sıraya girer, "önceki okuma" hep tutarlıdır. Birim fiyat okuma anında okumaya yazılır (sonraki fiyat değişikliği eski okumayı etkilemez). Aynı okuma iki kez gönderilirse ikinci okuma ve ikinci kalem yazılmaz.

**Reddedilen okumalar:**

- Değer önceki okumadan küçükse: "Okunan değer önceki okumadan (…) küçük; sayaç değiştiyse işaretleyin".
- Tüketim olağan dışı yüksekse (bir okumada elektrik 20.000 kWh, su 2.000 m³, doğalgaz 5.000 m³, ısınma 50.000 birim üstü): "Tüketim olağan dışı yüksek; değeri kontrol edin".
- Sayacın okuma gününden **sonraki** bir güne okuması varsa: "Bu sayacın … tarihli okuması var; daha eski güne okuma girilemez".
- Kiracı çıkmış ve folyosu kapalıysa: "Kiracı çıktı ve folyosu kapalı; folyoyu yeniden açıp kalemi elle işleyin."

**Boş daire ve başlangıç değeri:** dairede okuma günü oturan (girişi yapılmış) kiracı yoksa okuma **kaydedilir ama kimseye yazılmaz** — tutar 0, listede "Daire boş". Bu okuma bir sonraki okumanın **başlangıç değeri** olur. Bu yüzden: yeni kiracı girmeden (ya da giriş günü, girişten önce) sayaçları okuyun; önceki kiracının tüketimi yeni kiracıya yazılmaz. Kiracı çıkmadan önce de son okumayı alın: tüketim çıkış öncesi onun folyosuna yazılır.

**Okumalar — ekranda:** gün, daire, sayaç, değer (altında "önceki …", "başlangıç" ya da "sayaç değişti"), tüketim ve folyoya yazılan tutar (yazılmadıysa **Daire boş** ya da **Tutar yok** rozeti). Süzgeç: sayaç türü ve daire. En yeni 200 okuma gösterilir.

**Geri alma (`apartment.manage`):** yalnız her sayacın **son okuması**nın yanında **Geri al** düğmesi vardır. Gerekçe (en az 3 karakter) yazılır. Okuma silinmez, "geri alındı" işaretlenip listeden çıkar; folyoya kalem yazılmışsa kalem **ters kayıtla** düşer. Sonraki okuma bir öncekinden hesaplanır. Kurallar:

- Daha eski bir okuma geri alınamaz: "Yalnız sayacın son okuması geri alınabilir; önce sonrakileri geri alın".
- Kalemin folyosu **kapanmışsa** (dönem kapandı, faturalandı) geri alınamaz: "Kalemin folyosu kapanmış (dönem faturalandı); düzeltmeyi açık folyoya elle indirim / iade olarak yapın."

## Apart ayarı

**Nerede:** Apart → **Apart ayarı** (`/apart/ayar`; yalnız `apartment.manage`).

**Ekranda:**

- **Otomatik aylık döngü (30 dakikada bir):** açıkken (varsayılan) döngü kendiliğinden çalışır. Kapalıyken dönemler yalnız sözleşme sayfasındaki **Döngüyü şimdi çalıştır** ile kapanır (ör. ilk ay sonunda muhasebe her şeyi elle görmek isterse).
- **Sayaç birim fiyatı:** Elektrik (TL / kWh), Su (TL / m³), Doğalgaz (TL / m³), Isınma (TL / birim); 4 ondalığa kadar. Varsayılanlar: 3,2000 · 45,0000 · 12,5000 · 1,0000.

Alt satırda son değişikliğin zamanı ve yapanı (hiç kaydedilmediyse "varsayılanlar geçerli"). Kayıt sürüm damgalıdır.

## Kiracı portalı (Kira sözleşmem)

Kiracıya ön büroda **misafir portalı** bağlantısı verilince (rezervasyon ekranı → Misafir portalı kartı) portalın ana sayfasında **Kira sözleşmem** kartı çıkar (yalnız apart tesisinde, kira sözleşmesi olan rezervasyonda):

- daire numarası ve sözleşme tarihleri,
- aylık kira, aylık aidat, depozito,
- **açık bakiye** (carideki borç; borç yoksa "Ödenmemiş borcunuz yok", alacaklıysa "Alacağınız: …"),
- **aylık dönemler:** ay adı, kapanmışsa tutarı ve "Faturalandı", kesilmiş faturanın numarası (taslak fatura gösterilmez), kapanmamışsa "Bekliyor",
- son 8 **sayaç okuması** (tür, gün, tüketim, tutar).

Kart portalın dilinde (Türkçe, İngilizce, Almanca, Rusça) görünür. Ödeme portaldan değil resepsiyon / muhasebe üzerinden alınır.

## İzinler

| İzin | Kimde (varsayılan) | Ne yaptırır |
| --- | --- | --- |
| `apartment.view` — Apart: daireleri, kira sözleşmelerini, aylık dönemleri ve sayaç okumalarını gör | Müdür, ön büro, muhasebe | Daireler, Kira sözleşmeleri (liste ve sayfa), Sayaçlar (okumalar); "Kira dönemi kapanamadı" zili |
| `apartment.lease` — Apart: kira sözleşmesi aç, sayaç oku | Müdür, ön büro | **Yeni sözleşme**, **Okumayı kaydet** |
| `apartment.manage` — Apart: daire bilgileri, sayaç fiyatları, otomatik döngü, döngüyü elle çalıştır | Müdür | Daire bilgisi **Düzenle**, **Apart ayarı**, son okumayı **Geri al**, **Döngüyü şimdi çalıştır** |

Giriş / çıkış, iptal, ödeme, folyo, fatura ve cari işlemleri çekirdeğin kendi izinleriyle (rezervasyon, folyo, fatura, ön muhasebe) yapılır. Varsayılan kira dışında kirayla sözleşme açmak `apartment.manage` ya da `reservations.price_override` ister. Kira sözleşmesinin çıkışı bakiyeli yapılabilir; "Bakiyesi kapanmadan çıkışa izin ver" izni gerekmez (bakiye döngüyle cariye gider).

## Arka plandaki olaylar

- **Olay:** her değişiklik (daire, sözleşme, dönem, sayaç, ayar) `apartment.changed` olayını yayınlar; açık Apart ekranları bu kanaldan kendiliğinden tazelenir (bağlantı koptuysa periyodik).
- **Zamanlanmış iş:** "Aylık döngü", 30 dakikada bir, yalnız apart türündeki tesislerde ve ayarda otomatik döngü açıksa.
- **Zil türü:** **Apart** (Bildirimler ayarında "Apart (aylık dönem elle bakılmalı, biten kira sözleşmesi)").
- Dönem kapanışı çekirdeğin olaylarını da üretir: ödeme (cariye aktarım), `folio.closed` → fatura taslağı, ön muhasebe ve genel muhasebe fişleri.

## Uçtan uca örnekler

### Örnek 1 — 15 Aralık – 15 Mart, 15.000 TL kira, 1.200 TL aidat

Ayşe Kaya, B-12 dairesine 15 Aralık 2026'da başlayan 3 aylık sözleşme imzalıyor. Dairenin varsayılan kirası 15.000 TL, aidatı 1.200 TL; depozito 30.000 TL.

**1. Sözleşme açılır.** Ön büro: Apart → Kira sözleşmeleri → **Yeni sözleşme** → daire B-12 (kira 15.000, aidat 1.200 forma doldu) → kiracı "Ayşe Kaya" → başlangıç 15.12.2026 → ay sayısı 3 (bitiş 15.03.2027) → depozito 30.000 → **Sözleşmeyi aç**. Form şu dönemleri göstermişti:

| Dönem | Tarih | Gece | Kira | Aidat |
| --- | --- | --- | --- | --- |
| Aralık 2026 | 15 Ara – 1 Oca | 17 / 31 | 15.000 × 17 / 31 = **8.225,81** | 1.200 × 17 / 31 = **658,06** |
| Ocak 2027 | 1 Oca – 1 Şub | tam ay | **15.000,00** | **1.200,00** |
| Şubat 2027 | 1 Şub – 1 Mar | tam ay | **15.000,00** | **1.200,00** |
| Mart 2027 | 1 Mar – 15 Mar | 14 / 31 | 15.000 × 14 / 31 = **6.774,19** | 1.200 × 14 / 31 = **541,94** |
| **Toplam** | | 90 gece | **45.000,00** | **3.600,00** |

Rezervasyonun gecelik tutarları: Aralık'ta 8.225,81 / 17 = 483,87 TL (16 gece) ve son gece (31 Aralık) **483,89** TL (kuruş farkı); Ocak'ta 483,87 × 30 gece + 31 Ocak 483,90; Şubat'ta 535,71 × 27 + 28 Şubat 535,83; Mart'ta 483,87 × 13 + 14 Mart 483,88. Toplam tam 45.000,00 TL. Kiracı için cari açıldı: **KIS-0007 Ayşe Kaya**.

Aynı sözleşme 10 Mart'ta bitseydi (bitiş günü 10.03.2027) Mart dönemi 9 gece olurdu: 15.000 × 9 / 31 = **4.354,84** TL kira, 1.200 × 9 / 31 = 348,39 TL aidat.

**2. Giriş ve depozito.** 15 Aralık'ta ön büro rezervasyondan **giriş** yapar (kimlik, KBS). Depozito 30.000 TL **folyoya alınmaz**: muhasebe Ön muhasebe → Fişler'de "Depozitolar" carisine tahsilat fişi keser (açıklama "B-12 Ayşe Kaya depozito"). Elektrik sayacı giriş öncesi okunmuştu (1.200,00 kWh; daire boştu → başlangıç değeri).

**3. Aralık boyunca.** Her gün kapanışı o gecenin **Kira** kalemini 1 numaralı folyoya yazar. 31 Aralık'ta elektrik okunur: 1.365,50 kWh → tüketim 165,50 kWh × 3,2000 = **529,60 TL**, Ayşe'nin folyosuna "Elektrik 165.50 kWh × 3.2000" kalemi.

**4. Aralık dönemi kapanır.** 31 Aralık gecesinin gün kapanışı yapılınca iş günü 1 Ocak olur; aylık döngü (en geç 30 dakika içinde):

- Folyo 1'e "Aidat 2026-12 (17 gün)" **658,06 TL** (tarihi 31 Aralık).
- Folyo 2 (Ocak) açılır.
- Folyo 1'in bakiyesi: kira 8.225,81 + elektrik 529,60 + aidat 658,06 = **9.413,47 TL** → **Acente / cari** yöntemiyle KIS-0007'ye aktarılır; folyo bakiyesi 0.
- Folyo 1 kapanır → fatura taslağı (9.413,47 TL). Muhasebe taslağı keser: fatura no dönem satırında ve Ayşe'nin portalında görünür.
- Dönem satırı: Aralık 2026 · **Faturaya hazır** · aidat 658,06 · dönem toplamı 9.413,47 · cariye aktarılan 9.413,47.

Ayşe'nin cari bakiyesi 9.413,47 TL (borç). Ayşe 5 Ocak'ta banka havalesiyle öder; muhasebe Ön muhasebe → Fişler'de KIS-0007'ye tahsilat işler → cari bakiye 0.

**5. Ocak ve Şubat.** Aynı döngü: her ay 15.000 kira + 1.200 aidat + sayaçlar cariye aktarılır, folyo kapanır, fatura taslağı açılır.

**6. Çıkış.** 15 Mart sabahı son sayaçlar okunur (Ayşe hâlâ içeride → kendi folyosuna). Ön büro **çıkış** yapar. Son dönemin (Mart) folyosunda kira 6.774,19 + sayaçlar var; çıkış için bakiyenin kapanması gerekmez (özel izin de gerekmez): kalan bakiyeyi döngü cariye taşır. Kiracı çıktığı için Mart dönemi hemen vadesi gelmiş sayılır: aidat 541,94 TL yazılır, bakiye cariye aktarılır, folyo kapanır, fatura taslağı açılır. Sözleşme **Bitti** olur. Depozito iadesi "Depozitolar" carisinden ödeme fişiyle yapılır.

### Örnek 2 — Depozito yanlışlıkla folyoya alındı

Yeni bir resepsiyonist, 1 Kasım'da başlayan C-4 sözleşmesinin 20.000 TL depozitosunu folyoya **nakit ödeme** olarak aldı. Kasım dönemi: kira 12.000 + aidat 1.000 = 13.000 TL; ödeme 20.000 → bakiye **−7.000 TL**.

1 Aralık'ta döngü çalışır ve dönem kapanamaz: satır **Elle bakılmalı**, sebep "Dönem folyosunda fazla ödeme var (7000.00); iade edin ya da sonraki aya mahsup için folyodan elle aktarın." Müdüre ve ön büroya zil: "Kira dönemi kapanamadı: C-4 2026-11". Aralık dönemi Kasım'ı bekler.

Düzeltme (iki yoldan biri):

- **Depozito ayrı tutulacaksa:** folyoda 20.000 TL'lik ödeme iade edilir (çekirdeğin iade akışı; büyük tutar onaya gider), aynı para ön muhasebede "Depozitolar" carisine tahsilat olarak yazılır. Folyo bakiyesi +13.000 olur.
- **Fazlası sonraki aya mahsup edilecekse:** 7.000 TL'lik kısım Aralık folyosuna aktarılır (folyo ekranında ödemeyi bölüp taşıma). Kasım folyosunun bakiyesi 0 olur.

Sonra sözleşme sayfasında **Döngüyü şimdi çalıştır**: Kasım kapanır (bakiye varsa cariye aktarılır), sırada vadesi gelmiş Aralık yoksa durur. Kırmızı uyarı kalkar.

### Örnek 3 — Uzatma (ardışık sözleşme)

Ayşe 15 Mart'tan sonra 12 ay daha kalmak istiyor. Sözleşme en çok 12 ay olduğundan ve süren sözleşmenin süresi uzatılmadığından **yeni sözleşme** açılır: daire B-12, kiracı Ayşe Kaya, başlangıç **15.03.2027** (eskinin bittiği gün), 12 ay, yeni kira 17.500 TL. Ardışık olduğu için "zaten kiracı" hatası çıkmaz; aynı cari (KIS-0007) kullanılır. 15 Mart'ta ön büro eski rezervasyondan çıkış, yenisinden giriş yapar (aynı daire). Mart ayı iki sözleşmede iki ayrı dönemdir: 1–15 Mart eskinin, 15–31 Mart (17 gece, 17.500 × 17 / 31 = 9.596,77 TL) yeninin.

### Örnek 4 — Sayaç: boş daire, değişen sayaç, yanlış okuma

- D-2 boşken 1 Şubat'ta su okunur: 40,00 m³ → **Daire boş**, tutar yok (başlangıç).
- Yeni kiracı 3 Şubat'ta girer; 28 Şubat'ta su 48,25 m³ → tüketim 8,25 m³ × 45,0000 = **371,25 TL** kiracının folyosuna.
- 31 Mart'ta değer yanlışlıkla 482,5 yazılır → tüketim 434,25 m³; olağan dışı sınırın altında olduğu için kaydedilir ve 19.541,25 TL folyoya düşer. Müdür Sayaçlar → okumalar → bu satırda **Geri al** → gerekçe "değer yanlış yazıldı (48,25 → 482,5)": kalem ters kayıtla düşer. Doğru değer (51,10) yeniden girilir: tüketim 51,10 − 48,25 = 2,85 m³. Mart dönemi kapandıktan sonra fark edilseydi geri alma reddedilirdi (folyo kapalı): düzeltme açık (Nisan) folyosuna elle indirim olarak yapılır.
- Su sayacı Nisan'da değişir ve yeni sayaç 0,00'dan başlar: ilk okuma 3,40 → **Sayaç değişti** işaretlenir, tüketim 3,40 m³.

## Dikkat edilecekler

- **Önce gün kapanışı:** dönem, son gecesinin gün kapanışı yapılmadan kapanmaz. Gün kapanışı aksarsa döngü de bekler.
- **Erken ayrılış:** ön büroda erken çıkış yapılınca son dönem çıkış gününe göre hesaplanır, kalan geceler tahakkuk etmez. Kira cezası / bildirim süresi gibi sözleşme şartları elle ek kalem olarak yazılır.
- **Sözleşmenin tarihi, tipi, fiyatı:** ön büroda değiştirilemez ("LEASE_MANAGED"). Uzatma **yeni ardışık sözleşme**, kısaltma ön büroda **erken çıkış**, kira değişikliği yeni sözleşmeyle (sonraki dönemden) yapılır.
- **İptal:** başlamamış sözleşme ön büroda rezervasyondan iptal edilir; durum **İptal** olur, kira tahakkuk etmez.
- **Fatura:** Faturalar ayarında otomatik taslak kapalıysa dönem kapansa da taslak açılmaz; fatura folyodan elle hazırlanır.
- **KBS:** kiracı bir misafirdir; girişte kimlik bilgileri ve KBS bildirimi otelde olduğu gibi zorunludur.

## Sık sorulanlar

- **Dönem "Sürüyor / bekliyor"da kaldı, ay bitti.** Ayın son gecesinin gün kapanışı yapıldı mı? Yapıldıysa Apart ayarında otomatik döngü açık mı? Açıksa en geç 30 dakika içinde kapanır; beklemek istemiyorsanız sözleşme sayfasında **Döngüyü şimdi çalıştır**. Son dönem kiracı çıkmadan kapanmaz.
- **"Elle bakılmalı" yazıyor.** Satırın altındaki sebebi okuyun: çoğunlukla fazla ödeme (depozito ya da peşin kira folyoya alınmış) ya da bekleyen onay. Folyoyu düzeltip döngüyü yeniden çalıştırın (yukarıdaki Örnek 2).
- **Peşin birkaç aylık kira almak istiyorum.** Folyoya değil, ön muhasebede kiracının **carisine** tahsilat olarak işleyin. Cari alacaklı olur, kapanan dönemlerin borcu kendiliğinden karşılanır; dönem folyoları fazla ödemeye düşmez.
- **"… bu tarihlerde zaten kiracı" diyor.** Kiracının aynı tarihlerde süren / başlayacak başka sözleşmesi var (mesaj daireyi ve tarihleri yazar). Uzatmaysa yeni sözleşmeyi eskinin bittiği gün başlatın.
- **Kiracıyı bulamıyorum.** Aramada çıkmıyorsa **Yeni misafir** ile ad, soyad ve telefon ya da e-posta girin; kart sözleşmeyle açılır. "Bu telefon / e-posta başka bir misafir kartında var" derse aday kartlardan birini seçin ya da farklı kişiyse yeni kart açmayı onaylayın. Kimlik bilgileri girişte ön büroda tamamlanır.
- **13 aylık sözleşme açamıyorum.** Sözleşme en çok 12 ay (366 gece) sürer; uzatma ardışık yeni sözleşmeyle yapılır.
- **Sayaç okuması kiracıya yazılmadı.** Okuma günü dairede girişi yapılmış kiracı yoktu (daire boş ya da kiracının girişi henüz yapılmamış): okuma başlangıç değeri oldu. Okuma gününü kontrol edin.
- **Rezervasyonun tarihini değiştiremiyorum ("LEASE_MANAGED").** Kira sözleşmesinin rezervasyonunda tarih, oda tipi ve fiyat ön büro ekranından değişmez. Uzatmak için bittiği gün başlayan yeni sözleşme açın; erken bitirmek için ön büroda erken çıkış yapın.
- **Kirayı değiştiremiyorum, kutu kilitli.** Varsayılan kira dışında kira apart yönetimi ya da fiyat yetkisi ister; yöneticiden isteyin ya da dairenin varsayılan kirasını güncellettirin.
- **Çıkışta bakiye vardı, sorun olur mu?** Hayır: kalan bakiye dönem kapanınca kiracının carisine geçer. Yalnız fazla ödeme (eksi bakiye) çıkışı engeller.
- **Okumayı geri alamıyorum.** Yalnız sayacın son okuması geri alınır; kalemi faturalanmış (folyosu kapanmış) okuma geri alınmaz — düzeltme açık folyoya elle indirim olarak yapılır.
- **Kiracı portalda faturayı göremiyor.** Portal yalnız kesilmiş faturanın numarasını gösterir; taslak görünmez. Faturalar ekranında taslağı kesin.
- **Tesis türünü değiştiremiyorum.** Süren ya da başlayacak kira sözleşmesi varken tür değişmez; sözleşmeler bitince ya da iptal edilince değiştirilebilir.

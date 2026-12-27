# Folyo, kasa ve ek hizmetler

Bu bölüm paranın izlendiği ekranları anlatır: konaklamanın hesabı (**folyo**), tahsilat ve iade (**ödemeler**), günün parası (**kasa**) ve döviz kurları, misafirden linkle online kart ödemesi (**Sanal POS**), odadan tüketilen **minibar** ile **çamaşırhane** siparişleri, **kayıp eşya** ve günü kapatan **gün kapanışı** (night audit).

Her ekran aynı düzende anlatılır: **nerede bulunur**, **ne yapar**, **ekranda gördüğünüz alanlar**, **adım adım**, **arka planda ne olur** (tetikleyici → sonuç → nerede görünür → aktör kapalıysa ne olur) ve **dikkat edilecekler**. Her alt bölümde sayılarla anlatılan en az bir örnek vardır; örneklerde para birimi TL, oda vergisi %10 ve fiyata dahil varsayılmıştır (otelinizin vergi ayarı farklı olabilir; formül aynıdır).

## Önce bilinmesi gereken kavramlar

### Folyo ve pencere

**Folyo**, bir konaklamanın hesabıdır: oda ücretleri, restoran, minibar, çamaşır, spa gibi **kalemler** (borç) ve **ödemeler** (alacak) buraya yazılır. Her konaklamanın en az bir folyosu vardır; buna **1. pencere** (ana folyo) denir. Hesabı ayırmak gerekirse (misafir odayı kendi öder, şirket yemeği öder) folyo **bölünür** ve 2., 3.… pencereler açılır (en fazla 8). Her pencerenin ayrı **ödeyeni** olabilir ("Ödeyen" alanı: şirket ya da acente adı — faturanın alıcı varsayılanı).

Otelde **kalmayan** birinin de folyosu olur: spa üyesi, her öğlen yemeğe gelen firma ya da bir grubun ortak hesabı. Bunlara **müşteri hesabı** denir (aşağıda ayrı bölüm).

### Bakiye formülü

```
Bakiye = Σ (kalem toplamı) − Σ (işlenmiş ödemenin folyoya giren tutarı)
```

- "İşlenmiş" demek: onay bekleyen ve reddedilen ödemeler **sayılmaz**.
- Dövizli ödeme, kurla otelin parasına çevrilmiş tutarıyla girer (ödeme başına kuruşa yuvarlanır).
- İptal edilmiş kalem ve ödeme eksi tutarlı **ters kayıtla** sıfırlanmış sayılır; birleştirilerek başka folyoya taşınmış pencereler sayılmaz.
- Çıkış ekranı bakiyeyi yeniden kalemlerden hesaplar; ekrandaki toplamlar da her yazmada kalemlerden yenilenir.

### Vergi: dahil ve hariç

Her kalemin **tipi** vardır (Oda, Restoran, Minibar, Çamaşır, Spa, Diğer, İndirim) ve otelin vergi tanımları tipe göre uygulanır (Ayarlar → Vergiler → "uygulandığı kalem"). Satır hesabı:

- Brüt = birim fiyat × adet. Vergi **dahil** ise net = brüt ÷ (1 + dahil oranların toplamı), vergi = brüt − net.
- Vergi **hariç** ise her vergi = net × oran; toplam = brüt + hariç vergiler.
- Yuvarlama **satır başına** kuruşa yapılır; çok gecede rezervasyon ekranındaki toplamla kuruş farkı görülebilir (normaldir).

**Örnek:** Oda ücreti 2.500,00 TL, KDV %10 dahil → net 2.272,73, vergi 227,27, toplam 2.500,00. Vergi hariç olsaydı: net 2.500,00, vergi 250,00, toplam 2.750,00.

Kalem, **işlendiği andaki** vergi dökümünü saklar: vergi oranı sonradan değişse ya da vergi tanımı silinse geçmiş bozulmaz.

### Kalem kaynağı

Her kalemin nereden geldiği yazar: Elle, Gece oda ücreti, Erken giriş, Geç çıkış, İptal ücreti, Gelmedi ücreti, Restoran siparişi, Minibar tüketimi, Çamaşırhane siparişi, Spa, İptal kaydı. Sistem kalemleri bir **tekrar işleme anahtarı** taşır: aynı olay iki kez gelse de (aktör yeniden denese, sunucu yeniden başlasa) kalem **ikinci kez yazılmaz**.

### Dört göz kuralı

Kasa açığına karşı: kalem iptali, ödeme iptali, iade ve büyük ödeme **ikinci bir yetkilinin onayına** gider; **isteyen kendi isteğini onaylayamaz** (reddederek geri çekebilir). Onaylar Yönetim → Onaylar kuyruğundadır; kendi isteğinizde "Onayla" düğmesi kapalıdır, sebebi yazar.

### Sürüm damgası

Her kayıt bir sürüm taşır. İki kişi aynı anda aynı siparişi / folyoyu değiştirirse ikincisi "kayıt değişti, yenileyin" alır; veri ezilmez.

### Folyo aktörü (billing-worker)

Folyonun otomatik tarafını yürüten aktördür. Yaptığı işlerin tam listesi:

| Tetikleyici | Ne yapar | Nerede görünür | Aktör kapalıysa / hatada |
| --- | --- | --- | --- |
| Misafir giriş yaptı | Folyoyu açar; erken giriş ücreti varsa "Oda" vergisiyle kalem yazar; nakit / havale teminatı **ödeme** olarak işler | Konaklama folyosu, Kasa | "Folyo" modülünde manuel görev; personel folyo ekranından aynı işi yapar (aynı anahtar: sonradan ikinci kez yazılmaz) |
| İş günü ilerledi (gün kapanışı) | İçerideki bütün konaklamaların o geceye kadar eksik gecelerini oda ücreti olarak, günü gelen **planlı hizmetleri** de kendi kalemiyle işler | Folyolar listesindeki oda ücreti şeridi, folyo dökümü | Şeritte "eksik gece" sayısı artar; personel "Oda ücretlerini işle" düğmesiyle aynı işi yapar |
| Gün kapanışı başlatıldı | Kapanış öncesi tamamlanmış gecelerin ücretini önceden basar | Sihirbazın "Oda ücretleri" adımı | Kapanış kendisi de aynı işlemi yapar (kapanış adımı idempotent) |
| Misafir çıkış yaptı | Kalan geceleri ve geç çıkış ücretini işler; bakiye sıfırsa folyoyu **kapatır**; kalırsa folyo yetkilisine zil | Folyo "Kapalı" rozeti; zil | Manuel görev; folyo açık kalır, personel kapatır |
| Folyo kapandı | **Fatura taslağı** açar (alıcı: folyo cariye aktarıldıysa cari, değilse ödeyen / misafir) | Faturalar → Taslaklar | Faturalar → Faturalanacaklar listesinde bekler; personel oradan keser |
| Rezervasyon iptal / gelmedi | İptal ücreti / gelmedi ücreti kalemi ("Diğer" vergisiyle) | Folyo dökümü | Manuel görev |
| İptal / gelmedi / giriş / çıkış geri alındı | Kendi işlediği ücreti ve teminatı **ters kayıtla** düşer; folyoyu yeniden açar | Dökümde üstü çizili kalem + iptal kaydı | Manuel görev |
| Restoran adisyonu odaya yazıldı | "Restoran siparişi" kalemi | Folyo dökümü | Manuel görev; restoran ekranı "odaya yazıldı" der ama kalem görünmez — görevi kapatın |
| Minibar fişi kesildi | "Minibar tüketimi" kalemi (minibar vergisiyle) | Folyo dökümü, Minibar kayıtları'nda "işlendi" | Minibar kayıtlarında "personele düştü" durumu + görev |
| Çamaşır **teslim edildi** | Parça satırları + ekspres farkı ayrı satır | Folyo dökümü | Manuel görev |
| Spa randevusu odaya yazıldı | "Spa" kalemi | Folyo dökümü | Manuel görev |
| Ödeme işlendi / iade / iptal (bitmiş konaklamada) | Bakiye sıfırlandıysa folyoyu kapatır → fatura taslağı | Folyo "Kapalı" | Folyo açık kalır; personel "Kapat" der |

Yönetim → Aktörler ekranında aktörün açık / kapalı durumunu ve son işlerini görürsünüz; Görevler ekranında kapalıyken biriken işleri.

## Folyolar listesi

**Nerede:** Ön büro → Folyolar (`/folyolar`). **Yetki:** "folyo görüntüleme" (kat hizmetleri görmez).

**Ne yapar:** otelin bütün folyolarını görünümle süzer; üstte gece oda ücreti durumunu gösteren şerit vardır.

### Ekranda gördüğünüz alanlar

| Alan | Anlamı |
| --- | --- |
| Görünüm şeridi | **İçeridekiler** (şu an içeride olan misafirlerin folyoları) · **Açık bakiye** (bakiyesi sıfır olmayan açık folyolar — çıkmış misafir dahil) · **Bütün açıklar** · **Kapananlar** |
| Ara | Misafir adı, onay kodu, oda numarası ya da ödeyen (şirket) adı |
| Oda ücreti şeridi | Son çalışmanın zamanı ve **eksik gece sayısı** ("3 konaklamada 4 gece işlenmemiş") ve "Oda ücretlerini işle" düğmesi |
| Satır | Misafir, oda, pencere sayısı, harcama toplamı, ödenen, **bakiye**, durum (Açık / Kapalı / Birleştirildi), son hareket |

### Adım adım

1. Sabah "Açık bakiye" görünümüne bakın: çıkmış ama borcu kalmış misafirler burada birikir.
2. Şeritte eksik gece görürseniz "Oda ücretlerini işle"ye basın (aktör zaten koşmuşsa sayı sıfırdır; düğme zarar vermez — aynı gece ikinci kez yazılmaz).
3. Satıra tıklayınca konaklamanın folyo sayfası açılır.

**Dikkat:** liste sayfalıdır, sayım 2000'de kesilir. Liste her folyo haberinde seyrek tazelenir; anlık rakam için satıra girin.

## Konaklama folyosu

**Nerede:** `/folyolar/<rezervasyon kimliği>`; rezervasyon ayrıntısındaki Folyo kartından, ön büro listelerindeki bakiye bağlantısından, oda planı çekmecesinden ve çıkış penceresinden "Folyoyu aç" ile.

**Yetki:** görmek "folyo görüntüleme"; harcama, aktarma, bölme, birleştirme, yönlendirme, kapatma, iptal isteği "folyo işleme" (resepsiyon, müdür, muhasebe); **indirim** kalemi ve kapanmış folyoyu **yeniden açma** "folyo düzeltme" (müdür, muhasebe).

### Ekranda gördüğünüz alanlar

| Alan | Anlamı |
| --- | --- |
| Başlık | Misafir, oda, giriş–çıkış, durum; "Rezervasyon" düğmesi |
| Pencere sekmeleri | 1, 2, 3… Her pencerenin bakiyesi; saat simgesi "onay bekleyen iptal ya da ödeme var" demektir |
| Yönlendirme satırı | Hangi kalem tipinin hangi pencereye düştüğü ("Restoran → 2. pencere"); "Yönlendirme" düğmesi |
| Harcamalar / Ödenen / Bakiye | Seçili pencerenin toplamları. Misafir adına kasadan ödenen para varsa "Ödenen"in altında ayrıca yazar |
| Türüne göre toplam | Oda, Restoran, Spa… ne kadar tuttu; pencerede birden çok tür varsa çıkar |
| Vergi özeti | Pencerenin vergi dökümü (oran bazında) |
| Döküm tablosu | Kalemler işlenme sırasıyla: hizmet günü, açıklama, kaynak, adet × birim, vergi, toplam. İptal edilmiş kalem **üstü çizili**, altında iptal kaydı; başka konaklamadan gelen ya da aktarılan kalemin kaynağı yazar; bölünmüş kalemde "Bölünmüş" yazar; "iptal onayı bekliyor" rozeti; "daha fazla" ile devam |
| Ödemeler | Tahsilat / iade / iptal kaydı satırları; durum (İşlendi, Onay bekliyor, Reddedildi); kaynak (Resepsiyon, Ön ödeme, Giriş teminatı); döviz × kur; "Düzelt / iptal". Online ödeme linkinden gelen ödeme "Sanal POS" yöntemiyle, alan "payment-gateway" olarak görünür (bkz. Sanal POS bölümü) |
| Teminat şeridi | Girişte alınan nakit / havale teminatı ödeme olarak işlenmemişse "Teminatı işle"; kart provizyonu için "çıkışta kartla tahsil edin" hatırlatması |
| Eksik oda ücreti uyarısı | Bu konaklamada işlenmemiş gece varsa sayı ve "işle" düğmesi |
| Üst düğmeler | Rezervasyon · **Geceleri peşin işle** · **Harcamaya kapat** (kapalıyken "Harcamaya aç") |
| Folyo düğmeleri | Ödeme al · **Misafire para iadesi** · **Misafir adına ödeme** · Harcama ekle · Aktar · Yeni folyo · Birleştir · Ödeyen · Yönlendirme · **Ara hesap al** · Folyoyu kapat · Yeniden aç |
| Döküm (TR) / Döküm (EN) | Hesap dökümünü PDF olarak açar; misafire yazdırıp verirsiniz. "Fatura yerine geçmez" yazar |
| Kalem düğmeleri | **Böl** (tutarın bir payını ayırır) · **Düzelt / iptal** |

"Bu konaklamanın folyosu yok" görürseniz: folyo misafir giriş yapınca açılır; gelmeden önce depozito ya da ücret işleyecekseniz "Folyo aç" ile şimdi açabilirsiniz.

### Oda ücreti gece gece nasıl işlenir

Oda ücreti **personel tarafından yazılmaz**; gün kapandıkça folyo aktörü yazar.

| Tetikleyici | Ne olur | Nerede görünür | Kapalıysa / hatada |
| --- | --- | --- | --- |
| İş günü ilerler (gün kapanışı tamamlanır) | Sistem otel başına **bir kez** "oda ücretleri vadesi geldi" olayı yayınlar; aktör içerideki bütün konaklamaların o geceye kadar eksik gecelerini 100'lük parçalarla işler; yarıda kalan çalışma kaldığı yerden devam eder | Folyo dökümünde hizmet günü = gece olan "Gece oda ücreti" kalemleri; listede şerit | Şeritte eksik gece; "Oda ücretlerini işle" ile elle |
| Gece fiyatı sonradan değişti (rezervasyon düzenlendi) | Uzlaştırma: fark kalemi yazılır — artıysa "Oda", eksiyse oda gelirinden "İndirim" | Dökümde fark satırı, aynı hizmet günü | Aynı |
| Gece konaklamadan çıktı (erken ayrılış) | İşlenmiş gece ters kayıtla sıfırlanır | Üstü çizili kalem | Aynı |
| Gece ikram edildi (kalem iptal edilmiş) | **Dokunulmaz**; yeniden yazılmaz | — | — |
| Sunucu kapalıyken geceler geçti | İlk çalışmada bütün eksik geceler telafi edilir | Şerit | — |

**Örnek — Oda 204, 3 gece, oda ücreti 2.500 TL (KDV %10 dahil):**

- 12 Kasım 15:00 giriş. Folyo aktörü folyoyu açar; erken giriş yoktur, kalem yazılmaz. Dökümde hiç kalem yok, bakiye 0,00.
- 12 Kasım gecesi gün kapanışı yapılır → iş günü 13 Kasım olur → aktör **12 Kasım gecesi**nin ücretini yazar: "Gece oda ücreti · hizmet günü 12.11 · 2.500,00 (net 2.272,73 + KDV 227,27)". Bakiye 2.500,00.
- 13 ve 14 Kasım geceleri aynı şekilde: bakiye 7.500,00.
- 15 Kasım 11:00 çıkış: kalan gece yok, geç çıkış yok. Misafir 7.500,00 kartla öder → ödeme işlenir → bakiye 0,00 → folyo aktörü folyoyu **kapatır** ve fatura taslağı açar.
- Aynı misafir 14 Kasım sabahı erken ayrılsaydı: çıkış penceresi "1 gece bırakılacak" der; 14 Kasım gecesi hiç yazılmamış olur, bakiye 5.000,00 kalır.
- Rezervasyon 13 Kasım'da düzenlenip gece fiyatı 2.000 TL'ye düşürülse: 12 Kasım gecesi işlenmişti; uzlaştırma −500,00 "İndirim (oda)" fark kalemi yazar; sonraki geceler 2.000 TL'den işlenir.

**Gün kapanışı yapılmıyorsa** iş günü ilerlemez ve oda ücretleri **yazılmaz**. Kapanışı aksatan otelde bütün folyolar "eksik gece" gösterir; çıkışta ödenecek tutar yine doğru hesaplanır (çıkış kalan geceleri işler), ama gün içi raporlar eksik kalır.

### Harcama ekle

**Adım adım:**

1. Doğru **pencereyi** seçin (elle harcama seçili pencereye gider; sistem kalemleri yönlendirmeye uyar).
2. "Harcama ekle" → **Harcama tipi** çipleri: Restoran, Minibar, Çamaşır, Spa, Diğer; yetkiniz varsa **İndirim**.
3. İndirimde "Hangi gelirden indirim" seçilir (indirim o gelirin vergisini düşürür).
4. **Hazır açıklamalar** çipi ya da serbest **Açıklama** (200 karakter), **Birim fiyat**, **Adet** (1–999).
5. Vergi önizlemesi sunucudan canlı gelir ("Vergi hesaplanıyor…" → satır dökümü; "Bu kalem tipine vergi tanımlı değil" de olabilir).
6. **Kaydet.** Çift tık ikinci kalem açmaz (pencere açılırken istek kimliği üretilir).

**Örnek:** Misafir lobide 2 kahve içti, restoran POS'u kapalı. "Restoran" tipi, açıklama "Kahve", birim 120,00, adet 2 → brüt 240,00; restoran vergisi %10 dahil ise net 218,18 + KDV 21,82. Dökümde kaynak "Elle", açan sizsiniz.

**Dikkat:** oda ücreti elle yazılamaz (tiplerde yoktur); gece gece sistemden gelir. Kapalı folyoya kalem düşmez — önce "Yeniden aç" (yetkili, gerekçeli).

### Kalemi düzelt / iptal et (void) ve onay

Kalem **silinmez**; iptal, eksi tutarlı bir **ters kayıt**tır ve iptal günü tarihlidir (kapanmış günün geliri geriye dönük değişmez).

**Adım adım:**

1. Dökümde kalemin yanındaki **Düzelt / iptal** → **Hazır gerekçeler** çipi ya da serbest **Gerekçe**.
2. Gönderince kalem "iptal onayı bekliyor" rozeti alır; istek Yönetim → Onaylar kuyruğuna düşer.
3. **Başka bir yetkili** onaylar → ters kayıt onaylayan adına işlenir; asıl kalem üstü çizili olur, altında "İptal kaydı" görünür. Reddederse rozet kalkar, kalem olduğu gibi kalır.
4. Siz kendi isteğinizi onaylayamazsınız; vazgeçmek için **reddedin**.

| Tetikleyici | Ne olur | Nerede görünür | Not |
| --- | --- | --- | --- |
| İptal istendi | Onay kaydı açılır; folyo **kapanamaz** (bekleyen iptal) | Onaylar → Bekleyen; pencere sekmesinde saat simgesi | İsteyenin "Onayla" düğmesi kapalı |
| Onaylandı | Ters kayıt (−tutar, aynı vergi dökümü) iptal günü tarihli | Döküm, Onaylar → Geçmiş | Bakiye düşer |
| Reddedildi | Hiçbir kayıt yazılmaz | Onaylar → Geçmiş | — |

**Örnek:** 13 Kasım'da yanlışlıkla 2 yerine 20 adet kahve yazıldı (2.400,00). 14 Kasım'da müdür iptali onaylar → 14 Kasım tarihli −2.400,00 "İptal kaydı"; sonra doğru kalem 240,00 yeniden eklenir. Gelir raporunda 13 Kasım 2.400 görünür, 14 Kasım −2.400 + 240 görünür; toplam doğrudur.

Minibar ve çamaşır fişleri de **silinmez, değişmez**: düzeltme yine folyodaki kalem iptaliyle yapılır.

### Aktar, Yeni folyo, Birleştir, Yönlendirme, Ödeyen

**Aktar (transfer):** dökümden kalemleri işaretleyin (iptal edilmiş, iptal kaydı ve onay bekleyen kalem seçilemez) → "Aktar" → hedef: aynı konaklamanın başka penceresi ya da **arama** ile başka konaklamanın açık folyosu (oda no, misafir, onay kodu, şirket). Kalem "doğduğu konaklama"yı hatırlar; hedef dökümde kaynağı yazar.

**Yeni folyo (pencere bölme):** yeni pencere açar; isteğe bağlı **Ödeyen** ve bu pencereye düşecek kalem tiplerinin yönlendirmesi seçilir. En fazla 8 pencere.

**Birleştir (merge) — grup hesabı:** "Birleştir" → çoklu arama ile kaynak folyoları seçin → hedef bu folyodur. Kaynakların **bütün kalem ve ödemeleri** hedefe taşınır; kaynak "Birleştirildi" durumuna geçer; kaynak konaklamada o pencereye düşen tipler artık hedefe yönlenir. **Geri alınmaz** — ayırmak için kalemler aktarılarak yeni pencere açılır. Uyarı kutusu "Grup hesabı" bunu söyler. Grubun odalarını baştan tek hesapta toplayacaksanız birleştirme yerine **grup ana hesabı** açın (aşağıda "Müşteri hesapları"): geri alınabilir ve oda oda uğraştırmaz.

**Yönlendirme:** konaklamanın tiplerini (Oda, Restoran, Minibar, Çamaşır, Spa, Diğer) pencerelere dağıtır; seçilmeyen tip "İlk açık folyo (varsayılan)"a düşer. Sistem kalemleri (gece, ücretler, restoran, minibar, çamaşır, spa) **bu tabloya uyar**; elle harcama seçili pencereye gider. Açık folyosu yoksa yeni pencere açılır.

**Ödeyen:** pencerenin ödeyen adı (şirket / acente) — fatura alıcısının varsayılanı.

**Örnek — şirket odayı öder, misafir ekstraları:** Oda 305, 2 gece 3.000 TL/gece, ABC A.Ş. ödeyecek. Girişte "Yeni folyo": 2. pencere, Ödeyen "ABC A.Ş.", yönlendirme **Oda → 2. pencere**; Restoran, Minibar, Spa 1. pencerede kalır. Geceler 2. pencereye yazılır (6.000,00); misafirin minibarı (180,00) ve restoranı (950,00) 1. pencereye. Çıkışta misafir 1.130,00 öder; 2. pencere "Acente / cari" yöntemiyle kapatılır (aşağıda). Çıkış ekranındaki ödenecek tutar misafir için 1.130,00'dır; 6.000 TL misafirin borcuna yazılmaz — ancak 2. pencere **bu konaklamanın** penceresi olduğu için kapanmamış bakiye çıkışı engeller; o yüzden "Acente / cari" ödemesi çıkıştan önce girilir ya da yetkili "bakiyeyle çıkış" yapar.

### Tek kalemi böl (yüzde ya da tutar)

"Yemeğin yarısını ben, yarısını arkadaşım ödeyecek" diyen misafir için. Dökümde kalemin yanındaki **Böl** → **Yüzde** ya da **Tutar** → ayrılan payın gideceği yer: başka bir açık folyo ya da **yeni folyo** (ödeyen adıyla).

İki parçanın toplamı ve vergisi asıl kaleme kuruşu kuruşuna eşittir; gün ve gelir türü değişmez, yalnız ödeyen değişir. Fazladan bir satır daha girip eskisini iptal etmeniz gerekmez.

**Örnek:** 1.920,00 TL'lik akşam yemeği, %50 → asıl folyoda 960,00, yeni açılan "Ödeyen: Can Er" folyosunda 960,00. Can kendi folyosunu kartla öder, kendi faturasını alır.

**Dikkat:** iptal edilmiş, iptal onayı bekleyen ve eksi tutarlı kalem bölünmez.

### Odayı harcamaya kapat

Misafir hesabını akşamdan kapattı ya da acente yalnız odayı ödüyor: restoranın o odaya yazmaya devam etmesini istemezsiniz.

1. Folyo sayfasının üstünde **Harcamaya kapat** → sebep (Hesabını kapattı, Misafir istedi, Yüksek bakiye, Yalnız oda ücreti karşılanıyor ya da kendi cümleniz) → **Kapat**.
2. Sayfanın başında "Oda harcamaya kapalı" şeridi ve rezervasyondaki Folyo kartında aynı uyarı çıkar.
3. Restoranda garson odayı aradığında satır kapalı gelir: "Harcamaya kapalı (Hesabını kapattı); peşin ödeme alın".
4. Açmak için aynı yerden **Harcamaya aç**.

| Kim | Kapalıyken ne olur |
| --- | --- |
| Restoran ve bar | Odaya yazamaz; garson peşin alır |
| Oda servisi | Sipariş alınır, teslimde kapıda ödeme istenir; portalda misafire "kapıda öder" yazar |
| Spa | Odaya yazamaz; ekran sebebini söyler, kasadan tahsil edilir |
| Minibar, çamaşır | Tüketim çoktan olduğu için **yazılır**, ama ön büronun ziline düşer: "Harcamaya kapalı oda 212: minibar yazıldı". Misafirden ayrıca isteyin |
| Gecelik oda ücreti, planlı hizmet, elle harcama | **Etkilenmez** |

### Planlı hizmetler

Otopark, bebek bakıcısı, yalnız salı ve perşembe verilen özel ders gibi günlere yayılan hizmeti her gün elle yazmayın; bir kez planlayın.

**Nerede:** rezervasyon ayrıntısı → **Planlı hizmetler** kartı → **Hizmet ekle**. **Yetki:** "folyo işleme".

1. **Hizmet** adı, türü (vergisi türden gelir) ve **günlük tutar**.
2. **Hangi günler?** Her gün ya da seçtiğiniz hafta günleri; ilk ve son gün.
3. Altta kaç güne denk geldiği ve toplamı yazar: "3 gün: Sal 29, Per 31, Sal 5. Toplam 1.350,00 TRY."

Günü gelen hizmet gece oda ücretiyle birlikte folyoya işlenir. Karttaki gün rozetleri durumu gösterir: **İşlendi**, **İşlenecek**, **Planlı**. **Durdur** kalan günleri keser, işlenmiş günler folyoda kalır. Geçmiş güne plan yazılmaz; unuttuğunuz günü "Harcama ekle" ile girin. Misafir erken ayrılırsa kalmadığı günler işlenmez. Bir konaklamada en fazla 20 planlı hizmet olur.

### Misafir adına ödeme (kasadan)

Misafirin taksisini, çiçeğini ya da eczane alışverişini otel kasasından ödediniz: **Misafir adına ödeme** → ne için, tutar, fiş no → **Kasadan öde**.

- Kasadaki nakit hemen düşer, aynı tutar misafirin hesabına borç yazılır. Misafir çıkışta öder.
- Bu bir satış değildir: gelire ve faturaya **girmez**, dökümde ayrı satırda "Misafir adına ödenen" olarak görünür.
- Büyük ödeme eşiğini aşarsa onaya gider. Yanlış girildiyse ödeme satırındaki **Düzelt / iptal** ile geri alınır.

**Örnek:** taksi 250,00 TL. Kasa → Günlük kasa'da nakit satırının "Misafir adına" sütununda −250,00; folyoda bakiye 250,00 artar.

### Çıkıştan önce fatura: ara hesap ve peşin geceler

**Ara hesap al** — misafir uzun kalıyor, bugüne kadarkinin faturasını istiyor:

1. Ödemeyi alın (bakiye sıfır olmalı).
2. **Ara hesap al**. Folyo kapanır, faturası hemen kesilebilir; yerine yeni bir folyo açılır ve konaklama orada sürer.
3. Çıkışta yalnız yeni folyo ödenir. Aynı harcama iki faturaya giremez.

**Geceleri peşin işle** — misafir konaklamanın **tamamının** faturasını çıkıştan önce istiyor:

1. **Geceleri peşin işle** → hangi geceye kadar. O gecelerin oda ücreti şimdi folyoya yazılır.
2. Ödemeyi alın, ardından **Ara hesap al** ile kapatıp faturayı kesin.
3. Peşin işlenen geceler gün kapanışında bir daha yazılmaz.

Misafir sonra erken ayrılırsa kalmadığı geceler çıkışta eksi kalemle geri alınır; misafire iade edilir, fatura için iade faturası gerekir.

**Örnek:** 7 gece × 4.540,00. İkinci gün "tamamının faturasını şimdi istiyorum" diyen misafir: peşin işle → 31.780,00 → ödeme → ara hesap → fatura. Sonraki günlerde yediği 1.400,00 TL'lik yemek yeni folyoya düşer, çıkışta ayrı faturalanır.

### Cariye devir (acente / şirket hesabı)

**Kendiliğinden devir:** rezervasyonda ödeme şekli "Acente / cari" ise bölme ve ödeme girme işini siz yapmazsınız. Folyo açılırken **acentenin penceresi** de açılır, oda ücretleri oraya yazılır. Çıkışta bu pencere acentenin carisine geçer ve kapanır; misafirden yalnız kendi penceresindeki ekstralar istenir. Pencerenin altında "Acente öder; çıkışta carisine geçer" yazar. Aşağıdaki elle yol, şirketin ödemesine sonradan karar verilen konaklamalar içindir.

Şirketin ya da acentenin sonradan ödeyeceği pencere, ödeme yöntemi **"Acente / cari"** ile kapatılır (referans: belge no, isteğe bağlı). Bu bir tahsilat satırıdır ama kasaya para girmez; acentenin **cari özeti**nde "cariye aktarılan" tutar ve vadesi gelen kısım (çıkış + vade günü) görünür. Acentenin gerçek ödemesi Ön muhasebe → Cariler'de düşülür. Fatura taslağının alıcısı bu durumda cari olur.

### Folyo kapanışı → fatura taslağı

**Kapatma kuralları:** bakiye sıfır olmalı; bekleyen iptal / ödeme / iade olmamalı; içerideki misafirin **son açık folyosu** kapatılamaz (kalemleri bir yere düşmeli — önce yapısal engel söylenir). Kapanan pencereye yönlenen tipler serbest kalır.

| Tetikleyici | Ne olur | Nerede görünür | Kapalıysa |
| --- | --- | --- | --- |
| Çıkışta bakiye 0 | Folyo aktörü kapatır | "Kapalı" rozeti | Personel "Kapat" |
| Çıkmış / iptal / gelmedi misafirin folyosu sonradan ödemeyle sıfırlandı | Aktör kapatır | "Kapalı" | Personel "Kapat" |
| Folyo kapandı | Aktör **fatura taslağı** açar: satırlar kalemlerin işlendiği andaki vergi dökümünden; alıcı cari / ödeyen / misafir | Faturalar → Taslaklar | Faturalar → Faturalanacaklar'da bekler |
| Fatura kesilmiş folyo | **Yeniden açılamaz**; düzeltme fatura iptali (onaylı) ile başlar | Yeniden aç düğmesi sebebiyle kapalı | — |

"Yeniden aç" yetkili ve gerekçeli; giriş / çıkış geri alınınca aktör de folyoyu yeniden açar.

## Müşteri hesapları

**Nerede:** Ön büro → **Müşteri hesapları** (`/musteri-hesaplari`). **Yetki:** görmek "folyo görüntüleme", açmak ve düzenlemek "folyo işleme".

**Ne yapar:** otelde kalmadan harcama yapanın hesabını tutar. Restoran ve spa bu hesaba yazar, siz buradan tahsil eder, faturasını kesersiniz. Üç türü vardır:

| Tür | Kime |
| --- | --- |
| Kişi | Spa üyesi, bungalovda kalmayan tekne sahibi, düzenli müdavim |
| Firma | Her öğlen yemek yiyen şirket, ay sonu ödeyen komşu işyeri |
| Grup ana hesabı | Bir grubun ortak ödediği harcamalar; grup dosyasından açılır |

### Adım adım — yeni hesap

1. **Hesap aç** → Kişi ya da Firma → ad, telefon, e-posta.
2. İsterseniz **misafir kartına** (kişi) ya da **muhasebedeki carisine** (firma) bağlayın; faturadaki kimlik ve adres oradan gelir.
3. Hesap `H-0001` gibi bir numara alır. Garson restoranda **Odaya / hesaba yaz → Müşteri hesabı** deyip adı ya da numarayı arar.
4. Ödemeyi hesabın sayfasından alın: folyo ekranının aynısıdır (Ödeme al, Harcama ekle, Böl, Ara hesap al, Döküm).
5. Her ay fatura kesecekseniz ay sonunda **Ara hesap al**: o ayın folyosu kapanır, yeni ay yeni folyoda başlar.

**Listede:** Kullanımda / Borcu olan / Kapatılmış görünümleri, tür süzgeci, ad / hesap no / telefon araması ve açık bakiye.

**Hesabı kapat:** restoran ve spa artık yazamaz; geçmiş silinmez, istediğinizde yeniden açılır. Bakiyesi olan hesap kapanmaz.

**Örnek:** "Kaya Mimarlık Ltd." (H-0001). 27 Aralık öğle yemeği 960,00 TL "hesaba yaz" ile düşer. Ay sonunda bakiye 14.300,00; firma havale yapar → Ödeme al → Ara hesap al → tek fatura.

### Grup ana hesabı

Kongre firması odaları ve öğle yemeklerini ödüyor, minibar misafirin kendisinde: grubun **ana hesabını** açın.

- **Yeni grupta:** rezervasyon formunda **Grup ana hesabı aç** kutusu → grubun ödeyecekleri (Oda, Restoran, Minibar, Çamaşırhane, Spa, Diğer).
- **Var olan grupta:** Rezervasyonlar → Gruplar → grup dosyası → **Ana hesap aç**.

Seçtiğiniz türler bütün odalardan tek hesaba düşer, kalanı odanın kendi folyosunda durur. Misafir çıkışta yalnız kendi harcamasını öder. Gruba sonradan eklenen oda da kendiliğinden bağlanır.

**Harcamaları değiştir** bundan sonrası için geçerlidir; işlenmiş kalemler yerinde kalır (gerekirse folyo ekranından **Aktar**). **Yönlendirmeyi kaldır** odaları kendi hesabına döndürür, ana hesaptaki kalemlere dokunmaz.

**Örnek:** "Aktif Turizm Kongresi", 40 oda × 2 gece × 2.500,00 = 200.000,00 ana hesaba. 40 misafirin 40 ayrı oda faturası yerine firmaya tek fatura; 112 numaradaki misafirin 340,00 TL minibarını misafir öder.

## Ödemeler

**Nerede:** konaklama folyosunda "Ödeme al" / "Misafire para iadesi"; rezervasyon ayrıntısında "Ön ödeme al" (gelmeden önce); çıkış penceresinde "Ödeme al" ve fazla ödeme varsa "Misafire para iadesi"; giriş penceresinde teminat.

**Yetki:** tahsilat, ön ödeme, teminatı işleme "ödeme alma" (resepsiyon, müdür, muhasebe); iade ve ödeme iptali istemek "iade" (aynı roller; onaylayamaz); karar "onay verme" ve isteyenden farklı biri.

### Ödeme al penceresi — alanlar

| Alan | Anlamı |
| --- | --- |
| Yöntem | Nakit · Kredi kartı · Havale / EFT · Sanal POS · Acente / cari · Voucher |
| Tutar | Ödemenin **kendi para biriminde** tutarı |
| Para birimi | Yalnızca **nakit ve havale** döviz olabilir; kart otelin parasıyla çekilir. Tutarı elle değiştirmeden dövize geçerseniz bakiye günün kuruyla dövize çevrilip yazılır ve **kuruşa aşağı** yuvarlanır (4.581 TL, kur 54,9925 → 83,30 EUR → folyoya 4.580,83 TL): kalan birkaç kuruşu TL ile alın. Yukarı yuvarlansaydı folyoda kuruş alacak kalır, kapatmak için onaylı iade gerekirdi |
| Kur | Formda **yazılmaz**; günün kur tablosundan gelir (iş gününe kadar girilmiş en son kur, en fazla 3 gün eski). Form gördüğü kuru gönderir; bu arada kur değiştiyse sunucu yazmaz, yeni kur gösterilir, yeniden onaylarsınız |
| Folyoya girecek tutar | Sunucunun hesabı: tutar × kur, kuruşa yuvarlı — canlı gösterilir |
| Onaya gider mi | Eşik üstündeyse "ikinci yetkilinin onayına gidecek" uyarısı canlı |
| Referans | Nakit dışı yöntemlerde **zorunlu**: Slip / provizyon no (kart), Dekont no (havale), İşlem no (sanal POS), Voucher no; nakit için makbuz no isteğe bağlı. Kart numarasına benzeyen dizi reddedilir |
| Not | Serbest; kart numarası yazılamaz |

Pencere açılırken istek kimliği üretilir: çift tık ikinci satır açmaz.

### Adım adım — tahsilat

1. Doğru pencereyi seçin. Konaklamada **birden çok açık folyo** varsa ödeme pencere seçilmeden alınamaz ("folyo gerekli") — tahmin edilse toplam sıfırlanır ama pencereler ters bakiyeyle açık kalırdı.
2. "Ödeme al" → yöntem, tutar, (döviz), referans.
3. Önizlemeyi okuyun: folyoya girecek tutar, onaya gidip gitmeyeceği.
4. Kaydet. Sonuç: **İşlendi** (bakiye ve kasa anında güncellenir) ya da **Onay bekliyor** (büyük tutar).

### Büyük tutar onayı

Ayarlar → Genel parametreler → **Ödeme onayı** eşiği (0 = onay yok; varsayılan 0, kurulumda girilmelidir). Folyoya girecek tutar eşiğe **eşit ya da büyükse** ödeme "Onay bekliyor" kaydedilir.

| Durum | Bakiye | Kasa | Folyo kapanışı |
| --- | --- | --- | --- |
| Onay bekliyor | Düşmez | "Onay bekleyenler" kutusunda görünür (para çekmecede, defterde değil) | Engellenir |
| Onaylandı | Düşer | Onay **gününün** kasasına girer | Serbest |
| Reddedildi / süresi doldu | Hiç işlenmez | Girmez | Serbest |

**Örnek:** eşik 20.000 TL. Misafir 25.000 TL nakit ödedi. Satır "Onay bekliyor"; çıkış penceresi "Onay bekleyen ödeme (henüz düşülmedi): 25.000,00" der ve bakiye hâlâ 25.000,00 görünür. Müdür onaylar → bakiye 0,00 → çıkış yapılır. Resepsiyonist kendi aldığı ödemeyi onaylayamaz; müdür ya da muhasebe onaylar.

### Döviz

**Örnek:** Misafir 200 EUR nakit öder; günün kuru 1 EUR = 36,50 TL. Folyoya 7.300,00 TL girer; ödeme satırı "200,00 EUR × 36,50" yazar ve kendi kurunu saklar — kur tablosu sonradan değişse ödeme değişmez. Kasa raporunda nakit EUR kendi para biriminde (200 EUR) sayılır. Kur 3 günden eskiyse ödeme alınamaz: önce Kasa → Döviz kurları'ndan günün kurunu girin (ya da TCMB'den çekin; aşağıda "TCMB'den otomatik kur").

### Misafire para iadesi

İade **her zaman onaylıdır**. Sınır: folyonun işlenmiş net ödemesi − bekleyen iadeler (alınmamış para iade edilmez). Voucher iade edilmez. İadesi yapılmış paranın ödemesi sonradan iptal edilemez.

**Adım adım:** "Misafire para iadesi" (folyoda ya da çıkış penceresinde) → yöntem, tutar (sınır gösterilir), referans, gerekçe → Onay bekliyor → yetkili onaylar → eksi satır işlenir, kasa raporunda "İade" sütununa düşer.

### Ödeme iptali (hatalı giriş)

Ödeme **silinmez**. Yanlış tutar / yanlış folyo için ödeme satırındaki "Düzelt / iptal" → gerekçe → onay → **İptal kaydı** (asıl satırın tersi) işlenir; kasa etkisi parayı alanın kasasına yazılır. Misafire geri verilen para iptal değil **iade**dir.

### Ön ödeme ve giriş teminatı

- **Ön ödeme (gelmeden önce):** rezervasyon ayrıntısı → "Ön ödeme al". Folyo yoksa açılır; kaynak "Ön ödeme". Girişin geri alınmasını engellemez.
- **Online ön ödeme (kartla, linkle):** misafir otelde değilken kartla ödeyecekse rezervasyon ayrıntısındaki **Sanal POS** kartından ödeme linki gönderin. Ödeme gelince folyoya kendiliğinden **Sanal POS** ödemesi olarak düşer; elle "Ödeme al" girmeyin. Ayrıntı: aşağıdaki **Sanal POS (online kartla ödeme)** bölümü.
- **Giriş teminatı:** check-in penceresinde Nakit / Havale seçilirse folyo aktörü girişle birlikte **ödeme** olarak işler (kaynak "Giriş teminatı", ana pencereye, bir kez). Kart **provizyonu** ödeme değildir: çıkışta kartla tahsil edilir; folyoda yalnızca hatırlatma şeridi görünür. Aktör kapalıysa şeritte "Teminatı işle" düğmesi çıkar. Giriş geri alınınca teminat ödemesi iptal kaydıyla düşer.

## Kasa

**Nerede:** Ön büro → Kasa. Sekmeler: **Günlük kasa** (`/kasa/gun`), **Döviz kurları** (`/kasa/kurlar`). **Yetki:** kasa "kasa görüntüleme"; kur girişi "kur yönetimi" (müdür, muhasebe).

### Günlük kasa — alanlar

| Alan | Anlamı |
| --- | --- |
| İş günü | Hangi günün kasası (varsayılan bugün; geçmiş gün seçilebilir) |
| Yalnızca benim aldıklarım | Çekmece sahibi bazında süzgeç (iptal kaydı da asıl alanın kasasında) |
| Toplam tablosu | Yöntem × döviz: Tahsilat / İade / **Misafir adına** (kasadan misafir için ödenen; o gün varsa çıkar) / İptal / **Net** |
| Onay bekleyenler | Henüz deftere girmemiş ödemeler (para çekmecede) |
| Hareketler | Son işlenen önce; süzgeç: yöntem, tür (Tahsilat / İade / Misafir adına ödeme / İptal kaydı), kaynak (Konaklama / Etkinlik / Restoran / Spa) |

Kasa canlıdır; yoğun saatte seyrek tazelenir.

**"Kasanın günü"** ödemenin bakiyeye girdiği iş günüdür. Gece 00:30'da alınan ödeme, gün kapanmadıysa hâlâ "bugün"ün kasasındadır — gece görevlisinin sayımına girer. Onay bekleyen ödeme onaylandığı günün kasasına yazılır.

**Örnek:** 14 Kasım kasası: Nakit TL tahsilat 12.400 / iade 500 / net 11.900; Nakit EUR 200; Kart 38.250; Havale 6.000; Acente/cari 6.000 (kasaya para girmedi, cari takibi). Onay bekleyen: 25.000 nakit (çekmecede var, defterde yok). Gece kapanışında nakit TL beklenen 11.900 + 25.000 çekmecedeki fazlalık ayrıca açıklanır.

### Döviz kurları

"Bugünün kurları" kartına döviz ve kur girilir (1 birim döviz = kur × otel parası). Yalnızca **iş günü** için girilir; aynı gün yeniden kaydederseniz üzerine yazar. "Güncel kurlar" her dövizin geçerli kurunu, **kaynağını** ve yaşını gösterir; "Geçmiş" döviz süzgeciyle eski girişler. Kur girilmeden dövizli ödeme alınamaz. Gece kapanışı sırasında da girilebilir. Kur elle girilebileceği gibi **TCMB'den otomatik** de gelebilir (aşağıda); ikisi aynı tabloya yazılır, ödeme ve fatura hangisi olursa olsun iş gününe kadar girilmiş son kuru kullanır.

**Rozetler (Güncel kurlar ve Geçmiş):**

| Rozet | Anlamı |
| --- | --- |
| **Elle** (gri) | Kuru personel girdi (ya da TCMB'den geleni elle onayladı). TCMB çekmesi bu kuru değiştirmez. |
| **TCMB · 25 Kas 2026** (mavi) | Kur TCMB'den çekildi; tarih, kurun alındığı **bültenin günü**dür (iş günü değil). |
| **Bugün** (yeşil) | Kur bu iş günü için girilmiş. |
| **Bugün girilmedi** (sarı) | Son kur önceki bir günün; 3 günü geçmediği için ödemede hâlâ kullanılır. |
| **Güncel değil** (kırmızı) | Son kur 3 günden eski; bu dövizle ödeme alınmaz, faturaya döviz karşılığı yazılmaz. |

### TCMB'den otomatik kur

**Nerede:** Kasa → Döviz kurları (`/kasa/kurlar`) → **TCMB kurları** kartı. **Yetki:** kartı görmek kasa görüntüleme; ayarı değiştirmek ve "TCMB'den şimdi çek" **kur yönetimi** (müdür, muhasebe). Kur yönetimi izni olup kasayı göremeyen kullanıcı kartta yalnız **TCMB'den şimdi çek** düğmesini görür.

**Ne yapar:** Türkiye Cumhuriyet Merkez Bankası'nın herkese açık günlük kur bültenini (gösterge niteliğindeki kurlar) okur ve seçili dövizlerin kurunu iş günü için kur tablosuna **TCMB** kaynağıyla yazar. Personelin her sabah kur girmesine gerek kalmaz; elle giriş her zaman mümkün kalır.

**Kural — hangi bülten:** iş günü B'nin kuru, **B'den önceki son TCMB bültenidir** ("önceki günün kuru"). 26 Kasım perşembe iş gününde 25 Kasım çarşamba bülteni kullanılır. Hafta sonu ve resmî tatilde TCMB bülten yayımlamaz; o zaman geriye doğru bakılır: pazartesinin kuru cuma bülteninden gelir, cuma tatilse perşembeden. En çok 10 gün geriye bakılır (uzun bayram); o sürede hiç bülten yoksa çekme "bülten bulunamadı" diye başarısız olur. İş günü gün kapanışıyla ilerlediği için (bkz. Gün kapanış) gün kapatılmadıysa kur da bir önceki iş gününün kuru olarak kalır.

**Neden gün içinde değişmez:** TCMB o günün kurlarını öğleden sonra ilan eder; bugünün bülteni beklenseydi sabah alınan dövizle öğleden sonra alınan döviz farklı kurdan işlenirdi. Önceki günün bülteni gün başında bellidir ve gün boyunca değişmez: aynı gün kasadaki bütün döviz ödemeleri, gösterim karşılıkları ve faturadaki döviz karşılığı aynı kurla hesaplanır.

**Ayarlar (kartın formu):**

| Alan | Anlamı |
| --- | --- |
| **TCMB'den otomatik çek** | Açıksa (varsayılan; ayarı hiç kaydedilmemiş otel de çekilir) saatlik iş kurları kendiliğinden yazar. Kapatılırsa yalnız "TCMB'den şimdi çek" ile çekilir. |
| **Kur türü** | Bültendeki dört kurdan hangisi: **Döviz alış** (varsayılan), **Döviz satış**, **Efektif alış**, **Efektif satış**. Döviz kurları banka hesabındaki döviz, efektif kurlar nakit (banknot) içindir. Muhasebecinizle birlikte seçin; değiştirince o günün TCMB kaynaklı kurları sonraki çekmede yeni türe göre güncellenir (elle girilenlere dokunulmaz). |
| **Çekilecek dövizler** | Çipler: USD, EUR, GBP, CHF, RUB, JPY, SAR, AZN, CNY, DKK, SEK, NOK (varsayılan USD, EUR, GBP). En az 1, en çok 20; aynı döviz iki kez seçilemez. Otelin kendi para birimi seçilse de kayıtta çıkarılır. Bu liste web widget'ındaki döviz seçicinin de listesidir. |
| Alt satır | "Varsayılan ayar (henüz kaydedilmedi)." ya da "Son değişiklik 26 Kas 2026 · mudur@otel.com" |

**Saatlik iş:** otomatik çekme açık her otel için **saatte bir** çalışır (sunucu açılışından birkaç saniye sonra ilk tur). Yeni iş gününün kuru gün kapanışından sonraki ilk turda gelir; aynı kur yeniden yazılmaz, yani saatte bir çalışması kayıtları çoğaltmaz. TCMB'ye ulaşılamazsa sonraki saatte kendiliğinden yeniden dener. Birden çok otel aynı bülteni ister; bülten tur başına bir kez indirilir. Ayrıntı: Arka planda ne oluyor → Zamanlanmış işler → **TCMB kur işi**.

**TCMB'den şimdi çek:** kartın sağ üstündeki düğme. Saati beklemeden aynı çekmeyi hemen yapar (otomatik çekme kapalı olsa da çalışır): gün kapanışından hemen sonra, kur türünü ya da döviz listesini değiştirdikten sonra ya da başarısız bir çekmeden sonra kullanın. Sonuç bildirim olarak görünür: başarılıysa yeşil "TCMB 25.11.2026 bülteni, döviz alış: USD, EUR, GBP Yazılan: USD, EUR, GBP", başarısızsa kırmızı. Denetim izinde çekmeyi yapan "TCMB (mudur@otel.com)" olarak, saatlik işin yazdığı "TCMB" olarak görünür.

**Son çekme durumu:** kartın üstünde "Son çekme: 26 Kas 2026 09:00" + **Başarılı** (yeşil) ya da **Başarısız** (kırmızı) rozeti ve altında son mesaj, ör. "TCMB 25.11.2026 bülteni, döviz alış: USD, EUR · atlanan: XAU (bültende yok)" ya da "TCMB'den alınamadı: TCMB cevap vermedi (HTTP 503)". Hiç çekilmediyse "Henüz TCMB'den kur çekilmedi." Mesaj hem saatlik işin hem düğmenin son sonucudur. Çekme sonucu ayarın sürüm damgasını değiştirmez: form açıkken arka planda çekme olsa da kaydederken "bu arada değişti" demez.

**Elle girişin önceliği:**

- **Elle girilen kur ezilmez.** Bir dövizin o iş günü için elle girilmiş kuru varsa TCMB çekmesi onu atlar ve mesajda "atlanan: EUR (elle girilmiş)" yazar. Bu, çekmeden **sonra** elle girilen kur için de geçerlidir: TCMB'nin yazdığı kuru "Bugünün kurları" kartından değiştirip kaydederseniz satır **Elle** olur ve o gün bir daha TCMB'den güncellenmez.
- **Aynı değeri kaydetmek onaylamaktır.** TCMB'den gelen kuru hiç değiştirmeden aynı değerle kaydederseniz kur aynı kalır ama kaynağı **Elle** olur: "bu kuru ben onayladım" demektir; kur türü sonradan değişse de o gün TCMB ona dokunmaz.
- O gün için TCMB'ye geri dönmek yoktur; elle kayıt yalnız o iş gününün kaydıdır. Ertesi iş günü kur yine TCMB'den gelir.
- Elle girilen kur da ödemede ve faturada TCMB kuru gibi kullanılır; faturadaki döviz notunda kaynağı "otel kuru" yazar.

**JPY gibi 100 birimlik kurlar:** TCMB bazı dövizleri 100 birim için verir (bültende `Unit` 100; ör. Japon yeni). FlexHotel kuru birime böler ve **1 birim** için yazar: 25.11.2026 bülteninde 100 JPY = 31,6512 TL (döviz alış) yazar; kayıtta 1 JPY = 0,316512 TL olur. Kur tablosundaki her kur 1 birim içindir; elle girerken de 1 birimin kurunu yazın.

**Bültende olmayan döviz:** ekrandaki çiplerin hepsi TCMB bülteninde vardır. Listeye başka yoldan (ör. ekran dışından, doğrudan sunucuya kaydedilmiş bir ayar) bültende olmayan bir kod girmişse (ör. XAU altın) o döviz atlanır ("atlanan: XAU (bültende yok)"); diğerleri yazılır. O dövizin kurunu elle girin.

**Örnekler (25.11.2026 gerçek TCMB bülteni; USD: döviz alış 50,5531, döviz satış 50,6441, efektif alış 50,5177, efektif satış 50,7201; EUR döviz alış 55,2971, döviz satış 55,3967):**

| Ne yapıldı | Ne olur | Ekranda |
| --- | --- | --- |
| Ayar kaydedilir: otomatik çek açık, kur türü **Döviz satış**, dövizler USD, EUR, TRY, XAU (XAU ve TRY ekrandaki çiplerde yok; ayar doğrudan sunucuya gönderilmiş) | Otelin para birimi TRY çıkarılır | Dövizler: USD, EUR, XAU |
| 26 Kasım iş günü, "TCMB'den şimdi çek" | 25.11 bülteni okunur; USD **50,6441**, EUR 55,3967 (döviz satış) yazılır; XAU atlanır | Yeşil: "TCMB 25.11.2026 bülteni, döviz satış: USD, EUR · atlanan: XAU (bültende yok)". Güncel kurlar: USD 50,6441 **TCMB · 25 Kas 2026**, **Bugün** |
| Önceki iş günü tatil (bülten yok) | Tatil atlanır, ondan önceki son bülten kullanılır | Rozetteki bülten günü iki gün öncesini gösterir |
| Pazartesi 30 Kasım iş günü | 29 ve 28 Kasım hafta sonu atlanır, 27 Kasım cuma bülteni | **TCMB · 27 Kas 2026** |
| Kur türü **Döviz alış**'a çevrilip "şimdi çek" | O günün TCMB kaynaklı USD'si 50,5531 olarak güncellenir | USD 50,5531 **TCMB** |
| Müdür EUR'yu elle **51,0000** girer; sonra saatlik iş çalışır | EUR atlanır, USD aynı kur olduğu için yeniden yazılmaz | Mesaj: "… değişiklik yok · atlanan: EUR (elle girilmiş)". EUR 51,0000 **Elle**, USD **TCMB** |
| TCMB'ye ulaşılamadı (bağlantı zaman aşımı) | Hiçbir kur değişmez; son çekme başarısız yazılır, sonraki saatte yeniden denenir | **Başarısız** rozeti, "TCMB'den alınamadı: bağlantı zaman aşımı". Mevcut kurlar 3 günü geçmedikçe ödeme alınmaya devam eder |
| Ön büro kullanıcısı "şimdi çek" ister | Kur yönetimi izni yok | Düğme görünmez; adresle denenirse "yetkiniz yok" (403) |
| JPY seçili, döviz alış | Bültende 100 JPY = 31,6512 | Kayıt 1 JPY = 0,316512 |

**Dikkat:**

- TCMB kuru **gösterge** niteliğindedir; bankanızın ya da döviz bürosunun kuru farklıdır. Kasaya nakit döviz alırken farklı bir kur kullanmak istiyorsanız o günün kurunu elle girin; elle giriş TCMB'ninkini geçer.
- Otomatik çekme kapalıyken TCMB kuru kendiliğinden gelmez; ya açın ya her gün "şimdi çek" deyin ya da elle girin. Hiçbiri yapılmazsa 3 gün sonra dövizli ödeme alınamaz.
- Geçmiş ödemeler ve kesilmiş faturalar kendi kurunu saklar; kur tablosundaki değişiklik onları etkilemez.


### Vardiya devri

Vardiya devir sayımı Gün kapanış sihirbazının **Kasa sayımı** ve **Fark** adımlarıdır (aşağıda); devir notu ve PDF devir raporu oradan çıkar. Gün içinde vardiya değişiminde "Yalnızca benim aldıklarım" süzgeciyle kendi çekmecenizi sayabilirsiniz.

## Sanal POS (online kartla ödeme)

**Ne işe yarar:** Misafirden, otele gelmeden ya da konaklama sırasında, **kartla online ödeme** almayı sağlar. Resepsiyon rezervasyondan bir **ödeme linki** üretir ve misafire e-posta / SMS ile gönderir (ya da kopyalayıp iletir). Misafir linki açar, **Kartla öde** der ve ödeme kuruluşunun (iyzico) sayfasında kartını girer. Ödeme onaylanınca tutar folyoya **Sanal POS** ödemesi olarak kendiliğinden düşer. Aynı altyapı misafir portalında **Kartla öde** düğmesini ve web rezervasyon widget'ında **ön ödemeyi** de çalıştırır. Karta iade de buradan yapılır ve her zaman dört gözle onaylanır.

### Bağlantı durumu: ne gerçek, ne denenmedi

Bunu baştan ve açıkça bilin:

- **iyzico bağlantısı gerçektir.** iyzico'nun **Checkout Form** hizmetine (barındırılan ödeme sayfası) iyzico'nun resmî dokümanına ve resmî `iyzipay-node` kütüphanesine göre yazıldı. İstek imzası ve cevap imzası algoritmaları iyzico'nun **resmî test vektörleriyle** sınandı.
- **Ama iyzico sandbox'ında henüz uçtan uca denenmedi.** Bunun için otelin (ya da firmanın) iyzico **sandbox anahtarları** gerekir. Sandbox üyeliği ücretsizdir: `sandbox-merchant.iyzipay.com` adresinden açılır. Aşağıdaki "iyzico sandbox ile deneme" adımları bu ilk denemeyi anlatır.
- **Canlı para için** otelin iyzico ile **üye iş yeri sözleşmesi** yapması ve iyzico'nun verdiği **canlı anahtarlar** gerekir. Sözleşme olmadan canlı ortam çalışmaz.
- **Bugün uçtan uca çalışan: Test ortamı.** Sağlayıcı olarak **Test ortamı (dışarı çıkmaz)** seçilirse misafir FlexHotel'in kendi **taklit ödeme sayfasına** gider ("Test ortamı — gerçek ödeme alınmaz, kart bilgisi istenmez"). Dışarı hiçbir şey gitmez, kart istenmez, para çekilmez. Link, folyo, iade, onay, zil, portal ve widget akışlarının hepsi bu ortamda otomatik testlerle sınanmıştır. Ekibi eğitmek için bunu kullanın.
- **Kart bilgisi otele hiç gelmez.** Misafir kartını iyzico'nun sayfasında girer; **3D Secure** doğrulaması (bankanın SMS şifresi) da iyzico'da yapılır. FlexHotel'e yalnız sonuç, kartın markası ve **son 4 hanesi** gelir.
- **Sunucu sonucu iyzico'ya kendisi sorar; tarayıcının söylediğine güvenmez.** Misafirin tarayıcısı ödeme sayfasından geri döndüğünde yanında yalnız bir "token" (işlem anahtarı) getirir. Sunucu bu token ile sonucu iyzico'dan **kendisi** ister. Sonra cevap imzasını, tutarı, para birimini ve sepet kimliğini (link) kendi kaydıyla karşılaştırır. Biri tutmazsa ödeme folyoya yazılmaz. Test ortamında da yalnız sunucunun o deneme için açtığı **güncel oturum** kabul edilir; tarayıcının uydurduğu bir işlem anahtarı "başarısız" sayılır ve hiçbir şey yazmaz.

### Nerede

| Ekran | Adres | Ne var |
| --- | --- | --- |
| **Sanal POS** (menü) | `/sanal-pos` | Sayfa başlığı "Sanal POS", üstte durum şeridi (kapalı / "Test ortamı — gerçek para çekilmez" / iyzico sandbox / iyzico canlı). Açılınca İşlemler sekmesine gider |
| **İşlemler** | `/sanal-pos/linkler` | Özet kutuları (bekleyen link sayısı, ödenen link sayısı ve tutarı, iade toplamı), süzgeçler (durum, tarih, arama: onay kodu, soyad ya da kartın son 4 hanesi), link tablosu (oluşturma, rezervasyon kodu, misafir, tutar, durum, kart •••• son 4, kaynak: personel / misafir portalı / rezervasyon widget'ı, iade) |
| Link ayrıntısı | `/sanal-pos/linkler/:linkId` | Linkin kartı (tutar, durum, misafirin ödeme adresi ve **Kopyala**, son geçerlilik, deneme sayısı, kart, sağlayıcının ödeme numarası, folyodaki ödemeye bağlantı), **Gönder**, **İptal et**, **Karta iade**, iade tablosu, iz tablosu |
| **Ayarlar** | `/sanal-pos/ayarlar` | Açık / kapalı, sağlayıcı, ortam, anahtarlar, sunucunun dış adresi, link süresi, taksit, portal ve widget ödemesi, test davranışı, **Bağlantıyı dene** |
| Rezervasyon ayrıntısı | `/rezervasyonlar/<kimlik>` | **Sanal POS** kartı: bu konaklamanın linkleri (durum, tutar, kopyala, gönder) ve **Ödeme linki oluştur** (Sanal POS kapalıysa kart görünmez) |
| Misafirin ödeme sayfası | `/misafir/o/:code` | Misafir uygulamasında, misafir portalı adresinin altında açılır (ör. `https://hotel.flexai.tr/misafir/o/q8Zr…`). Oturum istemez; kimlik, linkin tahmin edilemez 32 karakterlik kodudur |

**Yetki:**

| İzin | Ne açar | Varsayılan rol |
| --- | --- | --- |
| `payment_gateway.view` | İşlemleri, link ayrıntısını, ayarları **görmek**; rezervasyondaki Sanal POS kartı; "Online ödeme alındı" zili | Müdür, ön büro, muhasebe |
| `payment_gateway.send` | **Ödeme linki oluştur**, **Gönder**, **İptal et**; "doğrulanamadı", "ikinci ödeme", "iade başarısız" zilleri bu izne gider | Müdür, ön büro |
| `payment_gateway.setup` | **Ayarları** kaydetmek, **Bağlantıyı dene** | Müdür |
| `payment.refund` (mevcut iade izni) | **Karta iade** istemek (her zaman onaya gider) | Müdür, ön büro, muhasebe |

Muhasebe linkleri ve ödemeleri görür ama link oluşturamaz. Ön büro ayarları görür ama kaydedemez. Kat hizmetleri ve F&B Sanal POS ekranlarını hiç görmez ("Bu işlem için yetkiniz yok"). İadeyi **onaylamak** onay verme yetkisi ister ve isteyenden farklı biri olmalıdır. Yönetici her zaman her şeyi yapar.

### İlk kurulum (Ayarlar)

Ayar hiç kaydedilmemişse Sanal POS **kapalıdır**: link açılmaz, portalda ve widget'ta ödeme görünmez. Kurulumu `payment_gateway.setup` izni olan kişi (müdür) yapar. Önce **Misafir portalı** ayarında portal adresinin girili olduğundan emin olun (aşağıda 6. madde).

1. **Sanal POS → Ayarlar** (`/sanal-pos/ayarlar`) sekmesini açın.
2. **Sanal POS açık** kutusunu işaretleyin.
3. **Sağlayıcı:** **Test ortamı (dışarı çıkmaz)** ya da **iyzico**. İlk kurulumda ve eğitimde Test ortamı ile başlayın.
4. **Ortam** (iyzico için): **Deneme (sandbox)** ya da **Canlı**. Sandbox'ta gerçek para çekilmez, iyzico'nun test kartları kullanılır. Canlı seçilince ekran uyarır: artık gerçek kartlardan gerçek para çekilir.
5. **API anahtarı** ve **gizli anahtar** (iyzico için): iyzico üye iş yeri panelinden alınır. Bu iki alan yalnız **yazılır**, hiçbir ekranda ve hiçbir yanıtta geri gösterilmez. Kayıtlıysa yanında "kayıtlı" rozeti çıkar.
   - İkisi **birlikte** girilir; yalnız biri yazılırsa "API anahtarı ve gizli anahtar birlikte girilmeli".
   - Alanları boş bırakıp kaydederseniz kayıtlı anahtarlar kalır. **Anahtarları sil** ile silinir.
   - iyzico açıkken anahtar yoksa kayıt reddedilir: "iyzico için API anahtarı ve gizli anahtar girin".
   - **Canlı** ortamda `sandbox-` ile başlayan anahtar reddedilir: "Canlı ortamda sandbox anahtarı kullanılamaz".
   - Anahtarlar sunucuda şifreli saklanır. Sunucuda şifreleme anahtarı (`SETTINGS_SECRET_KEY`) tanımlı değilse ekranda uyarı çıkar ve anahtar kaydedilemez; teknik kişiye haber verin.
6. **Sunucunun dış adresi** (ör. `https://hotel.flexai.tr/api`): FlexHotel sunucusunun internetten erişilen API adresi. **Neden gerekli:** misafir iyzico'nun sayfasında ödemeyi bitirince tarayıcısı ödeme sonucunu bu adrese getirir (`…/public/pay/<kod>/callback`). Test ortamının taklit ödeme sayfası da bu adresten açılır. Sanal POS açıkken zorunludur: "Sunucunun dış adresini yazın (ör. https://otel.example.com/api); ödeme sonucu buraya döner". Adres `https://` ile başlamalıdır (yalnız geliştirici bilgisayarında `http://localhost` kabul edilir); sondaki `/` kendiliğinden atılır.
7. **Misafir portalı adresi şart:** misafirin ödeme sayfası misafir uygulamasında, **portal adresinin altında** açılır (`<portal adresi>/misafir/o/<kod>`). Portal ayarında adres yoksa Sanal POS ekranında uyarı çıkar ve link oluşturulamaz: "Misafir portalı adresi tanımlı değil: Misafir portalı ayarlarından girin (ödeme sayfası orada açılır)".
8. **Link süresi (saat):** yeni linkin kaç saat geçerli olacağı. Varsayılan **72 saat**, en az 1, en çok 720 saat (30 gün). Link oluştururken tek bir link için değiştirilebilir.
9. **En çok taksit:** 1 (tek çekim, varsayılan) ile 12 arası. 1'den büyükse iyzico'nun sayfasında misafire iyzico'nun taksit seçeneklerinden (**1, 2, 3, 6, 9, 12**) bu sayıya kadar olanlar gösterilir. Örnek: en çok 6 → 1, 2, 3, 6 taksit. Vade farkı misafire yansıtılırsa misafirin ödediği tutar artar; folyoya yine **link tutarı** yazılır (aşağıya bakın).
10. **Portalda kartla ödeme:** açıksa (varsayılan açık) misafir portalının ana sayfasında **Kartla öde** düğmesi görünür.
11. **Widget ön ödemesi:** **Ön ödeme yok** (varsayılan), **İlk gece** ya da **Konaklamanın tamamı**. Web sitesindeki rezervasyon widget'ından rezervasyon yapan misafir, seçilen tutar için ödeme sayfasına yönlendirilir.
12. **Test davranışı** (yalnız Test ortamında): **Onaylar** (varsayılan; taklit ödeme "ödendi" döner, kart "TEST •••• 0008") ya da **Reddeder (kart reddedildi)**. Kart reddi akışını ekibe göstermek için kullanılır.
13. **Kaydet**, sonra **Bağlantıyı dene**. Deneme **ödeme açmaz**:
    - Test ortamı: "Test ortamı hazır (dışarı bir şey gönderilmez)".
    - iyzico: anahtarlarla iyzico'ya yan etkisiz bir sorgu gider. Başarılıysa "iyzico'ya bağlanıldı (sandbox); anahtarlar kabul edildi" (canlıda "canlı"). Anahtar yanlışsa iyzico'nun mesajı ve kodu yazar.

Ayar değişiklikleri denetim izine yazılır (anahtarın kendisi değil, yalnız "anahtar değişti" bilgisi). Her link, **oluşturulduğu andaki** sağlayıcı ve ortama bağlıdır. Sağlayıcı ya da ortam ayarda sonradan değişirse (ör. Test ortamından iyzico'ya, sandbox'tan canlıya geçildi) eski açık linkler **ödenemez**: misafir "Bu ödeme bağlantısıyla şu an ödeme alınamıyor; otelle görüşün" görür. Geçişten sonra açık linkleri iptal edip yenilerini gönderin.

### iyzico sandbox ile deneme (ilk uçtan uca deneme)

Bu adımlar henüz yapılmadı; iyzico bağlantısının gerçek dünyada çalıştığını kanıtlayacak ilk denemedir. Gerçek para çekilmez.

1. `sandbox-merchant.iyzipay.com` adresinden ücretsiz sandbox üyeliği açın. Sandbox panelinden **API anahtarı** ve **gizli anahtarı** alın (sandbox anahtarları `sandbox-` ile başlar).
2. **Sanal POS → Ayarlar:** Sanal POS açık, sağlayıcı **iyzico**, ortam **Deneme (sandbox)**, iki anahtar, sunucunun dış adresi. Misafir portalı adresinin girili olduğunu kontrol edin. **Kaydet** → **Bağlantıyı dene** → "iyzico'ya bağlanıldı (sandbox); anahtarlar kabul edildi" görmelisiniz.
3. Deneme rezervasyonu açın (misafir kartına kendi e-postanızı ya da telefonunuzu yazın). Rezervasyon ayrıntısındaki **Sanal POS** kartından küçük bir tutarla **Ödeme linki oluştur** → **Misafire gönder** ya da **Kopyala**.
4. Linki telefonunuzda açın. Sayfada "deneme" uyarı şeridi görünür (sandbox'ta gerçek para çekilmez). **Kartla öde** → iyzico'nun sayfası açılır.
5. iyzico sandbox test kartıyla ödeyin: örneğin **5528790000000008**, son kullanma **ileri bir tarih**, CVC **herhangi üç hane**. 3D Secure ekranı gelince şifre **123456**.
6. Sonuç: ödeme sayfanıza "ödendi" mesajıyla dönersiniz. FlexHotel'de link **Ödendi**, kart **•••• 0008**; folyoda Sanal POS ödemesi; zilde "Online ödeme alındı". iyzico sandbox panelinde aynı işlemi görün ve tutarı karşılaştırın.
7. Aynı linkten **Karta iade** (küçük bir kısmı) isteyin, başka bir yetkiliye onaylatın. Link ayrıntısında iade **İade edildi**, folyoda eksi Sanal POS satırı, iyzico panelinde iade görünmelidir.
8. Hata akışını da deneyin: iyzico dokümanındaki **hata test kartlarından** biriyle ödeyin (link "Ödeme bekliyor"da kalmalı, sayfada iyzico'nun hata mesajı görünmeli), bir denemede de iyzico sayfasını ödemeden kapatın (en geç 10–15 dakika sonra link yeniden ödenebilir olmalı).
9. Beklenmeyen bir şey olursa link ayrıntısındaki **iz tablosunu** (kod ve mesajlarla) teknik ekibe iletin.

### Ödeme linki oluşturma ve gönderme

**Nerede:** rezervasyon ayrıntısı (`/rezervasyonlar/<kimlik>`) → **Sanal POS** kartı → **Ödeme linki oluştur** (`payment_gateway.send`).

1. Pencere açılırken bir istek kimliği üretilir; çift tıklama ikinci link açmaz.
2. **Tutar** önerilen tutarla dolu gelir. **Önerilen tutar kuralı:**
   - Konaklamanın **folyosu yoksa** (çoğunlukla gelmeden önce): **konaklama tutarı**, amaç **Ön ödeme**. Örnek: 2 gece × 1.000 TL → **2.000,00 TL**.
   - **Folyosu varsa:** **açık bakiye**, amaç **Bakiye**. Bakiye sıfır ya da eksiyse öneri boş gelir; tutarı siz yazarsınız.
   - Tutarı değiştirebilirsiniz (ör. 2.000 TL'lik konaklamada 1.000 TL ön ödeme). Tutar sıfırdan büyük olmalı, kuruş en çok iki hane ("1250.00" ya da "1250,00").
3. **Amaç:** Ön ödeme · Bakiye · Diğer.
4. **Açıklama** (en çok 200 karakter): boş bırakılırsa "<onay kodu> ön ödeme" ya da "<onay kodu> konaklama ödemesi" yazılır. Misafir bu metni ödeme sayfasında ve iyzico'nun sayfasında görür.
5. **Süre:** varsayılan ayardaki link süresi (72 saat).
6. **Oluştur.** Link "Ödeme bekliyor" açılır; para birimi konaklamanın para birimidir. Hemen **Misafire gönder** ya da **Kopyala** seçilebilir.

**Kimlere açılır:** opsiyonlu, kesin, içerideki, çıkmış ve gelmedi işaretli konaklamalar. **İptal edilmiş** rezervasyona link açılmaz: "İptal edilmiş rezervasyona ödeme linki açılmaz". Link açılamazsa sebep yazar: Sanal POS kapalı, sunucunun dış adresi yok, iyzico anahtarı girilmemiş ya da misafir portalı adresi yok.

**Gönder:** link misafire **Ödeme linki** (`PAYMENT_LINK`) bildirim şablonuyla, açık bildirim kanallarından (misafir kartında e-posta / telefon varsa) gider. Şablonlar Bildirimler → Şablonlar'da Türkçe ve İngilizce, e-posta ve SMS için hazır gelir ve değiştirilebilir. Değişkenler:

| Değişken | Anlamı | Örnek |
| --- | --- | --- |
| `{odemeLinki}` | Misafirin ödeme bağlantısı | `https://hotel.flexai.tr/misafir/o/q8Zr2LwX5aTn0bK3vYcP7dJ1sMhE4uGf` |
| `{odemeTutari}` | Ödenecek tutar, para birimiyle | `1.000,00 TL` |
| `{odemeSonTarihi}` | Linkin son geçerlilik günü | `19.09.2026` |

Konaklama değişkenleri (`{misafirAdi}`, `{onayKodu}`, `{otelAdi}`, `{otelTelefonu}` …) de kullanılabilir. Hazır e-posta metni misafire kart bilgisinin ödeme kuruluşunun sayfasında girildiğini, otele iletilmediğini söyler.

- Yalnız **Ödeme bekliyor** durumundaki link gönderilir. Aynı link birden çok kez gönderilebilir; hangi kanallardan gittiği linkte birikir.
- **Gönderilemezse** (misafir kartında e-posta / telefon yok ya da açık kanal yok) uyarı çıkar: "Link gönderilemedi: … Bağlantıyı kopyalayıp elle iletebilirsiniz." Linkin izine de "Gönderilemedi" satırı yazılır. O zaman **Kopyala** ile adresi alıp WhatsApp'tan, mesajlardan ya da telefonda okuyarak iletin. Link geçerliliğini korur.

**İptal et:** yalnız **Ödeme bekliyor** linki iptal edilir (ör. tutar yanlış girildi, yeni link açılacak). Misafir tam o anda ödüyorsa ("Ödeme sürüyor") iptal edilemez: "Misafir şu an ödüyor; sonuç gelince yeniden deneyin". Ödenmiş, süresi dolmuş ya da iptal edilmiş link iptal edilmez.

### Misafirin gördüğü

**Ödeme sayfası** (`/misafir/o/:code`, dört dilde):

- Otelin adı ve telefonu, tutar ve açıklama, misafirin kısaltılmış adı (ör. **"Anna S."**), onay kodu, giriş ve çıkış tarihi. Kart, adres, telefon gibi başka bilgi gösterilmez.
- Test ortamında ya da iyzico sandbox'ında üstte **deneme uyarı şeridi** (gerçek para çekilmez).
- Link ödenebilir durumdaysa **Kartla öde** düğmesi. Basınca misafir sağlayıcının sayfasına yönlenir: iyzico'nun güvenli ödeme sayfası ya da Test ortamında taklit sayfa ("Test kartıyla öde" / "Vazgeç").
- Önceki deneme başarısızsa misafire uygun bir sebep (ör. "Kart reddedildi; başka bir kartla deneyin.", "Ödeme yarıda kaldı; yeniden deneyebilirsiniz."; diğer hatalarda "Ödeme tamamlanamadı; yeniden deneyin ya da otelle görüşün."). Sağlayıcının iç hata metni misafire gösterilmez.
- Ödenmişse "Ödendi" ve kartın son 4 hanesi (ör. **•••• 0008**). Süresi dolmuş, iptal edilmiş linkte açıklama ve otelin telefonu.

**Dönüşte sonuç mesajları:** misafir ödeme sayfasından geri döndüğünde sayfa sonuca göre bir mesaj gösterir ve durumu yeniden okur:

| Sonuç | Ne zaman | Misafir ne yapar |
| --- | --- | --- |
| Ödendi | Sağlayıcı onayladı, sunucu doğruladı, folyoya yazıldı | Bir şey yapmaz |
| Başarısız | Kart reddedildi, banka onaylamadı | Aynı linkten yeniden dener (başka kartla) |
| Yarıda kaldı | Ödeme sayfasından ödemeden çıktı | Aynı linkten yeniden dener |
| Bekliyor | Sonuç henüz netleşmedi (sağlayıcıya ulaşılamadı, ödeme incelemede ya da doğrulanamadı) | "Ödemeniz doğrulanıyor, birkaç dakika sonra sayfayı yenileyin" |
| Hata | Dönüşte işlem anahtarı yoktu | Linki yeniden açar; sorun sürerse oteli arar |

Linki açıp tekrar **Kartla öde** demek güvenlidir: önceki deneme hâlâ sürüyorsa sistem önce onu sağlayıcıya sorar; sonuç belirsizse yeni deneme açmaz (çift çekim olmasın) ve "Ödemeniz doğrulanıyor; birkaç dakika sonra sayfayı yenileyin" der. Link zaten ödendiyse "Bu ödeme zaten yapıldı" der; süresi dolduysa "Bu ödeme bağlantısının süresi doldu; otelden yenisini isteyin"; iptal edildiyse "Bu ödeme bağlantısı artık geçerli değil; otelden yenisini isteyin"; Sanal POS kapatıldıysa ya da linkin sağlayıcısı / ortamı ayarda değiştiyse "Bu ödeme bağlantısıyla şu an ödeme alınamıyor; otelle görüşün". Kötüye kullanıma karşı aynı linkten dakikada en çok 10 ödeme başlatılabilir.

### Ödeme folyoya nasıl düşer

Sunucu sonucu doğruladığında, tek işlemde:

1. Link **Ödendi** olur: ödenen tutar, ödeme zamanı, sağlayıcının ödeme numarası, kart markası ve son 4 hanesi, taksit sayısı yazılır.
2. Konaklamanın folyosuna **Sanal POS** (`VIRTUAL_POS`) yöntemiyle **link tutarı** kadar ödeme işlenir (taksitte misafire yansıyan vade farkı folyoya girmez; linkte "ödenen" olarak misafirin ödediği tutar görünür). Referans sağlayıcının ödeme numarasıdır, not "Sanal POS: <kart> •••• 0008" (Test ortamında "Sanal POS (test ortamı): TEST •••• 0008"). Ödemeyi alan "payment-gateway" olarak görünür.
   - Link oluşturulurken bir folyo seçildiyse ve hâlâ açıksa o folyoya, değilse konaklamanın **ana penceresine** düşer.
   - **Giriş öncesi folyo yoksa açılır** (ön ödemede olduğu gibi). Kaynak, konaklamanın durumuna göre "Ön ödeme" ya da resepsiyondur.
3. **Büyük ödeme onayı:**
   - **iyzico (sandbox ve canlı):** onaya **gitmez**. Para ödeme kuruluşunda tahsil edilmiş ve sunucu sonucu kendisi doğrulamış olduğundan ödeme **İşlendi** yazılır, bakiyeden hemen düşer. Örnek: eşik 500 TL olsa da iyzico'dan gelen 1.000 TL'lik ödeme onaysız işlenir.
   - **Test ortamı:** para gerçek olmadığı için ödeme, elle alınan ödeme gibi **büyük ödeme eşiğine** tabidir. Eşiğe eşit ya da büyükse **Onay bekliyor** yazılır ve bakiyeden onaylanınca düşer. Örnek: eşik 150 TL, 200 TL'lik test ödemesi "Onay bekliyor". Böylece kimse Test ortamını seçip dört göz kuralını atlatamaz.
4. `payment.received` olayı yayınlanır. **Muhasebe aktörü** ödemeyi **banka** tarafına yazar (Sanal POS yöntemi kasaya değil bankaya gider; ön muhasebe ödeme yöntemi eşlemesinde Sanal POS'un bağlı olduğu banka hesabı). Kasa ekranında yöntemi "Sanal POS" olarak görünür.
5. `payment_gateway.view` sahiplerinin ziline **"Online ödeme alındı: 1000.00 TRY"** düşer.

Aynı sonuç iki kez gelse (misafir dönüş sayfasını yeniledi, kurtarma işi aynı anda sordu) folyoya **tek ödeme** yazılır.

### Ödeme alındı ama folyoya yazılamadı

Nadiren para alınır ama folyoya yazılamaz; örneğin misafir öderken rezervasyon iptal edildi ve ödeme düşecek açık folyo açılamıyor. Bu durumda:

- Link yine **Ödendi** olur (kart ve tutar yazılır) ama folyodaki ödeme bağlantısı boştur; izde "Ödeme alındı (…) ama folyoya yazılamadı: …" satırı.
- Link **bir daha ödemeye açılmaz**: misafir yeniden **Kartla öde** derse "Bu ödeme zaten yapıldı". Böylece aynı para iki kez çekilmez.
- `payment_gateway.send` sahiplerine **kritik** zil: **"Online ödeme folyoya yazılamadı: 400.00 TRY"** ("Para alındı; konaklamanın folyosunu açın, sistem yazımı yeniden dener").
- **Folyoya yazılamayan ödeme** işi 5 dakikada bir yazımı yeniden dener (sağlayıcıya yeniden sormaz; sonuç zaten doğrulanmıştı). Engel kalkınca (ör. rezervasyon geri alındı, folyo açılabilir oldu) ödeme folyoya kendiliğinden düşer ve linkteki hata temizlenir.

**Ne yapılır:** sebebi giderin (rezervasyonu geri alın ya da folyoyu açın) ve bekleyin. Folyoya **elle** Sanal POS ödemesi girmeyin; iş yazınca ikinci kez düşer. Misafir konaklamayacaksa önce iş folyoya yazsın, sonra **Karta iade** ile parayı geri verin.

### Durumlar

| Link durumu | Anlamı | Ne yapılabilir |
| --- | --- | --- |
| **Ödeme bekliyor** | Açık; misafir ödeyebilir. Başarısız ya da yarıda kalan denemeden sonra link yine bu durumdadır (deneme sayısı ve son hata görünür) | Gönder, Kopyala, İptal et |
| **Ödeme sürüyor** | Misafir ödeme sayfasına geçti, sonuç bekleniyor | Bekleyin; sonuç gelmezse 10 dakika sonra kurtarma işi sağlayıcıya sorar. İptal edilemez |
| **Ödendi** | Para alındı, folyoya yazıldı (ya da "folyoya yazılamadı" ise iş yeniden yazıyor) | Karta iade |
| **Başarısız** | Kayıtlı durum; bugünkü akışta başarısız deneme linki kapatmaz, link "Ödeme bekliyor"da kalır | — |
| **Süresi doldu** | Ödenmeden son geçerlilik geçti | Yeni link açın |
| **İptal edildi** | Personel iptal etti | Yeni link açın |

| İade durumu | Anlamı |
| --- | --- |
| **Onay bekliyor** | İade isteği onay kuyruğunda; tutarı iade sınırından düşülür |
| **İade ediliyor** | Onaylandı, sağlayıcıya iade isteği gidiyor |
| **İade edildi** | Para karta döndü, folyoya eksi ödeme yazıldı |
| **İade başarısız** | Sağlayıcı iadeyi reddetti; para hareketi yok |
| **Reddedildi** | Onay verilmedi ya da onayın süresi doldu |

**İz tablosu** (link ayrıntısı) linkin her adımını kimin yaptığıyla birlikte yazar: oluşturuldu ("1000.00 TRY · 72 saat geçerli"), gönderildi / gönderilemedi, ödeme başladı ("2. deneme"), ödendi, başarısız (kod ve mesajla), süresi doldu, iptal edildi, iade istendi / iade edildi / iade başarısız / iade reddedildi.

### Kart reddi, yarıda bırakma, kurtarma, süre dolumu

- **Kart reddi:** sağlayıcı ödemeyi onaylamazsa link **Ödeme bekliyor**'a döner, son hata kaydedilir (Test ortamında kod `T-DECLINED`, "Kart reddedildi (test ortamı)"). Misafir sayfada sebebi görür ve aynı linkten **yeniden dener**; her deneme sayılır. Folyoya hiçbir şey yazılmaz.
- **Yarıda bırakma:** misafir ödeme sayfasını açıp ödemeden kapatırsa sağlayıcıdan sonuç gelmez; link **Ödeme sürüyor**'da kalır. Misafir linki yeniden açıp **Kartla öde** derse sistem önce eski denemeyi sağlayıcıya sorar; "yarıda kaldı" ise yeni denemeyi başlatır, sonuç belirsizse "Ödemeniz doğrulanıyor; birkaç dakika sonra sayfayı yenileyin" der. Misafir hiç dönmezse:
- **Kurtarma işi (Sanal POS takılan ödeme):** 5 dakikada bir çalışır. **10 dakikadan uzun** "Ödeme sürüyor"da kalan her linki sağlayıcıya sorarak sonuçlandırır: ödendiyse folyoya yazar, yarıda kaldıysa ya da başarısızsa linki **Ödeme bekliyor**'a döndürür (Test ortamında kod `T-ABANDONED`). iyzico'da güncel oturum ödenmemişse, misafirin **eski bir sekmeden** ödemiş olabileceği **önceki oturumları** da (en çok 3) sorar. Ödeme oturumu hiç açılamamışsa (başlatırken sunucu düştü) link 2 dakika sonra yeniden ödenebilir olur (`NO_SESSION`). Sağlayıcıya ulaşılamazsa bir sonraki turda yeniden dener. "Doğrulanamadı" işaretli linkleri sormaz (aşağıya bakın). Böylece misafirin tarayıcısı dönüşte kapansa bile alınan para kaybolmaz.
- **Süre dolumu (Sanal POS süre dolumu):** 15 dakikada bir çalışan iş, son geçerliliği geçmiş **Ödeme bekliyor** linkleri **Süresi doldu** yapar. Misafir işten önce açarsa link o anda süresi doldu olur ve "otelden yenisini isteyin" der. Süresi dolan link iptal edilemez ve yeniden açılmaz; yeni link oluşturun.

### Aynı linke ikinci ödeme

Bir link tek kez ödenir. Ama misafir aynı linki iki sekmede açıp ikisinden de öderse sağlayıcıda iki ayrı ödeme oluşabilir. Sistem ikinci ödemeyi de folyoya yazar (para alınmıştır, kayıt dışı kalmasın), linkin izine "Aynı linke ikinci ödeme … folyoya yazıldı; misafire iade edin" satırını ekler ve `payment_gateway.send` sahiplerine **uyarı** zili gönderir: **"Aynı linke ikinci ödeme"**. Folyoda bakiye eksiye (fazla ödemeye) düşer. Misafirle konuşup fazla tutarı link ayrıntısından **Karta iade** ile (ya da iyzico panelinden) iade edin.

### Doğrulanamayan ödeme

Sağlayıcı "ödendi" dediği hâlde sunucunun denetimlerinden biri tutmazsa (cevap imzası, tutar, para birimi ya da sepet kimliği), ödeme **folyoya yazılmaz**. Link "Ödeme sürüyor"da kalır ve "doğrulanamadı" diye işaretlenir; izine "Doğrulanamadı: …" ve sebep yazılır, `payment_gateway.send` sahiplerine **kritik** zil gider (bir kez): **"Online ödeme doğrulanamadı"** ("… Sağlayıcı panelinden ödemeyi kontrol edin; folyoya yazılmadı."). Misafir "Bekliyor" mesajını görür. Kurtarma işi bu linki yeniden sormaz.

**Ne yapılır:** iyzico panelinde o ödemeye bakın ve teknik ekibe haber verin; iz tablosundaki sebep satırını iletin. Bu durum normal kullanımda oluşmamalıdır; oluştuysa yapılandırma hatası ya da şüpheli bir işlem vardır. Sebep netleşmeden folyoya elle ödeme girmeyin.

### Karta iade

**Nerede:** link ayrıntısı (`/sanal-pos/linkler/:linkId`) → **Karta iade** (yalnız **Ödendi** linkte; `payment.refund`).

1. **Tutar** ve **gerekçe** (en az 3 karakter) yazın. Ekran iade edilebilecek en çok tutarı gösterir.
2. **Sınır:** ödenen − daha önce iade edilen − **onay bekleyen** iadeler. Fazlası reddedilir: "En çok 1000.00 TRY iade edilebilir (ödenen, iade edilen ve onay bekleyenler düşülmüş)". Kısmi iade yapılabilir; bir linkte birden çok iade olabilir.
3. İstek **her zaman onaya gider** (onay türü **Sanal POS iadesi (karta)**, `GATEWAY_REFUND`). Onay kaydında link, ödenen tutar, kart (•••• son 4), daha önce iade edilen ve isteyen görünür. **Dört göz:** isteyen kendi isteğini onaylayamaz.
4. **Onaylanınca** sistem sağlayıcıdan iadeyi ister. Başarılıysa:
   - İade **İade edildi** olur, sağlayıcının iade numarası yazılır (Test ortamında `TEST-RF-…`).
   - Folyoya **eksi Sanal POS ödemesi** (tür iade) işlenir. Asıl ödemenin folyosu kapandıysa konaklamanın açık folyosuna, yoksa açılan folyoya düşer.
   - Linkin "iade edilen" tutarı artar.
5. **Reddedilirse** ya da onayın süresi dolarsa (varsayılan 1 gün) iade **Reddedildi** olur; para hareketi yok.

**Ters giderse:**

| Durum | Ne olur | Ne yapılır |
| --- | --- | --- |
| Sağlayıcı iadeyi reddetti (ör. işlem kimliği yok, iyzico hata verdi) | İade **İade başarısız**, sebep yazılır; **para hareketi yok**, folyo değişmez. Uyarı zili: "Karta iade başarısız: 300.00 TRY" ("Para hareketi yok; gerekirse yeniden isteyin") | Sebebi giderip yeni iade isteği açın |
| İade sırasında **ağ hatası / zaman aşımı** | İade **İade başarısız**, ama mesaj "**Sonuç belirsiz** (…). İade sağlayıcıda yapılmış olabilir; yeniden istemeden önce panelden kontrol edin." Folyoya yazılmaz | **Önce iyzico panelinde** iadenin yapılıp yapılmadığına bakın. Yapılmadıysa yeni iade isteyin; yapıldıysa yeniden istemeyin, folyoya eksi Sanal POS ödemesini elle girin |
| İade 15 dakikadır **İade ediliyor**'da kaldı (sunucu iade sırasında yeniden başladı) | **Takılan iade** işi (15 dakikada bir) **kritik** zil çalar, bir kez: "Karta iade sonuçlanmadı" ("Sağlayıcı panelinden iadenin yapılıp yapılmadığını kontrol edin; yeniden istemeyin.") | iyzico panelinden kontrol edin, teknik ekibe haber verin |
| Para karta döndü ama folyoya yazılamadı | İade **İade edildi** kalır, "Folyoya yazılamadı: …" notuyla; linkin iade tutarı artar. **Kritik** zil: "İade folyoya yazılamadı" | Folyoya eksi ödemeyi (Sanal POS, aynı tutar) **elle** girin; iadeyi ikinci kez istemeyin, para zaten karta döndü |

### Portal ve widget

- **Misafir portalı:** Sanal POS açık, **Portalda kartla ödeme** açık, sunucunun dış adresi girili ve konaklama opsiyonlu / kesin / içerideyse portal ana sayfasında **Kartla öde** düğmesi görünür. Basınca konaklamanın **açık bakiyesi** için (folyo yoksa konaklama tutarı, önceki ödemeler düşülmüş) link açılır ve misafir ödeme sayfasına gider. Aynı tutarda, en az 10 dakika daha geçerli açık bir portal linki varsa **o kullanılır**; misafir düğmeye iki kez bassa iki link açılmaz. Ödenecek bakiye yoksa "Ödenecek bakiye yok". Linkin kaynağı **Misafir portalı**, amacı Bakiye.
- **Rezervasyon widget'ı:** **Widget ön ödemesi** İlk gece ya da Konaklamanın tamamı ise, widget'tan rezervasyon yapan misafirin cevabında ödeme bağlantısı gelir ve widget misafiri **Ön ödemeye geç** ile ödeme sayfasına yönlendirir. İlk gece: ilk gecenin fiyatı; tamamı: gecelerin toplamı. Linkin kaynağı **Rezervasyon widget'ı**, amacı Ön ödeme. Rezervasyon yine **bekleyen** açılır ve resepsiyon onaylar; ödeme rezervasyonu kendiliğinden kesinleştirmez. Link açılamazsa (ör. portal adresi yok) rezervasyon yine geçerlidir, ön ödeme personelle alınır.

### Zil türleri (Sanal POS)

Hepsi **Sanal POS** zil türündedir (`PAYMENT_GATEWAY`); tıklayınca link ayrıntısı açılır.

| Zil | Önem | Kime | Ne zaman |
| --- | --- | --- | --- |
| Online ödeme alındı: <tutar> | Bilgi | `payment_gateway.view` | Link ödendi, folyoya yazıldı |
| Online ödeme doğrulanamadı | Kritik | `payment_gateway.send` | Sağlayıcı "ödendi" dedi ama denetim tutmadı; folyoya yazılmadı |
| Online ödeme folyoya yazılamadı: <tutar> | Kritik | `payment_gateway.send` | Para alındı ama folyoya yazılamadı; iş yeniden deniyor |
| Aynı linke ikinci ödeme | Uyarı | `payment_gateway.send` | Ödenmiş linke ikinci ödeme geldi; iade edilmeli |
| Karta iade başarısız: <tutar> | Uyarı | `payment_gateway.send` | Sağlayıcı iadeyi reddetti ya da sonuç belirsiz (ağ hatası) |
| Karta iade sonuçlanmadı | Kritik | `payment_gateway.send` | İade 15 dakikadır "İade ediliyor"da |
| İade folyoya yazılamadı | Kritik | `payment_gateway.send` | Para karta döndü, folyo elle düzeltilmeli |

Karta iade isteği ayrıca karar yetkisi olanların ziline **"Onay bekliyor"** olarak düşer.

### Örnekler (Test ortamı, otel parası TL, büyük ödeme eşiği önce 0 = onay yok)

Anna Schmidt, Standart oda, 2 gece × 1.000 TL, kesin rezervasyon, henüz folyo yok. Portal adresi `https://otel.example.com`, sunucunun dış adresi `https://otel.example.com/api`.

| # | Durum | Sonuç |
| --- | --- | --- |
| 1 | Müdür sağlayıcıyı **iyzico** seçip anahtarsız kaydetti | Reddedilir: "iyzico için API anahtarı ve gizli anahtar girin" |
| 2 | Anahtarlar `sandbox-abc` / `sandbox-gizli` girilip kaydedildi | Kaydedilir, "kayıtlı" rozeti; gizli anahtar hiçbir yanıtta dönmez (sonra Test ortamına geri alındı) |
| 3 | Resepsiyon Anna'nın rezervasyonunda **Ödeme linki oluştur**'u açtı | Önerilen tutar **2.000,00 TL**, amaç **Ön ödeme** (folyo yok → konaklama tutarı) |
| 4 | Tutarı 1.000 yapıp oluşturdu, **Misafire gönder** | Link `https://otel.example.com/misafir/o/<32 karakter>`; e-posta gitti, metinde **"1.000,00 TL"** ve link; linkte "gönderildi: EMAIL" |
| 5 | Anna linki açtı | Sayfada **"Anna S."**, deneme şeridi, **Kartla öde** |
| 6 | Test sayfasında **Test kartıyla öde** | Link **Ödendi**, kart **TEST •••• 0008**, 1 deneme. Folyo açıldı, 1.000 TL **Sanal POS** ödemesi **İşlendi**, alan "payment-gateway". Zil "Online ödeme alındı: 1000.00 TRY" |
| 7 | Anna dönüş sayfasını yeniledi, sonra yine **Kartla öde**'ye bastı | Folyoda yine **tek** Sanal POS ödemesi; düğme "Bu ödeme zaten yapıldı" |
| 8 | 200 TL'lik yeni linke, sunucunun açmadığı uydurma bir test işlem anahtarıyla "ödendi" gönderildi | Sonuç "Başarısız"; link **Ödeme bekliyor**, folyoya hiçbir şey yazılmadı |
| 9 | Müdür büyük ödeme eşiğini **150 TL** yaptı; Anna aynı 200 TL'lik linki Test ortamında ödedi | Link Ödendi; folyodaki 200 TL ödeme **Onay bekliyor** (Test ortamında para gerçek değil, eşik uygulanır). iyzico'dan gelseydi onaysız işlenirdi |
| 10 | 400 TL'lik linkte Anna öderken rezervasyon iptal edildi | Sonuç "Ödendi"; link **Ödendi** ama folyo ödemesi boş, kod `NOT_POSTED`; kritik zil "Online ödeme folyoya yazılamadı: 400.00 TRY". Yeniden **Kartla öde** → reddedilir (yeniden ödenmez). Rezervasyon geri alınınca 5 dakikalık iş 400 TL'yi folyoya yazdı, hata temizlendi |
| 11 | Test davranışı **Reddeder**; 750 TL'lik yeni link ödendi | Sonuç "Başarısız"; link **Ödeme bekliyor**, kod `T-DECLINED`, sayfada "Kart reddedildi; başka bir kartla deneyin.". Davranış **Onaylar**'a alınınca 2. deneme **Ödendi**, deneme sayısı **2** |
| 12 | 100 TL'lik linkte Anna test sayfasını ödemeden kapattı | Link **Ödeme sürüyor**. 10 dakika sonra kurtarma işi sağlayıcıya sordu → **Ödeme bekliyor**, kod `T-ABANDONED`; link yeniden ödenebilir |
| 13 | Aynı 100 TL'lik linkin süresi geçti, Anna **Kartla öde** dedi | "Bu ödeme bağlantısının süresi doldu; otelden yenisini isteyin"; link **Süresi doldu** |
| 14 | 50 TL'lik başka link ödenmeden süresi geçti | 15 dakikalık iş **Süresi doldu** yaptı; personelin **İptal et**'i reddedilir |
| 15 | 1.000 TL ödenmiş linkte resepsiyon **1.200 TL** iade istedi | Reddedilir: "En çok 1000.00 TRY iade edilebilir (…)" |
| 16 | Resepsiyon **300 TL** iade istedi, gerekçe "Erken ayrılış" | İade **Onay bekliyor**, onay kuyruğunda "Sanal POS iadesi (karta)" |
| 17 | 300 TL onayda beklerken **800 TL** daha istendi | Reddedilir: en çok **700.00** (onay bekleyen 300 düşülür) |
| 18 | Resepsiyonist kendi iade isteğini onaylamaya çalıştı; sonra genel müdür onayladı | Resepsiyonist onaylayamaz (dört göz). Genel müdür onaylayınca iade **İade edildi**, ref `TEST-RF-…`; folyoya **−300 TL** Sanal POS (iade) işlendi; linkte iade edilen 300 |
| 19 | Anna portalda **Kartla öde**'ye iki kez bastı | **2.000,00 TL**'lik tek link (kaynak Misafir portalı); ikinci basış aynı linke gider |
| 20 | Widget ön ödemesi **İlk gece**; Anna'nın rezervasyonu için widget linki | **1.000,00 TL**'lik link, adresi `/misafir/o/…` |
| 21 | Kat görevlisi Sanal POS işlemlerini açtı; muhasebeci link oluşturmaya, resepsiyonist ayarı kaydetmeye çalıştı | Üçü de "Bu işlem için yetkiniz yok". Muhasebeci işlemleri görür; resepsiyonun ekranında bekleyen 2 link sayılır |

### Dikkat edilecekler

- **Kart bilgisi yok (PCI).** FlexHotel kart numarası, son kullanma tarihi ya da CVC görmez, saklamaz, iletmez; yalnız kart markası ve son 4 hane gelir. Bu yüzden otelin kart verisi güvenliği yükü (PCI DSS kapsamı) iyzico'dadır. Misafirden kart bilgisini telefonda alıp "onun yerine" ödeme sayfasına girmeyin; link misafirin kendisi içindir. Notlara, açıklamaya kart numarası yazmayın.
- **Linki kişiye özel tutun.** Linki bilen herkes ödeme sayfasını açabilir (yalnız kısaltılmış ad, tutar ve tarihler görünür; ödeme yapmak dışında bir şey yapılamaz). Linki yalnız misafirin kendisine gönderin.
- **iyzico'ya giden misafir bilgisi (KVKK):** iyzico ödeme oturumu için alıcı bilgisi ister: ad, soyad, e-posta (yoksa otelin e-postası), telefon, TC kimlik kartıyla kayıtlı TC vatandaşıysa kimlik numarası (değilse iyzico'nun kabul ettiği yer tutucu), otelin adresi. Aydınlatma metninizde ödeme kuruluşuna aktarımı belirtin.
- **Taksit ve vade farkı.** Sunucu, iyzico'nun bildirdiği **satış tutarını** (`price`) link tutarıyla kuruşu kuruşuna karşılaştırır. Taksitte vade farkı misafire yansıtılırsa iyzico bunu misafirin ödediği tutara (`paidPrice`) ekler; denetim bozulmaz, folyoya link tutarı yazılır, fark linkte "ödenen" tutarda görünür. Taksitli ödemeyi sandbox'ta da deneyin.
- **Komisyon.** Folyoya ve bankaya misafirin ödediği brüt tutar yazılır; iyzico komisyonu kestikten sonra hesaba yatırır. Aradaki fark muhasebede banka / komisyon gideri olarak kapatılır (banka mutabakatında dikkat).
- **Bekleyen ödeme varken iptal yok.** "Ödeme sürüyor"daki link iptal edilemez; sonucu bekleyin (en geç kurtarma işinin turu).
- **Kurtarma işine güvenin, folyoya elle yazmayın.** "Ödeme sürüyor"da kalan ya da "folyoya yazılamadı" diyen link için folyoya elle Sanal POS ödemesi girerseniz, iş ödemeyi bulduğunda **ikinci kez** yazılır. Önce 10–15 dakika bekleyin, linkin durumuna bakın.
- **Test ortamında eşik geçerlidir.** Eğitimde büyük tutarla deneme yaparsanız ödeme "Onay bekliyor" düşer; bu bir hata değildir.
- **Ortam değiştirince linkleri yenileyin.** Test ortamından iyzico'ya ya da sandbox'tan canlıya geçince eski açık linkler ödenemez; iptal edip yenilerini gönderin.
- **Süresi dolan link geri gelmez.** Yeni link açın; eski linkin izi kalır.

**Canlıya geçiş kontrol listesi:**

- [ ] iyzico ile **üye iş yeri sözleşmesi** imzalandı, iyzico canlı paneline erişim var.
- [ ] Sandbox'ta yukarıdaki deneme uçtan uca yapıldı: ödeme, kart reddi, yarıda bırakma, kısmi iade; iyzico panelindeki tutarlarla karşılaştırıldı.
- [ ] Sunucuda `SETTINGS_SECRET_KEY` tanımlı (anahtarlar şifreli saklanır).
- [ ] **Sunucunun dış adresi** `https://` ile girildi ve misafirin tarayıcısından erişilebilir (`…/api/public/pay/…` yolları nginx'te backend'e geçiyor).
- [ ] **Misafir portalı adresi** girildi (`…/misafir/o/…` ödeme sayfası açılıyor).
- [ ] Ayarlar'da sağlayıcı **iyzico**, ortam **Canlı**, **canlı** API anahtarı ve gizli anahtar (`sandbox-` anahtar kabul edilmez); **Bağlantıyı dene** başarılı.
- [ ] Ön muhasebe **ödeme yöntemi eşlemesinde** Sanal POS, iyzico'nun parayı yatırdığı banka hesabına bağlı.
- [ ] **Ödeme linki** şablonları (e-posta / SMS, Türkçe / İngilizce) gözden geçirildi; misafir kartlarında e-posta / telefon dolu.
- [ ] Link süresi, en çok taksit (önerilen 1), portal ve widget ödemesi kararları verildi.
- [ ] Ekip Test ortamında eğitildi; iadenin dört gözle onaylandığı ve onaylayacak kişiler belli.
- [ ] İlk gün küçük bir gerçek tutarla ödeme ve iadesi yapılıp folyo, banka ve iyzico paneli karşılaştırıldı.

## Minibar & çamaşırhane

**Nerede:** Kat ve teknik → Minibar & çamaşır (`/ek-hizmetler`). Sekmeler: **Minibar girişi** (`/minibar`), **Minibar kayıtları** (`/minibar-kayitlari`), **Çamaşırhane** (`/camasir`), **Günlük rapor** (`/rapor`), **Fiyat listeleri** (`/fiyatlar`).

**Yetki:** kayıtlar, pano, rapor "ek hizmet görüntüleme" (kat, resepsiyon, müdür, muhasebe); minibar sayımı "minibar işleme" ve çamaşır "çamaşır işleme" (kat, resepsiyon, müdür); fiyat listeleri "ek hizmet yönetimi" (müdür, muhasebe).

### Fiyat listeleri (önce bunu kurun)

- **Minibar ürünleri:** kod (otel içinde tekil), ad, kategori (İçecek, Alkollü içecek, Atıştırmalık, Diğer), fiyat, odadaki standart adet, satışta / pasif, sıra. En fazla 120 ürün satışta.
- **Çamaşır parçaları:** parça × hizmet (Yıkama + ütü / Kuru temizleme / Yalnız ütü), fiyat. En fazla 150 satışta.
- **Ekspres farkı (%)**: varsayılan %50.

Ürün listesi boşsa giriş ekranı "Minibar ürün listesi boş" der.

### Minibar girişi (telefon için tasarlandı)

**Adım adım:**

1. **Oda numarasını** yazın. Ekran odanın şimdiki durumunu getirir: odadaki misafir, **son 24 saatte odadan ayrılanlar** (çıkış ya da oda değişimi), son sayımlar, açık çamaşır.
2. Tüketilen ürünlerin adedini büyük **+ / −** düğmeleriyle girin; alt şeritte anlık toplam.
3. **Kime yazılsın:** Odadaki misafir · Odadan ayrılan misafir (geç kalem) · Kimseye yazma (kayıp — **gerekçe zorunlu**).
4. Aynı odaya son 24 saatte girilmiş sayım varsa **uyarı** görürsünüz (iki görevli aynı odayı iki kez yazmasın).
5. İsteğe bağlı not → **Kaydet**. Fiş numarası (`MB-XXXXXX`) oluşur.

| Tetikleyici | Ne olur | Nerede görünür | Kapalıysa / hatada |
| --- | --- | --- | --- |
| Fiş odadaki misafire kesildi | Folyo aktörü "Minibar tüketimi" kalemini minibar vergisiyle, yönlendirmeye uyarak işler | Folyo dökümü; Minibar kayıtları'nda durum **İşlendi** | Durum "personele düştü" + Folyo görevi; personel kalemi elle işler, görevi kapatır |
| Fiş ayrılan misafire kesildi (geç kalem) | Misafirin **açık** folyosuna yazılır | Çıkmış misafirin folyosu "Açık bakiye" görünümüne düşer | Folyo kapanmışsa aktör yeni folyo **açmaz**: "folyo kapalı" → folyo yetkilisine görev (misafiri arayıp tahsil ya da ikram kararı) |
| Kayıp seçildi | Folyoya gitmez; raporda "kayıp" sütunu | Günlük rapor | — |
| Seçilen misafir bu arada değişti (çıkış yaptı) | Fiş yazılmaz, "konaklama değişti" uyarısı; odayı yeniden açın | Giriş ekranı | — |

**Örnek:** Oda 118, 15 Kasım 10:20 sayım: 2 su (25 TL) + 1 çikolata (60 TL) = 110,00. Misafir 09:40'ta çıkış yapmıştı → ekranda "Son 24 saatte ayrılan: Ayşe K." görünür → "Odadan ayrılan misafir (geç kalem)" seçilir → fiş `MB-004512` → Ayşe K.'nin folyosu çıkışta kapanmıştı (bakiye 0) → aktör kalem yazamaz → Görevler ekranında "Folyo: kapalı folyoya minibar kalemi" görevi; resepsiyon misafiri arar, kartından tahsil eder ya da ikram kararı verir, görevi kapatır. Misafir hâlâ içerideyse 110,00 TL doğrudan 1. pencereye düşer, çıkışta ödenir.

Fiş **silinmez, değişmez**; yanlış fiş folyodaki kalem iptaliyle düzeltilir. Fişin durumu (işlendi / işleniyor / personele düştü / kayıp) Minibar kayıtları'nda görünür.

### Minibar kayıtları

Günün fişleri: saat, oda, kime yazıldı, satırlar, toplam, **folyo durumu**, folyoya bağlantı. Gün seçilebilir; liste yoğun saatte seyrek tazelenir.

### Çamaşırhane

**Ne yapar:** içerideki misafirden alınan çamaşır siparişlerini yaşam döngüsüyle izler: **Alındı → Yıkamada → Hazır → Teslim edildi** (ya da İptal). Durum ileri atlanabilir (Alındı'dan Hazır'a), geri dönülmez.

**Yeni sipariş (adım adım):**

1. Oda numarası → odadaki misafir gelir ("Odada konaklayan misafir yok" uyarısı varsa sipariş alınamaz — sipariş içerideki misafir adınadır).
2. Parça ve adetleri seçin (fiyat listesinden; en fazla 50 satır, adet ≤ 99).
3. **Ekspres** işaretlenirse sipariş anındaki yüzde fark eklenir.
4. **Teslim zamanı**: ileride ve en fazla 7 gün sonra (form önerir).
5. Not (leke, hasar, özel istek) → Kaydet. Sipariş no `LND-XXXXXX`.

**Pano:** görünümler Açık / Geciken (kırmızı) / Teslim edilen / İptal; arama oda no, sipariş no, misafir adı. Satır işlemleri: **Sayım düzelt** (yalnız Alındı / Yıkamada iken; siparişteki parça **eski fiyatını** korur, yeni parça güncel fiyatla), **Sonraki adım**, **Teslim et** (onay ister), **İptal** (hazır gerekçeler).

| Tetikleyici | Ne olur | Nerede görünür | Kapalıysa / hatada |
| --- | --- | --- | --- |
| Sipariş **teslim edildi** | Folyo aktörü parça satırlarını + **ekspres farkını ayrı satır** olarak "Çamaşırhane siparişi" kaynağıyla yazar | Folyo dökümü | Folyo görevi |
| İptal edildi | Hiç işlenmez | Pano "İptal" | — |
| Misafir çıkmış, siparişi teslim edilmemiş | Çıkış penceresi "Teslim edilmemiş N çamaşır siparişi var" uyarır | Check-out | — |
| Çıkıştan sonra teslim | Açık folyoya geç kalem; folyo kapalıysa görev | Folyo / Görevler | — |
| Aynı siparişi iki kişi aynı anda teslim etti | İkincisi "kayıt değişti" alır; ücret **iki kez yazılmaz** | Pano | — |

**Örnek:** Oda 402, 2 gömlek yıkama+ütü (80 TL) + 1 ceket kuru temizleme (250 TL) = 410,00; ekspres %50 → +205,00; toplam 615,00; teslim yarın 12:00. Teslim edilince folyoya üç satır düşer: "Gömlek yıkama+ütü ×2 160,00", "Ceket kuru temizleme ×1 250,00", "Ekspres farkı 205,00" (çamaşır vergisiyle). Misafir siparişi teslimden önce iptal ederse hiçbir şey yazılmaz.

### Günlük rapor

Seçili gün için: **Minibar** — folyoya yazılan (odadaki + geç kalem), kayıp, ürün ve personel kırılımı; **Çamaşırhane** — o gün alınan, teslim edilen (gelir, hizmet kırılımı), şu an açık ve geciken. Tutarlar liste fiyatıdır; vergili toplam folyoda.

## Kayıp eşya

**Nerede:** Kat ve teknik → Kayıp eşya (`/kayip-esya`); eşya sayfası `/kayip-esya/<kimlik>`.

**Yetki:** liste, eşya ve fotoğraf "görüntüleme" (müdür, resepsiyon, kat, F&B); kayıt, düzeltme, fotoğraf "kayıt" (aynı); eşleştirme, iletişim notu, teslim "teslim" (müdür, resepsiyon); kapatma ve saklama süreleri "yönetim" (müdür). Misafirin telefonu / e-postası ve kargo adresi yalnızca teslim yetkisine gösterilir.

### Akış ve durumlar

**Depoda** → (eşleştirme) → **Sahibi bulundu** → **Teslim edildi**; ya da süre dolunca **Kapatıldı** (bağış / imha / polis / hatalı kayıt). Kapanmış kayıt değişmez; iletişim notu her durumda yazılır.

### Liste — alanlar

| Alan | Anlamı |
| --- | --- |
| Sayaçlar | Saklanan / teslim bekleyen / **süresi dolan** |
| Görünümler | Saklananlar · Teslim bekleyen · Süresi dolan · Teslim edilen · Kapatılan |
| Arama / süzgeç | Etiket no, oda no, açıklama, yer, misafir; kategori; "değerli"; tarih |
| Satır | Etiket no `LF-XXXXXX`, kapak fotoğrafı, açıklama, nerede bulundu, bulunma günü, durum |

### Kayıt (adım adım)

1. "Yeni eşya" → **Açıklama**, **Kategori** (Elektronik, Takı / saat, Cüzdan / kimlik / para, Giysi, Çanta / gözlük / aksesuar, Oyuncak, Diğer), **Değerli eşya** kutusu.
2. **Bulunduğu yer:** Odada (oda seçilir) ya da Ortak alanda (yer yazılır).
3. **Bulunma zamanı**, **Bulan** (hesabı olmayan personel de yazılabilir), **Saklandığı yer** (raf / kasa), not.
4. Kaydet → etiket no oluşur; **poşetin üstüne yazın**.
5. Eşya sayfasında **fotoğraf** ekleyin (telefonda kamera açılır; en fazla 4; tarayıcı küçültür, konum bilgisi düşer).

### Sahibini bulma

- Eşya **odada** bulunduysa "Sahibini bul" adayları listeler: o sırada odada kalan ve **son 7 günde** odadan ayrılanlar (çıkış ya da oda değişimi), ayrılış yakınlığına göre; refakatçiler dahil. Eşyadan **sonra** gelen misafir aday değildir.
- **Ortak alanda** bulunduysa misafir araması (ad, telefon, e-posta; en az 2 karakter).
- Eşleştirme sonrası iletişim notları yazılır (kanal: Telefon, WhatsApp, SMS, E-posta, Yüz yüze, Not). Eşleşme gerekçeyle kaldırılabilir; nota da düşer.

### Teslim ve kapatma

- **Elden teslim:** teslim alan adı; **değerli eşyada "Teslim alanın kimliğini gördüm" zorunlu**.
- **Kargo:** firma, takip no, alıcı, gönderim adresi, kargo ücreti kim ödedi (misafir / otel), tutar.
- **Kapatma (yönetim):** Ne yapıldı (Bağışlandı / İmha edildi / Polise teslim / Hatalı kayıt) + gerekçe. Saklama süresi dolmadıysa uyarı çıkar (yine de kapatılabilir).

| Tetikleyici | Ne olur | Nerede görünür |
| --- | --- | --- |
| Saklama süresi doldu (normal 90 gün, değerli 365 — ayarlanır) | Eşya "Süresi dolan" görünümüne düşer | Liste sayacı |
| Kayıt kapandı | Fotoğraflar **30 gün sonra** otomatik silinir | — |
| Misafir çıkış yapıyor | Çıkış penceresi misafire eşleşmiş eşyayı ve odasında bulunup eşleşmemiş eşyayı uyarır | Check-out |
| Aynı eşya iki kişiye teslim edilmeye çalışıldı | İkincisi "kayıt değişti" alır | Eşya sayfası |

**Örnek:** 14 Kasım 11:30 kat görevlisi 204'te saat bulur; "Takı / saat", **değerli** işaretli, etiket `LF-000731`, fotoğraf 2 adet. Resepsiyon "Sahibini bul": 204'ten 14 Kasım 09:50'de çıkan Mehmet A. ilk aday → eşleştir → WhatsApp notu "misafire yazıldı, kargo istiyor". 16 Kasım kargo: firma, takip no, adres, ücret misafir ödemeli → "Teslim edildi". Saklama süresi 365 gün olduğundan kapatma gerekmedi. Sahip bulunamasa 365 gün sonra "Süresi dolan"a düşer, müdür "Polise teslim, tutanak no 12" ile kapatır; fotoğraflar 30 gün sonra silinir.

## Gün kapanış (night audit)

**Nerede:** Ön büro → Gün kapanış. Sekmeler: **Kapanış** (`/gun-kapanis`), **Geçmiş** (`/gun-kapanis/gecmis`). **Yetki:** durum, geçmiş, PDF "gün kapanışı görüntüleme"; başlatma ve kapatma "gün kapatma" (resepsiyon ve müdür).

### İş günü kavramı

İş günü **son kapatılan günün ertesidir**. Hiç kapanış yoksa takvim günü kullanılır. Gün kapatılmadan iş günü ilerlemez: oda ücretleri yazılmaz, "bugün gelecekler" değişmez, kasanın günü değişmez, raporların "bugün"ü değişmez. Takvimden ileri bir gün kapatılamaz ("gün gelmedi"); aynı gün iki kez kapatılamaz.

### Sihirbaz — 6 adım

Adımlar ilerlerken **veri yazılmaz**; yalnızca son adımdaki "Günü kapat" işler. İki görevli aynı anda kapatamaz (başlatan "devam ediyor" işaretler).

| Adım | Ne gösterir | Ne yaparsınız |
| --- | --- | --- |
| 1. Çıkışlar | Çıkış günü gelmiş (bugün ya da önce) ama **çıkışı yapılmamış** konaklamalar: oda, misafir, çıkış günü | Her biri için **Rezervasyonu aç** → çıkışı yapın ya da konaklamayı uzatın; **Listeyi yenile**. Liste boşalmadan ilerlenemez, sunucu da günü kapatmaz (`OVERDUE_DEPARTURES`): bu misafirlerin gecesi envanterde boş sayılır, ücret yazılmaz — gelir kaçar |
| 2. Gelmeyenler | Giriş günü bugün olan, gelmemiş rezervasyonlar (misafir, tip, ilk gece ücreti) | Listeyi kontrol edin; geç gelecek misafir için kapanışı erteleyin ya da sonra "geri al" kullanın |
| 3. Oda ücretleri | İçerideki konaklamalar ve bu gece yazılacak ücretler; iş günü | Kontrol |
| 4. Kasa sayımı | Yöntem bazında **beklenen** (sistemdeki işlenmiş ödemeler); her yöntem için **sayılan** girilir (nakit döviz kendi para biriminde). Tutar Türkçe yazılır (11.496,25 ya da 11496,25); okunamayan tutarda alan uyarır | Çekmeceyi sayın, yazın |
| 5. Fark | Beklenen − sayılan, yöntem bazında | Farkı açıklayın (devir notuna) |
| 6. Günü kapat | "Gelmeyen ücretini uygulama" seçeneği, **Devir notu**, uyarı: geri alınamaz | "Günü kapat" — kapanış **arka plan işi** olarak çalışır: ekranda ilerleme çubuğu (gelmeyenler, oda ücretleri, kapanış), sayfadan ayrılsanız da tamamlanır; geri döndüğünüzde çubuk kaldığı yerden görünür, bitince özet açılır |

Yetkiniz yoksa sihirbazı yalnızca görürsünüz ("Görüntüleme yetkisi" uyarısı).

### Arka planda — "Günü kapat" basıldığında

| Sıra | Ne olur | Nerede görünür | Not |
| --- | --- | --- | --- |
| 1 | Başlatıldığında folyo aktörü tamamlanmış gecelerin ücretini önceden basar | Folyo dökümleri | İdempotent |
| 2 | Gelmeyenler toplu **Gelmedi** yapılır (ücret: ilk gece; "uygulama" seçeneğiyle vazgeçilir) | Rezervasyon durumları; folyo aktörü gelmedi ücreti kalemi | Odalar satışa döner, bekleme listesi taranır |
| 3 | **O gecenin** oda ücretleri bütün içerideki konaklamalara yazılır | Folyolar | Aynı anahtar: ikinci kez yazılmaz |
| 4 | Dolu odaların kat hizmeti **Kirli** yapılır (konaklama temizliği) ve sabah görevleri için kaynak olur | Kat haritası, görev panosu | Kat hizmeti aktörü / zamanlayıcı STAYOVER görevlerini üretir |
| 5 | **Günlük özet** yazılır: doluluk, oda geliri, ADR, RevPAR, tahsilat (satılabilir oda = toplam − arızalı) | Kapanış özeti, Geçmiş, Panel | Gelir raporlarıyla aynı tanımlar |
| 6 | **Vardiya raporu** kaydedilir: yöntem bazında beklenen / sayılan / fark, devir notu | Geçmiş → gün → PDF | — |
| 7 | Gün **Kapalı** olur; iş günü ilerler; "gün kapandı" olayı yayınlanır | Üst barda tarih; her ekranın "bugün"ü | Geri alınamaz |

**Örnek:** 14 Kasım kapanışı. Adım 1: 2 gelmeyen (biri 1.800, diğeri 2.500 TL ilk gece). Adım 2: 37 içeride konaklama, 37 gece ücreti yazılacak. Adım 3: beklenen Nakit TL 11.900 — sayılan 11.880 (fark −20); Nakit EUR 200 — sayılan 200; Kart 38.250 — sayılan 38.250 (slipler). Adım 4 fark: −20 TL nakit. Adım 5: devir notu "20 TL nakit açık, bozuk para; 25.000 TL nakit onay bekliyor, çekmecede ayrı zarfta", "Günü kapat". Sonuç: 2 gelmedi ücreti folyolara düşer, 37 oda ücreti yazılır, dolu odalar kirli olur, 14 Kasım özeti: doluluk %74, oda geliri 92.500, ADR 2.500, RevPAR 1.850, tahsilat 56.350; iş günü 15 Kasım.

**Onay bekleyen ödemeler** (para çekmecede, defterde değil) kapanışta beklenen tutara girmez; sayımda fazlalık olarak görünür. Devir notuna yazın ya da kapanıştan önce onaylattırın.

### Geçmiş

Kapanmış günler: doluluk, gelir, kasa farkı; günün ayrıntısında özet, gelmeyen sayısı ve **devir raporu PDF**.

## Sık sorulanlar

**Oda ücretleri folyoda görünmüyor.**
İş günü ilerlememiştir (gün kapanışı yapılmamış) ya da folyo aktörü kapalıdır. Folyolar listesindeki şeritte eksik gece sayısını görürsünüz; "Oda ücretlerini işle" ile elle çalıştırın. Kalıcı çözüm: gece kapanışını her gün yapın, Aktörler ekranında folyo aktörünün açık olduğunu doğrulayın.

**Çıkışta ödenecek tutar folyodaki bakiyeden fazla.**
Normaldir: çıkış ekranı bakiyeye **çıkışta işlenecekleri** (o gece dahil kalan geceler, geç çıkış ücreti) ekler. Çıkış yapılınca kalemler folyoya düşer ve bakiye eşitlenir.

**Kalemi sildim mi? Hâlâ görünüyor.**
Kalem silinmez; iptal onaylanınca üstü çizili olur ve altında iptal kaydı görünür. "İptal edilenleri göster" anahtarı kapalıysa ikisi de gizlenir.

**Kendi iptal isteğimi neden onaylayamıyorum?**
Dört göz kuralı: isteyen onaylayamaz (kasa açığına karşı). Reddederek geri çekebilirsiniz; başka yetkili onaylar.

**Dövizli ödeme "kur eski" diyerek reddedildi.**
Kasa → Döviz kurları'ndan günün kurunu girin (yetki: müdür / muhasebe). Kur en fazla 3 gün eski olabilir.

**Ödeme aldım, bakiye düşmedi.**
Büyük tutar eşiği aşıldı; satır "Onay bekliyor". Onaylanana kadar bakiyeye ve kasaya girmez. Onaylar → Bekleyen'de başka bir yetkili onaylar.

**Misafir çıktı, sonra minibar fişi geldi; folyo kapalı.**
Aktör yeni folyo açmaz; Görevler ekranına "Folyo" görevi düşer. Misafiri arayıp kartından tahsil (fiyatı folyoya yazmak için folyoyu yetkili yeniden açar, kalemi işler, ödemeyi alır, kapatır) ya da ikram kararı (görevi "gerek kalmadı" ile gerekçeli kapatın).

**Misafir gelmeden faturasını istiyor / çıkıştan önce hepsini istiyor.**
Geceleri peşin işle → ödeme → Ara hesap al → fatura. Aynı gece ikinci kez yazılmaz.

**Restoran misafirin odasına yazamıyor.**
Oda harcamaya kapatılmıştır; folyo sayfasının üstünde sebebi ve kapatanı yazar. **Harcamaya aç** ile açın ya da peşin alın.

**Şirket ödeyecek; misafiri nasıl çıkarırım?**
Şirket penceresini "Acente / cari" yöntemiyle kapatın (belge no) — kasaya para girmez, cari takibe düşer; sonra çıkış. Ya da yetkili "Bakiyeyle çıkış yap" + gerekçe.

**Çamaşır ücreti folyoda yok.**
Çamaşır **teslimde** yazılır; sipariş hâlâ "Hazır" ise yazılmaz. Teslim edince düşer.

**Gün kapanışında kasa farkı çıktı; ne yapmalı?**
Fark adımı farkı gösterir; devir notuna açıklayın ve kapatın. Fark raporda kalır. Onay bekleyen ödemeler beklenen tutara girmez — çekmecedeki fazlalığın sebebi çoğunlukla budur.

**Gün kapanışını yanlışlıkla erken yaptım.**
Geri alınamaz. Gelmedi işaretlenen misafir gelirse rezervasyonundan "İptali / gelmediyi geri al" kullanın (ücret ters kayıtla düşer, yer denetlenir). Oda ücretleri zaten doğru geceye yazılmıştır.

**Fatura taslağı oluşmadı.**
Folyo kapanmamıştır (bakiye ya da bekleyen onay) ya da aktör kapalıdır. Faturalar → Faturalanacaklar listesi kapanan ama taslağı açılmamış folyoları gösterir; oradan kesin.

## Sık yapılan hatalar

- **Oda ücretini elle "Diğer" kalemi olarak yazmak.** Gece ücreti sistemden gelir; elle yazarsanız gün kapanışında **ikinci kez** yazılır. Eksik gece varsa "Oda ücretlerini işle" düğmesini kullanın.
- **Yanlış pencereye harcama yazmak.** Elle harcama **seçili** pencereye gider; şirket penceresi açıkken misafirin kahvesini oraya yazmayın. Yanlış yazdıysanız "Aktar".
- **Birden çok açık folyoda pencere seçmeden ödeme almaya çalışmak.** Sistem reddeder ("folyo gerekli"); doğru pencereyi seçin.
- **Kur yazmaya çalışmak.** Form kur almaz; kur tablosundan gelir. Gün kuru girilmemişse önce Kasa → Döviz kurları.
- **Kart numarasını referansa / nota yazmak.** Reddedilir (PCI). Slip / provizyon numarası yazın.
- **Online ödeme linkiyle gelen parayı ayrıca "Ödeme al" ile girmek.** Sanal POS ödemesi folyoya kendiliğinden düşer; elle girilen ikinci kayıt bakiyeyi yanlış eksiye düşürür. Link "Ödeme sürüyor" ya da "folyoya yazılamadı" diyorsa bekleyin; iş kendisi yazar.
- **İade yerine ödeme iptali (ya da tersi) istemek.** Misafire geri verilen para **Misafire para iadesi**; yanlış girilen satır **Düzelt / iptal**. İadesi yapılmış ödeme iptal edilemez.
- **Grup folyolarını birleştirip sonra ayırmaya çalışmak.** Birleştirme geri alınmaz; grubu baştan **ana hesapla** kurun.
- **Misafirin taksisini "Harcama ekle" ile yazmak.** Kasadaki eksik para açıklanmaz, üstüne otelin satışı gibi faturaya girer. **Misafir adına ödeme** kullanın.
- **Fatura kesilmiş folyoyu yeniden açmaya çalışmak.** Engellidir; önce fatura iptali (onaylı).
- **Minibar fişini "düzeltmek" için yeni fiş kesmek.** Fiş değişmez; yanlış fişin kalemini folyodan iptal ettirin. Aynı odaya 24 saat içinde ikinci sayım uyarısını ciddiye alın.
- **Çamaşırı teslim etmeden "Hazır"da bırakmak.** Ücret teslimde yazılır; misafir çıkarsa çıkış penceresi uyarır, ücret kaçar ya da geç kalem olur.
- **Kayıp eşyayı poşete etiket numarası yazmadan kaldırmak.** Arama etiket numarasıyla tam eşleşir; numara yoksa depoda bulunmaz.
- **Değerli eşyayı kimlik görmeden teslim etmeye çalışmak.** Sistem reddeder; "kimliğini gördüm" zorunludur.
- **Gün kapanışını atlamak ya da sabaha bırakmak.** İş günü ilerlemez; oda ücretleri yazılmaz, gelecekler listesi dünde kalır, kasanın günü karışır. Gece görevlisinin son işi kapanıştır.
- **Kapanışta onay bekleyen ödemeyi "fazlalık" sanıp düzeltmeye çalışmak.** Para çekmecededir ama onaylanmadıkça defterde değildir; devir notuna yazın ya da önce onaylattırın.

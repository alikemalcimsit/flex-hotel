# Yönetim ekranları

Bu bölüm sol menünün **Yönetim** grubundaki ekranları ve onlarla birlikte düşünülmesi gereken üç ekranı (Görevler, Raporlar, Gün kapanış) anlatır. Her ekran aynı düzende verilir: nerede bulunur (menü yolu ve adres), ne yapar, adım adım nasıl kullanılır, arka planda ne olur, dikkat edilecekler. Her alt bölümde somut bir örnek vardır.

Yönetim ekranları çoğunlukla yöneticinin ve müdürün işidir; ama Görevler herkese (kendi modülü kadar), Bildirimler → Gönderim geçmişi ön büroya, Gün kapanış gece vardiyasına da açıktır.

## Görevler (manuel görevler)

**Nerede:** Genel → Görevler, adres `/gorevler`. Yan menüde açık görev sayısı rozet olarak görünür. Zildeki "Personele bırakılan iş" uyarısı doğrudan göreve götürür (`/gorevler?gorev=…` adresiyle).

**Kim görür:** Herkes, **kendi modülünün** görevlerini. Görevin modülü, görevi düşüren aktörün bildirgesinden gelir ve her modül bir izne eşlenir:

| Görev modülü | Kim görür ve kapatır | Hangi aktörden düşer |
| --- | --- | --- |
| Oda atama | Oda işlemleri yetkisi (ön büro, kat hizmetleri, müdür) | Oda aktörü |
| Rezervasyon | Rezervasyon yönetimi | Rezervasyon aktörü |
| Kanal rezervasyonu | Rezervasyon yönetimi | Kanal aktörü |
| Folyo | Folyoya harcama işleme | Folyo aktörü |
| Kat hizmeti | Temizlik görevi başlat / bitir | Kat hizmeti aktörü |
| Misafir mesajları | Mesaj yazma | Niyet ajanı, concierge ajanı, WhatsApp / web chat geçitleri |
| Bildirim merkezi | Bildirim ayarlarını yönet | Bildirim aktörü |
| Onay kuyruğu | Onayla / reddet | Aktörü kayıttan kalkmış onaylanan işler |
| Ön muhasebe | Muhasebe fişi girme | Muhasebe aktörü |
| Stok | Depo ve stok yönetimi | Stok aktörü |
| Rapor talebi | Gelir raporlarını görüntüle | Rapor ajanı |
| Teknik servis | Oda işlemleri | Kat hizmeti "sorun var" bildirimi |
| Donanım | Donanım işlemleri (`devices.operate`: ön büro, müdür) | Donanım kuyruğu: kapı kartı kodlanamadı, oda telefonu açılamadı (bkz. Donanım bölümü) |
| Listede olmayan modül (Bütçe, Anket, Fiyatlandırma…) | Ayarları yönet (yönetici) | Bütçe, geri bildirim, fiyat ajanları |

### Ekran

Üstte üç özet kutusu: **Açık görev** (tamamlanmayı bekleyen), **Kimse üstlenmedi** (üstlenilmeyi bekleyen; kırmızı), **En eski görev** (ne zamandır bekliyor). Süzgeçler: **Görünüm** (Açık — en eski önce / Kapanan — en yeni kapanan önce), **Modül**, ve aktör paneli üzerinden gelindiyse **aktör** süzgeci. Her satır: başlık, modül, aktör, durum (Bekliyor / Üstlenildi / Tamamlandı / Gerek kalmadı), açılış zamanı, üstlenen.

### Adım adım

1. Görevi tıklayın. Pencerede **Açıldı**, **Aktör**, **Olay** (Türkçe adı ve teknik adı), **Üstlenildi**, aktörün işi neden yapamadığı ("room-worker bu işi yapamadı: Aktör kapalı"), bağlı kayıtlara bağlantılar (rezervasyon, konuşma, istek, onay) ve **Olayın gövdesi** (işi yapmak için gereken bilgiler — burada kişisel veri **maskesiz** gelir, çünkü işi yapacak kişi misafirin telefonuna ihtiyaç duyar ve zaten o modülün yetkisine sahiptir).
2. **Üstlen** deyin. Görev size atanır; başkası üstlenemez (iş aciliyse yine tamamlayabilir, izde tamamlayan yazar). Üstlendiğiniz görevi yalnızca siz **bırakabilirsiniz**.
3. İşi ilgili ekranda yapın (ör. rezervasyon detayında odayı seçin).
4. Göreve dönüp **Tamamla** deyin; not isteğe bağlı ("204 numaralı oda atandı").
5. İş gereksiz kaldıysa (rezervasyon iptal oldu) **Gerek kalmadı** deyin; gerekçe **zorunludur**, çünkü iş yapılmadan kapanıyor.

Her işlem satırı kilitler: iki kişi aynı görevi üstlenemez; ikinci "tamamla" diyen "Bu görev zaten kapatılmış" alır. Kapanmış görev yeniden açılmaz (veritabanı kısıtı).

### Arka planda

Görev, aktör işi bırakırken **aynı işlemde** zile uyarıyla birlikte yazılır: görev varsa uyarı da vardır. Görev açıldığında ve her durum değişikliğinde olay yayınlanır; liste canlı kanaldan tazelenir. Görev, işi düşüren aktörü ve olayın zincir kimliğini taşır: aktör paneli "bu aktörün düşürdüğü işler"i, zincir görünümü "bu olayın hikâyesi"ni buradan bulur.

**Örnek:** Yönetici pazartesi oda aktörünü kapattı. 11:20'de web motorundan 3 gecelik rezervasyon geldi. Görevler'e "Rezervasyona oda atanacak" düştü; resepsiyonist Elif'in zili çaldı (oda işlemleri yetkisi var). Elif görevi üstlendi, rezervasyon detayında 312'yi atadı, göreve "312 atandı, misafir yüksek kat istemişti" notuyla tamamladı. Zincir görünümünde: rezervasyon oluşturuldu → oda aktörü (kapalı, iş personele düştü) → görev → Elif'in oda ataması.

### Dikkat

- Görev listesi iş listesi değil, **istisna** listesidir. Normal çalışan sistemde boş olmalıdır. Sürekli dolu kalıyorsa ya bir aktör kapalıdır ya da bir tanım eksiktir (ör. muhasebe yöntem eşlemesi).
- "Gerek kalmadı" demek işi yapmaz; emin değilseniz görevi tamamlamadan önce ilgili kaydı kontrol edin.

## Onaylar

**Nerede:** Yönetim → Onaylar; **Bekleyen** `/onaylar/bekleyen`, **Geçmiş** `/onaylar/gecmis`. Üst barda bekleyen sayacı (süresi yaklaşan varsa kırmızı), yan menüde rozet. Zildeki "Onay bekliyor" uyarısı doğrudan onaya götürür (`/onaylar/bekleyen?onay=…` adresiyle).

**Kim görür:** Onay kuyruğunu görüntüleme izni (yönetici, müdür, muhasebe). **Karar** için onayla / reddet izni (varsayılan yönetici ve müdür).

### Bekleyen sekmesi

Üç özet kutusu: **Bekleyen**, **Süresi yaklaşan** (1 saatten az kalmış), **En uzun bekleyen**. Liste en uzun bekleyen üstte; her satırda tür, özet, isteyen (aktör ya da kişi), tutar ve **akan kalan süre**. Süzgeçler: tür, arama. Satırdan tek tıkla onaylanır / reddedilir; detay ve karar aynı penceredir.

### Detay penceresi

Alanlar: **Tutar**, **İsteyen** ("billing-worker (aktör)" ya da kişinin e-postası), **İstendi**, **Son karar anı** (ya da "Süresiz"), **İlgili kayıt** (folyo, rezervasyon, adisyon… bağlantılı), **Onaylanınca devam edecek** (aktör isteğiyse hangi aktörün hangi olayla süreceği), isteyenin **gerekçesi** ve **verisi** (ekranda gösterilir, yorumlanmaz). Karar verilmişse **Karar** (kim, ne zaman, not).

### Karar vermek

1. Satırı açın, gerekçeyi ve ilgili kaydı inceleyin (bağlantıdan folyoya gidip dönebilirsiniz).
2. **Onayla** — not isteğe bağlı. Dört göz kuralına giren türde kendi isteğinizse düğme kilitlidir; üzerine gelince sebebi yazar: "Kendi isteğinizi onaylayamazsınız; başka bir yetkili onaylamalı (reddederek geri çekebilirsiniz)".
3. **Reddet** — gerekçe **zorunlu**. İş yapılmaz; isteyen aktör için olay kapanır, isteyen kişinin ziline "İstediğim onayın sonucu" düşer.
4. Süresi dolmuş onayda "Süresi dolmuş" uyarısı görünür ve karar verilemez; o anda düşürülür.

### Onay türleri

| Tür | Ne zaman açılır | Süre dolunca |
| --- | --- | --- |
| Para iadesi | Folyoya iade istendi | İade yapılmaz |
| Büyük ödeme | Tahsilat, Genel parametreler → "Büyük ödeme eşiği"ni aştı | Ödeme işlenmez |
| Ödeme iptali | Hatalı ödeme iptali istendi | Ödeme kalır |
| Folyo kalemi iptali | Folyo kaleminin iptali istendi | Kalem kalır |
| Toplu fiyat değişimi | Dinamik fiyat önerisi üretildi | Öneri "süresi doldu" olur, fiyat değişmez |
| Kapasite aşımı | Yer yokken rezervasyon, politika "Onaya gönder" | Rezervasyon açılmaz |
| Acente prim hak edişi | Dönem hak edişi onaya gönderildi | Hak ediş onaysız kalır, yeniden gönderilir |
| Etkinlik ödemesi | Büyük etkinlik ödemesi / iade / iptal | İşlenmez |
| Adisyon düzeltmesi | İkram, indirim, gönderilmiş kalem iptali | Uygulanmaz |
| Restoran ödemesi | Büyük ödeme, hatalı giriş iptali | İşlenmez |
| Spa ödemesi | Büyük ödeme, iade, hatalı giriş iptali | İşlenmez |
| Satın alma siparişi | Eşik üstü tutarlı kazanan teklif | Sipariş açılmaz |
| Ödeme fişi | Ön muhasebe eşiği üstü ödeme fişi | Fiş işlenmez |
| Fatura iptali | Kesilmiş fatura iptali istendi | Fatura kalır |
| Bordro onayı | Bordro hesaplanıp onaya gönderildi | Bordro taslak kalır |
| Kişisel veri dosyası indirme | Bordro, muhasebe aktarımı ya da acente primi dökümü indirilmek istendi (Ayarlar → Güvenlik'te açıksa) | Dosya inmez |

Varsayılan bekleme süresi **1 gün**; isteyen 30 güne kadar verebilir ya da süresiz bırakabilir. Süresi dolan onay için zile "Süresi doldu, yapılmadı: …" uyarısı gider.

### Geçmiş sekmesi

Karara bağlanmış onaylar, yeni karar önce. Süzgeç: karar (Onaylandı / Reddedildi / Süresi doldu), tür, arama. Her satırda kararı veren ve notu.

### Arka planda

Karar satır kilidiyle yazılır (iki yönetici aynı anda karar veremez; ikinci "Bu onay zaten karara bağlanmış" alır). Onaylanan **aktör işi** aynı aktöre, aynı olayla, aynı zincirde devam ettirilir; aktör olarak onaylayan kişi yazılır. Onaylanan **servis işi** (iade, kalem iptali, adisyon düzeltmesi, sipariş…) ilgili modülün kendi dinleyicisiyle uygulanır. Açılış ve karar denetim izine düşer. Özet sayılar 30 saniye önbellekli, sayaç canlı haberle en sık 10 saniyede bir tazelenir.

**Örnek:** Satın alma müdürü Can, 48.000 TL'lik et siparişinde kazanan teklifi seçti; tutar eşiğin üstünde olduğu için "Satın alma siparişi" onayı açıldı. Genel müdür Selin'in zili çaldı. Selin teklif turunu bağlantıdan inceledi, "2. teklif %4 daha ucuz, teslimat süresi uzun; bu kabul" notuyla onayladı. Satın alma modülünün dinleyicisi siparişi açtı, tedarikçiye gidecek sipariş formu hazır oldu; Can'ın ziline sonuç düştü.

## Fiyat önerileri

**Nerede:** Yönetim → Fiyat önerileri, `/fiyat-onerileri`. Onay kuyruğu görüntüleme iznine açılır; düzenleme onayla / reddet izni ister.

**Ne yapar:** Dinamik fiyatın (modül 34) önerilerini onay kuyruğundan ayrı, fiyat bağlamıyla gösterir: dönem, oda tipi, mevcut fiyat, önerilen fiyat, çarpan, gerekçe metni ve **yapılandırılmış girdiler** (gün gün doluluk, satılabilir, satılan, kalan gün, geçen yıl). Kaynak rozeti: **Kural** ya da **AI**. Alt kısımda **fiyat geçmişi grafiği** uygulanmış çarpanları gösterir.

### Adım adım

1. Süzgeçle oda tipi / durumu seçin; bekleyen öneriyi açın.
2. Gerekçeyi ve girdi tablosunu okuyun ("20–22 Aralık doluluk %86, geçen yıl %71; +%10").
3. İsterseniz **Düzenle** ile çarpanı değiştirin (karar vermeden; taban öneriden türetilir, 0,5–3 aralığında).
4. **Onayla** ya da **Reddet**. Karar aslında onay kuyruğundaki "Toplu fiyat değişimi" onayına verilir; Onaylar ekranından da verilebilir.

### Arka planda

Onay verilince fiyatlandırma dinleyicisi geceye özel **çarpan katmanı** yazar (oda tipi × gece × çarpan; geceye tek ayar). Çarpan plan ve sezon fiyatını ölçekler; acente kontratı, paket ve elle fiyat etkilenmez. "Fiyat değişti" olayı yayınlanır; kanal aktörü OTA'lara yeni fiyatı iletir; yeni rezervasyonlar ve web motoru onaylı fiyattan satar. Ret sıfır yazım yapar.

Öneri üretimi 6 saatte bir çalışır (Ayarlar → Dinamik fiyat'ta kural tabanlı yield açıksa); çakışan bekleyen öneri ve "zaten aynı çarpan uygulanmış" dönem atlanır — kuyruk şişmez.

**Örnek:** Yılbaşı haftasında Deluxe doluluğu %88'e çıktı. Kural işi 29 Aralık–2 Ocak için tek birleştirilmiş öneri üretti: çarpan 1,10 (3.200 → 3.520 TL). Gelir yöneticisi girdilere baktı, çarpanı 1,15'e düzenledi ve onayladı. Beş gece için çarpan yazıldı; Booking.com'a 10 saniye içinde yeni fiyat gitti; o akşam web motorundan açılan rezervasyon 3.680 TL'den satıldı.

## Bildirimler

**Nerede:** Yönetim → Bildirimler; **Gönderim geçmişi** `/bildirimler/gecmis` (bildirim görüntüleme — ön büroda da var), **Şablonlar** `/bildirimler/sablonlar` ve **Kanallar** `/bildirimler/kanallar` (bildirim ayarlarını yönetme).

### Kanalların dürüst durumu

| Kanal | Durum | Nasıl çalışır |
| --- | --- | --- |
| **E-posta** | Gerçek | SMTP sunucusu (sunucu adı, port, güvenlik: SSL/TLS 465 / STARTTLS 587 / şifrelemesiz), kullanıcı, parola, gönderen adı ve adresi. Test gönderimi var. |
| **SMS** | Gerçek | Netgsm ya da Pratik SMS: kullanıcı, parola, onaylı başlık. Pratik SMS her mesajın sonuna operatör kodunu (5 karakter) ekler; uzun şablonda bir parça fazla sayılabilir. Türkçe karakter ve parça sayısı şartnameye göre hesaplanır; teslim raporu 2 dakikada bir sorgulanır. Test gönderimi var. **Sessiz saatler** (ör. 22:00–08:00) ayarlanabilir; o arada sıraya giren SMS bitişte gider. |
| **WhatsApp** | Konuşma gerçek, **bildirim yok** | Misafire gelen mesaja cevap WhatsApp'tan gider (Mesajlar ekranı, Ayarlar → Mesaj kanalları). Otelin başlattığı şablonlu bildirim (rezervasyon onayı vb.) için Meta şablon onayı gerekir; **henüz bağlanmadı**. Şablon ekranında WhatsApp sütunu hazır bekler; kanal bağlanınca Kanallar'da açılabilir. |
| **Uygulama içi (zil)** | Gerçek | Personel uyarıları; şablonsuz, kanal ayarı gerekmez. |

Kanal parolaları şifreli saklanır; sunucuda `SETTINGS_SECRET_KEY` yoksa kaydedilemez ve ekran bunu söyler.

### Gönderim geçmişi

Üstte özet kutuları (sırada, gönderildi, teslim edildi, başarısız, iptal) **süzgeç olarak** çalışır. Liste canlıdır; süzgeçler: durum, kanal, olay (kaynak), arama. Detay: alıcı, kanal, **dondurulmuş tam metin** (şablon sonra değişse de giden metin görünür), denemeler ve hata kodları, sağlayıcı kaydı; **Tekrar gönder** (yeni kayıt açar, misafir kartındaki güncel adrese gider) ve **İptal** (yalnızca sıradaki bildirim; sebep zorunlu).

Durumlar: **Sırada** → **Gönderiliyor** → **Gönderildi** (sağlayıcı kabul etti) → **Teslim edildi** (SMS teslim raporu); ya da **Başarısız** / **İptal**. Geçici hatada 30 sn / 2 dk / 10 dk / 30 dk arayla en çok 5 deneme; kalıcı hatada (yanlış parola, onaysız başlık) hemen vazgeçilir ve yöneticinin ziline "Misafire ulaşamayan bildirim" düşer (aynı gün aynı hata tek uyarı).

Kaynaklar: Rezervasyon onayı, Oda bilgisi, Hoş geldiniz, Teşekkür, Online check-in daveti, Çıkış sonrası anket, Ara anket, Spa randevu onayı, Spa randevu hatırlatması, Kanal testi (test gönderimleri tekrar gönderilmez, zil açmaz, özete girmez).

### Şablonlar

Olay × kanal × dil (Türkçe / İngilizce) başına tek metin; e-postada ayrıca konu. Kurulumda 16 önerilen metin yüklenir. Editörde **değişken çipleri** ({misafirAdi}, {odaNo}, {tarih}, {portalLinki}, {anketLinki}…), örnek değerlerle **önizleme**, SMS için **karakter ve parça sayacı**, kaydedilmemiş değişiklik uyarısı. Her olayın altında ne zaman gönderildiğini anlatan ipucu vardır (ör. "Oda bilgisi: giriş günü ya da misafir içerideyken atanınca gönderilir; günler önceden yapılan atamada gönderilmez"). Şablon kapatılabilir (o kanal / dilde gönderilmez). İngilizce metin kapalıysa Türkçeye düşülür.

### Adım adım: SMS kanalını açmak

1. SMS firmanızdan (Netgsm ya da Pratik SMS) kullanıcı adı, parola ve onaylı başlığı alın; hesapta API izni açık olmalı (IP kısıtı varsa sunucunun adresi eklenir).
2. Bildirimler → Kanallar → SMS: **Sağlayıcı**'yı seçin.
3. Bilgileri girin, "açık" yapın, gerekiyorsa sessiz saatleri yazın, **Kaydet**.
4. **Test gönder**: kendi numaranıza. Sonuç ve son hata kartta görünür.
5. Şablonlar sekmesinde "Rezervasyon onayı · SMS · Türkçe" metnini kontrol edin; parça sayacı 1–2 parça olmalı.
6. İlk gerçek rezervasyonda Gönderim geçmişi'nden "Gönderildi → Teslim edildi" akışını izleyin.

### Arka planda

Olay → bildirim aktörü metni **o anki şablondan** hazırlar ve kuyruğa yazar (aynı olay iki kez işlense de tek bildirim) → gönderici 15 saniyede bir (yeni bildirimde anında) kuyruğu üstlenir → sağlayıcı. Oda bilgisi için ek kural: olay geç işlendiyse ve oda yine değiştiyse eski oda gitmez. Dil misafirin uyruğundan: Türk ya da bilinmeyen → Türkçe, diğerleri → İngilizce. Misafir kartındaki "bildirim istemiyor" tercihi kanal bazında uygulanır; satır "gönderilmedi" kalır.

**Örnek:** Alman misafir Herr Müller'in rezervasyonu Booking.com'dan geldi. Kanal aktörü rezervasyonu açtı → bildirim aktörü uyruk DE olduğu için İngilizce "Reservation confirmation" e-postasını kuyruğa yazdı → gönderici SMTP'ye verdi; kart "Gönderildi" oldu. Gece 23:40'ta oda ataması yapıldı ama "Oda bilgisi" SMS'i gönderilmedi: giriş günü değil. Giriş günü sabah oda değişti; yeni oda numarasıyla SMS 10:00'da (sessiz saat bitişinde) gitti.

## Aktivite

**Nerede:** Yönetim → Aktivite; **Canlı akış** `/aktivite/akis`, **Olaylar** `/aktivite/olaylar` (aktivite görüntüleme izni: yönetici, müdür), **Denetim kaydı** `/aktivite/denetim` (denetim görüntüleme izni). Ayrıca zincir görünümü `/aktivite/zincir/:kimlik` ve kayıt geçmişi `/aktivite/kayit/:tür/:kimlik`. Süzgeçler adres çubuğunda; paylaşılabilir.

### Canlı akış

Aktörlerin işlediği her olay bir satırdır: zaman, aktör, olay (Türkçe adı ve teknik adı), mesaj ("Rezervasyona 204 atandı", "Aktör kapalı; iş personele düştü (Çıkış temizliği görevi açılacak)"), seviye (**Bilgi** / **Uyarı** / **Hata**), süre, ayrıntı (deneme sayısı, onay kimliği…). Süzgeçler: aktör, olay, seviye (**Sorunlar** = uyarı + hata), tarih. **Duraklat** okuduğunuz yeri korur, "N yeni" sayacı birikeni gösterir. Satırdan zincire geçilir.

Satır yazılınca sunucu 500 ms'de bir yalnızca kimlikleri yayınlar; panel içeriği aynı süzgeçle HTTP'den çeker. 200 kimliği aşan pakette liste baştan yüklenir.

### Olaylar

Yayınlanan bütün olaylar: zaman, ad, yayınlayan (kişi ya da aktör), zincirdeki derinlik, gövde (**kişisel veri maskeli**). Süzgeçler: olay adı, zincir kimliği, tarih, **"Yalnızca dağıtılmamış olaylar"**. Son süzgeç outbox'ta bekleyenleri gösterir; sağlıklı sistemde boştur; dolu kalıyorsa sunucu loglarına bakılmalıdır.

### Denetim kaydı

Kişilerin değişiklikleri: **Kişi** (e-posta ya da aktör), **Kayıt türü** (Rezervasyon, Oda tipi, Kullanıcı, Onay…), **İşlem** (oluşturma / güncelleme / silme), tarih. Her satırda eski → yeni değer ve değişen alan listesi (yalnızca denetim iznine). "Bu kişinin değişiklikleri" ve "bu kaydın geçmişi" kısa yolları. Eski ve yeni değerler kişisel veri alanlarında maskelidir.

### Zincir görünümü

Bir zincir kimliği seçince: tetikleyen istek / olay → onu işleyen aktörler (süreleriyle) → yazdıkları değişiklikler → yayınladıkları yeni olaylar → onları işleyen aktörler… ağaç olarak. Her kaynaktan en çok 500 adım; bozuk kayıtta döngü koruması. Rezervasyon detayındaki **İşlem zinciri** düğmesi buraya gelir.

**Örnek:** Müdür "misafire iki onay SMS'i gitti" şikâyetini araştırıyor. Rezervasyonun zincirine girer: "rezervasyon oluşturuldu" → bildirim aktörü tek bildirim kuyruğa yazmış. Gönderim geçmişinde ikinci SMS'in kaynağı "Tekrar gönder" — resepsiyonist elle göndermiş. Denetim kaydında kişi ve saat var. Sorun sistemde değil; eğitim notu düşülür.

### Dikkat

- Aktivite ve olay satırları için saklama süresi henüz yok (politika kararı bekliyor); denetim kaydı silinmez.
- Socket kimliği şimdilik istemcinin söylediği e-postadır; bu yüzden socket'ten içerik gönderilmez, yalnızca "yeni satır var" haberi.

## Aktörler paneli

**Nerede:** Yönetim → Aktörler, `/aktorler` (aktör panelini görüntüleme: yönetici, müdür); aç / kapat için aktörleri yönetme izni (varsayılan yalnızca yönetici). Detay `/aktorler/:ad`.

### Liste

Her aktör tek satır: Türkçe adı, tür (**Kural tabanlı** / **LLM ajanı**), paket, bu otelde **açık mı** (kim, ne zaman, hangi gerekçeyle değiştirdi), son 24 saatte iş / uyarı / hata, son iş, açık manuel görev sayısı, arka plan sırası (çalışan / bekleyen; bu sunucununki). Sunucuda **kurulu olmayan** aktör (model anahtarı yokken AI ajanları) yine listelenir, sebebiyle: "Sunucuda OPENAI_API_KEY tanımlı değil; ajan çalışmıyor (kural tabanlı yield çalışır)". Altta **"LLM ajanları — bugün"** kartı: otelin günlük bütçesi ve harcamanın oranı.

### Detay

- **Kapatırsam ne olur?** kartı: işler hangi manuel göreve düşer, bu aktörün yayınladığı olayları bekleyen diğer aktörler kimler (bildirgeden hesaplanır).
- **Dinlediği olaylar** (yanında kim yayınlıyor) ve **Yayınladığı olaylar** (yanında kim dinliyor), Türkçe adlarıyla.
- **Onay gerektiren işler**: aktörün kendi başına yapmadığı, kuyruğa götürdüğü işler.
- **Yeniden deneme politikası**: deneme sayısı, bekleme, "olmazsa … manuel görevi", arka plan sınırları (ya da "olayı yayınlayanla aynı anda").
- **Son işler** (10 satır, zincire bağlantılı).
- LLM ajanında **kullanım kartı**: model, otelin günlük bütçesi (ajanın payı koyu), bugünkü ve dönem maliyeti, çağrı başına ortalama, gün gün çubuk (varsayılan 14 gün), model kırılımı.

### Aç / kapat

1. Anahtara tıklayın. Kapatırken pencere açılır: "**Oda aktörü kapatılsın mı?**", altında **Kapatınca ne olur** uyarısı (hangi işler hangi göreve düşer) ve **Gerekçe (isteğe bağlı)**, en çok 300 karakter.
2. Onaylayın. Ayar kilitli yazılır; iki yönetici aynı anda kapatsa sonuç yine kapalı, ikinci istek iz bırakmaz.
3. Denetim izine ve aktivite akışına (uyarı satırı) düşer; "aktör ayarı değişti" olayı yayınlanır.
4. Aktör **bir sonraki olayda** durur (ayar her olayda veritabanından okunur, önbellek yok).

Açarken de gerekçe isteğe bağlıdır. Kanal aktörü açılınca kanallarda tam eşitleme ister.

### Ne zaman kapatılır

- Otel bir işi bilinçli olarak elle yürütmek istiyor ("odaları resepsiyon seçsin").
- Bir entegrasyon sorunlu ("Channex bakımda; kanal aktörünü kapat, açılınca tam eşitlesin").
- AI'ı geçici durdurmak ("hafta sonu misafirlere personel cevap versin": niyet ve concierge ajanlarını kapat).

**Örnek:** Muhasebe müdürü, yöntem eşlemeleri tanımlanmadan muhasebe aktörünün fiş yazmasını istemiyor. Yönetici aktörü "eşleme tanımlanıncaya kadar" gerekçesiyle kapattı. İki gün boyunca tahsilatlar "Ön muhasebe" görevi olarak biriktirildi, kayıt yazılmadı. Eşlemeler tanımlandı, aktör açıldı; muhasebeci Ön muhasebe → Eşitle ile iki günü tek seferde işledi; aynı kaynak anahtarı sayesinde hiçbir tahsilat iki kez yazılmadı.

### Dikkat

- Arka plan sırası süreç içidir; birden fazla sunucu çalışıyorsa panel isteğin düştüğü sunucununkini gösterir.
- Ajan başına ayrı bütçe yoktur; bütçe otel geneli USD'dir (Ayarlar → AI asistanı).

## Zincir (çok otelli yönetim)

**Nerede:** Yönetim → **Zincir**, `/zincir`. Dört sekme: **Pano** (`/zincir/pano`), **Rapor** (`/zincir/rapor`), **Oteller** (`/zincir/oteller`) ve **Kullanıcılar** (`/zincir/kullanicilar`). Müdür panoyu, raporu ve otel listesini görür; zincir kurmak, otel açmak / eklemek ve kişilere otel erişimi vermek yöneticinindir. Birden çok otele erişimi olan kişide üst barda **otel seçici** çıkar.

**Ne yapar:** Bir otel grubunu tek panelden yönetir: zincirin bütün otellerinin bugünkü durumu ve seçilen dönemin karşılaştırmalı rakamları, oteller arası tek tıkla geçiş, yeni otelin mevcut otelin ayarlarıyla birkaç dakikada açılması ve kişilerin hangi otelde hangi rolle çalıştığının merkezden yönetimi.

### Kavramlar

- **Zincir:** birden çok otel. Bir otel en fazla bir zincirdedir; zincirde en fazla 200 otel olur.
- **Ana otel:** kişinin kaydının bağlı olduğu otel. Giriş her zaman ana otele açılır; oradaki rolü Ayarlar → Kullanıcılar'dan değişir.
- **Otel erişimi:** kişiye ana oteli dışında bir otelde, **o otele özgü bir rolle** verilen erişim. Bodrum'un genel müdürü Ankara'da müdür, İzmir'de resepsiyon olabilir. Erişim kişiyi o otelin personel listesine (atama seçicileri, bordro) eklemez; ama o otele geçtiğinde zil, onaylar ve "bana atanan" o otelde ona göre çalışır.
- **Otel seçici:** üst bardaki otel adı. Basınca erişiminiz olan oteller listelenir (8'den fazlaysa arama kutusu çıkar); seçince o otelin kimliği ve rolüyle yeni oturum açılır, ana sayfaya dönülür. Açık sayfanın verisi diğer otele taşınmaz; canlı bildirimler de yeni otele göre kurulur.

### Pano ve rapor

- **Pano:** her otelin bu geceki doluluğu (satılan / satılabilir), gelecek / gidecek / konaklayan, bu gecenin oda geliri, ADR ve RevPAR. Üstte para birimine göre zincir toplamı. Doluluk, otelin tahmin eşiklerinin altındaysa kırmızı, üstündeyse yeşil. İki dakikada bir kendiliğinden tazelenir; satırdaki **Otele geç** ile o otelin kendi ekranlarına geçersiniz.
- **Rapor:** hazır aralıklar (bu ay, geçen ay, son 30 gün, yılbaşından bugüne…) ya da iki tarih. Oteller yan yana: doluluk, satılan / satılabilir, oda geliri, toplam gelir, ADR, RevPAR; geçen yılın aynı dönemine (haftanın aynı günü) göre değişim. **Excel'e aktar** tabloyu ve toplamları indirir.
- Rakamlar her otelin kendi günlük durum ve gelir raporu ekranlarıyla **aynı tanımdır** (geçmiş günler folyoya işlenen, bugün ve sonrası eldeki rezervasyon; gelir vergiler hariç). Para birimi farklı oteller toplanmaz, her para birimi ayrı toplam olur. Toplam oranlar otellerin ortalaması değil, toplamlardan hesaplanır (büyük otel ağırlığıyla).
- Panoda ve raporda yalnız **erişiminiz olan ve oradaki rolünüz zinciri görmeye izin veren** oteller vardır. Görmediğiniz otel sayısı yazılır, adı ve rakamı gösterilmez. Bir otel hesaplanamazsa (zaman aşımı) satırında belirtilir, toplamlara katılmaz.

### Oteller ve yeni otel sihirbazı

- **Zincir kur:** otel zincirde değilse Zincir sayfası zincir kurma formunu gösterir (yalnız o otelin yöneticisine). Açık otel zincirin ilk oteli olur.
- **Yeni otel** (sihirbaz, üç adım): (1) otel adı, kodu (ör. `ANK-01`; büyük harf, rakam, tire), para birimi, saat dilimi, iletişim; (2) ayarları kopyalanacak otel ve gruplar — **Genel parametreler**, **Oda tipleri**, **Vergiler**, **Sezonlar**, **Rol ve izin matrisi**; (3) özet. Oteli açan kişi yeni otelin yöneticisi olur; son ekrandaki **Yeni otele geç** ile odaları ve kullanıcıları tanımlamaya geçer.
- Para birimi farklıysa **oda tipleri kopyalanamaz** (taban fiyatlar başka birimde) ve genel parametrelerdeki tutarlar (büyük ödeme eşiği, sabit erken giriş / geç çıkış ücreti) gelmez; yüzdeli ücretler gelir.
- **Hiçbir zaman kopyalanmayanlar:** odalar, kullanıcılar, misafir / rezervasyon / para hareketi, fatura ve KBS bilgileri, kanal ve entegratör şifreleri — her otelin kendine ait olmak zorunda.
- **Var olan oteli ekle:** yöneticisi olduğunuz ve bir zincirde olmayan bir oteli bu zincire katar. **Zincirden çıkar** oteli panodan, rapordan ve listeden çıkarır; otelin verisi ve kişilerin erişimleri kalır. Zincirde otel kalmazsa zincir kapanır.

### Kullanıcılar (merkezi yönetim)

- Liste zincirin bütün otellerinin kişileridir (ad ya da e-postayla ara, otelle süz). Her satırda ana otel ve rol, zincirdeki otel erişimleri.
- **Otel erişimleri:** kişinin zincirdeki her otelde durumu (ana otel / erişim ve rolü / yok). Yetkiniz olan otelde rol seçip **Erişim ver** ya da **Değiştir**, **Kaldır** ile geri alın. Değişiklik kişinin açık oturumunda hemen geçerli olur; erişimi kaldırılan kişi bir sonraki işleminde o otelden çıkarılır ve ana oteline döner ("… erişiminiz kaldırıldı; ana otelinize döndünüz" uyarısıyla).
- **Yeni kullanıcı:** ana oteli seçilir (orada kullanıcı yönetme yetkiniz olan oteller), ad, e-posta, rol ve geçici şifre. Diğer otellere erişim sonra verilir.
- Kurallar (hepsi sunucuda da denetlenir): bir otelde erişim vermek için **o otelde** kullanıcı yönetme yetkiniz olmalı; **yönetici** rolünü yalnız o otelin yöneticisi verir ya da kaldırır; **kendi erişiminizi** değiştiremezsiniz (başka bir yöneticiden isteyin); ana oteldeki rol buradan değil kullanıcılar ekranından değişir.

### Dikkat

- Zincir görme izni her otelin **kendi rol matrisindendir**: Ankara'da müdür olmanız Bodrum'un rakamlarını açmaz; Bodrum'da da zinciri görme izni olan bir rolünüz olmalı.
- Bir otelin rakamları zincire katılınca o zincirde zinciri görme yetkisi olanlara görünür: oteli zincire eklemeyi yalnız o otelin yöneticisi yapabilir.
- Sihirbazla açılan otelin ilk yöneticisi erişimle gelir. Bir kişiyi ana otelinde **pasife almak** bütün erişimlerini de kapatır: kişi başka bir otelin tek yöneticisiyse pasife alma reddedilir — önce o otele başka bir yönetici atayın. Ana oteldeki "son yönetici" kuralı da erişimle gelen yöneticileri sayar.
- Her işlem (zincir kurma, otel açma / ekleme / çıkarma, erişim verme / değiştirme / kaldırma) ilgili otelin denetim kaydına yazılır.

## Entegrasyon (açık API ve webhook)

**Nerede:** Yönetim → **Entegrasyon**, `/entegrasyonlar`. İki sekme: **Uygulamalar** (`/entegrasyonlar/uygulamalar`) ve **Webhook teslimatları** (`/entegrasyonlar/teslimatlar`). Sağ üstteki **API dokümanı** düğmesi geliştiriciler için Swagger sayfasını (`/api-docs/`) yeni sekmede açar. Müdür ekranları görür; uygulama açmak, anahtar oluşturmak, abonelik kurmak ve yeniden göndermek yöneticinindir (otelin verisini dışarı açmak yönetim kararıdır).

**Ne yapar:** Otelin dışındaki bir sistem — kurumsal CRM, şirketlerin seyahat aracı, acente yazılımı, kendi web siteniz — otele **API anahtarıyla** bağlanır: müsaitliği ve fiyatı okur, rezervasyonları okur, rezervasyon açar / değiştirir / iptal eder, misafir kartlarını okur. Ayrıca seçtiği olayları (rezervasyon açıldı, giriş yapıldı, ödeme alındı, fatura kesildi…) kendi adresine **webhook** olarak alır; "bir şey değişti mi" diye sürekli sormak zorunda kalmaz.

### Kavramlar

- **Uygulama:** bağlanan dış sistemin kaydı. Her sistem için ayrı uygulama açılır; anahtarı sızan uygulama tek başına kapatılır. Uygulamada iki ayar vardır: **hız sınırı** (bütün anahtarlarının dakikadaki toplam isteği) ve **API'den açılan rezervasyon** (opsiyonlu — resepsiyon kesinleştirir — ya da doğrudan kesin).
- **API anahtarı:** `fhk_…` ile başlayan uzun metin. **Yalnızca oluşturulduğu an bir kez gösterilir**; sistem anahtarın kendisini saklamaz, yalnız tanımak için başındaki öneki gösterir. Kaybolursa iptal edilip yenisi açılır.
- **Kapsam:** anahtarın yapabildiği. *Müsaitlik ve fiyat*, *Rezervasyonları okuma*, *Rezervasyon açma / değiştirme / iptal*, *Misafir kartlarını okuma*. Yazma kapsamı okumayı ve müsaitliği de ister (form kendisi ekler). Kimlik belgesi bilgisi (TC / pasaport numarası, doğum tarihi) **hiçbir kapsamla** dışarı verilmez.
- **Webhook aboneliği:** HTTPS adres + seçilen olaylar. Her teslimat imzalıdır; alıcı imzayı **imza sırrıyla** doğrular. Sır da yalnız bir kez gösterilir.

### Adım adım: bir CRM'i bağlamak

1. **Uygulamalar** → **Yeni uygulama**: ad ("Kurumsal CRM"), teknik iletişim e-postası, hız sınırı (varsayılan dakikada 120), API'den açılan rezervasyonun durumu.
2. Uygulama kartında **Yeni anahtar**: ad ("Üretim sunucusu"), kapsamlar, geçerlilik (süresiz ya da 30–365 gün). **Anahtarı oluştur** deyince anahtar bir kez görünür: **Kopyala** ile alın ve CRM'in yöneticisine güvenli yoldan iletin. Kopyalamadan kapatmaya çalışırsanız ekran bir kez daha uyarır.
3. İsterseniz **Yeni abonelik**: CRM'in verdiği HTTPS adres ve olaylar. İmza sırrı bir kez görünür; CRM'e iletin.
4. **Deneme gönder** ile adrese imzalı bir deneme olayı gider; sonucu **Webhook teslimatları** sekmesinde görürsünüz (alıcının cevap kodu ve süresi).

### Rezervasyon kuralları

API'den açılan rezervasyon paneldekiyle **aynı kuralla** açılır: fiyat otelin fiyat motorundan gelir (dışarıdan fiyat verilemez), müsaitlik kilitli denetlenir, yer yoksa açılmaz (onaya gönderilmez), iptal cezası otelin politikasındandır ve API ile silinemez. Kaynağı **Dış sistem (API)** görünür; işlem kaydında kişi yerine "api:Kurumsal CRM (fhk_…)" yazar. Bir uygulama **yalnızca kendi açtığı** rezervasyonu değiştirip iptal edebilir; personelin ya da başka uygulamanın açtığını okuyabilir ama değiştiremez, personelin iç notunu göremez. Misafirin iletişim bilgisi başka adlı bir kartla aynıysa dış sisteme o kart gösterilmez, yeni kart açılır (gerekirse resepsiyon kartları birleştirir).

### Webhook teslimatları

Liste en yeni önce; süzgeç: uygulama, durum, olay. Satıra basınca giden gövde, denemeler ve alıcının cevabının başı görünür. Durumlar: **Sırada**, **Gönderiliyor**, **Yeniden denenecek**, **Teslim edildi**, **Teslim edilemedi**. Başarısız teslimat 1 dk, 5 dk, 30 dk, 2 sa, 6 sa, 12 sa ve 24 sa sonra yeniden denenir (toplam 8 deneme, ~45 saat); alıcı "sonra gel" derse (`Retry-After`) ona uyulur. Bitmiş bir teslimat **Yeniden gönder** ile aynı olay kimliğiyle tekrar sıraya alınır. Kayıtlar 30 gün saklanır.

### Arka planda

- Bir iş olayı olunca (rezervasyon, giriş, ödeme…) sistem yalnız onu isteyen açık aboneliklere teslimat yazar ve gönderici birkaç yüz milisaniye içinde gönderir; personelin işlemi alıcının cevabını **beklemez**.
- Gövde incedir: kimlikler, durum, tarih ve tutar gider; misafirin adı, telefonu, e-postası gitmez. Ayrıntıyı isteyen API'den çeker (anahtarının kapsamı varsa). Yanlış adrese giden bir olay kişisel veri sızdırmaz.
- Alıcı uzun süre cevap vermezse — art arda en az 20 başarısız deneme **ve** 72 saattir hiç başarı yok — abonelik kendiliğinden **Hatalar yüzünden kapandı** olur ve entegrasyon yetkilisinin ziline uyarı düşer. Alıcı düzelince abonelikten **Yeniden aç** deyin; bekleyen olaylar o zaman gönderilir.
- **Sırrı yenile**: yeni sır bir kez gösterilir; eski sır 24 saat boyunca ikinci imza olarak gönderilmeye devam eder, alıcı bu sürede yeni sırra geçer, teslimat kesilmez.

### Dikkat

- Adres yalnız **https** olabilir; `localhost`, `10.x`, `192.168.x`, bulut meta-veri adresi gibi iç ağ adresleri hem kayıtta hem gönderim anında reddedilir (adı dış görünüp iç ağa çözülen adresler dahil). Yönlendirme takip edilmez.
- Uygulamayı **Kapat** anahtarlarını hemen durdurur (403) ve webhook göndermez; **Sil** geri alınmaz (anahtarlar iptal, abonelikler silinir).
- *Misafir kartlarını okuma* kapsamı kişisel veri açar: dış sistemle KVKK kapsamında veri işleme sözleşmeniz olmalı.
- Anahtarı e-posta gövdesine, mesajlaşma grubuna yazmayın. Sızdığından şüphelenirseniz hemen **İptal et** — en geç bir dakika içinde reddedilir.

## Kişisel veriler (KVKK)

**Nerede:** Yönetim → Kişisel veriler (KVKK), `/kvkk`. **Kim görür:** varsayılan yönetici ve müdür (`privacy.view`, `privacy.manage`).

Misafir "bende ne bilginiz var" ya da "verimi silin" derse kanunen **30 gün** içinde cevap vermeniz gerekir. Süresi dolan bilgiyi de silmeniz beklenir. Bu sayfa ikisini de yürütür.

### Başvurular (`/kvkk`)

Başvuru iki yoldan gelir:

- **Misafir portalından:** misafir, portal ana sayfasının altındaki **Kişisel verilerim** bağlantısından yazar. Başvuru kendiliğinden düşer, zil çalar.
- **E-posta, dilekçe, KEP ya da elden:** **Başvuru ekle** ile siz kaydedersiniz. Misafir resepsiyondaysa kartındaki **KVKK başvurusu ekle** bağlantısı formu onun bilgileriyle açar. Telefonla gelen istek başvuru sayılmaz; yazılı isteyin.

Listede kalan gün yazar. 7 gün kala ve süre geçince yöneticinin ziline uyarı düşer. Başvuruyu açınca sırayla dört adım görürsünüz:

1. **Kim olduğunu bulun:** misafir kartını seçin.
2. **Kimliğini doğrulayın:** başka birinin bilgisini vermemek için. Başvuru karttaki e-postadan geldiyse yeter; değilse karttaki numarayı arayın. Nasıl doğruladığınızı yazın.
3. **İsteğini yapın:** bilgi isteyene **Dökümü aç (PDF)** ile her şeyi tek dosyada verin; silmek isteyen için **Kalıcı olarak sil**; düzeltmek isteyen için kartını açıp düzeltin.
4. **Cevaplayın:** taslak hazırdır. Sistem postayı kendisi göndermez: metni kopyalayıp (ya da **E-posta programında aç** ile) kendi adresinizden yollayın, sonra **Gönderdim, kapat** deyin. Kapanan başvuru değiştirilemez.

**Silince ne olur?** Pencere silmeden önce neyin gideceğini ve neyin kalacağını yazar.

| Misafir | Ne silinir | Ne kalır |
| --- | --- | --- |
| Son 5 yılda konaklamış | Bütün telefon, e-posta ve adresleri, yazışmalar, notlar, tercihler, VIP ve sorunlu işareti, rezervasyon uyarıları, fotoğraflar, anketler, sadakat üyeliği | Adı, kimliği ve konaklama tarihleri (1774 sayılı Kanun, izleyen yılbaşından 5 yıl) |
| Hiç konaklamamış ya da süresi dolmuş | Hepsi; konaklama satırında "Silinmiş Misafir" yazar | Gece sayısı ve ciro raporlarda isimsiz durur |

Kesilmiş fatura her durumda 10 yıl kalır. Konaklaması süren, borcu, tamamlanmamış faturası ya da açık müşteri hesabı olan misafir silinemez; pencere önce neyin kapanması gerektiğini söyler. Misafir bir şirketin hesabında görüşülen kişiyse şirketin hesabı durur, yalnız onun adı ve iletişimi silinir.

**Örnek:** Geçen yaz kalan Ayşe Hanım e-postayla "bilgilerimi silin" yazdı. Müdür **Başvuru ekle** ile kaydetti, kartını seçti. Adres karttakiyle aynıydı, "karttaki e-postadan yazdı" diye doğruladı. Telefon, e-posta ve yazışmalar silindi; kimlik kaydı yasal süreye kadar kaldı. Taslak cevap bunu tarihiyle yazıyordu; müdür kopyalayıp gönderdi ve başvuruyu kapattı.

### Saklama ve silme (`/kvkk/saklama`)

Her bilgi grubunun yanında kaç ay saklandığı ve o süreyle **şu an kaç kaydın süresinin dolduğu** yazar. Süreyi değiştirince sayı kendiliğinden yenilenir; kanunun alt sınırının altına inilemez.

**Süresi dolan veriyi her gece sil** anahtarı **kapalı gelir**, çünkü ilk gece yıllardır biriken veri silinir. Açarken kaç kaydın gideceği sorulur; ondan sonra her gece 04.00'ten sonra çalışır. **Kontak kişi** işaretli misafirler (şirketi adına görüştükleriniz) gecelik silmeye girmez; iş ilişkisi bitince işareti kaldırın. Kanun süresi dolan verinin en geç 6 ayda bir silinmesini istediği için anahtarı açmanızı öneririz.

### Silme tutanakları (`/kvkk/tutanaklar`)

Neyin ne zaman, neden silindiğinin listesi. İçinde kimsenin adı yoktur; denetimde bunu gösterirsiniz. Buradan silinemez.

### Dikkat

- **Silinen bilgi geri gelmez.** Yedeklerde de kendi süresi dolunca kaybolur.
- Misafirin bilgisi Booking.com gibi bir kanaldan geldiyse ya da bağlı bir uygulamaya gittiyse, sildiğinizi onlara da bildirmeniz gerekir; pencere kimlere gittiğini söyler.
- Aynı kişinin ikinci bir kartı varsa pencere uyarır. O kart kendiliğinden silinmez.
- **Bazı bilgiler başka şirketlerin hizmetinden geçer:** AI asistanı açıksa misafir mesajları OpenAI'ye, bildirimler bağladığınız e-posta, SMS ve WhatsApp hizmetine, personelin şifre yenileme postası FlexHotel'in posta hizmetine, Google ya da Microsoft ile giren personelin e-postası o şirkete gider. Bunların bir kısmı yurt dışındadır. Aydınlatma metninizde yazın; yurt dışına aktarımın şartını KVKK danışmanınıza sorun.

## Ayarlar

**Nerede:** Yönetim → Ayarlar, `/ayarlar`. Menüde **yalnızca Yönetici** görür. Alt sekmeler: Otel bilgileri, Oda tipleri, Vergiler, Sezonlar, Fiyat planları, Paketler, Dinamik fiyat, Genel parametreler, Kullanıcılar, Roller & İzinler, Güvenlik, AI asistanı, Mesaj kanalları.

Bütün ayar formları sürüm damgalıdır ("başkası değiştirdi" koruması) ve her değişiklik denetim izine yazılır. Ayar değişikliği bir olay yayınlar; önbellekler (fiyat, sezon, oda tipi) o olayla tazelenir, kanal aktörü fiyat / envanter etkisi varsa senkron ister.

### Otel bilgileri (`/ayarlar/otel`)

Kart 1 **Otel bilgileri**: Otel adı, Kod (sonradan değiştirilemez), Telefon, E-posta, Adres, Logo adresi (URL; http/https). Faturada, onay e-postalarında ve misafire giden belgelerde görünür. Kart 2 **Operasyon**: para birimi, saat dilimi, check-in ve check-out saati. **Para birimi, rezervasyon ya da folyo oluştuktan sonra değiştirilemez** ("CURRENCY_LOCKED"). Check-out saati check-in'den önce olmalı.

### Oda tipleri (`/ayarlar/oda-tipleri`)

Kod, ad, yetişkin / çocuk kapasitesi, taban fiyat, açıklama. Kapasite, ileride o tipte fazla kişili rezervasyon varken düşürülemez ("CAPACITY_IN_USE"). Fiyat planı ya da odası olan tip silinemez. Silinen kod yeniden kullanılabilir.

### Vergiler (`/ayarlar/vergiler`)

Ad, oran, fiyata dahil mi, kategori (oda, restoran, minibar…). Raporlardaki net gelir, fiyata dahil **oda** vergilerini ayırır: net = brüt ÷ (1 + dahil oranlar).

### Sezonlar (`/ayarlar/sezonlar`)

Ad, başlangıç, bitiş, çarpan. Çakışan sezon kaydedilemez (veritabanı kısıtı; ekran daha iyi mesaj için önceden de denetler). Fiyat planı olmayan gecede fiyat = taban × çarpan.

### Fiyat planları (`/ayarlar/fiyat-planlari`)

Tablo: oda tipi × pansiyon (RO / BB / HB / FB / AI / UAI) × dönem; gecelik fiyat, dahil kişi, ek yetişkin, çocuk başı ek, en az gece. Aynı oda tipi + pansiyonda yayındaki planlar çakışamaz. Plan varsa sezon çarpanı uygulanmaz. Excel'den toplu yükleme Yönetim → Excel'den yükle'den.

### Paketler (`/ayarlar/paketler`)

Kod, ad, pansiyon, gecelik sabit fiyat, bileşenler (SPA, transfer… bilgi amaçlı; ayrı folyo satırı değil). Paketli rezervasyonda sezon / plan / kişi farkı / promosyon / acente / elle fiyat uygulanmaz. Pasif paket seçilemez.

### Dinamik fiyat (`/ayarlar/dinamik-fiyat`)

**Kural tabanlı yield açık** anahtarı (varsayılan kapalı), **Değerlendirme ufku (gün)**, **Yüksek doluluk eşiği (%)** (varsayılan 80) ve **Artış (%)** (10), **Düşük doluluk eşiği (%)** (30), **Son gün sayısı** (7) ve **İndirim (%)** (15). Düşük eşik yüksekten küçük olmalı. Kurallar: doluluk ≥ yüksek eşik → +artış; doluluk ≤ düşük eşik **ve** girişe ≤ son gün → −indirim. Hepsi öneri olarak onaya gider.

### Genel parametreler (`/ayarlar/genel`)

| Kart | Alanlar | Etkisi |
| --- | --- | --- |
| Varsayılanlar | Varsayılan pansiyon; para birimi (salt okunur, Otel bilgileri'nden) | Rezervasyon formu ve AI fiyatı |
| İptal politikası | Ücretsiz iptal süresi (gün), ceza oranı (%) — ikisi birlikte sıfır ya da birlikte dolu | İptal / gelmedi ücreti |
| Misafir iletişimi | Telefon ülke kodu (varsayılan 90) | Telefon eşleştirme ve SMS |
| Kapasite aşımı (overbooking) | Politika: **Reddet** (yer yoksa rezervasyon açılmaz) / **Onaya gönder** (yönetici onaylarsa kapasite aşılarak açılır) | Onay kuyruğuna "Kapasite aşımı" |
| Giriş / çıkış | Erken giriş ücreti (sabit tutar ya da yüzde), geç çıkış ücreti, girişte kimliği istenenler | Folyo aktörünün girişte / çıkışta işlediği ücret; check-in kimlik zorunluluğu |
| Ödeme onayı | Büyük ödeme eşiği (otel para birimi) | Eşiği aşan tahsilat "Büyük ödeme" onayına gider |

### Kullanıcılar (`/ayarlar/kullanicilar`)

Arama (ad / e-posta). **Yeni kullanıcı**: Ad, E-posta, Rol, Aktif, Şifre (en az 8 karakter). Düzenle: aynı alanlar (şifre hariç). Pasif kullanıcı giriş yapamaz ama kayıtları ve izleri kalır; kullanıcı silinmez. Kullanıcı listesini görmek ayrı izin (müdür görür, düzenleyemez). Listede kişinin iki adımlı girişi, hesap kilidi ve son görülme zamanı da yazar.

**Güvenlik** düğmesi kişinin penceresini açar:

- **Kilidi aç:** art arda hatalı şifre yüzünden bekleyen hesabı hemen açar.
- **Sıfırla:** telefonunu **ve** yedek kodlarını kaybeden kişinin iki adımlı girişini kaldırır, açık oturumlarını kapatır, yüz / parmak iziyle giren cihazlarını siler. Rolü için zorunluysa bir sonraki girişinde yeniden kurar. Telefonla arayıp "sıfırlar mısın" diyen kişinin gerçekten o olduğundan emin olun: bu, hesap çalmanın en bilinen yoludur.
- **Tek yönetici kapıda kaldıysa** (telefon da yedek kodlar da yok): panelden çözülmez. Sunucuya erişimi olan FlexAI ekibi, kişiyi bilinen telefonundan arayıp doğruladıktan sonra `hotel/backend` klasöründe `node --env-file-if-exists=../../.env scripts/reset-two-factor.mjs <e-posta>` çalıştırır. Bu duruma düşmemek için otelde en az iki yönetici hesabı olsun.
- **Şifre sıfırla:** şifresini unutan kişiye yenisini verirsiniz; açık oturumları kapanır.
- **Eşleşmeyi kaldır:** kişinin Google / Microsoft hesabı değiştiyse. İlk girişte e-postası eşleşir ve o hesap sabitlenir: aynı adres sonradan başkasına verilirse yeni kişi giremez. Kaldırınca adresin o günkü sahibi eşleşir, bu yüzden adresin hâlâ aynı kişide olduğundan emin olun. Kişinin e-postasını değiştirmek ya da onu pasife almak da eşleşmeyi kaldırır.
- **Açık oturumlar:** kişinin hangi cihazlarda açık olduğu; tek tek ya da hepsi birden kapatılır. Kapattığınız cihaz yüz / parmak iziyle de giremez: **telefonunu kaybeden** çalışan için yapacağınız ilk iş budur. İşten ayrılan kişiyi pasife almak bütün oturumlarını zaten kapatır.

Yönetici hesaplarına **yalnız yönetici** dokunabilir: kullanıcı yönetme izni verdiğiniz başka bir rol, yöneticinin şifresini sıfırlayamaz, kendine ya da başkasına Yönetici rolü veremez. Kişi zincirin başka bir otelinde yöneticiyse de aynı kural geçerlidir.

### Roller & İzinler (`/ayarlar/roller`)

Satır rol (Müdür, Ön büro, Kat hizmetleri, Muhasebe, Yiyecek & İçecek), sütun izin; izinler gruplara bölünür (Ayarlar, Odalar, Rezervasyonlar, Giriş / çıkış, Misafir iletişimi, Bildirimler, Onaylar, Yönetim, Günlük durum, Folyo, Ödeme ve kasa, Minibar ve çamaşır, Kat hizmetleri, Kayıp eşya, Raporlar, Gün kapanış, Teknik servis, Misafir CRM, Bütçe, Acente ve kontrat, Satış CRM, Promosyon ve kupon, Banket ve etkinlik, Restoran POS ve menü, Reçete ve maliyet, Satın alma, Stok ve depo, Demirbaş, Ön muhasebe, Fatura ve e-belge, Personel, Bordro, Misafir portalı, Anket, Spa, Acente primi, Kanal yönetimi, Kişisel veriler (KVKK), İzleme, Aktörler). Yönetici satırı yoktur: her zaman tüm izinler. Kaydedilince veritabanı kaynak olur; o günkü izin kataloğu da kaydedilir, sonradan eklenen izinler rolün varsayılanıyla gelir. Değişiklik oturumla uygulanır (çıkış-giriş).

**Örnek:** Otel, şef garsona ikram yetkisi vermek istiyor ama bütün garsonlara değil. Yönetici "Şef garson" adında ayrı rol açamaz (roller sabittir); bunun yerine Yiyecek & İçecek rolüne "POS: ikram, indirim…" iznini **açmaz**, şef garsona **Müdür** rolü vermek yerine ikram onayını onay kuyruğundan müdürün vermesini tercih eder (adisyon düzeltmesi zaten onaya gider). Kat tarafında ise Kat hizmetleri rolünden "temizlik görevi aç, ata, iptal et" ve "kontrol" izinlerini kaldırıp kat şefine Müdür rolü verir.

### Güvenlik (`/ayarlar/guvenlik`)

- **İki adımlı giriş:** hangi rollere zorunlu olduğunu işaretlersiniz (varsayılan: Yönetici, Müdür, Muhasebe) ve kurulum süresini verirsiniz (varsayılan 14 gün). Süre kişinin ilk girişinde başlar; başlamış süreler sonradan değişmez. Süre dolunca kişi kapıda kalmaz, panel yerine kurulum ekranı açılır. Yüz / parmak iziyle giren kişiye ayrıca kod sorulmaz (telefon da sahibi de oradadır); şifreyle girdiğinde kural işler. Süresi dolan kişi önce iki adımlı girişi kurar, sonra cihaz ekleyebilir.
- **En kısa şifre:** 8 ile 32 karakter arası; yeni konan şifrelere uygulanır.
- **Dosya indirme:** bordro, personel belgesi, muhasebe ve acente primi dosyaları inerken şifre her zaman yeniden sorulur. **Toplu dosyaları ikinci bir yetkili onaylasın** seçeneğini açarsanız indiren kişi önce sebep yazıp onay ister; onay verebilen başka biri **Onaylar**'dan karar verir ve dosya 24 saat boyunca indirilebilir. Kimse kendi isteğini onaylayamaz, bu yüzden açmak için onay verebilen en az iki kişi gerekir.
- **Google / Microsoft ile giriş:** personel şifre yazmadan, işteki hesabıyla girer (aşağıda). Yalnız yönetici değiştirir.
- **Kimler kurdu?:** zorunlu rollerde olup henüz kurmayanlar ve kalan günleri.

Kişi zincirde birkaç otelde çalışıyorsa oteller arasında **en sıkı kural** geçerlidir. Demo otellerde ve sunucuda `SETTINGS_SECRET_KEY` tanımlı değilken zorunluluk işlemez; ekran bunu söyler.

**Arka planda:** gizli anahtar şifreli, yedek kodlar yalnız özet olarak saklanır; ekranlarda ve günlüklerde görünmez. Yüz / parmak izinde sunucuda yalnız cihazın açık anahtarı durur, yüz ve parmak izi telefondan çıkmaz. Hatalı giriş, oturum kapatma, iki adımlı giriş değişikliği, cihaz ekleme / kaldırma ve kural değişikliği **Güvenlik olayları** sekmesine düşer; kim neyi değiştirdi Denetim kaydında kalır.

#### Google / Microsoft ile giriş

1. Kişiyi önce **Kullanıcılar**'da, işteki e-postasıyla açın. Google ya da Microsoft yalnız kişinin kim olduğunu söyler; rolünü ve iznini siz verirsiniz, kendiliğinden kullanıcı açılmaz.
2. **Google ile girilebilsin:** Google Workspace ve Gmail adresleri için. Başka bir ayar istemez.
3. **Microsoft ile girilebilsin:** Microsoft 365 kullanan şirketler için. **Şirketinizin alan adını** yazın (`otelim.com`); yalnız sizin kurumunuzun hesapları girebilir. Kişisel Outlook ve Hotmail hesapları giremez. Kurumunuz dış uygulamalara kapalıysa Microsoft ilk girişte bilgi işlem sorumlunuzun onayını ister.
4. **Bu hesapla girene telefondaki kod sorulmasın:** yalnız Google ya da Microsoft tarafında iki adımlı doğrulamayı herkese zorunlu tuttuysanız açın. Şifreyle girene kod yine sorulur.

Şifreyle giriş açık kalır; Google ya da Microsoft'a ulaşılamazsa herkes şifresiyle girer. İşten ayrılanı panelde de **pasife alın**: şirket hesabını kapatmak panel şifresini kapatmaz. Zincirde birkaç otelde çalışan kişi, bu yol o otellerin **hepsinde** açıksa girebilir (Microsoft'ta alan adı da aynı olmalı).

Kart görünmüyorsa sunucuda bu yöntem kurulu değildir (`SSO_GOOGLE_CLIENT_ID`, `SSO_MICROSOFT_CLIENT_ID` ve gizli anahtarları); FlexAI ekibi bir kez kurar.

#### FlexAI destek erişimi

Bir sorunu bizim de görmemiz gerekirse destek ekibi panelinize **ancak siz onaylarsanız** girer.

1. Destek ekibi sebebini yazarak istek açar. Yöneticinin ziline uyarı düşer, panelin üstünde sarı şerit çıkar.
2. **Ayarlar → Güvenlik**'te sebebi okur, **Onayla** ya da **Reddet** dersiniz. Şifrenizi son 10 dakikada yazmadıysanız onayda yeniden sorulur.
3. Onayladığınız anda **2 saat** başlar. Bu sürede panelin üstünde kırmızı şerit durur; **Erişimi kes** ile istediğiniz an bitirirsiniz.
4. **Nelere bakıldı?** düğmesi, desteğin hangi bölüme kaç kez baktığını ve her isteği tek tek gösterir. Erişim bittikten sonra da görünür.

Destek **yalnız bakar**: hiçbir şeyi değiştiremez, dosya indiremez. Maaş ve özlük, klinik, kimlik bildirimi (KBS), denetim kaydı ve zincirin öteki otelleri kapalıdır; kimlik no, IBAN ve doğum tarihi gizli görünür. Cevaplamadığınız istek 24 saat sonra düşer.

**Örnek:** Gece kapanışında bir folyonun bakiyesi tutmuyor. Destek "Dünkü kapanışta 214 numaralı odanın folyosuna bakacağız" diye istek açar. Yönetici onaylar, on dakika sonra "Nelere bakıldı?" listesinde Folyo ve Gün kapanışı satırlarını görür, işi bitince erişimi keser.

### Güvenlik olayları (`/ayarlar/guvenlik-olaylari`)

Kim ne zaman hangi cihazdan girdi, kimin yetkisi değişti, hangi dosya indirildi, destek ne yaptı: hepsi tek listede, en yenisi üstte. **Tür** süzgeci: Girişler ve şifreler, İki adımlı giriş, Yetki değişiklikleri, Dosya ve toplu veri, FlexAI desteği. Cihaz ve adres bilgisi 90 gün sonra silinir, olayın kendisi kalır.

Şu dört durumda kullanıcı yöneten kişilerin **ziline** de uyarı düşer:

| Uyarı | Ne zaman | Ne yapmalı |
|---|---|---|
| Hesap bekletiliyor | Bir hesapta art arda 5 hatalı deneme | Kişiye sorun; kendisi değilse şifresini değiştirin, kendisiyse Kullanıcılar'dan kilidi açın |
| Birçok hesapta hatalı giriş | 10 dakikada 5 farklı hesap | Biri hesapları tek tek deniyor olabilir; iki adımlı girişi kurmayanlardan kurmalarını isteyin |
| Mesai dışında dosya indirildi | 22.00 ile 07.00 arası (otelin saati) bordro, e-Defter, muhasebe aktarımı gibi toplu bir dosya | Beklediğiniz bir iş değilse kişiyle konuşun, gerekirse oturumlarını kapatın |
| Çok sayıda misafir kartı açıldı | Bir saatte 2.000 farklı kart, mesai dışında 500 | Aynısı |

### AI asistanı (`/ayarlar/ai`)

"**AI asistanı yeni mesajlara cevap versin**" anahtarı; **Sınıflandırma modeli (küçük)** ve **Konuşma modeli**; model **fiyatları** (girdi / önbellekli girdi / çıktı, milyon token başına USD); **Günlük bütçe (USD)** (AI açıkken 0'dan büyük olmalı); **Konuşma başına günlük AI cevabı** sınırı; **AI'ın açtığı rezervasyon**: Kesin (misafire onay bildirimi gider) / Opsiyonlu; **Otel bilgisi** (en çok 8.000 karakter; AI'ın misafire anlattığı metin: kahvaltı saati, havuz, otopark, evcil hayvan…). Altta **kullanım kartı**: gün gün maliyet, model kırılımı. Sunucuda anahtar yoksa ya da ajanlar panelden kapalıysa ekran uyarır.

Konuşma modeli aynı zamanda bütçe yorum, geri bildirim, fiyat ve rapor ajanlarının modelidir.

### Mesaj kanalları (`/ayarlar/mesaj-kanallari`)

**WhatsApp Business** kartı: hat açık / kapalı, Telefon numarası kimliği (Meta Phone number ID), Numara (gösterim), Graph API sürümü, Erişim token'ı, Uygulama sırrı, Webhook doğrulama token'ı (sırlar şifreli; "Kayıtlı — değiştirmek için yazın"), **Callback URL** (kopyalanır, Meta uygulamasına yazılır), son hata. **Web sitesi sohbet balonu** kartı: Balon açık, **Online rezervasyon motoru açık**, balonun çalışacağı site adresleri (en çok 20), başlık, karşılama mesajı, renk, **gömme kodu** (siteye yapıştırılır), anahtar döndürme.

Canlıya alırken nginx `/webhooks/`, `/webchat/` ve `/socket.io/` yollarını backend'e geçirmelidir.

## Excel'den yükle

**Nerede:** Yönetim → Excel'den yükle, `/ice-aktar`. Misafir listesi için misafir yönetimi, fiyat planı için ayar yönetimi izni (ikisi de yoksa ekran "Yükleme yetkiniz yok" der).

### Sihirbaz

1. **Ne yüklenecek?** Misafir listesi ya da Fiyat planı. Şablon indirilebilir.
2. **Dosya** (.xlsx). Dosya tarayıcıda okunur; sunucuya satırlar gider.
3. **Eşleştirme**: her alan için dosyadaki sütun; başlık adlarından eş anlamlılarla **önerilir** ("Cep Telefonu" → Telefon, "TCKN" → Belge no), örnek değerlerle. "— Eşleme yok —" seçilebilir.
4. **Denetim**: her satır **Hazır** / **Zaten var** / **Hatalı** (süzgeçli). Tarih GG.AA.YYYY ya da ISO, tutar "2.500,00" biçiminde kabul edilir; TC kimlik sağlaması yapılır; pansiyon kodu ya da adı tanınır (Türkçe "I" tuzağı çözülmüştür).
5. **İçe aktar**: **ya hep ya hiç** — hatalı satır varsa hiçbir şey yazılmaz (hatalıları çıkarıp yeniden deneyin). Sonuç: "N kayıt içe aktarıldı".
6. **Geçmiş**: önceki yüklemeler (dosya adı, sayılar, satır sonuçları).

### Alanlar

| Misafir listesi | Fiyat planı |
| --- | --- |
| Ad*, Soyad*, Telefon, E-posta, Uyruk (iki harf), Belge türü (TC kimlik / Pasaport / Diğer), Belge no, Doğum tarihi, Etiketler (virgülle), Not | Oda tipi* (kod ya da ad), Plan adı*, Pansiyon*, Başlangıç*, Bitiş* (dahil), Gecelik fiyat*, Dahil kişi (boşsa 2), Ek yetişkin, Çocuk başı ek, En az gece |

### Kurallar

- **Misafirde mevcut kişi atlanır ve raporlanır**; mevcut karta dokunulmaz. Eşleşme, rezervasyondaki misafir aramasıyla aynı kuralla (e-posta küçük harf, telefon son 7 hane, belge no). Dosyada tekrar eden kişi bir kez yazılır.
- **Fiyat planında çakışan satır reddedilir** (sistemdeki kapalı planlar dahil ve dosyanın kendi içinde); mevcut fiyat habersiz değişmez. Yazılan planlar fiyat önbelleğini tazeler ve tek "fiyat değişti" olayı yayınlar (kanallara gider).
- Yükleme kimliği kayıt kimliğidir: aynı yükleme ikinci kez gönderilse yazılmaz.

**Örnek:** Eski programdan 1.840 misafirlik Excel geldi. Eşleştirmede "GSM" otomatik Telefon'a bağlandı. Denetim: 1.790 hazır, 38 zaten var (geçen ay elle açılmış), 12 hatalı (doğum tarihi "31.02.1985", geçersiz TC). 12 satır düzeltilip dosya yeniden yüklendi; 1.802 kart açıldı, 38 atlandı; geçmişte iki deneme görünür.

## Eski sistemden geçiş

**Nerede:** Yönetim → Eski sistemden geçiş, `/goc`. Yalnız ayar yönetimi izni (otelin bütün verisini yazar).

Başka bir otel programından (Elektraweb vb.) **acente kontratlarını**, **misafirleri**, **gelecek rezervasyonları**, **içerideki konaklamaları** (açık folyo bakiyesiyle), **acente cari bakiyelerini** ve **çek / senet portföyünü** FlexHotel'e taşır. Önce **prova** yapılır (hiçbir şey yazılmaz), sonra **aktarım**; sonunda eski sistemin toplamlarıyla bizdeki toplamlar **kuruşu kuruşuna** karşılaştırılır (mutabakat). Oda tiplerinin ve odaların önceden kurulmuş olması gerekir (Kurulum sihirbazı ya da Ayarlar); bizde kartı olmayan acenteler eşlemede **Yeni acente aç** ile aktarımda açılır.

> Elektraweb'in dışa aktarım biçimi herkese açık değil: örnek bir dosya gelince otomatik tanıma eklenecek. Bugün dosya **genel şablonla** yüklenir — sütunları alanlarla siz eşleştirirsiniz.

### Adımlar

1. **Proje aç:** ad yazın (ör. "Elektraweb geçişi"). Projeler listesinde durumları görünür: Hazırlanıyor → Prova bitti → Aktarıldı (mutabakat).
2. **Dosyalar:** her veri türü için ayrı dosya (.xlsx ya da .csv; CSV'de `;` `,` ya da sekme ayırıcı kendiliğinden tanınır, en çok 40 MB / 300.000 satır). Dosya tarayıcıda okunur, sütunlar başlıklardan **önerilir** ("Rez No" → Kaynak rezervasyon no, "Konsept" → Pansiyon, "Pax" → Yetişkin), 2.000'lik partilerle yüklenir. Aynı türe yeni dosya yüklemek eskisinin yerine geçer ve provayı sıfırlar. Tutar içeren her dosyada isteğe bağlı **Para birimi** sütunu olabilir (TL, EUR, USD…; boşsa otelin parası) — otelin parasından farklı satır aktarılmaz, tutarı çevirip yükleyin; mutabakat tek para birimiyle yapılır.
   - **Acente kontratları:** her satır bir **fiyat satırıdır**; aynı **Kontrat no***'lu satırlar tek kontrat olur. **Acente***, kontrat adı (boşsa "Kontrat <no>"), **Kontrat başlangıcı* / bitişi***, **Oda tipi***, **Pansiyon***, **Fiyat dönemi başlangıcı* / bitişi*** (bitiş gecesi dahil), **Gecelik fiyat*** (oda başı).
   - Misafir alanları: **Kaynak misafir no\***, Ad\*, Soyad\*, telefon, e-posta, uyruk, belge türü / no, doğum tarihi, not.
   - Rezervasyon alanları: **Kaynak rezervasyon no\***, misafir adı\* / soyadı\*, telefon, e-posta, uyruk, **Oda tipi\***, **Pansiyon\***, **Giriş\*** / **Çıkış\*** (GG.AA.YYYY), **Yetişkin\***, çocuk, **Toplam tutar\*** (eski sistemdeki fiyat, "12.500,00" olabilir), acente, not.
   - **İçerideki konaklamalar** (kesme günü otelde olan misafirler): rezervasyonun alanları + **Oda no\*** (bizdeki oda numarası) + **Açık bakiye\*** (eski sistemde folyonun o günkü bakiyesi: harcama − ödeme; fazla ödeme eksi, ör. "-300").
   - **Acente cari bakiyeleri:** **Acente\*** (eski sistemdeki ad / kod), **Bakiye\*** (artı: acente bize borçlu; eksi: biz borçluyuz), vade.
   - **Çek ve senetler** (kesme günü portföydeki alınanlar, ödenmemiş verilenler): **Çek / senet no\***, **Tür\*** (Çek / Senet), **Yön\*** (Alınan / Verilen), **Cari\***, **Tutar\***, **Vade\***, banka (çekte zorunlu), şube, keşideci, **ödeneceği banka hesabı** (verilen çekte zorunlu).
3. **Kod eşleştirme:** dosyalardaki her oda tipi, pansiyon ve acente kodu bizdeki karşılığına bağlanır. Kod ya da adla **öneri** gelir (büyük-küçük harf ve Türkçe karakter fark etmez: "TUI" = "tui", "İstanbul Tur" = "ISTANBUL TUR"). Acentede boş bırakmak "doğrudan satış" demektir (kontratta olamaz). Bizde kartı olmayan acente için **Yeni acente aç (KOD)** seçin: aktarım ilk adımda kartı açar (kod ve ad dosyadan, ör. "Yeni Tur A.Ş." → YENI-TUR-A-S; aynı kod ya da adla acente varsa o kullanılır), kontrat, rezervasyon ve cari bakiye bu karta yazılır. Vergi, komisyon ve iletişim bilgilerini sonra Acenteler ekranından tamamlayın. Kaydedince prova yeniden gerekir.
4. **Prova:** hiçbir kayıt açılmadan her satır denetlenir ve **Hazır / Atlanacak / Hatalı** olur:
   - eksik ya da biçimi bozuk alan (tarih, tutar, yetişkin sayısı);
   - eşlenmemiş kod;
   - dosyada **birden çok kez geçen kaynak no** (ikisi de hatalı);
   - **geçmiş tarihli giriş** (içerideki / geçmiş konaklamalar bu aktarıma girmez);
   - **zaten kayıtlı misafir** (belge no, e-posta ya da telefon eşleşirse "Atlanacak" — mevcut karta dokunulmaz);
   - daha önce aktarılmış satır ("Daha önce aktarıldı");
   - **kapasite uyarısı:** dosyadaki rezervasyonlar + sistemdekiler oda sayısını aşan günler (ör. "DLX · 2027-06-01: talep 3, oda 1");
   - **otelin parasından farklı para birimi**;
   - **kontrat:** kontrat no'su aynı satırlarda acente / ad / kontrat dönemi / para birimi farklı, fiyat dönemi kontrat dışında, aynı oda tipi + pansiyonda **dönemler çakışıyor**, acente **pasif**, aynı acentenin dosyadaki ya da bizdeki **aktif kontratıyla** dönem çakışması (acentenin aynı günü kapsayan tek kontratı olur). Hata kontratın bir satırındaysa **bütün kontrat** hatalı sayılır (kontrat bir bütün olarak aktarılır). Bitmiş kontrat atlanır;
   - kanal yöneticisi senkrondaysa uyarı (aşağıda **Kesme günü**).
   Hatalı satırlar listelenir (satır no, kaynak no, sorun). **Hatalı satır varken aktarım açılmaz:** dosyayı düzeltip yeniden yükleyin.
5. **Aktarım:** önce kontratlar (taslak açılır, fiyat satırları yazılır, **satışa açılır** — Acenteler → kontratlar'da notunda "Eski sistemden aktarıldı · kontrat no …"), sonra misafir kartları, sonra rezervasyonlar. Rezervasyon normal rezervasyon akışından geçer (müsaitlik kilidi, acentenin stop-sale günleri); **fiyat eski sistemdeki toplam tutardır** (fiyat notu "Göç: R-1001"). Kaynak: acenteli satırda **Acente** (acente raporlarına girer), diğerlerinde **Eski sistemden göç**. Telefonu / e-postası olmayan misafire (acente misafirlerinde sık) yalnız adla kart açılır. **Yer yoksa** rezervasyon onaya gitmez, satır **Aktarılamadı** olur.
6. **Mutabakat:** kontrat adedi, fiyat satırı ve fiyatların toplamı; rezervasyon adedi, oda-gece ve toplam tutar (eski sistem / FlexHotel / fark) ile açılan misafir kartı sayısı — hepsi otelin parasıyla. Aktarılamayan satır varsa, **daha önce aktarılıp son dosyada olmayan açık konaklama** varsa (aşağıda) ya da fark sıfır değilse **Fark var** yazar ve satırlar listelenir. Aktarılamayanı elle açtıktan (ya da yer açtıktan) sonra **Mutabakatı yeniden hesapla**.
7. **Canlıya al (onaya gönder):** mutabakat tutuyorsa (tutmuyorsa düğme kapalı) onay kuyruğuna `Eski sistemden geçişi canlıya alma` isteği düşer: proje, rezervasyon / oda-gece / misafir / kontrat sayısı, toplam tutar ve açılacak kanal bağlantılarıyla. Onay beklerken dosya, eşleme ve prova **kilitlidir** (onaycının gördüğü mutabakat değişmesin). **Dört göz:** isteyen kendi isteğini onaylayamaz, başka bir yetkili Onaylar'dan onaylar (7 gün içinde). Onaylanınca proje **Canlıda** olur ve kapanır (dosya / eşleme değişmez). Yüklenen satırlar (kişisel veri) kapanıştan **30 gün sonra** kendiliğinden silinir; hangi kaynak kaydın neye dönüştüğü (aktarım kayıtları) kalır. Kapatılan (iptal edilen) projenin satırları da aynı süreyle silinir.

**Excel'e aktar:** hatalı ve aktarılamayan satırlar listesinin üstünde; satır no, sorun ve yüklenen hücrelerle. Dosyada düzeltip yeniden yüklemek için.

Prova ve aktarım **arka planda** sürer (sayfayı kapatabilirsiniz; ilerleme çubuğu canlı). Aktarım yarıda kalırsa (sunucu yeniden başladı) **kaldığı yerden** devam eder; aynı kaynak kaydı **iki kez açılmaz**. "Durdur" işi bir sonraki parti sınırında durdurur; aktarılanlar kalır, yeniden başlatınca atlanır.

### İçerideki konaklamalar (sessiz giriş)

Kesme günü (aktarımın başladığı gün, otelin bugünü) otelde kalan misafir **zaten içeridedir**: KBS bildirimi eski sistemden yapıldı, kapı kartı ve oda telefonu çalışıyor. Bu yüzden aktarım normal girişi **tetiklemez** — KBS'ye bildirim, kapı kartı kodlama, santral hattı açma, erken giriş ücreti ve teminat **olmaz**. Yalnızca:

- rezervasyon **bugünden** çıkış gününe açılır ve "içeride" olur; eski sistemdeki giriş tarihi notta ("Eski sistemde giriş: 01.12.2026");
- fiyat **kalan gecelerin payıdır**: 4 gecelik 4.000 TL'lik konaklamanın 2 gecesi kaldıysa 2.000 TL (geçmiş geceleri eski sistem ücretlendirdi; bizde iki kez ücretlenmez). Bundan sonraki geceler gün kapanışında normal işlenir;
- oda **dolu** olur;
- folyo eski sistemdeki **açık bakiyeyle** açılır: "Eski sistemden devir bakiyesi (R-1001)" kalemi, **vergisiz** (vergisi eski sistemde hesaplandı). Bu kalem **gelir değildir**: gelir raporlarına, bütçe gerçekleşenine, sadakat puanına, acente primine ve **faturaya girmez** (o kısmın belgesi eski sistemde / muhasebede); yevmiyede misafir alacağı ↔ **açılış hesabı (500)** olarak yazılır. Fazla ödeme (eksi bakiye) alacak kalemi olarak geçer.

Prova ayrıca denetler: oda bizde var mı, tipi dosyadaki oda tipiyle aynı mı, aynı oda dosyada iki kez mi geçiyor, oda bizde şu an dolu mu, konaklama kesme gününü kapsıyor mu (giriş bugün ya da önce, çıkış bugünden sonra).

> Misafir çıkışta FlexHotel'den çıkış yapar. KBS çıkış bildirimi FlexHotel'den gider; giriş bildirimini eski sistem yaptığı için KBS ekranında bu konaklamanın giriş kaydı görünmez — çıkışta KBS'yi kontrol edin.

### Acente cari bakiyeleri

Her satır muhasebede acentenin cari hesabına **açılış fişi** olur (artı: borç — alacağımız; eksi: alacak — borcumuz), vadesiyle. Muhasebe henüz başlamamışsa kesme gününden başlar (açılış fişi bir önceki güne düşer). Acentenin carisi yoksa açılır. Sıfır bakiye atlanır; açılış bakiyesi muhasebede **zaten girilmiş** acente hatadır (cari başına tek açılış — düzeltmek için önce o fişi iptal edin). Eşlemede acentenin karşılığı seçilmeli ("doğrudan satış" olamaz).

### Çek ve senetler

Her satır ön muhasebe portföyüne **normal yoldan** girer: alınan çek / senet **tahsilat fişiyle** (portföyde), verilen **ödeme fişiyle** (ödenecek) — sonraki işlemler (tahsile ver, tahsil, karşılıksız, ciro, ödeme) Ön muhasebe → Çek / senet'te bilinen akışla yürür. Göçün fişi **ödeme onay eşiğine gitmez** (göçün tamamı canlıya almada dört gözden geçer). Fiş carinin bakiyesini değiştirdiği için aynı tutarda **ters yönde açılış kaydı** yazılır: carinin **net bakiyesi değişmez** (cari bakiyesini "Acente cari bakiyeleri" dosyasıyla ayrıca aktarın; eski sistemdeki gibi, çekler düşülmüş hâliyle). Yevmiyede alınan çek **101 Alınan çekler ↔ 500**, senet **121 ↔ 500**, verilen çek **500 ↔ 103**.

Kod eşleştirmede cari, **ön muhasebedeki carilere** (acente, tedarikçi, firma), ödeme hesabı **banka hesaplarına** bağlanır — ön muhasebe başlamamışsa liste boştur. Prova ayrıca: eşlenmemiş cari / banka hesabı, **vadesi geçmiş verilen** çek (ödendiyse aktarmayın), bizde **zaten kayıtlı** çek / senet (aynı no + banka + yön).

**Mutabakat** bu türler için ayrıca: içerideki konaklama adedi, kalan oda-gece, kalan tutar ve devir bakiyesi; acente bakiyesi adedi ve işaretli toplamı; alınan ve verilen çek / senet adedi ve toplamı.

### Kesme günü

Geçiş genelde iki turdur: birkaç gün önce **ilk aktarım** (prova, aktarım, mutabakat), kesme günü **son dosyalar**. Aradaki günlerde eski sistemde açılan, değişen ve iptal edilen rezervasyonlar son turda ayrılır.

- **Kanal yöneticisi:** "Kesme günü" kartı senkrondaki kanal bağlantılarını listeler. **Kanal yöneticisi senkrondayken aktarım başlamaz.** **Kesmeyi başlat** bağlantıları durdurur (yarım aktarılmış sistemin müsaitliği kanallara gitmez, kanaldan gelen rezervasyon araya girmez). Canlıya alma onaylanınca durdurulan bağlantılar **kendiliğinden açılır ve tam senkronlanır**; canlıya almadan vazgeçerseniz **Kesmeyi bitir** ya da projeyi kapatın — kanallar yine açılır. Açılamayan bağlantı için kanal sorumlularına kritik uyarı düşer. Kanalları durdurup açmak kanal yöneticisi yetkisi de ister.
- **Son dosyalar:** aktarımdan sonra da dosya yüklenebilir. Prova her satırı bizdekiyle karşılaştırır:
  - daha önce aktarılmış ve değişmemiş → **Daha önce aktarıldı** (ikinci kez açılmaz);
  - yeni → **Hazır** (aktarılır);
  - aktarılmış ama **eski sistemde değişmiş** rezervasyon (giriş, çıkış, oda tipi, pansiyon, kişi, tutar) → **Hatalı**, farkla birlikte ("çıkış 13.06 → 14.06; tutar 6.000 → 8.000"): değişikliği bizdeki rezervasyonda yapın, prova yeniden "Daha önce aktarıldı" der;
  - bizde iptal edilmiş ama dosyada duran → **Hatalı**;
  - gelecek rezervasyon olarak aktarılmış misafir artık **içerideki konaklamalar** dosyasındaysa → **Hatalı** (ikinci konaklama açılmaz): bizde odaya yerleştirip girişini yapın, satırı dosyadan çıkarın.
- **Son dosyalarda olmayanlar:** daha önce aktarılıp son dosyada **olmayan** ve bizde hâlâ açık konaklamalar ayrı listelenir (eski sistemde iptal edilmiş olabilir). Bizde iptal / giriş / çıkış yapılıp liste boşalmadan mutabakat tutmaz.
- **Kontratlar:** aktarılmış kontrat "Daha önce aktarıldı" olur; sonradan değişen fiyatı Acenteler → kontrat ekranından düzeltin (mutabakat fiyat toplamını karşılaştırır).

**Ölçek:** 300.000 misafir + 50.000 gelecek rezervasyon tek projede çalışır; prova ve aktarım 500'lük partilerle ilerler (rezervasyonlar normal rezervasyon akışından geçtiği için yavaştır: büyük bir otelde aktarımı geceye planlayın). Kesinti olursa kaldığı yerden sürer.

## Raporlar

**Nerede:** Ön büro grubu → Raporlar, `/raporlar`; dört sekme: **Gelir raporları** `/raporlar/gelir` (rapor görüntüleme: müdür, muhasebe), **Rapor asistanı** `/raporlar/asistan` (rapor asistanına soru sorma: müdür, muhasebe — AI bütçesi harcar), **Rapor tasarımcısı** `/raporlar/tasarim`, **Kayıtlı raporlar** `/raporlar/kayitli`.

### Tanımlar (bütün raporlar ortak)

- **Satılan gece:** bugün ve sonrası için opsiyonlu + kesin + içerideki konaklamaların geceleri (eldeki); geçmişte yalnızca gerçekleşen (içeride ya da çıkmış) konaklamalar — gelmeyen misafirin gecesi "gelmedi" işaretlenmemiş olsa da dolu sayılmaz.
- **Satılabilir oda:** o gece kayıtlı oda − arızalı oda (hizmet dışı paydada kalır; silinen oda silindiği güne kadar sayılır).
- **Doluluk** = satılan / satılabilir. **ADR** = oda geliri / satılan gece (satış yoksa tanımsız, "0" değil). **RevPAR** = oda geliri / satılabilir.
- **Oda geliri vergiler hariç**; geçmiş günlerde **folyoya işlenen** gerçekleşen gelir (düzeltme, indirim, iptal dahil; iptal işlendiği güne düşer), bugün ve sonrası rezervasyonun gece fiyatından eldeki. Erken giriş / geç çıkış ücreti ve iptal / gelmedi geliri ayrı sütun, ADR'ye girmez. F&B, minibar, çamaşır oda geliri değildir.
- **Geçen yıl** = haftanın aynı günü (364 gün önce). Oranlar dönem toplamından hesaplanır (ortalamaların ortalaması alınmaz). Başka para birimindeki rezervasyon karıştırılmaz, sayısı bildirilir.

Günlük durum, oda planı, gün kapanışı özeti ve raporlar **aynı tanımları** kullanır; iki ekran arasında fark görmezsiniz.

### Gelir raporları

Hazır aralıklar (bu ay, geçen ay, son 30 gün, önümüzdeki 30 gün, yılbaşından bugüne, son 12 ay) + özel aralık (en çok 366 gün, en ileri iş günü + 730 gün); gruplama gün / hafta / ay. Dört gösterge kartı (doluluk, ADR, RevPAR, oda geliri — geçen yıl ve değişim), çizgi grafik (bu dönem vurgulu, geçen yıl gri, eldeki dönem gölgeli), tablo görünümü (toplam satırıyla), **oda tipine göre**, **rezervasyon kaynağına göre** ve **pazar bölümüne göre** (Münferit, Walk-in, Kurumsal, Tur / acente…) kırılım (gece, ADR, geçen yıl), "rakamlar nasıl hesaplanıyor" açıklaması. "N gece başka para biriminde" uyarısı çıkabilir.

Geçmiş günler saatlik işin ürettiği özetten okunur; son 14 gün, eldeki rezervasyon ve özeti olmayan gün canlı hesaplanır — rapor her zaman doğrudur, özet yalnızca hızlandırır. Çok uzun aralıkta süre sınırı aşılırsa "daha kısa aralık" uyarısı gelir.

### Rapor asistanı (doğal dil)

Soru kutusu ve örnek sorular: "Geçen ayın haftalık doluluğu", "Bu yıl kaynağa göre oda geliri", "Önümüzdeki 30 günün doluluk tahmini", "Geçen ayın bütçe sapması", "Son 7 günün ADR ve RevPAR'ı". Kapsam: doluluk, oda geliri / ADR / RevPAR, oda tipi ve kaynak kırılımı, 30 günlük tahmin, bütçe sapması. Göreli dönemler: Bugün, Dün, Bu hafta, Geçen hafta, Bu ay, Geçen ay, Gelecek ay, Bu yıl, Geçen yıl, Son 7 / 30 / 90 gün, Önümüzdeki 7 / 30 gün, özel.

1. Soruyu yazın (5–500 karakter), gönderin. Durum **Hazırlanıyor**; kişi başı en çok 3 bekleyen soru.
2. Cevap kartı: başlık, rapor · dönem, kısa yorum, özet, grafik (çizgi / sütun / tablo, en çok 3 seri), tablo, notlar. Kapsam dışı soru ("restoranın cirosu") metinle cevaplanır, kaydedilemez.
3. **Kaydet** (başlık; isterseniz otelle paylaş), **Excel'e aktar**, **Bunu değiştir** (devam sorusu: "bunu aylık göster" — önceki raporun tanımı bağlam olur).
4. AI kullanılamıyorsa uyarı ve **Rapor talebi gönder**: soru "Rapor talebi" manuel görevi olur, rapor yetkilisi hazırlar.

Arka planda rapor ajanı soruyu rapor **tanımına** çevirir; tabloyu sistem çalıştırır (MCP rapor araçları, salt okunur işlem, süre sınırı). Model rakam üretmez. Soru başına en çok 6 model çağrısı, AI bütçesinden düşer. 3 dakikada cevap gelmezse "zamanında cevaplanmadı" sayılır.

**Örnek:** Muhasebeci Deniz "geçen ayın haftalık doluluğunu göster" yazdı. 8 saniye sonra kart geldi: "Ekim 2026 haftalık doluluk" · Geçen ay (01.10–31.10) · çizgi grafik 5 hafta · yorum "Doluluk ekim ortasında %82'ye çıkıp son hafta %61'e geriledi; geçen yıl aynı dönem %74." Deniz "bunu oda tipine göre kır" dedi; devam sorusu kaynak kırılımı raporuna dönüştü. Kaydet → "Ekim doluluk" → otelle paylaş. Kasım'da müdür aynı kayıtlı raporu çalıştırdı; "geçen ay" artık Kasım'ı gösterdi, **AI çağrılmadı**.

### Rapor tasarımcısı

Kaynak → sütunlar → gruplama → filtreler → sıralama + satır sınırı → **Önizle** (100 satır) / **Excel** (5.000 satıra kadar) / **Kaydet** (sahibi değilseniz "farklı kaydet").

| Kaynak | Ek yetki |
| --- | --- |
| Rezervasyonlar | Rezervasyonları görüntüle |
| Folyo kalemleri (harcamalar) | Folyoları görüntüle |
| Misafirler | Misafir kartlarını görüntüle |
| Ödemeler | Kasayı görüntüle |

Sütunlar sürükle-bırak ile sıralanır (en çok 20). Filtre işleçleri türe göre: metin (içerir / eşittir / boş / dolu), seçenek (şunlardan biri / dışında), tarih (**göreli dönem** / arasında / önce / sonra), sayı ve tutar (eşittir / en az / en çok / arasında). **Gruplu** modda boyut + adet / toplam / ortalama / en az / en çok. Kayıt anları otelin saat diliminde güne çevrilir. Belge numarası sütunu yoktur (kişisel veri).

Arka planda sorgu üretici SQL enjeksiyonuna kapalıdır: kullanıcıdan yalnızca katalogla doğrulanmış sütun anahtarı ve parametre değer gelir; SQL ifadeleri sunucuda. Kaynağın yetkisi **her çalıştırmada** denetlenir; paylaşılan rapor yetkisize "yetkiniz yok" görünür.

**Örnek:** Satış müdürü "acente kaynaklı, önümüzdeki 30 günde girişi olan rezervasyonların oda tipine göre adedi ve toplam tutarı" raporunu kurdu: kaynak Rezervasyonlar, filtre Kaynak ∈ {Acente}, Giriş = Önümüzdeki 30 gün, gruplama Oda tipi, toplamlar Adet ve Tutar. Kaydetti, paylaştı. Her pazartesi aynı raporu çalıştırıyor; dönem kayıyor.

### Kayıtlı raporlar

Asistan ve tasarımcı raporları birlikte (tür rozeti): **Benim** / **Paylaşılan**. İşlemler: **Çalıştır** (aynı sonuç bloğu; göreli dönem çalıştırıldığı güne göre; AI'sız), **Yeniden adlandır**, **Paylaş** / paylaşımı kaldır, **Sil** (yalnızca sahibi), tasarım raporunda **Tasarımda düzenle**. Kişi başı en çok 100 kayıtlı rapor. Kayıtlı raporun zamanlanmış e-postası henüz yoktur (devir notu).

## Gün kapanış

**Nerede:** Ön büro grubu → Gün kapanış; **Kapanış** `/gun-kapanis`, **Geçmiş** `/gun-kapanis/gecmis`. Görüntüleme izni (durumu görür) ve **günü kapatma** izni (ön büro ve müdür varsayılan).

### Sihirbaz

Ekran "Gece görevlisi günü adım adım kapatır" başlığıyla açılır; kapatma yetkiniz yoksa "yalnızca durumu görüyorsunuz" bilgisi çıkar. Beş adım; ilk dördü **önizleme**dir, hiçbir şey yazmaz:

1. **Gelmeyenler** — bugün girişi olup gelmeyen rezervasyonlar (kod, misafir, oda tipi, tutar).
2. **Oda ücretleri** — içeride olan konaklamalar ve bu gece basılacak ücretler (iş günü gösterilir).
3. **Kasa sayımı** — her ödeme yöntemi için "beklenen" (sistemden) ve **sayılan** (siz girersiniz): "Nakit — beklenen 12.450,00".
4. **Fark** — yöntem bazında beklenen / sayılan / fark.
5. **Günü kapat** — "Gelmeyen ücretini uygulama" seçeneği, **Devir notu** (isteğe bağlı, devralan vardiyaya), uyarı: "Gün kapatılınca iş günü ilerler ve bu işlem geri alınamaz."

"Kapat" tek işlemde: gelmeyenleri işaretler → gecenin oda ücretlerini basar → günlük özeti (doluluk, oda geliri, ADR, RevPAR, tahsilat) yazar → vardiya raporunu kaydeder → günü kapatır → "gün kapandı" olayını yayınlar → iş gününü ilerletir. Ekran "Gün kapatıldı — 24.11.2026 kapanışı tamamlandı; iş günü ilerledi" ve günlük özeti gösterir.

### Kurallar

- İki görevli aynı anda kapatamaz: ilk "Başlat" günü "sürüyor" yapar.
- Takvimden ileri gün kapatılamaz ("DAY_NOT_ARRIVED"); aynı gün iki kez kapatılamaz ("ALREADY_CLOSED").
- Her adım idempotent: oda ücreti gece anahtarıyla bir kez basılır; gelmedi tek tek işaretlenir. Kapanış yarıda kalırsa yeniden çalıştırmak çift kayıt üretmez.
- Kapanışla dolu odaların kat hizmeti durumu "kirli" olur; ertesi sabahın konaklayan temizliği (10 dakikalık iş) buradan beslenir.
- Gelmedi işaretlenen rezervasyonlar geçmiş doluluğu ve tahmin örneklerini kendiliğinden düzeltir.

### Geçmiş

Kapanışlar sayfalı listelenir: gün, kapatan, kapanış anı, özet göstergeler, kasa farkı. Detayda günlük özet ve **vardiya devir raporu PDF** (yöntem bazında sayım, fark, devir notu).

**Örnek:** Gece görevlisi Burak 23:55'te sihirbazı açtı. Gelmeyenler: 2 rezervasyon (biri acente garantili; iptal politikası ücreti 1 gece). Oda ücretleri: 61 içeride konaklama. Kasa: nakit beklenen 12.450, sayılan 12.400 (−50); kart beklenen 38.200, sayılan 38.200. Devir notu: "305 misafiri sabah 06:00 taksi istedi." Kapat. 00:02'de iş günü 25 Kasım oldu; Panel'deki gelecekler listesi yeni güne döndü; folyo aktörü 61 oda ücretini bastı; 24 Kasım'ın özeti raporlara ve bütçe gerçekleşenine düştü. Sabah müdür Geçmiş'ten PDF'i açıp −50 TL farkı gördü.

## Paketim ve modüller

**Nerede:** Ayarlar → **Paketim** (`/ayarlar/paketim`). Yönetici Ayarlar sekmelerinin arasında görür; müdür ve muhasebe rolleri (ayarları görüntüleme izni olanlar) yan menüde ayrı bir **Paketim** maddesi görür. Zildeki "Paket ve lisans" uyarısına tıklamak da bu sayfayı açar. **Kim görür:** "Ayarları görüntüle" izni olan herkes. Ekran **salt okunurdur**: paket ve modülleri otel değil FlexAI ekibi (platform) yönetir. Fiyat, ücret ya da teklif bilgisi hiçbir yerde yoktur; paket yalnız "hangi modüller açık" demektir.

### Modül nedir, paket nedir
- **Modül:** ayrı açılıp kapanabilen özellik grubu (Restoran POS, Spa, Genel muhasebe, KBS, Kanal yönetimi...). Her modülün katalogda adı, açıklaması, bağımlılığı, menüleri, uçları ve otomatik çalışan aktörleri yazılıdır.
- **Çekirdek modüller** her otelde her zaman açıktır ve paketten çıkarılamaz: ayarlar ve fiyat planları, kullanıcı / roller, odalar ve oda planı, rezervasyon, ön büro, folyo / ödeme / kasa, gün kapanışı, bildirim merkezi, onaylar, aktivite ve denetim, aktör paneli ve görevler, günlük panel, misafir kartı. Paketim'de bunların yanında "Temel (her pakette)" yazar.
- **Paket:** hazır bir modül listesi (örnek adlar: Başlangıç, Standart, Tam paket). Otele bir paket verilir; üstüne **ek modül** eklenebilir ya da paketten bir modül **çıkarılabilir**. Otelin gördüğü liste her zaman şudur: çekirdek + paketin modülleri + ek modüller − çıkarılanlar.
- **Tam paket (FULL):** katalogdaki her modül, ileride eklenenler dahil. Canlıdaki tüm oteller göçle bu pakete bağlandı; yani kimse bir şey kaybetmedi.
- **Bağımlılık:** bazı modüller başkasına dayanır (Genel muhasebe → Ön muhasebe, Satın alma → Stok, Acente primi → Acente, İK → Personel ve bordro, Online rezervasyon motoru → WhatsApp / web chat). Bağımlılığı eksik modül lisanslanamaz; başkasının dayandığı modül çıkarılamaz.

### Paketim ekranının okunuşu
Sayfa yukarıdan aşağı dört parçadır.

1. **Uyarı şeridi (varsa).** Paketin bitişine 7 gün ya da daha az kaldıysa sarı "Paket süresi bitmek üzere" kutusu bitiş tarihini yazar. Süre dolduysa, paket askıdaysa ya da iptal edildiyse kırmızı bir kutu "yalnız temel modüller kullanılabilir" der ve ne yapılacağını söyler.
2. **Paket özeti kartı.** Dört alan: **Paket** (adı; hiç paket yoksa "Paket tanımlı değil"), **Durum** rozeti, **Başlangıç** ve **Bitiş** (denemedeyse "Deneme bitişi"). Bitişin yanında parantez içinde kalan gün yazar: "(12 gün kaldı)", "(bugün bitiyor)" ya da "(3 gün önce bitti)". Bitiş tarihi yoksa "Süresiz" yazar.
3. **İki sayaç ve iletişim notu.** "Açık modül: 18 — toplam 41 seçmeli modülden" ve "Temel modül: 13". Altındaki mavi kutu şunu söyler: paket değişikliği için FlexAI ile iletişime geçin; kapalı modülün verisi silinmez.
4. **Kategorilere göre modül listesi.** Her satır modülün adını, bir cümlelik açıklamasını ve sağda durumunu gösterir:
   - yeşil tikli, **"Pakette var"** rozeti: modül açık;
   - **"Temel (her pakette)"** rozeti: çekirdek modül;
   - soluk, kilitli simgeli, **"Paketinizde yok"** rozeti: modül kapalı; menüde görünmez, uçları 403 döner;
   - bağımlılığı olan modülün altında küçük bir satır: "Genel muhasebe ve e-Defter için Ön muhasebe gerekir". Bu modülü açtırmak istiyorsanız FlexAI'ye bağımlılığıyla birlikte söyleyin.

**Durum rozetleri:**

| Rozet | Anlamı | Otel ne kullanır |
| --- | --- | --- |
| Deneme | Deneme süresi içinde; bitiş tarihi var | Paketin tüm modülleri |
| Aktif | Dönem içinde (bitiş boşsa süresiz) | Paketin tüm modülleri |
| Askıda | FlexAI aboneliği durdurdu | Yalnız temel modüller |
| İptal | Abonelik kapatıldı | Yalnız temel modüller |
| Süresi doldu | Deneme ya da dönem bitti | Yalnız temel modüller |
| Henüz başlamadı | Başlangıç tarihi gelecekte | Yalnız temel modüller |
| Sınırsız (eski kayıt) | Otelde abonelik kaydı yok | Her modül (eski kurulumların davranışı) |

**Örnek 1 — deneme bitmek üzere.** Otelin paketi "Standart", durum **Deneme**, bitiş 10 Aralık 2026, bugün 7 Aralık. Paketim sarı uyarıyı gösterir: "Bitiş tarihi 10 Aralık 2026". Özet kartında "Deneme bitişi: 10 Aralık 2026 (3 gün kaldı)" yazar. Aynı gün ayar yöneticisinin ziline "Paket ve lisans" uyarısı da düşmüştür (7, 3 ve 1 gün kala birer kez). Müdür FlexAI ile görüşür; ekip aboneliği Aktif'e çevirip bitişi uzatır. Sayfa yenilenince uyarı kaybolur.

**Örnek 2 — menüden kaybolan modül.** Resepsiyon sorumlusu "Spa menüsü gitti" diyor. Müdür Paketim'i açar, Operasyon grubunda Spa ve spor salonu satırının soluk ve "Paketinizde yok" olduğunu görür. Paket yönetiminde değişiklik olmuş; modülü yeniden açtırmak için FlexAI'yi arar. Spa'nın eski randevuları ve üyelikleri silinmemiştir, modül açılınca olduğu gibi geri gelir.

**Örnek 3 — "yok" olan, ama bağımlılığı eksik modül.** Paketim'de "Genel muhasebe ve e-Defter" soluk, altında "Genel muhasebe ve e-Defter için Ön muhasebe gerekir" yazıyor; Ön muhasebe de soluk. Muhasebeci iki modülün birlikte açılması gerektiğini FlexAI'ye iletir; platform ekranı ikisini birlikte ekler (bağımlılığı unutulan modül kaydedilemez).

### Bir modül pakette yoksa ne olur
- **Menü:** modülün maddesi ve sekmeleri **görünmez** (çekirdek her zaman görünür). Oturumunuz açıkken lisans değişirse menü en geç bir sonraki oturum yenilemesinde (en çok 15 dakika) ya da yeniden girişte güncellenir.
- **API:** modülün uçları "**Bu özellik paketinizde yok: Modül adı**" mesajıyla, 403 ve `MODULE_NOT_LICENSED` koduyla döner; misafire açık bağlantılar (QR menü, oda servisi, portal, anket, ödeme sayfası, rezervasyon widget'ı) da aynı şekilde kapanır. Diğer modüller bozulmaz.
- **Aktörler ve otomatik işler:** modülün aktörü (ör. restoran aktörü, KBS aktörü) o otelin olaylarını **hiç almaz**; "aktör kapalı" durumundan farkı: personele **manuel görev düşmez**, çünkü iş o otelde tanımlı değildir. Zamanlanmış işler (hatırlatma, aylık dönem, garanti zili...) o oteli atlar.
- **Kayıtlı veri** silinmez: modül yeniden açılınca olduğu gibi geri gelir.

### Deneme ve süre bitişi
- Abonelik **Deneme**, **Aktif**, **Askıda** ya da **İptal** olabilir; deneme ve dönemin bir bitiş tarihi vardır (aktif abonelik süresiz de olabilir).
- Bitişe **7, 3 ve 1 gün** kala ve bitince ayar yöneticisinin ziline "Paket ve lisans" uyarısı düşer (her eşik için bir kez). Askıya alınınca da zil çalar. Zil uyarısına tıklayınca Paketim açılır.
- Süre bitince ya da askıya alınınca yalnız **çekirdek modüller** kullanılabilir; modülleri geri açmak için FlexAI ekibi aboneliği yeniler.
- Aboneliği hiç tanımlanmamış otel **sınırsızdır** (eski kurulumlar bu şekilde çalışmaya devam eder); Paketim'de "Sınırsız (eski kayıt)" yazar.

### Kullanım ölçümü
Platform ekibi her otel için ay bazında **oda sayısı, etkin kullanıcı** (son 30 günde oturum açmış, pasife alınmamış), **AI harcaması, SMS ve WhatsApp adedi**ni görür; rakamlar yalnız bilgi içindir, fiyat hesaplanmaz. Bu rakamlar otel ekranlarında gösterilmez.

### Sık sorulanlar
**Bir menü maddesi kayboldu.** Muhtemelen modülün aboneliğiniz dışında kalması ya da sürenin bitmesidir; Ayarlar → Paketim (ya da zildeki uyarı) durumu söyler. Yetkiniz de olmayabilir (Roller & İzinler).

**"Bu özellik paketinizde yok" görüyorum.** İlgili modül lisansta açık değil. Yöneticiniz FlexAI ekibiyle görüşerek modülü ekletebilir.

**Modül kapandı, verilerim kayboldu mu?** Hayır; yalnız erişim kapanır, veri yerinde durur.

**Neden bazı modüller birlikte geliyor?** Bağımlılık: ör. Genel muhasebe, Ön muhasebe olmadan çalışamaz.

**Paketim'i neden değiştiremiyorum?** Sayfa salt okunurdur; paketi yalnız FlexAI ekibi platform alanından değiştirir.

**Paketim menüde yok.** "Ayarları görüntüle" izniniz yoktur; yöneticiden Roller & İzinler'den istenir.

## Platform (FlexAI ekibi)

Bu bölüm otel personeli için değil, FlexAI ekibinin paket ve abonelik işleri içindir. Platform alanı otel girişinden **tamamen ayrıdır**: ayrı adres (`/platform/giris`), ayrı kullanıcı tablosu, ayrı token. Otel menüsünde platforma giden hiçbir bağlantı yoktur; otel hesabı platformda, platform hesabı otel ekranlarında geçmez. Her iki yönde de yanlış kimlikle gelen istek reddedilir.

### İlk platform kullanıcısı nasıl açılır
Kendi kendine kayıt yoktur. Kullanıcı yalnız sunucuda betikle açılır:

1. Sunucuda `hotel/backend` klasörüne girin.
2. Şifreyi ortam değişkeniyle verin (komut satırına yazmayın; kabuk geçmişine düşer) ve betiği çalıştırın: `PLATFORM_USER_PASSWORD=... node --env-file-if-exists=../../.env scripts/create-platform-user.mjs ekip@flexai.example "Ad Soyad"` (örnekteki şifre alanını kendi güvenli şifrenizle doldurun; bu kılavuzda şifre yazılmaz). Değişken verilmezse betik şifreyi ekrana basmadan iki kez sorar.
3. Şifre en az 12 karakter olmalıdır. Veritabanına yalnız bcrypt özeti yazılır.
4. Şifre unutulursa aynı betik `--reset` ile yeniden çalıştırılır. Telefonunu **ve** yedek kodlarını kaybeden kişi için `--reset-2fa` kullanılır; kişi bir sonraki girişinde iki adımlı girişi yeniden kurar.
5. Girişte arka arkaya 5 yanlış şifre hesabı kilitler (1, 2, 4... dakika, en çok 60); IP başına dakikada 5 deneme sınırı da vardır.

### Giriş ve oturum
- Adres: `/platform/giris`. E-posta ve şifre girilir, ardından telefondaki **6 haneli kod** sorulur.
- **İki adımlı giriş platform hesabında zorunludur**, süre tanınmaz ve kapatılamaz: kurmamış kişi girişten sonra yalnız kurulum ekranını görür. Yedek kodlarınızı saklamadan ekran kapanmaz. (Sunucuda `SETTINGS_SECRET_KEY` yoksa kurulum yapılamaz; bu sunucudan otellere destek girişi de yapılamaz.)
- **Hesabım** (`/platform/hesabim`): telefon değiştirme, yeni yedek kod, şifre değiştirme. Şifre ya da telefon değişince öteki cihazlardaki platform oturumları kapanır.
- Oturum **4 saat** sürer ve yenilenmez; token yalnız o sekmede tutulur (sekme kapanınca biter). Süre dolunca ya da bir istek 401 dönerse sayfa giriş ekranına döner ve "oturumunuz sona erdi" notu çıkar; giriş yapınca kaldığınız sayfaya dönersiniz.
- Üst çubukta Oteller, Paketler, Demo talepleri, Katalog, Sistem sağlığı, Hesabım bağlantıları, dil seçici (TR / EN) ve Çıkış vardır.

### Oteller (`/platform/oteller`)
Tüm otellerin listesi. Üstte **arama** (otel adı ya da kodu) ve **durum süzgeci** (Hepsi, Deneme, Aktif, Askıda, İptal, Sınırsız eski kayıt) bulunur. Sütunlar: Otel (ad + kod), Paket, Durum rozeti, Bitiş (tarih + kalan gün), Açık modül sayısı (çekirdek dahil) ve Son kullanım (oda, etkin kullanıcı, AI harcaması, SMS, WhatsApp; düz rakamlar). Liste 30'ar kayıt gelir; altındaki "Daha fazla göster" sonrakini yükler. Otelin adına tıklayınca ayrıntı açılır.

### Otel ayrıntısı (`/platform/oteller/:id`)
Yukarıdan aşağı:
1. **Mevcut durum:** paket, bitiş, açık modül sayısı, son değişikliği kim ne zaman yaptı. Abonelik kaydı olmayan otelde "Bu otelde abonelik kaydı yok: tüm modüller sınırsız açık" notu çıkar ve form **Tam paket** seçili başlar; olduğu gibi kaydetmek hiçbir şeyi değiştirmez.
2. **Abonelik formu:** Paket (yok seçeneği dahil), Durum (Deneme / Aktif / Askıda / İptal), Deneme bitişi (Deneme'de zorunlu), Geçerlilik başlangıcı ve bitişi, iç Not. Yalnız gün verilen bitiş o günün sonudur. Aktif abonelikte bitiş boş bırakılırsa süresizdir.
3. **Modüller:** kategorilere göre onay kutuları. Paketi değiştirince işaretler paketin modüllerine döner. Sonra tek tek açıp kapatabilirsiniz; paketten farkı otomatik olarak **Ek modüller** ve **Çıkarılan modüller** satırlarında listelenir ve satırlarda "Ek (pakette yok)" / "Paketten çıkarıldı" rozeti çıkar. Bir modülü işaretleyince bağımlılıkları da işaretlenir ve bir bilgi kutusu bunu söyler; bir modülü kaldırınca ona dayananlar da kalkar ve sarı bir uyarı hangileri olduğunu yazar.
4. **Etkin modül önizlemesi:** bu ayarla otelin göreceği modüllerin tam listesi (çekirdek gri, diğerleri yeşil rozet).
5. **Kullanım:** son 6 ayın tablosu (ay, oda, etkin kullanıcı, AI harcaması, SMS, WhatsApp, hesaplanma zamanı) ve **Yeniden hesapla** düğmesi: bulunan ayı hemen yeniden ölçer (normalde 6 saatte bir otomatik ölçülür). Para birimi ya da fiyat yoktur.
6. **Kaydet:** altındaki not, her kaydın denetim kaydına (kim, ne zaman, önce / sonra) yazıldığını hatırlatır.

**Destek erişimi** kartı (Mevcut durum'un hemen altında): otelin panelini görmek için sebebi yazıp **İstek gönder** dersiniz. Otel yöneticisi onaylayınca kart kendiliğinden yenilenir ve **Paneli aç** çıkar; panel aynı sekmede, üstünde siyah bir şeritle açılır. Şeritte otelin adı, kalan dakika, **Platforma dön** (erişim açık kalır) ve **Desteği bitir** vardır. Aynı otelde aynı anda tek açık isteğiniz olabilir. Sebebi otelin anlayacağı dille yazın: yönetici onu okuyup karar verir. Aynı tarayıcıda açık bir otel oturumunuz varsa o etkilenmez.

**Onay penceresi.** Şu kayıtlar önce otelin neyi kaybedeceğini listeleyen bir onay ister: oteli **Askıya almak ya da İptal etmek** (otel çekirdek dışındaki tüm modülleri kaybeder; liste hepsini sayar) ve şu an tam lisanslı bir otelden (etkin, deneme ya da eski kayıt) **modül çıkarmak**. Pencerede "Modüllerin verisi silinmez" yazar; "Yine de kaydet" ile devam edilir. Modül eklemek ya da zaten askıdaki oteli düzenlemek onay istemez.

**Hata geri bildirimi.** Bağımlılığı eksik bir seçim kaydedilemez: sunucu 422 döner, formda "Modül seçimi kaydedilemedi" kutusu sorunları listeler ve ilgili modülün satırının altında kırmızı mesaj çıkar (ör. "Genel muhasebe ve e-Defter için önce şu modül(ler) gerekli: Ön muhasebe"). Çekirdek modül çıkarılamaz.

### Paketler (`/platform/paketler`)
Paket listesi: ad, anahtar, modül sayısı, kaç otelin kullandığı, rozetler (Tam paket, Satışta / Pasif, Herkese açık). **Yeni paket** ya da satırdaki **Düzenle** bir pencere açar:
- **Anahtar** (yalnız yeni pakette; büyük harf, rakam, tire, alt çizgi; 2–40 karakter; örnek `STANDART`), **Ad**, **Açıklama**.
- **Satışta** işareti kapatılırsa paket yeni otellere verilemez; mevcut oteller etkilenmez. **Herkese açık** işareti ileride kurulum sihirbazında listelenmesi içindir.
- **Modül listesi:** kategorilere göre onay kutuları. Bir modülü işaretlemek **bağımlılıklarını da ekler** (bilgi kutusu söyler); bir modülü kaldırmak ona **dayananları da kaldırır** (sarı uyarı hangilerini kaldırdığını yazar). Çekirdek modüller listelenmez, her pakette vardır.
- Paketi kullanan otelleri modül kaybettirecek bir değişiklik onay ister ve kaç otelin hangi modülleri kaybedeceğini yazar. Kayıttan sonra paketi kullanan her otelin lisansı güncellenir ve "N otelin lisansı güncellendi" bilgisi çıkar. Değişiklik bir oteli geçersiz hâle getiriyorsa kaydedilmez.
- **Tam paket (FULL)** salt okunurdur (Görüntüle): bütün modülleri içerir, değiştirilemez.

### Katalog (`/platform/katalog`)
Salt okunur modül tablosu: numara, ad ve anahtar, açıklama, kategori, tür (Çekirdek / Seçmeli, tesis türüne özel ise türü), bağımlılıklar, kapsam özeti (menü, aktör, uç öneki, izin grubu sayıları). Üstteki kutu ad, anahtar ya da numaraya göre süzer. Katalog kodda tutulur ve sürümlüdür; yeni modül eklemek yazılım değişikliğidir, bu ekrandan yapılmaz.

### Sistem sağlığı (`/platform/sistem`)
Sunucudaki yedeklerin durumu (modül 70). Dört kart, her birinde seviye rozeti (**Sağlıklı** / **Uyarı** / **Kritik**), kısa açıklama ve ayrıntılar; sayfa dakikada bir kendini yeniler, üstteki rozet en kötü kartın seviyesidir.

| Kart | Ne gösterir | Uyarı / kritik ne zaman |
|---|---|---|
| **Gecelik tam yedek** | Son yedeğin zamanı (her gece 03:15, İstanbul saati), toplam boyut, saklanan tam yedek sayısı, saklama (35 gün) | Son yedek başarısızsa (sebep kırmızı kutuda), hiç alınmadıysa ya da 26 saatten eskiyse **Kritik** |
| **WAL arşivi** | Arşiv açık mı, son arşivlenen parçanın zamanı, bekleyen parça, başarısız deneme sayısı ve zamanı. Değişiklikler en geç 15 dakikada bir arşivlenir: veri kaybı en fazla 15 dakika | Arşiv kapalıysa ya da son deneme başarısızsa **Kritik**; bekleyen parça varken 20 dakikadır arşivlenmediyse **Uyarı**. Yazma yoksa (gece) arşivlenecek parça da yoktur, uyarı çıkmaz |
| **Geri yükleme tatbikatı** | Her ayın 1'inde 04:30 en yeni yedek geçici bir veritabanında açılır, tablolar canlıyla karşılaştırılır: son tatbikat zamanı, açılan yedek, kurtarma süresi, canlıdan ne kadar geride | Hiç yapılmadıysa ya da 35 günden eskiyse **Uyarı**; açılamadıysa ya da tutarsızsa **Kritik** |
| **Yedek diski** | Boş alan (yüzde ve boyut) | %15'in altında **Uyarı**, %5'in altında **Kritik** |

- Bir kart Uyarı ya da Kritik'e geçince **aktif platform kullanıcılarına e-posta** gider (platform e-posta ayarı gerekir: `PLATFORM_SMTP_URL`, `PLATFORM_MAIL_FROM`). Aynı sorun sürerse günde bir hatırlatılır; düzelince "yeniden sağlıklı" postası gelir. Kontrol 15 dakikada birdir.
- Sarı "Yedekler aynı sunucuda" kutusu kalıcıdır: yedekler yanlış silme, bozulma ve hatalı yayına karşı korur, sunucunun tamamen kaybına karşı korumaz. Yedek klasörünün ve şifre anahtarının sunucu dışında bir kopyası tutulmalıdır.
- Geliştirme ortamında yedek düzeni kurulu olmadığından ekran "Kurulu değil" der; alarm gitmez.
- Geri yükleme adımları (tek kayıt, belirli bir ana dönüş, sunucu kaybı): depoda `docs/FELAKET-KURTARMA.md`.

### Bir otele paket ya da deneme vermek — adım adım
**Örnek: yeni otele 14 günlük deneme.**
1. Oteller → otelin adına tıklayın.
2. Paket: "Standart"; Durum: **Deneme**; Deneme bitişi: bugünden 14 gün sonrası (ör. 17 Aralık 2026); Geçerlilik tarihlerini boş bırakın.
3. Modüller bölümünde paketin modülleri işaretli gelir. Deneme için Spa'yı da göstermek istiyorsanız Spa ve spor salonu'nu işaretleyin: "Ek modüller: Spa ve spor salonu" satırı belirir.
4. Etkin modül önizlemesini kontrol edin, Kaydet. Otelin menüsü bir sonraki oturum yenilemesinde (en çok 15 dakika) ya da yeniden girişte güncellenir; API etkisi anındadır.
5. Otelin ayar yöneticisi Paketim'de "Deneme" rozetini ve "Deneme bitişi: 17 Aralık 2026 (14 gün kaldı)" satırını görür.

**Örnek: denemeyi aktif aboneliğe çevirmek.** Aynı otel → Durum **Aktif**; Geçerlilik başlangıcı 17 Aralık 2026, bitişi 16 Aralık 2027 (ya da boş = süresiz) → Kaydet. Bitiş yaklaşınca ziller 7, 3, 1 gün kala çalar.

**Örnek: ödemesini aksatan oteli askıya almak.** Otel → Durum **Askıda** → Kaydet. Onay penceresi otelin kaybedeceği tüm modülleri listeler; "Yine de kaydet". Otel yalnız çekirdek modülleri kullanır; ayar yöneticisinin ziline anında uyarı düşer; Paketim kırmızı "Paket askıda" kutusunu gösterir. Geri açmak için aynı ekranda Durum'u Aktif yapıp kaydedin; modüllerin verisi yerindedir.

**Örnek: bir otelden tek modül çıkarmak.** Otel → Modüller → "Marina"yı kaldırın (ona dayanan modül varsa onlar da kalkar ve uyarı çıkar) → "Çıkarılan modüller: Marina" satırı belirir → Kaydet → onay penceresi "Marina"yı listeler → Yine de kaydet.

### Otel bir modülü kaybedince ne görür
- Menüdeki maddeler ve sekmeler (ör. Spa, Marina) kaybolur; ayarlarda ilgili sekmeler (AI asistanı, Dinamik fiyat gibi) de çıkmaz.
- Modülün sayfalarına doğrudan adresle girmek ya da API çağırmak "**Bu özellik paketinizde yok: Marina**" (403) döner; misafire açık sayfalar (QR menü, portal, anket, ödeme linki) aynı şekilde kapanır.
- Modülün aktörü o otelin olaylarını almaz, personele manuel görev düşmez; zamanlanmış işleri o oteli atlar.
- Paketim'de modül soluk ve "Paketinizde yok" yazar. Ayar yöneticisi, askı / iptal / süre bitişinde zilde uyarı alır. Kayıtlı veri silinmez.
- Modül yeniden açılınca (aynı ekrandan) her şey eski hâlinde geri gelir.

## Kurulum sihirbazı

**Nerede:** `/kurulum`. Tesis henüz kurulmadıysa Panel'in üstünde "Kurulum bekliyor" bildirimi çıkar ve oradaki bağlantı sihirbazı açar. Ayarları yönetme izni ister (Yönetici).

**Ne yapar:** Oda tipi ve odası olmayan **boş** bir tesisi birkaç adımda kurar: tesis türü → bilgiler → odalar → sezonlar → kullanıcılar → modüller → özet. Seçtiğiniz tür (butik otel, şehir oteli, resort, öğrenci yurdu, marina, apart) oda tiplerini, örnek fiyatları, sezonları, vergiyi ve önerilen modülleri hazır doldurur; her adımda değiştirirsiniz. Her adım sunucuya kaydedilir: sayfayı kapatıp sonra açarsanız kaldığınız adımdan devam edersiniz.

### Adım adım

1. **Tesis türü:** kartlardan birini seçin ve **Kaydet ve devam et**'e basın. Sonradan türü değiştirirseniz modül seçimi sıfırlanır.
2. **Bilgiler:** tesis adı, adres, telefon, e-posta, saat dilimi, para birimi (3 harfli kod), giriş ve çıkış saati. Tesis kodu burada değişmez. Tesisin mevcut bilgileri (ör. zincirden açılan otelin adı ve para birimi) dolu gelir.
3. **Odalar:** şablondaki oda tiplerini kendi tipinize ve fiyatınıza göre düzenleyin; sonra oda gruplarını girin. Her satır bir oda tipine bağlı numara aralığıdır: `101-120, 205` yazarsanız 21 oda kurulur. Kat, numaranın yüzler basamağından çıkar (101 → 1. kat); farklıysa "Kat" kutusuna yazın. `A101-A110` ve `001-020` biçimleri de çalışır. Altta toplam oda sayısı canlı görünür. Oda listeniz Excel'deyse **Excel'den yapıştır** kutusuna kopyalayın: her satır `oda numarası`, `oda tipi kodu`, (isteğe bağlı) `kat`; ilk satır başlıksa atlanır; hatalar satır numarasıyla söylenir. Yapıştırdığınız liste mevcut oda gruplarının yerine geçer. **Yurt ve marinada** burada yalnız yatak tipleri / bağlama sınıfları ve fiyatları girilir; oda numarası istenmez. Yataklar (kız / erkek / karma oda, 101-A…) **Yurt › Odalar ve yataklar**, bağlama yerleri (iskele, boy, en) **Marina › İskeleler ve yerler** ekranından kurulumdan sonra açılır.
4. **Sezonlar:** ay-gün aralığı (`06-15` → `09-15`) ve çarpan; çarpan taban fiyatla çarpılır (1,4 = %40 zam). Yılı aşan sezon (20 Aralık – 5 Ocak) iki parçaya bölünür. Sezon eklemeden de geçebilirsiniz.
5. **Kullanıcılar (isteğe bağlı):** çalışanların adı, e-postası ve rolü. Her biri için geçici parola üretilir; parolalar kurulum bitince **bir kez** gösterilir (hiçbir yere kaydedilmez, e-postayla gitmez): kopyalayıp kişilere iletin. Kullanıcı yönetme izniniz yoksa adım kapalıdır. E-posta zaten kayıtlıysa kurulum reddedilir.
6. **Modüller:** kullanmak istediklerinizi işaretleyin; bağımlı modül (ör. Online rezervasyon motoru için WhatsApp / web chat) kendiliğinden eklenir, kaldırınca ona bağlılar da kalkar. Paketinizde olmayan modül seçilemez.
7. **Özet:** gözden geçirip **Kurulumu tamamla**'ya basın.

### Arka planda

Kurulum tek seferde uygulanır: bir adım bile hatalıysa hiçbir şey yazılmaz. Otel bilgileri güncellenir, oda tipleri, odalar, sezonlar ve KDV (örnek olarak %10) oluşur; ayar önbellekleri tazelenir. Sihirbaz paketinizi **değiştirmez**: modül seçimi lisansınızın içinde kalır (daha fazlasını FlexAI ekibi açar). Tesiste oda tipi ya da oda varsa sihirbaz çalışmaz ("Bu tesis zaten kurulu"); oturum açıkken siz ya da başkası oda eklerse kurulum reddedilir.

Kurulum bitince sonuç ekranında oluşan oda / tip / sezon sayısı, (varsa) ilk giriş bilgileri ve **Sıradaki adımlar** listesi görünür: fiyatları gözden geçirme, kullanıcıları kontrol etme ve paketinizde olan bağlantılar (KBS, e-Fatura, sanal POS, kanal yöneticisi, donanım).

### Dikkat

- Şablondaki fiyatlar ve vergi oranı **örnektir**; kurulumdan sonra Ayarlar'dan kendi rakamlarınızla değiştirin. Yasal oranları mali müşavirinizle teyit edin.
- Kurulumu iptal ederseniz taslak kapanır; yeni bir oturum başlatabilirsiniz.

**Örnek:** 40 odalı bir butik otel: "Butik otel" şablonu, ad ve saatler, `101-120` Standart + `201-215` Deluxe + `301-305` Süit (`40` oda), Yaz sezonu 1,4, modül önerileri aynen. Beş dakikada oda planı, fiyat ve rezervasyon ekranları kullanıma hazır.

### Demo talepleri (self-servis demo)

**Nerede:** Platform → Demo talepleri, `/platform/demo`. Herkese açık form: pazarlama sitesinde `/demo` (FlexHotel çözüm sayfasındaki **Ücretsiz demo** düğmesi).

**Akış:** Ziyaretçi formu doldurur (ad, e-posta, telefon, tesis adı, tesis türü, oda sayısı aralığı, KVKK onayı). Robot koruması: görünmez tuzak alan + tarayıcıda çözülen kısa iş kanıtı + IP başına günde 3 talep + aynı anda açık demo tavanı (`DEMO_MAX_OPEN`, varsayılan 200). Doğrulama e-postası 24 saat geçerlidir; bağlantıdaki belirteç adres çubuğunda `#` parçasındadır (sunucuya ve Referer'a gitmez) ve bağlantı yalnız düğmeye basınca demoyu kurar (e-posta tarayıcıları bağlantıyı önceden gezse de yanmaz). Aynı IP en çok 2 açık / bekleyen demo tutar: yalıtılmış bir otel (`DEMO-XXXXXX`), seçilen türün şablonu, seçilen aralığa göre 8 / 20 / 40 / 60 oda, bütün modüller (zincir ve açık API hariç), örnek rezervasyonlar ve yönetici hesabı. Yurtta bu sayı **yatak** sayısıdır: odalar yurt ekranının kendi yolundan açılır (2 ve 4 kişilik odalar sırayla, iki oda kız iki oda erkek; kat başına 10 oda). Marinada **bağlama yeri** sayısıdır: her bağlama sınıfına bir iskele (A: 10 m sınıfı, B: 15 m sınıfı), yerler sınıfın ölçüleriyle. Yurt ve marinada örnek rezervasyon açılmaz (konaklama orada dönemlik kayıt / bağlama sözleşmesidir). Demoda en fazla 80 oda olur; yurt yatağı ve bağlama yeri de bu sayıya girer, toplu açılış kotayı aşamaz. Giriş bilgisi sayfada bir kez gösterilir ve e-postayla da gider. Demo süresi 14 gündür (`DEMO_TTL_DAYS`).

**Demoda neler kapalı:** Dış sistem bağlantı ayarları (KBS, sanal POS, e-Fatura, e-Defter, kanal yöneticisi, mesaj kanalları, donanım, açık API, AI ayarları) değiştirilemez (403 `DEMO_RESTRICTED`); bu bağlantılar yalnız test ortamıyla çalışır. Süre bitince giriş ve açık oturumlar kapanır (403 `DEMO_EXPIRED`).

**Satış ekibi ne yapar:** Listeden durum ve süreyi izler. **Süre uzat** (1–60 gün; bitmiş demoyu yeniden açar), **Kapat** (giriş hemen kesilir), **Kalıcıya çevir** (yeni, demo olmayan otel kurulur: ayarlar, oda tipleri, vergiler, sezonlar ve odalar kopyalanır — yurtta odalar ve yatakları, marinada iskeleler ve bağlama yerleri (ölçü ve sayaç numaralarıyla) da —, yönetici oraya taşınır, örnek rezervasyonlar taşınmaz; paket seçilmezse demodaki modül listesi korunur), **Satış kaydı** (talep, `DEMO_SALES_HOTEL_ID` ile gösterilen otelin satış panosuna düşer), **Bağlantıyı üret** (doğrulama e-postası gitmediyse yeni bağlantı üretilir ve yalnız o ekranda gösterilir), **Parola sıfırla** (kişi giriş bilgisini kaybettiyse yeni geçici parola yalnız o ekranda görünür; eski parola ve açık oturumlar geçersiz olur).

**Zamanlanmış bakım (saatlik):** Bitişe 3 ve 1 gün kala hatırlatma e-postası; süre dolunca durum "Süresi doldu"; bitişten (kapatılan demoda kapatma anından) 30 gün sonra kişisel veri anonimleştirilir (kullanıcı e-posta / ad / parola, misafir kartı, rezervasyon notları, denetim izi ve olay günlüğü, otel iletişim bilgisi, satış kaydındaki iletişim, talep kaydı; satırlar silinmez, otel kapanır). Doğrulanmayan talebin kişisel verisi bağlantı süresinden 7 gün sonra silinir.

**Ayarlar (sunucu ortamı):** `PUBLIC_WEB_URL` (doğrulama bağlantısının sitesi), `PANEL_URL` (giriş adresi), `PLATFORM_SMTP_URL` + `PLATFORM_MAIL_FROM` (platform postası; yoksa e-posta GİTMEZ, durum "Posta ayarı yok" görünür ve bağlantı elle iletilir), `DEMO_SIGNUP_ORIGINS` (formun CORS izni), `DEMO_SALES_HOTEL_ID`, `VITE_DEMO_API_URL` (site derlemesinde API adresi).

**Dikkat:** Demo kullanıcısının kendi yazdığı serbest metinler (not alanları) anonimleştirmede silinmez; örnek veri uydurmadır. Sanal POS / SMS / e-posta gibi dış sistemlerde gerçek veri girilmemesi gerektiği demo e-postasında yazar.

## Ekranlar ve izinler özeti

| Ekran | Adres | Görmek için | Değiştirmek için |
| --- | --- | --- | --- |
| Görevler | `/gorevler` | İşin modülüne ait izin (tablo yukarıda) | Aynı izin |
| Onaylar | `/onaylar/bekleyen`, `/onaylar/gecmis` | Onay kuyruğunu görüntüle | Onayla / reddet |
| Fiyat önerileri | `/fiyat-onerileri` | Onay kuyruğunu görüntüle | Onayla / reddet (düzenleme dahil) |
| Bildirimler → Gönderim geçmişi | `/bildirimler/gecmis` | Bildirimleri görüntüle | Tekrar gönder / iptal: bildirim ayarlarını yönet |
| Bildirimler → Şablonlar, Kanallar | `/bildirimler/sablonlar`, `/bildirimler/kanallar` | Bildirim ayarlarını yönet | Aynı |
| Aktivite → Canlı akış, Olaylar | `/aktivite/akis`, `/aktivite/olaylar` | Aktivite akışını görüntüle | — (salt okunur) |
| Aktivite → Denetim kaydı | `/aktivite/denetim` | Denetim kaydını görüntüle | — |
| Excel'den yükle | `/ice-aktar` | Misafir yönet (misafir) / Ayarları yönet (fiyat planı) | Aynı |
| Zincir → Pano, Rapor, Oteller | `/zincir/pano`, `/zincir/rapor`, `/zincir/oteller` | Zinciri görüntüle (her otelde ayrıca) | Zincir kur, otel aç / ekle / çıkar: zinciri yönet (+ o otelde yönetici) |
| Zincir → Kullanıcılar | `/zincir/kullanicilar` | Zincir kullanıcılarını yönet | Aynı + hedef otelde kullanıcıları yönet (yönetici rolü için o otelde yönetici) |
| Aktörler | `/aktorler` | Aktör panelini görüntüle | Aktörleri aç / kapat (varsayılan yalnızca Yönetici) |
| Ayarlar → Paketim | `/ayarlar/paketim` | Ayarları görüntüle (yönetici Ayarlar sekmesinde, müdür / muhasebe ayrı menü maddesinde) | — (salt okunur) |
| Platform (FlexAI ekibi) | `/platform/giris`, `/platform/oteller`, `/platform/paketler`, `/platform/katalog`, `/platform/hesabim` | Ayrı platform kullanıcısı (otel hesabı geçmez) | Aynı kullanıcı; otelin paneli yalnız otelin onayıyla, 2 saat, salt okunur |
| Ayarlar (tüm sekmeler) | `/ayarlar/...` | Menü yalnızca Yönetici; API: ayarları görüntüle | Ayarları yönet; Kullanıcılar: kullanıcıları yönet; Roller: rolleri yönet |
| Raporlar → Gelir, Tasarımcı, Kayıtlı | `/raporlar/gelir`, `/raporlar/tasarim`, `/raporlar/kayitli` | Gelir raporlarını görüntüle (+ kaynağın kendi izni) | Kaydet / paylaş: rapor asistanına soru sor |
| Raporlar → Rapor asistanı | `/raporlar/asistan` | Rapor asistanına soru sor | Aynı |
| Gün kapanış | `/gun-kapanis`, `/gun-kapanis/gecmis` | Gün kapanışını görüntüle | Günü kapat |

## Sık yapılan yönetim işleri — hızlı tarifler

| İş | Adımlar |
| --- | --- |
| Yeni personel hesabı açmak | Ayarlar → Kullanıcılar → Yeni kullanıcı → Ad, E-posta, Rol, Aktif, Şifre (8+) → Kaydet → kişiye şifreyi iletin; girince Hesabım'dan kendi şifresini koyar |
| Ayrılan personeli kapatmak | Ayarlar → Kullanıcılar → kişi → **Pasife al**. Açık oturumları hemen kapanır; izleri kalır. Silme yoktur |
| Bir rolün yetkisini genişletmek | Ayarlar → Roller & İzinler → ilgili kutuyu işaretle → Kaydet → kişiler çıkıp yeniden girsin |
| Oda atamasını elle yürütmek | Aktörler → Oda aktörü → anahtarı kapat → gerekçe → onayla. Yeni rezervasyonlar "Oda atama" görevi olur |
| Kampanya dönemi için şablon değiştirmek | Bildirimler → Şablonlar → olay → kanal → dil → metni düzenle → önizle → Kaydet. Sıradaki eski bildirimler eski metinle gider |
| SMS'leri geceleri durdurmak | Bildirimler → Kanallar → SMS → Sessiz saatler 22:00–08:00 → Kaydet |
| Bekleyen iadeyi onaylamak | Zil → "Onay bekliyor" → detay → gerekçe ve folyoyu kontrol → Onayla (not) |
| Fiyat önerisini değiştirip onaylamak | Fiyat önerileri → öneri → Düzenle (çarpan) → Onayla |
| Yield'i açmak | Ayarlar → Dinamik fiyat → "Kural tabanlı yield açık" → eşikleri gözden geçir → Kaydet. İlk öneriler 6 saat içinde |
| Büyük ödeme eşiği koymak | Ayarlar → Genel parametreler → Ödeme onayı → tutar → Kaydet |
| Misafir listesini toplu yüklemek | Excel'den yükle → Misafir listesi → şablonu indir → doldur → dosya → eşleştir → denetle → içe aktar |
| Aylık doluluk raporunu kaydetmek | Raporlar → Rapor asistanı → "Geçen ayın haftalık doluluğu" → Kaydet → otelle paylaş. Her ay AI'sız yeniden çalışır |
| "Kim değiştirdi" sorusunu cevaplamak | Aktivite → Denetim kaydı → Kayıt türü + kimlik ya da kayıt ekranındaki İşlem zinciri |
| AI'ı geçici kapatmak | Ayarlar → AI asistanı → anahtarı kapat → Kaydet (ya da Aktörler'den niyet / concierge ajanını kapat). Konuşmalar personele düşer |
| Kanal senkronunu sıfırdan eşitlemek | Aktörler → Kanal aktörü → kapat → aç. Açılışta tam eşitleme istenir |

## Yönetici için haftalık kontrol listesi

Sistemin sağlıklı çalıştığını on dakikada doğrulamak için:

1. **Görevler** (`/gorevler`): Açık görev sayısı sıfıra yakın mı? Sürekli aynı modülden görev düşüyorsa (ör. hep "Ön muhasebe") bir tanım eksiktir; görevin açıklamasındaki sebebi okuyun.
2. **Onaylar → Geçmiş**: "Süresi doldu" kararı var mı? Varsa onay yetkilileri zile bakmıyor demektir; yetkili sayısını artırın ya da zil tercihlerini kontrol edin.
3. **Aktörler**: Hepsi açık mı; "son 24 saatte hata" sütununda sıfır dışı var mı? Hata varsa aktör detayındaki son işlerden zincire gidin.
4. **Aktivite → Olaylar → "Yalnızca dağıtılmamış"**: Liste boş olmalı. Doluysa sunucu loglarına bakılmalı.
5. **Aktivite → Canlı akış → Seviye: Sorunlar**: Son haftanın uyarı / hata satırlarını tarayın; tekrar eden bir mesaj varsa kök sebebi çözün.
6. **Bildirimler → Gönderim geçmişi → Başarısız**: Kanal sorunu mu (parola, başlık), adres sorunu mu? Kanal testini çalıştırın.
7. **Aktörler → LLM ajanları kartı**: Günlük bütçe doluyor mu? Doluyorsa ya bütçeyi artırın ya "Konuşma başına günlük cevap" sınırını düşürün.
8. **Gün kapanış → Geçmiş**: Her gün kapatılmış mı? Boşluk varsa iş günü kaymıştır; o günü kapatın (takvimden ileri gün kapatılamaz, sırayla).
9. **Kanallar → senkron logu**: "Kanal senkronu başarısız" uyarısı varsa kanal bağlantısını kontrol edin; gerekiyorsa kanal aktörünü kapatıp açarak tam eşitleme isteyin.
10. **Ayarlar → Roller & İzinler**: Yeni modül geldiyse (güncelleme notunda yazar) yeni izinlerin rollerde doğru dağıldığını kontrol edin; sonradan eklenen izin varsayılanla gelir.

**Örnek:** Pazartesi kontrolünde yönetici Onaylar → Geçmiş'te hafta sonu üç "Süresi doldu" gördü: ikisi fiyat önerisi, biri 1.800 TL iade. Sebep: tek onay yetkilisi müdür izindeydi. Çözüm: muhasebe müdürüne matristen "Onayla / reddet" izni verildi (dört göz kuralı zaten muhasebenin kendi isteğini onaylamasını engeller); iade yeniden açıldı ve aynı gün onaylandı; fiyat önerileri bir sonraki 6 saatlik turda yeniden üretildi.

## Sık sorulanlar

**Görevler ekranı boş ama zil "personele bırakılan iş" diyor.**
Görev başka bir modülün olabilir ve sizin o modüle yetkiniz yoktur; zil uyarısı ise genel bir izne gitmiştir. Uyarıya tıklayın: yetkiniz yoksa "yetkiniz yok" görürsünüz; o modülün yetkilisi görevi görür.

**Onaylar'da "Onayla" düğmesi gri.**
Dört göz kuralı: isteği siz açtınız. Başka bir yetkili onaylamalı; siz yalnızca reddedebilirsiniz. Düğmenin üzerine gelince sebebi yazar.

**Onayın süresi dolmuş, ne oldu?**
İş yapılmadı. Zile "Süresi doldu, yapılmadı" uyarısı gitmiştir; aktivite akışında neden yazılıdır. Gerekiyorsa işi ilgili ekrandan yeniden başlatın (yeni iade isteği, yeni öneri bir sonraki turda).

**Fiyat önerisini düzenleyip onayladım; OTA'da ne zaman görünür?**
Kanal aktörü anında işaretler, gönderim turu 5 saniyede bir çalışır (kanal başına en sık 10 saniye). Kanallar → senkron logunda gönderimi görürsünüz.

**Bildirim "Başarısız" — misafire nasıl ulaşırım?**
Detayda hata kodunu okuyun. Kanal sorunuysa (parola, başlık) Kanallar'da düzeltip test gönderin, sonra bildirimi "Tekrar gönder". Misafir adresi yanlışsa misafir kartını düzeltin; tekrar gönderim güncel adrese gider.

**Şablonu değiştirdim; sıradaki bildirimler yeni metinle mi gider?**
Hayır. Metin kuyruğa girerken dondurulur; sıradakiler eski metinle gider, yeni olaylar yeni metni kullanır. Geçmişte giden metni de aynen görürsünüz.

**Aktörü kapattım, sonra açtım. Aradaki işler yeniden yapılır mı?**
Hayır; onlar manuel görev olarak düştü ve orada kalır. Yalnızca kanal aktörü açılınca tam eşitleme ister.

**Rol matrisinde yöneticiyi kısıtlayabilir miyim?**
Hayır. Yönetici her zaman tüm izinlere sahiptir (kilitlenme koruması). Yeni bir "süper olmayan yönetici" için Müdür rolünü matristen genişletin.

**Rapor asistanı "AI şu an kullanılamıyor" diyor.**
Sunucuda model anahtarı yok, AI ayarlardan kapalı, model seçilmemiş, günlük bütçe dolmuş ya da rapor ajanı panelden kapalı. Gelir raporları ve kayıtlı raporlar AI'sız çalışır; soruyu "Rapor talebi gönder" ile personele iletebilirsiniz.

**Günü yanlışlıkla kapattım; geri alabilir miyim?**
Hayır; kapanış geri alınamaz ve iş günü ilerler. Yanlış "gelmedi" işaretlenen rezervasyonu rezervasyon ekranından geri alın (ücret ters kayıtla düşer); kasa farkı notu için devir raporu kalır.

**Excel yükleme "ya hep ya hiç" — 1.000 satırda 3 hata var, hepsini mi düzeltmeliyim?**
Evet, ya da hatalı 3 satırı dosyadan çıkarıp ayrı yükleyin. Kısmi yükleme bilinçli olarak yoktur: yarım veri, eksik veriden daha kötüdür.

**Ayarlar menüsünü müdür göremiyor; ayarları kim değiştirecek?**
Menü yalnızca Yönetici role açılır. Müdür ayar görüntüleme iznine sahiptir (API düzeyinde) ama düzenleme yetkisi yöneticidedir. Otel isterse bir müdüre Yönetici rolü verir.

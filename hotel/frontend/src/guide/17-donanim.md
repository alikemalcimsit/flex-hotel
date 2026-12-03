# Donanım: kapı kilidi, santral ve POS cihazı

Bu bölüm, FlexHotel'in otelin donanımıyla nasıl konuştuğunu anlatır: **kapı kartı kodlama** (kilit sistemi), **oda telefonu** (santral) ve **POS cihazı** (kartla ödeme). Menüde **Yönetim → Donanım** altında üç sayfa vardır: **Cihazlar** (`/donanim/cihazlar`), **Köprüler** (`/donanim/kopruler`) ve **Komutlar** (`/donanim/komutlar`). Ayrıca check-in penceresinde **Kapı kartı** alanı ve rezervasyon ayrıntısında **Kapı kartı ve telefon** kartı vardır.

Kısaca ne olur:

- Misafir **giriş** yapınca kapı kartı kodlanır (kaç kart, hangi kodlayıcı — resepsiyonist seçer) ve oda telefonu dış aramaya açılır.
- Misafir **oda değiştirince** kart ve hat yeni odaya taşınır.
- Misafir **çıkış** yapınca kartlar geçersiz olur, hat kapanır.
- Bir şey ters giderse **giriş asla engellenmez**: iş sıraya girer, birkaç kez yeniden denenir; olmazsa resepsiyonun önüne **"elle yapılmalı" görevi** düşer ve zil çalar.

Her ekran aynı düzende anlatılır: **nerede bulunur**, **ne yapar**, **adım adım**, **arka planda ne olur**, **dikkat edilecekler**. Bölümün sonunda baştan sona örnekler, doküman bekleyen sistemlerin dürüst listesi ve sık sorulanlar vardır.

## Önce bilinmesi gereken kavramlar

### Cihaz ve sistem

**Cihaz**, otelin donanımının FlexHotel'deki kaydıdır: "Kilit sistemi", "Santral", "Resepsiyon POS'u" gibi. Her cihazın bir **türü** (kapı kilidi, santral, POS cihazı) ve bir **sistemi** vardır (Salto, Asterisk, FIAS arayüzü, Test…). Her türden **tek açık cihaz** olur: girişte kartın hangi kilit sistemine gideceği belirsiz kalmasın diye.

### Köprü

Kilit sunucusu ve santral **otelin kendi ağındadır** (resepsiyonun arkasındaki bilgisayar, sistem odasındaki kutu). FlexHotel ise buluttadır; internetten otelin içindeki bu cihazlara doğrudan ulaşılamaz (ulaşılabilmesi de güvenli olmazdı). Bu yüzden otelde küçük bir program çalışır: **donanım köprüsü**.

```
 Bulut (FlexHotel)                     Otelin ağı
 ┌─────────────────┐   HTTPS (dışarı)  ┌──────────────────┐   TCP (yerel ağ)   ┌─────────────────┐
 │ Komut kuyruğu   │ ◀──────────────── │ Donanım köprüsü  │ ─────────────────▶ │ Kilit sunucusu  │
 │ (kart, hat …)   │ ──────────────── ▶│ (resepsiyon PC)  │ ─────────────────▶ │ Santral         │
 └─────────────────┘   komut / sonuç   └──────────────────┘                    └─────────────────┘
```

Köprü buluta **kendisi bağlanır** (dışarı doğru, normal web trafiği gibi); otelin güvenlik duvarında kapı açmak gerekmez. Her ~25 saniyede bir "bende iş var mı?" diye sorar; yeni bir kart işi sıraya girdiği anda hemen uyandırılır, yani kart birkaç saniye içinde kodlayıcıya ulaşır.

### Komut

Cihaza giden her iş bir **komuttur**: "oda 204 için 2 yeni kart kodla", "oda 204'ün kartlarını iptal et", "dahili 204'ü dış aramaya aç". Komutlar **Komutlar** sayfasında görünür. Yolculuğu: **Sırada → Cihazda → Tamam**; olmazsa **Yapılamadı**; gerek kalmadıysa **İptal**; personel cihazın kendi programından yaptıysa **Elle yapıldı**.

### Yetenek

Her sistem **yapabildiklerini** bildirir: yeni kart, kopya kart, kart iptali, oda taşıma, kart okuma; hat açma, kapatma, taşıma, rahatsız etmeyin, uyandırma, konuşma kaydı; kartla ödeme. FlexHotel bir işi ancak sistem o yeteneği taşıyorsa gönderir. Taşıyamıyorsa eşdeğerini kurar: örneğin Salto'da "kartı yeni odaya taşı" komutu yoktur, bu yüzden oda değişikliğinde **eski odanın kartları iptal edilir ve yeni oda için kart istenir** (misafire yeni kart verilir).

### Sistemlerin dürüst durumu

Her sistemin yanında bir rozet vardır:

| Rozet | Anlamı | Canlıda kullanılır mı |
| --- | --- | --- |
| **Hazır** | Tamamen çalışır. Bugün yalnız **Test** cihazları bu durumda. | Evet |
| **Yazıldı — saha denemesi bekliyor** | Protokolü **herkese açık belgelerden** yazıldı ve sahte sunucularla otomatik test edildi; gerçek donanımla henüz denenmedi. İlk kurulumda yanında teknik ekip olmalı. | Evet (dikkatle) |
| **Doküman bekliyor** | Üretici protokolü yalnız iş ortaklarına veriyor; doküman gelene kadar **adaptör yok**. Listede görünür, kapalı kaydedilebilir ama **açılamaz**. | Hayır |

Uydurma bağlantı yoktur: dokümanı olmayan bir sistem için "çalışıyor gibi" görünen bir şey yazılmadı.

| Tür | Sistem | Durum | Kaynak / not |
| --- | --- | --- | --- |
| Kapı kilidi | Test kilit sistemi | Hazır | Donanım olmadan bütün akış |
| Kapı kilidi | **Salto** (PMS Industry Standard, TCP/IP) | Saha denemesi bekliyor | Salto'nun resmî dokümanı iş ortaklarına verilir; adaptör protokolün herkese açık MIT lisanslı istemcisine göre yazıldı (github.com/bookingexperts/salto). Yeni kart (CN), kopya (CC), çıkış (CO). |
| Kapı kilidi | **FIAS kilit arayüzü** (Oracle / Fidelio uyumlu) | Saha denemesi bekliyor | Oracle'ın herkese açık FIAS 2.20.25 spesifikasyonu: KR (kart), KD (sil), KM (taşı), KZ (oku). Vingcard Visionline, Salto, dormakaba Ambiance, Onity gibi sistemlerde **FIAS / Opera arayüz lisansı** varsa bununla bağlanır. |
| Kapı kilidi | ASSA ABLOY Vingcard Visionline (doğrudan) | Doküman bekliyor | İş ortağı programıyla verilir. Bugün: FIAS arayüzü |
| Kapı kilidi | dormakaba Ambiance / Saflok (doğrudan) | Doküman bekliyor | Üreticiden istenmeli. Bugün: FIAS arayüzü |
| Kapı kilidi | Onity (doğrudan) | Doküman bekliyor | Üreticiden istenmeli. Bugün: FIAS arayüzü |
| Santral | Test santrali | Hazır | Donanım olmadan bütün akış |
| Santral | **Asterisk / FreePBX / Issabel** (AMI) | Saha denemesi bekliyor | Asterisk'in herkese açık AMI belgesi: Login, DBPut / DBDel, Originate. Hat durumu Asterisk veritabanına yazılır; arama planına aşağıdaki kod parçası eklenir. |
| Santral | **FIAS santral arayüzü** (Alcatel-Lucent, Panasonic, Avaya, Yeastar, Grandstream…) | Saha denemesi bekliyor | FIAS 2.20.25: GI / GO / GC (giriş, çıkış, oda taşıma), RE (rahatsız etmeyin, hat sınıfı), WR (uyandırma), santralden PS (konuşma ücreti). |
| Santral | **3CX Otel Modülü** | Saha denemesi bekliyor | 3CX'in belgesine göre Otel Modülü Fidelio uyumlu arayüzü destekler; FIAS santral adaptörüyle bağlanır. |
| Santral | Karel (MS / DS serisi) | Doküman bekliyor | Karel'in otel arayüzü dokümanı herkese açık değil; Karel'den istenmeli. Santralde FIAS varsa bugün FIAS. |
| POS cihazı | Test POS cihazı | Hazır | **POS cihazı (banka / marka) kararı bekliyor**: arayüzde yalnız "kartla ödeme" yeteneği ve bu test cihazı var. Karttan para çekilmez. |

## Köprüler (`/donanim/kopruler`)

**Nerede:** Yönetim → Donanım → **Köprüler**. Görmek `devices.view`, yeni köprü / anahtar / iptal `devices.manage` ister.

**Ne yapar:** Otelin ağındaki köprüleri listeler: adı, durumu (**Henüz bağlanmadı**, **Çevrim içi**, **Çevrim dışı**, **İptal edildi**), son görülme, bilgisayar adı ve IP'si, köprü sürümü, kaç cihazın bu köprüye bağlı olduğu ve anahtarın başı (`fdb_abcd1234_…`).

Köprü son 90 saniyede haber vermediyse **çevrim dışı** sayılır. Cihazı olan bir köprü düşerse yöneticinin ve resepsiyonun ziline **"Donanım köprüsü çevrim dışı"** uyarısı gider (bir kez; köprü dönünce yeniden çevrim içi olur).

### Adım adım: resepsiyon bilgisayarına köprü kurmak

Örnek: Deniz Otel'in kilit sunucusu (Salto) `192.168.1.120` adresinde, santrali (FreePBX) `192.168.1.10` adresinde. Resepsiyondaki Windows bilgisayar (`192.168.1.50`) hep açık.

1. **Donanım → Köprüler → Yeni köprü** deyin, ad yazın ("Resepsiyon PC"), **Oluştur**.
2. Açılan pencerede **anahtar** (`fdb_…`) ve hazır çalıştırma komutları görünür. Anahtar **yalnız bu pencerede** görünür; **Kopyala** deyip güvenli bir yere kaydedin. (Kaybederseniz "Anahtarı yenile" ile yenisini alırsınız; eskisi hemen geçersiz olur.)
3. Resepsiyon bilgisayarına **Node.js 20 ya da üstünü** kurun (nodejs.org → LTS).
4. FlexHotel destek ekibinden aldığınız **`device-bridge`** klasörünü bilgisayara kopyalayın (ör. `C:\FlexHotel\device-bridge`). Klasörün başka bir bağımlılığı yoktur.
5. O klasörde **PowerShell** açın ve penceredeki "Windows (PowerShell)" komutunu yapıştırın:

   ```
   $env:FLEXHOTEL_URL="https://deniz.flexhotel.com.tr/api"; $env:FLEXHOTEL_BRIDGE_TOKEN="fdb_…"; node cli.js
   ```

   Ekranda `FlexHotel donanım köprüsü başladı` satırı çıkar. Köprüler sekmesinde durum birkaç saniye içinde **Çevrim içi** olur; bilgisayar adı ve sürüm görünür.
6. Kalıcı çalışması için: anahtarı ve adresi `kopru.json` dosyasına yazın (pencerede hazır metin var) ve köprüyü `node cli.js kopru.json` ile **Windows Görev Zamanlayıcısı**'na "bilgisayar açılınca, kullanıcı oturum açmasa da çalıştır" olarak ekleyin. Linux'ta aynı komut bir `systemd` hizmeti olarak çalıştırılır (`Restart=always`).

Köprünün günlük satırları JSON olarak ekrana (ya da yönlendirildiği dosyaya) yazılır: hangi komut geldi, sonuç ne oldu, bağlantı neden koptu.

### Anahtarı yenile, iptal et

- **Anahtarı yenile:** yeni anahtar bir kez gösterilir; eski anahtar **hemen** geçersizdir. Köprünün bilgisayarındaki `kopru.json`'u yenisiyle değiştirin. Anahtarın sızdığından şüphelenirseniz yapın.
- **İptal et:** köprü bir daha bağlanamaz (401 alır ve kendini durdurur), komut alamaz. Cihazlarını başka bir köprüye atayın. İptal geri alınmaz; yeni köprü tanımlanır.

### Arka planda

- Köprü yalnız **kendi otelinin** ve **kendisine atanmış** cihazların ayarını alır. Santral şifresi gibi sırlar veritabanında **şifreli** saklanır, ekrana hiç dönmez; yalnız köprüye, anahtarla doğrulanmış bağlantı üzerinden açılmış olarak gider ve köprüde yalnız bellekte tutulur.
- Bir cihazın ayarı değişince köprü bunu bir sonraki turda fark eder ve o cihazın bağlantısını yeniden kurar.
- Köprü kapanırken elinde bir komut kaldıysa (kart beklerken bilgisayar kapandı), komut 5 dakika sonra "sonuç gelmedi" sayılıp yeniden sıraya girer.

## Cihazlar (`/donanim/cihazlar`)

**Nerede:** Yönetim → Donanım → **Cihazlar**. Görmek `devices.view`; ekle / düzenle / sil / **Bağlantıyı test et** `devices.manage` ister.

**Ne yapar:** Her cihaz bir kartta görünür: adı, türü ve sistemi, sistemin rozeti (Hazır / Saha denemesi bekliyor / Doküman bekliyor), bağlantı durumu (**Çevrim içi**, **Çevrim dışı**, **Hata**, **Bilinmiyor**) ve son mesajı, hangi köprüde çalıştığı ("Köprüsüz (sunucuda)" yalnız Test cihazlarında), sırada ve yapılamamış komut sayısı, **Açık / Kapalı**.

### Adım adım: yeni cihaz

1. **Yeni cihaz** deyin.
2. **Cihaz adı** ve **Tür** (kapı kilidi, santral, POS cihazı) seçin. Tür sonradan değiştirilemez.
3. **Sistem** kartlarından otelinizinkini seçin. Her kartta rozet, kısa açıklama ve (varsa) **Kaynak belge** bağlantısı vardır.
4. **Bağlantı bilgileri** sistemin istediği alanlardır (aşağıdaki örneklere bakın). Yıldızlı alanlar zorunludur. Şifre alanı yalnız yazılır: kayıtlıysa "Kayıtlı" rozeti görünür, boş bırakırsanız kayıtlı şifre kalır; **Kayıtlı sırları sil** hepsini siler.
5. **Köprü:** otelin ağındaki sistemler için zorunlu. Test cihazında boş bırakılabilir ("Köprüsüz (sunucuda çalışır)").
6. Kilitte **Girişte varsayılan kart sayısı** (genelde 2) ve **Kodlayıcılar** (kilit sistemindeki kodlayıcının kodu ve ekranda görünecek adı: "1 — Resepsiyon", "2 — Arka ofis"). Santralde **Oda → dahili kalıbı**: oda 204'ün telefonu 204 ise `{room}`, 2204 ise `2{room}`.
7. **Girişte / çıkışta kendiliğinden çalışsın** (varsayılan açık). Kapatırsanız yalnız elle (kart kopyala vb.) komut gider.
8. **Cihaz açık (canlı)** işaretleyip **Kaydet**. Doküman bekleyen sistem açılamaz; aynı türde açık başka cihaz varsa "Bu türde açık bir cihaz zaten var" der.
9. Kartta **Bağlantıyı test et**. Deneme köprüye gönderilir (Test cihazında sunucu çalıştırır); birkaç saniye içinde sonuç kartta görünür: "Bağlantı başarılı — Salto arayüzü 192.168.1.120:8090 hazır (ENQ → ACK)" ya da hatanın kendisi. Sonuç gelmezse (köprü kapalı) deneme sırada kalır; **Komutlar** sayfasında sonucu görürsünüz. Deneme sonucu cihazın durumunu da yazar (başarılı → Çevrim içi, başarısız → Hata).

### Örnek: Salto

Salto ProAccess Space / HAMS'ta otel (PMS) arayüzü TCP/IP olarak açılır ve bir port verilir.

| Alan | Örnek | Açıklama |
| --- | --- | --- |
| Salto sunucusu (IP) | `192.168.1.120` | Salto sunucusunun yerel adresi |
| Port | `8090` | Salto'da PMS arayüzüne verilen port |
| Varsayılan kodlayıcı | `Online Encoder 1` | Salto'daki kodlayıcının adı; girişte başka kodlayıcı seçilebilir |
| Operatör adı | `FlexHotel` | Salto'nun kaydında görünür |
| Kart çıkarma | Kodlayınca çıkar | Kodlayıcı modeline göre |
| Kart bekleme süresi | 45 sn | Personelin kartı kodlayıcıya koyma süresi |
| LRC hesaplama | (boş) | Salto ayarında denetim kapalıysa işaretlenir |

Kodlayıcılar listesine Salto'daki kodlayıcı adlarını yazın: kod `Online Encoder 1`, ad "Resepsiyon"; kod `Online Encoder 2`, ad "Arka ofis".

Salto'nun hata kodları Türkçe gösterilir: "Oda Salto'da tanımlı değil (TD)", "Kart takılması beklenirken süre doldu (ED)", "Kodlayıcı cevap vermiyor (NC)"… Kodlayıcı meşgul / cevap vermiyor gibi **geçici** hatalar kendiliğinden yeniden denenir; oda tanımsız gibi **kalıcı** hatalar hemen "Yapılamadı" olur ve görev açılır.

### Örnek: FIAS kilit arayüzü (ör. Vingcard Visionline, FIAS lisanslı)

FIAS'ta otel yazılımı (PMS) **sunucudur**, kilit sistemi ona **bağlanır**. Köprü bu rolü üstlenir:

| Alan | Örnek | Açıklama |
| --- | --- | --- |
| Köprünün dinleyeceği port | `5010` | Kilit sisteminin FIAS ayarında "PMS adresi = köprü bilgisayarının IP'si (192.168.1.50), port 5010" yazılır |
| Dinleme adresi | `0.0.0.0` | Bilgisayarın bütün ağ kartları |
| İş istasyonu (WS) | `FLEXHOTEL` | Kilit sisteminin kayıtlarında görünür |
| Varsayılan kodlayıcı (KC) | `1` | Kilit sistemindeki kodlayıcı numarası |
| Cevap bekleme | 60 sn | Kart kodlanana kadar beklenir |

Kilit sistemi bağlanınca köprü el sıkışmayı yapar (LS → LD / LR / LA) ve cihazın durumu **Çevrim içi** olur ("FIAS bağlantısı etkin (arayüz DL, sürüm …)"). Kilit sisteminin istediği kayıtlar (LR) dışında kayıt gönderilmez: örneğin kilit sistemi oda taşıma kaydını (KM) istemediyse oda değişikliğinde eski oda silinip yeni oda için kart istenir.

Birden çok kart: ilk kart "yeni" (eski kartları geçersiz kılar), sonrakiler "kopya" olarak ayrı ayrı istenir (spesifikasyonun önerdiği gibi). İkinci kart kodlanamazsa yeniden denenmez (yeniden denemek ilk kartı geçersiz kılardı): "1 / 2 kart kodlandı; kalanlar için Kart kopyala'yı kullanın" görevi açılır.

### Örnek: Asterisk / FreePBX (AMI)

1. FreePBX → Settings → **Asterisk Manager Users**'ta (ya da `/etc/asterisk/manager.conf`) köprü için bir kullanıcı açın; yalnız köprünün bilgisayarından bağlanabilsin:

   ```
   [flexhotel]
   secret = guclu-bir-sifre
   deny = 0.0.0.0/0.0.0.0
   permit = 192.168.1.50/255.255.255.255
   read = system,call
   write = system,call,originate
   ```

2. FlexHotel'de santral cihazı: sistem **Asterisk / FreePBX / Issabel (AMI)**, Santral (IP) `192.168.1.10`, AMI portu `5038`, kullanıcı `flexhotel`, şifre, hat sınıfı `3 — sınırsız`, köprü "Resepsiyon PC". **Bağlantıyı test et** → "AMI bağlantısı başarılı: Asterisk Call Manager/…".
3. Asterisk'te "misafir hattı" diye hazır bir şey yoktur; FlexHotel durumu Asterisk'in veritabanına yazar, **arama planı** okur. FreePBX'te `extensions_custom.conf` dosyasına ekleyin (Admin → Config Edit):

   ```
   ; FlexHotel: dış aramadan önce odanın hattı açık mı?
   [macro-dialout-trunk-predial-hook]
   exten => s,1,Set(ODA=${CALLERID(num)})
    same => n,GotoIf($["${DB_EXISTS(HOTEL/${ODA}/state)}" = "0"]?bitti)
    same => n,GotoIf($["${DB(HOTEL/${ODA}/state)}" = "open"]?bitti)
    same => n,Playback(ss-noservice)
    same => n,Set(PREDIAL_HOOK_RET=BYPASS)
    same => n(bitti),MacroExit()

   ; FlexHotel: uyandırma araması cevaplanınca
   [hotel-wakeup]
   exten => s,1,Answer()
    same => n,Wait(1)
    same => n,Playback(this-is-yr-wakeup-call)
    same => n,Hangup()
   ```

   Personelin dahilileri için `HOTEL/<dahili>/state` anahtarı olmadığından onların aramaları etkilenmez. Kod parçası FreePBX'in "predial hook" düzenine göredir; santralinizin sürümüne göre **sahada uyarlanmalıdır**.

FlexHotel'in yazdığı anahtarlar: `HOTEL/<dahili>/state` (`open` / `closed`), `HOTEL/<dahili>/class` (0 yalnız iç, 1 şehir içi, 2 yurt içi, 3 sınırsız — arama planınızda kullanabilirsiniz), `HOTEL/<dahili>/name`, `HOTEL/<dahili>/lang`; rahatsız etmeyin için FreePBX'in kendi `DND/<dahili>` anahtarı. Uyandırma, saati gelince `Originate` ile (varsayılan kanal `Local/{ext}@from-internal`) yapılır. Konuşma ücretleri (CDR) bu sürümde Asterisk'ten gelmez.

### Örnek: FIAS santral (Alcatel-Lucent, Panasonic, 3CX Otel Modülü, Yeastar…)

Santralin otel arayüzü "PMS = Fidelio / FIAS, TCP/IP" seçilir ve köprünün bilgisayarına (ör. `192.168.1.50`, port `5011`) yönlendirilir. 3CX'te Otel Modülü → PMS türü **Fidelio**. FlexHotel'de sistem **FIAS santral arayüzü** (ya da **3CX Otel Modülü**), köprünün dinleyeceği port `5011`, hat sınıfı.

Girişte santrale GI (oda, misafir adı, dil, hat sınıfı), çıkışta GO, oda değişikliğinde GC (santral "eski oda" alanını istemişse; istemediyse eski odaya GO + yeni odaya GI), rahatsız etmeyinde RE, uyandırmada WR gider. Santral konuşma ücreti (PS) gönderirse köprü hemen onaylar (PA) ve kayıt cihazın günlüğüne "Konuşma kaydı — oda 204" olarak düşer. Cihazda **Telefon ücreti (folyo)** açıksa ücret odadaki misafirin folyosuna kendiliğinden yazılır (bkz. aşağıda "Telefon ücretinin folyoya işlenmesi").

#### Telefon ücretinin folyoya işlenmesi

Donanım → Cihazlar → santrali düzenle → **Telefon ücreti (folyo)**:

- **Konuşma ücretini içerideki misafirin folyosuna işle:** açıkken santralden gelen her ücretli konuşma folyoya "Telefon konuşması (santral)" kaynağıyla, **Diğer** gelir türünde bir kalem olur. Kapalıyken kayıt yalnız günlükte görünür.
- **Dakika ücreti:** santral tutar göndermezse kullanılır; **başlayan her dakika tam sayılır** (1 dk 10 sn → 2 dakika).
- **Kâr payı (%):** santralin tutarına ya da dakika ücretine eklenir (en fazla %300). Kuruş yukarı yuvarlanır.

Örnek: dakika ücreti 2,50, kâr payı %20. Santral tutar göndermeden 1 dk 30 sn'lik bir konuşma bildirirse folyoya `2 × 2,50 × 1,20 = 6,00` yazılır. Santral "1250" (12,50) tutar gönderirse `12,50 × 1,20 = 15,00` yazılır.

Folyodaki satır: `Telefon 02125550000 · 1 dk 30 sn (TEL-204-20261204101530)`. Parantezdeki referans oda + arama zamanıdır: köprü aynı kaydı iki kez gönderse de **folyoya bir kez** yazılır. Cevapsız / süresi 0 konuşma ücret doğurmaz.

Odada konaklayan misafir yoksa (oda boş, misafir çıkmış) ücret yazılmaz; iş **Görevler**'e "Telefon konuşması TEL-… (tutar) folyoya elle işlenecek" başlığıyla düşer. Santralin gönderdiği oda numarası doğrudan oda numarasıyla ya da **Oda → dahili kalıbı**yla (ör. `2{room}` → 2204 = oda 204) eşleştirilir; eşleşmeyen kayıt yalnız günlükte kalır.

### POS cihazı

Arayüzde **kartla ödeme** yeteneği ve **Test POS cihazı** var; banka / marka (Ingenico, Verifone, Beko, Pavo…) seçimi otelin kararını bekliyor. Test cihazı tanımlanabilir ve bağlantısı denenebilir; karttan para çekilmez, folyoya ödeme yazılmaz.

## Girişte kart: check-in penceresi

Otelde açık bir kilit sistemi varsa ve "Girişte / çıkışta kendiliğinden çalışsın" açıksa, check-in penceresinde (Ön büro → Giriş / çıkış → Giriş) **Kart sayısı** ve **Kodlayıcı** alanları çıkar:

- **Kart sayısı:** varsayılan cihazdaki değer (genelde 2). **"Kart verilmeyecek"** (0) seçilirse kilide komut gitmez (ör. misafir dijital anahtar kullanıyor ya da kartı sonra alacak).
- **Kodlayıcı:** resepsiyonistin önündeki kodlayıcı. Kodlayıcı tanımlı değilse cihazın varsayılanı kullanılır.

**Giriş** düğmesine basınca giriş hemen kaydedilir; kart işi ayrıca sıraya girer ve köprü birkaç saniye içinde kodlayıcıya iletir. Kartı kodlayıcıya koyun. Kart kodlanamazsa **giriş geri alınmaz**: iş yeniden denenir, olmazsa görev açılır (aşağıda).

Kart, misafirin odası için **şimdiden çıkış günü + otelin çıkış saatine kadar** geçerli kodlanır (Ayarlar → Otel bilgileri'ndeki çıkış saati). Santral varsa aynı anda oda telefonu dış aramaya açılır (misafirin uyruğuna göre sesli mesaj dili: TR → Türkçe, DE → Almanca, diğerleri çoğunlukla İngilizce).

## İçerideki misafir: Kapı kartı ve telefon kartı

**Nerede:** Rezervasyon ayrıntısı → **Kapı kartı ve telefon** kartı (`devices.view`; açık kilit / santral yoksa görünmez).

**Ne gösterir:** kartın hangi oda için geçerli olduğu ("Kart oda 204 için" / "Geçerli kart yok"), hattın durumu ("Hat açık (oda 204)" / "Hat kapalı"), konaklamanın son komutları ve durumları. Yapılamamış komut varsa kırmızı uyarı ve Komutlar sayfasına bağlantı.

**İşlemler** (misafir içerideyken, `devices.operate`):

- **Kart kopyala / yeniden kodla:**
  - **Kart kopyala** — eski kartlar geçerli kalır (misafir ikinci kart istedi).
  - **Yeniden kodla** — eski kartlar **geçersiz** olur (misafir kartını kaybetti). Sistem yeni kart desteklemiyorsa seçenek görünmez.
  - Kart sayısı ve kodlayıcı seçilir; kart misafirin şu anki odası ve çıkış tarihine göre kodlanır.
- **Rahatsız etmeyin / uyandırma:** rahatsız etmeyin aç / kapat; **Uyandırma kur** (otelin saatiyle gün ve saat). FIAS santrallerinde uyandırma hemen santrale iletilir, santral zamanında arar; Asterisk ve Test'te FlexHotel uyandırma saatinde gönderir. Köprü o sırada kapalıysa ve uyandırma 15 dakikadan fazla gecikirse **çalıştırılmaz** (misafiri öğlen uyandırmayalım) ve görev açılır: misafiri telefonla elle uyandırın.

## Komutlar (`/donanim/komutlar`)

**Nerede:** Yönetim → Donanım → **Komutlar**. Zildeki "elle yapılmalı" uyarısı doğrudan ilgili komutun ayrıntısını açar (`/donanim/komutlar?komut=…`).

**Ne yapar:** Bütün kart ve hat işlerinin listesi. Varsayılan görünüm **Açık olanlar** (sırada, cihazda, yapılamadı). Süzgeçler: durum, cihaz. Sütunlar: zaman, işlem (ve kart sayısı), cihaz, oda ("101 → 103" taşımada), rezervasyon kodu, durum, deneme sayısı, cihazın son cevabı. Zamana tıklamak **ayrıntıyı** açar: misafir, kart / kodlayıcı, uyandırma zamanı, denemeler, hata kodu, cihazın cevabı ve **durum geçmişi** (kim, ne zaman, ne oldu).

| Durum | Anlamı |
| --- | --- |
| **Sırada** | Gönderilmeyi bekliyor (köprü bağlanınca gider; geçici hatadan sonra bir sonraki deneme zamanı ayrıntıda) |
| **Cihazda** | Köprüye gitti, cihazın cevabı bekleniyor (kart kodlayıcıya konuyor) |
| **Tamam** | Cihaz yaptı |
| **Yapılamadı** | Kalıcı hata ya da denemeler bitti; görev açıldı |
| **İptal (gerek kalmadı)** | Cihaza gitmeden gereksiz oldu (ör. kart kodlanmadan giriş geri alındı) ya da personel iptal etti |
| **Elle yapıldı** | Personel işi cihazın kendi programından yaptı |

**Sıralama kuralı:** aynı konaklamanın aynı cihazdaki komutları sırayla gider: "yeni kart" bitmeden "kartları iptal et" gönderilmez. Farklı konaklamalar birbirini beklemez.

**İşlemler** (`devices.operate`):

- **Tekrar dene** (Yapılamadı): komut denemeleri sıfırlanarak yeniden sıraya girer. Başarılı olursa bağlı görev **kendiliğinden kapanır**.
- **Elle yapıldı** (Sırada / Yapılamadı): not zorunlu ("Kart Salto programından elle kodlandı"). Komut bir daha gönderilmez; bağlı görev kapanır.
- **İptal** (Sırada / Yapılamadı): gerek kalmadı; not zorunlu. Bağlı görev "gerek kalmadı" olarak kapanır.

## Arka planda ne olur

### Yeniden deneme

**Geçici** hatalar (köprüye / cihaza ulaşılamadı, kodlayıcı meşgul, cevap gelmedi) **15 saniye, 1 dakika ve 5 dakika** sonra yeniden denenir; dördüncü deneme de olmazsa komut **Yapılamadı** olur. **Kalıcı** hatalar (oda kilit sisteminde tanımsız, istek reddedildi, şifre yanlış) yeniden denenmez, hemen Yapılamadı olur.

### Hata olunca: manuel görev ve zil

Komut Yapılamadı olunca aynı anda:

1. **Görevler** ekranında **Donanım** modülünde bir görev açılır: "Kapı kartı kodlanamadı (oda 204) — K7Q2M: elle yapılmalı". Açıklamada hata ve ne yapılacağı yazar ("Kartı kilit sisteminin kendi programından elle kodlayın; sonra 'Elle yapıldı' işaretleyin ya da sorun giderildiyse 'Tekrar dene'ye basın").
2. Donanım işlemi yetkisi olanların (ön büro, müdür) **ziline** "Donanım" uyarısı gider; uyarı komutun ayrıntısını açar.

Görevi Görevler ekranından "Tamamlandı" diye kapatırsanız komut da **Elle yapıldı** olur; komutu Komutlar'dan "Elle yapıldı" ya da başarılı "Tekrar dene" ile kapatırsanız görev de kapanır. İkisini ayrı ayrı kapatmanız gerekmez.

### Geri almalar

- **Giriş geri alındı** (yanlış giriş): kart / hat cihaza **henüz gitmediyse** komut iptal edilir (boşa kart kodlanmaz). Gittiyse kartlar iptal edilir, hat kapatılır.
- **Çıkış geri alındı:** iptal komutu henüz gitmediyse iptal edilir (kartlar zaten geçerli). Gittiyse kart **yeniden kodlanır** (misafire yeni kart verin; kart sayısı ilk girişteki gibi) ve hat yeniden açılır.
- **Oda değişikliği:** kart gitmeden oda değiştiyse eski oda için bekleyen kart iptal edilip yeni oda için istenir.

Aynı olay iki kez işlense de (sunucu yeniden başladı, olay yeniden dağıtıldı) ikinci komut açılmaz: her komut onu doğuran olayın kimliğini taşır.

### Cihaz olayları

Cihaz günlüğüne **yalnız durum değişimleri** yazılır: cihaz çevrim içi / dışı oldu, komutun durumu değişti, köprü bağlandı / koptu, santralden konuşma kaydı ya da uyandırma sonucu geldi. Ham cihaz trafiği yazılmaz. Bağlantısı kopan (çevrim içiyken düşen) açık cihaz için zil çalar.

## Uçtan uca örnek: bir konaklamanın kart ve hat yolculuğu

Deniz Otel: kilit **Salto** (köprü "Resepsiyon PC"), santral **FreePBX** (dahili = oda numarası). Misafir Ayşe Yılmaz, 2 gece, oda 204.

| Saat | Ne oldu | Ekranda |
| --- | --- | --- |
| 14:05 | Resepsiyonist girişte **Kart sayısı 2**, **Kodlayıcı: Resepsiyon** seçti, **Giriş** dedi | Giriş anında tamam |
| 14:05:01 | İki komut sıraya girdi: "Kart kodla (yeni) · 2 kart · oda 204", "Hattı aç · oda 204" | Komutlar: **Sırada** |
| 14:05:02 | Köprü uyandı, iki komutu aldı | **Cihazda** |
| 14:05:02 | FreePBX'e `HOTEL/204/state = open` yazıldı | Hattı aç: **Tamam** |
| 14:05:15 | Resepsiyonist kartları kodlayıcıya koydu, Salto iki kartı kodladı (CN2) | Kart kodla: **Tamam** — "2 yeni kart kodlandı (oda 204, kodlayıcı Online Encoder 1)" |
| Ertesi gün 10:30 | Klima arızası: oda 204 → 207 | Salto'da taşıma yok: "Kartları iptal et · oda 204" + "Kart kodla · oda 207" (misafire yeni kart); santralde "Hattı taşı · 204 → 207" |
| 12:00, çıkış günü | **Çıkış** | "Kartları iptal et · oda 207" (CO), "Hattı kapat · oda 207" → **Tamam**; rezervasyon kartında "Geçerli kart yok", "Hat kapalı" |

### Örnek: kodlayıcı kapalı → görev → düzeltme

1. 15:00 giriş; Salto "Kodlayıcı cevap vermiyor (NC)" der → geçici hata: 15 sn, 1 dk, 5 dk sonra yeniden denenir.
2. 15:07 dördüncü deneme de olmaz → **Yapılamadı**; Görevler'de "Kapı kartı kodlanamadı (oda 301) — …: elle yapılmalı", zilde Donanım uyarısı.
3. Resepsiyonist kodlayıcının fişinin çıktığını görür, takar, Komutlar'da **Tekrar dene** der → kart kodlanır → komut **Tamam**, görev **kendiliğinden kapanır**.
4. (Seçenek) Kodlayıcı arızalıysa kartı Salto'nun kendi programından kodlar, Komutlar'da **Elle yapıldı** ("Salto programından elle kodlandı") işaretler. Çıkışta kartlar yine iptal edilir.

### Örnek: köprü bilgisayarı kapandı

Gece resepsiyon bilgisayarı kapanmış. 90 sn sonra köprü **Çevrim dışı**, zilde "Donanım köprüsü çevrim dışı: Resepsiyon PC" (kritik). Bu arada yapılan girişlerin kart işleri **Sırada** bekler (denemeleri tükenmez, çünkü köprüye hiç gitmediler). Bilgisayar açılıp köprü başlayınca durum Çevrim içi olur ve sıradakiler hemen gider. Misafir beklemesin diye bu arada kartı kilit sisteminin programından elle kodlayıp **Elle yapıldı** işaretleyebilirsiniz.

## İzinler

| İzin | Ne verir | Varsayılan roller |
| --- | --- | --- |
| `devices.view` | Cihazlar, köprüler, komutlar, rezervasyondaki kart / telefon kartı | Yönetici, müdür, ön büro |
| `devices.operate` | Kart kopyala / yeniden kodla, rahatsız etmeyin, uyandırma; tekrar dene, elle yapıldı, iptal; Donanım görevleri | Yönetici, müdür, ön büro |
| `devices.manage` | Cihaz ve köprü tanımları, bağlantı bilgileri, köprü anahtarı, bağlantı denemesi | Yönetici, müdür |

Girişteki kart alanı giriş yapabilen herkese (`stays.manage`) görünür.

## Dikkat edilecekler

- **Saha denemesi:** "Yazıldı — saha denemesi bekliyor" rozetli sistemi ilk kez canlıya alırken kilit / santral firmasının teknik ekibiyle birlikte deneyin: önce **Bağlantıyı test et**, sonra boş bir odada test girişi → kart kodlandı mı, kart kapıyı açıyor mu → çıkış → kart artık açmıyor mu.
- **Tek açık cihaz:** aynı türde ikinci cihazı açmak için önce birincisini kapatın.
- **Köprü bilgisayarı:** hep açık kalan, yerel ağda kilit sunucusuna / santrale erişebilen bir bilgisayar seçin. Uyku moduna geçmesin.
- **Anahtar güvenliği:** köprü anahtarı otelin kart sistemine komut verebilir; yalnız köprünün bilgisayarında tutun, paylaşmayın. Şüphede **Anahtarı yenile**.
- **Dijital (mobil) anahtar** bu modülün kapsamında değildir; misafir portalındaki "Dijital anahtar" kutusu pasif bekliyor (kilit üreticisinin mobil anahtar hizmeti ayrı sözleşme ve doküman ister).

## Doküman bekleyenler ve sonraki adımlar

- **Doğrudan arayüzler:** ASSA ABLOY Vingcard Visionline, dormakaba Ambiance / Saflok, Onity, Karel — üreticiden doküman gelince yalnız adaptör yazılır; ekran, kuyruk, görev ve köprü aynen kullanılır. O güne kadar sistemde FIAS arayüz lisansı varsa FIAS seçilir.
- **Salto:** resmî Salto dokümanıyla karşılaştırılıp sahada denenecek.
- **POS cihazı:** banka / marka kararı bekliyor.
- **Konuşma ücretleri:** FIAS santralden gelen kayıtlar tarifeyle folyoya işlenir (bkz. "Telefon ücretinin folyoya işlenmesi"). Asterisk'ten CDR alınması sürekli bağlantı gerektirir, sonraki sürümde.
- **Köprü kurulumu:** bugün klasör kopyalanıp Node.js ile çalıştırılır; Windows hizmeti olarak kuran bir kurulum paketi sonraki adım.

## Sık sorulanlar

**Kart kodlanmadı ama giriş yapıldı, misafir bekliyor. Ne yapayım?**
Komutlar'da komutun durumuna bakın. **Cihazda** ise kartı kodlayıcıya koyun. **Sırada** ise köprü çevrim dışı olabilir (Köprüler sekmesi). **Yapılamadı** ise hatayı okuyun: kodlayıcı / oda sorunu giderildiyse **Tekrar dene**, değilse kartı kilit sisteminin programından elle kodlayıp **Elle yapıldı** işaretleyin.

**Misafir kartını kaybetti.**
Rezervasyon ayrıntısı → Kapı kartı ve telefon → **Kart kopyala / yeniden kodla** → **Yeniden kodla**. Kayıp kart geçersiz olur.

**Misafir ikinci kart istiyor.**
Aynı yerden **Kart kopyala**: eski kart da çalışmaya devam eder.

**"Bu türde açık bir cihaz zaten var" diyor.**
Her türde tek açık cihaz olur. Eski cihazı düzenleyip **Cihaz açık**'ı kaldırın, sonra yenisini açın.

**Sistemimiz listede "Doküman bekliyor", ne yapabiliriz?**
Kilit / santral firmanıza sistemde **FIAS (Fidelio / Opera) arayüz lisansı** olup olmadığını sorun; varsa "FIAS kilit arayüzü" / "FIAS santral arayüzü" ile bugün bağlanırsınız. Yoksa firmadan PMS arayüz dokümanını isteyip bize iletin.

**Köprü "Köprü anahtarı geçersiz" deyip durdu.**
Anahtar yenilenmiş ya da köprü iptal edilmiş. Köprüler sekmesinden **Anahtarı yenile** deyip yeni anahtarı köprünün bilgisayarına girin (iptal edildiyse yeni köprü tanımlayın).

**Bağlantı denemesi "Sonuç bekleniyor" dedi.**
Deneme köprüye gönderildi ama köprü birkaç saniyede cevap vermedi (köprü kapalı ya da bağlanmamış). Köprü çalışınca sonuç Komutlar sayfasında görünür.

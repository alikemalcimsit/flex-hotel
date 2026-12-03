# Devremülk

Bu bölüm, türü **Devremülk** olan tesisin ekranlarını anlatır: **Malikler** (ve malik kartı), **Haklar takvimi**, **Takas talepleri**, **Puanlı konaklamalar**, **Aidat** ve **Devremülk ayarı**; ayrıca saatte bir kendiliğinden çalışan **devremülk döngüsünü** (yıllık dağıtım, yılın puanları, kiralama payı, gecikmiş aidat zili) ve malikin **misafir portalında** gördüğü **Devremülk haklarım** kartını. Menüde **Devremülk** bölümü yalnız devremülk türündeki tesiste görünür; otelde, yurtta, marinada ve apartta hiç çıkmaz.

Her ekran aynı düzende anlatılır: **nerede bulunur**, **ne yapar**, **ekranda gördüğünüz alanlar**, **adım adım**, **arka planda ne olur** ve **dikkat edilecekler**. Bölümün sonunda baştan sona işlenmiş örnekler (A-12 dairesinin 27. haftası), izin tablosu ve sık sorulanlar vardır.

## Önce bilinmesi gereken kavramlar

### Tesis türü

Tesis türü Ayarlar → Otel bilgileri → **Tesis türü** alanından seçilir (Otel, Öğrenci yurdu, Marina, Apart / rezidans, Devremülk). Tür menüyü ve adlandırmayı değiştirir; veri modeli aynıdır. Devremülkte menüdeki "Odalar" **Daireler**, "Oda planı" **Daire takvimi** adını alır; gün kapanışının folyoya yazdığı gecelik kalemin adı "Oda ücreti" değil **Konaklama**'dır. Rezervasyon, giriş / çıkış, folyo, kasa, fatura, ön muhasebe, kat hizmetleri ve KBS kimlik bildirimi devremülkte de aynen çalışır. Konaklayan daireler için günlük temizlik görevi (otelde olduğu gibi) açılır.

- Devremülkte bu yıl ya da sonrası için geçerli hisse (tapu) varken tür değiştirilemez ("Devremülkte geçerli 12 hisse (tapu) var"): dağıtım, aidat ve takas sessizce dururdu.

### Daire, malik, hisse, hafta, kullanım

- **Daire:** çekirdekte bir **odadır** (numarası ön büronun Daireler ekranında açılır: "A-12", "B-03"). Oda tipi dairenin sınıfıdır (ör. "1+1", "2+1 Deniz manzaralı"); puan tablosu oda tipine göre kurulur.
- **Malik:** bir **misafir kartı** + malikin **carisi** (ön muhasebede şahıs carisi, kodu KIS-…; TC vatandaşıysa TC kimlik no vergi no olarak yazılır) + **malik no** (M-0001, M-0002 … tesis içinde sıralı) + isteğe bağlı **yıllık puan** (puan / kulüp modunda). Bir misafir kartının tek malik kartı olur.
- **Hisse (tapu):** bir daire + yılın bir **haftası** (1–53) + **sezon sınıfı** (Kırmızı = yüksek, Beyaz = orta, Mavi = düşük) + başlangıç yılı (ve varsa bitiş yılı) + tapu no + isteğe bağlı **özel yıllık aidat**. "A-12, 27. hafta, Kırmızı, 2027'den süresiz" bir hissedir. Bir malikin birden çok hissesi olabilir.
- **Kullanım (hissenin bir yılı):** hissenin o yılki haftası. Yıllık dağıtım her hisse için her yıla bir kullanım yazar; kullanımın durumu:

| Durum | Anlamı |
| --- | --- |
| **Malik kullanımı** | Malik adına 0 TL'lik rezervasyon açık (ön büroda normal giriş / çıkış) |
| **Kiralama havuzunda** | Malik haftayı otele bıraktı; rezervasyon iptal edildi, otel daireyi satar, hafta bitince malik gelirden pay alır |
| **Aidat borcu — bekliyor** | Malikin vadesi geçmiş aidatı var ve ayar kullanımı engelliyor; ödenince sonraki dağıtımda açılır |
| **Daire dolu / açılamadı** | Rezervasyon açılamadı (ör. daire o hafta başka rezervasyonla dolu); sebep satırda yazar |
| **Bu yıl yok** | Hissenin haftası bu yılda yok (53. hafta, 52 haftalık yıl) |

### Devremülk haftası (hafta numarası kuralı)

Devremülk haftası, tesisin seçtiği **giriş gününde** (varsayılan **cumartesi**) başlar ve ertesi aynı gün biter (7 gece). Ayarda giriş günü değiştirilebilir (ör. pazar).

- **1. hafta = yılın ilk giriş günü.** 1 Ocak'tan (dahil) sonraki ilk cumartesi. 2027'de 1 Ocak cuma olduğu için 1. hafta **2 Ocak 2027 cumartesi** başlar; 2028'de 1 Ocak cumartesi olduğu için 1. hafta **1 Ocak 2028**'dir.
- **N. hafta = 1. haftanın girişi + 7 × (N − 1) gün.** 2027'de 27. hafta: 2 Ocak + 182 gün = **3 Temmuz 2027 cumartesi** giriş, **10 Temmuz 2027** çıkış.
- **52 mi 53 mü:** giriş günü o yıl 53 kez geçiyorsa yıl **53 haftalıktır**. Cumartesi girişte 2026 ve 2027 52 haftalık, 2028 53 haftalıktır (2028'in 53. haftası 30 Aralık 2028 – 6 Ocak 2029). 53. haftanın hissesi yalnız 53 haftalık yıllarda kullanılır; diğer yıllarda kullanım **Bu yıl yok** olur.
- **Ocak başı:** yılın ilk giriş gününden önceki ocak günleri bir önceki yılın son haftasıdır (1 Ocak 2027 cuma, 2026'nın 52. haftasına — 26 Aralık 2026 – 2 Ocak 2027 — düşer).
- Haftanın tarihleri her ekranda gösterilir: Haklar takviminde sütun başlığının üzerine gelin.

### Sezon takvimi ve sezon sınıfı

İki ayrı şey vardır:

- **Hissenin sezon sınıfı** (tapuda yazar): aidat tutarını belirler (Kırmızı hisse Kırmızı aidatı öder). Tapudaki hafta hangi sezona düşerse düşsün hissenin sınıfı tapudaki gibi kalır.
- **Sezon takvimi** (ayar): 53 haftanın her biri hangi sezonda — puanla konaklamanın gece bedelini belirler. Varsayılan: 23–36. haftalar Kırmızı, 14–22 ve 37–44. haftalar Beyaz, kalanı Mavi.

### Hak modeli (ayar)

| Model | Ne çalışır |
| --- | --- |
| **Sabit hafta + daire** (varsayılan) | Her hisse her yıl kendi dairesinin kendi haftasına malik kullanımı alır; kiralama havuzu ve takas |
| **Sabit hafta + puan (ikisi birden)** | Yukarıdakine ek olarak malikin yıllık puanı yazılır, malik boş daireleri puanla ayırabilir |
| **Yalnız puan / kulüp** | Sabit hafta dağıtılmaz; hisseler tapu ve aidat için durur, kullanım yalnız puanla |

### Para nereye gider (cari)

Malikin carisi iki yönde çalışır:

- **Borç (+):** aidat tahakkuku. "Devremülk aidatı 2027 · A-12 27. hafta" 18.000 TL, vadeli.
- **Alacak (−):** kiralama payı. "Devremülk kiralama payı %50 · A-12 27. hafta (2027) · gelir 33000.00" 16.500 TL.
- **Tahsilat:** malikin ödemesi ön muhasebede tahsilat fişiyle bu cariye işlenir (Ön muhasebe → Fişler → Tahsilat). Malike ödeme (kiralama payını aidattan fazlaysa nakit ödemek) ödeme fişiyle yapılır.

Cari hareketlerin kaynağı **Devremülk (aidat / kiralama payı)** olarak görünür; genel muhasebede otomatik fişe dönüşür (aidat: 120 malik carisi borç / 600 diğer gelirler alacak; kiralama payı: 600 borç / 120 alacak — Hesap planı → Otomatik fiş kuralları → Gelir → "Diğer folyo kalemleri" anahtarı). Aidat KDV'siz tahakkuktur; fatura gerekiyorsa Faturalar'dan serbest fatura kesilir.

**Ödenmemiş aidat** carinin bakiyesinden bulunur: malikin ödemeleri ve kiralama payı **en eski aidatı önce** kapatır. Örnek: 2026 aidatı 10.000, 2027 aidatı 18.000, cari bakiye 20.000 → 2027'nin 18.000'i ve 2026'nın 2.000'i ödenmemiş sayılır.

## Malikler

**Nerede:** Devremülk → **Malikler** (`/devremulk/malikler`); malik kartı `/devremulk/malikler/:id` (takvim hücresinden, takas ve aidat listelerinden, zil bağlantılarından açılır).

**Ne yapar:** malikleri listeler; yeni malik açar; malik kartında hisseler, yılların haftaları ve hafta işlemleri, puan, aidat ve takaslar toplanır.

**Ekranda (liste):** malik no (karta bağlantı), ad ve iletişim, **geçerli hisse** sayısı (bu yıl ve sonrası), yıllık puan, **cari bakiye** (borçsa kırmızı) ve cari kodu. Üstte malik no ya da adla arama.

**Adım adım — yeni malik:**

1. **Yeni malik**'e basın (malik işlemleri yetkisi, varsayılan ön büro ve müdür).
2. Ad, soyad, telefon ya da e-posta (biri zorunlu), yıllık puan (puan modunda; yoksa 0), not.
3. **Malik aç**. Aynı ad + telefon / e-postalı misafir kartı varsa o kart kullanılır. Aynı telefon / e-posta başka adlı bir kartta varsa form uyarır; farklı kişiyse **Yine de yeni misafir kartı aç** kutusunu işaretleyip tekrar gönderin.
4. Malik kartı açılır: malik no (M-0001) ve carisi (KIS-0012) yazılmıştır.

**Arka planda:** malik kartı, cari ve malik no tek işlemde açılır; aynı form iki kez gönderilirse ikinci malik açılmaz. Bir misafir kartı zaten malikse "zaten malik (M-0004)" denir.

### Malik kartı

**Üstte dört kutu:** geçerli hisse, kullanılabilir puan (puan modunda), açık aidat ve vadesi geçmiş aidat ("Kullanım engelli" yazıyorsa ayardaki engel devrede).

**Hisseler (tapu):** daire · hafta, oda tipi, sezon, tapu no, yıllar (2027 – süresiz), özel aidat ("Sezonun aidatı" = ayardaki tutar). **Hisse ekle** ve satırda **Düzelt / devret**.

**Adım adım — hisse eklemek:**

1. Malik kartında **Hisse ekle**.
2. **Daire** (numarayı yazın, listeden seçin), **Hafta** (1–53), **Sezon sınıfı**, **Tapu no**, **Başlangıç yılı**, **Bitiş yılı** (boş = süresiz), **Özel yıllık aidat** (boş = sezonun aidatı), not.
3. **Kaydet**. Aynı daire + haftada yılları çakışan başka hisse varsa reddedilir: "A-12 dairesinin 27. haftası 2027 ve sonrası için Mehmet Demir (M-0001) adına kayıtlı." Tapu süresi bitmiş bir haftaya (bitiş yılından sonraki yıldan başlayarak) yeni malik yazılabilir.

**Adım adım — devir (hisse satıldı):** satırda **Düzelt / devret** → **Malik (devir)** listesinden yeni malik → **Kaydet**. Devir sonraki dağıtımlara yansır; o yıl zaten açılmış malik kullanımı eski malikte kalır. Yeni malik bu yıl kullanacaksa haftayı **Kiraya ver** ile bırakıp **Geri al** deyin: rezervasyon yeni malik adına açılır. Daire ve hafta değişmez (yeni tapu = yeni hisse; eskisini bitiş yılıyla kapatın).

**Haftalar (yıllık dağıtım):** son iki yıldan itibaren her kullanım: yıl, daire · hafta (takasla gelmişse altında "Tapu: A-12 · 27. hafta (takas)"), tarih, durum ve rezervasyon kodu, not (kiralama payı, takas, engel sebebi). Satırdaki düğmeler:

| Düğme | Ne zaman | Ne yapar |
| --- | --- | --- |
| **Kiraya ver** | Malik kullanımı, girişi yapılmamış, hafta başlamamış | Rezervasyon iptal edilir (ceza yok), hafta **Kiralama havuzuna** geçer, otel satabilir |
| **Takas iste** | Aynı koşul | Takas talebi formu (aşağıda Takas talepleri) |
| **Geri al** | Kiralama havuzunda / açılamadı / aidat engeli; hafta başlamamış | Daire o hafta hâlâ boşsa malik kullanımı yeniden açılır; otel satmışsa "dolu" hatası |
| **Payı hesapla** | Kiralama havuzunda, hesaplanmamış (yönetim) | Hafta bitip konaklamalar çıkmışsa malik payını cariye yazar (normalde saatlik iş yapar) |

**Puan** (puan modunda): kovalar (her puan yılı ayrı: "2027: 1.300 puan, son gün 31 Ara 2028"; süresi geçmiş kova üstü çizili), puanlı konaklamalar (iptal düğmesiyle), **Hareketler** (yıllık puan, konaklama, iade, elle düzeltme) ve yönetim için **Düzelt** formu. **Puanla konaklama** düğmesi formu malik seçili açar.

**Aidat:** dönem, hisse, tutar, vade, **ödenmemiş** (kırmızı = vadesi geçmiş). Altında tahsilatın nerede yapıldığı yazar.

**Takaslar:** malikin haftalarının geçtiği takas talepleri ve durumları.

## Haklar takvimi

**Nerede:** Devremülk → **Haklar takvimi** (`/devremulk/takvim`).

**Ne yapar:** hangi hafta kimin: satırlar daireler, sütunlar seçilen yılın devremülk haftaları (52 ya da 53). Sütun başlığının üstündeki ince şerit haftanın sezon rengidir (kırmızı / gri / mavi). Açılışta gelecek yıl seçilidir; oklarla yıl değişir.

**Hücreler:**

| Kısaltma | Tür | Açıklama |
| --- | --- | --- |
| **M** (siyah) | Malik kullanımı | Malik adına rezervasyon. Takasla gelmişse turuncu çerçeveli |
| **K** (sarı) | Kiralama havuzu | Otel satabilir; satıldıysa üzerine gelince "satıldı: misafirin adı" |
| **!** (kırmızı) | Aidat engeli | Vadesi geçmiş aidat |
| **×** (kırmızı) | Açılamadı | Sebep üzerine gelince |
| **·** (gri) | Hisse var, dağıtılmadı | Yıl henüz dağıtılmamış (ya da hafta geçmiş) |
| **P** (mavi) | Puanla konaklama | |
| **S** (yeşil) | Otelin satışı | Hissesiz hafta ya da havuzdaki haftada normal rezervasyon |
| boş | Boş | Hissesiz, rezervasyonsuz — otelin satabileceği / takasta verebileceği hafta |

Malikli hücreye tıklayınca malik kartı açılır. Hücrenin üzerine gelince daire, hafta, tarih, sezon, malik / misafir ve not görünür.

**Adım adım — yılı dağıtmak (yönetim):** yılı seçin → **2028 yılını dağıt**. Sonuç bildirimi: "2028 dağıtımı: 140 malik kullanımı, 0 havuzda, 3 aidat engeli, 1 açılamadı, 2 bu yıl yok".

**Arka planda — yıllık dağıtım:**

- O yıl geçerli her hisse için (başlangıç ≤ yıl ≤ bitiş) sırayla:
  1. Kullanım zaten **malik kullanımı**, **havuzda** ya da **bu yıl yok** ise dokunulmaz (tekrar çalıştırmak güvenlidir; rezervasyon çift açılmaz).
  2. Hafta o yıl yoksa (53. hafta) → **Bu yıl yok**.
  3. Haftanın girişi geçmişse dağıtılmaz (yıl ortasında açılan hissenin geçmiş haftası).
  4. Ayarda aidat engeli açık ve malikin vadesi geçmiş aidatı varsa → **Aidat borcu — bekliyor** ("Vadesi geçmiş aidat borcu 8000.00; ödenince sonraki dağıtımda açılır").
  5. Değilse malik adına rezervasyon açılır: daire atanmış, onaylı, 1 yetişkin, pansiyon yok, **elle fiyat 0 TL** ("Devremülk malik kullanımı"), not "Devremülk: A-12 · 27. hafta (2027) · Malik kullanımı — Mehmet Demir (M-0001), Kırmızı". Rezervasyon açılamazsa (daire dolu) → **Daire dolu / açılamadı** ve sebebi.
- **Saatlik iş** (ayarda otomatik dağıtım açıksa) bu yılı ve gelecek yılı dağıtır; "açılamadı" satırlarını yeniden denemez (elle dağıtım dener), "aidat engeli" satırlarını her saat yeniden dener (ödeme gelince kendiliğinden açılır).
- Malik kullanımı rezervasyonunun **tarihi, tipi ve fiyatı ön büro ekranından değişmez** ("TIMESHARE_MANAGED"), **iptali de ön bürodan yapılmaz**: hafta değişikliği takasla, bırakma "Kiraya ver"le yapılır. Ad, kişi sayısı, not, giriş / çıkış, folyo ön büroda olağandır. Malikin konaklamadaki harcamaları (restoran, minibar, spa) normal folyo kalemidir.

## Takas talepleri

**Nerede:** Devremülk → **Takas talepleri** (`/devremulk/takas`). Yeni talep: Malikler → malik kartı → Haftalar → **Takas iste**.

**Ne yapar:** yalnız **tesis içi** takas: malikin o yılki haftası

- **Başka malikin haftasıyla** (aynı yılın, malik kullanımındaki bir haftası): önce **karşı malik kabul eder** (personel malik adına işaretler), sonra **yönetim onaylar**;
- **Otelin boş haftasıyla** (hissesi olmayan, dairede o hafta rezervasyon olmayan bir daire + hafta): yalnız **yönetim onaylar**.

**Ekranda:** yıl, tür, isteyen (malik + haftası), karşılığı (karşı malik + haftası ya da "Otel: B-03 · 40. hafta"), durum (ve gerekçe), işlem düğmeleri. Süzgeç: Açık / Onaylanan / Reddedilen / Tümü.

| Durum | Sonraki adım |
| --- | --- |
| **Karşı malikin cevabı bekleniyor** | **Karşı malik kabul etti** ya da **Kabul etmedi** (malik işlemleri yetkisi) |
| **Yönetim onayı bekleniyor** | **Onayla** ya da **Reddet** (yönetim); zil çalar |
| **Onaylandı (takas yapıldı)** | — |
| **Yönetim reddetti / Karşı malik kabul etmedi / Vazgeçildi** | — |

Açık her talepte **Vazgeç** (malik işlemleri) ve **Reddet** (yönetim) vardır.

**Adım adım — talep açmak:**

1. Malik kartı → Haftalar → takas edilecek hafta → **Takas iste**.
2. **Takas türü:** "Başka malikin haftasıyla" → listeden karşı malikin haftası (aynı yılın malik kullanımındaki haftaları); "Otelin boş haftasıyla" → istenen daire ve hafta numarası.
3. Not (ör. "okul tatili") → **Talebi aç**.

**Kurallar (talep açılırken):** hafta malik kullanımında, girişi yapılmamış, başlamamış olmalı; malikin vadesi geçmiş aidatı varsa ve ayar engelliyorsa açılmaz; bir haftanın aynı anda tek açık talebi olur (açık takastaki hafta kiraya da verilemez); karşı hafta başka malikin, aynı yılın ve takasa uygun olmalı; otel haftası boş olmalı ("İstenen hafta bir malikin hissesi; malikle takas türünü seçin", "İstenen daire o hafta dolu").

**Arka planda — onay (tek işlem, ya hepsi ya hiçbiri):**

- **Malikle takas:** iki rezervasyon **yerinde kalır** (daire, tarih, envanter değişmez); yalnız **malikleri yer değiştirir** (rezervasyonun misafiri ve varsa folyonun ödeyeni). Kullanım satırları da değişir: A malikinin bu yılki kullanımı artık B'nin dairesi / haftası, B'ninki A'nınki. Takvimde iki hücre de turuncu çerçeveli olur. Onay anında iki hafta da hâlâ uygun olmalı (başlamış, kiraya verilmiş ya da iptal edilmiş hafta takas edilemez).
- **Otel haftasıyla takas:** istenen daire + haftaya malik adına yeni 0 TL rezervasyon açılır (çekirdeğin müsaitlik denetimi), malikin eski haftasının rezervasyonu iptal edilir; eski hafta otelin satabileceği boş haftaya döner. O arada daire dolduysa onay "dolu" hatası verir, talep bekler (reddedilebilir).
- Takas **o yıl içindir**; tapu (hisse) değişmez. Gelecek yılın dağıtımı yine tapudaki daire + haftaya yapılır.

**Neden onay kuyruğu değil:** takasın iki aşaması (karşı malik + yönetim) vardır, karşı malik personel değildir ve onay anında rezervasyonların tek işlemde değişmesi gerekir; bu yüzden takas kendi durum makinesiyle çalışır. Yönetim onayı bekleyen talep **Devremülk** zilini çalar.

## Puanlı konaklamalar

**Nerede:** Devremülk → **Puanlı konaklamalar** (`/devremulk/puan`); malik kartının puan bölümünden de. Yalnız hak modeli "Sabit hafta + puan" ya da "Yalnız puan" iken çalışır.

**Ne yapar:** malik, boş bir daireyi puanla ayırır. Liste: malik, daire, tarih, puan (iptalse iade edilen), durum (rezervasyon kodu) ve **İptal et**.

**Bedel:** her gece, **gecenin sezonunda** (sezon takvimi) daire tipinin **gece puanı** (puan tablosu). Hafta sınırını aşan konaklamada geceler ayrı ayrı hesaplanır.

**Kovalar ve geçerlilik:** malikin yıllık puanı her yıl o yılın **kovasına** yazılır ("2027 yıllık puanı", saatlik iş ya da ayardaki **Yılın puanlarını yaz**; tekrar yazılmaz). Kova, ayardaki **puan geçerliliği** kadar yıl kullanılır: geçerlilik 2 ise 2027 puanı **31 Aralık 2028**'e kadar (bir yıl devir). Harcama **en eski geçerli kovadan** başlar; geçerlilik, ayırmanın yapıldığı güne göre denetlenir.

**Adım adım — puanla konaklama:**

1. **Puanla konaklama** → malik (malik kartından açıldıysa seçili) → daire → giriş / çıkış (en çok 28 gece).
2. Form bedeli gösterir: "700 puan — 2 gece Beyaz × 200, 1 gece Kırmızı × 300". Daire tipinin puan tablosu satırı eksikse uyarır ve düğme kapanır.
3. **Rezervasyonu aç**. Puan yetmezse rezervasyon da açılmaz: "Puan yetmiyor: gereken 1500, kullanılabilir 1300".

**Arka planda:** rezervasyon (0 TL, "Devremülk puanla konaklama (700 puan)") ve puan harcaması tek işlemde yazılır; aynı malikin eşzamanlı iki ayırması sıraya girer, puan eksiye düşmez. Ayarda aidat engeli açık ve vadesi geçmiş aidat varsa ayırma reddedilir.

**İptal:** satırda **İptal et** → onay. Rezervasyon iptal edilir (ceza yok). Girişe **ayardaki günden (varsayılan 14) fazla ya da eşit** gün varsa harcanan puan **aynı kovalara** iade edilir; daha az kaldıysa puan yanar. İade edilen puan kovanın kendi süresine tabidir (süresi geçmiş kovaya dönen puan kullanılamaz). Puanlı konaklamanın rezervasyonu ön büroda iptal edilmez ("TIMESHARE_MANAGED"); bu ekrandan iptal edilir.

**Elle düzeltme (yönetim):** malik kartı → Puan → Düzelt: kova (yıl), puan (+ / −), gerekçe. Kova eksiye düşürülemez.

## Aidat

**Nerede:** Devremülk → **Aidat** (`/devremulk/aidat`).

**Ne yapar:** aidat tahakkuku (yönetim) ve aidat listesi: malik (iletişimiyle), hisse, dönem, tutar, vade (gecikme günü), ödenmemiş kısım ve durum (Ödendi / Vadesi gelmedi / Gecikmiş). Üstte toplamlar: tahakkuk, ödenmemiş, gecikmiş. Süzgeç: durum ve dönem.

**Adım adım — tahakkuk:**

1. **Aidat tahakkuku** kutusunda dönemi seçin (ayardaki sıklığa göre: yıllık "2027", 6 aylık "2027 1. yarı", 3 aylık "2027 1. çeyrek") ve **vadeyi** girin.
2. **Tahakkuk et**. Sonuç: "2027: 140 hisseye 1.980.000,00 tahakkuk (2 atlandı)".

**Arka planda:** o yıl geçerli her hisseye: tutar = hissenin **özel yıllık aidatı** ya da hissenin **sezon sınıfının** ayardaki yıllık aidatı, dönem sayısına bölünür (kuruş farkı son dönemde: 3 aylıkta 10.000 → 2.500 × 4). Her aidat satırı malikin carisine **vadeli borç** yazar. Aynı hisse + dönem ikinci kez yazılmaz (tekrar basmak güvenlidir); tutarı 0 olan hisse atlanır. Dönem sıklığı ayara uymazsa reddedilir.

**Tahsilat:** Ön muhasebe → Fişler → **Tahsilat** → cari (malikin KIS-… carisi) → kasa / banka → tutar. Aidat listesi ve malik kartı cari bakiyesinden kendiliğinden güncellenir (en eski aidat önce kapanır). Kiralama payı alacağı da aidattan düşer.

**Gecikme:** vadesi geçen ödenmemiş aidat için saatlik iş **Devremülk** zilini çalar (aidat başına bir kez: "Vadesi geçmiş aidat: Mehmet Demir (M-0001) — 2027 · A-12 27. hafta — ödenmemiş 8000.00, vade 2027-03-31"). Ayarda **aidat borcu varken kullanım engellensin** açıksa malikin yeni dağıtımları **Aidat borcu — bekliyor** olur, takas talebi ve puanla konaklama reddedilir ("DUES_OVERDUE"). Zaten açılmış malik kullanımı iptal edilmez. Borç kapanınca sonraki saatlik dağıtım bekleyen haftayı açar (beklemek istemezseniz malik kartında **Geri al**).

## Devremülk ayarı

**Nerede:** Devremülk → **Devremülk ayarı** (`/devremulk/ayar`). Herkes görür; yalnız yönetim değiştirir.

| Alan | Varsayılan | Açıklama |
| --- | --- | --- |
| Hak modeli | Sabit hafta + daire | Yukarıdaki üç model |
| Devremülk haftasının giriş günü | Cumartesi | Hafta numarası kuralının giriş günü. Değişince gelecek dağıtımların tarihleri değişir; açılmış rezervasyonlar değişmez |
| Yıllık dağıtım otomatik | Açık | Saatlik iş bu yılı ve gelecek yılı dağıtır |
| Sezon takvimi | 23–36 Kırmızı; 14–22, 37–44 Beyaz; kalanı Mavi | Hücreye tıklamak Mavi → Beyaz → Kırmızı döndürür |
| Puan tablosu | boş | Daire tipi × sezon, gece başına puan. Üç hücresi de dolu satır kaydedilir; boş satırın daire tipi puanla satılmaz |
| Puan geçerliliği (yıl) | 2 | 1 = yalnız kendi yılı, 2 = bir yıl devir … en çok 5 |
| İptalde iade için en az (gün) | 14 | Girişe bu kadar ya da fazla gün varsa tam iade |
| Kiralama gelirinden malik payı (%) | 50 | Kiralama havuzundaki haftanın konaklama gelirinden |
| Aidat sıklığı | Yıllık | Yıllık / 6 aylık / 3 aylık |
| Yıllık aidat (Kırmızı / Beyaz / Mavi) | 0 | Hisse başına; hissede özel aidat varsa o geçer |
| Aidat borcu varken kullanım engellensin | Açık | Dağıtım, takas ve puanla konaklama |

**Yılın puanlarını yaz** düğmesi (puan modunda, yönetim) bu yılın kovasını yıllık puanı olan bütün maliklere yazar (iki kez yazmaz).

## Kiralama havuzu (arka planda)

Malik haftasını **Kiraya ver**dikten sonra otel daireyi normal satar (rezervasyon ekranı, kanal, web). Hafta bitince (çıkış günü iş gününe geldiğinde) ve o daireye o hafta gecesi düşen **bütün konaklamalar sonuçlanınca** (çıkış yapıldı, iptal ya da gelmedi; içeride ya da beklenen kalmadı) saatlik iş:

1. Hafta gecelerinin **konaklama gelirini** toplar: o dairede, o haftanın gecelerinde, **çıkışı yapılmış** rezervasyonların gece tutarları (indirimli tutar; vergi ve ek hizmetler hariç). Haftayı taşan konaklamanın yalnız hafta içindeki geceleri sayılır.
2. Ayardaki yüzdeyi uygular ve **malikin carisine alacak** yazar.
3. Kullanımı kapatır ("Kiralandı: gelir 33000.00, malik payı 16500.00"). Hafta satılmadıysa gelir 0, cariye kayıt düşmez ("Hafta satılmadı; pay yok").

Hesap bir kez yapılır. Beklemek istemezseniz malik kartında **Payı hesapla** (yönetim); hafta bitmemişse ya da konaklamalar çıkmamışsa "Hafta bitmedi ya da o haftanın konaklamaları henüz çıkış yapmadı" der.

## Misafir portalı — Devremülk haklarım

Malik bir rezervasyonun portal bağlantısını açtığında (malik kullanımı ya da puanlı konaklama ya da herhangi bir rezervasyonu) **Devremülk haklarım** kartını görür (salt okunur): malik no, her hissesi (daire · hafta, sezon) ve bu yıl ile gelecek yılın haftaları (tarih, durum: kullanımınızda / kiralama havuzunda / aidat borcu nedeniyle bekliyor; takasla başka daire / haftadaysa o yazar; kiralama payı hesaplandıysa tutarı), kullanılabilir puan (puan modunda), aidat borcu ve vadesi geçmiş kısmı, açık takas talebi sayısı. Kiraya verme, takas ve puanla konaklama için resepsiyona başvurması söylenir. Kart Türkçe, İngilizce, Almanca ve Rusça'dır.

## İzinler

| İzin | Kod | Varsayılan roller | Neyi açar |
| --- | --- | --- | --- |
| Devremülk: görüntüle | `timeshare.view` | Müdür, ön büro, muhasebe | Bütün devremülk ekranları (salt okunur) |
| Devremülk: malik işlemleri | `timeshare.operate` | Müdür, ön büro | Malik ve hisse kaydı / devir, kiraya ver / geri al, takas talebi, karşı malik cevabı, vazgeçme, puanla konaklama ve iptali |
| Devremülk: yönetim | `timeshare.manage` | Müdür | Takas onayı / reddi, yıllık dağıtım, puan yazma ve düzeltme, kiralama payı hesabı, aidat tahakkuku, ayar |

Giriş / çıkış, folyo, ödeme, fatura ve cari tahsilatı çekirdeğin kendi izinleriyle yapılır (ön büro, folyo, ön muhasebe).

## Arka plandaki olaylar

- **Olay:** her değişiklik (malik, hisse, dağıtım / kullanım, takas, puan, aidat, ayar) `timeshare.changed` olayını yayınlar; açık Devremülk ekranları bu kanaldan kendiliğinden tazelenir (bağlantı koptuysa periyodik).
- **Zamanlanmış iş:** "Devremülk döngüsü", saatte bir, yalnız devremülk türündeki tesislerde: yıllık dağıtım (ayarda otomatikse; bu yıl + gelecek yıl), yılın puanları (puan modunda), biten kiralama haftalarının malik payı, vadesi geçmiş aidat zili.
- **Zil türü:** **Devremülk** (Bildirimler ayarında "Devremülk (vadesi geçmiş aidat, yönetim onayı bekleyen takas)").
- Malik kullanımı ve puanlı konaklama çekirdeğin rezervasyon olaylarını üretir (açıldı, iptal edildi); malik takasında `reservation.updated` (misafir değişti). Aidat ve kiralama payı `accounting.posted` olayıyla genel muhasebeye fişlenir.

## Uçtan uca örnekler

Hepsinde tesis: giriş günü **cumartesi**, hak modeli önce "Sabit hafta + daire". Sezon aidatları: Kırmızı **18.000 TL**, Beyaz **12.000 TL**, Mavi **8.000 TL** (yıllık). Kiralama payı **%50**.

### Örnek 1 — Malik ve hisse: A-12, 27. hafta, Kırmızı

Mehmet Demir A-12 dairesinin 27. haftasının tapusunu almış (tapu no TAPU-A12-27, 2027'den süresiz).

1. Ön büro: Devremülk → **Malikler** → **Yeni malik** → Mehmet Demir, +90 532 …, yıllık puan 0 → **Malik aç**. Malik no **M-0001**, cari **KIS-0015 Mehmet Demir**.
2. Malik kartı → **Hisse ekle** → daire A-12, hafta 27, Kırmızı, tapu TAPU-A12-27, başlangıç 2027, bitiş boş → **Kaydet**.
3. Ayşe Yılmaz B-03'ün 31. haftası (Kırmızı) için aynı adımlar: **M-0002**, cari KIS-0016.
4. Biri yanlışlıkla Ayşe'ye A-12'nin 27. haftasını da yazmaya kalkarsa: "A-12 dairesinin 27. haftası 2027 ve sonrası için Mehmet Demir (M-0001) adına kayıtlı." (WEEK_TAKEN).

### Örnek 2 — Yıllık dağıtım (2027)

Aralık 2026'da saatlik iş (ya da müdür Haklar takviminde **2027 yılını dağıt**) çalışır:

- 2027 52 haftalık; 27. hafta **3 Temmuz 2027 cumartesi – 10 Temmuz 2027 cumartesi**.
- Mehmet'in adına A-12'ye 3–10 Temmuz 2027 rezervasyonu açılır: onaylı, 0,00 TL, fiyat notu "Devremülk malik kullanımı". Takvimde A-12 satırının 27. sütunu **M**.
- Ayşe'nin adına B-03'e 31. hafta: **31 Temmuz – 7 Ağustos 2027**.
- İkinci kez çalışsa yeni rezervasyon açılmaz.
- 2028'de 27. hafta **1 Temmuz 2028**'de başlar (2028'in ilk cumartesisi 1 Ocak). 53. haftası olan bir hisse 2027'de **Bu yıl yok**, 2028'de 30 Aralık 2028 – 6 Ocak 2029'dur.

### Örnek 3 — Haftayı kiraya vermek ve kiralama payı

Mehmet 2027'de gelmeyecek; haftasının kiralanmasını istiyor.

1. Malik kartı → Haftalar → 2027 · A-12 · 27. hafta → **Kiraya ver**. Rezervasyon iptal edilir, durum **Kiralama havuzunda**; takvimde hücre **K**.
2. Otel daireyi satar: Ece Turan 3–7 Temmuz (4 gece × 4.500 = **18.000 TL**), Can Arıkan 7–10 Temmuz (3 gece × 5.000 = **15.000 TL**). Takvimde hücrenin üzerine gelince "satıldı: Ece Turan".
3. İkisi de çıkış yapar. 10 Temmuz'un gün kapanışından sonraki ilk saatlik iş (ya da müdür **Payı hesapla**): gelir 18.000 + 15.000 = **33.000 TL**, malik payı %50 = **16.500 TL** → KIS-0015'e **alacak** ("Devremülk kiralama payı %50 · A-12 27. hafta (2027) · gelir 33000.00"). Haftanın notu: "Kiralandı: gelir 33000.00, malik payı 16500.00".
4. Can 7–12 Temmuz kalsaydı, 10 ve 11 Temmuz geceleri 28. haftaya düşerdi: payda yalnız 7, 8 ve 9 Temmuz geceleri sayılır, hesap da Can'ın 12 Temmuz'daki çıkışından sonra yapılır.
5. Hafta hiç satılmasaydı: gelir 0, cariye kayıt yok ("Hafta satılmadı; pay yok").
6. Mehmet fikrini değiştirirse (hafta başlamadan ve daire satılmadan): **Geri al** → yeniden malik kullanımı. Daire satılmışsa geri alma "dolu" hatası verir.

### Örnek 4 — Başka malikle takas (adım adım)

2027'de Mehmet (A-12, 27. hafta: 3–10 Temmuz) ve Ayşe (B-03, 31. hafta: 31 Temmuz – 7 Ağustos) haftalarını değişmek istiyor.

1. Ön büro: Mehmet'in malik kartı → Haftalar → 2027 · A-12 · 27. hafta → **Takas iste** → "Başka malikin haftasıyla" → listeden "B-03 · 31. hafta — Ayşe Yılmaz (M-0002)" → not "Okul tatili" → **Talebi aç**. Durum: **Karşı malikin cevabı bekleniyor**. Bu arada Mehmet'in haftası kiraya verilemez, başka takasa giremez.
2. Ayşe telefonda kabul eder. Ön büro: Devremülk → **Takas talepleri** → satırda **Karşı malik kabul etti**. Durum: **Yönetim onayı bekleniyor**; müdüre **Devremülk** zili: "Takas talebi yönetim onayı bekliyor".
3. Müdür **Onayla**. Tek işlemde:
   - A-12'nin 3–10 Temmuz rezervasyonu **Ayşe**'ye, B-03'ün 31 Temmuz – 7 Ağustos rezervasyonu **Mehmet**'e geçer (daireler, tarihler, onay kodları aynı).
   - Mehmet'in 2027 kullanımı artık "B-03 · 31. hafta" (malik kartında "Tapu: A-12 · 27. hafta (takas)"), Ayşe'ninki "A-12 · 27. hafta". Takvimde iki hücre turuncu çerçeveli.
4. 2028 dağıtımı yine tapulara göredir: Mehmet A-12 / 27, Ayşe B-03 / 31.
5. Ayşe kabul etmeseydi: **Kabul etmedi** → durum "Karşı malik kabul etmedi", iki hafta da serbest.

### Örnek 5 — Otelin boş haftasıyla takas

Mehmet 2027'de yaz yerine Ekim'de gelmek istiyor. B-03'ün 40. haftası (2–9 Ekim 2027) kimsenin tapusu değil ve boş.

1. Malik kartı → **Takas iste** → "Otelin boş haftasıyla" → daire B-03, hafta 40 → **Talebi aç**. Durum doğrudan **Yönetim onayı bekleniyor**.
2. Müdür **Onayla**: B-03'e 2–9 Ekim 2027 Mehmet adına 0 TL rezervasyon açılır, A-12'nin 3–10 Temmuz rezervasyonu iptal edilir (ceza yok). A-12'nin 27. haftası otelin satabileceği boş haftaya döner.
3. A-12'nin 27. haftası seçilseydi (Mehmet'in kendi tapusu ya da başka malikin tapusu): "İstenen hafta bir malikin hissesi; malikle takas türünü seçin". Daire o hafta doluysa: "İstenen daire o hafta dolu".

### Örnek 6 — Puanla konaklama (sayılarla)

Tesis hak modelini **Sabit hafta + puan** yapar; puan tablosu (1+1 daireler): Kırmızı **300**, Beyaz **200**, Mavi **100** puan / gece; geçerlilik **2 yıl**, iade için en az **14 gün**. Mehmet'in yıllık puanı **2.000**.

1. Müdür ayarda **Yılın puanlarını yaz** (2027) → Mehmet'in 2027 kovası 2.000 (son gün 31 Aralık 2028).
2. Mehmet 3–6 Haziran 2027 için A-14 (1+1) istiyor. Geceler: 3 Haziran ve 4 Haziran **22. hafta (Beyaz)**, 5 Haziran **23. hafta (Kırmızı)** → 200 + 200 + 300 = **700 puan**. Form: "700 puan — 2 gece Beyaz × 200, 1 gece Kırmızı × 300" → **Rezervasyonu aç**. Kullanılabilir: 1.300.
3. 10 gece Kırmızı (3.000 puan) isterse: "Puan yetmiyor: gereken 3000, kullanılabilir 1300" — rezervasyon açılmaz.
4. 10 Mayıs'ta iptal (girişe 24 gün): 700 puan 2027 kovasına iade, kullanılabilir 2.000. 25 Mayıs'ta iptal etseydi (9 gün): iade yok, kullanılabilir 1.300 kalır.
5. 2028'in 2.000 puanı yazıldığında 2027'den kalan 1.300 hâlâ geçerlidir (2028 sonuna kadar): kullanılabilir 3.300; harcama önce 2027 kovasından düşer. 2029'da 2027 kovasının kalanı yanar.

### Örnek 7 — 2027 aidatı, gecikme ve kullanım engeli

1. Ocak 2027: müdür Devremülk → **Aidat** → dönem **2027**, vade **31.03.2027** → **Tahakkuk et**. Mehmet'in A-12 / 27 (Kırmızı) hissesine **18.000 TL**; KIS-0015 bakiyesi +18.000 (borç), vade 31 Mart.
2. 20 Mart: Mehmet 10.000 TL havale eder; muhasebe Ön muhasebe → Fişler → **Tahsilat** → KIS-0015 → banka → 10.000. Bakiye 8.000; aidat listesinde ödenmemiş **8.000**, "Vadesi gelmedi".
3. 1 Nisan: vade geçti. Saatlik iş zili çalar: "Vadesi geçmiş aidat: Mehmet Demir (M-0001) — 2027 · A-12 27. hafta — ödenmemiş 8000.00, vade 2027-03-31". Aidat listesinde **Gecikmiş**, 1 gün gecikme (her gün artar).
4. Ayar "aidat borcu varken kullanım engellensin" açık: saatlik iş 2028'i dağıtırken Mehmet'in 2028 haftası **Aidat borcu — bekliyor** olur ("Vadesi geçmiş aidat borcu 8000.00; ödenince sonraki dağıtımda açılır"); Mehmet'in takas talebi ve puanla konaklaması reddedilir. 2027'nin zaten açık 3–10 Temmuz rezervasyonu iptal **edilmez**.
5. 15 Nisan: Mehmet 8.000 TL'yi öder (tahsilat fişi). Bakiye 0; aidat **Ödendi**. Sonraki saatlik dağıtım 2028 haftasını malik kullanımı olarak açar (ya da hemen: malik kartı → **Geri al**).
6. Temmuz'da hafta kiraya verilseydi (Örnek 3) 16.500 TL kiralama payı aynı cariye alacak yazılır; 8.000 TL'lik borç bundan düşer ve cari −8.500 (malikin alacağı) olur. Malike ödeme ödeme fişiyle yapılır ya da 2028 aidatından düşmesi beklenir.
7. Aidat 3 aylık olsaydı (ayar **3 aylık**): dönemler 2027 1.–4. çeyrek, her biri 18.000 / 4 = **4.500 TL**, her çeyreğe ayrı vade.

## Dikkat edilecekler

- **Önce gün kapanışı:** kiralama payı, haftanın son gecesinin gün kapanışı yapılmadan ve konaklamalar çıkış yapmadan hesaplanmaz.
- **Malik kullanımı da konaklamadır:** girişte kimlik ve KBS bildirimi otelde olduğu gibi zorunludur; malikin yanındakiler girişte eklenir.
- **0 TL rezervasyon:** malik kullanımının oda ücreti yoktur; konaklamadaki harcamalar (restoran, minibar, spa) folyoya yazılır ve çıkışta ödenir.
- **Takas o yıl içindir:** tapu değişmez. Kalıcı değişiklik hisse devriyle (Düzelt / devret) yapılır.
- **Giriş günü değişikliği:** ayardaki giriş günü değişince açılmış rezervasyonlar eski tarihlerinde kalır; yalnız yeni dağıtımlar yeni güne göre açılır. Sezon başında değiştirmeyin.
- **Daireyi kapatmak:** bakım için daireyi kapatmadan önce Haklar takviminde o haftaların maliklerini kontrol edin; kapalı daireye dağıtım "açılamadı" olur.
- **KDV ve fatura:** aidat tahakkuku KDV'siz bir cari borcudur, fatura kesmez. Aidatı faturalamanız gerekiyorsa tahakkuk yerine Faturalar'dan malike serbest fatura kesin (serbest fatura da cariye borç yazar; ikisini birlikte yaparsanız borç iki kez yazılır).

## Sık sorulanlar

- **Malik kullanımı rezervasyonunun tarihini değiştiremiyorum ("TIMESHARE_MANAGED").** Malik haftası ve puanlı konaklamanın tarih, tip ve fiyatı ön bürodan değişmez. Haftayı değiştirmek için takas, bırakmak için **Kiraya ver**, puanlı konaklama için iptal edip yeniden ayırın.
- **Ön büroda iptal edemiyorum.** Aynı sebep: malik haftası **Kiraya ver**, puanlı konaklama **Puanlı konaklamalar → İptal et** ile iptal edilir (puan iadesi kuralı orada işler).
- **Hücre "açılamadı" (×) gösteriyor.** Üzerine gelin: çoğunlukla daire o hafta başka rezervasyonla dolu ya da kapalıdır. Rezervasyonu taşıyın / daireyi açın, sonra Haklar takviminde **yılı dağıt** (açılamayanları yeniden dener) ya da malik kartında **Geri al**.
- **Hücre gri nokta (·): hisse var ama dağıtılmadı.** Yıl henüz dağıtılmamış (ayarda otomatik dağıtım kapalı olabilir) ya da hafta geçmiş. Yönetim **yılı dağıt**.
- **53. hafta hissesi bu yıl görünmüyor.** Yıl 52 haftalık; kullanım **Bu yıl yok**. 53 haftalık yıllarda (cumartesi girişte 2028, 2033 …) dağıtılır.
- **Takas listesinde karşı malikin haftası çıkmıyor.** Karşı hafta aynı yılın, malik kullanımındaki (girişi yapılmamış, başlamamış, kiraya verilmemiş) bir haftası olmalı ve başka açık takasta olmamalı.
- **"Bu hafta için açık takas talebi var".** Haftanın açık talebi var; önce onu sonuçlandırın (Vazgeç / Reddet).
- **Malik "aidatımı ödedim" diyor ama engel sürüyor.** Tahsilat malikin **kendi carisine** (malik kartının üstündeki KIS-… kodu) işlenmiş mi? Başka cariye işlendiyse aidat ödenmemiş görünür. Doğruysa en geç bir saat içinde engel kalkar; beklemeden **Geri al**.
- **Kiralama payı yazılmadı.** Hafta bitti mi, son gecenin gün kapanışı yapıldı mı, o haftanın bütün konaklamaları çıkış yaptı mı (içeride ya da gelmesi beklenen kalmamalı)? Hepsi tamamsa **Payı hesapla**.
- **Puan yetmiyor ama kartta puan görünüyor.** Süresi geçmiş kovalar sayılmaz (üstü çizili). Kova geçerliliği ayardadır.
- **Puanla konaklama düğmesi kapalı / "puan tablosu eksik".** Daire tipinin puan tablosu satırında üç sezonun da puanı girilmeli (Devremülk ayarı).
- **Aynı misafiri iki kez malik yapamıyorum.** Bir misafir kartının tek malik kartı olur; ikinci hisse aynı malike eklenir.
- **İki malik kartını birleştiremiyorum.** Misafir birleştirmede iki kartın da malik kartı varsa birleştirme reddedilir (hisseler, puan ve cari ayrı). Yalnız biri malikse malik kartı kalan karta taşınır.
- **Tesis türünü değiştiremiyorum.** Geçerli (bu yıl ya da sonrası) hisse varken tür değişmez; hisselere bitiş yılı verildikten sonra değiştirilebilir.

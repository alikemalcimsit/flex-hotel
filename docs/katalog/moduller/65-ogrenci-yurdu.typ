#import "/sablon/standart.typ": *

#let musteri(veri) = tanitim(
  veri,
  giris: [Öğrenci yurdu otelden farklı işler: oda değil yatak satılır, konaklama gece gece değil dönem dönem alınır, ücret taksitle ödenir, öğrencinin velisi vardır ve gece kapı kapanır. FlexHotel'in yurt paketi bunları aynı çekirdeğin üstüne kurar: her yatak sistemde bir odadır, dönemlik kayıt o yatağa dönem boyunca açılan bir rezervasyondur. Böylece oda planı, ön büro girişi, folyo, kasa, fatura ve KBS kimlik bildirimi yurtta da kendiliğinden çalışır; yurda özgü olan öğrenci kartı, veliler, taksit takibi, kapı, yoklama ve yemek listesi üstüne eklenir.],
  rakam: (("1 yatak", "1 rezervasyon"), ("12 taksit", "kayıt başına en fazla"), ("20 sn", "çift okutma koruması"), ("Gecede 1", "yoklama zili")),
  adimlar: (("Oda", "kız / erkek · yataklar"), ("Dönem", "tarih · ücret · plan"), ("Öğrenci", "okul · veli · kart"), ("Kayıt", "yatak · taksit"), ("Kapı", "kart · yoklama"), ("Taksit", "ödeme · gecikme")),
  akis-aciklama: [Yurt müdürü odaları (kız / erkek / karma) ve yataklarını açar, dönemi ve yatak tipine göre dönem ücretini girer. Ön büro öğrenci kartını (okul, veliler, giriş kartı) açar ve öğrenciyi uygun bir yatağa dönemlik kaydeder: sistem cinsiyete uygun, boş yatakları oda arkadaşlarıyla gösterir; taksit planı önizlenir. Kayıt yatağa rezervasyon açar; öğrenci geldiğinde ön büro girişi yapar (KBS bildirimi gider). Ödemeler folyoya alınır, taksitler kendiliğinden kapanır; gecikme olursa yurt yetkililerine zil düşer. Kapıda kart okutulur; giriş saati sınırından sonra içeride olmayan ve izni olmayan öğrenciler yoklamada görünür.],
  ozellik: (
    ("Yatak bazında oda", "Yurt odası kız, erkek ya da karma; yataklar harfle (101-A, 101-B) çekirdeğin oda kaydıdır. Oda planı, kat hizmetleri ve müsaitlik yatağı tek tek görür. Oda numarası değişince yataklar da yeniden adlanır; dolu yatak kaldırılamaz, oda cinsiyeti oradaki öğrencilerle çelişemez."),
    ("Öğrenci kartı ve veliler", "Ad, iletişim, kimlik ve cinsiyet misafir kartında (CRM ile ortak); okul, bölüm, sınıf, öğrenci no, giriş kartı ve beslenme / alerji notu öğrenci kartında. En az bir, en fazla dört veli; biri ilk aranacak. Aynı telefonla başka adlı kart varsa sistem sorar."),
    ("Dönemlik kayıt", "Açık dönem + cinsiyete uygun, ücreti girilmiş, tarihlerde boş yatak (oda arkadaşları görünür). Dönem başladıktan sonraki kayıtta kalan geceye düşen ücret önerilir; indirim yurt müdüründe ve gerekçeli. Kayıt yatağa rezervasyon açar (dönem ücreti − indirim, gecelere dağılır); aynı dönemde ikinci kayıt, dolu yatak ve kapalı dönem reddedilir."),
    ("Taksit takibi", "Plan: taksit sayısı, ilk vade, ay aralığı; geçmiş vadeler bugüne birleşir. Ödemeler folyodan (kasa, kart, havale, sanal POS) gelir, en eski taksit önce kapanır. Taksit ekranı dönemin özetini, gecikmişleri ve velinin telefonunu gösterir; günde bir gecikme zili."),
    ("Kapı ve yoklama", "USB kart okuyucu (kapı bilgisayarında) ya da turnike (açık API). Yön öğrencinin son durumuna göre; yalnız yurtta yerleşik öğrenci geçer; reddedilen denemeler de kayda geçer. Giriş saati sınırından sonraki girişler geç işaretlenir; izinli dönüş geç sayılmaz. Yoklama içeride / izinli / yok; sınır geçince eksik varsa zil."),
    ("Yemek listesi", "Pazartesiden pazara kahvaltı, öğle ve akşam; kalori ve not. Geçen haftayı kopyalama, yazdırma. Mutfak düzenler, yurt personeli görür."),
  ),
  neden: [Yurt yazılımlarının çoğu ayrı bir ürün olarak yazılır ve muhasebe, fatura, kimlik bildirimi gibi işleri ya yapmaz ya da ikinci kez, eksik yapar. Burada yurt, otel çekirdeğinin bir türüdür: bir yatak bir oda, bir dönem bir rezervasyondur. Öğrencinin parası otelin parasıyla aynı folyo ve kasadan geçer, aynı faturayı ve muhasebe kaydını üretir, KBS bildirimi aynı kuralla gider. Yurda özgü kurallar (cinsiyet, veli, taksit, gece yoklaması) bu çekirdeğin üstüne, yanında değil, eklenir. Zincir içinde otel ve yurt aynı panelden yönetilir.],
  rol: (
    ([Yurt müdürü], [Oda ve yatakları, dönemleri ve dönem ücretlerini tanımlar; kayıtta indirim yapar; yurt ayarlarını (giriş saati sınırı, ziller) değiştirir; her şeyi görür.]),
    ([Ön büro], [Öğrenci kartı ve veli, dönemlik kayıt, taksit planı, izin; kapıda kart okutma ve kartsız giriş-çıkış. Yerleşme ve ayrılış (giriş / çıkış) ön büro ekranından.]),
    ([Muhasebe], [Taksit durumunu ve gecikmeleri izler; tahsilat folyo / kasa ekranından.]),
    ([Mutfak], [Haftalık yemek listesini düzenler.]),
  ),
  baglantilar: (
    "*Oda ve rezervasyon çekirdeği (3, 4, 5, 6):* yatak odadır; kayıt rezervasyondur; yerleşme / ayrılış ön büroda.",
    "*Folyo, kasa, fatura (15, 17, 49):* dönem ücreti gecelik tahakkuk eder, ödemeler folyoya alınır, fatura folyodan.",
    "*KBS (58):* yerleşmede öğrencinin kimlik bildirimi otelle aynı kuralla.",
    "*Zincir (63):* yurt, zincirde bir tesis olarak; yeni tesis sihirbazı türü de kopyalar.",
    "*Açık API (61):* turnike, \"Yurt kapısı: kart okutma\" kapsamlı anahtarla bağlanır.",
  ),
)

#let teknik(veri) = teknik-bolum(
  veri,
  mimari: [Dikey paket altyapısı: `contracts/verticals.js` (tür listesi ve bildirgeler: menü bölümü, çekirdek menü adları, konaklama temizliği), `Hotel.vertical`. Sözleşme: `contracts/dormitory.js` (taksit planı ve dağılımı, kalan gece ücreti, giriş saati sınırı ve geç giriş, kart numarası, şemalar; açık API turnike şeması). Sunucu: `modules/dormitory` (`rooms` oda ve yataklar, `students` öğrenci ve veliler, `terms` dönemler, `enrollments` yatak seçenekleri / kayıt / plan, `installments` taksit durumu, `access` kapı, `leaves` izin ve yoklama, `meals`, `settings`, `jobs`). Çekirdek uzantıları: `createReservation` `onCreated` kancası, `deleteRoomInTransaction`, kat hizmetinde türe göre konaklama temizliği. Ekran: `pages/dormitory`, menüde türe bağlı bölüm. Şema: `DormRoom`, `DormStudent`, `DormGuardian`, `DormTerm`, `DormTermFee`, `DormEnrollment`, `DormInstallment`, `DormAccessLog`, `DormLeave`, `DormMeal`, `DormSettings`; `Room.dormRoomId` / `bedLabel`.],
  kural: (
    ("Tür", "Yurt uçları tesis yurt değilse 409 `NOT_DORMITORY`. Yurtta süren / başlayacak kayıt varken tür değişmez (409 `VERTICAL_IN_USE`). Menüde `verticals` taşıyan bölüm yalnız o türde; çekirdek madde adları bildirgeden (`nav.vertical.*`)."),
    ("Kayıt", "Dönem açık, yatak yurt odasında ve oda cinsiyete uygun, yatak tipinin dönem ücreti var; yerleşme günü dönem içinde ve bugünden önce değil; indirim `dormitory.manage` ister, gerekçeli, ücreti aşmaz. `createReservation` (elle fiyat, oda atanmış, onaya gönderilmez) + aynı transaction'da kayıt ve plan; öğrenci satırı kilitli denetlenir: aynı dönemde süren başka kayıt varsa 409 `ALREADY_ENROLLED` ve rezervasyon da geri alınır. İstek kimliği tekrarında ilk kayıt döner."),
    ("Taksit", "`buildInstallmentPlan`: eşit bölme, kuruş artığı ilk taksite, ay sonu kırpma (31 Ocak + 1 ay = 28/29 Şubat), geçmiş vadeler bugüne birleşir. `allocateInstallments`: ödenen = kaydın rezervasyonuna bağlı folyoların `paymentsTotal` toplamı (taşınmış folyolar hariç); en eski vade önce; fazla ödeme alacak, eksi toplam sıfır. Planı yeniden kurmak toplamı rezervasyonun güncel tutarından alır."),
    ("Kapı", "Kart → öğrenci (tesiste tekil kart, kısmi indeks); yerleşik kayıt (`CHECKED_IN`) yoksa `DENIED` (`NO_ACTIVE_STAY`), tanımsız kart `UNKNOWN_CARD` — ikisi de kayda geçer. Öğrenci satırı kilitli: yön son duruma göre, 20 sn içinde tekrar okutma yeni kayıt açmaz. Geç giriş: sınır + hoşgörü ile 06:00 arası, o an süren izin yoksa."),
    ("Yoklama ve zil", "Yerleşik öğrenci: içeride / süren izinli / yok. İş 5 dakikada bir: sınır geçtiyse ve bu sınır için çalmadıysa ayar satırında son sınır koşullu yazılır (iki süreçte tek zil), 2 saatten bayat sınırda zil çalmaz. Gecikmiş taksit zili günde bir (son gün koşullu)."),
    ("Yatak kaldırma", "Çekirdeğin oda silme kuralları aynen (`deleteRoomInTransaction`): aktif rezervasyon, yeni fazla satış, açık arıza kaydı; kilit sırası oda tipi → oda. Odanın son yatağı kaldırılmaz; oda silme her yatağı aynı kuralla siler."),
    ("Yemek listesi", "Tesis + gün + öğün tekil; boş liste öğünü siler; sürüm denetimi (ekranın gördüğü `updatedAt`, boş öğünde `null`). Hafta kopyası boşları doldurur ya da üzerine yazar."),
  ),
  tutarlilik: (
    "*Tek kural iki yerde:* taksit planı önizlemesi ve sunucu aynı fonksiyon; formlar sunucunun şemasıyla doğrulanır.",
    "*Tek para defteri:* taksit tahsilatı diye ayrı kayıt yok; folyo ve kasa kaynak, taksit durumu hesaplanır.",
    "*Çekirdek kuralları:* yatak silme, müsaitlik, giriş / çıkış, KBS çekirdeğin servislerinden; yurt kodu kopyalamaz.",
    "*İz:* oda / yatak, öğrenci, veli, dönem, kayıt, plan, izin, yemek ve ayar değişiklikleri denetim kaydına; kapı kayıtları kendi tablosunda.",
  ),
  olcek: (
    ("Öğrenci, kayıt, kapı, izin listeleri", "zaman + kimlik imleci, indeksli"),
    ("Oda listesi", "(numara, id) imleci; yatak doluluğu tek sorguda"),
    ("Taksit ekranı", "dönem başına 3 sorgu (kayıt + plan, folyo toplamı `groupBy`), dağılım bellekte"),
    ("Yoklama", "yerleşik öğrenciler + süren izinler, 2 sorgu"),
    ("Zil işleri", "yalnız yurt türündeki tesisler, tesis başına koşullu sahiplenme"),
  ),
  olcek-not: [Taksit ve yoklama ekranları bir dönemin / yerleşik öğrencilerin tamamını okuyup bellekte süzer: sınır yatak sayısıdır (en büyük yurt birkaç bin yatak; taksit taraması kayıt başına 10.000'de kesilir ve ekranda söylenir). Kart okutma öğrenci satırını kilitler; aynı öğrencinin eşzamanlı okutmaları sıraya girer, farklı öğrencilerinki birbirini beklemez.],
  test-notu: [Sözleşme (31): ay ekleme, taksit planı (artık, ay sonu, geçmiş vade birleşmesi, sınır), ödeme dağılımı (gecikmiş, bugün, kısmi, fazla ödeme, iade), kalan gece ücreti, yatak harfleri, cinsiyet, kart numarası, yön, kayıt durumu, giriş saati sınırı (İstanbul, gece yarısından sonraki sınır, yaz saatli bölge), yoklama, hafta; şemalar; katalog. Entegrasyon (gerçek PostgreSQL, 10): tür ve izinler; oda / yatak (numara tekil, ekle / kaldır, dolu yatak, cinsiyet çelişkisi, yeniden adlandırma); öğrenci (kart tekil, veli kuralları); kayıt (rezervasyon, tutar, plan toplamı, indirim yetkisi, cinsiyet, ikinci kayıt ve geri alma, dolu yatak, tekrar, kapalı dönem, kaydı olan dönemin tarihi); taksit dağılımı ve gecikme zili; kapı (red, giriş / çıkış, çift okutma, tanımsız kart, geç giriş, izinli dönüş); yoklama ve zil, izin çakışması; yemek listesi (sürüm, kopya); açık API turnikesi; tür kilidi ve konaklama temizliği.],
  degistir: (
    ("Yeni dikey paket (64, 66, 67, 68)", "`HotelVertical` enum'una değer (migration), `VERTICAL_MANIFESTS`'e bildirge (menü bölümü, çekirdek adları, temizlik), menüye `verticals` taşıyan bölüm, `nav.vertical.*` İngilizce adları."),
    ("Kart okuyucu markası", "Turnike açık API'nin `/v1/dorm/access` ucunu çağırır; panelde USB okuyucu klavye gibi yazar, ek yazılım gerekmez."),
    ("Taksit tahsilatında yeni kural", "`allocateInstallments` (sözleşme) — ekran ve iş aynı fonksiyonu kullanır."),
  ),
  devir: (
    "*Veliye bildirim:* gecikmiş taksit ve yoklama için veliye SMS / WhatsApp şablonu (bildirim modülünün kanallarıyla) yazılmadı; zil yalnız personele.",
    "*Öğrenci portalı:* yemek listesi ve taksit durumu misafir portalında gösterilebilir (portal yurt türünü tanımıyor).",
    "*Taksit faturası:* dönem ücreti gecelik tahakkuk eder; taksit başına fatura isteyen yurt için fatura modülünde taksit bazlı kesim gerekir.",
  ),
)

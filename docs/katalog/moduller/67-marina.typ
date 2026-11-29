#import "/sablon/standart.typ": *

#let musteri(veri) = tanitim(
  veri,
  giris: [Marina otelden farklı işler: oda değil bağlama yeri satılır, misafir değil tekne gelir ve her teknenin boyu, eni, su çekimi vardır; fiyat metre başınadır, bağlama günlük, aylık ya da sezonluk yapılır; elektrik ve su sayaçtan okunur; tekne karaya alınır, yıkanır, boyanır. FlexHotel'in marina paketi bunları aynı çekirdeğin üstüne kurar: her bağlama yeri sistemde bir odadır, bağlama sözleşmesi o yere açılan bir rezervasyondur. Böylece iskele planı, ön büro girişi, folyo, kasa, fatura ve KBS kimlik bildirimi marinada da kendiliğinden çalışır; marinaya özgü olan tekne kartı, yer önerisi, metre fiyatı, sayaç ve kara hizmetleri üstüne eklenir.],
  rakam: (("1 yer", "1 rezervasyon"), ("3 ölçü", "boy · en · su çekimi"), ("0,0001", "sayaç fiyat hassasiyeti"), ("Günde 1", "sözleşme ve sigorta zili")),
  adimlar: (("İskele", "yerler · ölçü · enerji"), ("Tarife", "metre fiyatı · sezon"), ("Tekne", "ölçü · sahip · sigorta"), ("Sözleşme", "uygun yer · tutar"), ("Sayaç", "okuma · folyo"), ("Kara", "çekme · yıkama · folyo")),
  akis-aciklama: [Marina müdürü iskeleleri ve bağlama yerlerini (en büyük boy, en, derinlik, elektrik, su, sayaç numarası) tek tek ya da toplu açar; günlük, aylık ve sezonluk tarifeleri (metre fiyatı, en küçük faturalanan boy, sezon tarihleri) ve kara hizmeti listesini girer. Ofis tekne kartını açar (sahibi misafir kartıdır) ve sözleşme yapar: sistem tekneye sığan, tarihlerde boş yerleri en küçükten önerir ve tutarı metre fiyatı × yuvarlanmış boy × birim olarak hesaplar. Tekne gelince ön büro girişi yapar (KBS bildirimi gider). Marinero sayaçları iskele iskele okur; tüketim yerdeki teknenin folyosuna yazılır. Kara hizmeti "yapıldı" denince teknenin folyosuna düşer. Biten sözleşmeler ve sigortası olmayan bağlı tekneler günde bir kez zile düşer.],
  ozellik: (
    ("İskele ve bağlama yeri", "İskele kodu ve adı; yer numarası iskele + numara (A-12) ve doğal sırayla listelenir (A-2, A-10'dan önce). Yerin en büyük boyu, eni, derinliği, elektriği (A), suyu ve sayaç numaraları; bağlama sınıfı oda tipidir. Toplu açma (A-1 … A-40), iskele kodu değişince numaralar da değişir; dolu yer küçültülemez, kaldırılamaz."),
    ("Tekne kartı", "Ad, tür (yelkenli, motoryat, gulet, katamaran, şişme bot), boy (LOA), en, su çekimi, bayrak, ruhsat, bağlama limanı, kaptan ve sigorta (şirket, poliçe, bitiş). Sahibi misafir kartı: iletişim, kimlik, folyo onun adına; aynı telefonla başka adlı kart varsa sistem sorar. Sigortası bitmek üzere olan tekneler süzgeçte."),
    ("Bağlama sözleşmesi", "Günlük (ayrılış günü), aylık (ay sayısı) ya da sezonluk (tarifenin sezonu). Uygun yerler: tekneye sığan (boy, en, su çekimi), tarifenin sınıfında, tarihlerde boş ve kapalı olmayan — en küçük uygun yer önce, boşluk görünür. Tutar = metre fiyatı × faturalanan boy (yukarı yuvarlanmış, tarifenin en küçük boyundan az değil) × birim; sezon başladıysa kalan geceye düşen tutar önerilir; indirim yetkili ve gerekçeli."),
    ("İskele planı", "Bir iskelenin yerleri satır, günler sütun; her sözleşme teknenin adı ve boyuyla şerit (bağlı / gelecek / ayrıldı), arıza / bakım ayrı şerit. Bugünün özeti: yer, bağlı, kapalı, boş. Şeritten sözleşmeye geçilir."),
    ("Sayaç okuma", "İskele iskele okuma turu: her yerin sayaç numarası, son okuması ve yerdeki tekne; yeni değer yazılınca tüketim ve tutar önizlenir. Tüketim bağlı teknenin folyosuna, yer boşsa başlangıç değeri; sayaç değişimi işaretlenir. Birim fiyat (4 ondalık) okumaya yazılır; yanlış son okuma gerekçeyle geri alınır, kalem ters kayıtla düşer."),
    ("Kara hizmetleri", "Karaya alma, denize indirme, yıkama, zehirli boya, karada bekleme (gün), pis su boşaltma … adet ya da tekne metresi başına. Sipariş planlanır, \"yapıldı\" denince teknenin sözleşmesinin folyosuna yazılır; yapılmışın iptali yetkili ve ters kayıtlı. Planlı siparişte teknenin şu anki yeri görünür."),
  ),
  neden: [Marina yazılımları çoğu zaman ayrı bir ürün olarak yazılır ve fatura, muhasebe, kimlik bildirimi gibi işleri ya yapmaz ya da ikinci kez yapar. Burada marina, otel çekirdeğinin bir türüdür: bir bağlama yeri bir oda, bir sözleşme bir rezervasyondur. Tekne sahibinin parası otelin parasıyla aynı folyo ve kasadan geçer, aynı faturayı ve muhasebe kaydını üretir. Marinaya özgü kurallar (tekne sığar mı, metre fiyatı, sayaç, kara hizmeti) bu çekirdeğin üstüne eklenir; ön büro bir tekneyi sığmadığı yere taşımaya kalkarsa çekirdeğin kendisi durdurur. Zincirde otel, yurt ve marina aynı panelden yönetilir.],
  rol: (
    ([Marina müdürü], [İskeleleri ve yerleri, tarifeleri, hizmet listesini ve sayaç fiyatlarını tanımlar; sözleşmede indirim yapar; yanlış okumayı ve yapılmış hizmeti geri alır; her şeyi görür.]),
    ([Ofis / ön büro], [Tekne kartı ve sahip, bağlama sözleşmesi, kara hizmeti siparişi; tekne gelince giriş, giderken çıkış; ödeme ve fatura.]),
    ([Marinero], [Sayaç okuma turu, kara hizmetini "yapıldı" işaretleme; ayrılış sonrası yer kontrolü (kat hizmetleri panosundan).]),
    ([Muhasebe], [Sözleşmeleri, bakiyeleri ve folyoları izler.]),
  ),
  baglantilar: (
    "*Oda ve rezervasyon çekirdeği (3, 4, 5, 6):* yer odadır; sözleşme rezervasyondur; giriş / çıkış ve oda değişikliği ön büroda (tekne sığmazsa çekirdek reddeder).",
    "*Folyo, kasa, fatura (15, 17, 49):* bağlama ücreti gecelik tahakkuk eder; sayaç ve kara hizmeti folyoya kalem olarak; fatura folyodan.",
    "*Kat hizmetleri ve teknik (14, 13):* ayrılış sonrası yer kontrolü görevi; yer kapatma (arıza / bakım) çekirdeğin oda kapatmasıyla.",
    "*KBS (58):* giriş yapılınca sahibin kimlik bildirimi otelle aynı kuralla.",
    "*Zincir (63) ve yurt (65):* marina zincirde bir tesis; dikey paket altyapısı yurtla ortak.",
  ),
)

#let teknik(veri) = teknik-bolum(
  veri,
  mimari: [Dikey paket altyapısı (65): `Hotel.vertical` + `contracts/verticals.js` bildirgesi (menü bölümü `marina`, "Odalar" → "Bağlama yerleri", konaklama temizliği yok); ortak yardımcılar `lib/vertical.js` (tür denetimi, gün, gün bazlı çakışma süzgeci `overlapsDays` / `coversDay`, imleç). Sözleşme: `contracts/marina.js` (faturalanan boy, sığma, dönem, tutar ve kalan gece, sayaç tutarı, hizmet tutarı, doğal sıra anahtarı, şemalar). Sunucu: `modules/marina` (`piers` iskele / yer, `boats`, `catalog` tarife ve hizmet listesi, `contracts` yer önerisi / sözleşme, `meters`, `orders`, `plan`, `settings`, `jobs`, `shared` — folyoya kalem `postMarinaCharge`). Çekirdek uzantıları: `rooms/placement.js` (oda atamasında ve oda değişikliğinde paket yerleştirme kuralı: tekne sığmalı, öğrenci cinsiyete uygun odaya), `changeRoomTypeInTransaction`, misafir birleştirmede tekne sahipliği. Ekran: `pages/marina`. Şema: `MarinaPier`, `MarinaBerth` (anahtar `roomId`, `sortKey`), `MarinaBoat`, `MarinaTariff`, `MarinaContract`, `MarinaMeterReading`, `MarinaService`, `MarinaServiceOrder`, `MarinaSettings`.],
  kural: (
    ("Tür", "Marina uçları tesis marina değilse 409 `NOT_MARINA`. Süren / başlayacak sözleşme varken tür değişmez (409 `VERTICAL_IN_USE`, yurtla ortak tablo)."),
    ("Sözleşme", "Tarife etkin, sınıfı yere uygun; tekne sığar (`boatFitProblems`); dönem bugünden önce başlamaz. `createReservation` (elle fiyat, yer atanmış, onaya gönderilmez) + aynı transaction'da sözleşme; tekne satırı kilitli: ölçü yeniden denetlenir, aynı teknenin tarihlerde süren başka sözleşmesi varsa 409 `BOAT_ALREADY_CONTRACTED` ve rezervasyon geri alınır. Dolu / kapalı yer çekirdekte reddedilir (`ROOM_NOT_FREE`). İstek kimliği tekrarında ilk sözleşme döner."),
    ("Fiyat", "Faturalanan boy = boy yukarı yuvarlanır (bir üst metre / yarım metre), tarifenin en küçük boyundan az değil. Tutar tam sayıyla (kuruş × santimetre). Sözleşme anının metre fiyatı, boyu, birimi, liste tutarı ve indirimi sözleşmeye yazılır; tarife değişmez, yalnız pasife alınır."),
    ("Yerleştirme", "Çekirdeğin `assignLockedReservation` ve içerideki misafirin oda değişikliği `assertVerticalPlacement` çağırır: sözleşmeli tekne bağlama yeri olmayan odaya ya da sığmadığı yere taşınamaz (`NOT_A_BERTH`, `BOAT_DOES_NOT_FIT`); yurtta öğrenci yatak olmayan odaya / cinsiyete uymayan odaya taşınamaz. Yer ölçüsü ve tekne ölçüsü değişikliği yerdeki / gelecek teknelere uymalı; sınıf değişikliği çekirdeğin oda tipi kurallarıyla (aktif sözleşmesi olan yerin sınıfı değişmez)."),
    ("Sayaç", "Okuma yer satırını kilitler (kilit sırası: yer → rezervasyon → folyo); önceki okuma kilit altında okunur. Tüketim = değer − önceki (sayaç değiştiyse değer); küçükse ya da olağan dışıysa 422. Tutar = tüketim × birim fiyat (on binde bir) kuruşa yuvarlanır; yalnız bağlı (`CHECKED_IN`) teknenin folyosuna, kaynak anahtarı `marina-meter:<okuma>`. Ayrılmış ve folyosu kapalı sözleşmeye yazılmaz. Yalnız son okuma geri alınır: kalem `reverseItems` ile ters kayıt."),
    ("Kara hizmeti", "Sipariş satırı kilitli + sürüm denetimi; \"yapıldı\" teknenin bugünkü sözleşmesine (önce bağlı, yoksa bugünü kapsayan) yazar, yoksa 409 `NO_CONTRACT`. Metre başına hizmette sözleşmenin faturalanan boyu. Yapılmışın iptali `marina.manage` ve ters kayıt."),
    ("Zil", "Günde bir (ayar satırında son gün koşullu): `expiryAlertDays` gün içinde biten ve yenilenmemiş sözleşmeler; sigortası olmayan / bitmiş bağlı tekneler."),
  ),
  tutarlilik: (
    "*Tek kural iki yerde:* fiyat, sığma ve sayaç tutarı önizlemesi ile sunucu aynı fonksiyon; formlar sunucunun şemasıyla doğrulanır.",
    "*Gün sınırı tek yerde:* rezervasyon giriş / çıkışı saatli olabilir; çakışma süzgeci gün başlarıyla (`overlapsDays`), ardışık sözleşme çakışma sayılmaz (yurdun yatak önerisi de aynı süzgece geçti).",
    "*Tek para defteri:* bağlama, sayaç ve kara hizmeti aynı folyoda; geri alma ters kayıtla, silmeyle değil.",
    "*İz:* iskele, yer, tekne, tarife, hizmet, sözleşme, okuma (geri alma dahil), sipariş ve ayar değişiklikleri denetim kaydına.",
  ),
  olcek: (
    ("Yer listesi", "(`sortKey`, id) imleci, indeksli; doluluk tek sorguda"),
    ("Tekne, sözleşme, okuma, sipariş listeleri", "anahtar ya da zaman + kimlik imleci, indeksli"),
    ("Yer önerisi", "tek sorgu (ölçü + boşluk + kapatma süzgeci), en küçük yer önce, sayfa sınırlı"),
    ("Sayaç turu", "iskele başına (en fazla 200 yer); son okumalar `DISTINCT ON` tek sorguda"),
    ("İskele planı", "iskele başına, pencere en fazla 62 gün; yer / sözleşme / kapatma 3 sorgu"),
  ),
  olcek-not: [Bir iskele en fazla 200 yerdir (açılışta iskele satırı kilitli sayılır); plan ve sayaç turu iskele iskele çalışır, böylece yüzlerce yerli bir marinada da ekran tek iskelenin verisini okur. Okumalar yer bazında sıraya girer; farklı yerlerin okumaları birbirini beklemez.],
  test-notu: [Sözleşme (13): faturalanan boy (yuvarlama, en küçük boy), sığma, dönem (ay sonu kırpma, sezon), tutar ve kalan gece, sayaç tutarı (sayaç değişimi, küçük değer, olağan dışı), hizmet tutarı, doğal sıra, şemalar, katalog. Entegrasyon (gerçek PostgreSQL, 7): tür ve izinler; yerler (çekirdek oda, doğal sıra ve sayfa, kod değişimi, dolu iskele); sözleşme (yer önerisi, tutar, indirim yetkisi ve gerekçesi, çakışan ikinci sözleşme, ardışık sözleşme, dolu yer, sığmayan tekne, tekrar gönderim, günlük tutar); çekirdeğin oda atamasında yerleştirme kuralı, yer / tekne ölçü değişikliği, sınıf değişikliği; sayaç (başlangıç, folyo, tekrar, küçük değer, sayaç değişimi, geri alma); kara hizmeti (metre başına, iptal ve ters kayıt, sözleşmesiz tekne); plan, zil, tür kilidi, konaklama temizliği. Misafir birleştirmenin tablo taraması `guestId` dışındaki alanları da (tekne sahibi) kapsar.],
  degistir: (
    ("Yeni dikey paket (64, 66, 68)", "`HotelVertical` enum'una değer, `VERTICAL_MANIFESTS`'e bildirge, menüde `verticals` taşıyan bölüm; paket kaydı rezervasyona bağlıysa `rooms/placement.js`'e yerleştirme kuralı ve `settings` tür kilidi tablosuna sayım."),
    ("Sayaç donanımı", "Uzaktan okunan sayaçlar `POST /marina/meters/readings` ucuna (istek kimliğiyle) yazabilir; açık API kapsamı eklenmesi yeterli."),
    ("Fiyat kuralı", "`marinaBilledLength` / `marinaContractTotal` (sözleşme) — form ve sunucu aynı fonksiyonu kullanır."),
  ),
  devir: (
    "*Kara park alanı:* karaya alınan teknenin yeri (çekek sahası) ayrı bir \"iskele\" olarak tanımlanabilir; bugün karada bekleme hizmet satırı olarak faturalanır.",
    "*Yakıt istasyonu:* yakıt satışı POS (39) üzerinden yapılabilir; marina folyosuna aktarım için POS'ta \"odaya yaz\" bağlama yeriyle çalışır.",
    "*Uzaktan sayaç / akıllı pedestal:* okuma ucu hazır, cihaz entegrasyonu yazılmadı.",
  ),
)

# HotelOS — Modül Modül Geliştirme Maddeleri

Tarih: 5 Eylül 2026
Paylaşım: **Tek numaralar = arkadaşın, çift numaralar = Ali Kemal.**
**2.0 güncel dağılım, sıra ve çakışma kuralları:** [GOREV-DAGILIMI-2.0.md](GOREV-DAGILIMI-2.0.md) — bir modüle başlamadan önce oku.
Her modülde: **Gün sonu** = modül bitince elinde ne olacak. Altındaki maddeler = yapılacak işler, sırayla.
"Backend" = API + servis + tablo. "Ekran" = React sayfası. "Aktör" = worker/agent kodu.

**Kılavuz kuralı (24 Kasım 2026):** uygulama içi kılavuz `hotel/frontend/src/guide/*.md` (menüde "Kılavuz", `/kilavuz`).
Bir modül bitince ya da bir ekran / otomatik davranış değişince **ilgili bölüm aynı commit'te güncellenir**: ekranın yolu,
adım adım kullanım, "arka planda ne olur" ve en az bir somut örnek. Bekçi: `hotel/frontend/src/guide/guide.test.js`
(menüdeki her sayfa elle yazılan bölümlerde anılmalı; yoksa `npm test` düşer). Teknik referans (`90-teknik-referans.md`)
koddan otomatik üretilir (`npm run kilavuz`; `dev` ve `build` öncesi kendiliğinden) — menü, izin / rol, aktör bildirgeleri,
olay kataloğu, zamanlanmış işler, tablolar, modül durumu; elle düzenlenmez.

---

## 1. ÖN BÜRO (temel)

### 1. Ayarlar / parametreler — arkadaşın
**Gün sonu:** Admin, oteli tanımlayabiliyor: oda tipleri, vergiler, sezonlar, otel bilgileri girilmiş; rezervasyon modülü bu tanımları kullanabiliyor.
- [x] Backend: RoomType, Tax, Season, Hotel için listele / ekle / düzenle / sil API'leri
- [x] Ekran: Otel bilgileri formu (ad, adres, telefon, logo, para birimi, saat dilimi, check-in/out saati)
- [x] Ekran: Oda tipleri listesi + form (kod, ad, yetişkin/çocuk kapasitesi, taban fiyat, açıklama)
- [x] Ekran: Vergiler listesi + form (ad, oran, fiyata dahil mi)
- [x] Ekran: Sezonlar listesi + form (ad, başlangıç, bitiş, çarpan)
- [x] Ekran: Genel parametreler (iptal politikası, para birimi, varsayılan pansiyon)
- [x] Sidebar'a "Ayarlar" menüsü, sadece ADMIN görür

> **Diğer modüller için:** ayar verisini doğrudan Prisma'dan okumayın.
> `hotel/backend/src/modules/settings/service.js` içindeki "sıcak okuma" fonksiyonları
> cache'li ve yazmalarda kendini tazeliyor:
> `getHotelSettings`, `getActiveRoomTypes`, `getActiveTaxes`, `getActiveSeasons`, `getSeasonForDate`.
> Fiyat çarpanı seçimi `rules.js` içindeki saf fonksiyonlarda (`findSeasonForDate`,
> `resolveMultiplierForDate`) — modül 4 fiyat hesabını bunların üstüne kurmalı.
>
> Ayrıca **paylaşılan altyapı** eklendi (tüm modülleri ilgilendirir):
>
> **Veritabanı**
> - `db.js` artık soft-delete filtresini Prisma extension'ı olarak otomatik uyguluyor.
>   **`findUnique` kullanmayın, `findFirst` kullanın** — Prisma `findUnique`'in where'ine
>   `deletedAt` eklemeye izin vermediği için silinmiş kayıt dönebilir.
>   Silinmiş kayıtları da görmesi gereken yerler `prismaUnfiltered` kullanır.
> - `RoomType.code` ve `Room.number` benzersizliği artık **kısmi (partial) unique index**:
>   `WHERE "deletedAt" IS NULL`. Düz unique index, silinen bir kodun tekrar
>   kullanılmasını engelliyordu (kullanıcı listede görmediği bir kayıt yüzünden
>   "zaten var" hatası alıyordu). Prisma kısmi index'i ifade edemediği için bu iki
>   modelde `@@unique` yok — **bu tablolarda `upsert`/`findUnique` bileşik anahtarı
>   kullanılamaz**, `findFirst` + `create` deseni kullanın.
> - Sezon çakışması artık veritabanı kısıtı (`Season_no_overlap`, EXCLUDE + btree_gist).
>   Uygulama kodu da kontrol ediyor ama yalnızca daha iyi hata mesajı için;
>   garantiyi veritabanı veriyor. Sunucuda `postgresql-contrib` gerekiyor.
>
> **Kod**
> - `@hotelos/core`: event bus (katalog doğrulamalı), `correlationId` bağlamı,
>   ve **para aritmetiği** (`money.js`). Fiyat/vergi/bakiye hesaplarında
>   `Number()` ile çarpma yapmayın — `multiply`, `sum`, `percentOf`, `toMoneyString`
>   kullanın. Para/oran alanları API'de **string** taşınır.
> - `@hotelos/hotel-contracts`: zod şemaları. Sunucu doğrulaması ve React form
>   doğrulaması **aynı şemayı** kullanıyor; kuralı iki yerde yazmayın.
>   Zod'un varsayılan hata mesajları Türkçeye ayarlı (`locale.js`).
> - `lib/errors.js` (tipli hatalar → HTTP durumu + veritabanı kısıtlarının Türkçe
>   karşılıkları), `lib/pagination.js`, `lib/cache.js`, `lib/audit.js`, `lib/events.js`.
> - `app.js` ve `server.js` ayrıldı: testler `buildApp()` ile port açmadan
>   `app.inject()` kullanabiliyor (bkz. `src/app.test.js`).
>
> **Test**
> - `npm test` → tüm paketlerin birim testleri (veritabanı gerekmez).
> - `npm run test:integration -w @hotelos/hotel-backend` → gerçek veritabanı ister,
>   `TEST_DATABASE_URL` yoksa atlanır.

> **🎨 Tasarım altyapısı (15 Eylül 2026 — Ahmet):** `shared/ui` ve `hotel/frontend`
> Spark Admin şablonundan uyarlanan FlexAI renkleriyle (koyu #101010 + kırmızı
> #EF4444) yeniden giydirildi. Bu bir görev maddesi değil, mevcut modüllerin
> (1 ve 3) ekranlarının görünümünün değişmesi — veri akışı, doğrulama ve API'ler
> aynı kaldı.
>
> - `shared/ui`: `Button` (yeni `dangerSoft` varyantı — tablo satırında silme
>   düğmesi), `Card`, `Input`/`Select` (yeni `compact`)/`Textarea` (+ `trailing`
>   slotu, ör. şifre göster), `Checkbox`, `Alert`, `Badge`, `EmptyState`,
>   `Spinner`, `Icon` (tek kaynaklı SVG seti). Jetonlar `hotel/frontend/src/index.css`
>   içindeki `@theme` bloğunda (`bg-ink`, `text-sec-strong`, `rounded-card` vb.) —
>   yeni bir ekran yazarken bunlara bak, ham hex kullanma.
> - `AppLayout`: koyu yan menü (`layout/navigation.js` tek kaynaklı menü
>   listesi — yeni sayfa eklerken oraya eklenir, üç yerde ayrı ayrı değil),
>   daraltılabilir rayda, mobilde çekmece; üst barda konum satırı ve kullanıcı
>   menüsü. `store/ui.js` (zustand) rayın açık/kapalı tercihini tutuyor.
> - `PageHeader`, `TabNav`, `Toolbar`, `FormActions`, `QueryFallback`: bölüm
>   sayfalarının (Odalar, Ayarlar) ortak iskeleti — modül 2, 4, 5 vb. yeni bölüm
>   sayfası açarken bunları kullanabilir.
> - Dashboard (madde 13) **yapılmadı** — ana sayfada (`HomePage.jsx`) yalnızca
>   gerçek sistem durumu (sunucu/veritabanı/socket/önbellek) ve role göre hızlı
>   erişim kartları var, uydurma KPI/grafik yok.
> - `npm run build` ve `npm test` (176 test) temiz; yeni bağımlılık eklenmedi.

> **🔍 Genel kontrol (16 Eylül 2026 — Ahmet) — modül 1 ve paylaşılan altyapı:**
>
> - **Ayarlar iş kuralları:** oda tipinin kapasitesi, gelecekte o tipte (ya da o
>   tipin odalarında) kalacak fazla kişili rezervasyon varken düşürülemez
>   (409 `CAPACITY_IN_USE`); rezervasyon/folyo varken otelin para birimi
>   değiştirilemez (409 `CURRENCY_LOCKED`); check-out saati check-in saatinden
>   önce olmalı; logo adresi http(s) olmalı. Sezon çakışma kontrolü artık tüm
>   sezonları belleğe çekmiyor, veritabanında soruluyor.
> - **Sorgu parametresi tuzağı:** `z.coerce.boolean()` `"false"` metnini `true`
>   yapıyor. Sorgu dizesindeki mantıksal değerler için contracts'taki
>   `queryBoolean`, boş bırakılabilen sayılar için `optionalQueryInt` kullanın.
> - **"Bugün":** `@hotelos/core` → `calendarDateInTimeZone(timeZone)`; backend'de
>   `getBusinessDate(hotelId)`. `new Date()` ile UTC gün almayın.
> - **HTTP güvenliği (`lib/http-security.js`):** CORS artık yalnızca `CORS_ORIGINS`
>   listesine açık (eskiden her siteye açıktı) ve PUT/PATCH/DELETE ön kontrolüne
>   izin veriyor (eskiden panelden bu istekler geliştirme ortamında engelleniyordu);
>   `NODE_ENV=production` iken `JWT_SECRET` yoksa/kısaysa/örnek değerse sunucu açılmaz;
>   backend varsayılan olarak `127.0.0.1` dinler; `x-correlation-id` ve `x-actor`
>   başlıkları temizlenmeden log'a yazılmıyor. Yeni değişkenler `.env.example`'da.
> - **Panel:** `lib/useHotel.js` (`useHotelSettings`, `useHotelToday`) ve geçici
>   `lib/permissions.js` (`useCan`) — modül 2 gelince rol → izin eşlemesi oradan
>   gerçek oturuma bağlanır, düğmeler zaten izin adıyla gizleniyor.

> **Ek (17 Eylül 2026 — modül 7):** Genel parametrelere **telefon ülke kodu** eklendi
> (`Hotel.phoneCountryCode`, varsayılan 90, CHECK kısıtlı; `updateGeneralSettings`
> alanı gönderilmezse değiştirmez).

### 2. Kullanıcı, rol, yetki (RBAC) — Ali Kemal
**Gün sonu:** Personel kendi hesabıyla giriyor; rolüne göre menüler ve işlemler kısıtlı. Kat görevlisi folyoyu göremiyor, resepsiyon fatura silemiyor.

> **⚠️ Modül 1'den devir notu (9 Eylül 2026 — Ahmet):**
> Ayarlar modülü yazıldı ama RBAC olmadığı için iki geçici çözüm bırakıldı.
> Bunlar bilinçli, işaretli ve tek noktada duruyor — bu modülde bağlanmaları gerekiyor:
>
> 1. **`hotel/backend/src/lib/permissions.js`** — `requirePermission('...')` hook'u var ve
>    ayarlar route'larının hepsine takılı, ama **hiçbir şeyi engellemiyor** (kasıtlı: var olmayan
>    güvenliği varmış gibi göstermek istemedik). Sunucu açılışında bir kez uyarı log'u basıyor.
>    Yapılacak: fonksiyonun gövdesini `shared/auth`'un gerçek kontrolüne devret — route'lara
>    dokunmaya gerek yok, hepsi zaten izin adıyla işaretli.
>    Kullandığı izinler: `settings.view`, `settings.manage` (katalog aynı dosyada `PERMISSIONS`).
> 2. **`hotel/backend/src/lib/tenant.js`** — aktif otel `HOTEL_CODE` ortam değişkeninden
>    çözülüyor (varsayılan `DEMO`). Yapılacak: `hotelId`'yi JWT'den al. Servis katmanı zaten
>    her sorguda `hotelId` ile filtreliyor; değişmesi gereken tek şey kimliğin nereden geldiği.
>
> Frontend tarafında `App.jsx` içindeki `RequireRole` ve sidebar'daki "Ayarlar" menüsü
> sahte oturumdaki `user.role` alanına bakıyor — bunlar güvenlik sınırı değil, gerçek
> giriş gelince aynı yerden gerçek role bağlanacak.
> **Modül 7'den ek (17 Eylül 2026 — Ahmet):** "şu anki personel" (bana atanan,
> Üstlen, işi başlatana atama) `lib/staff.js → currentStaff` içinde isteğin `x-actor`
> e-postasından bulunuyor; okuma uçları 60 sn önbellekli sürümü (`currentStaffCached`)
> kullanıyor. JWT gelince yalnızca bu iki fonksiyon kimliği token'dan okumalı. Yeni
> izinler: `messages.view`, `messages.reply`, `requests.view`, `requests.manage`
> (backend ve frontend `permissions.js`). Kat görevlisi rolü tanımlanırken
> `requests.*` verilip `messages.*` verilmeyebilir — ekranlar buna göre ayrışıyor.
> Atanabilir personel listesi `/guest-requests/assignees` (aktif kullanıcılar);
> kullanıcı yönetimi senin.
- [x] Backend: gerçek login (e-posta + şifre → JWT + refresh), logout, refresh, `/me`
- [x] Backend: User CRUD API'leri (ekle, düzenle, pasife al, şifre sıfırla)
- [x] Backend: izin listesi tanımı (örn. `reservation.create`, `folio.view`, `invoice.cancel`) ve rol → izin eşlemesi
- [x] Backend: `requirePermission('...')` hook'u; her route'a eklenir
- [x] Ekran: Login sayfasını gerçek API'ye bağla (çatıdaki sahte girişi değiştir)
- [x] Ekran: Kullanıcı listesi + form (ad, e-posta, rol, aktif)
- [x] Ekran: Rol → izin matrisi (satır rol, sütun izin, checkbox)
- [x] Frontend: sidebar menüleri ve butonlar izne göre gizlenir

> **📌 Ali'ye not (guard sırası, 10 Kasım 2026 — Ahmet):** kimlik/izin guard'ları artık route'un
> **`preValidation`**'ında, `preHandler`'ında değil. Sebep: Fastify şema doğrulamasını `preHandler`'dan
> önce yapıyor; token'sız ve bozuk gövdeli istek 401 yerine 400 + alan listesi alıyordu (canlıda
> `POST /lost-items {}` → 400, `GET /reports/revenue` → 400) — korumalı ucun şeması herkese görünüyordu.
> Şimdi anonim → 401, izinsiz rol → 403, ikisi de doğrulamadan önce; izni olan kişi bozuk girdide yine 400 alır.
>
> - **Değişen:** tüm modüllerin `routes.js`'inde `{ preHandler: [withHotelContext, requirePermission(...)] }`
>   → `{ preValidation: [...] }` (seninkiler dahil; yalnız anahtar adı, guard'lar ve izinler aynı).
>   `/auth/me` ve `/auth/logout`'taki `requireAuth` da öyle. İç fonksiyon adları `permissionGuard` /
>   `anyPermissionGuard` oldu (katalog aracı `docs/katalog/araclar/olgular.mjs` buna göre okuyor).
> - **Yeni kural:** guard'ı `preHandler`'a yazarsan uygulama **açılmaz** — `app.js`'teki `onRoute`
>   denetimi (`assertGuardsBeforeValidation`, `lib/permissions.js`) route adıyla "preValidation'a taşıyın"
>   hatası verir. flex-ali'de bu değişiklikten önce başlanmış bir modülde eski kalıp varsa
>   `preHandler:` → `preValidation:` yeter. Yeni guard yazarsan `markAuthGuard(...)` ile işaretle.
> - **Değişmeyen:** gövdeye bağlı ek izin (`assertRequestPermission`) handler içinde, doğrulanmış gövdeyle
>   çalışıyor; guard olmayan `preHandler`'lar orada kalabilir. `request.requiredPermission` aynı şekilde set ediliyor.
>   Bozuk JSON (ayrıştırma hatası) hâlâ 400 — ayrıştırma `preValidation`'dan önce, şema bilgisi sızdırmaz.
> - **Testler:** `app.test.js` (anonim bozuk gövde/sorgu/yol → 401, açık uçlar doğrulamayı sürdürür;
>   doğrulama testleri artık ADMIN token'ıyla), `lib/permissions.test.js`, `rbac.integration.test.js`
>   (anonim 401 / yetkisiz 403 / yetkili 400).

### 3. Oda tipi müsaitlik & oda atama — arkadaşın
**Gün sonu:** "15-18 Ekim'de kaç Standart boş?" sorusuna sistem cevap veriyor; rezervasyona uygun oda otomatik veya elle atanıyor.
- [x] Backend: `checkAvailability(checkIn, checkOut, roomTypeId)` servisi (rezervasyonlar + bloke odalar düşülür)
- [x] Backend: `assignRoom`, `unassignRoom`, `blockRoom`, `setHousekeepingStatus` servisleri + API
      (16 Eylül'de `setRoomStatus` üç parçalı durum modeline bölündü — aşağıdaki nota bak)
- [x] Backend: Room CRUD API'leri
- [x] Ekran: Oda listesi (numara, kat, tip, doluluk, kat hizmeti, arıza) + oda ekle/düzenle formu
- [x] Ekran: Arıza kayıtları (odaya "Arızalı / Hizmet dışı" kaydı aç, geçmişi gör, iptal et / bitir)
- [x] Ekran: Müsaitlik tablosu (satır oda tipi, sütun gün, hücrede boş sayısı)
- [x] Ekran: "Oda atama" — **rezervasyon detayı yerine bağımsız ekran** (modül 4 henüz yok).
      Aynı API, Ali'nin rezervasyon detayına da takılabilir.
- [x] Aktör: room-worker paketi (manifest, `reservation.created` → oda seç → `room.assigned`; `guest.checked_out` → oda boş + kirli)
- [x] Aktör kapalıysa: "oda atanacak" manuel görevi düşer

> **Diğer modüller için — müsaitlik nasıl sorulur:**
> `modules/rooms/service.js` → `checkAvailability(hotelId, { checkIn, checkOut, roomTypeId })`
> tek sayı döner ("kaç tane satılabilir"). Takvim için `getAvailabilityCalendar`,
> atanabilir odalar için `getAssignableRooms`. **Doğrudan Prisma'dan sayı saymayın** —
> atanmış/atanmamış rezervasyon ve blok etkileşimi göründüğünden karmaşık
> (bkz. `rules.js` başındaki açıklama).
>
> **⚠️ Tarih aralığı semantiği:** konaklama ve bloklar **yarı açık** `[)` —
> 15-18 rezervasyonu 15, 16, 17 gecelerini tutar, 18'de oda boşalır ve aynı gün
> tekrar satılabilir. Sezonlar ise **iki uçtan kapalı** `[]`. İkisi bilerek farklı;
> `@hotelos/core/dates.js` içinde ayrı fonksiyonlar olarak duruyor
> (`rangesOverlapHalfOpen` / `rangesOverlapClosed`). Karıştırmak bir günlük
> kaymalara ve çifte satışa yol açar.
>
> **Veritabanı seviyesindeki yeni garantiler:**
> - `Reservation_no_double_booking` (EXCLUDE): bir fiziksel odaya çakışan iki
>   aktif rezervasyon yapılamaz — uygulama kodu ne yaparsa yapsın.
> - `RoomBlock_no_overlap` (EXCLUDE): bir odanın çakışan iki bloğu olamaz.
> - `Reservation_date_order` (CHECK): çıkış girişten sonra olmalı.
>
> **Yeni tablo:** `RoomBlock` — odanın belirli tarihlerde kullanılamaz olması
> (arıza, tadilat). `endDate` boşsa süresiz.

> **🔧 Oda durum modeli yeniden kuruldu (16 Eylül 2026 — Ahmet) — 4, 5, 6, 13, 14, 18, 20'yi ilgilendirir:**
>
> Eski `Room.status` tek sütunda birbirinden bağımsız üç şeyi karıştırıyordu
> (AVAILABLE / OCCUPIED / DIRTY / CLEANING / MAINTENANCE / BLOCKED). Sonuçları
> canlıda doğrulandı: dolu oda elle "boş" yapılabiliyordu; "kirli" bir oda aynı
> anda "arızalı" olamıyordu; MAINTENANCE'a hiçbir akış ulaşmıyordu; arıza kaydı
> bir tarihe bağlı değildi. Otelcilikte (Opera, Protel vb.) bunlar ayrı tutulur;
> artık bizde de öyle:
>
> | Parça | Nerede | Değerler | Kim değiştirir |
> |---|---|---|---|
> | **Doluluk** | `Room.occupancy` | `VACANT` Boş · `OCCUPIED` Dolu | **Yalnızca sistem** (check-in/out). Ekrandan değiştirilemez. |
> | **Kat hizmeti** | `Room.housekeepingStatus` | `DIRTY` Kirli · `CLEANING` Temizleniyor · `CLEAN` Temiz · `INSPECTED` Kontrol edildi | Personel (`PATCH /rooms/:id/housekeeping`) ve sistem |
> | **Arıza** | `RoomBlock.type` (tarihli kayıt) | `OUT_OF_ORDER` Arızalı · `OUT_OF_SERVICE` Hizmet dışı | Yönetim (`POST /rooms/:id/blocks`, `DELETE /rooms/blocks/:id`) |
>
> "Oda bugün arızalı mı?" bir sütun değil, **iş gününü kapsayan bloktan türetilir**
> (API'de `condition` + `currentBlock` alanları). Böylece "20-25 Ekim tadilat"
> önceden girilebilir ve o gün kendiliğinden devreye girer.
>
> - **Arızalı (OOO)** envanterden düşer: satılabilir oda sayısı azalır.
>   **Hizmet dışı (OOS)** envanterden düşmez: oda satılabilir sayılır ama o
>   odaya misafir yerleştirilmez (ör. perde değişimi). İkisi de atamayı engeller.
> - Blok kaldırma: başlamamış kayıt **iptal** edilir (silinir, iz kalır);
>   sürmekte olan kayıt **bitirilir** (`endDate` = bugün; OOO bitince oda kirli
>   işaretlenir, teknisyen sonrası temizlik gerekir). Geçmiş kayıt 409 `BLOCK_ENDED`.
> - Kat hizmetinde tek geçiş kuralı: `INSPECTED` yalnızca `CLEAN`'den gelir
>   (`housekeepingTransitionError` — contracts'ta, ekran da aynı kuralı kullanıyor).
> - `room.status.changed` event'i artık `field: 'occupancy' | 'housekeeping'`
>   taşıyor (`from`/`to` o alanın değerleri). `room.blocked` → `type`,
>   `room.unblocked` → `mode: 'CANCELLED' | 'ENDED'`.
> - Sistem kaynaklı değişiklik için tek giriş: `applySystemRoomState(hotelId, roomId,
>   { occupancy?, housekeepingStatus? }, gerekçe)` — satırı kilitler, audit + event yazar.
>
> **"Bugün" artık otelin saat diliminden:** `lib/business-date.js` →
> `getBusinessDate(hotelId)`. UTC kullanılınca İstanbul'da 00:00–03:00 arası
> dünün tarihi dönüyordu. Tarih karşılaştıran her yeni kod bunu kullanmalı;
> night audit (modül 18) geldiğinde tek değişecek yer burası.
>
> **Eşzamanlılık ve envanter garantileri:**
> - `lib/locks.js` → `lockRoomTypes(tx, hotelId, ids)`, `lockRooms(...)`:
>   `SELECT ... FOR UPDATE`. Sıra hep **önce oda tipleri, sonra odalar, id'ye göre**
>   — farklı sırayla kilitleyen iki işlem birbirini kilitler (deadlock).
> - Blok açma, oda silme, oda tipini değiştirme ve oda atama **yeni overbooking
>   yaratamaz** (`WOULD_OVERBOOK`, 409): işlemden önceki ve sonraki envanter
>   karşılaştırılır; zaten eksi olan bir günü daha da kötüleştirmek reddedilir.
> - Veritabanı tetikleyicisi `hotelos_guard_room_block_overlap`: arızalı odaya
>   rezervasyon yazılamaz (`Reservation_room_blocked`), rezervasyonu olan odaya
>   blok açılamaz (`RoomBlock_has_reservations`) — uygulama kodu atlasa bile.
> - `Reservation_no_double_booking` ve `Reservation_date_order` artık gün
>   başına yuvarlanmış tarihlerle çalışıyor: geç çıkış saati (ör. 14:00) aynı
>   gün 12:00'de girecek misafirle çakışma sanılmıyor.
> - Oda ataması aday listesi sayfalı; başka tipe atama `kind` ile işaretli
>   (`SAME` / `UPGRADE` / `LATERAL` / `DOWNGRADE`), kapasite aşımı `CAPACITY_EXCEEDED`.
>
> **Migration:** `20260916090000_room_status_split` — mevcut veriyi taşır
> (CHECKED_IN rezervasyonu olan oda dolu; eski BLOCKED/MAINTENANCE kirli sayılır,
> çünkü tarihsiz eski durumdan blok üretmek uydurma veri olurdu). Sunucuda
> `npm run db:migrate` değil **`prisma migrate deploy`** ile uygulanır.

### 4. Rezervasyon yönetimi — Ali Kemal
**Gün sonu:** Resepsiyon elle rezervasyon açıyor, düzenliyor, iptal ediyor; sistem müsaitlik ve fiyatı kendi hesaplıyor; grup rezervasyon ve bekleyen liste çalışıyor.
- [x] Backend: `createReservation` servisi (müsaitlik kontrolü, fiyat hesabı: taban fiyat × sezon çarpanı × gece, onay kodu üretimi)
- [x] Backend: `updateReservation`, `cancelReservation`, `markNoShow` servisleri (+ `confirmReservation`, `reinstateReservation`, grup iptali)
- [x] Backend: overbooking kuralı (kapasite aşımında reddet veya onaya gönder) — otel ayarı, onay modül 11 kuyruğunda
- [x] Backend: Guest oluştur/eşleştir (telefon/e-posta ile mevcut misafiri bul)
- [x] Backend: listeleme API'si (filtre: tarih aralığı, durum, kaynak, misafir adı)
- [x] Ekran: Rezervasyon listesi (tablo, filtre, durum rozeti)
- [x] Ekran: Yeni rezervasyon formu (misafir ara/yeni, tarih, kişi, oda tipi, pansiyon, fiyat önizleme, not)
- [x] Ekran: Rezervasyon detayı (bilgiler, durum geçmişi, iptal butonu)
- [x] Ekran: Rezervasyon detayında folyo linki — modül 15'le geldi: "Folyo" kartı (pencereler, bakiyeler, eksik oda ücreti uyarısı), folyo ekranına bağlantı; iptal / gelmedi ücreti folyo aktörüyle folyoya işlenir
- [x] Ekran: Grup rezervasyon (tek formda birden fazla oda satırı)
- [x] Ekran: Bekleyen liste (yer yoksa "listeye al", yer açılınca uyarı)
- [x] Aktör: reservation-worker paketi (`reservation.requested` → servis → `reservation.created` / `reservation.rejected`)

> **📌 Modül 4 tamamlandı (22 Eylül 2026 — Ahmet, Ali Kemal adına geçici).** Modül 13
> (günlük durum) gerçek rezervasyon verisi olmadan yazılamadığı için Ali'nin modülü
> bu dalda yapıldı. Folyo bağlantısı bilinçli olarak boş (modül 15).
>
> **Birleştirme (23 Eylül 2026):** main'e aynı modülün paralel bir sürümü de gelmişti (Ali).
> İki sürüm gerçek veritabanında aynı 11 senaryoyla sınandı (çift gönderim, son oda yarışı,
> aynı telefonda farklı kişi, telefon yazım farkı, fiyat değişince düzenleme, erken "gelmedi",
> geçmişe tarih, kanal isteğinin tekrar teslimi, atanmış odayla uzatma, bayat ekrandan iptal,
> 2500 misafir / 20 bin rezervasyonda liste-arama süresi); bu sürüm kaldı. Ali'nin modül 2'si
> (giriş, kullanıcılar, rol matrisi) olduğu gibi alındı; rezervasyon izinleri ona bağlandı.
> O sürümün `WAITLISTED` durumu şemada kaldı (enum değeri silinemez) ama yazılmıyor; kalan
> satırlar `20260923090000_waitlisted_to_entries` ile bekleme listesine taşınır.
> Rol matrisine `Hotel.permissionCatalog` eklendi (`20260923090100_role_permission_catalog`):
> matris kaydedildikten sonra kataloğa giren izin rolün varsayılanına düşer — yeni modülün izni
> matrisi kaydetmiş otelde herkese kapalı kalmaz, yöneticinin kaldırdığı izin geri gelmez.
>
> **Veri** (migration `20260922090000_reservation_management`):
> - `Reservation`: fiyat kaynağı (`priceMode` sistem/elle + `priceNote` gerekçe; elle fiyat
>   gerekçesiz yazılamaz — kısıt), `createdBy`, `confirmedAt`, iptal (`cancelledAt/By`,
>   `cancelReason`, `cancellationFee`), gelmedi (`noShowAt`, `noShowFee`). `requestId` artık
>   **tekrar gönderim anahtarı** (otel başına tekil, kısmi index). Kişi ≥ 1 yetişkin, fiyat ≥ 0 kısıtları.
> - `ReservationNight`: gece gece fiyat (taban, çarpan, sezon adı). **Gelir raporları (13, 23) ve
>   folyo (15) geceyi buradan okur.** Eski rezervasyonların geceleri migration'da toplamdan eşit
>   bölünerek aktarıldı (son gece kuruş farkını alır).
> - `ReservationGroup` (ad, kod), `WaitlistEntry` (misafir iletişimi, tip, tarih, kişi, durum:
>   yer bekliyor / yer açıldı / çevrildi / vazgeçildi / tarihi geçti).
> - `Hotel.overbookingPolicy` (REJECT / APPROVAL; Ayarlar → Genel parametreler).
> - Zil: `APPROVAL_DECIDED` (istediğim kapasite onayının sonucu), `WAITLIST_AVAILABLE`.
>
> **Olaylar:** `reservation.updated` / `confirmed` / `cancelled` / `no_show` / `reinstated`
> (envanter listelerinde; oda planı ve müsaitlik önbelleği tazelenir), `reservation.requested` /
> `rejected` (kanal), `waitlist.changed`. Canlı yayın kanalı `reservations.changed`.
> `reservation.created` gövdesine `groupId` eklendi.
>
> **API** (`/reservations`): liste (görünüm: tümü, bugün gelecek, bugün gidecek, içeride, gelecek,
> opsiyonlu; durum, kaynak, tip, grup, tarih aralığı, arama: ad / onay kodu / telefon / oda no;
> sayfalı, sayım 2000'de kesilir), `POST /quote` (tip başına boş oda + fiyat + vergi + iptal koşulu),
> `GET /guests?q=`, `POST /` (201 açıldı, 200 aynı istek, 202 onaya gitti), `POST /groups`,
> `POST /groups/:id/cancel`, `GET /:id`, `GET /:id/history`, `PATCH /:id`, `POST /:id/confirm`,
> `/cancel`, `/no-show`, `/reinstate`; bekleme listesi `GET/POST /waitlist`, `GET /waitlist/:id`,
> `POST /waitlist/:id/close`. İzinler `reservations.view` / `reservations.manage`; elle fiyat
> `reservations.price_override` (gövdeye bağlı: handler'da `assertRequestPermission` ile oturumdaki
> etkin izinlerden denetlenir; varsayılanda yönetici ve müdürde var, ön büroda yok).
>
> **Kurallar:**
> - **Envanter kilidi:** açma, grup, tarih/tip düzenleme ve geri alma → oda tipi kilidi, sonra aynı
>   transaction'da müsaitlik. Kural modül 3'ünkü: değişiklik **yeni** overbooking yaratmamalı. Son
>   odaya aynı anda gelen iki istekten biri `NO_AVAILABILITY` alır (test edildi).
> - **Tekrar gönderim:** form bir istek kimliği üretir; aynı kimlikle ikinci gönderim (eşzamanlı
>   dahil) ikinci rezervasyon ve ikinci misafir kartı açmaz. Kontrol kilidin arkasında.
> - **Fiyat:** gece = oda tipinin taban fiyatı × o gecenin sezon çarpanı (kuruşa yuvarlanır; toplam =
>   gecelerin toplamı). Oda başına; pansiyon/kişi farkı modül 28. Düzenlemede anlaşılan geceler
>   anlaşılan fiyatında kalır, eklenen geceler güncel fiyatla; tip değişirse tümü yeni tipin fiyatıyla.
>   Elle fiyatlı rezervasyonun konaklaması değişirse sunucu karar ister (`PRICE_DECISION_REQUIRED`).
>   Vergi dökümü (dahil / hariç, yalnız "Oda" kalemi) bilgi amaçlı; tahsilat folyoda.
> - **Misafir:** telefon (otelin ülke koduyla, mesajlaşmanın kuralı) ya da e-posta eşleşir ve ad soyad
>   aynıysa var olan kart; ad farklıysa personele sorulur (`GUEST_MATCH` + adaylar). Kanal isteği
>   soramayacağı için yeni kart açar. Telefon `+90…` biçiminde saklanır.
> - **Durumlar:** işlem kuralı tek yerde (`reservationActionError`, contracts): opsiyonlu → onayla;
>   bekleyen/onaylı → iptal; giriş günü gelmiş bekleyen/onaylı → gelmedi; iptal/gelmedi → çıkışı
>   geçmediyse geri al (yer denetlenir; eski oda doluysa atama kalkar). İçerideki misafirde giriş ve tip
>   kilitli; çıkış uzatılır/kısaltılır (odası doluysa reddedilir, oda planından taşıyın).
> - **Ücretler:** iptal = politika süresi içindeyse toplam × ceza oranı (`X gün öncesine kadar
>   ücretsiz`); gelmedi = ilk gece. Personel gerekçeyle vazgeçebilir (denetim izinde politika ücreti).
> - **Oda ataması:** düzenlemede atanmış oda yeni hâle uymuyorsa (tip, dolu, arızalı, kişi) atama
>   kaldırılır (`room.unassigned`); oda planından açılan rezervasyon odasıyla açılır.
> - **Overbooking politikası "onaya gönder":** yer yoksa istek modül 11 kuyruğuna (`OVERBOOKING`)
>   gider; onaylanınca aynı istek kimliğiyle kapasite aşılarak açılır (aktör: onaylayan, açan:
>   isteyen), isteyenin ziline sonuç düşer. Düzenleme/geri alma ve kanal istekleri onaya gitmez.
> - **Bekleme listesi:** envanteri artırabilen her olaydan sonra otel başına birleştirilmiş tarama
>   (2 sn), ayrıca 5 dakikada bir güvenlik taraması; yer açılınca "yer açıldı" + zil, dolunca geri
>   döner, girişi geçen kapanır. Rezervasyona çevrilince kapanır.
> - **Opsiyonlu rezervasyona onay bildirimi gitmez;** onaylanınca (`reservation.confirmed`) gider.
>
> **Ekranlar:** `/rezervasyonlar/liste`, `/rezervasyonlar/yeni` (tek oda / grup, canlı müsaitlik ve
> fiyat, elle fiyat yetkiliye, misafir eşleşme sorusu, yer yoksa tek tıkla bekleme listesi; adresten
> ön doldurma `?giris=&cikis=&tip=&oda=` ve `?bekleme=`), `/rezervasyonlar/:id` (geceler, vergi,
> iptal koşulu, grup üyeleri, geçmiş, işlemler), `/rezervasyonlar/bekleme-listesi`. Oda planında boş
> hücreye tıklamak o odayla yeni rezervasyon açar; plan çekmecesinden rezervasyon sayfasına bağlantı.
>
> **2500 kişi için:** liste index'leri (`hotelId, checkIn, id` / `createdAt, id` / `status, checkIn,
> id` / `groupId`), sayım üst sınırı, aramasız liste sürüm anahtarlı önbellekte (`/health` →
> `reservationCache`), önizleme envanter sürümüyle önbellekli takvimden, misafir araması trigram /
> ifade index'leriyle (3 harften kısa ad aranmaz), bekleme listesi taraması pencere başına tek envanter
> okuması. Test: kurallar 25 + sözleşme 17 + aktör 6 birim, 30 entegrasyon (eşzamanlı son oda, tekrar
> gönderim, grup bütünlüğü, eşleştirme, fiyat koruma, ücretler, geri alma, onay akışı, bekleme listesi,
> liste/arama, kanal isteği).
>
> **Devir:**
> - **Modül 6 (check-in/out):** `guest.checked_in` / `guest.checked_out` yayınla; durum kuralını
>   `reservationActionError`'a ekle; içerideki misafirin çıkış değişikliği hazır (`updateReservation`).
> - **Modül 8 (kanal):** `reservation.requested` yayınla (istek kimliğiyle); cevap `reservation.created`
>   ya da gerekçeli `reservation.rejected`.
> - **Modül 13 / 23 (gelir, ADR):** `ReservationNight` (otel + gün index'li).
> - **Modül 15 (folyo):** iptal / gelmedi ücreti rezervasyonda; geceler oda gelirinin kalemleri.
> - **Modül 22 (CRM):** misafir kartı düzenleme burada yok (rezervasyondan yalnızca açılır).
> - **Modül 28 (pansiyon/paket):** fiyat şu an oda başına; pansiyon farkı eklenecek yer `priceStay`.

> **⚠️ Modül 3'ten devir notu (16 Eylül 2026 — Ahmet):** oda envanteri tarafı
> rezervasyonun güvenli açılabilmesi için hazır; senin tarafında dikkat edilecekler:
>
> 1. **Müsaitlik kontrolü ve kayıt aynı transaction'da, kilitle.** Yoksa son odaya
>    aynı saniyede gelen iki rezervasyon ikisi de "1 yer var" okur ve oda iki kez satılır:
>    ```js
>    await writeWithEvents(async (tx, stage) => {
>      await lockRoomTypes(tx, hotelId, [roomTypeId]);          // lib/locks.js
>      const free = await checkAvailability(hotelId, stay, { client: tx });
>      if (free < 1) throw new ConflictError('...', 'NO_AVAILABILITY');
>      await tx.reservation.create(...);
>    });
>    ```
>    `client: tx` şart: verilmezse grup rezervasyonunda ikinci oda ilkini görmez.
>    Birden fazla tip kilitlenecekse tek çağrıda ver (`lockRoomTypes` id'ye göre sıralar).
>    `lib/write.js` → `writeWithEvents` transaction'ı ve event outbox'ını hazır veriyor
>    (`prisma.$transaction` yerine onu kullan); denetim izi aynı `tx` ile `lib/audit.js`.
> 2. **Tarih düzenleme ve iptal geri alma** da envanter tüketir — aynı kilit + kontrol.
> 3. **Veritabanı son savunma hattı:** odası atanmış rezervasyon arızalı odaya
>    (`Reservation_room_blocked`) ya da dolu odaya (`Reservation_no_double_booking`)
>    yazılırsa kayıt reddedilir; `rethrowPrismaError` bunu 409 `ROOM_NOT_FREE`'ye
>    çevirir. Bu bir **garanti**, kullanıcı mesajı değil — önce servis kontrol etmeli.
> 4. **Overbooking kuralı** için hazır parça: `rooms/rules.js` → `findNewOverbooking`
>    (önceki/sonraki envanteri karşılaştırır). "Onaya gönder" dalı modül 11 ile bağlanır.
> 5. **"Bugün" / geçmiş tarih** kontrolünde `new Date()` değil `getBusinessDate(hotelId)`.
> 5a. **Her rezervasyon yazması event yayınlamalı** (17 Eylül 2026): oda planı
>    cevapları envanter sürümüyle önbelleğe alınıyor ve canlı paneller bu event'lerle
>    tazeleniyor. `reservation.updated`, `reservation.cancelled` gibi yeni event'leri
>    `shared/core/events/catalog.js`'e ekleyince `INVENTORY_CHANGED_EVENTS` listesine de
>    ekleyin; yoksa tarih değişikliği / iptal panellerde 15 sn gecikmeyle görünür.
> 6. Oda seçimi elle yapılacaksa `GET /rooms/assignments/:reservationId/candidates`
>    ve `PUT /rooms/assignments/:reservationId` hazır; kapasite, arıza, tip farkı
>    (`kind`) ve overbooking kontrolleri içinde. Rezervasyon detay ekranın
>    "oda değiştir" düğmesini modül 5'in `PUT /plan/reservations/:id/room` ucuna
>    bağlayabilir — içerideki misafiri de doğru şekilde taşır.
> 7. **Ekranın olduğu yer:** rezervasyon listesi/detayı henüz yok ama oda planı
>    (`/oda-plani`) bir konaklamayı görmenin ve oda vermenin çalışan yolu. Modül 4
>    gelince plan ekranındaki "boş hücreye tıkla → yeni rezervasyon" adımı da açılır.

> **Modül 53'ten not (4 Kasım 2026 — Ahmet):** rezervasyon ayrıntısına `GuestPortalCard` eklendi (`guest_portal.view` ile: misafir
> portalı bağlantısı, QR, davet, online check-in durumu ve incelemesi). Online check-in'in giriş günü `reservation.updated`
> olayındaki `checkIn` ile eşitlenir: tarih değiştiren yeni bir yol bu olayı yayınlamalı.

### 5. Oda planı / takvim — arkadaşın
**Gün sonu:** Resepsiyon, tüm odaları ve rezervasyonları tek takvimde görüyor; tıklayınca detay açılıyor.
- [x] Backend: takvim verisi API'si (tarih aralığı → odalar + o aralıktaki rezervasyonlar)
- [x] Ekran: Takvim ızgarası (satır oda, sütun gece; rezervasyon renkli bar; arıza kayıtları tarih aralığında; satır başında doluluk + kat hizmeti)
- [x] Ekran: 7 / 14 / 30 günlük pencere, bugüne git, tarih seçici, kat–tip–durum filtreleri
- [x] Ekran: Bara tıkla → rezervasyon detay çekmecesi (misafir, konaklama, folyo bakiyesi, işlemler)
- [x] Ekran: Oda bekleyen rezervasyonlar şeridi (ızgarada görünmeyen talep) + otomatik ata
- [x] Frontend: socket ile canlı güncelleme; bağlantı kopunca "canlı değil" rozeti ve periyodik tazeleme
- [x] Sürükle-bırak ile **oda** değiştirme (içerideki misafir dahil, onaylı)
- [x] Ekran: Boş hücreye tıkla → o oda ve tarihle yeni rezervasyon formu — modül 4 ile açıldı
- [x] Sürükle-bırak ile **tarih** değiştirme — *(2 Aralık 2026)* barı aynı satırda yatay bırakmak giriş + çıkışı N gece kaydırır (uzunluk sabit; tutulan gece ile bırakılan sütun farkı; içerideki / bitmiş konaklamada kapalı), sağ kenar tutamacı yalnızca çıkışı uzatır / kısaltır (gelecek + içeride; çıkış > max(giriş, iş günü)). Başka satıra aynı gün = eski oda değişikliği; başka satır + başka gün reddedilir. Onay penceresi (`DateChangeDialog`) eski / yeni tarih ve gece, `POST /reservations/:id/preview` ile yeni toplam, düzenlemeyle ortak fiyat kararı (`PriceDecisionFields`; 422 `PRICE_DECISION_REQUIRED`, elle fiyat yetkisi), `expectedUpdatedAt`, sunucu hataları (yer yok, 409 `LEASE_MANAGED`); kayıt `PATCH /reservations/:id`. Saf kurallar `pages/plan/dateDrag.js` (+ test). Backend değişmedi.

> **📌 Modül 5 tamamlandı (16 Eylül 2026 — Ahmet). Diğer modüller için:**
>
> **Okuma modeli:** `modules/plan` kendi tablosu olmayan bir okuma katmanı;
> oda envanteri ile rezervasyonların kesişimini ekranın istediği şekle sokar.
> - `GET /plan?from&days&page&pageSize&...filtreler` → `window`, `summary`,
>   `items` (oda satırları + barlar), `meta`.
> - `GET /plan/unassigned?from&days` → pencereye düşen, odası olmayan kayıtlar.
> - `GET /plan/reservations/:id` → detay + `actions` (hangi işlem açık, değilse neden).
> - `PUT /plan/reservations/:id/room` → oda ver / değiştir. `DELETE` aynı yol → atamayı kaldır.
>
> **Izgara semantiği:** bir sütun bir **gecedir**; 15-18 rezervasyonu 15, 16, 17
> sütunlarını doldurur, çıkış günü boyanmaz. Pencereden taşan barlar kırpılır ve
> `continuesBefore/After` ile işaretlenir. Yerleşim hesabı saf:
> `modules/plan/rules.js` (`placeInWindow`, `buildRoomSegments`, `summarizeDays`).
>
> **Günlük özet sayfalanmaz:** ızgara 40 odalık sayfalar hâlinde gelir ama
> başlıktaki giriş/çıkış/doluluk **otelin tamamından** hesaplanır. Doluluk
> paydası satılabilir oda (toplam − arızalı); oda bekleyen rezervasyon paya dahil.
>
> **Oda değişikliği tek kapıdan:** `rooms/service.js` → `changeRoom(hotelId,
> reservationId, roomId, { reason })`. Dönen `mode`:
> - `ASSIGNED` (odası yoktu) / `MOVED` (misafir gelmemiş) → `assignRoom` yolu.
> - `IN_HOUSE_MOVED` (misafir içeride) → rezervasyonun odası değişir **ve aynı
>   transaction'da** eski oda boş + kirli, yeni oda dolu olur. Modül 6 ve 14
>   bunun üstüne kurulmalı; oda durumunu ayrıca yazmayın.
> - `UNCHANGED` → zaten o odada, yazma yapılmaz.
>
> **🔧 Revizyon (17 Eylül 2026 — Ahmet): oda değişikliği geçmişi yeniden yazmıyor.**
> İlk sürümde rezervasyonun tek `roomId`'si vardı; içerideki misafir taşınınca geçmiş
> geceler de yeni odaya yazılmış sayılıyordu. Hedef odada konaklamanın *geçmiş*
> gecelerinde bitmiş bir arıza kaydı ya da başka misafir varsa taşıma
> reddediliyordu (oda bugün tamamen boş olsa bile). Şimdi:
> - `Reservation.roomSince`: misafirin mevcut odada kalmaya başladığı gece
>   (boşsa konaklamanın tamamı o odada). Açık dilim = `[coalesce(roomSince, checkIn), checkOut)`.
> - `RoomStaySegment`: kapanmış oda dilimleri (eski oda, geceler, sebep, taşıyan).
>   Migration `20260917090000_room_stay_segments`.
> - Çifte rezervasyon kısıtı ve arıza tetikleyicisi yalnızca **açık dilime** bakar;
>   uygunluk kontrolü içerideki misafir için **kalan gecelere** bakar.
> - Müsaitlik (`buildAvailabilityCalendar`, `freeRoomsForStay`) dilimleri biliyor:
>   geçmiş gecelerde eski oda dolu, yeni oda boş görünür.
> - Izgarada taşınan konaklama iki bar olur (`movedOut` eski odada, `movedIn` yeni odada);
>   detayda "Oda geçmişi" listelenir.
>
> **Diğer revizyonlar:** günlük özet çıkış yapmış konaklamaları da sayıyor (öğlen
> "8 çıkıştan 5'i yapıldı": `departures` / `departuresDone`, `arrivals` / `arrivalsDone`;
> geçmiş gecelerin doluluğu sonradan düşmüyor); oda numaraları doğal sırada
> (1, 2, 10 — oda listesi de); ızgarada misafir adı / onay koduyla arama; görünüm
> adres çubuğunda (yenileyince kaybolmuyor, link paylaşılabiliyor); taşıma sebebi;
> bitmiş konaklamanın oda ataması kaldırılamıyor (`STAY_ENDED`).
>
> **2500 eşzamanlı panel için:** plan cevapları otelin **envanter sürümüyle**
> anahtarlanıp önbelleğe alınıyor ve aynı anda gelen aynı istekler tek hesaplamada
> birleşiyor (`lib/read-cache.js`, `lib/live-version.js`). Sürüm,
> `LIVE_VIEW_EVENTS` + ayar event'leriyle artıyor; bu yüzden **envanteri değiştiren
> her yazma bir event yayınlamalı** — yoksa ekran en fazla 15 sn bayat kalır.
> Panel tarafında değişiklik haberine ve yeniden bağlanmaya rastgele gecikme
> ekleniyor (herkes aynı milisaniyede istek atmasın). Sağlık ucunda `planCache`
> isabet oranı görünüyor.
>
> **Canlı yayın altyapısı (modül 10 ve 12'yi de ilgilendirir):** `lib/realtime.js`
> event bus'ı socket.io'ya köprülüyor; kanal odasına (`hotel:<id>:ch:inventory.changed`)
> **yalnızca "şu değişti" haberi** düşüyor (veri değil — socket kimliği henüz
> istemcinin söylediği e-posta). Panel yalnızca açık ekranın kanalına abone olur
> (`subscribe` / `unsubscribe`, `lib/socket.js` sayaçla tekler); zil haberi
> otelin tamamına değil kişi/izin odasına gider. Sunucu her haberde odadaki panel
> sayısına göre bir **yayılma süresi** söyler (`spreadMs`, en çok 8 sn); panel
> tazelemesini o pencereye rastgele yayar, yan menü rozetleri ise en çok 10 sn'de
> bir tazelenir. Panel tarafında `lib/useLiveChannel.js` (oda planı için
> `useLiveInventory` sarmalayıcısı) bu haberi alıp
> ilgili react-query anahtarlarını tazeliyor; olaylar 400 ms geciktirilerek
> toplanıyor (tek işlem birden çok event yayınlar). Activity Feed aynı köprüye
> ikinci bir kanal ekleyerek bağlanabilir.

### 6. Check-in / Check-out — Ali Kemal
**Gün sonu:** Misafir gelince tek tıkla giriş, giderken tek tıkla çıkış yapılıyor; oda durumu ve folyo otomatik değişiyor.
- [x] Backend: `checkIn(reservationId)` servisi (oda atanmış mı, kimlik bilgisi var mı kontrolü → CHECKED_IN → `guest.checked_in`)
- [x] Backend: `checkOut(reservationId)` servisi (folyo bakiyesi 0 mı kontrolü → CHECKED_OUT → `guest.checked_out`)
- [x] Backend: erken giriş / geç çıkış ücreti parametresi
- [x] Ekran: Bugün gelecekler listesi (rezervasyon, oda, durum) + "Check-in" butonu → kısa form (kimlik no, uyruk, plaka, kart/depozito)
- [x] Ekran: Bugün gidecekler listesi + "Check-out" butonu → bakiye gösterimi, bakiye varsa ödeme ekranına yönlendir
      — ödeme modül 17'de çıkış penceresinin içinden alınıyor ("Ödeme al"; çok pencerede folyo ekranına bağlantı). Kira
      sözleşmeli konaklamada (modül 64) artı bakiye çıkışı beklemez: pencere bilgi verir, ödeme isteğe bağlı (2 Aralık 2026).
- [x] Ekran: Konaklayanlar listesi (şu an içeride kim var)
- [x] Aktör: room-worker'a `guest.checked_in` → dolu, `guest.checked_out` → boş + kirli kuralları — **modül 3'te yapıldı**

> **📌 Modül 6 tamamlandı (23 Eylül 2026 — Ahmet, Ali Kemal adına geçici).** Modül 13
> (günlük durum) gerçek giriş-çıkış verisi olmadan yazılamadığı için bu dalda yapıldı.
> Ödeme ekranına yönlendirme bilinçli olarak boş (modül 17; ekran yok).
>
> **Veri** (migration `20260923120000_front_desk`):
> - `Reservation`: `checkedInAt/By`, `checkedOutAt/By` (içerideki kaydın giriş, çıkmışın iki
>   zamanı da **zorunlu** — kısıt), `earlyCheckInFee`, `lateCheckOutFee`, `vehiclePlate`, teminat
>   (`depositMethod` NONE/CASH/CARD_PREAUTH/TRANSFER, `depositAmount`, `depositReference`),
>   bakiyeyle çıkış (`checkoutOpenBalance` + zorunlu `openBalanceReason`).
> - `Guest.idType` (kimlik kartı / pasaport / diğer) + `(hotelId, idNumber)` index'i.
> - `Hotel`: `earlyCheckInFeeMode/Value`, `lateCheckOutFeeMode/Value` (yok / sabit / gecenin yüzdesi),
>   `checkInIdentityPolicy` (yalnız sahibi / bütün yetişkinler). Ayarlar → Genel parametreler.
> - Folyo tablolarına index: `Folio(hotelId, reservationId)`, `FolioItem(folioId)`, `Payment(folioId)`.
> - Zil: `CHECKOUT_OPEN_BALANCE` (`stays.checkout_open_balance` iznine).
> - **Testlerde / seed'de `CHECKED_IN` yazan herkes `checkedInAt` da yazmalı** (kısıt).
>
> **Olaylar:** `guest.checked_in` (+ `guestId`, `roomTypeId`, tarihler, `earlyCheckInFee`, `deposit`),
> `guest.checked_out` (+ `lateCheckOutFee`, `earlyDeparture`, `openBalance`), yeni
> `guest.check_in_reverted` / `guest.check_out_reverted` (room-worker doluluğu düzeltir).
> Bildirim merkezi (9) giriş/çıkış bildirimlerini kendiliğinden gönderir.
>
> **API** (`/front-desk`): `GET /summary`, `GET /arrivals?view=EXPECTED|CHECKED_IN`,
> `GET /departures?view=EXPECTED|CHECKED_OUT`, `GET /in-house?sort=`, `GET|POST /stays/:id/check-in`,
> `GET|POST /stays/:id/check-out`, `POST /stays/:id/check-in/revert`, `POST /stays/:id/check-out/revert`.
> İzinler: `stays.view` (liste; kat hizmetleri ve muhasebe de görür), `stays.manage` (giriş/çıkış,
> önizleme — kimliğin tamamını döndürür), `stays.checkout_open_balance` (yönetim).
>
> **Kurallar:**
> - **Giriş:** giriş günü gelmiş, çıkış günü gelmemiş (geç gelen ertesi gün de girer). Oda
>   verilmemişse aynı işlemde verilir. Odada önceki misafir hâlâ içerideyse, oda arızalıysa ya da
>   bu gecelerde başkasınaysa giriş olmaz; kirliyse personel onaylar. Aynı konaklamaya aynı anda iki
>   giriş: biri olur (kilit + sürüm; test edildi).
> - **Kimlik (KBS):** sahibinin belgesi zorunlu; TC kimlik no sağlamalı, pasaport biçimli. Politika
>   "bütün yetişkinler" ise refakatçi yetişkinlerin de. Refakatçi belgesinden tanınır (aynı kişiye
>   ikinci kart açılmaz); belge başka adla kayıtlıysa personele söylenir. Kimlik numarası listede ve
>   denetim izinde **maskeli** (KVKK). Teminat referansına / nota kart numarası yazılamaz (PCI).
> - **Ücret:** otelin saatine göre (sunucunun değil). Erken giriş: giriş günü, giriş saatinden önce;
>   ilk gecenin fiyatı üzerinden. Geç çıkış: çıkış günü, çıkış saatinden sonra; son gece üzerinden.
>   İstemci gördüğü tutarı gönderir, sunucu farklı hesaplarsa (saat geçti) yazmaz (`FEE_CHANGED`).
>   Personel ücreti uygulamayabilir (denetim izinde politika tutarıyla).
> - **Erken ayrılış:** bugünden sonraki geceler bırakılır — envantere döner, fiyattan düşer (personel
>   onayıyla; `EARLY_DEPARTURE`). Çıkış günü geçmişse (unutulmuş çıkış) tarih değişmez, ücret yok.
> - **Bakiye:** `bakiye = Σ(kalem × adet) − Σ(ödeme × kur)`; silinmiş kalem/ödeme ve aktarılmış folyo
>   sayılmaz; denormalize `Folio.balance`'a güvenilmez (`front-desk/folio.js`). Açıksa çıkış olmaz
>   (`BALANCE_DUE`); yetkili gerekçeyle bakiyeyle çıkar, zile uyarı düşer. **Folyo yoksa bakiye
>   bilinmiyor** sayılır (sıfır değil) ve ekran bunu söyler.
> - **Geri alma:** yalnızca aynı gün. Giriş, folyoda hareket varsa geri alınmaz. Çıkış, oda bu arada
>   başka misafire girişle verildiyse geri alınmaz; erken ayrılışta bırakılan geceler geri gelmez.
>
> **Modül 15'e (folyo) not:** billing-worker `guest.checked_in` ile folyoyu açsın; `earlyCheckInFee`,
> `guest.checked_out`taki `lateCheckOutFee` ve `deposit` kalem/ödeme olarak işlensin. Çıkış bakiye
> denetimi folyo tablolarını zaten okuyor — folyo yazıldığı gün bir şey değiştirmeden çalışır.
> **Modül 17'ye (ödeme) not:** çıkış ekranındaki "bakiye var" uyarısına ödeme ekranı bağlantısı eklenir.
> **Modül 13'e not:** `GET /front-desk/summary` gelecek / gidecek / içeride / gecikmiş sayılarını verir;
> kısa listeler için `/front-desk/arrivals` ve `/front-desk/departures` (sayfa `/on-buro`).

> **Modül 3'ten not (16 Eylül 2026 — Ahmet):** oda tarafı hazır, sen yalnızca
> event'i yayınla. `guest.checked_in` / `guest.checked_out` gövdesinde `hotelId`
> ve `roomId` olmalı; room-worker `applySystemRoomState` ile doluluğu (ve çıkışta
> kat hizmetini) değiştirir. **Oda durumunu servisinden doğrudan yazma** — doluluğun
> tek yazıcısı bu akış; ekranda "boş/dolu" değiştiren bir düğme kasıtlı olarak yok.
> Aktör kapalıysa iş "Oda dolu olarak işaretlenecek" manuel görevine düşer.
> Check-in'de ek kontrol önerisi: oda **arızalı** (`condition !== 'IN_SERVICE'`)
> ya da **kirli** ise uyar (kirli odaya giriş otelin tercihi; engellemek yerine onay iste).
>
> **Ek (16 Eylül 2026 — modül 5):** "misafir odada, odasını değiştirelim" işi
> hazır: `changeRoom(hotelId, reservationId, roomId)` rezervasyonun odasını
> değiştirir ve aynı transaction'da eski odayı boş + kirli, yenisini dolu yapar
> (oda planı ekranında sürükle-bırak ile kullanılıyor). Check-in/out akışında
> oda durumunu elle yazmayın; giriş-çıkış için room-worker, oda değişikliği için
> bu fonksiyon tek yazıcıdır.
>
> **Ek (17 Eylül 2026):** taşınmış misafirde `Reservation.roomSince` dolu olabilir.
> Erken çıkışta `checkOut`'u kısaltırken `roomSince <= checkOut` kısıtı var
> (`Reservation_room_since_valid`): taşındığı gün çıkan misafirin çıkış tarihi
> taşıma günüyle eşit olabilir, daha önce olamaz. Oda geçmişi için
> `RoomStaySegment` + açık dilim kullanılır (bkz. modül 5 notu).

> **Modül 53'ten not (4 Kasım 2026 — Ahmet):** `CheckInDialog` rezervasyonun online check-in'ini okur (`guest_portal.view` varsa) ve boş
> formu onunla doldurur (kimlik, refakatçiler, plaka; onay durumunu gösteren uyarı). Giriş kuralları değişmedi. `guest.checked_in`
> online check-in'i "giriş yapıldı"ya, `guest.check_in_reverted` onaylıya çeker. Ön büroya "Online check-in" sekmesi eklendi
> (gezinme kaydıyla; `FrontDeskPage` değişmedi).

> **📌 Ali'ye not (25 Kasım 2026 — Ahmet):** ortak `<Button>`'ın varsayılan türü artık `type="button"` (`shared/ui/src/Button.jsx`).
> Yeni rezervasyon formunda "Satır ekle / satırı sil", "Bu misafir", "Tekrar dene"; düzenlemede "İndirimi kaldır / Vazgeç"; çıkışta
> "Ödeme al" form içinde türsüzdü ve tıklayınca formu da gönderiyordu ("Farklı kişi — yeni kart aç" iki kez gönderiyordu). Formu gönderen
> düğme `type="submit"` yazmalı.

### 7. Misafir mesajları / istek takibi — arkadaşın
**Gün sonu:** Personel, misafirlerle yapılan tüm chat/WhatsApp konuşmalarını görüyor, gerekirse elle cevaplıyor; misafir istekleri görev olarak takip ediliyor.
- [x] Backend: Conversation / Message API'leri (liste, detay, mesaj gönder, okundu işaretle)
- [x] Backend: GuestRequest (istek) tablosu + API (tip: havlu, oda servisi, uyandırma; durum)
- [x] Ekran: Konuşma listesi (kanal ikonu, misafir, son mesaj, okunmamış sayısı)
- [x] Ekran: Konuşma detayı (balonlar; AI cevapları etiketli; elle cevap kutusu)
- [x] Ekran: "Manuele al" butonu (concierge bu konuşmaya karışmaz)
- [x] Ekran: İstekler listesi (oda, istek, durum, atanan) + tamamla
- [x] Frontend: yeni mesaj gelince socket ile anlık güncelleme + ses/rozet
- [x] Gerçek kanal trafiği (WhatsApp / web chat) — modül 8'de bağlandı (aşağıdaki not)

> **📌 Modül 7 tamamlandı (17 Eylül 2026 — Ahmet). Modül 8'in kısmı bilinçli olarak boş.**
>
> **Kanal yok, sözleşme var.** Gelen kutusu kanaldan bağımsız. WhatsApp / web chat
> geçidi ve AI asistanı modül 8'de; o gelene kadar ekran "bağlantı kurulmadı" der,
> personelin cevapları **"gönderim bekliyor"** olarak saklanır. Gönderilmiş gibi
> gösteren, sahte gelen mesaj üreten hiçbir şey yok. Devir sözleşmesi modül 8'in altında.
>
> **Veri** (migration'lar `20260917120000_guest_messaging`,
> `20260917121000_conversation_state_version`, `20260917130000_guest_phone_match`):
> - `Conversation`: durum (açık/kapalı), mod (`AI` / `MANUAL`), atanan, okunmamış
>   sayısı, cevap beklemenin başladığı an, son mesaj özeti, `stateVersion`.
> - `Message`: yazar (misafir / personel / AI / sistem), iç not, teslim durumu
>   (`RECEIVED`, `PENDING` → `SENT` → `DELIVERED` → `READ`, `FAILED`), kanal mesaj kimliği.
> - `GuestRequest`: kategori, öncelik, durum, hedef süre (`dueAt`), zamanlı iş
>   (`scheduledFor`), oda / konaklama / misafir, kaynak konuşma ve mesaj.
> - `Hotel.phoneCountryCode` (Genel parametreler → Misafir iletişimi).
>
> **API:** `/messaging/conversations` (imleçli liste; görünüm: açık, cevap bekleyen,
> bana atanan, atanmamış, kapalı, tümü), `/messaging/summary`, `/messaging/channels`,
> `/messaging/conversations/:id` (+ `/messages` imleçli, `POST /messages`, `POST /read`,
> `PATCH` yönetim). `/guest-requests` (liste, `/summary`, `/assignees`,
> `/room-context`, `POST /`, `POST /from-conversation/:id`, `PATCH /:id`, `POST /:id/status`).
>
> **Kurallar:**
> - Hizmet süresi önceliğe göre (`GUEST_REQUEST_SLA_MINUTES`: acil 15, yüksek 30,
>   normal 60, düşük 240 dk); uyandırma gibi zamanlı işte istenen saat. Başlatılmış
>   işi geri almak süreyi **sıfırlamaz** (gecikme gizlenemez); tamamlanmış / iptal
>   işi yeniden açmak sıfırlar (misafir yeniden bekliyor).
> - Durum geçişi tek kural: `guestRequestTransitionError` (contracts). İptal sebep ister.
> - Konuşma yönetimi `expectedStateVersion` ile korunur — misafirin yazması çakışma
>   sayılmaz; istek işlemleri `expectedUpdatedAt` ile.
> - Personel yazınca AI modundaki konuşma personele geçer; kapalı konuşmaya
>   misafir ya da personel yazınca konuşma açılır. Aynı istemci kimliğiyle ikinci
>   gönderim yeni mesaj yazmaz (çift tık, ağ tekrarı).
> - Saatler **otelin saat diliminde** girilir ve gösterilir (`zonedWallTimeToUtc`,
>   contracts; yaz saati geçişleri test edildi).
> - Misafir telefondan bulunur: kartta `+`/`00` ile yazılmış numara birebir,
>   `0` ile ya da ülke kodsuz yazılmış numara otelin telefon ülke koduyla
>   karşılaştırılır; son rakamları aynı başka ülke numarası eşleşmez
>   (`phoneMatchScore`). Aday kartlar ifade dizininden (`Guest_phone_match_idx`) gelir.
>
> **Ekranlar:** `/mesajlar` (geniş ekranda liste · konuşma · misafir/konaklama/istekler;
> dar ekranda tek sütun), `/istekler` (özet kutuları filtre olarak, kategori çipleri,
> akan geri sayım, satırdan başlat/tamamla/ata, detay + düzenleme, adres çubuğunda
> görünüm). Mesajdan tek tıkla istek; web chat konuşması oda seçilerek içerideki
> konaklamaya bağlanır. Yan menüde rozetler (cevap bekleyen konuşma / açık istek;
> süresi aşılan varsa kırmızı), sekme başlığında sayı, yeni misafir mesajında ses
> (kapatılabilir; birden çok sekmede bir kez çalar).
>
> **2500 panel için:** rozet ve sekme sayıları iki parçalı önbellekte — otel geneli
> sayılar (sürüm + dakika anahtarlı) bütün personelde ortak, yalnızca "bana atanan"
> kişi başına. Gelen kutusu ilk sayfası ve aramasız istek listeleri de sürüm
> anahtarlı önbellekte; canlı haberde yalnızca açık olan konuşmanın geçmişi
> tazelenir. Sağlık ucunda `messagingCache` / `requestCache`.
>
> **Sınırlar (bilinçli):** konaklamaya bağlama yalnızca içerideki misafir için
> (gelecek rezervasyon araması modül 4 ile gelir); "şu anki personel" geçici olarak
> `x-actor` e-postası (modül 2 notu); hazır cevap şablonları modül 9'la.

### 8. WhatsApp / web chat ile konuşarak rezervasyon — Ali Kemal
**Gün sonu:** Misafir web chat'e "15-18 Ekim 2 kişilik oda" yazıyor; AI konuşup onay alıyor; rezervasyon kendiliğinden oluşuyor, oda atanıyor, onay mesajı gidiyor.
- [x] Web chat widget'ı (siteye gömülen balon; socket ile mesaj gönder/al)
- [x] webchat-gateway paketi (widget mesajı → `guest.message.received`; `guest.message.reply` → widget'a)
- [x] whatsapp-gateway paketi (Meta Cloud API webhook doğrulama, gelen mesaj → event, giden mesaj → API)
- [x] router-agent paketi (küçük model; intent: rezervasyon / soru / şikâyet / diğer → `guest.intent.detected`)
- [x] concierge-agent paketi (LangGraph grafiği; tool'lar: `check_availability`, `request_reservation`, `get_hotel_info`; konuşma geçmişi + rolling summary; misafir "evet" demeden rezervasyon talebi basmaz)
- [x] Prompt caching + günlük token bütçesi + LlmUsage kaydı
- [x] Bütçe aşımı veya agent kapalıysa konuşma manuel göreve düşer (7'deki ekrana)
- [x] Uçtan uca demo: chat → rezervasyon → oda → onay mesajı, Activity Feed'de izlenir (entegrasyon testi, sahte modelle; gerçek model anahtar gelince)

> **📌 Modül 8 tamamlandı (24 Eylül 2026 — Ahmet, Ali'nin yerine; modül 13'ün önünü açmak için).**
>
> **Paketler:** `shared/agents/llm` (OpenAI resmi SDK adaptörü, maliyet ve bütçe
> hesabı — `usageCost`, `budgetExhausted`, `priceFor`), `shared/actor-kit`
> (`BaseLlmAgent`: izin → çağrı → kullanım kaydı; **arka plan yürütmesi**:
> `manifest.background = { maxConcurrent, maxQueued, onOverflow }`, `accepts()` ile
> ilgisiz olayı sıraya almama, `registry.idle()`), `shared/agents/router-agent`,
> `hotel/agents/concierge-agent` (LangGraph `StateGraph`), `shared/channels/whatsapp-gateway`,
> `shared/channels/webchat-gateway` (+ `widget/widget.js`, Shadow DOM, bağımlılıksız).
>
> **Akış:** misafir yazar → `receiveInboundMessage` → `guest.message.received` →
> router (küçük model, katı JSON şeması) niyeti mesaja ve hafızaya yazar →
> `guest.intent.detected` → concierge turu (en fazla 5 model çağrısı; araçlar
> `check_availability`, `get_hotel_info`, `propose_reservation`, `request_reservation`,
> `handoff_to_staff`) → misafir **yeni bir mesajda** açıkça "evet" deyince (router
> onayı + teklif önceki turda sunulmuş + fiyat/müsaitlik yeniden denetlenmiş)
> `reservation.requested` → reservation-worker → `reservation.created` → room-worker
> odayı atar → concierge onay kodunu **veritabanından, şablonla** sohbete yazar,
> konuşmayı rezervasyona bağlar. Onay kodu "talebiniz alındı" cevabından sonra
> gider (konuşma başına sıra).
>
> **Korumalar:** şikâyet / personel isteği modelsiz devredilir; günlük bütçe
> (otelin iş gününe göre, fiyat ayardan, maliyet yukarı yuvarlanır) dolunca model
> çağrılmaz, konuşma personele geçer, yönetime `AI_BUDGET` uyarısı; konuşma başına
> günlük cevap sınırı; tur sınırı; teklif 30 dk geçerli; 30 geceden uzun / 10
> kişiden kalabalık / 540 günden ileri istek personele; AI yalnızca WhatsApp ve
> web chat'te. Devirde misafire kısa bilgi (dili bilinmiyorsa modelsiz tahmin),
> konuşmaya iç not (sebep), zile `AI_HANDOFF`. 5 dk'dan uzun cevapsız AI konuşması
> süpürücü işle personele geçer (süreç çöktüyse sıradaki iş kaybolmasın).
>
> **Kanallar:** WhatsApp webhook'u `/webhooks/whatsapp/:kanalKimliği` —
> `X-Hub-Signature-256` ham gövde üzerinden doğrulanır, başka numaranın öğesi
> atlanır, tekrar gelen mesaj tek kayıt; teslim bildirimleri mesaja işlenir; 24
> saat penceresi kapalıysa "gönderilemedi" + sebep. Web chat `/webchat` socket ad
> alanı: imzalı oturum token'ı (30 gün kayar), izinli site adresi, IP ve oturum
> başına hız sınırı, "yazıyor…", "gördüm" → okundu. Gönderilmeden kalan cevapları
> dakikada bir iş gönderir (mesaj önce sahiplenilir; çift gönderim yok).
>
> **Veri** (migration `20260924090000_conversational_booking`): `AiSettings`,
> `ConversationAiState` (özet, teklifler, onay bekleyen teklif, istek kimliği,
> günlük cevap sayacı), `MessagingChannel` (sırlar şifreli JSON), `LlmUsage.conversationId`,
> kısmi index'ler `Message_pending_outgoing_idx` ve `Conversation_ai_waiting_idx`;
> `Message_internal_note_valid` artık sistem iç notuna da izin verir;
> `reservation.created` gövdesinde `source` ve `requestId`.
>
> **API:** `/ai/settings` (GET, PUT), `/ai/usage?days=`, `/messaging-channels`
> (GET, `PUT /whatsapp`, `PUT /webchat`, `POST /webchat/rotate-key`),
> `/webhooks/whatsapp/:channelId` (GET doğrulama, POST), `/webchat/widget.js`.
> **Ekranlar:** Ayarlar → AI asistanı (model, fiyat, bütçe, AI rezervasyonu
> kesin/opsiyonlu, otel bilgisi, kullanım ve maliyet), Ayarlar → Mesaj kanalları
> (WhatsApp bilgileri + webhook adresi, balon ayarı + gömme kodu); gelen kutusunda
> niyet etiketi, otomatik (onay kodu) mesajın teslim durumu, sistem iç notları.
>
> **Canlıya alırken:** `.env`'e `OPENAI_API_KEY` (yoksa ajanlar başlamaz, konuşmalar
> personelde açılır), migration uygulanır, nginx `/webhooks/`, `/webchat/` ve
> `/socket.io/` yollarını backend'e geçirir. WhatsApp için Meta uygulamasında webhook
> kurulur (adres ve doğrulama token'ı ekranda).
>
> **Bilinçli sınırlar:** WhatsApp **bildirim** (otelin başlattığı, Meta onaylı
> şablonlu mesaj — modül 9'un `registerNotificationProvider` kaydı) yapılmadı:
> şablon onayı Meta panelinde otel başına yürüyor, ayrı iş; bildirimler e-posta/SMS
> ile gidiyor. Ajan sırası, kanal kaydı ve event bus süreç içi (çok örnekli
> kurulumda paylaşılan kuyruğa taşınmalı). AI yalnızca otelin varsayılan
> pansiyonuyla fiyat verir; başka pansiyon / grup / uzun konaklama personele.

> **📌 Modül 7'den devir (17 Eylül 2026 — Ahmet): gelen kutusu hazır; kanal ve AI tarafı sende.**
> Modül 7 senin kısmını boş bıraktı, sahte doldurmadı. Bağlanma noktaları:
>
> 1. **Geçidi kaydet:** `hotel/backend/src/lib/channels.js` →
>    `registerChannel('WHATSAPP', { name: 'whatsapp-gateway' })` (dönen fonksiyon
>    kapanışta kaydı siler). Kayıt olunca ekrandaki "bağlantı kurulmadı" uyarısı kalkar.
> 2. **Gelen mesaj:** `modules/messaging/service.js → receiveInboundMessage(hotelId,
>    { channel, externalId, externalMessageId, text, displayName?, sentAt? })`.
>    **HTTP ucu yok** — webhook imzasını / token'ını sen doğrula, sonra süreç içinde
>    çağır. `externalMessageId` zorunlu: aynı webhook iki kez gelirse
>    `{ duplicate: true }` döner, tek kayıt olur. Konuşma yoksa açılır; misafir
>    telefondan / e-postadan bulunur, içerideki (yoksa yaklaşan) konaklamaya bağlanır;
>    aynı numaradan eşzamanlı mesajlar tek konuşmada toplanır.
> 3. **Giden mesaj:** personel ya da AI yazınca `guest.message.reply` yayınlanır
>    (`conversationId, messageId, channel, recipient, author`). Geçit dinler, gönderir,
>    sonucu `markMessageDelivery(hotelId, messageId, { delivery: 'SENT' | 'DELIVERED' |
>    'READ' | 'FAILED', externalMessageId?, failureReason?, at? })` ile bildirir. Durum
>    yalnızca ileri gider (geç gelen bildirim geri almaz). **Geçit kapalıyken yazılmış
>    cevaplar bekliyor:** açılışta `Message` içinde `delivery = 'PENDING'`,
>    `direction = 'OUT'`, `internal = false` olanları gönder (`hotelId + delivery` index'li).
> 4. **Concierge (AI):** `registerAutoResponder({ name })` ile kaydol. Kayıt varken
>    yeni konuşmalar `AI` modunda açılır ve ekranda "AI'a devret" görünür.
>    `guest.message.received` gövdesinde `mode` var — yalnızca `AI` ise cevap üret.
>    Cevabı `appendAiReply(hotelId, conversationId, { text, meta })` ile yaz; konuşma bu
>    arada personele alındıysa ya da kapandıysa 409 `CONVERSATION_MANUAL` döner, gönderme.
> 5. **Manuele düşme** (bütçe aşımı, ajan hatası): `updateConversation(hotelId, id,
>    { mode: 'MANUAL', expectedStateVersion })`. Misafir mesajıyla bekleme zaten
>    başladığı için konuşma "cevap bekleyen" görünümüne ve yan menü rozetine düşer.
> 6. **AI'ın açtığı istek:** personel formu `source: 'AI'` kabul etmez. Ajan istek
>    açacaksa `guest-requests/service.js`'teki `insertRequest` çekirdeğini kullanan,
>    kaynağı `AI` olan bir sarmalayıcı ekle (`createRequestFromConversation` kaynağı
>    `CONVERSATION` yazar).
> 7. **Web chat:** `externalId` = widget oturum kimliği. Misafir kimliği taşımaz;
>    personel ekranda odayı seçip konuşmayı içerideki konaklamaya bağlıyor.
>
> Kanal kaydı ve event bus süreç içi; backend çok örnekli çalıştırılacaksa ikisi
> birlikte paylaşılan bir yere taşınmalı.

### 9. Bildirim merkezi — arkadaşın
**Gün sonu:** Sistem misafire e-posta/SMS/WhatsApp, personele uygulama içi bildirim gönderiyor; her gönderim loglu; şablonlar ekrandan düzenleniyor.
- [x] Backend: Notification, NotificationTemplate, ChannelConfig tabloları + API
- [x] Backend: kanal adaptörleri (SMTP e-posta, SMS sağlayıcı, uygulama içi) — WhatsApp gönderimi **modül 8'in geçidinde** (kayıt noktası hazır)
- [x] Ekran: Şablon listesi + editör (değişkenler: {misafirAdi}, {odaNo}, {tarih} ve diğerleri)
- [x] Ekran: Kanal ayarları (SMTP bilgileri, SMS API bilgisi; WhatsApp geçit bağlanınca)
- [x] Ekran: Gönderim geçmişi (kanal, alıcı, durum, hata, tekrar gönder)
- [x] Frontend: üst barda zil ikonu, personel bildirimleri listesi
- [x] Aktör: notification-worker paketi (`reservation.created` → onay, `room.assigned` → oda bilgisi, `guest.checked_in/out` → hoş geldiniz / teşekkür; gönderim ayrı göndericide → `notification.sent/failed`)

> **Modül 7'den not (17 Eylül 2026 — Ahmet):** personel bildirimi için hazır
> event'ler: `guest.request.created` (`requestId, category, priority, roomId`),
> `guest.request.updated`, `guest.message.received`. Yeni mesaj sesi ve tercihi
> şimdilik `frontend/src/lib/inboxSound.js`'te. Misafire giden WhatsApp mesajının
> **teslimi** modül 8'in geçidinde — bildirim merkezinin WhatsApp adaptörü aynı
> geçidi kullanmalı, ikinci bir gönderici kurulmamalı.

> **📌 Modül 9 tamamlandı (17 Eylül 2026 — Ahmet). WhatsApp kısmı modül 8'e bırakıldı.**
>
> **Veri** (migration `20260918090000_notification_center`):
> - `Notification`: kuyruk + geçmiş. Metin kuyruğa girerken **dondurulur** (şablon
>   sonra değişse de giden metin görülür). Durum `PENDING → SENDING → SENT → DELIVERED`,
>   ya da `FAILED` / `CANCELLED`; deneme sayısı, sıradaki deneme, sağlayıcı kaydı,
>   hata kodu. Aynı olay iki kez işlense de ikinci bildirim açılmaz (`dedupeKey`,
>   kısmi tekil index). Durum tutarlılığı veritabanı kısıtlarıyla korunur.
> - `NotificationTemplate`: olay × kanal × dil (tr/en) başına tek metin. Kurulumda
>   16 önerilen metin yüklenir (`ensureDefaultTemplates`, seed çağırıyor).
> - `NotificationChannelConfig`: kanal ayarı; parola **AES-256-GCM ile şifreli**
>   (`SETTINGS_SECRET_KEY`), hiçbir cevapta dönmez; son test / son hata.
> - `StaffAlert` (+ `StaffAlertRead`, `StaffAlertState`): zil. Uyarı bir kişiye ya da
>   bir izne gider (kişi başına satır çoğaltılmaz); aynı konu tek uyarıda birleşir.
> - `GuestRequest.overdueAlertedAt`: gecikme uyarısı bir kez.
>
> **Akış:** olay → notification-worker (`enqueueTriggerNotifications`) → kuyruk →
> gönderici (`dispatcher.js`, `FOR UPDATE SKIP LOCKED` ile üstlenir; HTTP isteğinin
> yolunda değil) → sağlayıcı. Geçici hatada 30 sn / 2 dk / 10 dk / 30 dk arayla
> yeniden dener (en fazla 5 deneme); kalıcı hatada (yanlış parola, onaysız başlık)
> hemen vazgeçer ve yöneticinin ziline "misafire ulaşmadı" düşer (aynı gün aynı
> hata tek uyarı). Süreç gönderim ortasında kapanırsa 5 dk sonra sıraya geri alınır.
> SMS teslim raporu Netgsm'den 2 dakikada bir sorulur (`DELIVERED` / `FAILED`).
>
> **Kurallar:**
> - Oda bilgisi yalnızca giriş günü ya da misafir içerideyken gider (günler önceki
>   atamada oda değişebilir); olay geç işlendiyse ve oda yine değiştiyse eskisi gitmez.
> - Dil: Türk (ya da uyruğu bilinmeyen) misafire Türkçe, diğerlerine İngilizce;
>   İngilizce metin kapalıysa Türkçeye düşülür.
> - SMS: Netgsm şartnamesine göre uzunluk (Türkçe harf 2 karakter, en fazla 6 parça);
>   desteklenmeyen karakter şablona yazılamaz, misafir adındaki yabancı harfler
>   karşılığına çevrilir. Otel isterse **sessiz saatler** (ör. 22:00–08:00): o arada
>   sıraya giren SMS bitişte gider. Bildirimler bilgilendirme amaçlı (İYS filtresi yok).
> - Misafir kanal bazında bildirim istemiyorsa satır "gönderilmedi" olarak kalır
>   (`Guest.preferences.notifications.optOut: ['SMS', ...]` — ekranı modül 22'de).
> - Tekrar gönderim yeni kayıt açar ve misafir kartındaki güncel adrese gider.
>   Yalnızca sıradaki bildirim iptal edilir (sebep zorunlu). Kanal testleri tekrar
>   gönderilmez, zil açmaz, özet sayılarına girmez.
> - Servis katmanının alan hatası (`ValidationError(..., { field })`) artık şema
>   hatalarıyla aynı biçimde `fields` olarak döner; formlar alanın altında gösterir.
>
> **Zil (personel uyarıları):** cevapsız misafir mesajı (AI modundaysa değil) →
> konuşmanın sahibine, yoksa mesaj görenlere; acil istek ve geciken istek → isteğin
> sahibine, yoksa istek yönetenlere; aktörün personele bıraktığı iş → işin modülüne
> yetkili olanlara; misafire ulaşmayan bildirim → bildirim yöneticilerine. Kişi
> türleri susturabilir. 30 gün saklanır.
>
> **API:** `/notifications/history` (imleçli; durum, kanal, olay, arama),
> `/summary`, `/history/:id`, `POST /history/:id/resend`, `POST /history/:id/cancel`,
> `GET|PUT /templates`, `GET /channels`, `PUT /channels/:channel`, `POST /channels/test`.
> `/staff-alerts` (imleçli), `/summary`, `POST /seen`, `POST /read-all`,
> `POST /:id/read`, `PUT /preferences`. Yetki: geçmiş `notifications.view`
> (ön büroda da var), diğerleri `notifications.manage`; zil herkese (kendi uyarıları).
>
> **Ekranlar:** `/bildirimler/gecmis` (özet kutuları filtre olarak, canlı liste,
> detay: tam metin, denemeler, tekrar gönder / iptal), `/bildirimler/sablonlar`
> (olaylar; kanal ve dil; değişken çipleri; örnek değerlerle önizleme; SMS karakter
> ve parça sayacı; kaydedilmemiş değişiklik uyarısı), `/bildirimler/kanallar`
> (SMTP, Netgsm, sessiz saatler, test gönder, son hata). Üst barda zil.
>
> **2500 personel için:** uyarılar kişi başına çoğaltılmaz; rozet sunucudan bir kez
> (görülmemiş kimlikler, 99 üst sınır) gelir, sonra socket haberiyle panelde artar
> (haber yalnızca kimlik + kime taşır). Özet 5 dk + rastgele payla tazelenir,
> yeniden bağlanmada rastgele beklemeyle. Hız sınırı artık **IP + personel**
> başına (`RATE_LIMIT_MAX`, varsayılan 600/dk); nginx arkasında gerçek IP için
> `TRUST_PROXY` (varsayılan `loopback`) ve nginx'te
> `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` gerekli.
>
> **Canlıya alırken:** sunucu ortamına `SETTINGS_SECRET_KEY` (32 bayt base64;
> komut `.env.example`'da) eklenmeli — yoksa kanal parolası kaydedilemez, ekran
> bunu söyler. Anahtar değişirse kayıtlı parolalar yeniden girilir. Migration
> `20260918090000_notification_center` uygulanmalı; mevcut otel için şablonlar
> seed ile yüklenir (var olana dokunmaz).
>
> **Diğer modüllere devir:**
> - **Modül 8 (WhatsApp):** geçit açılırken
>   `modules/notifications/providers/index.js → registerNotificationProvider({ channel:
>   'WHATSAPP', name, send })`. `send({ hotelId, settings, secret, to, toName,
>   subject, text })` → `{ providerMessageId }`; hata `ProviderError(message, { code,
>   retryable, configIssue })`. Kayıt olunca Kanallar ekranında WhatsApp açılabilir;
>   şablonlar şimdiden düzenlenebilir. Meta onaylı şablon eşlemesi geçidin işi.
> - **Modül 4 / 6:** `reservation.created`, `guest.checked_in`, `guest.checked_out`
>   yayınlandığında bildirimler kendiliğinden gider (gövdede `reservationId`, varsa `roomId`).
> - **Modül 2:** zil ve "şu anki personel" geçici olarak `x-actor` e-postasıyla;
>   socket el sıkışmasındaki `auth.actor` da aynı e-posta (kişi/izin odaları buna
>   göre kuruluyor, JWT gelince kaynağı değişecek; `registerSocketHandlers`).
>   Rol → izin eşlemesi backend `lib/permissions.js`'te geçici (`permissionsForRole`);
>   modül 11'in `approvals.view` / `approvals.decide` izinleri de orada (şimdilik yalnızca `ADMIN`).
> - **Modül 11 / 12:** aktörün bıraktığı işler (`ManualTask`) zile düşüyor; modülden
>   izne eşleme `notifications/rules.js → manualTaskPermission`.
> - **Modül 22:** misafir kartına kanal bazında "bildirim istemiyor" seçeneği
>   (`preferences.notifications.optOut`).
> - Mesaj kutusundaki hazır cevaplar bu şablonlardan ayrı; modül 7'ye eklenecek.

### 10. Aktör Activity Feed + audit log — Ali Kemal
**Gün sonu:** Admin, sistemde olan biteni canlı izliyor: hangi aktör hangi event'i işledi, ne kadar sürdü, hata var mı; bir rezervasyonun tüm zincirini tek tıkla görüyor.
- [x] Backend: ActivityLog ve EventLog listeleme API'si (filtre: aktör, event, seviye, tarih, correlationId)
- [x] Backend: AuditLog (kullanıcı hangi kaydı değiştirdi; servis katmanında otomatik yazım) — **modül 1'de yapıldı**
- [x] Backend: socket.io `activity` kanalı (her log satırı anlık yayınlanır — kimliğiyle; içerik HTTP'den)
- [x] Ekran: Canlı akış (liste, otomatik kaydırma, duraklat)
- [x] Ekran: Filtre çubuğu (aktör, event adı, seviye, tarih)
- [x] Ekran: Zincir görünümü (correlationId seç → adımlar sıralı, süreleriyle)
- [x] Ekran: Kullanıcı audit listesi (kim, ne zaman, hangi kayıt, eski/yeni değer)

> **📌 Modül 10 tamamlandı (25 Eylül 2026 — Ahmet, Ali'nin yerine).**
>
> **Önemli düzeltme (modül 2'den kalan):** HTTP isteğinin bağlamı (kişi ve
> zincir kimliği) `onRequest` kancasında `await`'lerden **sonra** kuruluyordu;
> `AsyncLocalStorage.enterWith` bu hâliyle route işleyicisine geçmiyordu. Sonuç:
> HTTP'den yapılan her değişikliğin denetim izinde kişi `system`, her yazımın
> zincir kimliği farklıydı. Bağlam artık kancanın başında kurulup kimlik
> doğrulanınca güncelleniyor (`app.js`). Eski denetim satırlarında kişi
> `system` olarak kalır (geriye dönük düzeltilemez).
>
> **Veri** (migration `20260925090000_activity_feed`): `ActivityLog.eventName` ve
> `correlationId` sütunları (eski satırlar `EventLog`'dan dolduruldu); otel
> kapsamlı imleç index'leri: aktivite (zaman / aktör / olay / seviye), olay
> (zaman / ad), denetim (zaman / kişi / kayıt türü / kayıt). Eski otel kapsamsız
> index'ler kaldırıldı. ⚠️ Büyük tabloda bakım penceresinde uygulanmalı (index
> kilitle oluşur).
>
> **Aktör tabanı:** her aktivite satırı olay adını ve zincir kimliğini taşır;
> aktör kapalıyken ya da iş sırası taşınca akışa **uyarı** satırı yazılır (eskiden
> iz yoktu); geçici hatadan sonra başaran işin deneme sayısı izde.
>
> **Canlı akış:** satır yazılınca süreç içi yayın (`lib/activity-stream.js`) →
> socket köprüsü 500 ms'de bir otel başına **yalnızca kimlikleri** ve seviye
> sayılarını gönderir (socket kimliği henüz doğrulanmadığı için içerik yok);
> panel satırları aynı süzgeçle HTTP'den çeker. 200 kimliği aşan pakette panel
> listeyi baştan yükler. İşlem içinde yazılan satır commit'ten sonra yayınlanır
> (`writeWithEvents` → `afterCommit`). İzleyen yoksa toplama yapılmaz.
>
> **Zincir:** olay → onu işleyen aktör → aktörün yazdığı değişiklik ve
> yayınladığı olay (ağaç; `causationId`, aktör adı ve işleyiş süresi ile
> kurulur, bozuk kayıtta döngü koruması). Her kaynaktan en çok 500 adım.
> Değişikliklerin eski/yeni değerleri yalnızca `audit.view` iznine. Olay
> gövdesindeki telefon, e-posta, kimlik, kart vb. maskelenir (`redactPayload`).
>
> **API:** `/activity/feed` (aktör, olay, seviye — `PROBLEMS` = uyarı+hata —,
> tarih, zincir, imleç; canlı için `ids`), `/activity/events` (ad, zincir,
> `unpublished`, tarih), `/activity/chains/:correlationId`,
> `/activity/records/:entity/:entityId` (kaydın bütün zincirleri),
> `/activity/options`, `/audit` (kişi, kayıt türü + kimlik, işlem, tarih).
> **İzinler:** `activity.view`, `audit.view` (yönetici ve müdür varsayılan).
>
> **Ekranlar:** `/aktivite/akis` (canlı, duraklat, okunan yeri korur, "N yeni"),
> `/aktivite/olaylar` (dağıtılmamış süzgeci), `/aktivite/denetim` (eski → yeni,
> "bu kişinin değişiklikleri", "bu kaydın geçmişi"), `/aktivite/zincir/:id`,
> `/aktivite/kayit/:tür/:kimlik`. Rezervasyon detayında **"İşlem zinciri"**.
> Süzgeçler adres çubuğunda (paylaşılabilir).
>
> **Bilinçli sınırlar:** socket el sıkışması hâlâ kimliksiz (modül 2'nin işi;
> bu yüzden socket'ten içerik gönderilmiyor). Saklama süresi (eski aktivite /
> olay satırlarının silinmesi) yok — denetim kaydı silinmemeli; aktivite/olay
> için politika kararı gerekir.

> **🎁 Modül 1'de senin adına yapılanlar (9 Eylül 2026 — Ahmet):**
> Ayarlar modülünü yazarken bu modülün altyapısına ihtiyaç oldu, biz de temelini
> kurduk. Ekran tarafı sana kaldı ama arka taraf hazır:
>
> - **`AuditLog` tablosu + otomatik yazım.** Her ayar değişikliği kim/ne zaman/eski
>   değer/yeni değer/değişen alan listesiyle kaydediliyor
>   (`hotel/backend/src/lib/audit.js`). Değişiklikle **aynı transaction'da** yazılıyor,
>   yani "değişti ama izi yok" durumu imkânsız. Senin "kullanıcı audit listesi"
>   ekranın doğrudan bu tabloyu okuyabilir.
> - **`correlationId` zinciri.** Her HTTP isteğine bir kimlik veriliyor
>   (`x-correlation-id` başlığıyla dışarı da veriliyor) ve `AsyncLocalStorage`
>   üzerinden çağrı ağacında kendiliğinden taşınıyor. Audit ve event kayıtları
>   aynı kimliği paylaşıyor — "zincir görünümü" ekranının ihtiyacı olan tutkal bu.
> - **EventLog + transactional outbox.** Event'ler iş verisiyle aynı transaction'da
>   `EventLog`'a yazılıyor (`publishedAt` boş), commit sonrası dağıtılıp
>   işaretleniyor. Dağıtılamayan event `publishedAt = null` kalıyor; ileride bir
>   "outbox tarayıcı" ile yeniden denenebilir.
>
> Sende kalan: listeleme API'si, socket.io `activity` kanalı ve ekranlar.

### 11. Onay kuyruğu — arkadaşın
**Gün sonu:** Para iadesi, büyük ödeme, toplu fiyat değişimi gibi işler personelin önüne düşüyor; onaylayınca sistem kaldığı yerden devam ediyor.
- [x] Backend: Approval CRUD + `grant` / `deny` API'leri
- [x] Backend: `approval.granted` yayınlanınca PendingAction'daki event tekrar bus'a verilir — **isteyen aktöre** verilir (bkz. not: bus'a yeniden vermek diğer aktörlere işi ikinci kez yaptırırdı)
- [x] Backend: süre dolan onaylar EXPIRED olur (zamanlayıcı)
- [x] Ekran: Bekleyen onaylar listesi (tip, özet, isteyen aktör, tutar, süre)
- [x] Ekran: Onay detayı (veri, gerekçe) + Onayla / Reddet + not
- [x] Ekran: Geçmiş onaylar
- [x] Frontend: yeni onay gelince üst barda sayaç + socket bildirimi
- [x] Onaya iş götüren ilk gerçek akış — **folyo kalemi iptali (modül 15, tür `FOLIO_VOID`)**: servis açar, karar dinleyicisi uygular; dört göz kuralı (isteyen onaylayamaz). İade / büyük ödeme (17) ve toplu fiyat (31) aynı yoldan gelecek

> **📌 Modül 11 tamamlandı (17 Eylül 2026 — Ahmet). İsteyen tarafı bilinçli olarak boş.**
>
> **Kuyruk var, isteyen yok.** Para iadesi (17), büyük ödeme (17), toplu fiyat
> değişimi (31) henüz yazılmadı; bugün üretimde onay açan bir akış yok. Altyapı
> gerçek bir aktörle (test aktörü) uçtan uca doğrulandı: onay iste → zil → onayla →
> aktör aynı olayla devam eder. Sahte istek üreten hiçbir şey yok. Devir sözleşmesi aşağıda.
>
> **Veri** (migration `20260920090000_approval_queue`):
> - `Approval`: tür (`APPROVAL_TYPES`: iade, büyük ödeme, toplu fiyat, diğer), özet,
>   gerekçe, `data` (isteyenin serbest verisi; ekranda gösterilir, yorumlanmaz),
>   `amount`/`currency`, isteyen aktör ve iş adı (`actorName`, `action`), `requestedBy`,
>   karar (`decidedBy`, `decidedAt`, `note`), ilgili kayıt, `expiresAt`.
> - `PendingAction`: onaylanınca devam edecek aktör işi — olayın zarfı olduğu gibi;
>   `(actorName, eventId)` tekil (aynı olay yeniden gelse de ikinci istek açılmaz),
>   `resumedAt` üstlenme işareti (haber tekrar gelse de devam bir kez).
> - `StaffAlertKind.APPROVAL_REQUESTED`: zile "onay bekliyor" / "süresi doldu".
>
> **Olaylar:** `approval.requested` / `granted` / `denied` / `expired` (yalnızca kimlik ve
> tür; özet ve tutar socket'e çıkmaz). Canlı yayın kanalı `approvals.changed`.
>
> **API:** `/approvals` (imleçli; `view=PENDING` eskiden yeniye, `view=HISTORY` yeni
> karar önce; tür / karar / arama süzgeci), `/approvals/summary` (bekleyen, süresi
> yaklaşan, en eski), `/approvals/:id`, `POST /:id/grant` (not isteğe bağlı),
> `POST /:id/deny` (gerekçe zorunlu). Görüntüleme `approvals.view`, karar
> `approvals.decide`. **HTTP'den onay açılmaz**; onay aktörden ya da servisten açılır.
>
> **Aktör tarafı (`shared/actor-kit`):** işleyici `ctx.requireApproval({ action, type,
> summary, data, amount, expiresInMs })` der. Taban sınıf bunu hata gibi değil sinyal
> gibi ele alır: yeniden denemez, manuel göreve düşürmez, olayı işlenmiş saymaz;
> `deps.requestApproval` ile onay + bekleyen iş açar. `action` bildirgedeki
> `requiresApproval` listesinde olmalı (modül 12 paneli oradan okur); değilse
> programlama hatası sayılır, iş manuel göreve düşer. Onay verilince aynı işleyici
> aynı olayla, `ctx.approval` dolu olarak çağrılır (aktör bu arada kapatılmış olsa da:
> onaylanmış işi bir daha sormak olmaz). Ret / süre dolumu olayı o aktör için
> `ProcessedEvent`'e yazar; bir daha ele alınmaz. Aktör kayıttan kalkmışsa iş manuel
> göreve düşer (`Onay kuyruğu` modülü).
>
> **Neden devam bus'a değil aktöre gider:** onaylanan olay bus'a yeniden verilseydi
> aynı olayı dinleyen diğer aktörler de (yeni kimlikli olayı tanımadan) işi ikinci kez
> yapardı — rezervasyon onayı misafire iki kez giderdi. Devam yalnızca isteyen aktörün
> işleyicisine, aynı olay kimliğiyle, zincir (`correlationId`) korunarak yapılır;
> aktör olarak onaylayan kişi yazılır ("kim yetkilendirdi").
>
> **Kurallar:**
> - Karar satır kilidiyle: aynı anda iki yönetici karar veremez; ikinci "zaten karara
>   bağlanmış" (409 `NOT_PENDING`) alır. Süresi geçmiş onaya karar verilemez; o anda
>   düşürülür (ayrı transaction'da: 409 ile biten karar transaction'ı düşürmeyi geri alırdı).
> - Süre: isteyen vermezse bir gün (`APPROVAL_DEFAULT_TTL_MS`), `expiresInMs: null` süresiz,
>   en çok 30 gün. Tarayıcı dakikada bir `FOR UPDATE SKIP LOCKED` ile düşürür; süresi
>   dolan iş zile "yapılmadı" uyarısı düşürür.
> - Denetim izi: açılış ve karar `AuditLog`'a (karar veren kişiyle); aktör tarafı
>   `ActivityLog`'a ("onaya gönderildi", "iade yapıldı", "onay reddedildi").
> - Onay isteği tek şemadan doğrulanır (`approvalRequestSchema`, contracts): tür bilinmeli,
>   tutar iki ondalıklı metin, para birimi 3 harf.
>
> **Ekranlar:** `/onaylar/bekleyen` (özet kutuları, en uzun bekleyen üstte, akan kalan süre,
> satırdan tek tıkla onayla / reddet, detay + karar aynı pencerede, adreste `?onay=`),
> `/onaylar/gecmis` (karar süzgeci). Üst barda bekleyen sayacı (süresi yaklaşan varsa
> kırmızı), yan menüde rozet, zilde uyarı, karar yetkisi olana kısa bildirim.
>
> **2500 panel için:** özet sürüm + dakika anahtarlı önbellekte (`/health` →
> `approvalCache`); sayaç canlı haberle en çok 10 sn'de bir tazelenir; liste imleçli
> (`(hotelId, status, createdAt, id)` / `(hotelId, status, decidedAt, id)` index'leri);
> süre dolumu için kısmi index; özet araması trigram.
>
> **Sınırlar (bilinçli):** rol matrisi geçici — yalnızca `ADMIN` görür ve karar verir
> (modül 2 gerçek matrisi getirince `MANAGER` eklenir); onaylanan servis işinin (aktör
> olmayan) devamı isteyen modülün kendi `approval.granted` dinleyicisidir.
>
> **Devir sözleşmesi:**
> - **Modül 15 / 17 (folyo, ödeme, iade):** servis içinden
>   `requestApproval(tx, stage, { hotelId, type: 'REFUND' | 'LARGE_PAYMENT', summary, amount,
>   currency, data, entityType, entityId })` (`modules/approvals/service.js`); `approval.granted`
>   / `denied` olayını dinleyip `approvalId` ile kendi işini bitirir. `Payment.approvalId`
>   hazır. Eşik (ör. nakit sınırı) modül 1 ayarlarına eklenir.
> - **Modül 31 (toplu fiyat değişimi):** aynı yol, tür `BULK_PRICE_CHANGE`.
> - **Modül 12 (aktör paneli):** bildirgedeki `requiresApproval` "onay gerektiren
>   aksiyonlar" kartıdır; `ManualTask.module = 'Onay kuyruğu'` kayıtları aktörü kayıttan
>   kalkmış onaylardır.
> - **Modül 13 (günlük durum):** "bekleyen işler" kutusu `/approvals/summary`'den.
> - **Modül 2:** `approvals.view` / `approvals.decide` izinleri; zil ve sayaç bu izne göre.

### 12. Aktör yönetim paneli — Ali Kemal
**Gün sonu:** Admin, aktörleri tek ekrandan açıp kapatıyor; kapalı aktörün işleri "manuel görevler"de listeleniyor; LLM agent'ların token harcaması görünüyor.
- [x] Backend: `GET /actors` (manifest + durum), `enable` / `disable` API'leri
- [x] Backend: ManualTask listeleme / tamamlama API'si
- [x] Backend: LlmUsage günlük özet API'si
- [x] Ekran: Aktör listesi (ad, tip, paket, durum, switch)
- [x] Ekran: Aktör detay paneli (açıklama, dinlediği / yayınladığı event'ler, onay gerektiren aksiyonlar, retry politikası)
- [x] Ekran: LLM agent kartı (model, günlük bütçe, bugünkü kullanım çubuğu, tahmini maliyet)
- [x] Ekran: Manuel görevler listesi (modül, başlık, orijinal event, "tamamla")

> **📌 Modül 12 tamamlandı (26 Eylül 2026 — Ahmet, Ali'nin yerine).**
>
> **Aktör paneli** (`/aktorler`, izin `actors.view`; aç/kapa `actors.manage` —
> varsayılan yalnızca yönetici, müdür görür): her aktör tek satırda — Türkçe adı,
> tür, paket, bu otelde açık mı (kim, ne zaman, hangi gerekçeyle kapattı), son 24
> saatte iş/uyarı/hata, son iş, açık manuel görev, arka plan sırası. Kapatma
> "ne durur"u söyleyip gerekçe sorar. Açma/kapama ayrı uçlar
> (`POST /actors/:ad/enable|disable`): iki yönetici aynı anda "kapat" derse
> sonuç yine kapalı, ikinci istek iz bırakmaz; ayar satırı kilitlenir, denetim
> izine (`ActorSetting`) ve aktivite akışına (uyarı satırı) yazılır, olay
> `actor.setting.changed`. Aktör her olayda ayarı veritabanından okur: kapatılan
> aktör bir sonraki olayda durur.
>
> **Aktör detayı** (`/aktorler/:ad`): "kapatırsam ne olur" (işler hangi manuel
> göreve düşer, yayınladığı olayları bekleyen aktörler kimler — bildirgeden
> hesaplanır), dinlediği / yayınladığı olaylar (Türkçe adlarıyla, kim yayınlıyor /
> kim dinliyor), onay gerektiren işler, yeniden deneme ve arka plan politikası,
> son 10 iş (zincire bağlantılı). **Kurulu olmayan** aktör de görünür (ör. sunucuda
> `OPENAI_API_KEY` yokken AI ajanları, sebebiyle); ayarı değiştirilebilir.
>
> **Bildirge:** `defineActor` artık `title` (panelde Türkçe ad) ve `packageName`
> alır. **Yeni aktör yazan:** ikisini de ver; `fallbackModule` adını
> `MANUAL_TASK_MODULE_PERMISSIONS`'a (contracts, `actors.js`) izniyle ekle — yoksa
> görevleri yalnızca ayar yöneticisine görünür.
>
> **Manuel görevler** (`/gorevler`, menüde rozetli): görev, işin modülüne yetkili
> personele görünür (zil uyarısıyla aynı izin: oda atama → oda işlemleri, cevapsız
> mesaj → mesaj yazma). Üstlen / bırak / tamamla (not) / "gerek kalmadı"
> (gerekçe zorunlu). Her işlem satırı kilitler: iki kişi aynı görevi üstlenemez,
> ikinci "tamamla" 409 alır; kapanmış görev yeniden açılmaz (veritabanı kısıtı).
> Başkasının üstlendiği görev yine tamamlanabilir (iş acil; izde tamamlayan
> yazar). Görev işi düşüren aktörü ve olayın zincirini taşır; bağlı kayıtlara
> (rezervasyon, konuşma, istek, onay) bağlantı verir. Liste olay gövdesi taşımaz;
> görev açılınca gövde **maskesiz** gelir (işi yapacak kişi misafirin iletişim
> bilgisine ihtiyaç duyar; zaten o modülün yetkisine sahip). Zil uyarısı artık
> göreve götürür (`/gorevler?gorev=`).
> API: `/manual-tasks` (açık — en eski önce / kapanan — en yeni kapanan önce,
> modül, aktör, imleç), `/manual-tasks/summary`, `/manual-tasks/:id`,
> `.../claim|release|complete|cancel`. Olaylar `manual_task.created|updated`,
> canlı kanal `manual-tasks.changed`.
> **Modül 13 için:** "bekleyen işler" kutusundaki manuel görev sayısı
> `GET /manual-tasks/summary` (kişinin kapsamıyla; otel başına dakikada tek sorgu).
>
> **LLM kullanımı:** her model çağrısı `LlmUsage` satırına ek olarak **günlük
> özete** (`LlmUsageDaily`: otel × iş günü × ajan × model) aynı transaction'da
> sayılır. Bütçe denetimi ve kullanım ekranları (`/ai/usage`,
> `/actors/:ad/usage`) artık satırları değil özeti toplar — büyük otelde günde on
> binlerce çağrı olsa da okunan satır birkaç düzine. Ajan kartı: model, otelin
> günlük bütçesi (ajanlar paylaşır; çubukta ajanın payı koyu), bugünkü ve dönem
> maliyeti, çağrı başına ortalama, gün gün çubuk, model kırılımı.
> **AI ajanları panelden kapatılırsa** AI misafire cevap vermez: yeni konuşmalar
> personelde açılır (`aiActiveFor` ajanların açık olmasını da arar; her mesaj ayrı
> manuel göreve düşmez). AI ayar ekranı bunu uyarı olarak gösterir.
>
> **Veri** (migration `20260926090000_actor_panel`): `ActorSetting.updatedBy/note`;
> `ManualTask` üstlenen/kapanış/kapatan/not/aktör/zincir sütunları, açık görev
> `closedAt IS NULL` ile otel kapsamlı index'ten (zaman / modül / aktör), durum ile
> kapanış anı ve üstlenen kısıtları; `LlmUsageDaily` tablosu (eski çağrılardan
> dolduruldu). ⚠️ `LlmUsage` büyükse bakım penceresinde uygulanmalı.
>
> **Bilinçli sınırlar:** `ActorSetting.dailyTokenBudget` kullanılmıyor — bütçe
> modül 8'deki otel geneli USD bütçesi (ajan başına bütçe istenirse ayrı karar).
> Arka plan sırası (çalışan/bekleyen) süreç içidir; birden fazla sunucu
> çalışırsa panel isteğin düştüğü sunucununkini gösterir.

> **🎁 Modül 1'de senin adına yapılanlar (9 Eylül 2026 — Ahmet):**
> `shared/core` artık boş değil — event bus'ın çekirdeği kuruldu
> (`shared/core/bus/event-bus.js`, `shared/core/events/catalog.js`):
>
> - Event'ler **katalogda tanımlı olmadan yayınlanamıyor**; gövde zod ile
>   doğrulanıyor. Modüller arası sözleşme böylece yazılı.
> - Dinleyici hataları izole (biri patlarsa yayıncı ve diğerleri etkilenmiyor),
>   yavaş dinleyici log'lanıyor, döngüye karşı hop sınırı var.
> - `subscribe` / `subscribeMany` abonelik iptali döndürüyor.
> - Bus altyapıdan bağımsız: Prisma bağlantısı `hotel/backend/src/lib/events.js`'te.
>   Süreç içi çalışıyor; kuyruğa taşınacağı gün arayüz aynı kalacak.
>
> Ayarlar modülü bunu gerçek bir tüketiciyle kullanıyor: cache geçersiz kılma
> artık doğrudan çağrıyla değil, `settings.*` event'lerini dinleyerek yapılıyor.
>
> **Ek (10 Eylül 2026 — modül 3):** `shared/actor-kit` de artık boş değil.
> `BaseWorker` + `defineActor` + `ActorRegistry` kuruldu ve ilk gerçek aktör
> (`hotel/workers/room-worker`) bunun üstünde çalışıyor. Taban sınıf dört şeyi
> garanti ediyor:
>
> - **İdempotency:** aynı event iki kez gelirse iş tekrarlanmaz (`ProcessedEvent`).
> - **Kapalıyken iş kaybolmaz:** `ActorSetting.enabled = false` ise iş `ManualTask`
>   olarak personelin önüne düşer — okunur bir başlıkla ("Rezervasyona oda atanacak").
> - **Yeniden deneme:** geçici hatada manifest'teki politikaya göre denenir;
>   `error.retryable = false` işaretli iş kuralı hataları hemen manuel göreve düşer.
> - **İz:** her işlem süresiyle `ActivityLog`'a yazılır.
>
> `actorRegistry.list()` yönetim paneline hazır: her aktörün adı, açıklaması,
> dinlediği ve yayınladığı event'ler manifest'te beyan edilmiş durumda.
> Sende kalan: `GET /actors` + enable/disable API'si, `ManualTask` listeleme
> ekranı, LLM bütçe kartı.
>
> **Ek (17 Eylül 2026 — modül 11):** onay akışı geldi. Bildirgedeki `requiresApproval`
> artık gerçek: aktör `ctx.requireApproval({ action, ... })` dediğinde `action` bu listede
> olmalı; panelin "onay gerektiren aksiyonlar" kartı buradan okunur. Onaylanmış iş,
> aktör **kapalı olsa da** yapılır (onay bir kez verilmiştir). `ManualTask.module =
> 'Onay kuyruğu'` olan görevler, aktörü kayıttan kalkmış onaylardır.

### 13. Günlük durum ekranı — arkadaşın
**Gün sonu:** Müdür sabah tek ekrana bakıp günü anlıyor: doluluk, gelecek/gidecek, gelir, bekleyen işler.
- [x] Backend: `GET /dashboard/today` (doluluk %, gelecek/gidecek sayısı, dolu/boş oda, kirli oda, arızalı oda, bugünkü gelir, ADR)
      — doluluk % paydası **satılabilir oda** (toplam − arızalı); hizmet dışı paydadan düşmez
- [x] Backend: `GET /dashboard/week` (7 günlük doluluk serisi)
- [x] Ekran: KPI kartları (6 kart)
- [x] Ekran: Haftalık doluluk çizgi grafiği
- [x] Ekran: Bugün gelecekler / gidecekler kısa listesi (6'ya link)
- [x] Ekran: Bekleyen işler kutusu (onaylar, manuel görevler, açık arızalar)

> **📌 Modül 13 tamamlandı (26 Eylül 2026 — Ahmet).**
>
> **Nerede:** ana sayfa (`/`), izin `dashboard.view` (yeni; müdür ve muhasebe
> varsayılan — gelir içerdiği için ayrı izin). İzni olmayan eskisi gibi hızlı
> erişim kartlarını görür.
>
> **Tanımlar tek kaynaktan:** doluluk, satılan ve satılabilir oda oda planının
> gün özetinden (`plan/rules.js` → `summarizeDays`) gelir — iki ekranın sayısı
> ayrışamaz (entegrasyon testi haftalık seriyi oda planıyla birebir karşılaştırır).
> Satılan = bekleyen + onaylı + içeride; geçmiş gecelerde çıkış yapmış olanlar da
> (erken çıkışta ileriki geceler sayılmaz). Satılabilir = toplam − arızalı;
> hizmet dışı oda paydada kalır. Gelecek / gidecek sayıları ön büro özetinden
> (`getFrontDeskSummary`): kart tıklanınca açılan listeyle aynı.
>
> **Gelir, ADR, RevPAR — vergiler hariç:** gece fiyatlarından (`ReservationNight`,
> `(hotelId, date)` index'i) aynı "sayılan gece" kuralıyla SQL'de toplanır. Fiyata
> dahil oda vergileri (KDV, konaklama vergisi — ayardaki `isIncluded` + `ROOM`)
> ayrılır: net = brüt ÷ (1 + dahil oranlar); rezervasyon ekranının vergi dökümüyle
> aynı formül. Brüt ayrıca döner. ADR = net / fiyatı olan satılan gece (satış yoksa
> tanımsız, "0" değil); RevPAR = net / satılabilir oda. Opsiyonlu (kesinleşmemiş)
> gelir ayrı. Otelin para birimi dışında satır çıkarsa toplama **karıştırılmaz**,
> ayrı uyarılır. Bu **oda geliridir** (eldeki rezervasyon); F&B, minibar, iptal /
> gelmedi ücreti folyo gelince (modül 15) eklenir. Vergi oranı güncel ayardan
> okunur (geçmiş günde oran değişmişse küçük fark; gece bazında vergi folyoda).
>
> **Dünle kıyas ve kalan oda:** doluluk ve gelir dün geceyle (gerçekleşen)
> kıyaslanır. "Kalan" = satılabilir − satılan; **fazla satışta negatif** (gizlenmez,
> ekranda uyarı; grafik ekseni %100'ün üstüne açılır). Oda tipine göre kırılım
> modül 3'ün müsaitlik takviminden (rezervasyon ekranının "yer var mı" cevabı).
> Bu gece konaklayan kişi sayısı pansiyona göre (kahvaltı / mutfak planı).
> Dünden kalan gelecekler (girişi geçmiş, gelmemiş — gelmedi adayı) ayrıca sayılır.
>
> **Anlık oda durumu:** dolu / boş / kirli / temizleniyor / temiz / kontrol
> edildi, "hazır boş oda" (boş, temiz ya da kontrol edilmiş, bugün arıza kaydı
> yok) ve bunlardan **bu gece kimseye verilmemiş** olanlar tek SQL sayımında;
> odası verilmemiş gelecek sayısı bundan fazlaysa kat hizmeti kartı uyarır. Açık
> arızalar: bugün süren arıza / hizmet dışı kayıtları (en eski 10'u + toplam).
>
> **Gözden geçirmede bulunan hata (modül 6'yı da etkiliyordu):** rezervasyon
> tarihleri saat taşıyabilir (veritabanı kısıtları `date_trunc` ile gün
> karşılaştırır; demo verisi 11:00). Ön büro "bugün gelecekler / gidecekler" ve
> özeti gece yarısıyla karşılaştırıyordu: bugün 11:00'de gelecek misafir listede
> yoktu, bugün 11:00'de çıkacak olan gidecekler listesinde yoktu. Karşılaştırmalar
> gün düzeyine çevrildi (`stayCoversNight`: girişi yarından önce, çıkışı yarın ya
> da sonra; index'ten okunur). **Yeni sorgu yazan:** rezervasyon tarihini gece
> yarısıyla `<=` / `>` karşılaştırmayın; gün sınırıyla yazın.
>
> **API:** `GET /dashboard/today`, `GET /dashboard/week?from=YYYY-MM-DD` (7 gün;
> iş gününden en çok 366 gün uzak, aşarsa 422). Cevaplar otel × canlı sürüm
> (envanter + rezervasyon) × iş günü anahtarıyla önbellekli: rezervasyon, giriş /
> çıkış, oda durumu, arıza olayı gelince tazelenir; aynı anda gelen istekler tek
> hesaplamayı bekler. Ekran `inventory.changed` kanalını dinler (en sık 15 sn'de
> bir tazelenir; kopukken 5 dk'da bir).
>
> **Ekran:** 6 kart (doluluk + dünle kıyas + kalan, gelecekler + dünden kalanlar,
> gidecekler, odalar, kat hizmeti ve arıza, oda geliri + ADR + RevPAR) ilgili
> ekrana bağlanır; oda tipine göre bu gece, bu gece konaklayanlar (pansiyon). Haftalık doluluk: bugünden 3
> gün önce + 3 gün sonra, tek çizgi (dün gerçekleşen, yarın eldeki), "Bugün"
> işaretli, üzerine gelince / klavyeyle gün ayrıntısı (gelir, ADR, opsiyonlu,
> arızalı), erişilebilir **tablo görünümü**. Bekleyen işler: onaylar
> (`/approvals/summary`), manuel görevler (`/manual-tasks/summary`, kişinin
> kapsamıyla), cevap bekleyen mesajlar, açık / geciken misafir istekleri (her
> biri kendi izniyle), açık arızalar. Bugünün gelecek / gidecek ilk 5'i ön büroya
> bağlantılı (`stays.view` gerekir).
>
> **Modül 23 / 25'e not:** gelir ve doluluk için aynı iki kaynağı kullanın
> (`summarizeDays` + gece geliri sorgusu, `modules/dashboard/service.js`);
> forecast (25) haftalık serinin ileri günlerini zaten "eldeki rezervasyon"
> olarak veriyor. Gece kapanışı (18) gelince iş günü `getBusinessDate`'ten döner;
> ekran kendiliğinden uyar.

---

## 2. ÖN BÜRO (operasyon + para)

### 14. Housekeeping / kat hizmetleri — Ali Kemal
**Gün sonu:** Check-out olan oda otomatik temizlik listesine düşüyor, kat görevlisine atanıyor, telefondan "temizledim" deyince oda tekrar satılabilir oluyor.
- [x] Backend: HousekeepingTask CRUD, atama, tamamlama, inspection API'leri
- [x] Backend: her sabah konaklayan odalar için STAYOVER görevi üreten zamanlayıcı
- [x] Ekran: Günlük temizlik listesi (oda, tip, öncelik, atanan, durum)
- [x] Ekran: Toplu atama (kat görevlisi seç, odaları işaretle)
- [x] Ekran: Mobil görünüm (büyük butonlar: Başladım / Bitti / Sorun var)
- [x] Ekran: Kat şefi kontrol ekranı (temizlenen odayı onayla → CLEAN → INSPECTED)
- [x] Ekran: Oda durum haritası (kat kat, renkli kutular)
- [x] Aktör: housekeeping-worker paketi (`guest.checked_out` → CHECKOUT_CLEAN görevi; `housekeeping.task.completed` → kat hizmeti CLEANING→CLEAN)

> **Modül 14 kararları (28 Ekim 2026 — Ali Kemal):**
>
> - **Görev odayı yazmaz.** Görev kaydı (`HousekeepingTask`) olay yayınlar
>   (`housekeeping.task.started/completed`, `housekeeping.room.inspected`);
>   odanın kat hizmeti durumunu **housekeeping-worker** `applySystemRoomState`
>   ile günceller. Aktör kapalıyken iş manuel göreve düşer — modül 3'ün "tek
>   yazıcı" kuralı bozulmaz.
> - Görev tipleri: `CHECKOUT_CLEAN` (çıkış, öncelik 2), `STAYOVER` (sabah
>   zamanlayıcısı, her 10 dk idempotent koşar; bugün çıkacak oda almaz),
>   `DEEP_CLEAN` (arıza kaydı kapanınca — `room.unblocked ENDED` — ve elle),
>   `GUEST_REQUEST` (modül 7'nin `HOUSEKEEPING`/`AMENITY` isteğinden; görev
>   bitince istek `changeRequestStatus` ile kapanır, elle açılamaz).
> - **Oda başına tek açık temizlik görevi** — kısmi tekil index + servis
>   tekilleştirmesi (`createSystemCleaningTask` "zaten var" döndürür, hata
>   değil). Misafir isteği görevleri muaf (havlu + temizlik aynı anda olur).
> - **Dört göz:** temizliği yapan kendi işini onaylayamaz
>   (`housekeepingInspectionError`, contracts). Ret → oda yeniden `DIRTY` +
>   aynı işlemde öncelikli düzeltme görevi (ret sebebi görev notunda).
> - "Sorun var" arıza kaydı **açmaz** (modül 3'ün notuna uygun):
>   `housekeeping.issue.reported` → `rooms.operate` yetkilisine manuel görev
>   (`'Teknik servis'` modülü). Modül 20 gelince dinleyici MaintenanceTicket
>   açacak; olay sözleşmesi değişmez.
> - İzinler: `housekeeping.view` (resepsiyon da görür) / `operate` (görevli) /
>   `manage` (şef: aç, ata, iptal) / `inspect` (kontrol). HOUSEKEEPING rolünde
>   dördü de varsayılan açık; otel isterse rol matrisinden ayırır.
> - Liste "bugün" görünümünde önceki günlerden **açık** kalan görevleri de
>   gösterir (`carriedOver` rozeti) — devreden iş kaybolmaz.
> - Canlı yayın: `housekeeping.changed` kanalı; toplu işler tek event yayınlar
>   (`housekeeping.tasks.assigned/generated`) — 2500 odada görev başına event
>   defteri ve socket'i boğardı.
>
> **Modül 14 — canlıya almadan önce düzeltmeler (2 Kasım 2026 — Ahmet, kullanıcı kararıyla; modül 49 ile birlikte
> canlıya çıktı):** inceleme dört sorun buldu, hepsi testli düzeltildi.
>
> - **Oteller arası sızıntı:** `floorMap` odaları `hotelId` olmadan çekiyordu (`prisma` istemcisi yalnız silinmişleri
>   süzer, oteli süzmez) — harita bütün otellerin odalarını gösteriyordu. `where: { hotelId }` + çok otelli test.
> - **Büyük otelde kaybolan görevler:** "Görevlerim" ve "Kontrol" günün ilk 100 görevini çekip tarayıcıda
>   süzüyordu; yüzlerce görevli günde görevlinin kendi işi / kontrol bekleyen oda görünmüyordu. Liste sorgusuna
>   sunucu süzgeçleri eklendi: `openOnly`, `unassigned`, `awaitingInspection` (çelişen süzgeç şemada reddedilir);
>   ekranlar bunları kullanıyor, sayaçlar `meta.total`'dan.
> - **Hata durumu:** harita, Görevlerim ve Kontrol sekmelerinde istek hatası "oda yok" / "görev yok" diye
>   görünüyordu; `QueryFallback` (yükleniyor / hata + tekrar dene) eklendi.
> - **Erken çıkış:** sabahki konaklama temizliği açıkken misafir çıkınca çıkış temizliği açılmıyordu ("zaten var");
>   açık STAYOVER artık CHECKOUT_CLEAN'e yükseliyor (öncelik ≤ 2, denetim izi, `housekeeping.task.changed`).
>   Haritada odada hem temizlik hem misafir isteği görevi açıksa kutu temizliği gösteriyor.

> **Modül 3'ten not (16 Eylül 2026 — Ahmet):** "AVAILABLE" diye bir durum artık yok —
> oda durumu üç bağımsız parça (bkz. modül 3 notu). Senin alanın yalnızca **kat hizmeti**:
>
> - Değerler: `DIRTY` → `CLEANING` → `CLEAN` → `INSPECTED`. Tek kural: `INSPECTED`
>   yalnızca `CLEAN`'den gelir (`housekeepingTransitionError`, contracts).
>   Görevli "Başladım" → CLEANING, "Bitti" → CLEAN, kat şefi onayı → INSPECTED.
> - Personel işlemi: `PATCH /rooms/:id/housekeeping` (`status`, `expectedUpdatedAt`) —
>   sürüm çakışmasında 409 `STALE_WRITE`. Aktör/zamanlayıcı işlemi:
>   `applySystemRoomState(hotelId, roomId, { housekeepingStatus }, gerekçe)`.
> - Her değişiklik `room.status.changed` yayınlar (`field: 'housekeeping'`); kat
>   haritası buna abone olup canlı güncellenebilir.
> - Checkout sonrası oda **zaten kirli** geliyor (room-worker); görevi o event'ten üret,
>   durumu ikinci kez yazma. Arızalı oda (OOO) bitince de oda kirliye düşer → görev üret.
> - Oda ataması, **bugün girecek** misafir için temiz/kontrol edilmiş odayı öne alıyor;
>   yani kat hizmetinin zamanında işaretlenmesi doğrudan atama kalitesini etkiler.
> - Sorun var → teknik servis (modül 20): arıza kaydını `blockRoom` açar, bu modül açmaz.
>
> **Modül 7'den ek (17 Eylül 2026):** misafir istekleri `HOUSEKEEPING` ve `AMENITY`
> kategorisinde `guest.request.created` yayınlıyor (`requestId, category, priority,
> roomId`). Kat görevi üreteceksen bu event'i dinle ve görevi isteğe bağla; görev
> bitince isteği `changeRequestStatus(hotelId, requestId, { status: 'DONE', note,
> expectedUpdatedAt })` ile kapat — istek ekranı misafirin gözünden takip olarak kalır.

### 15. Folyo yönetimi — arkadaşın
**Gün sonu:** Her konaklamanın hesabı tek ekranda: oda ücreti, restoran, minibar kalemleri; bölme, birleştirme, transfer yapılabiliyor.
- [x] Backend: Folio / FolioItem API'leri (aç, kalem ekle, kalem iptal, kapat)
- [x] Backend: `splitFolio`, `mergeFolios`, `transferItem` servisleri
- [x] Backend: bakiye hesabı (kalemler − ödemeler), vergi dahil/hariç
- [x] Ekran: Folyo detayı (kalem tablosu, toplam, ödenen, bakiye)
- [x] Ekran: Harcama ekle formu (tip, açıklama, tutar, adet, vergi)
- [x] Ekran: Bölme (kalemleri iki folyoya dağıt), birleştirme (grup), transfer
- [x] Ekran: Kalem iptali → onay kuyruğuna gider
- [x] Aktör: billing-worker paketi (`guest.checked_in` → folyo aç; gece → oda ücreti kalemi; `fnb.order.charged` / `minibar.consumed` → kalem; `guest.checked_out` → bakiye kontrolü)

> **📌 Modül 15 tamamlandı (30 Eylül 2026 — Ahmet).**
>
> **Veri** (migration `20260930090000_folio_management`):
> - `Folio`: konaklamadaki **pencere** (`window`, 1 ana folyo; bölmeyle 2, 3… en çok 8,
>   konaklamada tekil), ödeyen adı (`payerName`: şirket / acente — faturanın alıcı
>   varsayılanı), denormalize **borç / ödenen / bakiye** (kısıt: bakiye = borç − ödenen),
>   açan / kapatan, birleştirme izi (`mergedIntoId`, durum `TRANSFERRED`).
> - `FolioItem`: doğduğu konaklama (`reservationId`, aktarmada değişmez), **hizmet günü**
>   (oda ücretinde gece), **kaynak** (`FolioItemSource`: elle, gece, erken giriş, geç çıkış,
>   iptal, gelmedi, restoran, minibar, iptal kaydı), vergi kategorisi ve **işlendiği andaki
>   vergi dökümü** (`taxLines`), satır net + vergi = toplam (kısıt), **tekrar işleme
>   anahtarı** (`sourceKey`, otel başına tekil), iptal (ters kayıt `reversalOfId` tekil +
>   `voidedAt/By/Reason`), bekleyen iptal onayı, son aktarma izi. `taxId` kolonu kalktı
>   (vergi kalemin dökümünde; vergi silinse de geçmiş bozulmaz — silme engeli kaldırıldı).
> - Yeni: `FolioRoute` (konaklama × tip → folyo), `RoomChargeRun` (otel × gece tekil).
> - Zil: `FOLIO_ATTENTION`. Eski satırlar (yalnızca demo seed'inden) silinmedi, dolduruldu.
>
> **Para kuralları:**
> - **Satır:** brüt = birim × adet (dahil vergiler içinde); net = brüt ÷ (1 + Σ dahil oran),
>   dahil vergilerin toplamı brüt − net (kuruş kaybolmaz); hariç her vergi net × oran;
>   toplam = brüt + hariç vergiler. Rezervasyon ekranının dökümüyle aynı formül, **satır
>   bazında** yuvarlanır (çok gecede toplamla kuruş farkı olabilir). Vergi kalemin
>   kategorisine göre (ayarlardaki "uygulandığı kalem"); indirim seçilen gelirin vergisini düşürür.
> - **Bakiye** = Σ kalem toplamı − Σ (ödeme × kur, ödeme başına kuruşa yuvarlanır).
>   Denormalize toplamlar folyo kilitliyken kalemlerden yeniden hesaplanır
>   (`refreshFolioTotals`); çıkış yine kalemlerden hesaplar.
> - **Kalem silinmez:** iptal eksi tutarlı ters kayıttır (asıl kalem "iptal edildi"),
>   iptal günü tarihli (kapanmış günün geliri geriye dönmez). Elle iptal **onay kuyruğuna**
>   gider (`FOLIO_VOID`); **isteyen onaylayamaz** (dört göz — kasa açığına karşı),
>   reddederek geri çekebilir. Onaylanınca ters kayıt onaylayan adına işlenir.
> - **Gece oda ücreti:** gün dönünce (iş günü ilerleyince) zamanlayıcı otel başına bir
>   kez `folio.room_charges.due` yayınlar; folyo aktörü içerideki bütün konaklamaların o
>   geceye kadar eksik gecelerini işler (100'lük parçalar, her parça ayrı transaction,
>   yarıda kalan çalışma kaldığı yerden devam eder). **Uzlaştırma:** işlenmemiş gece
>   işlenir; fiyatı sonradan değişen gece için fark kalemi (artıysa oda, eksiyse oda
>   gelirinden indirim); konaklamadan çıkan işlenmiş gece sıfırlanır; **iptal edilmiş
>   (ikram) geceye dokunulmaz**. Anahtar `night:<konaklama>:<gün>[:<sıra>]`: iki çalışma
>   aynı anda koşsa da çift kalem yazılmaz (test edildi). Sunucu kapalıyken geçen geceler
>   ilk çalışmada telafi edilir.
> - **Yönlendirme:** sistem kalemleri (gece, ücretler, restoran, minibar) konaklamanın
>   tip → folyo yönlendirmesine, yoksa ilk açık folyosuna düşer; açık folyosu yoksa yeni
>   pencere açılır. Elle harcama seçili folyoya gider.
> - **Tek seferlik ücretler** (erken giriş, geç çıkış, iptal, gelmedi) konaklama başına bir
>   kez etkin: giriş geri alınıp yeniden yapılsa da ikinci ücret çıkmaz; geri alınınca ücret
>   ters kayıtla düşer (yalnızca geri almadan **önce** işlenen). Erken / geç ücret "Oda"
>   vergisiyle, iptal / gelmedi ücreti **"Diğer"** vergisiyle (otel ayarlar).
> - **Kapatma:** bakiye sıfır, bekleyen iptal yok, içerideki misafirin **son açık
>   folyosu değil** (önce yapısal engel söylenir). Kapanan folyoya yönlenen tipler serbest
>   kalır. Yeniden açma yetkiyle, gerekçeli.
> - **Birleştirme (grup hesabı):** kaynakların bütün kalem ve **ödemeleri** hedefe taşınır,
>   kaynak `TRANSFERRED`; kaynak konaklamada o folyoya düşen tipler hedefe yönlenir (diğer
>   pencerelere düşenler olduğu gibi). Geri alınmaz (kalemler aktarılarak ayrılır).
>
> **Kilit sırası:** rezervasyon → (oda tipi) → folyo; folyolar id sırasıyla tek seferde.
> Yeni pencere açabilen her işlem rezervasyonu kilitler; hedef kilit altında yeniden
> okunur (bu arada kapanan folyoya kalem düşmez). Aynı folyoya eşzamanlı 10 harcama:
> toplamlar tutarlı (test edildi).
>
> **Olaylar** (`folios.changed` kanalı; gövdede tutar / açıklama yok): `folio.opened`,
> `.updated`, `.charge.posted`, `.room_charges.due` (iç tetikleyici), `.room_charges.posted`
> (gece başına tek özet — 2500 socket haberi değil), `.item.void_requested`, `.item.voided`,
> `.item.void_declined`, `.items.transferred`, `.split`, `.merged`, `.routes.changed`,
> **`folio.closed`** (fatura), `.reopened`. Dış kaynak sözleşmeleri: `fnb.order.charged`,
> `minibar.consumed` (konaklama ya da oda + kalemler; odada misafir yoksa iş personele düşer).
>
> **API** (`/folios`): liste (`view`: içeridekiler / açık bakiye / bütün açıklar / kapananlar;
> arama: misafir, onay kodu, oda no, ödeyen; sayfalı, sayım 2000'de kesilir), `GET /room-charges`
> (son çalışma, eksik gece), `POST /room-charges/run`, `POST /charges/preview`,
> `GET|POST /stays/:reservationId` (folyolar + yönlendirme + eksik oda ücreti / folyo aç),
> `PUT /stays/:id/routes`, `POST /stays/:id/room-charges`, `GET /:folioId` (toplamlar, vergi
> özeti), `GET /:folioId/items` (hizmet günü + işlenme sırası, imleçli), `GET /:folioId/payments`,
> `PATCH /:folioId` (ödeyen), `POST /:folioId/charges` (201 / aynı istek 200),
> `POST /:folioId/items/:itemId/void` (202, onaya), `/transfer`, `/split`, `/merge`, `/close`,
> `/reopen`. İzinler: `folio.view` (kat hizmetleri görmez), `folio.post` (resepsiyon, müdür,
> muhasebe), `folio.adjust` (indirim, yeniden açma — müdür, muhasebe).
>
> **Aktör (`@hotelos/billing-worker`):** giriş → folyo + erken giriş ücreti; çıkış → kalan
> geceler + geç çıkış ücreti, bakiyesi sıfır olan folyo kapanır (`folio.closed`), bakiye
> kalırsa (bakiyeyle çıkış değilse) folyo yetkilisine zil; giriş / çıkış geri alma → ücret
> düşer, folyo yeniden açılır; iptal / gelmedi → ücret, geri alınırsa düşer; gece → oda
> ücretleri; restoran / minibar → kalem. Kapalıyken iş "Folyo" modülünün manuel görevine
> düşer; personel aynı işi folyo ekranından yapar (aynı anahtar: sonradan ikinci kez yazılmaz).
>
> **Ekranlar:** `/folyolar` (görünümler, arama, gece oda ücreti şeridi + "Oda ücretlerini
> işle"), `/folyolar/:reservationId` (pencere sekmeleri, yönlendirme satırı, toplamlar,
> vergi özeti, döküm: seçim, iptal edilen üstü çizili + iptal kaydı, aktarma / kaynak izi,
> bekleyen iptal rozeti, "daha fazla"; ödemeler; harcama ekle (sunucudan canlı vergi
> önizlemesi, hazır açıklamalar, çift gönderim korumalı), iptal iste, aktar (aynı konaklama
> ya da arama ile başka konaklama), böl (ödeyen + yönlendirme), birleştir (çoklu arama),
> yönlendirme, ödeyen, kapat, yeniden aç). Rezervasyon detayında folyo kartı, çıkış
> penceresinde "işlenecek" satırları ve "Folyoyu aç", ön büro listelerinde bakiye → folyo,
> oda planı çekmecesinde toplam bakiye (bütün pencereler) + bağlantı. Onaylarda kendi
> isteğinin "Onayla" düğmesi kapalı (sebebi yazılı).
>
> **Modül 6'da değişen (çıkış):** ödenecek = folyo bakiyesi + **çıkışta işlenecekler**
> (kalan geceler, geç çıkış ücreti — vergileriyle, `pendingStayCharges`); yönlendirmeyle
> başka konaklamanın folyosuna düşecek tutar misafirin borcu değildir. **Folyo yoksa bakiye
> artık "bilinmiyor" değil sıfırdır** (işlenmiş kalem de ödeme de yok): gece ücretleri
> ödenecek sayılır. Çıkış bakiyeyi folyolar kilitliyken okur. Erken giriş ücreti girişin geri
> alınmasını engellemez. Oda planı çekmecesi artık yalnız son folyonun değil bütün
> pencerelerin bakiyesini gösteriyordu (hata düzeltildi).
>
> **2500 kişi için:** gece çalışması parça parça, tek özet olay; kalem sorgusu
> `(folioId, serviceDate, postedAt, id)` index'iyle imleçli; uzlaştırma
> `(reservationId, source, serviceDate)` index'iyle; liste `(hotelId, status, updatedAt|closedAt, id)`
> index'leri ve denormalize bakiye; çıkış yalnızca o konaklamanın folyolarını kilitler.
> Test: kurallar 22 + sözleşme 13 + aktör 14 birim; 18 folyo + güncellenen ön büro / plan /
> aktör entegrasyon testi (tüm entegrasyon 359/359).
>
> **⚠️ Canlıya alırken:** 15 canlıya çıkınca oda ücretleri folyoya işlenir ve çıkış bakiyenin
> kapanmasını ister; **ödeme girişi modül 17'de**. 17 gelene kadar çıkış ancak
> `stays.checkout_open_balance` yetkisiyle, gerekçeli yapılır — 15 ve 17'yi birlikte almak
> önerilir. Canlıdaki demo verisinde seed'in eski "toplu oda ücreti" folyoları var; gece
> çalışması geceleri ayrıca işler (çift sayım) — canlıya alırken demo folyoları temizlenmeli
> (yedekle, onayla).
>
> **Devir:**
> - **Modül 16 (fatura):** `folio.closed`'u dinle; satırlar kalemlerden (`taxLines` işlendiği
>   andaki döküm; `netAmount` / `taxAmount`), alıcı varsayılanı `payerName` yoksa misafir.
>   Faturası kesilmiş folyoyu `reopenFolio` / `reopenStayOnCheckOutRevert` içinde durdur.
> - **Modül 17 (ödeme):** `Payment` yazarken folyoyu kilitle (`lockFolios`) ve
>   `refreshFolioTotals` çağır; ödeme folyo para birimine çevrilmiş tutarla bakiyeye girer.
>   Çıkmış konaklamanın folyosu ödemeyle sıfırlanınca kapatma (`closeFolio` kuralları) sende.
>   Girişteki nakit / havale teminatı ödeme olarak (provizyon değil) burada işlenmeli
>   (`guest.checked_in.deposit`). İade ve büyük ödeme onayı: `requestApproval` (bkz. modül 11).
>   Çıkış penceresindeki "bakiye var" uyarısına ödeme ekranı bağlantısı.
> - **Modül 18 (gece kapanışı):** oda ücreti hazır: `runRoomCharges(hotelId, { night })`
>   (günü kapatmadan önce o geceyi işlemek için) — zamanlayıcı `getBusinessDate`'i izler,
>   audit iş gününü değiştirince kendiliğinden uyar.
> - **Modül 19 / 39 / 41 (minibar, restoran, oda servisi):** `minibar.consumed` /
>   `fnb.order.charged` yayınla (katalogdaki şema); kalem otelin vergi ayarıyla işlenir,
>   yönlendirmeye uyar, aynı olay ikinci kez gelse de tek yazılır.

### 16. Fatura kesme — Ali Kemal
**Gün sonu:** Kapanan folyodan tek tıkla fatura üretiliyor, PDF alınıyor, numara serisi düzgün ilerliyor.
- [x] Backend: Invoice / InvoiceLine tabloları, numara serisi (yıl-sıra), `createInvoiceFromFolio`, `cancelInvoice`
- [x] Backend: PDF üretimi (şablon: otel logosu, alıcı, kalemler, vergi dökümü)
- [x] Ekran: Faturalandırılacak folyolar listesi
- [x] Ekran: Fatura oluştur formu (alıcı tipi: kişi/şirket, vergi no, adres; kalem önizleme)
- [x] Ekran: Fatura listesi (numara, tarih, tutar, durum) + PDF indir
- [x] Ekran: İptal → onay kuyruğu
- [x] Aktör: billing-worker'a `folio.closed` → fatura taslağı kuralı

> **📌 Modül 16'nın çekirdeği modül 49 içinde kuruldu (2 Kasım 2026 — Ahmet, kullanıcı kararı):** e-Fatura / e-Arşiv faturanın
> üzerinde durduğu için fatura (tablolar, numara, kesim, PDF, iptal, ekranlar, folyo aktörü) 49 ile birlikte yazıldı. Ayrıntı ve
> genişletme noktaları aşağıda **49**'da; bu modülde kalan iş yok, 16'ya eklenecek her şey 49'un yapısını kullanmalı.

### 17. Ödeme alma — arkadaşın
**Gün sonu:** Resepsiyon nakit/kart/havale/döviz tahsilat giriyor; büyük tutarlar onaya düşüyor; kasa durumu anlık görünüyor.
- [x] Backend: Payment API (al, iade et, listele); ExchangeRate tablosu + günlük kur girişi
- [x] Backend: tutar eşiği parametresi; eşik üstü → `approval.requested`
- [x] Ekran: Ödeme al formu (folyo, yöntem, tutar, para birimi, kur, referans)
- [x] Ekran: Ön ödeme / depozito (rezervasyona bağlı)
- [x] Ekran: İade formu → onay kuyruğu
- [x] Ekran: Kasa görünümü (bugün yöntem bazında toplamlar)
- [x] Aktör: billing-worker'a `payment.received` → folyo bakiyesi güncelle kuralı

> **📌 Modül 17 tamamlandı (3 Ekim 2026 — Ahmet).**
>
> **Veri** (migration `20261003090000_payments`):
> - `Payment` genişledi: **tür** (`PAYMENT` tahsilat artı, `REFUND` iade eksi, `REVERSAL` iptal kaydı =
>   asıl satırın tersi), **durum** (`PENDING` onay bekliyor / `POSTED` işlendi / `DECLINED` işlenmedi),
>   **kaynak** (`DESK` resepsiyon, `ADVANCE` gelmeden önce ön ödeme, `CHECK_IN_DEPOSIT` giriş teminatı),
>   doğduğu konaklama (`reservationId`, birleştirmede değişmez), **folyoya giren tutar**
>   (`folioAmount` = ROUND(tutar × kur, 2) — kısıt), **kasanın günü** (`businessDate`), işlenme anı
>   (`postedAt`), tekrar işleme anahtarı (`sourceKey`, otel başına tekil), not, iptal izi
>   (`reversalOfId` tekil, `voidedAt/By/Reason`, bekleyen iptal onayı). Kısıtlar: işaret türe uyar,
>   onaysız iade ve onaysız bekleyen satır olamaz, durum izleri eksiksiz.
> - Yeni `ExchangeRate` (otel × döviz × gün tekil; 1 birim döviz = kur × otel parası).
> - Otel: `largePaymentThreshold` (0 = onay yok; ayarlar → Genel parametreler → Ödeme onayı).
> - Eski satırlar (yalnızca test verisi) silinmedi, dolduruldu.
>
> **Para kuralları:**
> - **Bakiye** = Σ kalem − Σ işlenmiş ödemenin `folioAmount`'u (onay bekleyen ve reddedilen sayılmaz).
>   `refreshFolioTotals` ve çıkışın `stayBalances`'ı buna göre güncellendi. Ödeme yazan her işlem folyoyu
>   kilitler, toplamları aynı transaction'da yeniler.
> - **Ödeme silinmez:** hatalı giriş "ödeme iptali" (onaylı, ters tutarlı iptal kaydı; kasa etkisi parayı
>   alanın kasasına yazılır), misafire geri verilen para **iade** (her zaman onaylı). İade sınırı: folyonun
>   işlenmiş net ödemesi − bekleyen iadeler (alınmamış para iade edilmez). İadesi yapılmış paranın
>   ödemesi iptal edilemez (iade karşılıksız kalırdı).
> - **Büyük ödeme:** folyo tutarı eşiğe eşit ya da büyükse satır "onay bekliyor" yazılır (`LARGE_PAYMENT`),
>   **onaylanana kadar bakiyeye ve kasaya girmez**; reddedilir / süresi dolarsa hiç işlenmez. Kullanıcının
>   kararı (3 Ekim 2026): "onaylanana kadar bekler". Onaylanınca kasanın günü onay günüdür.
> - **Dört göz:** `LARGE_PAYMENT`, `REFUND`, yeni `PAYMENT_VOID` türlerinde isteyen kendi isteğini
>   onaylayamaz (reddedebilir) — `FOLIO_VOID` ile aynı kural.
> - **Döviz:** yalnızca nakit ve havaleyle (kart folyonun parasıyla). Kur formda yazılmaz: iş gününe kadar
>   girilmiş en son kur, en fazla 3 gün eski (`EXCHANGE_RATE_STALE_DAYS`). Form gördüğü kuru gönderir;
>   değiştiyse yazılmaz (`RATE_CHANGED`). Ödeme kendi kurunu saklar. Kur yalnızca iş günü için girilir.
> - **Referans:** nakit dışı yöntemlerde zorunlu (slip / dekont / voucher / cari); kart numarasına benzeyen
>   dizi referansa ve nota yazılamaz.
> - **Birden fazla açık folyo:** konaklamaya ödeme folyo seçilmeden alınmaz (`FOLIO_REQUIRED`): tahmin
>   edilirse toplam sıfırlanır ama pencereler ters bakiyeyle açık kalır. Giriş teminatı ana pencereye düşer.
> - **Kapatma:** onay bekleyen ödeme / iade ya da ödeme iptali olan folyo kapanmaz (elle de, çıkışta da).
>
> **Giriş teminatı:** girişteki nakit / havale teminatı folyo aktörüyle ödeme olur (`CHECK_IN_DEPOSIT`,
> anahtar konaklama + giriş anı: bir kez; alan = girişi yapan; eşik üstüyse onaya gider). Kart provizyonu
> ödeme değildir. Giriş geri alınınca teminat ödemesi iptal kaydıyla düşer (onay bekleyenin isteği geri
> çekilir). **Modül 6'da değişen:** girişin geri alınmasını yalnızca resepsiyonda alınan ödeme engeller;
> ön ödeme ve giriş teminatı engellemez.
>
> **Olaylar** (`folios.changed` + yeni `cash.changed` kanalı): `payment.requested`, `.received`,
> `.refunded`, `.declined`, `.void_requested`, `.voided`, `.void_declined` (bakiye değiştirenlerde
> `stayEnded`), `exchange_rate.updated`.
>
> **API:** `POST /payments/quote` (kur, folyo tutarı, onaya gider mi), `POST /payments/folios/:folioId`
> (201 işlendi / 202 onayda / 200 aynı istek), `POST /payments/stays/:reservationId` (ön ödeme; folyo yoksa
> açılır), `POST /payments/stays/:reservationId/deposit` (teminatı elle işle), `POST /payments/folios/:folioId/refunds`
> (202), `POST /payments/:paymentId/void` (202), `GET /payments/cash/summary`, `GET /payments/cash/movements`
> (imleçli), `GET /folios/:folioId/payments` (imleçli; iade sınırı, bekleyen sayısı), `GET /exchange-rates/current`,
> `/history`, `PUT /exchange-rates/today`. İzinler: `payment.receive` (resepsiyon, müdür, muhasebe),
> `payment.refund` (aynı roller; onaylayamaz), `cash.view` (aynı roller), `exchange_rates.manage` (müdür, muhasebe).
>
> **Aktör (billing-worker):** giriş → teminat ödemesi; giriş geri alma → teminat iptali; `payment.received` /
> `.refunded` / `.voided` → konaklaması bitmiş (çıkmış, iptal, gelmedi) folyonun bakiyesi sıfırlandıysa
> **folyoyu kapatır** (`folio.closed` → fatura). Bakiye ödemeyle aynı transaction'da güncellenir; aktör
> yalnızca kapanışı yapar. İçerideki misafirin ödemeleri aktörü ilgilendirmez (`accepts`: kapalıyken de görev açılmaz).
>
> **Ekranlar:** folyoda "Ödeme al" / "İade" (canlı kur ve onay önizlemesi, çift gönderim korumalı), ödeme
> listesi (tür, durum, kaynak, döviz × kur, iptal edilen üstü çizili, "İptal iste", daha fazla), teminat şeridi
> ("Teminatı işle" / provizyon hatırlatması); rezervasyon kartında "Ön ödeme al"; çıkış penceresinde bakiye
> varken "Ödeme al" (tek açık folyoda; çok pencerede folyo ekranına yönlendirir) ve onay bekleyen ödeme satırı;
> **Kasa** (`/kasa/gun`: gün seçimi, "yalnızca benim", yöntem × döviz tahsilat / iade / iptal / net, onay
> bekleyenler, hareket listesi süzgeçli, canlı) ve **Döviz kurları** (`/kasa/kurlar`: güncel kurlar, günün
> girişi, geçmiş); ayarlarda eşik; giriş geri alma penceresinde teminat notu.
>
> **Modül 15'ten düzeltilen:** olay kataloğu `staff.alert.raised` türü `FOLIO_ATTENTION`'ı tanımıyordu —
> çıkıştan sonra kapanmayan folyo uyarısı atılamıyor, aktörün işi geri dönüyordu (canlıda da). Katalog ↔
> sözleşme eşitliğine birim testi eklendi. Çıkış sonrası uyarı artık pencere başına bakiyeyi yazıyor
> (toplam sıfır ama pencereler dengesizse ne yapılacağını söylüyor).
>
> **2500 kişi için:** kasa toplamı tek GROUP BY (`(hotelId, businessDate, postedAt, id)` index'i), hareketler
> imleçli, bekleyenler `(hotelId, status, receivedAt)`, folyo ödemeleri `(folioId, receivedAt, id)`, teminat
> `(reservationId, source)`, kur `DISTINCT ON` tekil index'le. Test: sözleşme 14 + kurallar 13 + aktör 6 birim;
> ödeme entegrasyonu 18 (eşzamanlı 10 ödeme, aynı isteğin eşzamanlı iki gönderimi, otel sınırı dahil).
>
> **⚠️ Canlıya alırken:** eşik varsayılanı 0 (onay yok) — ayarlardan girilmeli. Kurlar personelce girilir.
> Modül 15'in demo folyo temizliği hâlâ bekliyor (temizlik SQL'i artık `folioAmount` / `POSTED` ile).
>
> **Devir:**
> - **Modül 16 (fatura):** `folio.closed` artık ödemeyle sıfırlanan bitmiş konaklamada da gelir (aktör).
> - **Modül 18 (gece kapanışı):** kasa sayımı `getCashSummary(hotelId, { date })` (yöntem × döviz; nakit
>   dövizi kendi para biriminde say), kişi bazında `receivedBy` (çekmece sahibi; iptal kaydı da asıl alanın).
>   Kasanın günü işlendiği iş günüdür; gün kapanırken **onay bekleyen ödemeler** (para çekmecede, defterde
>   değil) ayrıca raporlanmalı ya da kapanış onları bekletmeli. Kurlar gece kapanışında girilebilir (`setTodayRates`).
> - **Modül 50 (sanal POS):** `VIRTUAL_POS` yöntemi ve işlem no referansı hazır; ödeme `receivePayment` ile.

### 18. Vardiya / kasa kapama (night audit) — Ali Kemal
**Gün sonu:** Gece görevlisi sihirbazı adım adım geçip günü kapatıyor; oda ücretleri işleniyor, no-show'lar düşülüyor, kasa farkı raporlanıyor.
- [x] Backend: NightAudit, ShiftReport tabloları; `startNightAudit`, `closeDay` servisleri
- [x] Backend: gelmeyen rezervasyonları NO_SHOW yapma, tüm dolu odalara oda ücreti basma
- [x] Backend: günlük özet (gelir, doluluk, tahsilat) DailyStats tablosuna yazılır
- [x] Ekran: Night audit sihirbazı (1. gelmeyenler → 2. oda ücretleri → 3. kasa sayımı → 4. fark → 5. kapat)
- [x] Ekran: Vardiya devir formu (kasa sayımı, not) + devir raporu PDF
- [x] Ekran: Kapanış geçmişi
- [x] Aktör: billing-worker'a `night.audit.started` kuralı

> **📌 Modül 18 tamamlandı (10 Kasım 2026 — Ali Kemal).**
>
> **İş günü artık `NightAudit`'ten okunuyor.** `lib/business-date.js` → `getBusinessDate`
> son CLOSED günün ertesini döndürür (cache'li, kapanışta tazelenir); hiç kapanış
> yoksa takvim günü (geriye uyumlu). **Gün kapatılmadan iş günü ilerlemez** — her
> yer buradan okuduğu için başka yere dokunmayın. Takvimden ileri gün kapatılamaz
> (`DAY_NOT_ARRIVED`), aynı gün iki kez kapatılamaz (`ALREADY_CLOSED`).
>
> **Veri** (`20261109120000_night_audit`): `NightAudit` iskeleti durumlu hale geldi
> (`status` IN_PROGRESS/CLOSED, `startedBy`, `closedAt/By`, kapanış özeti); kasa
> sayımı `ShiftReport`'a taşındı (yöntem bazında beklenen/sayılan/fark, `counts` JSON,
> devir notu). `DailyStats` (`hotelId, day` tekil): doluluk, oda geliri, ADR, RevPAR,
> tahsilat — **göstergeler modül 23'ün tanımlarıyla** (`reports/queries.js` → `loadSellable`
> yeniden kullanıldı; satılan gece, satılabilir = oda − arıza).
>
> **Kapanış orkestrasyonu** (`modules/night-audit/service.js` → `closeDay`): gelmeyenleri
> `reservations.markNoShowBatch` ile düşer → o gecenin oda ücretlerini
> `folios.runRoomCharges(hotelId, { night, allowCurrent: true })` ile basar (kapanış
> geceyi "bitti" sayar; yeni `allowCurrent` seçeneği) → `DailyStats`, `ShiftReport`,
> `NightAudit` CLOSED'u tek transaction'da yazar → `night.audit.closed` yayınlar →
> commit sonrası iş gününü tazeler. Her adım idempotent (oda ücreti `sourceKey`,
> gelmedi tek tek). **`startNightAudit`** IN_PROGRESS işaretler (iki görevli aynı anda
> kapatamaz), günü ilerletmez.
>
> **Olaylar** (katalog + etiket): `night.audit.started` (billing-worker dinler →
> kapanış öncesi tamamlanmış gecelerin ücretini önceden basar), `night.audit.closed`
> (FlexAI 2.0'da 87 gece müdürü, 92 kârlılık, 96 dış muhasebe dinleyecek — `businessDay`
> + özet payload).
>
> **API** (`/night-audit`, izin `night_audit.view` / `night_audit.close`; resepsiyon +
> müdür alır): `GET /status` (sihirbaz önizlemesi: gelmeyenler, içeride, beklenen kasa),
> `POST /start`, `POST /close`, `GET /closures` (sayfalı), `GET /closures/:day`,
> `GET /closures/:day/report.pdf` (vardiya devir raporu).
>
> **Modül 23'e not:** `DailyStats` kapanış anındaki özet; `RevenueDayStat` (zamanlanmış,
> daha ayrıntılı kırılım) ayrı durur — ikisi de aynı satılan-gece / satılabilir tanımını
> kullanır. **FlexAI 2.0'a not:** gece müdürü ve patron uygulaması `DailyStats`'i okur.

> **Modül 3'ten not (16 Eylül 2026 — Ahmet):**
>
> - **İş günü:** şu an `lib/business-date.js` → `getBusinessDate(hotelId)` otelin
>   saat dilimindeki takvim gününü döndürüyor. Night audit gelince "gün, audit
>   kapanana kadar değişmez" kuralı **yalnızca bu fonksiyonun içine** yazılır
>   (ör. son kapanan günün ertesi). Oda listesi, arıza kayıtları, atama, geçmiş
>   tarih doğrulaması hepsi zaten bu fonksiyonu kullanıyor — başka yere dokunma.
> - **Konaklayan odalar:** gün kapanışında dolu (`occupancy = OCCUPIED`) odaların
>   kat hizmeti `DIRTY` yapılır (stayover temizliği; modül 14'ün STAYOVER görevleri
>   de buradan beslenir) → `applySystemRoomState(..., { housekeepingStatus: 'DIRTY' }, 'Gün sonu')`.
> - **Oda ücreti basarken** paydayı arızalı odalardan ayır: arızalı oda satılabilir
>   envanterde yok, hizmet dışı oda var (DailyStats doluluk hesabı için).
> - **"O gece misafir hangi odadaydı"** (17 Eylül 2026): oda değiştirmiş
>   konaklamada cevap `RoomStaySegment` (kapanmış dilimler) + açık dilimdir
>   (`[coalesce(roomSince, checkIn), checkOut)` → `roomId`). Oda ücreti ve
>   kat hizmeti raporu `reservation.roomId`'ye tek başına bakmamalı.
>   `modules/plan/rules.js` → `summarizeDays` aynı hesabı yapıyor (örnek).

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** gün kapanışı bitince bir "gün kapandı" olayı yayınla (ör. `night.audit.closed`, iş günüyle);
> 2.0'da 87 (gece müdürü), 92 (kârlılık özeti), 96 (dış muhasebe partisi) ve 104 onu dinleyecek. Günlük özet
> (DailyStats) 75 (patron uygulaması) ve 87'nin kaynağı olacak — göstergeleri 23 ile aynı tanımla yaz.

### 19. Çamaşırhane & minibar — arkadaşın
**Gün sonu:** Kat görevlisi odadan tüketilen minibar ürünlerini giriyor, çamaşır siparişi alınıyor; ikisi de folyoya otomatik yansıyor.
- [x] Backend: MinibarItem, MinibarConsumption, LaundryOrder tabloları + API
- [x] Backend: tüketim kaydı → `minibar.consumed` event → folyo kalemi
- [x] Ekran: Minibar ürün listesi + fiyat
- [x] Ekran: Oda bazlı tüketim girişi (mobil; oda seç, ürün + adet)
- [x] Ekran: Çamaşır siparişi (oda, parça listesi, teslim tarihi, durum)
- [x] Ekran: Günlük minibar / çamaşır raporu

> **📌 Modül 19 tamamlandı (4 Ekim 2026 — Ahmet).** (Başlık modül 5 commit'inde yanlışlıkla silinmişti; geri kondu.)
>
> **Veri** (migration `20261004090000_minibar_laundry`):
> - `MinibarItem` (kod otel içinde tekil — kısmi index; kategori, fiyat, odadaki standart adet, satışta / pasif, sıra),
>   `MinibarConsumption` (oda sayım **fişi**: kime yazıldı — `IN_HOUSE` / `LATE` / `NONE` kayıp, fiş no `MB-XXXXXX`,
>   iş günü, toplam, kayıp gerekçesi, istek kimliği, folyoya giden olay `eventId`) + satırlar (ürünün o anki adı / fiyatı).
> - `LaundryItem` (parça × hizmet: yıkama + ütü / kuru temizleme / yalnız ütü), `LaundryOrder` (sipariş no `LND-XXXXXX`,
>   durum alındı → yıkamada → hazır → teslim / iptal, ekspres + sipariş anındaki yüzde, ara toplam + fark = toplam,
>   teslim zamanı, alındığı / teslim edildiği iş günü, teslimde folyoya giden olay `chargeEventId`, iptal izi) + satırlar.
> - Otel: `laundryExpressPct` (varsayılan %50). Folyo kalem kaynağı: `LAUNDRY`. Kısıtlar: satır = fiyat × adet, toplam
>   tutarlı, kayıpsa konaklama yok + gerekçe var, durum izleri eksiksiz.
>
> **Kararlar (kullanıcı, 4 Ekim 2026):** çamaşır **teslimde** folyoya (iptal edilen hiç işlenmez); çıkıştan sonra bulunan
> minibar **açık folyoya geç kalem**, folyo kapandıysa folyo yetkilisine görev.
>
> **Minibar:** oda numarasıyla açılır; ekran odadaki misafiri ve **son 24 saatte odadan ayrılanları** (çıkış yapan ya da
> başka odaya taşınan — `RoomStaySegment`) gösterir. Fiş odadaki / ayrılan misafire yazılırsa `minibar.consumed` ile
> folyoya gider (folyo aktörü; minibar vergisiyle, olay iki kez gelse de tek kalem). Kimse yoksa **kayıp** (gerekçe
> zorunlu, folyoya gitmez). Seçilen misafir bu arada değiştiyse fiş yazılmaz (`STAY_CHANGED`; rezervasyon → oda kilidi).
> Aynı odaya son 24 saatteki sayımlar uyarı olarak görünür (çift giriş). Fiş silinmez, değişmez: düzeltme folyodaki kalem
> iptaliyle. Fişin durumu: işlendi / işleniyor / personele düştü (açık görev) / kayıp — ek kolon tutulmaz, kalemin anahtarı
> ve görevden okunur (sayfa başına iki sorgu).
>
> **Çamaşırhane:** sipariş içerideki misafir adına (kilit altında doğrulanır), teslim zamanı ileride ve en fazla 7 gün.
> Sayım düzeltmesi alındı / yıkamada iken; siparişteki parça **eski fiyatını korur**, yeni parça güncel fiyatla. Durum
> ileri atlanabilir, geri dönülmez; her geçiş satır kilidi + sürüm damgasıyla (aynı siparişi iki kişi teslim edip ücreti
> iki kez yazamaz — test edildi). Teslimde `laundry.charged`: parça satırları + **ekspres farkı ayrı satır**. Çıkış
> penceresi teslim edilmemiş siparişi uyarır.
>
> **Folyo (modül 15'te değişen):** `postExternalCharge` çamaşırı (`LAUNDRY`) işler; konaklama açıkça verilmiş ve misafir
> çıkmışsa **açık folyosuna geç kalem**; açık folyosu yoksa yeni folyo açmaz, `FOLIO_CLOSED` → aktörde görev.
>
> **API** (`/extras`): `GET /rooms/lookup`, `GET /minibar/items/active`, `GET /laundry/items/active`,
> `POST|GET /minibar/consumptions` (201 / aynı istek 200; günün fişleri imleçli), `GET|POST /laundry/orders` (görünüm:
> açık / geciken / teslim / iptal; oda no, sipariş no, misafir adı araması; sayfalı), `GET /laundry/orders/:id`,
> `PUT /laundry/orders/:id/lines`, `POST /laundry/orders/:id/status`, `GET /report`, `GET|POST|PUT|DELETE
> /minibar/items` ve `/laundry/items`, `GET|PUT /laundry/settings`. İzinler: `extras.view` (kat, resepsiyon, müdür,
> muhasebe), `minibar.post` ve `laundry.post` (kat, resepsiyon, müdür), `extras.manage` (müdür, muhasebe).
> Olaylar: `minibar.recorded`, `laundry.order.changed`, `extras.catalog.changed` (kanal `extras.changed`), `laundry.charged`.
>
> **Ekranlar** (`/ek-hizmetler`): **Minibar girişi** (telefon için: oda aç, büyük +/− düğmeleri, kime yazılsın, son
> sayımlar uyarısı, alt şeritte anlık toplam), **Minibar kayıtları** (gün, folyo durumu, folyoya bağlantı), **Çamaşırhane**
> panosu (görünümler, arama, geciken kırmızı, yeni sipariş / sayım / adım / teslim / iptal diyalogları, canlı),
> **Günlük rapor** (minibar yazılan / geç / kayıp, ürün ve personel; çamaşır alınan / teslim geliri / hizmet / geciken),
> **Fiyat listeleri** (minibar, çamaşır, ekspres farkı).
>
> **2500 kişi için:** fişler `(hotelId, businessDate, recordedAt, id)` imleçli; oda sayımları `(roomId, recordedAt)`;
> pano `(hotelId, status, dueAt, id)` ve `(hotelId, status, statusChangedAt, id)`; rapor tek GROUP BY'larla; sipariş no
> araması tekil index'le tam eşleşme; giriş ekranının ürün listesi satıştaki ürün sınırıyla (120 / 150); canlı tazeleme
> seyreltilmiş. Test: kurallar 9 + sözleşme 9 + aktör 3 birim; entegrasyon 11.
>
> **Devir:**
> - **Modül 14 (housekeeping):** oda temizliği görevine "minibar sayıldı" adımı bağlanabilir (`minibar.recorded`).
> - **Modül 44 (stok):** fiş satırları minibar stok çıkışıdır (`MinibarConsumptionLine`, kayıplar dahil).
> - **Modül 39 / 41 (restoran, oda servisi):** geç kalem kuralı `postExternalCharge`'da hazır (konaklama ver).

### 20. Teknik servis / arıza-bakım — Ali Kemal
**Gün sonu:** "204 klima bozuk" kaydı açılıyor, teknisyene gidiyor, oda gerekirse bakıma alınıyor, çözülünce kapanıyor.

> **Modül 14'ten not (28 Ekim 2026 — Ali Kemal):** kat görevlisinin "Sorun var"
> bildirimi `housekeeping.issue.reported` olayı yayınlıyor; şimdilik
> `modules/housekeeping/subscribers.js` bunu `'Teknik servis'` modüllü manuel
> göreve çeviriyor (izin eşlemesi `rooms.operate`). Bu modül gelince aynı
> dinleyici MaintenanceTicket açmalı ve manuel görev yolu kaldırılmalı —
> olay sözleşmesi hazır, yükte `taskId, roomId, roomNumber, note` var.
- [x] Backend: MaintenanceTicket, MaintenancePlan tabloları + API
- [x] Backend: arıza "oda kullanılamaz" işaretliyse odaya arıza kaydı (`RoomBlock`) aç — `blockRoom`, bitince `removeBlock`
- [x] Ekran: Arıza listesi (oda, başlık, öncelik, durum, atanan, süre)
- [x] Ekran: Yeni arıza formu (oda/alan, açıklama, fotoğraf, öncelik, odayı kapat mı)
- [x] Ekran: Teknisyen görünümü (bana atananlar, başla / bitti)
- [x] Ekran: Periyodik bakım planı (aylık kontrol listeleri, otomatik görev üretimi)

> **📌 Modül 20 tamamlandı (10 Kasım 2026 — Ali Kemal).**
>
> **Veri** (`20261110090000_maintenance`): `MaintenanceTicket` iskeleti genişletildi
> (kategori, kaynak, atama/başlama/çözüm izi, `roomBlockId`, `housekeepingTaskId`,
> `guestRequestId`, `planId`); `MaintenancePhoto` (modül 21 foto deseni) ve
> `MaintenancePlan` (periyodik, kontrol listeli) eklendi. `StaffAlertKind`'a
> `MAINTENANCE` (Prisma + olay kataloğu + `STAFF_ALERT_KINDS` + etiket).
>
> **Servis** (`modules/maintenance/`): bilet yaşam döngüsü (aç → ata → başla →
> çöz / iptal), `TaskStatus` ile. **Oda kapatma modül 3'e devrediliyor**:
> `createTicket({ closeRoom })` önce `blockRoom` çağırır (dolu odada 409 → ekran
> "misafiri taşı" der, bilet açılmaz), `roomBlockId` saklar; çözümde
> `removeBlock` (süren kayıt sonlanır/iptal olur, oda serbest). **Oda durumunu
> doğrudan yazmaz** — tek yazıcı rooms servisidir.
>
> **Entegrasyon:** `housekeeping.issue.reported` dinleyicisi artık **MaintenanceTicket
> açıyor** (eski manuel-görev yolu kaldırıldı; aynı `housekeeping:issue-to-maintenance`
> aboneliği, idempotent — görev başına tek açık bilet). Misafir isteğine bağlı bilet
> (`guestRequestId`) açılışta isteği IN_PROGRESS, çözümde DONE yapar
> (`applyRequestStatus`, geçersiz geçişi yutar). Yeni/atanan bilet personel uyarısı
> (`raiseStaffAlert`, kind MAINTENANCE, link `/teknik-servis/:id`).
>
> **Zamanlanmış iş** (`modules/maintenance/jobs.js`, server.js'te
> `startMaintenanceModuleJobs` — altyapının `startMaintenanceJobs`'uyla karışmasın):
> 6 saatte bir süresi gelen planlardan bilet üretir (plan başına tek açık bilet,
> `lastRunOn` iş gününe çekilir); günde bir kapanmış bilet fotoğraflarını siler.
>
> **Olaylar:** `maintenance.ticket.created/assigned/resolved/cancelled`.
> **İzinler:** `maintenance.view` / `operate` (bilet aç/çöz/foto) / `manage`
> (atama, iptal, oda kapatma, plan). Roller: müdür hepsi; resepsiyon + kat
> hizmetleri view+operate.
>
> **API** (`/maintenance`): `tickets` (liste `?view=OPEN|MINE|ALL`, ayrıntı, aç,
> güncelle, ata, başla, çöz, iptal), `tickets/:id/photos`, `plans` (CRUD).
> **Modül 14 notu:** kat görevlisinin "Sorun var" bildirimi artık bu modüle gider.

> **Modül 3'ten not (16 Eylül 2026 — Ahmet):** "MAINTENANCE" durumu kaldırıldı;
> arıza artık **tarihli kayıt** (`RoomBlock`). Odalar ekranında "Arıza kayıtları"
> penceresi (aç / listele / iptal et / bitir) çalışıyor — senin ekranın bileti
> yönetir, odayı kapatma işini aynı servise devreder:
>
> - "Odayı kapat" işaretli bilet → `blockRoom(hotelId, roomId, { type, startDate, endDate, reason })`.
>   `type`: **`OUT_OF_ORDER` (Arızalı)** oda satılamaz, envanterden düşer (klima,
>   su basması); **`OUT_OF_SERVICE` (Hizmet dışı)** kısa/kozmetik iş, envanterde
>   kalır ama misafir yerleştirilmez. Bilete `roomBlockId` sakla.
> - Bilet çözülünce → `removeBlock(hotelId, roomBlockId)`: süren kayıt bugün biter
>   ve arızalı oda **kirliye** düşer (modül 14 temizlik görevi üretir); başlamamış
>   kayıt iptal olur. Yanıttaki `mode` hangisi olduğunu söyler.
> - Odada o tarihlerde rezervasyon varsa 409 `HAS_RESERVATIONS` (örnek rezervasyonlarla);
>   arızalı kayıt overbooking yaratacaksa 409 `WOULD_OVERBOOK`. Acil arızada ekranın
>   "misafiri başka odaya taşı" adımını göstermesi gerekir (atama API'si hazır).
> - Geçmiş tarihli kayıt açılamaz (iş günü: `getBusinessDate`); çakışan iki kayıt 409 `BLOCK_OVERLAP`.
>
> **Modül 7'den ek (17 Eylül 2026):** "klima çalışmıyor" gibi misafir istekleri
> `MAINTENANCE` kategorisinde `guest.request.created` ile geliyor. Bilet açılınca
> isteği `IN_PROGRESS` yap, bilet çözülünce `DONE` (bkz. `changeRequestStatus`);
> ikisi ayrı kayıt, istek misafirin beklediği işi, bilet teknik işi anlatır.

### 21. Kayıp eşya — arkadaşın
**Gün sonu:** Bulunan eşyalar fotoğraflı kayıt altında; misafirle eşleştirilip teslim edildiği izleniyor.
- [x] Backend: LostItem API (kaydet, ara, eşleştir, teslim et)
- [x] Ekran: Bulunan eşya formu (açıklama, oda, bulan, tarih, fotoğraf)
- [x] Ekran: Liste + arama (tarih, oda, açıklama)
- [x] Ekran: Misafirle eşleştir (o tarihte o odada kim kalmış), iletişim notu
- [x] Ekran: Teslim edildi / kargo bilgisi

> **📌 Modül 21 tamamlandı (4 Ekim 2026 — Ahmet).**
>
> **Veri** (migration `20261005090000_lost_items`; başlangıç şemasındaki kullanılmayan `LostItem` taslağı yeniden
> kuruldu — tabloda kayıt varsa göç durur):
> - `LostItem`: etiket no `LF-XXXXXX` (poşete yazılır, otel içinde tekil), açıklama, kategori, **değerli**, oda ya da
>   yazılı yer (biri zorunlu), bulunma anı + iş günü, bulan (hesabı olmayan personel de olabilir), saklandığı yer,
>   durum (depoda → sahibi bulundu → teslim edildi / kapatıldı), eşleşen misafir + konaklama, teslim (elden: teslim
>   alan + kimlik görüldü; kargo: firma, takip no, adres, ücret, ödeyen), kapatma (bağış / imha / polis / hatalı kayıt
>   + gerekçe), kapanış izi, fotoğrafların silindiği an, istek kimliği. Kısıtlar: yer, eşleşme / teslim / kapatma izleri.
> - `LostItemPhoto` (dosya sunucu diskinde, kayıt veritabanında), `LostItemNote` (iletişim notu; silinmez).
> - Otel: `lostItemRetentionDays` (90), `lostItemValuableRetentionDays` (365).
>
> **Kararlar (kullanıcı, 3 Ekim 2026):** fotoğraflar **sunucu diskinde**; saklama **90 gün, değerli eşya 1 yıl**
> (ayarlanır), süresi dolan "süresi dolan" listesine düşer, yönetici gerekçeyle kapatır; kapanan eşyanın fotoğrafları
> **30 gün sonra** silinir.
>
> **Fotoğraf:** tarayıcı uzun kenarı 1600 px'e küçültür, JPEG'e çevirir (EXIF / konum düşer) ve 320 px önizleme
> üretir; sunucu türü dosyanın imzasından, boyutu sınırdan doğrular (1,5 MB / 150 KB; route gövde sınırı yalnızca bu
> uçta yükseltildi). Dosya `FILE_STORAGE_DIR` altında (`lost-items/<otel>/<id>.jpg`), statik sunulmaz: yalnızca yetkili
> oturumla API'den okunur, tarayıcı önbelleğine özel. Eşya başına en fazla 4 fotoğraf (kilit altında). Yazılamayan
> kaydın dosyası geri silinir. Saatlik iş kapanıştan 30 gün sonra fotoğrafları siler (kısmi index'le).
>
> **Eşleştirme:** eşya odada bulunduysa o sırada odada kalan (`IN_ROOM`) ve son 7 günde odadan ayrılanlar (çıkış ya da
> oda değişimi — `RoomStaySegment`), ayrılış yakınlığına göre; refakatçiler dahil; eşyadan sonra gelen aday değil.
> Ortak alanda bulunan eşyada misafir araması (ad, telefon, e-posta). Konaklama verildiyse misafir o konaklamanın
> misafiri olmalı. Eşleşme gerekçeyle kaldırılır (nota da düşer). Misafirin telefonu / e-postası ve kargo adresi
> yalnızca teslim yetkisine gösterilir.
>
> **Teslim / kapatma:** değerli eşya elden **kimlik görülmeden verilmez**; her geçiş satır kilidi + sürüm damgasıyla
> (aynı eşya iki kişiye teslim edilemez — test edildi). Kapanmış kayıt değişmez; iletişim notu her durumda yazılır.
> Çıkış penceresi misafire eşleşmiş eşyayı ve odasında bulunup eşleşmemiş eşyayı uyarır (kayıp eşyayı görebilene).
>
> **API** (`/lost-items`): `GET /` (görünüm: saklananlar / teslim bekleyen / süresi dolan / teslim edilen / kapatılan;
> arama: etiket no, oda no, açıklama, yer, misafir; kategori, değerli, tarih; sayfalı), `GET /summary`, `GET|PUT
> /settings`, `GET /owners`, `POST /` (201 / aynı istek 200), `GET|PUT /:id`, `GET /:id/candidates`,
> `POST|GET|DELETE /:id/photos[/:photoId]`, `POST /:id/match|unmatch|notes|return|dispose`. İzinler:
> `lost_items.view` (müdür, resepsiyon, kat, F&B), `lost_items.record` (aynı), `lost_items.release` (müdür,
> resepsiyon), `lost_items.manage` (müdür). Olaylar: `lost_item.recorded`, `lost_item.changed`,
> `lost_items.settings.changed` (kanal `lost-items.changed`; yükte yalnızca kimlikler).
>
> **Ekranlar** (`/kayip-esya`): liste (sayaçlar, görünümler, arama, süzgeçler, önizlemeler, canlı), eşya ekranı
> (etiket no, galeri, bilgiler, sahibi, sonuç, iletişim notları), kayıt / düzeltme formu (telefonda kamera), sahibini
> bul, teslim, kapatma, saklama süreleri.
>
> **2500 kişi için:** liste `(hotelId, status, foundAt, id)` / `(hotelId, status, closedAt, id)`; süresi dolanlar
> `(hotelId, status, valuable, businessDate)` eşiğiyle (süre kolonu yok); açıklama ve yer trigram; etiket no tekil;
> adaylar oda + tarih index'leriyle sınırlı tarama; sayfa başına kapak fotoğrafları tek sorgu; sayım sınırlı.
> Ek: oturum kapanınca / kişi değişince panelin sorgu önbelleği boşalır (ortak resepsiyon bilgisayarı).
> Test: kurallar 9 + dosya deposu 4 + sözleşme 13 + gövde sınırı 3 birim; entegrasyon 16.
>
> **Canlıya alırken:** sunucuda `FILE_STORAGE_DIR` uygulama klasörünün dışında (ör. `/home/public_html/storage`,
> sahibi www) ve yedeğe dahil edilmeli.
>
> **Devir:** modül 9 (bildirim) misafire "eşyanız bulundu" şablonu bağlayabilir (`lost_item.changed` / MATCHED);
> modül 22 (misafir kartı) misafirin eşyalarını `guestId` index'iyle gösterebilir.

### 22. CRM & misafir kartı — Ali Kemal
**Gün sonu:** Her misafirin tek profili var: geçmiş konaklamalar, tercihler, toplam harcama, notlar; mükerrer kayıtlar birleştirilebiliyor.
- [x] Backend: Guest genişletme (GuestPreference, GuestNote tabloları), `mergeGuests` servisi
- [x] Backend: misafir özeti API'si (konaklama sayısı, toplam harcama, son konaklama)
- [x] Ekran: Misafir listesi + arama (ad, telefon, e-posta, etiket)
- [x] Ekran: Misafir kartı (iletişim, kimlik, tercihler: kat / yastık / alerji; etiketler: VIP / sorunlu)
- [x] Ekran: Konaklama geçmişi sekmesi, harcama sekmesi, notlar sekmesi
- [x] Ekran: Birleştirme (iki kaydı seç, hangi alanlar kalacak)
- [x] Rezervasyon formuna misafir kartı önizlemesi (tercihler görünsün)

> **📌 Modül 22 tamamlandı (10 Kasım 2026 — Ali Kemal).**
>
> **Veri** (`20261110140000_guest_crm`): `Guest` zaten `tags[]`/`preferences` JSON/`notes`
> taşıyordu; yapılandırılmış **`GuestPreference`** (kategori + değer + kaynak
> STAFF/GUEST/AI + güven + son teyit) ve **`GuestNote`** (tarihli, sabitlenebilir)
> eklendi. ALLERGY tercihleri **modül 43'ün alerjen kodlarını** kullanır
> (`ALLERGENS`/`ALLERGEN_LABELS`, recipes.js — yeniden tanımlanmadı).
>
> **Servis** (`modules/guests/`): misafir listesi+arama (mevcut
> `reservations/guests.js` → `searchGuests` yeniden kullanıldı), kart, **özet**
> (tamamlanmış konaklama sayısı, toplam harcama = folyo borçları, ilk/son
> konaklama — tek sorgu seti), tercih/not CRUD. **`mergeGuests(hotelId,
> {sourceId, targetId, keep})`** kaynağın 9 tablodaki kaydını hedefe taşır
> (Reservation, ReservationGuest [çakışma temizlenerek], Conversation,
> GuestRequest, Folio, LostItem, Invoice, WaitlistEntry, Notification + tercih/not),
> etiketleri birleştirir (düz `toLowerCase` — "VIP" Türkçe I→ı bozulmasın),
> `keep` alanlarını hedefe yazar, kaynağı soft-delete eder. **Modül 69 (göç) de
> bu fonksiyonu kullanacak** — dışa açık.
>
> **Olaylar** `guest.card.updated/merged`, `guest.preference.updated`,
> `guest.note.added`. **İzinler** `guests.view/manage/merge` (müdür + resepsiyon).
> **API** `/guests` (liste, `search` [rezervasyon önizlemesi], kart, `:id/stays`,
> `:id/spend`, tercih/not CRUD, `merge`).

> **Modül 7'den not (17 Eylül 2026 — Ahmet):** gelen WhatsApp mesajı misafir kartını
> telefondan buluyor (`Guest_phone_match_idx` ifade dizini + `phoneMatchScore`;
> ülke kodsuz numara `Hotel.phoneCountryCode` ile okunur). Aynı numaraya birden
> çok kart varsa en son güncellenen alınıyor. `mergeGuests` birleştirirken
> `Conversation.guestId` ve `GuestRequest.guestId`'yi de taşımalı. Misafir kartı
> ekranında telefon girişine "ülke kodu yoksa otelin kodu varsayılır" ipucu konmalı.

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** 80 (misafir tanıma) `GuestPreference`'ı kullanacak: tercihleri serbest metin
> değil **kategori + değer** olarak tut, yanına kaynak (PERSONEL / MİSAFİR / AI), güven ve son teyit tarihi koy;
> alerjiler 43'ün alerjen kodlarıyla aynı olsun. 69 (göç sihirbazı) mükerrer misafirleri aynı `mergeGuests`
> kuralıyla birleştirecek — kuralı servis fonksiyonu olarak dışa aç.

---

## 3. RAPORLAMA

> **📌 Ali'ye not (modül 59 incelemesi, 25 Kasım 2026 — Ahmet):** misafir kartında üç düzeltme: (1) "Kartı düzenle" kimlik türü / no
> gösteriyordu ama `guestCardUpdateSchema`'da yoktu — zod alanları atıyor, kaydedildi deniyor, değişmiyordu; şema girişteki kimlik
> kurallarıyla (TC no sağlaması, uyruk listesi, eksiksiz belge) yeniden yazıldı, form `IdentityFields` + satır içi hata + "Kimlik tara"
> kullanıyor. (2) Boş bırakılan telefon / e-posta silinemiyordu ('' → değişiklik yok); artık silinir, e-posta biçimi denetlenir; denetim
> izinde belge numarası maskeli (açık yazılıyordu). (3) **Birleştirme** `lead`, `spaAppointment`, `surveyInvitation`,
> `surveyResponse` tablolarını taşımıyordu (silinen kartta kalıyorlardı); liste `rules.js`'e alındı ve birim testi Prisma şemasından
> `guestId` taşıyan her tabloyu denetliyor — yeni tablo eklenince test düşer.

### 23. Gelir raporları — arkadaşın
**Gün sonu:** Doluluk, ADR, RevPAR raporları tarih aralığına göre tablo + grafik olarak çıkıyor; geçen yılla karşılaştırma var.
- [x] Backend: MCP server paketi (read-only DB bağlantısı; tool'lar: `get_occupancy`, `get_revenue`, `run_report_query` parametrik/güvenli)
- [x] Backend: rapor SQL'leri (günlük/haftalık/aylık doluluk, ADR, RevPAR, kaynak bazlı, oda tipi bazlı)
- [x] Ekran: Rapor sayfası (tarih aralığı, gruplama seçici)
- [x] Ekran: Doluluk raporu (tablo + çizgi grafik)
- [x] Ekran: ADR / RevPAR raporu
- [x] Ekran: Kaynak ve oda tipi kırılımı (pasta / çubuk)
- [x] Ekran: Geçen yıl karşılaştırma sütunu

> **📌 Modül 23 tamamlandı (4 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı, 4 Ekim 2026):** geçmiş günlerin oda geliri **folyoya işlenen** gerçekleşen gelirden (fiyat
> düzeltmeleri, oda indirimleri, iptaller dahil; iptal işlendiği güne düşer), bugün ve sonrası **rezervasyonun gece
> fiyatından eldeki**; geçen yıl **haftanın aynı günü** (364 gün önce).
>
> **Tanımlar** (`contracts/reports.js`; oda planı ve günlük durumla ortak — `countsSoldNight` / `soldNightSql`):
> satılan gece = bugün ve sonrası opsiyonlu + kesin + içerideki konaklamanın geceleri (eldeki), geçmişte yalnızca
> gerçekleşen (içeride ya da çıkmış) konaklamanın geceleri — gelmeyen misafirin gecesi "gelmedi" işaretlenmemiş olsa da
> dolu sayılmaz; satılabilir = o gece kayıtlı oda − arızalı oda (silinen oda silindiği güne kadar); ADR = oda geliri /
> satılan gece; RevPAR = oda geliri / satılabilir; gelir vergiler hariç (eldekinden dahil oda vergisi ayrılır). Erken
> giriş / geç çıkış ücreti ve iptal / gelmeme geliri ayrı sütun, ADR'ye girmez; F&B, minibar, çamaşır oda geliri değil.
> Oranlar dönem toplamlarından (oranların ortalaması alınmaz). Başka para birimindeki rezervasyon karışmaz, sayısı bildirilir.
>
> **Veri:** migration `20261006090000_revenue_reports` (`FolioItem (hotelId, serviceDate)` index'i) ve
> `20261006100000_revenue_day_stats` (`RevenueDayStat` gün × oda tipi × kaynak × para birimi özeti, `RevenueStatDay`
> işareti). Geçmiş günler özetten okunur; son 14 gün, eldeki rezervasyon ve özeti çıkmamış gün canlı (rapor her zaman
> doğru, özet yalnızca hızlandırır). Saatlik iş: son 31 kapanmış günü yeniden hesaplar, eski günleri 62'lik parçalarla
> doldurur, doldurulacak yoksa en eski parçayı yeniden hesaplar (kendini onarma).
>
> **Ölçüm** (`scripts/perf-revenue.mjs`, 1500 oda, 4 yıl / 550 bin rezervasyon, 1,1 M gece, 405 bin folyo kalemi):
> bir yıllık rapor soğuk **3,9 sn → 0,43 sn**, ±30 gün **0,66 → 0,23 sn**; rakamlar özetle ve canlıyla birebir aynı.
> Özet turu otel başına ≤ 2 sn. Canlı sorgu otelin bütün geçmişini taradığı için (rezervasyon + folyo kalemi) özet şarttı.
>
> **MCP** (`shared/mcp-server`, `@modelcontextprotocol/sdk`): genel salt okunur sunucu (yalnızca `readOnly` araç,
> girdinin tam şemayla doğrulanması, iç hatanın modele sızmaması) + otelin araçları (`modules/reports/mcp.js`):
> `get_occupancy`, `get_revenue`, `run_report_query` (yalnızca adı verilen 4 hazır rapor; serbest SQL yok). Sunucu tek
> otele bağlı (otel parametresi yok). Bütün sorgular `SET TRANSACTION READ ONLY` + süre sınırıyla; `REPORTING_DATABASE_URL`
> ile yalnızca okuma yetkili kullanıcı verilebilir (`.env.example`'da komutlar). Aynı süreçteki ajan `connectInProcess`,
> süreç dışı istemci `npm run mcp:reporting -w @hotelos/hotel-backend` (stdio).
>
> **API:** `GET /reports/revenue?from&to&groupBy` (en fazla 366 gün, en ileri iş günü + 730 gün; tek cevapta kovalar,
> toplam, oda tipi ve kaynak kırılımı, geçen yıl). İzin `reports.view` (müdür, muhasebe).
>
> **Ekran** (`/raporlar/gelir`): hazır aralıklar (bu ay, geçen ay, son 30 gün, önümüzdeki 30 gün, yılbaşından bugüne,
> son 12 ay) + özel aralık, gün / hafta / ay; dört gösterge (doluluk, ADR, RevPAR, oda geliri — geçen yıl ve değişim);
> çizgi grafik (bu dönem vurgulu, geçen yıl gri bağlam, eldeki dönem gölgeli, imleç ipucu, uç değerler; tek eksen, tek
> ölçü); tablo görünümü (toplam satırıyla); oda tipi ve kaynak kırılımı (tek renk pay çubuğu, gece, ADR, geçen yıl);
> "rakamlar nasıl hesaplanıyor" açıklaması. Telefonda taşma yok, eksen yazıları genişliğe göre seyrelir.
>
> **Test:** kurallar 10 + MCP sunucusu 3 birim; entegrasyon 7 (sınıflama, eldeki gelir, arıza, geçen yıl, kırılım, para
> birimi, otel sınırı, salt okunur işlem, MCP, özet = canlı, onarma).
>
> **Gözden geçirme (5 Ekim 2026):** (1) gelmeyen ama "gelmedi" işaretlenmemiş rezervasyonun geçmiş geceleri dolu
> sayılıyordu (otomatik gelmedi modül 18'de; o güne kadar geçmiş doluluk şişer, ADR düşerdi) — tanım oda planı, günlük
> durum (dün + haftalık seri) ve raporda ortak düzeltildi; (2) sonradan silinen oda geçmiş günlerde satılabilirden
> düşüyordu (geçmiş doluluk %100'ü aşabilirdi); (3) süre sınırını aşan rapor "beklenmeyen hata" yerine 503 + "daha kısa
> aralık" (MCP'de de görünür).
>
> **Devir:** modül 24 (doğal dil raporlama) MCP araçlarını `connectInProcess(createReportingMcpServer({ hotelId }))` ile
> kullanır; modül 25 (forecast) eldeki geceyi aynı sorgudan alabilir; modül 18 (gece kapanışı) iş günü dönünce özeti
> tetikleyebilir (`refreshHotelStats`).

### 24. Doğal dil raporlama — Ali Kemal
**Gün sonu:** Müdür "geçen ayın haftalık doluluğunu göster" yazıyor, tablo ve grafik geliyor; rapor kaydedilebiliyor.
- [x] report-agent paketi (LangGraph; MCP tool'larını çağırır; sonuç: tablo verisi + grafik tipi önerisi + kısa yorum)
- [x] Backend: SavedReport tablosu + API
- [x] Ekran: Rapor sohbeti (soru kutusu, cevap: tablo + grafik + yorum)
- [x] Ekran: "Kaydet" → kayıtlı raporlar listesi, tekrar çalıştır
- [x] Token bütçesi + LlmUsage kaydı; agent kapalıysa "rapor talebi" manuel görevi

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** 86 (işlem yapan asistan) aynı rapor araçlarını kullanacak; araç tanımlarını
> ajandan ayrı tut (MCP sunucusunda), ajan yalnız çağırsın.

> **📌 Modül 24 tamamlandı (16 Kasım 2026 — Ali Kemal).**
>
> **Kararlar (kullanıcı):** kayıtlı rapor **göreli dönemle, AI'sız** yeniden çalışır ("geçen ay" her ay kayar, token
> harcamaz); kayıtlı raporlar **kişisel + paylaşılabilir**; kapsam **mevcut rapor araçları** (doluluk, oda geliri / ADR /
> RevPAR, oda tipi ve kaynak kırılımı, 30 günlük tahmin, bütçe sapması).
>
> **Mimari — rakamı model üretmez:** ajan soruyu bir **rapor tanımına** çevirir (`contracts/report-chat.js`
> `reportSpecSchema`: rapor + göreli dönem ya da sabit tarih + gruplama), raporu `run_report` ile görür, `present_report`
> ile tanım + grafik (çizgi / sütun / tablo, en fazla 3 seri) + kısa yorum sunar. Tabloyu **sistem** çalıştırır:
> `resolveReportSpec` (o günün tarihine göre) → `reports/mcp.js` `callReportingTool` (MCP sunucusu süreç içi istemciyle —
> 86'nın notuna uygun: araç tanımları MCP'de, ajan yalnız çağırır) → `report-chat/datasets.js` (sütun türlü tablo).
> Geçersiz tanım / seri modele araç hatası olarak döner, model düzeltir; geçersiz seri ayıklanır, raporun varsayılan
> grafiği devreye girer. Model araç şemaları OpenAI katı kipine uygun (her alan zorunlu, boş = null).
>
> **Ajan** (`shared/agents/report-agent`, ürün bilmez; talimat / araçlar / kabul otel servisinden): soru başına en fazla
> 6 model çağrısı; her çağrı `callModel` ile (otelin AI açık mı, günlük bütçe, `LlmUsage` kaydı). Kapsam dışı soru
> (restoran, personel…) metinle cevaplanır (kaydedilemez). Devam sorusu ("bunu aylık göster") önceki raporun tanımını
> bağlam alır. **Ajan yoksa / AI kapalıysa / model seçilmemişse / bütçe bittiyse / ajan kapalıysa** soru "cevaplanamadı"
> olur ve **"Rapor talebi" manuel görevi** açılır (`reports.view` yetkilisine; başlık sorudan). Model otelin ana modeli
> (aktör panelinde görünür).
>
> **Veri** (migration `20261116150000_report_chat`): `ReportQuestion` (soran, soru, devam bağı, durum izi CHECK'li,
> tanım / grafik / cevap anındaki tablo / dönem adı, model çağrısı sayısı) ve `SavedReport` (sahip, başlık, soru, tanım,
> grafik, paylaşım, son çalıştırma). Bekleyen soru 3 dakikada "zamanında cevaplanmadı" sayılır; kişi başı en fazla 3
> bekleyen soru, 100 kayıtlı rapor.
>
> **API** `/report-chat`: sorular (sor / geçmiş / tek soru — soru kişiseldir), kayıtlı raporlar (liste kendi / paylaşılan,
> kaydet, başlık / paylaşım, sil — yalnız sahibi; çalıştır — sahibi ya da paylaşılmışsa herkes). Yeni izin `reports.ask`
> (MANAGER + ACCOUNTING; soru AI bütçesi harcar); kayıtlıyı görmek / çalıştırmak `reports.view`. Olaylar
> `report.question.asked` (ajan dinler) / `report.question.completed` / `report.saved.changed`, kanal `report-chat.changed`.
>
> **Ekranlar:** menüde "Raporlar" grubu (Gelir raporları, **Rapor asistanı** `/raporlar/asistan`, **Kayıtlı raporlar**
> `/raporlar/kayitli`). Sohbet: örnek sorular, cevap kartı (başlık, rapor · dönem, yorum, özet, SVG grafik, tablo, notlar),
> Kaydet (otelle paylaş), Excel'e aktar, "Bunu değiştir" (devam sorusu); AI kapalıyken uyarı + "Rapor talebi gönder".
> Kayıtlı raporlar: benim / paylaşılan, çalıştır (aynı sonuç bloğu), yeniden adlandır, paylaş, sil.
>
> **Test:** sözleşme 5 (dönem hesabı, tanım → araç, şemalar), tablo 5, ajan 6 (araç → cevap, ret → düzeltme, metin,
> döngü sınırı, AI yok / model yok → devir, kapalı → rapor talebi görevi), entegrasyon 4 (ajan yokken görev; sahte modelle
> soru → MCP → haftalık tablo + LlmUsage; kaydet / paylaş / AI'sız çalıştır / sahiplik; devam + metin cevap; bekleyen
> sınırı + izinler), ön yüz 6. Tarayıcıda: AI kapalı yolu (rapor talebi) ve servis üzerinden yazılan cevaplar gerçek
> demo verisiyle (grafik, tablo, kaydet, paylaş, çalıştır). **Not:** local'de `OPENAI_API_KEY` yok — gerçek modelle
> deneme canlıda yapılmalı (prompt'un model davranışı gerçek modelle ölçülmedi).
>
> **Devir:** yeni araçlar (restoran / POS satışı, acente üretimi — 26'nın rapor tasarımcısıyla birlikte düşünülebilir),
> kayıtlı raporun zamanlanmış e-postası (email-gateway stub).

### 25. Günlük durum — forecast — arkadaşın
**Gün sonu:** Dashboard'da önümüzdeki 30 günün doluluk ve gelir tahmini görünüyor; riskli günler işaretli.
- [x] Backend: MCP `get_forecast` (mevcut rezervasyonlar + geçen yıl aynı dönem trendi)
- [x] Backend: kritik gün tespiti (doluluk < %30 veya > %95)
- [x] Ekran: 30 günlük doluluk grafiği (gerçek + tahmin ayrımı)
- [x] Ekran: Gelir tahmini kartı
- [x] Ekran: Kritik günler listesi

> **📌 Modül 25 tamamlandı (5 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı, 5 Ekim 2026):** tahmin **pickup yöntemiyle** — eldeki + karşılaştırma günlerinin **aynı gün
> kala** gerçekleşen net satışı (yeni satış − iptal − gelmeyen − erken çıkış); karşılaştırma önce geçen yılın aynı
> dönemi (haftanın aynı günü 364 gün önce ± 1 hafta), yoksa son 8 haftanın aynı günleri, o da yoksa tahmin = eldeki.
> Kritik gün eşikleri **otel ayarı** (varsayılan %30 / %95; müdür tahmin kartından değiştirir, izin `forecast.manage`).
>
> **Tanımlar** (`contracts/forecast.js`): "o gün kala eldeki" = o anda açılmış, iptal / gelmedi işaretlenmemiş
> rezervasyonun gecesi (rezervasyonun açılış anı esas; düzenlemede gece satırları yeniden yazıldığı için gecenin değil).
> Pickup satılabilir odaya oranlanır (otelin oda sayısı değişse de taşınır), en az 2 örnek gerekir; artı pickup
> satılabilir odayı aşmaz, eksi pickup sıfırın altına indirmez. Sistemde kaydın olmadığı "o gün kala" anı karşılaştırılmaz
> (yoksa eldeki sıfır, pickup gerçekleşenin tamamı sanılırdı). Gelir tahmini = eldeki gece fiyatları (dahil vergi ayrılmış)
> + beklenen gece × o günün eldeki ADR'si (o gün satış yoksa pencerenin, o da yoksa geçen yılın ADR'si). Eldeki, geçen
> yıl ve satılabilir oda gelir raporunun hesabından (aynı tanımlar; başka para birimi pickup'a da karışmaz). Kritik:
> fazla satış (eldeki > satılabilir), tahmin > yüksek eşik, tahmin < düşük eşik — düşük doluluk tahmin ister
> (karşılaştırma verisi yokken uzak günün az eldekisi "riskli" sayılmaz; yüksek ve fazla satış eldekiyle de
> işaretlenir). Eşik değişikliği açık günlük durum ekranlarına canlı yansır. Günlük durumun "bu gece" doluluk kartı
> da artık sabit %40 değil otelin düşük eşiğiyle uyarır (tek eşik).
>
> **Veri:** migration `20261007090000_forecast_thresholds` (`Hotel.forecastLowOccupancyPct / forecastHighOccupancyPct`
> + CHECK 0–100, aradaki fark ≥ 5). Yeni tablo yok: tahmin `ReservationNight (hotelId, date)` ve
> `Reservation (hotelId, createdAt, id)` index'lerinden okunur.
>
> **API:** `GET /forecast?days=1..30` (`dashboard.view`; eşikler ve sürümleri cevapta), `PUT /forecast/settings`
> (`forecast.manage` — müdür; sürüm kontrollü `expectedUpdatedAt`, denetim kaydı, `forecast.settings.changed`).
> Cevap otel × iş günü × canlı sürüm anahtarıyla bir dakika önbellekte (rezervasyon / ayar değişince yeni anahtar).
> MCP: raporlama sunucusuna `get_forecast` (modül 24 ajanı da kullanır).
>
> **Ölçüm** (`scripts/perf-forecast.mjs`, 1500 oda, 4 yıl): 30 günlük tahmin soğuk **0,97 sn → 0,42–0,46 sn**
> (geçen yılın örneği yeten günlerde son haftalar okunmuyor; eldeki ile karşılaştırma okuması paralel). Önbellekli
> cevap anında.
>
> **Ekran** (günlük durum, "Önümüzdeki 30 gün"): eldeki rezervasyon dolu çubuk, tahmin kesikli çizgi (içi boş nokta),
> eşikler kesikli yatay çizgi, kritik günler eksenin üstünde şekil + renk (▼ düşük, ▲ yüksek, ! fazla satış); imleç /
> klavye ipucu (eldeki, tahmin, beklenen ±, gelir, geçen yıl, kaynak); tablo görünümü; tahminin kaynağı notu ("30 gün
> geçen yılın aynı döneminden" / veri yoksa açıklama). Gelir tahmini kartı (tahmini oda geliri = eldeki + beklenen,
> geçen yıl aynı dönem ve değişim, tahmini doluluk ve ADR). Kritik günler listesi (tür, eldeki → tahmin, ne yapılabilir,
> oda planında aç). Eşik penceresi (yalnız `forecast.manage`). Telefonda taşma / yazı çakışması yok.
>
> **Gözden geçirmede ayrıca:** modül 19 (ekspres çamaşır farkı) ve modül 21 (kayıp eşya saklama süreleri) ayar
> uçlarına da sürüm kontrolü eklendi — iki kişi aynı anda kaydederse ikincisi ilkini sessizce ezmiyordu. Üç grafik
> (haftalık doluluk, gelir raporu, tahmin) ortak `useElementWidth` kancasını kullanır.
>
> **Test:** kurallar 13 + sözleşme 2 birim; entegrasyon 5 (geçen yıl pickup'ı — sonradan açılan / sonradan iptal edilen,
> başka para birimi, otel sınırı; son haftalar ve kaydı olmayan an; veri yokken tahmin = eldeki, kritik günler, fazla
> satış; eşik izni, doğrulama, denetim, eski sürümle kayıt 409, önbelleğin olayla tazelenmesi; MCP).
>
> **Bilinen sınır:** sonradan uzatılan konaklamanın eklenen gecesi rezervasyonun açılış anından beri eldeymiş sayılır
> (pickup bir miktar az görünür). Yeni `forecast.manage` izni rol matrisini kaydetmiş otelde de rolün varsayılanını kendiliğinden alır (matris kaydedilirken o günkü katalog `Hotel.permissionCatalog`a yazılır; sonradan eklenen izin varsayılandır).
>
> **Devir:** modül 18 (gece kapanışı) otomatik "gelmedi" işaretleyince geçmiş geceler ve pickup örnekleri kendiliğinden
> düzelir; modül 24 `get_forecast`'ı MCP'den çağırır.

### 26. Rapor tasarımcısı + Excel — Ali Kemal
**Gün sonu:** Kullanıcı kendi raporunu kolon seçerek kuruyor, Excel indiriyor; Excel'den toplu misafir / fiyat yükleyebiliyor.
- [x] Backend: ReportDefinition tablosu; kaynak tanımları (rezervasyon, folyo, misafir, ödeme) ve izin verilen kolonlar
- [x] Backend: dinamik sorgu üretici (kolon, filtre, grupla, sırala; SQL injection'a kapalı)
- [x] Backend: Excel export (xlsx), Excel import (misafir listesi, fiyat planı) + doğrulama raporu — xlsx diğer modüller gibi
  tarayıcıda üretilir (sunucunun çalıştırdığı tablodan); içe aktarmada dosya tarayıcıda okunur, doğrulama ve yazma sunucuda
- [x] Ekran: Tasarımcı (kaynak seç → kolon sürükle → filtre ekle → önizle → kaydet)
- [x] Ekran: Kayıtlı raporlar + çalıştır + Excel indir
- [x] Ekran: Excel yükleme sihirbazı (dosya seç → kolon eşleştir → hataları göster → içe aktar)

> **📌 Modül 26 tamamlandı (16 Kasım 2026 — Ali Kemal).**
>
> **Kararlar (kullanıcı):** kaynaklar **rezervasyon, folyo kalemi, misafir, ödeme**; tasarım raporları **"Kayıtlı raporlar"da
> rapor asistanının raporlarıyla birlikte** (kişisel + otelle paylaşılabilir); Excel'den misafirde **mevcut kişi atlanır ve
> raporlanır** (mevcut karta dokunulmaz); fiyat planında **çakışan satır reddedilir** (mevcut fiyat habersiz değişmez).
>
> **Sorgu üretici — SQL enjeksiyonuna kapalı:** sütun kataloğu sözleşmede (`contracts/report-designer.js`: anahtar, ad, tür,
> seçenekler), SQL ifadeleri yalnız sunucuda (`report-designer/catalog.js`; modül yüklenirken katalogdaki her sütunun ifadesi
> olduğu denetlenir). Kullanıcıdan gelen yalnız katalogla doğrulanmış anahtar ve **parametre** değer; LIKE jokerleri
> kaçışlanır; takma adlar sıralı (`c0…`, `a0…`), gruplama sıra no. Rapor ekranlarıyla aynı **salt okunur işlem + süre
> sınırı**. İşleçler türe göre (metin: içerir / eşittir / boş / dolu; seçenek: şunlardan biri / dışında; tarih: **göreli dönem**
> (M24'ün dönemleri — kayıtlı rapor çalıştığı güne göre kayar) / arasında / önce / sonra; sayı / tutar: eşittir / en az / en
> çok / arasında). Gruplu modda boyut + adet / toplam / ortalama / en az / en çok. Kayıt anları otelin saat diliminde güne
> çevrilir (dilim parametre). Kaynağın kendi yetkisi her çalıştırmada denetlenir (misafir kaynağı `guests.view`); paylaşılan
> rapor yetkisize "yetkiniz yok" olarak görünür. Belge numarası tasarımcıda yok (kişisel veri).
>
> **Excel yükleme** (`/imports/:kind`): sihirbaz sütunları başlık adlarından (eş anlamlılarla) önerir; satırlar sözleşmenin
> sıkı şemasıyla (GG.AA.YYYY / ISO tarih, "2.500,00" tutar, pansiyon kodu ya da adı, belge türü adı, TC kimlik sağlaması)
> denetlenir; **ya hep ya hiç**; yükleme kimliği `DataImport` kaydının kimliği — aynı yükleme ikinci kez yazılmaz. Misafir
> eşleşmesi rezervasyondaki misafir aramasıyla aynı kural (e-posta küçük harf, telefon son 7 hane + `phoneMatchScore`, belge
> no); dosyada tekrar eden kişi bir kez. Fiyat planı oda tipini kodla ya da adla bulur; M28'in çakışma kuralı (kapalı planlar
> dahil) sistemde ve dosyada; yazılan planlar ayar olaylarıyla fiyat önbelleğini tazeler + tek `rate.changed`. Yetki: misafir
> `guests.manage`, fiyat planı `settings.manage`. Yükleme geçmişi listelenir.
>
> **Veri** (migration `20261116180000_report_designer`): `ReportDefinition` (sahip, başlık, kaynak, tasarım, paylaşım, son
> çalıştırma) ve `DataImport` (kimlik = yükleme kimliği, tür, dosya adı, sayılar, satır sonuçları). Olaylar
> `report.definition.changed` (kanal `report-chat.changed`) ve `data.import.completed`.
>
> **Ekranlar:** Raporlar kabuğu dört sekme (asistan, tasarımcı, kayıtlı, gelir). **Rapor tasarımcısı** `/raporlar/tasarim`
> (kaynak → sütunlar (ok / sürükle-bırak sırası) → gruplama → filtreler → sıralama + satır sınırı → önizle (100 satır) / Excel
> (5000'e kadar) / kaydet; sahibi değilse "farklı kaydet"). **Kayıtlı raporlar**: asistan + tasarım birlikte (tür rozeti),
> tasarımda düzenle. **Excel'den yükle** `/ice-aktar` (Yönetim): tür → şablon → dosya → eşleştirme (örnek değerlerle) →
> denetim (hazır / zaten var / hatalı süzgeçli) → içe aktar → geçmiş.
>
> **Test:** sözleşme 7 (tasarım şeması, başlık önerisi, hücre biçimleri, satır şemaları, "I" harfi tuzağı), sorgu 5
> (enjeksiyon, LIKE kaçışı, gruplu SQL, saat dilimi, çıktı), ön yüz 8; entegrasyon 7 (kataloğun **her sütunu** gerçek
> veritabanında gruplu / gruplamasız; filtre + gruplama + toplam doğruluğu; kaynak yetkisi; kaydet / paylaş / sahiplik;
> misafir atla / tekrar / hata / tekrar gönderim; fiyat çakışması + önbellek; yetkiler). Tarayıcıda gerçek demo verisiyle:
> tasarım (kaynağa göre adet + tutar), kaydet, kayıtlı raporlarda çalıştır, misafir Excel'i (hazır / mevcut / hatalı → içe aktar).
> Bulunup düzeltilen: rezervasyonun 21 sütunu 20 sınırını aşıyordu; pansiyon / belge türü kodunda Türkçe küçük harf "I" →
> "ı" eşleşmeyi bozuyordu; "Cep Telefonu" gibi yazımlar eş anlamlılara eklendi; misafir eşleşmesi sistemin telefon kuralına
> bağlandı.
>
> **Devir:** yeni kaynaklar (adisyon, demirbaş — katalog genişletilir), kayıtlı raporun zamanlanmış e-postası.

> **📌 Ali'ye not (25 Kasım 2026 — Ahmet):** rapor tasarımcısı ve rapor asistanının "Paylaşılanlar" listeleri sınırsızdı (bütün
> kullanıcıların paylaşımları); `MAX_REPORT_LIST` (200, en yeni önce) eklendi. Tasarımda kişi başı sınır yoktu; `MAX_DESIGNS_PER_USER` (100,
> asistandaki kayıtlı rapor sınırıyla aynı) eklendi.

### 27. Bütçe yönetimi — arkadaşın
**Gün sonu:** Yıllık bütçe ay ay giriliyor; gerçekleşenle sapma raporu çıkıyor; AI sapmayı yorumluyor.
- [x] Backend: Budget, BudgetLine tabloları + API (yıl, ay, kalem, plan tutarı)
- [x] Backend: gerçekleşen tutarları folyo / ödeme / satın alma verisinden hesaplama
- [x] Ekran: Bütçe giriş tablosu (satır kalem, sütun ay; Excel'den yükleme)
- [x] Ekran: Sapma raporu (plan, gerçek, fark, fark %; renkli)
- [x] report-agent'a `explain_variance` tool'u → yorum paragrafı

> **📌 Modül 27 tamamlandı (5 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı, 5 Ekim 2026):** kapsam gelir + doluluk / ADR hedefleri + gider (gelirin ve hedeflerin
> gerçekleşeni sistemden; giderin gerçekleşeni şimdilik elle — modül 45 satın alma / 47 ön muhasebe gelince otomatik);
> AI yorumu şimdi, mevcut AI altyapısıyla; Excel otele göre şablon indir → doldur → yükle; bütçe taslak → onaylı (kilit),
> değişiklik revizeyle (önceki onaylı "eski sürüm" olarak saklanır).
>
> **Veri** (migration `20261008090000_budgets`): `Budget` (yıl × sürüm; DRAFT / APPROVED / SUPERSEDED; yıl başına tek
> taslak ve tek onaylı — kısmi tekil index), `BudgetLine` (kalem × ay plan; doluluk 0–100), `BudgetExpenseItem`
> (otelin gider kalemleri; etkin ad tekil, kaldırılan arşivlenir — açık taslaklardan düşer, onaylılarda kalır),
> `BudgetExpenseActual` (gider gerçekleşeni, hücre sürümlü), `BudgetCommentary` (AI yorumu; dönem başına tek bekleyen).
> CHECK'ler: ay, tutar, onay izi, yorum izi. İlk bütçede USALI'ye göre önerilen 7 gider kalemi eklenir.
>
> **Gerçekleşen** (yalnızca kapanmış günler): oda geliri, ek ücret, iptal geliri, satılan / satılabilir oda **gelir
> raporunun hesabından** (rapor ile bütçe aynı ayın oda gelirini hiçbir zaman farklı göstermez); restoran / minibar /
> çamaşır / diğer gelir folyo kaleminin türünden (indirim kendi vergi kategorisinin gelirinden düşer, vergi kalemi gelir
> değil); tahsilat kasa tanımıyla (işlenmiş ödeme − iade ± iptal kaydı; onay bekleyen sayılmaz); gider elle.
>
> **Sapma:** ay ya da yılbaşından seçilen aya; içinde bulunulan ayın planı kapanmış gün oranında (ekranda işaretli);
> doluluk hedefi satılabilir odayla, ADR hedefi planlanan geceyle ağırlıklı; gelirde fazlası / giderde azı olumlu (renk +
> işaret); gelir, gider ve brüt faaliyet kârı toplamı; planı olup gerçekleşeni girilmemiş gider "eksik"; oda geliri
> sapması doluluk etkisi ve fiyat etkisine ayrılır (girilen plan hedeflerle tutmuyorsa fark ayrıca). Plan yılın onaylı
> bütçesinden, yoksa taslaktan (işaretli).
>
> **AI:** `explain_variance` (raporlama MCP sunucusu; modül 24 ajanı da kullanır) + `budget-agent` (olay güdümlü:
> `budget.commentary.requested` → yorum → `budget.commentary.completed`). Model otelin ana modeli (concierge ile aynı
> ayar), günlük AI bütçesi ve kullanım kaydı ortak. Ajan kapalı / anahtar yok / bütçe doldu → istek "yazılamadı" ile
> kapanır (askıda kalmaz; 5 dk zaman aşımı son güvence); rapor yorumsuz da eksiksiz. Modele kişisel veri gitmez.
>
> **API** (`/budgets`): yıl görünümü, aç, revize, satırları kaydet (sürümlü), onayla; gider kalemleri (ekle / ad / kaldır);
> gerçekleşen gider (hücre sürümlü, gelecek ay girilmez); sapma; yorum iste / oku. İzinler `budget.view` (müdür,
> muhasebe), `budget.manage` (müdür, muhasebe), `budget.approve` (müdür). Canlı kanal `budget.changed`.
>
> **Ekran** (`/butce/plan`, `/butce/gerceklesen`, `/butce/sapma`; yıl adres çubuğunda): ızgara (gelir / hedef / nakit /
> gider grupları, gelir ve gider ara toplamı, brüt faaliyet kârı, Türkçe sayı biçimi, hücre hatası ay adıyla); Excel
> şablonu indir / yükle (kod sütunuyla eşleşir; yüklenen değer kaydedilmemiş değişiklik olarak gelir, 1 MB sınırı);
> onay ve revize pencereleri; canlı tazeleme kaydedilmemiş girişi silmez (başkası kaydettiyse uyarı); gider gerçekleşeni
> ızgarası; sapma tablosu + oda geliri ayrıştırma kartı + AI yorum kartı. Telefonda sayfa taşmaz, tablolar kendi içinde kayar.
>
> **Ölçüm** (`scripts/perf-budget.mjs`, 1500 oda, 4 yıl): yılbaşından bu yana sapma soğuk ~0,46 sn (yılın sistem
> gerçekleşeni bir kez okunur, önbellekten ay / kapsam değişimi anında).
>
> **Test:** kurallar 11 + sözleşme 6 + ajan 7 birim; entegrasyon 9 (ilk bütçe, satır / sürüm / kilit / boş onay, revize,
> gider kalemi, gerçekleşen gider, sapma — sınıflama, tahsilat, hedefler, ayrıştırma, eksik gider, otel sınırı, raporla
> aynı oda geliri —, ay içi orantı, AI yorumu sahte modelle uçtan uca + tek bekleyen + boş dönem, MCP ve izinler).
>
> **Devir:** modül 45 / 47 gelince `BudgetExpenseActual` yerine gider gerçekleşeni oradan hesaplanır (kalem eşlemesi
> gerekir); modül 24 `explain_variance`'ı MCP'den çağırır.

---

## 4. SATIŞ & DAĞITIM

### 28. Paket / pansiyon tipleri — Ali Kemal
**Gün sonu:** RO/BB/HB/FB/AI pansiyon tipleri ve tarih bazlı fiyat planları tanımlı; rezervasyon fiyatı bunlardan hesaplanıyor.
- [x] Backend: RatePlan genişletme (oda tipi × pansiyon × tarih aralığı × fiyat, min. gece, kişi başı ek), Package tablosu
- [x] Backend: fiyat hesaplama servisini RatePlan'a bağla (sezon çarpanı yerine plan fiyatı)
- [x] Ekran: Pansiyon tipi tanımları (pansiyon tipleri sabit enum — `BOARD_TYPES`; plan ve paket ekranlarında seçilir)
- [x] Ekran: Fiyat planı tablosu (oda tipi × pansiyon × dönem; fiyat + kişi başı ek)
- [x] Ekran: Paket tanımı (oda + ek hizmet bileşenleri, gecelik fiyat)
- [x] Rezervasyon formuna pansiyon ve paket seçimi

> **📌 Modül 28 tamamlandı (14 Kasım 2026 — Ali Kemal).** `flex-ali` dalı.
>
> **Kararlar:** Pansiyon tipleri **sabit enum** (`BOARD_TYPES`: RO/BB/HB/FB/AI/UAI — Türk otelciliği + kanal/acente ile ortak);
> kullanıcı tanımlı değil. **Fiyat planı** = oda tipi × pansiyon × tarih aralığında sabit gecelik fiyat; bir geceye düşerse
> **sezon çarpanının yerine geçer** (çarpan uygulanmaz), yoksa eski sezon davranışı birebir korunur (geriye uyumlu).
> Fiyat `baseOccupancy` kişi içindir; fazla yetişkin `extraAdultRate`, çocuk `childRate` ile eklenir (kişi başı ek).
> **Paket** = oda + ek hizmet (SPA, transfer...) demeti, **sabit gecelik fiyat**; seçilince pansiyon paketten gelir ve
> gece fiyatı paketin gecelik fiyatıdır (sezon/plan/kişi farkı uygulanmaz). Bileşenler (`components`) bilgi amaçlı (ayrı
> folyo satırı değil — folyoya yansıması ileride). Fiyat **önceliği**: elle > acente kontratı > **paket** > **fiyat planı** >
> sezon × taban. Paket acente/elle fiyat/kuponla **birleşmez** (net demet fiyatı; sözleşme ve servis reddeder).
>
> **Veri** (migration `20261114090000_rate_plans_packages`): mevcut `RatePlan` genişletildi (`baseOccupancy`,
> `extraAdultRate`, `childRate` + lookup index); **aynı oda tipi + pansiyonda yayındaki planların dönemleri çakışmaz**
> (`RatePlan_no_overlap` EXCLUDE, silinmiş plan hariç). Yeni `Package` (kod otel içinde tekil — kısmi unique, silinince
> yeniden kullanılır; `nightlyPrice`, `components` JSON, soft-delete). `Reservation.packageId` (FK restrict; `boardType`
> paketliyse paketten). CHECK'ler: pozitif fiyat, geçerli dönem, kişi farkı ≥ 0.
>
> **Fiyat kuralları** (`reservations/rules.js`): `priceStay` artık opsiyonel `ratePlans` + `roomTypeId` + `boardType` +
> `occupancy` alır (gece gece: plan varsa plan fiyatı + kişi başı ek, çarpan `null`, `seasonName` = plan adı; yoksa sezon).
> `findRatePlanForNight`, `ratePlanNightAmount`, `pricePackageStay` eklendi. Servis (`reservations/service.js`):
> `loadContext` planları (`getActiveRatePlans`, cache'li) yükler; `priceRoomLine`/`priceRooms`/`repriceFor`/`quote`
> plan + paket farkında; `applyPackages` (açma) ve `resolvePackageForEdit` (düzenleme) paketi oda satırına uygular.
> Paketli oda promosyon/kupon almaz (`priceRooms`/`rediscount`). Acente yolu (modül 29) **dokunulmadı** — kontrat fiyatı
> ayrı kalır.
>
> **Modül** `backend/src/modules/pricing/` (yeni): `service.js` (plan + paket CRUD + sıcak okumalar), `rules.js`
> (çakışma), `routes.js` (`/pricing/rate-plans`, `/pricing/packages`, `/packages/active` seçici). Olaylar
> `settings.rate_plan.*` / `settings.package.*` (prefix sayesinde ayar cache'i + canlı sürüm otomatik geçersiz kılınır) +
> `rate.changed` (kanal senkronu/modül 33). İzinler: yönetim `settings.view`/`settings.manage` (sezon gibi); paket seçici
> `reservations.manage` ya da `settings.view`. Oda tipi silme koruması zaten fiyat planını sayıyordu.
>
> **Ekran:** `/ayarlar/fiyat-planlari` (plan tablosu), `/ayarlar/paketler` (paket tanımı); rezervasyon formuna paket
> seçici (paket seçilince pansiyon sabit, fiyat notu), rezervasyon detayında paket adı.
>
> **Test:** kurallar 35 birim (`rules.test.js`: plan bulma, kişi başı ek, plan→sezon düşüş, paket sabit fiyat);
> entegrasyon 7 (`pricing/service.integration.test.js`: plan CRUD, çakışma reddi, rezervasyonun plan fiyatı + kişi ek,
> sezon geriye uyumu, paket CRUD, paketli rezervasyon pansiyon/fiyat, pasif paket reddi). Rezervasyon entegrasyonu 29/30
> (kalan tek test — bekleme listesi "zil" zamanlaması — yalnız koşunca geçiyor; M28 ile ilgisiz flake).
>
> **Devir:** Gelen kanal rezervasyonu (`channel-manager/bookings.js` → `createReservation`) plan fiyatını otomatik alır.
> OTA'lara **giden** ARI fiyatı (`channel-manager/ari.js`) hâlâ **sezon-bazlı** (board-başına plan farkı ARI'nin oda-tipi
> düzeyindeki tek fiyat yapısını değiştirmeyi gerektirir — **modül 33 işi**). Paket bileşenlerinin folyoya ayrı kalem
> olarak yansıması ve fiyat planı ekranında "toplu/satır-sütun" düzenleme ileride. Modül 34 (dinamik fiyat) plan fiyatını
> giriş noktası alabilir.

> **📌 Ali'ye not (25 Kasım 2026 — Ahmet):** `Reservation_packageId_idx` migration'da vardı ama şemada `@@index([packageId])` yoktu —
> sonraki `migrate dev` sessizce silerdi; şemaya eklendi (yeni migration gerekmedi).

### 29. Kontrat & acente yönetimi — arkadaşın
**Gün sonu:** Acenteler kayıtlı, kontrat fiyatları girili; acente adına açılan rezervasyon kontrat fiyatını otomatik alıyor.
- [x] Backend: Agency, Contract, ContractRate tabloları + API
- [x] Backend: rezervasyonda acente seçiliyse kontrat fiyatı kullan; stop-sale günlerinde reddet
- [x] Ekran: Acente listesi + kart (firma, yetkili, iletişim, komisyon %, vade)
- [x] Ekran: Kontrat formu (acente, dönem, oda tipi, pansiyon, fiyat, stop-sale tarihleri)
- [x] Ekran: Acente rezervasyonları ve cari özeti (47 ile bağlanır)

> **📌 Modül 29 tamamlandı (5 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı, 5 Ekim 2026):** kontrat fiyatı **oda başı gecelik** (oda tipi × pansiyon × dönem; kişi başı ek,
> tek kişi farkı, çocuk indirimi modül 28'in işi); kontratta fiyatı olmayan gece **reddedilir** (yetkili personel fiyatı
> elle girebilir; stop-sale elle fiyatla da aşılmaz); satıştaki kontratın fiyatı **denetim iziyle değişebilir** ve yalnızca
> sonradan açılan rezervasyonları etkiler; bekleyen ve onaylı rezervasyona sonradan acente atanır / değiştirilir /
> kaldırılır (geceler yeniden fiyatlanır; içerideki misafirde acente değişmez). Kontrat para birimi otelin parasıdır
> (çoklu para: modül 60).
>
> **Veri** (migration `20261009090000_agencies_contracts`): `Agency` (kod ve ad otel içinde tekil, komisyon %, vade, aktif /
> pasif; silinmez, pasife alınır), `Contract` (taslak → satışta → sonlandırıldı; **aynı acentenin aynı günü kapsayan en
> fazla bir satıştaki kontratı** — EXCLUDE kısıtı), `ContractRate` (oda tipi × pansiyon × dönem fiyatı; aynı kontratta aynı
> tip + pansiyon için dönemler çakışmaz — EXCLUDE), `ContractStopSale` (oda tipi boşsa tüm tipler; aynı kapsamda çakışmaz).
> `Reservation.agencyId` artık yabancı anahtar; `agencyCommissionPct` rezervasyon açılırken kartın oranını **kopyalar**
> (kart sonradan değişse de geçmiş rezervasyon etkilenmez; acente varsa oran da vardır — CHECK).
>
> **Fiyatlama** (`modules/agencies/sale.js`, `rules.js`): acente seçiliyse her gece o günü kapsayan satıştaki kontratın oda tipi +
> pansiyon fiyatından yazılır (iki kontrata yayılan konaklama gece gece kendi kontratından; gece dökümünde kontrat adı).
> Sebepler: `AGENCY_NOT_FOUND`, `AGENCY_PASSIVE`, `AGENCY_NO_CONTRACT`, `AGENCY_NO_RATE`, `AGENCY_STOP_SALE` (422, mesaj hangi
> geceler olduğunu söyler). Açma, grup (satır başına tip + pansiyon; biri satılamıyorsa hiçbiri açılmaz), düzenleme
> (yalnızca yeniden satılan geceler denetlenir: uzatma, pansiyon / tip / acente değişimi; eski geceler fiyatını ve
> stop-sale'den bağımsızlığını korur), iptal geri alma (pasif acente ve stop-sale engeller), fiyat önizlemesi ve
> kapasite onayı aynı kuraldan geçer. Kaynak acenteyle birlikte döner (acente → "Acente"; kaldırılınca "Resepsiyon").
> **Kilit düzeni:** rezervasyon → oda tipi → **acente** (satışta paylaşımlı, kontrat / stop-sale / kart yazımında özel):
> stop-sale yazılırken gelen rezervasyon eski durumu görüp geçemez (testle kanıtlı).
>
> **API** (`/agencies`): seçici (`reservations.manage` ya da `agencies.view`; yalnız ad / kod), liste (arama, durum,
> sayfalı), kart (sürümlü güncelle, aktif ↔ pasif), kontrat (aç, başlık, fiyat tablosunun tamamı sürümlü, satışa aç,
> sonlandır, taslağı sil), stop-sale ekle / kaldır, cari özeti, acentenin rezervasyonları (sayfalı; `agencies.view`,
> rezervasyon listesi izni gerekmez). İzinler `agencies.view` (müdür, muhasebe), `agencies.manage` (müdür). Canlı kanal
> `agencies.changed`; denetim izi kartı, kontratı, **fiyat farkını** (eklenen / kaldırılan / değişen satır) ve stop-sale'i yazar.
>
> **Ekran:** `/acenteler` (liste; kontratı olmayan aktif acente uyarılır), `/acenteler/:id` (genel, kontratlar, rezervasyonlar ve
> cari), `/acenteler/kontrat/:id` (başlık, **dönem blokları × oda tipi × pansiyon fiyat tablosu** — çok dönemde bloklar kapalı
> başlar, dönemi kopyala, hata hücreye bağlanır; kaydedilmemiş girişi canlı tazeleme silmez; stop-sale; satışa aç /
> sonlandır). Rezervasyon formunda kaynak "Acente" → aramalı acente seçici, kontrat fiyatı canlı, satılamayan tip sebebiyle
> işaretli; düzenleme penceresinde acente atama / değiştirme / kaldırma; detayda ve listede acente.
>
> **Cari özeti:** dönemde (girişe göre) satış, komisyon (açılıştaki oranla), net, iptal / gelmeme ücretleri; "cariye aktarılan" =
> folyoda "Acente / cari" yöntemiyle kapatılan tutar ve vadesi gelen kısmı (çıkış + vade günü). Acentenin yaptığı ödemelerin
> düşümü **modül 47** ile bağlanır.
>
> **Ölçüm** (`scripts/perf-agencies.mjs`, 3000 acente, 600 kontrat × 108 fiyat satırı, 82 bin acenteli rezervasyon, 550 bin
> rezervasyonlu tablo): liste 6–10 ms, seçici araması 3 ms, kontrat ekranı 7 ms, cari özeti 4 ms, acente fiyat önizlemesi
> 6 ms, acente rezervasyonu açma ~90 ms (acentesiz ~80 ms).
>
> **Test:** kurallar 13 + sözleşme 15 + ekran dönüşümleri 11 birim; entegrasyon 43 (kart, yaşam döngüsü, stop-sale,
> fiyatlama, düzenleme, geri alma, önizleme, kilit, cari, izinler, ayar korumaları).
>
> **Devir:** modül 28 pansiyon / fiyat planı gelince standart fiyat kaynağı değişir; kontrat fiyatı `priceRoomLine` içinde ayrı
> kalır (acente → kontrat, değilse standart). Modül 30 allotment'ı bu acenteye bağlar (kota, release); modül 35 komisyonu /
> prim hesabını `agencyCommissionPct` üzerinden yapar; modül 33 kanal stop-sale'i ayrıdır (otel geneli).

### 30. Grup & allotment — Ali Kemal
**Gün sonu:** Acenteye ayrılan oda kotası tanımlı; müsaitlik hesabı kotayı düşüyor; rooming list yüklenip toplu check-in yapılıyor.
- [x] Backend: Allotment tablosu + API (ReservationGroup modül 4'ten vardı; grup dosyası API'si eklendi)
- [x] Backend: müsaitliğe allotment düşümü; release tarihinde kota kendiliğinden geri açılır
- [x] Backend: rooming list (satır misafirli grup açma; Excel parse tarayıcıda — bütçe modülü kalıbı)
- [x] Ekran: Allotment tanımı (acente kartında sekme: oda tipi, dönem, adet, release günü)
- [x] Ekran: Kota kullanım tablosu (gün gün verilen / kullanılan / kalan / release)
- [x] Ekran: Grup dosyası (rezervasyonlar, toplu oda atama / check-in / check-out, folyo bakiyeleri)

> **📌 Modül 30 tamamlandı (14 Kasım 2026 — Ali Kemal).** `flex-ali` dalı.
>
> **Kararlar (kullanıcı, 14 Kasım 2026):** Kota bir **garantidir, tavan değil** — acentenin kotası dolunca satış genel
> havuzdan devam eder (fiziksel yer varsa açılır). **Release tarihi = giriş gecesi − `releaseDays`; o günden itibaren
> (dahil) kullanılmamış kota genel havuza döner** (`releaseDays = 0`: gelecek geceler girişe kadar tutulur, günün gecesi
> serbest — same-day satış herkese açık). Rooming list **ortak tarihli** (grubun giriş/çıkışı; satır başına tarih ileriki
> sürüm); satır başına misafir adı. **Kullanım ayrı bağla tutulmaz, türetilir:** acentenin aynı oda tipinde o geceyi
> kapsayan geçerli (PENDING/CONFIRMED/CHECKED_IN) rezervasyonları kotaya mahsup edilir — rezervasyonda allotment FK yok,
> iptal kota hakkını kendiliğinden geri açar.
>
> **Veri** (migration `20261114130000_allotments`): `Allotment` (acente × oda tipi × dönem [iki uç dahil] × adet ×
> releaseDays, soft-delete). Aynı acente + tipte yayındaki dönemler çakışmaz (EXCLUDE `Allotment_no_overlap`); CHECK'ler
> adet 1–500, release 0–365, dönem ≤ 1100 gün. Yazmalar acenteyi **özel** kilitler (kontrat/stop-sale düzeni; kilit
> sırası korunur: rezervasyon → oda tipi → acente). Envanter anlık görüntüsü (`loadInventorySnapshot`) artık `agencyId`
> de döner (kullanım sayımı için).
>
> **Müsaitlik:** saf kurallar `agencies/allotment-rules.js` (`isNightHeld`, `allotmentHolds`, `allotmentUsage`; satış
> bağlamı: satan acentenin kendi kotası düşülmez, diğerlerinin **kullanılmamış + release edilmemiş** kotası düşülür).
> Tek kapı `allotments.holdsForSale` (kota yoksa null — sıfır ek yük). Tüketiciler: **rezervasyon guard'ı**
> (`overbookingViolations` → `findNewOverbooking` opsiyonel `holds` tabanıyla; 4 çağrı noktası: açma, grup, düzenleme,
> iptal geri alma; ihlal mesajı "N oda acente kotasında tutulu" der), **teklif** (iki dal), **bekleme listesi** (zil
> kotalı odaya çalmaz), **oda kapısı** `getStayAvailability` (webchat/concierge), **ARI** (OTA'ya giden free'den tutulu
> kota düşülür — kanal kotalı odayı satamaz; release olunca gündelik tam eşitleme + olay penceresi kanala açar).
> `availabilityForStay` artık 0'a kıskaçlı (negatif dönmez).
>
> **Olay:** `agency.allotment.changed` (agencyId, allotmentId, roomTypeId, from/to, change) — `AGENCY_EVENTS` (acente
> ekranı canlı), `INVENTORY_CHANGED_EVENTS` (kanal senkronu + oda planı canlı sürüm) ve `INVENTORY_RELEASING_EVENTS`
> (kota azalınca bekleme listesi taranır) listelerine eklendi; channel-sync-worker olayın dönem penceresini hassas
> kirletir. Kısıt mesajları `errors.js`'e işlendi (M28'in RatePlan/Package kısıtları da bu vesileyle eklendi — tabloda
> eksiklerdi).
>
> **API:** `/agencies/:agencyId/allotments` (GET sayfalı, POST), `/agencies/allotments/:id` (PUT sürümlü, DELETE),
> `/agencies/allotments/:id/usage` (gün gün verilen/kullanılan/kalan/release + özet). İzinler `agencies.view/manage`.
>
> **Grup dosyası** (`reservations/groups.js`): `GET /reservations/groups` (arama, sayfalı; oda sayısı, açık/içeride,
> tarih aralığı), `GET /reservations/groups/:id` (rezervasyonlar + folyo bakiyeleri [TRANSFERRED hariç, denormalize
> `Folio.balance`] + durum dağılımı + toplamlar — decimal toplama). **Toplu check-in** `POST /front-desk/stays/check-in-batch`
> (en fazla 50; toplu çıkış kalıbı): kimlik ve refakatçiler **karttan okunup geri verilir** (toplu giriş kayıtlı kimliği /
> online check-in refakatçisini silmez); odasızlık, kimlik politikası, erken giriş ücreti gibi ayrıntı isteyen kayıt
> sebebiyle atlanır (tek tek alınır). Toplu oda atama (autoAssignBatch) ve toplu çıkış modül 51'den vardı.
>
> **Rooming list:** grup satırına opsiyonel `guest` (ad-soyad yeter; `groupLineGuestSchema` — iletişim zorunlu değil,
> iletişim grup sorumlusunda; `guestInputSchema` iletişim şartı korunarak ikiye bölündü). `resolveLineGuests`: satır
> misafiri kendi kartına açılır (`forceNewGuest` — isim çakışması bütün grubu düşürmesin; aynı ad + iletişim yine mevcut
> kartı bulur). Excel parse **tarayıcıda** (`read-excel-file/browser`, bütçe kalıbı): şablon [Ad, Soyad, Oda tipi kodu,
> Pansiyon, Yetişkin, Çocuk]; hatalı satırlar numarasıyla listelenir, geçerliler grup satırlarına dolar.
>
> **Ekran:** acente kartına "Kota" sekmesi (CRUD + kullanım tablosu), `/gruplar` + `/gruplar/:id` (grup dosyası: seçimli
> toplu oda atama / giriş / çıkış, sonuç sebepleriyle; grup iptali), grup formuna satır misafiri + rooming list
> import/şablon.
>
> **Test:** kurallar 11 birim (`allotment-rules.test.js`: release sınırları, mahsup, satış bağlamı, kota taşması);
> entegrasyon 7 (`allotments.integration.test.js`: CRUD + çakışma, guard — genel satış kotaya takılır / acente kendi
> kotasını kullanır / taşma genel havuzdan / release sonrası serbest, kullanım tablosu, satır misafirli acente grubu
> [kontrat fiyatıyla], toplu check-in kısmi başarı). Rooms kuralları 74 ve rezervasyon kuralları 35 birim yeşil (holds
> geriye uyumlu).
>
> **Devir:** Oda planı ekranı kota düşümünü **göstermiyor** (satış guard'ı ve ARI düşüyor; planda "boş" görünen oda
> satışta kotaya takılabilir — kota görünürlüğü kullanım tablosunda). Grup **master folyo** (tek folyoya toplama) modül
> 15/16'nın folyo birleştirmesiyle yapılır; grup dosyası bakiyeleri okur. Satır başına tarihli rooming list ileriki
> sürüm. Modül 33 ARI'si artık kota-farkında; board-başına plan fiyatı devri (M28) ayrıca duruyor.

> **📌 Ali'ye not (25 Kasım 2026 — Ahmet):** grup dosyasının **toplu check-in**'i kayıtlı refakatçilerin hepsini yetişkin gönderiyordu;
> çocuklu odalar "N yetişkin girilemez" diye atlanıyordu. Girişte yetişkin refakatçi belgesiz kaydedilemediği için kartında belge numarası
> olmayan refakatçi çocuk sayılıyor (test: front-desk entegrasyonu). Grup listesi her satırda grubun bütün rezervasyonlarını çekiyor
> (sayfa × grup büyüklüğü) — 2500 ölçeğinde `groupBy` ile sayıya çevrilmeli (dokunulmadı).

### 31. Promosyon & kupon — arkadaşın
**Gün sonu:** "Erken rezervasyon %15", "3 gece kal 1 gece bedava" gibi kurallar tanımlanıyor; kupon kodu girilince fiyat düşüyor.
- [x] Backend: Promotion, Coupon tabloları + API; kural motoru (koşul: tarih, min. gece, oda tipi, erken rezervasyon günü)
- [x] Backend: fiyat hesabına promosyon uygulama, kupon doğrulama
- [x] Ekran: Promosyon formu (ad, geçerlilik, indirim tipi, koşullar)
- [x] Ekran: Kupon kodu üretimi (adet, tek kullanımlık mı)
- [x] Ekran: Kullanım raporu
- [x] Rezervasyon formuna ve web widget'a kupon alanı (rezervasyon formu ve düzenleme; widget modül 32'de — sunucu tarafı hazır, aşağıda)

> **📌 Modül 31 tamamlandı (14 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı, 14 Ekim 2026):** bir rezervasyona **tek indirim** düşer — uygun kendiliğinden promosyonlar ve
> girilen kuponun promosyonu arasından misafire en avantajlısı (kupon daha avantajlı değilse kullanılmaz, hakkı düşmez);
> **acente (kontrat) satışına promosyon da kupon da uygulanmaz**; kuponlu rezervasyon iptal edilince / gelmeyince kupon
> hakkı **geri açılır** (iptal geri alınırken kupon kilitlenip yeniden sayılır; başkası kullandıysa geri alma reddedilir);
> konaklama kısalınca (düzenleme, erken çıkış) promosyon şartı bozulursa **indirim geri alınır** (önizlemede önceden
> söylenir, folyoya fark işlenir).
>
> **Veri** (migration `20261010090000_promotions_coupons`): `Promotion` (ad otel içinde tekil; taslak → yayında ⇄ durduruldu;
> indirim: yüzde / konaklama başına tutar / "X gece kal Y gece öde"; koşullar: satış dönemi, konaklama dönemi, en az / en
> fazla gece, erken rezervasyon / son dakika günü, oda tipleri, pansiyonlar, satış kanalları — acente hiçbir zaman),
> `Coupon` (kod otel içinde tekil, büyük harf; tek / sınırlı / sınırsız kullanım; üretim kimliği). Rezervasyonda
> `promotionId`, `couponId`, `promotionTerms` (açılıştaki **kopya** + satış günü — promosyon sonradan değişse de söz
> değişmez), `discountTotal`; gecede `discount` (tutar indirimli, liste fiyatı = tutar + indirim). CHECK'ler: türle indirim
> değeri tutarlı, acente kanalı yok, kupon ↔ promosyon ↔ kopya, acente satışında ve elle fiyatta promosyon yok.
>
> **Kural motoru** (`modules/promotions/rules.js`, saf, birim testli): koşullar; indirim yalnızca konaklama dönemindeki
> gecelere — yüzde her geceye (kuruşa), tutar gecelere fiyatları oranında (kuruş kalanı tarih sırasıyla, gecelerin
> toplamını aşmaz), "X kal Y öde" her X gecede en ucuz (X − Y) gece bedava (eşit fiyatta sondaki); en avantajlı teklif
> (eşitlikte kendiliğinden — kupon hakkı harcanmaz). **Kupon kullanımı** sayaçla tutulmaz: kupon satırı kilitlenip kuponla
> açılmış geçerli rezervasyonlar sayılır (iptalde hak kendiliğinden geri açılır); her oda bir kullanım (grupta hak
> yetmezse grubun hiçbiri açılmaz). Kilit sırası: rezervasyon → oda tipi → acente → promosyon → kupon.
>
> **Nerede uygulanır:** açma, grup, kanal isteği (WhatsApp / web chat / widget; olayda `couponCode`), kapasite onayından
> açılan, fiyat önizlemesi (tip kartında liste fiyatı + indirim, kuponun durumu: uygulanıyor / daha avantajlısı var / uymuyor
> / geçersiz / hak yetmez). **Düzenleme:** fiyat, konaklama ya da pansiyon değişince kopyadaki koşullar (kopyadaki satış
> günüyle) yeniden denetlenir — tutuyorsa indirim yeni gecelere göre, tutmuyorsa kalkar (içerideki misafirin geçmiş geceleri
> dahil; fark folyoya düzeltme); kupon eklenir (mevcut indirimden avantajlıysa), indirim kaldırılır; acente atanınca ya da elle
> fiyat girilince kalkar. Yeni uç `POST /reservations/:id/preview`: düzenlemenin aynı hesabı, yazmadan. **Erken çıkış:**
> kalan gecelerle şart yeniden denetlenir. **Gelmedi ücreti:** konaklama tek geceye iner, şart o gece için denetlenir
> (bedava ilk gece ücretsiz sayılmaz). Erken giriş / geç çıkış ücreti "gecenin yüzdesi"yse gecenin liste fiyatından. AI asistanı
> fiyatı konuşmanın kanalıyla sorar (kanala özel promosyon misafire söylenen fiyatla açılan fiyatı ayırmaz). Tutar
> indirimli promosyon varken otelin para birimi değişmez.
>
> **API** (`/promotions`): liste (arama, durum, kendiliğinden / kuponla; kullanım sayıları tek ek sorguyla), kart (kullanım,
> kupon üretimleri, yayına almayı engelleyen eksikler ve uyarılar), aç / düzenle (sürümlü), yayına al / durdur, sil (hiç
> kullanılmamışsa), kupon üret (toplu rastgele — karışmayan harfler, isteğe bağlı önek — ya da tek kod; üretim başına tek denetim
> kaydı), kupon listesi (kod araması, kullanılmış / kullanılmamış, açık / kapalı, üretim), kupon kapat / aç, üretimi dışa
> aktar, kullanım raporu (satış ya da giriş gününe göre; promosyon başına geçerli / iptal, gece, liste, indirim, net, kupon;
> toplamlar), promosyonun rezervasyonları. İzinler `promotions.view` (müdür, muhasebe), `promotions.manage` (müdür);
> kupon alanı `reservations.*` içinde. Canlı kanal `promotions.changed`.
>
> **Ekran:** `/promosyonlar` (liste — kuralın okunur özeti, kullanım; kullanım raporu sekmesi), `/promosyonlar/yeni` ve kart
> (`Kurallar` — kuralın cümlesi yazarken canlı, başkası değiştirirse uyarır; `Kuponlar` — üret, Excel'e aktar, süz, kapat;
> `Kullanım`). Rezervasyon formunda kupon alanı ve tip kartında liste fiyatı / indirim; düzenleme penceresinde indirim
> bölümü (kaldır, kupon) ve yeni toplamla indirimin akıbeti; detayda promosyon, kupon, gece indirimi; çıkış penceresinde
> erken ayrılışın indirime etkisi.
>
> **Ölçüm** (`scripts/perf-promotions.mjs`; yayında 250 promosyon, 100 bin kupon, 27 bin promosyonlu rezervasyon, 550 bin
> rezervasyonlu tablo): liste 9–13 ms, kart 9 ms, kupon listesi 11–20 ms, kullanım raporu 17–21 ms, fiyat önizlemesi 14 ms
> (kuponla 16 ms), rezervasyon açma ~85 ms (promosyonsuzla aynı düzey), aynı kuponla 8 eşzamanlı rezervasyon ~560 ms.
>
> **Test:** kural motoru 27, sözleşme 10, ekran dönüşümleri 9 birim; entegrasyon 27 (yaşam döngüsü, kupon üretimi / kapatma,
> en avantajlı teklif, kupon hakkı ve iptal / geri alma, eşzamanlı tek kullanım, grup, acente / elle fiyat, kanal ve AI
> asistanı, kopya, gelmedi ücreti, uzatma / kısaltma / kupon ekleme / kaldırma, erken çıkış ve geç çıkış ücreti, önizleme,
> rapor, izinler). Demo betiği 7 promosyon ve kuralla fiyatlanmış ~900 promosyonlu rezervasyon üretir.
>
> **Devir:** **modül 32 (widget)** kupon alanını `POST /reservations/quote` (`couponCode`, `source: 'WIDGET'`; dönen
> `coupon.status`) ile gösterir, isteği `reservation.requested` olayında `couponCode` ile gönderir (uymayan / dolmuş kupon
> isteği reddeder). Modül 28 standart fiyat kaynağını değiştirince promosyon onun üstüne düşer (`priceRoomLine` → liste
> fiyatı). Modül 34 yield fiyatı da liste fiyatıdır; promosyon üstüne uygulanır. Modül 56 sadakat programı kupon üretimini
> (`createCoupons`) kullanabilir.

### 32. Online rezervasyon motoru — Ali Kemal
**Gün sonu:** Otel sitesindeki widget'tan misafir tarih seçip fiyat görüyor, bilgilerini girip rezervasyon yapıyor; chat balonu da aynı widget'ta.
- [x] Backend: public API (müsaitlik, fiyat, rezervasyon talebi; rate limit; anahtar + origin)
- [x] Widget: tek script ile gömülür (React değil — M8 balonuyla aynı bağımlılıksız Shadow DOM kalıbı; aşağıda)
- [x] Widget: adımlar (tarih + kişi → oda tipi + fiyat listesi → misafir bilgileri → özet → onay kodu)
- [x] Widget: kupon alanı, pansiyon seçimi, çoklu dil hazırlığı (tüm metinler tek nesnede, tr/en)
- [x] Widget: 8'deki chat balonunu içine al (aynı anahtarla balonu sayfaya enjekte eder; `data-chat="off"` kapatır)
- [x] Rezervasyon `source=WIDGET` ile düşer (onay e-postası: aşağıdaki dürüstlük notu)

> **📌 Modül 32 tamamlandı (15 Kasım 2026 — Ali Kemal).** `flex-ali` dalı.
>
> **Kararlar:** Widget **ayrı React uygulaması değil** — M8 balonuyla aynı bağımlılıksız, Shadow DOM'lu tek vanilya
> dosya (`shared/channels/webchat-gateway/widget/booking-widget.js`): yeni build altyapısı yok, görünüm/güvenlik kalıbı
> balonla bire bir. Kimlik ve güvenlik **M8'in web chat kanalından**: aynı genel anahtar (`wc_...`), aynı izinli site
> listesi; kanal ayarına tek alan eklendi (`bookingEnabled`). Rezervasyon **PENDING** açılır (ödeme yok — modül 50;
> resepsiyon onaylar), kanal isteği yolundan gider: **onaya gitmez**, yer yoksa sebepli reddedilir, `requestId`
> idempotenstir (ağ hatasında tekrar gönderim ikinci rezervasyon açmaz).
>
> **Public API** (`/public/booking/:key`, modül `backend/src/modules/public-booking/`): `GET /options` (otel, oda
> tipleri + kapasite, pansiyonlar, görünüm), `POST /quote`, `POST /reserve`, `GET /widget.js` (betik, 5 dk cache).
> Koruma: anahtar → kanal (60 sn cache'li; kapalı/bilinmeyen anahtar aynı 404), Origin ∈ izinli siteler (403), IP hız
> sınırı (okuma 30/dk, yazma 5/dk + misafir kapsamının ortak IP tavanı), yanıtlar `no-store`. Global CORS, panel
> origin'lerine ek olarak web chat kanallarının izinli sitelerini dinamik kabul eder (`webchatOrigins()` — CORS tek
> başına kapı değil, diğer uçlar oturum ister).
>
> **Kırpılmış teklif** (`rules.js` → `trimQuoteForPublic`, birim testli): personel teklifinin public hâli — promosyon /
> kupon / acente kimlikleri ve gece dökümü dönmez; indirim yalnız tutar + etiket; `available` 0–5'e kırpılır (ekran
> "Son N" / "5+" gösterir, gerçek envanter sızmaz); kapasiteye uymayan tip `fits:false`. Kupon geri bildirimi yalnız
> durum + misafir mesajı.
>
> **Teklif düzeltmesi (M28 boşluğu):** personel teklifinin satırları kişi sayısız fiyatlanıyordu — fiyat planının kişi
> başı eki (`extraAdultRate`/`childRate`) önizlemeye yansımıyordu, kayıtta yansıyordu (misafir X görüp Y öderdi).
> `quoteReservation` satırları artık satırın kendi kişi sayısıyla fiyatlar; personel ekranı da düzeldi.
>
> **Widget akışı:** tarih + kişi + pansiyon + kupon → tip kartları (fiyat, indirim etiketi, "Son N", sığmayan soluk) →
> seçimle kesin toplam (kişi başı ek dahil) → misafir formu (ad, soyad, e-posta zorunlu, telefon/not isteğe bağlı) →
> özet → **onay kodu ekranda** (misafir not alır). Renk/başlık kanal ayarından. Chat balonu ayrı script olarak
> enjekte edilir (kod kopyası yok). Ayar ekranında (Mesaj kanalları → Web chat) motor aç/kapa + ayrı gömme kodu.
>
> **Dürüstlük notu — onay e-postası:** `reservation.created` olayı yayınlanır ve bildirim kuyruğuna düşer, ama
> **email-gateway stub** (gerçek gönderici yok) — misafire e-posta fiilen gitmez. Bu yüzden widget onay kodunu ekranda
> gösterir ve "otel onaylayınca e-posta ile bilgi verilecek" der. E-posta geçidi canlandırıldığında zincir hazır.
>
> **Test:** entegrasyon 6 (`public-booking.integration.test.js`): kapı (yanlış origin 403 / kapalı motor 404 /
> bilinmeyen anahtar 404), options, kırpılmış teklif (sızma + 5 kırpması + kapasite), kişi başı ekli seçim toplamı,
> PENDING + source WIDGET + idempotens, yer yokken 422. Contracts 536 yeşil; rezervasyon + promosyon regresyonu yeşil
> (teklif düzeltmesi dahil).
>
> **Devir:** Ödeme (modül 50) gelince `reserve` akışına ödeme adımı eklenir ve durum CONFIRMED açılabilir. Döviz
> (modül 60) gelince fiyatlar otel para biriminden çevrilir. Widget'ta paket (M28) satışı ileriki sürüm (şu an oda +
> pansiyon). Gerçek çoklu dil: metinler tek nesnede (tr/en hazır), dil seçici eklenebilir.

### 33. Kanal yönetimi / Channel Manager — arkadaşın
**Gün sonu:** Müsaitlik ve fiyat değişince OTA'ya gidiyor, OTA'dan gelen rezervasyon sisteme düşüyor; oda tipleri eşleştirilmiş.
- [x] Backend: Channel, ChannelRoomMapping, ChannelSyncLog tabloları + API
- [x] Adaptör 1: iCal (Airbnb / Booking iCal export-import)
- [x] Adaptör 2: bir OTA API'si (Booking veya bir channel manager aracısı) — Channex.io
- [x] Ekran: Kanal listesi + bağlantı ayarları
- [x] Ekran: Oda tipi eşleştirme (bizim tip ↔ kanal tipi)
- [x] Ekran: Senkron logu (ne gönderildi, hata) + manuel senkron butonu, stop-sale
- [x] Aktör: channel-sync-worker paketi (`room.availability.changed` / `rate.changed` → kanala gönder; kanal webhook → `reservation.requested`) — envanter olayları + `rate.changed`; kanal rezervasyonu `channel.booking.received` ile (aşağıda)

> **📌 Modül 33 tamamlandı (15 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı, 14 Ekim 2026):** OTA bağlantısı **Channex.io** üzerinden (Booking.com, Expedia, Airbnb, Agoda…
> Channex'e, biz Channex'e bağlanırız; Booking'e doğrudan bağlantı Connectivity Partner sertifikası ister). **OTA
> rezervasyonu onaylı açılır, tutarı OTA'nın tutarıdır**; yer yoksa reddedilmez — kapasite aşılarak açılır, resepsiyona
> kritik "overbooking" uyarısı düşer. **iCal'deki dolu günler rezervasyon olarak açılır** (onaylı; iCal ad / fiyat taşımaz:
> misafir "Airbnb misafiri HM…", fiyat geçici olarak sistem fiyatı ve kayıt "doğrulanmalı"); takvimden kalkan, henüz
> gelinmemiş rezervasyon iptal edilir.
>
> **Veri** (migration `20261014090000_channel_manager`): `Channel` (Channex: ortam, mülk, **şifreli** API anahtarı ve webhook
> sırrı, mülkün adı / para birimi; iCal: takvimin geldiği yer; fiyat farkı %, kaç gün ileri; taslak → senkronda ⇄ durduruldu;
> yumuşak silme), `ChannelState` (gönderim durumu ayrı tabloda: kirli pencere, tam eşitleme isteği, son işler, hata, bekleme —
> kanal ayarının sürümü arka plandaki gönderimle ilerlemez), `ChannelRoomMapping` (oda tipi ↔ Channex oda tipi ya da iCal
> takvimi; dışa aktarma belirteci), `ChannelRateMapping` (Channex fiyat planı ↔ pansiyon), `ChannelAriState` (kanala en son
> gönderilen değerler), `ChannelStopSale`, `ChannelSyncLog` (90 gün), `ChannelBooking` + `ChannelBookingRevision` (gelen
> rezervasyon kutusu), rezervasyonda `channelBookingId` / `channelRoomIndex`. CHECK'ler: türle alanlar, fark ve gün aralığı,
> kirli pencere, kapatma notu; ad otel içinde, Channex mülkü bütün kanallarda tekil (kısmi index). Uyarı türleri
> `CHANNEL_BOOKING`, `CHANNEL_SYNC`.
>
> **Gönderim (Channex):** envanter olayları (rezervasyon, iptal, giriş / çıkış, oda atama, arıza, oda envanteri) ve
> `rate.changed` (taban fiyat, sezon; modül 28 / 34 de yayınlar) kanalı **kirli işaretler** (gün penceresi birikir). Zamanlanmış
> iş (5 sn'de bir) penceredeki değerleri hesaplar — müsaitlik oda planının takviminden, fiyat taban × sezon + kanal farkı,
> stop-sale kanalın kendi kapatmaları — ve **kanala en son gönderilenle karşılaştırıp yalnızca farkı**, ardışık aynı
> değerleri tek aralıkta, **en fazla iki çağrıda** gönderir (müsaitlik oda tipine, fiyat + stop-sale fiyat planına). Kanal
> başına en sık 10 sn'de bir (Channex sınırı dakikada 10 + 10). **Tam eşitleme** (500 gün, iki çağrı): senkrona alınınca,
> eşleştirme / fiyat farkı değişince, elle ve gece (otelin saatiyle 02–05) bir kez. Hata: pencere geri işaretlenir; 429'da 1 dk,
> anahtar hatasında 30 dk, geçici hatada 30 sn × 2ⁿ (en çok 15 dk) beklenir; 3 art arda hatada / anahtar hatasında müdüre
> uyarı. Kanalın reddettiği satırlar loga "kısmen" düşer. Promosyon kanala gitmez; pansiyon farkı modül 28 ile gelir (o zamana
> kadar bir tipin bütün planları aynı fiyatı alır).
>
> **Gelen rezervasyon (Channex):** revizyon akışı dakikada bir okunur (webhook gelince hemen; webhook sırrı başlıkta, sabit
> zamanlı karşılaştırma); her revizyon **önce saklanır, sonra teyit edilir** (kart bilgisi saklanmaz). Kanal aktörü işler:
> yeni → oda başına onaylı rezervasyon (OTA tutarı elle fiyat olarak, gerekçesi kanal; pansiyon fiyat planından; misafir
> kartı; not: kanal, kod, ödeme kimde); değişiklik → bekleyen / onaylı rezervasyon güncellenir (azalan oda iptal); iptal →
> cezasız iptal (iptal eden "kanal:…"). Eski revizyon yenisinin üstüne yazılmaz; aynı rezervasyonun revizyonları sırayla.
> Yapılamayan adım (eşleşmeyen plan, içerideki / çıkmış misafir, geçmiş giriş, elle fiyatlı rezervasyonun tarihi) **"elle
> işlenmeli"** olur ve resepsiyona görev düşer (`Kanal rezervasyonu` modülü, `reservations.manage`); para birimi farkı ve
> iCal tutarı **"doğrulanmalı"**. Müdür gereğini yapınca kaydı notla kapatır. Aktör kapalıyken gönderim tetikleyicileri
> görev açmadan atlanır (actor-kit'e `skipWhenDisabled` kancası; açılınca tam eşitleme), gelen rezervasyon göreve düşer.
>
> **iCal:** dışa aktarma `/channel-ical/<belirteç>.ics` (oturumsuz, gizli belirteç; satılamayan — boş odası olmayan ya da
> stop-sale'deki — günler "dolu"; 60 sn önbellek; kendi kayıtlarımız UID sonekiyle tanınır, kanal geri yansıtsa döngü olmaz).
> İçe aktarma 15 dk'da bir: yalnızca https, özel ağa çözülen ad / yönlendirme reddedilir, 2 MB / 15 sn sınırı; Airbnb'nin
> "Not available" kapatması rezervasyon açmaz; takvim birden boş gelirse toplu iptal yapılmaz (uyarı); iptalden sonra
> yeniden görünen kayıt yeniden açılır.
>
> **API** (`/channel-manager`, `channel_manager.view` / `.manage` — müdür): kanal listesi (son senkron, eşleşme, dikkat
> sayıları), kart (eşleştirme, güncel stop-sale'ler, eksikler / uyarılar), aç / düzenle (sürümlü; bağlantı yeniden
> doğrulanır; mülk değişirse eşleştirme silinir), senkrona al / durdur, sil (durmuşken), Channex oda tipi / fiyat planı
> listesi, eşleştirme kaydı, stop-sale ekle / kaldır, elle senkron, webhook kurulumu, senkron logu (süzgeçli, ayrıntı),
> kanal rezervasyonları (süzgeç, arama) ve kapatma. Oturumsuz: `POST /webhooks/channex/:id`, `GET /channel-ical/:dosya`.
> Canlı kanal `channel-manager.changed`. Rezervasyon detayında kanal, kod ve durum.
>
> **Ekran:** `/kanallar` (liste, yeni kanal), kanal kartı: `Ayarlar` (bağlantı, webhook), `Eşleştirme` (Channex oda tipi
> ve planları; iCal takvim adresi ve kopyalanan dışa aktarma adresi), `Stop-sale`, `Senkron logu` (ayrıntı penceresi),
> `Rezervasyonlar`. Zamanlar otelin saatiyle.
>
> **Ölçüm** (`scripts/perf-channels.mjs`; 550 bin rezervasyonlu veritabanı, ufukta 99 bin, 12 oda tipi × 2 plan): 500 günlük
> değer hesabı ~0,5 sn, tam eşitleme ~0,8 sn, olay başına işaretleme 2–3 ms, 3 gecelik fark gönderimi ~60 ms, bütün ufuk farkı
> ~0,5 sn, listeler (100 bin log, 20 bin kayıt) 9–67 ms.
>
> **Test:** aktör paketi 48 (fark / aralık, iCal okuma / yazma, Channex istemcisi ve hata sınıfları, normalleştirme, olay
> yönlendirme), sözleşme 10, actor-kit +2, ekran dönüşümleri 9 birim; entegrasyon 31 (bağlantı, eksikler, tam ve fark
> gönderimi, stop-sale, fiyat, hata / 429 / anahtar, aktör kapalı, OTA yeni / overbooking / değişiklik / eski revizyon / iptal
> / çok oda / eşleşmeyen / para birimi / içerideki misafir, webhook, iCal dışa / içe / boş takvim / özel ağ, izinler, listeler,
> silme).
>
> **Bu modülde düzeltilen (modül 31):** promosyon kullanım raporu ham SQL'e saat dilimli tarih veriyordu; veritabanı oturumu
> UTC değilse (yerelde `Europe/Istanbul`) gece 00:00–03:00 satışları önceki güne sayılıyordu — `::timestamp` ile düzeltildi,
> saatten bağımsız test eklendi. Yayındaki promosyon API'den de silinemez (önce durdurulur; ekran zaten göstermiyordu —
> satışla yarışan silme rezervasyonu anlamsız bir kısıt hatasıyla düşürebilirdi).
>
> **Devir:** **modül 28** pansiyon / fiyat planı: `rate.changed` yayınlamalı; kanala giden fiyat `modules/channel-manager/ari.js`
> → `computeRoomTypeValues` (şimdilik taban × sezon). **Modül 34** yield: onaylanan fiyat `rate.changed` ile kanallara gider.
> **Modül 32** widget doğrudan satıştır (kanal değildir). Canlıya bağlanmak için otelin Channex hesabı, mülk kimliği ve API
> anahtarı gerekir (önce test ortamı; Channex PMS sertifikasyonu için kanıtlar senkron logunda: görev kimlikleri).

### 34. Dinamik fiyat / yield — Ali Kemal
**Gün sonu:** Sistem günde bir fiyat önerisi üretiyor, gerekçesiyle onaya düşüyor; onaylanınca fiyat değişip kanallara gidiyor.
- [x] Kural tabanlı yield (günlük iş): doluluk ≥ %80 → +%10, ≤ %30 ve ≤7 gün → −%15 (parametreler ayarlardan)
- [x] pricing-agent paketi (günlük olayla çalışır; doluluk, kalan gün, geçen yıl okur; öneri + gerekçe; onaya düşer — etkinlik takvimi girdisi devirde)
- [x] Backend: PriceSuggestion + PriceAdjustment; onaylanınca gece çarpanı uygulanır → `rate.changed` (RatePlan'a dokunulmaz — aşağıdaki karar)
- [x] Ekran: Öneriler listesi (dönem, oda tipi, mevcut, önerilen, gerekçe + yapılandırılmış girdiler) + onayla / reddet / düzenle
- [x] Ekran: Yield kuralları ayarı
- [x] Ekran: Fiyat geçmişi grafiği

> **📌 Modül 34 tamamlandı (15 Kasım 2026 — Ali Kemal).** `flex-ali` dalı.
>
> **Kararlar:** **Hiçbir fiyat kendiliğinden değişmez** — kural işi de ajan da yalnız öneri üretir; her öneri M11 onay
> kuyruğuna düşer (`BULK_PRICE_CHANGE` tipi zaten vardı) ve karar olayını (`approval.granted/denied/expired`) pricing
> subscriber'ı uygular. Görev metnindeki "onaylanınca RatePlan güncelle"den **bilinçli sapma:** uygulama hedefi
> `PriceAdjustment` — **gece hassasiyetli çarpan katmanı** (tip × gece × çarpan, bir geceye tek ayar/upsert). Gerekçe:
> yield doğası gereği gün bazlıdır; RatePlan dönemlerini bölmek EXCLUDE kısıtlarıyla kırılgandır ve pansiyon başına ayrı
> satır gerektirirdi — çarpan tüm pansiyonlara oransal uygulanır, M28 planları bozulmaz. Çarpan plan VE sezon fiyatını
> ölçekler; **acente kontratı, paket ve elle fiyat nettir, etkilenmez** (M29/M28 ilkeleri). Emniyet aralığı 0.5–3
> (CHECK + sözleşme + ajan çıktı doğrulaması): hiçbir onay fiyatı yarıdan aşağı/3 katından yukarı taşıyamaz.
>
> **Veri** (migration `20261115090000_dynamic_pricing`): `PriceSuggestion` (tip × dönem × çarpan; gösterim için
> mevcut/önerilen fiyat; `reason` serbest metin + **`inputs` yapılandırılmış girdiler** — FlexAI 2.0 notu gereği gün gün
> doluluk/satılabilir/satılan/kalan gün/geçen yıl ayrı alanlar, 90/91 buraya ekleyecek; kaynak RULE|AGENT; durum
> PENDING→APPROVED/REJECTED/EXPIRED; `approvalId` tekil). `PriceAdjustment` (`@@unique [hotel, tip, gece]`; sıcak yol
> indeksi `[hotelId, date]`). Yield parametreleri **`Hotel.settings.yield`** (boştaki Json kolonu — yeni kolon yok).
>
> **Kural motoru** (`pricing/yield-rules.js`, saf, 11 birim test): eşik kararları (`evaluateDay`), **ardışık aynı-çarpanlı
> günleri tek öneriye birleştirme** (`evaluateYield` — 2500 odalı otelde onay kuyruğu gün × tip kalemiyle boğulmasın),
> takvim→girdi dönüşümü (`calendarToYieldDays`: satılabilir = toplam − arızalı, satılan = satılabilir − boş; geçen yıl
> 364 gün önce = haftanın aynı günü, forecast kalıbı). Üretim (`yield-service.js` `generateSuggestions`): otel başına
> **tek** envanter anlık görüntüsü + **tek** gruplu geçen-yıl sorgusu; idempotent (çakışan bekleyen öneri ve "zaten aynı
> çarpan uygulanmış" dönem atlanır) — iş 6 saatte bir koşar (`pricing/jobs.js`), kuyruk şişmez, kaçan gün telafi edilir.
>
> **Satış yolu:** `priceStay` opsiyonel `adjustments` alır (gece → çarpan; kuruşa yuvarlama); `loadContext` cache'li
> `getActiveAdjustments` ile besler (5 dk TTL, `settings.` olay önekiyle geçersiz). Tüketiciler: açma/grup/düzenleme/
> teklif + **ARI** (onaylı çarpan OTA'ya da gider — misafir sitede ne görüyorsa kanal onu satar; `rate.changed` dönem
> penceresiyle senkronu tetikler). Teklif/önizleme de aynı çarpanı gösterir.
>
> **pricing-agent** (`hotel/agents/pricing-agent/`, stub canlandı): budget-agent kalıbı (`BaseLlmAgent`, model =
> `conciergeModel`, OPENAI_API_KEY yoksa kayıt olmaz — **kural tabanlı yield LLM'siz bağımsız çalışır**, kimse fiyatsız
> kalmaz). Günlük `pricing.review.requested` olayıyla uyanır; **kompakt girdi** (`agentReviewInputs`: yalnız eşiklere
> yakın günler, ≤120 satır — istem maliyeti sınırı; bekleyen dönemler verilir ki mükerrer önermesin). Çıktı katı JSON;
> `parseAgentSuggestions` (4 birim test) satır satır doğrular: bilinmeyen tip / pencere dışı tarih / emniyet dışı yüzde /
> bekleyen dönemle çakışma **yalnız o satırı** düşürür — LLM hatası onay kuyruğuna taşmaz. Öneriler kural işiyle **aynı
> kapıdan** (`createSuggestions`) girer; ajan fiyat değiştirme yetkisine hiçbir yerde sahip değildir.
>
> **API** (`/pricing`): öneriler listesi + çarpan düzenleme (karar vermeden; taban öneriden türetilir), fiyat geçmişi,
> yield ayarları. İzinler: öneri/geçmiş `approvals.view`, düzenleme `approvals.decide` (öneri bir onay nesnesidir; karar
> M11 onay uçlarından), ayarlar `settings.view/manage`. Olaylar `settings.yield.updated`, `settings.price_adjustment.changed`
> (+ Activity Feed Türkçe adları — bekçi test).
>
> **Ekran:** `/fiyat-onerileri` (süzgeçli liste, gerekçe + girdi tablosu, onayla/reddet/düzenle), fiyat geçmişi grafiği,
> `/ayarlar` altında "Dinamik fiyat" (yield kuralları).
>
> **Test:** kurallar 11 + ajan çıktı doğrulama 4 birim; entegrasyon 8 (`yield.integration.test.js`): yüksek doluluk →
> öneri + onay kaydı + idempotens, son-dakika indirimi, kapalıyken sessizlik, **onay → gece çarpanları + `rate.changed` +
> yeni rezervasyon onaylı fiyattan** (öncesi taban fiyattan — onaysız değişmezlik testin kendisiyle kanıtlı), red →
> sıfır yazım, düzenlenen çarpanın uygulanması, ayar kaydet/cache, geçmiş.
>
> **Devir:** Etkinlik takvimi (banket M37) ve no-show riski / rakip fiyatı (90/91) `inputs`'a alan olarak eklenecek —
> yapı hazır. Öneri ekranındaki grafik uygulanmış çarpanları gösterir; "etkin satış fiyatı" eğrisi (plan+sezon+çarpan
> bileşke) ileriki sürüm. Ajan için ayrı model/bütçe alanı gerekirse `AiSettings`'e eklenir (şimdilik otelin ana modeli).

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** `PriceSuggestion`'ın gerekçesini serbest metnin yanında yapılandırılmış girdi
> olarak da sakla (doluluk, forecast, geçen yıl… ayrı alanlar): 90 no-show riskini, 91 rakip fiyatını bu girdilere
> ekleyecek; öneri yine onaylı kalacak.

### 35. Acente bonus / sadakat — arkadaşın
**Gün sonu:** Acentelerin satış hedefleri ve hak ettiği primler dönem sonunda raporlanıyor.
- [x] Backend: AgencyBonusRule, AgencyBonus tabloları; dönem sonu hesaplama servisi
- [x] Ekran: Bonus kuralı (acente, dönem, hedef gece/ciro, prim oranı)
- [x] Ekran: Acente puan / hedef durumu
- [x] Ekran: Hak ediş raporu (dönem sonu, onaylı)

> **📌 Modül 35 tamamlandı (15 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı, 15 Ekim 2026):** üretim = dönemin içine düşen, misafirin **gerçekten kaldığı** geceler (iptal /
> gelmeyen sayılmaz; dönem sınırını aşan konaklama gece gece bölünür; eldeki geceler yalnızca tahmin); matrah = folyoya
> işlenen **vergisiz oda geliri** (gelir raporuyla aynı tanım, komisyon düşülmez; ciro hedefi de bununla ölçülür); hak ediş
> **onay kuyruğuna** gider, **dört göz** (gönderen onaylayamaz); "acente puanı" = hedefe ulaşma yüzdesi + kademe + zamana göre
> durum (ayrı puan defteri yok — misafir sadakati modül 56).
>
> **Veri** (migration `20261015090000_agency_bonus`): `AgencyBonusRule` (acente, dönem ≤ 731 gün, ölçüt gece / ciro, uygulama
> **tüm üretime** (geriye dönük) ya da **yalnız aşan kısma** (dilimli), hedef, 1–10 kademe, oda tipi süzgeci, prim tavanı;
> taslak → yürürlükte → iptal; **aynı acentenin aynı ölçütte çakışan iki yürürlükteki kuralı olamaz** — ölçüt başına EXCLUDE;
> ilerleme özeti kolonları ham SQL'le yazılır, `updatedAt`'e dokunmaz), `AgencyBonus` (kural başına tek hak ediş; kuralın hesap
> anındaki kopyası + sonuç + durum izi CHECK'i: hesaplandı → onay bekliyor → onaylandı → ödendi), `AgencyBonusLine` (hak edişin
> dayandığı rezervasyonlar **dondurulur**: rezervasyon başına dönemdeki gece ve ciro). Uyarı türü `AGENCY_BONUS`, onay türü
> `AGENCY_BONUS` (dört göz listesinde).
>
> **Hesap** (`agency-bonus/rules.js`, birim testli): eşiğe eşit üretim kademeye ulaşır; dilimli hesapta gece ölçütünün dilimi
> "dilimdeki gece × dönemin ortalama gece geliri" ile tutara çevrilir (hangi gecenin "aşan" olduğu sırasından bağımsız); prim
> yuvarlanmış dilimlerin toplamıdır (döküm toplamı primi tutar); tavan; eksi ciro sıfır. Ters kayıt **asıl gecenin gününe** yazılır
> (dönem sonra iptal edilen gece o dönemden düşer). Zamana göre durum: doğrusal beklentiye göre önünde / yakın (%10) / gerisinde.
>
> **Akış:** dönemin son gecesi kapanınca zamanlanmış iş (30 dk) hak edişi **kendisi hesaplar**, yöneticinin ziline "onaya gönderin"
> düşer; dönem içinde kademe yükselince bir kez uyarı. Onaya gönderirken **bayatlık** denetlenir (kural hesaptan sonra değiştiyse
> ya da bugünkü üretim hesaptakinden farklıysa önce yeniden hesap). Prim doğmayan dönem kuyruğa gitmeden kapanır. Ret / süre dolumu
> (7 gün) "hesaplandı"ya döner (gerekçe görünür); onaylı ama ödenmemiş hak ediş gerekçeyle yeniden açılır (sürüm artar); muhasebe
> ödendi işaretler (gün + belge no; ileri tarih ve onaydan önce olamaz), gerekçeyle geri alır. Hak edişi onaya gitmiş kural
> değiştirilemez / iptal edilemez; dönemi uzatılan kuralın taslak hak edişi silinir. Kilit: kural → hak ediş.
>
> **API** (`/agency-bonus`): özet, kurallar (liste: evre / durum / arama / hedefe ulaşma sırası; önizleme; aç / düzenle / yürürlüğe al /
> iptal / sil / hesapla), hak edişler (rapor: durum kırılımıyla; ekran: bugünkü veriyle fark; döküm sayfalı + arama; Excel parçalı;
> onaya gönder / yeniden aç / ödendi / geri al). İzinler `agency_bonus.view` (müdür, muhasebe), `.manage` (müdür), `.pay`
> (muhasebe, müdür). Canlı kanal `agency-bonus.changed`.
>
> **Ekran:** `/acente-primleri` (özet kutuları; hedef durumu: ilerleme çubuğu kademe işaretleriyle, puan, kademe, tempo; hak ediş
> raporu), kural formu (kademe satırları, okunur kademe cümleleri, **kaydetmeden önizleme**), kural ekranı (canlı: gerçekleşen,
> eldekiyle tahmin, şu ana kadarki / tahmini prim, dilim dökümü, kademe merdiveni, aylık üretim), hak ediş ekranı (rakamlar, uyarılar,
> akış, geçmiş, rezervasyon dökümü, Excel), acente kartında "Prim ve hedef" sekmesi; onay penceresinde hak edişe bağlantı.
>
> **Ölçüm** (`scripts/perf-agency-bonus.mjs`; 550 bin rezervasyon, 3000 acente, 1803 kural, 25 bin rezervasyonlu "dev tur
> operatörü"): ilerleme işi (1202 kural, tek sorgu) 0,76 sn; liste 8–16 ms; özet 4 ms; dev acentenin kural ekranı 0,36 sn; hak
> ediş hesabı 2,4 sn (ilk sürüm 4,6–6,6 sn idi; döküm `INSERT … SELECT` ile veritabanında yazılıyor); döküm sayfası 16–150 ms;
> 25 bin satır Excel 1,6 sn (10 binlik parçalar). Plan: acente index'i + gece / folyo index'leri.
>
> **Test:** kural motoru 22 + sözleşme 12 + form 7 birim; entegrasyon 27 (üretim tanımı, süzgeç, ters kayıt, işlenmemiş gece,
> eldeki, yaşam döngüsü, çakışma + eşzamanlı yürürlüğe alma, eşzamanlı hesap, bayatlık, dört göz, ret / süre dolumu, prim yok,
> ödeme / geri alma / yeniden açma, dilimli + tavan, ilerleme özeti ve kademe uyarısı, dönem sonu işi, liste / rapor / döküm,
> önizleme, izinler, otel kapsamı, bozuk tarih 400).
>
> **Yan düzeltmeler (bu modülde bulundu):** ortak `dateField` boş / bozuk tarihte durdurucu hata (öncesinde dönem denetimi
> `toISOString`'de çöküyordu: formda doğrulama sessizce duruyor, sorguda 400 yerine 500 — modül 29, 31, 33 şemaları da
> etkileniyordu); form içindeki tipsiz düğmeler formu gönderiyordu (kontrat ekranında "Değişiklikleri at" değişikliği
> **kaydediyordu**; promosyon formunda "Vazgeç" kaydediyordu; kur satırı ekle / sil ve çamaşır "Vazgeç" formu gönderiyordu) — 17,
> 19, 29, 31, 33'te düzeltildi; modül 4 ve 6 ekranlarında aynı kalıp var (Ali'nin).
>
> **Devir:** acente carisinden prim düşümü / ödeme kaydı **modül 47**; kontrat fiyatı ve fiyat planı (28) değişse de prim folyoya
> işlenen gelirden hesaplanır; misafir sadakat puanı modül 56'dır.

### 36. Call center & satış CRM — Ali Kemal
**Gün sonu:** Telefonla gelen her talep kayıtlı; teklif gönderiliyor; takip görevleri hatırlatıyor.
- [x] Backend: Lead, CallLog, Quote tabloları + API
- [x] Backend: teklif PDF (pdfkit, gömülü Türkçe font) — e-posta: aşağıdaki dürüstlük notu
- [x] Ekran: Arama kaydı formu (arayan, telefon, talep, sonuç; FlexAI alanlarıyla)
- [x] Ekran: Fırsat panosu (yeni / teklif verildi / bekliyor / kazanıldı / kaybedildi)
- [x] Ekran: Teklif oluştur (tarih, oda, fiyat) → gönder → kabul edilince rezervasyona çevir
- [x] Ekran: Hatırlatmalar (bugün aranacaklar listesi + günde tek birleşik zil)

> **📌 Modül 36 tamamlandı (15 Kasım 2026 — Ali Kemal).** `flex-ali` dalı.
>
> **Kararlar:** **Teklifin fiyatı hazırlandığı anda kilitlenir** — gece gece anlık görüntü (`nightsSnapshot`) o anki
> sistem fiyatıyla (M28 planı + M34 onaylı çarpan dahil) yazılır; sonradan zam/indirim müşteriye verilen sözü bozmaz
> (testle kanıtlı: teklif sonrası 5× zam, kabul yine teklif toplamından). Kabulde rezervasyon bu toplamla **elle fiyat**
> olarak açılır (`priceNote: "Teklif TKF-XXXXXX"`; elle fiyat yetkisi teklife ve `sales.manage`e dayanır, ayrıca
> `reservations.price_override` istenmez — iz teklif kodundadır). **Pano sonuçları elle oynanamaz:** WON yalnız teklif
> kabulüyle (`wonReservationId` zorunlu CHECK), LOST sebep ister; kapanmış fırsat taşınamaz (saf kurallar + CHECK).
> Kabul **idempotent**: rezervasyon `requestId = quote.id` ile açılır — iki adımın (rezervasyon + işaretleme) arasında
> kopan istek tekrarında ikinci rezervasyon açılmaz.
>
> **FlexAI 2.0 hazırlığı:** `CallLog` baştan kanallı — `channel (STAFF | VOICE_AI)`, `recordingRef`, zorunlu `summary`
> (ekle-yalnız günlük; düzeltme yeni kayıtla): 101 sesli santral çağrılarını ve geri aramaları buraya yazacak; 90 grup
> değerlendirmesi teklif ekranına öneri koyacak.
>
> **Veri** (migration'lar `20261115150000_sales_crm`, `20261115151000_sales_alert_kind`): `Lead` (durum NEW→QUOTED→
> WAITING→WON/LOST; iletişim CHECK — telefon ya da e-posta; misafir kartına opsiyonel bağ M22; istenen konaklama
> alanları teklifi önceden doldurur; `followUpAt` takip), `CallLog` (ekle-yalnız), `Quote` (kod `TKF-XXXXXX` — onay
> kodu alfabesi, otel içinde tekil; durum izleri CHECK'li: gönderilmişlik, karar zamanı, kabul→rezervasyon).
> `StaffAlertKind`'a `SALES_FOLLOW_UP` eklendi. Kısıt mesajları `errors.js`'te.
>
> **Akış:** teklif DRAFT (düzenlenir, fiyat yeniden kilitlenir) → SENT (`sentAt`; fırsat NEW→QUOTED) → ACCEPTED
> (rezervasyon CONFIRMED + fırsat WON; yer yoksa sebepli red, teklif SENT kalır) / REJECTED (sebep) / EXPIRED
> (30 dk'lık süpürme işi: `validUntil` geçen gönderilmişler, olaylı). Misafir kartı: fırsat karta bağlıysa o;
> değilse ad bölünüp (son kelime soyad) iletişimle açılır (`forceNewGuest` — kabul akışı kesilmez; CRM birleştirme M22).
> Süresi dolan teklif kabul edilemez (`QUOTE_EXPIRED`); geçerlilik en fazla 60 gün.
>
> **Hatırlatma:** "bugün aranacaklar" = açık fırsatların `followUpAt ≤ iş günü` listesi (`dueOnly` süzgeci + pano
> şeridi) + süpürme işinin **günde tek birleşik zili** (`dedupeKey = sales-follow:{otel}:{gün}` — 30 dk'lık tur mükerrer
> çalmaz; zil `sales.manage` iznine, linki listeye). Arama sonucu "tekrar aranacak" fırsatın takibini aynı işlemde günceller.
>
> **PDF** (`sales/pdf.js`, pdf-writer/banket kalıbı): otel + KONAKLAMA TEKLİFİ başlığı, müşteri/dönem/oda/kişi/geçerlilik,
> gece gece tablo, toplam, not, geçerlilik metni; anlık görüntüden çizilir — sistem fiyatı değişse de belge değişmez.
>
> **Dürüstlük notu — e-posta:** teklif e-postası **bilinçli devirde**: `Notification.source` enum'una QUOTE eklemek ve
> şablon makinesine bağlamak, geçit (email-gateway) stub'ken sembolik kalırdı (M32'yle aynı durum). "Gönderildi" düğmesi
> kaydı tutar (`sentAt`), PDF indirilip elle gönderilir; geçit canlanınca kuyruğa bağlama tek iştir.
>
> **API** (`/sales`): pano özeti, fırsat listesi (durum/kaynak/arama/`dueOnly`) + dosya (aramalar + teklifler) + durum
> geçişi, arama kaydı, teklif yaşam döngüsü + PDF. Yeni izinler `sales.view` / `sales.manage` (grup "Satış CRM";
> varsayılan MANAGER + FRONT_DESK — telefonu açan resepsiyon kayıt girer). Olaylar `sales.lead.changed` /
> `sales.quote.changed` + Activity Feed Türkçe adları (bekçi test yeşil).
>
> **Ekran:** `/satis` panosu (durum sütunları — sürükle-bırak bilinçli yok, kart menüsüyle geçiş; özet şeridi + "bugün
> aranacak" süzgeci; yeni fırsat formu), `/satis/:leadId` dosyası (arama akışı + ekleme, teklif kartları: hazırla /
> düzenle / gönder / kabul [onay kodu + rezervasyon linki] / reddet / PDF indir).
>
> **Test:** kurallar 7 birim (pano geçişleri — WON elle verilemez, kapanmış taşınamaz; teklif yaşam döngüsü; kod; ad
> bölme); entegrasyon 5 (`sales.integration.test.js`): yaşam döngüsü + özet + LOST sebebi, arama + takip, **fiyat
> kilidi + kabul → CONFIRMED rezervasyon (elle fiyat, teklif kodu gerekçeli) + WON + misafir kartı**, geçersiz
> geçişler + kapanmış fırsata teklif reddi, süpürme (süre doldurma + tek birleşik zil). PDF smoke (21 KB geçerli belge).
>
> **Devir:** Teklif e-postası (geçit canlanınca `NotificationSource.QUOTE` + şablon), 101 sesli santralin `CallLog`
> yazması (alanlar hazır), 90'ın teklif önerisi, kaynak/temsilci bazlı dönüşüm raporu (veri `source`/`createdBy`/
> `lostReason`'da birikmekte).

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** `CallLog`'a kanal (PERSONEL / SESLİ AI), kayıt referansı ve özet alanı düşün:
> 101 (sesli santral) çağrılarını ve geri arama görevlerini buraya yazacak. 90 grup değerlendirmesi teklif ekranına öneri koyacak.

### 37. Satış projeleri & banket / etkinlik — arkadaşın
**Gün sonu:** Düğün, toplantı gibi etkinlikler salon takviminde; teklif → sözleşme → fatura akışı çalışıyor.
- [x] Backend: Venue, Event, EventItem tabloları + API
- [x] Ekran: Salon tanımları (kapasite, düzen tipleri, saatlik/günlük fiyat)
- [x] Ekran: Etkinlik takvimi (salon × tarih)
- [x] Ekran: Etkinlik dosyası (müşteri, tarih, salon, kişi, düzen, ekipman, menü linki (43), fiyat) — menü bağı modül 43'te (aşağıda)
- [x] Ekran: Teklif → sözleşme (PDF) → depozito → fatura (16'ya bağlanır) — "faturaya hazır" + proforma; resmî fatura 16 / 49

> **📌 Modül 37 tamamlandı (17 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı, 16 Ekim 2026):** etkinliğin **kendi hesabı** (folyo yok) ve ödemeleri kasada "Etkinlik" kaynağıyla; büyük
> tahsilat / iade / hatalı girişin iptali onay kuyruğundan, **dört göz** (onay türü `EVENT_PAYMENT`); PDF **sunucuda** (pdfkit +
> gömülü DejaVu); **sıralı opsiyon** (aynı saatte önce tutan 1. opsiyon, yalnız 1. kesinleşir, opsiyon günü geçince düşer);
> fatura tarafı **"faturaya hazır" + proforma**, resmî fatura 16 / 49'da.
>
> **Veri** (migration `20261016090000_banquet_events` + `20261017090000_banquet_same_event_holds` + `20261017100000_banquet_hold_window_index`):
> `Venue` (iki seviyeli **bölünebilir salon**: bütün → parçalar; düzen başına kapasite `VenueCapacity`; saatlik / yarım / tam gün
> fiyatı; kurulum / söküm dakikası), `EventEquipment` (stoklu), `EventClient`, `EventSettings` (opsiyon süresi, teklif geçerliliği,
> depozito %, imzalı sözleşme şartı, iptal kademeleri, sözleşme şartları), `Event` (talep → opsiyon → kesin → gerçekleşti; iptal /
> kayıp; durum izi CHECK'i), `EventSession` (salon, düzen, kişi, otelin duvar saatiyle girilen başlangıç / bitiş), `EventVenueHold`
> (oturumun **atomik salon parçası** başına tutma, kurulum / söküm dahil; **kesin tutmalar farklı etkinlikler arasında çakışamaz** —
> EXCLUDE, aynı etkinliğin arka arkaya oturumları serbest), `EventItem` (kişi başı / adetli, indirim, vergi kategorisi; tutarlar
> folyonun vergi motoruyla), `EventInstallment`, `EventPayment` (tahsilat +, iade −, iptal kaydı; tekrar gönderim anahtarı),
> `EventDocument` (teklif / sözleşme / proforma: anlık görüntü + PDF, türe göre tek güncel sürüm — kısmi tekil index), `EventSequence`
> (ETK / TKL / SZL / PRF-yıl-sıra; sürümler "TKL-2026-0007/2"). Uyarı türü `BANQUET`.
>
> **Kurallar** (`banquet/rules.js` + sözleşme, birim testli): salon kira önerisi (saat / yarım gün / gün, en ucuzu), atomik parça,
> sıra (kesin hep önde; eşit anda kimlik), ekipman tepe kullanımı (süpürme çizgisi), faturalanacak kişi = kesinleşmeden garanti
> (yoksa tahmin), gerçekleşince en çok (garanti, gerçekleşen); iptal kademesi **alt sınır** ("en az N gün kala"; politika 0 günü
> içermek zorunda — yoksa son günler bedelsiz kalıyordu); ödeme planı dağıtımı ve önerisi; tahsilat / iade kuralı (kapanmış
> dosyada kalan borçtan fazlası alınmaz ve yalnızca borcun üstündeki fazla iade edilir, alınmamış para iade edilmez, kaybedilen
> dosya borçsuz); belge kuralları (teklif satışta,
> sözleşme kesine kadar, proforma borç kesinleşince; karar günü; teklif geçerliliği).
>
> **Akış ve eşzamanlılık:** kilit sırası etkinlik → salon → ekipman. Kesinleştirme ve kesin dosyanın oturum değişikliği rezerve
> edilen salonu + atomik parçalarını kilitler, salon tanımını **kilitten sonra** yeniden okur (kapasite / pasiflik yarışı yok); sıra,
> kapasite, stok, imzalı sözleşme kilit altında denetlenir, son savunma veritabanı kısıtıdır. Salon / ekipman güncellemesi aynı
> kilitleri alır; stok, ileri tarihli kesin ayrımların altına düşürülemez. Opsiyon bırakılınca / düşünce / dosya iptal ya da kaybedilince
> sırası yükselen opsiyonun sorumlusuna, kesinleşen salonda bekleyenlere zil düşer. Tahsilat sürüm damgasını ilerletmez (açık
> formlar bozulmaz). Zamanlanmış iş (15 dk): otelin iş günüyle opsiyon dolumu (kilit altında yeniden bakar), opsiyonun son günü,
> gecikmiş taksit (günde bir), kapatılmamış kesin etkinlik hatırlatması.
>
> **API** (`/banquet`): özet, takvim (≤ 31 gün), salon uygunluğu (kim tutuyor, kaçıncı opsiyon olur, kira önerisi), salon /
> ekipman / müşteri / politika, etkinlik (liste: durum / tür / tarih / arama / benim; ekran), oturum, kalemler, ödeme planı (+ öneri),
> durum geçişleri, ödemeler (imleçli; tahsilat / iade / iptal isteği), belgeler (üret / karar / PDF). Kasa (17): özet ve hareketler
> folyo + etkinlik birleşik (aynı imleç), kaynak süzgeci. İzinler `banquet.view` (müdür, ön büro, muhasebe, F&B), `.manage`,
> `.setup` (müdür), `.payment` (müdür, ön büro, muhasebe). Canlı kanal `banquet.changed`; etkinlik ödemesi kasa kanalını da tazeler.
>
> **Ekran:** `/etkinlikler` (özet kutuları, dosya listesi), salon takvimi (salon × gün, kesin / 1. opsiyon / sırada renkleri, bütün
> salon parçalarında da görünür), yeni dosya (müşteri ara / yeni müşteri), dosya ekranı: genel, program (uygunluk önizlemeli
> oturum diyaloğu), fiyat kalemleri (tablo düzenleyici, kuruş hassasiyetli önizleme), ödemeler (plan + satırlar + tahsilat / iade /
> hatalı giriş), belgeler (üret, kabul / ret / imza, PDF); salon ve tanımlar (salonlar, ekipman, müşteriler, politika — kademe
> aralıkları okunur). Kasa ekranında etkinlik satırları ve bağlantılar; onay penceresinde etkinlik ödemesine bağlantı.
>
> **Ölçüm** (`scripts/perf-banquet.mjs`; 56 atomik salon, 34.963 etkinlik, 38.763 oturum, 36.582 tutma, 209.778 kalem, 46.199
> ödeme, 20.000 müşteri): liste 26–84 ms (derin sayfa 500 dahil), etkinlik ekranı 10–29 ms, takvim 7 gün 16 ms / 31 gün 53 ms,
> uygunluk 7 ms, özet 86–97 ms, gecikmiş taksit 44 ms, kasa özeti / hareketleri < 10 ms, dosya → oturum → kalem → opsiyon → kesin
> 0,7–1,5 sn (beş işlem), iş turu 200 opsiyon dolumu 6,9 sn. Takvim sorgusu sıralı tarıyordu → `(hotelId, endAt)` index'i (geçmiş
> birikse de tarama gelecek ufkuyla sınırlı).
>
> **Test:** kurallar 26 + PDF 3 + sözleşme 9 + form 5 birim; entegrasyon 16 (yaşam döngüsü ve tutarlar, garanti altı gerçekleşme,
> sıralı opsiyon + haberler, bölünebilir salon, kurulum / söküm aralığı, aynı etkinliğin arka arkaya oturumları, eşzamanlı dört
> kesinleştirme tek kazanan, kapasite / düzen / pasif salon, ekipman stoğu ve stok düşürme, opsiyon dolumu işi, gecikmiş taksit,
> ödemeler + dört göz + iade sınırı + iptal kaydı + tekrar gönderim + kasa birleşimi ve imleci, iptal bedeli kopyası + iade uyarısı
> + bedelli proforma, belgeler: sürüm / kabul / imzasız kesinleşmeme / eşzamanlı üretim / PDF ve izin, sürüm denetimi, izinler ve
> otel kapsamı).
>
> **Yan düzeltmeler:** `ValidationError` artık `{ fields: {...} }` ayrıntısını da formun alanlarına bağlıyor (modül 35'in alan
> hataları da yalnızca bildirimde kalıyordu).
>
> **Devir:** menü bağı **modül 43** (EventMenu etkinliğe bağlanınca kişi başı menü kalemi menüden gelir; bugün kalem serbest
> metin); resmî fatura **16 / 49** (proforma ve "faturaya hazır" sayısı hazır); etkinlik carisi / alacak takibi ön muhasebe (47).

---

## 5. F&B / POS

### 38. Menü & reçete — Ali Kemal
**Gün sonu:** Restoran menüsü ve her ürünün reçetesi tanımlı; ürün maliyeti otomatik hesaplanıyor.
- [x] Backend: MenuCategory, MenuItem, Recipe, RecipeLine tabloları + API — **MenuCategory / MenuItem + API modül 39'da yapıldı** (aşağıdaki not); **Recipe / RecipeLine + API modül 43'te yapıldı** (aşağıdaki not)
- [x] Backend: maliyet hesabı (reçete satırları × stok birim maliyeti) — **modül 43'te yapıldı** (malzeme kartının birim maliyetiyle; 44 hareketli ortalamayı yazar)
- [x] Ekran: Menü grupları ve ürünler (ad, fiyat, KDV, görsel, aktif) — **görsel dışında modül 39'da yapıldı** (`/pos/tanimlar`); **görsel 2 Aralık 2026'da eklendi** (aşağıdaki not)
- [x] Ekran: Reçete editörü (ürün → malzeme + miktar + birim) — **modül 43'te yapıldı** (`/mutfak`)
- [x] Ekran: Maliyet / kâr marjı tablosu — **modül 43'te yapıldı** (reçete listesi, "yalnız menü ürünleri")
- [x] Ekran: QR menü için public JSON çıktısı (53 kullanır) — **2 Aralık 2026** (aşağıdaki not)

> **📌 Ali'ye not (modül 39, 20 Ekim 2026 — Ahmet):** kullanıcı kararıyla 38'in **menü kısmı** POS'la birlikte yapıldı:
> `MenuCategory` (ad, sıra, aktif, satıldığı satış noktaları — boşsa her yer) ve `MenuItem` (grup, kod, ad, açıklama, **vergi dahil**
> fiyat, vergi kategorisi, mutfak istasyonu HOT / COLD / BAR / PASTRY / NONE, aktif, sıra, "tükendi"); API `/pos/menu/categories`,
> `/pos/menu/items` (+ `/sold-out`), tanım ekranı `/pos/tanimlar`, izin `pos.setup`. Silme yok (satılan ürün pasife alınır; adisyon
> kalemi gönderildiği anki ad / fiyat / vergi / istasyonu kopyalar). **Sende kalan:** Recipe / RecipeLine, maliyet ve kâr marjı,
> ürün görseli, QR menü JSON'u — `MenuItem`'a bağlanabilir. Stok düşümü için POS `fnb.order.paid` yayınlıyor (modül 39 notu).
>
> **📌 Ali'ye not (modül 43, 27 Ekim 2026 — Ahmet):** kullanıcı kararıyla 38'in **reçete kısmı** (Recipe / RecipeLine, maliyet, reçete
> editörü, maliyet / kâr marjı tablosu) ve 44'ün **yalın stok kartı** (`StockItem`: kod, ad, grup, stok birimi, birim maliyet, alerjen)
> banket F&B ile birlikte yapıldı (modül 43 notu). Reçete satırı malzeme ya da ara reçete, fire yüzdeli; reçete restoran ürününe
> (`Recipe.menuItemId`) bağlanır. **Sende kalan:** ürün görseli, QR menü JSON'u; 44'te depo / hareket / sayım ve hareketli ortalama
> maliyetin `StockItem.unitCost`'u güncellemesi, `fnb.order.paid` ile reçeteden stok düşümü.

> **📌 Not (2 Aralık 2026 — modül 38 tamamlandı):** kalan iki madde yapıldı.
> **Ürün görseli:** ürün başına tek görsel (`MenuItem.image*` alanları, CHECK kuralıyla birlikte dolu / boş; migration
> `20261202090000_menu_image_public_menu`). Kayıp eşya fotoğrafının kalıbı: tarayıcı küçültür (1280 px / 800 KB + 480 px
> önizleme, EXIF düşer), sunucu imzadan JPEG / WebP doğrular, önce dosya sonra kayıt, kayıt yazılamazsa dosya silinir; değiştirince
> **yeni görsel kimliği** (eski dosya commit'ten sonra silinir). Personel: `POST / DELETE / GET /pos/menu/items/:id/image`
> (`pos.setup`; okuma `pos.setup` ya da `pos.operate`), `/pos/tanimlar` ürün formunda yükle / değiştir / kaldır, listede küçük görsel.
> **QR menü:** `PosSettings.publicMenuEnabled` (varsayılan kapalı). `GET /public/menu/:hotelCode?outlet=<kod>` oturumsuz JSON
> (otel adı, para birimi, salon noktaları, POS gibi süzülen gruplar; ürün: ad, açıklama, vergi dahil fiyat, tükendi, görsel
> adresleri, reçeteden alerjen — reçete yoksa `null`; kod / maliyet / istasyon / vergi kategorisi yok; kapalıyken 404, 60 sn
> önbellek + ETag, CORS `*`), `GET /public/menu/images/:imageId?size=thumb` (yalnız satıştaki ürünün güncel görseli; 1 yıl
> değişmez önbellek). Misafir kapsamında, IP başına sınır + ortak IP tavanı. Misafir uygulamasında `/misafir/menu/:kod?nokta=`
> sayfası (4 dil, alerjen adları), oda servisi sayfasında da görsel; politika bölümünde **QR menü** kartı (bağlantı, QR, masa
> kartı). Testler: `pos/menu-public-rules.test.js`, `pos/menu-public.integration.test.js`, `contracts/menu-public.test.js`.

### 39. Restoran POS — arkadaşın
**Gün sonu:** Garson masayı açıp sipariş giriyor, adisyon kapatıyor, ödeme alıyor veya odaya yazıyor.
- [x] Backend: Table, Order, OrderLine, Check tabloları + API
- [x] Backend: adisyon bölme / ikram / indirim servisleri; "odaya yaz" → `fnb.order.charged`
- [x] Ekran: Masa planı (salon seçimi, masa kutuları: boş / dolu / hesap istiyor)
- [x] Ekran: Sipariş ekranı (dokunmatik; ürün grupları, adet, not, gönder)
- [x] Ekran: Adisyon (kalemler, böl, ikram, indirim, kapat)
- [x] Ekran: Ödeme (nakit / kart / odaya yaz; oda seçimi)
- [x] Ekran: Garson vardiya raporu
- [x] Aktör: fnb-worker paketi (`order.placed` → mutfak; `order.paid` → stok düşümü event'i; `fnb.order.charged` → billing-worker folyo kalemi) — **kullanıcı kararı:** olaylar yayında (`fnb.order.placed`, `fnb.order.paid`; `fnb.order.charged` billing-worker'da işleniyor); paket tüketicileriyle (40 KDS, 44 stok) kurulacak — **2 Aralık 2026** (aşağıdaki not)

> **📌 Not (2 Aralık 2026 — modül 39'un aktör maddesi tamamlandı, Ali Kemal).** `hotel/workers/fnb-worker` ("Restoran aktörü",
> BaseWorker; servis dışarıdan, birim + sahte bus testli; kayıt `lib/actors.js`, panelde açılıp kapanır, manuel görev modülü
> **"Restoran"** → `pos.operate`). **Karar — kim neyi işler (çift işlem yok):** (1) `fnb.order.placed` → **dinlenmez**: mutfak fişi
> turun kendisidir (`PosOrder` NEW, POS aynı transaction'da yazar), KDS (40) onu okur, olay yalnız `kitchen.changed` kanalını
> tazeler; fişi olaydan sonra aktörle açmak gecikme + kayıp fiş riski olurdu. (2) `fnb.order.paid` → **inventory-worker'ın** (44,
> son yayın esaslı düşüm) — fnb-worker dinlemez; 74'ün yazarkasa (mali fiş) kuralı geldiğinde buraya eklenir. (3)
> `fnb.order.charged` → **billing-worker** (folyo kalemi, olay kimliği anahtarlı) — doğrulandı, dokunulmadı. **fnb-worker'ın işi:**
> `fnb.online_order.paid` (42'nin public sayfası, Sanal POS ödemesi doğrulandı) → `releasePaidOnlineOrder`: paket noktasının
> vardiyasında adisyon + tur + aynı numaralı paket sipariş + `VIRTUAL_POS` ön ödeme; sipariş bu arada iptal edildiyse mutfağa
> göndermez, iade için kritik zil. İş kuralı hatası (vardiya yok, toplam tutmadı — 4xx) tekrar denenmez → "Restoran" görevi;
> kapalıyken de görev + panoda "Mutfağa gönder". Olay kimliği (`ProcessedEvent`) + siparişin durumu (RELEASED ise aynı sonuç) ile
> idempotent. Test: `fnb-worker.test.js` (7: manifest, iş, iptal edilmişe ödeme, iş kuralı hatası → görev, geçici hata → yeniden
> deneme, kapalı → görev, sahte bus + aynı olay kimliği tek iş). Kılavuz: 02 (aktör listesi), 21 (online sipariş).

> **📌 Modül 39 tamamlandı (20 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı):** 38'in menü kısmı burada (yukarıdaki not); adisyonun **kendi ödemesi** (`PosPayment`, kasada "Restoran"
> kaynağı, parayı alan garsonun vardiya kasasına); ikram / iptal / indirim **şef garson yetkisi + gerekçe**, politikadaki eşiğe eşit
> ya da üstü **dört göz** (onay türü `POS_ADJUSTMENT`); büyük tahsilat ve hatalı girişin iptali dört göz (`POS_PAYMENT`); **vardiya
> aç / kapat + nakit sayımı**; fnb-worker paketi 40 / 44 ile (olaylar şimdi).
>
> **Veri** (migration `20261018090000_restaurant_pos`): `PosOutlet` (odaya yaz açık / kapalı), `PosTable` (bölüm, kişi), `MenuCategory`,
> `MenuItem` (trigram ad araması), `PosSettings` (onay eşiği, kasa farkı uyarısı), `PosShift` (avans, beklenen / sayılan nakit,
> fark; bir garsona tek açık vardiya — kısmi tekil index), `PosCheck` (ADS-yıl-sıra; toplamlar, vergi, alınan, odaya yazılan;
> durum izi CHECK'i: kapanmışta alınan + odaya = toplam), `PosOrder` (sipariş turu, mutfak durumu 40 için `NEW`), `PosOrderLine`
> (anlık ad / fiyat / vergi / istasyon, iptal + ikram adedi, kapanış iş günü), `PosAdjustment` (ikram / iptal + zayi / indirim; onay
> izi), `PosPayment` (nakit / kart; iptal kaydı asıl satırın tersi), `PosRoomCharge` (konaklama, olay kimliği), `PosSequence`.
> Uyarı türü `POS`; izinler `pos.operate` (garson; F&B rolü), `pos.supervise` (şef garson), `pos.setup`, `pos.report` (muhasebe).
>
> **Kurallar** (`pos/rules.js`, birim testli): kalem tutarı (iptal / ikram düşülür), indirim (yüzde kuruşa, tutar ara toplamı aşmaz)
> vergi kategorilerine **kuruş kuruş** dağıtılır, vergi **kategori başına** folyonun motoruyla (dahil + hariç); **odaya yaz kalemleri**
> kategori başına brüt — folyo aynı motorla toplamı **birebir** bulur; hariç vergi (servis) kuruşu yüzünden yazılamayan tutar
> reddedilir ve en yakın iki tutar önerilir. Bölme planı (serbest adet, onay bekleyen kalem taşınmaz), vardiya kasası (avans +
> işlenmiş nakit − iptal), fark uyarısı, hesap bölüşme (kişi başı).
>
> **Akış ve eşzamanlılık:** kilit sırası vardiya → adisyon → rezervasyon. Adisyon açma, ödeme, devir, yeniden açma vardiyayı
> **paylaşımlı**, kapanış **özel** kilitler (sayım sırasında kasaya para girmez). İstek kimliği (`requestId`) adisyon, sipariş turu,
> ödeme ve odaya yazmanın anahtarı: çift dokunuş / ağ tekrarı ikinci kayıt açmaz (eşzamanlı aynı istek de). Ödeme sürüm damgasını
> ilerletmez (aynı anda sipariş giren garsonun ekranı bozulmaz). Onay bekleyen düzeltme varken ödeme alınmaz; bekleyen ödeme varken
> toplam değişmez; bekleyen iş varken adisyon kapanmaz, vardiya kapanmaz. Onaylanan düzeltme ödemeyi aşacaksa uygulanmaz (isteyene
> "uygulanamadı"). Yeniden açma: aynı iş günü, vardiya açık, odaya yazılmamış. Birleştirmede turlar devam numarasıyla taşınır.
> Zamanlanmış iş (15 dk): 16 saati geçen vardiya, 8 saati geçen adisyon → şef garsona bir kez.
>
> **Olaylar:** ekran kanalı `pos.changed` (`pos.*`); iş olayları **`fnb.order.placed`** (tur gönderildi: nokta, masa, kişi, garson,
> kalem kimliği / ad / adet / istasyon / not — 40 KDS ve fnb-worker için) ve **`fnb.order.paid`** (adisyon kapandı: ürün başına
> satılan / ikram / zayi adet — 44 stok düşümü için; yeniden açılıp kapanırsa yeniden yayınlanır, tüketici son yayını esas alır);
> odaya yaz **`fnb.order.charged`** (billing-worker kalemleri vergi kategorisiyle işler — dış harcama kalemine isteğe bağlı
> `taxCategory` eklendi, minibar / çamaşır etkilenmez).
>
> **API** (`/pos`): terminal (tek çağrı), masa planı, adisyon (liste: durum / nokta / garson / kapanış günü / numara ya da masa
> araması; ekran; aç, kişi / not, tur, hesap iste, düzeltme, böl, taşı, birleştir, devret, kapat, boş iptal, yeniden aç), ödeme ve
> iptal isteği, içerideki misafir araması, odaya yaz, vardiya (aç, benim, açık garsonlar, liste, ekran, kapat, rapor), satış raporu
> (≤ 31 gün), tanımlar. Kasa (17) üç kaynak: folyo + etkinlik + **restoran** (özet, bekleyenler, imleçli hareketler).
>
> **Ekran:** `/pos/masalar` (vardiya çubuğu, satış noktası, bölüm bölüm masa kutuları: boş / dolu / hesap istiyor, süre, tutar;
> masasız adisyonlar), adisyon ekranı `/pos/adisyon/:id` (dokunmatik menü + arama + sepet + not + gönder; turlar ve kalemler,
> kalem başına ikram / iptal + zayi; indirim; toplam ve vergi dökümü; ödeme: nakit / kart, kişi başı, hızlı nakit, para üstü; odaya
> yaz: oda / soyadı araması, yuvarlama önerisi; böl / taşı / birleştir / devret; hesap fişi ve tur başına mutfak fişi — **bilgi
> fişi**, mali ÖKC entegrasyonu kapsam dışı), adisyonlar, vardiyalar + vardiya ekranı (kasa, kapanış, fark önizlemesi, rapor,
> yazdırılabilir vardiya fişi), satış raporu, menü ve tanımlar. Kasa ekranında "Restoran" kaynağı; onay penceresinden adisyona geçiş.
>
> **Ölçüm** (`scripts/perf-pos.mjs`; 6 nokta, 420 masa, 600 ürün, ~587.000 adisyon, 1,76 milyon kalem, 300 açık adisyon): terminal
> 25 ms, masa planı 11 ms, adisyon ekranı 11 ms, liste 53–67 ms (derin sayfa 2000 dahil), numara araması 12 ms, masa adıyla arama
> 24 ms, vardiya raporu 13 ms, satış raporu 1 gün 7 ms / 31 gün 133 ms, kasa < 15 ms, aç → 20 kalem → böl → öde 384 ms. Bulunup
> düzeltilen: numara araması masa adıyla OR'lanınca tarih index'iyle bütün geçmişi tarıyordu (1,1 sn) → eşleşme kümesi ayrı
> (MATERIALIZED) + `(tableId, openedAt)` index'i; ürün kırılımı kalem tablosunu baştan sona okuyordu (616 ms) → kalemde kapanış iş
> günü + `(hotelId, businessDate)` index'i.
>
> **Test:** kurallar 16 + sözleşme 10 + ön yüz (sepet / fiş) 10 birim; entegrasyon 12 (tanımlar, vardiyasız işlem yok + tek açık
> vardiya + çift dokunuşta tek adisyon / tur, fiyat kopyası, masa durumu, arama; düzeltme eşik altı / dört göz / red / indirimin yerine
> geçmesi / ödemeyi aşan; ödeme kısmi / fazla / tekrar / eşzamanlı iki tam ödeme tek kazanan / sürüm / büyük ödeme onayı; ödeme
> iptali + yeniden açma; odaya yaz → folyo birebir, kapalı nokta, çıkmış misafir, yuvarlama önerisi; böl / taşı / birleştir / devir;
> vardiya kapanışı + fark uyarısı + rapor + kasa birleşimi + satış raporu + iş olayları; zamanlanmış iş; izinler ve otel kapsamı).
>
> **Yan düzeltmeler:** olay kataloğunda `staff.alert.raised` türlerine `POS` (eksik kalsa uyarı yazan işlem düşerdi); rapor
> tarih alanı takvimde olmayan günü ("2026-02-31") reddediyor.
>
> **Devir:** fnb-worker paketi 40 (KDS; `PosOrder.status` NEW → … ve `fnb.order.placed`) ve 44 (stok; `fnb.order.paid`) ile; reçete /
> maliyet 38; oda servisi 41 (`fnb.order.charged` ve POS servisleri hazır); mali fiş / ÖKC entegrasyonu yasal entegrasyonlarda.

### 40. Mutfak ekranı (KDS) — Ali Kemal
**Gün sonu:** Mutfaktaki tablette siparişler sırayla görünüyor, süre sayıyor, "hazır" deyince garsona haber gidiyor.
- [x] Backend: Order durum geçişleri (NEW → PREPARING → READY → SERVED), istasyon alanı
- [x] Backend: socket kanalı `kitchen`
- [x] Ekran: Sipariş kartları (masa, kalemler, geçen süre; renk: yeni / hazırlanıyor / gecikti)
- [x] Ekran: Kart butonları (Başla / Hazır), istasyon filtresi (sıcak / soğuk / bar)
- [x] Ekran: Garson tarafında "hazır" bildirimi

> **📌 Ali için not (41'den, Ahmet):** oda servisi turları da `fnb.order.placed` ile gelir; yükte yeni, isteğe bağlı iki alan var:
> `roomNumber` (teslim edilecek oda) ve `deliverAt` (istenen teslim anı; hemen ise boş) — kartta "Oda 412 · 07:30" gösterilebilir.
> Oda servisi siparişinin adımı (`pos/room-service.js` → `advanceOrder`) adisyonun turlarını **yalnızca ileri** taşır
> (`NEW → PREPARING → READY`, teslimde `SERVED`); KDS de ilerletirse çakışmaz. İptal edilen oda servisi siparişinin kalemleri iptal
> düzeltmesiyle düşer, tur durumu değişmez — KDS tamamen iptal edilmiş turu göstermemeli. Tepsi ücreti kalemi istasyonu `NONE`
> (mutfağa gitmez). Planlı (kahvaltı) sipariş zamanı gelene kadar **tur yazılmaz**; mutfak ekranı yalnızca düşmüş turu görür.

> **📌 Modül 40 tamamlandı (16 Kasım 2026 — Ali Kemal).**
>
> **Veri:** yeni tablo / migration yok — M39'un tur modeli (`PosOrder.status`, kalem `station`) ve mevcut pano indeksi
> (`[hotelId, outletId, status, sentAt]`). Pano: açık adisyonların servis edilmemiş turları, en eski önde (üst sınır 300);
> kalemde iptal düşülür, `NONE` (tepsi ücreti) ve tamamen iptal edilmiş tur görünmez.
>
> **Kurallar** (`pos/kitchen.js`): yalnız ileri; sürümle (iki tablet aynı kartta → bayat yazım); kapanmış adisyonda yok.
> Salonda "hazır" → adisyonun garsonunun **ziline** (`POS`, adisyon başına tek uyarıda toplanır; hesabı kapatılmış garsona zil
> yok). **Oda servisi turu:** KDS'de SERVED yok (teslim oda servisi panosunun); `RoomServiceOrder` aynı yalnız-ileri kuralla ve
> **adım damgalarıyla** (`preparingAt` / `readyAt` — durum izi CHECK'i) senkronlanır; sipariş ancak mutfakta bekleyen (görünür
> kalemli) başka tur kalmayınca "hazır" olur; yoldakine dokunulmaz. Kilit sırası M41 ile aynı (sipariş → tur).
>
> **Olay / kanal:** `fnb.order.status_changed` (yük: tur, durum, masa / oda); `kitchen.changed` kanalı = `fnb.order.placed` +
> `fnb.order.status_changed` + `pos.check.changed`; POS kanalı da `fnb.order.status_changed`'i dinler (adisyon ekranı).
>
> **API:** `GET /pos/kitchen/board?outletId&station`, `POST /pos/kitchen/orders/:id/advance` (`pos.operate` — mutfak tableti
> garsonla aynı izinle girer). **Ekran:** `/pos/mutfak-ekrani` (kabuksuz tam genişlik; süzgeçler adres çubuğunda), kart rengi
> 10 dk sarı / 20 dk kırmızı / hazır yeşil, "Başla / Hazır / Servis edildi". Adisyon ekranında her turun mutfak durumu rozeti
> ve hazır turda garsona "Servis edildi". Testler: entegrasyon 10 (pano, geçişler, zil, bayat sürüm, oda servisi senkronu,
> çok turlu oda servisi), saf kurallar 6 (`lib/kds.test.js`).

### 41. Oda servisi — arkadaşın
**Gün sonu:** Odaya sipariş giriliyor, mutfağa düşüyor, teslim edilince folyoya yazılıyor.
- [x] Backend: Order'a `roomId` + teslim durumu; `fnb.order.charged` → folyo
- [x] Ekran: Oda servisi sipariş formu (oda, ürünler, not, teslim saati)
- [x] Ekran: Teslim listesi (hazır siparişler, teslim edildi)
- [x] Misafir tarafı: QR menüden sipariş (53 ile birleşir) — **kullanıcı kararı:** imzalı bağlantı, QR, misafir uçları ve sözleşme
  burada; misafirin gördüğü sayfa 53'te

> **📌 Modül 41 tamamlandı (27 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı):** sipariş başına **sabit tepsi ücreti** (politika; 0 = yok; adisyonda ayrı "Oda servisi ücreti" kalemi,
> vergisi FNB, şef garson ikram edebilir); teslimde varsayılan **odaya yaz**, misafir isterse **kapıda nakit / kart** (götürenin
> kasasına, bölünebilir); misafir QR: **uç + sözleşme şimdi, sayfa 53'te**; ek kapsam: **tepsi toplama takibi**, **istekten
> siparişe** (modül 7), **kahvaltı kartı** (ileri saatli toplu sipariş + hazırlık listesi). QR görseli için kütüphane:
> `qrcode-generator` (MIT, bağımlılıksız; bağımsız çözümleyiciyle — jsQR — gerçek uzunlukta bağlantı okundu).
>
> **Veri** (migration `20261025090000_room_service`): `PosOutlet.kind` (salon / **oda servisi** — masasız, odaya yazmaya açık;
> CHECK), `MenuItem.system` + gizli sistem grubu (tepsi ücreti; tanım ekranında ve terminalde görünmez, düzenlenmez), politika
> alanları (tepsi ücreti, teslim hedefi, hazırlık payı, tepsi uyarısı, misafir siparişi açık mı), **`RoomServiceOrder`** (OS-yıl-sıra;
> kaynak personel / misafir QR / misafir isteği; durum REQUESTED → SCHEDULED → RECEIVED → PREPARING → READY → ON_THE_WAY →
> DELIVERED, CANCELLED / REJECTED; adisyon 1:1; kalem kopyası JSON; teslim hedefi; adım damgaları ve götüren; tepsi; uyarı damgaları;
> durum izi CHECK'leri), **`RoomServiceLink`** (konaklama + oda, rastgele değer; konaklamada tek geçerli bağlantı — kısmi tekil
> index). İstek başına aynı anda tek bitmemiş sipariş (kısmi tekil index; teslimden sonra yeniden açılan istek yeniden çevrilir). İndeksler: pano (durum + hedef), planlı (durum + düşme anı), hazırlık
> (teslim anı), tepsi (kısmi), geçmiş (tarih), oda numarası, numara ve misafir adı (trigram).
>
> **Kurallar** (contracts `room-service.js` + `pos/room-service-rules.js`, birim testli): geçişler (mutfak adımları atlanabilir, yoldan
> hazıra geri), zamanlama (hemen: düşüş + hedef; ileri saatli: teslim − hazırlık payında düşer, o an geçmişse hemen), istenen anın
> sınırları (≥ 10 dk, ≤ 3 gün, çıkış gününden sonra değil), süreler (mutfak / bekleme / yol / toplam, zamanında mı), **tepsi takibi
> 24 saatlik pencere** (sonrası oda temizliğiyle toplanmış sayılır; liste sonsuza büyümez), kapı ödemesi planı (fazla / ödenmemiş
> kalan reddedilir), planlı siparişin düşeceği vardiya (girenin, yoksa oda servisi noktasının en erken açılmış vardiyası), hazırlık
> listesi (15 dk aralık, ürün toplamı; notlu kalem ayrı). Saatler formda **otelin duvar saati** (tarayıcının dilimi yanlışsa kayma yok).
>
> **Akış ve eşzamanlılık:** kilit sırası vardiya → adisyon → sipariş → rezervasyon → istek / bağlantı (`locks.js`). Mutfağa düşüş
> (hemen sipariş, kabul, planlının zamanı) masasız adisyon + tur + tepsi ücreti kalemi açar; restoranın tur yazımı ortak çekirdeğe
> alındı (`addOrderRound`), ödeme / odaya yaz da (`takePayment`, `postRoomCharge`). **Teslim tek transaction:** kapı ödemeleri +
> kalanın odaya yazılması + adisyonun kapanması + turların servis edildisi + isteğin tamamlanması. Teslimden önce adisyon ekranında
> ödeme / odaya yaz / kapat yok; oda servisi adisyonu bölünmez, taşınmaz, birleşmez (`room-service-guards.js`); tur eklenebilir (hazır
> sipariş mutfağa döner, yoldakine eklenmez). İptal: mutfak başladıysa şef garson ve zayi; planlı adisyonsuz. Kabulde kalemler
> değiştirilebilir (tükenen ürün), misafir sipariş verdikten sonra oda değiştirdiyse düşüşte **şimdiki oda** yazılır. Personel
> işlemleri sürümle; istek kimliğiyle çift dokunuşta tek kayıt (teslim dahil). Dakikalık iş: zamanı gelen planlıyı düşürür (vardiya
> yoksa bir kez uyarı), konaklaması bitenin mutfağa düşmemişini iptal eder / mutfaktaki için uyarı, 5 dk kabul bekleyen misafir
> siparişi, gecikme, toplanmayan tepsi — her sipariş her uyarıyı bir kez alır (damga ham SQL'le: ekrandaki sürüm bozulmaz).
>
> **Misafir QR:** bağlantı `/misafir/oda-servisi/<kimlik>.<imza>` — imza JWT sırrından türetilen anahtarla HMAC (veritabanı okunsa da
> üretilemez); yenileme / iptal eskisini öldürür; **oda değişince ve çıkışta kendiliğinden geçersiz**. Uçlar oturumsuz
> (`/public/room-service/:token` menü, `/orders` durum, `POST /orders` sipariş, `POST /orders/:id/cancel` kabulden önce iptal); IP başına
> hız sınırı (dakikada menü 60, durum 120, yazma 10), önbelleksiz, yönlendirmede belirteç sızmaz; misafir siparişi politikada açıksa,
> konaklamada en fazla 3 açık, kabul bekler; kimse kabul etmezse teslim hedefini 30 dk aşınca kendiliğinden reddedilir (misafir
> "zamanında kabul edilemedi; oda servisini arayın" görür, şef garsona bilgi). İşlem kaydına "misafir · oda …" yazılır. Personelin
> zili: yeni misafir siparişi.
>
> **Olaylar:** ekran `pos.room_service.changed` (`pos.changed` kanalı); mutfak `fnb.order.placed` (+ `roomNumber`, `deliverAt`); folyo
> `fnb.order.charged` (kalem adı "Oda Servisi · OS-…"); stok `fnb.order.paid` (iptalde zayi). İstek `guest.request.updated`.
>
> **API** (`/pos/room-service`): pano, sipariş (liste: durum grubu / kaynak / gün / arama; ekran; aç; kabul; ret; mutfağa gönder; adım;
> teslim; iptal), hazırlık listesi, tepsiler + toplu toplama, rapor (≤ 31 gün), konaklamanın bağlantısı (oku / ver-yenile / iptal).
> İzinler: `pos.operate` (sipariş, adım, teslim), `pos.supervise` (mutfaktakini iptal), `pos.report` (rapor), tepsi ve bağlantı için
> `pos.operate` ya da `requests.manage` (kat hizmetleri, ön büro).
>
> **Ekran:** Restoran → **Oda servisi** (pano: onay bekleyen / mutfakta / hazır / yolda, hedefe kalan süre ve gecikme, planlı ve tepsi
> sayaçları, vardiya çubuğu; hazırlık listesi — yarın varsayılan, yazdırılır; geçmiş; rapor), yeni sipariş (konaklama araması, menü,
> hemen / ileri saat — yarın sabah kısayolları, tepsi, not; istekten açılınca dolu), sipariş ekranı (zaman izi, hesap, teslim fişi,
> işlemler, QR), teslim penceresi (kapıda nakit / kart, para üstü, kalan odaya önizlemesi), **Toplanacak tepsiler** (menüde; kat
> görevlisi de), istek detayında **Siparişe çevir**, rezervasyonda **Oda servisi bağlantısı** (QR + basılı oda kartı), tanımlarda
> nokta türü ve oda servisi politikası. Adisyon ekranı oda servisi adisyonunu tanır (bant, gizlenen işlemler).
>
> **Ölçüm** (`scripts/perf-room-service.mjs`; ≈219.600 sipariş, 110 açık, 400 kahvaltı kartı, 120 tepsi; restoranın 587.000 adisyonu
> üstünde): pano 25 ms, sipariş ekranı 7 ms, geçmiş 31 ms (derin sayfa 3000: 53 ms), oda / numara / ad araması 12 / 8 / 17 ms,
> hazırlık listesi (400) 40 ms, tepsi listesi 10 ms, rapor bugün 9 ms / 31 gün 28 ms, dakikalık iş 8 ms, misafir menüsü 18 ms,
> misafir siparişi 58 ms, sipariş → hazır → yolda → teslim (kapıda + odaya) 384 ms. Ölçümle düzeltilenler: tepsi listesinin sınırsız
> büyümesi (24 saat penceresi; pano 92 → 25 ms, iş 119 → 8 ms), raporda ciro sorgusunun 1,7 milyon kalem / 587.000 adisyonu taraması
> (ciro kapanış iş gününe göre, satış raporuyla aynı taban; 480 → 28 ms).
>
> **Testler:** contracts oda servisi (geçiş, zamanlama, sınırlar, süreler, tepsi penceresi, şemalar), backend kuralları, ön yüz
> yardımcıları + QR + fişler; entegrasyon 11 senaryo (tanımlar, hemen sipariş → folyo birebir, kapı ödemesi, planlı + zamanlayıcı +
> gece oda değişikliği, misafir QR + imza + sınır + hız sınırı + eşzamanlı siparişler, istekten siparişe, iptal / zayi / tur ekleme,
> uyarılar + tepsi, geçmiş + rapor, izinler + otel kapsamı + eşzamanlı teslim / kabul-ret). Demo: son 7 gün, bugünün panosu, yarının
> kahvaltı kartları, misafir QR siparişi, siparişe çevrilmiş istek.
>
> **Yan düzeltmeler:** (1) Ekranların otel bağlamı yeni uçtan: `GET /settings/hotel/context` (ad, kod, para birimi, saat dilimi,
> varsayılan pansiyon, bugün) oturum açmış her personele açık; `useHotelToday`, kabuk, ana sayfa ve dokuz ekran buna geçti. Tam otel
> kaydı yalnız ayar yetkilisine açık olduğundan F&B, kat hizmetleri ve ön büro her sayfada 403 alıyor, saatleri **tarayıcının saat
> dilimiyle** görüyordu (oda servisinin kahvaltı saatleri için kritik). (2) İstek günlüğünde yoldaki belirteç maskelenir (oda servisi
> bağlantısı, kanal iCal'i). (3) Adisyon toplam kartında eksik React anahtarı.
>
> **53 için (misafir sayfası):** yol `ROOM_SERVICE_GUEST_PATH` (`/misafir/oda-servisi/:token`); veri `GET /public/room-service/:token`
> (otel, oda, misafirin adı, sipariş açık mı, tepsi ücreti, teslim hedefi, oda servisi noktalarının menüsü, son 24 saatin
> siparişleri), durum için `GET …/orders` (sık tazeleme), sipariş `POST …/orders` (`publicRoomServiceOrderSchema`; teslim saati otelin
> duvar saati), iptal `POST …/orders/:id/cancel`. Hata kodları: `LINK_EXPIRED` (yenilenmiş / oda değişmiş / çıkış), `GUEST_ORDERING_CLOSED`,
> `GUEST_ORDER_LIMIT`, 404 (bağlantı yok), 429 (hız). QR üretimi `lib/qr.js` (`qrSvg`).
>
> **44 için (stok, Ali):** `fnb.order.paid` kalemlerinde tepsi ücreti (`MenuItem.system = TRAY_CHARGE`) de satılmış görünür; reçetesi
> yoktur, stok düşümünde sistem ürünleri atlanmalı.
>
> **Modül 53'ten not (4 Kasım 2026 — Ahmet):** misafir uçlarının hız sınırı IP başına değil **bağlantı başına** (aynı sayılar), üstünde
> portal uçlarıyla ortak IP tavanı (3.000 / dk; `lib/guest-rate-limit.js`): otel Wi-Fi'ında tek NAT adresinden çıkan misafirler
> birbirinin kotasını yiyordu. Entegrasyon testi yeni anlama göre güncellendi.

### 42. Online paket sipariş — Ali Kemal
**Gün sonu:** Dışarıdan gelen paket siparişler aynı POS zincirinden geçiyor; kurye ataması ve teslim takibi var.
- [x] Backend: Order `source=ONLINE`, DeliveryInfo tablosu (adres, telefon, kurye, durum)
- [x] Ekran: Dış sipariş formu (müşteri, adres, ürünler, ödeme tipi)
- [x] Ekran: Sipariş panosu (hazırlanıyor / yolda / teslim)
- [x] Ekran: Kurye atama
- [x] (opsiyonel) Public sipariş sayfası — **kullanıcı kararı:** şimdilik yok (personel girer); yol haritasında — **2 Aralık 2026 yapıldı** (aşağıdaki not)

> **📌 Not (2 Aralık 2026 — public sipariş sayfası, Ali Kemal).** Misafir uygulamasında `/misafir/siparis/<otel kodu>` (menü →
> sepet → bölge / adres → kapıda nakit / kart ya da **Sanal POS ile online ödeme**) ve imzalı takip sayfası
> `/misafir/siparis/takip/<kimlik>.<imza>` (4 dil). **Veri** (migration `20261202230000_online_order` + `…230100_online_order_amounts`):
> `OnlineOrderSettings` (varsayılan kapalı; paket noktası, ödeme seçenekleri, haftalık saatler, dilim + dilim sınırı, bölgeler JSON —
> kod / ad / ücret / en az / süre, ödeme ve onay süreleri, telefon başına açık sipariş, müşteriye not; CHECK'li), `OnlineOrder`
> (PS numarası paket siparişle ortak seri; kalem kopyası + sipariş anındaki fiyat, toplamlar POS vergi motoruyla, istek kimliği ve
> işlem sorusu tekil, takip değeri, dilim, süre; durum PENDING_PAYMENT / PAID / PENDING_CONFIRMATION / RELEASED / CANCELLED — durum
> izi CHECK'leri), `PaymentLink.reservationId` boş olabilir + `onlineOrderId` (tam biri CHECK), köken `ONLINE_ORDER`;
> `PosPayment.method` CHECK'ine `VIRTUAL_POS`. **Kurallar:** fiyat / bölge ücreti / en az tutar / vergi (servis dahil) sunucuda;
> kapıda ödemeli sipariş **personel onayı** bekler (garson arar → "Onayla" → mutfağa; süresinde onaylanmazsa iptal + zil);
> online ödemeli sipariş Sanal POS'un mevcut akışıyla (link siparişle aynı transaction'da, başlat → sağlayıcı → geri dönüş **takip
> sayfasına**, sonuç sunucuda doğrulanır) "ödendi" olur → `fnb.online_order.paid` → **fnb-worker** mutfağa düşürür (adisyona
> `VIRTUAL_POS` ön ödeme, büyük ödeme onayına gitmez — test ortamında eşik üstü online sipariş alınmaz). Süresinde ödenmezse iptal
> (dakikalık iş). Kalemler adisyona **müşterinin ödediği fiyatla** yazılır; toplam tutmazsa (vergi ayarı değişti) düşmez.
> **İptal / iade:** düşmeden önce müşteri / garson / süre; ödenmiş + mutfakta: "İptal et ve karta iade et" (şef garson; ters
> kayıt + paket iptal + zayi + adisyon 0'la kapanır + 50'nin dört gözlü iade isteği; iade folyoya değil linke yazılır); düz paket
> iptali online ödenmişte reddedilir (`ONLINE_PREPAID`); iptal edilmiş siparişe gelen ödeme → kritik zil (iade). **Güvenlik:**
> misafir kapsamı (IP tavanı), IP başına sipariş 5/dk, takip bağlantı başına sınır, `no-store` + `no-referrer`, **işlem sorusu**
> (captcha yerine SHA-256 16 bit, tek kullanımlık, otel koduna bağlı, 15 dk), görünmez tuzak alanı, telefon başına açık sipariş,
> dilim sınırı; **SMS OTP yok** (bildirim kanalı konaklamaya bağlı; kod personelin bildirim listesine düşerdi; kapıda ödemede
> telefonla onay aynı işi görür) — 2.0'da sipariş doğrulama kanalıyla eklenebilir. Sayfa maliyet / kod / istasyon / vergi kategorisi
> / otel kimliği göstermez. **Personel:** paket panosunda "Online siparişler" şeridi (onayla / reddet / mutfağa gönder), Paket servis →
> **Online sipariş** sekmesi (ayar, bağlantı + QR, platform kaydı), paket sipariş ekranında online kaynak kartı + iade. Sanal POS link
> listesinde "Online PS-…". Muhasebe: POS kanalı yöntemlerine `VIRTUAL_POS` (eşleme → banka). **Yemek platformları**
> (Yemeksepeti, Getir Yemek, Trendyol Yemek, Migros Yemek) sözleşmede kayıt olarak `DOCS_PENDING` — uydurma API yok; TEST
> platform siparişi enjeksiyonu **sonraya** (platform adaptörü geldiğinde fnb-worker'ın ikinci işi olur). **Yan düzeltme:** paket /
> oda servisi iptalinde `voidCheckLines` iptal edilmiş ödemenin ters kaydını da "ödeme var" sayıyordu (önce ödeme iptali → sonra
> sipariş iptali yolu tıkalıydı) — yalnız iptal edilmemiş tahsilat sayılır. **Testler:** contracts `online-order.test.js` (12),
> backend `pos/online-order-rules.test.js` (9: toplam + servis vergisi, vardiya seçimi, açık mı, takip imzası, işlem sorusu),
> ön yüz `onlineOrder.test.js` (4) + `guestOnlineOrder.test.js` (3), entegrasyon `pos/online-order.integration.test.js` (8 senaryo).

> **📌 Modül 42 tamamlandı (16 Kasım 2026 — Ali Kemal).**
>
> **Kararlar (kullanıcı):** ödeme **kapıda (nakit / kart) + önceden** (kart / havale referansıyla; gerçek online tahsilat
> yok); kurye **otel personeli** (açık vardiyası olan; kapı parası kuryenin kasasına); public sayfa **şimdilik yok**; **sabit
> paket ücreti + en az sipariş tutarı** (politika).
>
> **Veri** (migration `20261116090000_delivery_kinds` + `20261116090100_delivery_orders`): `PosOutletKind.DELIVERY`,
> `PosSystemItem.DELIVERY_FEE` ("Paket servis ücreti", gizli sistem ürünü — tepsi ücretiyle ortak `ensureSystemItem`),
> politika `deliveryFee` / `deliveryMinOrder` / `deliveryOrderMinutes` (CHECK'li), **`DeliveryOrder`** (PS-yıl-sıra; adisyonla
> 1:1; kaynak telefon / mesaj / web-platform; müşteri, telefon **otelin ülke koduyla rakam** (tekrar gelen müşteri bunla
> bulunur), adres + tarif, kapı yöntemi + bozuk para, teslim hedefi, kurye + atanma, adım damgaları; durum izi / alan /
> kurye CHECK'leri; pano, geçmiş, telefon ve trigram index'leri).
>
> **Akış** (`pos/delivery.js`, kurallar `delivery-rules.js` birim testli): sipariş alınınca girenin vardiyasında masasız adisyon
> + tur (+ ücret kalemi) — mutfak ekranına düşer; en az tutar ücret hariç ürün toplamına bakar. Ön ödeme girenin kasasına;
> **tamamı ödense de adisyon teslime kadar açık** (`closeIfSettled` paket siparişi bitmeden kapatmaz — mutfak ve kurye görür);
> kalan varsa kapı yöntemi şart. Kurye atanınca ziline düşer; kapıda para varsa yola çıkış kuryenin açık vardiyasını ister.
> **Teslim tek transaction:** kapı ödemeleri kuryenin kasasına ve kalanı tam kapatır (açık hesap / odaya yaz yok), adisyon
> kapanır, turlar servis edildi; tekrar teslim aynı sonuç. İptal: mutfak başladıysa şef garson + zayi; ön ödemeli siparişte önce
> ödeme iptali. Adisyon ekranı (`delivery-guards.js`): bölme / taşıma / birleştirme / teslimden önce ödeme-kapatma yok; tur
> eklenebilir (hazır → mutfağa döner, yoldayken yok); paket noktasında düz adisyon açılmaz; açık paket varken nokta türü
> değişmez / kapanmaz. Kilit sırası vardiya → adisyon → sipariş → tur. **Mutfak ekranı** (M40) paket turunu da gösterir
> ("Paket · müşteri"), SERVED vermez, siparişi oda servisiyle ortak tabloyla senkronlar.
>
> **Olay:** `pos.delivery.changed` (`pos.changed` kanalı). Zil: kuryeye atama (`POS`, sipariş başına tek uyarı).
>
> **API** (`/pos/delivery`): pano (+ günün özeti: teslim, iptal, zamanında %), geçmiş (durum / gün / arama: telefon birebir,
> numara / ad parçası), sipariş (aç / ekran / adım / kurye / teslim / iptal), tekrar gelen müşteri (`/customers?phone`). Kurye
> listesi mevcut `/pos/shifts/open-waiters`. **Ekranlar:** `/pos/paket` (pano), `/pos/paket/gecmis`, `/pos/paket/yeni` (form:
> telefonla önceki ad / adres, kapıda nakit / kart / önceden ödendi, bozuk para, ücret ve en az tutar önizlemesi),
> `/pos/paket/siparis/:id`; tanımlarda politika alanları ve "Paket servis" nokta türü; masa planı yalnız salon noktalarını
> gösterir. Testler: entegrasyon 7, kurallar 6, sözleşme 9, ekran kuralları 8.
>
> **Bilinçli olarak yok:** gecikme / bekleme zili (pano kırmızıyla gösterir), paket raporu (satış raporu paket noktasını zaten
> kapsar), public sipariş sayfası ve platform (Yemeksepeti vb.) entegrasyonu.

### 43. Banket F&B planlaması — arkadaşın
**Gün sonu:** Etkinliğin menüsü seçiliyor; kişi sayısına göre malzeme ihtiyacı ve maliyet çıkıyor.
- [x] Backend: EventMenu tablosu; reçeteden kişi sayısına göre malzeme hesaplama
- [x] Ekran: Etkinlik menüsü seçimi (set menü, kişi başı fiyat)
- [x] Ekran: Malzeme ihtiyaç listesi (satın alma talebine çevir → 45) — talep tablosu 45'in şekliyle burada kuruldu (aşağıda)
- [x] Ekran: Mutfak üretim planı (gün / saat)

> **📌 Modül 43 tamamlandı (27 Ekim 2026 — Ahmet).**
>
> **Kararlar (kullanıcı, 27 Ekim 2026):** 38'in **reçete kısmı** ve 44'ün **yalın stok kartı** (`StockItem`) burada kuruldu (39'daki menü
> emsali); set menü **katalog + etkinlikte uyarlama** (katalog kopyalanır, etkinlikte değişir, katalog sonradan değişse de dosya
> bozulmaz); **satın alma talebi tablosu 45'in şekliyle şimdi** (talep + satır + numara serisi; teklif / sipariş / mal kabul 45'te).
>
> **Veri** (migration `20261028090000_banquet_fnb`): `StockItem` (kod, ad — harf duyarsız tekil, grup, stok birimi, KDV hariç birim
> maliyet + maliyet damgası, alerjenler — 14 grup CHECK'li), `Recipe` (yemek: porsiyon / ara ürün: kg-L-adet — CHECK; istasyon; **servisten
> önce hazırlık süresi** 0–3 gün; restoran ürününe tek bağ), `RecipeLine` (malzeme **ya da** ara reçete — tam biri CHECK, kendini
> içeremez; net miktar + birim + **fire %**), `BanquetMenu` / `…Course` / `…Dish` (kurs türü **hepsi / seçmeli**, kişi başı porsiyon),
> `EventMenu` (oturumun öğünü, servis anı, kendi kişisi ya da etkinliğinki, fiyat / indirim / vergi, mutfak notu, **mutfağa kesinleşme**
> izi CHECK'li) / `…Course` / `…Dish` (seçmelide sabit kişi; boş = kalan), `EventItem.eventMenuId` (menünün fiyat kalemi, tekil),
> `EventSettings.overproductionPct` (%0–30) ve `menuFinalizeDays` (0–60), `PurchaseRequest` (STR-yıl-sıra, açık / iptal, iptal izi CHECK)
> / `PurchaseRequestLine` (malzeme × etkinlik, stok birimi kopyası, ihtiyaç günü, talep anındaki birim maliyet), `PurchaseSequence`.
>
> **Kurallar** (contracts `recipes.js` / `banquet-fnb.js` + `recipes/rules.js` / `banquet/fnb-rules.js`, birim testli): birim aileleri ve
> çevrim (kg↔g, L↔ml; aileler arası yok), brüt = net ÷ (1 − fire), reçetenin malzemeye açılması (ara ürünler dahil, her malzemenin
> **servisten kaç dakika önce** gerektiği), maliyet (önbellekli) ve alerjen, döngü / derinlik (≤ 4 seviye), **hazırlanacak porsiyon** =
> servis edilen kişi × kişi başı porsiyon × (1 + fazla hazırlık), yukarı — **tam sayı aritmetiği** (0,3 × 350 = 105, 106 değil),
> seçmeli kurs dağılımı (sabitler + bir "kalan"; aşım / tutmama sorunu), satın alma yuvarlaması (kg / L binde bir, g / ml / adet tam),
> etkinlik × malzeme ihtiyacı (etkinlik düzeyinde yuvarlanır; **eksik etkinlik başına** — bir etkinliğe fazla istenen başka etkinliğin
> eksiğini kapatmaz, teslim günü farklı olabilir), talebin etkinliklere dağıtımı (erken ihtiyaç önce; fazlası en erken ihtiyaca),
> üretim görevleri (yemek servisten süresi kadar önce, ara ürün onu kullananın başlangıcından önce; aynı ara ürün birleşir).
>
> **Akış ve eşzamanlılık:** reçete kaydı **otel başına danışma kilidiyle** (A'ya B, aynı anda B'ye A eklenemez — testli), kullanılan
> reçetenin verim ailesi değişemez, banket menüsündeki yemek ara ürüne çevrilemez, kullanılan malzemenin birim ailesi değişemez.
> Etkinlik menüsü yazımları **etkinlik kilidi + dosya sürümüyle**; menü kaydı fiyat kalemini yazar ve toplamları aynı transaction'da
> yeniden hesaplar; kalem tablosu menü kalemine dokunmaz. Kesinleştirme yalnız kesin dosyada ve sorunsuz menüde; kesin menü değişmez /
> kalkmaz, **gerekçeyle yeniden açılır**. Satın alma talebi kapsamdaki etkinlikleri **kimlik sırasıyla kilitler**, eksiği kilit altında
> yeniden hesaplar; ekranın gördüğü eksik tutmazsa açılmaz (`NEEDS_CHANGED` — aynı eksik iki kez talep edilemez, testli). Kilit sırası:
> reçete grafiği → reçete → malzeme; etkinlik → satın alma talebi.
>
> **Mutfağa haber** (talep açabilenlere, zil): menü kesinleşti; kesin menü yeniden açıldı (talep edilmiş satır varsa söylenir);
> oturum kayınca kesin menünün servisi kaydı (menüler aynı farkla kayar, oturum dışına taşan sınıra çekilir); faturalanacak kişi
> değişti (kişiyi izleyen kesin menü varsa); kesin etkinlik iptal edildi ve açık talebi var. **İş** (banket turu, 15 dk): ilk gününe
> politikadaki gün kalan kesin etkinliğin kesinleşmemiş menüsü sorumluya bir kez.
>
> **Belge:** teklif / sözleşmede menünün içeriği (kurs, yemek — menüdeki adıyla, seçmelide kişiler, **alerjenler**); proformada fiyat
> kalemi yeter. Eski anlık görüntüler bozulmaz.
>
> **API:** `/recipes` (liste — maliyet / kâr marjı, ekran — satır brütü ve maliyeti, kullanıldığı yerler; yaz; **kaydetmeden maliyet
> önizlemesi**; seçici; menü ürünü seçici; `/stock-items`), `/banquet/menus` (katalog), `/banquet/events/:id/fnb` (menü sekmesi),
> `/banquet/events/:id/menus` (+ `/finalize`, `/reopen`), `/banquet/fnb/needs` (≤ 31 gün, olası dahil, malzeme dökümü),
> `/banquet/fnb/production` (≤ 7 gün, istasyon), `/purchasing/requests` (liste — numara / malzeme araması, etkinlik, ihtiyaç günü;
> ekran; banket ihtiyacından aç; iptal). İzinler yeni: `recipes.view` (müdür, F&B, muhasebe), `recipes.manage` (müdür; şef için
> matristen), `purchasing.view` (müdür, F&B, muhasebe), `purchasing.request` (müdür, F&B). **Maliyet alanları yalnız
> `recipes.view` olana döner** (sunucuda; ön büro menüyü görür, maliyeti görmez — testli). Canlı kanallar `recipes.changed`,
> `purchasing.changed`; banket kanalına `banquet.menu.changed` ve `MENUS` değişikliği.
>
> **Ekran:** Mutfak (`/mutfak`): reçeteler (maliyet, KDV hariç satış, **gıda maliyeti %** — %30 / %38 eşikleri, alerjen, yalnız menü
> ürünleri süzgeci), reçete ekranı (satırlar, birim seçici aileyle sınırlı, canlı maliyet önizlemesi, kâr marjı, kullanıldığı
> yerler; görme yetkisinde salt okunur), malzeme kartları. Etkinlikler: **Set menüler** (katalog, kişi başı maliyet — seçmelide en pahalı
> seçenekle), **Malzeme ihtiyacı** (gruba göre — kasap / manav…, kesin / olası / talep / eksik / mutfakta olmalı günü, etkinlik dökümü,
> grup süzgeciyle talebe çevir, A4 çıktı), **Mutfak planı** (gün → saat → istasyon görevleri, taslak menü işareti, A4 çıktı — işaret
> kutulu). Dosyada **Menü** sekmesi (katalogdan başla, seçmelide canlı "kalan", porsiyon planı, maliyet / gıda maliyeti, kesinleştir /
> yeniden aç, malzeme ihtiyacı ve talebe çevir, açılmış talepler); kalem tablosunda menü kalemleri salt okunur; politikada fazla
> hazırlık payı ve menü kesinleştirme süresi. Satın alma (`/satin-alma/talepler`): liste, talep ekranı (malzeme × etkinlik dökümü),
> gerekçeli iptal, A4 çıktı.
>
> **Ölçüm** (`scripts/perf-banquet-fnb.mjs`; 1.500 malzeme, 3.000 reçete, 60 set menü, banket ölçüm etkinliklerinde 44.681 menü, 20.000
> talep — 200.290 satır): reçete listesi / ekranı / önizleme / seçici 13–21 ms, malzeme
> listesi 5 ms, set menü listesi (maliyetli) 55 ms, etkinliğin menü sekmesi 67 ms, **ihtiyaç 7 gün 151 ms**, 31 gün (473 etkinlik, 725
> menü, 1.500 malzeme, olası dahil) 1,1 sn, **üretim planı 1 gün 165 ms** / 7 gün (2.531 görev) 0,5 sn, talepler 4–20 ms (numara / malzeme
> adı araması ~100 ms, derin sayfa 700 19 ms), talep ekranı 8 ms, menü kaydet → kesinleştir → yeniden aç → kaldır 0,42 sn, yarının et
> grubunu talebe çevirme 134 ms. Ölçümle düzeltilen: 31 günlük ihtiyaç 2,6 sn → 1,1 sn, 7 gün 0,6 → 0,15 sn, 1 günlük plan 0,69 → 0,17
> sn — reçete grafiği ve planlama menüleri düz SQL'le (Prisma'nın iç içe kurulumu yerine), reçete başına önbellekli "birim ihtiyaç"
> (yemek başına yeniden açılmaz), ihtiyaç günü aynı an için bir kez biçimlenir (90 bin `Intl` çağrısı ~0,5 sn'ydi), üretim planı
> penceresi sabit 12 gün yerine otelin en uzun hazırlık süresinden; talep listesinde malzeme araması önce malzemeyi trigram index'iyle
> bulur. Sorgu planları index'te (aralığın menüleri 2,8 ms, talep edilmiş miktarlar 8,6 ms, talep listesi 0,06 ms). Not: ölçüm
> verisi kötümser — 725 menü 2.400 yemekten rastgele 2.800 reçeteyi açıyor; gerçek banket yemeği sayısı yüzlerle.
>
> **Test:** kurallar 19 (önbellekli birim ihtiyacı = açılım, yuvarlama gürültüsü dahil) + F&B kuralları 7 + sözleşme 13 + ön yüz 8 birim; entegrasyon 14 (malzeme adı / birim ailesi, reçete maliyet / fire /
> ara ürün / önizleme = kayıt, birim uyumu, döngü / derinlik / **eşzamanlı döngü**, pasif malzeme, menü ürünü bağı ve kâr marjı, set menü
> maliyeti, etkinlik menüsü — elle hesaplanmış porsiyon / malzeme / 86.334,11 maliyet / %18,7, kalem tablosunun menü kalemini koruması,
> servis saati / oturum / otel kapsamı / sürüm, kesinleştirme kilidi ve mutfak haberleri — saat kayması, kişi değişimi, yeniden açma,
> teklif belgesinde menü, aralık ihtiyacı kesin / olası, satın alma dağıtımı / numara / eksik değişti / **eşzamanlı aynı eksik** / iptal /
> iptal edilen etkinlik haberi, üretim planı saatleri, hatırlatma işi, izinler ve maliyet gizliliği).
>
> **Yan düzeltmeler:** sözleşme dizininde `export *` çakışması adı sessizce düşürüyordu (yeni `MAX_LINE_QUANTITY` rezervasyonunkini
> görünmez yaptı, talep notu istek notunun sınırına düştü) — adlar ayrıldı, **dizin denetimi testi** eklendi (her yıldızlı modülün her
> adı index'ten aynı değerle gelmeli; bilinen tek zararsız tekrar gerekçeli istisna); kenar çubuğunda alt bağlantı `end` bayrağını yok sayıyordu (üst sayfa alt sayfada da seçili görünürdü);
> diyalog kabuğuna geniş boy (`xl`).
>
> **Devir:** 44 — `StockItem` hazır: depo / hareket / sayım ve **hareketli ortalama maliyet** (birim maliyeti günceller) eklenir; reçete
> satırları stoktan düşüm için hazır. 45 — talep tablosu hazır: durumları (onay / siparişe döndü) ve kaynakları (elle, stoktan öneri)
> genişletir; teklif / sipariş / mal kabul; banket talepleri satır başına etkinliğiyle gelir (siparişte malzeme başına birleştirilir).
> 53 — QR menü JSON'u (38'in kalanı) reçeteden alerjeni alabilir.

---

## 6. STOK & SATIN ALMA

### 44. Stok & maliyet analizi — Ali Kemal
**Gün sonu:** Depodaki her ürünün miktarı ve hareketli ortalama maliyeti izleniyor; satılan yemek reçeteden stoğu düşüyor; sayım farkları görünüyor.
- [x] Backend: Warehouse, StockItem, StockMovement, StockCount tabloları + API — depo / malzeme / hareket çekirdeği 45'te (Ahmet), `StockCount` + `StockCountLine` + hareket türleri burada
- [x] Backend: hareketli ortalama maliyet hesabı (her girişte güncelle) — 45'te; **çıkışlar maliyeti değiştirmez** (o anki ortalamayla değerlenir)
- [x] Backend: transfer, fire, sayım düzeltme servisleri (`stock/manual.js`, `stock/counts.js`, ortak yazıcı `postStockMovements`)
- [x] Ekran: Depo tanımları — 45'te; buraya **satış noktası → depo** eşlemesi eklendi
- [x] Ekran: Stok kartları (ürün, birim, mevcut, min. seviye, ortalama maliyet) — 43 (kart) + 45 (mevcut ekranı)
- [x] Ekran: Hareket listesi + manuel hareket formu (tür süzgeci, kaynak bağları: mal kabul / sayım / adisyon; "Hareket gir": çıkış / fire / transfer)
- [x] Ekran: Sayım ekranı (fiziksel gir, fark listesi, onayla) — `/stok/sayim`, `/stok/sayim/:countId`
- [x] Ekran: Maliyet raporu (ürün / reçete bazlı) — `/stok/maliyet`: malzeme bazlı + ürün bazlı (ciro, reçete maliyeti, brüt kâr, yemek maliyeti %)
- [x] Aktör: inventory-worker paketi (`fnb.order.paid` → reçeteden düşüm; `stock.changed` → minimum altı → `STOCK` kaynaklı satın alma talebi + zil)

> **📌 Modül 44 tamamlandı (24 Kasım 2026 — Ali Kemal).**
>
> **Kararlar:** çıkış / fire / transfer / sayım farkı / satış düşümü **birim maliyeti değiştirmez** — hareketli ortalama yalnız mal
> kabulde güncellenir, diğer hareketler o anki ortalamayla değerlenir (45'in kuralı korundu). Elle hareketler depodaki mevcuttan
> fazla çıkamaz; **yalnız satış düşümü eksiye iner** (adisyon gerçek, kayıt geride kalmıştır — sayım düzeltir). Satış düşümünde
> hangi depo: `Hotel.settings.stock.outletWarehouses` eşlemesi, yoksa **varsayılan depo** (Json ayar, yeni kolon yok — 34'ün yield
> kalıbı). Minimum altı önerisi fiilen **talep açar** (kaynak `STOCK`; Ahmet'in 45 notundaki yol) — ayrı `purchase.request.suggested`
> olayı yok, mevcut `purchase.request.changed` + `staff.alert.raised` (`STOCK`) yeter.
>
> **Veri** (migration `20261124090000_stock_movements`): `StockMovementKind` += `ISSUE`, `WASTE`, `TRANSFER_OUT`, `TRANSFER_IN`,
> `COUNT_ADJUST`, `SALE`; `StockMovement.menuItemId` (satış düşümünde hangi menü ürünü için — ürün bazlı rapor); `StockCount`
> (`SYM-yıl-sıra`, `PurchaseSequence` ile; depoda **tek açık sayım** — kısmi tekil indeks; durum izi CHECK) + `StockCountLine`
> (beklenen = açılıştaki depo mevcudu, sayılan, onayda yazılan fark, birim maliyet); `StaffAlertKind.STOCK`.
>
> **Hareket yazıcısı** (`stock/movements.js` → `postStockMovements`): giriş dışı her tür için tek yol — kartları kimlik sırasıyla
> kilitler, depo satırını tek ifadede upsert eder, kart `onHand`'ini günceller, değişmez hareket kaydını (hareket sonrası mevcut /
> ortalama) yazar; `allowNegative` yalnız satış ve sayımda. Transfer = kaynakta `TRANSFER_OUT` (eksi) + hedefte `TRANSFER_IN`
> (artı), kart toplamı sabit. Saf kurallar `rules.js`: `applyDelta`, `countDifference`, `saleRequirements`, `saleDeltas` (birim testli).
>
> **Elle hareket** (`manual.js`): formun ürettiği `requestId` tekrar işleme anahtarı (`sourceType = ManualMovement`): çift gönderimde
> ikinci istek hareket yazmaz, ilk özeti döner (`duplicate: true`). Fire sebebi sözleşmede zorunlu. Yetersiz stok `INSUFFICIENT_STOCK`
> (satır alanlarıyla). Kilit sırası: depo(lar) paylaşımlı → kartlar.
>
> **Sayım** (`counts.js`): açılışta deponun sıfır olmayan mevcutları + o anki maliyet dondurulur; sayarken listede olmayan malzeme
> eklenir (beklenen = o anki depo mevcudu). Satır yazımı sayımın sürüm damgasıyla (iki sayımcı: ikincisi güncel listeyi görür —
> `STALE_WRITE`). **Onayda fark = sayılan − onay anındaki depo mevcudu** (beklenen değil: sayım sürerken satış / çıkış devam eder);
> sıfır olmayan fark `COUNT_ADJUST`; sayılmayan satıra dokunulmaz; iptal hiçbir şeye dokunmaz. Kilit: depo paylaşımlı → sayım
> `FOR UPDATE` → kartlar.
>
> **Satış düşümü** (`sales.js` → `consumeSale`, inventory-worker çağırır): `fnb.order.paid` ürünleri → `MenuItem.recipe` →
> `loadRecipeGraph` + `demandCalculator` (43'ün açılımı: ara reçeteler, fire payı brüt) → (satılan + ikram + zayi) × birim ihtiyaç,
> binde bire yuvarlı. Reçetesiz ürün ve sistem ürünleri (tepsi / paket ücreti) atlanır, özette sayılır. Hareketler `sourceType =
> PosCheck`, `menuItemId`'li. **Adisyon başına son yayın esas:** yeniden açılıp kapanınca hedef tüketim − daha önce düşülen = düzeltme
> hareketi (artı / eksi); daha yeni kapanış işlenmişse eski yayın atlanır (`occurredAt` = kapanış anı). Depo yoksa / pasifse
> `NO_WAREHOUSE` / `WAREHOUSE_INACTIVE` (4xx → aktör manuel göreve düşürür).
>
> **Öneri** (`suggestions.js` → `suggestPurchases`): miktarı düşen malzemelerden minimumun altına inenler (45'in öneri hesabıyla —
> yoldaki ve siparişe dönmemiş talep düşülür, `stockSuggestion` yuvarlaması) için **tek** `STOCK` talebi (ihtiyaç bugün + 2 gün) +
> `STOCK` zili (`purchasing.request` iznine, talebe bağlantı). Açılan talep "talep edilen"e sayıldığı için aynı malzeme yeniden
> önerilmez; talep iptalinde bir sonraki hareket yeniden önerir.
>
> **Aktör** `hotel/workers/inventory-worker` (BaseWorker, servis dışarıdan; birim testli): `fnb.order.paid` → `consumeSale`;
> `stock.changed` → yalnız `SALE` / `MOVEMENT` / `COUNT` + malzeme listesi doluysa kabul (`accepts`; mal kabul / depo / minimum / ayar
> haberi iz bırakmaz) → `suggestPurchases`. Kapalıyken satış düşümü **"Stok" manuel görevine** düşer (`stock.manage`; görev adisyon
> numarasını taşır, elle çıkışla tamamlanır); öneri `skipWhenDisabled` (satın alma öneri ekranı aynı hesabı her an gösterir).
> Aktör kendi yayınladığı `stock.changed`'i de dinler; öneri işi `stock.changed` yayınlamaz → döngü yok.
>
> **Maliyet raporları** (`reports.js`): malzeme bazlı — dönemde giriş / satış düşümü / çıkış / fire / sayım farkı / transfer (depo
> süzgecinde net) miktar + tutar, bugünkü mevcut ve değer (depo süzgecinde deponun mevcudu × kartın ortalaması); tüketim = satış +
> çıkış + fire. Ürün bazlı — `PosOrderLine.businessDate` aralığından satılan adet / ciro (liste fiyatı, iptal / ikram düşülmüş) ve
> `SALE` hareketlerinden ürün maliyeti → brüt kâr, yemek maliyeti % (43'ün eşikleri). Aralık en fazla 366 gün (sözleşme).
>
> **Ekranlar:** `/stok/hareketler` (tür süzgeci, kaynak bağları, "Hareket gir" diyaloğu — malzeme arama + miktar satırları, tür
> çipleri, transferde hedef depo), `/stok/sayim` + `/stok/sayim/:countId` (satır başına beklenen / şu anki / sayılan / fark + değer,
> kaydet → onayla, listede olmayan malzeme ekle, iptal sebepli), `/stok/maliyet` (malzeme / ürün görünümü, özet kutuları, depo
> süzgeci), `/stok/depolar` altında satış noktası → depo kartı. Olay `stock.changed` `change` += `MOVEMENT`, `COUNT`, `SALE`,
> `SETTINGS`. İzin: hepsi mevcut `stock.manage` / `stock.view` (yeni izin açılmadı).
>
> **Testler:** `stock/rules.test.js` (+4 kural), `inventory-worker.test.js` (7), `stock/stock.integration.test.js` (8: elle hareket,
> transfer, sayım, satış düşümü + yeniden yayın, eşleme, öneri, raporlar, izinler).
>
> **Bilinçli bırakılan:** satış noktası deposu otel ayarında (satış noktası kartına kolon eklenmedi — POS ekranına dokunmamak için);
> ürün bazlı raporda ciro KDV dahil liste fiyatıyla (POS vergi dökümü 39'da adisyon düzeyinde); fire için ayrı sebep sözlüğü yok
> (serbest metin, raporda tutar); `shared/workers/inventory-worker` yalnız işaretçi (klinik için ortak sürüm sonra).

> **📌 Ali'ye not (modül 43, 27 Ekim 2026 — Ahmet):** `StockItem` tablosu ve API'si (`/recipes/stock-items`, izin `recipes.manage`)
> modül 43'te kuruldu; depo / hareket / sayım ve hareketli ortalama maliyet bunun **üstüne** eklenir (birim maliyeti siz yazarsınız;
> `costUpdatedAt` damgası var). Malzemenin birim ailesi reçetede kullanılırken değişemez (kg ↔ L). Satın alma talebi (45) satırları
> `StockItem`'a bağlı.
>
> **📌 Ali'ye not (modül 45, 29 Ekim 2026 — Ahmet):** mal kabulde stok gerçekten girsin diye **stok çekirdeği 45'te kuruldu** (Ahmet'in
> kararı; senin 44'üne zemin): `Warehouse` (otelde tek varsayılan, pasif olamaz; stoklu depo pasife alınamaz), `StockLevel` (depo ×
> malzeme mevcudu), `StockMovement` (değişmez; işaretli miktar, birim maliyet, hareket sonrası mevcut ve ortalama — şimdilik tek tür
> `RECEIPT`), `StockItem.onHand` (depoların toplamı) ve `minLevel`. **Hareketli ortalama** `src/modules/stock/rules.js`
> (`movingAverageCost`, `applyReceipts`; birim testli) ve giriş `src/modules/stock/movements.js` → `postStockIn` (sıra: sipariş →
> depo → malzeme kartı kilidi; depo satırı tek ifadede upsert). Senin ekleyeceklerin: `StockMovementKind`'a çıkış / transfer / fire /
> sayım türleri ve `postStockOut` benzeri bir yazıcı (çıkış ortalamayı değiştirmez, yalnız miktarı), `StockCount`, sayım / transfer /
> fire ekranları, maliyet raporu, reçeteden düşüm (`order.paid`). Hazır ekranlar: `/stok` (mevcut + depo dağılımı + yoldaki +
> minimum + değer), `/stok/hareketler`, `/stok/depolar`; API `/stock/*`, izinler `stock.view` / `stock.manage`, kanal
> `stock.changed`. **Minimum altı önerisi** satın almada (`/purchasing/suggestions`): senin `purchase.request.suggested` aktörün
> buradan ya da `createRequest` (kaynak `STOCK`) ile talep açabilir. Kural: elde stok varken malzemenin maliyeti elle değişmez;
> stok hareketi / açık talep / açık siparişi olan malzemenin birimi değişmez.

### 45. Satın alma — arkadaşın
**Gün sonu:** Talep → teklif karşılaştırma → sipariş → mal kabul zinciri kayıtlı; mal kabulde stok otomatik giriyor.
- [x] Backend: Supplier, PurchaseRequest, PurchaseQuote, PurchaseOrder, GoodsReceipt tabloları + API — **PurchaseRequest (+ satır, numara serisi) modül 43'te kuruldu** (banket ihtiyacından talep, liste, ekran, iptal); durumlar / kaynaklar burada genişler
- [x] Backend: sipariş tutarı eşik üstü → `approval.requested`; mal kabul → stok girişi + tedarikçi borcu event'i
- [x] Ekran: Tedarikçi kartları
- [x] Ekran: Talep formu (talep eden, ürün, miktar, ihtiyaç tarihi) + otomatik önerilen talepler listesi
- [x] Ekran: Teklif karşılaştırma (tedarikçi × fiyat × termin)
- [x] Ekran: Sipariş (onaylı) + PDF
- [x] Ekran: Mal kabul / irsaliye (gelen miktar, fark, depo)

> **✅ Modül 45 tamamlandı (29 Ekim 2026 — Ahmet).** Kararlar (kullanıcı): **satır bazında kazanan** (her malzeme kendi en uygun
> teklifinden; tedarikçi başına ayrı sipariş); **stok çekirdeği burada** (44'ün zemini — yukarıdaki Ali notu).
>
> **Zincir:** talep (banket 43 / elle / minimum stok önerisi) → **açık satırlar** malzeme başına birleşir → **teklif turu** (TKT-yıl-sıra;
> ekran gördüğü toplamı gönderir, sunucu talepleri kilitleyip yeniden toplar — tutmazsa `LINES_CHANGED`) → tedarikçi **teklifleri**
> (turda tedarikçi başına tek; termin, geçerlilik, KDV hariç fiyat + KDV %0/1/10/20; her kayıt turun sürüm damgasını ilerletir) →
> **kazanan** (en uygun = ihtiyaca yetişen → fiyat → termin → önce girilen; ucuz ama geç teklif önerilmez; en uygun dışı seçim gerekçe
> ister; süresi dolmuş teklif / pasif tedarikçi seçilmez) → **sipariş** (SAS; KDV satırda yuvarlı; KDV dahil tutar politika eşiğinde /
> üstündeyse `PURCHASE_ORDER` onayına — dört göz, 3 gün içinde karar yoksa reddedilmiş sayılır; red / iptal satırları tura döndürür) →
> **mal kabul** (MKB; irsaliye no tedarikçi başına tek; kalan kadar — tartılan malzemede +%5; eksik kapatma) → **stok girer** (depo satırı,
> toplam mevcut, hareketli ortalama, hareket kaydı) + `purchase.goods.received` (vade = kabul günü + tedarikçi vadesi; 47 dinler).
> Talep durumu satırlarından türer (açık → teklif / siparişte → siparişe döndü); tur kapatılınca siparişe dönmemiş satırlar talebe döner.
>
> **Eşzamanlılık:** kilit sırası tur → sipariş → talep (kimlik sıralı) → depo → malzeme kartı; aynı satırlara iki tur, aynı tura iki
> kazanan, aynı siparişe iki mal kabul testli (biri geçer, diğeri `LINES_CHANGED` / `STALE_WRITE`). Veritabanı kısıtları: tek varsayılan
> depo, tedarikçi adı / vergi no tekil, teslim alınan ≤ sipariş (+%5), siparişli tur satırı bırakılamaz, onay bekleyen siparişin onayı var…
>
> **API:** `/purchasing` (talepler + elle talep, `/suggestions`, `/open-lines`, `/rounds` (+ teklif kaydet / çıkar, tedarikçi önerisi,
> kazanan, kapat), `/orders` (+ PDF, iptal, eksik kapat, `/receipts`), `/receipts`, `/suppliers`, `/settings`), `/stock` (özet, mevcut,
> minimum, hareketler, depolar). İzinler yeni: `purchasing.manage` (müdür), `purchasing.receive` (müdür, F&B), `stock.view` (müdür,
> muhasebe, F&B), `stock.manage` (müdür). Onay türü `PURCHASE_ORDER` (isteyen kendi siparişini onaylayamaz). Kanal `stock.changed`.
>
> **Ekran:** `/satin-alma` sekmeli: talepler (+ yeni talep), min. stok önerileri (seçip talep aç), açık satırlar (sayfalar arası seçim →
> teklif turu), teklif turları ve **karşılaştırma matrisi** (tedarikçi × fiyat × termin; en uygun yeşil, geç uyarısı, satır bazında seçim,
> gerekçe, tedarikçi başına toplam ve "onaya gider" işareti), siparişler (gecikti işareti) ve sipariş ekranı (PDF, mal kabul penceresi —
> depo, irsaliye, gelen / fark, eksik kapat, canlı tutar; iptal; eksik kapat), mal kabuller, tedarikçiler + satın alma politikası;
> `/stok` (özet kutuları, depo dağılımı, yoldaki, minimum düzenleme), hareketler, depolar. Onay ekranından siparişe bağlantı.
>
> **Ölçüm** (`scripts/perf-purchasing.mjs`; 43'ün 1.500 malzeme / 20.000 talep (~200.000 satır, ~170.000'i açık) verisine ek 200 tedarikçi,
> 2.000 tur, 320.000 teklif satırı, 5.000 sipariş, 8.000 mal kabul, 64.000 hareket): listeler / ekranlar 2–40 ms (karşılaştırma 40 satır × 4
> teklif 21 ms, sipariş ekranı 11 ms, hareketler derin sayfa 15 ms, stok özeti 3 ms), min. stok önerisi 26 ms, açık satırlar 14–78 ms
> (filtreli) / 0,47 sn (filtresiz ilk sayfa, 170.000 açık satır — uç senaryo), tur aç (40 malzeme, ~3.000 talep satırı) 0,63 sn, teklif
> kaydet ~0,1 sn, kazanan → sipariş 0,25 sn, mal kabul (25 satır, stok + ortalama) 0,11 sn. Ölçümle düzeltilen: **tur açma 13,3 sn → 0,6 sn**
> (talep durumu talep başına güncelleme + olay yerine tek ifade), **öneriler 1,7 sn → 26 ms** (önce talep süzülüp malzeme başına bir kez
> toplanır), açık satırlar sayım + sayfa tek toplamada (0,63 → 0,47 sn). Planlar index'te.
>
> **Test:** satın alma + stok kuralları 38 birim (tutar / KDV yuvarlama, birleştirme, kazanan planı — geç teklif, gerekçe, süresi dolmuş,
> pasif; mal kabul sınırı, durumlar, öneri, hareketli ortalama — elle hesaplı); entegrasyon 5 (zincirin tamamı elle hesaplanmış sayılarla
> — 10.491,38 / 4.280,48 / vade / 409,6225 ortalama / 12.370,60 değer; dört göz ve red → tura dönüş → yeniden seçim → onay; iptal ve tur
> kapatma; eşzamanlı tur / kazanan / mal kabul; öneri, depo kuralları, birim / maliyet koruması; izinler, otel kapsamı, PDF). 43 ve POS
> entegrasyon testleri yeniden geçti.
>
> **Yan düzeltmeler:** banket PDF çizimi ortak `lib/pdf-writer.js`'e taşındı (sipariş PDF'i de kullanır); malzeme kartında elde stok
> varken maliyet alanı kilitli; demo sıfırlaması demo kayıtlarına dayanan (personelin sunumda açtığı) satın alma belgelerini de siler.
>
> **Demo** (`scripts/demo-purchasing.mjs`, `demo-data.mjs` çağırır): politika (25.000 TRY eşik), 4 depo, 8 tedarikçi (biri pasif),
> ödül gecesinin turu → 6 sipariş (biri onay bekliyor, biri eksik kapatıldı, biri kısmen teslim), düğünün kazanan bekleyen turu
> (canlı seçim için; ucuz ama geç teklif dahil), tereyağında hareketli ortalama, açık bar talebi, karışık minimum seviyeler.
>
> **Devir:** 44 — stok çekirdeği hazır (yukarıdaki not). 47 — `purchase.goods.received` (tutarlar, vade, tedarikçi) cariye işlenir;
> `Supplier` kartı (vergi no / daire, vade) cari kartın temeli.

### 46. Demirbaş & amortisman — Ali Kemal
**Gün sonu:** Otelin sabit kıymetleri barkodlu kayıtlı; konumları, garanti bitişleri ve amortisman tablosu görünüyor.
- [x] Backend: Asset, AssetMovement, Depreciation tabloları + API; amortisman hesabı (doğrusal)
- [x] Ekran: Demirbaş kartı (barkod, ad, kategori, konum/oda, alış tarihi, tutar, garanti bitiş, zimmet)
- [x] Ekran: Barkod etiketi yazdırma
- [x] Ekran: Sayım (barkod okut, eksikleri listele)
- [x] Ekran: Amortisman tablosu (yıllık)
- [x] Ekran: Garantisi bitecekler uyarısı

> **📌 Modül 46 tamamlandı (16 Kasım 2026 — Ali Kemal).**
>
> **Kararlar (kullanıcı):** amortisman **VUK usulü, yıllık doğrusal** (alındığı yıl tam yıl, elden çıkarıldığı yıl ayrılmaz;
> aylık raporlar için yıllık / 12 gösterilir); etiket **QR + kod yazısı** (kamerayla okutunca kart açılır; 2D el okuyucusu
> sayımda okutur; 1D lazer okuyucu okuyamaz); giriş **elle + Excel toplu yükleme**; zimmet **bordro personel kartına**.
>
> **Veri** (migration `20261116120000_assets` + `20261116120100_asset_alert_kind`): `AssetCategory` (varsayılan ömür),
> `AssetArea` (oda dışı yer; adlar harf duyarsız tekil — ifade indeksi), **`Asset`** (kod `DM-000001` kesintisiz sıra; yer
> tam olarak bir oda ya da alan; zimmet `Employee`; açılış amortismanı + yılı; garanti + zil damgası; elden çıkarma izi
> ve dondurulmuş net değer — CHECK'li), `AssetMovement` (ekle-yalnız; yer / zimmet o anki adlarıyla), `AssetDepreciationRun`
> + `AssetDepreciation` (yıl başına tek kayıt, kart başına satır), `AssetCount` + `AssetCountItem` (sayım; beklenenler
> açılışta dondurulur), `AssetSequence`. `StaffAlertKind.ASSET`.
>
> **Amortisman** (saf kurallar `contracts/assets.js`, kuruş BigInt): yılın payı = kalan net değer / ömrün kalan yılı (son
> yıl kalanın tamamı) — yolunda giden kartta `maliyet / ömür`, açılışla gelen kartta kalan kalan yıllara yayılır. Yıl
> kaydı **ardışık** (ilk kayıt geçmiş ya da bu yıl; gelecek yıl kaydedilemez), kartları kilitleyerek yazılır; kaydedilen yıl
> kilitli: kartın alış / tutar / ömür / açılışı değişmez, o yıla ya da öncesine elden çıkarma yazılamaz. **Yalnız son yıl
> geri alınır**; o kayıttan sonra elden çıkarılan kart varsa alınamaz (dondurulan net değer o kaydı içerir).
>
> **Sayım:** kapsam tüm otel / alan / oda; sayımcı "şu an buradayım" seçip okutur (okuyucu klavye gibi yazar; QR
> bağlantısı da kod da olur; kamerayla okutma `BarcodeDetector` olan tarayıcıda). Sonuç: yerinde / başka yerde / fazla /
> tekrar / elden çıkarılmış / bilinmeyen (son üçü hata değil sonuç). Birden çok sayımcı aynı anda okutur (paylaşımlı kilit;
> aynı etiketi ilk okutan kazanır). Kapanışta başka yerde bulunanlar istenirse bulunduğu yere taşınır (geçmişe sayım
> numarasıyla); **eksikler kendiliğinden düşmez** — elden çıkarma ayrı ve yetkili işlem.
>
> **Garanti zili:** 6 saatlik iş; garantisi 30 gün içinde bitecek kart **kart + bitiş tarihi başına bir kez** (garanti
> uzatılırsa yeniden), aynı günün kartları tek zilde (`assets.manage` iznine, link `/demirbas/garanti`).
>
> **İzinler:** `assets.view` / `assets.count` (sayımda okut) / `assets.manage` (kart, Excel, taşıma, zimmet, etiket, sayım
> aç-kapat, tanımlar) / `assets.finance` (yıl kaydı / geri alma, elden çıkarma). Varsayılan: MANAGER + ACCOUNTING hepsi.
> Olaylar `asset.changed` / `asset.count.changed` / `asset.depreciation.changed` / `asset.settings.changed`, kanal
> `assets.changed`.
>
> **Ekranlar** (`/demirbas`): liste (süzgeç, arama — QR bağlantısı da yapıştırılabilir, toplu etiket), kart (bilgiler,
> değer + yıl yıl tablo, hareket geçmişi, düzelt / taşı / zimmetle / iade / elden çıkar), QR yönlendirmesi
> (`/demirbas/k/:kod`), Excel yükleme (şablon, önizleme satır satır hata, ya hep ya hiç; tekrar gönderim yeni kart açmaz),
> etiket (50 × 30 mm etiket yazıcısı ya da A4 3 × 8 + başlangıç konumu), sayım listesi + sayım ekranı, amortisman tablosu
> (yıl, kategori özeti, aylık pay, Excel'e aktar, kaydet / geri al), garanti listesi, tanımlar. Bordro: işten çıkış
> penceresinde zimmetli demirbaş uyarısı (engellemez).
>
> **Test:** sözleşme 14 birim (kod / QR ayrıştırma, amortisman tablosu, şemalar); entegrasyon 7 (kart yaşam döngüsü,
> VUK kuralları, sayım, Excel, garanti zili, tanımlar, HTTP izin + şema); ön yüz 11 birim (etiket belgesi, Excel okuma).
> Tarayıcıda uçtan uca denendi (tanımlar → kart → Excel → etiket → QR → sayım → amortisman kaydet / geri al → garanti).
>
> **Bilinçli devir:** muhasebe fişi yok (47'de genel muhasebe / hesap planı yok — amortisman ve elden çıkarma kâr / zararı
> tabloda; ay kapanışı (§ 7) "amortisman yapıldı mı"yı yıl kaydından okuyabilir); zimmet tutanağı PDF'i; satın almadan
> (45) otomatik kart (satın alma yalnız stok kalemi taşıyor); azalan bakiyeler usulü.

---

## 7. MUHASEBE / ERP

### 47. Ön muhasebe — arkadaşın
**Gün sonu:** Acente / tedarikçi / şirket carileri, kasa, banka, çek-senet tek yerde; faturalar ve tahsilatlar otomatik cariye işliyor.
- [x] Backend: Account (cari), AccountTransaction, CashRegister, BankAccount, Cheque tabloları + API — `LedgerAccount` / `LedgerEntry`,
  kasa ve banka tek tabloda (`TreasuryAccount` türlü) + `TreasuryMovement`, `Instrument` (çek / senet) + `InstrumentMovement`, `AccountingVoucher`
  (+ satır), `TreasuryMapping`, `AccountingSettings`, `AccountingSequence` (numara serileri)
- [x] Ekran: Cari kartlar + ekstre (borç / alacak / bakiye)
- [x] Ekran: Kasa hareketleri (giriş / çıkış, açıklama)
- [x] Ekran: Banka hesapları + hareketler
- [x] Ekran: Çek / senet portföyü (vade, durum, tahsil / ciro / karşılıksız)
- [x] Ekran: Tahsilat / ödeme fişi
- [x] Aktör: accounting-worker paketi (`invoice.issued` → cari alacak; `payment.received` → kasa/banka; `goods.received` → tedarikçi borç)
  — fatura modülü (16 / 49) yok: `invoice.issued` sözleşmesi tanımlı, alacak operasyondan doğuyor (aşağıda)

> **✅ Modül 47 tamamlandı (30 Ekim 2026 — Ahmet).** Kararlar (kullanıcı): **alacak operasyondan** — "Acente / cari" ve voucher folyo
> aktarımı, gerçekleşen / iptal bedelli etkinlik; `invoice.issued` sözleşmesi tanımlı, fatura gelince numara mevcut cari harekete bağlanır
> (ikinci alacak yazılmaz). **Ödemede cari seçimi** — ödeme penceresinde "Acente / cari" ve voucher için cari seçilir, varsayılan
> rezervasyonun acentesi. **Başlangıç gününden** — o günden (dahil) sonraki belgeler otomatik işlenir, öncesi açılış bakiyesiyle.
>
> **Otomatik akış (aktör `accounting-worker`):** ön büro tahsilatı / iadesi / iptali → eşlemedeki kasaya / bankaya (kanal × yöntem × para
> birimi; döviz nakit döviz kasası yoksa otel parasına çevrilip kaynak döviz + kurla) ya da seçilen cariye borç (vade = gün + cari
> vadesi); etkinlik tahsilatı → kasa / banka + etkinlik müşterisinin carisinden düşer; etkinlik bedeli ve acente primi **fark kaydıyla**
> eşitlenir (iptal bedeline düşen etkinlikte düzeltme farkı, geri alınan primde ters fark); restoran / oda servisi ödemesi → restoran
> eşlemesi; mal kabul (45) → tedarikçiye KDV dahil alacak, vade siparişin vadesi. Her kayıt **kaynak belgeden** okunur ve otel başına
> tekil kaynak anahtarıyla yazılır (tekrar işlemek iki kayıt açmaz). Eşleme eksikse iş "Ön muhasebe" manuel görevine düşer; ayarlardaki
> **eşitleme** eksikleri dönem için işler (20 sn süre sınırı, kalan kesin sayıyla döner, yeniden çalıştırınca kaldığı yerden sürer; aynı
> hata tek satırda sayılır).
>
> **Fişler:** tahsilat (kasa / banka satırları + alınan çek / senet), ödeme (kasa / banka + verilen çek + **ciro**), virman, kasa / banka
> giriş-çıkış, açılış (cari / kasa / banka; başlangıç gününden bir gün önce tarihli, hesap başına tek). Ödeme toplamı eşiğe eşit /
> üstündeyse `ACCOUNTING_PAYMENT` onayı (dört göz; onay anında kasa yeterliliği yeniden denetlenir). İptal ters kayıtla, fiş tarihli;
> fişin açtığı çek ilk durumunda olmalı. **Kasa eksiye düşmez** (elle çıkış ve iptal), banka düşebilir.
> **Çek / senet:** portföy → tahsile ver → tahsil / karşılıksız / iade; verilen → ödendi / karşılıksız; ciro edilen döndüğünde ciro
> edilene alacak. **Yaşlandırma** FIFO (bakiyeyi en yeni hareketler kapatır), dilimler vadeye göre (vadesi gelmemiş / 1–30 / 31–60 / 61–90 / 90+).
>
> **Eşzamanlılık:** kilit sırası fiş → cari → kasa / banka → çek / senet (her grup kimlik sırasıyla); bakiyeler satır kilidi altında
> ham SQL artırımıyla. Testli yarışlar: aynı belgeye dört eşzamanlı eşitleme tek kayıt, aynı kasadan iki çıkıştan biri geçer, aynı çek
> iki fişte ciro edilemez, onay beklerken harcanan kasa onayda yakalanır, aynı istek kimliği tek fiş. Veritabanı kısıtları: hareketin
> tek tarafı, bakiye = borç − alacak, kart bağı türle uyumlu, kasada banka bilgisi yok, onay bekleyen fişin onayı var, hesap başına tek
> açılış, çek durumu yönle uyumlu, ciro / tahsil izi, IBAN tekil, çek numarası (yön × tür × banka) iptal edilmemişlerde tekil.
>
> **API:** `/accounting` — `accounts` (+ `picker`, `aging`, `link`, `:id`, `:id/statement`), `treasury` (+ `:id`, `:id/movements`),
> `vouchers` (+ `opening`, `:id`, `:id/void`), `instruments` (+ `:id`, `:id/actions`), `settings` (+ `mappings`), `sync`. İzinler yeni:
> `accounting.view` / `accounting.manage` (müdür, muhasebe), `accounting.setup` (müdür; tanımlar, eşleme, başlangıç, açılış, fiş iptali).
> Cari seçici ödeme penceresinde ön büroya açık. Onay türü `ACCOUNTING_PAYMENT`. Kanal `accounting`; olaylar `accounting.*` (7) + `invoice.issued`.
>
> **Ekran:** `/muhasebe` sekmeli: **cariler** (alacağımız / borcumuz kutuları, tür / bakiye / durum süzgeci, sıra) ve **cari kartı**
> (bakiye, yaşlandırma, açık çekler, açılış, ekstre — devir, yürüyen bakiye, dönem toplamı, imleçle sayfa), **yaşlandırma** raporu,
> **kasa / banka** (hesap kutuları + seçilenin hareketleri, kaynak süzgeci; giriş / çıkış / virman), **çek / senet** portföyü (satırdan
> işlem), **fişler** (+ fiş ekranı, iptal) ve fiş penceresi (canlı toplam, çek satırları, ciro seçimi), **ayarlar** (başlangıç + eşik,
> tahsilat eşlemesi, eksik kayıtları eşitle). Ödeme penceresinde "Acente / cari" / voucher için cari alanı; onay ekranında fiş ayrıntısı.
>
> **Ölçüm** (`scripts/perf-accounting.mjs`; 25.201 cari, 600.719 cari hareketi — 20 "dev" acentede 10.000'er —, 12 kasa / banka ve
> 502.940 hareket, 30.205 fiş, 8.030 çek / senet; üç yıl): cari listesi 12–50 ms (derin sayfa 500 dahil), seçici 33 ms, dev cari kartı
> 18 ms, ekstre 9–10 ms (20 sayfa zinciri 0,12 sn), yaşlandırma alacak (16.456 borçlu cari) 0,68 sn / borç 0,19 sn / acente 0,24 sn,
> hareketler 29–44 ms (20 sayfa 0,15 sn), fiş ve çek listeleri 9–32 ms, tahsilat fişi (kasa + 2 çek) ~0,1 sn, ödeme 64 ms, virman 54 ms,
> iptal 72 ms, restoran ödemesinin kaydı 39 ms, eşitleme boş gün 69 ms / birikmiş belge başına 29 ms. Ölçümle düzeltilen:
> **yaşlandırma 2,15 → 0,68 sn** (cari başına LATERAL okuma + kısmi kapsayan index'ler `LedgerEntry_debit_fifo_idx` / `_credit_fifo_idx`,
> ayrı migration; özet sayfadan ayrı — sayfa aralık dışındayken de toplam doğru), **imleçli sayfa** yalnız açılış bakiyesini hesaplar
> (20 sayfa: ekstre 0,39 → 0,12 sn, hareketler 1,17 → 0,15 sn), **eşitleme** belge başına 94 → 29 ms (bağlam ve eşleme bir kez) +
> süre sınırı (30 günlük ~24.000 belgelik birikim tek istekte 194 sn sürüyordu) + taramalar sıralı (paralel tarama havuzda yeni
> bağlantı açtırıp boş günü 2 sn'ye çıkarıyordu).
>
> **Test:** sözleşme 16 birim (eşleme çözümü, fiş etkisi / dengesi, çek durum makinesi, yaşlandırma dilimleri — elle hesaplı, dönem
> kuralları); aktör 7 birim; entegrasyon 19 (ön büro → kasa / banka / acente carisi + vade, acentesiz cari seçimi ve dört gözlü iptalin
> ters kaydı, dövizli nakit, eşleme yokken manuel görev → eşitleme, süre sınırı ve kaldığı yerden devam, başlangıç günü; etkinlik
> tahsilatı + bedel + iptal bedeline düzeltme, restoran ve iptali, mal kabul vadesi, prim onayı / geri alınması; açılış, tahsilat
> (nakit + çek), ciro + nakit ödeme, virman, kasa yetmezliği, iptal; dört göz; çek yolculuğu; ekstre / hareketler devir + yürüyen
> bakiye + imleç ve FIFO yaşlandırma elle hesaplanmış dilimlerle; eşzamanlı yarışlar; izinler, otel kapsamı, IBAN). Bütün backend
> birim (618), sözleşme (474), ön yüz (71) testleri ve derlemesi, tam entegrasyon seti (634 / 634) geçti.
>
> **Yan düzeltmeler:** ödeme servisi seçilen cariyi (`ledgerAccountId`) saklar, iptal satırına taşır; "Acente / cari" ödemesinde
> referans artık zorunlu değil (cari seçimi yeterli). **Demo sıfırlaması onarıldı** — çamaşır / minibar siparişleri, konaklama
> parçaları, rezervasyon misafirleri, folyo yönlendirmeleri ve faturalar silinmediği için sıfırlama yabancı anahtarda düşüyordu (cuma
> günkü canlı demo yüklemesini de kırardı); ters kayıtlar önce, folyo aktarım / birleştirme bağları boşaltılarak siliniyor. Katalogda
> sözleşme testleri artık sayılıyor (her modülde `x.js` yanındaki `x.test.js`; önceden bütün modüllerde 0 görünüyordu).
>
> **Demo** (`scripts/demo-accounting.mjs`, `demo-data.mjs` çağırır): başlangıç 30 gün önce, ödeme fişi eşiği 75.000 TRY; 7 kasa / banka
> (döviz kasaları, POS bankası) açılışlarıyla, ön büro / etkinlik / restoran eşlemesi, 4 şirket carisi (acentesiz "Acente / cari"
> ödemeleri bunlara bağlı), cari açılışları (vadesi geçmiş borçlar yaşlandırmayı doldurur); dönemin bütün ödemeleri, mal kabulleri,
> primleri ve etkinlik bedelleri eşitlemeyle işlenir (süre sınırına takılırsa kalan kalmayana kadar tekrar); tahsilat (havale, çek),
> ödeme (biri eşik üstü — onay bekliyor; biri alınan çekin cirosuyla; biri firma çekiyle), virman, masraf çıkışı; çekler tahsilde / tahsil
> edilmiş / ciro edilmiş / ödenecek.
>
> **Devir:** 16 / 49 — `invoice.issued` yükündeki `ledgerSourceKey` ile mevcut cari hareket fatura numarasına bağlanır; folyosuz
> fatura `INVOICE` kaynağıyla yazılır (**49'da kuruldu:** bağ `LedgerEntry.invoiceNumber` kolonuyla, `postings.syncInvoice`; `reference`
> değişmez). 48 — cari ve kasa / banka hareketleri yevmiye fişlerinin kaynağı (kaynak türü + anahtarı fiş
> kuralına eşlenir). 44 / 27 — gider gerçekleşeni mal kabul ve ödeme fişlerinden okunabilir. Kasa sayımı / gün sonu kapanışı 18 ile.

### 48. Genel muhasebe — Ali Kemal
**Gün sonu:** Tek Düzen Hesap Planı yüklü; her satış / tahsilat otomatik yevmiye fişi oluyor; mizan çıkıyor.
- [x] Backend: `GlAccount` (ağaç), `JournalEntry`, `JournalLine` + API (`/ledger`); Tek Düzen seed (ilk kullanımda, `ensureChart`)
- [x] Backend: otomatik fiş kuralları (`JournalRule`: kaynak × anahtar → hesap; varsayılanlar koddan `DEFAULT_JOURNAL_RULES`)
- [x] Backend: mizan (devir / dönem borç-alacak / kapanış, ağaçta üst toplamı) + hesap ekstresi (kebir, imleçli)
- [x] Ekran: Hesap planı ağacı + hesap ekle / düzenle (`/genel-muhasebe/hesap-plani`)
- [x] Ekran: Yevmiye listesi + fiş sayfası + elle fiş (borç = alacak) + iptal (`/genel-muhasebe/yevmiye`)
- [x] Ekran: Mizan (`/genel-muhasebe/mizan`) + hesap ekstresi (`/genel-muhasebe/hesaplar/:id`)
- [x] Ekran: Kurallar (`/genel-muhasebe/kurallar`) + Ayarlar (dönem kilidi, eşitle; `/genel-muhasebe/ayarlar`)
- [x] Aktör: accounting-worker `accounting.posted` → yevmiye fişi, `night.audit.closed` → günlük gelir fişi

> **📌 Modül 48 tamamlandı (25 Kasım 2026 — Ali Kemal).** Kararlar: **her ön muhasebe hareketi fiş olur** — 47'nin cari ve
> kasa / banka kayıtları belge bazında (`sourceId`; `accounting.posted` yüküne eklendi) yevmiye fişine çevrilir: kasa / banka hareketi
> kasanın hesabına (100.xx / 102.xx, hesap açılırken kendiliğinden açılır), cari hareketi türünün kontrol hesabına (acente 120.02,
> şirket 120.03, şahıs 120.04, diğer 136, tedarikçi 320, personel 335; bordro yükümlülükleri SGK 361 / vergi 360 / BES 369 / icra 336),
> kalan fark kaynağa göre **tamamlayıcı ağırlıklarla** bölünür (`completers.js`: mal kabul → 150 + oran bazında 191; etkinlik bedeli /
> serbest fatura → gelir + oran bazında 391; fiş çek satırları → 101 / 103 / 121 / 321; carisiz giriş / çıkış → fişte seçilen
> `glAccountId` ya da kural 649 / 770; bordro → departman ağırlığıyla 770; açılış → 500; kalan kuruş / kur farkı → 646 / 656).
> Tahsilatlar ve folyonun cariye aktarımı **120.01 misafir ve adisyon hesabını** alacaklandırır; **gelir gün kapanışında** yazılır
> (`journalizeDay`: folyo kalemleri hizmet gününe göre tür → 600.01–600.09 / 611 / 360, `taxLines` oran bazında 391; kapanan
> adisyonların odaya yazılmayan payı; spa randevularının spa kasasında ödenen payı; borç 120.01) ve yeniden çalıştırmada yalnız
> **fark** yazılır. Fişlenen 47 kaydının `journalEntryId`'si dolar (ikinci kez fişlenmez; kayıt kilidi FOR UPDATE ile eşzamanlı çağrı
> sıralanır). Kural / hesap sorunu (kural yok, hesap pasif, ana hesap) → iş "Ön muhasebe" manuel görevine, düzeltilince
> **Eşitle** (`syncJournals`: fişlenmemiş kayıtların kaynakları + kapanmış günler, 20 sn süre sınırı). Döviz kasası hareketi ön büro
> ödemesinin folyo karşılığıyla, yoksa günün kuruyla çevrilir (kur yoksa iş hatası). **Düzeltme ters kayıtla:** fiş silinmez, iptal
> edilen fiş VOIDED + ters fiş; ön muhasebe fişinin iptali yevmiyede ayrı ters fiş yazar. **Dönem kilidi** (`glLockedThrough`):
> kilitli güne elle fiş / iptal yok; otomatik fiş kilit sonrası ilk güne, açıklamada notla. Yalnız yaprak hesap satır alır;
> satırı olan hesaba alt hesap açılamaz. Hesabın `department` alanı (oda / F&B / diğer / dağıtılmamış) 93 USALI için hazır.
> Varsayılan kurallar tabloya yazılmaz (koddan okunur; otel yazdığı kuralla ezer, silince varsayılana döner).
>
> **API** `/ledger`: `chart` (+ `picker`, `seed`, `:id`, `:id/lines`), `journals` (+ `:id`, `:id/void`), `trial-balance`, `rules`,
> `settings`, `sync`. İzinler yeni: `ledger.view` / `ledger.manage` / `ledger.setup` (müdür ve muhasebe üçüne de sahip). Olay
> `ledger.changed` (kanal `ledger.changed`). 47'ye eklenen: `AccountingVoucher.glAccountId` (kasa / banka giriş-çıkış fişinde karşı
> hesap, VoucherDialog alanı), `LedgerEntry.journalEntryId`, `TreasuryMovement.journalEntryId`, `AccountingSettings.glLockedThrough /
> glChartSeededAt`. Migration `20261125090000_general_ledger` (CHECK: satırın tek tarafı, iptal izi).
>
> **Test:** saf kurallar 8 (gruplama, ağırlıkla bölme, toplama, kur, kilit, fark), sözleşme (ledger.js index'te), aktör +2,
> entegrasyon 10 (Tek Düzen yüklemesi ve sıra, hesap açma / üst yok / satırlı üst, aktör zinciriyle nakit / acente / döviz fişleri,
> tahsilat fişi + çek + tahsil + carisiz çıkış + fiş iptali, mal kabul KDV oran ayrımı kuralla, günlük gelir fişi ve fark düzeltmesi
> ve mizan ağaç toplamı, pasif hesap → manuel görev → eşitleme (kapanmış günün gelir fişi dahil), elle fiş API (201 / 200 / 400 /
> 409) + iptal + ekstre imleci, dönem kilidi, izinler). Ön muhasebe ve bordro entegrasyon setleri yeniden koşturuldu.
>
> **Bilinçli devir / sınırlar:** e-Defter (49'un kalanı) bu fişlerden üretilecek; USALI eşlemesi (93) `department` alanını kullanır;
> dış muhasebe aktarımı (96) `GlAccount.code` eşlemesi. Restoran gelirinin KDV'si adisyon toplamından (oran bazında ayrılmaz; kural
> `VAT_OUTPUT` boş anahtar); spa KDV'si randevunun net / toplam farkından. Demirbaş amortismanı (46) yevmiyeye henüz yazılmaz
> (elle fiş). Kılavuz: Arka ofis → Genel muhasebe bölümü + arka planda / senaryolar / SSS.

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** 93 (USALI) her hesabı bir USALI satırına / departmana, 96 (dış muhasebe
> aktarımı) hedef programın hesap koduna eşleyecek. Hesabın departmanını (oda, F&B, diğer, dağıtılmamış) tutabilecek
> yer bırak; e-Defter (49'un kalanı) bu modülden sonra.

> **Modül 51'den not (3 Kasım 2026 — Ahmet):** bordro 47'ye cari tarafını yazıyor (kaynak `PAYROLL` / `PAYROLL_PAYMENT`, anahtar
> `PAYROLL:<bordro>:<personel|SGK|TAX|BES|GARN:…>`); yevmiye fişinde gider tarafı (departmana göre 740 / 760 / 770 personel giderleri, SGK işveren payı,
> Hazine indirimi) `payroll.run.approved` olayından ve `PayrollEntry` toplamlarından kurulur.

### 49. e-Fatura / e-Arşiv / e-Defter — arkadaşın
**Gün sonu:** Faturalar özel entegratör üzerinden GİB'e gidiyor, durumu izleniyor; e-Defter aylık dosyası üretiliyor.
- [x] Backend: EInvoiceConfig, EInvoiceLog tabloları; entegratör adaptörü (1 firma ile başla) — `InvoiceSettings`, `InvoiceLog`,
  `InvoiceDocument`; adaptör sözleşmesi + **test entegratörü** (firma henüz belli değil — kullanıcı kararı; gerçek adaptör devirde)
- [x] Backend: UBL XML üretimi, gönderim, durum sorgulama; alıcı mükellef mi kontrolü (e-Fatura / e-Arşiv ayrımı)
- [x] Backend: e-Defter aylık yevmiye / kebir dosyası — 48'in yevmiye fişlerinden; Y / K / YB / KB / DR + sağlayıcı katmanı (2 Aralık 2026)
- [x] Ekran: Entegratör ayarları (hesap, test / canlı)
- [x] Ekran: Fatura listesine "GİB durumu" kolonu + gönder / tekrar gönder
- [x] Ekran: e-Defter aylık üretim + indirme — Genel muhasebe → e-Defter (2 Aralık 2026)

> **✅ Modül 49'un kalanı: e-Defter tamamlandı (2 Aralık 2026).** Kararlar (kullanıcı): e-Defter **genel muhasebenin
> yevmiye fişlerinden** üretilir; gönderim / berat **sağlayıcı katmanıyla** — her otel sağlayıcısını ayardan seçer, kimlik
> bilgisini kendisi girer (şifreli, `secret-box`), "Bağlantıyı test et". Sağlayıcılar: **Test** (tam çalışır; mali mühür ve GİB
> onayını taklit eder, imzalar geçersiz), **Elle yükleme / mali müşavir** (dosyalar indirilir, GİB onaylı berat geri yüklenir —
> canlıda bugünkü yol), **Turkcell e-Şirket, Uyumsoft, İzibiz, Logo, Sovos (Foriba), EDM** adaptör iskeleti `DOCS_PENDING`
> (servis dokümanı yok; uç uydurulmadı, canlı seçilemez, gönderim yapmaz). **Canlı entegratör gönderimi denenmedi.**
>
> **Dayanak:** GİB e-Defter paketi (Teknik Kılavuz v1.7 Eylül 2025, Yevmiye / Büyük Defter v1.5, Berat Kılavuzu, Defter Raporu
> Beratı Kılavuzu, şema + Schematron). Zorunlu: Y, K, YB, KB her ay; **DR** 2019/01'den beri (her ay üretilir). Vergi detayı
> (391 / 191 / 600 / 601 / 602, 10 satır) her beratta (Tek Düzen planında bu hesaplar var → vergi detaysız berat yok).
> **Envanter defteri** (E / EB, Eylül 2025 paketine eklendi, yıl sonu defteri) bu sürümde yok — yıl sonu kapanışıyla devir.
>
> **Kurallar:** ay **dönem kilidiyle** kapanmış olmalı; **ay atlanmaz** (önceki ayın beratı alınmadan sonraki ay oluşturulmaz);
> gönderilmiş ay yeniden oluşturulmaz ve **dönem kilidi gönderilmiş ayın altına inemez** (48'in ayar kaydına eklendi); boş ay
> defteri yok; ay bitmeden (kıst dönem) defter yok. Madde no / satır no / belge kontrol no (`YEV|KEB` + YYYYAA + 6 hane, parça
> başına) ve EDR **yıl boyunca müteselsil**; yıl ortasında başlayan otel önceki sistemin son numaralarını "devreden" girer (ilk
> defterden sonra kilitlenir). Fiş sırası gün + fiş no; fiş no `entryNumber` / `documentReference`; belge no'lu fişte belge türü
> (`invoice` / `other` + açıklama). Kebir: yaprak hesap başına başlık, ana koda göre sıralı, toplam = ay içi fark (pozitif tarafta).
> **Parça:** ~199 MB'ta (imza payı düşülür) fiş bölmeden; Y / K parçaları eşleşir; kapsam günleri GİB örneğindeki gibi boşluksuz;
> isteğe bağlı küçük bölme sınırı. Gönderimden önce ayın fişleri yeniden özetlenir (`sourceHash`), değiştiyse gönderilmez.
> **Kontrol raporu** (Türkçe, düzeltme yoluyla): defter sahibi (VKN / TCKN, unvan, adres, telefon, e-posta, NACE, SM / SMMM),
> ay kısıtları, fiş kuralları (Schematron karşılıkları). GİB onaylı berat yüklemede biçim denetimi (ad, VKN, dönem, parça, kontrol
> no, madde sayısı, imza değeri, GİB karşı imzası) — **imzanın kriptografik doğrulaması yok**.
>
> **Doğrulama:** üretilen Y / K / YB / KB / GIB-YB / DR (test mührüyle) GİB `edefter.xsd` + XBRL GL 2006-10-25 şemalarından
> `xmllint` ile geçer (çevrimdışı katalog, şemalar `modules/edefter/schema/`); Schematron XSLT 2 olduğundan (xsltproc 1.0) JS
> karşılığı yazıldı. Yerel veritabanındaki gerçek Kasım fişleriyle de şemadan geçti. HotelOS'un **GİB e-Defter yazılım uyumluluk
> onayı yok** — `sourceApplication` ayardan (müşavirin / entegratörün onaylı yazılımı); kılavuzda dürüst not.
>
> **Veri** (migration `20261202130000_edefter`): `EDefterSettings` (sağlayıcı, ortam, kullanıcı, şifreli kimlik, defter sahibi,
> SM / SMMM JSON, başlangıç ayı, devreden numaralar), `EDefterPeriod` (ay, durum GENERATED / SENDING / SENT / BERAT_RECEIVED /
> FAILED, numara aralıkları, toplamlar, parçalar + dosya anahtarları + SHA-256, kaynak özeti, kontrol uyarıları, gönderim / berat
> izi). CHECK: sağlayıcı / ortam (Test canlı olmaz), VKN, dönem biçimi, numara aralıkları ve sayılar, borç = alacak > 0, parça
> sayısı, gönderim / berat izi. Dosyalar `file-storage` (`edefter/<otel>/<ay>/<üretim>/…`). **API** `/edefter`: `settings`
> (+ `test`), `periods`, `periods/:period` (+ `generate`, `send`, `refresh`, `berat`, `files/:fileName?variant=`, `archive` zip).
> İzinler 48'inkiler (görmek `ledger.view`, oluştur / gönder / berat `ledger.manage`, ayar `ledger.setup`); olay `edefter.changed`
> (`ledger.changed` kanalı). **Ekran:** Genel muhasebe → e-Defter (aylar, kontrol raporu, oluştur, gönder, durum sor, berat
> yükle, dosyalar ve arşiv) ve e-Defter ayarları (sağlayıcı kartları + rozet, kimlik, bağlantı testi, defter sahibi, SM / SMMM,
> numaralar). **Test:** saf üreticiler 25 (yapı, numaralar, aylar arası, bölme, kapsam, kontrol raporu, test mührü, zip,
> xmllint şema 7) + berat yükleme 2 + sözleşme 5; entegrasyon `edefter.integration.test.js` (4 senaryo) yazıldı.
> **Devir:** envanter defteri; kıst dönem defteri; gerçek entegratör adaptörleri (doküman gelince); imza doğrulaması; süre takibi.

> **✅ Modül 49 tamamlandı — e-Defter hariç (2 Kasım 2026 — Ahmet).** Kararlar (kullanıcı): **16'nın çekirdeği burada** (fatura ile
> e-belge birlikte), **entegratör henüz belli değil** (adaptör sözleşmesi + test ortamı; canlı ortam gerçek adaptörle açılır),
> **e-Defter 48'den sonra**.
>
> **Akış:** folyo kapanınca folyo aktörü (`billing-worker`, `folio.closed`) taslak açar; etkinlik (gerçekleşmiş ya da iptal bedeli
> kesinleşmiş) ve serbest fatura (cariye) taslağı ekrandan. Satırlar folyo kalemlerinden gelir grubuna göre (iptaller düşülmüş, indirim
> satır iskontosu, açıklamada hizmet dönemi), vergi kalemin kayıtlı dökümünden (`taxLines`). Alıcı: folyo cariye aktarıldıysa cari
> (şahıs carisi kişi alıcı), değilse misafir; adres ve kimlik aynı alıcının son faturasından. **Kesim:** kaynak yeniden okunur
> (değiştiyse taslak yenilenir, kesim durur) → mükellef sorgusu (24 sa önbellek, işlem dışında) → e-Fatura (kayıtlı + posta kutusu) ya
> da e-Arşiv → seri × yıl numarası (satır kilidi, boşluksuz) → UBL-TR belgesi (SHA-256 ile donar) → gönderim sırası; hepsi tek işlemde.
> **Gönderici:** `FOR UPDATE SKIP LOCKED` üstlenme, 4 eşzamanlı, tur başına ≤ 200; geçici hata 1 dk / 5 dk / 15 dk / 1 sa / 4 sa sonra,
> hak bitince "gönderilemedi" + personel uyarısı; kalıcı hata / GİB reddi "reddedildi" + uyarı; durum sorgusu gönderimden 30 sn sonra,
> 4 eşzamanlı, 7 gün; 5 dk'dan uzun "gönderiliyor" sıraya döner. **İptal** dört gözle (`INVOICE_CANCEL`; onay beklerken gönderim durur):
> GİB'e ulaşmamışsa yerelde, e-Arşiv entegratörden, e-Fatura GİB portal referansıyla. **Ön muhasebe:** folyo / etkinlik faturasının
> numarası mevcut cari harekete yazılır (`LedgerEntry.invoiceNumber`, iptalde silinir); serbest fatura vadeli alacak, iptali fatura
> tarihli ters kayıt (muhasebe aktörü `invoice.issued` / `invoice.cancelled`).
>
> **GİB kuralları:** KDV 0015 ve konaklama vergisi 0059 KDV hariç bedel üzerinden (biri ötekinin matrahına girmez); vergisiz satır %0 +
> 351 muafiyet kodu; numara 3 karakter seri + yıl + 9 hane, ETTN ayrı; yabancı kişi 11111111111 (uyruk + pasaport notta), **yurt
> dışındaki şirket 2222222222** (kendi vergi no notta) — ikisi de her zaman e-Arşiv; karekod GİB Karekod Kılavuzu v1.1 anahtarlarıyla;
> fatura günü otelin takvim günü; yasal süre hizmetten sonra 7 gün (VUK 231/5). `UBL_TR_CUSTOMIZATION_ID = 'TR1.2'` tek sabitte —
> entegratörün doğrulayıcısıyla teyit edilmeli (TR1.2 / TR1.2.1).
>
> **Veri** (migration `20261101090000_invoicing`, `…100000_invoice_alert_kind`, `…110000_ledger_invoice_number`,
> `…120000_invoice_start_date`, `…130000_invoice_foreign_company`): eski boş `Invoice` yerine `Invoice` (kaynak, durum, e-belge
> alanları, alıcı JSON + liste kolonları, iptal izi), `InvoiceLine`, `InvoiceDocument`, `InvoiceLog`, `InvoiceSettings` (satıcı,
> seriler, **faturalama başlangıcı**, entegratör, ortam), `InvoiceTaxCode`, `InvoiceSequence`, `TestTaxpayer`, `TaxpayerLookup`;
> `LedgerEntry.invoiceNumber`; `StaffAlertKind.INVOICE`. Kısıtlar: kaynak bağı, taslakta numara / e-belge yok, kesilmişte numara / tür /
> gün / alıcı / durum var, numara biçimi, iptal izleri, toplamlar (belge ve satır), seri ve ortam (canlı + test entegratörü olmaz),
> vergi kodu 0015 / 0059; folyo ve etkinlik başına tek geçerli fatura (kısmi tekil index); sıra / sorgu / gönderiliyor için kısmi
> index'ler, alıcı adında trigram.
>
> **Faturalama başlangıcı:** otelin saatiyle gece yarısından; öncesinde kapanan folyo / etkinlik önceki sistemde faturalanmış sayılır
> (kuyruğa girmez, taslağı açılırsa uyarı). Ayar yokken kuyruk boş ("Faturalama başlamadı"). Canlıya çıkışta otellerin geçmiş
> folyoları bir anda "süresi geçmiş" görünmesin diye eklendi; başlangıç bugünden sonra olamaz, ileri alınırsa ekran aradakilerin
> kuyruktan çıkacağını söyler.
>
> **API ve izinler:** `/invoices` — liste (+ `folioId` / `eventId`), `invoiceables`, taslak `POST` / `PUT` / `DELETE`, `:id/issue`,
> `:id/resend`, `:id/cancel`, `:id/copy`, `:id/pdf`, `settings` (+ `test-taxpayers`). Yeni izinler: `invoices.view` / `invoices.issue`
> (müdür, muhasebe, ön büro), `invoices.manage` (müdür, muhasebe: serbest fatura, satır düzenleme, iptal isteği), `invoices.setup`
> (müdür). Onay türü `INVOICE_CANCEL`; uyarı türü `INVOICE`; kanal `invoices`; olaylar `invoice.issued` (genişledi),
> `invoice.cancelled`, `invoice.changed`, `invoice.settings.changed`.
>
> **Ekran:** `/faturalar` sekmeli — **faturalanacaklar** (folyo / etkinlik, 7 gün – 1 yıl, süresi geçenler, arama; yasal süre rozeti),
> **taslaklar**, **kesilenler** (gönderilemedi / reddedildi / sonuç bekleniyor / iptal onayı kutuları, süzgeçler, tekrar gönder,
> serbest fatura penceresi), **ayarlar** (satıcı, başlangıç, seriler, otomatik taslak, entegratör, vergi kodu eşlemesi, test
> mükellefleri). **Fatura ekranı:** taslakta alıcı formu (kişi / şirket / yabancı kişi / yabancı şirket), "Kesmeden önce" eksik
> listesi, yasal süre, başlangıç uyarısı, satırlar ve vergi dökümü; kesilmişte e-belge kutusu (ETTN, posta kutusu, son cevap), zaman
> çizelgesi, PDF, iptal / yeni taslak. Folyo ve etkinlik ekranında fatura kutusu; onay ekranında fatura bağlantısı.
>
> **Ölçüm** (`scripts/perf-invoicing.mjs`; 150.000 kapanmış folyo, 123.000 fatura, 120.000 satır, 360.000 zaman çizelgesi satırı; üç
> yıl): liste 3–34 ms (derin sayfa 500 dahil), arama 66–101 ms, ayrıntı 14 ms, faturalanacaklar 30 gün 21 ms / 1 yıl 82 ms / süresi
> geçenler 89 ms / etkinlik 31 ms, taslak 44 ms, alıcı 31 ms, kesim 60 ms, PDF 106 ms, gönderici 200 belge 1,03 sn, durum turu 200
> belge 0,46 sn. Ölçümle düzeltilen: **faturalanacaklar 1 yıl 577 → 82 ms, süresi geçenler 973 → 89 ms** (yalın kimlik kümesi + sayım,
> ayrıntı yalnız sayfa için; "süresi geçen" için yakın günlerin kalemlerine anti-join), durum turu sıralı yerine 4 eşzamanlı. En kötü:
> bir yıl hiç fatura kesilmemiş 30.000 folyoda iki harfli arama 0,29 sn.
>
> **Test:** sözleşme 19 birim (satır kurma ve gruplama, toplamlar, vergi dökümü, TCKN / VKN, alıcı denetimi — yabancı kişi / şirket,
> belge türü, numara, karekod, yazıyla tutar, yasal süre, ayar şeması); UBL 5 birim (öğe sırası, tutar tutarlılığı, yabancı alıcılar,
> kaçış); aktör testleri (folyo aktörü taslak, muhasebe aktörü bağ); entegrasyon 14 (folyo faturası uçtan uca + PDF, cari alıcı ve
> e-Fatura + numaranın cariye bağı / iptalde çözülmesi, e-Arşiv iptal yolları, yabancı kişi, **yurt dışındaki şirket ve türün
> hatırlanması**, geçici hata / hak bitimi / tekrar gönderim, GİB reddi, serbest fatura alacağı + ters kaydı, **şahıs carisi kişi
> alıcı**, etkinlik + iptal bedeli, kaynak değişince yenileme, eşzamanlı 8 kesim boşluksuz + tek taslak, **faturalama başlangıcı**
> (saat dilimi sınırı), izinler ve otel kapsamı). Backend birim 624, sözleşme 494, aktörler 101, ön yüz 71 ve derleme geçti.
>
> **Yan düzeltmeler:** demo folyo kalemleri vergi dökümüyle (`chargeLine`, `taxLines`) — eskiden dökümsüzdü, fatura eksik vergili
> kesilirdi (artık `INVOICE_TAX_BREAKDOWN` ile durur); **demo otelin vergileri** gerçek düzene getirildi (KDV %10 oda + yiyecek-içecek,
> konaklama vergisi %2 oda, KDV %20 minibar / çamaşır / spa / diğer; dahil fiyat değişmedi); demo carilerin, banket müşterilerinin ve
> yurt içi acentelerin vergi numaraları geçerli denetim haneli; denetim kaydına muhasebe ve fatura varlık etiketleri; folyo ve ödeme
> servisinin yeniden açma yolu fatura bekçisini çağırıyor. Ham SQL'de zaman parametresi `sqlTimestamp`, gün `::date` (çıplak `Date`
> oturumun saat dilimiyle 3 saat kayıyordu — test yakaladı).
>
> **Demo** (`scripts/demo-invoicing.mjs`, `demo-data.mjs` çağırır): test ortamı, seriler DMF / DMA, faturalama başlangıcı iki hafta
> önce; vergi kodları eşli; bütün şirketler test mükellefi (biri "posta kutusu yok" → ret); son üç günden eski folyoların faturası
> **kapanış gününde** kesilmiş ve GİB'de tamamlanmış (numara sırası tarih sırasıyla aynı), en eski ikisi bilerek gecikmiş, son günlerin
> folyoları otomatik taslakta (yarısının alıcısı eksik); yurt dışındaki acentelere yabancı şirket faturası; bir etkinlik ve bir
> serbest fatura; birkaç fatura bugün kesilmiş ve sonuç bekliyor; onay kuyruğunda bir iptal isteği.
>
> **Devir:** **48** — kesilen / iptal edilen faturalar yevmiye fişlerinin kaynağı; **e-Defter** (aylık yevmiye / kebir dosyası ve ekranı)
> 48'den sonra burada açık. **Gerçek entegratör** — `providers/` altına `send` / `status` / `cancel` / `checkTaxpayer` adaptörü, CustomizationID
> teyidi, canlı ortam. **Döviz faturası** — otel parası TRY değilse kesim durur. **e-Arşiv e-posta gönderimi** entegratör adaptörüyle.
> **Canlıya alırken:** 5 migration + `npm install` (`qrcode-generator`); her otel ayarlarda satıcı ve faturalama başlangıcını girmeli
> (girene kadar kuyruk boş).

> **Modül 55 döneminden not (10 Kasım 2026 — Ahmet):** **toplu fatura** (kullanıcı kararı: iki adım). Faturalanacaklardan seçilenlere
> toplu taslak (`POST /invoices/batch-drafts`; alıcısı eksik taslak işaretlenir), taslaklardan alıcısı tamam olanlara toplu kesim
> (`POST /invoices/batch-issue`; her taslak tek kesimin kuralıyla, açılış sırasıyla numara). En fazla 100 kayıt; istek 20 sn bütçeyle
> durur, kalanlar `pending` döner, ekran ilerleme göstererek kendiliğinden devam eder (`useBatchRunner`). Taslak listesi alıcı eksiklerini
> döner (`buyerProblems`), sayfa 100 satır. Entegrasyon testleri: sıra, alıcı eksik, bayat sürüm, bütçe, çift seçim; toplu taslakta
> kapanmamış / olmayan folyo.

### 50. Sanal POS / ödeme geçidi — Ali Kemal
**Gün sonu:** Misafire ödeme linki gönderiliyor veya widget'ta kartla ödeme yapılıyor; sonuç otomatik folyoya düşüyor.
- [x] Backend: `PaymentGatewaySettings`, `PaymentLink`, `PaymentLinkEvent`, `GatewayRefund`; sağlayıcı adaptörü **iyzico** (Checkout Form) + Test ortamı
- [x] Backend: ödeme linki üret, 3D Secure (iyzico'nun barındırılan sayfasında), geri dönüş → sonucu sunucu sorar → `payment.received` (VIRTUAL_POS)
- [x] Ekran: Sağlayıcı ayarları (`/sanal-pos/ayarlar`)
- [x] Ekran: "Ödeme linki oluştur / gönder" (rezervasyon ayrıntısı; şablon `PAYMENT_LINK`, açık kanallardan)
- [x] Widget'a kart ödeme adımı (ayardaki ön ödeme: ilk gece / tamamı) + portalda "Kartla öde"
- [x] Ekran: İşlem listesi (`/sanal-pos/linkler`: ödendi / başarısız / süresi doldu / iade)

> **📌 Modül 50 tamamlandı (26 Kasım 2026 — Ali Kemal). iyzico sandbox'ta uçtan uca deneme BEKLİYOR.** iyzico bağlantısı gerçek:
> resmî doküman ve iyzipay-node SDK'sına göre yazıldı, IYZWSv2 istek imzası ve cevap imzası resmî test vektörleriyle sınandı
> (`providers/iyzico.test.js`). Sandbox anahtarı (sandbox-merchant.iyzipay.com, ücretsiz) girilince sandbox'ta denenecek; canlı para
> için otelin iyzico üye iş yeri sözleşmesi ve canlı anahtarı gerekir. Bugün uçtan uca çalışan: **Test ortamı** (taklit ödeme sayfası).
>
> Kararlar: **barındırılan ödeme sayfası** — kart bilgisi otele hiç gelmez (PCI kapsamı dışı), 3D Secure iyzico'da. Geri dönüşte
> tarayıcıdan yalnız token gelir; sunucu sonucu iyzico'ya kendisi sorar, imza + `price` + para birimi + sepet kimliği (= link)
> tutmazsa "doğrulanamadı" (folyoya yazılmaz, kritik zil). Ödeme folyoya `VIRTUAL_POS` (kaynak anahtarı sağlayıcının ödeme no'su:
> aynı sonuç iki kez gelse de tek; aynı linke ikinci gerçek ödeme ayrı satır + zil); para bankada olduğundan büyük ödeme onayına
> gitmez — **Test ortamında gider** (TEST seçip "ödendi" yazmak dört gözü atlatmasın). Test ödemesi yalnız sunucunun açtığı güncel
> oturumla. Link açıldığı sağlayıcı / ortam değişince ödenemez. Ödenip folyoya yazılamayan (açık folyo yok) link "ödendi" kalır,
> `paymentId` boş, kritik zil, iş yeniden yazar; link bir daha ödemeye açılmaz. Kurtarma işi geri dönüşü gelmeyen denemeyi ve
> önceki oturumları sorar. **İade dört gözle** (`GATEWAY_REFUND`): onaylanınca iyzico `/payment/refund` (kalem işlem no'su) →
> folyoya eksi VIRTUAL_POS (onayına bağlı); ağ hatasında "sonuç belirsiz" (panelden kontrol), takılan iade zili.
>
> **API** `/payment-gateway`: `settings` (+ `test`), `links` (+ `:id`, `send`, `cancel`, `refund`), `reservations/:id` (+ `links`);
> misafir `/public/pay/:code` (+ `start`, `callback` form POST → 303, `test-checkout`); portal `POST /public/portal/:token/pay`;
> widget `reserve` cevabına `payment`. İzinler `payment_gateway.view` (müdür, ön büro, muhasebe), `.send` (müdür, ön büro), `.setup`
> (müdür); iade `payment.refund`. Olaylar `payment_gateway.link.changed`, `payment_gateway.settings.changed`; kanal
> `payment-gateway.changed`; zil `PAYMENT_GATEWAY`; bildirim tetikleyicisi `PAYMENT_LINK`. Migration `20261126160000_payment_gateway`.
>
> **Test:** iyzico birim 6 (resmî imza vektörleri, istek gövdesi, sonuç eşleme, hata türleri); entegrasyon 5 (link + gönderim + misafir
> ödemesi uçtan uca + tekrar gelen geri dönüş + sahte token + test eşiği; folyoya yazılamayan ödeme ve yeniden yazım; kart reddi /
> ikinci deneme / yarıda bırakma kurtarma / süre dolumu; dört gözlü iade; portal + widget + izinler). Ödeme, folyo, onay, bildirim,
> portal, widget regresyonu 106/106.
>
> **Devir:** 84 (provizyon, kart token'ı, ters ibraz) aynı sağlayıcı arayüzüne eklenir. iyzico webhook (X-IYZ-SIGNATURE-V3) hesapta
> açtırılınca kurtarma işinin yanına eklenebilir. Bilinçli sınır: PayTR adaptörü yok (arayüz hazır).

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** 84 provizyon (al, artır, kapat, serbest bırak), kart token'ı ve ters ibraz
> bildirimi isteyecek; sağlayıcı arayüzünü bunları sonradan ekleyebilecek biçimde kur (49'un `providers/` deseni:
> ortak arayüz + TEST adaptörü). Kart numarası hiçbir tabloda tutulmaz.

> **Modül 53'ten not (4 Kasım 2026 — Ahmet):** online check-in'de "kartla ön ödeme" ve portal ana sayfasında "kartla ödeme" pasif bekliyor
> (`portalOverview` → `features.payOnline`). 50 gelince provizyon / ödeme bağlantısı buradan açılır; misafirin seçtiği ödeme tercihi
> `OnlineCheckin.paymentPreference`'ta.

### 51. Personel & bordro — arkadaşın
**Gün sonu:** Personel kartları kayıtlı; aylık bordro hesaplanıp çıktı alınıyor.
- [x] Backend: Employee, Payroll, PayrollLine tabloları + API; brüt → net hesabı (SGK, vergi dilimi parametrik)
- [x] Ekran: Personel listesi + kart (kimlik, pozisyon, departman, işe giriş, maaş, IBAN)
- [x] Ekran: Aylık bordro hesapla (ek ödeme / kesinti gir → hesapla → onayla)
- [x] Ekran: Bordro PDF / toplu çıktı

> **✅ Modül 51 tamamlandı (3 Kasım 2026 — Ahmet).** Kararlar (kullanıcı): ücret kişi bazında brüt ya da net anlaşmalı (net → brüt
> çözümü en küçük brütü bulur); çıktılar bordro listesi, pusula, departman icmali, banka dosyası ve müşavir tablosu; onaylanan bordro
> ön muhasebeye (47) kendiliğinden düşer; kapsamda avans, icra / nafaka ve BES kesintileri, çıkış bordrosu (kıdem, ihbar, kullanılmayan
> izin), servis payı dağıtımı ve çalışan bazında teşvikler.
>
> **Hesap motoru** (`payroll/engine.js`, saf, kuruş tamsayı): 30 gün esası; prime esas kazanç taban–tavan arası; SGK işçi / işsizlik /
> işveren payları, emekliye SGDP; 5510 Hazine indirimi (2 puan, imalatta 5) teşviksiz ve tüm kollara tabi çalışana; gelir vergisi
> birikmiş matrah üzerinden dilimli; asgari ücret GV / DV istisnası kişinin kendi birikmiş asgari ücret matrahıyla; engellilik indirimi;
> yemek ve yol istisnaları; kesinti sırası BES → nafaka → icra (ilk dosya, netin dörtte biri) → avans → diğer. Kıdem yalnız damga
> vergili (tavanlı), ihbar GV + DV (SGK yok), izin ücreti tam tabi.
>
> **Yasal parametreler:** 2026'nın üç seti kaynaklı katalogda (1 Ocak; 17 Nisan yemek SGK istisnası; 1 Temmuz kıdem tavanı); ay, ayın
> son günü yürürlükteki setle hesaplanır. Kaydedilen set "teyitsiz" başlar; teyitsiz setle hesaplanan bordro onaya gidemez; onaylı ya da
> onaydaki bordronun seti değişmez, teyidi kaldırılmaz.
>
> **Akış:** puantaj (200 satıra kadar tek kayıt) ve kalemler → hesap → onaya gönder (dört göz, `PAYROLL` onay türü) → onayda avans
> taksitleri ve icra / nafaka kesilenleri kesinleşir → ödeme (banka: banka hesabından + IBAN dosyası; elden: yalnız kasadan; tarih
> bugünü geçemez; kasa eksiye düşmez). Onaylı ay kilitli, düzeltme fark bordrosuyla. İşten çıkış önizlemeli (kıdem, ihbar ya da ihbar
> kesintisi, izin ücreti kalemleri), geri alınabilir.
>
> **Muhasebe (47):** tahakkuk ay sonu tarihli — personel carisine net ücret (avans mahsubu dahil), SGK / vergi dairesi / BES / icra ve
> nafaka dosyası carilerine; ödeme kasa / banka çıkışı ve personel carilerine borç (cari kapanır). Kaynak anahtarlarıyla idempotent;
> 250 kişilik parçalar, parça başına toplu cari açma ve tek seferde hareket + bakiye yazımı. Gider tarafı 48'de.
>
> **API ve izinler:** `/payroll` — `employees` (+ `termination` önizleme / kayıt / geri alma, `incentives`, `advances`, `garnishments`),
> `openings` (yıl içi matrah devri), `departments`, `attendance`, `items`, `service-charge`, `runs` (+ `calculate`, `submit`, `pay`,
> `entries`, `export` banka / müşavir, `pdf` bordro / pusula), `settings`, `parameters` (+ `catalog`, `verify`), `elements`. Yeni izinler
> `employees.view` / `employees.manage`, `payroll.view` / `payroll.manage` / `payroll.pay` / `payroll.setup`; ücret, IBAN, avans ve
> kesintiler yalnız bordro görüntüleme izniyle görünür. Olaylar `employee.changed`, `payroll.run.changed`, `payroll.run.approved`,
> `payroll.settings.changed`; kanal `payroll`.
>
> **Ekran:** `/personel` (liste; kart: kimlik ve iş, ücret, avanslar, icra ve nafaka, teşvikler, matrah devri, işten çıkış), `/bordro`
> sekmeli — bordrolar, puantaj ve kalemler, servis payı, ayarlar (parametre setleri, işyeri, departmanlar, kalemler); `/bordro/:id`
> (toplamlar, departman icmali, çıktılar, satırlar, pusula penceresi, ödemeler).
>
> **Ölçüm** (`scripts/perf-payroll.mjs`; 2.500 personel, bir yıl): listeler 7–14 ms, kart 12 ms, puantaj 200 satır 0,41 sn, hesap 2.500
> kişi 3,6 sn, dışa aktarım 0,30–0,40 sn, bordro PDF 2.500 satır 5,0 sn, pusula 500 sayfa 4,0 sn, onay 149 ms, ödeme 173 ms.
> Ölçümle düzeltilen: **muhasebe aktarımı 60,5 → 6,2 sn** (toplu cari açma, `createMany`, hesap başına tek bakiye güncellemesi).
>
> **Test:** motor birim testleri resmî tablolarla (asgari ücretli neti 28.075,50, işveren maliyeti 40.214,03 / indirimsiz 40.874,63,
> dilim geçişi, tavan, emekli, engellilik, istisnalar, net → brüt, kesinti sırası, kıdem / ihbar / izin); entegrasyon: teyit kapısı,
> dört göz, ay kilidi, onayda kesinleşme, muhasebe tahakkuku ve ödemesi, elden ödemenin kasadan, eşzamanlı hesap, fark bordrosu,
> işten çıkış, servis payı, izinler, otel kapsamı. Tam paket: entegrasyon 670/670, backend birim 657, sözleşme 522, ön yüz 80, derleme.
>
> **Demo** (`scripts/demo-payroll.mjs`, `demo-data.mjs` çağırır): 45 personel, 8 departman; Ocak–Ekim onaylı ve ödenmiş, Ekim'e fark
> bordrosu, Kasım hesaplanmış; avans, icra (dosya tutarında tamamlanan), nafaka, BES, servis payı.
>
> **Devir:** **52** — `Employee` ortak kayıt; İK puantajı `PayrollAttendance`'a yazar (kaynak `TIMESHEET`). **48** — bordro
> tahakkukunun gider tarafı (personel gideri, SGK işveren payı). **94** — MUHSGK (muhtasar ve prim hizmet) beyan verisi bordro
> satırlarından. **Canlıya alırken:** 1 migration; bordro ayarlarında işyeri ve sektör girilmeli, parametre setleri teyit edilmeli.

### 52. İK — Ali Kemal
**Gün sonu:** İzin talepleri onaylanıyor, vardiya çizelgesi yapılıyor, puantaj tutuluyor, özlük belgeleri saklanıyor.
- [x] Backend: `Leave` (+ `LeaveAdjustment`), `Shift`, `Timesheet`, `EmployeeDocument`, `HrSettings` + API (`/hr`); izin bakiyesi (4857 md. 53)
- [x] Ekran: İzin talebi (personel `/ik/benim`, İK personel adına) + onay kuyruğu (`LEAVE`, dört göz)
- [x] Ekran: İzin bakiyeleri (`/ik/izin-bakiyeleri`, elle düzeltme)
- [x] Ekran: Haftalık vardiya çizelgesi (`/ik/vardiya`, departman × gün, hafta kopyalama)
- [x] Ekran: Günlük puantaj (`/ik/puantaj`, giriş / çıkış / mola / mesai) + "Bordroya aktar"
- [x] Ekran: Özlük belgeleri (`/ik/belgeler`, yükle, süre takibi, hatırlatma)

> **📌 Modül 52 tamamlandı (25 Kasım 2026 — Ali Kemal).** Kararlar: **personel kaydı ortak** (51'in `Employee` / `Department`),
> personel kendi talebini kullanıcı hesabına bağlı kartla girer (`hr.self`); **yıllık izin hakkı 4857 md. 53** — tamamlanan yılda
> 14 / 20 / 26, 18 yaş altı ve 50 yaş üstü en az 20; hak yıl dönümünde doğar; bakiye = hak (`asOf`'a kadar) + elle düzeltme − onaylı
> yıllık izinlerin tamamı (ileri tarihli olsa da); **iş günü sayımı** hafta tatili ve resmî tatil düşülerek (md. 56), rapor / ücretsiz /
> doğum izni takvim günüyle; evlilik 3, vefat 3, babalık 5 gün sınırı. **Onay:** `LEAVE` onay türü (isteyen onaylayamaz, süresiz bekler);
> İK ayarı onayı kapatırsa İK girişi doğrudan onaylı; karar personele ve İK'ya `HR` zili; bekleyen talebin iptali onay isteğini
> konusuz (EXPIRED) bırakır; onaylı iznin iptali yalnız İK ve kilitli bordro ayına giremez. **Vardiya** personel × gün × saat
> (gece vardiyası ertesi güne taşar); çakışma hata, 11 saatten az dinlenme ve 45 saat/hafta üstü **uyarı**; hafta kopyalama çakışanı
> atlar. **Puantaj günlük** (geldi / gelmedi / hafta tatili / resmî tatil; izinli gün onaylı izinden, elle yazılamaz; ileri tarih yok;
> mesai = norm üstü); **Bordroya aktar** ayın özetini 51'in `PayrollAttendance` satırına kaynak `TIMESHEET` ile yazar (eksik gün =
> gelmedi + rapor / ücretsiz / doğum, tek tür ise kodu 01 / 21 / 15, karışıksa 12; çalışılan gün; bayram ve hafta tatili çalışması;
> mesai saati), 51'in ay kilidi ve bayat bordro kuralıyla. **Belgeler** diskte (`hr/<otel>/<personel>/<belge>.<uzantı>`), PDF / JPEG /
> PNG / WebP ≤ 5 MB, imza doğrulamalı; yumuşak silme; süresi `documentReminderDays` içinde dolacaklar 12 saatte bir İK'ya zil
> (belge başına 7 günde bir). **Ayarlar:** hafta tatili günü, günlük 450 / haftalık 2.700 dk norm, resmî tatiller (sabitler
> varsayılan, dinî bayramlar elle), izin onayı, hatırlatma günü.
>
> **API** `/hr`: `me` (+ `me/leaves`), `leaves` (+ `:id`, `:id/cancel`), `leave-balances`, `employees/:id/leave-balance`,
> `leave-adjustments`, `shifts` (+ `copy-week`), `timesheets` (+ `export-payroll`), `documents` (+ `:id/file`, `employees/:id/documents`),
> `settings`. İzinler yeni: `hr.view` / `hr.manage` / `hr.self` (müdür ve muhasebe üçü; ön büro, kat hizmetleri, F&B yalnız `hr.self`).
> Onay türü `LEAVE`; zil `HR`; olaylar `hr.leave.changed`, `hr.changed`; kanal `hr.changed`. Migration `20261125150000_hr`
> (CHECK: izin aralığı ve durum izi, vardiya saat biçimi, puantaj dakikaları, ayar aralıkları).
>
> **Ekran:** `/ik` sekmeli — İzinler, İzin bakiyeleri, Vardiya, Puantaj, Belgeler, Ayarlar; `/ik/benim` personelin kendi sayfası
> (bakiye, izinlerim, bu / gelecek hafta vardiyam, bu ayın puantaj özeti). Personel kartında İK kutusu.
>
> **Test:** sözleşme 9 (hak / yıl dönümü / 29 Şubat / iş günü / vardiya / puantaj / aylık özet / şemalar), entegrasyon 7 (talep →
> onay → bakiye → ziller, çakışma / bakiye / yasal süre, kendi iptali; ret, onaysız giriş, kilitli ay; bakiye listesi ve düzeltme,
> 50 yaş üstü; çizelge çakışma / dinlenme / kopyalama; puantaj izinli gün / ileri tarih / aktarım değerleri / kilitli ay; belge
> PDF / tür uyuşmazlığı / indirme / hatırlatma / silme; izinler ve kullanıcı bağı). Bordro, onay ve bildirim entegrasyon setleri
> yeniden koşturuldu.
>
> **Bilinçli devir:** 88 (işgücü planlama) `Shift.source = PLANNER` ile öneri yazacak; 76 (personel mobil) puantajı `Timesheet.source
> = MOBILE` ile; 78 stajyer hesapları. Yarım gün izin yok (tam gün); puantaj cihaz entegrasyonu (kart okuyucu) 62'de.

> **Modül 51'den not (3 Kasım 2026 — Ahmet):** `Employee`, `Department` ve `PayrollAttendance` 51'de kuruldu; İK aynı personel kaydını
> kullanır (ikinci personel tablosu açılmaz). Puantaj ekranı 51'in `PayrollAttendance` satırına kaynak `TIMESHEET` ile yazmalı; onaylı
> bordronun ayı kilitlidir (`PAYROLL_MONTH_LOCKED`), düzeltme 51'in fark bordrosuyla. İzin bakiyesi 51'in işten çıkışındaki
> "kullanılmayan izin" günlerine kaynak olur.

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** 88 (işgücü planlama) `Shift`'e öneri yazacak: vardiyayı departman × gün × saat
> aralığı × kişi olarak tut; yasal dinlenme ve haftalık saat sınırını kural fonksiyonu olarak dışa aç. 76 puantajı
> telefondan (QR + konum) girecek; 78 stajyerlere `INTERN` rolüyle süreli hesap açacak.

---

## 8. MİSAFİR DENEYİMİ

### 53. Temassız uygulamalar — arkadaşın
**Gün sonu:** Misafir gelmeden telefonundan check-in yapıyor, QR ile menüden sipariş veriyor, portalda folyosunu görüyor.
- [x] Backend: OnlineCheckin, GuestPortalSession tabloları; token'lı public linkler — oturum tablosu yerine rezervasyona bağlı imzalı `GuestPortalLink`
- [x] Misafir portalı (ayrı küçük React app): rezervasyonum, online check-in formu (kimlik, imza, kart), folyom, istek gönder, chat (8) — kart adımı 50 gelince (kullanıcı kararı)
- [x] QR menü sayfası (38'deki menü JSON'u; sipariş → 41) — **41'den hazır:** imzalı bağlantı + QR, misafir uçları ve sözleşme
  (bkz. 41 notu "53 için"); burada yalnızca misafirin gördüğü sayfa yapılır
- [x] Ekran (personel): online check-in yapanlar listesi, onayla → 6'daki check-in
- [x] Dijital anahtar butonu (62 tamamlanınca aktif) — portalda yerinde, pasif

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** portal 2.0'da başka modüllerin sayfalarını da taşıyacak: upsell (83), tesis
> rezervasyonu (99), hediye çeki (84), konaklama ortası nabız (81). Portalı sayfa eklenebilir (yol + menü kaydı) kur.

> **✅ Modül 53 tamamlandı (4 Kasım 2026 — Ahmet).** Kararlar (kullanıcı): her yetişkin için kimlik bilgisi + **zorunlu belge
> fotoğrafı** (açık rıza, saklama süresi sonunda otomatik silme); davet **otomatik + elle** (girişten N gün önce 9'un kanallarıyla;
> rezervasyondan kopyala / QR / yeniden gönder); portal **TR + EN + DE + RU**; kart adımı **50 gelince** (şimdilik ödeme tercihi + pasif
> "kartla ön ödeme"; kart numarası hiçbir yerde tutulmaz).
>
> **Bağlantı:** `/misafir/p/<kimlik>.<imza>` — rezervasyona bağlı, JWT sırrından türetilen anahtarla HMAC (41'den ayrı bağlam), sabit
> zamanlı karşılaştırma; rezervasyonda tek geçerli bağlantı (kısmi tekil index), yenileme eskisini iptal eder; iptal / gelmedi ve
> çıkıştan 14 gün sonra kapanır. Misafir uçları `/public/portal/:token` oturumsuz, `no-store` / `no-referrer`, belirteç istek günlüğünde
> maskeli. Hız sınırı **bağlantı başına**, üstünde IP tavanı (3.000 / dk; `lib/guest-rate-limit.js`, 41'in oda servisi uçlarıyla ortak):
> otel Wi-Fi'ı misafirleri tek NAT adresinden çıkarır, yalnız IP'ye göre sınır lobideki misafirleri birbirine kilitlerdi.
>
> **Online check-in:** girişten `checkinOpenDays` (7) gün önce açılır; yetişkin refakatçi ≤ yetişkin − 1, çocuk ≤ çocuk; yetişkine en az
> bir, kişi başına en fazla iki belge fotoğrafı (telefonda küçültülür, EXIF düşer; misafire geri gösterilmez — yalnız sayısı ve maskeli
> numara); kurallar + KVKK + fotoğraf rızası + ticari ileti tercihi + parmakla imza (PNG, sürümlü). Gönderim rezervasyon kilidi ve
> sürümle; işlem kaydına kimlik numarası yazılmaz; resepsiyon ziline `ONLINE_CHECKIN` uyarısı. Durumlar: inceleme bekliyor → onaylandı /
> düzeltme istendi (sebep misafire görünür, misafirin dilini gösteren alan) → giriş yapıldı (`guest.checked_in`; geri almada onaylıya
> döner). Misafir onaydan sonra değiştirirse yeniden incelemeye düşer.
>
> **71 ile değişti (24 Ara 2026):** fotoğraf artık yalnız **pasaportta ve isteğe bağlı** (KVK Kurulu ilke kararı 2025/2120: T.C. kimlik
> kartının kopyası alınamaz); otel ayardan tamamen kapatabilir (`askPassportPhoto`). Eski kart fotoğraflarını saatlik iş siler.
>
> **KVKK:** belge fotoğrafları çıkıştan (gelmeyende girişten) `documentRetentionDays` (7) gün sonra, bağlanmayan yükleme 48 saat sonra
> silinir; silinince kayıttaki kimlik numarası / doğum tarihi kopyası da temizlenir (ad, belge türü, uyruk, imza kalır).
>
> **Davet (9):** yeni tetikleyici `CHECKIN_INVITE` (`{portalLinki}`; TR / EN e-posta + SMS şablonu; kurulmuş otelde ilk davet şablonları
> yükler, silineni geri getirmez); iş 30 dk'da bir, otel başına 100'lük parçalar, 60 sn bütçe; elle gönderim 10 dk'da bir. Portal adresi
> (`publicBaseUrl`) ya da davetin gidebileceği açık kanal + etkin şablon yoksa tur başlamaz. Davet bir kanala satır açılınca "gitti"
> sayılır (iletişimsiz misafirde harcanmaz, bilgi eklenince sonraki turda gider); personelin iptal ettiği / yenilediği bağlantıya otomatik
> davet gitmez (elle gönderilir). Adaylar `[hotelId, status, checkIn, id]` indeksiyle imleçli; ayıklama parça içinde `IN` ile.
>
> **Folyo (misafire):** yalnız misafirin ödediği pencereler — şirket / acente penceresi (`payerName` dolu; kontrat fiyatı) gösterilmez,
> yalnız varlığı söylenir. Ödeme satırı folyonun para biriminde ve işaretli (iade / iptal eksi, iptal "Ödeme iptali"); dövizli ödemenin
> kendi tutarı altında.
>
> **Misafir uygulaması:** panelden ayrı Vite girişi (`frontend/guest`, `vite.guest.config.js`), `/misafir/` altında, `dist/misafir`'e
> derlenir (yayın adımı aynı). Sayfa kaydı `PORTAL_PAGES` (2.0 sayfaları bir satırla). Zod / sözleşme paketini taşımaz (104 KB gzip);
> sınırlar ve belge numarası kuralı `guest/src/limits.js`, sözleşmeyle testle bağlı. Sunucu derin bağlantıyı tanımazsa panelin
> `index.html`'i misafiri `/misafir/index.html?p=` ile yönlendirir (nginx ayarı gerekmez). Oda servisi sayfası 41'in uçlarıyla; portal
> içerideki misafire oda bağlantısını kendisi verir. Web sohbeti (8) kanal açıksa ve portal adresi izinliyse portalda.
>
> **Personel:** Ön büro → Online check-in (liste: giriş günü, durum sayıları, arama; inceleme penceresi: kişiler, belge fotoğrafları,
> imza, onaylar, onay / düzeltme, "Girişi yap"), portal ayarları (adres, günler, saklama, dört dilde karşılama / kurallar / KVKK metni,
> eksik dil ve sohbet uyarısı), rezervasyon ayrıntısında portal kartı (bağlantı, QR, davet, yenile / iptal, online check-in durumu).
> Giriş penceresi (6) online check-in'le dolu açılır.
>
> **API ve izinler:** `/guest-portal` — `settings`, `online-checkins` (+ `by-reservation`, `documents`, `signature`, `approve`, `reject`),
> `links/:reservationId` (+ `invite`); `/public/portal/:token` — ana sayfa, `check-in` (+ `photos`), `folio`, `requests`, `room-service`.
> İzinler `guest_portal.view` / `.manage` (müdür, ön büro), `guest_portal.setup` (müdür). Olaylar `online_checkin.changed`,
> `guest_portal.link.changed`, `guest_portal.settings.changed`; kanal `guest-portal.changed`.
>
> **Ölçüm** (`scripts/perf-guest-portal.mjs`; 550.500 rezervasyonlu otelde 30.000 bağlantı, 18.000 online check-in, 36.000 belge): liste
> 31–54 ms, arama 29–50 ms, ayrıntı 8 ms, misafir ana sayfa 19 ms, form 7 ms, fotoğraf 22 ms, gönderim 90 ms, davet turu (e-posta
> kanalı açık, gerçek bildirim satırı) 60 sn bütçede 1.399 davet, kalan 183 sonraki turda (~43 ms / davet, arka planda), silme turu
> 34 ms. Ölçümle düzeltilen: **liste 0,2–0,3 sn → 30–50 ms** (giriş günü kayıtta, indeksli;
> `reservation.updated` ile eşitlenir), **arama 0,9–1,8 sn → 30–50 ms** (onay kodu + adlar kayıtta, trigram), davet işi tur başına
> 100'le sınırlıyken zaman bütçeli döngü.
>
> **Demo** (`scripts/demo-guest-portal.mjs`, `demo-data.mjs` çağırır; adres `DEMO_PORTAL_URL`): 4 günün varışlarına bağlantı + davet,
> yarısına online check-in (bekleyen / onaylı / düzeltme), son girişlerde tamamlanmış; geçerli TC kimlik / pasaport; belge ve imza
> `scripts/assets/` altındaki "örnek belge" görselleri (gerçek kişi yok).
>
> **Testler:** entegrasyon (gerçek PostgreSQL, bütün suite) 680 / 680; backend birim 660, sözleşme 531, ön yüz 83 — hepsi geçti; iki
> derleme temiz. Öz incelemede bulunup testle kapatılan: belirtecin istek günlüğüne açık yazılması, IP başına hız sınırı (otel
> Wi-Fi'ı), acente penceresinin misafire görünmesi, dövizli / iade / iptal ödemenin yanlış yazılması, iletişimsiz misafirde davetin
> harcanması, iptal edilen bağlantıya otomatik davet, davet sorgusunun bütün otellerin kayıtlarını taraması.
>
> **Canlıya alırken:** 4 migration; yeni paket yok (`npm run build` iki uygulamayı derler); her otel portal ayarlarında adresi girip
> kaydetmeli (otomatik davet için), web sohbetinin izinli adreslerine portal adresini eklemeli; demo için yeniden yükleme.

### 54. Misafir yorum entegrasyonu + duygu analizi — Ali Kemal
**Gün sonu:** Google / Booking yorumları sisteme düşüyor; AI olumlu-olumsuz ve konu etiketi veriyor, cevap öneriyor; trend grafiği var.
- [x] Backend: `Review` (analiz aynı satırda, 1:1), `ReviewImport`, `ReviewAnomaly`; elle ekleme + Excel / CSV yükleme (API çekme yok — not)
- [x] insight-agent'a yorum işi (`review.analysis.requested`): duygu, −100…100 puan, konu, departman, dil, Türkçe özet, önerilen cevap; anomali işi
- [x] Ekran: Yorum listesi (kaynak, puan, duygu, konu, departman, cevap durumu; filtre)
- [x] Ekran: Yorum detayı + önerilen cevap → düzenle → kopyala → "cevaplandı"
- [x] Ekran: Trend (haftalık sayı / puan / duygu, konu ve departman dağılımı, anomaliler)
- [x] Anomali → müdüre zil (`REVIEW`)

> **📌 Modül 54 tamamlandı (27 Kasım 2026 — Ali Kemal).** **Otomatik çekme yok:** Google Business Profile API OAuth + Google'ın
> erişim onayını, Booking.com yorum API'si bağlantı ortaklığını istiyor; yorumlar elle ya da Excel / CSV ile gelir (Booking extranet ve
> Google dışa aktarım başlıkları otomatik eşleşir: `REVIEW_IMPORT_FIELDS`). Cevap platforma gönderilmez: kopyalanır, "cevaplandı"
> işaretlenir.
>
> Kararlar: yükleme modül 26'nın deseninde (tarayıcı okur, sunucu önizler, **ya hep ya hiç**, aynı istek kimliği ikinci kez yazmaz);
> olumlu / olumsuz ayrı sütunlar "Olumlu: … / Olumsuz: …" olarak birleşir; tarih yerel / ISO / ISO saatli / Excel seri günü; puan
> kaynağın ölçeğinde (Google / Tripadvisor / Airbnb 5, Booking / Expedia 10) ve %'ye çevrilir. **Mükerrer:** kaynak + dış kimlik, yoksa
> kaynak + gün + yazar + başlık + metin (büyük / küçük harf ve boşluk duyarsız); silinen yorumun anahtarı serbest kalır. **AI:** kuyruk
> işi dakikada en çok 40 yorumu ister (yükleme ajanı boğmasın), 30 dk'da sonuç yoksa yeniden; ajan kayıtlı değilse (model anahtarı
> yok) istemez, yorumlar "analiz bekliyor" kalır; yazanın adı modele gitmez; cevap yorumun dilinde, söz vermez, kişisel veri yazmaz.
> Personel etiketi düzeltebilir (`manuallyTagged`); "yeniden analiz" etiketi AI'a bırakır. **Anomali:** son 7 gün olumsuz / karışık
> konu sayısı ≥ 3 ve önceki 4 haftanın haftalık ortalamasının ≥ 2 katı ("Diğer" hariç); otel + konu + hafta başına bir kez, 6 saatte bir.
>
> **API** `/reviews`: liste (+ özet), `trends`, `import`, `:id` (+ `tags`, `reply`, `reanalyze`, sil). İzinler `reviews.view` / `.reply`
> (müdür, ön büro), `.manage` (müdür). Olaylar `review.analysis.requested` / `.completed`, `reviews.changed`; kanal `reviews.changed`;
> zil `REVIEW`. Migration `20261127090000_reviews`.
>
> **Test:** sözleşme 9 (ölçek, anahtar, hafta, anomali, Booking / Google başlıkları, satır okuma, şemalar), ajan +2 (yorum istemi
> kişisel veri taşımaz, ayrıştırma sınırları; etiket + cevap, AI yok / bozuk cevap), entegrasyon 2 (Booking dosyası önizleme / ya hep ya
> hiç / yazma / tekrar / mükerrer + sahte modelle analiz; elle ekleme, etiket, cevap, trend, anomali zili bir kez, silme, izinler).
>
> **Devir:** 80 / 81 / 102 aynı ajanı ve şemayı (duygu puanı, konu, departman, dil) kullanır. Google API erişimi alınırsa `reviews`
> modülüne çekme işi eklenir (dedupe dış kimlikle hazır).

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** insight-agent'ın çıktısını şemalı yaz (duygu puanı, konu, departman, dil):
> 80 (tercih çıkarma), 81 (konaklama içi duygu) ve 102 (kalite skoru) aynı ajanı ve şemayı kullanacak.
>
> **Modül 55'ten not (10 Kasım 2026 — Ahmet):** `shared/agents/insight-agent` kuruldu (55'in anket yorumları için): şemalı JSON çıktı
> (ton `POSITIVE/NEUTRAL/NEGATIVE/MIXED`, konu `SURVEY_TOPICS` listesinden en fazla 5, tek cümle Türkçe özet; dönem özetinde tema / pay /
> alıntı / öneri), ayrıştırma listeyle sınırlı (`prompt.js`: `parseAnalysis`, `parseInsight`), kişisel veri istemde yok. Yorum siteleri için
> yeni olay adıyla (`review.analysis.requested` gibi) handler eklenir; istemler kaynaktan bağımsız. Konu listesi `contracts/surveys.js`.

### 55. Anket & memnuniyet — arkadaşın
**Gün sonu:** Check-out'tan 1 gün sonra anket gidiyor; cevaplar toplanıyor; NPS ve AI özeti görünüyor.
- [x] Backend: Survey, SurveyQuestion, SurveyResponse tabloları + API; public cevap sayfası — **+ SurveyInvitation, SurveyAnswer, SurveyFollowUp(+Note), SurveyInsight, SurveySettings**; misafir sayfası `/misafir/a/:token` (53'ün misafir uygulamasında)
- [x] Backend: `guest.checked_out` + 1 gün → notification-worker anket linki gönderir — **zamanlanmış iş (15 dk) + 9'un kanalları; kullanıcı kararı: ara anket de (girişin ertesi günü)**
- [x] Ekran: Anket tasarımı (sorular, tip: puan / çoktan seçmeli / açık) — **+ NPS, dört dil, sıralama, arşiv**
- [x] Ekran: Cevaplar listesi + NPS skoru — **+ NPS raporu (eğilim, soru / bölüm puanı, cevap oranı) ve takip ekranları**
- [x] insight-agent özeti (açık uçlu cevapların ana temaları) — **+ her yoruma ton / konu etiketi**

> **✅ Modül 55 tamamlandı (10 Kasım 2026 — Ahmet).** Kararlar (kullanıcı): **çıkış sonrası + kısa ara anket**; düşük puanda **uyarı +
> takip kaydı**; yorum bağlantıları **herkese** (yalnız memnunlara göstermek Google kurallarına aykırı).
>
> **Anketler:** otelde tür başına bir anket (çıkış sonrası, ara anket), ilk okunuşta dört dilde varsayılan sorularla kurulur. Soru tipleri NPS
> (tek), 1–5 puan, seçenekli (tekli / çoklu), açık uçlu; konu (rapordaki bölüm), zorunluluk, dört dilde metin (eksik dil Türkçeye düşer,
> ekranda uyarı). Tasarım anketin `version`'ıyla iyimser kilitli; cevaplanmış soru silinmez (arşiv), tipi değişmez, cevaplanmış seçenek
> kaldırılamaz. Soru başına cevap sayısı tasarım ekranında 1.000'de kesilir ("1.000+").
>
> **Gönderim:** zamanlanmış iş 15 dk'da bir; çıkış sonrası çıkış anının otel günü + `postStayDelayDays`, saat `postStaySendHour`'dan
> (en fazla 2 gün geç); ara anket girişin ertesi günü `midStaySendHour`'dan, en az `midStayMinNights` gece, ayrılış gününe değil. Aynı
> misafire aynı tür `minDaysBetweenSurveys` günden sık değil, aynı turda aynı misafirin iki odası tek anket. Davet bir kanala satır
> açılınca "gitti" sayılır (iletişimsiz / kanal kapalıysa silinir, sonraki turda yeniden); kanal + şablon ya da portal adresi yoksa tur
> başlamaz. Zaman gerçek saat (gece kapanışına bağlı değil). Bildirim tetikleyicileri `SURVEY_POST_STAY` / `SURVEY_MID_STAY`
> (`{anketLinki}`; TR / EN e-posta + SMS şablonu; kurulmuş otelde ilk turda yüklenir).
>
> **Misafir:** `/misafir/a/<kimlik>.<imza>` (HMAC, anket bağlamı; anket ekranları personele göstermez, giden iletinin metni bildirim geçmişinde durur);
> bağlantı `linkValidDays` gün. Dört dil, uyruğa göre. Davet başına tek cevap (tekil kısıt); zorunlu / aralık / seçenek denetimi alan alan;
> anket bu arada değiştiyse sorular yenilenir. Bitince puandan bağımsız Google / TripAdvisor bağlantısı. Açık anket portal (53) ana
> sayfasında kutu. Uçlar bağlantı başına hız sınırlı (okuma 30, yazma 5 / dk) + ortak IP tavanı, belirteç günlükte maskeli.
>
> **Düşük puan:** NPS ≤ `lowNpsThreshold` (6) ya da bir puan ≤ `lowRatingThreshold` (2) → cevapla aynı işlemde takip kaydı + zil
> (`SURVEY_LOW_SCORE`; ara ankette kritik). Hedef içeride 2, çıkmışta 48 saat; üstlen / devret / bırak, görüşme ve not (değişmez),
> sonuç + açıklamayla kapanış (veritabanı kısıtı), yeniden aç. İşlem kaydına yorum metni yazılmaz.
>
> **Rapor:** NPS ve dağılımı, cevap oranı (davet / açılan / cevaplanan), puan ortalaması, haftalık / aylık eğilim (cevap sayısıyla), soru
> başına ortalama + dağılım, seçenek sayıları, bölüm puanları, AI konu / ton dökümü, takip özeti.
>
> **AI (insight-agent, `shared/agents/insight-agent`):** yorumlu cevap AI açıksa ton + en fazla 5 konu + tek cümle (şemalı JSON, listeyle
> sınırlanır, yalnız bekleyen cevaba yazılır, 30 dk'da yazılmazsa "etiketlenemedi"); dönem özeti (en yeni 150 yorum; tema, pay, alıntı, en
> fazla 3 öneri; aynı dönem için bekleyen tek istek; `surveys.setup`). Model ad, onay kodu, iletişim görmez. Otelin ana modeli
> (`conciergeModel`); AI kapalıysa her şey AI'sız çalışır.
>
> **API ve izinler:** `/surveys` — `settings`, `design/:kind` (+ `questions`, `order`, `remove`, `restore`), `responses`, `report`,
> `insights`, `follow-ups` (+ `assignees`, `assign`, `notes`, `resolve`, `reopen`); `/public/survey/:token`. İzinler
> `surveys.view` / `.follow_up` (müdür, ön büro), `surveys.setup` (müdür). Olaylar `survey.*`; kanal `surveys.changed`.
>
> **Ölçüm** (`scripts/perf-surveys.mjs`; 2 yıl: 150.000 davet, 60.000 cevap, 534.000 cevap satırı): rapor 30 gün / 1 yıl 151 / 183 ms,
> listeler 9–18 ms, ayrıntı 9 ms, takip 15 ms, tasarım 7 ms, misafir formu 9 ms, gönderim 86 ms, AI girdisi 193 ms, davet turu 400 çıkışta
> 19 sn (arka planda). Ölçümle düzeltilen: **1 yıllık rapor 0,4–0,6 sn → 0,18 sn** (puan dökümü ve davet sayımı yalnız indeksten,
> seçenek dökümü yalnız seçenekli soruların satırlarından), **tasarım 0,2 sn → 7 ms** (sayım 1.000'de kesilir).
>
> **Testler:** entegrasyon tam suite 691 / 691 (anket 9), backend birim 660, sözleşme 543, ön yüz 83, insight-agent 8.
>
> **Demo** (`scripts/demo-surveys.mjs`, `demo-data.mjs` çağırır): son 60 günün çıkışlarına davet, ~%34 cevap (lüks otel NPS dağılımı),
> dört dilde yorumlar ve `demo` modelli AI etiketleri, son günlerin ara anketleri, takipler (kapanmış / ilgilenilen / açık), dönem özeti.
>
> **Canlıya alırken:** 2 migration (`20261110090000_surveys`, `20261110100000_survey_report_indexes`); yeni çalışma alanı paketi
> `@hotelos/insight-agent` → `npm install`; otel anket ayarından anketleri açar (bağlantı tabanı portal adresi, kanal + şablon gerekir);
> demo için yeniden yükleme.

### 56. Sadakat programı — Ali Kemal
**Gün sonu:** Misafir her konaklamada puan kazanıyor, seviyesi yükseliyor, puanla indirim alıyor.
- [x] Backend: `LoyaltySettings`, `LoyaltyAccount`, `LoyaltyTransaction` (lot / FIFO); kazanma kuralı (`folio.closed` → harcama ÷ birim × seviye çarpanı) — aktör `loyalty-worker`
- [x] Ekran: Program kuralları (`/sadakat/ayarlar`: oranlar, sınırlar, süre, seviyeler ve avantajlar)
- [x] Ekran: Misafir kartına "puan / seviye" kutusu (22) + üye yap (açık rıza)
- [x] Ekran: Puan harcama (rezervasyon ayrıntısında "Puan kullan" → açık folyoya indirim kalemi)
- [x] Portala (53) puan görünümü

> **📌 Modül 56 tamamlandı (26 Kasım 2026 — Ali Kemal).** Kararlar: **kazanma folyo kapanınca** — rezervasyon sahibi misafir, uygun
> harcamadan (folyo kalemleri, vergi kalemleri hariç, indirimler düşülmüş) `floor(harcama / spendPerPoint × seviye çarpanı)` kazanır;
> acente / voucher ödemeli folyo ayara göre kazanmaz; spa kasasında ödenen tamamlanmış randevu ayara göre kazanır. Kaynak başına
> **hedefe eşitleme** (hedef − yazılmış): folyo yeniden açılınca geri alınır, yeniden kapanınca fark; aynı olay iki kez gelse de tek
> yazım. **Harcama açık folyoda indirimdir** — puan × puan değeri tutarında `DISCOUNT` kalemi (gelir türü seçilir), en az
> `minRedeemPoints`, folyo harcamasının en çok `maxRedeemPct`'i; önce puan FIFO düşülür (lot kaydı `consumed`), sonra kalem
> `postCharge` ile aynı istek kimliğiyle (çift gönderim tek kalem), kalem yazılamazsa puan iade; kalem iptal edilince
> (`folio.item.voided`) puan lotlarına iade. Muhasebe ayrıca bir şey yazmaz: indirim kalemi genel muhasebede 611'e gider (48).
> **Seviye** son 12 ayda kazanılan puanla (yükselişte `LOYALTY` zili, düşebilir); **süre** `expiryMonths` (0 = süresiz), 12 saatlik iş
> kullanılmamış lotları düşer ve seviye penceresini kaydırır. **Üyelik** otomatik (ilk kazanmada) ya da elle (KVKK açık rıza işareti);
> numara `SDK-000001`. Elle düzeltme gerekçeli (`loyalty.manage`; bakiyeden fazla düşülemez). Misafir kartları birleşince hesaplar
> birleşir (hedefte yoksa taşınır, varsa hareketler ve bakiye aktarılır, kaynak kapanır).
>
> **API** `/loyalty`: `settings`, `accounts` (+ `:id`, `:id/transactions`, `:id/adjust`), `guests/:id` (+ `enroll`),
> `reservations/:id` (+ `redeem`). İzinler yeni: `loyalty.view` (müdür, ön büro, muhasebe), `loyalty.redeem` (müdür, ön büro),
> `loyalty.manage` (müdür). Olaylar `loyalty.points.changed`, `loyalty.tier.changed`, `loyalty.changed`; zil `LOYALTY`; kanal
> `loyalty.changed`; manuel görev modülü "Sadakat". Portal özetine `loyalty` alanı. Migration `20261126090000_loyalty` (CHECK: lot
> kalanı, sıfır hareket, ayar aralıkları).
>
> **Test:** sözleşme 6 (puan hesabı, değer, en çok kullanım, FIFO, seviye, ayar şeması), aktör 3, entegrasyon 4 (aktör zinciriyle
> kazanma, yeniden açma / fark, acente ödemeli 0; kullanma, sınırlar, çift gönderim, iptalde iade, indirimli tutardan kazanma, Altın
> çarpanı; seviye zili, süre dolumu, elle düzeltme, birleştirme, portal; izinler ve elle üyelik). Misafir, folyo, portal, spa ve ödeme
> entegrasyon setleri yeniden koşturuldu.
>
> **Devir:** 80 (misafir tanıma) seviye ve `loyalty.tier.changed`'i VIP kuralında kullanır; 84 (hediye çeki / üyelik) ayrı ödeme
> aracıdır, puanla karışmaz; 102 kalite raporu `loyalty.points.changed`. Bilinçli sınır: rezervasyon fiyatına (giriş öncesi) puan
> uygulanmaz — kullanım folyo açıkken; puan kuponu (M31) üretilmez.

> **📌 Ali'ye not (modül 57, 19 Kasım 2026 — Ahmet):** spa ücreti iki yoldan kapanır: odaya yazılan `spa.charged` olayıyla folyoya düşer
> (`folio.closed` kuralınız onu kendiliğinden sayar); **spa kasasında** ödenen ise folyoya girmez (`SpaPayment`, olay
> `spa.payment.changed`). Spa harcamasına da puan verilecekse randevunun `reservationId` / `guestId`'si ve `totalDue`'su
> (`status = COMPLETED`) kaynak olarak kullanılabilir.

### 57. SPA & spor salonu randevu — arkadaşın
**Gün sonu:** Masaj / hamam / PT randevuları terapist takviminde; ücret folyoya yansıyor.
- [x] Backend: SpaService, Therapist, SpaAppointment tabloları + API; çakışma kontrolü — **+ SpaRoom, SpaTherapistHour, SpaBlock, SpaHold (terapist / oda EXCLUDE kısıtı), SpaSession, SpaPayment, SpaRoomCharge, SpaSettings**
- [x] Ekran: Hizmet listesi (süre, fiyat, gereken terapist) — **+ ekip ve çalışma saatleri, odalar, izin / bakım blokları, dört dilde ad**
- [x] Ekran: Randevu takvimi (terapist × saat) — **+ oda görünümü, boş hücreden randevu**
- [x] Ekran: Randevu formu (misafir / dışarıdan, hizmet, terapist, saat) → folyo kalemi — **+ randevu ekranı (tamamla, iptal / gelmedi bedeli, odaya yaz, spa kasası, geri al), grup dersleri, rapor, ayarlar**
- [x] Portaldan (53) randevu alma — **anında onay, ders kaydı ve yedek liste, iptal; dört dil**

> **✅ Modül 57 tamamlandı (19 Kasım 2026 — Ahmet).** Kararlar (kullanıcı): **PT + grup dersleri** (yoga / pilates kontenjan ve yedek
> listesiyle); ödeme **oda hesabı + spa kasası**; iptal / gelmedi bedeli **süre + oran, ayardan**; portaldan **anında onay**.
>
> **Tanımlar:** oda (bakım, hamam, stüdyo, spor salonu), terapist / eğitmen (unvan, cinsiyet, haftalık saat — günde 3 dilime kadar,
> verebildiği hizmetler), hizmet (kategori, birebir / grup, süre + temizlik arası, kişi başı fiyat × kişi, terapist sayısı — çift masajı
> 2, kontenjan, oda gerekip gerekmediği, portaldan alınabilirlik, TR / EN / DE / RU ad ve açıklama), izin / bakım bloğu (en fazla 60 gün).
> Hepsi `updatedAt` sürüm kilitli, ad tekil; ileri tarihli işi olan terapist / oda / hizmet silinmez (yumuşak silme, geçmiş okunur).
>
> **Yerleştirme:** saat açılış–kapanış içinde ve ayardaki aralığa (varsayılan 15 dk) oturmalı, terapist o gün o saatte çalışıyor olmalı;
> tutma = başlangıç → bitiş + temizlik arası. Terapist / oda boşsa otomatik: istenen kaynak, yoksa tercih edilen cinsiyet, sonra en az
> meşgul terapist; oda hizmetin odalarından boş olan. Son söz `SpaHold` üzerindeki iki **EXCLUDE (gist, tsrange)** kısıtında; otomatik
> atamada yarışı kaybeden 3 kez yeniden yerleşir. Aynı `requestId` ikinci randevu açmaz. Saat değişmeden terapist / oda değişirse aralık
> denetlenmez (ayar sonradan değişmiş olabilir).
>
> **Para:** `listPrice` = kişi başı × kişi; `price` gerekçe + `spa.supervise` ile değişir — açık randevuda (ikram, paket) ve **kasada
> kapanmış tamamlanan randevuda** (şikâyet telafisi: borç yeniden hesaplanır, fazlası onaylı iadeyle geri verilir; odaya yazılmışta
> düzeltme folyodan). Tamamlanınca `totalDue` folyonun vergi hesabıyla (`chargeLine`, SPA kategorisi; dahil vergide aynı, hariçte üstüne).
> Randevu ya **odaya** (`spa.charged` → billing-worker `postExternalCharge`, kaynak SPA) ya **spa kasasına** kapanır (kısmi ikisi kuruş
> farkı doğurur). Kasa: açıkta ön ödeme fiyat kadar, kapanmışta kalan kadar; iade alınan paradan (kapanmışta yalnız fazlası); büyük ödeme,
> her iade ve hatalı girişin iptali `SPA_PAYMENT` onayına (dört göz). Kasa ekranında "Spa" kaynağı; muhasebe `TreasuryChannel SPA`.
>
> **İptal / gelmedi:** başlangıçtan `freeCancelHours` (varsayılan 4) önce bedelsiz, sonra `lateCancelFeePct` (50), gelmedi `noShowFeePct`
> (100; yalnız saati gelmiş randevuda). İçerideki misafirde bedel odaya, dışarıdan gelende bakiye. Bedeli silmek yetkili + gerekçe. Yedek
> listedeki kayıt, seans iptali, konaklamanın iptali / gelmemesi bedelsiz. Para hareketi yoksa kapanmış randevu geri alınır (ekran engeli
> önceden gösterir).
>
> **Grup dersleri:** haftanın günlerinde tekrar (çakışan gün atlanır), kontenjan + yedek liste (seans satırı kilitli sayaçlar, kısıtla
> korunur); yer açılınca sıradaki asıla geçer ve bildirim alır; saat değişince kayıtların saati de değişir; toplu tamamlama süre bütçeli
> (içerideki ve kasada ödemesi olmayan odaya, diğerleri bakiyede).
>
> **Portal (53):** otelin spa ayarında açılır; en erken şimdi + `portalLeadMinutes` (120), konaklama başına `portalMaxActive` (4) açık kayıt,
> yalnız konaklama günleri; anında onay, spa'ya zil; saati gelmemiş kayıt portaldan iptal (bedel varsa onaydan önce gösterilir). Misafire
> personel notu, terapist ataması, kasa satırları gitmez. Okuma 60, yazma 10 istek / dk.
>
> **Bildirim ve olaylar:** `SPA_BOOKED` (açılınca / saat değişince / yedekten asıla geçince) ve `SPA_REMINDER` (`reminderHours` önce; iş 5 dk'da
> bir, `reminderSentAt` ile tek kez) — yalnız konaklamaya bağlı randevuda; şablonlar ilk kullanımda yüklenir. Konaklama iptal / gelmedi → ileri
> randevular bedelsiz kapanır; çıkışta açık randevu ya da borç spa'nın ziline. Olaylar `spa.appointment.changed`, `spa.session.changed`,
> `spa.payment.changed`, `spa.setup.changed`, `spa.charged`; kanal `spa.changed`.
>
> **API ve izinler:** `/spa` — `settings`, `setup`, `rooms`, `therapists`, `services`, `blocks`, `availability`, `calendar`, `appointments` (+ `price`,
> `complete`, `cancel`, `no-show`, `restore`, `room-charge`, `payments` + `void`), `stays`, `payments/:id/appointment`, `sessions` (+ `enroll`, `cancel`, `complete`), `report`;
> portal `/public/portal/:token/spa`. İzinler `spa.view`, `spa.book`, `spa.payment`, `spa.supervise`, `spa.setup`.
>
> **Ölçüm** (`scripts/perf-spa.mjs`; 50 bakım odası + 4 stüdyo, 56 terapist / eğitmen, 120 hizmet, 2 yıl + 60 gün: 272.000 randevu,
> 456.000 tutma): boş saat 21–28 ms (50 terapist × 50 oda), takvim 49 ms, listeler 18–30 ms (1 yıllık açık bakiye / gelmedi 63–66 ms),
> randevu ekranı 10 ms, dersler 12–15 ms, rapor 31 gün 80 ms / 1 yıl 587 ms, kasa 6–7 ms, hatırlatma turu 4 ms, boş saat → aç → ön ödeme
> 142 ms, derse kayıt 47 ms. Ölçümle düzeltilen: **1 yıllık rapor 1,1–1,3 sn → 0,59 sn** (çift terapistli randevunun pay sayısı randevu
> başına alt sorgu yerine pencere fonksiyonuyla).
>
> **Öz denetimde düzeltilen:** kasada ödenmiş tamamlanan hizmette şikâyet telafisi yapılamıyordu (fiyat yalnız açıkta değişiyordu, iade
> yalnız fazlayı kapsıyordu) → kasada kapanmış randevuda gerekçeli fiyat düzeltmesi; API ızgara dışı saati (10:07) kabul ediyordu → sunucuda
> aralık denetimi; geri alınamayacak randevuda "Geri al" etkin görünüyordu → sunucu engeli döner, düğme sebebiyle kapalı; boş randevu
> formunda hata görünmüyordu; rapor yüzdeleri noktalıydı ("%4.8" → "%4,8"); rapor kategorileri ilk 100 hizmetle sınırlıydı.
>
> **Testler:** entegrasyon tam suite 706 (705 + sırasız uyarı okuyan modül 47 testi sağlamlaştırıldı, tek başına geçti; spa 13), backend birim 691, sözleşme 573, çekirdek 52, ön yüz 83, billing-worker 25,
> accounting-worker 9; iki ön yüz derlemesi.
>
> **Demo** (`scripts/demo-spa.mjs`, `demo-data.mjs` çağırır; `--reset` otelin bütün spa verisini siler): ayar (07:00–22:00, portal açık),
> 8 oda / salon, 9 terapist ve eğitmen, 13 hizmet (çift masajı, hamam ritüeli, PT, dört dil), yoga (pzt–cmt 08:00) ve pilates dersleri;
> son 21 günün randevuları (odaya yazılan / kasada ödenen, ücretsiz ve geç iptal, gelmedi, sadakat indirimi) ve dersleri, bugünün panosu,
> önümüzdeki günler (portaldan gelenler, ön ödemeli), dolu ders + yedek liste, terapist izni ve hamam bakımı, onay bekleyen ön ödeme iadesi.
> Kasa ve folyo tarihleri randevunun gününe taşınır; spa kasası ön muhasebede eşlenir (demo: "Spa kasası").
>
> **Sınırlar:** dışarıdan gelen müşterinin spa kasası satışının mali belgesi (ÖKC fişi / e-Arşiv) 74'te, restoranla birlikte (Ali'ye not
> 74'te); hediye çeki ve spa / spor üyeliği 84'te; odaya yazılmış spa ücretinin sonradan düzeltmesi folyodan (15). Terapist doluluğu bugünkü
> haftalık saatlerden hesaplanır (geçmiş saat değişiklikleri ve izinler düşülmez; raporda yazılı).
>
> **Canlıya alırken:** 2 migration (`20261113090000_spa`, `20261113100000_spa_treasury_source`); yeni paket yok. Otel spa ayarından portalı
> açar; ön muhasebe kullanan otel Ayarlar → eşlemede **Spa** kanalını (nakit / kart) bir kasa / banka hesabına bağlamalı (yoksa spa
> tahsilatı muhasebe görevine düşer); bildirim şablonları ilk kullanımda yüklenir; demo için yeniden yükleme.


---

## 9. YASAL & ENTEGRASYON

### 58. Emniyet kimlik bildirimi (KBS) — Ali Kemal
**Gün sonu:** Her check-in sonrası misafir bilgisi KBS'ye otomatik gidiyor; hata olursa listede görünüp tekrar gönderiliyor.
- [x] Backend: `KbsSettings`, `KbsNotification`, `KbsLog` tabloları; sağlayıcı arayüzü (Test ortamı hazır; Emniyet KBS / Jandarma JKBS iskeleti)
- [x] Backend: `guest.checked_in` → kişi başına giriş bildirimi (aktör `kbs-worker`); `guest.checked_out` → çıkış; oda değişikliği; giriş / çıkış geri alma
- [x] Ekran: KBS ayarları (tesis kodu, kullanıcı, parola, zorunlu alanlar, bağlantıyı dene)
- [x] Ekran: Bildirim logu (durum, tekrar gönder, elle bildirildi) + mutabakat
- [x] Check-in formunda KBS için zorunlu alan kontrolü (cinsiyet, doğum tarihi, anne / baba adı, doğum yeri — ayara göre)

> **📌 Modül 58 tamamlandı (26 Kasım 2026 — Ali Kemal). Gerçek servis bağlantısı BEKLİYOR.** Emniyet KBS'si ve Jandarma JKBS'si
> herkese açık değil: otelin il emniyet müdürlüğünden / jandarmadan aldığı tesis kodu, kullanıcı, parola ve yazılım firmasına verilen
> servis dokümanı (adres, SOAP / XML şeması, hata kodları) gerekir. O güne kadar yalnız **Test ortamı** seçilebilir (dışarı göndermez;
> kabul / ret / ulaşılamaz davranışı ayardan); hazır olmayan sağlayıcı açık ayarda seçilemez. Doküman gelince yalnız
> `hotel/backend/src/modules/kbs/providers/official.js` yazılır ve sözleşmedeki `KBS_PROVIDER_READY` açılır — kuyruk, ekranlar aynı kalır.
>
> Kararlar: **bildirim kişi başına** (rezervasyon sahibi + belgesi girilen refakatçiler; belgesiz çocuk bildirilmez). Kişinin
> **zinciri**: aynı konaklamada iptal edilmemiş bildirimleri; yeni bildirim son halkaya bağlanır (`dependsOnId`) — çıkış / oda
> değişikliği, giriş bildirilmeden (ya da elle bildirildi işaretlenmeden) gönderilmez. Giriş geri alınınca gönderilmemiş bildirim
> iptal, gönderilmişse çıkışla kapatılır; çıkış geri alınınca yeniden giriş. Girişte oda verilmesi sahte oda değişikliği üretmez
> (bildirilen oda aynı). **Kimlik gönderim anında** kartın güncel halinden kurulur; listede yalnız maskeli belge. **Girişte zorunlu
> alan**: KBS açıkken belge + ayarın istediği ek alanlar (TC vatandaşı TC kimlikle ise ek alan istenmez); eksikse giriş olmaz, alan
> alan hata. Gönderici 30 sn'de bir (ve sıraya girince) `FOR UPDATE SKIP LOCKED` ile üstlenir; geçici hata 1 / 5 / 15 / 60 / 180 /
> 360 dk, hak bitince ve kalıcı hatada "gönderilemedi" + `KBS` zili; 2 saattir bildirilemeyen girişte kritik zil; takılı kurtarma 5 dk.
> Parola secret-box ile mühürlü, hiçbir cevapta dönmez.
>
> **API** `/kbs`: `settings` (+ `test`), `summary` (mutabakat), `notifications` (+ `:id`, `:id/retry`, `:id/manual`). Giriş önizlemesine
> `kbs` bloğu; misafir kartına ve giriş gövdesine `gender`, `birthPlace`, `fatherName`, `motherName`. İzinler `kbs.view` / `kbs.send`
> (müdür, ön büro), `kbs.manage` (müdür). Olaylar `kbs.notification.changed`, `kbs.settings.changed`; kanal `kbs.changed`; manuel
> görev modülü "KBS". Migration `20261126120000_kbs`, `20261126120100_kbs_reservation`.
>
> **Test:** sözleşme 9, aktör 3, entegrasyon 4 (zorunlu alan, kişi başına giriş + belgesiz çocuk, gönderim + referans, mutabakat, oda
> değişikliği, çıkış; geçici hata → hak bitince gönderilemedi + zil → tekrar gönder; kalıcı hata → elle bildirildi → bağlı çıkış;
> giriş geri alma; gönderimde eksik alan; gecikme zili; ayar / parola / izinler).
>
> **Devir:** 96 (yasal takvim) bekleyen / hatalı bildirimi ve mutabakatı buradan okur. Online check-in (53) cinsiyet / anne-baba adı
> toplamıyor; KBS açıkken yabancı misafirde girişte personel tamamlar.

> **Modül 53'ten not (4 Kasım 2026 — Ahmet):** online check-in her yetişkinin belge türü / numarası / uyruğu / doğum tarihini toplar;
> giriş penceresi bunlarla dolar, KBS bildirimi girişin kaydından gider (online check-in'in kendisi bildirilmez). Belge fotoğrafları
> KBS'ye gitmez, saklama süresi sonunda silinir.

### 59. Kimlik / pasaport okuma (OCR) — arkadaşın
**Gün sonu:** Check-in'de kimliğin fotoğrafı çekilince ad, soyad, TC / pasaport no, doğum tarihi otomatik doluyor.
- [x] Backend: OCR servisi bağlantısı (MRZ okuma; bulut API veya kütüphane)
- [x] Ekran: Check-in formunda "Kimlik tara" butonu (kamera / dosya)
- [x] Ekran: Okunan alanları göster → onayla → forma yaz
- [x] Kimlik görselini misafir kaydına ekle (KVKK: süre sonunda sil) — **karar: görüntü saklanmaz**, kayda "kimlikten okundu" işareti

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** son maddeyi başlamadan yeniden düşün — öneri: görüntü **saklanmasın**, yalnız
> makine okunur satır (MRZ) alanları alınsın ve okuma bitince görüntü silinsin; kayda alanlar + "kimlikten okundu"
> işareti yazılır (KVKK riski neredeyse sıfır). Telefon modu (personel misafirin yanında) ve kiosk modu (misafir
> kendisi) aynı okuma bileşenini kullanır (73'ün kamera bileşeni). Karar 59'a başlarken.

> **Modül 53'ten not (4 Kasım 2026 — Ahmet):** online check-in belge fotoğrafları (`OnlineCheckinDocument`, yalnız personel uçlarından)
> OCR'ın doğal girdisi: okunan alanlar misafirin yazdıklarıyla karşılaştırılıp inceleme penceresinde uyarı olabilir. Fotoğraflar saklama
> süresinde silinir; OCR süre dolmadan çalışmalı.

> **✅ Modül 59 tamamlandı (25 Kasım 2026 — Ahmet).** Kararlar (kullanıcı): okuma **tarayıcıda, cihazda** (tesseract.js 7 + resmi
> İngilizce LSTM modeli, dosyalar kendi kaynağımızdan `/ocr/…` — CDN / üçüncü taraf yok); **görüntü saklanmaz**; kapsam **giriş + online
> check-in kontrolü**; okunan kayıttakinden farklıysa **farklar gösterilir, personel seçer**.
>
> **Okuma (sözleşme `mrz.js`, sunucu ve tarayıcı aynı kod):** ICAO 9303 TD3 (pasaport 2 × 44), TD2 (2 × 36), TD1 (kimlik kartı 3 × 30 —
> yeni TC kimlik kartının arka yüzü). 7-3-1 sağlama haneleri (belge no, doğum, son kullanma, kişisel no, birleşik); OCR hatalarına karşı
> alan türüne göre düzeltme (rakam alanında O→0, I→1…), belge numarasında belirsiz karakterler en az değişiklikle ve birleşik sağlamayla
> birlikte denenir; OCR'ın dolguyu (`<`) K / L okuması ve yutması geri kurulur (tarayıcıdaki gerçek okuma çıktıları testte). Birleşik
> sağlama yalnız isteğe bağlı alanı korur: alan boşsa ya da sağlamalı TC no ise son hanenin bozulması okumayı geçersiz kılmaz. TC kimlik
> no kimlik kartında isteğe bağlı alandan, Türk pasaportunda kişisel numaradan (sağlamalı) okunur; Türk vatandaşında kimlik türü "TC no"
> (girişin mevcut kuralı, KBS anahtarı). ICAO 3 harfli kod → otelin uyruk listesi (D<<, GBD…, RKS dahil; vatansız / BM kodu tanınmaz,
> personel seçer). Doğum yılı yüzyılı, olmayan gün, süresi dolmuş belge (uyarı, engel değil).
>
> **Ekran:** `IdScanDialog` — kamera (arka kamera, belge çerçevesi), dosya (tarayıcı çıktısı / telefon fotoğrafı), online check-in'de
> misafirin yüklediği fotoğraf, ya da satırları elle yazma; okunan satırlar düzenlenebilir (belgeye bakıp düzeltme); karşılaştırma
> tablosu alan alan "Kayıttaki / Belgeden okunan" + aynı / farklı. Kimlik alanlarında varsayılan belgedeki (sağlamalı); **adda kayıttaki**
> (adın sağlaması yok — tarayıcı testinde OCR "MARIE<CLAIRE"ı "MARIE LCLATRE" okudu; Türkçe harf farkı fark sayılmaz). Aynı belge başka
> kartta varsa uyarı (numara gövdede gider, adres satırına / erişim günlüğüne düşmez). Giriş: misafir + her refakatçi "Kimlik tara",
> "Tarayarak ekle" (reşit olmayan doğum tarihi → çocuk önerisi), rezervasyondaki yanlış adı belgedeki gibi düzeltme (kart adı girişle
> birlikte; denetim izine eski ad). Misafir kartı (modül 22) düzenleme formu yeniden yazıldı (aşağıdaki 22 notu). Online check-in
> inceleme: fotoğraf başına "Belgeyi oku", hepsi için "Belgeleri oku" → **Belgeyle uyuşuyor / Uyuşmuyor: alanlar / Satır okunamadı /
> Belgenin süresi dolmuş**. OCR işçisi son okumadan 5 dk sonra bırakılır (sekmede ~30–50 MB tutmasın).
>
> **Sunucu (görüntü ve MRZ metni saklanmaz):** girişte / kart düzenlemede `documentRead { mrz, via }` gelirse MRZ **sunucuda yeniden
> ayrıştırılıp sağlanır** ve gönderilen kimlik alanlarıyla karşılaştırılır; tutarsa `Guest.idReadAt / idReadBy / idReadVia`
> (resepsiyonda tarandı / online check-in belgesinden), tutmazsa 422 "Kimlikten okunan bilgiler değiştirilmiş (alanlar)". Kimlik elle
> değişirse işaret silinir (`lib/id-read.js`, kimliği yazan her yer: giriş, refakatçi, kart, birleştirme — birleştirmede kalan kimliğin
> kartının işareti). Online belge okuması: `POST /guest-portal/online-checkins/:id/documents/:documentId/ocr { mrz | null }` → sonuç
> (`ocrStatus` MATCH / MISMATCH / UNREADABLE, tutmayan alanların **adları**, süresi dolmuş); değerler saklanmaz; online check-in sürümü
> ilerlemez; misafir yeniden gönderince eski sonuç düşer. Aynı belge: `POST /front-desk/identity-matches` (stays.manage) ve
> `POST /guests/identity-matches` (guests.manage), en fazla 5 kart, numara maskeli. Denetim izinde belge numarası maskeli, MRZ yok.
>
> **Ölçek:** okuma sunucuya yük getirmez (cihazda, 1–5 sn); ilk kullanım ~7 MB (çekirdek ~3,9 MB + dil 2,9 MB, önbellek). Eşleşme sorgusu
> `(hotelId, idNumber)` indeksinde. **Testler:** sözleşme MRZ 23 (ICAO örnek belgeleri, kurgusal TC kimlik kartı / Türk ve Alman
> pasaportu, gerçek OCR çıktıları), ön yüz karşılaştırma 6, entegrasyon modül 59 (okunan kimlikle giriş, değiştirilmiş / sağlamasız okuma
> reddi, ad düzeltme + refakatçi pasaportu, elle değişince işaretin silinmesi, kart okuması, eşleşme, online belge karşılaştırması +
> eskime + silinmiş belge + başka otel); tam set: birim 777, sözleşme 643, ön yüz 138, entegrasyon 805 / 805. Tarayıcıda: kurgusal Fransız pasaportu ve TC kimlik kartı görüntüsü gerçek OCR ile 1,5–2,6 sn'de
> okundu, giriş yapıldı (`STAFF_SCAN` yazıldı), kart düzenleme ve online inceleme denendi; **kamera bu ortamda denenemedi** (tarayıcı
> izni kapalı) — ilk canlı kullanımda telefonla denenmeli.
>
> **Canlıya alırken:** migration 20261125090000_id_document_read; `npm install` (yeni ön yüz paketleri tesseract.js 7.0.0,
> @tesseract.js-data/eng 1.0.0); derleme `dist/ocr` (~15 MB, tarayıcı yalnız ~7 MB indirir). Kamera HTTPS ister (canlı HTTPS). Demo
> belge fotoğrafları örnek görsel (MRZ yok) — "Belgeleri oku" onlarda "Satır okunamadı" der; gerçek belgeyle denenmeli.
>
> **Sınırlar:** NFC çip okuma (e-pasaport / yeni kimlik kartı çipi) tarayıcıdan yapılamaz — kiosk / yerel uygulama (73). Eski nüfus
> cüzdanı ve ehliyette MRZ yok (elle giriş). Kiosk modu (misafirin kendisi) 73'te aynı bileşenle.

### 60. Çoklu dil & çoklu para birimi — Ali Kemal
**Gün sonu:** Arayüz TR / EN arasında geçiyor; fiyatlar seçilen para biriminde görünüyor; günlük kur otomatik geliyor.
- [x] Frontend: i18n altyapısı (alan alan sözlükler `src/i18n/{tr,en}`, dil seçici, tarih / sayı formatı dile duyarlı)
- [x] Tüm mevcut ekranların metinlerini çeviri anahtarına taşıma — *(2 Aralık 2026 tamamlandı)* bütün ekran klasörleri TR + EN (yaklaşık 17.000 anahtar, 70 alan dosyası; `i18n/{tr,en}/<alan>.js`); sözleşme etiket tabloları `fromLabels` + elle EN; sabit `tr-TR` biçimleri etkin dili izler. **Bilinçli Türkçe:** sunucu hata mesajları ve sunucunun döndürdüğü rapor sütunları, Excel şablon başlıkları (okuyucu bunlara bağlı), kılavuz içeriği. Yeni ekran yazarken ilgili alan dosyasına TR + EN anahtar eklenir (`dictionaries.test.js` denetler).
- [x] Backend: ExchangeRate günlük çekme (TCMB), kur geçmişi (kaynak + bülten günü)
- [x] Ekran: Para birimi seçici (kullanıcı tercihi); fiyat gösterimlerinde yaklaşık karşılık (`MoneyText`)
- [x] Fatura ve widget'ta döviz desteği (fatura TL + döviz karşılığı notu; widget döviz seçici, yaklaşık fiyat, ön ödeme bağlantısı)

> **📌 Modül 60 tamamlandı (27 Kasım 2026 — Ali Kemal; çeviri kapsamı kullanıcı kararıyla "altyapı + ana ekranlar").**
> **TCMB:** herkese açık XML (`/kurlar/YYYYAA/GGAAYYYY.xml`, biçim gerçek bültenle doğrulandı); iş günü B'nin kuru = B'den önceki son
> bülten (hafta sonu atlanır, tatilde 404 → geriye; en çok 10 gün), ayardaki kur türü (döviz / efektif alış / satış), birim (JPY 100)
> bölünür. Saatlik iş + "şimdi çek"; elle girilen kur ezilmez (koşullu yazım), TCMB'den gelen değeri elle aynısıyla kaydetmek onaylar.
> Çekme sonucu ayarın sürümünü değiştirmez; bir otelin hatası işi durdurmaz; bülten tur başına bir kez iner.
> **Fatura:** TL kesilir; taslakta seçilen dövizin karşılığı kesimde kesim gününe kadarki son kurla (en çok 3 gün eski) hesaplanır,
> UBL notuna ve PDF'e yazılır (`FOREIGN_RATE_MISSING` / `FOREIGN_RATE_STALE`). Tam dövizli e-fatura (DocumentCurrencyCode ≠ TRY) yok.
> **Widget:** güncel kurlu ve kur ayarındaki dövizler; misafir seçer, fiyatın yanında "yaklaşık" karşılık; rezervasyon otelin para
> biriminde; modül 50'nin ön ödeme bağlantısı widget'ta gösterilir. **Kullanıcı:** `locale` (tr / en) ve `displayCurrency`;
> `PATCH /auth/me/preferences`. Migration `20261127120000_i18n_currency`.
>
> **Test:** sözleşme 3 (bülten günleri, kur, karşılık, şemalar), TCMB okuyucu 2 (gerçek bülten, arşiv adresi, tatil, HTTP hatası),
> entegrasyon 2 (çekme kuralları, elle öncelik, ulaşılamama, ayar sürümü; tercih, widget dövizleri) + fatura döviz karşılığı 1; ön yüz
> sözlük eşitliği testi.

### 61. Webhook & açık API — arkadaşın
**Gün sonu:** Dış sistemler API key ile bağlanıyor; istedikleri event'i kendi URL'lerine alıyor; dokümantasyon sayfası var.
- [x] Backend: ApiKey, WebhookSubscription, WebhookDelivery tabloları + API
- [x] Backend: public REST API (rezervasyon, müsaitlik, misafir; rate limit); OpenAPI dokümanı
- [x] Backend: webhook gönderici (event → URL; imza; tekrar deneme)
- [x] Ekran: API key yönetimi
- [x] Ekran: Webhook abonelikleri + teslimat logu
- [x] Doküman sayfası (Swagger UI)

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** anahtarları kapsamlı (scope) kur ve bir "uygulama" kavramı bırak: 86 uzaktan
> MCP istemcilerini (OAuth 2.1) buradan kaydedecek; 100 (acente portalı) ve 85'in webhook eylemi bu altyapıyı kullanacak.

> **✅ Modül 61 tamamlandı (26 Kasım 2026 — Ahmet).** Kararlar (kullanıcı): API **okuma + rezervasyon yazma** (açma /
> değiştirme / iptal; misafir yalnız okunur); webhook gövdesi **ince** (kimlik, durum, tarih, tutar — kişisel veri yok, ayrıntı
> API'den çekilir); doküman **Swagger UI, kendi sunucumuzdan** (swagger-ui-dist 5.34.1, CDN yok); webhook adresi **yalnız HTTPS,
> iç ağ yasak** (kayıtta ve gönderimde).
>
> **Kurulan:** *Uygulama* (ApiClient: ad, iletişim, dakikalık hız sınırı, API rezervasyonunun durumu — opsiyonlu / kesin, aç / kapat,
> yumuşak silme) → *anahtar* (`fhk_<önek>_<sır>`, yalnız SHA-256 özeti saklanır, bir kez gösterilir; kapsamlar
> availability:read / reservations:read / reservations:write / guests:read, yazma okumayı ister; süre; iptal) ve *webhook
> aboneliği* (HTTPS adres + 17 olay; sır şifreli saklanır, bir kez gösterilir; yenilenince eski sır 24 sa ikinci imza). Açık API
> `/v1`: otel, oda tipleri, müsaitlik + fiyat (fiyat motoru, kişi sayısıyla), rezervasyon listesi (`updatedSince` senkronu,
> imleç) / ayrıntı / açma (`Idempotency-Key` zorunlu, yer yoksa 409, onaya gitmez) / değiştirme / iptal (yalnız kendi açtığı,
> sürüm denetimi, iptal cezası silinemez), misafir listesi / ayrıntısı (kimlik belgesi hiç dönmez). Uçlar sözleşmedeki tablodan
> kaydedilir (`PUBLIC_API_ROUTES`) ve OpenAPI 3.1 dokümanı (webhook olaylarının gövdeleri dahil) aynı tablodan üretilir; tabloda
> işleyicisi olmayan uç varsa sunucu açılmaz. Panel: Yönetim → **Entegrasyon** (uygulamalar, uygulama kartı: anahtarlar, abonelikler,
> son 24 saat; teslimat logu: süzgeç, ayrıntı, yeniden gönder), `/api-docs/`. İzinler `integrations.view` (müdür) /
> `integrations.manage` (yönetici).
>
> **Güvenlik:** anahtar doğrulaması sabit süreli özet karşılaştırması; geçersiz anahtar denemesi IP başına dakikada 60'tan sonra 429;
> uygulama başına dakikalık sınır (`X-RateLimit-*`, 429 + `Retry-After`); işlem kaydında kişi "api:<uygulama> (fhk_<önek>)";
> API hata gövdesinden `details` atılır (eşleşen başka misafir kartı vb. sızmaz); misafir iletişimi başka adlı kartla çakışırsa
> yeni kart açılır (kart sızdırılmaz). Webhook gönderimi çözülen IP'ye bağlanır ve o IP denetlenir (`lib/ssrf.js`: özel / döngü /
> bağlantı-yerel / meta-veri / CGNAT / IPv6 ULA / eşlemeli), yönlendirme takip edilmez, cevabın yalnız başı okunur. İmza
> `X-FlexHotel-Signature: t=,v1=` (HMAC-SHA256, zaman imzaya dahil).
>
> **Teslimat:** olay commit sonrası yalnız isteyen açık aboneliklere kuyruğa yazılır (`(abonelik, olay)` tekil — outbox tekrarında
> çift teslimat yok); gönderici `FOR UPDATE SKIP LOCKED` ile sahiplenir, abonelik başına sırayla / abonelikler arası paralel
> gönderir, ulaşılamayan alıcıda turdaki diğerlerinin deneme hakkı yanmaz; 1 dk → 24 sa çizelgesiyle 8 deneme (Retry-After'a uyulur);
> art arda 20 başarısızlık **ve** 72 saat başarısızlıkta abonelik kendiliğinden kapanır + zil (`INTEGRATION`); yeniden açınca
> bekleyenler hemen gider; 30 gün saklanır. Sayaç yazımları sürümü (updatedAt) ilerletmez.
>
> **Ölçek:** anahtar satırı 60 sn, otelin abonelikleri 30 sn önbellekte (değişiklikte hemen silinir; abonelik yoksa iş olayı sorgu
> atmaz); "son kullanım" dakikada en fazla bir yazım; senkron için `(hotelId, updatedAt, id)` indeksleri (Reservation, Guest);
> teslimat taraması kısmi indekste; temizlik paketler hâlinde. **Testler:** sözleşme 15 (anahtar biçimi, kapsam gereksinimi, adres
> kuralı, deneme çizelgesi, kapanma kuralı, her olay örneğinin ince gövdesi + doküman şeması, OpenAPI), backend birim 9 (SSRF IPv4 /
> IPv6 / çözüm, imza + geçiş, anahtar özeti, Idempotency-Key, olay kataloğu, tablo ↔ işleyici), ön yüz 2 (kapsam seçimi),
> entegrasyon 12 (yukarıdaki her kural gerçek veritabanıyla); tam paketler yeşil (backend birim 786, sözleşme 660, ön yüz 140,
> entegrasyon 817). Tarayıcıda: uygulama açma, anahtar (bir kez, kopyalamadan kapatma
> uyarısı), kapsam seçimi, abonelik (http reddi, sır bir kez), API'den müsaitlik / rezervasyon (201, tekrar 200), gerçek
> göndericiyle teslimat (`.invalid` adres → "Alan adı çözülemedi", yeniden denenecek), teslimat ayrıntısı, Swagger UI (10 uç, 18
> webhook, şema hatası yok), mobil.
>
> **Canlıya alırken:** migration 20261126090000_open_api_webhooks; `npm install` (swagger-ui-dist 5.34.1 — kök package.json'da
> `scarfSettings.enabled: false`: paketin kurulum istatistiği kapalı); derleme `dist/api-docs`; nginx'te değişiklik yok
> (`/api/v1` → backend, `/api-docs/` statik). Demo: "Kurumsal seyahat aracı (örnek)" (anahtarları kullanılamaz, abonelik
> duraklatılmış ve `.invalid` adreste — dışarıya istek yok), 18 API rezervasyonu, teslimat geçmişi.
>
> **Sonraki modüllere:** 86 (uzaktan MCP, OAuth 2.1) istemcileri uygulama olarak kaydedebilir; 100 (acente portalı) uygulamayı
> acenteye bağlayacak (bu modülde uygulama–acente bağı yok: okuma kapsamı otelin bütün rezervasyonlarıdır); 85'in webhook eylemi
> `WEBHOOK_EVENTS` / gönderici altyapısını kullanır. Hız sınırı sayacı süreç içidir (tek süreçte doğru; çok süreçte paylaşılan
> depo gerekir).

### 62. Donanım entegrasyonları — Ali Kemal
**Gün sonu:** Check-in'de kapı kartı kodlanıyor, oda telefonu açılıyor; check-out'ta kapanıyor; POS cihazından ödeme sonucu geliyor.
- [x] Backend: Device, DeviceLog tabloları; ortak adaptör arayüzü (`encodeKey`, `revokeKey`, `openLine`, `closeLine`, `chargeCard`)
- [x] Adaptör: 1 kapı kilidi markası
- [x] Adaptör: 1 santral
- [x] Adaptör: 1 POS cihazı
- [x] Ekran: Cihaz tanımları + bağlantı testi
- [x] Check-in / check-out akışına cihaz adımları; hata olursa manuel görev

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** cihaz çerçevesi 2.0'da iki tür daha taşıyacak: 74 yazarkasa (ÖKC, GMP3: fiş
> bas, iptal, Z raporu) ve 89 oda yönetim sistemi (GRMS: sensör olayları, klima / sahne komutları). Adaptör arayüzünü
> sabit yöntem listesi yerine yetenek (capability) bazlı kur; cihaz olayları durum değişince yazılsın, ham akış değil.
> 101 (sesli santral) çağrı devri için santral adaptörünü kullanacak.

> **Modül 53'ten not (4 Kasım 2026 — Ahmet):** portal ana sayfasında "Dijital anahtar" kutusu pasif bekliyor (`features.digitalKey`);
> anahtar, içerideki konaklamanın odasına ve portal bağlantısına bağlanmalı (oda değişince / çıkışta geçersiz).

> **✅ Modül 62 tamamlandı (2 Aralık 2026 — Ali Kemal).** Kararlar: kullanıcı kuralı "her cihaz türü için birden çok sistem hazır
> olsun; dokümanı herkese açık olan gerçek yazılsın, olmayan listede **doküman bekliyor** olarak dursun, uydurma uç nokta yok";
> POS cihazında karar verilmedi → yalnız yetenek + Test.
>
> **Kurulan:** *Yetenek tabanlı arayüz* — sabit yöntem listesi yok; sağlayıcı kataloğu (`contracts/devices.js`) her sistemin
> yeteneklerini, bağlantı formu alanlarını, durumunu (Hazır / Yazıldı — saha denemesi bekliyor / Doküman bekliyor) ve kaynak
> belgesini taşır; kuyruk eylemi yetenek yoksa eşdeğeriyle kurar (taşıma yoksa kapat + aç). 74 (ÖKC) ve 89 (GRMS) yeni kategori +
> yetenekle aynı çerçeveye eklenir; 101 çağrı devri santral adaptörüne yetenek ekler. *Köprü* (`hotel/device-bridge`, bağımlılıksız
> Node paketi): otelin bilgisayarında çalışır, buluta dışarı doğru bağlanır (`/device-bridge/config`, uzun bekleme `/poll`,
> `/commands/:id/result`), anahtar `fdb_…` (yalnız SHA-256 özeti saklanır, bir kez gösterilir, yenile / iptal). Test cihazları
> köprüsüz sunucuda çalışır. *Veri:* DeviceBridge, Device (sırlar secret-box ile şifreli JSON, kategori başına tek açık cihaz —
> kısmi tekil indeks), DeviceCommand (olay kimliğinden tekil anahtar, aynı cihaz + konaklama sırayla, 15 sn / 1 dk / 5 dk yeniden
> deneme, takılı kurtarma 5 dk), DeviceLog (yalnız durum değişimi). Migration `20261202160000_devices`. *Akış* (abone):
> giriş → yeni kart (girişte seçilen sayı + kodlayıcı; 0 = kart yok) + hat aç; oda değişikliği → taşı (ya da kapat + aç);
> çıkış / giriş geri alma → iptal / kapat (gitmemiş açma komutu iptal edilir); çıkış geri alma → yeniden kart + hat. Hata:
> denemeler bitince "Yapılamadı" + **Donanım** manuel görevi + zil (DEVICE); tekrar dene / elle yapıldı / iptal görevi kapatır;
> görev ekranından tamamlanan görev komutu "elle yapıldı" yapar. Girişi hiç engellemez. *Ekranlar:* Yönetim → Donanım →
> Cihazlar (sistem kartları, bağlantı formu, Bağlantıyı test et), Köprüler (anahtar + Windows / Linux komutu), Komutlar (süzgeç,
> ayrıntı / durum geçmişi, tekrar dene, elle yapıldı, iptal); check-in'de kart sayısı + kodlayıcı; rezervasyonda "Kapı kartı ve
> telefon" kartı (kart kopyala / yeniden kodla, rahatsız etmeyin, uyandırma). İzinler `devices.view / operate / manage`, olaylar
> `device.*`, canlı kanal `devices.changed`. Kılavuz: yeni bölüm 17-donanim.md.
>
> **Gerçek (herkese açık belgeden yazıldı, sahte sunucularla test edildi; gerçek donanımla saha denemesi bekliyor):** FIAS kilit
> arayüzü (Oracle FIAS 2.20.25: LS/LD/LR/LA el sıkışma, KR/KD/KM/KZ → KA, PMS tarafı TCP sunucusu, STX/ETX) — Vingcard Visionline /
> Salto / dormakaba / Onity'nin FIAS lisanslı kurulumları; Salto PMS Industry Standard (TCP, STX/ETX/LRC, 0xB3 ayırıcı; CN / CC / CO —
> resmî doküman iş ortağına verildiği için herkese açık MIT lisanslı istemci github.com/bookingexperts/salto başvuru alındı);
> Asterisk / FreePBX / Issabel AMI (Login, DBPut / DBDel AstDB `HOTEL/<dahili>/state|class|name|lang`, FreePBX `DND/<dahili>`,
> Originate uyandırma; kılavuzda arama planı kod parçası); FIAS santral (GI / GO / GC / RE / WR, santralden PS → PA + konuşma
> kaydı) — Alcatel, Panasonic, Avaya, Yeastar, Grandstream ve 3CX Otel Modülü (Fidelio uyumlu). **Hazır:** Test kilit / santral /
> POS. **Doküman bekliyor (listede, açılamaz):** Vingcard Visionline doğrudan, dormakaba Ambiance / Saflok doğrudan, Onity
> doğrudan, Karel. **POS cihazı:** yalnız `chargeCard` yeteneği + Test (banka / marka kararı bekliyor).
>
> **Kalan:** sahada gerçek donanımla deneme (önce Salto ve FreePBX); doküman gelen markaların doğrudan adaptörü; santralden gelen
> ~~konuşma ücretinin folyoya kendiliğinden işlenmesi~~ — yapıldı (4 Ara: santral cihazında tarife — dakika ücreti + kâr payı, santral tutarı esas; `phone.call.charged` → billing-worker → folyoya `PHONE` kaynaklı "Diğer" kalemi, oda + arama zamanı referansıyla tekil; boş odada görev); Asterisk CDR
> (sürekli AMI bağlantısı); köprünün Windows hizmeti olarak kuran paketi; POS cihazı seçimi ve folyoya ödeme; 53'ün "Dijital
> anahtar" kutusu pasif kalır (mobil anahtar kilit üreticisinin ayrı hizmeti — kapsam dışı).

### 63. Multi-tenant zincir konsolu — arkadaşın
**Gün sonu:** Zincir yöneticisi birden çok oteli tek panelden görüyor; otel arası geçiş yapıyor; zincir raporu alıyor.
- [x] Backend: HotelGroup, UserHotel tabloları; kullanıcı → birden çok otel yetkisi
- [x] Backend: zincir raporu (oteller karşılaştırmalı doluluk / gelir)
- [x] Ekran: Otel listesi + yeni otel ekleme sihirbazı (ayarlar 1'i kopyala)
- [x] Ekran: Üst barda otel seçici
- [x] Ekran: Zincir dashboard'u
- [x] Ekran: Merkezi kullanıcı yönetimi

> **FlexAI 2.0'dan not (3 Kasım 2026 — Ahmet):** `HotelGroup` / `UserHotel` 2.0'da üç yerde kullanılacak: 75 (sahip birden
> çok oteli görür), 77 (Akademi sınıfı = eğitim otelleri grubu), 104 (karşılaştırma kümeleri). "Yeni otel sihirbazı"nı
> servis fonksiyonu olarak dışa aç: 69 (göç) ve 77 (eğitim oteli kurulumu) aynı fonksiyonu çağıracak.

> **✅ Modül 63 tamamlandı (26 Kasım 2026 — Ahmet).** Kararlar (önerilenler, kullanıcı "sorma, önerileni seç" dedi): kişinin
> **ana oteli** `User.hotelId` + rolü olarak kalır, başka otellere erişim `UserHotel` (otel başına rol); oturum her zaman bir
> otelde açılır, yetkiler **o otelin kendi rol matrisinden**; otel en fazla bir zincirde.
>
> **Kurulan:** *Oturum* — token `hotelId` (açık otel) + `homeHotelId` + rol; ana otel dışındaki token her istekte erişimle
> doğrulanır (`sessionRole`, 30 sn önbellek, değişiklikte commit sonrası silinir) → erişim kalkınca bir sonraki istek 401,
> yenileme kişiyi ana oteline döndürür, ekran uyarır. `/auth/hotels` (seçici listesi), `/auth/switch-hotel` (eski yenileme
> token'ı iptal). *Soket* artık erişim token'ıyla doğrulanır (önceden istemcinin söylediği e-posta — oteller arası sızıntı
> riskiydi); token'sız bağlantı hiçbir odaya katılmaz. *Zincir* (`/chain`): kurma / adlandırma (sürüm kilidi), otel listesi
> (imleç), **yeni otel sihirbazı** — dışa açık servis `createHotelFromTemplate(tx, { identity, source, copy, groupId })`
> (genel parametreler, oda tipleri, vergiler, sezonlar, rol matrisi; açık alan listeleri + dmmf kapsama testi; para birimi
> farklıysa oda tipi ve tutarlar kopyalanmaz), var olan oteli ekleme / çıkarma (son otel çıkınca zincir silinir); **pano** (bu
> gece doluluk, gelecek / gidecek / konaklayan, oda geliri, ADR, RevPAR) ve **rapor** (dönem, geçen yıl, Excel) — otel başına
> mevcut hesaplar, 4 paralel, para birimine göre toplam, kişinin o otelde `chain.view` taşımadığı oteller gizli; **merkezi
> kullanıcılar** — liste (imleç, otel süzgeci, arama), erişim ver / değiştir / kaldır (`membershipChangeError`: kendine
> dokunulmaz, ana otel erişimle verilmez, hedef otelde `users.manage`, yönetici rolünü yalnız o otelin yöneticisi), zincirden
> kullanıcı açma. Son yönetici: ana oteldeki kural erişimle gelen yöneticileri de sayar; pasife alınan kişi bir otelin erişimle
> tek yöneticisiyse reddedilir. Personel kimliği ve ad çözümlemesi (işlem kaydı, aktör paneli, görevler, vardiya) erişimle
> gelen kişiyi tanır. İzinler `chain.view` (müdüre varsayılan) / `chain.manage` / `chain.users`. Ekran: üst bar otel seçici
> (2+ otelde; 8 otelden arama; telefonda yalnız simge, liste tam genişlik), `/zincir` (Pano, Rapor, Oteller, Kullanıcılar).
> Demo: `demo-chain.mjs` — "Flex Otelleri (örnek)" zinciri + sihirbaz servisiyle ikinci otel "Flex Bodrum Marina (örnek)"
> (`DEMO-BDR`, kendi demo verisiyle) + DEMO yöneticilerine / müdürlerine erişim.
>
> **Kendi denetimimde bulunup düzeltilen:** ana sayfanın "Canlı bağlantı" kartı ilk bağlantıyı kaçırıp "Kopuk" kalıyordu;
> pano / rapor satırlarında tablo anahtarı yoktu; erişim token'ı süresi dolarken yapılan otel geçişi iptal edilmiş yenileme
> token'ıyla düşüyordu; telefonda otel seçici menü düğmesinin üstüne biniyordu; pasife almada erişimle tek yönetici korunmuyordu;
> bordro demosunun onaylayanı erişimle gelen yöneticiyi görmüyordu. Ayrıca rezervasyon arama testinin rastgele otel kodu "101"
> içerdiğinde kırılması (eski, aralıklı) giderildi.
>
> Paketler yeşil: backend birim 806, sözleşme 699, ön yüz 170, entegrasyon 856 (tam koşuda yerel veritabanı bir an
> erişilemez olunca düşen 2 dosya yeniden koşturuldu: 43/43).
>
> **Ali'nin 50 / 54 / 60'ıyla birleşimde (26 Kasım):** dil / gösterim para birimi tercihi `User.hotelId`'ye göre
> yazılıyordu → başka otelde (erişimle) çalışan zincir üyesi tercih değiştirince 401 ile oturumdan düşüyordu; tercih artık
> kişiye göre yazılır, önce o otele erişimin sürdüğü denetlenir (entegrasyon testi eklendi). Tercih kaydı tarayıcıdaki
> oturumdan açık oteli siliyordu (sayfa yenilenince seçici kayboluyordu) → düzeltildi. Zincir menüsü, otel seçici ve
> "erişiminiz kaldırıldı" uyarısı İngilizce sözlüğe eklendi. Migration adı Ali'nin aynı zaman damgalı `reviews`
> migration'ından sonraya alındı: `20261127130000_chain_console`. Yeni otel sihirbazı sanal POS ayarını kopyalamaz (anahtar
> otele özeldir) ve kur ayarını kopyalamaz (yeni otelde TCMB çekme kapalı başlar). Birleşik paketler yeşil: backend birim
> 814, sözleşme 717, ön yüz 200, çekirdek 52, entegrasyon 867.

---

## 10. DİKEY PAKETLER

Hepsi aynı çekirdeği kullanır. Her paket: kendi manifest'i, birkaç ek tablo, birkaç ekran, "oda" kavramının yeniden adlandırılması.

### 64. Apart / rezidans — Ali Kemal
**Gün sonu:** Daireler uzun dönem kiralanıyor, aylık fatura ve aidat kesiliyor, sayaç okuması giriliyor.
- [x] Oda → daire; uzun dönem sözleşme tablosu
- [x] Aylık otomatik faturalama (kira + aidat + sayaç)
- [x] Sayaç okuma ekranı (elektrik / su)
- [x] Kiracı portalı (53'ün uyarlaması)

> **Yapıldı (2 Aralık 2026):** üçüncü dikey paket (65 / 67 deseni): `Hotel.vertical = APARTMENT`, bildirge (menü "Apart",
> "Odalar" → "Daireler", gecelik kalem "Kira", konaklama temizliği yok). **Daire = çekirdeğin odası** + `ApartmentUnit` (blok,
> kat, tip, m², eşya, sayaç numaraları, varsayılan kira / aidat). **Kira sözleşmesi = daireye açılan rezervasyon** (`Lease`; en
> çok 12 ay, uzatma ardışık yeni sözleşme; yeni kiracı formdan, çekirdeğin `GUEST_MATCH` kuralıyla). Kira gecelere **takvim
> ayına göre** dağılır (`rentNights`: tam ay = aylık kira, kısmi ay orantılı, kuruş farkı son gecede); varsayılan kira dışı kira
> `apartment.manage` ya da fiyat yetkisi ister. Çekirdeğin rezervasyon ekranından tarih / tip / fiyat değişmez (409
> `LEASE_MANAGED`). **Aylık döngü** (`apartment/billing.js`, 30 dk'lık iş + "Döngüyü şimdi çalıştır"): dönem = takvim ayı ∩
> sözleşme, sırayla; dönem bitince aidat (orantılı) yazılır, son dönem değilse yeni folyo penceresi açılıp sonraki ayın
> kalemleri oraya taşınır, dönem folyosunun bakiyesi kiracının carisine ("Acente / cari", sistem aktarımı) aktarılır, folyo
> kapanır → fatura taslağı (çekirdek); `LeaseBillingPeriod` DONE. Kural hatası (fazla ödeme, bekleyen iptal / onay) → FAILED +
> `APARTMENT` zili, sonraki çalışma yeniden dener. Son dönem çıkıştan sonra; sözleşmeli çıkış artı bakiyeyi beklemez (cari
> taşır). **Sayaç** (elektrik / su / doğalgaz / ısınma): tüketim × birim fiyat (ayar) → okuma günü oturan kiracının folyosuna;
> boş dairede başlangıç; son okuma geri alınır (folyo kapanmadıysa). **Portal:** "Kira sözleşmem" kartı (dönemler, fatura no,
> cari bakiye, sayaçlar). İzinler `apartment.view / lease / manage`; olay `apartment.changed`; tesis türü süren sözleşme varken
> değişmez. Bilinen sınırlar: depozito folyoya ödeme olarak alınmaz (fazla ödeme döngüyü durdurur); sözleşme folyosu
> bölünmez / yönlendirilmez; ödeme ve yevmiye döngü günü tarihli. Kılavuz: `16-apart.md`.

### 65. Yurt yönetimi — arkadaşın
**Gün sonu:** Öğrenciler yatak bazında kayıtlı; dönemlik ücret, veli bilgisi, giriş-çıkış ve yemek listesi çalışıyor.
- [x] Oda → yatak; öğrenci kartı (veli, okul)
- [x] Dönemlik kayıt ve taksitli ücret
- [x] Giriş / çıkış kontrolü (kart okuyucu veya manuel)
- [x] Haftalık yemek listesi ekranı

> **✅ Modül 65 tamamlandı (26 Kasım 2026 — Ahmet).** İlk dikey paket. Kararlar (önerilenler, kullanıcı "sorma, önerileni
> seç" dedi): **tesis türü** `Hotel.vertical` (otel / öğrenci yurdu) ve paket bildirgesi `contracts/verticals.js` (menü
> bölümü, çekirdek menü adları, konaklama temizliği) — 64 / 66 / 67 / 68 aynı yere ekler. **Yatak = çekirdeğin odası**
> (`Room.dormRoomId` + harf: 101-A); **dönemlik kayıt = yatağa dönem boyunca açılan rezervasyon** (elle fiyat: dönem ücreti −
> indirim, gecelere dağılır, gün kapanışı tahakkuk eder) + taksit planı; ayrı ödeme defteri yok — taksitlerin ödenen kısmı
> folyoların ödemelerinden hesaplanır (en eski vade önce). Böylece oda planı, ön büro girişi / çıkışı, folyo, kasa, fatura ve
> KBS yurtta değişmeden çalışır.
>
> **Kurulan:** *Odalar* (kız / erkek / karma, kat, blok; yataklar birlikte açılır, numara değişince yeniden adlanır, yatak
> ekle / kaldır — kaldırma çekirdeğin `deleteRoomInTransaction` kurallarıyla, oda cinsiyeti öğrencilerle çelişemez).
> *Öğrenci kartı* (misafir kartı + okul / bölüm / sınıf / öğrenci no / giriş kartı / beslenme notu; 1–4 veli, tek "ilk
> aranacak"; aynı telefonda başka adlı kart varsa çekirdeğin `GUEST_MATCH` sorusu; misafir birleştirmede öğrenci kartı
> taşınır, ikisinde de varsa reddedilir). *Dönemler* (tarih, pansiyon, varsayılan taksit planı, yatak tipine göre ücret; kaydı
> olan dönemin tarihi / pansiyonu kilitli; kayda aç / kapat). *Kayıt* (cinsiyete uygun, ücreti olan, boş yataklar oda
> arkadaşlarıyla; dönem başladıysa kalan gece ücreti önerisi; indirim `dormitory.manage` + gerekçe; `createReservation`'a
> eklenen `onCreated` kancasıyla rezervasyon + kayıt + plan tek transaction; aynı dönemde ikinci kayıt öğrenci satırı
> kilitli reddedilir; planı yeniden kurma). *Taksit ekranı* (dönem özeti, gecikmiş / 7 gün / borçlu / ödenmiş, velinin
> telefonu, gecikme günü). *Kapı* (USB okuyucu kapı ekranı + açık API turnike ucu `/v1/dorm/access` kapsam
> `dorm-access:write`; yön son duruma göre, yalnız yerleşik öğrenci geçer, red de kayda geçer, 20 sn çift okutma koruması,
> giriş saati sınırından sonra geç giriş, izinli dönüş geç değil; kartsız elle giriş-çıkış). *İzin* ve *yoklama* (içeride /
> izinli / yok, velinin telefonu). *Ziller* (5 dk: sınır geçince eksik öğrenci — gecede bir; 30 dk: gecikmiş taksit — günde
> bir; ayar satırında koşullu sahiplenme). *Yemek listesi* (haftalık ızgara, sürüm denetimi, geçen haftayı kopyala, yazdır).
> Menü yalnız yurtta: Yurt bölümü; "Odalar" → "Yataklar", "Oda planı" → "Yatak planı" (İngilizcesiyle). Yurtta yatak başına
> günlük konaklama temizliği görevi açılmaz. Ayarlar → Otel bilgileri → Tesis türü (yurtta süren kayıt varken değişmez);
> zincirde sihirbaz türü de kopyalar. İzinler `dormitory.view / enroll / access / manage / meals`. Kılavuz bölümü
> `14-ogrenci-yurdu.md`. Demo: `demo-dorm.mjs` — "Flex Öğrenci Yurdu (örnek)" (`DEMO-YRT`, zincire katılır): 28 oda / 76
> yatak, 3 dönem, 64 öğrenci (geçerli T.C. kimlik no), 88 kayıt, gecelik tahakkuk ve taksitlere göre ödemeler (bir kısmı
> gecikmiş), iki haftalık kapı kayıtları, izinler, üç haftalık yemek listesi; `--reset` yalnız DEMO-YRT'yi yeniler.
>
> **Kendi denetimimde bulunup düzeltilen:** yatak kaldırma önce odayı kilitliyordu (çekirdeğin sırası oda tipi → oda; eşzamanlı
> rezervasyonla kilitlenme riski) ve fazla satış / açık arıza kaydı kurallarını atlıyordu → çekirdeğin silme işlevi
> transaction içinde çağrılabilir yapıldı ve kullanıldı; yatak seçeneklerinde ilişki süzgeci silinmiş rezervasyonu sayıyordu;
> taksit ve yoklama satırlarında tablo anahtarı yoktu; taksit ekranı gelecek dönemi açıyordu (artık süren dönem); tarihlere ek
> ("2027'e kadar") ses uyumunu bozuyordu; büyük tutarlar özet kutucuğunda simgeye biniyordu; kapı sonucunun canlı bölgesi
> bildirim balonu sanılıyordu (katalog görüntüsü). Demo yatakları "dolu" işaretlemiyordu.
>
> Paketler yeşil: sözleşme 750 (yurt 31), backend birim 814, ön yüz 200, çekirdek 52, entegrasyon 877 (yurt 10; tam koşuda düşen tek test, otel bağlamının alanlarını sabitleyen oda servisi testiydi — bağlama eklenen tür alanıyla güncellendi, dosya yeniden 11/11) (yurt 10).

### 66. Devremülk — Ali Kemal
**Gün sonu:** Malikler ve dönem hakları kayıtlı; dönem takası ve aidat takibi yapılıyor.
- [x] Oda → hisse / dönem; malik kartı
- [x] Hak sahipliği takvimi (hangi hafta kimin)
- [x] Dönem takas talebi + onay
- [x] Aidat tahakkuk ve tahsilat

> **Yapıldı (2 Aralık 2026):** dördüncü dikey paket (64 / 65 / 67 deseni): `Hotel.vertical = TIMESHARE`, bildirge (menü
> "Devremülk", "Odalar" → "Daireler", gecelik kalem "Konaklama", konaklama temizliği otel gibi). **Daire = çekirdeğin odası.**
> **Malik** = misafir kartı + malik carisi (şahıs, KIS-…) + malik no (M-0001) + yıllık puan. **Hisse (tapu)** = daire + hafta
> (1–53) + sezon sınıfı (Kırmızı / Beyaz / Mavi) + başlangıç / bitiş yılı + tapu no + özel aidat; aynı daire + haftada yılları
> çakışan hisse reddedilir (daire kilidi + açık uçlu hisse için kısmi tekil index), devir sonraki dağıtımlara. **Devremülk
> haftası:** ayardaki giriş günü (varsayılan cumartesi); 1. hafta yılın ilk giriş günü, N. hafta + 7 × (N − 1); giriş günü yılda
> 53 kez geçiyorsa 53. hafta (`timeshareWeekDates`). **Hak modeli ikisi de:** sabit hafta + daire (varsayılan), sabit hafta +
> puan, yalnız puan. **Yıllık dağıtım** (`allocation.js`, saatlik iş: bu yıl + gelecek yıl; elle "yılı dağıt"): her hisse
> yılına `TimeshareUsage`; malik adına 0 TL "Malik kullanımı" rezervasyonu (`createReservation` + `onCreated`, hisse kilidi,
> tekrar güvenli); 53. hafta yoksa SKIPPED, aidat engeli BLOCKED, daire doluysa CONFLICT. Malik kullanımının tarih / fiyat
> düzenlemesi ve çekirdekten iptali 409 `TIMESHARE_MANAGED` (çekirdeğe `cancelReservationLocked` açıldı). **Kiraya ver**
> (rezervasyon iptal → RENTAL, otel satar; hafta bitip konaklamalar çıkınca gece gelirinin ayardaki %'si malik carisine alacak,
> `rental.js`) / **geri al**. **Takas** (tesis içi; onay kuyruğu yerine modülün kendi durum makinesi — iki aşamalı, karşı malik
> personel değil, onay anında rezervasyonlar tek transaction): malikle (PENDING_OWNER → karşı malik kabul → PENDING_APPROVAL →
> yönetim onayı: iki rezervasyonun malikleri yer değiştirir, kullanım satırları da) ya da otelin boş haftasıyla (yönetim onayı:
> yeni 0 TL rezervasyon + eskisi iptal); yönetim onayı bekleyen talep zil. **Puan:** puan tablosu (oda tipi × sezon, gece
> başına), 53 haftalık sezon takvimi, yıllık puan kovası, geçerlilik yılı, harcama en eski geçerli kovadan, iptalde girişe ≥ N gün
> varsa aynı kovalara iade, elle düzeltme. **Aidat:** dönem (yıllık / 6 aylık / 3 aylık) × hisse (özel aidat ya da sezon aidatı)
> → malik carisine vadeli borç (yeni `LedgerSource` / `JournalSource` TIMESHARE; yevmiyede 120 / 600 diğer gelir); tahsilat ön
> muhasebe tahsilat fişiyle; ödenmemiş kısım cari bakiyesinden (en eski aidat önce); vadesi geçince TIMESHARE zili (bir kez) ve
> ayar açıksa dağıtım / takas / puanla konaklama engeli. **Portal:** "Devremülk haklarım" kartı (salt okunur; 4 dil). İzinler
> `timeshare.view / operate / manage`; olay `timeshare.changed`; misafir birleştirmede malik kartı taşınır (ikisinde de varsa
> red); tesis türü geçerli hisse varken değişmez. Bilinen sınırlar: aidat KDV'siz cari tahakkuku (fatura gerekirse serbest
> fatura); takas aynı yılın haftaları arasında ve yalnız tesis içi; portal salt okunur (takas / kiralama resepsiyondan);
> kiralama payı daireye atanmış rezervasyonların gece tutarından. Kılavuz: `18-devremulk.md`.

### 67. Marina — arkadaşın
**Gün sonu:** Bağlama yerleri iskele bazında tanımlı; tekneler sözleşmeyle bağlanıyor; elektrik-su ve kara hizmetleri faturalanıyor.
- [x] Oda → bağlama yeri (iskele, no, boy / en sınırı); tekne kartı (ad, boy, en, bayrak, sahip)
- [x] Bağlama sözleşmesi (günlük / aylık / sezonluk) → rezervasyon çekirdeği
- [x] İskele planı ekranı (5'in uyarlaması)
- [x] Sayaç (elektrik / su) okuma → folyo
- [x] Kara hizmetleri (çekme, indirme, yıkama) → folyo kalemi

> **✅ Modül 67 tamamlandı (29 Kasım 2026 — Ahmet).** İkinci dikey paket, 65'in altyapısı üstüne (`Hotel.vertical =
> MARINA`, bildirge: menü bölümü, "Odalar" → "Bağlama yerleri", "Oda planı" → "Bağlama takvimi", konaklama temizliği yok,
> gecelik kalem adı "Bağlama ücreti"). Kararlar (önerilenler): **bağlama yeri = çekirdeğin odası** (`MarinaBerth.roomId`,
> numara iskele + no: A-12; oda tipi = bağlama sınıfı); **sözleşme = yere açılan rezervasyon** (sahip misafir; elle fiyat =
> metre fiyatı × faturalanan boy × birim − indirim, gecelere dağılır; bağlandı / ayrıldı / ödeme / fatura ön büroda);
> sayaç ve kara hizmeti sözleşmenin folyosuna kalem (kaynak `MARINA`). Tarife değişmez (yalnız etkin / pasif); sözleşme
> kendi metre fiyatını, boyunu ve tutarını taşır.
>
> **Kurulan:** *İskele ve yerler* (kod / ad; yer en büyük boy, en, derinlik, elektrik, su, sayaç no; tek ve toplu açma,
> iskelede en fazla 200, doğal sıra `sortKey` ile sayfa; kod değişince numaralar; küçültme yerdeki / gelecek tekneye uymalı;
> sınıf değişikliği ve kaldırma çekirdeğin oda kurallarıyla — `changeRoomTypeInTransaction` / `deleteRoomInTransaction`).
> *Tekne kartı* (tür, boy, en, su çekimi, bayrak, ruhsat, liman, kaptan, sigorta; sahip `GUEST_MATCH` sorusuyla misafir
> kartı; ölçü büyürse yerine sığmalı; misafir birleştirmede tekneler kalan karta). *Tarifeler* (günlük / aylık / sezonluk,
> sınıf, en küçük faturalanan boy, sezon). *Sözleşme* (uygun yerler: sığan, sınıfta, boş, kapalı değil — en küçük önce; tutar
> önizlemesi; sezon başladıysa kalan gece önerisi; indirim `marina.manage` + gerekçe; `createReservation` `onCreated` ile
> tek transaction, tekne satırı kilitli: aynı teknenin çakışan ikinci sözleşmesi reddedilir, ardışık sözleşme serbest).
> *İskele planı* (iskele başına, 14 / 31 / 62 gün, durum renkli şeritler, kapatmalar, bugünün özeti). *Sayaç* (iskele iskele
> okuma turu, tüketim / tutar önizlemesi, yer satırı kilitli, bağlı teknenin folyosuna, boş yerde başlangıç değeri, sayaç
> değişimi, 4 ondalık birim fiyat, son okumayı gerekçeyle geri alma — ters kayıt). *Kara hizmetleri* (adet / metre başına;
> planla → yapıldı folyoya → yapılmışın iptali yetkili, ters kayıt; planlı siparişte teknenin şu anki yeri). *Zil* (günde
> bir: bitecek ve yenilenmemiş sözleşmeler, sigortasız bağlı tekneler). İzinler `marina.view / contract / operate / manage`
> (marinero = kat hizmetleri rolü: görür + okur + hizmet). Kılavuz `15-marina.md`. Demo `demo-marina.mjs` — "Flex Yalıkavak
> Marina (örnek)" (`DEMO-MRN`, EUR, KDV %20, zincire katılır): 4 iskele / 76 yer, 62 tekne (geçerli T.C. kimlik / pasaport,
> sigortası bitmek üzere / bitmiş olanlar), 74 sözleşme (geçen yaz sezonu ayrıldı, kışlama / aylık / mega yat / günlük
> bağlı, gelecek ziyaretler, bir iptal), gecelik tahakkuk ve ödemeler, 682 sayaç okuması, 54 kara hizmeti, ponton bakımı;
> `--reset` yalnız DEMO-MRN'yi yeniler.
>
> **Çekirdeğe giden düzeltmeler (65'i de kapsar):** oda atamasına ve içerideki misafirin oda değişikliğine paket yerleştirme
> kuralı (`rooms/placement.js`): sözleşmeli tekne sığmadığı / bağlama yeri olmayan yere, kayıtlı öğrenci cinsiyetine uymayan
> odaya ön büroda taşınabiliyordu; artık reddedilir. Rezervasyon çakışma süzgeci gün başlarıyla (`overlapsDays`): ardışık
> konaklama (biri bittiği gün diğeri başlıyor) yanlışlıkla çakışma sayılıyordu — yurdun yatak önerisi de düzeltildi. Gün
> kapanışının gecelik kalemi tesis türünün adıyla (yurtta "Yurt ücreti", marinada "Bağlama ücreti"). Paylaşılan form
> bileşenlerinde (`Input`, `Select`, `Textarea`, `Checkbox`) kimlik verilmezse etiket alana bağlanmıyordu → `useId`.
>
> **Kendi denetimimde bulunup düzeltilen:** yer düzenlemede genel sürüm denetimi `id` arıyordu (anahtar `roomId`); yer
> listesi sayfa içinde yeniden sıralanıyordu (imleçle tutarsız) → `sortKey`; yer düzenlemesi oda tipi / oda kilidi almıyordu
> (eşzamanlı sözleşmeyle ölçü yarışı); iskele planında gün hücreleri şeritlerin yanına kayıyordu (bugün sütunu yanlış);
> demoda boş kalan yerin aylarca biriken tüketimi yeni teknenin ilk okumasına yazılıyordu (tekne gelişinde başlangıç
> okuması eklendi) ve bakıma alınan tekne hem karada bekleme hem iskele ücreti ödüyordu (bakım birkaç gün, yer korunur);
> sayaç fiyatı 2 ondalığa yuvarlanıyordu; sığma mesajı ve formlar ondalık noktalıydı.
>
> **Sınır:** günlük ziyaretçi kalışını uzatırsa ön büroda rezervasyonun tarihi ve (elle fiyat olduğu için) tutarı değişir;
> sözleşmenin liste tutarı sözleşme anının değeri olarak kalır. Paketler yeşil: sözleşme 764 (marina 13), backend birim 815,
> ön yüz 200, entegrasyon (marina 7; yurt, oda, plan, misafir, folyo, ayar dosyaları yeniden geçti).

### 68. Klinik — Ali Kemal
**Gün sonu:** Hasta kartı, randevu, hekim takvimi ve tedavi faturası aynı çekirdek üstünde çalışıyor (`clinic/` paketi).
- [x] Oda → muayene odası / yatak; hasta kartı (22'nin uyarlaması)
- [x] Hekim takvimi + randevu (57'nin uyarlaması)
- [x] Tedavi planı ve seans takibi
- [x] Fatura (16) ve ödeme (17) aynen kullanılır

> **Yapıldı (2 Aralık 2026):** dördüncü dikey paket (64 / 65 / 67 deseni; kullanıcı kararı: **ayakta tedavi + sağlık turizmi**).
> Kod `hotel/backend/src/modules/clinic/` + `contracts/clinic.js` + `frontend/src/pages/clinic/` — diğer dikey paketler gibi
> `hotel/` içinde (çekirdeğin rezervasyon / folyo / ödeme / fatura servislerini doğrudan çağırır; üst düzey `clinic/` klasörü
> boş iskelet olarak kaldı). `Hotel.vertical = CLINIC`, bildirge (menü "Klinik", "Odalar" → "Muayene odaları", gecelik kalem
> "Hizmet bedeli", konaklama temizliği yok). **Hasta = misafir kartı** + `ClinicPatient` (dosya no H-YYYY-NNNNN, doğum günü,
> turist / tercüman, idari not); birleştirmede ikisinde de hasta kartı varsa red. **KVKK:** klinik veri (kan grubu, alerji,
> ilaç, kronik hastalık, genel not, muayene notu + ICD-10) `secret-box` (AES-256-GCM, `SETTINGS_SECRET_KEY`) ile şifreli;
> her okuma / yazma `ClinicAccessLog`'a; denetim izine içerik yazılmaz; yazmak güncel sürümde aydınlatma + açık rıza ister
> (409 `CONSENT_REQUIRED`; metin değişince sürüm artar; geri çekme); saklama yılı + elle imha. **Hekim takvimi:** haftalık
> dilimler + istisna (izin / ek çalışma; açık randevulu aralığa izin verilmez), randevu hekim + oda (çekirdeğin odası) +
> cihaz; çakışma önce okunur, son savunma EXCLUDE (iptal / gelmedi yer tutmaz); çalışma saati dışı yalnız onayla; durumlar
> planlandı → teyit → geldi → muayenede → tamamlandı / gelmedi / iptal; 5 dk'lık iş: bekleme süresi dolan randevu gelmedi
> (+ ayardaki bedel, `CLINIC` zili) ve hatırlatma (`CLINIC_BOOKED` / `CLINIC_REMINDER` şablonları). **Tedavi planı:** taslak
> → teklif (geçerlilik) → kabul (seanslar açılır; kalem tutarı seanslara eşit, kuruş farkı son seansta) → depozito → seans
> "yapıldı" (randevuyla ya da elle; depozitosuz 409 `DEPOSIT_REQUIRED`) → tamamlandı. **Para:** her plan (ve hastanın
> plansız işleri için genel hesap) çekirdekte **odasız, opsiyonlu, 0 TL'lik bir hesap rezervasyonu** açar (`ClinicAccount`,
> "KLINIK-HESAP" oda tipi, odası yok); seans / muayene / gelmedi / transfer bu folyoya `CLINIC` kaynaklı kalem; depozito ve
> ödeme çekirdeğin ödeme ucuyla (17), folyo kapanınca fatura taslağı çekirdekten (16). Çekirdekte iki süzgeç: hesap
> rezervasyonu gün kapanışında gelmedi sayılmaz, ön büronun gelecekler listesinde ve özetinde yok. **Sağlık turizmi:** plana
> konaklama (hastanın kartıyla çekirdeğin onaylı rezervasyonu), transfer (yapılınca fiyatı plan hesabına), tercüman. Portalda
> "Randevularım ve tedavi planım" kartı (tıbbi bilgi yok). İzinler `clinic.view / schedule / clinical / manage` (müdür hepsi,
> ön büro view + schedule, muhasebe view; ayrı "hekim" rolü yok — roller sabit, hekimlerin rolüne matristen
> `clinic.clinical`). Olay `clinic.changed`. Bilinen sınırlar: Medula / SGK / e-Nabız / e-Reçete yok; portaldan randevu
> alınmaz; hesap rezervasyonu çekirdeğin rezervasyon ekranından korunmaz (iptal edilirse sonraki işte yeni genel hesap açılır).
> Kılavuz `19-klinik.md`.

---

# FLEXAI 2.0

Tarih: 3 Kasım 2026
1–68 bittikten sonra başlar. Ortak mimari, yeni yapı taşları, roller, onay türleri, olay alanları ve yol
haritası: **[FLEXAI-2.0.md](FLEXAI-2.0.md)**. Paylaşım aynı: **tek numaralar = arkadaşın, çift numaralar = Ali Kemal.**

2.0'da her modülün başında iki satır daha var:
- **Önkoşul:** başlamadan bitmiş olması gereken modüller. "varsa" = isteğe bağlı bağ (yoksa o parça sonra bağlanır).
- **Aktör:** işi yürüten worker / ajan / geçit (yoksa "manuel" ya da "sistem").

2.0'ın her modülünde geçerli (tek tek yazılmadı): dış bağlantı `providers/` adaptörü + TEST adaptörü (49'un
deseni), sırlar `secret-box`'ta; yapay zekâ özelliği bütçeli (`LlmUsage`) ve yapay zekâsız yoluyla; yan etkili
yapay zekâ işi önizleme + kullanıcı onayıyla; yeni özellik bayrak (72) arkasında; yeni kişisel veri alanı
veri envanterine (71) saklama süresiyle; 5 sn'den uzun iş uzun iş çerçevesinde (69).

> **Öncelik (2 Aralık 2026 — kullanıcı kararı):** Sahibi fark etmeksizin önce 1–68'in açık maddeleri bitirilir. 2.0'da sıra:
> **72'nin modül kataloğu + paket / lisans + lisans kapısı** (modüllerin otel bazında açılıp kapanması) → **105 (ilk kurulum
> sihirbazı + self-servis demo)** → kalanlar ayrıca önceliklendirilir. Çoklu otel yönetimi öncelikli: 63 (zincir konsolu)
> bitti; 72 ve 105 zincirle birlikte çalışacak şekilde yapılır (zincire otel ekleme, otel bazında modül açma, zincir
> şablonundan kurulum).

---

## 11. SAĞLAM ZEMİN

### 69. Göç sihirbazı — arkadaşın
**Gün sonu:** Başka bir PMS'ten (önce Elektraweb) gelen dosyalar sihirbazla içeri alınıyor; misafir, gelecek rezervasyon, içerideki konaklama, açık folyo bakiyesi, cari bakiye ve kontratlar geliyor; kaynak toplamlarıyla bizim toplamlar kuruşu kuruşuna tutmadan "canlıya al" açılmıyor.
**Önkoşul:** 26, 29, 47, 63 · **Aktör:** sistem (uzun iş)
- [x] Altyapı: **uzun iş çerçevesi** — `BackgroundJob` (tür, otel, durum, ilerleme, imleç, son hata, deneme), üstlenme `FOR UPDATE SKIP LOCKED`, süre bütçeli tur + kaldığı yerden devam, iptal; ilerleme `jobs.changed` kanalından. Genel yazılır: 77, 88, 90, 91, 92, 96, 104 kullanır
- [x] Backend: `MigrationProject`, `MigrationFile` (şifreli saklanır, proje kapanınca 30 gün sonra silinir), `MigrationMapping` (kaynak kod → bizim kayıt: oda tipi, pansiyon, vergi, acente, ödeme tipi), `MigrationRecord` (kaynak kimlik → bizim kimlik; tekrar çalıştırmada aynı kayıt güncellenir, ikinci kez açılmaz)
- [ ] Adaptör: kaynak biçimleri (`detect`, `readBatch`, `mapRow`) — Elektraweb dışa aktarım dosyaları + genel Excel/CSV şablonu (26'nın sihirbazıyla aynı kolon eşleştirme bileşeni)
- [x] Aktarım sırası: ayarlar (oda tipi, oda, vergi, sezon, pansiyon) → acente + kontrat → misafir (TCKN / pasaport / telefon ile mükerrer birleştirme, 22'nin `mergeGuests` kuralı) → gelecek rezervasyonlar (`reservations/service.js` üzerinden, envanter kilidiyle; tabloya doğrudan yazılmaz) → içerideki konaklamalar → açık folyolar (devir bakiyesi kalemi) → cari bakiyeler (47 açılış fişi) → çek / senet
- [x] Prova: hiçbir şey yazmadan doğrulama raporu (hatalı satır, eşleşmeyen kod, kapasite aşımı, geçmiş tarihli açık rezervasyon, para birimi)
- [x] Mutabakat: kaynak / hedef kayıt sayısı, gelecek oda-gece, açık folyo toplamı, cari bakiye toplamı — para birimi bazında; fark sıfır değilse "canlıya al" kapalı
- [x] Kesme günü: son gün delta aktarımı, kanal yöneticisi (33) kısa süreli durdurulur ve tam senkronlanır; canlıya alma onay türü `MIGRATION_COMMIT` (dört göz)
- [x] Ekran: Sihirbaz (proje → dosya yükle → eşleştir → prova → mutabakat → canlıya al), aktarım geçmişi, satır bazında hata raporu (Excel)
- [x] Ölçek: 300k misafir + 50k gelecek rezervasyon tek projede; 500'lük partiler, kesintide kaldığı yerden; perf betiği
- [x] Test: mutabakat hesabı, mükerrer misafir eşleştirme, tekrar çalıştırmada çift kayıt olmaması

> **Durum (4 Aralık 2026):** uzun iş çerçevesi bitti (`modules/jobs`). Göçün arka ucu: proje, satır partileri
> (`MigrationRow` — dosya tarayıcıda okunur, ham hücreler parti parti yüklenir; **sapma:** `MigrationFile` şifreli dosya
> yerine satırlar hazırlık tablosunda, proje kapanınca saklama süresiyle silinecek), kod eşleme (`MigrationMapping`,
> öneri: kod / ad, Türkçe karakter duyarsız), `MigrationRecord`, prova işi (şema, eşleme, dosyada tekrar, geçmiş
> tarih, mevcut misafir, kapasite uyarısı, kanal açık uyarısı), aktarım işi (misafir → gelecek rezervasyon; rezervasyon
> servisi üzerinden, kaynak tutarı elle fiyat, yer yoksa onaya gitmez "aktarılamadı", iletişimsiz misafire kart,
> acente kaynağı korunur, doğrudan satış yeni kaynak `MIGRATION`), mutabakat (adet / oda-gece / tutar + misafir).
> **Kalan:** Elektraweb adaptörü (örnek dışa aktarım dosyası gerekiyor — biçim herkese açık değil); kesme
> günü delta otomatiği + kanal duraklatma (bugün: ikinci dosya, aktarılanlar atlanır); ölçek / perf betiği. Ayarlar
> (oda tipi / oda / vergi / sezon) sihirbazın değil kurulum sihirbazının (105) işi; acente kartları elle / Excel.
> **Yapıldı (4 Ara, üçüncü dilim):** içerideki konaklamalar — **sessiz giriş** (`guest.checked_in` yok: KBS, kapı,
> santral, giriş ücreti tetiklenmez), rezervasyon kesme gününden, fiyat kalan gecelerin payı (kuruş kaybı yok), oda dolu,
> folyoya vergisiz **devir bakiyesi** (`FolioItemSource.MIGRATION`; eksi bakiye DISCOUNT türünde — `FolioItem_amount_sign`).
> Devir gelir değil: rapor / bütçe / sadakat / acente primi / fatura dışı, yevmiyede misafir alacağı ↔ `OPENING` (500).
> Acente cari bakiyeleri → muhasebe açılış fişi (`createOpening`, artı borç / eksi alacak, vade; muhasebe yoksa kesme
> gününden başlar). Mutabakat dört tür için.
> **Yapıldı (4 Ara, dördüncü dilim):** çek / senet portföyü — alınan tahsilat, verilen ödeme fişiyle (`createVoucher`
> `skipApproval`: göç kendi dört gözünden geçer), aynı tutarda ters `OPENING` cari kaydı (cari net değişmez; yevmiye
> 101/121 ↔ 500, 500 ↔ 103 — testte doğrulandı); eşleme alanları `ACCOUNT` (ön muhasebe carileri) ve `TREASURY`
> (banka hesabı); prova: eşleme, vadesi geçmiş verilen, zaten kayıtlı; mutabakat yön bazında. **Yapıldı (4 Ara, ikinci dilim):** `MIGRATION_COMMIT` (dört göz) ile canlıya alma — mutabakat taze hesaplanır ve
> tutmalı, onaylanınca proje kapanır; "mutabakatı yeniden hesapla"; hatalı / aktarılamayan satırların Excel çıktısı;
> satır saklama işi (kapanıştan 30 gün sonra satırlar silinir, aktarım kayıtları kalır).
> **Ekran (4 Ara):** `/goc` (Yönetim → Eski sistemden geçiş) — proje, dosya (xlsx / csv, tarayıcıda okunur, 2000'lik partiler), sütun eşleştirme (26'nın tablosu), kod eşleştirme, prova raporu (sayılar, kapasite, kanal uyarısı, hatalı satırlar), aktarım ilerlemesi (canlı), mutabakat tablosu. Tarayıcıda 40 misafir + 25 rezervasyonla (Türkçe başlıklı `;` CSV) uçtan uca denendi: mutabakat tuttu.
> **Yapıldı (11 Ara):** **kontratlar** — kontrat dosyası (acente, dönem, oda tipi, pansiyon, gece fiyatı, para birimi;
> bir kontrat birden çok satır), prova: çakışan dönem, acentenin açık kontratıyla çakışma, para birimi; kontrat 29'un
> servisiyle taslak açılıp etkinleştirilir (yarıda kalırsa taslak silinir), tekrar çalıştırmada ikinci kez açılmaz.
> Eşlemede acente için **"yeni acente kartı aç"** seçeneği: aktarım ilk turda kartı açar (aynı kod / ad varsa onu
> kullanır), eşleme karta bağlanır, kartın notunda vergi / komisyon / iletişimin tamamlanması istenir.
> **Kesme günü** — "kesmeyi başlat" otelin açık kanallarını (33) duraklatır (izin: ayar + kanal yönetimi), kanal açıkken
> aktarım 409 ile kapalı; yeniden yüklenen dosyada yalnız değişen / yeni satırlar aktarılır, kaynakta silinmiş kayıtlar
> mutabakatta "eksik" olarak çıkar ve "canlıya al"ı kapatır; canlıya alma, iptal ya da "kesmeyi bitir" kanalları açıp
> tam senkron ister (başarısızsa kritik personel uyarısı). Bekleyen canlıya alma onayı varken yükleme / eşleme / prova
> kilitli. **Mutabakat** kontratları da sayar (kontrat, fiyat satırı, toplam) ve para birimi bazında.
> **Ölçek** (`scripts/perf-migration.mjs`, yalnız `hotelos_perf*` veritabanında koşar; yerel Docker): 300 bin misafir
> + 50 bin rezervasyon + 4000 kontrat satırı yükleme 61 sn, prova 70 sn, misafir + kontrat aktarımı 3 tur (~3 dk),
> kesintiden sonra kaldığı yerden devam, çift kayıt yok, mutabakat yenileme 2,6 sn, kesme günü delta provası 77 sn,
> hata listesinin derin sayfası 0,1 sn. Misafir aktarımı ve satır sonuçları toplu yazılıyor (prova 7,6 bin satırda 10
> sn → 0,7 sn). Rezervasyonlar ortak rezervasyon servisinden tek tek geçer (envanter kilidi, fiyat, onay, olay): yerelde
> saniyede ~11, 50 bin rezervasyon ~75 dk (rezervasyon başına 32 sorgu; süre çoğunlukla Docker ağ gecikmesi). Ölçümde
> rezervasyon servisindeki misafir arama (e-posta / telefon) 300 bin kartta tarih indeksini baştan sona tarıyordu
> (çağrı başına ~90 ms) — sorgu önce eşleşenleri ayırıp sonra sıralayacak şekilde düzeltildi (~3 ms); bu tüm
> rezervasyon girişini de hızlandırır.
> **Kalan:** Elektraweb adaptörü (örnek dışa aktarım dosyası gelmeden yazılamaz).

### 70. Kesintisiz çalışma — Ali Kemal
**Gün sonu:** Sunucu tamamen kaybolsa da otel en fazla 15 dakikalık veri kaybıyla ve 1 saat içinde başka sunucuda ayağa kalkıyor; her ay yedek otomatik açılıp sınanıyor; internet kesilince ön büro gelen, konaklayan, giden ve oda durumu listelerini görmeye ve yazdırmaya devam ediyor.
**Önkoşul:** 63 · **Aktör:** sistem
- [ ] Sürekli yedek: PostgreSQL WAL arşivi + günlük tam yedek, başka bölgedeki nesne depolamaya, şifreli, 35 gün (hedef RPO ≤ 15 dk); dosya deposu (`FILE_STORAGE_DIR`: PDF, fotoğraf, belge) aynı hedefe — **kısmen (14 Ara 2026, `scripts/backup/`):** WAL arşivi (15 dk), gecelik şifreli tam yedek + döküm + dosyalar, 35 gün; **hedef aynı sunucu (kullanıcı kararı)** — başka bölge / nesne depolama açık (betik değişmeden `rclone sync`)
- [ ] Felaket kurtarma kitabı: boş sunucuya kurulum betiği (altyapı kodu), adım adım geri yükleme, hedef RTO ≤ 1 saat — **kısmen:** `docs/FELAKET-KURTARMA.md` + `restore.sh` (hedef zamana dönüş, dosyalar); boş sunucu kurulumu el adımlarıyla, altyapı kodu açık
- [x] Geri yükleme tatbikatı: her ay otomatik — yedek ayrı makinede açılır, sağlık ve tutarlılık sorguları koşar, sonuç platforma raporlanır; başarısızlık alarm
- [ ] İki uygulama süreci + yedek sunucu (akış replikasyonu): süreç içi kayıtların envanteri ve paylaşılan yere taşınması — realtime odaları (socket adaptörü), kanal kaydı (`lib/channels.js`), zamanlanmış işlerin tek süreçte koşması (lider seçimi / danışma kilidi)
- [x] Çevrimdışı ön büro: tarayıcı 5 dakikada bir "acil durum anlık görüntüsü" (gelenler, konaklayanlar, gidenler, oda durumu, açık bakiyeler) alır; oturum anahtarıyla şifreli, 24 saatte kendini siler; bağlantı yokken salt okuma + yazdırma — `GET /front-desk/offline-snapshot`, `lib/offlineSnapshot.js` (AES-GCM, dışarı alınamaz anahtar IndexedDB'de, çıkışta silinir), `/on-buro/cevrimdisi`, bağlantı şeridi. Sınır: panel kesintiden önce açık olmalı; servis çalışanı (çevrimdışı sayfa yenileme) yok
- [x] Acil durum çıktısı: tahliye listesi (oda, misafir, kişi sayısı, özel ihtiyaç) tek tıkla, çevrimdışı da — `/on-buro/tahliye`; özel ihtiyaç için yeni tercih kategorisi ACCESSIBILITY + alerji + "Engelli erişimi" etiketi
- [ ] Ekran: Sistem sağlığı (son yedek, son tatbikat, replikasyon gecikmesi) — yalnız ADMIN — **kısmen:** platform panelinde (`/platform/sistem`; yedek altyapısı FlexAI'nin, otel ADMIN'inin değil): yedek, WAL arşivi, tatbikat (aynı sunucuda geçici kümede; ilk koşu 13 sn, 0 sn geride), disk; e-posta alarmı. Replikasyon gecikmesi yedek sunucuyla gelecek
- [ ] Test: iki süreçli entegrasyon testi (olay bir kez işlenir, socket haberi iki süreçten de gelir)

### 71. Güvenlik ve kimlik — arkadaşın
**Gün sonu:** Personel iki adımlı doğrulamayla giriş yapıyor; zincir kendi kurumsal hesabıyla (SSO) bağlanabiliyor; aktif oturumlar görülüp uzaktan kapatılabiliyor; FlexAI ekibi otel verisine yalnız otelin onayıyla ve süreli erişiyor; bağımsız sızma testinin bulguları kapalı.
**Önkoşul:** 2 · **Aktör:** sistem
- [x] 2FA: TOTP + yedek kodlar; rol bazında zorunluluk (otel ayarı; ADMIN, MANAGER, ACCOUNTING için varsayılan zorunlu, 14 gün kurulum süresi) — OWNER rolü 75 ile gelince aynı listeye eklenecek
- [x] SSO: OpenID Connect (Google Workspace, Microsoft Entra); kullanıcı ilk girişte e-postayla eşleşir, rol ve izin yine bizde
- [x] Şifremi unuttum: e-postayla tek kullanımlık bağlantı (30 dk), bütün oturumları kapatır, iki adımlı girişi atlatmaz
- [x] Oturumlar: cihaz, IP, son görülme; uzaktan kapatma; parola politikası; başarısız girişte artan bekleme ve kilit
- [x] Socket kimliği: realtime el sıkışmasında JWT doğrulaması (bugünkü "istemcinin söylediği e-posta" sınırı kapanır), otel ve izin odaları token'dan
- [x] Hassas işlemde yeniden doğrulama: kullanıcı/rol değişikliği, izin matrisi, zincir erişimi, güvenlik kuralı, API anahtarı ve webhook sırrı (61)
- [x] Toplu dışa aktarımda yeniden doğrulama; otel isterse ikinci yetkilinin onayı (`DATA_EXPORT`)
- [x] Platform hesabı: FlexAI ekibi için ayrı giriş alanı + zorunlu iki adımlı giriş; otel verisine **süreli destek erişimi** — otel ADMIN'i onaylar, salt okuma, 2 saat, her istek denetim kaydında; 72 ve 79 bunu kullanır
- [x] KVKK teknik altyapı: kişisel veri envanteri (tablo, alan, amaç, saklama süresi), süresi dolanı silen imha işi + tutanak, veri sahibi başvurusu (erişim / silme) iş akışı; toplu kişisel veri dışa aktarımı onay türü `DATA_EXPORT` (dört göz)
- [x] Güvenlik olayları: giriş, 2FA, yetki değişikliği, dışa aktarım ayrı akış; anormal desen (mesai dışı toplu misafir listesi indirme, çok sayıda başarısız giriş) → `staff.alert.raised`
- [ ] Bağımsız sızma testi + bulguların kapanışı; bağımlılık taraması derleme hattında
- [x] Ekran: Güvenlik ayarları (`/ayarlar/guvenlik`), Hesabım ve oturumlarım (`/hesabim`), kişinin güvenlik penceresi
- [x] Ekran: güvenlik olayları (`/ayarlar/guvenlik-olaylari`), destek erişimi kartı, platform Hesabım (`/platform/hesabim`)
- [x] Ekran: KVKK (`/kvkk`: başvurular, saklama ve silme, silme tutanakları), misafir portalında "Verilerim", Ayarlar → Güvenlik'te Google / Microsoft kartı
- [x] Olaylar: `security.login.failed`, `security.session.revoked`, `security.two_factor.changed`, `security.policy.updated`, `security.password.reset`
- [x] Olaylar: `security.access.requested / granted / closed`, `security.login.succeeded`, `security.permission.changed`, `security.data.exported`, `security.data.bulk_read`
- [x] Olaylar: `security.sso.updated`, KVKK başvuru ve silme olayları

> **📌 Modül 71, 1. parça — giriş güvenliği (23 Aralık 2026, Ahmet).** Kalan parçalar: 2) destek erişimi, platform hesabına 2FA, güvenlik olayları ve uyarılar; 3) KVKK altyapısı ve SSO; ardından bağımsız sızma testi.
>
> - **Oturum:** her giriş bir `UserSession` satırıdır; erişim token'ı onun kimliğini (`sid`) taşır, sunucu her istekte oturumun açık olduğunu denetler (30 sn önbellek, kapatmada anında düşer). Ana oteldeki rol token'dan değil kayıttan okunur. Yenileme anahtarının yalnız özeti saklanır; kullanılmış anahtar 30 sn hoş görülür (iki sekme aynı anda yenileyebilir), sonrasında kullanılırsa çalınmış sayılır ve oturum kapanır.
> - **Hesap kilidi:** 5 hatadan sonra 1, 2, 4… en çok 30 dakika; hesap başına tutulur (şifre, ikinci adım ve şifre doğrulama ayrı). Yönetici hemen açabilir.
> - **İki adımlı giriş muafiyeti:** `Hotel.isDemo` ve `SETTINGS_SECRET_KEY` tanımsız sunucu. Zincirde kişinin çalıştığı otellerin en sıkı kuralı geçerlidir.
> - **Yeni hassas uç yazarken:** izin guard'ından SONRA `requireRecentAuth` eklenir; ön yüzde ayrıca iş gerekmez (`lib/api.js` şifre penceresini açar ve isteği bir kez tekrarlar).
> - **Yönetici hesabına yalnız yönetici dokunur** (`assertMayManage`): `users.manage` verilmiş başka rol, yöneticinin şifresini ya da iki adımlı girişini sıfırlayamaz.
> - **Şifremi unuttum** (`modules/auth/password-reset.js`): yanıt hesabın varlığını söylemez ve postayı beklemez; belirteç adresin `#` parçasında gider, yalnız özeti saklanır; e-posta ya da şifre değişince eski bağlantı ölür; kod sayacı bilerek sıfırlanmaz. Posta platform hesabından çıkar: `PLATFORM_SMTP_URL`, `PLATFORM_MAIL_FROM` ve canlıda `PANEL_URL` yoksa ekran "e-posta gönderimi kapalı" der.
> - **Tek yönetici kapıda kalırsa:** `hotel/backend/scripts/reset-two-factor.mjs <e-posta>`.

> **📌 Modül 71, 2. parça — destek erişimi ve güvenlik olayları (24 Aralık 2026, Ahmet).** Kalan: 3) KVKK altyapısı ve SSO; ardından bağımsız sızma testi.
>
> - **Destek erişimi** (`SupportAccess`): platform kullanıcısı sebeple ister (24 saatte düşer), otel yöneticisi şifresini yeniden girip onaylar, 2 saat o anda başlar. Kişi başına otelde tek açık kayıt (kısmi benzersiz index). Süre dolması yazılmaz, bitiş anından okunur (`supportAccessState`).
> - **Destek oturumu** (`lib/support-session.js`): token `support` kimliği taşır, yenileme anahtarı yoktur, her istekte erişimin sürdüğü denetlenir (5 sn önbellek; kapatmada anında düşer). Canlı akışa (socket) bağlanamaz.
> - **Kapı** (`modules/security/support-gate.js`): izin listesinden bağımsız çalışır. Yalnız GET; dosya uçları kapalı; kimlik no / IBAN / doğum tarihi maskeli; her istek veri verilmeden ÖNCE `SupportAccessLog`'a yazılır, yazılamazsa istek düşer.
> - **⚠️ Yeni indirme ucu yazarken:** toplu veri taşıyorsa `export-routes.js`'e, tek kaydın dosyasıysa `support-gate.js` `CLOSED_ROUTES`'a eklenir; unutulursa `support-gate.test.js` kırılır. Ekrandaki veriden tarayıcıda Excel yazan işlev `assertDownloadAllowed()` ile başlar (`frontend/src/lib/downloadGate.js`; bunu test yakalamaz). **Yeni görüntüleme izni** `.view` ile biterse desteğe kendiliğinden açılır; gizli kalacaksa `SUPPORT_HIDDEN_PERMISSIONS`'a yazılır. Kimlik / banka alanı yeni bir adla dönüyorsa kapının maske listesine eklenir.
> - **Güvenlik olayları** olay günlüğünden okunur (kısmi index `EventLog_security_idx`); ayrı kopya yoktur. Yeni `security.*` olayı `contracts/security-events.js`'te bir gruba ve `frontend/src/lib/securityEvents.js`'te bir cümleye girmek zorundadır (testli).
> - **Uyarılar** (`StaffAlert` türü `SECURITY`, izin `users.manage`): hesap kilidi, 10 dakikada 5 farklı hesapta hata, mesai dışı (22–07) toplu dosya, bir saatte 2.000 (mesai dışında 500) farklı misafir kartı. Misafir kartı sayacı süreç içidir.
> - **Platform hesabı:** iki adımlı giriş süresiz zorunlu; kurmayan 403 `TWO_FACTOR_SETUP_REQUIRED` alır, ekran kurulumu açar. Şifre ya da kurulum değişince eski token'lar düşer, otele açılmış destek oturumu da (`lib/platform-stamp.js`). Telefonunu kaybeden: `create-platform-user.mjs <e-posta> --reset-2fa`.

> **📌 Modül 71, 3. parça — KVKK ve kurumsal giriş (29 Aralık 2026, Ahmet).** Kalan: bağımsız sızma testi, derleme hattında bağımlılık taraması.
>
> **KVKK**
> - **⚠️ Yeni kişisel alan yazarken:** alan `contracts/privacy-inventory.js`'e girer, silme `modules/privacy/erase-guest.js`'e (ya da `retention.js`'e) eklenir; envanter unutulursa `privacy/inventory.test.js` kırılır.
> - **Silme iki kapsamlı:** 5 yıllık konaklama kaydı süresi sürüyorsa ad, kimlik ve tarihler kalır, gerisi gider; süre bittiyse kişi "Silinmiş Misafir" olur. Rezervasyon ve tutar satırları kalır, raporlar değişmez. Fatura kaydı 10 yıl durur.
> - **Otomatik silme kapalı gelir** (`HotelPrivacyPolicy.autoErase`): yönetici önce kaç kaydın gideceğini görür. Açıksa otelin saatiyle 04:00'ten sonra çalışır, önizleme ile silme aynı sorguyu kullanır.
> - **Başvuru:** kaydet → kimliği doğrula → dökümü ver ya da sil → cevapla. Cevabı sistem göndermez, metni hazırlar. Süre 30 gün; yaklaşınca zile düşer.
> - **Kimlik fotoğrafı:** yalnız pasaport, isteğe bağlı, otel kapatabilir.
> - **Dosya indirme** (`security/export-approval.js`): kişisel veri dosyasında şifre son 10 dakikada girilmiş olmalı. Otel kuralı açarsa ikinci bir yetkili onaylar; onay yalnız isteyen kişiye, o dosyaya, 24 saat geçer.
>
> **Google / Microsoft ile giriş** (`auth/sso.js`, `auth/sso-providers.js`, `security/sso-settings.js`)
> - Hesap açmaz: kişi önce Kullanıcılar'da olmalı. Rol ve izin bizde kalır. Şifreyle giriş de açık kalır ("yalnız Google" kipi bilerek yok; tek yönetici dışarıda kalabilirdi).
> - İlk giriş e-postayla eşleşir, sonrası sağlayıcının değişmez kimliğiyle (`UserSsoIdentity.subject`). E-posta değişince ya da kişi pasife alınınca eşleşme düşer.
> - Zincirde kişinin çalıştığı BÜTÜN oteller o yöntemi açmış olmalı. "Bizim iki adımlı girişimizi isteme" ayarı da öyle; 14 günlük kurulum tarihini değiştirmez.
> - **Canlıda açmak için (bir kez):** Google Cloud ve Microsoft Entra'da uygulama kaydı, yönlendirme adresi `<PANEL_URL>/giris/kurumsal`, sunucuda `SSO_GOOGLE_*` ve `SSO_MICROSOFT_*` (`.env.example`'da anlatılı). Boşken düğmeler görünmez. Microsoft'un gizli anahtarı en çok 24 ayda biter, yenilenmeli.
> - Gerçek Google / Microsoft hesabıyla henüz denenmedi; testler sahte sağlayıcıyla.

### 72. Gözlem, yayın ve paketleme — Ali Kemal
**Gün sonu:** Bir hata müşteri fark etmeden ekibe düşüyor; herkese açık durum sayfası var; yeni bir özellik önce tek otelde, sonra yüzde yüzde, sonra herkese açılıyor; her yayında kullanıcı "yenilikler"i görüyor. Her modül katalogda; bir otele istenen modüller ya da hazır bir paket verilebiliyor, lisansı olmayan modül o otelde görünmüyor ve çalışmıyor.
**Önkoşul:** 71 · **Aktör:** sistem
- [ ] Metrikler: istek süresi ve hata oranı (uç bazında), outbox birikmesi, aktör gecikmesi ve hata oranı, kuyruk uzunlukları, LLM harcaması, yedek gecikmesi; uyarı kuralları
- [ ] Ön yüz hata yakalama: tarayıcı hatası kullanıcı/otel/ekran bağlamıyla, kişisel veri maskeli
- [ ] Durum sayfası: bileşen bazında (uygulama, kanal yöneticisi, e-Fatura, WhatsApp, ödeme, telefon), olay geçmişi, abonelik
- [ ] Özellik bayrakları: `FeatureFlag` (anahtar, açıklama, varsayılan), `HotelFeature` (otel bazında aç/kapa, yüzde açılış); backend `isEnabled(hotelId, key)` önbellekli; ön yüz `useFeature`; bayrak değişince `feature.changed` ile önbellek tazelenir
- [ ] Yayın kapısı: hata oranı eşik üstündeyse yeni bayrak açılamaz; bayrak açıldıktan sonra hata sıçrarsa otomatik geri kapatma önerisi
- [ ] Sürüm notları: yayın başına rol bazlı "Yenilikler" penceresi; 79'un yardım makalesine bağlanır
- [ ] Ekran (platform): bayrak yönetimi, otel bazlı açılış durumu, metrik panoları
- [x] **Modül kataloğu** (genel yapı taşı): `ModuleCatalog` — her modülün anahtarı, adı, bağımlılıkları (ör. 74 → 39), izin grupları, menüleri, aktörleri, uç önekleri; 1–68 geriye dönük kataloğa girer (izin gruplarından türetilir)
- [x] **Paket ve lisans:** `Package` (yalnız modül kümesi; **fiyat kuralı bilinçli olarak kapsam dışı**), `HotelSubscription` (paket + ek modüller, dönem, deneme süresi); bağımlılığı eksik modül lisanslanamaz
- [x] **Lisans kapısı:** backend `hasModule(hotelId, key)` önbellekli — lisanssız modülün uçları 403 `MODULE_NOT_LICENSED`, menüsü gizli (`useModule`), aktörü o otel için çalışmaz, olay dinleyicisi o oteli atlar; diğer modüller bozulmaz
- [x] Kullanım ölçümü: oda sayısı, aktif kullanıcı, LLM harcaması, SMS / WhatsApp adedi — otel başına aylık (yalnız bilgi; fiyatlandırma kapsam dışı)
- [x] Ekran (platform): paket tasarımı, otel aboneliği, kullanım; otel tarafında "paketim" (salt okuma) — **3 Aralık 2026:** otel tarafı `/ayarlar/paketim` (Ayarlar sekmesi + müdür / muhasebe için ayrı menü maddesi; paket, durum rozeti, tarih + kalan gün, kategorili modül listesi, "Paketinizde yok", bağımlılık satırı, TR + EN); platform `/platform/*` AYRI oturumla (`store/platformAuth.js`, sessionStorage, 4 saat, 401 → `/platform/giris`; `lib/platformApi.js` otel token'ı göndermez, `lib/api.js` platform token'ını bilmez): giriş, oteller (arama + durum süzgeci + imleç sayfalama), otel ayrıntısı (abonelik düzenleyici, modül seçici + bağımlılık kapanışı, 422 `problems` geri bildirimi, askı / iptal / modül kaybında "otel neyi kaybedecek" onayı, kullanım tablosu + Yeniden hesapla, etkin modül önizlemesi), paketler (oluştur / düzenle, FULL salt okunur), katalog; kılavuz 03-yonetim "Paketim ve modüller" + "Platform (FlexAI ekibi)"
- [x] Test: bağımlılık kontrolü, lisans kapısının uç / aktör / olay düzeyinde çalışması

> **📌 Ekran ajanına not (modül 72 — katalog, paket, lisans, kapı, ölçüm; 3 Aralık 2026):** Arka uç yazıldı; `Ekran (platform)` maddeleri **açık** (platform paket / abonelik / kullanım ekranları + otel tarafı "Paketim" bir sonraki adım). Metrik, hata yakalama, durum sayfası, bayrak, yayın kapısı, sürüm notları maddeleri bu sürümde yapılmadı.
>
> **Kararlar.**
> - **Katalog** `hotel/contracts/modules.js` (kodda, sürümlü; `MODULE_CATALOG_VERSION`): 1–68 numaralı modüller 54 katalog modülünde (13 çekirdek + 41 lisanslanabilir) (birlikte satılanlar `includes`'te, ör. `reports` = 23+24+26, `pos` = 39–42). Her satır: `key, number, name/nameEn, description, core, dependsOn, permissionGroups, routePrefixes, publicPrefixes, ungatedPrefixes, navPaths, actors, subscribers, eventPrefixes, vertical`. **Kapsama testleri** (contracts `modules.test.js`, backend `licensing/coverage.test.js`, frontend `navigation.test.js`): her izin grubu, her kayıtlı uç, her aktör, her olay dinleyicisi ve her menü yolu TAM BİR modüle ait olmalı; yeni modül eklerken bunlar kırılır. Yardımcılar: `moduleClosure, missingDependencies, dependentsOf, effectiveModules, validateLicenseModules, routeOwner, navOwner, subscriberOwner, licenseState`.
> - **Çekirdek (silinemez):** ayarlar + fiyat planları + veri aktarımı + kılavuz (`settings`), kullanıcı / roller (`access`), odalar + oda planı (`rooms`), rezervasyon + gruplar (`reservations`), ön büro (`front-desk`), folyo + ödeme + kasa + döviz (`folios`), gün kapanışı (`night-audit`), bildirim merkezi (`notifications`), onaylar (`approvals`), aktivite / denetim (`activity`), aktör paneli + manuel görev (`actors`), günlük panel + tahmin (`dashboard`), misafir kartı (`guests`). Gerekçe: bunlar olmadan tesis açılmaz ya da başka çekirdek modül çalışmaz; lisans ekranı bile bunlara dayanır.
> - **Aboneliği olmayan otel her modülü görür (legacy).** Göç (`20261203090000_licensing`) her mevcut oteli `FULL` pakete süresiz ETKİN bağladı: canlıda hiçbir otel bir şey kaybetmedi. Zincir sihirbazı yeni otele kaynağın paketini + ek / çıkarılan modüllerini verir (deneme / dönem kopyalanmaz; kaynağın aboneliği yoksa FULL); `seed.js` demo otele FULL verir; demo betikleri / testler abonelik açmadığı sürece legacy = sınırsız. Modül 105 kurulumda abonelik açacak (`ensureSubscription(tx, hotelId, { packageId, extraModules })`).
> - **`FULL` paket** (anahtar sabit) katalogdaki HER modüldür, ileride eklenenler de dahil; modülleri / pasifliği değiştirilemez. Tablo adı `LicensePackage` (`Package` adı meal-plan paketleriyle çakışıyor).
> - **Kapı:** `onRequest` hook'u (`licensing/gate.js`), `request.routeOptions.url` → en uzun önek → modül. Personel uçlarında otel token'dan; misafir uçlarında: `/public/menu` + `/public/online-order` (otel kodu / takip belirteci), `/public/room-service`, `/public/portal` (+ `/spa`), `/public/survey` (imzalı belirteçteki kimlikten), `/public/pay` (kod), `/public/booking` (anahtar). Çözülemeyen istek geçer (ucun kendi 401 / 404'ü). **Muaf:** `/health, /auth, /license, /platform`; **kapıdan geçmeyen (anahtar / gizli bilgiyle gelen dış uçlar, katalogda `ungatedPrefixes`):** `/device-bridge, /v1 (açık API), /v1/dorm, /webhooks/whatsapp, /webhooks/channex, /channel-ical, /webchat` (iş aktör / dinleyici / panel uçlarıyla kapanır). Hata: `403 { success:false, error:'Bu özellik paketinizde yok: <Modül adı>', code:'MODULE_NOT_LICENSED', details:{ module } }`. Lisans okunamazsa kapı AÇIK kalır (fail-open, log).
> - **Aktör + dinleyici:** `defineActor({ module })` (19 aktörün hepsi) ve katalogdaki `actors` / `subscribers`; tek geçit `InMemoryEventBus` `shouldDeliver` (`licensing/delivery-guard.js`): sahibi lisanssız modül olan aktör / dinleyici o otelin olayını HİÇ almaz, **manuel görev açılmaz** ("kapalı aktör"den farkı). Zamanlanmış işler `licensedHotels(...)` ile lisanssız oteli atlar (housekeeping, sales, dormitory, marina, timeshare, hr, clinic, assets, apartment, dynamic-pricing, agency-bonus, reviews anomaly, spa hatırlatma). Yardımcı: `skipUnlicensed(hotelId, key)`. **Yapılmayanlar:** canlı kanal (socket) haberi lisans süzmez — yalnız kimlik taşır, içerik yok; kuyruk satırı işleyen göndericiler (kbs / invoicing / devices / webhook / payment-gateway dispatcher) lisans düşmeden önce açılmış satırı bitirir; `reports/stats.js` özet turu hep çalışır (dashboard okur).
> - **Süre:** `TRIAL` `trialEndsAt`'e, `ACTIVE` `validTo`'ya (boş = süresiz) kadar tam; sonra `EXPIRED`; `SUSPENDED` / `CANCELLED` / başlamamış → yalnız çekirdek. Günlük (6 saatte bir) `license-alert-sweep`: 7 / 3 / 1 gün kala ve bitince / askıdayken `StaffAlert` türü **`LICENSE`** (katalog + contracts + Prisma enum), izin `settings.manage`, `dedupeKey` ile idempotent, bağlantı `/ayarlar/paketim`. Askıya alma / iptal yazılırken de anında zil.
> - **Kullanım** (`HotelUsage`, ay = `YYYY-MM` UTC; `license-usage-measure` işi 6 saatte bir bulunan ayı günceller): oda = silinmemiş oda; **etkin kullanıcı** = pasif / silinmemiş olmayan ve son 30 günde oturum açmış (giriş / yenileme `RefreshToken` satırı yazar) kullanıcı; LLM = `LlmUsageDaily.costUsd` toplamı; SMS / WhatsApp = ay içinde `SENT` / `DELIVERED` bildirim adedi. **Fiyatlandırma bilinçli olarak kapsam dışı** (kullanıcı kararı, 3 Aralık 2026): pakette / aboneliğin hiçbir yüzünde fiyat, para birimi, kurulum bedeli ya da teklif yoktur; kullanım yalnız bilgi için ölçülür (LLM harcaması `LlmUsageDaily`'deki USD tutarı olduğu gibi). Göç `20261203100000_license_package_no_pricing` fiyat sütunlarını kaldırdı.
> - **Platform kimliği:** ayrı tablo `PlatformUser`, kendi kendine kayıt yok (`hotel/backend/scripts/create-platform-user.mjs <e-posta> [ad] [--reset]`, şifre `PLATFORM_USER_PASSWORD` ya da gizli istem), bcrypt, giriş IP başına dakikada 5 + hesap başına 5 hatadan sonra artan kilit (1, 2, 4... en çok 60 dk); JWT ayrı anahtardan türetilir (`PLATFORM_JWT_SECRET` ya da `HMAC(JWT_SECRET, 'hotelos:platform-jwt:v1')`) ve `aud: platform` taşır, ömrü 4 saat, yenileme yok; otel token'ı platformda, platform token'ı otel uçlarında 401 (testli). Yazma işlemleri `PlatformAudit` (kim, ne, hangi otel, önce / sonra).
>
> **API sözleşmesi.** Hepsi `{ success, data }`; hata `{ success:false, error, code, details?, fields? }` (iş kuralı 422, şema 400, yetki 401 / 403, çakışma 409).
>
> *Otel tarafı (salt okuma)*
> - Oturum yanıtı (`POST /auth/login`, `/auth/refresh`, `/auth/switch-hotel`) ve `GET /auth/me` artık `modules: string[]` (açık modül anahtarları; çekirdek hep içinde) ve `license: { legacy, state, packageName, endsAt, daysLeft }` taşır. Ön yüz: `useAuthStore().modules`, `useModule('pos')`, `useLicense()` (`lib/useModule.js`); menü (`layout/navigation.js` `visibleSections` / `childrenOf`) lisanssız modülü gizler, `modules == null` (eski oturum) hepsini gösterir.
> - `GET /license/me` (giriş yapmış herkes) → `{ legacy, state: LEGACY|TRIAL|ACTIVE|NOT_STARTED|EXPIRED|SUSPENDED|CANCELLED, full, modules: string[], package: {key,name}|null, endsAt, daysLeft, status, trialEndsAt, validFrom, validTo }`.
> - `GET /license/catalog` (`settings.view`) → `{ version, modules: [{ key, number, includes[], name, nameEn, description, core, dependsOn[], vertical, licensed }], license }`. "Paketim" ekranı bunlardan çizilir; ekran yolu `/ayarlar/paketim` (zil uyarısı oraya bağlanır; menüye eklenince kılavuz testi için `03-yonetim.md` zaten "Paketim ve modüller" bölümünde anlatıyor).
>
> *Platform (`/platform`, `Authorization: Bearer <platform token>`)*
> - `POST /platform/auth/login` `{ email, password }` → `{ accessToken, expiresInSeconds, user }`; `GET /platform/me`.
> - `GET /platform/catalog` → `{ version, coreModules[], modules: [{ ...katalog satırı, permissionGroups[], actors[], routePrefixes[], navPaths[] }] }`.
> - `GET /platform/packages` → `[paket]`; `GET /platform/packages/:packageId`; `POST /platform/packages` (201); `PUT /platform/packages/:packageId`. Paket: `{ id, key, name, description, modules[], allModules, isActive, isPublic, hotelCount, createdAt, updatedAt }`. Gövde: `{ key (yalnız POST; büyük harfe çevrilir), name, description?, modules[], isActive?, isPublic? }`. `modules` çekirdek içermez; bağımlılığı eksikse 422. PUT paketi kullanan otellerin lisansını bozuyorsa 422, geçerliyse yanıt `affectedHotels` taşır ve her otele `license.changed` gider. `FULL` anahtarı ayrılmış (409); FULL'ün modülleri / pasifliği değişmez.
> - `GET /platform/hotels?search&status=TRIAL|ACTIVE|SUSPENDED|CANCELLED|LEGACY&cursor&limit(≤100)` → `{ items: [{ hotel: {id,name,code,vertical,groupId}, subscription|null, license, effectiveModules[], usage|null }], nextCursor }` (oluşturma sırası; `LEGACY` = aboneliği olmayan).
> - `GET /platform/hotels/:hotelId/subscription` → `{ hotel, subscription: { id, hotelId, packageId, package:{id,key,name}|null, extraModules[], removedModules[], status, trialEndsAt, validFrom, validTo, notes, updatedBy, updatedAt }|null, license, effectiveModules[] }`.
> - `PUT /platform/hotels/:hotelId/subscription` `{ packageId|null, extraModules[], removedModules[], status: TRIAL|ACTIVE|SUSPENDED|CANCELLED, trialEndsAt? (TRIAL'de zorunlu), validFrom?, validTo?, notes? }` (tam değiştirme; yoksa açar). Tarih `YYYY-AA-GG` ise bitiş gün sonu (UTC 23:59:59.999), başlangıç gün başı. 422 `details.problems: [{ code: UNKNOWN_MODULE|CORE_REMOVAL|MISSING_DEPENDENCY, module, missing?, message }]`. Başarıda `license.changed` yayınlanır (otelin menüsü bir sonraki oturum yenilemesinde / girişte güncellenir, API etkisi anında).
> - `GET /platform/hotels/:hotelId/usage?months=6` → `{ items: [{ month, rooms, activeUsers, llmCostUsd, smsCount, whatsappCount, computedAt }]: { currency, monthly, setupFee, minimumApplied, lines[] }|null }`; `POST …/usage/recompute` aynı yanıt (bulunan ayı hemen yeniden hesaplar).
> - Olay: `license.changed` `{ hotelId, reason: SUBSCRIPTION_CHANGED|PACKAGE_CHANGED|EXPIRED|SUSPENDED }` (canlı kanal yok; ön yüz oturum yenilemesini bekler).

### 73. Mobil temel — arkadaşın
**Gün sonu:** FlexAI telefona uygulama gibi kuruluyor; anlık bildirim geliyor; parmak izi / yüzle açılıyor; bağlantı gidince son veriler görünüyor, yazılan iş kaybolmuyor; patron ve personel uygulamaları bu kabuğun üstüne kuruluyor.
**Önkoşul:** 71, 9 · **Aktör:** notification-worker (PUSH kanalı)
- [x] `hotel/mobile`: ayrı küçük React (Vite) uygulaması, PWA (manifest, service worker), `@hotelos/ui` ve `@hotelos/hotel-contracts`'ı paylaşır; rol bazlı açılış ekranı (OWNER → patron, HOUSEKEEPING → kat, FNB → garson…)
- [x] Anlık bildirim: Web Push (VAPID; iOS ana ekran uygulaması dahil); `PushSubscription` (kullanıcı, cihaz, son görülme); notification-worker'a `PUSH` kanalı; zil haberleri (StaffAlert) kullanıcı tercihine göre push'a da; sessiz saatler
- [x] Biyometrik açılış: WebAuthn cihaz kaydı + süreli yenileme anahtarı (71'in 2FA'sını karşılar)
- [x] Çevrimdışı: okuma önbelleği (sürüm etiketiyle), yazma kuyruğu `requestId` ile; bağlantı gelince sırayla gönderim, 409 çakışması kullanıcıya gösterilir; para işlemi (ödeme, iade) çevrimdışı yapılamaz
- [x] Ortak bileşenler: kamera / QR / barkod okuyucu, fotoğraf yükleme (sıkıştırılmış), imza alanı
- [x] Ekran: Cihazlarım, bildirim tercihleri
- [x] Mağaza: PWA yeterli değilse aynı kodla Capacitor sarmalayıcı (karar noktası) — **şimdilik gerek yok:** bildirim, yüzle açılış, kamera ve internetsiz çalışma PWA'da var. Bluetooth / NFC kapı kartı ya da arka planda konum istenirse yeniden bakılır.

> **📌 Modül 73, 1. parça — telefon uygulaması ve anlık bildirim (29 Aralık 2026, Ahmet).**
>
> - **Uygulama** (`hotel/mobile`): panelle aynı alan adında `/mobil`; oturum ortaktır. Kendi ekranları (ana sayfa, uyarılar, menü, ayarlar) küçüktür, iş ekranları panelin kendisidir; manifest'in kapsamı bu yüzden `/`. **76 ve 75** kendi ekranlarını buraya ekler: sayfa `mobile/src/pages`, kısayol `mobile/src/lib/shortcuts.js`, metin `frontend/src/i18n/*/mobile.js`. Panelden alınan parça küçük sözlükte olmayan metin kullanırsa derleme durur.
> - **Bildirim** (`backend/src/modules/push`): zile düşen her `StaffAlert` için ek iş gerekmez; `raiseStaffAlert` çağıran modülün uyarısı telefona da gider. Kime: zilin kuralı. Ne kadarı: kişinin tercihi (`rules.js`).
> - **Plandan sapma:** notification-worker'a `PUSH` kanalı eklenmedi. Aktör kapatılınca işi manuel göreve düşer, manuel görev zile uyarı açar, o uyarı yine bildirim isterdi: döngü. Gönderici, webhook gibi kendi kuyruğu olan bir iştir (`PushDelivery`).
> - **İmza anahtarı** sunucuda kendiliğinden üretilir, `SETTINGS_SECRET_KEY` ile mühürlenip `ServerKey`'de durur. Canlıda elle ayar gerekmez. O anahtar değişirse yenisi üretilir, telefonlar açılışta kendiliğinden yeniden kaydolur.
> - **Şifreleme** ek paket olmadan (RFC 8291 / 8292), standardın örnek verisiyle sınanır; 29 Aralık'ta gerçek Google servisi ve Chrome ile uçtan uca denendi. 31 Aralık'ta gerçek iPhone'da da çalıştı; gerçek Android telefonda henüz denenmedi.
> - **Tek "cihaz yok" cevabı kaydı silmez:** Google, bildirimi yeni kapatıp açan cihaza kısa süre 410 dönebiliyor; üç kez üst üste derse silinir.
> - **Yeni sürüm:** arka plan betiği `sw.js?v=<sürüm>` adresiyle kaydedilir; Cloudflare `.js` dosyalarını 4 saat sakladığı için sabit adla yeni sürüm geç giderdi. Sürüm saklanmayan `surum.json`'dan okunur.

> **📌 Modül 73, 2. parça — yüz / parmak iziyle giriş ve uygulama kilidi (31 Aralık 2026, Ahmet).**
>
> - **Giriş** (`backend/src/modules/auth/passkeys.js`, `passkey-routes.js`): WebAuthn, ek paket yok. İmza denetimi `lib/webauthn.js` (saf). Sunucuda yalnız açık anahtar durur (`UserPasskey`); soru 5 dakika geçerli ve tek kullanımlıktır (`PasskeyChallengeUse`).
> - **Oturum bağı:** `UserSession.passkeyId`. Oturum uzaktan kapatılınca, şifre değişince, iki adımlı giriş sıfırlanınca cihazın kaydı da silinir (`lib/sessions.js` `forgetPasskeys`); kişinin kendi çıkışında kalır.
> - **Kilit:** süre telefonda ölçülür (`frontend/src/store/appLock.js`), sunucu da kilitli oturumu yenilemez (423 `SESSION_LOCKED`; son yenilemeden bu yana 15 + kilit süresi + 1 dakika). Açmak `/auth/unlock`: imza ya da şifre. Yeni bir istemci (ör. 76'nın ekranları) ek iş yapmaz, kapı `LockGate`'tir.
> - **71'in kuralları:** bu yolla açılan oturum iki adımlı girişi karşılar; hassas işlemde şifre yerine imza istenir (`/auth/reauthenticate/passkey`).
> - **Alan adına bağlıdır:** anahtar `PANEL_URL`'in alan adında geçer. **Panelin adresi değişirse** herkes cihazını yeniden ekler. Canlıda `PANEL_URL` yoksa özellik kapalıdır.
> - Sanal parmak izi okuyuculu gerçek Chrome'da uçtan uca denendi; 31 Aralık'ta gerçek iPhone'da da çalıştı; gerçek Android telefonda henüz denenmedi.

> **📌 Modül 73, 3. parça — internetsiz çalışma ve ortak parçalar (31 Aralık 2026, Ahmet).** 73 bitti; **76 başlayabilir.**
>
> - **İnternetsiz iş ekleme (76 için):** üç yer. 1) ad: `contracts/offline.js` `OFFLINE_ACTION`; 2) sunucu: uca `config: { offline: OFFLINE_ACTION.X }`, serviste yazımı `applyOnce(tx, iş, kayıt)` ile sar, şimdiki zaman yerine `workTime()` kullan (`lib/offline-request.js`); 3) telefon: `lib/offline/actions.js`'e adres, ekranda `apiPatch` yerine `doWork(OFFLINE_ACTION.X, { entityId, title, body })`. Etiket `components.work.action.<ad>`. Sıra, tekrar gönderim, çakışma sorusu ve şerit hazırdır. **Para işlemi eklenmez** (sınama durdurur).
> - **Bir kez yapılır:** her işin telefonda verilen numarası `OfflineRequest`'e aynı işlemde yazılır; yanıt yolda kaybolursa ikinci gönderim ilk yanıtı alır. Aynı kaydın işleri sırayla gider; öndeki takılırsa arkadaki bekler, başka kaydınki beklemez.
> - **Çakışma:** kayıt başkası tarafından değiştiyse (409) kişiye sorulur, üstüne yazılmaz. 72 saatten eski iş de sorulur. Kişinin bilemeyeceği durumu sunucu durdurur: temizlikten sonra misafir çıktıysa geç gelen "Bitti" kabul edilmez (`lateWorkTime()` + `roomSoiledSince`). 76'da minibar ve sayım için de aynı soruyu sor: iş beklerken ne değişmiş olabilir?
> - **Okuma:** telefonda yalnız ana sayfanın sayıları, uyarılar ve Görevlerim saklanır (`mobile/src/lib/seenCache.js` `KEPT`); şifreli, kişiye ve sürüme bağlı, 24 saat. Misafir listesi ve folyo bilerek saklanmaz; 76 kendi listesini buraya ekler.
> - **Ortak parçalar:** `components/CodeScanner.jsx` (kare kod + barkod; Android'in kendi okuyucusu, iPhone ve Windows'ta `zxing-wasm`, yalnız kamera açılınca iner), `lib/useCamera.js`, `components/PhotoPicker.jsx`, `@hotelos/ui` `SignaturePad` ve `preparePhoto`. Eski dört kopya kaldırıldı.
> - **Yolda bulunan eski hatalar:** bitmiş kat görevi ikinci kez bitirilip saati değişebiliyordu. Bağlantı yokken basılan bir kayıt (tahsilat dahil) bağlantı gelince kendiliğinden gidebiliyordu; artık hemen "olmadı" der. Teknik servis ve misafir kartında kayıt hatası ekranı çökertiyordu.
> - Gerçek Chrome'da uçtan uca denendi (uçak kipi, internetsiz Wi-Fi, sahte kamera). **Gerçek iPhone ve Android'de canlıya çıkınca denenecek.**

### 74. Yazarkasa (ÖKC) ve e-Adisyon — Ali Kemal
**Gün sonu:** Restorana dışarıdan gelen müşterinin hesabı kapanınca yeni nesil yazarkasadan mali fiş çıkıyor (ya da e-Arşiv kesiliyor); oda hesabına aktarılan adisyonda fiş çıkmıyor (belge folyodan, 49'dan); gün sonu Z raporu vardiya kasasıyla mutabık; fiş iptali yalnız onayla.
**Önkoşul:** 39, 49, 62 · **Aktör:** fnb-worker (mali fiş kuralı) + 62'nin cihaz aktörü
- [ ] Backend: `FiscalDevice` (62'nin `Device`'ına bağlı; outlet, seri no, departman eşlemesi), `FiscalReceipt` (adisyon, fiş no, Z no, tutar, KDV kırılımı, durum), `FiscalDayClose`
- [ ] Adaptör: GMP3 ile 1 ÖKC markası + TEST — `printReceipt`, `voidReceipt`, `zReport`, `status`
- [ ] Kural: hangi ödeme mali belge ister — nakit / kart → ÖKC fişi veya e-Arşiv (49), oda hesabı → belge yok, ikram → belge yok ama kayıt var; KDV oranları ÖKC departmanlarına eşlenir
- [ ] Cihaz yanıt vermezse adisyon "fiş bekliyor" kalır, kasiyer görür, sessizce geçilmez; alternatif e-Arşiv yolu (ayar)
- [ ] e-Adisyon: kapsamdaki işletmede adisyon açılış/kapanış bildirimi — 49'un sağlayıcı arayüzüne yöntem (kapsam kararı)
- [ ] Fiş iptali: aynı gün ve onay türü `FISCAL_VOID` (dört göz)
- [ ] Gün sonu: Z raporu ↔ 39'un `PosShift` kapanışı; fark → `staff.alert.raised`
- [ ] Ekran: Cihazlar ve durumları, fiş listesi (yeniden bas, iptal iste), Z raporu geçmişi
- [ ] Olaylar: `fiscal.receipt.printed`, `fiscal.receipt.failed`, `fiscal.day.closed`
- [ ] Test: belge türü kuralı (ödeme türü × müşteri türü), KDV departman eşlemesi

> **📌 Ali'ye not (modül 57, 19 Kasım 2026 — Ahmet):** spa kasası da restoran gibi mali belge ister: dışarıdan gelen müşterinin spa
> tahsilatı (`SpaPayment`, `kind = PAYMENT`, `status = POSTED`, yöntem `CASH` / `CARD`, olay `spa.payment.changed`) ÖKC fişi ya da
> e-Arşiv ister; odaya yazılan spa ücreti (`SpaRoomCharge` → folyo) istemez (belge folyodan, 49). İade satırı (`kind = REFUND`, onaylı)
> ve hatalı girişin iptali (`reversalOfId`) fiş iptali / iade belgesi kuralınıza bağlanmalı. Spa KDV kategorisi `SPA` (otelin vergi
> ayarından); ÖKC departman eşlemesine eklenmeli.

---

## 12. SAHİP VE OKUL

### 75. Patron uygulaması — arkadaşın
**Gün sonu:** Otel sahibi telefonunu açınca bütün otellerinin bugünkü doluluğunu, gelirini, kasasını, bütçe sapmasını, forecast'ini ve yorum puanını görüyor; onay bekleyen büyük işleri oradan onaylıyor; kritik bir olay olunca bildirim alıyor; pazartesi sabahı haftalık sahip raporu e-postasında.
**Önkoşul:** 73, 63, 11, 18, 23, 25, 27, 54 (varsa) · **Aktör:** notification-worker
- [ ] Rol `OWNER` (Sahip): varsayılan salt okuma + `approvals.decide` + `owner.view`; misafir kişisel verisi maskeli (ayarla açılabilir)
- [ ] Backend: sahip özeti (otel başına bugün / dün / ay / yıl: doluluk, ADR, RevPAR, oda ve toplam gelir, tahsilat, açık alacak, kasa, bütçe sapması, 30 gün forecast, yorum puanı) — 18'in günlük özeti ve 23'ün tablolarından, 5 dk önbellekli
- [ ] Çoklu otel: 63'ün `UserHotel`'i; zincir toplamı ve otel karşılaştırması
- [ ] Onaylar: bekleyen onaylar, ayrıntı, onayla / reddet (dört göz kuralı aynen); push'tan derin bağlantı
- [ ] Uyarı abonelikleri: eşik bazlı (forecast doluluğu < %X, kasa farkı > Y, kötü yorum, büyük iptal, overbooking, sistem uyarısı) → push; sessiz saatler; `owner.alert.raised`
- [ ] Haftalık sahip raporu PDF'i (pdf-writer) e-postayla, pazartesi 08:00 otelin saatiyle
- [ ] Ekran (mobil): Bugün, Gelir, Onaylar, Uyarılar, Oteller; büyük rakam + trend + geçen yıl; karanlık mod
- [ ] Ölçek: 20 otelli zincirde özet < 300 ms (özet tablolar; otel başına ayrı sorgu döngüsü yok)

### 76. Personel mobil uygulaması — Ali Kemal
**Gün sonu:** Kat görevlisi, teknisyen, garson ve vardiya şefi işlerini telefondan yapıyor: görev alıp bitiriyor, fotoğraf ekliyor, minibar giriyor, barkodla sayım yapıyor, vardiyaya giriş yapıyor; bağlantı kopsa da iş kaybolmuyor.
**Önkoşul:** 73 (aynı aşamada; bitmeden başlamaz), 14, 19, 20, 21, 39, 41, 44, 46, 52 · **Aktör:** mevcut aktörler
- [ ] Kat hizmetleri: görevlerim (14), başla / bitir, "sorun var" (fotoğraflı → 20), minibar (19), kayıp eşya kaydı (21)
- [ ] Teknik servis: bana atananlar (20), başla / bitir, parça kullanımı (44 stok çıkışı), periyodik kontrol listesi
- [ ] Garson: masa / adisyon (39), siparişi mutfağa gönder (40), oda servisi teslimi (41)
- [ ] Sayım: barkodla stok sayımı (44), demirbaş sayımı (46)
- [ ] Vardiya: giriş-çıkış (52 puantaj; QR + konum doğrulamalı), izin talebi (52), bordro pusulası (51)
- [ ] Çevrimdışı: görev bitirme, minibar, sayım çevrimdışı yazılabilir; ödeme çevrimdışı kapalı
- [ ] Ekran: role göre sekmeler, büyük dokunma alanları, tek elle kullanım, personelin kendi dili (60)

### 77. FlexAI Akademi — arkadaşın
**Gün sonu:** Eğitmen bir sınıf açıyor; her öğrenciye gerçekçi verili, sıfırlanabilir bir eğitim oteli kuruluyor; öğrenci senaryoları (overbooking, grup girişi, gece kapanışı, şikâyet) çözüyor; sistem ne yaptığını olay ve denetim kaydından okuyup puanlıyor ve nedenini yazıyor; başaran öğrenci QR ile doğrulanan sertifika alıyor.
**Önkoşul:** 63, 69 (uzun iş), 10, 8, 71 · **Aktör:** academy-worker (puanlama) + rol yapma ajanı (concierge altyapısı)
- [ ] Ayrı kurulum: aynı kod `ACADEMY_MODE` ile; bütün dış adaptörler TEST'e kilitli, giden mesaj kapalı, canlı otellerin veritabanına hiçbir yol yok
- [ ] Backend: `AcademyClass` (eğitmen, dönem, ders), `AcademyEnrollment` (öğrenci → eğitim oteli), `Scenario` (başlangıç tohumu, hedefler, puan anahtarı, süre), `ScenarioAttempt`, `Certificate` (kod, seviye, tarih)
- [ ] Eğitim oteli: demo veri betikleriyle tohumlanır (uzun iş), "sıfırla" ve "senaryo başlangıcına götür"
- [ ] Puanlama: hedefler olay kaydı + denetim kaydı üzerinde kural (ör. overbooking: misafir başka odaya taşındı, folyo doğru, `OVERBOOKING` onayı gerekçeli); kısmi puan + açıklamalı geri bildirim
- [ ] Rol yapma: yapay zekâ "zor misafir"i senaryo kişiliğiyle oynar (önce yazılı, 101'den sonra sesli); öğrencinin cevabı rubrikle puanlanır (nezaket, çözüm, kurala uygunluk); öğrenci başına token bütçesi
- [ ] Senaryo kütüphanesi (ilk 20): rezervasyon, grup + rooming list, giriş-çıkış, folyo bölme, ödeme / iade, gece kapanışı, overbooking, oda değişikliği, kayıp eşya, şikâyet, kat planı, POS adisyon, oda servisi, banket teklifi, e-Fatura, KBS hatası, acente kontratı, kupon, bütçe, kasa farkı
- [ ] Eğitmen paneli: sınıf ilerlemesi, öğrenci bazında deneme geçmişi, ödev (senaryo + son tarih), not çıktısı (Excel)
- [ ] Sertifika: seviyeler (Ön Büro 1/2, F&B, Gelir Yönetimi…), herkese açık QR doğrulama sayfası (yalnız ad + seviye + tarih)
- [ ] Rol `INSTRUCTOR` (Eğitmen) + öğrenci; üniversite SSO'su (71)
- [ ] Olaylar: `academy.attempt.completed`, `certificate.issued`

### 78. Staj ve kariyer ağı — Ali Kemal
**Gün sonu:** Okul stajyerleri otellerle eşleştiriyor; stajyer otelde süreli ve kısıtlı bir hesapla çalışıyor, yetkisi olmayan işi yapınca istek mentoruna düşüyor; staj defteri dijital tutulup otelce onaylanıyor; dönem sonunda değerlendirmeler ve sertifikalar öğrencinin izniyle mezun havuzunda otellerin işe alımına açılıyor.
**Önkoşul:** 77 (aynı aşamada; bitmeden başlamaz), 52, 63, 71 · **Aktör:** manuel
- [ ] Backend: `InternshipProgram` (okul, dönem, kontenjan), `InternshipPlacement` (öğrenci, otel, departman, tarih aralığı, mentor), `InternshipLog` (günlük defter), `InternshipEvaluation`
- [ ] Eşleştirme: otel kontenjanı + departman ihtiyacı ↔ öğrenci tercihi + Akademi sertifikası (77); öneri listesi, son karar okul + otel
- [ ] Rol `INTERN` (Stajyer): staj bitince hesap otomatik pasif
- [ ] **Denetimli işlem** (genel yapı taşı): izin çözümüne "denetimli" kip — yetkisi olmayan işi (iade, iptal, fiyat değişikliği, indirim) yapınca istek mentorun onayına düşer, onay türü `SUPERVISED_ACTION`; deneme süresindeki personel için de kullanılabilir
- [ ] Staj defteri: günlük giriş (yaptığı işler denetim kaydından önerilir: "bugün 14 giriş yaptın"), mentor onayı, okul biçiminde PDF
- [ ] Değerlendirme formları (otel → öğrenci, öğrenci → otel); okul için otel bazında staj memnuniyeti
- [ ] Mezun havuzu: öğrencinin açık rızasıyla profil + sertifikalar + değerlendirmeler; otel İK'sı (52) ilan açar, havuzdan davet eder
- [ ] Ekran: Okul paneli, otel staj paneli, öğrenci ekranları (mobil, 73)
- [ ] Olaylar: `internship.placement.changed`, `internship.log.approved`

### 79. Uygulama içi yardım ve destek — arkadaşın
**Gün sonu:** Her ekranda "bu ekran ne yapar, nasıl yapılır" yardımı ve kısa videolar var; yardım asistanı yardım içeriğinden kaynak göstererek cevap veriyor; kullanıcı destek talebini ekran bağlamıyla tek tıkla açıyor; destek ekibi otelin onayıyla süreli erişimle sorunu görüyor.
**Önkoşul:** 71, 72, 77 · **Aktör:** assistant-agent (ilk sürüm: yalnız yardım içeriği)
- [ ] Yardım içeriği: ekran anahtarına bağlı makaleler (Markdown, sürümlü), Akademi senaryolarıyla aynı kaynaktan; arama
- [ ] İlk kullanım turları: rol bazlı adım adım; boş durum ekranlarında "nasıl başlarım"
- [ ] **Bilgi bankası altyapısı** (genel yapı taşı): belge → parça → gömme + Türkçe tam metin, karma arama, kaynak gösteren cevap, belge erişim listesi; sunucuya pgvector eklentisi. 86 otel belgeleri için kullanır
- [ ] `assistant-agent` ilk sürüm: yalnız yardım içeriğinden cevap, otel verisine erişim yok; bilmiyorsa "destek talebi aç" önerir; bütçe + LlmUsage
- [ ] Destek talebi: `SupportTicket` (otel, kullanıcı, ekran, tarayıcı, son hatalar (72), isteğe bağlı ekran görüntüsü), durum, öncelik, yanıt süresi
- [ ] Süreli destek erişimi (71) talep ekranından istenir; otel ADMIN'i onaylar
- [ ] Ekran: Yardım merkezi, taleplerim; platform tarafında destek kuyruğu
- [ ] Olaylar: `support.ticket.changed`

---

## 13. LÜKS MİSAFİR DENEYİMİ

### 80. Misafir tanıma ve kişiselleştirme — Ali Kemal
**Gün sonu:** Misafir ikinci kez geldiğinde otel onu tanıyor: tercihleri (yastık, kat, alerji, özel gün) geliş hazırlığına otomatik görev olarak düşüyor; yapay zekâ mesajlardan ve notlardan yeni tercih öneriyor, personel onaylamadan karta yazılmıyor; her sabah gelen VIP ve tekrar gelen misafirlerin brifingi hazır.
**Önkoşul:** 22, 7, 8, 14, 19, 41, 43, 56, 54/55 (varsa) · **Aktör:** insight-agent (tercih çıkarma) + guest-experience-worker (geliş hazırlığı)
- [ ] Tercih sözlüğü: 22'nin `GuestPreference`'ı kategori sözlüğüyle (oda, yastık, kat, minibar, yiyecek, alerji, özel gün, iletişim dili, hitap), kaynak (PERSONEL / MİSAFİR / AI), güven, son teyit; alerjiler 43'ün alerjen sözlüğüyle aynı kodlar
- [ ] Tercih çıkarma: insight-agent mesaj (7), istek, not, anket (55), yorumdan (54) aday tercih çıkarır → öneri kuyruğu; onaylanan karta yazılır, reddedilen bir daha önerilmez
- [ ] VIP: `VipCode` (seviye, kural: sadakat 56 seviyesi, harcama, yönetim notu), rezervasyonda görünür
- [ ] Geliş hazırlığı (geliş −1 gün, `guest-experience-worker`): tercih ve VIP'e göre görev üret — oda seçimi önerisi (3), amenity siparişi (41 / 19), kat hizmeti notu (14), karşılama kartı; `guest.arrival.prepared`
- [ ] Sabah brifingi: bugün gelen VIP ve tekrar gelenler, tercihler, geçmiş şikâyetler (81 gelince), özel günler — ekran + PDF + push (75 / 76)
- [ ] Kişiselleştirilmiş iletişim: mesaj ve e-postada misafirin dili ve hitabı (60)
- [ ] KVKK: alerji / sağlık özel nitelikli veri — açık rıza alanı + ayrı izin `guests.sensitive.view`; tercihlerin saklama süresi
- [ ] Ekran: Misafir kartında "Tanıma" sekmesi, öneri kuyruğu, VIP geliş panosu
- [ ] Olaylar: `guest.preference.suggested`, `guest.preference.changed`, `guest.arrival.prepared`

### 81. Servis kurtarma (misafir ilişkileri) — arkadaşın
**Gün sonu:** Konaklama sırasında memnuniyetsizlik (mesajdaki olumsuz ton, tekrarlanan istek, geciken görev, çözülmemiş arıza, düşük ara anket) misafir ilişkileri panosuna düşüyor; olay kaydı açılıyor, sorumlusu ve süresi var; telafi (ikram, indirim, yükseltme) onayla veriliyor ve maliyeti tutuluyor; açık olayı olan misafir çıkışa gelince ön büro uyarılıyor.
**Önkoşul:** 7, 8, 11, 14, 15, 20, 55, 80 (varsa) · **Aktör:** guest-experience-worker (sinyal kuralları) + insight-agent (duygu)
- [ ] Rol `GUEST_RELATIONS` (Misafir ilişkileri); izinler `recovery.view`, `recovery.manage`
- [ ] Sinyaller: konaklama içi mesajda olumsuz duygu (insight-agent), aynı istek ikinci kez, istek süresi aşıldı (7), arıza çözülmedi (20), ara anket ≤ 3 (55), oda değişikliği isteği; her sinyal ayrı kural, ayrı açılıp kapanır
  - *55'ten hazır (10 Kasım 2026):* `survey.response.submitted` (`kind`, `npsScore`, `lowScore`), ara anket (girişin ertesi günü) ve düşük puan takibi (`SurveyFollowUp`: üstlenen, görüşme notları, sonuç); olay kaydı bu takiple birleştirilmeli (iki ayrı iş listesi olmasın).
- [ ] Backend: `GuestIncident` (konaklama, kategori, departman, ciddiyet, durum, sorumlu, süre), `IncidentAction`, `Compensation` (tür, tutar ve maliyet, folyo kalemi bağlantısı)
- [ ] Telafi: folyoya indirim / ikram (15'in düzeltme yolu), oda yükseltme (3), ücretsiz hizmet; eşik üstü tutar onay türü `SERVICE_RECOVERY` (dört göz)
- [ ] Kapanış: misafire takip mesajı (8), memnuniyet sorusu; açık olayla çıkışta ön büroya uyarı
- [ ] Analiz: departman / oda / konu bazında olay sıklığı; tekrar eden sorun listesi (102 bunu DÖF kaynağı olarak okur)
- [ ] Ekran: Misafir ilişkileri panosu (konaklayanların nabzı renkli), olay ayrıntısı, aylık telafi maliyeti raporu; canlı kanal `recovery.changed`
- [ ] Olaylar: `guest.incident.opened`, `guest.incident.changed`, `guest.incident.closed`

### 82. Concierge ve butler masası — Ali Kemal
**Gün sonu:** Concierge misafir adına dış restoran, tur ve transfer rezervasyonu yapıyor, komisyonunu takip ediyor; uçuş numarası girilen misafirin iniş saati izleniyor, rötar olunca transfer ve oda hazırlığı kendiliğinden güncelleniyor; süit misafirine butler atanıyor, talepler butlerin telefonuna düşüyor.
**Önkoşul:** 7, 8, 14, 36, 47, 76, 80 · **Aktör:** guest-experience-worker (uçuş saati kuralı)
- [ ] Backend: `ConciergeVendor` (restoran, tur, transfer, kiralama; komisyon oranı, iletişim, cari bağlantısı 47), `ConciergeBooking` (misafir, tedarikçi, tarih/saat, kişi, durum, ücret, folyoya yansır mı, komisyon), `TransferBooking` (uçuş no, terminal, araç, şoför, saat)
- [ ] Adaptör: uçuş verisi (TEST + 1 sağlayıcı) — tahmini iniş, rötar; değişince `guest.arrival.eta_changed` → kat önceliği (14) ve transfer saati
- [ ] Komisyon: tedarikçi carisi (47) üzerinden aylık komisyon alacağı
- [ ] Butler: süit / VIP konaklamaya butler atama, butlerin görev akışı (76), misafirin butlere doğrudan mesajı (8'in kanalı)
- [ ] Şehir rehberi: otelin önerileri çok dilli; 53 portalında ve concierge ajanının `get_hotel_info` aracında
- [ ] Ekran: Concierge masası (bugünün dış rezervasyonları ve transferleri), tedarikçiler, butler panosu
- [ ] Olaylar: `concierge.booking.changed`, `guest.arrival.eta_changed`

### 83. Upsell ve oda özelliği satışı — arkadaşın
**Gün sonu:** Gelişten 3 gün önce misafire kendi dilinde, fiyatı doluluğa göre hesaplanmış yükseltme, erken giriş, geç çıkış ve paket teklifleri gidiyor; misafir portaldan seçip ödüyor; deniz manzarası, yüksek kat gibi oda özellikleri ayrı fiyatla garanti satılabiliyor; ön büro girişte hangi misafire ne önereceğini görüyor.
**Önkoşul:** 3, 4, 14, 15, 25, 28, 50, 53, 80 (varsa) · **Aktör:** guest-experience-worker (teklif zamanlaması)
- [ ] Oda özellikleri: `RoomAttribute` (manzara, kat, bağlantılı oda, köşe, balkon), `RoomAttributePrice`; garanti edilen özellik oda atamasında (3) kısıt — ihlal eden atama reddedilir
- [ ] Teklif motoru: `UpsellOffer` (tür, fiyat, geçerlilik), `UpsellOrder`; yükseltme fiyatı üst oda tipinin müsaitliği ve forecast'e (25) göre; dolması beklenen günde teklif yok
- [ ] Erken giriş / geç çıkış: o günün kat planı (14) ve gelen / giden yüküne göre satılabilir saat
- [ ] Gönderim: geliş −3 gün mesaj (8 / e-posta; hizmet mesajı sınıfında değilse İYS izni), portal sayfası (53), girişte ön büro önerisi
- [ ] Kabul: kartla (50) ya da folyoya; rezervasyon değişikliği `reservations/service.js` üzerinden (envanter kilidi, fiyat gece gece)
- [ ] Personel primi: kim ne sattı raporu
- [ ] Rapor: teklif / kabul oranı, ek gelir, oda tipi ve kanal bazında
- [ ] Ekran: Teklif kuralları, upsell panosu; misafir sayfası (53)
- [ ] Olaylar: `upsell.offer.sent`, `upsell.order.changed`
- [ ] Test: yükseltme fiyatı kuralı, özellik garantili atama kısıtı

### 84. Ödeme güvencesi, hediye çeki ve üyelik — Ali Kemal
**Gün sonu:** Girişte karttan provizyon alınıyor, harcama arttıkça artırılıyor, çıkışta kapanıyor; kart bilgisi bizde değil sağlayıcıda (token) duruyor; itiraz edilen ödemenin dosyası tek tıkla hazır; hediye çeki online satılıyor, oda, spa ve restoranda harcanıyor; dışarıdan spa / spor üyeliği satılıyor ve aidat otomatik yenileniyor.
**Önkoşul:** 50, 15, 17, 39, 53, 57, 59 · **Aktör:** billing-worker (provizyon kuralları)
- [ ] Provizyon: `PaymentAuthorization` (kart token'ı, tutar, durum: alındı / artırıldı / kapandı / serbest), girişte tutar kuralı (gece × fiyat + günlük harcama limiti), limite yaklaşınca artırım ya da ön büroya uyarı; izin `payment.authorize`
- [ ] Token: kart numarası bizde hiç tutulmaz; rezervasyon garantisi token'la
- [ ] Ters ibraz: sağlayıcı bildirimi → dosya (rezervasyon, imzalı kayıt kartı 53/59, folyo, giriş-çıkış saatleri, mesajlar) PDF; son tarih takibi
- [ ] Hediye çeki: `GiftCard` (kod, bakiye, son kullanma, kapsam: oda / spa / restoran), online satış (50), harcama POS (39) / folyo (15) / spa (57) ödeme türü; muhasebede alınan avans, harcanınca gelir (47)
- [ ] Üyelik: `Membership` (plan, dönem, aile üyeleri, giriş hakları), aidat tahsilatı token'la otomatik yenileme
- [ ] Bakiye düzeltmesi onay türü `GIFT_CARD_ADJUST` (dört göz)
- [ ] Ekran: Provizyonlar, itirazlar, hediye çekleri, üyelikler
- [ ] Olaylar: `payment.authorization.changed`, `gift_card.changed`, `membership.changed`
- [ ] Test: provizyon tutarı ve artırım kuralı, hediye çeki bakiyesi (eşzamanlı harcama kilidi)

> **📌 Ali'ye not (modül 57, 19 Kasım 2026 — Ahmet):** 84'ün hediye çeki ve üyeliği için spa tarafı hazır bağlantı noktaları: randevunun
> `price` + `priceReason` alanı paket / üyelik indirimini bugün taşıyor (`POST /spa/appointments/:id/price`, `spa.supervise`); spa kasası
> `SpaPayment` (yöntem `CASH` / `CARD`, `SPA_PAYMENT_METHODS` + `TREASURY_CHANNEL_METHODS.SPA`) — hediye çeki bir ödeme yöntemi olarak
> buraya eklenebilir (`spaPaymentIssue` sınırları yöntemden bağımsız). Dışarıdan gelen müşteri bugün ad + telefonla tutuluyor
> (`customerName`, `customerPhone`); üyelik gelince `SpaAppointment`'a üyelik kimliği bağlanabilir.

---

## 14. OTONOM OPERASYON

### 85. Otomasyon stüdyosu — arkadaşın
**Gün sonu:** Otel yöneticisi kod yazmadan "şu olunca, şu koşulda, şunu yap" kuralı kuruyor (ör. "VIP girişinde müdüre bildirim + odaya meyve"); misafir yolculuğu mesajları (geliş öncesi, konaklama ortası, çıkış sonrası) aynı yerden yönetiliyor; her kural önce geçmiş olaylara karşı provada deneniyor, yayına onayla çıkıyor.
**Önkoşul:** 9, 11, 12, 22, 61 · **Aktör:** automation-worker
- [ ] Backend: `AutomationRule` (tetik, koşullar, eylemler, sürüm, durum), `AutomationRun` (olay, kural sürümü, sonuç, süre); tetik yalnız katalogdaki olaylar + zamanlı tetik (geliş −N gün, çıkış +N gün)
- [ ] Koşul dili: beyana dayalı JSON (alan, işleç, değer) — kod çalıştırmaz; alan listesi olayın zod şemasından üretilir
- [ ] Eylemler (beyaz liste): bildirim / mesaj (9 / 8, şablonla), görev (12 manuel görev, 14, 20), etiket (22), webhook (61), folyoya kalem (yalnız onaylı); eylem ilgili servisin kendisini çağırır, kural motoru veriye doğrudan yazmaz
- [ ] `automation-worker`: döngü koruması (kuralın ürettiği olay aynı kuralı tetiklemez, zincir derinliği ≤ 3), kural başına saatlik çalışma sınırı, kural hatası diğer kuralları durdurmaz
- [ ] Prova: son 30 günün olaylarına karşı "kaç kez çalışırdı" + örnek kayıtlar
- [ ] Yayın: yeni / değişen kural onay türü `AUTOMATION_RULE` (dört göz); sürüm geçmişi, geri al
- [ ] Yolculuk şablonları: geliş öncesi (online check-in 53, upsell 83, transfer 82), konaklama ortası nabız (81), çıkış sonrası anket (55) ve yorum daveti (memnunsa platforma, değilse 81'e); İYS izni olmayana pazarlama mesajı gitmez
- [ ] Ekran: Kural listesi, görsel düzenleyici (tetik → koşul → eylem), çalışma geçmişi, prova sonucu
- [ ] Olaylar: `automation.rule.changed`, `automation.run.failed`
- [ ] Test: koşul değerlendirici, döngü koruması

### 86. İşlem yapan yapay zekâ asistanı ve uzaktan MCP — Ali Kemal
**Gün sonu:** Personel uygulamanın içinde asistana Türkçe yazıyor; asistan otelin kendi prosedürlerinden kaynak göstererek cevap veriyor, doğru ekranı açıyor, raporu getiriyor ve kullanıcının yetkisiyle iş yapıyor (rooming list Excel'inden grup rezervasyonu taslağı, toplu oda bloğu); yan etkili her iş önce önizleme ve kullanıcı onayıyla, türü varsa onay kuyruğundan geçiyor. Yönetici aynı araçlara Claude veya ChatGPT'den bağlanabiliyor.
**Önkoşul:** 24, 61, 79, 11, 26, 29, 30 · **Aktör:** assistant-agent (79'un ajanı genişler)
- [ ] Araçlar iki sınıf: okuma (23/24'ün raporlama MCP araçları + kayıt arama) ve eylem (beyaz liste, servis çağırır); her araç bir izin ister; çağrı kullanıcının kimliği ve izinleriyle — ajan kullanıcıdan fazla yetki taşımaz
- [ ] Eylem protokolü: ajan önce plan + önizleme üretir (ne değişecek, kaç kayıt), kullanıcı onaylar, servis çalışır; türü olan işler (`BULK_PRICE_CHANGE`, `OVERBOOKING`…) onay kuyruğuna; denetim kaydında "asistan aracılığıyla" işaretli
- [ ] Bilgi bankası: otelin belgeleri (prosedür, SOP, sözleşme, menü) 79'un altyapısıyla; cevap kaynak gösterir; belge erişimi role göre; izin `knowledge.manage`
- [ ] Dosyadan iş: rooming list (Excel / PDF) → 30'un grup rezervasyonu taslağı; kontrat PDF'i → 29 fiyat tablosu taslağı; hep taslak, insan onaylar
- [ ] Gezinme: "yarın gelen grupları aç" → doğru sayfa + süzgeç
- [ ] Uzaktan MCP: 23'ün MCP sunucusu Streamable HTTP + OAuth 2.1; istemci kaydı 61'in uygulama yönetiminden; araç seti kullanıcının izinleriyle sınırlı; önce yalnız okuma, eylem araçları ayrı açılır
- [ ] Güvenlik: belge veya misafir mesajındaki talimat eylem tetikleyemez (eylem yalnız kullanıcının kendi isteğinden); kişisel veri maskesi; ajan bütçesi + LlmUsage
- [ ] Ekran: Asistan çekmecesi (her ekranda), sohbet geçmişi, bilgi bankası yönetimi, MCP bağlantıları
- [ ] Olaylar: `assistant.action.requested`, `assistant.action.completed`

### 87. Yapay zekâ gece müdürü ve sabah brifingi — arkadaşın
**Gün sonu:** Her gece gün kapanışından sonra sistem bütün oteli tarıyor: kontrat altı satılmış gece, sıfır fiyatlı gece, dengesiz folyo, açık bakiyeyle çıkış, kasa farkı, açık kalmış provizyon, iptal sıçraması, overbooking riski, kanal senkron hatası; bulduklarını önem sırasıyla, kanıtına bağlantıyla ve "ne yapmalı" önerisiyle genel müdüre sabah 07:00'de tek sayfa brifing olarak gönderiyor.
**Önkoşul:** 15, 17, 18, 23, 25, 27, 29, 33, 75, 80 (varsa), 84 (varsa) · **Aktör:** night-manager-agent
- [ ] Kontrol kütüphanesi (deterministik, her biri ayrı test): fiyat (kontrat / plan altı satış, sıfır fiyat, para birimi hatası), folyo (açık bakiyeyle çıkış, negatif bakiye, iptal ama ödemeli), kasa (vardiya farkı, iade yoğunluğu), envanter (overbooking riski, bloklu oda + rezervasyon, uzun süre arızalı oda), dağıtım (senkron hatası, stop-sale tutarsızlığı), gelir (forecast ve bütçe sapması)
- [ ] Backend: `OpsCheck` (anahtar, eşik, açık / kapalı), `OpsFinding` (kontrol, önem, kanıt bağlantısı, durum: yeni / incelendi / çözüldü / yanlış alarm), `OpsBriefing`
- [ ] **Özet tabloları** (genel yapı taşı): gün kapanışında güncellenen günlük göstergeler; 92, 93, 104 bunlardan okur, 75'in özeti de bunlara geçer
- [ ] `night-manager-agent`: gün kapanışı olayıyla (18) çalışır; kontroller deterministik, LLM yalnız önceliklendirme özeti ve öneri metni; LLM yoksa brifing şablon metinle yine çıkar
- [ ] Gün içi: kritik bulgu anında `staff.alert.raised` + sahip push'u (75)
- [ ] Geri bildirim: "yanlış alarm" işaretlenen kontrol için eşik önerisi; kontrol başına isabet oranı ekranda
- [ ] Brifing: bugün (gelen / giden / VIP), dün (gelir, bütçe, kasa), riskler, bulgular — ekran + PDF + e-posta + 75
- [ ] Ekran: Bulgular (kanıta tıklayınca kayıt), kontrol ayarları, brifing arşivi; canlı kanal `ops.changed`
- [ ] Olaylar: `ops.finding.raised`, `ops.briefing.ready`

### 88. İşgücü planlama — Ali Kemal
**Gün sonu:** Doluluk tahmininden yarın ve gelecek hafta her departmanda kaç kişi-saat gerektiği hesaplanıyor (kat hizmeti oda kredisinden, ön büro giriş-çıkış yükünden, F&B kuver tahmininden, banketten); vardiya çizelgesi bu ihtiyaca göre öneriliyor; kat görevlilerine günün odaları dengeli dağıtılıyor; plan ile gerçekleşen ve personel maliyeti / dolu oda raporlanıyor.
**Önkoşul:** 14, 25, 37, 39, 51, 52, 82 (varsa) · **Aktör:** sistem (uzun iş) + housekeeping-worker (dağıtım önerisi)
- [ ] Standartlar: `LaborStandard` (departman, iş birimi, süre — ör. çıkış odası 35 dk, konaklama odası 20 dk, giriş 4 dk, kuver 6 dk), sabit kadro; otel ayarı
- [ ] İhtiyaç: forecast (25) + gelen / giden + banket (37) + POS kuver tahmini (39) → departman × gün × vardiya saat ihtiyacı; `LaborDemand`
- [ ] Çizelge önerisi: 52'nin `Shift`'ine öneri — izinler, haftalık saat sınırı, art arda çalışma günü, yasal dinlenme; yönetici düzenler, yayınlar
- [ ] Kat dağıtımı: günün odaları kredi + kat + öncelik (VIP, erken giriş, uçuş saati 82) ile görevlilere dengeli; 14'ün atama ekranına öneri
- [ ] Gerçekleşen: puantaj (52) ve iş süreleri (14) → verimlilik (görevli başı oda, dk / oda)
- [ ] Rapor: personel maliyeti / dolu oda, departman bazında plan-gerçekleşen
- [ ] Ekran: İhtiyaç takvimi, çizelge önerisi, verimlilik
- [ ] Test: ihtiyaç hesabı, çizelge kısıtları (dinlenme, haftalık sınır)

### 89. Akıllı oda ve enerji — arkadaşın
**Gün sonu:** Oda yönetim sistemi (GRMS) bağlı: misafir odada değilken klima kısılıyor, çıkış yapılan oda tasarruf kipine geçiyor; "rahatsız etmeyin" ve "odamı temizleyin" kat hizmetine düşüyor; minibar sensörü tüketimi teyide düşürüyor; cihaz alarmı arıza kaydı açıyor; sayaçlardan enerji ve su tüketimi dolu oda başına raporlanıyor.
**Önkoşul:** 6, 14, 19, 20, 62 · **Aktör:** 62'nin cihaz aktörü + room-worker
- [ ] Adaptör: 62'nin cihaz çerçevesine GRMS (1 marka + TEST) — olaylar (varlık sensörü, DND / MUR, kapı, pencere, minibar kapağı, cihaz alarmı) ve komutlar (klima ayar noktası, karşılama sahnesi, tasarruf kipi)
- [ ] Olay tasarrufu: yalnız durum değişince yazılır (`room.sensor.changed`); ham akış saklanmaz
- [ ] Kurallar: giriş → karşılama sahnesi; boş oda + açık pencere → klima kapalı; çıkış → tasarruf kipi; DND → 14 görevi ertele; MUR → öncelik artır
- [ ] Minibar sensörü → 19'a "doğrulanmamış tüketim", kat görevlisi teyit eder (teyitsiz folyoya yazılmaz)
- [ ] Cihaz alarmı (klima arızası, su kaçağı) → 20'ye arıza kaydı
- [ ] Enerji: `MeterReading` (elektrik, su, doğalgaz; sayaç / alan / oda), otomatik ya da elle okuma; dolu oda başı tüketim, dış sıcaklığa göre düzeltilmiş karşılaştırma; 103'e veri
- [ ] Ekran: Sensörlü oda haritası, enerji panosu, kural ayarları
- [ ] Ölçek: 2500 oda × dakikalık sensör olayı — değişim bazlı yazım, oda başı son durum tablosu

---

## 15. GELİR VE KÂRLILIK

### 90. No-show tahmini ve grup değerlendirme — Ali Kemal
**Gün sonu:** Her rezervasyonun gelmeme ve iptal olasılığı hesaplanıyor ve nedeni gösteriliyor; oda tipi bazında güvenli overbooking miktarı öneriliyor; gelen grup talebinin bireysel satışı ne kadar ittiği hesaplanıp "al / alma / en az şu fiyatla al" önerisi veriliyor.
**Önkoşul:** 4, 25, 30, 33, 34, 36 · **Aktör:** sistem (model eğitimi uzun işte) + pricing-agent
- [ ] **Model çerçevesi** (genel yapı taşı): `DemandModel` (otel, tür, sürüm, özellikler, katsayılar, backtest metrikleri, durum); haftalık eğitim uzun işte; yeni sürüm backtest'te eskisinden kötüyse yayına çıkmaz
- [ ] No-show / iptal modeli: açıklanabilir (lojistik regresyon) — kanal, acente, rezervasyon önceliği, konaklama süresi, garanti, ülke, sezon, misafirin geçmişi; `ReservationRisk` (olasılıklar, ana sebepler)
- [ ] Overbooking önerisi: oda tipi × gün beklenen boşalma − risk payı (walk maliyeti ayarı); 34'ün ekranına öneri — otomatik değil, `OVERBOOKING` onayı aynen
- [ ] Walk planı: anlaşmalı oteller ve maliyet
- [ ] Grup değerlendirme: talep (tarih, oda, fiyat, F&B, banket) → forecast'e göre yerinden edilen bireysel gelir, grubun toplam katkısı, öneri ve en düşük kabul fiyatı; 30 ve 36'nın teklif ekranına
- [ ] Ekran: Riskli rezervasyonlar (ön büro: depozito iste / teyit ara), overbooking önerileri, grup değerlendirme, model başarımı
- [ ] Olaylar: `risk.scores.refreshed`
- [ ] Test: overbooking önerisi hesabı, displacement hesabı

### 91. Rakip fiyat izleme — arkadaşın
**Gün sonu:** Seçilen rakip otellerin (10'a kadar) gelecek 365 günlük fiyatı ve müsaitliği her gün geliyor; tabloda pazarın en düşük / en yüksek / ortalaması ve bizim farkımız görünüyor; 34'ün fiyat önerisi bu veriyi de kullanıyor; rakip fiyatında sert değişiklik olunca uyarı geliyor.
**Önkoşul:** 25, 33, 34, 60 · **Aktör:** rate-shop-worker + pricing-agent
- [ ] Adaptör: lisanslı rakip fiyat veri sağlayıcısı (TEST + 1); OTA sayfası kazımak yok (kullanım koşulları)
- [ ] Backend: `CompSet` (rakipler, ağırlık), `RateShopSnapshot` (rakip, giriş tarihi, oda / pansiyon, fiyat, para birimi, müsait mi, çekiliş zamanı)
- [ ] Normalizasyon: oda tipi ve pansiyon eşlemesi (standart oda + kahvaltı kıyası), vergi dahil / hariç, para birimi (60)
- [ ] Analiz: gün bazında en düşük / en yüksek / ortalama / medyan, bizim sıramız, rakip müsaitliği (pazar doluyor sinyali), sert değişim uyarısı
- [ ] 34'e girdi: pricing-agent gerekçesine rakip verisi eklenir; öneri yine onaylı
- [ ] Ekran: Fiyat tablosu (gün × otel), grafik, uyarılar, Excel çıktısı
- [ ] Ölçek: 10 rakip × 365 gün × 3 oda tipi ≈ 11k satır / gün / otel — tarih bölümlemeli tablo, 400 günden eskisi özetlenir
- [ ] Olaylar: `rate_shop.snapshot.received`, `rate_shop.change.detected`

### 92. Kontrat ve pansiyon kârlılığı — Ali Kemal
**Gün sonu:** Her acente / kontrat, oda tipi ve pansiyon için gece başı net katkı görülüyor: oda geliri − komisyon ve bonus − pansiyonun gerçek F&B maliyeti − değişken maliyetler (kat hizmeti, enerji, amenity, kart komisyonu); "hangi kontrat bize zarar ettiriyor" tek ekranda; yeni kontrat pazarlığında simülasyon yapılabiliyor.
**Önkoşul:** 28, 29, 35, 39, 44, 87, 88, 89, 90 · **Aktör:** accounting-worker (gece özeti)
- [ ] Maliyet sürücüleri: `CostDriver` — pansiyon başına kişi-gün F&B maliyeti (44 tüketimi + 39 açık büfe / her şey dahil sayımı), kat hizmeti dk × saat ücreti (88), enerji / oda-gece (89), amenity, kart komisyonu, acente komisyonu ve bonusu (35)
- [ ] Her şey dahil maliyeti: outlet tüketimi kişi-gün başına (yetişkin / çocuk eşdeğeri), pansiyon tiplerine dağıtım
- [ ] Kârlılık özeti: `ProfitabilityFact` (kontrat × oda tipi × pansiyon × gün) — gün kapanışında; ekran ham folyo kalemine inmez
- [ ] Simülasyon: yeni fiyat / komisyon / allotment ile beklenen katkı (90'ın displacement'ıyla)
- [ ] Ekran: Kontrat kârlılık tablosu, pansiyon maliyet trendi, simülatör
- [ ] Olaylar: `profitability.refreshed`
- [ ] Test: maliyet dağıtımı, gece başı katkı hesabı

### 93. USALI kâr-zarar ve sahip raporu — arkadaşın
**Gün sonu:** Genel muhasebe (48) hesapları USALI departmanlarına eşlenmiş; oda, F&B, diğer gelir merkezleri ve dağıtılmamış giderler için departman kâr-zararı, GOP ve GOPPAR aylık ve yıl içi, bütçe ve geçen yılla karşılaştırmalı çıkıyor; sahip / yatırımcı paketi tek tıkla PDF ve Excel.
**Önkoşul:** 23, 27, 44, 46, 48, 51 · **Aktör:** accounting-worker + budget-agent (yorum)
- [ ] Eşleme: `UsaliMapping` (hesap → USALI satırı / departman), USALI'nin güncel baskısına göre şablon; eşlenmemiş hesap uyarısı; kural: mizan toplamı = USALI toplamı (fark 0 değilse rapor "eksik eşleme" işaretli)
- [ ] Dağıtım anahtarları: ortak giderlerin departmanlara dağıtımı (m², personel, gelir payı)
- [ ] İstatistikler: dolu oda, satılabilir oda (23 ile aynı tanım), kuver, personel sayısı (51)
- [ ] Raporlar: departman P&L, özet P&L, GOP / GOPPAR, flow-through, bütçe (27) ve geçen yıl sapması, yıl içi toplam
- [ ] Sahip paketi: aylık PDF (yönetim yorumu + budget-agent yorumu) ve Excel; 75'te özet
- [ ] Ay kapanışı kontrol listesi: tahakkuk, amortisman (46), stok sayımı (44) yapılmadan rapor "ön" işaretli
- [ ] Ekran: Eşleme, P&L, sahip paketi
- [ ] Test: eşleme bütünlüğü (toplam = toplam), dağıtım anahtarı hesabı

---

## 16. UYUM VE FİNANS OTOMASYONU

### 94. Uyum merkezi — Ali Kemal
**Gün sonu:** Otelin bütün yasal yükümlülükleri tek takvimde: KBS bildirimleri, e-belgeler, konaklama vergisi ve turizm payı beyanı, KDV için veri, KVKK (VERBİS, saklama ve imha, veri sahibi başvuruları), İYS izinleri, Bakanlık istatistikleri, belge ve ruhsat süreleri; yaklaşan son tarih uyarıyor, beyan verisi sistemden hazır geliyor.
**Önkoşul:** 9, 47, 48, 49, 58, 71, 85 · **Aktör:** compliance-worker
- [ ] Backend: `ComplianceObligation` (tür, dönem, son tarih kuralı, sorumlu), `ComplianceFiling` (dönem, hazırlanan veri, durum, kanıt dosyası)
- [ ] Konaklama vergisi ve turizm payı: dönem matrahı 49'un fatura vergi satırlarından; beyan taslağı + kesilen faturalarla mutabakat
- [ ] KBS: 58'in kaydından hatalı / bekleyen bildirimler; günlük mutabakat (konaklayan sayısı = bildirilen)
- [ ] KVKK: 71'in veri envanteri, imha işi ve tutanakları, veri sahibi başvurusu (30 gün süre takibi), VERBİS kaydı bilgisi
- [ ] İYS: ticari ileti izinlerinin İYS ile eşitlenmesi; izinsiz alıcıya pazarlama mesajı engeli (9, 85)
- [ ] Belge / ruhsat takibi: turizm işletme belgesi, yangın, gıda, asansör, havuz analizleri… süre + dosya + hatırlatma
- [ ] Bakanlık istatistikleri: aylık konaklama istatistiği (ülke × gece) hazır çıktı; elektronik gönderim varsa adaptör
- [ ] Ekran: Uyum takvimi, yükümlülük ayrıntısı, KVKK paneli
- [ ] Olaylar: `compliance.deadline.due`, `compliance.filing.changed`
- [ ] Test: vergi matrahı hesabı ve fatura mutabakatı, son tarih kuralları

> **Modül 51'den not (3 Kasım 2026 — Ahmet):** MUHSGK verisi `PayrollEntry` / `PayrollLine`'da hazır: kişi bazında prim günü, eksik gün
> nedeni (puantaj), prime esas kazanç, SGK paylarının dökümü, GV matrahı, hesaplanan / istisna / ödenecek GV ve DV, teşvik indirimi.
> Beyan taslağı onaylı aylık + fark bordrolarının toplamı olmalı.

### 95. Gelen e-belge ve üçlü eşleştirme — arkadaşın
**Gün sonu:** Tedarikçiden gelen e-Fatura ve e-İrsaliye entegratörden otomatik çekiliyor; sipariş (45), mal kabul ve fatura satır satır eşleşiyor; fiyat / miktar farkı varsa fatura bloke ve satın almanın önünde; eşleşen fatura ön muhasebeye (47) borç olarak düşüyor; ticari faturaya 8 gün içinde kabul / red veriliyor.
**Önkoşul:** 45, 47, 48, 49 · **Aktör:** 49'un gönderici deseninde gelen kutusu işi + inventory-worker
- [ ] 49'un sağlayıcı arayüzüne gelen kutusu: `listInbound`, `fetchInbound`, `respond` (kabul / red, ticari senaryo); TEST adaptörü
- [ ] Backend: `InboundDocument` (tür, gönderen VKN, numara, UUID, tutarlar, XML, PDF), `InboundLine`, `MatchResult`
- [ ] Eşleştirme: tedarikçi (VKN → 45'in Supplier'ı), sipariş referansı, satır (stok kartı eşlemesi; öğrenen eşleme tablosu), tolerans (fiyat %, miktar); e-İrsaliye → 45'in mal kabul taslağı
- [ ] Farklar: fiyat farkı / eksik teslim / siparişsiz fatura → satın alma kararına; kabulde 47'ye kayıt, maliyet 44'e
- [ ] Ticari fatura yanıtı: 8 gün sınırı takibi, red gerekçesi
- [ ] Muhasebe: tedarikçi borcu + KDV (47), fiş (48)
- [ ] Ekran: Gelen kutusu, eşleştirme (sipariş – irsaliye – fatura yan yana), farklar
- [ ] Olaylar: `edoc.inbound.received`, `edoc.inbound.matched`
- [ ] Test: eşleştirme toleransları, satır eşlemesi

### 96. Dış muhasebe aktarımı — Ali Kemal
**Gün sonu:** Muhasebesini Logo, Mikro, Netsis veya Luca'da tutmaya devam eden otel; satış, tahsilat, fatura, cari ve kasa hareketlerini hesap eşlemesiyle o programın içe aktarma biçiminde alıyor; aynı kayıt iki kez aktarılmıyor; parti toplamları bizim toplamlarla mutabık.
**Önkoşul:** 47, 48, 49 · **Aktör:** accounting-worker + sistem (uzun iş)
- [ ] Adaptörler: Logo, Mikro, Netsis, Luca (dosya biçimi ya da API) + TEST — **kısmen (14 Ara 2026):** hiçbir üretici fiş aktarım şablonunu açıkça yayınlamıyor (araştırma). Yazıldı: **Genel tablo (CSV)** (hazır; her programın Excel aktarımında sütun eşlenerek yüklenir), **Luca** (Excel; zorunlu sütunlar, fiş no + tarih gruplama, 50 fiş / dosya → zip) ve **Netsis** (Netsis Transfer şablonu için B/A + tutar tablosu) — ikisi "ilk aktarımda doğrulanacak". **Logo** (XML kök elemanı, TYPE / SIGN kodları) ve **Mikro** (Excel şablonu) "doküman bekliyor": müşteriden örnek dosya gelince `accounting-export/providers/` altına yazılır. Ortak arayüz + hazırlık listesi `ACCOUNTING_EXPORT_READINESS`.
- [x] Eşleme: bizim hesap / kanal / vergi / departman → hedef hesap kodu; cari eşleme (VKN) — hesap → hedef kod (yoksa kendi kodu, Tek Düzen ortak) ve cari → hedef alt hesap; cari adı + VKN dosyada. Kanal / vergi / departman zaten fişte hesap olarak ayrık (48'in kuralları) — ayrı eşleme gerekmedi
- [x] Aktarım partisi: `ExportBatch` (dönem, kapsam, kayıt listesi, durum, dosya); aktarılan kayıt işaretlenir, bir daha gitmez; düzeltme ters kayıtla — `AccountingExportBatch` + `AccountingExportItem` ((otel, fiş) tekil). Parti = kesim gününe kadar aktarılmamış **bütün** fişler (geriye tarihli fiş kaçmaz); birbirini götüren iptal + ters fiş dosyaya girmez, "atlandı" işlenir; geri alma (dosya yüklenmediyse) fişleri serbest bırakır; yeniden üretme
- [x] Mutabakat: parti toplamı = kaynak toplamı (para birimi bazında); fark varsa parti kapalı — borç = alacak = fiş toplamı (kuruşla), tutmazsa parti başarısız ve dosya yok (genel muhasebe tek para birimi: otelinki)
- [x] Zamanlama: gün kapanışından sonra otomatik parti ya da elle — muhasebe aktörü günün gelir fişinden **sonra** açar (sıra: parti gelir fişini de alır); açık parti varken atlar
- [x] Ekran: Eşleme, partiler (indir / yeniden üret), hata raporu — Genel muhasebe → Muhasebe aktarımı (`/genel-muhasebe/dis-aktarim`, ayar ve eşleme `/ayarlar`); başarısız partinin sebebi satırda; kılavuz bölümü
- [x] Olaylar: `accounting.export.completed` (+ durum olayı `accounting.export.changed`, genel muhasebe canlı kanalında)
- [x] Test: bir kaydın bir kez aktarılması, parti mutabakatı — kurallar, adaptörler, aktör ve entegrasyon (4 senaryo)

### 97. Banka mutabakatı — arkadaşın
**Gün sonu:** Bütün banka hesaplarının hareketleri (ekstre dosyası ya da banka toplayıcısı) içeri geliyor; vergi no, IBAN, açıklama ve tutar kurallarıyla carilere ve hesaplara otomatik eşleşiyor; eşleşmeyenler kuyruğa düşüyor; POS yatışlarında komisyon ve bloke ayrışıyor; banka bakiyesi ile defter bakiyesi her gün mutabık.
**Önkoşul:** 17, 47, 50 · **Aktör:** bank-sync-worker + accounting-worker
- [ ] İçe alma: Excel / CSV / MT940 ekstre + toplayıcı adaptörü (TEST + 1)
- [ ] Backend: `BankStatement`, `BankStatementLine` (tekrar yüklemede aynı satır tanınır: tarih + tutar + referans parmak izi), `BankMatchRule` (VKN / IBAN / anahtar kelime / tutar aralığı → cari / hesap), `BankMatch`
- [ ] Eşleştirme: tam (tutar + referans), kurallı, yapay zekâ önerisi (açıklamadan cari tahmini; personel onaylar); kısmi ve çoklu (bir havale → birden çok fatura)
- [ ] POS: sanal / fiziksel POS gün sonu ↔ banka yatışı, komisyon ve bloke günü ayrımı
- [ ] Muhasebe: onaylanan eşleşme 47'de tahsilat / ödeme hareketi; eşik üstü `ACCOUNTING_PAYMENT` aynen
- [ ] Mutabakat: banka bakiyesi vs defter, açıklanamayan fark listesi
- [ ] Ekran: Ekstreler, eşleştirme kuyruğu, kurallar, mutabakat
- [ ] Olaylar: `bank.statement.imported`, `bank.match.confirmed`
- [ ] Test: parmak izi tekrarı, kısmi / çoklu eşleştirme tutarları, POS komisyon ayrımı

---

## 17. RESORT VE DAĞITIM

### 98. Tur operatörü bağlantısı — Ali Kemal
**Gün sonu:** Tur operatörlerinden rezervasyonlar API'yle, diğerlerinden e-postayla gelen voucher'lar yapay zekâyla okunarak operatör rezervasyonu ekranına düşüyor; kontrat fiyatı, stop-sale ve kontenjan kontrolünden geçen otomatik kesinleşiyor, geçmeyen nedeniyle bekliyor; aynı voucher iki kez açılmıyor; değişiklik ve iptal de aynı yoldan geliyor.
**Önkoşul:** 4, 29, 30, 33 · **Aktör:** tour-operator-sync-worker + voucher-reader-agent
- [ ] Adaptörler: 1–2 operatör API'si + TEST; e-posta kanalı (shared/channels `email-gateway` gelen kutusu)
- [ ] `voucher-reader-agent`: e-posta gövdesi ve eki (PDF / Excel) → zod şemalı voucher (isimler, tarihler, oda, pansiyon, fiyat, voucher no); düşük güvenli alanlar işaretli; bütçe + LlmUsage; ajan kapalıysa elle giriş formu
- [ ] Backend: `OperatorBooking` (kaynak, voucher no, sürüm, ham veri, durum: YENİ / KONTROL / BEKLİYOR / AKTARILDI / REDDEDİLDİ), `OperatorBookingRevision`
- [ ] Kontroller: kontrat fiyatıyla (29) fark (tolerans), stop-sale, allotment (30), mükerrer (operatör + voucher no; isim + tarih benzerliği), çocuk yaşı kuralları
- [ ] Aktarım: geçen → `reservations/service.js` (33'teki kanal rezervasyonu gibi); fiyat farkı kabulü onay türü `OPERATOR_PRICE` (dört göz); değişiklik / iptal revizyon olarak
- [ ] `tour-operator-sync-worker`: `channel-sync-worker` deseni — tarama, tekrar deneme, eşitleme kaydı
- [ ] Ekran: Operatör rezervasyonları (durum sekmeleri, fark ayrıntısı), operatör bağlantıları, e-posta okuma geçmişi; canlı kanal `operator-bookings.changed`
- [ ] Olaylar: `operator.booking.received`, `operator.booking.changed`
- [ ] Test: fiyat toleransı, mükerrer tespiti

### 99. Tesis ve aktivite rezervasyonu — arkadaşın
**Gün sonu:** Misafir à la carte restoran, şezlong / kabana, mini kulüp ve aktivitelerini portaldan, uygulamadan ya da resepsiyondan ayırtıyor; her şey dahil konaklama hakları (kaç à la carte hakkı) otomatik uygulanıyor; masa ve kabana planının doluluğu canlı; gelmeyen misafirin rezervasyonu düşüyor ve ücreti kurala göre folyoya yansıyor.
**Önkoşul:** 15, 28, 39, 53, 57, 80 (varsa) · **Aktör:** guest-experience-worker (no-show, hak kuralı)
- [ ] Backend: `Facility` (tür: restoran / kabana / şezlong alanı / mini kulüp / aktivite; kapasite, saat dilimleri), `FacilitySlot`, `FacilityBooking` (konaklama ya da dış misafir, kişi, durum, no-show), `StayEntitlement` (pansiyon hakları)
- [ ] Kapasite ve çakışma: slot kilidi (envanter kilidi deseni); aynı misafir aynı saatte iki yerde olamaz
- [ ] Haklar: 28'in pansiyon tanımına hak kuralı (konaklama başı N à la carte); aşan kullanım ücretli (folyo 15)
- [ ] Mini kulüp: çocuk giriş-çıkışı, alerji (80), teslim alan kişinin doğrulanması
- [ ] "Şu anda ne var": günün aktiviteleri ve yer durumu — 53 portalında, concierge ajanının aracında
- [ ] Ekran: Tesis takvimi / planı, rezervasyon listesi, hostes ekranı (bugünün masaları); canlı kanal `facilities.changed`
- [ ] Olaylar: `facility.booking.changed`
- [ ] Test: kapasite / çakışma kuralı, hak sayımı

### 100. Acente B2B portalı — Ali Kemal
**Gün sonu:** Acente kendi kullanıcısıyla portala giriyor; kontrat fiyatlarıyla müsaitlik görüp rezervasyon yapıyor; rezervasyonlarını, faturalarını, cari ekstresini ve bonus / hedef durumunu (35) görüyor; otel aynı portalda acentelere kampanya duyuruyor.
**Önkoşul:** 29, 30, 35, 47, 49, 50, 61, 71 · **Aktör:** reservation-worker (mevcut zincir)
- [ ] Ayrı kimlik alanı: `PartnerAccount` (acente), `PartnerUser` (2FA zorunlu); personel JWT'sinden ayrı imza ve kapsam; yalnız kendi acentesinin verisi
- [ ] Rezervasyon: kontrat fiyatı (29) + allotment (30) ile müsaitlik; rezervasyon `reservations/service.js` üzerinden (kaynak acente portalı); değişiklik / iptal kontrat koşullarıyla
- [ ] Finans: cari ekstre (47), fatura PDF'leri (49), ödeme linki (50)
- [ ] Bonus: hedef ilerlemesi, kademe, hak edişler (35)
- [ ] Duyuru / kampanya: otel → seçili acentelere
- [ ] Portal: ayrı küçük React uygulaması; otel tarafında acente kullanıcı yönetimi (`partners.manage`)
- [ ] Olaylar: `partner.user.changed`

### 101. Sesli yapay zekâ santral — arkadaşın
**Gün sonu:** Otelin telefonunu yapay zekâ 7/24 açıyor; arayanın dilinde konuşuyor; canlı müsaitlik ve fiyat verip rezervasyon talebi alıyor, ödeme linkini SMS / WhatsApp ile gönderiyor; bilmediği konuda tahmin etmiyor, çağrıyı nöbetçi personele aktarıyor; her çağrının özeti ve (izinle) kaydı misafir kartına ve çağrı kaydına düşüyor.
**Önkoşul:** 8, 36, 50, 62, 79, 80, 86 · **Aktör:** voice-gateway + concierge-agent
- [ ] `voice-gateway` (shared/channels): telefon (SIP) sağlayıcı adaptörü (TEST + 1), gerçek zamanlı ses akışı; konuşma modeline `VOICE` kanalı
- [ ] Konuşma: konuşma tanıma → concierge-agent'ın araçları (`check_availability`, `request_reservation`, `get_hotel_info`) → ses; hedef gecikme < 1 sn (gerçek zamanlı ses modeli kararı)
- [ ] Bilgi sınırı: yalnız otelin onaylı bilgisi (8'in otel bilgisi + 86'nın bilgi bankası); bilinmeyen → aktarma
- [ ] Devir: nöbetçi listesine canlı aktarma (62 santral); aktarılamazsa geri arama görevi (36'nın `CallLog`'u)
- [ ] Ödeme linki görüşme sırasında (50)
- [ ] KVKK: çağrı başında aydınlatma, kayıt saklama süresi, kayıt kapatma seçeneği; özet + metin `CallLog`'a
- [ ] Bütçe: dakika + token maliyeti LlmUsage'a; günlük üst sınır aşılınca çağrı doğrudan personele
- [ ] Ekran: Çağrı geçmişi (özet, dinle, metin), santral ayarları (saatler, diller, devir listesi)
- [ ] Olaylar: `voice.call.started`, `voice.call.ended`, `voice.call.transferred`

---

## 18. KALİTE, ÇEVRE, AĞ

### 102. Kalite ve standart denetimi — Ali Kemal
**Gün sonu:** Otel lüks hizmet standartlarını, HACCP ve iş güvenliği kontrol listelerini sisteme tanımlıyor; denetçi telefondan fotoğraflı denetim yapıyor; uymayan madde DÖF (düzeltici-önleyici faaliyet) olarak sorumluya ve süreye bağlanıyor; prosedürler sürümlü, onaylı yayınlanıyor ve okundu onayı toplanıyor.
**Önkoşul:** 20, 52, 54, 55, 76, 81, 86, 89 (varsa) · **Aktör:** insight-agent (skor) + notification-worker (süre hatırlatma)
- [ ] Standartlar: `QualityStandard` (kütüphane: lüks hizmet, HACCP, İSG, havuz, yangın), `Checklist`, `ChecklistItem` (ağırlık, kritik mi)
- [ ] Denetim: `QualityAudit` (iç / gizli müşteri / yasal), mobilde yürütme (76: fotoğraf, not, puan), çevrimdışı
- [ ] DÖF: `CorrectiveAction` (kaynak: denetim / 81 olayı / 54 yorum / 20 tekrarlayan arıza), kök neden, sorumlu, son tarih, etkinlik kontrolü
- [ ] Doküman yönetimi: `ControlledDocument` (SOP, prosedür, form), sürüm, onay akışı (hazırlayan → kontrol → onay), personel okundu onayı, yapay zekâyla taslak (86'nın bilgi bankasına girer)
- [ ] HACCP kayıtları: sıcaklık ölçümleri (elle ya da 89 sensörü), sapma → DÖF
- [ ] Skor kartları: departman kalite skoru (denetim + 54 / 55 duygu + 81 olay)
- [ ] Ekran: Denetim takvimi, denetim yürütme (mobil), DÖF panosu, doküman merkezi
- [ ] Olaylar: `quality.audit.completed`, `quality.action.changed`

### 103. Sürdürülebilirlik — arkadaşın
**Gün sonu:** Enerji, su, atık ve kimyasal tüketimi aylık izleniyor; karbon ayak izi konaklama-gece başına hesaplanıyor; Bakanlığın sürdürülebilir turizm belgelendirmesi ve GSTC kriterleri için kanıt dosyası hazırlanıyor; misafir isterse konaklamasının karbonunu dengeleme bedelini ödüyor ve QR'lı sertifikasını alıyor.
**Önkoşul:** 44, 45, 50, 89, 102 (aynı aşamada; bitmeden başlamaz) · **Aktör:** manuel + dengeleme adaptörü
- [ ] Veri: 89'un sayaçları, atık kayıtları (tür, kg), kimyasal (44 stok çıkışı), satın alma (45: yerel tedarikçi oranı)
- [ ] Karbon: emisyon faktörleri tablosu (yıllık, kaynaklı), kapsam 1 / 2 / 3 ayrımı, konaklama-gece başı
- [ ] Belgelendirme: kriter listesi (GSTC + Bakanlık programı) ↔ kanıt (102 dokümanı, ölçüm, fotoğraf); eksik kriter raporu
- [ ] Hedef ve trend: yıllık hedef, aylık ilerleme, 75'te özet
- [ ] Misafir dengelemesi: konaklama karbonu, dengeleme sağlayıcı adaptörü (TEST + 1), bedel folyoya ya da online (50), QR'lı sertifika (77'nin doğrulama sayfası)
- [ ] Ekran: Sürdürülebilirlik panosu, kriter / kanıt, rapor PDF
- [ ] Olaylar: `sustainability.reading.recorded`
- [ ] Test: karbon hesabı (faktör × tüketim, kapsam ayrımı)

### 104. Anonim pazar karşılaştırması — Ali Kemal
**Gün sonu:** Katılmayı seçen otel kendini bölgesindeki benzer otellerle karşılaştırıyor: doluluk, ortalama fiyat, RevPAR, kanal dağılımı, iptal oranı — indeks ve sıra olarak; veri yalnız geçmiş ve toplulaştırılmış (gelecek fiyat ve doluluk paylaşılmıyor); hiçbir otel tek başına tanınamıyor.
**Önkoşul:** 23, 25, 63, 72, 87, 94 · **Aktör:** sistem (uzun iş)
- [ ] Katılım: otel ayarı + sözleşme onayı; karşılıklılık (katılmayan karşılaştırma göremez)
- [ ] Küme: bölge + segment + oda sayısı aralığı; en az 5 otel ve hiçbir otel kümenin %40'ından fazla ağırlıkta değil; şart sağlanmazsa küme gösterilmez
- [ ] Veri: `BenchmarkFact` (otel, gün, gösterge) yalnız kapanmış günler, en az 1 gün gecikmeli, 87'nin özet tablolarından; gelecek fiyat ve eldeki doluluk (OTB) yok
- [ ] Hesap: doluluk, fiyat ve RevPAR indeksleri (MPI, ARI, RGI), sıra (kademeli), trend
- [ ] Hukuk: rekabet hukuku görüşü alınmadan açılmaz (karar noktası); açılış bayrakla (72)
- [ ] Ekran: Karşılaştırma panosu, aylık rapor, 75'te özet
- [ ] Olaylar: `benchmark.refreshed`
- [ ] Test: küme şartları (en az 5, %40 kuralı), indeks hesabı

---

## 19. KURULUM VE DENEME

### 105. İlk kurulum sihirbazı ve self-servis demo
**Gün sonu:** Sıfırdan bir tesis, adım adım bir sihirbazla (hazır şablondan) birkaç dakikada kullanıma hazır oluyor; açılacak modüller sihirbazda seçiliyor. Potansiyel müşteri sitemizden (web/) kendi demo hesabını açıyor; örnek veriyle dolu, başkalarından yalıtılmış bir demo oteline giriş bilgisi e-postayla geliyor; deneme süresi bitince demo kapanıyor, satışa dönerse kalıcı otele çevriliyor.
**Önkoşul:** 1, 2, 3, 7, 63, 72 (modül kataloğu + lisans) · **Aktör:** sistem (uzun iş) + notification-worker (e-posta)
- [x] Şablonlar: tesis türüne göre hazır kurulum (butik otel, şehir oteli, resort, yurt, marina, apart) — oda tipleri, örnek fiyat / sezon, vergi, roller, önerilen modül paketi; şablon kodda sürümlü (veri değil)
> **Modül 105 — durum (3 Aralık 2026): BİTTİ** (aşağıdaki sapmalar dışında). Kod: `contracts/{setup,demo}.js`, `backend/src/modules/{setup,demo}/`, ekranlar `/kurulum` (`pages/setup`) ve `/platform/demo`, site `web/src/pages/Demo*.jsx`, migration `20261203150000_setup_wizard` + `20261203170000_demo_requests`.
> **Sihirbaz:** 6 şablon, 7 adım (tür, bilgiler, odalar [oda tipi + oda grubu + Excel'den yapıştırma], sezonlar, kullanıcılar, modüller, özet), yarıda kalan oturum sürer, yalnız BOŞ otelde (oda tipi ve oda yok); tek transaction. Kiracının kendi kurulumunda modül seçimi lisansın dışına çıkamaz ve lisans DEĞİŞMEZ (`grantModules` yalnız servis çağrısında: demo / platform). Kullanıcı adımı `users.manage` ister; parolalar yanıtta bir kez (`no-store`), denetim izine / olaya / taslağa YAZILMAZ. Sonuç ekranında "sıradaki adımlar" (KBS, e-Fatura, sanal POS, kanal, donanım). Şablon fiyatları ve KDV %10 ÖRNEKTİR (konaklama vergisi eklenmedi, oranı doğrulanmadı).
> **Self-servis demo:** site formu (tuzak alan + iş kanıtı [tek kullanımlık] + IP başına 3/gün ve 2 açık talep + açık demo tavanı `DEMO_MAX_OPEN`) → e-posta doğrulama (belirteç URL `#` parçasında, yalnız özeti saklı, düğmeyle tüketilir, atomik) → yalıtılmış `isDemo` otel (`DEMO-XXXXXX`, 14 gün, şablon + 8/20/40/60 oda + chain / integrations hariç tüm modüller + örnek rezervasyonlar + yönetici; parola sayfada bir kez + e-postada). Kapı (`demo/guard.js`, kimlikten sonra, rotalardan ÖNCE, rota kalıbıyla eşleşir): süre bitince giriş / istek / yenileme / canlı akış kapalı (403 `DEMO_EXPIRED`), dış bağlantı ayarlarına yazma kapalı (403 `DEMO_RESTRICTED`), oda 80 / kullanıcı 10 kotası. Saatlik bakım: 3 ve 1 gün hatırlatma, süre sonu, bitişten (kapatılanda kapatmadan) 30 gün sonra anonimleştirme (kullanıcı, misafir, rezervasyon notu, denetim izi, olay günlüğü, otel iletişimi, satış kaydı, talep). Satış paneli: liste, süre uzat, kapat, kalıcıya çevir (YENİ otel: ayar + oda tipi + vergi + sezon + oda kopyası, yönetici taşınır, örnek veri taşınmaz; demo kapanır), satış kaydı (`DEMO_SALES_HOTEL_ID`), bağlantıyı yeniden üret, parola sıfırla; hepsi `PlatformAudit`'e yazılır.
> **Bağımsız güvenlik incelemesi yapıldı** (2 HIGH + 6 MEDIUM düzeltildi: yüzde kodlu yolla kısıt / kota aşımı, yanlış kanal yöneticisi öneki, `x-actor` ile hız sınırı sıfırlama, kanca sırası (/auth, /license), yenileme / canlı akış, zamanlama oracle'ı, e-posta gövdesine satır sonu, çift tıklama, anonimleştirme kapsamı, eşzamanlı çevirme / satış kaydı, sihirbaz e-posta listesi). **Kalan / bilinçli sapmalar:** (1) iş kanıtı 16 bit ve tek kullanımlık kayıt süreç içi (tek sunucu örneği varsayımı; gerçek CAPTCHA / Turnstile açık madde); (2) kota sayma atomik değil, toplu uçlar (`/reservations`, ...) kotasız; (3) ~~`/auth/login` hız sınırı `x-actor` ile aşılabiliyordu~~ — düzeltildi (4 Ara): genel anahtar artık yalnız doğrulanmış JWT kullanıcısından, token yoksa yalnız IP; (4) `DEMO_SIGNUP_ORIGINS` CORS'ta tüm uçlar için (token yine gerekir); (5) `demo.requested` olayı YOK (olay otel kapsamlı, otel yokken yayınlanamaz; talep `DemoRequest`'te); (6) "uzun iş çerçevesi" (69) yok: demo kurulumu istek içinde çalışır (yerelde birkaç sn; uzak veritabanında ~25 sn); (7) demo sayfası, doğrulama, platform ekranı ve demo girişi tarayıcıda uçtan uca denendi (4 Ara; yerelde + canlıda form); (8) zincir şablonundan kurulum (`createHotelFromTemplate`) demo "kalıcıya çevir"de kullanıldı, zincir sihirbazına sihirbaz bağlanmadı; (9) `PLATFORM_SMTP_URL` ayarlanmadıkça platform e-postası gitmez (panel "Posta ayarı yok" der, bağlantı elle iletilir). Test DB `hotelos_test` `db push` ile kurulu (migration geçmişi yok): yeni tabloyu aynı yolla ekle, kısmi indeksi elle uygula.

- [x] Sihirbaz (backend): `SetupSession` (adım, girdi taslağı, durum); adımlar: tesis türü → otel bilgileri (ad, adres, para birimi, saat dilimi, giriş / çıkış saati, vergi no) → oda tipleri → odalar (toplu: "101–120, 2. kat") → sezon ve fiyat → kullanıcılar ve roller (davet e-postası) → modüller (72'nin kataloğu, bağımlılık denetimiyle) → özet ve kur; kurulum tek transaction'da (63'ün `createHotelFromTemplate` servisi genişletilir), yarıda kalan oturum kaldığı yerden sürer
- [x] Sihirbaz (ekran): ilk girişte boş otel sihirbaza yönlenir; ilerleme çubuğu, her adımda geri dön, Excel'den oda / fiyat yükleme (26'nın kolon eşleştirme bileşeni), kurulum sonrası "ilk adımlar" kontrol listesi (kanal, e-Fatura, sanal POS, KBS bağlantıları)
- [x] Self-servis demo (web/): "Demo hesabı oluştur" formu (ad, e-posta, telefon, tesis adı, tesis türü, oda sayısı aralığı, KVKK onayı); e-posta doğrulama; robot koruması (captcha) + IP / e-posta başına hız sınırı; tek kullanımlık doğrulama bağlantısı
- [x] Demo oluşturma: doğrulanınca şablon + örnek veriyle (demo betiklerinin servisleştirilmiş hali: misafir, rezervasyon, folyo, oda durumu) yalıtılmış demo oteli (`Hotel.isDemo`, `demoExpiresAt`) uzun işte kurulur; yönetici kullanıcısı açılır, giriş bilgisi e-postayla; demo otelinde dış bağlantılar (e-Fatura, KBS, kanal, sanal POS, SMS / WhatsApp) yalnız TEST adaptöründe çalışır
- [x] Demo yaşam döngüsü: süre (ayar, varsayılan 14 gün), bitmeden 3 gün ve 1 gün önce e-posta, süre sonunda giriş kapanır, 30 gün sonra veri silinir (KVKK); satış ekibi süreyi uzatabilir; "kalıcıya çevir" demo verisini temizleyip ayarları koruyarak otele dönüştürür (72'nin aboneliği açılır)
- [x] Satış paneli (platform): demo talepleri (kaynak, tesis türü, son giriş, kullanım yoğunluğu), satış görevine çevir (36'nın CRM'i), süre uzat, kapat
- [x] Ölçek ve güvenlik: demo otelleri ayrı kota (oda, kullanıcı, LLM bütçesi, mesaj adedi), aynı anda açık demo sayısı sınırı, demo kullanıcısı platform / zincir yetkisi alamaz
- [x] Olaylar: `setup.completed`, `demo.requested`, `demo.provisioned`, `demo.expiring`, `demo.expired`, `demo.converted`
- [x] Test: şablondan kurulum (her tesis türü), yarıda kalan sihirbazın sürmesi, modül bağımlılık denetimi, demo yalıtımı (başka otelin verisi görünmez), dış bağlantıların TEST'e zorlanması, süre sonu kapanış ve silme, kalıcıya çevirme

### 107. Otelci geri bildirimi — Ahmet
**Gün sonu:** Demoyu gezen tecrübeli bir otelcinin 29 maddelik listesinde eksik çıkan temel ön büro işleri tamam: misafir tanınıyor, rezervasyon kartı dolu, folyo ve çıkış otelin bildiği gibi işliyor, kongre oteli çalışabiliyor.
**Önkoşul:** 4, 5, 6, 14, 15, 17, 22, 23, 29 · **Aktör:** yok (personel ekranları) + billing-worker (acente penceresi)
> **A paketi — durum (27 Aralık 2026): BİTTİ.** Kod: `contracts/{stay-profile,countries}.js`, `modules/reservations/{profile,alerts,guest-plan}.js`, `modules/guests/standing.js`, `modules/folios/{agency,windows}.js`, migration `20261226090000_walk_in_source`, `20261226091000_stay_profile`, `20261227090000_segment_stats`.
> **B paketi — durum (27 Aralık 2026): BİTTİ.** Migration `20261228090000_checkout_enums`, `20261228091000_folio_checkout`. Müşteri hesabı folyonun sahibidir (`Folio_owner`: ya konaklama ya müşteri hesabı); grup ana hesabı da bir müşteri hesabıdır.
> **C paketi — durum (27 Aralık 2026): BİTTİ** (vergi muafiyeti hariç). Migration `20261229090000_shared_rooms`, `20261229091000_device_room_index`, `20261229100000_guest_contacts`. Oda sayan her sorgu paylaşımı bir kez sayar (`coalesce("shareId", "id")`); yeni bir oda sayacı yazan buna uymalıdır.
> **80 için (Ali):** kalıcı ve konaklamaya özel VIP seviyesi (1–3), sorunlu işareti (sebebiyle), dil ve geldiği ülke buraya öne alındı. İşaretler tek yerden okunur (`guestStandingReader`); 80'in `VipCode` kuralları bu seviyeyi yazar, ayrı alan açmaz. "Geliş hazırlığı" ve sabah brifingi 80'de kaldı.
> **Canlıya alırken:** eski "VIP" etiketi VIP 3'e, "Sorunlu" etiketi sebepsiz işarete döner. Gelir özeti boşaltılır, saatlik iş yeniden hesaplar; o ana kadar rapor canlı okur.

- [x] **A. Rezervasyon kartı ve misafiri tanıma:** VIP seviyesi (kartta kalıcı / yalnız bu konaklama), sorunlu misafir ve sebebi, sadık işareti — listeler, ön büro, oda planı, folyo, panel; geldiği ülke, dil, başka programlardaki üyelikler
- [x] Walk-in kaynağı (yalnız bugün giriş) ve pazar bölümü; gelir raporu, rapor tasarımcısı ve rapor sohbetinde kırılım; panelde yaklaşan VIP ve ücretsiz odalar
- [x] Ödeme şekli, voucher (tekrar kullanım uyarısı, ödemede karşılaştırma), acente rezervasyon no; oda ücretini acente ödüyorsa ayrı pencere ve çıkışta cariye kendiliğinden geçiş
- [x] Tahmini giriş / çıkış saati (kat hizmetlerinde ve online check-in'den); seçilen anda çıkan rezervasyon uyarıları
- [x] **B. Folyo ve çıkış:** yazdırılan konaklama belgesi ve hesap dökümü; kalemi yüzde / tutarla bölme, türe göre toplam; misafire harcama yazmayı kapatma
- [x] Grup ana hesabının girişte açılması; planlı hizmet (haftanın günleri); paid out; çıkış ekranından para iadesi ve fatura taslağı; peşin fatura
- [x] Otelde kalmayan müşterinin hesabı (kasiyer folyosu ihtiyacını da karşılar)
- [x] **C. Kongre, satış ve panel:** paylaşımlı oda (ayrı rezervasyon, ayrı hesap, oda bir kez sayılır); açılmış gruba oda ekleme
- [x] Panelde günlük bütçe karşılaştırması ("konaklayan kişi" kalemi dahil) ve satışa kapalı günler
- [x] Misafirde sıralı adresler, ek telefon / e-posta, kontak kişi ve satıştaki listesi; çıkışta faturanın adresini seçme
- [ ] Vergi muafiyeti ve numarası (**mali müşavir cevabı gelmeden yazılmaz**)
- [x] 71'in KVKK parçası birleşince: yeni kişisel alanlar (dil, ülke, VIP, üyelik, sorunlu sebebi, uyarılar, harcama kapatma sebebi, şirket ve görev, `GuestAddress`, `GuestContact`, müşteri hesabının adı ve iletişimi) silme, maskeleme ve başvuru dökümüne eklenir

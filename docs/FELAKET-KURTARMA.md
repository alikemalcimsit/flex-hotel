# Felaket kurtarma kitabı (modül 70)

Bu belge, veritabanı bozulduğunda, yanlışlıkla veri silindiğinde ya da sunucu kaybolduğunda HotelOS'un yedekten nasıl
geri getirileceğini adım adım anlatır. Betikler depoda `scripts/backup/`, sunucuda `/usr/local/lib/hotelos-backup/`.

## Yedek düzeni

| Parça | Ne zaman | Nerede | Ne sağlar |
|---|---|---|---|
| WAL arşivi | sürekli; en geç **15 dakikada** bir parça | `/var/backups/hotelos/wal/` | Tam yedekten sonraki her değişiklik; en fazla 15 dakikalık veri kaybı (RPO) |
| Tam yedek (küme) | her gece 03:15 (İstanbul) | `/var/backups/hotelos/base/<ZAMAN>/base.tar.gz.enc` | WAL ile birlikte herhangi bir ana geri dönüş |
| Veritabanı dökümü | her gece | `…/hotelos.dump.enc` | Tek veritabanı / tek tablo geri yükleme (`pg_restore`) |
| Yüklenen dosyalar | her gece | `…/dosyalar.tar.gz.enc` | PDF, fotoğraf, belge (`FILE_STORAGE_DIR`) |
| Tatbikat | her ayın 1'i 04:30 (İstanbul) | `status/drill.json` | Yedeğin gerçekten açıldığının kanıtı, ölçülen süre ve veri yaşı |

- Hepsi **şifreli** (AES-256, anahtar `/etc/hotelos-backup/backup.key`). **Anahtar olmadan yedek açılmaz.** Kurulumda
  anahtarın bir kopyası sunucu dışında (parola yöneticisi / kasada) saklanmalı.
- Saklama **35 gün**. Daha eski tam yedekler ve onlardan önceki WAL parçaları gece silinir.
- Durum: platform paneli → **Sistem sağlığı** (`/platform/sistem`) son yedeği, WAL arşivini, son tatbikatı ve diski
  gösterir; kötüleşince aktif platform kullanıcılarına e-posta gider (15 dakikada bir kontrol, günde bir hatırlatma).
- **Kullanıcı kararı (14 Aralık 2026):** yedek hedefi aynı sunucu. Bu, yanlış silme / veritabanı bozulması / hatalı
  yayın gibi durumlara karşı korur; **diskin ya da sunucunun tamamen kaybına karşı korumaz.** Sunucu dışı kopya için
  aşağıdaki "Sunucu dışına kopya" bölümü.

## Kurulum / güncelleme

```bash
ssh root@SUNUCU 'cd /home/public_html/api && git pull --ff-only && bash scripts/backup/install.sh --restart-postgres'
```

İlk kurulumda PostgreSQL bir kez yeniden başlar (birkaç saniye). Kurulumdan sonra ilk tam yedeği hemen almak için:

```bash
systemctl start hotelos-backup.service && journalctl -u hotelos-backup -n 20 --no-pager
systemctl start hotelos-restore-drill.service && cat /var/backups/hotelos/status/drill.json
```

## Senaryo 1 — Yanlışlıkla silinen kayıt (tek tablo / tek otel)

Bütün sistemi geri almak yerine o gecenin **dökümünden** yalnız gereken satırlar alınır:

```bash
cd /usr/local/lib/hotelos-backup && . ./common.sh
decrypt < /var/backups/hotelos/base/20261214-031500/hotelos.dump.enc > /tmp/hotelos.dump
sudo -u postgres createdb hotelos_kurtarma
sudo -u postgres pg_restore -d hotelos_kurtarma /tmp/hotelos.dump
# hotelos_kurtarma'dan gereken satırlar canlıya elle / SQL ile taşınır; sonra:
sudo -u postgres dropdb hotelos_kurtarma && rm /tmp/hotelos.dump
```

Gece yedeğinden sonra girilip silinen kayıt için Senaryo 2'yi geçici bir kümeye uygulayın (tatbikat betiği bunu yapar:
`restore-drill.sh` içindeki adımlar, hedef zamanla).

## Senaryo 2 — Bütün veritabanı belirli bir ana (bozulma / hatalı yayın öncesi)

```bash
bash /usr/local/lib/hotelos-backup/restore.sh --target-time "2026-12-14 10:30:00+03"
```

- Betik uygulamayı ve PostgreSQL'i durdurur, mevcut veri klasörünü **silmez** (`…/main.eski-ZAMAN` olarak kenara alır),
  hedef zamandan **önceki** en yeni tam yedeği açar (gerekirse `--backup 20261213-031500` ile seçin), WAL'ı o ana kadar
  oynatır, PostgreSQL ve uygulamayı başlatır.
- Hedef zaman verilmezse arşivin sonuna kadar gider (en son veri).
- Doğrulama: `curl -s http://127.0.0.1:3636/health` → `"db":"ok"`; panelde son rezervasyon / folyo kontrol edilir.
- Eski veri klasörü doğrulamadan sonra elle silinir.

## Senaryo 3 — Sunucu tamamen kayboldu (boş sunucuya kurulum), hedef süre ≤ 1 saat

Ön koşul: yedek klasörü (`/var/backups/hotelos`) ve anahtar sunucu dışında bir kopyada var.

1. **Sunucu (15 dk):** Ubuntu 22.04, PostgreSQL 16 (`apt install postgresql-16`), Node 22, nginx, git. Depoyu
   `/home/public_html/api`'ye klonlayın, `.env`'i kasadaki kopyadan koyun (JWT / SETTINGS_SECRET_KEY aynı olmalı;
   şifreli ayarlar ve iki adımlı giriş onlarla açılır).
2. **Yedek (10 dk):** yedek klasörünü `/var/backups/hotelos`'a, anahtarı `/etc/hotelos-backup/backup.key`'e kopyalayın,
   `bash scripts/backup/install.sh` (yeniden başlatma gerekmez; geri yükleme kendi ayarıyla açılır).
3. **Geri yükleme (10–20 dk):** `bash /usr/local/lib/hotelos-backup/restore.sh --files --yes`.
4. **Uygulama (10 dk):** `bash scripts/deploy-prod.sh` (bağımlılıklar, derleme, servis), nginx sitesi ve sertifika
   (`certbot --nginx -d hotel.flexai.tr`), DNS / Cloudflare kaydını yeni IP'ye çevirin.
5. **Doğrulama:** sağlık ucu, giriş, bugünün gelenleri / konaklayanları, son ödeme. Kanal yöneticisinde tam senkron.

Süreler son tatbikatın `recoverySeconds` değeriyle güncel tutulur.

## Sunucu dışına kopya (önerilen)

Yedek klasörü başka bir makineye düzenli kopyalanabilir (yedekler zaten şifreli):

```bash
# Başka bir makinede, günlük:
rsync -a --delete root@SUNUCU:/var/backups/hotelos/ /yedek/hotelos/
```

Nesne depolama (S3 uyumlu) seçilirse aynı klasör `rclone sync` ile gönderilir; betiklerde değişiklik gerekmez.

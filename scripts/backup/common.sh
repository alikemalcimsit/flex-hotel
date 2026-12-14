#!/usr/bin/env bash
# Yedek betiklerinin ortak ayarı ve yardımcıları (modül 70). Kurulumda /usr/local/lib/hotelos-backup/ altına kopyalanır.
#
# Düzen (BACKUP_ROOT, varsayılan /var/backups/hotelos):
#   wal/        PostgreSQL WAL arşivi (archive_command yazar) — <segment>.gz.enc
#   base/<ZAMAN>/  gecelik tam yedek: base.tar.gz.enc (küme), hotelos.dump.enc (mantıksal döküm), dosyalar.tar.gz.enc, meta.json
#   status/     son yedek / tatbikat / WAL durumunun JSON'u (uygulama "Sistem sağlığı" ekranında okur; sır içermez)
# Şifre: AES-256-CBC + PBKDF2 (openssl), anahtar KEY_FILE (root:postgres 0640). Anahtar kaybolursa yedek açılamaz —
# kurulumda bir kopyasını sunucu dışında saklayın (FELAKET-KURTARMA.md).

BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/hotelos}"
KEY_FILE="${KEY_FILE:-/etc/hotelos-backup/backup.key}"
RETENTION_DAYS="${RETENTION_DAYS:-35}"
APP_ENV="${APP_ENV:-/home/public_html/api/.env}"
STORAGE_DIR="${STORAGE_DIR:-/home/public_html/storage}"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"
WAL_DIR="$BACKUP_ROOT/wal"
BASE_DIR="$BACKUP_ROOT/base"
STATUS_DIR="$BACKUP_ROOT/status"

log() { echo "$(date '+%F %T') $*"; }

encrypt() { openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -pass "file:$KEY_FILE"; }
decrypt() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$KEY_FILE"; }

# Durum dosyası atomik yazılır (okuyan yarım dosya görmez). $1 ad, $2 JSON.
write_status() {
  local tmp
  tmp=$(mktemp "$STATUS_DIR/.$1.XXXXXX")
  printf '%s\n' "$2" > "$tmp"
  chmod 0644 "$tmp"
  mv "$tmp" "$STATUS_DIR/$1.json"
}

# Uygulamanın veritabanı adresi (sorgu parametresiz). .env alt kabukta okunur: içindeki PORT vb. betiğin değişkenlerini
# ezmesin (tatbikat kümesinin portu uygulamanınkiyle karışmıştı).
app_database_url() { (set -a; . "$APP_ENV"; printf '%s' "${DATABASE_URL%%\?*}"); }

# JSON metni (tırnak ve ters bölü kaçırılır; satır sonu boşluğa).
json_str() { printf '"%s"' "$(printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n\r' '  ')"; }

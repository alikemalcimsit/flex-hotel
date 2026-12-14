#!/usr/bin/env bash
# Gecelik tam yedek (root, systemd zamanlayıcısı hotelos-backup.timer). Üç parça, hepsi şifreli:
#   base.tar.gz.enc    PostgreSQL kümesinin fiziksel yedeği (pg_basebackup; WAL arşiviyle birlikte zamana göre geri dönüş)
#   hotelos.dump.enc   uygulama veritabanının mantıksal dökümü (pg_dump -Fc; tek veritabanı / tek tablo geri yüklemek için)
#   dosyalar.tar.gz.enc yüklenen dosyalar (FILE_STORAGE_DIR: PDF, fotoğraf, belge)
# Sonra RETENTION_DAYS'ten eski tam yedekler ve en eski tam yedekten öncesine ait WAL parçaları silinir.
# Sonuç status/backup.json'a yazılır; başarısızlıkta da (uygulama alarm verir).
# -E: ERR tuzağı fonksiyonların içinde de çalışsın (hata durum dosyasına düşsün).
set -Eeuo pipefail
umask 077
. "$(dirname "$0")/common.sh"

STARTED=$(date -u +%FT%TZ)
STAMP=$(date +%Y%m%d-%H%M%S)
TARGET="$BASE_DIR/$STAMP"
fail() {
  log "HATA: $1"
  write_status backup "{\"ok\":false,\"startedAt\":\"$STARTED\",\"finishedAt\":\"$(date -u +%FT%TZ)\",\"error\":$(json_str "$1")}"
  rm -rf "$TARGET"
  exit 1
}
trap 'fail "beklenmeyen hata (satır $LINENO)"' ERR

mkdir -p "$TARGET"
set -a; . "$APP_ENV"; set +a
DB_URL=$(printf '%s' "$DATABASE_URL" | cut -d'?' -f1)

log "küme yedeği başlıyor"
# -X none: WAL arşivden gelir (archive_mode açık olmalı); -c fast: yedek hemen başlar.
sudo -u postgres "$PG_BIN/pg_basebackup" -v -D - -Ft -X none -c fast --label "hotelos-$STAMP" 2> "$TARGET/basebackup.log" | gzip | encrypt > "$TARGET/base.tar.gz.enc"
START_LSN=$(grep -oE 'start point: [0-9A-F]+/[0-9A-F]+' "$TARGET/basebackup.log" | awk '{print $3}' || true)
[ -z "$START_LSN" ] && START_LSN=$(sudo -u postgres psql -Atc "select pg_current_wal_lsn()")
START_WAL=$(sudo -u postgres psql -Atc "select pg_walfile_name('$START_LSN')")
BASE_BYTES=$(stat -c %s "$TARGET/base.tar.gz.enc")
[ "$BASE_BYTES" -gt 100000 ] || fail "küme yedeği çok küçük ($BASE_BYTES bayt)"
log "küme yedeği tamam ($BASE_BYTES bayt, başlangıç WAL $START_WAL)"

pg_dump -Fc "$DB_URL" | encrypt > "$TARGET/hotelos.dump.enc"
DUMP_BYTES=$(stat -c %s "$TARGET/hotelos.dump.enc")
[ "$DUMP_BYTES" -gt 10000 ] || fail "veritabanı dökümü çok küçük ($DUMP_BYTES bayt)"
log "veritabanı dökümü tamam ($DUMP_BYTES bayt)"

FILES_BYTES=0
if [ -d "$STORAGE_DIR" ]; then
  tar czf - -C "$(dirname "$STORAGE_DIR")" "$(basename "$STORAGE_DIR")" | encrypt > "$TARGET/dosyalar.tar.gz.enc"
  FILES_BYTES=$(stat -c %s "$TARGET/dosyalar.tar.gz.enc")
  log "dosya yedeği tamam ($FILES_BYTES bayt)"
fi

FINISHED=$(date -u +%FT%TZ)
printf '{"stamp":"%s","startedAt":"%s","finishedAt":"%s","startWal":"%s","baseBytes":%s,"dumpBytes":%s,"filesBytes":%s}\n' \
  "$STAMP" "$STARTED" "$FINISHED" "$START_WAL" "$BASE_BYTES" "$DUMP_BYTES" "$FILES_BYTES" > "$TARGET/meta.json"

# Saklama: RETENTION_DAYS'ten eski tam yedekler; WAL'da en eski kalan tam yedeğin başlangıcından öncesi.
find "$BASE_DIR" -mindepth 1 -maxdepth 1 -type d -mtime +"$RETENTION_DAYS" -exec rm -rf {} +
OLDEST=$(find "$BASE_DIR" -mindepth 1 -maxdepth 1 -type d -name '2*' | sort | head -1)
OLDEST_WAL=$(grep -oE '"startWal":"[0-9A-F]{24}"' "$OLDEST/meta.json" 2>/dev/null | cut -d'"' -f4 || true)
if [ -n "$OLDEST_WAL" ]; then
  "$PG_BIN/pg_archivecleanup" -x .gz.enc "$WAL_DIR" "$OLDEST_WAL"
fi
KEPT=$(find "$BASE_DIR" -mindepth 1 -maxdepth 1 -type d -name '2*' | wc -l)
WAL_COUNT=$(find "$WAL_DIR" -maxdepth 1 -name '*.gz.enc' | wc -l)
TOTAL_BYTES=$(du -sb "$BACKUP_ROOT" | cut -f1)

trap - ERR
write_status backup "{\"ok\":true,\"startedAt\":\"$STARTED\",\"finishedAt\":\"$FINISHED\",\"stamp\":\"$STAMP\",\"baseBytes\":$BASE_BYTES,\"dumpBytes\":$DUMP_BYTES,\"filesBytes\":$FILES_BYTES,\"keptBackups\":$KEPT,\"walSegments\":$WAL_COUNT,\"totalBytes\":$TOTAL_BYTES,\"retentionDays\":$RETENTION_DAYS}"
log "bitti: $KEPT tam yedek, $WAL_COUNT WAL parçası, toplam $TOTAL_BYTES bayt"

#!/usr/bin/env bash
# Aylık geri yükleme tatbikatı (root, hotelos-restore-drill.timer): en yeni tam yedek geçici bir PostgreSQL'de (ayrı
# port, yalnız yerel soket) WAL arşivinin sonuna kadar açılır; tutarlılık sorguları koşar; geçen süre (RTO) ve geri
# gelen verinin canlıdan ne kadar geride olduğu (RPO) ölçülür; geçici küme silinir. Sonuç status/drill.json.
# -E: ERR tuzağı fonksiyonların içinde de çalışsın (hata durum dosyasına düşsün).
set -Eeuo pipefail
umask 077
. "$(dirname "$0")/common.sh"
. "$(dirname "$0")/restore-lib.sh"

PORT="${DRILL_PORT:-5499}"
WORK=$(mktemp -d /var/tmp/hotelos-drill.XXXXXX)
chown postgres:postgres "$WORK"
DATADIR="$WORK/data"
STARTED=$(date -u +%FT%TZ)
START_S=$(date +%s)
BACKUP=""

stop_cluster() { sudo -u postgres "$PG_BIN/pg_ctl" -D "$DATADIR" -m immediate stop > /dev/null 2>&1 || true; }
fail() {
  log "HATA: $1"
  stop_cluster
  write_status drill "{\"ok\":false,\"startedAt\":\"$STARTED\",\"finishedAt\":\"$(date -u +%FT%TZ)\",\"backup\":$(json_str "$(basename "$BACKUP")"),\"error\":$(json_str "$1")}"
  rm -rf "$WORK"
  exit 1
}
trap 'fail "beklenmeyen hata (satır $LINENO) $(tail -2 "$WORK/query.err" 2>/dev/null)"' ERR

BACKUP=$(latest_backup)
[ -n "$BACKUP" ] || fail "tam yedek yok"
log "tatbikat: $(basename "$BACKUP")"
prepare_datadir "$BACKUP" "$DATADIR"
# max_connections vb. kurtarmada kaynak kümedekinden düşük olamaz: yalnız bellek küçültülür.
sudo -u postgres "$PG_BIN/pg_ctl" -D "$DATADIR" -l "$WORK/postgres.log" -w -t 1800 \
  -o "-p $PORT -c listen_addresses='' -c unix_socket_directories='$WORK' -c archive_mode=off -c shared_buffers=128MB" start > /dev/null \
  || fail "geçici küme açılamadı: $(tail -5 "$WORK/postgres.log")"

# Sorgu hataları dosyaya: beklenmeyen hata durum dosyasına sebebiyle yazılır (parola içermez).
q() { sudo -u postgres psql -h "$WORK" -p "$PORT" -d "${2:-hotelos}" -Atc "$1" 2>> "$WORK/query.err"; }
live() { psql "$LIVE_URL" -Atc "$1" 2>> "$WORK/query.err"; }
for _ in $(seq 1 600); do
  [ "$(q 'select pg_is_in_recovery()' postgres)" = "f" ] && break
  sleep 1
done
[ "$(q 'select pg_is_in_recovery()' postgres)" = "f" ] || fail "kurtarma 10 dakikada bitmedi"
RTO=$(( $(date +%s) - START_S ))

# Tutarlılık: ana tablolar okunur ve sayılar canlıyla karşılaştırılır (geri gelen ≤ canlı); veri yaşı son olay kaydından.
set -a; . "$APP_ENV"; set +a
LIVE_URL=$(printf '%s' "$DATABASE_URL" | cut -d'?' -f1)
CHECKS=""
for table in Hotel Reservation Folio JournalEntry Guest EventLog; do
  restored=$(q "select count(*) from \"$table\"")
  live=$(live "select count(*) from \"$table\"")
  [ "$restored" -le "$live" ] || fail "$table: geri gelen ($restored) canlıdan ($live) fazla"
  CHECKS="$CHECKS{\"table\":\"$table\",\"restored\":$restored,\"live\":$live},"
done
q "select count(*) from information_schema.tables where table_schema = 'public'" > /dev/null
RESTORED_UNTIL=$(q "select coalesce(to_char(max(\"createdAt\") at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), '') from \"EventLog\"")
LIVE_UNTIL=$(live "select coalesce(to_char(max(\"createdAt\") at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), '') from \"EventLog\"")
LAG=0
if [ -n "$RESTORED_UNTIL" ] && [ -n "$LIVE_UNTIL" ]; then
  LAG=$(( $(date -d "$LIVE_UNTIL" +%s) - $(date -d "$RESTORED_UNTIL" +%s) ))
fi

stop_cluster
rm -rf "$WORK"
trap - ERR
write_status drill "{\"ok\":true,\"startedAt\":\"$STARTED\",\"finishedAt\":\"$(date -u +%FT%TZ)\",\"backup\":\"$(basename "$BACKUP")\",\"recoverySeconds\":$RTO,\"restoredUntil\":\"$RESTORED_UNTIL\",\"liveUntil\":\"$LIVE_UNTIL\",\"lagSeconds\":$LAG,\"checks\":[${CHECKS%,}]}"
log "tatbikat başarılı: kurtarma ${RTO} sn, canlıdan ${LAG} sn geride"

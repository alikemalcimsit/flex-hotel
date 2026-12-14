#!/usr/bin/env bash
# Felaket kurtarma: PostgreSQL kümesini tam yedek + WAL arşivinden geri yükler (root). Adım adım kitap:
# docs/FELAKET-KURTARMA.md. VERİ KLASÖRÜNÜN YERİNE YAZAR — mevcut klasör silinmez, yanına taşınır.
#
#   restore.sh [--backup 20261214-031500] [--target-time "2026-12-14 10:30:00+03"] [--files] [--yes]
#
#   --backup        hangi tam yedek (varsayılan: en yeni). Hedef zaman verilirse ondan ÖNCEKİ bir yedek seçilmeli.
#   --target-time   bu ana kadar (yanlış silme / bozulma öncesi). Verilmezse arşivin sonuna kadar (en son veri).
#   --files         yüklenen dosyaları da (FILE_STORAGE_DIR) aynı yedekten geri yükler.
# -E: ERR tuzağı fonksiyonların içinde de çalışsın (hata durum dosyasına düşsün).
set -Eeuo pipefail
. "$(dirname "$0")/common.sh"
. "$(dirname "$0")/restore-lib.sh"

BACKUP_STAMP=""
TARGET_TIME=""
WITH_FILES=0
YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --backup) BACKUP_STAMP="$2"; shift 2 ;;
    --target-time) TARGET_TIME="$2"; shift 2 ;;
    --files) WITH_FILES=1; shift ;;
    --yes) YES=1; shift ;;
    *) echo "bilinmeyen seçenek: $1" >&2; exit 2 ;;
  esac
done

BACKUP=$([ -n "$BACKUP_STAMP" ] && echo "$BASE_DIR/$BACKUP_STAMP" || latest_backup)
[ -d "$BACKUP" ] || { echo "tam yedek bulunamadı: $BACKUP" >&2; exit 1; }
DATADIR=$(sudo -u postgres psql -Atc 'show data_directory' 2>/dev/null || echo "/var/lib/postgresql/16/main")
CLUSTER_VERSION=$(basename "$(dirname "$DATADIR")")

echo "Tam yedek : $(basename "$BACKUP") ($(cat "$BACKUP/meta.json" 2>/dev/null))"
echo "Hedef     : ${TARGET_TIME:-arşivin sonu (en son veri)}"
echo "Veri klasörü: $DATADIR (eskisi $DATADIR.eski-ZAMAN adıyla kenara alınır)"
if [ "$YES" -ne 1 ]; then
  read -r -p "Uygulama ve PostgreSQL durdurulacak. Devam? (evet yazın) " answer
  [ "$answer" = "evet" ] || { echo "vazgeçildi"; exit 1; }
fi

log "uygulama ve PostgreSQL durduruluyor"
systemctl stop hotelos 2>/dev/null || true
systemctl stop postgresql
if [ -d "$DATADIR" ]; then mv "$DATADIR" "$DATADIR.eski-$(date +%Y%m%d-%H%M%S)"; fi
prepare_datadir "$BACKUP" "$DATADIR" "$TARGET_TIME"
# Ubuntu kümesi ayarlarını /etc/postgresql'den okur; açılan klasördeki en küçük dosyalar kaldırılır.
rm -f "$DATADIR/postgresql.conf" "$DATADIR/pg_hba.conf" "$DATADIR/pg_ident.conf"

log "PostgreSQL açılıyor; WAL arşivinden kurtarma"
systemctl start postgresql
for _ in $(seq 1 1800); do
  [ "$(sudo -u postgres psql -Atc 'select pg_is_in_recovery()' 2>/dev/null)" = "f" ] && break
  sleep 1
done
[ "$(sudo -u postgres psql -Atc 'select pg_is_in_recovery()')" = "f" ] || { echo "kurtarma bitmedi; günlük: journalctl -u postgresql@$CLUSTER_VERSION-main" >&2; exit 1; }

if [ "$WITH_FILES" -eq 1 ] && [ -f "$BACKUP/dosyalar.tar.gz.enc" ]; then
  log "dosyalar geri yükleniyor"
  [ -d "$STORAGE_DIR" ] && mv "$STORAGE_DIR" "$STORAGE_DIR.eski-$(date +%Y%m%d-%H%M%S)"
  decrypt < "$BACKUP/dosyalar.tar.gz.enc" | tar xzf - -C "$(dirname "$STORAGE_DIR")"
  chown -R www:www "$STORAGE_DIR"
fi

systemctl start hotelos 2>/dev/null || true
log "bitti. Kontrol: curl -s http://127.0.0.1:3636/health ; eski veri klasörü doğrulamadan sonra elle silinir"

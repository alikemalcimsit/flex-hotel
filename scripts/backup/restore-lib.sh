#!/usr/bin/env bash
# Geri yüklemenin ortak adımı (tatbikat ve felaket kurtarma): tam yedeği bir veri klasörüne açar ve WAL arşivinden
# kurtarmaya hazırlar. common.sh'den sonra yüklenir.

# En yeni tam yedeğin klasörü (yoksa boş).
latest_backup() { find "$BASE_DIR" -mindepth 1 -maxdepth 1 -type d -name '2*' | sort | tail -1; }

# prepare_datadir <tam yedek klasörü> <veri klasörü> [hedef zaman "2026-12-14 10:30:00+03"]
# Veri klasörü postgres kullanıcısınındır; içindeki kurtarma ayarı arşivden WAL okur, hedef verilmezse arşivin sonuna
# kadar ilerler ve açılır (promote).
prepare_datadir() {
  local backup="$1" datadir="$2" target="${3:-}"
  mkdir -p "$datadir"
  chown postgres:postgres "$datadir"
  chmod 700 "$datadir"
  decrypt < "$backup/base.tar.gz.enc" | gunzip -c | sudo -u postgres tar -x -C "$datadir"
  # Ubuntu kümesinde ayar dosyaları /etc/postgresql altında; açılan klasöre en küçük ayar yazılır.
  sudo -u postgres touch "$datadir/postgresql.conf"
  printf 'local all all trust\n' | sudo -u postgres tee "$datadir/pg_hba.conf" > /dev/null
  sudo -u postgres touch "$datadir/pg_ident.conf"
  {
    echo "restore_command = '$(dirname "$0")/wal-restore.sh %f %p'"
    echo "recovery_target_action = 'promote'"
    if [ -n "$target" ]; then echo "recovery_target_time = '$target'"; fi
  } | sudo -u postgres tee -a "$datadir/postgresql.auto.conf" > /dev/null
  sudo -u postgres touch "$datadir/recovery.signal"
}

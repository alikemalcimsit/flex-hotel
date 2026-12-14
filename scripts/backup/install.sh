#!/usr/bin/env bash
# Yedek düzeninin kurulumu / güncellemesi (root, sunucuda; tekrar çalıştırılabilir):
#   bash /home/public_html/api/scripts/backup/install.sh [--restart-postgres]
#
# - Betikler /usr/local/lib/hotelos-backup/ altına kopyalanır (PostgreSQL'in arşiv komutu depo klasörüne bağlı kalmasın).
# - Şifre anahtarı yoksa üretilir (/etc/hotelos-backup/backup.key). KOPYASINI SUNUCU DIŞINDA SAKLAYIN.
# - systemd zamanlayıcıları (İstanbul saati): gecelik tam yedek 03:15, ayın 1'inde 04:30 geri yükleme tatbikatı.
# - Eski cron yedeği (/root/hotelos-yedek.sh) kapatılır; eski yedek dosyaları yerinde kalır.
# - PostgreSQL: archive_mode = on, archive_command, archive_timeout = 15 dk (en fazla 15 dakikalık veri kaybı).
#   archive_mode yeniden başlatma ister: --restart-postgres verilirse PostgreSQL yeniden başlatılır (birkaç saniye kesinti).
set -euo pipefail
SRC=$(cd "$(dirname "$0")" && pwd)
LIB=/usr/local/lib/hotelos-backup
. "$SRC/common.sh"

install -d -m 0755 "$LIB"
install -m 0755 "$SRC"/common.sh "$SRC"/wal-archive.sh "$SRC"/wal-restore.sh "$SRC"/base-backup.sh "$SRC"/restore-lib.sh "$SRC"/restore-drill.sh "$SRC"/restore.sh "$LIB"/

install -d -m 0750 -o root -g postgres "$(dirname "$KEY_FILE")"
if [ ! -s "$KEY_FILE" ]; then
  (umask 077 && openssl rand -base64 48 > "$KEY_FILE")
  echo "Yeni yedek anahtarı üretildi: $KEY_FILE — kopyasını sunucu dışında saklayın."
fi
chown root:postgres "$KEY_FILE"
chmod 0640 "$KEY_FILE"

install -d -m 0755 "$BACKUP_ROOT"
install -d -m 0700 -o root -g root "$BASE_DIR"
install -d -m 0750 -o postgres -g postgres "$WAL_DIR"
install -d -m 0755 -o root -g root "$STATUS_DIR"

cat > /etc/systemd/system/hotelos-backup.service <<UNIT
[Unit]
Description=HotelOS gecelik tam yedek (modül 70)
After=postgresql.service

[Service]
Type=oneshot
ExecStart=$LIB/base-backup.sh
Nice=10
IOSchedulingClass=idle
UNIT
cat > /etc/systemd/system/hotelos-backup.timer <<UNIT
[Unit]
Description=HotelOS gecelik tam yedek

[Timer]
OnCalendar=*-*-* 03:15:00 Europe/Istanbul
Persistent=true
RandomizedDelaySec=300

[Install]
WantedBy=timers.target
UNIT
cat > /etc/systemd/system/hotelos-restore-drill.service <<UNIT
[Unit]
Description=HotelOS geri yükleme tatbikatı (modül 70)
After=postgresql.service

[Service]
Type=oneshot
ExecStart=$LIB/restore-drill.sh
Nice=10
UNIT
cat > /etc/systemd/system/hotelos-restore-drill.timer <<UNIT
[Unit]
Description=HotelOS aylık geri yükleme tatbikatı

[Timer]
OnCalendar=*-*-01 04:30:00 Europe/Istanbul
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now hotelos-backup.timer hotelos-restore-drill.timer

# Eski cron yedeği (yerini gecelik tam yedek aldı).
if crontab -l 2>/dev/null | grep -q 'hotelos-yedek.sh'; then
  crontab -l | grep -v 'hotelos-yedek.sh' | crontab -
  echo "Eski cron yedeği kapatıldı (/root/hotelos-yedek.sh)."
fi

sudo -u postgres psql -q -c "ALTER SYSTEM SET archive_mode = 'on'" \
  -c "ALTER SYSTEM SET archive_command = '$LIB/wal-archive.sh %p %f'" \
  -c "ALTER SYSTEM SET archive_timeout = '900s'"
sudo -u postgres psql -q -c "select pg_reload_conf()" > /dev/null
if [ "$(sudo -u postgres psql -Atc 'show archive_mode')" != "on" ]; then
  if [ "${1:-}" = "--restart-postgres" ]; then
    echo "PostgreSQL yeniden başlatılıyor (archive_mode)…"
    systemctl restart postgresql
    sleep 3
  else
    echo "UYARI: archive_mode yeniden başlatmadan sonra açılır: bash $0 --restart-postgres"
  fi
fi
echo "archive_mode=$(sudo -u postgres psql -Atc 'show archive_mode') archive_timeout=$(sudo -u postgres psql -Atc 'show archive_timeout')"
systemctl list-timers --no-pager 'hotelos-*'

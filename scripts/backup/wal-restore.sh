#!/usr/bin/env bash
# PostgreSQL restore_command (geri yükleme ve tatbikat): arşivdeki parçayı çözüp istenen yere yazar.
#   restore_command = '/usr/local/lib/hotelos-backup/wal-restore.sh %f %p'
# Parça yoksa sıfır dışı çıkar: PostgreSQL arşivin sonuna geldiğini anlar (kurtarma biter).
set -euo pipefail
. "$(dirname "$0")/common.sh"
NAME="$1"
TARGET="$2"
SOURCE="$WAL_DIR/$NAME.gz.enc"
[ -f "$SOURCE" ] || exit 1
decrypt < "$SOURCE" | gunzip -c > "$TARGET.tmp"
mv "$TARGET.tmp" "$TARGET"

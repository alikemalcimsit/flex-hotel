#!/usr/bin/env bash
# PostgreSQL archive_command (postgres kullanıcısıyla): WAL parçasını sıkıştırıp şifreleyerek arşive yazar.
#   archive_command = '/usr/local/lib/hotelos-backup/wal-archive.sh %p %f'
# Sıfır dışı çıkış PostgreSQL'e "arşivlenmedi, tekrar dene" der; parça silinmez. Aynı adla dosya zaten varsa üzerine
# yazılmaz (iki kez arşivleme zararsız: 0 döner) — arşivdeki parçanın bozulmaması için.
set -euo pipefail
. "$(dirname "$0")/common.sh"
SOURCE="$1"
NAME="$2"
TARGET="$WAL_DIR/$NAME.gz.enc"
[ -f "$TARGET" ] && exit 0
TMP="$WAL_DIR/.$NAME.tmp"
gzip -c "$SOURCE" | encrypt > "$TMP"
sync "$TMP" 2>/dev/null || true
mv "$TMP" "$TARGET"

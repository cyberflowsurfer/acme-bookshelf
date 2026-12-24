#!/bin/bash
# Fetch today's backup from the bookshelf server. scripts/setup-mac-backups.sh installs this on a Mac,
# where launchd runs it as root every hour:  mac-backup-job.sh URL USER FOLDER
# Only root is sure to be let onto the local network. Files are written as the user.
set -euo pipefail

URL="$1"
OWNER="$2"
DIR="$3"
HERE="$(cd "$(dirname "$0")" && pwd)"

# Setup leaves this file to ask for a real run, even if there is a backup from today
if [[ -e "$DIR/bookshelf-$(date +%F).db" && ! -e "$HERE/check" ]]; then exit 0; fi

download="$(mktemp)"
trap 'rm -f "$download"' EXIT
if curl -fsS --connect-timeout 10 --max-time 300 -o "$download" "$URL/api/backup" \
    && sudo -u "$OWNER" /bin/bash "$HERE/backup.sh" - "$DIR" < "$download"; then
    rm -f "$HERE/check"
    exit 0
fi

echo "$(date '+%F %T') Backup from $URL failed" >&2
# The server is often just asleep, so only speak up after three days, and once a day
if [[ -z "$(find "$DIR" -name 'bookshelf-*.db' -mtime -3 2>/dev/null)" && -z "$(find "$HERE/warned" -mtime -1 2>/dev/null)" ]]; then
    touch "$HERE/warned"
    launchctl asuser "$(id -u "$OWNER")" sudo -u "$OWNER" osascript -e \
        'display notification "No backup for three days. Check that the server is running." with title "Bookshelf"' || true
fi
exit 1

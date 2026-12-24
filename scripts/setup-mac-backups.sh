#!/bin/bash
# Set up a Mac to fetch a backup from the bookshelf server every day. Run as your normal user:
#   ./scripts/setup-mac-backups.sh [http://bookshelf.local]
#   ./scripts/setup-mac-backups.sh --remove
set -euo pipefail

SUPPORT="/Library/Application Support/Acme Bookshelf"
LABEL=local.acme-bookshelf.backup
PLIST="/Library/LaunchDaemons/$LABEL.plist"
LOG=/Library/Logs/acme-bookshelf-backup.log
DIR="$HOME/bookshelf-backups"

fail() { echo "$*" >&2; exit 1; }

[[ "$(uname)" == Darwin ]] || fail "This is for a Mac. The server makes its own backups."
[[ $EUID -ne 0 ]] || fail "Run this as your normal user, without sudo. It asks for your password when needed."

if [[ "${1:-}" == --remove ]]; then
    sudo launchctl bootout "system/$LABEL" 2>/dev/null || true
    sudo rm -rf "$PLIST" "$SUPPORT" "$LOG"
    echo "Daily backups are off. Your existing backups are still in $DIR"
    exit
fi

URL="${1:-http://bookshelf.local}"
URL="${URL%/}"
[[ "$URL" =~ ^http://[A-Za-z0-9.-]+(:[0-9]+)?$ ]] || fail "Give the address like this: http://bookshelf.local or http://192.168.1.50"
OWNER="$(id -un)"
case "$OWNER$DIR" in *[\<\>\&]*) fail "Your user name or home folder has a character this cannot handle." ;; esac

curl -fsS --connect-timeout 10 -o /dev/null "$URL/api/data" \
    || fail "Could not reach the app at $URL. If the name does not work, give the server's IP address: $0 http://192.168.1.50"
curl -fsS --connect-timeout 10 -o /dev/null "$URL/api/backup" \
    || fail "The server needs a newer version first. On the server, run: ./scripts/upgrade.sh"

echo "Setting up a daily backup from $URL to $DIR. You may be asked for this Mac's password."
cd "$(dirname "$0")"
sudo launchctl bootout "system/$LABEL" 2>/dev/null || true
# Owned by root, because root runs them
sudo install -d -o root -g wheel -m 755 "$SUPPORT"
sudo install -o root -g wheel -m 755 backup.sh mac-backup-job.sh "$SUPPORT/"
sudo touch "$SUPPORT/check"
sudo rm -f "$LOG"
sudo tee "$PLIST" >/dev/null <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key><string>$LABEL</string>
    <key>ProgramArguments</key>
    <array>
        <string>/bin/bash</string>
        <string>$SUPPORT/mac-backup-job.sh</string>
        <string>$URL</string>
        <string>$OWNER</string>
        <string>$DIR</string>
    </array>
    <key>RunAtLoad</key><true/>
    <!-- Every hour. It does nothing once there is a backup from today. -->
    <key>StartCalendarInterval</key>
    <dict><key>Minute</key><integer>17</integer></dict>
    <key>StandardOutPath</key><string>$LOG</string>
    <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLIST
sudo chown root:wheel "$PLIST"
sudo chmod 644 "$PLIST"
# bootout can take a moment to finish
for _ in 1 2 3 4 5; do
    if sudo launchctl bootstrap system "$PLIST" 2>/dev/null; then break; fi
    sleep 1
done
sudo launchctl print "system/$LABEL" >/dev/null 2>&1 || fail "macOS did not accept the backup job. Restart the Mac and run this again."

# The job has started. Wait for it to make a real backup, because it can fail where Terminal does not.
for _ in {1..40}; do
    if [[ ! -e "$SUPPORT/check" ]]; then
        echo "It works. $(tail -n 1 "$LOG")"
        exit
    fi
    sleep 1
done
echo "The first backup did not work:" >&2
cat "$LOG" >&2 || true
fail "It will try again every hour. To turn it off: $0 --remove"

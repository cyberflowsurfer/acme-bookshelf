#!/usr/bin/env bash
# Install or update Acme Bookshelf as an always-on service on Ubuntu/Debian.
# Run from a checkout, as your normal user:  sudo ./deploy/install.sh
set -euo pipefail

APP_USER="${SUDO_USER:-}"
if [[ $EUID -ne 0 || -z "$APP_USER" || "$APP_USER" == root ]]; then
    echo "Run this with sudo from your normal user account: sudo ./deploy/install.sh" >&2
    exit 1
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR=/var/lib/acme-bookshelf
BACKUP_DIR=/var/backups/acme-bookshelf
SERVICE=acme-bookshelf

node_ok() {
    # The database uses node:sqlite, which needs Node 22.13+
    command -v node >/dev/null && command -v npm >/dev/null && node -e '
        const [a, b] = process.versions.node.split(".").map(Number);
        process.exit((a === 22 && b >= 13) || a > 23 ? 0 : 1)'
}

echo "==> Installing system packages"
apt-get update -q
# avahi-daemon makes the VM reachable as <hostname>.local
apt-get install -yq curl ca-certificates avahi-daemon sqlite3
if ! node_ok; then
    curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource_setup.sh
    bash /tmp/nodesource_setup.sh
    apt-get install -yq nodejs
fi

echo "==> Building the app"
sudo -u "$APP_USER" -H bash -c 'cd "$1" && npm ci && npm run build' _ "$APP_DIR"

echo "==> Preparing data in $DATA_DIR"
install -d -o "$APP_USER" -m 750 "$DATA_DIR"
if ! compgen -G "$DATA_DIR/bookshelf.db*" >/dev/null && ! compgen -G "$DATA_DIR/db.json*" >/dev/null; then
    # First install only: start from the library in the checkout. The server moves it into a database.
    install -o "$APP_USER" -m 640 "$APP_DIR/server/db.json" "$DATA_DIR/db.json"
fi

echo "==> Installing the service"
cat > "/etc/systemd/system/$SERVICE.service" <<UNIT
[Unit]
Description=Acme Bookshelf
After=network.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=PORT=80
Environment=DB_FILE=$DATA_DIR/bookshelf.db
ExecStart=$(command -v node) server/index.js
Restart=always
RestartSec=3
AmbientCapabilities=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DATA_DIR

[Install]
WantedBy=multi-user.target
UNIT

install -d -o "$APP_USER" -m 750 "$BACKUP_DIR"
cat > "/etc/systemd/system/$SERVICE-backup.service" <<UNIT
[Unit]
Description=Back up the Acme Bookshelf library

[Service]
Type=oneshot
User=$APP_USER
ExecStart=/bin/bash "$APP_DIR/scripts/backup.sh" $DATA_DIR/bookshelf.db $BACKUP_DIR
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$BACKUP_DIR
UNIT
cat > "/etc/systemd/system/$SERVICE-backup.timer" <<UNIT
[Unit]
Description=Back up the Acme Bookshelf library every day

[Timer]
OnCalendar=*-*-* 03:20
# Catch up after the server has been off
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable "$SERVICE"
systemctl restart "$SERVICE"

for _ in {1..10}; do
    if curl -fs -o /dev/null http://localhost/api/data; then
        echo
        echo "Acme Bookshelf is running. From any computer on your network, open:"
        echo "  http://$(hostname -s).local"
        for ip in $(hostname -I); do [[ $ip == *:* ]] || echo "  http://$ip"; done
        echo
        if systemctl enable --now "$SERVICE-backup.timer" && systemctl start "$SERVICE-backup.service"; then
            echo "The library is backed up every day to $BACKUP_DIR"
        else
            echo "WARNING: the daily backup is not working. Check: journalctl -u $SERVICE-backup -n 20" >&2
        fi
        exit 0
    fi
    sleep 1
done
echo "The service did not start. Check: journalctl -u $SERVICE -n 50" >&2
exit 1

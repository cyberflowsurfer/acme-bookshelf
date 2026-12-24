#!/usr/bin/env bash
# Back up the library, then upgrade the app on the home server to the latest version.
# Run as your normal user:  ./scripts/upgrade.sh        (add --yes to skip the question)
set -euo pipefail

DB="${BOOKSHELF_DB:-/var/lib/acme-bookshelf/bookshelf.db}"
BACKUP_DIR="${BOOKSHELF_BACKUPS:-$HOME/bookshelf-backups}"

fail() { echo "$*" >&2; exit 1; }

# Print the number of library and wishlist books, after checking that the database is sound
count_books() {
    node --no-warnings -e '
        const { DatabaseSync } = require("node:sqlite");
        const db = new DatabaseSync(process.argv[1], { readOnly: true });
        db.exec("PRAGMA busy_timeout = 5000");
        if (db.prepare("PRAGMA quick_check").get().quick_check !== "ok") throw new Error("The database is damaged");
        const count = (section) => db.prepare("SELECT COUNT(*) AS n FROM entries WHERE section = ?").get(section).n;
        console.log(`${count("library")} library and ${count("wishlist")} wishlist books`);
    ' "$1"
}

# Safe while the app is running, unlike copying the file
copy_database() {
    node --no-warnings -e '
        const { DatabaseSync } = require("node:sqlite");
        const db = new DatabaseSync(process.argv[1], { readOnly: true });
        db.exec("PRAGMA busy_timeout = 5000");
        db.prepare("VACUUM INTO ?").run(process.argv[2]);
    ' "$1" "$2"
}

# Everything is inside main so that bash has read it all before git replaces this file
main() {
    local ask=yes
    case "${1:-}" in
        '') ;;
        -y|--yes) ask=no ;;
        *) fail "Usage: ./scripts/upgrade.sh [--yes]" ;;
    esac
    [[ $EUID -ne 0 ]] || fail "Run this as your normal user, without sudo. It asks for your password when needed."

    cd "$(dirname "${BASH_SOURCE[0]}")/.."
    [[ "$(git branch --show-current)" == main ]] || {
        echo "This checkout is not on the main branch. Nothing was upgraded. To move it there, run these, then try again:" >&2
        echo "  git fetch origin main:main" >&2
        fail "  git switch main"
    }
    [[ -z "$(git status --porcelain --untracked-files=no)" ]] || {
        git status --short --untracked-files=no >&2
        fail "The files above were changed on this computer. Nothing was upgraded."
    }
    [[ -f "$DB" ]] || fail "No library found at $DB. Nothing was upgraded."

    echo "==> Looking for a new version"
    git fetch --quiet origin main
    local old new
    old="$(git rev-parse HEAD)"
    new="$(git rev-parse FETCH_HEAD)"
    if git merge-base --is-ancestor "$new" "$old"; then
        echo "You already have the latest version."
        echo "If the last upgrade did not finish, run: sudo ./deploy/install.sh"
        return
    fi
    git merge-base --is-ancestor "$old" "$new" \
        || fail "This checkout has commits that are not on GitHub's main branch. Nothing was upgraded."
    git log --no-merges --format='  %ad  %s' --date=short "$old..$new"

    if [[ $ask == yes ]]; then
        local answer=
        read -r -p "Close any open Bookshelf tabs. Back up and upgrade now? [y/N] " answer || true
        [[ $answer == [yY]* ]] || { echo "Nothing was changed."; return; }
    fi

    echo "==> Backing up the library"
    local backup before after
    before="$(count_books "$DB")" || fail "The library could not be read. Nothing was upgraded."
    mkdir -p "$BACKUP_DIR"
    chmod 700 "$BACKUP_DIR"
    backup="$BACKUP_DIR/bookshelf-$(date +%F-%H%M%S).db"
    copy_database "$DB" "$backup" || fail "The backup failed. Nothing was upgraded."
    [[ "$(count_books "$backup")" == "$before" ]] \
        || fail "The backup does not match the library. If the app was in use, try again. Nothing was upgraded."
    echo "Saved $before to $backup"

    echo "==> Upgrading"
    git merge --quiet --ff-only "$new"
    if ! sudo ./deploy/install.sh; then
        echo >&2
        echo "The upgrade did not finish. Your backup is $backup" >&2
        echo "See what went wrong:  journalctl -u acme-bookshelf -n 50" >&2
        echo "Then try again with:  sudo ./deploy/install.sh" >&2
        fail "The version before this was ${old:0:7}."
    fi

    after="$(count_books "$DB")" || fail "The upgraded library could not be read. Your backup is $backup"
    echo
    if [[ "$after" == "$before" ]]; then
        echo "Upgrade finished. All $after are there."
    else
        echo "Upgrade finished, but the number of books changed: $before, now $after."
        echo "If you did not change it yourself just now, your backup is $backup"
    fi
    echo "The backup is on this computer. Copy it to another one now and then."
}

main "$@"
exit

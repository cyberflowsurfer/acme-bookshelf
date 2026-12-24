#!/usr/bin/env bash
# Save today's copy of the library, check it, and clear out old copies.
#   backup.sh DATABASE FOLDER    copy a database, safely even while the app is using it
#   backup.sh - FOLDER           save the copy given on standard input
# Keeps the newest 30 copies and the first one of every month. Also runs on macOS, with its old bash.
set -euo pipefail
umask 077

SOURCE="$1"
DIR="$2"
KEEP=30

mkdir -p "$DIR"
target="$DIR/bookshelf-$(date +%F).db"
new="$DIR/.new-backup.db"
trap 'rm -f "$new"' EXIT
rm -f "$new"

if [[ "$SOURCE" == - ]]; then
    cat > "$new"
else
    [[ -f "$SOURCE" ]] || { echo "No library found at $SOURCE" >&2; exit 1; }
    sqlite3 -readonly -cmd '.timeout 5000' "$SOURCE" "VACUUM INTO '${new//\'/\'\'}'"
fi

[[ "$(sqlite3 -readonly "$new" 'PRAGMA quick_check')" == ok ]] || { echo "The copy is damaged, so it was not kept" >&2; exit 1; }
books="$(sqlite3 -readonly "$new" "SELECT COUNT(*) FROM entries WHERE section IN ('library', 'wishlist')")"

# Never replace a copy: the library may have been damaged since it was made
if [[ -e "$target" ]]; then
    echo "Already have a backup from today: $target"
else
    mv "$new" "$target"
    echo "Saved $books books to $target"
fi

copies=("$DIR"/bookshelf-????-??-??.db)
month=
for ((i = 0; i < ${#copies[@]}; i++)); do
    name="${copies[i]##*/}"
    if [[ "${name:10:7}" != "$month" ]]; then
        month="${name:10:7}"
    elif ((i < ${#copies[@]} - KEEP)); then
        rm -f "${copies[i]}"
    fi
done

#!/bin/sh
# Runs in the rclone helper. /scratch must be a private encrypted filesystem.
set -eu
umask 077
root=/scratch/opensuite-object-cache
case "${1:-}" in
  size)
    if [ -d "$root" ]; then du -sk "$root" | awk '{printf "%.0f\n", $1 * 1024}'; else echo 0; fi
    ;;
  promote)
    id=${2:-}
    case "$id" in *[!0-9a-f]*|'') exit 1;; esac
    [ "${#id}" = 64 ] || exit 1
    mkdir -p "$root"
    printf '%s\n' "$id" > "$root/.baseline-id.tmp"
    mv -f "$root/.baseline-id.tmp" "$root/baseline-id"
    ;;
  baseline)
    if [ -f "$root/baseline-id" ]; then cp "$root/baseline-id" /stage/baseline-id; fi
    ;;
  *) echo 'backup: unknown cache operation' >&2; exit 1;;
esac

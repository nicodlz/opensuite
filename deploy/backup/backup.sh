#!/bin/sh
set -eu
trap 'printf "{\"component\":\"backup\",\"event\":\"failure\"}\n"' EXIT
. "$(dirname "$0")/common.sh"
running=''
capture_started=''
phase=backup
locked=0
warning_reason=''
cleanup() {
  result=$?
  trap - EXIT HUP INT TERM
  if [ -n "$running" ]; then
    # Services were running before quiescing; restart even after failure.
    if ! compose start $running >&2; then result=1; log restart_failed; fi
  fi
  if ! clean_stage; then result=1; log scratch_cleanup_failed; fi
  if [ "$result" -eq 0 ]; then
    marker_dir=${OBSERVE_BACKUP_DIR:-./deploy/backup-status}
    if ! (umask 022; mkdir -p "$marker_dir" && [ -n "$capture_started" ] &&
      capture_marker=$(mktemp "$marker_dir/.last-ingest-capture.XXXXXXXX") &&
      printf '%s\n' "$capture_started" > "$capture_marker" && chmod 0644 "$capture_marker" && mv -f "$capture_marker" "$marker_dir/last-ingest-capture" &&
      marker=$(mktemp "$marker_dir/.last-success.XXXXXXXX") &&
      printf '%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$marker" && chmod 0644 "$marker" && mv -f "$marker" "$marker_dir/last-success" &&
      if [ -n "$warning_reason" ]; then
        warning=$(mktemp "$marker_dir/.last-failure.XXXXXXXX") && printf '%s\n' "$warning_reason" > "$warning" && chmod 0644 "$warning" && mv -f "$warning" "$marker_dir/last-failure"
      else rm -f "$marker_dir/last-failure"; fi); then
      result=1
      log marker_failed
    fi
  fi
  if [ "$result" -ne 0 ] && [ "$locked" = 1 ]; then
    marker_dir=${OBSERVE_BACKUP_DIR:-./deploy/backup-status}
    (umask 022; mkdir -p "$marker_dir" && marker=$(mktemp "$marker_dir/.last-failure.XXXXXXXX") &&
      printf '%s\n' "$phase" > "$marker" && chmod 0644 "$marker" && mv -f "$marker" "$marker_dir/last-failure") || log marker_failed
  fi
  if [ "$result" -eq 0 ]; then log success; else log failure; fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
# flock protects against overlapping scheduled/manual runs on this host.
exec 9>"$BACKUP_SCRATCH/opensuite-backup.lock"
flock -n 9 || { log overlap; exit 1; }
locked=1
sweep_stale
make_stage
log start
[ -r .env ] || { echo 'backup: .env is required' >&2; exit 1; }
set -a
. ./.env
set +a
: "${POSTGRES_USER:=opensuite}" "${POSTGRES_DB:=opensuite}" "${POSTGRES_DRIVE_DB:=opensuite_drive}"
for ident in "$POSTGRES_USER" "$POSTGRES_DB" "$POSTGRES_DRIVE_DB"; do
  case "$ident" in [a-z_]* ) ;; *) echo 'backup: database and role names must be lowercase identifiers' >&2; exit 1;; esac
  case "$ident" in *[!a-z0-9_]* ) echo 'backup: database and role names must be lowercase identifiers' >&2; exit 1;; esac
done
[ "$POSTGRES_DB" != "$POSTGRES_DRIVE_DB" ] || exit 1
compose exec -T postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >&2
# A stopped Vault container or a provisioned database still needs protection.
case "${BACKUP_VAULT_ENABLED:-0}" in 0|1) ;; *) echo 'backup: BACKUP_VAULT_ENABLED must be 0 or 1' >&2; exit 1;; esac
case "${BACKUP_VAULT_EXCLUDE:-0}" in 0|1) ;; *) echo 'backup: BACKUP_VAULT_EXCLUDE must be 0 or 1' >&2; exit 1;; esac
vault_db=$(compose exec -T postgres psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres -c "SELECT count(*) FROM pg_database WHERE datname='opensuite_vault'")
services=$(compose ps -a --services)
vault_container=$(printf '%s\n' "$services" | awk '$0 == "vault" {print}')
vault_enabled=${BACKUP_VAULT_ENABLED:-0}
[ "$vault_db" = 0 ] || vault_enabled=1
[ -z "$vault_container" ] || vault_enabled=1
case ",${COMPOSE_PROFILES:-}," in *,vault,*|*,\*,*) vault_enabled=1;; esac
if [ "${BACKUP_VAULT_EXCLUDE:-0}" = 1 ]; then
  log vault_explicitly_excluded
  vault_enabled=0
fi
if [ "$vault_enabled" = 1 ]; then phase=vault; fi
if [ "$vault_enabled" = 1 ] && [ "$vault_db" != 1 ]; then
  echo 'backup: Vault is enabled but its database is missing' >&2; exit 1
fi
phase=backup
# The saved registry, not .env, is authoritative for the active blob store.
# Refuse to omit a mail bucket when the two configurations disagree.
blob=$(compose run --rm --no-deps -T backup-management '
  password=$(cat /run/opensuite/stalwart-management/password)
  self=$(hostname -i | cut -d" " -f1)
  curl -fsS -u "management@opensuite.internal:$password" -H "X-Forwarded-For: $self" -H "Content-Type: application/json" \
    http://stalwart-management:8080/jmap/ -d "{\"using\":[\"urn:ietf:params:jmap:core\",\"urn:stalwart:jmap\"],\"methodCalls\":[[\"x:BlobStore/get\",{\"ids\":[\"singleton\"]},\"b\"]]}"
')
case "${MAIL_BLOB_STORE:-local}" in
  local) printf '%s' "$blob" | grep -Fq '"@type":"Default"' || { echo 'backup: active mail blob configuration differs from .env' >&2; exit 1; } ;;
  s3)
    for field in '"@type":"S3"' "\"bucket\":\"${MAIL_S3_BUCKET:?}\"" "\"url\":\"${MAIL_S3_ENDPOINT:?}\"" "\"region\":\"${MAIL_S3_REGION:?}\""; do
      printf '%s' "$blob" | grep -Fq "$field" || { echo 'backup: active mail blob configuration differs from .env' >&2; exit 1; }
    done
    if [ -n "${MAIL_S3_PREFIX:-}" ]; then prefix_field="\"keyPrefix\":\"$MAIL_S3_PREFIX\""; else prefix_field='"keyPrefix":null'; fi
    printf '%s' "$blob" | grep -Fq "$prefix_field" || { echo 'backup: active mail prefix differs from .env' >&2; exit 1; }
    ;;
  *) echo 'backup: unknown mail blob store' >&2; exit 1 ;;
esac
# Scratch holds database dumps and stopped volumes, not the object prefixes.
needed=${BACKUP_SCRATCH_RESERVE_BYTES:-4294967296}
case "$needed" in ''|*[!0-9]*) echo 'backup: invalid scratch reserve' >&2; exit 1;; esac
available=$(df -Pk "$BACKUP_STAGE" | awk 'NR == 2 { printf "%.0f", $4 * 1024 }')
if [ "$needed" -gt "$available" ]; then
  echo "backup: scratch too small: need $needed bytes reserve, $available available" >&2
  log scratch_too_small
  exit 1
fi
log scratch_checked
: "${BACKUP_BUDGET_BYTES:?set BACKUP_BUDGET_BYTES}"
case "$BACKUP_BUDGET_BYTES" in ''|*[!0-9]*) echo 'backup: invalid repository budget' >&2; exit 1;; esac
[ "${#BACKUP_BUDGET_BYTES}" -le 15 ] && [ "$BACKUP_BUDGET_BYTES" -gt 0 ] || { echo 'backup: invalid repository budget' >&2; exit 1; }
retention_policy
prepare_stream_tool
prepare_stream_env
# Remove only locks restic itself considers stale; never force-unlock another writer.
compose run --rm --no-deps -T backup-restic 'exec restic unlock' >&2
run_tag="opensuite-run-$(basename "$BACKUP_STAGE")"
existing_run=$(compose run --rm --no-deps -T backup-restic 'exec restic snapshots --json --tag "$1"' sh "$run_tag")
[ "$existing_run" = '[]' ] || { echo 'backup: snapshot run identifier already exists' >&2; exit 1; }
stats=$(compose run --rm --no-deps -T backup-restic 'exec restic stats --json --mode raw-data')
used=$(printf '%s\n' "$stats" | sed -n 's/.*"total_size":[[:space:]]*\([0-9][0-9]*\).*/\1/p')
[ -n "$used" ] && [ "${#used}" -le 15 ] || { echo 'backup: could not measure repository usage' >&2; exit 1; }
mail_bytes=$(objects size mail)
drive_bytes=$(objects size drive)
case "${BACKUP_INCREMENTAL_CACHE:-0}" in 0|1) ;; *) echo 'backup: invalid incremental cache setting' >&2; exit 1;; esac
if [ "${BACKUP_INCREMENTAL_CACHE:-0}" = 1 ]; then
  # The encrypted cache and scratch share one filesystem, allowing hardlinks.
  # Count existing cache bytes as reusable space, but keep the ordinary reserve.
  cache_bytes=$(compose run --rm --no-deps -T backup-objects 'exec sh /usr/local/bin/backup-cache size')
  case "$cache_bytes" in ''|*[!0-9]*) echo 'backup: cannot measure object cache' >&2; exit 1;; esac
  if [ "$((available + cache_bytes))" -lt "$((mail_bytes + drive_bytes + needed))" ]; then
    echo 'backup: encrypted scratch cannot hold the object cache and reserve' >&2
    log scratch_too_small
    exit 1
  fi
  compose run --rm --no-deps -T backup-objects 'exec sh /usr/local/bin/backup-cache baseline' >&2
  if [ -f "$BACKUP_STAGE/baseline-id" ]; then
    baseline_id=$(read_secret "$BACKUP_STAGE/baseline-id")
    case "$baseline_id" in *[!0-9a-f]*|'') echo 'backup: invalid cache baseline' >&2; exit 1;; esac
    [ "${#baseline_id}" = 64 ] || { echo 'backup: invalid cache baseline' >&2; exit 1; }
    verified_snapshots=$(compose run --rm --no-deps -T backup-restic 'exec restic snapshots --json --tag opensuite-verified --path /stage/data')
    if ! printf '%s\n' "$verified_snapshots" | grep -Fq "$baseline_id"; then
      # A new repository or forgotten baseline needs a complete readback.
      rm -f "$BACKUP_STAGE/baseline-id"
    else
      # Trust only the source identities and hashes sealed inside the verified
      # snapshot, never an unauthenticated index on the local cache disk.
      for kind in mail drive; do
        if [ "$kind" = mail ] && [ "${MAIL_BLOB_STORE:-local}" != s3 ]; then continue; fi
        if ! compose run --rm --no-deps -T backup-restic 'exec restic dump "$1" "$2"' sh "$baseline_id" "/stage/data/config/objects-$kind.index.json" > "$BACKUP_STAGE/previous-$kind.index.json"; then
          rm -f "$BACKUP_STAGE/baseline-id" "$BACKUP_STAGE/previous-mail.index.json" "$BACKUP_STAGE/previous-drive.index.json"
          break
        fi
      done
    fi
  fi
fi
# Full source bytes are a conservative upper estimate of the next increment;
# the actual deduplicated increment is known only after backup.
projected=$((used + mail_bytes + drive_bytes + needed))
if [ "$used" -ge "$BACKUP_BUDGET_BYTES" ]; then
  echo 'backup: repository budget reached' >&2
  log storage_budget_exceeded
  exit 1
fi
if [ "$used" -ge $((BACKUP_BUDGET_BYTES / 5 * 4)) ] || [ "$projected" -ge "$BACKUP_BUDGET_BYTES" ]; then
  warning_reason=capacity
  log storage_near_limit
fi
services=$(compose ps --services --filter status=running)
running=$(printf '%s\n' "$services" | awk '/^(caddy|api|drive|stalwart|ingest|observe|vault)$/ {print}')
# Stop clients and workers before any snapshot; operators must stop external writers.
[ -z "$running" ] || compose stop $running >&2
log quiesced
mkdir -p "$BACKUP_STAGE/data/config" "$BACKUP_STAGE/data/postgres"
printf '2\n' > "$BACKUP_STAGE/data/config/stream-version"
# This time is a conservative boundary for this coordinated capture, not a
# claim that every earlier receipt was imported. Keep it in the snapshot so
# recovery can inspect the actual ledger and mailbox state from that capture.
capture_started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
printf '%s\n' "$capture_started" > "$BACKUP_STAGE/data/config/ingest-capture-start"
cp .env "$BACKUP_STAGE/data/config/env"
cp "$BACKUP_CONFIG" "$BACKUP_STAGE/data/config/backup.conf"
cp deploy/stalwart/config.json "$BACKUP_STAGE/data/config/stalwart.json"
cp deploy/caddy/Caddyfile "$BACKUP_STAGE/data/config/Caddyfile"
# Preserve the full Compose definition, init scripts and image pins for recovery.
cp compose.yaml "$BACKUP_STAGE/data/config/compose.yaml"
git rev-parse HEAD > "$BACKUP_STAGE/data/config/git-revision"
cp -Rp deploy/postgres/initdb "$BACKUP_STAGE/data/config/initdb"
if [ "${MAIL_BLOB_STORE:-local}" = s3 ]; then cp "${MAIL_S3_SECRET_FILE:?}" "$BACKUP_STAGE/data/config/mail-s3-secret"; fi
cp "${DRIVE_S3_SECRET_FILE:?}" "$BACKUP_STAGE/data/config/drive-s3-secret"
for item in "ingest:${INGEST_ENV_FILE:-./deploy/ingest.env}" "observe:${OBSERVE_ENV_FILE:-./deploy/observe.env}" \
  "relay:${MAIL_RELAY_SECRET_FILE:-/dev/null}" "tls-cert:${MAIL_TLS_CERT_FILE:-/dev/null}" "tls-key:${MAIL_TLS_KEY_FILE:-/dev/null}"; do
  name=${item%%:*}; path=${item#*:}
  if [ "$path" != /dev/null ] && [ -f "$path" ]; then cp "$path" "$BACKUP_STAGE/data/config/$name"; fi
done
if [ "${MAIL_RELAY_CONFIGURED:-0}" = 1 ] && [ ! -s "$BACKUP_STAGE/data/config/relay" ]; then
  echo 'backup: configured relay secret is missing' >&2; exit 1
fi
if [ "${MAIL_TLS_ENABLED:-0}" = 1 ] && { [ ! -s "$BACKUP_STAGE/data/config/tls-cert" ] || [ ! -s "$BACKUP_STAGE/data/config/tls-key" ]; }; then
  echo 'backup: configured TLS files are missing' >&2; exit 1
fi
printf '%s\n' "$POSTGRES_USER" "$POSTGRES_DB" "$POSTGRES_DRIVE_DB" > "$BACKUP_STAGE/data/config/databases"
compose exec -T postgres sh -ec 'export PGPASSWORD="$(cat /run/opensuite/postgres/password)"; exec pg_dumpall -h localhost -U "$1" --globals-only' sh "$POSTGRES_USER" > "$BACKUP_STAGE/data/postgres/globals.sql"
for db in "$POSTGRES_DB" "$POSTGRES_DRIVE_DB"; do
  compose exec -T postgres sh -ec 'export PGPASSWORD="$(cat /run/opensuite/postgres/password)"; exec pg_dump -h localhost -U "$1" -Fc -d "$2"' sh "$POSTGRES_USER" "$db" > "$BACKUP_STAGE/data/postgres/$db.dump"
  compose exec -T postgres pg_restore --list < "$BACKUP_STAGE/data/postgres/$db.dump" > /dev/null
done
if [ "$vault_enabled" = 1 ]; then
  phase=vault
  log vault_capture_start
  compose exec -T postgres sh -ec 'export PGPASSWORD="$(cat /run/opensuite/postgres/password)"; exec pg_dump -h localhost -U "$1" -Fc -d opensuite_vault' sh "$POSTGRES_USER" > "$BACKUP_STAGE/data/postgres/opensuite_vault.dump"
  compose exec -T postgres pg_restore --list < "$BACKUP_STAGE/data/postgres/opensuite_vault.dump" > /dev/null
  # Capture the entire stopped volume, not PostgreSQL's live data files.
  compose run --rm --no-deps -T backup-volumes '
    [ -s /secrets/vault-database/password ] && [ -r /secrets/vault-database/password ] &&
    [ -s /vault-data/rsa_key.pem ] && [ -r /vault-data/rsa_key.pem ] &&
    tar --exclude="vault-data/db.sqlite3*" -cpf /stage/data/vault-volume.tar -C / vault-data
  ' >&2 || { echo 'backup: Vault data or database credential is missing or unreadable' >&2; exit 1; }
  while IFS= read -r item; do
    name=${item%%:*}; path=${item#*:}
    if [ "$path" != /dev/null ]; then
      read_secret "$path" > "$BACKUP_STAGE/data/config/$name" && [ -s "$BACKUP_STAGE/data/config/$name" ] || { echo "backup: $name file missing or unreadable" >&2; exit 1; }
    fi
  done <<VAULT_SECRETS
$(vault_secret_files)
VAULT_SECRETS
  [ -z "${VAULT_SMTP_USERNAME:-}" ] || [ -s "$BACKUP_STAGE/data/config/vault-smtp" ] || { echo 'backup: Vault SMTP secret missing' >&2; exit 1; }
  [ "${VAULT_PUSH_ENABLED:-false}" != true ] || [ -s "$BACKUP_STAGE/data/config/vault-push" ] || { echo 'backup: Vault push key missing' >&2; exit 1; }
  printf '1\n' > "$BACKUP_STAGE/data/config/vault-enabled"
  log vault_captured
  phase=backup
fi
compose run --rm --no-deps -T backup-volumes 'tar -cpf /stage/data/volumes.tar -C / secrets stalwart caddy-data caddy-config && tar -tf /stage/data/volumes.tar >/dev/null' >&2
if [ "$vault_enabled" = 1 ]; then
  compose run --rm --no-deps -T backup-volumes 'tar -tf /stage/data/vault-volume.tar >/dev/null' >&2
fi
# Hash the fenced sources, then read them through bounded read-only mounts into
# the same restic snapshot as the local state. Restic deduplicates data chunks.
if [ "${BACKUP_INCREMENTAL_CACHE:-0}" = 1 ]; then
  objects cache mail
  objects cache drive
  compose run --rm --no-deps -T backup-stream capture-cached "$run_tag" >&2
else
  objects manifest mail
  objects manifest drive
  compose run --rm --no-deps -T backup-stream capture "$stream_mail" "$stream_drive" "$run_tag" >&2
fi
snapshot=$(sed -n 's/.*"snapshot_id":"\([a-f0-9][a-f0-9]*\)".*/\1/p' "$BACKUP_STAGE/snapshot-result.json")
[ "${#snapshot}" = 64 ] || { echo 'backup: missing completed snapshot ID' >&2; exit 1; }
# Unmount and restart before the full readback; no retention follows a mismatch.
if [ -n "$running" ]; then compose start $running >&2; running=''; fi
log captured
if [ "${BACKUP_INCREMENTAL_CACHE:-0}" = 1 ]; then
  compose run --rm --no-deps -T backup-stream verify-cached "$snapshot" >&2
else
  compose run --rm --no-deps -T backup-stream verify "$snapshot" >&2
fi
# Promotion requires full readback on the initial run and changed-object
# readback on subsequent incremental runs.
compose run --rm --no-deps -T backup-restic 'exec restic tag --remove opensuite-pending --add opensuite-verified "$1"' sh "$snapshot" >&2
verified_info=$(compose run --rm --no-deps -T backup-restic 'exec restic snapshots --json --tag "$1,opensuite-verified"' sh "$run_tag")
verified_id=$(printf '%s\n' "$verified_info" | sed -n 's/.*"id":"\([a-f0-9][a-f0-9]*\)".*/\1/p')
[ "${#verified_id}" = 64 ] || { echo 'backup: cannot identify verified snapshot' >&2; exit 1; }
printf '{"component":"backup","event":"snapshot_verified","snapshot":"%s","capture":"%s"}\n' "$verified_id" "$capture_started"
if [ "${BACKUP_INCREMENTAL_CACHE:-0}" = 1 ]; then
  compose run --rm --no-deps -T backup-objects 'exec sh /usr/local/bin/backup-cache promote "$1"' sh "$verified_id" >&2
fi
# Byte verification cannot prove application-level recovery. Keep every
# snapshot until an operator attests an independent isolated restore; protect
# that recovery point and every newer snapshot until a newer proof is recorded.
pin_time=$(latest_restorable_time)
if [ -z "$pin_time" ]; then
  log retention_waiting_restore
  [ -n "$warning_reason" ] || warning_reason=verification
else
  apply_retention "$pin_time"
fi

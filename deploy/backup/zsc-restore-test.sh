#!/usr/bin/env bash
# ZeroStress Cockpit - Wiederherstellungstest
#
# Holt den neuesten Datenbank-Dump aus dem restic-Repository, spielt ihn in
# eine Testdatenbank im selben Postgres-Container ein, prueft Tabellen und
# Zeilen und loescht die Testdatenbank wieder. Die Produktivdatenbank wird
# nicht beruehrt. Ergebnis und Zeitpunkt landen im Statusverzeichnis
# (Nachweis "Regelmaessiger Wiederherstellungstest").
#
# Ausfuehrung als root, monatlich ueber zsc-restore-test.timer oder von Hand.

set -euo pipefail
umask 077

CONFIG="${ZSC_OPS_ENV:-/etc/zerostress/ops.env}"
if [[ ! -r "$CONFIG" ]]; then
  echo "restore-test: config $CONFIG not readable" >&2
  exit 2
fi
set -a
# shellcheck source=/dev/null
source "$CONFIG"
set +a

: "${RESTIC_REPOSITORY:?RESTIC_REPOSITORY missing}"
: "${RESTIC_PASSWORD_FILE:?RESTIC_PASSWORD_FILE missing}"
POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-zerostress-postgres}"
POSTGRES_DB="${POSTGRES_DB:-zerostress}"
POSTGRES_USER="${POSTGRES_USER:-zerostress}"
BACKUP_WORK_DIR="${BACKUP_WORK_DIR:-/var/lib/zerostress-backup}"
STATE_DIR="${BACKUP_WORK_DIR}/state"
TEST_DB="zsc_restore_test"
RESTORE_DIR="$(mktemp -d "${BACKUP_WORK_DIR}/restore.XXXXXX")"

log() { echo "restore-test: $*"; }

psql_cmd() { docker exec -i "$POSTGRES_CONTAINER" psql -U "$POSTGRES_USER" -d "$1" -v ON_ERROR_STOP=1 -At -c "$2"; }

cleanup() {
  rm -rf "$RESTORE_DIR"
  psql_cmd postgres "DROP DATABASE IF EXISTS ${TEST_DB};" > /dev/null 2>&1 || true
}
trap cleanup EXIT

mkdir -p "$STATE_DIR"

snapshot=$(restic snapshots --tag zerostress --latest 1 --json | jq -r 'sort_by(.time) | last | .short_id // empty')
if [[ -z "$snapshot" ]]; then
  log "no snapshot found"
  exit 1
fi
snapshot_time=$(restic snapshots --json "$snapshot" | jq -r '.[0].time')
log "restoring snapshot ${snapshot} from ${snapshot_time}"

restic restore "$snapshot" --target "$RESTORE_DIR" --include "/**/${POSTGRES_DB}.dump" > /dev/null
dump=$(find "$RESTORE_DIR" -type f -name "${POSTGRES_DB}.dump" | head -n 1)
if [[ -z "$dump" ]]; then
  log "dump not found in snapshot"
  exit 1
fi

psql_cmd postgres "DROP DATABASE IF EXISTS ${TEST_DB};" > /dev/null 2>&1
psql_cmd postgres "CREATE DATABASE ${TEST_DB} OWNER ${POSTGRES_USER};" > /dev/null
docker exec -i "$POSTGRES_CONTAINER" pg_restore -U "$POSTGRES_USER" -d "$TEST_DB" --no-owner --exit-on-error < "$dump"

tables=$(psql_cmd "$TEST_DB" "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")
audit=$(psql_cmd "$TEST_DB" "SELECT count(*) FROM audit_entries;")
tenants=$(psql_cmd "$TEST_DB" "SELECT count(*) FROM managed_tenants;")
live_audit=$(psql_cmd "$POSTGRES_DB" "SELECT count(*) FROM audit_entries;")

if [[ "$tables" -lt 10 ]]; then
  log "only ${tables} tables restored, test failed"
  exit 1
fi

result="snapshot=${snapshot} snapshotTime=${snapshot_time} tables=${tables} auditEntries=${audit} tenants=${tenants} liveAuditEntries=${live_audit}"
log "ok: ${result}"
printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$result" >> "${STATE_DIR}/restore-tests.log"
date -u +%Y-%m-%dT%H:%M:%SZ > "${STATE_DIR}/last-restore-test"

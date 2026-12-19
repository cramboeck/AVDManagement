#!/usr/bin/env bash
# ZeroStress Cockpit - naechtliche Sicherung
#
# 1. Datenbank als pg_dump (Custom-Format) aus dem Postgres-Container
# 2. Dump pruefen (pg_restore --list)
# 3. Dump und das Datenvolume der API verschluesselt per restic ausserhalb des Servers ablegen
# 4. Alte Staende nach Aufbewahrungsregel entfernen, sonntags das Repository pruefen
# 5. Zeitstempel fuer die Ueberwachung schreiben
#
# Konfiguration: /etc/zerostress/ops.env (siehe deploy/ops.env.example).
# Ausfuehrung als root ueber zsc-backup.service. Gibt keine Secrets aus.

set -euo pipefail
umask 077

CONFIG="${ZSC_OPS_ENV:-/etc/zerostress/ops.env}"
if [[ ! -r "$CONFIG" ]]; then
  echo "backup: config $CONFIG not readable" >&2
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
BACKUP_KEEP_DAILY="${BACKUP_KEEP_DAILY:-30}"
BACKUP_KEEP_MONTHLY="${BACKUP_KEEP_MONTHLY:-13}"
STATE_DIR="${BACKUP_WORK_DIR}/state"
DUMP_DIR="${BACKUP_WORK_DIR}/dump"
DUMP_FILE="${DUMP_DIR}/${POSTGRES_DB}.dump"

log() { echo "backup: $*"; }

cleanup() { rm -f "$DUMP_FILE"; }
trap cleanup EXIT

mkdir -p "$STATE_DIR" "$DUMP_DIR"

# Repository beim ersten Lauf anlegen
if ! restic cat config >/dev/null 2>&1; then
  log "initialising repository"
  restic init
fi

log "dumping database ${POSTGRES_DB}"
docker exec "$POSTGRES_CONTAINER" pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB" > "$DUMP_FILE"

# Ein abgebrochener Dump darf nicht als Sicherung gelten
if ! docker exec -i "$POSTGRES_CONTAINER" pg_restore --list < "$DUMP_FILE" > /dev/null; then
  log "dump is not readable, aborting"
  exit 1
fi
tables=$(docker exec -i "$POSTGRES_CONTAINER" pg_restore --list < "$DUMP_FILE" | grep -c ' TABLE DATA ' || true)
log "dump ok ($(stat -c %s "$DUMP_FILE") bytes, ${tables} tables with data)"

# Datenvolume der API (Pakete, Artefakte): Compose-Volume mit Name api_data
paths=("$DUMP_FILE")
volume="${API_DATA_VOLUME:-}"
if [[ -z "$volume" ]]; then
  volume=$(docker volume ls --filter label=com.docker.compose.volume=api_data --format '{{.Name}}' | head -n 1)
fi
if [[ -n "$volume" ]]; then
  mountpoint=$(docker volume inspect --format '{{.Mountpoint}}' "$volume")
  if [[ -d "$mountpoint" ]]; then
    paths+=("$mountpoint")
    log "including volume ${volume}"
  fi
fi

log "uploading to repository"
restic backup --tag zerostress --host "$(hostname -s)" "${paths[@]}"

log "applying retention (daily ${BACKUP_KEEP_DAILY}, monthly ${BACKUP_KEEP_MONTHLY})"
restic forget --tag zerostress --host "$(hostname -s)" --keep-daily "$BACKUP_KEEP_DAILY" --keep-monthly "$BACKUP_KEEP_MONTHLY" --prune

# Sonntags Struktur und eine Stichprobe der Daten pruefen
if [[ "$(date +%u)" == "7" ]]; then
  log "checking repository (5 percent data sample)"
  restic check --read-data-subset=5%
fi

date -u +%Y-%m-%dT%H:%M:%SZ > "${STATE_DIR}/last-backup"
log "done"

if [[ -n "${BACKUP_HEARTBEAT_URL:-}" ]]; then
  curl -fsS -m 10 "$BACKUP_HEARTBEAT_URL" > /dev/null || log "heartbeat not reachable"
fi

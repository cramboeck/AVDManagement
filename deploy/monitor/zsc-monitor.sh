#!/usr/bin/env bash
# ZeroStress Cockpit - Ueberwachung (alle 5 Minuten ueber zsc-monitor.timer)
#
# Prueft: API /health (Redis, Worker, Schema), Weboberflaeche, Container-Zustand,
# freien Speicher, Ablauf des TLS-Zertifikats, Alter der letzten Sicherung und
# des letzten Wiederherstellungstests.
#
# Bei Befund: Alarm an ALERT_WEBHOOK_URL (Teams-Workflow, Slack oder ntfy).
# Derselbe Befund wird hoechstens alle ALERT_REPEAT_HOURS wiederholt; ist alles
# wieder in Ordnung, kommt eine Entwarnung. Ohne Befund: optionaler Aufruf von
# HEARTBEAT_URL (Totmannschalter ausserhalb des Servers).
# Meldungen enthalten keine personenbezogenen Daten und keine Secrets.

set -uo pipefail

CONFIG="${ZSC_OPS_ENV:-/etc/zerostress/ops.env}"
if [[ -r "$CONFIG" ]]; then
  set -a
  # shellcheck source=/dev/null
  source "$CONFIG"
  set +a
fi

API_HEALTH_URL="${API_HEALTH_URL:-http://127.0.0.1:3001/health}"
WEB_URL="${WEB_URL:-http://127.0.0.1:3002/login}"
MONITOR_CONTAINERS="${MONITOR_CONTAINERS:-zerostress-postgres zerostress-redis}"
DISK_MIN_FREE_PERCENT="${DISK_MIN_FREE_PERCENT:-15}"
CERT_MIN_DAYS="${CERT_MIN_DAYS:-14}"
BACKUP_MAX_AGE_HOURS="${BACKUP_MAX_AGE_HOURS:-26}"
RESTORE_TEST_MAX_AGE_DAYS="${RESTORE_TEST_MAX_AGE_DAYS:-35}"
ALERT_REPEAT_HOURS="${ALERT_REPEAT_HOURS:-6}"
ALERT_WEBHOOK_FORMAT="${ALERT_WEBHOOK_FORMAT:-teams}"
BACKUP_WORK_DIR="${BACKUP_WORK_DIR:-/var/lib/zerostress-backup}"
STATE_DIR="${ZSC_MONITOR_STATE_DIR:-/var/lib/zerostress-monitor}"
BACKUP_STATE_DIR="${BACKUP_WORK_DIR}/state"
NOW=$(date +%s)

findings=()
add() { findings+=("$1"); }

age_hours() {
  local file="$1"
  [[ -r "$file" ]] || { echo -1; return; }
  local ts
  ts=$(date -d "$(cat "$file")" +%s 2>/dev/null) || { echo -1; return; }
  echo $(( (NOW - ts) / 3600 ))
}

# 1. API: erreichbar, Redis bereit, Worker laufen, Schema aktuell
health=$(curl -fsS -m 10 "$API_HEALTH_URL" 2>/dev/null) || health=""
if [[ -z "$health" ]]; then
  add "API antwortet nicht (${API_HEALTH_URL})"
else
  [[ "$(jq -r '.status // empty' <<<"$health")" == "ok" ]] || add "API meldet Status $(jq -r '.status // "unbekannt"' <<<"$health")"
  [[ "$(jq -r '.jobs.redis // empty' <<<"$health")" == "ready" ]] || add "Job-Warteschlange: Redis nicht bereit"
  [[ "$(jq -r '.jobs.worker // empty' <<<"$health")" == "true" ]] || add "Job-Worker laeuft nicht"
  [[ "$(jq -r '.schema.ok // empty' <<<"$health")" == "true" ]] || add "Datenbankschema veraltet: $(jq -r '(.schema.missing // []) | join(", ")' <<<"$health")"
fi

# 2. Weboberflaeche
web_status=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$WEB_URL" 2>/dev/null) || web_status="000"
[[ "$web_status" == "200" ]] || add "Weboberflaeche antwortet mit ${web_status} (${WEB_URL})"

# 3. Container laufen und sind gesund
for name in $MONITOR_CONTAINERS; do
  state=$(docker inspect --format '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$name" 2>/dev/null) || state="missing/none"
  case "$state" in
    running/healthy|running/none) ;;
    *) add "Container ${name}: ${state}" ;;
  esac
done

# 4. Freier Speicher (System und Docker)
for mount in / /var/lib/docker; do
  [[ -d "$mount" ]] || continue
  used=$(df --output=pcent "$mount" | tail -n 1 | tr -dc '0-9')
  free=$(( 100 - used ))
  if (( free < DISK_MIN_FREE_PERCENT )); then
    add "Wenig Speicher auf ${mount}: ${free} % frei"
  fi
done

# 5. TLS-Zertifikat (Caddy erneuert 30 Tage vorher; unter CERT_MIN_DAYS ist die Erneuerung gescheitert)
if [[ -n "${COCKPIT_HOST:-}" ]]; then
  enddate=$(echo | openssl s_client -connect "${COCKPIT_HOST}:443" -servername "$COCKPIT_HOST" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
  if [[ -z "$enddate" ]]; then
    add "TLS-Zertifikat von ${COCKPIT_HOST} nicht lesbar"
  else
    days=$(( ($(date -d "$enddate" +%s) - NOW) / 86400 ))
    (( days >= CERT_MIN_DAYS )) || add "TLS-Zertifikat laeuft in ${days} Tagen ab (Erneuerung pruefen)"
  fi
fi

# 6. Sicherung und Wiederherstellungstest
backup_age=$(age_hours "${BACKUP_STATE_DIR}/last-backup")
if (( backup_age < 0 )); then
  add "Noch keine erfolgreiche Sicherung"
elif (( backup_age > BACKUP_MAX_AGE_HOURS )); then
  add "Letzte erfolgreiche Sicherung vor ${backup_age} Stunden"
fi
restore_age=$(age_hours "${BACKUP_STATE_DIR}/last-restore-test")
if (( restore_age < 0 )); then
  add "Noch kein Wiederherstellungstest"
elif (( restore_age > RESTORE_TEST_MAX_AGE_DAYS * 24 )); then
  add "Letzter Wiederherstellungstest vor $(( restore_age / 24 )) Tagen"
fi

# --- Alarm mit Entprellung ---
mkdir -p "$STATE_DIR"
state_file="${STATE_DIR}/last-alert"
host=$(hostname -s)

send() {
  local title="$1" body="$2" payload
  [[ -n "${ALERT_WEBHOOK_URL:-}" ]] || return 0
  case "$ALERT_WEBHOOK_FORMAT" in
    text)
      curl -fsS -m 10 -H "Title: ${title}" -d "$body" "$ALERT_WEBHOOK_URL" > /dev/null ;;
    slack)
      payload=$(jq -n --arg t "*${title}*"$'\n'"${body}" '{text: $t}')
      curl -fsS -m 10 -H 'Content-Type: application/json' -d "$payload" "$ALERT_WEBHOOK_URL" > /dev/null ;;
    *)
      payload=$(jq -n --arg title "$title" --arg body "$body" '{type: "message", attachments: [{contentType: "application/vnd.microsoft.card.adaptive", content: {"$schema": "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.4", body: [{type: "TextBlock", text: $title, weight: "Bolder", wrap: true}, {type: "TextBlock", text: $body, wrap: true}]}}]}')
      curl -fsS -m 10 -H 'Content-Type: application/json' -d "$payload" "$ALERT_WEBHOOK_URL" > /dev/null ;;
  esac || echo "monitor: webhook not reachable"
}

if (( ${#findings[@]} == 0 )); then
  echo "monitor: all checks ok"
  if [[ -f "$state_file" ]]; then
    send "ZeroStress Cockpit (${host}): wieder in Ordnung" "Alle Pruefungen bestanden."
    rm -f "$state_file"
  fi
  if [[ -n "${HEARTBEAT_URL:-}" ]]; then
    curl -fsS -m 10 "$HEARTBEAT_URL" > /dev/null || echo "monitor: heartbeat not reachable"
  fi
  exit 0
fi

body=$(printf -- '- %s\n' "${findings[@]}")
fingerprint=$(printf '%s' "$body" | sha256sum | cut -c1-16)
printf 'monitor: %s finding(s)\n%s\n' "${#findings[@]}" "$body"

previous_fp=""
previous_at=0
if [[ -f "$state_file" ]]; then
  read -r previous_fp previous_at < "$state_file" || true
fi
if [[ "$fingerprint" != "$previous_fp" ]] || (( NOW - previous_at >= ALERT_REPEAT_HOURS * 3600 )); then
  send "ZeroStress Cockpit (${host}): ${#findings[@]} Befund(e)" "$body"
  printf '%s %s\n' "$fingerprint" "$NOW" > "$state_file"
fi
exit 1

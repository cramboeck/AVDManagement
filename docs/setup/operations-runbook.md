# Betriebshandbuch ZeroStress Cockpit

Fuer den Server bei Hetzner (hinter NetBird). Einrichtung des Servers:
[hetzner-deployment.md](hetzner-deployment.md), Container-Variante:
[container-deployment.md](container-deployment.md).

## 1. Was wo liegt

| Was | Wo |
|---|---|
| Code und Betriebsskripte | `/opt/zerostress/app` (Git-Checkout), Skripte unter `deploy/` |
| Laufzeitwerte (ohne Secrets) | `/etc/zerostress/zerostress.env` |
| Betrieb (Sicherung, Ueberwachung) | `/etc/zerostress/ops.env` (aus `deploy/ops.env.example`), `/etc/zerostress/restic.pass` |
| Secrets (Zertifikat, JWT, Schluessel) | Azure Key Vault, Zugriff nur ueber die Arc-Identitaet der VM |
| Datenbank, Redis, Artefakte | Docker-Volumes `postgres_data`, `redis_data`, `api_data` |
| Sicherungen | restic-Repository ausserhalb des Servers (Storage Box oder S3, EU) |
| Status von Sicherung und Test | `/var/lib/zerostress-backup/state/` (`last-backup`, `last-restore-test`, `restore-tests.log`) |
| Protokolle | `journalctl -u zsc-backup -u zsc-monitor -u zsc-restore-test`, `docker logs zerostress-api` |

Ports: 3001 (API), 3002 (Web), 5432, 6379 nur auf 127.0.0.1; 443 (Caddy)
nur ueber das NetBird-Interface.

## 2. Sicherung und Ueberwachung einrichten (einmalig, 30 Minuten)

1. **Ziel fuer die Sicherung:** Storage Box in einem *anderen* Hetzner-Projekt,
   eigener Unterkonto-Zugang nur fuer diesen Server, Zugriff per SSH-Schluessel:
   ```bash
   sudo ssh-keygen -t ed25519 -f /root/.ssh/zsc-backup -N ''
   # Oeffentlichen Schluessel im Unterkonto der Storage Box hinterlegen, dann:
   sudo tee -a /root/.ssh/config >/dev/null <<'EOF'
   Host u123456.your-storagebox.de
     User u123456-sub1
     Port 23
     IdentityFile /root/.ssh/zsc-backup
   EOF
   ```
   In der Storage Box **automatische Snapshots** einschalten (z. B. taeglich,
   14 Tage). Sie schuetzen die Sicherungen auch dann, wenn jemand mit Zugriff
   auf diesen Server das Repository loescht.
2. **Werkzeuge und Konfiguration:**
   ```bash
   sudo apt install -y restic jq
   sudo install -d -m 700 /etc/zerostress
   sudo cp /opt/zerostress/app/deploy/ops.env.example /etc/zerostress/ops.env
   sudo chmod 600 /etc/zerostress/ops.env && sudo nano /etc/zerostress/ops.env
   openssl rand -base64 32 | sudo tee /etc/zerostress/restic.pass >/dev/null
   sudo chmod 600 /etc/zerostress/restic.pass
   ```
   **Das restic-Passwort zusaetzlich ausserhalb des Servers ablegen**
   (Passwortmanager und Notfallunterlagen). Ohne Passwort sind die
   Sicherungen wertlos.
3. **Alarm:** In Teams einen Workflow "Bei Empfang einer Webhook-Anforderung
   in einem Kanal posten" anlegen, die URL als `ALERT_WEBHOOK_URL` eintragen
   (`ALERT_WEBHOOK_FORMAT=teams`). Alternativ Slack oder ntfy.
   Optional `HEARTBEAT_URL`: ein Dienst ausserhalb dieses Servers, der Alarm
   schlaegt, wenn der Aufruf ausbleibt (faellt der ganze Server aus, kann er
   sich nicht selbst melden).
4. **Zeitplaene aktivieren und einmal von Hand ausfuehren:**
   ```bash
   sudo cp /opt/zerostress/app/deploy/systemd/zsc-*.{service,timer} /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now zsc-backup.timer zsc-restore-test.timer zsc-monitor.timer
   sudo systemctl start zsc-backup.service && journalctl -u zsc-backup -n 20
   sudo systemctl start zsc-restore-test.service && journalctl -u zsc-restore-test -n 5
   sudo systemctl start zsc-monitor.service; journalctl -u zsc-monitor -n 10
   ```
   Erwartet: `backup: done`, `restore-test: ok: ... tables=...`, `monitor: all checks ok`.

| Zeitplan | Wann | Was |
|---|---|---|
| `zsc-backup.timer` | taeglich 02:30 (+ bis 20 Min.) | Dump pruefen, verschluesselt hochladen, 30 Tage taeglich und 13 Monate monatlich behalten, sonntags Repository pruefen |
| `zsc-restore-test.timer` | erster Sonntag im Monat, 05:00 | neuesten Dump in eine Testdatenbank einspielen, Tabellen und Zeilen pruefen |
| `zsc-monitor.timer` | alle 5 Minuten | API, Web, Container, Speicher, TLS-Zertifikat, Alter von Sicherung und Test |

`restore-tests.log` ist der Nachweis fuer "regelmaessiger
Wiederherstellungstest" (Katalog DAT-03).

## 3. Update

```bash
cd /opt/zerostress/app
sudo -u zerostress git pull --ff-only
# Container-Variante
sudo docker compose --env-file /etc/zerostress/zerostress.env --profile prod up -d --build
sudo docker image prune -f
# systemd-Variante: siehe hetzner-deployment.md Abschnitt 8, dann
# sudo systemctl restart zerostress-api zerostress-web
```

Migrationen und Audit-Haertung laufen beim Start der API. Vorher lohnt ein
Blick in `CHANGELOG.md`; bei neuen Graph-Berechtigungen den Consent in den
Kundentenants erneuern.

## 4. Wiederherstellung nach Datenverlust

Nur bei echtem Verlust; der monatliche Test beruehrt die Produktivdatenbank nie.

```bash
sudo docker stop zerostress-api zerostress-web            # bzw. systemctl stop
set -a; source /etc/zerostress/ops.env; set +a
restic snapshots --tag zerostress                          # Stand waehlen
restic restore <snapshot-id> --target /root/zsc-restore --include '/**/zerostress.dump'
DUMP=$(find /root/zsc-restore -name zerostress.dump | head -n 1)
sudo docker exec zerostress-postgres psql -U zerostress -d postgres -c "DROP DATABASE zerostress WITH (FORCE);"
sudo docker exec zerostress-postgres psql -U zerostress -d postgres -c "CREATE DATABASE zerostress OWNER zerostress;"
sudo docker exec -i zerostress-postgres pg_restore -U zerostress -d zerostress --no-owner --exit-on-error < "$DUMP"
sudo docker start zerostress-api zerostress-web           # Migration und Haertung laufen beim Start
rm -rf /root/zsc-restore
```

Danach: Anmeldung pruefen, unter Audit-Log "Kette pruefen", einen Tenant
"Verbindung testen". Artefakte (Pakete) liegen im selben Snapshot unter dem
Pfad des Volumes `api_data` und lassen sich mit `restic restore --include` dorthin
zurueckholen.

## 5. Notfall

Reihenfolge nach Dringlichkeit. Jede Massnahme wirkt sofort und laesst sich
rueckgaengig machen.

**Verdacht, dass die Konsole oder ihr Server kompromittiert ist:**

1. **Zugriff auf alle Kundentenants sperren:** Im Partner-Tenant unter
   App-Registrierungen > ZeroStress Cockpit > Zertifikate und Geheimnisse das
   Zertifikat (und jedes Client-Secret) **loeschen**. Ab dann bekommt die
   Konsole in keinem Kundentenant mehr ein Token. Zusaetzlich im Key Vault
   das Secret `ENTRA-CLIENT-CERTIFICATE-PEM` deaktivieren.
2. **Konsole stoppen:** `sudo docker stop zerostress-api zerostress-web`
   (bzw. `systemctl stop`). Den Server nicht loeschen: er ist Beweismittel.
3. **Netz trennen:** im NetBird-Dashboard den Peer des Servers deaktivieren.
4. **Beweise sichern:** `docker logs zerostress-api > /root/api.log`, eine
   Sicherung von Hand ausloesen (`systemctl start zsc-backup`); das
   Audit-Log liegt unveraenderlich in der Datenbank.
5. **Melden** (siehe 6.).

**Nur einen einzelnen Kunden abkoppeln:** Im Kundentenant unter
Unternehmensanwendungen > ZeroStress Cockpit > Eigenschaften "Aktiviert fuer
die Anmeldung von Benutzern" auf Nein, oder die Unternehmensanwendung
loeschen (entzieht den Consent vollstaendig). In der Konsole den Tenant auf
Nur-Lesen stellen.

**Alle Aenderungen stoppen, Konsole aber weiter lesen lassen:**
`CONSOLE_READ_ONLY=true` in `/etc/zerostress/zerostress.env`, API neu
starten. Oben erscheint das Banner "Nur-Lese-Betrieb", jeder Schreibversuch
steht als Fehlschlag im Audit.

**Konsolen-Konto eines Mitarbeiters kompromittiert:** In der Konsole unter
Einstellungen > Team deaktivieren: das beendet seine Sitzungen sofort und
steht im Audit. Zusaetzlich das Konto in Entra sperren und dort die
Sitzungen widerrufen. Bei Verdacht gegen mehrere Konten alle
Konsolen-Sitzungen beenden (jeder muss sich neu anmelden):
```bash
sudo docker exec zerostress-postgres psql -U zerostress -d zerostress -c "UPDATE user_sessions SET revoked_at = now() WHERE revoked_at IS NULL;"
```

**Zertifikat der App laeuft ab:** Key Vault erneuert es nach der Richtlinie
(`validityInMonths`), die neue Version muss danach in der App-Registrierung
hinterlegt werden (oeffentlicher Teil). Termin 30 Tage vorher in den
Kalender eintragen.

## 6. Meldewege

| Anlass | An wen | Frist |
|---|---|---|
| Verdacht auf Zugriff auf Kundendaten | betroffene Kunden, Datenschutzbeauftragte(r) | unverzueglich |
| Verletzung des Schutzes personenbezogener Daten | Aufsichtsbehoerde (Art. 33 DSGVO) | 72 Stunden |
| Vorfall mit Bezug zu einem Haftungsdach (z. B. Inno) | Meldeadresse laut Profil | sofort, schon bei Verdacht |
| Versicherter Schaden | Cyber-Versicherung (Notfallnummer) | laut Vertrag |

Kontaktdaten dieser Stellen zusaetzlich auf Papier bereithalten.

## 7. Regelmaessig

| Wann | Was |
|---|---|
| monatlich | `restore-tests.log` ansehen; Alarme der letzten Wochen durchgehen |
| vierteljaehrlich | Team und Rollen in der Konsole pruefen; NetBird-Peers und -Gruppen pruefen; `npm audit --omit=dev` bzw. CI-Ergebnis ansehen |
| jaehrlich | Zertifikat der App erneuern; restic-Passwort aus der Ablage testweise verwenden (Wiederherstellung auf einem Testrechner) |

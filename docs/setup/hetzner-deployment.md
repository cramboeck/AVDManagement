# Bereitstellung bei Hetzner: Schritt fuer Schritt

Konkreter Ablauf fuer: Hetzner Cloud, NetBird selbst gehostet, Zertifikat
von Let's Encrypt per DNS, Secrets im Azure Key Vault ueber Azure Arc.
Hintergrund und Begruendungen stehen in
[netbird-server.md](netbird-server.md); hier nur die Befehle in Reihenfolge,
jeweils mit Pruefpunkt.

Platzhalter, ueberall ersetzen:

| Platzhalter | Beispiel |
|---|---|
| `<HOST>` | `cockpit.intern.example.de` |
| `<NETBIRD_MGMT>` | `https://netbird.example.de` (dein Management-Server) |
| `<VAULT>` | `kv-zerostress-prod` (weltweit eindeutig, 3-24 Zeichen) |
| `<RG>` | `rg-zerostress` |
| `<SUB>` | Azure-Abo-Id |
| `<PARTNER_TENANT>` | Tenant-Id des Partnertenants |

**Erster Betrieb nur lesend.** Bis der Testplan auf dem Server durch ist,
laeuft die Konsole mit `CONSOLE_READ_ONLY=true`.

---

## 1. Server bei Hetzner (15 Minuten)

1. Hetzner Cloud Console: **neues Projekt** `zerostress` (getrennte Tokens
   und Rechte von Bookstack und Ramboflow).
2. **Firewall** im Projekt: keine eingehende Regel ausser voruebergehend
   SSH (TCP 22) **nur von deiner aktuellen oeffentlichen IP**. Ausgehend
   alles erlaubt.
3. **Server**: Ubuntu 24.04, Standort Falkenstein oder Nuernberg, 4 vCPU,
   8 GB RAM, Backups an. SSH-Key hinterlegen, kein Passwort. Firewall aus
   Schritt 2 zuweisen.
4. Anmelden und aktualisieren:
   ```bash
   ssh root@<oeffentliche-IP>
   apt update && apt -y full-upgrade && apt -y install unattended-upgrades git ca-certificates curl
   reboot
   ```

**Pruefen:** `ssh` geht nur von deiner IP; `apt` meldet keine offenen Updates.

## 2. NetBird (10 Minuten)

Im eigenen NetBird-Dashboard:

1. Gruppen `cockpit-server`, `cockpit-admins`, `cockpit-workers`.
2. Setup-Key: einmalig, 1 Tag gueltig, Auto-Gruppe `cockpit-server`.
3. Richtlinien: `cockpit-admins` -> `cockpit-server` TCP 443 und TCP 22;
   `cockpit-workers` -> `cockpit-server` TCP 443. Eine Regel "alle mit
   allen" deaktivieren.

Auf dem Server:

```bash
curl -fsSL https://pkgs.netbird.io/install.sh | sh
netbird up --management-url <NETBIRD_MGMT> --setup-key <SETUP-KEY>
netbird status
```

**Pruefen:** vom Admin-PC (mit NetBird) `ssh root@<NetBird-IP-des-Servers>`
klappt. **Erst dann** die SSH-Regel in der Hetzner-Firewall loeschen und
SSH nur noch ueber NetBird:

```bash
ufw default deny incoming
ufw default allow outgoing
ufw allow in on wt0 to any port 22 proto tcp
ufw allow in on wt0 to any port 443 proto tcp
ufw enable
```

## 3. Software (10 Minuten)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt -y install nodejs
curl -fsSL https://get.docker.com | sh
useradd --system --create-home --home-dir /opt/zerostress --shell /usr/sbin/nologin zerostress
sudo -u zerostress git clone https://github.com/cramboeck/AVDManagement.git /opt/zerostress/app
cd /opt/zerostress/app && sudo -u zerostress git checkout claude/document-and-audit-repo-DeKtL
```

Das Repository ist privat: auf dem Server einen Deploy-Key erzeugen
(`sudo -u zerostress ssh-keygen -t ed25519`), den oeffentlichen Teil in
GitHub unter Repository > Settings > Deploy keys **ohne Schreibrecht**
eintragen und per `git@github.com:...` klonen.

**Pruefen:** `node -v` zeigt v22, `docker run --rm hello-world` laeuft.

## 4. Key Vault und Azure Arc (20 Minuten)

Am Admin-PC mit Azure CLI (`az login` im Partnertenant):

```powershell
az group create -n <RG> -l germanywestcentral
az keyvault create -n <VAULT> -g <RG> -l germanywestcentral --enable-rbac-authorization true --retention-days 90 --enable-purge-protection true
```

Server mit Arc verbinden. Im Azure-Portal: **Azure Arc > Computer >
Hinzufuegen > Einzelnen Server hinzufuegen**, Abo und `<RG>` waehlen,
Linux, Skript herunterladen und auf dem Server als root ausfuehren. Oder
direkt auf dem Server:

```bash
wget https://gbl.his.arc.azure.com/azcmagent-linux -O install_linux_azcmagent.sh
bash install_linux_azcmagent.sh
azcmagent connect --resource-group <RG> --tenant-id <PARTNER_TENANT> --location germanywestcentral --subscription-id <SUB> --use-device-code
```

Die Identitaet des Servers darf nur Secrets lesen:

```powershell
$principal = az connectedmachine show -g <RG> -n <Servername> --query identity.principalId -o tsv
$vaultId = az keyvault show -n <VAULT> --query id -o tsv
az role assignment create --assignee-object-id $principal --assignee-principal-type ServicePrincipal --role "Key Vault Secrets User" --scope $vaultId
```

Dir selbst fuer das Befuellen: Rolle "Key Vault Secrets Officer" und
"Key Vault Certificates Officer" auf dem Vault (danach wieder entfernen).

**Zertifikat statt Client-Secret**, der private Schluessel entsteht im
Vault und verlaesst ihn nicht:

```powershell
az keyvault certificate get-default-policy | Out-File policy.json -Encoding utf8
# In policy.json: "contentType": "application/x-pem-file", "subject": "CN=ZeroStress Cockpit", "validityInMonths": 12
az keyvault certificate create --vault-name <VAULT> -n ENTRA-CLIENT-CERTIFICATE-PEM -p "@policy.json"
az keyvault certificate download --vault-name <VAULT> -n ENTRA-CLIENT-CERTIFICATE-PEM -f cockpit-public.cer -e DER
```

`cockpit-public.cer` (nur der oeffentliche Teil) in der Tenant-App unter
**Zertifikate & Geheimnisse > Zertifikate** hochladen. Der Vault stellt das
PEM mit Schluessel unter dem gleichnamigen Secret bereit; genau das liest
die API.

Weitere Secrets (Werte frisch erzeugen, nicht vom Laptop uebernehmen):

```powershell
az keyvault secret set --vault-name <VAULT> -n JWT-SECRET --value ([Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)))
az keyvault secret set --vault-name <VAULT> -n RESULT-ENCRYPTION-KEY --value ([Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)))
# Optional: ANTHROPIC-API-KEY, NVD-API-KEY, GITHUB-TOKEN, TEAMVIEWER-API-TOKEN
```

Achtung: `RESULT-ENCRYPTION-KEY` muss derselbe sein wie lokal, wenn du die
lokale Datenbank uebernimmst (Abschnitt 7) und alte versiegelte Ergebnisse
lesbar bleiben sollen. Sonst neu erzeugen; alte Ergebnisse sind dann nicht
mehr lesbar, alles andere bleibt.

**Pruefen** auf dem Server:

```bash
azcmagent show | grep -i status          # Connected
curl -s -H Metadata:true "http://localhost:40342/metadata/identity/oauth2/token?api-version=2019-11-01&resource=https%3A%2F%2Fvault.azure.net" -o /dev/null -w "%{http_code}\n"   # 401 mit Challenge ist hier richtig
usermod -aG himds zerostress             # der Dienstbenutzer darf den Arc-Token lesen
```

## 5. Name und Zertifikat (15 Minuten)

1. Im oeffentlichen DNS: A-Record `<HOST>` auf die **NetBird-IP** des
   Servers (100.x.y.z). Die Adresse ist aus dem Internet nicht erreichbar.
2. Caddy mit dem Modul deines DNS-Anbieters: auf
   https://caddyserver.com/download Linux amd64 waehlen, das passende
   Modul (z. B. `dns.providers.hetzner` oder `dns.providers.cloudflare`)
   anhaken, Download-Link kopieren:
   ```bash
   curl -fsSL "<Download-Link>" -o /usr/local/bin/caddy && chmod 755 /usr/local/bin/caddy
   groupadd --system caddy && useradd --system --gid caddy --home-dir /var/lib/caddy --create-home --shell /usr/sbin/nologin caddy
   ```
   Welcher Token-Typ gebraucht wird, steht in der Doku des Moduls. Den
   Token nur auf die eine Zone beschraenken.
3. `/etc/caddy/Caddyfile` (Beispiel Hetzner, Modulname laut Download-Seite):
   ```
   <HOST> {
       tls {
           dns hetzner {env.DNS_API_TOKEN}
       }
       encode zstd gzip
       handle_path /api/* {
           reverse_proxy 127.0.0.1:3001 {
               header_up X-Forwarded-For {remote_host}
           }
       }
       handle {
           reverse_proxy 127.0.0.1:3002
       }
   }
   ```
4. Token-Datei nur fuer root: `/etc/caddy/caddy.env` mit
   `DNS_API_TOKEN=...`, `chmod 600`. Dienst
   `/etc/systemd/system/caddy.service`:
   ```ini
   [Unit]
   Description=Caddy
   After=network-online.target netbird.service
   Wants=network-online.target

   [Service]
   User=caddy
   Group=caddy
   EnvironmentFile=/etc/caddy/caddy.env
   ExecStart=/usr/local/bin/caddy run --environ --config /etc/caddy/Caddyfile
   ExecReload=/usr/local/bin/caddy reload --config /etc/caddy/Caddyfile
   AmbientCapabilities=CAP_NET_BIND_SERVICE
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```
   Der DNS-Token ist ein Zugang zu deinem DNS, kein Microsoft-Secret; er
   liegt deshalb in dieser root-Datei. Wer das nicht will, laedt ihn beim
   Start aus dem Key Vault.

Caddy erst in Abschnitt 8 starten, wenn API und Web laufen.

## 6. Konfiguration (10 Minuten)

`/opt/zerostress/app/.env.local` (Eigentuemer `zerostress`, `chmod 600`),
**ohne** Entra-Secret, Zertifikat, JWT- oder Verschluesselungsschluessel:

```
NODE_ENV=production
API_PORT=3001
API_HOST=127.0.0.1
API_URL=https://<HOST>/api
NEXT_PUBLIC_API_URL=https://<HOST>/api
NEXT_PUBLIC_APP_URL=https://<HOST>
TRUST_PROXY=true
DEV_AUTH_BYPASS=false
NEXT_PUBLIC_DEV_AUTH_BYPASS=false
CONSOLE_READ_ONLY=true
KEY_VAULT_URL=https://<VAULT>.vault.azure.net
DATABASE_URL=postgresql://zerostress:<DB-PASSWORT>@127.0.0.1:5432/zerostress
REDIS_URL=redis://127.0.0.1:6379
ENTRA_CLIENT_ID=<Tenant-App-Id>
ENTRA_TENANT_ID=<PARTNER_TENANT>
NEXT_PUBLIC_ENTRA_CLIENT_ID=<App-Id fuer den Login>
NEXT_PUBLIC_ENTRA_TENANT_ID=<PARTNER_TENANT>
ARTIFACT_STORE=local
ARTIFACT_STORE_PATH=./data/artifacts
```

Das Datenbankpasswort steht hier, weil die API die Verbindung beim Start
vor dem Vault-Abruf aufbaut; Postgres lauscht nur auf 127.0.0.1. Ein
Microsoft-Zugang steht nicht in der Datei.

`NEXT_PUBLIC_*` werden beim Bauen ins Web eingebaut: nach einer Aenderung
das Web neu bauen.

In der App-Registrierung (Login) die Redirect-URI
`https://<HOST>/auth/callback`, in der Tenant-App
`https://<HOST>/api/auth/consent-callback` ergaenzen.

## 7. Datenbank (10 Minuten)

```bash
echo "POSTGRES_PASSWORD=<DB-PASSWORT>" > /opt/zerostress/compose.env && chmod 600 /opt/zerostress/compose.env
cd /opt/zerostress/app && docker compose --env-file /opt/zerostress/compose.env up -d
```

**Bestand vom Laptop uebernehmen** (Tenants, Jobs, Audit-Kette), am Laptop:

```powershell
docker exec zerostress-postgres pg_dump -U zerostress -Fc zerostress > zerostress.dump
scp .\zerostress.dump root@<NetBird-IP>:/tmp/
```

Auf dem Server:

```bash
docker cp /tmp/zerostress.dump zerostress-postgres:/tmp/
docker exec zerostress-postgres pg_restore -U zerostress -d zerostress --no-owner /tmp/zerostress.dump
shred -u /tmp/zerostress.dump && docker exec zerostress-postgres rm /tmp/zerostress.dump
```

Ohne Uebernahme stattdessen neu anlegen; Tenants dann neu hinzufuegen (der
Consent im Kundentenant besteht noch, "Verbindung testen" genuegt).

## 8. Bauen und starten (15 Minuten)

Alternative ohne Node.js auf dem Server: API und Web als Container, siehe
[container-deployment.md](container-deployment.md). Dann entfallen dieser
Schritt und die systemd-Units.

```bash
cd /opt/zerostress/app
sudo -u zerostress npm ci
for w in types core api web; do sudo -u zerostress npm run build --workspace=@zerostress/$w || break; done
# Versionierte Migrationen, nie db:push auf dem Server
sudo -u zerostress npm run db:migrate
sudo -u zerostress npm run db:harden
mkdir -p apps/api/data && chown zerostress apps/api/data
```

`/etc/systemd/system/zerostress-api.service`:

```ini
[Unit]
Description=ZeroStress Cockpit API
After=network-online.target docker.service himdsd.service
Wants=network-online.target

[Service]
User=zerostress
SupplementaryGroups=himds
WorkingDirectory=/opt/zerostress/app/apps/api
# Arc-Identitaet fuer DefaultAzureCredential (Key Vault)
Environment=IDENTITY_ENDPOINT=http://localhost:40342/metadata/identity/oauth2/token
Environment=IMDS_ENDPOINT=http://localhost:40342
ExecStart=/usr/bin/node dist/index.js
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/zerostress/app/apps/api/data
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/zerostress-web.service`:

```ini
[Unit]
Description=ZeroStress Cockpit Web
After=network-online.target

[Service]
User=zerostress
WorkingDirectory=/opt/zerostress/app/apps/web
ExecStart=/opt/zerostress/app/node_modules/.bin/next start -H 127.0.0.1 -p 3002
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/zerostress/app/apps/web/.next
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now zerostress-api zerostress-web caddy
journalctl -u zerostress-api -n 30 --no-pager
```

**Pruefen** im API-Log:

- `Key Vault: loaded ENTRA_CLIENT_CERTIFICATE_PEM, JWT_SECRET, RESULT_ENCRYPTION_KEY`
- `ZeroStress API running at http://127.0.0.1:3001 (CONSOLE_READ_ONLY: write jobs blocked)`
- keine Zeile `Database schema is behind the code`

Steht dort `ManagedIdentityCredential` mit Fehler: Gruppe `himds` und die
beiden `Environment=`-Zeilen pruefen, dann `systemctl restart zerostress-api`.

## 9. Abnahme (15 Minuten)

- [ ] Admin-PC mit NetBird: `https://<HOST>` laedt, Zertifikat gueltig.
- [ ] Ohne NetBird (Handy im Mobilfunk): nicht erreichbar.
- [ ] `ss -tlnp` auf dem Server: 3001, 3002, 5432, 6379 nur auf 127.0.0.1;
      443 auf allen Schnittstellen, aber per ufw nur ueber `wt0` offen.
- [ ] Login mit deinem Konto klappt; Banner "Nur-Lese-Betrieb" sichtbar.
- [ ] Tenants: "Verbindung testen" bei einem Tenant ist gruen (Zertifikat
      aus dem Vault wirkt).
- [ ] Audit-Seite: "Kette pruefen" in Ordnung.
- [ ] Testplan (Abschnitte 1 und 3) auf dem Server; danach entscheiden, ob
      `CONSOLE_READ_ONLY` entfaellt (`.env.local`, `systemctl restart zerostress-api`).

## 10. Gleich danach

- Sicherung, monatlicher Wiederherstellungstest und Ueberwachung mit Alarm:
  [operations-runbook.md](operations-runbook.md), Abschnitt 2 (Skripte und
  systemd-Zeitplaene unter `deploy/`). Dort stehen auch Update,
  Wiederherstellung und Notfall.
- Build-Worker und Exchange-Worker: NetBird-Client, Gruppe
  `cockpit-workers`, `apiUrl = https://<HOST>/api`, neue Worker-Tokens
  unter Einstellungen > Worker-Token.
- Login- und Tenant-App trennen (production-hardening.md, Abschnitt 1) und
  `Mail.Send` aus der mandantenfaehigen App entfernen.
- Client-Secret der Tenant-App loeschen, sobald das Zertifikat laeuft.

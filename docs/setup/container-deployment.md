# Betrieb mit Containern

Alternative zu Schritt 8 (systemd) in
[hetzner-deployment.md](hetzner-deployment.md). API und Web laufen als
Container, Postgres und Redis wie bisher ueber dieselbe Compose-Datei. Auf
dem Server ist kein Node.js noetig.

## Was in den Images steckt und was nicht

- **API-Image** (`--target api`): gebaute API, Core, Typen, Migrationen,
  Audit-Haertung, PowerShell-Vorlagen. Beim Start: `db:migrate`, dann
  `db:harden`, dann die API.
- **Web-Image** (`--target web`): Next.js-Server (standalone).
- **Nicht im Image:** Secrets, `.env`-Dateien, Zertifikate
  (`.dockerignore`). Secrets kommen zur Laufzeit aus dem Key Vault ueber die
  Managed Identity von Azure Arc.
- Die `NEXT_PUBLIC_*`-Werte (API-Adresse, Client-ID, Tenant-ID) sind keine
  Secrets, werden aber beim Bau in die Oberflaeche eingebrannt. Nach einer
  Aenderung das Web-Image neu bauen.

Beide Container laufen ohne Root, mit schreibgeschuetztem Dateisystem, ohne
Linux-Capabilities und binden nur an 127.0.0.1.

## Einrichtung

1. Laufzeitwerte ausserhalb des Repos ablegen, ohne Secrets:

   ```bash
   sudo install -d -m 750 -o root -g zerostress /etc/zerostress
   sudo install -m 640 -o root -g zerostress /dev/null /etc/zerostress/zerostress.env
   sudo nano /etc/zerostress/zerostress.env
   ```

   Inhalt (Beispiel):

   ```
   DATABASE_URL=postgresql://zerostress:<pg-passwort>@127.0.0.1:5432/zerostress
   POSTGRES_PASSWORD=<pg-passwort>
   REDIS_URL=redis://127.0.0.1:6379
   API_PORT=3001
   API_URL=https://cockpit.example.com/api
   NEXT_PUBLIC_API_URL=https://cockpit.example.com/api
   NEXT_PUBLIC_APP_URL=https://cockpit.example.com
   NEXT_PUBLIC_ENTRA_CLIENT_ID=<client-id>
   NEXT_PUBLIC_ENTRA_TENANT_ID=<partner-tenant-id>
   ENTRA_CLIENT_ID=<client-id>
   ENTRA_TENANT_ID=<partner-tenant-id>
   KEY_VAULT_URL=https://<vault>.vault.azure.net
   TRUST_PROXY=true
   CONSOLE_READ_ONLY=true
   LOGIN_REQUIRE_MFA=true
   HIMDS_GID=<gid der Gruppe himds: getent group himds | cut -d: -f3>
   ```

   Das Datenbankpasswort steht hier, weil Postgres es beim ersten Start
   braucht; die Datei ist nur fuer root und die Gruppe `zerostress` lesbar.
   Client-Zertifikat, `JWT_SECRET` und `RESULT_ENCRYPTION_KEY` liegen im Key
   Vault (Secretnamen siehe `.env.example`).

2. Bauen und starten:

   ```bash
   cd /opt/zerostress/app
   sudo docker compose --env-file /etc/zerostress/zerostress.env \
     --profile prod up -d --build
   ```

   `--env-file` liefert die Werte fuer den Bau (NEXT_PUBLIC_*) und fuer
   Postgres; `ZSC_ENV_FILE` zeigt standardmaessig auf dieselbe Datei.

3. Pruefen:

   ```bash
   sudo docker compose --profile prod ps          # alle "healthy"
   sudo docker logs zerostress-api | head -20     # Migrationen, Haertung, Consent-Adressen
   curl -s 127.0.0.1:3001/health
   ```

## Update

```bash
cd /opt/zerostress/app
sudo -u zerostress git pull --ff-only
sudo docker compose --env-file /etc/zerostress/zerostress.env --profile prod up -d --build
sudo docker image prune -f
```

Migrationen laufen beim Start der API automatisch. Volumes
(`postgres_data`, `redis_data`, `api_data`) bleiben erhalten; nie
`docker compose down -v` auf dem Server.

## Hinter einem TLS-abfangenden Proxy bauen

Braucht `npm` beim Bau eine eigene Zertifizierungsstelle, wird sie nur
fuer den Bau uebergeben und landet nicht im Image:

```bash
docker build --secret id=ca,src=/pfad/zur/ca.crt --target api -t zerostress-api .
```

## Sicherung, Ueberwachung, Notfall

Siehe [operations-runbook.md](operations-runbook.md). Die Skripte unter
`deploy/` arbeiten mit beiden Varianten (Container und systemd).


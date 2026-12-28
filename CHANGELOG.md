# Changelog

Alle nennenswerten Aenderungen an ZeroStress Cockpit. Format angelehnt an
"Keep a Changelog"; bis zur ersten Beta gibt es nur den Abschnitt
"Unreleased". Aeltere Schritte stehen in der Git-Historie.

## Unreleased

### Korrigiert

- SharePoint: Websites, fuer die der Nutzungsbericht die Null-GUID als
  Site-Id liefert (Systemwebsites, verschleierte Berichte), bekommen eine
  eindeutige Zeilen-Id (URL, sonst Position). Vorher doppelte React-Keys
  in der Websitetabelle.

### Sicherheit

- Alle `npm audit`-Hinweise geschlossen (0 offen): bullmq 6 (cron-parser und
  semver mit DoS-Luecken), hono 4.13.28, semver 7.8.6, aktuelles esbuild fuer
  drizzle-kit (Override, weil auch die neueste drizzle-kit-Version noch das
  alte esbuild mitbringt). Die API fuehrt bullmq jetzt als eigene
  Abhaengigkeit. CI schlaegt ab mittlerer Schwere an, auch fuer
  Entwicklungswerkzeuge; Dependabot schlaegt Updates woechentlich und
  Sicherheitsupdates sofort als Pull Request vor.

- Deaktivieren eines Teammitglieds beendet zusaetzlich sofort alle seine
  Konsolen-Sitzungen.

- Abhaengigkeiten auf aktuelle Hauptversionen: Next.js 16 mit React 19,
  zod 4, drizzle-orm 0.45, drizzle-kit 0.31, msal-node 7, @hono/node-server 2,
  @hono/zod-validator 0.9, vitest 5. Behebt die kritischen und hohen
  `npm audit`-Treffer (u. a. Next.js, cross-spawn, vitest, zod, drizzle-orm,
  postcss). Offen: mittlere Treffer in drizzle-kit (nur Entwicklung).
- GUID-Pruefung der API tolerant fuer Microsoft-IDs: zod 4 prueft `.uuid()`
  streng nach RFC und lehnt manche Microsoft-GUIDs ab; jetzt `.guid()`.
- Detailseiten lesen `params` als Promise (Next 16).

- AVD: Run Command und Start/Stopp nehmen die VM aus ARM ueber Hostpool und
  Host statt aus dem Browser; Hostpool-Ids werden geprueft. Vorher konnte
  ein manipulierter Aufruf ein SYSTEM-Skript auf jeder VM des Abos starten.
- Fehlgeschlagene Konsolen-Anmeldungen: bekannte Konten im Audit, alle
  Versuche in `login_attempts` (nur Hashes, 90 Tage). Optional
  `LOGIN_REQUIRE_MFA=true` (amr-Claim).

- Jobs: Lesen, Freigeben, Abbrechen und Anzeigen versiegelter Ergebnisse
  pruefen jetzt Tenant und MSP; fremde Job-Ids antworten mit 404 (vorher
  konnte ein Techniker Jobs anderer Tenants lesen und freigeben). MCP prueft
  zusaetzlich die Tenant-Sichtbarkeit. Routen-Test mit Gegenprobe.
- Graph-, Defender- und ARM-Client senden ein Token nur noch an den eigenen
  Host (bei Defender auch an die regionalen Microsoft-Hosts). Vorher konnte
  ein manipulierter `pageToken` das Token eines Kundentenants an einen
  fremden Server schicken.
- Passwort-Reset: temporaeres Passwort mit kryptografischem Zufall, nur
  noch versiegelt im Job-Ergebnis (Anzeige mit Begruendung und Audit);
  ohne `RESULT_ENCRYPTION_KEY` wird nicht zurueckgesetzt. Klartext aus
  aelteren Reset-Jobs entfernt die API beim Start.
- Audit-Seite zeigt nur noch den Tenant aus der URL (vorher das ganze
  MSP-Audit, auch fuer eingeschraenkte Techniker); Filter Ergebnis und Suche
  wirken, Blaettern ueber Keyset-Cursor, `limit` hoechstens 200.
- Job abbrechen entfernt eingereihte Jobs aus der Queue, der Worker fuehrt
  abgebrochene Jobs nicht mehr aus, laufende Jobs werden ehrlich abgelehnt;
  Abbruch steht im Audit (`job.cancel`).
- Tenant-Routen (Detail, Consent, Verbindungstest, Nur-Lesen, Entfernen)
  pruefen die Sichtbarkeit je Techniker und ignorieren entfernte Tenants.

### Hinzugefuegt

- Sicherheitsstandard fuer alle Kunden (Seite **Sicherheitsstandard**,
  Katalog SEC-BASELINE-KMU 1.1 mit 47 Massnahmen): Stand je Massnahme aus
  den Best-Practice-Checks oder aus Bestaetigungen mit Gueltigkeit und
  Audit, Erfuellungsgrad Basis/Erweitert, Uebersicht ueber alle Kunden,
  druckbarer Nachweis-Bericht, Register als CSV (Admins, Anwendungen,
  Geraete). Neue Checks `edr-coverage` und `laps-enabled`. Tabelle
  `standard_attestations` (Migration 0001). CSV-Export aller Tabellen gegen
  Formel-Injektion geschuetzt. CI fuehrt die Postgres-Integrationstests aus.

- Betrieb (`deploy/`): naechtliche Sicherung mit geprueftem pg_dump und
  restic (verschluesselt, ausserhalb des Servers, 30 Tage taeglich, 13 Monate
  monatlich), monatlicher Wiederherstellungstest in eine Testdatenbank mit
  Protokoll, Ueberwachung alle 5 Minuten (API, Web, Container, Speicher,
  TLS-Zertifikat, Alter von Sicherung und Test) mit Alarm an Teams, Slack
  oder ntfy, Entprellung und Entwarnung; systemd-Units. Betriebshandbuch
  mit Update, Wiederherstellung, Notfall und Meldewegen:
  `docs/setup/operations-runbook.md`.

- Best Practices um Basisanforderungen erweitert (Katalog SEC-BASELINE-KMU):
  Konten ohne MFA (namentlich), Ausnahmen der MFA-Richtlinie, Admin-Rollen
  auf Konten mit Postfach, phishing-resistente Anmeldung fuer Admins,
  Verschluesselung von Windows- und Mac-Geraeten, BitLocker-Schluessel in
  Entra, Defender-Echtzeitschutz je Geraet, Bildschirmsperre (neue
  Haertungskontrolle `screen-lock-5min`, Skript ZSC-hardening 1.1.0),
  Absicherung von iOS/Android, SPF/DKIM/DMARC fuer alle Maildomains (DMARC
  mit Berichtsadresse), Mailfilter per MX und Weiterleitung je Postfach.
  Neuer Provider `BaselineFactsProvider`. Faellt eine Quelle aus, meldet
  nur der betroffene Check "nicht pruefbar".

- Lizenzuebersicht unterscheidet gekauft, Testversion und kostenlos:
  virale Kontingente (ab 10000 Einheiten, z. B. SPZA_IW) und Testversionen
  zaehlen nicht mehr als gekauft. "Gesperrt"/"Kulanz" nur bei tatsaechlich
  betroffenen Einheiten (nicht wegen eines alten, ersetzten Vertrags);
  abgelaufene Testversion mit Zuweisungen gilt nicht als "mehr vergeben
  als gekauft". "Gesperrt" nur, wenn Benutzer auf gesperrte Einheiten
  angewiesen sind. Frontier-Programm (MICROSOFT_AGENT_FRONTIER_NO_TEAMS) als
  kostenlos. Windows-365-SKUs mit lesbarem Namen.

- Skriptansicht im Geraet neu: Bibliothek nach Kategorien (Updates, Software,
  System, Sicherheit, Hardware) mit Kennzeichnung "nur lesend/veraendert",
  personenbezogen und ueblicher Dauer; letzter Check-in des Geraets; Verlauf
  aller Laeufe als Tabelle (Status, Dauer, wer, Kurzergebnis); Detail mit
  Reitern Ergebnis, Rohausgabe (kopieren, herunterladen), Ablauf
  (angefordert bis in Graph sichtbar) und Vergleich mit dem vorigen Lauf
  (ohne Zeitangaben). Wartende Laeufe erklaeren, worauf sie warten.
  Intune-Zustand und unbekannte Ergebnisse als Tabelle statt rohem JSON.

- Lizenzuebersicht (Seite **Lizenzen**): je Kunde gekauft/vergeben/frei,
  Verlaengerung und Status der Vertraege, Testversionen, Kulanz/Sperre,
  Lizenzen an deaktivierten oder 90 Tage inaktiven Konten, Zuweisungsfehler;
  Tab "Alle Kunden" mit Handlungsbedarf zuerst. Neue Endpunkte
  `GET /tenants/:id/licenses/overview` und `GET /licenses`. Graph:
  `Organization.Read.All`, `User.Read.All`, optional `AuditLog.Read.All`.
- SKU-Namen korrigiert und erweitert (u. a. ENTERPRISEPACK ist Office 365 E3,
  nicht Microsoft 365 E3); Generator fuer Microsofts vollstaendige Liste.

- CI (GitHub Actions): Typpruefung, Tests mit Redis, Build von API und Web,
  `npm audit` (Produktion, ab hoch) und Bau beider Container bei jedem Push.

- Container fuer API und Web (`Dockerfile`, Compose-Profil `prod`): ohne
  Root, schreibgeschuetzt, nur 127.0.0.1, Host-Netz fuer die Managed
  Identity von Azure Arc; die API wendet beim Start Migrationen und die
  Audit-Haertung an. Keine Secrets im Image. Anleitung:
  `docs/setup/container-deployment.md`.
- Schrift Inter lokal aus dem npm-Paket statt von Google Fonts (Build ohne
  Internetabruf, kein Drittanbieter-Abruf).

- Versionierte Datenbank-Migrationen (`apps/api/drizzle`, `npm run db:migrate`,
  `npm run db:generate`). Fuer den Server statt `db:push`; bestehende, per
  push angelegte Datenbanken werden beim ersten Lauf uebernommen.

- API-Start meldet die Consent-Adressen (Rueckruf und Weiterleitung) und
  warnt, wenn sie noch auf den alten Web-Port 3000 zeigen.

- Hinweise "Berechtigung fehlt" zeigen auch in der kompakten Form die
  technischen Details (Graph-Fehlermeldung), damit sich fehlender Consent
  von anderen 403-Ursachen unterscheiden laesst.

- `scripts/deploy-local.ps1`: lokales Deployment in einem Durchlauf
  (Voraussetzungen, `.env.local` pruefen und korrigieren, Compose, Build,
  `db:push`, Aufraeumen alter Images und Caches, optional Start).

- Geraeteansicht: Windows-Patch-Stand als Badge im Kopf (aktuell, n Updates
  zurueck, Release ohne Updates, Vorab-Build), fuehrt zur Updates-Seite.
  Neuer Endpunkt `GET /tenants/:id/devices/:deviceId/patch`.
- Patch-Stand: neuer Status "Vorab-Build" fuer Builds, die neuer als jedes
  Release im Katalog sind (Insider). Sie galten vorher als "Release ohne
  Updates" und zaehlen jetzt weder als aktuell noch als veraltet. Ohne
  Katalog zeigt die Release-Tabelle "nicht beurteilbar" statt "nein".

- Windows-Updates (neue Seite **Updates**): Patch-Stand je Geraet und Kunde
  gegen den Microsoft-Katalog (aktuell, ein oder mehrere Updates zurueck,
  Release ohne Updates), Uebersicht aller Kunden, Update-Ringe und
  Feature-/Qualitaets-/Treiberrichtlinien. Jobs mit Vorschau: Release
  festhalten oder im Pilot freigeben (Pilotgruppen automatisch aus der
  Standard-Richtlinie ausgeschlossen, gestaffelte Verteilung), Ring
  pausieren und fortsetzen, Treiberrichtlinien Pilot/Breit einrichten,
  Treiber freigeben/ablehnen/zurueckstellen. Treiber-Posteingang ueber alle
  Kunden mit Vorschlag "Breit freigeben" nach Wartezeit. Die Konsole
  schreibt nur in eigene Richtlinien (ZSC-) und nie, wenn Autopatch die
  jeweilige Art steuert. Neue Best-Practice-Checks; neue Berechtigung
  `WindowsUpdates.Read.All` (Consent erneuern).

- Sammelaktionen auf Geraeten: Auswahl in der Geraeteliste (nur
  Intune-verwaltete, auch ueber alle gefilterten Seiten), dann
  Synchronisieren, Defender-Schnellscan oder Neustart als ein Job
  `device.bulk-action` mit Vorschau und Ergebnis je Geraet (hoechstens 50).
- AVD-Sammelaktion `avd.bulk-host-action` (starten, stoppen, Drain an/aus)
  mit einer Vorschau fuer alle Hosts und Ergebnis je Host statt vieler
  Einzeljobs; zaehlt fuer das Vier-Augen-Prinzip als Mehrfachziel.
- Jobs-Seite: "Job abbrechen" mit Rueckfrage, Vorschau als vorher/nachher
  statt JSON, Escape schliesst, Fokus im Detailbereich.
- Befehlspalette (Cmd+K) findet Tenants ueber Name und Domain und kennt alle
  Bereiche der Konsole.

- Nur-Lese-Betrieb: je Tenant (Tenants > "Auf Nur-Lesen stellen", Owner,
  Begruendung, Audit `tenant.access-mode`) und fuer die ganze Konsole
  (`CONSOLE_READ_ONLY=true`). Die JobQueue sperrt schreibende Jobs beim
  Anlegen, Freigeben und Ausfuehren; abgelehnte Versuche stehen im Audit.
  Zuruecknehmen (Admin auf Zeit entziehen, Neustart abbrechen, Monitor und
  Haertung ausschalten) und das Einsammeln von Exchange-Daten bleiben
  erlaubt. Banner in der Oberflaeche. Anleitung mit Berechtigungen einer
  Nur-Lese-App: `docs/setup/read-only-mode.md`.
- Anleitung fuer den Betrieb auf eigenem Server nur ueber NetBird:
  `docs/setup/netbird-server.md` (Zugriffsrichtlinien, ufw, Caddy mit
  DNS-01 oder interner CA, systemd, Key Vault ueber Azure Arc, Sicherung,
  Updates, Pruefliste). Neue Variable `API_HOST`.

- Geraete-Haertung: Bibliotheksskript `ZSC-hardening` (26 nur lesende
  Kontrollen aus der Microsoft-Sicherheitsbaseline-Dokumentation, ohne
  CIS-Texte) mit taeglicher Intune-Zuweisung auf alle Geraete (Jobs
  `tenant.hardening-enable/-disable` mit Vorschau). Auswertung unter
  Sicherheit > Baselines mit gewichtetem Erfuellungsgrad, Kontrollen nach
  offenen Geraeten und schwaechsten Geraeten; neuer Best-Practice-Check
  `device-hardening`. Remediation-Provider kann jetzt auch taegliche
  Zeitplaene setzen.

- Sicherheit > Baselines: Intune-Sicherheitsbaselines (neues und aelteres
  Format) und Compliance-Richtlinien je Tenant mit Zuweisung und
  Geraetestatus. Neue Best-Practice-Checks: Windows-, Defender-, Edge- und
  M365-Apps-Baseline zugewiesen, Abweichungen von Baselines,
  Windows-Compliance-Richtlinie, Anteil nicht konformer Geraete,
  Anmeldehaeufigkeit fuer Administratoren, Geraetecode-Fluss blockiert,
  Tenant-Erstellung durch Benutzer, SharePoint ohne anonyme Links (neue
  Berechtigung `SharePointTenantSettings.Read.All`), automatische
  Weiterleitung nach extern. Katalog aus Microsoft-Dokumentation, ohne
  CIS-Texte (Lizenz).

- Geraete-Monitor: Bibliotheksskript `ZSC-monitor` mit stuendlicher
  Intune-Zuweisung auf alle Geraete (Alerts > Geraete-Monitor, Jobs
  `tenant.monitor-enable/-disable`), Auswertung im Alert-Takt mit Regeln
  fuer Lebenszeichen, Speicher, Dienste, Fehlerereignisse, Zertifikate,
  Neustart faellig und Defender; Schwellen unter Einstellungen >
  Betriebs-Alerts.

- Geraete: Neustart mit Vorwarnung (`device.restart-prompt`) mit Frist,
  Verschiebungen und Benutzertext; Dialog auf dem Geraet mit "Jetzt neu
  starten" und "Spaeter", erzwungener Neustart zur Frist nur, wenn das
  Geraet seitdem nicht neu gestartet wurde; `device.restart-cancel` nimmt
  alles zurueck. Vorschau, Begruendung, Audit.

- Geraete: Deinstallieren ohne winget (Job `device.app-uninstall`) fuer
  Software ohne winget-Id: Registry-Eintrag mit exaktem Anzeigenamen,
  stille Schalter fuer MSI, QuietUninstallString, Inno Setup, NSIS und
  InstallShield, Store-/MSIX-Pakete per Remove-AppxPackage fuer alle
  Benutzer; unbekannte Deinstaller werden nicht blind gestartet, Argumente
  lassen sich im Dialog nachreichen. Vorschau, Audit, Ergebnis mit
  Methode, Befehl und Exit-Code.

- Anleitung `docs/setup/production-hardening.md`: getrennte
  App-Registrierungen fuer Login und Kundentenants, Zuweisung erforderlich,
  Conditional Access mit phishing-resistenter MFA, Caddy als Reverse Proxy
  unter einem Host, Datenbank und Secrets, Checkliste vor dem Freischalten.
  Optionale eigene Login-Registrierung ueber `ENTRA_LOGIN_CLIENT_ID`,
  `ENTRA_LOGIN_CLIENT_SECRET` und `NEXT_PUBLIC_ENTRA_LOGIN_CLIENT_ID`.

- Audit-Log mit Hash-Kette je MSP (Vorgaenger- und Eintragshash, Sperre je
  MSP beim Schreiben), "Kette pruefen" auf der Audit-Seite fuer Owner;
  `npm run db:harden` legt Trigger gegen UPDATE, DELETE und TRUNCATE auf
  `audit_entries` an. Braucht `npm run db:push`.
- Secrets aus Azure Key Vault ueber Managed Identity (`KEY_VAULT_URL`);
  App-Anmeldung an Entra mit Zertifikat statt Client-Secret
  (`ENTRA_CLIENT_CERTIFICATE_PEM` oder `_PATH`, client_assertion fuer den
  Login, MSAL mit Zertifikat fuer app-only-Tokens).

- Sicherheits-Header und CSP fuer API und Web (HSTS in Produktion),
  Rate-Limits je Minute fuer Login, Worker, MCP, Freigaben und die
  uebrige API mit 429 und Retry-After, Groessenlimits 1 MB fuer JSON und
  4 GB fuer Uploads; `TRUST_PROXY` fuer die Client-IP hinter einem Proxy.

- Weiterleitungs-Scan: nimmt die Postfachliste aus den Daten des
  Exchange-Workers oder aus dem Verzeichnis (Mitglieder mit
  Exchange-Plan), wenn der Nutzungsbericht Namen verbirgt; vorher
  "0 Postfaecher geprueft". Quelle steht im Ergebnis, die Oberflaeche
  nennt die Einstellung im Admin Center.
- winget-Katalog: Aliasse fuer abweichende Anzeigenamen (Adobe Acrobat
  (64-bit), Logi Options+, Store-Paketnamen), neue Eintraege 1Password,
  NanaZip, Logi Options+, Advanced IP Scanner, WhatsApp; kurze Namen wie
  "Git" treffen nur als ganzes Wort, der laengste passende Name gewinnt.
- Software-Tab: Laufzeitkomponenten (Visual C++, .NET, WebView2 und
  aehnliche) aus dem winget-Inventar stehen eingeklappt und ohne
  Deinstallieren-Knopf; im Basis-Set werden sie nicht zum Installieren
  angeboten.
- Jobs im Hintergrund: laufende Jobs lassen sich aus dem Dialog mit "Im
  Hintergrund weiterlaufen" loslassen; eine Leiste oben rechts zeigt
  Laufzeit und Ergebnis mit Link auf den Job, Fehler bleiben stehen,
  Erfolge blenden sich aus. Bei nicht sichtbarem Tab zusaetzlich eine
  Browser-Benachrichtigung (nach Zustimmung). Der Stand ueberlebt
  Seitenwechsel innerhalb des Tabs.
- Skriptergebnis: Zeitkette Anstoss, Meldung des Geraets, Sichtbarkeit in
  Graph (`observedAt`), damit der Verzug der Intune-Berichte messbar ist.
- Betriebs-Alerts (Einstellungen, nur Owner, Standard aus): veraltete
  Software laut winget-Katalog ab N Geraeten, Postfach ab N Prozent der
  Sendesperre (ab 100 Prozent hoch), laufende Azure-VMs ausserhalb der
  Arbeitszeit (Zeitfenster, Zeitzone, Wochenende, Ausnahme fuer
  Sitzungshosts und Tag). Auswertung im Alert-Takt hoechstens stuendlich
  je Tenant, sofort ueber "Jetzt auswerten"; gleiche Liste und Mail wie
  die Anmelde-Alerts.
- Tenant-Sichtbarkeit je Konto: Owner sehen alle Tenants, Engineer und
  Nur-lesen nur zugewiesene (Einstellungen > Team, nur Owner, Audit
  `team.update`). Gilt fuer Tenantliste, Tenantwechsel (fremder Tenant:
  404), Dashboard, MCP-Server und Rollouts. Letzter Owner und eigenes
  Konto geschuetzt. Tabelle `msp_user_tenants`, `npm run db:push`.
- Worker-Token je MSP: Einstellungen > Worker-Token legt Token fuer Build-
  und Exchange-Worker an (Klartext einmalig, Hash in `worker_tokens`,
  Widerruf, letzte Nutzung, Audit `worker-token.create` und
  `worker-token.revoke`). Auftraege sind an den MSP des Tokens gebunden;
  `WORKER_TOKEN` aus der Umgebung gilt nur noch bei genau einem MSP.
  Tabelle `worker_tokens`, `npm run db:push`.
- Vier-Augen-Prinzip: MSP-Einstellungen (Seite Einstellungen, nur Owner)
  mit Schwelle an betroffenen Objekten und Liste von Jobtypen; betroffene
  Jobs brauchen eine zweite Freigabe durch eine andere Person (Status
  "Zweite Freigabe noetig", Vorschau vier Stunden gueltig, beide
  Freigaben im Audit). Standard aus.
- Software (neue Seite): alle von Intune erkannten Programme des Tenants
  mit Versionen und Geraetezahl (Snapshot `software`), Abgleich mit dem
  winget-Katalog (eigene Pakete, Basis-Set, Versionscache) mit Stand
  aktuell/veraltet, Sammelaktion Aktualisieren/Deinstallieren auf bis zu
  25 Geraete je Job (`device.winget-bulk`, Vorschau je Geraet, Ergebnis je
  Geraet), Sperrliste je MSP mit Alert "Gesperrte Software" nach jedem
  Sync.
- Geraete: Skript `winget-inventory` liefert die winget-Ids installierter
  Software; der Tab Software ordnet sie den Zeilen zu und bietet je Zeile
  **Deinstallieren** per winget (Job `device.winget-install`, Modus
  uninstall) mit Vorschau und Audit; nicht zuordenbare Ids stehen in einem
  eigenen Abschnitt mit Deinstallieren-Knopf.
- Azure VMs: Seite mit Bestand aller Subscriptions (Zustand, Groesse,
  Image, AVD-Kennzeichen), Detailseite (Netzwerk, Datentraeger,
  Eigenschaften), Jobs Start, Stop (deallocate), Neustart, Groesse aendern
  mit Kostenvergleich; Bereitstellung aus versionierten ARM-Vorlagen
  (erste Vorlage windows-vm mit Trusted Launch und Entra-Join) mit
  ARM-Validierung und Kostenschaetzung in der Vorschau und versiegeltem
  Administratorpasswort im Ergebnis.
- Exchange: Worker `apps/worker-exchange` (Exchange Online PowerShell,
  app-only mit Zertifikat) sammelt Postfachdaten je Tenant (Kontingente,
  Weiterleitung auf Postfachebene, Vollzugriff, Senden als, Archiv,
  Beweissicherung, Outbound-Spam-Einstellung) und fuehrt Aenderungen als
  Jobs mit Vorschau aus: Kontingent, Weiterleitung, Vollzugriff, Senden
  als, Archiv aktivieren, Postfachtyp, Beweissicherung. Auftraege in
  `exchange_jobs`, Endpunkte `/worker/exchange`, Panel auf der Exchange-
  Seite und Abschnitt im Postfachdetail.
- Geraete: Tab Software ordnet Inventarzeilen dem winget-Katalog zu
  (eigene Pakete, Basis-Set); Job `device.winget-install` installiert oder
  aktualisiert ein Paket per winget auf dem Geraet (Einmalskript mit
  eingebetteter Id, Vorschau, Audit); "Als Paket anlegen" oeffnet den
  Katalog mit vorbelegter Id; Installation aus dem Basis-Set je Geraet.
- Geraete und Netzwerk: Verbindungsanalyse aus Defender Advanced Hunting
  (Tab Verbindungen je Geraet, Kommunikation der Clients extern/intern
  tenantweit) mit Host, Ports, Prozessen, Richtung und Geraetezahl.
- Netzwerk: Regelvorschlag fuer ausgehende Firewall-Regeln aus den externen
  Zielen, abgeglichen gegen die Microsoft-365-Endpunktliste (Kategorie,
  erforderlich) und bekannte Hersteller, mit Geraetezahl, Ports, Prozessen
  und CSV-Export.
- Roadmap: Azure-VMs verwalten und aus Vorlagen bereitstellen.
- Apps: winget als Installerquelle. Pakete vom Typ winget loesen ihr
  Manifest aus microsoft/winget-pkgs auf (Basis-Set, Blaettern nach
  Herausgeber, Id von Hand), der Worker laedt den Installer vom Hersteller,
  prueft den Hash und baut ein Win32-Paket mit PSADT-Wrapper. Taegliche
  Versionspruefung mit Hinweis im Paketdetail und "Neue Version anlegen".
  Neuer Typ store fuer Microsoft-Store-Produkt-Ids (bisheriges Verhalten).
- Exchange: Postfachdetail (Exchange > Postfach) mit Kennzahlen aus dem
  Bericht, Abwesenheit, Zeitzone, Aliassen und Posteingangsregeln live aus
  Graph; Jobs Abwesenheit setzen/ausschalten, Weiterleitungsregel anlegen,
  Regel aktivieren/deaktivieren/loeschen mit Vorschau, Warnung bei
  externen Zielen und Audit; Weiterleitungs-Scan ueber alle Postfaecher
  per $batch. Plan fuer den Exchange-Worker (Kontingente, Berechtigungen,
  Weiterleitung auf Postfachebene) in docs/implementation.
- Apps: Windows-Build-Worker (`apps/worker-windows`) mit Auftragsqueue
  `build_jobs`, Worker-Endpunkten unter `/worker` (Bearer `WORKER_TOKEN`),
  PSAppDeployToolkit-v4-Wrapper aus Manifest und Registry-Marker,
  `IntuneWinAppUtil.exe`, Artefakt-Upload mit Hashpruefung, Build-Liste im
  Paketdetail. PSADT-Pakete behalten den Wrapper als Intune-Kommandozeile,
  auch wenn Installer-Parameter gesetzt sind.
- Apps: Upload-Pipeline fuer Win32-Pakete nach Intune als Job
  `apps.publish` (App anlegen, Content-Version, Blob-Bloecke, Commit,
  Content-Version festschreiben) und Rollout eines Katalogpakets auf
  mehrere Tenants mit Vorschau, Freigabe und Status je Tenant.
- Apps: `.intunewin`-Leser fuer `Detection.xml` und die innere Nutzlast.
- API: Schema-Pruefung beim Start und in `GET /health`; fehlende Tabellen
  oder Spalten werden als Problemtyp `schema-outdated` mit Hinweis auf
  `npm run db:push` gemeldet statt als roher Postgres-Fehler.
- Gruppen: Jobs zum Hinzufuegen und Entfernen von Mitgliedern und
  Besitzern mit Vorschau und Audit; Entfernen direkt aus der Benutzerseite.
- Apps: Paketkatalog mit typisiertem Manifest, Artefaktspeicher (lokal
  oder Azure Blob EU) und Katalog-UI (Stufe C1).
- Lokale Adminrechte auf Zeit (Vergabe und Entzug als Jobs) und
  Batteriezustand-Skript.
- SharePoint- und OneDrive-Freigabeuebersicht, Alerts-Spalte im Dashboard.
- TeamViewer: Remote-Sitzung aus dem Geraetedetail mit Begruendung und
  Audit.
- MCP-Server ueber die Konsolen-Dienste.
- Anmelde-Anomalien als Alerts mit festem Regelsatz, Liste in der App und
  optionaler Mail.
- Skript fuer lokale Administratoren mit versiegeltem, auditiertem Ergebnis.
- Apps-Modul Stufen A und B: Intune-App-Bestand, Installationsstatus,
  Zuweisungen als Jobs, Bereitstellungsgruppen.
- Best-Practice-Pruefungen je Tenant inklusive SPF/DKIM/DMARC per DNS.
- Exchange-Seite mit Postfachnutzung, Kontingenten und Mailvolumen.
- Gruppenmodul mit Besitzer- und Gastkennzeichen.
- Tenant-Entfernung mit getippter Bestaetigung.
- Skriptbibliothek mit Intune-Remediation-Laeufen (R1) und Azure Run
  Command fuer AVD-Sitzungshosts (R2); Skripte fuer Updatestatus,
  Systeminfo, winget-Updates, Netzwerk, Speicher.
- Bestands-Snapshot je Tenant mit Hintergrundabgleich.
- BitLocker- und LAPS-Wiederherstellung mit begruendetem, auditiertem
  Aufdecken.
- Sicherheitsuebersicht, CVE-Detail mit oeffentlicher Anreicherung und
  KI-Erklaerung, Geraetemodul aus Intune und Defender.

### Geaendert

- AVD: Start, Stopp und Drain einzelner Hosts zeigen die Vorschau und
  verlangen die Freigabe (gemeinsamer Job-Dialog); Drain, Trennen und
  Abmelden haben jetzt eine Vorschau, Abmelden warnt vor Datenverlust.
- Teilergebnisse von Sammelaktionen bleiben im Job erhalten und stehen im
  Audit als "partial" (vorher gingen die Einzelheiten verloren).
- Zuordnung der Geraete-Software zu winget, Katalog und Sperrliste laeuft im
  Backend (`packages/core/src/apps/device-software.ts`); die Oberflaeche
  zeigt gesperrte Software an. Exakte Katalognamen gewinnen vor Teiltreffern
  ("Logitech Options" ist nicht "Logi Options+").
- "Deinstallieren" erscheint nicht mehr bei Defender-Zeilen, deren
  vereinfachter Name keinem Registry-Eintrag entspricht.
- Joblisten serverseitig gefiltert (Typ, Typ-Praefix, Geraet, Benutzer,
  App, Skript, Gruppe, Paket; `limit` hoechstens 200). Job-Historien je
  Geraet, Benutzer und App zeigen damit auch aeltere Jobs; jede Ansicht hat
  einen eigenen Cache-Schluessel und fragt nur nach, solange ein Job laeuft.
- Job-Benachrichtigungen fragen wartende Freigaben nur noch alle 20 s ab,
  hoeren bei 404/403 auf und behalten den Tenant beim Tenant-Wechsel.
- Paketseite fragt bei Entwuerfen nicht mehr endlos nach; Bereitstellungen
  eines abgebrochenen oder fehlgeschlagenen Jobs zeigen "fehlgeschlagen"
  statt "ausstehend".
- AVD: Kennzahlen je Hostpool kommen mit der Liste bzw. der Hostliste;
  keine Abfrage je Karte und Takt mehr, die Detailseite laedt Pool und
  Hosts mit zwei ARM-Aufrufen.
- Dashboards je Tenant werden 5 Minuten zwischengespeichert (danach bis 30
  Minuten alter Stand mit Erneuerung im Hintergrund); "Aktualisieren" holt
  einen frischen Stand.
- Unbekannte Geraete-Ids loesen hoechstens alle 5 Minuten einen Abgleich
  aus; winget-Versionen laedt die Software-Seite im Hintergrund nach.
- Sammelaktion winget: ein API-Aufruf fuer alle Versionen, vorgewaehlt
  werden beim Aktualisieren nur veraltete Installationen.
- Sicherheitslage nennt fehlende Rechte, Drosselung und Zeitueberschreitung
  statt pauschal "nicht in Defender". Ein erledigter Alert geht wieder auf,
  wenn derselbe Befund danach erneut auftritt; der Schweregrad steigt mit.
- Gedrosselte Teilanfragen in `$batch` werden wiederholt (bis drei Runden,
  Retry-After): der Weiterleitungs-Scan ueberspringt keine Postfaecher mehr
  still, Gruppen zeigen seltener "Mitglieder: -". Neuer
  `GraphClient.batch()` und `GraphClient.getAllPages()`.
- Vollstaendige Listen statt erster Seite: Gruppen eines Benutzers,
  Besitzer (Sperre "letzter Besitzer"), Defender-Geraete, -Software und
  -Schwachstellen, App-Zuweisungen (wichtig, weil `/assign` alles ersetzt),
  Azure-Abos. Abos mit Zahlungswarnung (Warned, PastDue) werden angezeigt.
- Benutzerliste laedt ohne Suche alle Benutzer (bis 5000, sonst Hinweis);
  Filter, Sortierung und Export wirken auf alle.
- Lizenzen: Anzeige mit Produktname, Herkunft direkt oder ueber Gruppe,
  freie Einheiten im Zuweisungsdialog; Vorschau warnt bei fehlendem
  Nutzungsort und ohne freie Lizenz; "Lizenz entfernen" fuer direkte
  Zuweisungen (geerbte lehnt der Job ab).
- Anmeldungen fuer Dashboard, Sicherheitslage und Alerts werden ueber das
  ganze Zeitfenster gelesen (bis 5000) statt bei 500 abzubrechen; Hinweis,
  wenn mehr da waren.
- Defender: bei mehreren Eintraegen je Geraet gewinnt der aktive, zuletzt
  gesehene. SharePoint zeigt "Tenant verbirgt Namen" nicht mehr ohne
  Grund. Exchange: Rechte, die der Worker nicht gelesen hat, erscheinen als
  "nicht gelesen" statt "niemand"; eine einzelne berechtigte Person wird
  erkannt (PowerShell-5.1-Einzelstring).
- AVD-Hostpools und Azure-VMs werden je Abo parallel gelesen (hoechstens 4).
- App-Zuweisungen behalten ihre Einstellungen (Frist, Benachrichtigung,
  Neustart, Delivery Optimization). Vorher setzte jede Zuweisung einer
  weiteren Gruppe die Einstellungen aller anderen auf Standard zurueck.
- AVD: Aktionen auf einzelnen Hosts (Drain, Sitzungen, Abmelden,
  Nachricht) bauen den ARM-Pfad aus dem Host-Teil von "pool/host"; vorher
  scheiterten sie. Aktive Sitzungen je Hostpool werden gezaehlt.
- Wiederholungen: POST wird nach Zeitueberschreitung oder 5xx nicht mehr
  wiederholt (keine doppelten Objekte oder doppelt laufenden Skripte);
  lesende POSTs ($batch mit GETs, Berichte) schon. Retry-After hoechstens
  120 s mit Streuung, Token je Versuch neu.
- Job-Queue wendet `maxRetries` (nur bei 429), `timeoutSeconds` und
  `concurrencyPerTenant` der Jobdefinition an; Audit nur fuer den letzten
  Versuch. Einheitliche Fehlermeldungen fuer 401/403/404/429/5xx.
- ARM: lang laufende Vorgaenge auch bei 200/201 und reinen
  Location-Antworten (VM-Groesse, Deployment-Pruefung) werden abgewartet;
  leere 200-Antworten fuehren nicht mehr zum erneuten Senden.
- Exchange: ein Auftrag, den kein Worker rechtzeitig uebernimmt, wird
  zurueckgezogen; uebernommene Auftraege melden "Ergebnis offen".
- Win32-Veroeffentlichung entfernt bei einem Fehler die halbfertige App.
- Mitglieder von Verteilerlisten, E-Mail-aktivierten Sicherheitsgruppen und
  synchronisierten Gruppen werden nicht mehr angeboten bzw. vor dem
  Graph-Aufruf abgelehnt.
- Unbestaetigte Jobs verfallen nach 60 statt 10 Minuten; haengende Jobs
  werden nach ihrem Start bewertet.
- `docker-compose.yml`: Postgres und Redis nur noch auf 127.0.0.1
  (Docker umgeht ufw), Postgres-Passwort ueber `POSTGRES_PASSWORD`.
- Abhaengigkeiten: Next.js 14.1.0 auf 14.2.35 (kritische SSRF-Luecke in
  Server Actions), Hono und weitere Pakete per `npm audit fix` ohne
  Versionsbruch. Offen bleiben Luecken, die nur mit Hauptversionen zu
  schliessen sind (Next 15/16, drizzle-orm 0.45, zod 4, msal-node 7).

- KI-Erklaerung zu CVEs: Modell `claude-opus-5-5` mit Aufwand `high` und
  server-seitigem Fallback bei Ablehnung; ungueltiger oder widerrufener
  `ANTHROPIC_API_KEY`, fehlende Rechte, Ratenlimit und Netzwerkfehler
  erscheinen als verstaendliche Meldung statt als rohe API-Antwort.

- Tenants: ein frueher entfernter Tenant wird beim erneuten Hinzufuegen
  reaktiviert (Verbindungstest sofort, Audit `tenant.reactivate`) statt
  mit "already onboarded" abgelehnt zu werden; ist er aktiv, aber dem
  eigenen Konto nicht zugewiesen, sagt die Meldung das.

- Anmeldung: die API tauscht den Authorization Code, prueft das ID-Token
  gegen den Partnertenant und setzt ein httpOnly-Sitzungscookie
  (SameSite=Lax, Secure in Produktion); im Browser liegen keine
  Entra-Tokens mehr. Sitzungen liegen serverseitig in `user_sessions`
  (nur Hash, Laufzeit 12 h, Leerlauf 2 h, `npm run db:push`), Abmelden
  widerruft sie, Anmelden und Abmelden stehen im Audit. Schreibende
  Anfragen brauchen den Header `X-Requested-With` und einen erlaubten
  Origin (CSRF-Schutz). Deaktivierte Konten werden auch mit gueltigem
  Entra-Token abgewiesen. Bearer-Tokens bleiben fuer MCP und andere
  Clients; `/auth/refresh` entfaellt, Sitzungsinfo unter `/auth/me`.
  Web und API muessen same-site laufen (gleicher Host oder Subdomains
  derselben Domain).

- Login-Callback: im Dev-Modus lief der Abschluss durch React StrictMode
  doppelt; der zweite Lauf fand den Code-Verifier nicht mehr und meldete
  "Invalid state or missing code verifier", obwohl die Anmeldung
  durchging. Der Callback laeuft jetzt genau einmal, die Konsolenmeldung
  nennt Origin und Ursache.

- API-Protokoll: Verbindungsfehler zu Redis und Postgres nennen den Code
  (ECONNREFUSED) statt einer leeren Meldung und erscheinen je Quelle
  hoechstens einmal pro Minute statt alle paar Sekunden.

- Vorschau gilt 15 statt 5 Minuten. Laeuft sie vor der Freigabe ab,
  erzeugt die API sie neu und bittet um erneute Pruefung, statt den Job
  mit "Preview has expired" liegen zu lassen; Dialog und Jobs-Seite
  laden den Job dann automatisch nach.

- Build- und Exchange-Protokolle: Zeilen, die der Worker waehrend des Laufs
  gemeldet hat, stehen nach dem Abschluss nicht mehr doppelt; die
  Groessenangabe beim Download entfaellt, wenn sie unbekannt ist.

- Build-Worker: der PSADT-Wrapper wird nach dem Wrapper-Feld des Bauplans
  erzeugt, nicht nach dem Installertyp; winget-Pakete scheiterten mit
  "Install block is only generated for psadt packages".

- Build-Worker: SHA-256 ueber .NET statt `Get-FileHash`; das Cmdlet fehlt
  auf Systemen, die keine Skriptmodule laden. Abschnitt Fehlersuche in
  der README.

- Jobs: "Zielobjekte" zaehlt Geraete, Tenants und Rollout-Groesse aus der
  Nutzlast statt immer 1; der Freigabe-Block heisst nur bei zweiter
  Freigabe "Vier-Augen-Prinzip".

- Worker: Beispielkonfiguration ohne `/api` (die API hat keinen Pfadpraefix),
  Startmeldung mit Konfigpfad und API-Adresse, verstaendlicher Fehler bei
  `/api` am Ende; `allowInsecureHttp` erlaubt plain http zu einer fremden
  Adresse fuer ein Labor ohne TLS, mit Warnung beim Start.

- Worker: `Set-WorkerToken.ps1` und das Einlesen von `worker.token` nutzen
  DPAPI direkt ueber .NET statt `ConvertFrom-SecureString`; auf Systemen,
  auf denen sich das Modul Microsoft.PowerShell.Security nicht laden
  laesst, brach die Einrichtung ab. Bestehende `worker.token`-Dateien
  einmal neu anlegen.

- winget-Skripte: bei genau einer Ausgabezeile oder genau einem Update
  wurde die Liste zum Einzelwert und der Lauf endete mit "[System.String]
  keine Methode GetRange"; die Deinstallation war trotzdem durch, der Job
  meldete aber Fehler.

- Eingabefehler der API (Zod) kommen jetzt als Problem-Details mit Titel
  und Beschreibung; vorher zeigte die Oberflaeche eine leere Fehlerbox.
  Der API-Client zeigt ausserdem nie mehr eine leere Meldung.
- Skript-Ids fuer `device.run-script` und `avd.run-script` werden gegen die
  Bibliothek geprueft statt gegen eine feste Liste; `winget-inventory`
  liess sich deshalb aus dem Tab Skripte nicht starten.

- Audit: `target_id` und `target_display_name` sind jetzt Text statt
  varchar(100/255); Jobs auf Azure-VMs scheiterten am zu langen
  Ressourcenpfad ("value too long for type character varying(100)").
  Braucht `npm run db:push`.
- BitLocker: das Aufdecken sendet die von Graph verlangten Client-Header
  mit; fehlt der Schluessel trotzdem, nennt die Meldung die noetige
  Berechtigung BitLockerKey.Read.All.

- Graph-Client: leere 200-Antworten (z. B. LAPS ohne Eintrag) fuehren nicht
  mehr zu "Unexpected end of JSON input"; der Tab Wiederherstellung zeigt
  dann eine Karte mit Erklaerung statt eines Fehlers.

- Apps: winget-Pakete aus der Zeit vor dem Umbau tragen nicht mehr "Bereit"
  ohne .intunewin; der Rollout lehnt ungebaute Pakete mit klarer Meldung
  ab. Fehlt im winget-Manifest der Apps-und-Features-Eintrag, nutzt der
  Wrapper den Paketnamen als Namensteil fuer die Deinstallation.

- Exchange: verbirgt der Tenant Namen in Berichten (UPN als Hash ohne @),
  bleibt die Postfachzeile ohne Link und die API erklaert statt "UPN
  ungueltig", wo die Einstellung "Anzeigenamen verbergen" sitzt.

- Geraete: das Softwareinventar aus Intune wird ueber Graph beta gelesen
  (v1.0 kennt `detectedApps` nicht; Fehler "Resource not found for the
  segment 'detectedApps'"). Faellt eine Quelle aus, bleibt die andere im
  Tab Software sichtbar, die Karte nennt den Fehler.

- Skripte mit personenbezogener Ausgabe (Lokale Administratoren) werden
  ohne `RESULT_ENCRYPTION_KEY` schon in der Vorschau abgelehnt statt erst
  nach dem Lauf verworfen.

- Apps: Community-winget-Ids werden nicht mehr als Store-App nach Intune
  geschickt (das scheiterte dort); sie brauchen jetzt den Typ winget mit
  Katalogaufloesung. Bestehende winget-Pakete bitte bearbeiten und "Aus
  Katalog laden".

- Geraeteuebersicht: Netzwerkkarte zeigt nur aktive Adapter, Rest
  ausklappbar; Skriptergebnisse in Ausklappbereichen.
- Remediation-Ergebnisse werden per Basislinienvergleich erkannt, mit
  Rueckfall auf den letzten bekannten Zustand.

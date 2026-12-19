# Roadmap bis Release 1.0 (Januar 2027)

Stand: 11.12.2026. Ziel: Anfang Januar laeuft ZeroStress Cockpit produktiv
fuer die eigenen Kunden von ramboeck.IT, auf dem abgesicherten Server, mit
nachgewiesenen Funktionen statt nur gebauten.

## Was "fertig" fuer 1.0 heisst

1.0 ist **intern produktiv**, nicht **verkaufsfertig**. Der Unterschied ist
bewusst:

| | 1.0 intern produktiv (Januar) | Verkauf an andere MSPs (spaeter) |
|---|---|---|
| Nutzer | ramboeck.IT, eigene Kunden | fremde MSPs mit eigenen Kunden |
| Betrieb | ein Server, hinter NetBird | Mandantenfaehigkeit je MSP, Onboarding, Abrechnung |
| Voraussetzungen | Haertung, Betrieb, Live-Test | zusaetzlich Modul-Registry, externer Pentest, Publisher-Verifizierung, AVV, Preismodell |

Kriterien fuer 1.0 (alle muessen erfuellt sein):

1. Keine bekannten kritischen oder hohen Sicherheitsluecken in Abhaengigkeiten.
2. Laeuft auf dem Hetzner-Server hinter NetBird; Zertifikat aus Key Vault,
   kein Secret auf der Platte.
3. Taegliche, verschluesselte Datenbanksicherung mit einmal erfolgreich
   getesteter Wiederherstellung.
4. Testplan gegen echte Tenants durchlaufen: jede schreibende Aktion
   mindestens einmal im eigenen Tenant, Ergebnis im Audit nachvollzogen.
5. Anmeldung nur mit MFA (`LOGIN_REQUIRE_MFA=true`), Audit-Log in der
   Datenbank gegen Aendern und Loeschen gesperrt (`db:harden`).
6. Betriebshandbuch: Start, Update, Sicherung, Wiederherstellung, Notfall
   (Zertifikat sperren, Consent entziehen, Konsole auf Nur-Lesen).

## Zeitplan

```
KW 50  11.-18.12.  R0.9  Haertung        Abhaengigkeiten, CI, Container
KW 51  18.-23.12.  R0.95 Betrieb         Hetzner, Key Vault, Sicherung, Monitoring
KW 52/53 24.12.-1.1.     Probelauf       Konsole nur lesend gegen echte Tenants
KW 1   4.-8.1.     R1.0-RC Live-Test     Testplan, Fehler beheben, Schreiben freischalten
       ca. 11.1.   R1.0  Release         Tag v1.0.0, Tenant fuer Tenant auf Schreiben
danach             R1.1+ Ausbau          Server (Arc), Modul-Registry, Abrechnung ADN
```

### R0.9 Haertung (KW 50) - erledigt 11.12.

| # | Aufgabe | Warum | Ergebnis |
|---|---|---|---|
| 1 | **Erledigt 11.12.:** Hauptversionen: Next.js 14 auf 16 (React 19), drizzle-orm, zod, msal-node, hono, postcss, uuid | `npm audit` meldet u. a. eine kritische Luecke in Next.js 14; nur mit Hauptversion behebbar | `npm audit --omit=dev` ohne kritische/hohe Treffer, alle Tests gruen |
| 2 | CI auf GitHub Actions: Typpruefung, Tests (mit Redis), Web-Build, `npm audit` | Bisher prueft nur der lokale Lauf; ein Push darf nichts kaputt machen, ohne dass es auffaellt | Jeder Push zeigt gruen/rot |
| 3 | Container fuer API und Web (Dockerfile, Compose-Profil `prod`) | Ein Weg fuer lokal und Server; keine Node-Version auf dem Host | `docker compose --profile prod up --build` startet alles; keine Secrets im Image |
| 4 | Schema-Migrationen statt `db:push` fuer den Server | `db:push` fragt interaktiv und kann Daten loeschen | Versionierte Migrationen, Startskript wendet sie an |

### R0.95 Betrieb (KW 51) - Skripte und Handbuch fertig 19.12., Server offen

| # | Aufgabe | Ergebnis |
|---|---|---|
| 1 | Eigene VM bei Hetzner (nicht auf dem BookStack/Ramboflow-Server), NetBird, Firewall nur ausgehend + NetBird | Konsole nur im NetBird-Netz erreichbar, Anleitung `docs/setup/hetzner-deployment.md` durchgespielt und korrigiert |
| 2 | Azure Arc auf der VM, Managed Identity, Key Vault mit Zertifikat | Kein Secret auf der Platte; Zugriff auf Key Vault nur ueber die Identitaet der VM |
| 3 | Produktive App-Registrierung: Umleitungs-URIs der echten Domain, localhost-Eintraege entfernt; separate Login-App | Consent und Anmeldung laufen ueber die Domain |
| 4 | Sicherung: naechtlicher `pg_dump`, verschluesselt, ausserhalb der VM (EU), 30 Tage | Wiederherstellung einmal auf einer leeren DB getestet |
| 5 | Ueberwachung: `/health` von aussen (ueber NetBird), Platz, Zertifikatsablauf, Alert-Mail | Ausfall faellt innerhalb von Minuten auf |
| 6 | Start mit `CONSOLE_READ_ONLY=true` | Ueber die Feiertage kein Schreibzugriff moeglich |

### Zusaetzlich fuer 1.0

| # | Aufgabe | Stand |
|---|---|---|
| 1 | Lizenzuebersicht je Kunde und ueber alle Kunden | erledigt 11.12. |
| 2 | Skriptansicht: Verlauf als Tabelle, Ablaufphasen, Ergebnis-Reiter, Vergleich, Kategorien | erledigt 11.12. |
| 3 | Automatische Checks fuer Basisanforderungen (SEC-BASELINE-KMU) | erledigt 19.12. |

### Probelauf (24.12. bis 1.1.)

Konsole laeuft nur lesend gegen alle echten Kunden. Du nutzt sie im Alltag
und notierst, was falsch, langsam oder umstaendlich ist. Parallel, wenn du
Server-Patching in 1.1 willst: Arc-Agent auf den ersten Kundenservern
installieren (aendert nichts an den Servern selbst).

### R1.0-RC Live-Test (KW 1)

1. Testplan je Modul gegen den eigenen Tenant: jede schreibende Aktion
   einmal ausloesen, Vorschau, Job, Ergebnis und Audit pruefen. Besonders
   die nie live getesteten Teile: Windows-Update-Richtlinien
   (Feature-Profil mit Ausschluss, Treiberfreigabe), Ring-Pause,
   Passwort-Reset mit versiegeltem Ergebnis, AVD-Bulk-Aktionen.
2. Gefundene Fehler beheben; was nicht bis zum Release sicher funktioniert,
   wird fuer 1.0 ausgeblendet statt halb ausgeliefert.
3. `LOGIN_REQUIRE_MFA=true`, `db:harden`, Betriebshandbuch.
4. Release: Tag `v1.0.0`, CHANGELOG-Abschnitt 1.0.0, Tenant fuer Tenant von
   Nur-Lesen auf "Aenderungen erlaubt", eigener Tenant zuerst.

## Nach 1.0

| Release | Inhalt | Voraussetzung |
|---|---|---|
| 1.1 | **Kataloge und Profile** (SEC-BASELINE-KMU, PROFIL-INNO-2027): Zuordnung der Checks, Bestaetigungen je Massnahme, Nachweis-Bericht, Register ORG-01/02 als CSV; vor der Inno-Frist 31.01.2027 | Checks aus 1.0 |
| 1.2 | **Server ueber Azure Arc + Update Manager**: Stufe 1 lesend (Bestand, fehlende Updates, Supportende Server 2016), Stufe 2 Jobs (pruefen, installieren, Wartungsfenster) | Arc-Agent auf Kundenservern, Azure-Abo je Kunde, Rollen auf dem Abo |
| 1.3 | **Modul-Registry** im Code (ADR-003): Navigation, Routen, Jobs, Berechtigungen je Modul aus einem Contract | Voraussetzung fuer Verkauf und fuer neue Module ohne Core-Aenderung |
| 1.4 | **Abrechnung**: Lizenzen gekauft/vergeben/berechnet je Kunde, Daten von ADN | Antwort von ADN zur Schnittstelle; Entscheidung Ramboflow oder Konsole |
| 1.x | Windows 365, Patch-Standard ueber alle Kunden mit Abweichungen, Pilot/Breit fuer Drittanbieter-Apps | nach Bedarf |
| 2.0 | Verkauf an andere MSPs: Mandanten je MSP, Onboarding, externer Pentest, Publisher-Verifizierung, AVV | 1.2 |

## Bewusst nicht in 1.0

- Server-Patching (zu wenig Zeit fuer Bau und Live-Test bis Januar; Arc-Onboarding kann parallel laufen)
- Abrechnung (ADN-Schnittstelle unklar)
- Modul-Registry-Umbau (betrifft viele Dateien, kein Nutzen fuer den Eigenbetrieb)
- Expedite fuer Sicherheitsupdates (Graph-Format undokumentiert)

## Risiken fuer den Termin

| Risiko | Gegenmassnahme |
|---|---|
| Next.js-15-Umstieg bricht mehr als erwartet | Am Anfang von KW 50; wenn bis 16.12. nicht gruen: auf neuesten 14.x-Patch bleiben und die Luecke ueber NetBird-Zugang plus Middleware-Pruefung abfangen, Umstieg in 1.1 |
| Hetzner/Key-Vault-Einrichtung haengt | Anleitung liegt vor; Fallback fuer den Probelauf: Zertifikat als Datei mit Rechten nur fuer den Dienstbenutzer, vor 1.0 auf Key Vault |
| Live-Test findet grundlegende Fehler in einem Modul | Modul fuer 1.0 nur lesend freigeben |
| Feiertage | Probelauf braucht keine Entwicklung; RC-Woche ist die einzige knappe Phase |

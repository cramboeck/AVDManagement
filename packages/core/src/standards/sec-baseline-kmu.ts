/**
 * Katalog SEC-BASELINE-KMU: Sicherheits-Basisanforderungen fuer kleine und
 * mittlere Unternehmen (eigener Katalog von ramboeck.IT, Stand 2026-12-19,
 * ergaenzt um EDR und LAPS).
 *
 * Jede Massnahme nennt die Best-Practice-Checks, die sie automatisch belegen.
 * Massnahmen ohne Checks brauchen eine Bestaetigung je Kunde. Aenderungen am
 * Katalog erhoehen die Version; Bestaetigungen speichern die Version, unter
 * der sie erteilt wurden.
 */

import type { StandardCatalog, StandardMeasure } from '@zerostress/types';

type M = Omit<StandardMeasure, 'hint'> & { hint?: string };

const measures: M[] = [
  // Identitaet
  { id: 'ID-01', area: 'identitaet', level: 'basis', kind: 'massnahme', title: 'MFA fuer alle geschaeftlichen Mail- und Cloudkonten', description: 'Jedes geschaeftliche Mail- und Cloudkonto ist mit einem zweiten Faktor geschuetzt, ohne Ausnahmen fuer einzelne Benutzer.', evidence: 'beleg', checkIds: ['mfa-all-users', 'mfa-registered-users', 'mfa-exclusions'] },
  { id: 'ID-02', area: 'identitaet', level: 'basis', kind: 'massnahme', title: 'MFA fuer Drittanwendungen und Branchenportale', description: 'Alle geschaeftlich genutzten Webportale und SaaS-Anwendungen mit eigenem Login nutzen MFA, sofern angeboten (Branchenportale, Banking, Buchhaltung, CRM).', evidence: 'bestaetigung', checkIds: [], hint: 'Abgleich mit dem Software-Verzeichnis (ORG-02).' },
  { id: 'ID-03', area: 'identitaet', level: 'basis', kind: 'massnahme', title: 'App-Sperre fuer Authenticator-Apps', description: 'Authenticator-Apps sind per Face ID, Fingerabdruck oder PIN gesperrt, soweit die App das anbietet.', evidence: 'bestaetigung', checkIds: [] },
  { id: 'ID-04', area: 'identitaet', level: 'basis', kind: 'massnahme', title: 'Getrennte Admin-Konten und minimale Rechte', description: 'Administrative Rechte liegen nur auf separaten Admin-Konten. Mitarbeiter haben nur die Rechte, die sie fuer ihre Arbeit brauchen.', evidence: 'beleg', checkIds: ['admin-separate-accounts', 'global-admins'] },
  { id: 'ID-05', area: 'identitaet', level: 'erweitert', kind: 'massnahme', title: 'Phishing-resistente Anmeldung fuer Admins (Passkey / FIDO2)', description: 'Administrative Zugaenge nutzen Passkeys oder Hardware-Sicherheitsschluessel statt Push oder SMS.', evidence: 'beleg', checkIds: ['admin-phishing-resistant'] },
  { id: 'ID-06', area: 'identitaet', level: 'basis', kind: 'massnahme', title: 'Passwortmanager fuer alle Mitarbeiter', description: 'Mitarbeiter verwalten Zugangsdaten in einem Passwortmanager, jede Anwendung hat ein eigenes Passwort.', evidence: 'bestaetigung', checkIds: [] },
  { id: 'ID-07', area: 'identitaet', level: 'basis', kind: 'massnahme', title: 'Veraltete Anmeldeverfahren blockiert', description: 'Anmeldungen ohne MFA-Unterstuetzung (Legacy Authentication, z. B. POP/IMAP mit Passwort) sind abgeschaltet.', evidence: 'beleg', checkIds: ['legacy-auth-blocked'] },
  { id: 'ID-08', area: 'identitaet', level: 'basis', kind: 'massnahme', title: 'Eindeutige lokale Admin-Kennwoerter (LAPS)', description: 'Lokale Administratorkonten haben je Geraet ein eigenes, regelmaessig wechselndes Kennwort, das zentral gesichert ist.', evidence: 'beleg', checkIds: ['laps-enabled'] },

  // Geraete
  { id: 'GER-01', area: 'geraete', level: 'basis', kind: 'massnahme', title: 'Geraeteverschluesselung', description: 'Alle geschaeftlich genutzten Computer sind verschluesselt (BitLocker bzw. FileVault), Wiederherstellungsschluessel sind zentral gesichert.', evidence: 'beleg', checkIds: ['device-encryption', 'bitlocker-escrow'] },
  { id: 'GER-02', area: 'geraete', level: 'basis', kind: 'massnahme', title: 'Aktiver Viren- und Endgeraeteschutz', description: 'Auf allen Geraeten laeuft ein aktiver, zentral ueberwachter Virenschutz.', evidence: 'beleg', checkIds: ['antivirus-active'] },
  { id: 'GER-03', area: 'geraete', level: 'basis', kind: 'massnahme', title: 'Automatische Sicherheitsupdates', description: 'Betriebssystem, Browser und Programme bekommen Sicherheitsupdates automatisch.', evidence: 'beleg', checkIds: ['update-ring-present', 'windows-current-cu'] },
  { id: 'GER-04', area: 'geraete', level: 'basis', kind: 'massnahme', title: 'Keine Geraete ohne Herstellerupdates', description: 'Geraete und Betriebssysteme ohne Herstellersupport werden nicht mehr geschaeftlich genutzt.', evidence: 'bestaetigung', checkIds: ['windows-supported-release'], hint: 'Automatisch nur fuer Windows; Mac, iOS und Android von Hand pruefen.' },
  { id: 'GER-05', area: 'geraete', level: 'basis', kind: 'massnahme', title: 'Automatische Bildschirmsperre nach max. 5 Minuten', description: 'Der Bildschirm sperrt sich spaetestens nach fuenf Minuten Inaktivitaet.', evidence: 'beleg', checkIds: ['screen-lock'] },
  { id: 'GER-06', area: 'geraete', level: 'basis', kind: 'massnahme', title: 'Mobilgeraete: Sperre, Fernsperre und Fernloeschung', description: 'Geschaeftlich genutzte Smartphones und Tablets haben eine Geraetesperre und lassen sich aus der Ferne sperren bzw. Firmendaten loeschen.', evidence: 'beleg', checkIds: ['mobile-protection'] },
  { id: 'GER-07', area: 'geraete', level: 'basis', kind: 'massnahme', title: 'App-Sperre fuer geschaeftlich genutzte Messenger', description: 'Messenger wie WhatsApp sind per Bildschirm- bzw. App-Sperre geschuetzt, soweit verfuegbar.', evidence: 'bestaetigung', checkIds: [] },
  { id: 'GER-08', area: 'geraete', level: 'basis', kind: 'massnahme', title: 'Erkennung und Reaktion auf allen Geraeten (EDR)', description: 'Alle Computer sind in eine zentrale Erkennung und Reaktion eingebunden (z. B. Microsoft Defender for Business/Endpoint), damit Angriffe erkannt und Geraete isoliert werden koennen.', evidence: 'beleg', checkIds: ['edr-coverage'] },

  // Mail
  { id: 'MAIL-01', area: 'mail', level: 'basis', kind: 'massnahme', title: 'SPF fuer jede eigene Maildomain', description: 'Gueltiger SPF-Eintrag, der alle legitimen Versandwege abdeckt.', evidence: 'beleg', checkIds: ['spf'] },
  { id: 'MAIL-02', area: 'mail', level: 'basis', kind: 'massnahme', title: 'DKIM fuer jede eigene Maildomain', description: 'Ausgehende Mails werden per DKIM signiert.', evidence: 'beleg', checkIds: ['dkim'] },
  { id: 'MAIL-03', area: 'mail', level: 'basis', kind: 'massnahme', title: 'DMARC mit Berichten, Ziel quarantine/reject', description: 'DMARC-Eintrag mit Berichtsadresse. Nach Auswertung der Berichte von none auf quarantine und dann auf reject umstellen.', evidence: 'beleg', checkIds: ['dmarc'] },
  { id: 'MAIL-04', area: 'mail', level: 'basis', kind: 'massnahme', title: 'Keine automatischen Weiterleitungen nach extern', description: 'Geschaeftliche Mails werden nicht automatisch an private oder externe Konten weitergeleitet. Postfaecher werden regelmaessig auf fremde Regeln und angemeldete Geraete geprueft.', evidence: 'beleg', checkIds: ['external-forwarding', 'mailbox-forwarding'], hint: 'Posteingangsregeln zusaetzlich mit dem Weiterleitungs-Scan (Exchange) pruefen.' },
  { id: 'MAIL-05', area: 'mail', level: 'basis', kind: 'massnahme', title: 'Mail-Filter gegen Spam, Phishing und Schadsoftware', description: 'Ein- und ausgehende Mails laufen ueber einen Filter mit Link- und Anhangspruefung.', evidence: 'beleg', checkIds: ['mx-filter'] },

  // Daten
  { id: 'DAT-01', area: 'daten', level: 'basis', kind: 'massnahme', title: 'Automatische Datensicherung aller Geschaeftsdaten', description: 'Regelmaessige, automatische Sicherung aller Geschaeftsdaten, auch der Cloud-Daten (Mail, OneDrive, SharePoint, Teams).', evidence: 'beleg', checkIds: [], hint: 'Backup-Konfiguration und Jobprotokolle als Nachweis ablegen.' },
  { id: 'DAT-02', area: 'daten', level: 'basis', kind: 'massnahme', title: 'Unveraenderliche bzw. getrennte Sicherungskopie', description: 'Mindestens eine Sicherungskopie ist gegen nachtraegliche Aenderung oder Loeschung geschuetzt (unveraenderlicher Speicher oder vom Netz getrennt).', evidence: 'beleg', checkIds: [] },
  { id: 'DAT-03', area: 'daten', level: 'basis', kind: 'massnahme', title: 'Regelmaessiger Wiederherstellungstest', description: 'Die Wiederherstellung wird regelmaessig getestet und das Ergebnis dokumentiert.', evidence: 'beleg', checkIds: [], hint: 'Protokoll mit Datum und Ergebnis; Gueltigkeit der Bestaetigung z. B. 6 Monate.' },
  { id: 'DAT-04', area: 'daten', level: 'basis', kind: 'regel', title: 'Vertrauliche Daten nur in freigegebenen Loesungen', description: 'Kundendaten und vertrauliche Dokumente werden nur in freigegebenen Cloud-, KI- und Softwareloesungen verarbeitet.', evidence: 'keiner', checkIds: [] },

  // Web
  { id: 'WEB-01', area: 'web', level: 'basis', kind: 'massnahme', title: 'MFA fuer Website / CMS', description: 'Login im Website-Baukasten bzw. CMS ist mit zweitem Faktor geschuetzt, fuer alle Konten.', evidence: 'beleg', checkIds: [] },
  { id: 'WEB-02', area: 'web', level: 'basis', kind: 'massnahme', title: 'MFA fuer Hosting-Anbieter', description: 'Kundenlogin beim Hosting-Anbieter ist mit zweitem Faktor geschuetzt.', evidence: 'beleg', checkIds: [] },
  { id: 'WEB-03', area: 'web', level: 'basis', kind: 'massnahme', title: 'MFA, Transfersperre und Benachrichtigungen bei der Domainverwaltung', description: 'Zugang zur Domainverwaltung mit zweitem Faktor. Transfersperre und Sicherheitsbenachrichtigungen sind aktiv, soweit verfuegbar.', evidence: 'beleg', checkIds: [] },
  { id: 'WEB-04', area: 'web', level: 'basis', kind: 'massnahme', title: 'Datensicherung der Website', description: 'Die Website wird automatisch gesichert, die Wiederherstellung wird getestet.', evidence: 'beleg', checkIds: [] },
  { id: 'WEB-05', area: 'web', level: 'basis', kind: 'regel', title: 'Website pflegen', description: 'Plug-ins und Komponenten aktuell halten, ungenutzte Komponenten und Benutzer entfernen, sicherheitsrelevante Links (z. B. Kundenlogins) regelmaessig pruefen.', evidence: 'keiner', checkIds: [] },

  // Organisation
  { id: 'ORG-01', area: 'organisation', level: 'basis', kind: 'dokument', title: 'Administratorenregister', description: 'Liste aller Personen mit Admin-Rechten in geschaeftlich genutzten Anwendungen, auch bei Drittanbietern und Dienstleistern, mit Name, Anwendung und Art der Rechte. Wird bei jeder Aenderung aktualisiert.', evidence: 'register', checkIds: [], hint: 'Entra-Rollen als CSV exportieren (Register), Drittanbieter ergaenzen.' },
  { id: 'ORG-02', area: 'organisation', level: 'basis', kind: 'dokument', title: 'Software- und Schnittstellenverzeichnis', description: 'Liste aller eingesetzten Programme, Cloud-Dienste und Schnittstellen, besonders derer mit Zugriff auf Kunden- oder Geschaeftsdaten (CRM, Analyse, KI). Neue Anbindungen werden vor dem Einsatz geprueft und freigegeben.', evidence: 'register', checkIds: [], hint: 'Unternehmens-Apps mit Consents als CSV exportieren (Register), uebrige Software ergaenzen.' },
  { id: 'ORG-03', area: 'organisation', level: 'basis', kind: 'dokument', title: 'Geraeteinventar', description: 'Aktuelle Liste aller geschaeftlich genutzten Geraete mit Benutzer, Betriebssystem und Verwaltungsstatus.', evidence: 'register', checkIds: [], hint: 'Geraeteliste als CSV exportieren (Register).' },
  { id: 'ORG-04', area: 'organisation', level: 'basis', kind: 'massnahme', title: 'Offboarding am selben Tag', description: 'Bei Austritt werden am selben Tag alle Zugaenge gesperrt, laufende Anmeldungen beendet und gemeinsam bekannte Zugangsdaten geaendert.', evidence: 'bestaetigung', checkIds: [], hint: 'Lizenzen an deaktivierten Konten zeigt die Lizenzuebersicht.' },
  { id: 'ORG-05', area: 'organisation', level: 'basis', kind: 'massnahme', title: 'Sicherheitsschulung der Mitarbeiter', description: 'Mitarbeiter werden regelmaessig zu Phishing, Betrugsmaschen und den Verhaltensregeln geschult; Teilnahme wird dokumentiert.', evidence: 'beleg', checkIds: [] },
  { id: 'ORG-06', area: 'organisation', level: 'erweitert', kind: 'massnahme', title: 'Cyber-Versicherung', description: 'Eine Cyber-Versicherung ist abgeschlossen, besonders bei eigener Website, eigener Software oder eigenen Schnittstellen.', evidence: 'beleg', checkIds: [] },
  { id: 'ORG-07', area: 'organisation', level: 'basis', kind: 'massnahme', title: 'Dienstleister in die Anforderungen einbeziehen', description: 'Externe Dienstleister und Agenturen mit Zugang zu Systemen erfuellen dieselben Anforderungen und bestaetigen das.', evidence: 'bestaetigung', checkIds: [] },

  // Verhalten
  { id: 'VER-01', area: 'verhalten', level: 'basis', kind: 'regel', title: 'Keine fremd ausgeloesten MFA-Anfragen bestaetigen', description: 'Nur selbst ausgeloeste Anmeldeanfragen bestaetigen, auch nicht auf Bitte angeblicher IT- oder Supportmitarbeiter.', evidence: 'keiner', checkIds: [] },
  { id: 'VER-02', area: 'verhalten', level: 'basis', kind: 'regel', title: 'Keine geteilten Konten, keine Weitergabe von Zugangsdaten', description: 'Jeder nutzt eigene Konten. Zugangsdaten werden nicht weitergegeben.', evidence: 'keiner', checkIds: [] },
  { id: 'VER-03', area: 'verhalten', level: 'basis', kind: 'regel', title: 'Zahlungs- und Bankdatenaenderungen ueber zweiten Weg pruefen', description: 'Aenderungen von Bankverbindungen und ungewoehnliche Zahlungsanweisungen immer ueber einen zweiten Kanal bestaetigen, telefonisch nur ueber eine bekannte Nummer.', evidence: 'keiner', checkIds: [] },
  { id: 'VER-04', area: 'verhalten', level: 'basis', kind: 'regel', title: 'Kein Fernzugriff fuer Unbekannte', description: 'Fernwartung nur durch bekannte Dienstleister ueber freigegebene Werkzeuge.', evidence: 'keiner', checkIds: [] },
  { id: 'VER-05', area: 'verhalten', level: 'basis', kind: 'regel', title: 'Passwoerter und Schluessel sicher uebermitteln und aufraeumen', description: 'Passwoerter und API-Schluessel nie unverschluesselt per Mail oder Messenger versenden. Nicht mehr benoetigte Anbindungen und Schluessel sofort deaktivieren.', evidence: 'keiner', checkIds: [] },
  { id: 'VER-06', area: 'verhalten', level: 'basis', kind: 'regel', title: 'Kein oeffentliches WLAN fuer sensible Arbeiten', description: 'Unterwegs Mobilfunk-Hotspot oder VPN statt oeffentlichem WLAN nutzen.', evidence: 'keiner', checkIds: [] },

  // Notfall
  { id: 'NOT-01', area: 'notfall', level: 'basis', kind: 'dokument', title: 'Notfallplan und Meldewege', description: 'Es ist festgelegt, was bei einem Sicherheitsvorfall zu tun ist und wer zu informieren ist (IT-Dienstleister, Versicherung, Aufsicht, Datenschutzbehoerde bei Datenpannen).', evidence: 'register', checkIds: [] },
  { id: 'NOT-02', area: 'notfall', level: 'basis', kind: 'regel', title: 'Vorfaelle sofort melden, schon bei Verdacht', description: 'Tatsaechliche oder vermutete Vorfaelle werden sofort gemeldet. Betroffenes Geraet vom Netz trennen, keine Nachrichten oder Protokolle loeschen.', evidence: 'keiner', checkIds: [] },
  { id: 'NOT-03', area: 'notfall', level: 'erweitert', kind: 'massnahme', title: 'Notfallkontakte auf Papier', description: 'Kontaktdaten von IT-Dienstleister, Versicherung und weiteren Meldestellen liegen zusaetzlich auf Papier vor.', evidence: 'bestaetigung', checkIds: [] },

  // Kunden
  { id: 'KUN-01', area: 'kunden', level: 'erweitert', kind: 'regel', title: 'Sicherheitshinweise an die eigenen Kunden', description: 'Kunden werden informiert: Logins nur ueber Lesezeichen oder offizielle Apps, MFA bei relevanten Portalen aktivieren, nie Zugangsdaten oder Codes weitergeben, ungewoehnliche Zahlungsaufforderungen persoenlich pruefen.', evidence: 'keiner', checkIds: [] },
];

export const SEC_BASELINE_KMU: StandardCatalog = {
  id: 'SEC-BASELINE-KMU',
  title: 'Sicherheits-Basisanforderungen fuer kleine und mittlere Unternehmen',
  version: '1.1',
  measures: measures.map((m) => ({ ...m, hint: m.hint ?? null })),
};

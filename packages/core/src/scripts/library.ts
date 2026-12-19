/**
 * Skriptbibliothek
 *
 * Die PowerShell-Skripte liegen als Dateien unter packages/core/scripts und
 * sind die einzige Quelle: kein Freitext, keine Skripte aus der Datenbank.
 * Jedes Skript ist ueber Version und Hash identifizierbar; beides landet im
 * Audit und in der Beschreibung des Remediation-Objekts im Kundentenant,
 * damit Drift erkennbar ist.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { LibraryScriptId, ScriptCategory, ScriptLibraryEntry } from '@zerostress/types';

export const SCRIPT_PREFIX = 'ZSC-';
export const SCRIPT_PUBLISHER = 'ZeroStress Cockpit';

interface ScriptDefinition {
  id: LibraryScriptId;
  displayName: string;
  category: ScriptCategory;
  description: string;
  version: string;
  detectionFile: string;
  remediationFile: string | null;
  remediationSummary: string | null;
  expectedDurationSeconds: number;
  containsPersonalData?: boolean;
}

export interface LoadedScript extends ScriptLibraryEntry {
  detectionScript: string;
  remediationScript: string | null;
}

const definitions: ScriptDefinition[] = [
  {
    id: 'update-status',
    category: 'updates',
    displayName: 'Update-Stand',
    description:
      'Liest ausstehende Windows-Updates aus dem lokalen Update-Cache (ohne Online-Scan), meldet Neustartbedarf und die letzten Such- und Installationszeitpunkte.',
    version: '1.0.0',
    detectionFile: 'update-status.detect.ps1',
    remediationFile: null,
    remediationSummary: null,
    expectedDurationSeconds: 180,
  },
  {
    id: 'update-scan',
    category: 'updates',
    displayName: 'Update-Scan starten',
    description:
      'Fuehrt einen Online-Scan gegen die konfigurierte Updatequelle aus (Windows Update, WSUS oder Windows Update for Business) und meldet das Ergebnis. Installiert nichts.',
    version: '1.0.0',
    detectionFile: 'update-scan.detect.ps1',
    remediationFile: 'update-scan.remediate.ps1',
    remediationSummary: 'Startet einen Online-Update-Scan und schreibt das Ergebnis nach %ProgramData%\\ZeroStress\\update-scan.json.',
    expectedDurationSeconds: 300,
  },
  {
    id: 'system-info',
    category: 'system',
    displayName: 'Systeminfo',
    description:
      'Technischer Zustand: Betriebssystem, Laufzeit, Neustartbedarf, Systemlaufwerk, Speicher, Firmware, TPM, Secure Boot, BitLocker- und Defender-Status. Ohne Benutzerdaten.',
    version: '1.0.1',
    detectionFile: 'system-info.detect.ps1',
    remediationFile: null,
    remediationSummary: null,
    expectedDurationSeconds: 120,
  },
  {
    id: 'winget-updates',
    category: 'software',
    displayName: 'Software-Updates mit winget pruefen',
    description:
      'Fragt winget auf dem Geraet nach verfuegbaren Updates fuer installierte Software (Maschinenkontext, Quelle winget). Installiert nichts. Braucht den App Installer auf dem Geraet.',
    version: '1.0.0',
    detectionFile: 'winget-updates.detect.ps1',
    remediationFile: null,
    remediationSummary: null,
    expectedDurationSeconds: 240,
  },
  {
    id: 'winget-inventory',
    category: 'software',
    displayName: 'winget-Inventar',
    description:
      'Listet installierte Software, die winget der Quelle winget zuordnen kann, als Paket-Ids (Maschinenkontext). Grundlage fuer Aktualisieren und Deinstallieren je Zeile. Installiert nichts. Braucht den App Installer auf dem Geraet.',
    version: '1.0.0',
    detectionFile: 'winget-inventory.detect.ps1',
    remediationFile: null,
    remediationSummary: null,
    expectedDurationSeconds: 240,
  },
  {
    id: 'network-info',
    category: 'system',
    displayName: 'Netzwerkinfo',
    description:
      'Aktive Netzwerkadapter mit IPv4, Praefix, Gateway, DNS, DHCP, MAC, Verbindungsart und Geschwindigkeit, bei WLAN die SSID; Domaene und WinHTTP-Proxy. Nur lesend.',
    version: '1.0.0',
    detectionFile: 'network-info.detect.ps1',
    remediationFile: null,
    remediationSummary: null,
    expectedDurationSeconds: 120,
  },
  {
    id: 'storage-info',
    category: 'system',
    displayName: 'Speicherinfo',
    description: 'Alle festen Laufwerke mit Belegung und Zustand sowie die physischen Datentraeger mit Typ, Bus, Groesse, Zustand und Firmware. Nur lesend.',
    version: '1.0.0',
    detectionFile: 'storage-info.detect.ps1',
    remediationFile: null,
    remediationSummary: null,
    expectedDurationSeconds: 120,
  },
  {
    id: 'local-admins',
    category: 'security',
    displayName: 'Lokale Administratoren',
    description:
      'Mitglieder der lokalen Gruppe Administratoren mit Herkunft (lokal, Entra, Domaene), Klasse, SID und bei lokalen Konten Status und letzter Anmeldung. Personenbezogen: Ergebnis wird verschluesselt gespeichert, jede Anzeige protokolliert.',
    version: '1.0.0',
    detectionFile: 'local-admins.detect.ps1',
    remediationFile: null,
    remediationSummary: null,
    expectedDurationSeconds: 120,
    containsPersonalData: true,
  },
  {
    id: 'battery-info',
    category: 'hardware',
    displayName: 'Akkuzustand',
    description: 'Auslegungs- und Vollladekapazitaet, Gesundheit in Prozent, Ladezyklen, Ladestand und Status je Akku. Geraete ohne Akku melden das. Nur lesend.',
    version: '1.0.0',
    detectionFile: 'battery-info.detect.ps1',
    remediationFile: null,
    remediationSummary: null,
    expectedDurationSeconds: 90,
  },
  {
    id: 'monitor',
    category: 'system',
    displayName: 'Geraete-Monitor',
    description:
      'Fuer den stuendlichen Zeitplan: Laufzeit, Neustartbedarf, freier Speicher je Laufwerk, gestoppte automatische Dienste, Datentraeger- und Hardwarefehler (24 h), ablaufende Geraetezertifikate, Defender-Signaturstand. Nur lesend; Schwellen und Alerts setzt die Konsole.',
    version: '1.0.0',
    detectionFile: 'monitor.detect.ps1',
    remediationFile: null,
    remediationSummary: null,
    expectedDurationSeconds: 60,
  },
  {
    id: 'hardening',
    category: 'security',
    displayName: 'Geraete-Haertung',
    description:
      'Fuer den taeglichen Zeitplan: 27 Haertungskontrollen aus der Microsoft-Sicherheitsbaseline (SMB, LLMNR, Anmeldeinformationsschutz, NTLM, UAC, Firewall, RDP, Bildschirmsperre, PowerShell-Protokollierung, BitLocker, Secure Boot, Defender, integrierte Konten). Nur lesend; meldet die Ids nicht erfuellter Kontrollen.',
    version: '1.1.0',
    detectionFile: 'hardening.detect.ps1',
    remediationFile: null,
    remediationSummary: null,
    expectedDurationSeconds: 90,
  },
];

// Marker in der Beschreibung des Remediation-Objekts im Tenant
const HASH_MARKER = /\[zsc:hash=([0-9a-f]{64});version=([^\]]+)\]/;

let cache: LoadedScript[] | null = null;

function readScript(file: string): string {
  const url = new URL(`../../scripts/${file}`, import.meta.url);
  const content = readFileSync(url, 'utf8');
  // PowerShell 5.1 auf Geraeten ohne UTF-8-Standard: nur ASCII ist sicher
  const offending = content.split('').find((ch) => ch.charCodeAt(0) > 0x7f);
  if (offending) {
    throw new Error(`Script ${file} contains non-ASCII character U+${offending.charCodeAt(0).toString(16).padStart(4, '0')}`);
  }
  return content.replace(/\r\n/g, '\n');
}

export function computeScriptHash(version: string, detection: string, remediation: string | null): string {
  return createHash('sha256').update(version).update('\n').update(detection).update('\n').update(remediation ?? '').digest('hex');
}

export function loadScriptLibrary(): LoadedScript[] {
  if (cache) return cache;
  cache = definitions.map((def) => {
    const detectionScript = readScript(def.detectionFile);
    const remediationScript = def.remediationFile ? readScript(def.remediationFile) : null;
    return {
      id: def.id,
      displayName: def.displayName,
      category: def.category,
      description: def.description,
      version: def.version,
      hash: computeScriptHash(def.version, detectionScript, remediationScript),
      runAsAccount: 'system',
      hasRemediation: remediationScript !== null,
      remediationSummary: def.remediationSummary,
      expectedDurationSeconds: def.expectedDurationSeconds,
      containsPersonalData: def.containsPersonalData === true,
      detectionScript,
      remediationScript,
    };
  });
  return cache;
}

export function getLibraryScript(id: string): LoadedScript | null {
  return loadScriptLibrary().find((s) => s.id === id) ?? null;
}

export function toLibraryEntry(script: LoadedScript): ScriptLibraryEntry {
  const { detectionScript: _d, remediationScript: _r, ...entry } = script;
  return entry;
}

// Anzeigename im Tenant; fest, damit Objekte wiedergefunden werden
export function tenantDisplayName(script: Pick<LoadedScript, 'id'>): string {
  return `${SCRIPT_PREFIX}${script.id}`;
}

export function tenantDescription(script: Pick<LoadedScript, 'description' | 'hash' | 'version'>): string {
  return `${script.description} Verwaltet von ${SCRIPT_PUBLISHER}, nicht manuell aendern. [zsc:hash=${script.hash};version=${script.version}]`;
}

export function parseTenantDescription(description: string | null | undefined): { hash: string; version: string } | null {
  if (!description) return null;
  const match = HASH_MARKER.exec(description);
  return match ? { hash: match[1], version: match[2] } : null;
}

/**
 * Skriptausgabe deuten: die Bibliothek gibt eine JSON-Zeile aus, Intune
 * liefert sie als Text (auf 2048 Zeichen begrenzt).
 */
export function parseScriptOutput(output: string | null | undefined): Record<string, unknown> | null {
  if (!output) return null;
  const trimmed = output.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

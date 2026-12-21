/**
 * Pruefungen fuer Basisanforderungen kleiner und mittlerer Unternehmen
 * (Katalog SEC-BASELINE-KMU): MFA je Konto, getrennte Admin-Konten,
 * phishing-resistente Admin-Anmeldung, Verschluesselung, Virenschutz,
 * Bildschirmsperre, Mobilgeraete, Mail-Authentifizierung aller Domains,
 * Mailfilter und Weiterleitungen je Postfach.
 *
 * Rein, ohne Netzwerk: die API sammelt die Fakten, hier wird nur bewertet.
 * Personenbezogene Angaben (Anmeldenamen) landen nur in der Bewertung fuer
 * die Oberflaeche, nie in Logs.
 */

import type {
  AccountRef,
  AdminAccountFact,
  AppProtectionPolicyFact,
  CapabilityResult,
  CompliancePolicyInfo,
  DeviceProtectionFact,
  HardeningSummary,
  MfaRegistrationSummary,
  SecurityCheck,
  SecurityCheckStatus,
} from '@zerostress/types';
import type { ConditionalAccessPolicy, DomainPasswordPolicy } from '../providers/policy-provider.js';

export interface MailDomainRecords {
  domain: string;
  spf: string | null;
  dmarc: string | null;
  dkim: { selector1: string | null; selector2: string | null };
  // MX-Ziele, niedrigste Prioritaet zuerst
  mx: string[];
  error: string | null;
}

export interface RequirementDevice {
  managedDeviceId: string;
  azureAdDeviceId: string | null;
  name: string;
  platform: 'windows' | 'macos' | 'ios' | 'android' | 'other';
  isEncrypted: boolean | null;
  // In Defender for Endpoint/Business onboarded (gleiche Entra-Geraete-ID)
  defenderOnboarded?: boolean;
}

export interface RequirementCheckInput {
  registration?: CapabilityResult<MfaRegistrationSummary> | null;
  conditionalAccess?: CapabilityResult<ConditionalAccessPolicy[]>;
  admins?: CapabilityResult<AdminAccountFact[]>;
  devices?: RequirementDevice[] | null;
  bitlockerEscrow?: CapabilityResult<string[]>;
  // Defender-Geraeteliste lesbar? (sonst ist "nicht onboarded" nicht unterscheidbar)
  defenderSource?: CapabilityResult<unknown>;
  lapsDevices?: CapabilityResult<string[]>;
  protection?: CapabilityResult<DeviceProtectionFact[]>;
  appProtection?: CapabilityResult<AppProtectionPolicyFact[]>;
  compliance?: CompliancePolicyInfo[] | null;
  // undefined = nicht abgefragt, null = Haertungspruefung nicht eingeschaltet
  hardening?: HardeningSummary | null;
  mailDomains?: MailDomainRecords[];
  tenantDomains?: DomainPasswordPolicy[];
  // Weiterleitung je Postfach laut Exchange-Worker; null = nicht gesammelt
  mailboxForwarding?: Array<{ userPrincipalName: string; target: string }> | null;
}

// Postfachfilter vor Exchange Online: bekannte Anbieter (Endung des MX-Ziels)
const KNOWN_GATEWAYS: Array<[RegExp, string]> = [
  [/\.mail\.protection\.outlook\.com$/i, 'Exchange Online Protection'],
  [/\.hornetsecurity\.com$/i, 'Hornetsecurity'],
  [/\.retarus\.(com|de|net)$/i, 'Retarus'],
  [/\.mimecast\.com$/i, 'Mimecast'],
  [/\.pphosted\.com$/i, 'Proofpoint'],
  [/\.ppe-hosted\.com$/i, 'Proofpoint Essentials'],
  [/\.barracudanetworks\.com$/i, 'Barracuda'],
  [/\.sophos\.com$/i, 'Sophos'],
  [/\.trendmicro\.(com|eu)$/i, 'Trend Micro'],
  [/\.iphmx\.com$/i, 'Cisco Secure Email'],
  [/\.spamexperts\.(com|net|eu)$/i, 'SpamExperts'],
  [/\.securence\.com$/i, 'Securence'],
  [/\.messagelabs\.com$/i, 'Symantec Email Security'],
];

const LIST_IN_SUMMARY = 5;
const LIST_IN_EVIDENCE = 15;

function check(id: string, category: SecurityCheck['category'], title: string, weight: SecurityCheck['weight'], status: SecurityCheckStatus, summary: string, recommendation: string, evidence: SecurityCheck['evidence'] = {}): SecurityCheck {
  return { id, category, title, weight, status, summary, recommendation, evidence, docsUrl: null };
}

function unknown(id: string, category: SecurityCheck['category'], title: string, weight: SecurityCheck['weight'], source: CapabilityResult<unknown> | null | undefined, recommendation: string, why?: string): SecurityCheck {
  const reason =
    why ??
    (!source || source.available
      ? 'Quelle nicht lesbar'
      : source.reason === 'permission-missing'
        ? `Berechtigung fehlt: ${source.missingPermission ?? 'unbekannt'}`
        : source.reason === 'premium-required'
          ? 'Entra ID P1 erforderlich'
          : source.reason === 'error'
            ? `Fehler beim Lesen (${source.detail ?? 'ohne Meldung'})`
            : source.reason);
  return check(id, category, title, weight, 'unknown', `Nicht pruefbar: ${reason}.`, recommendation);
}

function names(list: Array<AccountRef | { userPrincipalName: string }>, max = LIST_IN_SUMMARY): string {
  const shown = list.slice(0, max).map((a) => a.userPrincipalName).join(', ');
  return list.length > max ? `${shown} und ${list.length - max} weitere` : shown;
}

function evidenceList(values: string[]): string {
  return values.slice(0, LIST_IN_EVIDENCE).join(', ') + (values.length > LIST_IN_EVIDENCE ? ` (+${values.length - LIST_IN_EVIDENCE})` : '');
}

function enabledPolicies(ca: CapabilityResult<ConditionalAccessPolicy[]> | undefined): ConditionalAccessPolicy[] | null {
  return ca && ca.available ? ca.data.filter((p) => p.state === 'enabled') : null;
}

function requiresMfa(p: ConditionalAccessPolicy): boolean {
  const controls = (p.grantControls?.builtInControls ?? []).map((c) => c.toLowerCase());
  return controls.includes('mfa') || !!p.grantControls?.authenticationStrength;
}

function forAllUsersAndApps(p: ConditionalAccessPolicy): boolean {
  const users = (p.conditions.users?.includeUsers ?? []).map((u) => u.toLowerCase());
  const apps = (p.conditions.applications?.includeApplications ?? []).map((a) => a.toLowerCase());
  return users.includes('all') && apps.includes('all');
}

function targetsRoles(p: ConditionalAccessPolicy): boolean {
  return (p.conditions.users?.includeRoles ?? []).length > 0 || (p.conditions.users?.includeUsers ?? []).map((u) => u.toLowerCase()).includes('all');
}

export function gatewayFor(mxHost: string): string | null {
  const host = mxHost.replace(/\.$/, '');
  return KNOWN_GATEWAYS.find(([pattern]) => pattern.test(host))?.[1] ?? null;
}

function worst(statuses: SecurityCheckStatus[]): SecurityCheckStatus {
  const rank: Record<SecurityCheckStatus, number> = { fail: 0, warn: 1, unknown: 2, pass: 3, 'not-applicable': 4 };
  return statuses.reduce<SecurityCheckStatus>((w, s) => (rank[s] < rank[w] ? s : w), 'not-applicable');
}

/** Mail-Authentifizierung ueber alle Maildomains: je Pruefung der schlechteste Stand, Domains einzeln im Befund. */
export function evaluateMailDomainChecks(domains: MailDomainRecords[]): SecurityCheck[] {
  const usable = domains.filter((d) => !d.error);
  if (domains.length === 0) return [];
  if (usable.length === 0) {
    const err = domains[0].error ?? 'unbekannt';
    return [
      check('spf', 'mail', 'SPF fuer alle Maildomains', 2, 'unknown', `DNS nicht abfragbar: ${err}`, 'SPF-TXT-Eintrag mit include:spf.protection.outlook.com und -all setzen.'),
      check('dmarc', 'mail', 'DMARC fuer alle Maildomains', 3, 'unknown', `DNS nicht abfragbar: ${err}`, 'DMARC-Eintrag mit p=quarantine oder p=reject und rua-Adresse setzen.'),
      check('dkim', 'mail', 'DKIM fuer alle Maildomains', 2, 'unknown', `DNS nicht abfragbar: ${err}`, 'DKIM im Defender-Portal aktivieren.'),
    ];
  }
  const single = usable.length === 1;
  const label = (kind: string) => (single ? `${kind} fuer ${usable[0].domain}` : `${kind} fuer alle Maildomains`);

  const spf = usable.map((d) => {
    const strict = !!d.spf && /-all\s*$/.test(d.spf);
    const status: SecurityCheckStatus = !d.spf ? 'fail' : strict ? 'pass' : 'warn';
    return { d, status, text: !d.spf ? 'kein SPF' : strict ? 'SPF mit -all' : 'SPF ohne -all' };
  });
  const dmarc = usable.map((d) => {
    const policy = d.dmarc ? (/\bp=(none|quarantine|reject)/i.exec(d.dmarc)?.[1] ?? '').toLowerCase() : null;
    const hasRua = !!d.dmarc && /\brua=mailto:/i.test(d.dmarc);
    const status: SecurityCheckStatus = !d.dmarc ? 'fail' : (policy === 'quarantine' || policy === 'reject') && hasRua ? 'pass' : 'warn';
    const text = !d.dmarc ? 'kein DMARC' : `p=${policy || 'unbekannt'}${hasRua ? '' : ', ohne Berichtsadresse (rua)'}`;
    return { d, status, text };
  });
  const dkim = usable.map((d) => {
    const both = !!d.dkim.selector1 && !!d.dkim.selector2;
    const any = !!d.dkim.selector1 || !!d.dkim.selector2;
    const viaGateway = d.mx.length > 0 && !/\.mail\.protection\.outlook\.com\.?$/i.test(d.mx[0]);
    // Laeuft der Versand ueber ein Gateway, signiert es oft selbst mit anderem Selektor
    const status: SecurityCheckStatus = both ? 'pass' : any || viaGateway ? 'warn' : 'fail';
    const text = both ? 'beide Microsoft-Selektoren' : any ? 'nur ein Microsoft-Selektor' : viaGateway ? 'keine Microsoft-Selektoren (Versand ueber Gateway? dort pruefen)' : 'keine DKIM-Selektoren';
    return { d, status, text };
  });

  const build = (id: string, kind: string, weight: SecurityCheck['weight'], rows: Array<{ d: MailDomainRecords; status: SecurityCheckStatus; text: string }>, rec: string, ok: string) => {
    const status = worst(rows.map((r) => r.status));
    const bad = rows.filter((r) => r.status !== 'pass');
    const summary = bad.length === 0 ? ok : bad.map((r) => `${r.d.domain}: ${r.text}`).join('; ') + '.';
    const evidence: SecurityCheck['evidence'] = { domains: rows.length };
    for (const r of rows.slice(0, 10)) evidence[r.d.domain] = r.text;
    return check(id, 'mail', label(kind), weight, status, summary, rec, evidence);
  };

  return [
    build('spf', 'SPF', 2, spf, 'Fuer jede Maildomain einen SPF-TXT-Eintrag mit allen Versandwegen (include:spf.protection.outlook.com, Gateways, Newsletter) und -all setzen.', single ? 'SPF vorhanden mit hartem Fail (-all).' : 'Alle Maildomains haben SPF mit hartem Fail (-all).'),
    build('dmarc', 'DMARC', 3, dmarc, 'Fuer jede Maildomain _dmarc mit rua-Adresse setzen; Berichte auswerten und von p=none ueber quarantine auf reject gehen.', single ? 'DMARC mit quarantine/reject und Berichtsadresse.' : 'Alle Maildomains haben DMARC mit quarantine/reject und Berichtsadresse.'),
    build('dkim', 'DKIM', 2, dkim, 'Im Defender-Portal DKIM je Domain aktivieren und die CNAME-Eintraege selector1/selector2 anlegen; bei Versand ueber ein Gateway DKIM dort einschalten.', single ? 'Beide Microsoft-DKIM-Selektoren sind veroeffentlicht.' : 'Alle Maildomains haben beide Microsoft-DKIM-Selektoren.'),
  ];
}

/** MX jeder Maildomain zeigt auf Exchange Online Protection oder einen bekannten Mailfilter. */
export function evaluateMxFilter(domains: MailDomainRecords[]): SecurityCheck | null {
  const usable = domains.filter((d) => !d.error && d.mx.length > 0);
  if (usable.length === 0) return null;
  const rows = usable.map((d) => ({ d, gateway: gatewayFor(d.mx[0]) }));
  const unknownMx = rows.filter((r) => !r.gateway);
  const evidence: SecurityCheck['evidence'] = {};
  for (const r of rows.slice(0, 10)) evidence[r.d.domain] = r.gateway ?? r.d.mx[0];
  return check(
    'mx-filter',
    'mail',
    'Mailfilter vor dem Postfach',
    2,
    unknownMx.length === 0 ? 'pass' : 'warn',
    unknownMx.length === 0 ? `Eingehende Mail laeuft ueber ${Array.from(new Set(rows.map((r) => r.gateway))).join(', ')}.` : `MX ohne bekannten Mailfilter: ${unknownMx.map((r) => `${r.d.domain} -> ${r.d.mx[0]}`).join('; ')}. Bitte pruefen, ob dort Spam-, Phishing- und Anhangspruefung aktiv ist.`,
    'MX auf Exchange Online Protection (<domain>.mail.protection.outlook.com) oder einen Mailfilter mit Link- und Anhangspruefung zeigen lassen; in Defender for Office 365 Safe Links und Safe Attachments einschalten.',
    evidence
  );
}

export function evaluateRequirementChecks(input: RequirementCheckInput): SecurityCheck[] {
  const out: SecurityCheck[] = [];
  const ca = enabledPolicies(input.conditionalAccess);

  // ID-01: jedes Konto hat einen zweiten Faktor registriert
  if (input.registration !== undefined) {
    const id = 'mfa-registered-users';
    const title = 'MFA bei allen Konten registriert';
    const rec = 'Betroffene Konten MFA registrieren lassen (Registrierungskampagne oder Temporary Access Pass); nicht genutzte Konten deaktivieren.';
    const reg = input.registration;
    if (!reg || !reg.available) out.push(unknown(id, 'identity', title, 3, reg, rec));
    else {
      const missing = reg.data.totalUsers - reg.data.mfaRegistered;
      const listed = reg.data.usersWithoutMfa ?? [];
      out.push(
        missing <= 0
          ? check(id, 'identity', title, 3, 'pass', `Alle ${reg.data.totalUsers} aktiven Konten haben eine MFA-Methode registriert.`, rec, { users: reg.data.totalUsers })
          : check(id, 'identity', title, 3, 'fail', `${missing} von ${reg.data.totalUsers} Konten ohne registrierte MFA-Methode${listed.length > 0 ? `: ${names(listed)}` : ''}.`, rec, { missing, users: reg.data.totalUsers, accounts: evidenceList(listed.map((a) => a.userPrincipalName)) })
      );
    }
  }

  // ID-01: Ausnahmen in der MFA-Richtlinie fuer alle Benutzer
  if (ca) {
    const mfaAll = ca.filter((p) => forAllUsersAndApps(p) && requiresMfa(p));
    if (mfaAll.length > 0) {
      const users = new Set(mfaAll.flatMap((p) => (p.conditions.users?.excludeUsers ?? []).filter((u) => u.toLowerCase() !== 'guestsorexternalusers')));
      const groups = new Set(mfaAll.flatMap((p) => p.conditions.users?.excludeGroups ?? []));
      const ok = users.size <= 2 && groups.size <= 1;
      out.push(
        check(
          'mfa-exclusions',
          'access',
          'Wenige Ausnahmen von der MFA-Pflicht',
          2,
          users.size === 0 && groups.size === 0 ? 'pass' : ok ? 'pass' : 'warn',
          users.size === 0 && groups.size === 0
            ? 'Die MFA-Richtlinie fuer alle Benutzer hat keine Ausnahmen.'
            : `Ausgenommen: ${users.size} Konto(en), ${groups.size} Gruppe(n).${ok ? ' Ueblich fuer Notfallkonten.' : ' Mehr als fuer Notfallkonten noetig.'}`,
          'Nur Notfallkonten (break glass, mit FIDO2-Schluessel) ausnehmen; Ausnahmen regelmaessig pruefen.',
          { excludedUsers: users.size, excludedGroups: groups.size, policies: mfaAll.length }
        )
      );
    }
  }

  // ID-04: Admin-Rollen nur auf getrennten Konten ohne Postfach
  if (input.admins !== undefined) {
    const id = 'admin-separate-accounts';
    const title = 'Admin-Rollen auf getrennten Konten';
    const rec = 'Fuer Administratoren eigene Konten ohne Postfach und ohne Office-Lizenz anlegen (z. B. adm-name@...); Rollen vom Alltagskonto entfernen. Rollen moeglichst nur bei Bedarf ueber PIM aktivieren.';
    const admins = input.admins;
    if (!admins.available) out.push(unknown(id, 'governance', title, 3, admins, rec));
    else {
      const daily = admins.data.filter((a) => a.accountEnabled && a.hasMailboxLicense);
      out.push(
        daily.length === 0
          ? check(id, 'governance', title, 3, 'pass', `${admins.data.length} Konto(en) mit Admin-Rolle, keines davon mit Postfach-Lizenz.`, rec, { admins: admins.data.length })
          : check(id, 'governance', title, 3, 'fail', `${daily.length} Admin-Konto(en) mit Postfach-Lizenz (Alltagskonto): ${daily.slice(0, LIST_IN_SUMMARY).map((a) => `${a.userPrincipalName} (${a.roles.join(', ')})`).join('; ')}${daily.length > LIST_IN_SUMMARY ? ` und ${daily.length - LIST_IN_SUMMARY} weitere` : ''}.`, rec, { admins: admins.data.length, dailyAccounts: daily.length, accounts: evidenceList(daily.map((a) => a.userPrincipalName)) })
      );
    }
  }

  // ID-05: phishing-resistente Anmeldung fuer Administratoren
  if (input.registration !== undefined) {
    const id = 'admin-phishing-resistant';
    const title = 'Phishing-resistente Anmeldung fuer Admins';
    const rec = 'Fuer alle Admin-Konten Passkeys oder FIDO2-Schluessel registrieren und per Conditional Access die Authentifizierungsstaerke "Phishing-resistente MFA" fuer Admin-Rollen verlangen.';
    const reg = input.registration;
    if (!reg || !reg.available) out.push(unknown(id, 'identity', title, 2, reg, rec));
    else {
      const missing = reg.data.adminsWithoutPhishingResistant ?? [];
      const enforced = (ca ?? []).some((p) => targetsRoles(p) && !!p.grantControls?.authenticationStrength);
      const status: SecurityCheckStatus = missing.length === 0 && enforced ? 'pass' : 'warn';
      const parts = [
        missing.length === 0 ? `Alle ${reg.data.admins} Admins haben einen Passkey, FIDO2-Schluessel oder Windows Hello for Business.` : `${missing.length} Admin(s) ohne phishing-resistente Methode: ${names(missing)}.`,
        enforced ? 'Conditional Access verlangt fuer Admin-Rollen eine Authentifizierungsstaerke.' : 'Keine Richtlinie verlangt fuer Admin-Rollen eine Authentifizierungsstaerke.',
      ];
      out.push(check(id, 'identity', title, 2, status, parts.join(' '), rec, { admins: reg.data.admins, withoutPhishingResistant: missing.length, strengthEnforced: enforced, accounts: evidenceList(missing.map((a) => a.userPrincipalName)) }));
    }
  }

  const devices = input.devices ?? null;
  const computers = devices ? devices.filter((d) => d.platform === 'windows' || d.platform === 'macos') : [];

  // GER-01: Verschluesselung (BitLocker/FileVault) laut Intune
  if (devices) {
    const id = 'device-encryption';
    const title = 'Computer verschluesselt';
    const rec = 'BitLocker (Windows) bzw. FileVault (macOS) per Intune-Richtlinie erzwingen und in der Compliance-Richtlinie verlangen.';
    if (computers.length === 0) out.push(check(id, 'devices', title, 3, 'not-applicable', 'Keine Windows- oder Mac-Geraete in Intune.', rec));
    else {
      const unencrypted = computers.filter((d) => d.isEncrypted === false);
      const unknownState = computers.filter((d) => d.isEncrypted === null).length;
      out.push(
        unencrypted.length === 0
          ? check(id, 'devices', title, 3, 'pass', `Alle ${computers.length - unknownState} Computer mit gemeldetem Status sind verschluesselt${unknownState > 0 ? ` (${unknownState} ohne Angabe)` : ''}.`, rec, { devices: computers.length, unknown: unknownState })
          : check(id, 'devices', title, 3, 'fail', `${unencrypted.length} von ${computers.length} Computern nicht verschluesselt: ${unencrypted.slice(0, LIST_IN_SUMMARY).map((d) => d.name).join(', ')}${unencrypted.length > LIST_IN_SUMMARY ? ' ...' : ''}.`, rec, { devices: computers.length, unencrypted: unencrypted.length, names: evidenceList(unencrypted.map((d) => d.name)) })
      );
    }
  }

  // GER-01: BitLocker-Wiederherstellungsschluessel in Entra gesichert
  if (devices && input.bitlockerEscrow !== undefined) {
    const id = 'bitlocker-escrow';
    const title = 'BitLocker-Schluessel zentral gesichert';
    const rec = 'In der BitLocker-Richtlinie "Wiederherstellungsinformationen in Entra ID speichern" erzwingen; fehlende Schluessel mit "BitLocker-Schluessel rotieren" nachsichern.';
    const escrow = input.bitlockerEscrow;
    const windows = devices.filter((d) => d.platform === 'windows' && d.isEncrypted === true && d.azureAdDeviceId);
    if (!escrow.available) out.push(unknown(id, 'devices', title, 2, escrow, rec));
    else if (windows.length === 0) out.push(check(id, 'devices', title, 2, 'not-applicable', 'Keine verschluesselten Windows-Geraete in Intune.', rec));
    else {
      const saved = new Set(escrow.data);
      const missing = windows.filter((d) => !saved.has((d.azureAdDeviceId as string).toLowerCase()));
      out.push(
        missing.length === 0
          ? check(id, 'devices', title, 2, 'pass', `Fuer alle ${windows.length} verschluesselten Windows-Geraete liegt ein Schluessel in Entra.`, rec, { devices: windows.length })
          : check(id, 'devices', title, 2, 'fail', `${missing.length} verschluesselte(s) Geraet(e) ohne Schluessel in Entra: ${missing.slice(0, LIST_IN_SUMMARY).map((d) => d.name).join(', ')}.`, rec, { devices: windows.length, missing: missing.length, names: evidenceList(missing.map((d) => d.name)) })
      );
    }
  }

  // GER-08: EDR auf allen Computern (Intune-Geraete auch in Defender onboarded)
  if (devices && input.defenderSource !== undefined) {
    const id = 'edr-coverage';
    const title = 'EDR auf allen Computern';
    const rec = 'Alle Windows- und Mac-Geraete in Microsoft Defender for Endpoint bzw. Defender for Business onboarden (Intune > Endpunktsicherheit > Endpunkterkennung und -reaktion).';
    if (!input.defenderSource.available) out.push(unknown(id, 'devices', title, 3, input.defenderSource, rec));
    else if (computers.length === 0) out.push(check(id, 'devices', title, 3, 'not-applicable', 'Keine Windows- oder Mac-Geraete in Intune.', rec));
    else {
      const missing = computers.filter((d) => d.defenderOnboarded !== true);
      out.push(
        missing.length === 0
          ? check(id, 'devices', title, 3, 'pass', `Alle ${computers.length} Computer sind in Defender onboarded.`, rec, { devices: computers.length })
          : check(id, 'devices', title, 3, 'fail', `${missing.length} von ${computers.length} Computern ohne EDR: ${missing.slice(0, LIST_IN_SUMMARY).map((d) => d.name).join(', ')}${missing.length > LIST_IN_SUMMARY ? ' ...' : ''}.`, rec, { devices: computers.length, missing: missing.length, names: evidenceList(missing.map((d) => d.name)) })
      );
    }
  }

  // ID-08: LAPS - eindeutige lokale Admin-Kennwoerter, in Entra gesichert
  if (devices && input.lapsDevices !== undefined) {
    const id = 'laps-enabled';
    const title = 'LAPS fuer lokale Admin-Kennwoerter';
    const rec = 'Windows LAPS per Intune (Endpunktsicherheit > Kontoschutz) mit Sicherung in Entra ID einschalten. Hybride Geraete mit Sicherung im lokalen AD erscheinen hier nicht.';
    const laps = input.lapsDevices;
    const windows = devices.filter((d) => d.platform === 'windows' && d.azureAdDeviceId);
    if (!laps.available) out.push(unknown(id, 'devices', title, 2, laps, rec));
    else if (windows.length === 0) out.push(check(id, 'devices', title, 2, 'not-applicable', 'Keine Windows-Geraete mit Entra-ID in Intune.', rec));
    else {
      const saved = new Set(laps.data);
      const missing = windows.filter((d) => !saved.has((d.azureAdDeviceId as string).toLowerCase()));
      out.push(
        missing.length === 0
          ? check(id, 'devices', title, 2, 'pass', `Fuer alle ${windows.length} Windows-Geraete liegt ein LAPS-Kennwort in Entra.`, rec, { devices: windows.length })
          : check(id, 'devices', title, 2, missing.length === windows.length ? 'fail' : 'warn', `${missing.length} von ${windows.length} Windows-Geraeten ohne LAPS-Kennwort in Entra: ${missing.slice(0, LIST_IN_SUMMARY).map((d) => d.name).join(', ')}.`, rec, { devices: windows.length, missing: missing.length, names: evidenceList(missing.map((d) => d.name)) })
      );
    }
  }

  // GER-02: Virenschutz aktiv (Defender laut Intune)
  if (devices && input.protection !== undefined) {
    const id = 'antivirus-active';
    const title = 'Virenschutz aktiv';
    const rec = 'Microsoft Defender Antivirus mit Echtzeitschutz per Intune (Endpunktsicherheit > Antivirus) erzwingen; veraltete Signaturen pruefen. Manipulationsschutz zeigt die Geraete-Haertung.';
    const protection = input.protection;
    const windows = devices.filter((d) => d.platform === 'windows');
    if (!protection.available) out.push(unknown(id, 'devices', title, 3, protection, rec));
    else if (windows.length === 0) out.push(check(id, 'devices', title, 3, 'not-applicable', 'Keine Windows-Geraete in Intune.', rec));
    else if (protection.data.length === 0) out.push(check(id, 'devices', title, 3, 'unknown', 'Kein Windows-Geraet meldet einen Defender-Status an Intune (anderer Virenschutz oder noch keine Meldung).', rec));
    else {
      const name = new Map(windows.map((d) => [d.managedDeviceId, d.name]));
      const off = protection.data.filter((p) => p.malwareProtectionEnabled === false || p.realTimeProtectionEnabled === false);
      const stale = protection.data.filter((p) => p.signatureUpdateOverdue === true && !off.includes(p));
      const status: SecurityCheckStatus = off.length > 0 ? 'fail' : stale.length > 0 ? 'warn' : 'pass';
      const label = (list: DeviceProtectionFact[]) => list.slice(0, LIST_IN_SUMMARY).map((p) => name.get(p.managedDeviceId) ?? p.managedDeviceId).join(', ');
      const summary =
        status === 'pass'
          ? `Echtzeitschutz auf allen ${protection.data.length} Windows-Geraeten mit Defender-Status aktiv.`
          : [off.length > 0 ? `Schutz aus auf ${off.length} Geraet(en): ${label(off)}.` : '', stale.length > 0 ? `Veraltete Signaturen auf ${stale.length} Geraet(en): ${label(stale)}.` : ''].filter(Boolean).join(' ');
      out.push(check(id, 'devices', title, 3, status, summary, rec, { reporting: protection.data.length, windows: windows.length, protectionOff: off.length, signaturesOverdue: stale.length }));
    }
  }

  // GER-05: Bildschirmsperre nach hoechstens 5 Minuten (aus der Geraete-Haertung)
  if (input.hardening !== undefined) {
    const id = 'screen-lock';
    const title = 'Bildschirmsperre nach max. 5 Minuten';
    const rec = 'In Intune "Interaktive Anmeldung: Inaktivitaetsgrenze des Computers" auf 300 Sekunden oder weniger setzen (Einstellungskatalog) oder DeviceLock MaxInactivityTimeDeviceLock auf hoechstens 5 Minuten.';
    const control = input.hardening?.controls.find((c) => c.id === 'screen-lock-5min');
    if (input.hardening === null) out.push(check(id, 'devices', title, 2, 'unknown', 'Nicht pruefbar: die Geraete-Haertung ist nicht eingeschaltet (Sicherheit > Baselines).', rec));
    else if (!control || control.passing + control.failing === 0) out.push(check(id, 'devices', title, 2, 'unknown', 'Noch keine Meldung mit dieser Kontrolle; Geraete melden nach dem naechsten taeglichen Lauf der Haertungspruefung.', rec));
    else out.push(check(id, 'devices', title, 2, control.failing === 0 ? 'pass' : 'fail', control.failing === 0 ? `Auf allen ${control.passing} meldenden Geraeten gesetzt.` : `${control.failing} von ${control.passing + control.failing} Geraeten ohne Sperre nach hoechstens 5 Minuten.`, rec, { failing: control.failing, passing: control.passing }));
  }

  // GER-06: Mobilgeraete abgesichert (App-Schutz oder Compliance je Plattform)
  if (input.appProtection !== undefined) {
    const id = 'mobile-protection';
    const title = 'Mobilgeraete abgesichert';
    const rec = 'Fuer iOS und Android App-Schutzrichtlinien (PIN, Firmendaten loeschbar) zuweisen oder Geraete registrieren und eine Compliance-Richtlinie mit Geraetesperre verlangen.';
    const mam = input.appProtection;
    if (!mam.available) out.push(unknown(id, 'devices', title, 2, mam, rec));
    else {
      const compliance = input.compliance ?? [];
      const covered = (platform: 'ios' | 'android') => mam.data.some((p) => p.platform === platform && p.assigned) || compliance.some((c) => c.platform === platform && c.assigned);
      const ios = covered('ios');
      const android = covered('android');
      const mobileDevices = (devices ?? []).filter((d) => d.platform === 'ios' || d.platform === 'android').length;
      const status: SecurityCheckStatus = ios && android ? 'pass' : ios || android ? 'warn' : mobileDevices > 0 ? 'fail' : 'warn';
      const summary =
        ios && android
          ? 'iOS und Android sind per App-Schutz- oder Compliance-Richtlinie abgesichert.'
          : `Nicht abgesichert: ${[!ios ? 'iOS' : '', !android ? 'Android' : ''].filter(Boolean).join(' und ')}${mobileDevices > 0 ? ` (${mobileDevices} Mobilgeraet(e) in Intune)` : ''}.`;
      out.push(check(id, 'devices', title, 2, status, summary, rec, { ios, android, mobileDevices, appProtectionPolicies: mam.data.length }));
    }
  }

  // MAIL-01..03 und MAIL-05 fuer alle Maildomains
  if (input.mailDomains && input.mailDomains.length > 0) {
    out.push(...evaluateMailDomainChecks(input.mailDomains));
    const mx = evaluateMxFilter(input.mailDomains);
    if (mx) out.push(mx);
  }

  // MAIL-04: Weiterleitung je Postfach an externe Adressen
  if (input.mailboxForwarding !== undefined) {
    const id = 'mailbox-forwarding';
    const title = 'Keine Postfach-Weiterleitung nach extern';
    const rec = 'Weiterleitungen im Postfach entfernen (Exchange > Postfach > Weiterleitung) und die automatische Weiterleitung in der Outbound-Spam-Richtlinie sperren. Posteingangsregeln zusaetzlich mit dem Weiterleitungs-Scan pruefen.';
    if (input.mailboxForwarding === null) out.push(check(id, 'mail', title, 3, 'unknown', 'Nicht pruefbar: Postfachdaten noch nicht gesammelt (Exchange-Worker, "Postfachdaten sammeln").', rec));
    else {
      const own = new Set((input.tenantDomains ?? []).map((d) => d.domain.toLowerCase()));
      const external = input.mailboxForwarding.filter((f) => {
        const domain = f.target.split('@')[1]?.toLowerCase() ?? '';
        return domain !== '' && !own.has(domain) && !domain.endsWith('.onmicrosoft.com');
      });
      out.push(
        external.length === 0
          ? check(id, 'mail', title, 3, 'pass', 'Kein Postfach leitet an eine externe Adresse weiter.', rec, { mailboxes: input.mailboxForwarding.length })
          : check(id, 'mail', title, 3, 'fail', `${external.length} Postfach/Postfaecher leiten nach extern weiter: ${external.slice(0, LIST_IN_SUMMARY).map((f) => `${f.userPrincipalName} -> ${f.target}`).join('; ')}.`, rec, { external: external.length, accounts: evidenceList(external.map((f) => f.userPrincipalName)) })
      );
    }
  }

  return out;
}

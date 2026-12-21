/**
 * Best-Practice-Checks eines Tenants: Richtlinien aus Graph, Mail-Authentifizierung
 * aus dem oeffentlichen DNS, Bewertung im Core.
 */

import { randomUUID } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { buildCheckReport, type MailAuthRecords, type MailDomainRecords, type RequirementCheckInput, type RequirementDevice } from '@zerostress/core';
import type { CapabilityResult, Device, ExchangeFacts, ManagedTenant, SecurityCheckReport } from '@zerostress/types';
import { getBaselineFactsProvider, getBaselineProvider, getPolicyProvider, getSecurityProvider } from './microsoft-clients.js';
import { getDeviceInventory } from './inventory.js';
import { getExchangeFacts } from './exchange.js';
import { getHardeningStatus } from './hardening.js';
import { getTenantUpdateView } from './windows-updates.js';

const DNS_TIMEOUT_MS = 5000;

async function withTimeout<T>(promise: Promise<T>, fallback: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), DNS_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise.catch(() => fallback), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function txt(name: string, prefix: RegExp): Promise<string | null> {
  const records = await withTimeout(dns.resolveTxt(name), [] as string[][]);
  const joined = records.map((r) => r.join(''));
  return joined.find((r) => prefix.test(r)) ?? null;
}

async function cname(name: string): Promise<string | null> {
  const records = await withTimeout(dns.resolveCname(name), [] as string[]);
  return records[0] ?? null;
}

/**
 * SPF, DMARC und die beiden Microsoft-DKIM-Selektoren der Primaerdomaene.
 */
export async function resolveMailAuth(domain: string): Promise<MailAuthRecords> {
  const clean = domain.trim().toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean) || clean.endsWith('.onmicrosoft.com')) {
    return { domain: clean, spf: null, dmarc: null, dkim: { selector1: null, selector2: null }, error: 'Keine eigene Mail-Domaene hinterlegt' };
  }
  try {
    const [spf, dmarc, selector1, selector2] = await Promise.all([
      txt(clean, /^v=spf1/i),
      txt(`_dmarc.${clean}`, /^v=DMARC1/i),
      cname(`selector1._domainkey.${clean}`),
      cname(`selector2._domainkey.${clean}`),
    ]);
    return { domain: clean, spf, dmarc, dkim: { selector1, selector2 }, error: null };
  } catch (error) {
    return { domain: clean, spf: null, dmarc: null, dkim: { selector1: null, selector2: null }, error: error instanceof Error ? error.message : String(error) };
  }
}

// Hoechstens so viele Maildomains je Tenant per DNS pruefen
const MAX_MAIL_DOMAINS = 15;

async function mx(name: string): Promise<string[]> {
  const records = await withTimeout(dns.resolveMx(name), [] as { exchange: string; priority: number }[]);
  return records.sort((a, b) => a.priority - b.priority).map((r) => r.exchange.toLowerCase());
}

/** SPF, DMARC, DKIM und MX einer Maildomain. */
export async function resolveMailDomain(domain: string): Promise<MailDomainRecords> {
  const base = await resolveMailAuth(domain);
  if (base.error) return { ...base, mx: [] };
  return { ...base, mx: await mx(base.domain) };
}

/** Fehler einer Quelle als Zustand "nicht pruefbar" statt Abbruch aller Pruefungen. */
async function capability<T>(promise: Promise<CapabilityResult<T>>): Promise<CapabilityResult<T>> {
  try {
    return await promise;
  } catch (error) {
    return { available: false, reason: 'error', missingPermission: null, detail: error instanceof Error ? error.message : String(error) };
  }
}

function platformOf(os: string | null): RequirementDevice['platform'] {
  const value = (os ?? '').toLowerCase();
  if (value.includes('windows')) return 'windows';
  if (value.includes('mac')) return 'macos';
  if (value.includes('ios') || value.includes('ipad')) return 'ios';
  if (value.includes('android')) return 'android';
  return 'other';
}

function intuneDevices(items: Device[]): RequirementDevice[] {
  return items
    .filter((d) => d.intune)
    .map((d) => ({ managedDeviceId: d.intune!.managedDeviceId, azureAdDeviceId: d.azureAdDeviceId, name: d.name, platform: platformOf(d.operatingSystem), isEncrypted: d.intune!.isEncrypted, defenderOnboarded: d.defender !== null }));
}

// Exchange schreibt die Weiterleitung als "smtp:adresse"
function forwardingTargets(facts: ExchangeFacts | null): RequirementCheckInput['mailboxForwarding'] {
  if (!facts) return null;
  return facts.mailboxes
    .filter((m) => !!m.forwardingSmtpAddress)
    .map((m) => ({ userPrincipalName: m.userPrincipalName, target: (m.forwardingSmtpAddress as string).replace(/^smtp:/i, '').toLowerCase() }));
}

export async function buildSecurityChecks(tenant: ManagedTenant): Promise<SecurityCheckReport> {
  const ctx = { tenantId: tenant.id, correlationId: randomUUID() };
  const [policies, mailAuth, mfa, baselines, exchange, hardening, updates] = await Promise.all([
    getPolicyProvider().getSnapshot(ctx),
    resolveMailAuth(tenant.primaryDomain),
    getSecurityProvider()
      .getMfaRegistration(ctx)
      .catch(() => null),
    getBaselineProvider()
      .getOverview(ctx)
      .catch(() => null),
    getExchangeFacts(tenant.id).catch(() => null),
    // Fehler (z. B. 403) lassen den Check weg, statt "nicht eingeschaltet" zu behaupten
    getHardeningStatus(tenant.id, ctx.correlationId)
      .then((h) => (h.enabled ? h.summary : null))
      .catch(() => undefined),
    // Fehler lassen die Update-Checks weg, statt einen falschen Stand zu melden
    getTenantUpdateView(tenant)
      .then((v) => ({ summary: v.summary, policies: v.policies.available ? v.policies.data : null }))
      .catch(() => undefined),
  ]);
  const adminsWithoutMfa = mfa && mfa.available ? mfa.data.adminsWithoutMfa : null;

  // Basisanforderungen: Rollen, Geraete, Schutzstatus, Mobilgeraete, alle Maildomains
  const facts = getBaselineFactsProvider();
  const inventory = await getDeviceInventory(tenant).catch(() => null);
  const devices = inventory ? intuneDevices(inventory.items) : null;
  const mailDomainNames = policies.domains.available
    ? policies.domains.data.filter((d) => d.isVerified && d.supportsEmail && !d.domain.toLowerCase().endsWith('.onmicrosoft.com')).map((d) => d.domain).slice(0, MAX_MAIL_DOMAINS)
    : [];
  const [admins, bitlockerEscrow, lapsDevices, protection, appProtection, mailDomains] = await Promise.all([
    capability(facts.listAdminAccounts(ctx)),
    capability(facts.listBitLockerEscrowedDevices(ctx)),
    capability(facts.listLapsDeviceIds(ctx)),
    capability(facts.getProtectionStates(ctx, (devices ?? []).filter((d) => d.platform === 'windows').map((d) => d.managedDeviceId))),
    capability(facts.listAppProtectionPolicies(ctx)),
    Promise.all((mailDomainNames.length > 0 ? mailDomainNames : [tenant.primaryDomain]).map((d) => resolveMailDomain(d))),
  ]);
  const requirements: RequirementCheckInput = {
    registration: mfa,
    admins,
    devices,
    bitlockerEscrow,
    lapsDevices,
    defenderSource: inventory?.defender,
    protection,
    appProtection,
    compliance: baselines && baselines.available ? baselines.data.compliance : null,
    hardening,
    mailDomains: mailDomains.filter((d) => d.error !== 'Keine eigene Mail-Domaene hinterlegt'),
    mailboxForwarding: forwardingTargets(exchange),
  };
  // Ohne gesammelte Exchange-Daten: Check als "nicht pruefbar" mit Hinweis auf den Worker
  return buildCheckReport({ policies, mailAuth, adminsWithoutMfa, baselines, exchangeAutoForwarding: exchange?.autoForwardingMode ?? null, hardening, windowsUpdates: updates, requirements });
}

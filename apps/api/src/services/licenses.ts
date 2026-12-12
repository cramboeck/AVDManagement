/**
 * Lizenzuebersicht je Tenant und ueber alle Tenants.
 *
 * Liest SKUs, Kaufvertraege und lizenzierte Benutzer aus Graph und haelt das
 * Ergebnis je Tenant 10 Minuten (Benutzerliste kann bei grossen Tenants
 * mehrere Seiten haben). "Aktualisieren" in der Oberflaeche liest neu.
 */

import { randomUUID } from 'node:crypto';
import { buildLicenseOverview, mapWithLimit } from '@zerostress/core';
import type { LicenseOverview, LicenseTenantRow, ManagedTenant, TenantId } from '@zerostress/types';
import { getIdentityProvider } from './microsoft-clients.js';

const TTL_MS = 10 * 60 * 1000;
const RENEWAL_WARN_DAYS = 30;
const cache = new Map<string, { at: number; value: LicenseOverview }>();

export function forgetLicenseOverview(tenantId: string): void {
  cache.delete(tenantId);
}

export async function getLicenseOverview(tenant: ManagedTenant, options: { refresh?: boolean } = {}): Promise<LicenseOverview> {
  const cached = cache.get(tenant.id);
  if (!options.refresh && cached && Date.now() - cached.at < TTL_MS) return cached.value;

  const ctx = { tenantId: tenant.id as TenantId, correlationId: randomUUID() };
  const provider = getIdentityProvider();
  const [skus, subscriptions, users] = await Promise.all([provider.getAvailableSkus(ctx), provider.listCompanySubscriptions(ctx), provider.listLicensedUsers(ctx)]);
  const value = buildLicenseOverview(skus, subscriptions.available ? subscriptions.data : null, users.items, {
    renewalWarnDays: RENEWAL_WARN_DAYS,
    signInDataAvailable: users.signInDataAvailable,
    usersTruncated: users.truncated,
  });
  cache.set(tenant.id, { at: Date.now(), value });
  return value;
}

export async function getLicenseTenantRows(tenants: ManagedTenant[]): Promise<LicenseTenantRow[]> {
  const rows = await mapWithLimit(tenants, 4, async (tenant): Promise<LicenseTenantRow> => {
    try {
      const o = await getLicenseOverview(tenant);
      const paid = o.skus.filter((s) => s.kind === 'paid');
      const renewals = paid.map((s) => s.nextRenewalAt).filter((d): d is string => d !== null).sort();
      return {
        tenantId: tenant.id,
        tenantName: tenant.displayName,
        purchased: o.totals.purchased,
        assigned: o.totals.assigned,
        unassigned: o.totals.unassigned,
        reclaimable: o.totals.reclaimable,
        expiringSkus: paid.filter((s) => s.findings.includes('expiring')).length,
        problemSkus: o.skus.filter((s) => s.findings.some((f) => f === 'expired-grace' || f === 'suspended' || f === 'over-assigned' || f === 'assignment-errors')).length,
        nextRenewalAt: renewals[0] ?? null,
        error: null,
      };
    } catch (error) {
      return { tenantId: tenant.id, tenantName: tenant.displayName, purchased: 0, assigned: 0, unassigned: 0, reclaimable: 0, expiringSkus: 0, problemSkus: 0, nextRenewalAt: null, error: error instanceof Error ? error.message : String(error) };
    }
  });
  // Handlungsbedarf zuerst: Probleme, dann bald faellig, dann zurueckholbar
  return rows.sort((a, b) => Number(b.error !== null) - Number(a.error !== null) || b.problemSkus - a.problemSkus || b.expiringSkus - a.expiringSkus || b.reclaimable - a.reclaimable || a.tenantName.localeCompare(b.tenantName, 'de'));
}

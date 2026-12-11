/**
 * Tests: Lizenzuebersicht je Tenant und ueber alle Kunden (Provider gemockt)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ManagedTenant } from '@zerostress/types';

const provider = {
  getAvailableSkus: vi.fn(),
  listCompanySubscriptions: vi.fn(),
  listLicensedUsers: vi.fn(),
};
vi.mock('../src/services/microsoft-clients.js', () => ({ getIdentityProvider: () => provider }));

const { getLicenseOverview, getLicenseTenantRows, forgetLicenseOverview } = await import('../src/services/licenses.js');
const tenantA = { id: 'tenant-a', displayName: 'A' } as unknown as ManagedTenant;
const tenantB = { id: 'tenant-b', displayName: 'B' } as unknown as ManagedTenant;
const sku = { skuId: 'bp', skuPartNumber: 'SPB', displayName: 'Microsoft 365 Business Premium', totalUnits: 10, consumedUnits: 9, availableUnits: 1, warningUnits: 0, suspendedUnits: 0 };

describe('license overview service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    forgetLicenseOverview('tenant-a');
    forgetLicenseOverview('tenant-b');
    provider.getAvailableSkus.mockResolvedValue([sku]);
    provider.listCompanySubscriptions.mockResolvedValue({ available: false, reason: 'permission-missing', missingPermission: 'Organization.Read.All', detail: null });
    provider.listLicensedUsers.mockResolvedValue({ items: [{ id: 'u', displayName: 'X', userPrincipalName: 'x@a.de', accountEnabled: false, skuIds: ['bp'], errorSkuIds: [], lastSignInAt: null, createdDateTime: null }], truncated: false, signInDataAvailable: false });
  });

  it('builds the overview, works without contract data and caches per tenant', async () => {
    const o = await getLicenseOverview(tenantA);
    expect(o.totals).toEqual({ purchased: 10, assigned: 9, unassigned: 1, reclaimable: 1 });
    expect(o.subscriptionsAvailable).toBe(false);
    await getLicenseOverview(tenantA);
    expect(provider.getAvailableSkus).toHaveBeenCalledTimes(1);
    await getLicenseOverview(tenantA, { refresh: true });
    expect(provider.getAvailableSkus).toHaveBeenCalledTimes(2);
  });

  it('keeps tenants apart and reports a failing tenant as a row instead of failing all', async () => {
    provider.getAvailableSkus.mockImplementation(async (ctx: { tenantId: string }) => {
      if (ctx.tenantId === 'tenant-b') throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
      return [sku];
    });
    const rows = await getLicenseTenantRows([tenantA, tenantB]);
    expect(rows.map((r) => [r.tenantId, r.error])).toEqual([['tenant-b', 'Forbidden'], ['tenant-a', null]]);
    expect(provider.getAvailableSkus.mock.calls.map((c) => c[0].tenantId).sort()).toEqual(['tenant-a', 'tenant-b']);
  });
});

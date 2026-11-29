/**
 * Tests: Windows-Update-Ansicht je Tenant (Inventar und Provider gemockt)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ManagedTenant } from '@zerostress/types';

const devices = [
  { id: '1', name: 'PC1', operatingSystem: 'Windows', osVersion: '10.0.26100.4652', intune: { managedDeviceId: 'm1', lastSyncAt: null } },
  { id: '2', name: 'MAC1', operatingSystem: 'macOS', osVersion: '15.1', intune: { managedDeviceId: 'm2', lastSyncAt: null } },
  { id: '3', name: 'SRV1', operatingSystem: 'Windows', osVersion: '10.0.20348.100', intune: null },
];
const provider = {
  getCatalogRevisions: vi.fn(),
  getPolicies: vi.fn(async () => ({ available: true, data: { rings: [], featureProfiles: [], qualityProfiles: [], driverProfiles: [] } })),
  listFeatureVersions: vi.fn(async () => ({ available: true, data: [] })),
};

vi.mock('../src/services/inventory.js', () => ({ getDeviceInventory: vi.fn(async () => ({ items: devices })) }));
vi.mock('../src/services/microsoft-clients.js', () => ({ getWindowsUpdateProvider: () => provider }));

const { getTenantUpdateView, getDevicePatchInfo, forgetCatalog } = await import('../src/services/windows-updates.js');
const tenant = { id: 'tenant-a', displayName: 'A' } as unknown as ManagedTenant;

describe('getTenantUpdateView', () => {
  beforeEach(() => {
    provider.getCatalogRevisions.mockReset();
    forgetCatalog('tenant-a');
  });

  it('counts only Intune-managed Windows devices', async () => {
    provider.getCatalogRevisions.mockResolvedValue({ available: true, data: [{ build: 26100, ubr: 4652, product: 'Windows 11', version: '24H2', releaseDate: null, classification: 'security', cadence: 'monthly', catalogEntryId: 'c', catalogDisplayName: 'x' }] });
    const view = await getTenantUpdateView(tenant);
    expect(view.summary.devices).toBe(1);
    expect(view.summary.counts.current).toBe(1);
  });

  it('does not cache a missing catalog permission, so a renewed consent works at once', async () => {
    provider.getCatalogRevisions.mockResolvedValueOnce({ available: false, reason: 'permission-missing', missingPermission: 'WindowsUpdates.Read.All', detail: null });
    const first = await getTenantUpdateView(tenant);
    expect(first.summary.catalogAvailable).toBe(false);
    expect(first.catalog).toMatchObject({ available: false, missingPermission: 'WindowsUpdates.Read.All' });
    provider.getCatalogRevisions.mockResolvedValueOnce({ available: true, data: [] });
    await getTenantUpdateView(tenant);
    expect(provider.getCatalogRevisions).toHaveBeenCalledTimes(2);
  });

  it('rates a single device and names the missing permission', async () => {
    provider.getCatalogRevisions.mockResolvedValueOnce({ available: false, reason: 'permission-missing', missingPermission: 'WindowsUpdates.Read.All', detail: null });
    expect(await getDevicePatchInfo(tenant, '10.0.26100.4000')).toMatchObject({ catalogAvailable: false, status: 'unknown', missingPermission: 'WindowsUpdates.Read.All' });
    provider.getCatalogRevisions.mockResolvedValueOnce({ available: true, data: [{ build: 26100, ubr: 4652, product: 'Windows 11', version: '24H2', releaseDate: null, classification: 'security', cadence: 'monthly', catalogEntryId: 'c', catalogDisplayName: 'x' }] });
    expect(await getDevicePatchInfo(tenant, '10.0.26300.10075')).toMatchObject({ catalogAvailable: true, status: 'preview' });
  });
});

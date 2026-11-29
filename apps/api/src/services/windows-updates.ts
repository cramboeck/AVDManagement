/**
 * Windows-Updates je Tenant und ueber alle Tenants: Patch-Stand aus dem
 * Geraete-Snapshot gegen den Katalog, Richtlinien, Feature-Versionen und der
 * Treiber-Posteingang der konsoleneigenen Treiberrichtlinien.
 *
 * Der Katalog ist fuer alle Tenants gleich, wird aber mit dem Token des
 * jeweiligen Tenants gelesen; er wird je Tenant 6 Stunden gehalten.
 */

import { randomUUID } from 'node:crypto';
import { buildDriverInbox, devicePatchInfo, mapWithLimit, summarizePatchLevel, DRIVER_PROFILE_NAMES, type TenantDriverInput } from '@zerostress/core';
import type { CapabilityResult, DriverInboxEntry, ManagedTenant, TenantId, WindowsCatalogRevision, WindowsDevicePatchInfo, WindowsUpdateTenantRow, WindowsUpdateTenantView } from '@zerostress/types';
import { getDeviceInventory } from './inventory.js';
import { getWindowsUpdateProvider } from './microsoft-clients.js';

const CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
const catalogCache = new Map<string, { at: number; value: CapabilityResult<WindowsCatalogRevision[]> }>();

async function catalogFor(tenant: ManagedTenant): Promise<CapabilityResult<WindowsCatalogRevision[]>> {
  const cached = catalogCache.get(tenant.id);
  if (cached && Date.now() - cached.at < CATALOG_TTL_MS) return cached.value;
  const value = await getWindowsUpdateProvider().getCatalogRevisions({ tenantId: tenant.id as TenantId, correlationId: randomUUID() });
  // Nur Erfolge halten: eine fehlende Berechtigung soll nach dem Consent sofort wirken
  if (value.available) catalogCache.set(tenant.id, { at: Date.now(), value });
  return value;
}

/** Nach erneuertem Consent den Katalog neu lesen. */
export function forgetCatalog(tenantId: string): void {
  catalogCache.delete(tenantId);
}

export async function getTenantUpdateView(tenant: ManagedTenant): Promise<WindowsUpdateTenantView> {
  const ctx = { tenantId: tenant.id as TenantId, correlationId: randomUUID() };
  const provider = getWindowsUpdateProvider();
  const [inventory, catalog, policies, featureVersions] = await Promise.all([getDeviceInventory(tenant), catalogFor(tenant), provider.getPolicies(ctx), provider.listFeatureVersions(ctx)]);
  // Nur Intune-verwaltete Windows-Geraete: nur dort wirken Update-Richtlinien
  const devices = inventory.items
    .filter((d) => d.intune && /windows/i.test(d.operatingSystem ?? ''))
    .map((d) => ({ managedDeviceId: d.intune!.managedDeviceId, deviceName: d.name, osVersion: d.osVersion, lastSyncAt: d.intune!.lastSyncAt }));
  return {
    summary: summarizePatchLevel(devices, catalog.available ? catalog.data : null),
    policies,
    featureVersions,
    catalog: catalog.available ? { available: true, data: { revisions: catalog.data.length } } : catalog,
  };
}

/** Patch-Stand eines Geraets aus seiner osVersion (Geraeteansicht). */
export async function getDevicePatchInfo(tenant: ManagedTenant, osVersion: string | null): Promise<WindowsDevicePatchInfo> {
  const catalog = await catalogFor(tenant);
  return catalog.available ? devicePatchInfo(osVersion, catalog.data) : devicePatchInfo(osVersion, null, catalog.missingPermission);
}

export async function getTenantUpdateRows(tenants: ManagedTenant[]): Promise<WindowsUpdateTenantRow[]> {
  const rows = await mapWithLimit(tenants, 4, async (tenant): Promise<WindowsUpdateTenantRow> => {
    try {
      const view = await getTenantUpdateView(tenant);
      return {
        tenantId: tenant.id,
        tenantName: tenant.displayName,
        devices: view.summary.devices,
        currentPercent: view.summary.currentPercent,
        behindMore: view.summary.counts['behind-more'],
        unsupported: view.summary.counts.unsupported,
        hasFeatureProfile: view.policies.available ? view.policies.data.featureProfiles.length > 0 : false,
        catalogAvailable: view.summary.catalogAvailable,
        error: null,
      };
    } catch (error) {
      return { tenantId: tenant.id, tenantName: tenant.displayName, devices: 0, currentPercent: null, behindMore: 0, unsupported: 0, hasFeatureProfile: false, catalogAvailable: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  // Handlungsbedarf zuerst: nicht unterstuetzt, dann Rueckstand, dann niedriger Anteil aktuell
  return rows.sort((a, b) => b.unsupported - a.unsupported || b.behindMore - a.behindMore || (a.currentPercent ?? 101) - (b.currentPercent ?? 101) || a.tenantName.localeCompare(b.tenantName, 'de'));
}

export async function getDriverInbox(tenants: ManagedTenant[], pilotDays: number): Promise<{ entries: DriverInboxEntry[]; errors: Array<{ tenantId: string; tenantName: string; message: string }> }> {
  const errors: Array<{ tenantId: string; tenantName: string; message: string }> = [];
  const provider = getWindowsUpdateProvider();
  const inputs = await mapWithLimit(tenants, 4, async (tenant): Promise<TenantDriverInput | null> => {
    const ctx = { tenantId: tenant.id as TenantId, correlationId: randomUUID() };
    try {
      const policies = await provider.getPolicies(ctx);
      if (!policies.available) {
        errors.push({ tenantId: tenant.id, tenantName: tenant.displayName, message: policies.detail ?? policies.reason });
        return null;
      }
      const pilot = policies.data.driverProfiles.find((d) => d.name === DRIVER_PROFILE_NAMES.pilot);
      const broad = policies.data.driverProfiles.find((d) => d.name === DRIVER_PROFILE_NAMES.broad);
      if (!pilot && !broad) return null;
      const [pilotItems, broadItems] = await Promise.all([pilot ? provider.listDriverInventory(ctx, pilot.id) : Promise.resolve([]), broad ? provider.listDriverInventory(ctx, broad.id) : Promise.resolve([])]);
      return { tenantId: tenant.id, tenantName: tenant.displayName, pilot: pilot ? { profileId: pilot.id, items: pilotItems } : null, broad: broad ? { profileId: broad.id, items: broadItems } : null };
    } catch (error) {
      errors.push({ tenantId: tenant.id, tenantName: tenant.displayName, message: error instanceof Error ? error.message : String(error) });
      return null;
    }
  });
  return { entries: buildDriverInbox(inputs.filter((x): x is TenantDriverInput => x !== null), { pilotDays }), errors };
}

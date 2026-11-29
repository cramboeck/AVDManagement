/**
 * Treiber-Posteingang ueber alle Tenants: gleicher Treiber (Name, Version,
 * Hersteller) aus den konsoleneigenen Richtlinien Pilot und Breit, mit
 * Status je Tenant und dem Vorschlag "bereit fuer Breit", wenn der Treiber im
 * Pilot seit pilotDays freigegeben ist und breit noch offen.
 *
 * Graph meldet keinen Installationsstatus je Geraet fuer Treiber; der
 * Vorschlag stuetzt sich deshalb auf die Wartezeit.
 */

import type { DriverInboxEntry, DriverInventoryItem } from '@zerostress/types';

export interface TenantDriverInput {
  tenantId: string;
  tenantName: string;
  pilot: { profileId: string; items: DriverInventoryItem[] } | null;
  broad: { profileId: string; items: DriverInventoryItem[] } | null;
}

export function driverKey(d: Pick<DriverInventoryItem, 'name' | 'version' | 'manufacturer'>): string {
  return [d.manufacturer ?? '', d.name, d.version ?? ''].map((x) => x.trim().toLowerCase()).join('|');
}

export function buildDriverInbox(tenants: TenantDriverInput[], options: { now?: Date; pilotDays?: number } = {}): DriverInboxEntry[] {
  const now = (options.now ?? new Date()).getTime();
  const pilotMs = (options.pilotDays ?? 7) * 24 * 60 * 60 * 1000;
  const entries = new Map<string, DriverInboxEntry>();

  for (const t of tenants) {
    const rows = new Map<string, DriverInboxEntry['tenants'][number]>();
    const add = (stage: 'pilot' | 'broad', profileId: string, d: DriverInventoryItem) => {
      const key = driverKey(d);
      if (!entries.has(key)) entries.set(key, { key, name: d.name, version: d.version, manufacturer: d.manufacturer, driverClass: d.driverClass, releaseDate: d.releaseDate, tenants: [] });
      const row = rows.get(key) ?? { tenantId: t.tenantId, tenantName: t.tenantName, pilot: null, broad: null, readyForBroad: false };
      row[stage] = { profileId, driverId: d.id, status: d.approvalStatus, deployDate: d.deployDate, devices: d.applicableDevices };
      rows.set(key, row);
    };
    for (const d of t.pilot?.items ?? []) add('pilot', t.pilot!.profileId, d);
    for (const d of t.broad?.items ?? []) add('broad', t.broad!.profileId, d);
    for (const [key, row] of rows) {
      const pilotSince = row.pilot?.status === 'approved' && row.pilot.deployDate ? Date.parse(row.pilot.deployDate) : NaN;
      row.readyForBroad = Number.isFinite(pilotSince) && now - pilotSince >= pilotMs && row.broad?.status === 'needsReview';
      entries.get(key)!.tenants.push(row);
    }
  }

  // Offene Entscheidungen zuerst: wartet irgendwo auf Pruefung oder ist bereit fuer Breit
  const open = (e: DriverInboxEntry) => e.tenants.some((r) => r.readyForBroad || r.pilot?.status === 'needsReview' || (!r.pilot && r.broad?.status === 'needsReview'));
  return Array.from(entries.values())
    .filter((e) => e.tenants.some((r) => r.pilot?.status !== 'declined' || r.broad?.status !== 'declined'))
    .sort((a, b) => Number(open(b)) - Number(open(a)) || (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') || a.name.localeCompare(b.name, 'de'));
}

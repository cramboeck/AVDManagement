/**
 * Patch-Stand von Windows-Geraeten gegen den Windows-Update-Katalog.
 *
 * Intune meldet je Geraet osVersion "10.0.<Build>.<UBR>". Der Katalog
 * (Graph admin/windows/updates/catalog) nennt je kumulativem Update die
 * Builds mit ihrer Revision (UBR). Daraus ergibt sich je Geraet: aktuell,
 * n Updates zurueck, Release ohne Updates mehr, Vorab-Build (neuer als der
 * Katalog) oder unbekannt.
 *
 * Rein, ohne Netzwerk: der Provider liefert die normalisierten Revisionen.
 */

import type {
  WindowsBuildRelease,
  WindowsCatalogRevision,
  WindowsDevicePatchInfo,
  WindowsDevicePatchState,
  WindowsPatchStatus,
  WindowsReleaseBucket,
  WindowsUpdateSummary,
} from '@zerostress/types';

export interface ParsedOsVersion {
  build: number;
  ubr: number;
}

/** "10.0.26100.4652" -> { build: 26100, ubr: 4652 }; andere Formate -> null. */
export function parseOsVersion(osVersion: string | null | undefined): ParsedOsVersion | null {
  if (!osVersion) return null;
  const m = /^10\.0\.(\d{5})\.(\d+)$/.exec(osVersion.trim());
  if (!m) return null;
  return { build: Number(m[1]), ubr: Number(m[2]) };
}

/**
 * Releases aus dem Katalog: je Build die Revisionen, neueste zuerst. Nur
 * monatliche Updates zaehlen fuer "n zurueck" (Out-of-Band-Updates sind
 * Ausnahmen, ihr Fehlen ist kein Rueckstand).
 */
export function buildReleases(revisions: WindowsCatalogRevision[]): WindowsBuildRelease[] {
  const byBuild = new Map<number, WindowsCatalogRevision[]>();
  for (const r of revisions) {
    const list = byBuild.get(r.build) ?? [];
    if (!list.some((x) => x.ubr === r.ubr)) list.push(r);
    byBuild.set(r.build, list);
  }
  return Array.from(byBuild.entries())
    .map(([build, list]) => {
      const sorted = [...list].sort((a, b) => b.ubr - a.ubr);
      const monthly = sorted.filter((r) => r.cadence !== 'outOfBand');
      const latest = sorted[0];
      return {
        build,
        product: latest.product,
        version: latest.version,
        latestUbr: latest.ubr,
        latestReleaseDate: latest.releaseDate,
        latestSecurityUbr: sorted.find((r) => r.classification === 'security')?.ubr ?? null,
        monthlyUbrs: monthly.map((r) => r.ubr),
      };
    })
    .sort((a, b) => b.build - a.build);
}

export function devicePatchStatus(parsed: ParsedOsVersion | null, releases: WindowsBuildRelease[]): { status: WindowsPatchStatus; behind: number | null; release: WindowsBuildRelease | null } {
  if (!parsed) return { status: 'unknown', behind: null, release: null };
  const release = releases.find((r) => r.build === parsed.build) ?? null;
  if (!release) {
    // Neuer als jedes Release im Katalog: Insider- oder Vorab-Build, nicht bewertbar
    const newest = releases[0]?.build ?? null;
    if (newest !== null && parsed.build > newest) return { status: 'preview', behind: null, release: null };
    // Aelter und nicht im Katalog: Release bekommt keine Updates mehr (oder LTSC)
    return { status: 'unsupported', behind: null, release: null };
  }
  if (parsed.ubr >= release.latestUbr) return { status: 'current', behind: 0, release };
  const behind = release.monthlyUbrs.filter((ubr) => ubr > parsed.ubr).length;
  // Nur ein Out-of-Band-Update fehlt: zaehlt als aktuell
  if (behind === 0) return { status: 'current', behind: 0, release };
  return { status: behind === 1 ? 'behind-1' : 'behind-more', behind, release };
}

export interface DeviceInput {
  managedDeviceId: string;
  deviceName: string;
  osVersion: string | null;
  lastSyncAt: string | null;
}

/**
 * Zusammenfassung je Tenant. Geraete ohne Windows-Build (macOS, iOS) sind
 * vorher herauszufiltern. Rueckstand sortiert die Geraeteliste.
 */
export function summarizePatchLevel(devices: DeviceInput[], revisions: WindowsCatalogRevision[] | null, now = new Date()): WindowsUpdateSummary {
  const releases = revisions ? buildReleases(revisions) : [];
  const states: WindowsDevicePatchState[] = devices.map((d) => {
    const parsed = parseOsVersion(d.osVersion);
    const result = revisions ? devicePatchStatus(parsed, releases) : { status: 'unknown' as const, behind: null, release: null };
    return {
      managedDeviceId: d.managedDeviceId,
      deviceName: d.deviceName,
      osVersion: d.osVersion,
      build: parsed?.build ?? null,
      releaseLabel: result.release ? `${result.release.product} ${result.release.version}` : parsed ? `Build ${parsed.build}` : null,
      status: result.status,
      behind: result.behind,
      lastSyncAt: d.lastSyncAt,
    };
  });

  const counts: Record<WindowsPatchStatus, number> = { current: 0, 'behind-1': 0, 'behind-more': 0, unsupported: 0, preview: 0, unknown: 0 };
  for (const s of states) counts[s.status] += 1;

  const bucketMap = new Map<string, WindowsReleaseBucket>();
  for (const s of states) {
    const key = s.build !== null ? String(s.build) : 'unknown';
    const bucket = bucketMap.get(key) ?? { build: s.build, label: s.releaseLabel ?? 'Unbekannt', devices: 0, current: 0, supported: s.status === 'unknown' || s.status === 'preview' ? null : s.status !== 'unsupported' };
    bucket.devices += 1;
    if (s.status === 'current') bucket.current += 1;
    bucketMap.set(key, bucket);
  }

  // Vorab-Builds und unbekannte zaehlen weder als aktuell noch als veraltet
  const known = states.length - counts.unknown - counts.preview;
  const order: Record<WindowsPatchStatus, number> = { unsupported: 0, 'behind-more': 1, 'behind-1': 2, preview: 3, unknown: 4, current: 5 };
  return {
    generatedAt: now.toISOString(),
    catalogAvailable: revisions !== null,
    devices: states.length,
    counts,
    currentPercent: known > 0 ? Math.round((counts.current / known) * 100) : null,
    releases: Array.from(bucketMap.values()).sort((a, b) => (b.build ?? 0) - (a.build ?? 0)),
    latest: releases.map((r) => ({ build: r.build, label: `${r.product} ${r.version}`, latestUbr: r.latestUbr, releaseDate: r.latestReleaseDate })),
    deviceStates: states.sort((a, b) => order[a.status] - order[b.status] || (b.behind ?? 0) - (a.behind ?? 0) || a.deviceName.localeCompare(b.deviceName, 'de')),
  };
}

/**
 * Patch-Stand eines einzelnen Geraets (Geraeteansicht). Ohne Katalog ist der
 * Status "unknown"; missingPermission sagt dann, was fehlt.
 */
export function devicePatchInfo(osVersion: string | null, revisions: WindowsCatalogRevision[] | null, missingPermission: string | null = null): WindowsDevicePatchInfo {
  const parsed = parseOsVersion(osVersion);
  if (!revisions) {
    return { catalogAvailable: false, missingPermission, status: 'unknown', behind: null, releaseLabel: parsed ? `Build ${parsed.build}` : null, latestBuild: null, latestReleaseDate: null };
  }
  const result = devicePatchStatus(parsed, buildReleases(revisions));
  return {
    catalogAvailable: true,
    missingPermission: null,
    status: result.status,
    behind: result.behind,
    releaseLabel: result.release ? `${result.release.product} ${result.release.version}` : parsed ? `Build ${parsed.build}` : null,
    latestBuild: result.release ? `${result.release.build}.${result.release.latestUbr}` : null,
    latestReleaseDate: result.release?.latestReleaseDate ?? null,
  };
}

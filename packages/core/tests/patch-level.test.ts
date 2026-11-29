/**
 * Tests: Patch-Stand von Windows-Geraeten gegen den Katalog
 */

import { describe, it, expect } from 'vitest';
import { buildReleases, devicePatchInfo, devicePatchStatus, parseOsVersion, summarizePatchLevel } from '../src/updates/patch-level.js';
import type { WindowsCatalogRevision } from '@zerostress/types';

const rev = (build: number, ubr: number, over: Partial<WindowsCatalogRevision> = {}): WindowsCatalogRevision => ({
  build, ubr, product: 'Windows 11', version: build === 26100 ? '24H2' : '23H2', releaseDate: null, classification: 'security', cadence: 'monthly', catalogEntryId: `c-${build}-${ubr}`, catalogDisplayName: 'x', ...over,
});

const catalog = [rev(26100, 4652), rev(26100, 4351), rev(26100, 4061), rev(26100, 4202, { cadence: 'outOfBand', classification: 'nonSecurity' }), rev(22631, 5624)];

describe('patch level', () => {
  it('parses Intune osVersion', () => {
    expect(parseOsVersion('10.0.26100.4652')).toEqual({ build: 26100, ubr: 4652 });
    expect(parseOsVersion('14.5')).toBeNull();
  });

  it('counts only monthly updates as backlog', () => {
    const releases = buildReleases(catalog);
    expect(devicePatchStatus({ build: 26100, ubr: 4652 }, releases).status).toBe('current');
    expect(devicePatchStatus({ build: 26100, ubr: 4351 }, releases)).toMatchObject({ status: 'behind-1', behind: 1 });
    expect(devicePatchStatus({ build: 26100, ubr: 4000 }, releases)).toMatchObject({ status: 'behind-more', behind: 3 });
    expect(devicePatchStatus({ build: 22621, ubr: 5000 }, releases).status).toBe('unsupported');
  });

  it('marks builds newer than the catalog as preview, not as unsupported', () => {
    const releases = buildReleases(catalog);
    expect(devicePatchStatus({ build: 26300, ubr: 10075 }, releases).status).toBe('preview');
    const s = summarizePatchLevel([
      { managedDeviceId: 'a', deviceName: 'PC1', osVersion: '10.0.26100.4652', lastSyncAt: null },
      { managedDeviceId: 'b', deviceName: 'INSIDER', osVersion: '10.0.26300.10075', lastSyncAt: null },
    ], catalog);
    expect(s.counts).toMatchObject({ current: 1, preview: 1, unsupported: 0 });
    // Vorab-Builds verfaelschen den Anteil aktueller Geraete nicht
    expect(s.currentPercent).toBe(100);
    expect(s.releases.find((r) => r.build === 26300)?.supported).toBeNull();
  });

  it('reports support as unknown, not as "no", when the catalog is missing', () => {
    const s = summarizePatchLevel([{ managedDeviceId: 'a', deviceName: 'PC1', osVersion: '10.0.26200.7623', lastSyncAt: null }], null);
    expect(s.releases[0].supported).toBeNull();
  });

  it('describes a single device for the device view', () => {
    expect(devicePatchInfo('10.0.26100.4351', catalog)).toMatchObject({ catalogAvailable: true, status: 'behind-1', releaseLabel: 'Windows 11 24H2', latestBuild: '26100.4652' });
    expect(devicePatchInfo('10.0.26100.4351', null, 'WindowsUpdates.Read.All')).toMatchObject({ catalogAvailable: false, status: 'unknown', missingPermission: 'WindowsUpdates.Read.All' });
    expect(devicePatchInfo('15.1', catalog).status).toBe('unknown');
  });

  it('summarizes per tenant and reports unknown without catalog', () => {
    const devices = [
      { managedDeviceId: 'a', deviceName: 'PC1', osVersion: '10.0.26100.4652', lastSyncAt: null },
      { managedDeviceId: 'b', deviceName: 'PC2', osVersion: '10.0.26100.4061', lastSyncAt: null },
      { managedDeviceId: 'c', deviceName: 'PC3', osVersion: '10.0.22621.4000', lastSyncAt: null },
    ];
    const s = summarizePatchLevel(devices, catalog);
    expect(s.counts).toMatchObject({ current: 1, 'behind-more': 1, unsupported: 1 });
    expect(s.currentPercent).toBe(33);
    expect(s.deviceStates[0].deviceName).toBe('PC3');
    const without = summarizePatchLevel(devices, null);
    expect(without.catalogAvailable).toBe(false);
    expect(without.counts.unknown).toBe(3);
  });
});

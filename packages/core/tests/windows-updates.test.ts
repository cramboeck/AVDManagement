/**
 * Tests: Windows-Update-Provider (Graph-Fixtures aus der Doku), Jobs,
 * Treiber-Posteingang und Best-Practice-Checks
 */

import { describe, it, expect, vi } from 'vitest';
import { WindowsUpdateProvider, catalogRevisions, isAutopatchPolicy } from '../src/providers/windows-update-provider.js';
import { GraphClient } from '../src/providers/graph-client.js';
import { GraphApiError } from '../src/errors.js';
import { registerWindowsUpdateJobs, FEATURE_PROFILE_NAMES, DRIVER_PROFILE_NAMES, type WindowsUpdateOperations } from '../src/jobs/windows-update-job-handlers.js';
import { getRegisteredJob } from '../src/jobs/job-types.js';
import { buildDriverInbox } from '../src/updates/driver-inbox.js';
import { summarizePatchLevel } from '../src/updates/patch-level.js';
import { evaluateChecks } from '../src/security/checks.js';
import type { CorrelationId, DriverInventoryItem, JobId, MspId, TenantId, UserId, WindowsUpdatePolicies } from '@zerostress/types';

const ctx = { tenantId: 'tenant-1' as TenantId, correlationId: 'c' };
const base = { jobId: 'j' as JobId, tenantId: 'tenant-1' as TenantId, mspId: 'm' as MspId, userId: 'u' as UserId, correlationId: 'c' as CorrelationId, attempt: 0 };

// Aus dem Beispiel der Graph-Doku (catalog entries mit productRevisions)
const catalogFixture = {
  value: [
    {
      '@odata.type': '#microsoft.graph.windowsUpdates.qualityUpdateCatalogEntry',
      id: 'e317aa8a',
      displayName: '08/08/2023 - 2023.08 B SecurityUpdate for Windows 10 and later',
      releaseDateTime: '2023-08-08T00:00:00Z',
      qualityUpdateClassification: 'security',
      qualityUpdateCadence: 'monthly',
      productRevisions: [
        { id: '10.0.22621.2134', version: '22H2', product: 'Windows 11', releaseDateTime: '2023-08-08T00:00:00Z', osBuild: { majorVersion: 10, minorVersion: 0, buildNumber: 22621, updateBuildRevision: 2134 } },
        { id: '10.0.19045.3324', version: '22H2', product: 'Windows 10', releaseDateTime: '2023-08-08T00:00:00Z', osBuild: { majorVersion: 10, minorVersion: 0, buildNumber: 19045, updateBuildRevision: 3324 } },
      ],
    },
  ],
};

function graphWith(get: (path: string) => unknown) {
  const graph = {
    get: vi.fn(async (_t: string, path: string) => get(path)),
    post: vi.fn(async () => ({ id: 'new' })),
    patch: vi.fn(async () => undefined),
    getAllPages(this: unknown, ...args: Parameters<GraphClient['getAllPages']>) {
      return GraphClient.prototype.getAllPages.apply(this as GraphClient, args);
    },
  };
  return graph;
}

describe('WindowsUpdateProvider', () => {
  it('turns catalog entries into build revisions with classification and cadence', async () => {
    const graph = graphWith(() => catalogFixture);
    const result = await new WindowsUpdateProvider(graph as unknown as GraphClient).getCatalogRevisions(ctx);
    expect(result.available && result.data).toEqual([
      expect.objectContaining({ build: 22621, ubr: 2134, product: 'Windows 11', version: '22H2', classification: 'security', cadence: 'monthly' }),
      expect.objectContaining({ build: 19045, ubr: 3324, product: 'Windows 10' }),
    ]);
    expect(graph.get.mock.calls[0][1]).toContain('/admin/windows/updates/catalog/entries');
    expect(graph.get.mock.calls[0][2]).toEqual(['WindowsUpdates.Read.All']);
  });

  it('reports a missing WindowsUpdates.Read.All as permission-missing and rethrows 429', async () => {
    const denied = { ...graphWith(() => null), get: vi.fn(async () => { throw new GraphApiError(403, 'Forbidden', 'no'); }) };
    expect(await new WindowsUpdateProvider(denied as unknown as GraphClient).getCatalogRevisions(ctx)).toMatchObject({ available: false, reason: 'permission-missing', missingPermission: 'WindowsUpdates.Read.All' });
    const throttled = { ...graphWith(() => null), get: vi.fn(async () => { throw new GraphApiError(429, 'TooManyRequests', 'slow'); }) };
    await expect(new WindowsUpdateProvider(throttled as unknown as GraphClient).getCatalogRevisions(ctx)).rejects.toMatchObject({ statusCode: 429 });
  });

  it('maps rings, feature, quality and driver policies and marks console/autopatch ownership', async () => {
    const graph = graphWith((path) => {
      if (path.includes('deviceConfigurations')) return { value: [{ id: 'r1', displayName: 'Ring Breit', qualityUpdatesDeferralPeriodInDays: 7, qualityUpdatesPaused: false, featureUpdatesPaused: true, assignments: [{ target: { '@odata.type': '#microsoft.graph.allDevicesAssignmentTarget' } }] }] };
      if (path.includes('windowsFeatureUpdateProfiles')) return { value: [{ id: 'f1', displayName: 'ZSC-Feature-Standard', featureUpdateVersion: 'Windows 11, version 24H2', rolloutSettings: { offerStartDateTimeInUTC: '2026-12-01T00:00:00Z', offerIntervalInDays: 7 }, assignments: [{ target: { '@odata.type': '#microsoft.graph.groupAssignmentTarget', groupId: 'g1' } }, { target: { '@odata.type': '#microsoft.graph.exclusionGroupAssignmentTarget', groupId: 'gp' } }] }, { id: 'f2', displayName: 'Windows Autopatch - DSS Policy [Test]', featureUpdateVersion: 'Windows 11, version 24H2' }] };
      if (path.includes('windowsQualityUpdateProfiles')) return { value: [] };
      if (path.includes('windowsDriverUpdateProfiles')) return { value: [{ id: 'd1', displayName: 'ZSC-Treiber-Pilot', approvalType: 'manual', newUpdates: 3, deviceReporting: 12 }] };
      throw new Error(path);
    });
    const result = await new WindowsUpdateProvider(graph as unknown as GraphClient).getPolicies(ctx);
    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.data.rings[0]).toMatchObject({ qualityDeferralDays: 7, featurePaused: true, assignments: [{ kind: 'allDevices' }], managedByConsole: false });
    expect(result.data.featureProfiles[0]).toMatchObject({ managedByConsole: true, rollout: { intervalDays: 7 }, assignments: [{ kind: 'group', groupId: 'g1', exclude: false }, { kind: 'group', groupId: 'gp', exclude: true }] });
    expect(result.data.featureProfiles[1].managedByAutopatch).toBe(true);
    expect(result.data.driverProfiles[0]).toMatchObject({ approvalType: 'manual', newUpdates: 3, managedByConsole: true });
  });

  it('sends include and exclude targets on assign and the documented executeAction body', async () => {
    const graph = { ...graphWith(() => null), post: vi.fn(async () => ({ value: { successfulDriverIds: ['a'], failedDriverIds: ['b'], notFoundDriverIds: [] } })) };
    const provider = new WindowsUpdateProvider(graph as unknown as GraphClient);
    await provider.assignProfile(ctx, 'feature', 'f1', { include: ['g1'], exclude: ['gp', 'g1'] });
    const body = (graph.post.mock.calls[0] as unknown as [string, string, string[], { assignments: Array<{ target: { '@odata.type': string; groupId: string } }> }])[3];
    expect(body.assignments.map((a) => [a.target['@odata.type'], a.target.groupId])).toEqual([
      ['#microsoft.graph.groupAssignmentTarget', 'g1'],
      ['#microsoft.graph.exclusionGroupAssignmentTarget', 'gp'],
    ]);
    const res = await provider.driverAction(ctx, 'd1', 'approve', ['a', 'b'], '2026-12-01T00:00:00Z');
    expect(graph.post.mock.calls[1][3]).toEqual({ actionName: 'approve', driverIds: ['a', 'b'], deploymentDate: '2026-12-01T00:00:00Z' });
    expect(res).toEqual({ successful: ['a'], failed: ['b'], notFound: [] });
  });

  it('recognises Autopatch policies by name', () => {
    expect(isAutopatchPolicy('Windows Autopatch - Feature Update Policy')).toBe(true);
    expect(isAutopatchPolicy('ZSC-Feature-Standard')).toBe(false);
  });
});

function policies(over: Partial<WindowsUpdatePolicies> = {}): WindowsUpdatePolicies {
  return { rings: [], featureProfiles: [], qualityProfiles: [], driverProfiles: [], ...over };
}

function ops(over: Partial<WindowsUpdateOperations> = {}, pol: WindowsUpdatePolicies = policies()) {
  return {
    getPolicies: vi.fn(async () => ({ available: true as const, data: pol })),
    listFeatureVersions: vi.fn(async () => ({ available: true as const, data: [{ version: 'Windows 11, version 24H2', displayName: 'Windows 11, version 24H2', releaseDate: null, endOfSupportDate: null }] })),
    createFeatureProfile: vi.fn(async () => ({ id: 'new-f' })),
    updateFeatureProfile: vi.fn(async () => undefined),
    assignProfile: vi.fn(async () => undefined),
    setRingPause: vi.fn(async () => undefined),
    createDriverProfile: vi.fn(async () => ({ id: 'new-d' })),
    listDriverInventory: vi.fn(async () => []),
    driverAction: vi.fn(async () => ({ successful: ['x'], failed: [], notFound: [] })),
    syncDriverInventory: vi.fn(async () => undefined),
    ...over,
  } as unknown as WindowsUpdateOperations & Record<string, ReturnType<typeof vi.fn>>;
}

describe('windows update jobs', () => {
  const featurePayload = { tenantDisplayName: 'Contoso', stage: 'standard', featureUpdateVersion: 'Windows 11, version 24H2', groupIds: ['g-all'], groupNames: ['Alle Windows-Geraete'] };

  it('creates the standard profile and excludes existing pilot groups', async () => {
    const pilot = { id: 'fp', name: FEATURE_PROFILE_NAMES.pilot, featureUpdateVersion: 'Windows 11, version 25H2', rollout: null, endOfSupportDate: null, assignments: [{ kind: 'group' as const, groupId: 'g-pilot', exclude: false }], managedByConsole: true, managedByAutopatch: false };
    const o = ops({}, policies({ featureProfiles: [pilot] }));
    registerWindowsUpdateJobs(o);
    const result = await getRegisteredJob('updates.feature-profile')!.handler({ ...base, payload: featurePayload });
    expect(result.success).toBe(true);
    expect(o.createFeatureProfile).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ displayName: 'ZSC-Feature-Standard', featureUpdateVersion: 'Windows 11, version 24H2' }));
    expect(o.assignProfile).toHaveBeenCalledWith(expect.anything(), 'feature', 'new-f', { include: ['g-all'], exclude: ['g-pilot'] });
  });

  it('refuses when Autopatch manages feature updates and rejects unknown versions', async () => {
    const autopatch = { id: 'fa', name: 'Windows Autopatch - DSS', featureUpdateVersion: 'x', rollout: null, endOfSupportDate: null, assignments: [], managedByConsole: false, managedByAutopatch: true };
    registerWindowsUpdateJobs(ops({}, policies({ featureProfiles: [autopatch] })));
    expect((await getRegisteredJob('updates.feature-profile')!.handler({ ...base, payload: featurePayload })).error?.code).toBe('AUTOPATCH_ACTIVE');
    await expect(getRegisteredJob('updates.feature-profile')!.previewGenerator!({ ...base, payload: featurePayload })).rejects.toThrow('Autopatch');

    const o = ops();
    registerWindowsUpdateJobs(o);
    expect((await getRegisteredJob('updates.feature-profile')!.handler({ ...base, payload: { ...featurePayload, featureUpdateVersion: '25H9' } })).error?.code).toBe('UNKNOWN_VERSION');
    expect(o.createFeatureProfile).not.toHaveBeenCalled();
  });

  it('pilot stage re-assigns the standard profile with the pilot groups excluded', async () => {
    const standard = { id: 'fs', name: FEATURE_PROFILE_NAMES.standard, featureUpdateVersion: 'Windows 11, version 24H2', rollout: null, endOfSupportDate: null, assignments: [{ kind: 'group' as const, groupId: 'g-all', exclude: false }], managedByConsole: true, managedByAutopatch: false };
    const o = ops({}, policies({ featureProfiles: [standard] }));
    registerWindowsUpdateJobs(o);
    await getRegisteredJob('updates.feature-profile')!.handler({ ...base, payload: { ...featurePayload, stage: 'pilot', groupIds: ['g-pilot'], groupNames: ['Pilot'] } });
    expect(o.assignProfile).toHaveBeenCalledWith(expect.anything(), 'feature', 'new-f', { include: ['g-pilot'] });
    expect(o.assignProfile).toHaveBeenCalledWith(expect.anything(), 'feature', 'fs', { include: ['g-all'], exclude: ['g-pilot'] });
  });

  it('pauses a ring with a 35-day warning', async () => {
    const ring = { id: 'r1', name: 'Ring Breit', qualityDeferralDays: 7, featureDeferralDays: 0, qualityDeadlineDays: 3, featureDeadlineDays: 7, graceDays: 2, qualityPaused: false, featurePaused: false, qualityPauseExpiry: null, featurePauseExpiry: null, allowWindows11Upgrade: false, driversExcluded: false, assignments: [], managedByConsole: false };
    const o = ops({}, policies({ rings: [ring] }));
    registerWindowsUpdateJobs(o);
    const payload = { ringId: 'r1', ringName: 'Ring Breit', kind: 'quality', paused: true };
    const preview = await getRegisteredJob('updates.ring-pause')!.previewGenerator!({ ...base, payload });
    expect(preview.warnings[0]).toContain('35 Tage');
    expect((await getRegisteredJob('updates.ring-pause')!.handler({ ...base, payload })).success).toBe(true);
    expect(o.setRingPause).toHaveBeenCalledWith(expect.anything(), 'r1', 'quality', true);
  });

  it('only acts on console driver policies and reports partial results', async () => {
    const foreign = { id: 'dx', name: 'Kunden-Treiber', approvalType: 'automatic' as const, deferralDays: 0, newUpdates: 0, deviceReporting: 0, lastInventorySync: null, assignments: [], managedByConsole: false, managedByAutopatch: false };
    const own = { ...foreign, id: 'dp', name: DRIVER_PROFILE_NAMES.pilot, managedByConsole: true };
    const o = ops({ driverAction: vi.fn(async () => ({ successful: ['a'], failed: [], notFound: ['b'] })) }, policies({ driverProfiles: [foreign, own] }));
    registerWindowsUpdateJobs(o);
    const job = getRegisteredJob('updates.driver-action')!;
    expect((await job.handler({ ...base, payload: { profileId: 'dx', profileName: 'Kunden-Treiber', action: 'approve', drivers: [{ id: 'a', name: 'x', version: null }] } })).error?.code).toBe('NOT_CONSOLE_POLICY');
    const partial = await job.handler({ ...base, payload: { profileId: 'dp', profileName: own.name, action: 'approve', drivers: [{ id: 'a', name: 'x', version: '1' }, { id: 'b', name: 'y', version: '2' }] } });
    expect(partial.error?.code).toBe('DRIVER_ACTION_PARTIAL');
    expect(partial.data).toMatchObject({ succeeded: 1, failed: 1 });
  });

  it('creates driver profiles with manual approval and syncs the inventory', async () => {
    const o = ops();
    registerWindowsUpdateJobs(o);
    const result = await getRegisteredJob('updates.driver-profile')!.handler({ ...base, payload: { tenantDisplayName: 'Contoso', stage: 'pilot', groupIds: ['g-pilot'], groupNames: ['Pilot'] } });
    expect(result.success).toBe(true);
    expect(o.createDriverProfile).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ displayName: 'ZSC-Treiber-Pilot' }));
    expect(o.syncDriverInventory).toHaveBeenCalledWith(expect.anything(), 'new-d');
  });
});

describe('driver inbox', () => {
  const driver = (over: Partial<DriverInventoryItem>): DriverInventoryItem => ({ id: 'x', name: 'Intel Graphics', version: '31.0.1', manufacturer: 'Intel', driverClass: 'Display', releaseDate: '2026-11-01T00:00:00Z', applicableDevices: 4, approvalStatus: 'needsReview', category: 'recommended', deployDate: null, ...over });

  it('groups the same driver across tenants and proposes broad release after the pilot wait', () => {
    const inbox = buildDriverInbox(
      [
        { tenantId: 'a', tenantName: 'Kunde A', pilot: { profileId: 'pa', items: [driver({ id: 'a1', approvalStatus: 'approved', deployDate: '2026-11-10T00:00:00Z' })] }, broad: { profileId: 'ba', items: [driver({ id: 'a2' })] } },
        { tenantId: 'b', tenantName: 'Kunde B', pilot: { profileId: 'pb', items: [driver({ id: 'b1' })] }, broad: null },
      ],
      { now: new Date('2026-11-29T00:00:00Z'), pilotDays: 7 }
    );
    expect(inbox).toHaveLength(1);
    expect(inbox[0].tenants.find((t) => t.tenantId === 'a')?.readyForBroad).toBe(true);
    expect(inbox[0].tenants.find((t) => t.tenantId === 'b')?.readyForBroad).toBe(false);
  });

  it('does not propose before the wait has passed', () => {
    const inbox = buildDriverInbox([{ tenantId: 'a', tenantName: 'A', pilot: { profileId: 'p', items: [driver({ approvalStatus: 'approved', deployDate: '2026-11-27T00:00:00Z' })] }, broad: { profileId: 'b', items: [driver({})] } }], { now: new Date('2026-11-29T00:00:00Z'), pilotDays: 7 });
    expect(inbox[0].tenants[0].readyForBroad).toBe(false);
  });
});

describe('windows update checks', () => {
  const policySnapshot = {
    conditionalAccess: { available: false as const, reason: 'permission-missing' as const, missingPermission: 'x', detail: null },
    securityDefaultsEnabled: { available: false as const, reason: 'permission-missing' as const, missingPermission: 'x', detail: null },
    authenticationMethods: { available: false as const, reason: 'permission-missing' as const, missingPermission: 'x', detail: null },
    authorization: { available: false as const, reason: 'permission-missing' as const, missingPermission: 'x', detail: null },
    globalAdminCount: { available: false as const, reason: 'permission-missing' as const, missingPermission: 'x', detail: null },
    domains: { available: false as const, reason: 'permission-missing' as const, missingPermission: 'x', detail: null },
    compliancePolicyCount: { available: false as const, reason: 'permission-missing' as const, missingPermission: 'x', detail: null },
    sharePointSharing: { available: false as const, reason: 'permission-missing' as const, missingPermission: 'x', detail: null },
  };

  it('rates patch level, unsupported releases and missing feature control', () => {
    const revisions = catalogRevisions(catalogFixture.value);
    const summary = summarizePatchLevel(
      [
        { managedDeviceId: 'a', deviceName: 'PC1', osVersion: '10.0.22621.2134', lastSyncAt: null },
        { managedDeviceId: 'b', deviceName: 'PC2', osVersion: '10.0.22000.100', lastSyncAt: null },
      ],
      revisions
    );
    const checks = evaluateChecks({ policies: policySnapshot as never, mailAuth: null, adminsWithoutMfa: null, windowsUpdates: { summary, policies: policies() } });
    expect(checks.find((c) => c.id === 'windows-current-cu')?.status).toBe('fail');
    expect(checks.find((c) => c.id === 'windows-supported-release')?.status).toBe('fail');
    expect(checks.find((c) => c.id === 'feature-update-policy')?.status).toBe('warn');
    expect(checks.find((c) => c.id === 'update-ring-present')?.status).toBe('fail');
  });

  it('says unknown when the catalog is not readable', () => {
    const summary = summarizePatchLevel([{ managedDeviceId: 'a', deviceName: 'PC1', osVersion: '10.0.26100.1', lastSyncAt: null }], null);
    const checks = evaluateChecks({ policies: policySnapshot as never, mailAuth: null, adminsWithoutMfa: null, windowsUpdates: { summary, policies: null } });
    expect(checks.find((c) => c.id === 'windows-current-cu')?.status).toBe('unknown');
  });
});

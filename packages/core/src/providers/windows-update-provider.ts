/**
 * Windows-Update-Provider: Katalog, Update-Ringe, Feature-, Qualitaets- und
 * Treiberrichtlinien eines Tenants (Microsoft Graph, beta).
 *
 * Quellen laut Microsoft-Doku:
 * - Katalog: GET beta/admin/windows/updates/catalog/entries (WindowsUpdates.Read.All)
 * - Feature-Versionen: GET beta/deviceManagement/windowsUpdateCatalogItems
 * - Ringe: deviceConfigurations vom Typ windowsUpdateForBusinessConfiguration
 * - Feature/Qualitaet/Treiber: windowsFeatureUpdateProfiles,
 *   windowsQualityUpdateProfiles, windowsDriverUpdateProfiles
 *
 * Geschrieben wird nur in Richtlinien mit Praefix ZSC- (von der Konsole
 * angelegt) sowie die Pause eines Rings. Richtlinien von Autopatch oder vom
 * Kunden bleiben unberuehrt; das sichern die Jobs ab.
 */

import type {
  DriverApprovalStatus,
  DriverInventoryItem,
  FeatureUpdateVersionOption,
  CapabilityResult,
  UpdateAssignmentTarget,
  WindowsCatalogRevision,
  WindowsUpdatePolicies,
} from '@zerostress/types';
import { BaseResourceProvider, type ProviderContext } from './resource-provider.js';
import { GraphClient } from './graph-client.js';
import { GraphApiError } from '../errors.js';
import { GRAPH_BETA } from './remediation-provider.js';

export const CONSOLE_POLICY_PREFIX = 'ZSC-';
const CATALOG_MAX = 60;

interface GraphAssignment {
  target?: { '@odata.type'?: string; groupId?: string | null } | null;
}

interface GraphRing {
  id: string;
  displayName: string;
  qualityUpdatesDeferralPeriodInDays?: number | null;
  featureUpdatesDeferralPeriodInDays?: number | null;
  deadlineForQualityUpdatesInDays?: number | null;
  deadlineForFeatureUpdatesInDays?: number | null;
  deadlineGracePeriodInDays?: number | null;
  qualityUpdatesPaused?: boolean | null;
  featureUpdatesPaused?: boolean | null;
  qualityUpdatesPauseExpiryDateTime?: string | null;
  featureUpdatesPauseExpiryDateTime?: string | null;
  allowWindows11Upgrade?: boolean | null;
  driversExcluded?: boolean | null;
  assignments?: GraphAssignment[] | null;
}

interface GraphFeatureProfile {
  id: string;
  displayName: string;
  description?: string | null;
  featureUpdateVersion: string;
  rolloutSettings?: { offerStartDateTimeInUTC?: string | null; offerEndDateTimeInUTC?: string | null; offerIntervalInDays?: number | null } | null;
  endOfSupportDate?: string | null;
  assignments?: GraphAssignment[] | null;
}

interface GraphQualityProfile {
  id: string;
  displayName: string;
  description?: string | null;
  releaseDateDisplayName?: string | null;
  assignments?: GraphAssignment[] | null;
}

interface GraphDriverProfile {
  id: string;
  displayName: string;
  description?: string | null;
  approvalType?: string | null;
  deploymentDeferralInDays?: number | null;
  newUpdates?: number | null;
  deviceReporting?: number | null;
  inventorySyncStatus?: { lastSuccessfulSyncDateTime?: string | null } | null;
  assignments?: GraphAssignment[] | null;
}

interface GraphDriverInventory {
  id: string;
  name: string;
  version?: string | null;
  manufacturer?: string | null;
  driverClass?: string | null;
  releaseDateTime?: string | null;
  applicableDeviceCount?: number | null;
  approvalStatus?: string | null;
  category?: string | null;
  deployDateTime?: string | null;
}

interface GraphCatalogEntry {
  id: string;
  displayName?: string | null;
  releaseDateTime?: string | null;
  qualityUpdateClassification?: string | null;
  qualityUpdateCadence?: string | null;
  productRevisions?: Array<{
    version?: string | null;
    product?: string | null;
    releaseDateTime?: string | null;
    osBuild?: { majorVersion?: number; minorVersion?: number; buildNumber?: number; updateBuildRevision?: number } | null;
  }> | null;
}

interface GraphFeatureCatalogItem {
  '@odata.type'?: string;
  id: string;
  displayName?: string | null;
  version?: string | null;
  releaseDateTime?: string | null;
  endOfSupportDate?: string | null;
}

export interface DriverActionResult {
  successful: string[];
  failed: string[];
  notFound: string[];
}

type Unavailable = Exclude<CapabilityResult<never>, { available: true }>;

function asUnavailable(error: unknown, permission: string): Unavailable | null {
  if (!(error instanceof GraphApiError)) return null;
  if (error.isAuthError) return { available: false, reason: 'permission-missing', missingPermission: permission, detail: error.message };
  if (error.statusCode === 400 || error.statusCode === 404) return { available: false, reason: 'not-licensed', missingPermission: null, detail: error.message };
  return null;
}

export function mapAssignmentTarget(a: GraphAssignment): UpdateAssignmentTarget {
  const type = a.target?.['@odata.type'] ?? '';
  if (type.endsWith('exclusionGroupAssignmentTarget') && a.target?.groupId) return { kind: 'group', groupId: a.target.groupId, exclude: true };
  if (type.endsWith('groupAssignmentTarget') && a.target?.groupId) return { kind: 'group', groupId: a.target.groupId, exclude: false };
  if (type.endsWith('allDevicesAssignmentTarget')) return { kind: 'allDevices' };
  if (type.endsWith('allLicensedUsersAssignmentTarget')) return { kind: 'allUsers' };
  return { kind: 'other' };
}

/** Autopatch legt Richtlinien mit festem Praefix an ("Windows Autopatch - ..."). */
export function isAutopatchPolicy(name: string, description?: string | null): boolean {
  return /^windows autopatch/i.test(name) || /autopatch/i.test(description ?? '');
}

export function isConsolePolicy(name: string): boolean {
  return name.startsWith(CONSOLE_POLICY_PREFIX);
}

function oneOf<T extends string>(value: string | null | undefined, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value ?? '') ? (value as T) : fallback;
}

/** Katalogeintraege in Build-Revisionen zerlegen (eine Zeile je Build und Update). */
export function catalogRevisions(entries: GraphCatalogEntry[]): WindowsCatalogRevision[] {
  const out: WindowsCatalogRevision[] = [];
  for (const e of entries) {
    for (const r of e.productRevisions ?? []) {
      const build = r.osBuild?.buildNumber;
      const ubr = r.osBuild?.updateBuildRevision;
      if (typeof build !== 'number' || typeof ubr !== 'number') continue;
      out.push({
        build,
        ubr,
        product: r.product ?? 'Windows',
        version: r.version ?? '',
        releaseDate: r.releaseDateTime ?? e.releaseDateTime ?? null,
        classification: e.qualityUpdateClassification === 'security' ? 'security' : e.qualityUpdateClassification === 'nonSecurity' ? 'nonSecurity' : 'unknown',
        cadence: e.qualityUpdateCadence === 'monthly' ? 'monthly' : e.qualityUpdateCadence === 'outOfBand' ? 'outOfBand' : 'unknown',
        catalogEntryId: e.id,
        catalogDisplayName: e.displayName ?? e.id,
      });
    }
  }
  return out;
}

export class WindowsUpdateProvider extends BaseResourceProvider {
  readonly name = 'windows-updates';
  readonly requiredScopes = ['DeviceManagementConfiguration.ReadWrite.All'];
  private readonly catalogScopes = ['WindowsUpdates.Read.All'];

  constructor(private readonly graphClient: GraphClient) {
    super();
  }

  /** Kumulative Updates der letzten Monate mit ihren Build-Revisionen. */
  async getCatalogRevisions(ctx: ProviderContext): Promise<CapabilityResult<WindowsCatalogRevision[]>> {
    this.validateContext(ctx);
    const filter = encodeURIComponent("isof('microsoft.graph.windowsUpdates.qualityUpdateCatalogEntry')");
    const expand = encodeURIComponent('microsoft.graph.windowsUpdates.qualityUpdateCatalogEntry/productRevisions');
    try {
      const { items } = await this.graphClient.getAllPages<GraphCatalogEntry>(
        ctx.tenantId as string,
        `${GRAPH_BETA}/admin/windows/updates/catalog/entries?$filter=${filter}&$orderby=releaseDateTime desc&$expand=${expand}&$top=20`,
        this.catalogScopes,
        { maxItems: CATALOG_MAX }
      );
      return { available: true, data: catalogRevisions(items) };
    } catch (error) {
      const unavailable = asUnavailable(error, 'WindowsUpdates.Read.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }

  /** Zulaessige Werte fuer featureUpdateVersion aus Intunes Katalog. */
  async listFeatureVersions(ctx: ProviderContext): Promise<CapabilityResult<FeatureUpdateVersionOption[]>> {
    this.validateContext(ctx);
    try {
      const { items } = await this.graphClient.getAllPages<GraphFeatureCatalogItem>(ctx.tenantId as string, `${GRAPH_BETA}/deviceManagement/windowsUpdateCatalogItems`, this.requiredScopes, { maxItems: 200 });
      const versions = items
        .filter((i) => (i['@odata.type'] ?? '').endsWith('windowsFeatureUpdateCatalogItem') && i.version)
        .map((i) => ({ version: i.version as string, displayName: i.displayName ?? (i.version as string), releaseDate: i.releaseDateTime ?? null, endOfSupportDate: i.endOfSupportDate ?? null }))
        .sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''));
      return { available: true, data: versions };
    } catch (error) {
      const unavailable = asUnavailable(error, 'DeviceManagementConfiguration.Read.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }

  async getPolicies(ctx: ProviderContext): Promise<CapabilityResult<WindowsUpdatePolicies>> {
    this.validateContext(ctx);
    const tenantId = ctx.tenantId as string;
    const ringFilter = encodeURIComponent("isof('microsoft.graph.windowsUpdateForBusinessConfiguration')");
    try {
      const [rings, features, qualities, drivers] = await Promise.all([
        this.graphClient.getAllPages<GraphRing>(tenantId, `${GRAPH_BETA}/deviceManagement/deviceConfigurations?$filter=${ringFilter}&$expand=assignments`, this.requiredScopes),
        this.graphClient.getAllPages<GraphFeatureProfile>(tenantId, `${GRAPH_BETA}/deviceManagement/windowsFeatureUpdateProfiles?$expand=assignments`, this.requiredScopes),
        this.graphClient.getAllPages<GraphQualityProfile>(tenantId, `${GRAPH_BETA}/deviceManagement/windowsQualityUpdateProfiles?$expand=assignments`, this.requiredScopes),
        this.graphClient.getAllPages<GraphDriverProfile>(tenantId, `${GRAPH_BETA}/deviceManagement/windowsDriverUpdateProfiles?$expand=assignments`, this.requiredScopes),
      ]);
      const targets = (a?: GraphAssignment[] | null) => (a ?? []).map(mapAssignmentTarget);
      return {
        available: true,
        data: {
          rings: rings.items.map((r) => ({
            id: r.id,
            name: r.displayName,
            qualityDeferralDays: r.qualityUpdatesDeferralPeriodInDays ?? null,
            featureDeferralDays: r.featureUpdatesDeferralPeriodInDays ?? null,
            qualityDeadlineDays: r.deadlineForQualityUpdatesInDays ?? null,
            featureDeadlineDays: r.deadlineForFeatureUpdatesInDays ?? null,
            graceDays: r.deadlineGracePeriodInDays ?? null,
            qualityPaused: r.qualityUpdatesPaused === true,
            featurePaused: r.featureUpdatesPaused === true,
            qualityPauseExpiry: r.qualityUpdatesPauseExpiryDateTime ?? null,
            featurePauseExpiry: r.featureUpdatesPauseExpiryDateTime ?? null,
            allowWindows11Upgrade: r.allowWindows11Upgrade ?? null,
            driversExcluded: r.driversExcluded ?? null,
            assignments: targets(r.assignments),
            managedByConsole: isConsolePolicy(r.displayName),
          })),
          featureProfiles: features.items.map((f) => ({
            id: f.id,
            name: f.displayName,
            featureUpdateVersion: f.featureUpdateVersion,
            rollout: f.rolloutSettings ? { start: f.rolloutSettings.offerStartDateTimeInUTC ?? null, end: f.rolloutSettings.offerEndDateTimeInUTC ?? null, intervalDays: f.rolloutSettings.offerIntervalInDays ?? null } : null,
            endOfSupportDate: f.endOfSupportDate ?? null,
            assignments: targets(f.assignments),
            managedByConsole: isConsolePolicy(f.displayName),
            managedByAutopatch: isAutopatchPolicy(f.displayName, f.description),
          })),
          qualityProfiles: qualities.items.map((q) => ({ id: q.id, name: q.displayName, releaseDisplayName: q.releaseDateDisplayName ?? null, assignments: targets(q.assignments), managedByAutopatch: isAutopatchPolicy(q.displayName, q.description) })),
          driverProfiles: drivers.items.map((d) => ({
            id: d.id,
            name: d.displayName,
            approvalType: d.approvalType === 'automatic' ? 'automatic' : 'manual',
            deferralDays: d.deploymentDeferralInDays ?? null,
            newUpdates: d.newUpdates ?? 0,
            deviceReporting: d.deviceReporting ?? 0,
            lastInventorySync: d.inventorySyncStatus?.lastSuccessfulSyncDateTime ?? null,
            assignments: targets(d.assignments),
            managedByConsole: isConsolePolicy(d.displayName),
            managedByAutopatch: isAutopatchPolicy(d.displayName, d.description),
          })),
        },
      };
    } catch (error) {
      const unavailable = asUnavailable(error, 'DeviceManagementConfiguration.Read.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }

  // ---- Schreiben (nur aus Jobs) ----

  async createFeatureProfile(ctx: ProviderContext, input: { displayName: string; featureUpdateVersion: string; rollout?: { start: string; end?: string | null; intervalDays?: number | null } | null; description: string }): Promise<{ id: string }> {
    this.validateContext(ctx);
    return this.graphClient.post<{ id: string }>(ctx.tenantId as string, `${GRAPH_BETA}/deviceManagement/windowsFeatureUpdateProfiles`, this.requiredScopes, {
      '@odata.type': '#microsoft.graph.windowsFeatureUpdateProfile',
      displayName: input.displayName,
      description: input.description,
      featureUpdateVersion: input.featureUpdateVersion,
      rolloutSettings: input.rollout ? rolloutBody(input.rollout) : null,
    });
  }

  async updateFeatureProfile(ctx: ProviderContext, profileId: string, input: { featureUpdateVersion: string; rollout?: { start: string; end?: string | null; intervalDays?: number | null } | null }): Promise<void> {
    this.validateContext(ctx);
    await this.graphClient.patch(ctx.tenantId as string, `${GRAPH_BETA}/deviceManagement/windowsFeatureUpdateProfiles/${encodeURIComponent(profileId)}`, this.requiredScopes, {
      '@odata.type': '#microsoft.graph.windowsFeatureUpdateProfile',
      featureUpdateVersion: input.featureUpdateVersion,
      rolloutSettings: input.rollout ? rolloutBody(input.rollout) : null,
    });
  }

  /**
   * Zuweisung an Gruppen, optional mit ausgeschlossenen Gruppen. Sendet immer
   * die vollstaendige Liste (ob /assign ersetzt, ist nicht dokumentiert; fuer
   * konsoleneigene Richtlinien ist die Liste ohnehin vollstaendig bekannt).
   */
  async assignProfile(ctx: ProviderContext, kind: 'feature' | 'driver', profileId: string, groups: { include: string[]; exclude?: string[] }): Promise<void> {
    this.validateContext(ctx);
    const collection = kind === 'feature' ? 'windowsFeatureUpdateProfiles' : 'windowsDriverUpdateProfiles';
    const assignmentType = kind === 'feature' ? '#microsoft.graph.windowsFeatureUpdateProfileAssignment' : '#microsoft.graph.windowsDriverUpdateProfileAssignment';
    const target = (groupId: string, exclude: boolean) => ({
      '@odata.type': assignmentType,
      target: { '@odata.type': exclude ? '#microsoft.graph.exclusionGroupAssignmentTarget' : '#microsoft.graph.groupAssignmentTarget', groupId, deviceAndAppManagementAssignmentFilterId: null, deviceAndAppManagementAssignmentFilterType: 'none' },
    });
    const excluded = (groups.exclude ?? []).filter((g) => !groups.include.includes(g));
    await this.graphClient.post(ctx.tenantId as string, `${GRAPH_BETA}/deviceManagement/${collection}/${encodeURIComponent(profileId)}/assign`, this.requiredScopes, {
      assignments: [...groups.include.map((g) => target(g, false)), ...excluded.map((g) => target(g, true))],
    });
  }

  /** Ring pausieren oder fortsetzen (Pause gilt hoechstens 35 Tage). */
  async setRingPause(ctx: ProviderContext, ringId: string, kind: 'quality' | 'feature', paused: boolean): Promise<void> {
    this.validateContext(ctx);
    await this.graphClient.patch(ctx.tenantId as string, `${GRAPH_BETA}/deviceManagement/deviceConfigurations/${encodeURIComponent(ringId)}`, this.requiredScopes, {
      '@odata.type': '#microsoft.graph.windowsUpdateForBusinessConfiguration',
      [kind === 'quality' ? 'qualityUpdatesPaused' : 'featureUpdatesPaused']: paused,
    });
  }

  async createDriverProfile(ctx: ProviderContext, input: { displayName: string; description: string }): Promise<{ id: string }> {
    this.validateContext(ctx);
    return this.graphClient.post<{ id: string }>(ctx.tenantId as string, `${GRAPH_BETA}/deviceManagement/windowsDriverUpdateProfiles`, this.requiredScopes, {
      '@odata.type': '#microsoft.graph.windowsDriverUpdateProfile',
      displayName: input.displayName,
      description: input.description,
      approvalType: 'manual',
    });
  }

  async listDriverInventory(ctx: ProviderContext, profileId: string): Promise<DriverInventoryItem[]> {
    this.validateContext(ctx);
    const { items } = await this.graphClient.getAllPages<GraphDriverInventory>(ctx.tenantId as string, `${GRAPH_BETA}/deviceManagement/windowsDriverUpdateProfiles/${encodeURIComponent(profileId)}/driverInventories`, this.requiredScopes, { maxItems: 2000 });
    return items.map((d) => ({
      id: d.id,
      name: d.name,
      version: d.version ?? null,
      manufacturer: d.manufacturer ?? null,
      driverClass: d.driverClass ?? null,
      releaseDate: d.releaseDateTime ?? null,
      applicableDevices: d.applicableDeviceCount ?? 0,
      approvalStatus: oneOf<DriverApprovalStatus>(d.approvalStatus, ['needsReview', 'approved', 'declined', 'suspended'], 'needsReview'),
      category: oneOf(d.category, ['recommended', 'previouslyApproved', 'other'] as const, 'other'),
      deployDate: d.deployDateTime ?? null,
    }));
  }

  /** Freigeben, ablehnen oder zurueckstellen; Graph meldet Teilerfolg je Treiber. */
  async driverAction(ctx: ProviderContext, profileId: string, action: 'approve' | 'decline' | 'suspend', driverIds: string[], deploymentDate: string | null): Promise<DriverActionResult> {
    this.validateContext(ctx);
    const res = await this.graphClient.post<{ value?: { successfulDriverIds?: string[]; failedDriverIds?: string[]; notFoundDriverIds?: string[] } }>(
      ctx.tenantId as string,
      `${GRAPH_BETA}/deviceManagement/windowsDriverUpdateProfiles/${encodeURIComponent(profileId)}/executeAction`,
      this.requiredScopes,
      { actionName: action, driverIds, ...(deploymentDate ? { deploymentDate } : {}) }
    );
    return { successful: res?.value?.successfulDriverIds ?? [], failed: res?.value?.failedDriverIds ?? [], notFound: res?.value?.notFoundDriverIds ?? [] };
  }

  async syncDriverInventory(ctx: ProviderContext, profileId: string): Promise<void> {
    this.validateContext(ctx);
    await this.graphClient.post(ctx.tenantId as string, `${GRAPH_BETA}/deviceManagement/windowsDriverUpdateProfiles/${encodeURIComponent(profileId)}/syncInventory`, this.requiredScopes, {});
  }
}

function rolloutBody(rollout: { start: string; end?: string | null; intervalDays?: number | null }) {
  return {
    offerStartDateTimeInUTC: rollout.start,
    offerEndDateTimeInUTC: rollout.end ?? null,
    offerIntervalInDays: rollout.intervalDays ?? null,
  };
}

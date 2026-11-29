/**
 * Jobs fuer Windows-Updates: Feature-Release festhalten oder freigeben,
 * Update-Ring pausieren, Treiberrichtlinien fuer Pilot und Breit anlegen,
 * Treiber freigeben, ablehnen oder zurueckstellen.
 *
 * Grundsaetze:
 * - Geschrieben wird nur in Richtlinien mit Praefix ZSC- (Konsole), nie in
 *   Richtlinien von Autopatch oder vom Kunden; einzige Ausnahme ist die
 *   dokumentierte Pause eines Update-Rings.
 * - Liegen Autopatch-Feature-Richtlinien im Tenant, legt die Konsole keine
 *   eigenen an (zwei Steuerungen widersprechen sich).
 * - Pilotgruppen werden in der Standard-Richtlinie ausgeschlossen, damit ein
 *   Geraet nie zwei Zielversionen hat.
 */

import { registerJob, jobFailure, type JobContext, type JobResult, type PreviewContext, type PreviewResult } from './job-types.js';
import { CONSOLE_POLICY_PREFIX, type DriverActionResult, type WindowsUpdateProvider } from '../providers/windows-update-provider.js';
import type { ProviderContext } from '../providers/resource-provider.js';
import type { FeatureUpdateProfileInfo, WindowsUpdatePolicies } from '@zerostress/types';

export type WindowsUpdateOperations = Pick<
  WindowsUpdateProvider,
  'getPolicies' | 'listFeatureVersions' | 'createFeatureProfile' | 'updateFeatureProfile' | 'assignProfile' | 'setRingPause' | 'createDriverProfile' | 'listDriverInventory' | 'driverAction' | 'syncDriverInventory'
>;

export type FeatureStage = 'standard' | 'pilot';
export type DriverStage = 'pilot' | 'broad';

export const FEATURE_PROFILE_NAMES: Record<FeatureStage, string> = { standard: `${CONSOLE_POLICY_PREFIX}Feature-Standard`, pilot: `${CONSOLE_POLICY_PREFIX}Feature-Pilot` };
export const DRIVER_PROFILE_NAMES: Record<DriverStage, string> = { pilot: `${CONSOLE_POLICY_PREFIX}Treiber-Pilot`, broad: `${CONSOLE_POLICY_PREFIX}Treiber-Breit` };

interface FeatureProfilePayload {
  tenantDisplayName: string;
  stage: FeatureStage;
  featureUpdateVersion: string;
  groupIds: string[];
  groupNames: string[];
  rollout?: { start: string; end?: string | null; intervalDays?: number | null } | null;
}

interface RingPausePayload {
  ringId: string;
  ringName: string;
  kind: 'quality' | 'feature';
  paused: boolean;
}

interface DriverProfilePayload {
  tenantDisplayName: string;
  stage: DriverStage;
  groupIds: string[];
  groupNames: string[];
}

interface DriverActionPayload {
  profileId: string;
  profileName: string;
  action: 'approve' | 'decline' | 'suspend';
  drivers: Array<{ id: string; name: string; version: string | null }>;
  deploymentDate?: string | null;
}

const actionLabels: Record<DriverActionPayload['action'], string> = { approve: 'freigeben', decline: 'ablehnen', suspend: 'zurueckstellen' };

async function loadPolicies(ops: WindowsUpdateOperations, ctx: ProviderContext): Promise<WindowsUpdatePolicies> {
  const policies = await ops.getPolicies(ctx);
  if (!policies.available) throw new Error(`Update-Richtlinien nicht lesbar: ${policies.detail ?? policies.reason}`);
  return policies.data;
}

function includedGroups(profile: { assignments: FeatureUpdateProfileInfo['assignments'] } | undefined): string[] {
  return (profile?.assignments ?? []).flatMap((a) => (a.kind === 'group' && !a.exclude ? [a.groupId] : []));
}

function featureWarnings(policies: WindowsUpdatePolicies, payload: FeatureProfilePayload): string[] {
  const warnings = [
    'Feature-Update-Richtlinien stufen nie herab: Geraete mit neuerer Version bleiben, wo sie sind.',
    'Microsoft haelt das Update bei bekannten Problemen (Safeguard Hold) auf betroffener Hardware automatisch zurueck.',
    'Voraussetzungen je Geraet: Entra-joined oder hybrid, Diagnosedaten mindestens "Erforderlich", Dienst wlidsvc aktiv, Windows-Diagnosedaten fuer Intune im Tenant freigegeben.',
  ];
  const foreign = policies.featureProfiles.filter((f) => !f.managedByConsole && !f.managedByAutopatch);
  if (foreign.length > 0) warnings.push(`Weitere Feature-Update-Richtlinien im Tenant: ${foreign.map((f) => `${f.name} (${f.featureUpdateVersion})`).join(', ')}. Geraete sollten nur in einer davon stecken.`);
  if (payload.stage === 'pilot') warnings.push('Die Pilotgruppen werden in der Standard-Richtlinie ausgeschlossen, damit kein Geraet zwei Zielversionen hat.');
  const ringUpgrade = policies.rings.filter((r) => r.allowWindows11Upgrade);
  if (ringUpgrade.length > 0) warnings.push(`Update-Ringe mit "Windows 11-Upgrade zulassen": ${ringUpgrade.map((r) => r.name).join(', ')}. Die Feature-Update-Richtlinie hat Vorrang fuer zugewiesene Geraete.`);
  return warnings;
}

function registerFeatureProfileJob(ops: WindowsUpdateOperations): void {
  registerJob(
    { type: 'updates.feature-profile', displayName: 'Windows-Release festlegen', maxRetries: 1, timeoutSeconds: 120, concurrencyPerTenant: 1, requiresPreview: true },
    async (ctx: JobContext): Promise<JobResult> => {
      const payload = ctx.payload as unknown as FeatureProfilePayload;
      const providerCtx = { tenantId: ctx.tenantId, correlationId: ctx.correlationId };
      try {
        if (!payload.groupIds?.length) return { success: false, error: { code: 'NO_GROUPS', message: 'Keine Zielgruppe gewaehlt', retryable: false } };
        const policies = await loadPolicies(ops, providerCtx);
        if (policies.featureProfiles.some((f) => f.managedByAutopatch)) {
          return { success: false, error: { code: 'AUTOPATCH_ACTIVE', message: 'In diesem Tenant steuert Windows Autopatch die Feature-Updates; die Konsole legt keine konkurrierende Richtlinie an.', retryable: false } };
        }
        const versions = await ops.listFeatureVersions(providerCtx);
        if (versions.available && !versions.data.some((v) => v.version === payload.featureUpdateVersion)) {
          return { success: false, error: { code: 'UNKNOWN_VERSION', message: `"${payload.featureUpdateVersion}" ist keine gueltige Feature-Update-Version in Intune`, retryable: false } };
        }
        const name = FEATURE_PROFILE_NAMES[payload.stage];
        const existing = policies.featureProfiles.find((f) => f.name === name);
        const pilot = policies.featureProfiles.find((f) => f.name === FEATURE_PROFILE_NAMES.pilot);
        const standard = policies.featureProfiles.find((f) => f.name === FEATURE_PROFILE_NAMES.standard);
        const rollout = payload.stage === 'standard' ? payload.rollout ?? null : null;
        let profileId: string;
        if (existing) {
          await ops.updateFeatureProfile(providerCtx, existing.id, { featureUpdateVersion: payload.featureUpdateVersion, rollout });
          profileId = existing.id;
        } else {
          profileId = (await ops.createFeatureProfile(providerCtx, { displayName: name, featureUpdateVersion: payload.featureUpdateVersion, rollout, description: 'Von ZeroStress Cockpit verwaltet. Aenderungen bitte ueber die Konsole.' })).id;
        }
        if (payload.stage === 'standard') {
          await ops.assignProfile(providerCtx, 'feature', profileId, { include: payload.groupIds, exclude: includedGroups(pilot) });
        } else {
          await ops.assignProfile(providerCtx, 'feature', profileId, { include: payload.groupIds });
          // Standard behaelt ihre Gruppen, schliesst aber die neuen Pilotgruppen aus
          if (standard) await ops.assignProfile(providerCtx, 'feature', standard.id, { include: includedGroups(standard), exclude: payload.groupIds });
        }
        return { success: true, data: { profileId, profileName: name, featureUpdateVersion: payload.featureUpdateVersion, created: !existing, groups: payload.groupNames } };
      } catch (error) {
        return jobFailure('FEATURE_PROFILE_FAILED', error);
      }
    },
    async (ctx: PreviewContext): Promise<PreviewResult> => {
      const payload = ctx.payload as unknown as FeatureProfilePayload;
      const providerCtx = { tenantId: ctx.tenantId, correlationId: crypto.randomUUID() };
      const policies = await loadPolicies(ops, providerCtx);
      if (policies.featureProfiles.some((f) => f.managedByAutopatch)) throw new Error('In diesem Tenant steuert Windows Autopatch die Feature-Updates; die Konsole legt keine konkurrierende Richtlinie an.');
      const name = FEATURE_PROFILE_NAMES[payload.stage];
      const existing = policies.featureProfiles.find((f) => f.name === name);
      return {
        changes: [
          {
            objectType: 'feature-update-policy',
            objectId: existing?.id ?? name,
            objectDisplayName: `${name} in ${payload.tenantDisplayName}`,
            action: existing ? 'update' : 'create',
            before: existing ? { zielversion: existing.featureUpdateVersion, gruppen: includedGroups(existing).length } : {},
            after: {
              zielversion: payload.featureUpdateVersion,
              gruppen: payload.groupNames.join(', '),
              verteilung: payload.stage === 'standard' && payload.rollout ? `ab ${payload.rollout.start.slice(0, 10)}${payload.rollout.intervalDays ? `, alle ${payload.rollout.intervalDays} Tage eine weitere Welle` : ''}` : 'sofort',
            },
          },
        ],
        warnings: featureWarnings(policies, payload),
        estimatedDurationSeconds: 15,
      };
    }
  );
}

function registerRingPauseJob(ops: WindowsUpdateOperations): void {
  registerJob(
    { type: 'updates.ring-pause', displayName: 'Update-Ring pausieren oder fortsetzen', maxRetries: 1, timeoutSeconds: 60, concurrencyPerTenant: 2, requiresPreview: true },
    async (ctx: JobContext): Promise<JobResult> => {
      const payload = ctx.payload as unknown as RingPausePayload;
      try {
        await ops.setRingPause({ tenantId: ctx.tenantId, correlationId: ctx.correlationId }, payload.ringId, payload.kind, payload.paused);
        return { success: true, data: { ringId: payload.ringId, kind: payload.kind, paused: payload.paused } };
      } catch (error) {
        return jobFailure('RING_PAUSE_FAILED', error);
      }
    },
    async (ctx: PreviewContext): Promise<PreviewResult> => {
      const payload = ctx.payload as unknown as RingPausePayload;
      const policies = await loadPolicies(ops, { tenantId: ctx.tenantId, correlationId: crypto.randomUUID() });
      const ring = policies.rings.find((r) => r.id === payload.ringId);
      if (!ring) throw new Error('Update-Ring nicht gefunden');
      const label = payload.kind === 'quality' ? 'Qualitaetsupdates' : 'Feature-Updates';
      const current = payload.kind === 'quality' ? ring.qualityPaused : ring.featurePaused;
      const warnings = payload.paused
        ? [`${label} pausieren gilt hoechstens 35 Tage, danach laufen Updates automatisch weiter.`, 'Pausieren betrifft alle Geraete dieses Rings, auch Sicherheitsupdates.']
        : [`${label} laufen nach dem Fortsetzen nach den Einstellungen des Rings weiter.`];
      if (!ring.managedByConsole) warnings.push('Der Ring wurde nicht von der Konsole angelegt; geaendert wird nur die Pause.');
      return {
        changes: [{ objectType: 'update-ring', objectId: ring.id, objectDisplayName: ring.name, action: 'update', before: { [label]: current ? 'pausiert' : 'aktiv' }, after: { [label]: payload.paused ? 'pausiert' : 'aktiv' } }],
        warnings,
        estimatedDurationSeconds: 5,
      };
    }
  );
}

function registerDriverProfileJob(ops: WindowsUpdateOperations): void {
  registerJob(
    { type: 'updates.driver-profile', displayName: 'Treiberrichtlinie einrichten', maxRetries: 1, timeoutSeconds: 120, concurrencyPerTenant: 1, requiresPreview: true },
    async (ctx: JobContext): Promise<JobResult> => {
      const payload = ctx.payload as unknown as DriverProfilePayload;
      const providerCtx = { tenantId: ctx.tenantId, correlationId: ctx.correlationId };
      try {
        if (!payload.groupIds?.length) return { success: false, error: { code: 'NO_GROUPS', message: 'Keine Zielgruppe gewaehlt', retryable: false } };
        const policies = await loadPolicies(ops, providerCtx);
        if (policies.driverProfiles.some((d) => d.managedByAutopatch)) {
          return { success: false, error: { code: 'AUTOPATCH_ACTIVE', message: 'In diesem Tenant steuert Windows Autopatch die Treiber; die Konsole legt keine konkurrierende Richtlinie an.', retryable: false } };
        }
        const name = DRIVER_PROFILE_NAMES[payload.stage];
        const existing = policies.driverProfiles.find((d) => d.name === name);
        const profileId = existing?.id ?? (await ops.createDriverProfile(providerCtx, { displayName: name, description: 'Von ZeroStress Cockpit verwaltet: manuelle Freigabe, erst Pilot, dann Breit.' })).id;
        const pilot = policies.driverProfiles.find((d) => d.name === DRIVER_PROFILE_NAMES.pilot);
        const broad = policies.driverProfiles.find((d) => d.name === DRIVER_PROFILE_NAMES.broad);
        if (payload.stage === 'broad') {
          await ops.assignProfile(providerCtx, 'driver', profileId, { include: payload.groupIds, exclude: includedGroups(pilot) });
        } else {
          await ops.assignProfile(providerCtx, 'driver', profileId, { include: payload.groupIds });
          if (broad) await ops.assignProfile(providerCtx, 'driver', broad.id, { include: includedGroups(broad), exclude: payload.groupIds });
        }
        // Inventar sofort anstossen, sonst erscheinen Treiber erst nach dem naechsten Intune-Takt
        await ops.syncDriverInventory(providerCtx, profileId).catch(() => undefined);
        return { success: true, data: { profileId, profileName: name, created: !existing, groups: payload.groupNames } };
      } catch (error) {
        return jobFailure('DRIVER_PROFILE_FAILED', error);
      }
    },
    async (ctx: PreviewContext): Promise<PreviewResult> => {
      const payload = ctx.payload as unknown as DriverProfilePayload;
      const policies = await loadPolicies(ops, { tenantId: ctx.tenantId, correlationId: crypto.randomUUID() });
      if (policies.driverProfiles.some((d) => d.managedByAutopatch)) throw new Error('In diesem Tenant steuert Windows Autopatch die Treiber; die Konsole legt keine konkurrierende Richtlinie an.');
      const name = DRIVER_PROFILE_NAMES[payload.stage];
      const existing = policies.driverProfiles.find((d) => d.name === name);
      const warnings = ['Manuelle Freigabe: Treiber werden erst verteilt, wenn sie in der Konsole freigegeben sind.'];
      const excluded = policies.rings.filter((r) => r.driversExcluded);
      if (excluded.length > 0) warnings.push(`Update-Ringe mit "Windows-Treiber ausschliessen": ${excluded.map((r) => r.name).join(', ')}. Fuer Geraete dieser Ringe gilt die Treiberrichtlinie trotzdem; bitte die Ringe pruefen.`);
      const foreign = policies.driverProfiles.filter((d) => !d.managedByConsole);
      if (foreign.length > 0) warnings.push(`Weitere Treiberrichtlinien im Tenant: ${foreign.map((d) => d.name).join(', ')}. Geraete sollten nur in einer stecken.`);
      return {
        changes: [{ objectType: 'driver-update-policy', objectId: existing?.id ?? name, objectDisplayName: `${name} in ${payload.tenantDisplayName}`, action: existing ? 'update' : 'create', before: existing ? { gruppen: includedGroups(existing).length } : {}, after: { gruppen: payload.groupNames.join(', '), freigabe: 'manuell' } }],
        warnings,
        estimatedDurationSeconds: 15,
      };
    }
  );
}

function registerDriverActionJob(ops: WindowsUpdateOperations): void {
  registerJob(
    { type: 'updates.driver-action', displayName: 'Treiber freigeben oder sperren', maxRetries: 1, timeoutSeconds: 120, concurrencyPerTenant: 2, requiresPreview: true },
    async (ctx: JobContext): Promise<JobResult> => {
      const payload = ctx.payload as unknown as DriverActionPayload;
      const providerCtx = { tenantId: ctx.tenantId, correlationId: ctx.correlationId };
      try {
        const policies = await loadPolicies(ops, providerCtx);
        const profile = policies.driverProfiles.find((d) => d.id === payload.profileId);
        if (!profile) return { success: false, error: { code: 'PROFILE_GONE', message: 'Treiberrichtlinie nicht gefunden', retryable: false } };
        if (!profile.managedByConsole) return { success: false, error: { code: 'NOT_CONSOLE_POLICY', message: 'Die Konsole aendert nur Treiberrichtlinien, die sie selbst angelegt hat (ZSC-).', retryable: false } };
        const result: DriverActionResult = await ops.driverAction(providerCtx, payload.profileId, payload.action, payload.drivers.map((d) => d.id), payload.deploymentDate ?? null);
        const failed = result.failed.length + result.notFound.length;
        const data = { action: payload.action, profileName: profile.name, total: payload.drivers.length, succeeded: result.successful.length, failed, failedIds: [...result.failed, ...result.notFound] } as unknown as Record<string, unknown>;
        if (failed === payload.drivers.length) return { success: false, data, error: { code: 'DRIVER_ACTION_FAILED', message: `Bei allen ${payload.drivers.length} Treibern fehlgeschlagen`, retryable: false } };
        if (failed > 0) return { success: false, data, error: { code: 'DRIVER_ACTION_PARTIAL', message: `${failed} von ${payload.drivers.length} Treibern fehlgeschlagen oder nicht gefunden`, retryable: false } };
        return { success: true, data };
      } catch (error) {
        return jobFailure('DRIVER_ACTION_FAILED', error);
      }
    },
    async (ctx: PreviewContext): Promise<PreviewResult> => {
      const payload = ctx.payload as unknown as DriverActionPayload;
      if (!payload.drivers?.length) throw new Error('Keine Treiber gewaehlt');
      const inventory = await ops.listDriverInventory({ tenantId: ctx.tenantId, correlationId: crypto.randomUUID() }, payload.profileId);
      const warnings: string[] = [];
      if (payload.action === 'approve' && payload.profileName === DRIVER_PROFILE_NAMES.broad) warnings.push('Breite Freigabe: alle Geraete der Richtlinie erhalten die Treiber. Vorher im Pilot pruefen.');
      if (payload.action === 'approve') warnings.push('Firmware- und BIOS-Treiber koennen einen Neustart ausloesen; Akkubetrieb und BitLocker beachten.');
      if (payload.action === 'suspend') warnings.push('Zurueckgestellte Treiber werden nicht weiter verteilt; bereits installierte bleiben.');
      return {
        changes: payload.drivers.map((d) => {
          const current = inventory.find((i) => i.id === d.id);
          return {
            objectType: 'driver',
            objectId: d.id,
            objectDisplayName: `${d.name}${d.version ? ` ${d.version}` : ''}`,
            action: 'update' as const,
            before: { status: current?.approvalStatus ?? 'unbekannt', geraete: current?.applicableDevices ?? 0 },
            after: { status: actionLabels[payload.action], ab: payload.deploymentDate ? payload.deploymentDate.slice(0, 10) : 'sofort' },
          };
        }),
        warnings,
        estimatedDurationSeconds: 10,
      };
    }
  );
}

export function registerWindowsUpdateJobs(ops: WindowsUpdateOperations): void {
  registerFeatureProfileJob(ops);
  registerRingPauseJob(ops);
  registerDriverProfileJob(ops);
  registerDriverActionJob(ops);
}

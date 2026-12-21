/**
 * Fakten fuer Basisanforderungen (Kataloge wie SEC-BASELINE-KMU), die keine
 * andere Quelle liefert:
 * - Konten mit Verzeichnisrollen und ob sie ein Postfach haben (getrennte Admin-Konten)
 * - Geraete, deren BitLocker-Schluessel in Entra hinterlegt ist
 * - Schutzstatus von Microsoft Defender je Windows-Geraet laut Intune
 * - App-Schutzrichtlinien fuer Mobilgeraete
 *
 * Nur lesend. Fehlende Berechtigung oder Lizenz ist ein Zustand (CapabilityResult),
 * kein Fehler; Drosselung und Serverfehler werden weitergereicht.
 */

import type { AdminAccountFact, AppProtectionPolicyFact, CapabilityResult, DeviceProtectionFact, EnterpriseAppFact } from '@zerostress/types';
import { BaseResourceProvider, type ProviderContext } from './resource-provider.js';
import { GraphClient, type GraphBatchRequest, type GraphResponse } from './graph-client.js';
import { GraphApiError } from '../errors.js';

type Unavailable = Exclude<CapabilityResult<never>, { available: true }>;

function asUnavailable(error: unknown, permission: string): Unavailable | null {
  if (!(error instanceof GraphApiError)) return null;
  if (error.isAuthError) return { available: false, reason: 'permission-missing', missingPermission: permission, detail: error.message };
  return null;
}

interface GraphDirectoryRole {
  id: string;
  displayName?: string;
  members?: Array<{ '@odata.type'?: string; id: string; displayName?: string | null; userPrincipalName?: string | null }>;
}

interface GraphSkuPlans {
  skuId: string;
  servicePlans?: Array<{ servicePlanName?: string; appliesTo?: string }>;
}

interface GraphUserLicenses {
  id: string;
  accountEnabled?: boolean;
  assignedLicenses?: Array<{ skuId: string }>;
}

interface GraphProtectionState {
  malwareProtectionEnabled?: boolean | null;
  realTimeProtectionEnabled?: boolean | null;
  signatureUpdateOverdue?: boolean | null;
}

interface GraphManagedAppPolicy {
  '@odata.type'?: string;
  id: string;
  displayName?: string;
  isAssigned?: boolean;
}

interface GraphServicePrincipal {
  id: string;
  displayName?: string;
  appOwnerOrganizationId?: string | null;
  publisherName?: string | null;
  accountEnabled?: boolean;
  servicePrincipalType?: string;
}

interface GraphPermissionGrant {
  clientId: string;
  consentType?: string;
  scope?: string | null;
}

// Mandanten, denen Microsoft-eigene Anwendungen gehoeren
const MICROSOFT_OWNER_TENANTS = new Set(['f8cdef31-a31e-4b4a-93e4-5f571e91255a', '72f988bf-86f1-41af-91ab-2d7cd011db47']);

// Exchange-Plaene mit Postfach; EXCHANGE_S_FOUNDATION steckt auch in Lizenzen ohne Postfach
const MAILBOX_PLAN = /^EXCHANGE_S_(?!FOUNDATION)/;
// Obergrenze fuer die Abfrage des Schutzstatus (je Geraet eine Teilanfrage)
const MAX_PROTECTION_DEVICES = 500;

/** SKUs, die ein Exchange-Postfach enthalten. */
export function mailboxSkuIds(skus: GraphSkuPlans[]): Set<string> {
  return new Set(skus.filter((s) => (s.servicePlans ?? []).some((p) => MAILBOX_PLAN.test(p.servicePlanName ?? '') && (p.appliesTo ?? 'User') === 'User')).map((s) => s.skuId));
}

function appProtectionPlatform(odataType: string | undefined): AppProtectionPolicyFact['platform'] {
  const t = (odataType ?? '').toLowerCase();
  if (t.includes('ios')) return 'ios';
  if (t.includes('android')) return 'android';
  if (t.includes('windows') || t.includes('mdmwindows')) return 'windows';
  return 'other';
}

export class BaselineFactsProvider extends BaseResourceProvider {
  readonly name = 'baseline-facts';
  readonly requiredScopes = ['Directory.Read.All'];
  private readonly bitlockerScopes = ['BitLockerKey.Read.All'];
  private readonly deviceScopes = ['DeviceManagementManagedDevices.Read.All'];
  private readonly appScopes = ['DeviceManagementApps.Read.All'];

  constructor(private readonly graphClient: GraphClient) {
    super();
  }

  /**
   * Benutzer mit aktiven Verzeichnisrollen, je Konto die Rollen und ob eine
   * Lizenz mit Postfach zugewiesen ist. Service Principals werden ausgelassen.
   */
  async listAdminAccounts(ctx: ProviderContext): Promise<CapabilityResult<AdminAccountFact[]>> {
    this.validateContext(ctx);
    const tenantId = ctx.tenantId as string;
    try {
      const [roles, skus] = await Promise.all([
        this.graphClient.getAllPages<GraphDirectoryRole>(tenantId, '/directoryRoles?$select=id,displayName&$expand=members', this.requiredScopes, { maxItems: 200 }),
        this.graphClient.get<GraphResponse<GraphSkuPlans[]>>(tenantId, '/subscribedSkus?$select=skuId,servicePlans', this.requiredScopes),
      ]);
      const byUser = new Map<string, { displayName: string; userPrincipalName: string; roles: Set<string> }>();
      for (const role of roles.items) {
        for (const m of role.members ?? []) {
          if (m['@odata.type'] && !m['@odata.type'].endsWith('.user')) continue;
          const entry = byUser.get(m.id) ?? { displayName: m.displayName ?? '', userPrincipalName: m.userPrincipalName ?? '', roles: new Set<string>() };
          entry.roles.add(role.displayName ?? role.id);
          byUser.set(m.id, entry);
        }
      }
      if (byUser.size === 0) return { available: true, data: [] };

      const mailboxSkus = mailboxSkuIds(skus.value ?? []);
      const requests: GraphBatchRequest[] = Array.from(byUser.keys()).map((id) => ({ id, method: 'GET', url: `/users/${encodeURIComponent(id)}?$select=id,accountEnabled,assignedLicenses` }));
      const answers = await this.graphClient.batch(tenantId, this.requiredScopes, requests);

      const data: AdminAccountFact[] = Array.from(byUser.entries()).map(([id, entry]) => {
        const answer = answers.get(id);
        const user = answer && answer.status === 200 ? (answer.body as GraphUserLicenses) : null;
        return {
          id,
          displayName: entry.displayName,
          userPrincipalName: entry.userPrincipalName,
          roles: Array.from(entry.roles).sort(),
          accountEnabled: user?.accountEnabled !== false,
          hasMailboxLicense: (user?.assignedLicenses ?? []).some((l) => mailboxSkus.has(l.skuId)),
        };
      });
      return { available: true, data: data.sort((a, b) => a.userPrincipalName.localeCompare(b.userPrincipalName)) };
    } catch (error) {
      const unavailable = asUnavailable(error, 'Directory.Read.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }

  /** Entra-Geraete-IDs, fuer die ein BitLocker-Schluessel des Systemlaufwerks hinterlegt ist. */
  async listBitLockerEscrowedDevices(ctx: ProviderContext): Promise<CapabilityResult<string[]>> {
    this.validateContext(ctx);
    try {
      const { items } = await this.graphClient.getAllPages<{ deviceId?: string | null; volumeType?: string | null }>(
        ctx.tenantId as string,
        '/informationProtection/bitlocker/recoveryKeys?$select=id,deviceId,volumeType',
        this.bitlockerScopes,
        { maxItems: 10000 }
      );
      const ids = new Set(items.filter((k) => k.deviceId && (k.volumeType ?? 'operatingSystemVolume') === 'operatingSystemVolume').map((k) => (k.deviceId as string).toLowerCase()));
      return { available: true, data: Array.from(ids) };
    } catch (error) {
      const unavailable = asUnavailable(error, 'BitLockerKey.ReadBasic.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }

  /** Defender-Schutzstatus je Windows-Geraet (Teilanfragen per $batch, hoechstens 500 Geraete). */
  async getProtectionStates(ctx: ProviderContext, managedDeviceIds: string[]): Promise<CapabilityResult<DeviceProtectionFact[]>> {
    this.validateContext(ctx);
    const ids = managedDeviceIds.slice(0, MAX_PROTECTION_DEVICES);
    if (ids.length === 0) return { available: true, data: [] };
    try {
      const requests: GraphBatchRequest[] = ids.map((id) => ({
        id,
        method: 'GET',
        url: `/deviceManagement/managedDevices/${encodeURIComponent(id)}/windowsProtectionState?$select=malwareProtectionEnabled,realTimeProtectionEnabled,signatureUpdateOverdue`,
      }));
      const answers = await this.graphClient.batch(ctx.tenantId as string, this.deviceScopes, requests);
      const firstDenied = Array.from(answers.values()).find((a) => a.status === 401 || a.status === 403);
      if (firstDenied && Array.from(answers.values()).every((a) => a.status === 401 || a.status === 403)) {
        return { available: false, reason: 'permission-missing', missingPermission: 'DeviceManagementManagedDevices.Read.All', detail: firstDenied.error ?? null };
      }
      const data: DeviceProtectionFact[] = [];
      for (const id of ids) {
        const answer = answers.get(id);
        // 404: Geraet meldet keinen Defender-Status (z. B. anderer Virenschutz); nicht als Fehler werten
        if (!answer || answer.status !== 200) continue;
        const body = answer.body as GraphProtectionState;
        data.push({
          managedDeviceId: id,
          malwareProtectionEnabled: body.malwareProtectionEnabled ?? null,
          realTimeProtectionEnabled: body.realTimeProtectionEnabled ?? null,
          signatureUpdateOverdue: body.signatureUpdateOverdue ?? null,
        });
      }
      return { available: true, data };
    } catch (error) {
      const unavailable = asUnavailable(error, 'DeviceManagementManagedDevices.Read.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }

  /** App-Schutzrichtlinien (MAM) mit Plattform und Zuweisung. */
  async listAppProtectionPolicies(ctx: ProviderContext): Promise<CapabilityResult<AppProtectionPolicyFact[]>> {
    this.validateContext(ctx);
    try {
      const { items } = await this.graphClient.getAllPages<GraphManagedAppPolicy>(ctx.tenantId as string, '/deviceAppManagement/managedAppPolicies', this.appScopes, { maxItems: 500 });
      return {
        available: true,
        data: items
          .filter((p) => /ManagedAppProtection$/i.test(p['@odata.type'] ?? ''))
          .map((p) => ({ id: p.id, displayName: p.displayName ?? '', platform: appProtectionPlatform(p['@odata.type']), assigned: p.isAssigned === true })),
      };
    } catch (error) {
      const unavailable = asUnavailable(error, 'DeviceManagementApps.Read.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }

  /** Entra-Geraete-IDs mit gesicherten LAPS-Kennwoertern (nur Metadaten, nie das Kennwort). */
  async listLapsDeviceIds(ctx: ProviderContext): Promise<CapabilityResult<string[]>> {
    this.validateContext(ctx);
    try {
      const { items } = await this.graphClient.getAllPages<{ id: string }>(ctx.tenantId as string, '/directory/deviceLocalCredentials?$select=id,deviceName,lastBackupDateTime', ['DeviceLocalCredential.Read.All'], { maxItems: 10000 });
      return { available: true, data: items.map((i) => i.id.toLowerCase()) };
    } catch (error) {
      const unavailable = asUnavailable(error, 'DeviceLocalCredential.ReadBasic.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }

  /**
   * Unternehmensanwendungen fuer das Software- und Schnittstellenverzeichnis:
   * alle nicht von Microsoft stammenden Anwendungen und jede Anwendung mit
   * erteiltem Consent, je mit den delegierten Berechtigungen.
   */
  async listEnterpriseApps(ctx: ProviderContext): Promise<CapabilityResult<EnterpriseAppFact[]>> {
    this.validateContext(ctx);
    const tenantId = ctx.tenantId as string;
    try {
      const [principals, grants] = await Promise.all([
        this.graphClient.getAllPages<GraphServicePrincipal>(tenantId, '/servicePrincipals?$select=id,displayName,appOwnerOrganizationId,publisherName,accountEnabled,servicePrincipalType&$top=999', this.requiredScopes, { maxItems: 5000 }),
        this.graphClient.getAllPages<GraphPermissionGrant>(tenantId, '/oauth2PermissionGrants?$top=999', this.requiredScopes, { maxItems: 10000 }),
      ]);
      const scopes = new Map<string, { scopes: Set<string>; allUsers: boolean }>();
      for (const g of grants.items) {
        const entry = scopes.get(g.clientId) ?? { scopes: new Set<string>(), allUsers: false };
        for (const s of (g.scope ?? '').split(' ').filter(Boolean)) entry.scopes.add(s);
        if (g.consentType === 'AllPrincipals') entry.allUsers = true;
        scopes.set(g.clientId, entry);
      }
      const data = principals.items
        .map((p) => {
          const microsoft = MICROSOFT_OWNER_TENANTS.has((p.appOwnerOrganizationId ?? '').toLowerCase());
          const grant = scopes.get(p.id);
          return {
            fact: {
              id: p.id,
              displayName: p.displayName ?? p.id,
              publisher: p.publisherName ?? null,
              microsoftFirstParty: microsoft,
              delegatedScopes: grant ? Array.from(grant.scopes).sort() : [],
              consentForAllUsers: grant?.allUsers ?? false,
              enabled: p.accountEnabled !== false,
            } satisfies EnterpriseAppFact,
            keep: (!microsoft && (p.servicePrincipalType ?? 'Application') === 'Application') || !!grant,
          };
        })
        .filter((x) => x.keep)
        .map((x) => x.fact)
        .sort((a, b) => Number(a.microsoftFirstParty) - Number(b.microsoftFirstParty) || a.displayName.localeCompare(b.displayName, 'de'));
      return { available: true, data };
    } catch (error) {
      const unavailable = asUnavailable(error, 'Directory.Read.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }
}

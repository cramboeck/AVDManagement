/**
 * Identity-Provider
 *
 * Benutzer- und Lizenzverwaltung ueber Microsoft Graph.
 * Implementiert Delta-Query fuer effiziente Synchronisation.
 */

import { randomInt } from 'node:crypto';
import type {
  TenantId,
  SyncedUser,
  UserLicense,
  LicenseSku,
  LicenseSubscriptionInfo,
  LicensedUserInfo,
  MicrosoftId,
  UserId,
  UserDetail,
  UserGroup,
  UserGroupKind,
  AuthenticationMethod,
  AuthenticationMethodKind,
  AuthenticationMethodsSummary,
  CapabilityResult,
  SignInEvent,
  SignInOutcome,
  SignInQuery,
  DirectoryAuditEvent,
  DirectoryAuditQuery,
  UserStats,
} from '@zerostress/types';
import {
  BaseResourceProvider,
  type ProviderContext,
  type DeltaQueryResult,
  type DeltaQueryOptions,
  type ListOptions,
} from './resource-provider.js';
import { GraphClient, type GraphResponse } from './graph-client.js';
import { GraphApiError } from '../errors.js';
import { skuDisplayName } from '../licenses/sku-names.js';

// Graph-API-Typen
interface GraphUser {
  id: string;
  userPrincipalName: string;
  displayName: string;
  mail: string | null;
  accountEnabled: boolean;
  userType: 'Member' | 'Guest';
  createdDateTime: string | null;
  '@removed'?: { reason: string };
}

interface GraphUserDetail extends GraphUser {
  jobTitle?: string | null;
  department?: string | null;
  officeLocation?: string | null;
  mobilePhone?: string | null;
  businessPhones?: string[];
  city?: string | null;
  country?: string | null;
  usageLocation?: string | null;
  onPremisesSyncEnabled?: boolean | null;
  lastPasswordChangeDateTime?: string | null;
  signInActivity?: {
    lastSignInDateTime?: string | null;
    lastNonInteractiveSignInDateTime?: string | null;
  } | null;
}

interface GraphGroup {
  id: string;
  displayName: string;
  groupTypes?: string[];
  securityEnabled?: boolean;
  mailEnabled?: boolean;
}

interface GraphAuthenticationMethod {
  '@odata.type': string;
  id: string;
  displayName?: string | null;
  phoneNumber?: string | null;
  phoneType?: string | null;
  emailAddress?: string | null;
  model?: string | null;
  deviceTag?: string | null;
  createdDateTime?: string | null;
}

interface GraphSignIn {
  id: string;
  createdDateTime: string;
  userId: string;
  userPrincipalName: string;
  userDisplayName: string;
  appDisplayName: string;
  clientAppUsed?: string | null;
  ipAddress?: string | null;
  isInteractive?: boolean;
  location?: { city?: string | null; state?: string | null; countryOrRegion?: string | null } | null;
  status?: { errorCode?: number; failureReason?: string | null } | null;
  conditionalAccessStatus?: string | null;
  riskLevelDuringSignIn?: string | null;
  authenticationRequirement?: string | null;
  deviceDetail?: {
    operatingSystem?: string | null;
    browser?: string | null;
    isCompliant?: boolean | null;
    isManaged?: boolean | null;
    trustType?: string | null;
  } | null;
}

interface GraphDirectoryAudit {
  id: string;
  activityDateTime: string;
  activityDisplayName: string;
  category: string;
  result?: string | null;
  resultReason?: string | null;
  initiatedBy?: {
    user?: { displayName?: string | null; userPrincipalName?: string | null } | null;
    app?: { displayName?: string | null } | null;
  } | null;
  targetResources?: {
    id?: string | null;
    displayName?: string | null;
    type?: string | null;
    userPrincipalName?: string | null;
    modifiedProperties?: { displayName?: string | null; oldValue?: string | null; newValue?: string | null }[];
  }[];
}

const USER_DETAIL_FIELDS = [
  'id',
  'userPrincipalName',
  'displayName',
  'mail',
  'accountEnabled',
  'userType',
  'createdDateTime',
  'jobTitle',
  'department',
  'officeLocation',
  'mobilePhone',
  'businessPhones',
  'city',
  'country',
  'usageLocation',
  'onPremisesSyncEnabled',
  'lastPasswordChangeDateTime',
].join(',');

// Fehlercodes, die Entra als "unterbrochen" und nicht als Fehlschlag zaehlt
const INTERRUPTED_SIGN_IN_CODES = new Set([
  50140, 50074, 50076, 50072, 50055, 50144, 50097, 50125, 50127, 65001, 16000, 16001, 16003,
]);

const PREMIUM_REQUIRED_CODE = 'Authentication_RequestFromNonPremiumTenantOrB2CTenant';

const AUTH_METHOD_KINDS: Record<string, AuthenticationMethodKind> = {
  '#microsoft.graph.passwordAuthenticationMethod': 'password',
  '#microsoft.graph.microsoftAuthenticatorAuthenticationMethod': 'microsoft-authenticator',
  '#microsoft.graph.phoneAuthenticationMethod': 'phone',
  '#microsoft.graph.fido2AuthenticationMethod': 'fido2',
  '#microsoft.graph.windowsHelloForBusinessAuthenticationMethod': 'windows-hello',
  '#microsoft.graph.softwareOathAuthenticationMethod': 'software-oath',
  '#microsoft.graph.emailAuthenticationMethod': 'email',
  '#microsoft.graph.temporaryAccessPassAuthenticationMethod': 'temporary-access-pass',
};

const MFA_METHOD_KINDS = new Set<AuthenticationMethodKind>([
  'microsoft-authenticator',
  'phone',
  'fido2',
  'windows-hello',
  'software-oath',
]);

const PHISHING_RESISTANT_KINDS = new Set<AuthenticationMethodKind>(['fido2', 'windows-hello']);

interface GraphLicense {
  skuId: string;
  skuPartNumber?: string;
}

interface GraphCompanySubscription {
  id: string;
  skuId: string;
  skuPartNumber?: string;
  status?: string;
  totalLicenses?: number;
  isTrial?: boolean;
  nextLifecycleDateTime?: string | null;
  createdDateTime?: string | null;
}

interface GraphLicensedUser {
  id: string;
  displayName?: string;
  userPrincipalName?: string;
  accountEnabled?: boolean;
  createdDateTime?: string | null;
  assignedLicenses?: Array<{ skuId: string }>;
  licenseAssignmentStates?: Array<{ skuId: string; state?: string; error?: string; assignedByGroup?: string | null }>;
  signInActivity?: { lastSignInDateTime?: string | null; lastNonInteractiveSignInDateTime?: string | null };
}

/** Juengerer von zwei Zeitpunkten (interaktiv oder nicht-interaktiv). */
function latest(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

interface GraphSubscribedSku {
  skuId: string;
  skuPartNumber: string;
  consumedUnits: number;
  prepaidUnits: {
    enabled: number;
    suspended: number;
    warning: number;
  };
}

export class IdentityProvider extends BaseResourceProvider {
  readonly name = 'identity';
  readonly requiredScopes = [
    'User.Read.All',
    'Directory.Read.All',
  ];

  private readonly licenseScopes = [
    'Organization.Read.All',
  ];

  private readonly licenseWriteScopes = [
    'User.ReadWrite.All',
  ];

  // Anmelde- und Verzeichnisprotokolle: zusaetzlich Entra ID P1 im Tenant noetig
  private readonly auditScopes = ['AuditLog.Read.All', 'Directory.Read.All'];

  private readonly authMethodScopes = ['UserAuthenticationMethod.Read.All'];

  constructor(private readonly graphClient: GraphClient) {
    super();
  }

  /**
   * Benutzer mit Delta-Query abrufen
   * Gibt nur geaenderte Benutzer seit dem letzten Sync zurueck
   */
  async getUsersDelta(
    ctx: ProviderContext,
    options: DeltaQueryOptions = {}
  ): Promise<DeltaQueryResult<SyncedUser>> {
    this.validateContext(ctx);

    const { deltaToken, pageSize = 100 } = options;
    const tenantId = ctx.tenantId as string;

    let url: string;
    if (deltaToken) {
      url = deltaToken;
    } else {
      const params = new URLSearchParams({
        $select: 'id,userPrincipalName,displayName,mail,accountEnabled,userType,createdDateTime',
        $top: String(pageSize),
      });
      url = `/users/delta?${params}`;
    }

    const response = await this.graphClient.get<GraphResponse<GraphUser[]>>(
      tenantId,
      url,
      this.requiredScopes
    );

    const users = response.value
      .filter((u) => !u['@removed'])
      .map((u) => this.mapGraphUserToSyncedUser(ctx.tenantId, u));

    const deletedIds: string[] = response.value
      .filter((u) => u['@removed'])
      .map((u) => u.id);

    void deletedIds;

    return {
      items: users,
      deltaToken: response['@odata.deltaLink'] ?? null,
      hasMorePages: !!response['@odata.nextLink'],
    };
  }

  /**
   * Alle Benutzer des Tenants (Seiten zu 999) bis maxItems. Filter, Sortierung
   * und Export in der Oberflaeche wirken so auf alle, nicht nur auf eine Seite.
   */
  async listAllUsers(ctx: ProviderContext, maxItems = 5000): Promise<{ items: SyncedUser[]; truncated: boolean }> {
    this.validateContext(ctx);
    const { items, truncated } = await this.graphClient.getAllPages<GraphUser>(
      ctx.tenantId as string,
      '/users?$select=id,userPrincipalName,displayName,mail,accountEnabled,userType,createdDateTime&$top=999',
      this.requiredScopes,
      { maxItems }
    );
    return { items: items.map((u) => this.mapGraphUserToSyncedUser(ctx.tenantId, u)), truncated };
  }

  /**
   * Benutzerliste mit Paginierung
   */
  async listUsers(
    ctx: ProviderContext,
    options: ListOptions = {}
  ): Promise<{ items: SyncedUser[]; nextPageToken: string | null }> {
    this.validateContext(ctx);

    const { pageSize = 25, pageToken, filter, search } = options;
    const tenantId = ctx.tenantId as string;

    let url: string;
    if (pageToken) {
      url = pageToken;
    } else {
      const query = [
        '$select=id,userPrincipalName,displayName,mail,accountEnabled,userType,createdDateTime',
        `$top=${pageSize}`,
      ];

      if (filter) {
        query.push(`$filter=${encodeURIComponent(filter)}`);
      }

      // $search ist eine Advanced Query: braucht ConsistencyLevel=eventual und
      // $count=true, laesst sich aber nicht mit $orderby kombinieren
      if (search) {
        const term = search.replace(/"/g, '');
        query.push(`$search=${encodeURIComponent(`"displayName:${term}" OR "mail:${term}"`)}`);
        query.push('$count=true');
      } else {
        query.push('$orderby=displayName');
      }

      url = `/users?${query.join('&')}`;
    }

    const response = search
      ? await this.graphClient.get<GraphResponse<GraphUser[]>>(
          tenantId,
          url,
          this.requiredScopes,
          { headers: { ConsistencyLevel: 'eventual' } }
        )
      : await this.graphClient.get<GraphResponse<GraphUser[]>>(tenantId, url, this.requiredScopes);

    const users = response.value.map((u) =>
      this.mapGraphUserToSyncedUser(ctx.tenantId, u)
    );

    return {
      items: users,
      nextPageToken: response['@odata.nextLink'] ?? null,
    };
  }

  /**
   * Einzelnen Benutzer abrufen
   */
  async getUser(
    ctx: ProviderContext,
    userId: string
  ): Promise<SyncedUser | null> {
    this.validateContext(ctx);

    try {
      const user = await this.graphClient.get<GraphUser>(
        ctx.tenantId as string,
        `/users/${userId}?$select=id,userPrincipalName,displayName,mail,accountEnabled,userType,createdDateTime`,
        this.requiredScopes
      );

      return this.mapGraphUserToSyncedUser(ctx.tenantId, user);
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Lizenzen eines Benutzers abrufen
   */
  async getUserLicenses(
    ctx: ProviderContext,
    userId: string
  ): Promise<UserLicense[]> {
    this.validateContext(ctx);

    const tenantId = ctx.tenantId as string;
    const [details, user] = await Promise.all([
      this.graphClient.get<GraphResponse<GraphLicense[]>>(tenantId, `/users/${encodeURIComponent(userId)}/licenseDetails`, this.requiredScopes),
      // Herkunft je Lizenz: assignedByGroup ist null fuer direkte Zuweisungen
      this.graphClient.get<{ licenseAssignmentStates?: Array<{ skuId: string; assignedByGroup: string | null }> }>(
        tenantId,
        `/users/${encodeURIComponent(userId)}?$select=licenseAssignmentStates`,
        this.requiredScopes
      ),
    ]);
    const states = user.licenseAssignmentStates ?? [];

    return details.value.map((l) => {
      const forSku = states.filter((s) => s.skuId === l.skuId);
      const groups = forSku.map((s) => s.assignedByGroup).filter((g): g is string => !!g);
      return {
        skuId: l.skuId,
        skuPartNumber: l.skuPartNumber ?? '',
        displayName: this.getSkuDisplayName(l.skuPartNumber ?? ''),
        // Ohne Statusangabe als direkt behandeln (aeltere Konten)
        assignedDirectly: forSku.length === 0 || forSku.some((s) => !s.assignedByGroup),
        inheritedFromGroupIds: Array.from(new Set(groups)),
      };
    });
  }

  /**
   * Verfuegbare Lizenz-SKUs im Tenant abrufen
   */
  async getAvailableSkus(ctx: ProviderContext): Promise<LicenseSku[]> {
    this.validateContext(ctx);

    const response = await this.graphClient.get<GraphResponse<GraphSubscribedSku[]>>(
      ctx.tenantId as string,
      '/subscribedSkus',
      [...this.requiredScopes, ...this.licenseScopes]
    );

    return response.value.map((sku) => {
      const total = sku.prepaidUnits?.enabled ?? 0;
      const consumed = sku.consumedUnits ?? 0;
      return {
        skuId: sku.skuId,
        skuPartNumber: sku.skuPartNumber,
        displayName: this.getSkuDisplayName(sku.skuPartNumber),
        totalUnits: total,
        consumedUnits: consumed,
        availableUnits: Math.max(0, total - consumed),
        warningUnits: sku.prepaidUnits?.warning ?? 0,
        suspendedUnits: sku.prepaidUnits?.suspended ?? 0,
      };
    });
  }

  /**
   * Kaufvertraege des Tenants (Verlaengerung, Testversion, Status).
   * GET /directory/subscriptions, Organization.Read.All.
   */
  async listCompanySubscriptions(ctx: ProviderContext): Promise<CapabilityResult<LicenseSubscriptionInfo[]>> {
    this.validateContext(ctx);
    try {
      const { items } = await this.graphClient.getAllPages<GraphCompanySubscription>(ctx.tenantId as string, '/directory/subscriptions', this.licenseScopes, { maxItems: 500 });
      return {
        available: true,
        data: items.map((s) => ({
          id: s.id,
          skuId: s.skuId,
          skuPartNumber: s.skuPartNumber ?? '',
          status: s.status ?? 'Unknown',
          totalLicenses: s.totalLicenses ?? 0,
          isTrial: s.isTrial === true,
          nextLifecycleDateTime: s.nextLifecycleDateTime ?? null,
          createdDateTime: s.createdDateTime ?? null,
        })),
      };
    } catch (error) {
      const unavailable = asUnavailable(error, 'Organization.Read.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }

  /**
   * Benutzer mit Lizenzen, Zuweisungsstatus und letzter Anmeldung.
   * signInActivity braucht Entra ID P1 und AuditLog.Read.All; fehlt das,
   * wird ohne Anmeldedaten gelesen (signInDataAvailable = false).
   */
  async listLicensedUsers(ctx: ProviderContext, maxItems = 5000): Promise<{ items: LicensedUserInfo[]; truncated: boolean; signInDataAvailable: boolean }> {
    this.validateContext(ctx);
    const base = 'id,displayName,userPrincipalName,accountEnabled,createdDateTime,assignedLicenses,licenseAssignmentStates';
    const read = (select: string, scopes: string[]) =>
      this.graphClient.getAllPages<GraphLicensedUser>(ctx.tenantId as string, `/users?$select=${select}&$top=999`, scopes, { maxItems });
    let result: { items: GraphLicensedUser[]; truncated: boolean };
    let signInDataAvailable = true;
    try {
      result = await read(`${base},signInActivity`, [...this.requiredScopes, 'AuditLog.Read.All']);
    } catch (error) {
      // Ohne P1 oder Berechtigung lehnt Graph die ganze Abfrage ab: ohne Anmeldedaten erneut
      if (!(error instanceof GraphApiError) || !error.isAuthError) throw error;
      signInDataAvailable = false;
      result = await read(base, this.requiredScopes);
    }
    const items = result.items
      .filter((u) => (u.assignedLicenses ?? []).length > 0 || (u.licenseAssignmentStates ?? []).some((s) => s.state === 'Error'))
      .map((u) => ({
        id: u.id,
        displayName: u.displayName ?? '',
        userPrincipalName: u.userPrincipalName ?? '',
        accountEnabled: u.accountEnabled !== false,
        skuIds: (u.assignedLicenses ?? []).map((l) => l.skuId),
        errorSkuIds: Array.from(new Set((u.licenseAssignmentStates ?? []).filter((s) => s.state === 'Error').map((s) => s.skuId))),
        lastSignInAt: latest(u.signInActivity?.lastSignInDateTime, u.signInActivity?.lastNonInteractiveSignInDateTime),
        createdDateTime: u.createdDateTime ?? null,
      }));
    return { items, truncated: result.truncated, signInDataAvailable };
  }

  /** Nutzungsort des Benutzers; ohne ihn lehnt Graph jede Lizenzzuweisung ab. */
  async getUsageLocation(ctx: ProviderContext, userId: string): Promise<string | null> {
    this.validateContext(ctx);
    const user = await this.graphClient.get<{ usageLocation?: string | null }>(ctx.tenantId as string, `/users/${encodeURIComponent(userId)}?$select=usageLocation`, this.requiredScopes);
    return user.usageLocation || null;
  }

  /**
   * Lizenz einem Benutzer zuweisen
   */
  async assignLicense(
    ctx: ProviderContext,
    userId: string,
    skuId: string
  ): Promise<void> {
    this.validateContext(ctx);

    await this.graphClient.post(
      ctx.tenantId as string,
      `/users/${userId}/assignLicense`,
      [...this.requiredScopes, ...this.licenseWriteScopes],
      {
        addLicenses: [{ skuId }],
        removeLicenses: [],
      }
    );
  }

  /**
   * Lizenz von Benutzer entfernen
   */
  async removeLicense(
    ctx: ProviderContext,
    userId: string,
    skuId: string
  ): Promise<void> {
    this.validateContext(ctx);

    await this.graphClient.post(
      ctx.tenantId as string,
      `/users/${userId}/assignLicense`,
      [...this.requiredScopes, ...this.licenseWriteScopes],
      {
        addLicenses: [],
        removeLicenses: [skuId],
      }
    );
  }

  /**
   * Passwort zuruecksetzen
   * Generiert ein temporaeres Passwort, das der Benutzer beim naechsten Login aendern muss
   */
  async resetPassword(
    ctx: ProviderContext,
    userId: string
  ): Promise<{ temporaryPassword: string }> {
    this.validateContext(ctx);

    const temporaryPassword = this.generateSecurePassword();

    await this.graphClient.patch(
      ctx.tenantId as string,
      `/users/${userId}`,
      this.licenseWriteScopes,
      {
        passwordProfile: {
          password: temporaryPassword,
          forceChangePasswordNextSignIn: true,
          forceChangePasswordNextSignInWithMfa: false,
        },
      }
    );

    return { temporaryPassword };
  }

  /**
   * Benutzer deaktivieren (Offboarding)
   * Setzt accountEnabled auf false
   */
  async disableUser(
    ctx: ProviderContext,
    userId: string
  ): Promise<void> {
    this.validateContext(ctx);

    await this.graphClient.patch(
      ctx.tenantId as string,
      `/users/${userId}`,
      this.licenseWriteScopes,
      {
        accountEnabled: false,
      }
    );
  }

  /**
   * Benutzer aktivieren
   * Setzt accountEnabled auf true
   */
  async enableUser(
    ctx: ProviderContext,
    userId: string
  ): Promise<void> {
    this.validateContext(ctx);

    await this.graphClient.patch(
      ctx.tenantId as string,
      `/users/${userId}`,
      this.licenseWriteScopes,
      {
        accountEnabled: true,
      }
    );
  }

  /**
   * Alle Sign-In-Sessions widerrufen
   * Wichtig fuer Offboarding - erzwingt Re-Authentifizierung
   */
  async revokeSignInSessions(
    ctx: ProviderContext,
    userId: string
  ): Promise<void> {
    this.validateContext(ctx);

    await this.graphClient.post(
      ctx.tenantId as string,
      `/users/${userId}/revokeSignInSessions`,
      this.licenseWriteScopes,
      {}
    );
  }

  /**
   * Benutzerkennzahlen (Dashboard). $count braucht ConsistencyLevel=eventual.
   */
  async getUserStats(ctx: ProviderContext): Promise<UserStats> {
    this.validateContext(ctx);
    const tenantId = ctx.tenantId as string;

    const count = async (filter?: string): Promise<number> => {
      const params = ['$count=true', '$top=1', '$select=id'];
      if (filter) {
        params.push(`$filter=${encodeURIComponent(filter)}`);
      }
      const response = await this.graphClient.get<GraphResponse<GraphUser[]>>(
        tenantId,
        `/users?${params.join('&')}`,
        this.requiredScopes,
        { headers: { ConsistencyLevel: 'eventual' } }
      );
      return response['@odata.count'] ?? response.value.length;
    };

    const [total, disabled, guests] = await Promise.all([
      count(),
      count('accountEnabled eq false'),
      count("userType eq 'Guest'"),
    ]);

    return { total, disabled, guests };
  }

  /**
   * Benutzerdetail inkl. Anmeldeaktivitaet.
   * signInActivity braucht AuditLog.Read.All und Entra ID P1; fehlt eines,
   * lehnt Graph die ganze Anfrage ab, daher zweiter Versuch ohne das Feld.
   */
  async getUserDetail(ctx: ProviderContext, userId: string): Promise<UserDetail | null> {
    this.validateContext(ctx);
    const tenantId = ctx.tenantId as string;
    const path = `/users/${encodeURIComponent(userId)}`;

    let user: GraphUserDetail;
    let signInActivityAvailable = true;

    try {
      user = await this.graphClient.get<GraphUserDetail>(
        tenantId,
        `${path}?$select=${USER_DETAIL_FIELDS},signInActivity`,
        [...this.requiredScopes, ...this.auditScopes]
      );
    } catch (error) {
      if (error instanceof GraphApiError && error.statusCode === 404) {
        return null;
      }
      if (!(error instanceof GraphApiError) || !(error.isAuthError || error.statusCode === 400)) {
        throw error;
      }
      signInActivityAvailable = false;
      try {
        user = await this.graphClient.get<GraphUserDetail>(
          tenantId,
          `${path}?$select=${USER_DETAIL_FIELDS}`,
          this.requiredScopes
        );
      } catch (retryError) {
        if (retryError instanceof GraphApiError && retryError.statusCode === 404) {
          return null;
        }
        throw retryError;
      }
    }

    return {
      ...this.mapGraphUserToSyncedUser(ctx.tenantId, user),
      jobTitle: user.jobTitle ?? null,
      department: user.department ?? null,
      officeLocation: user.officeLocation ?? null,
      mobilePhone: user.mobilePhone ?? null,
      businessPhones: user.businessPhones ?? [],
      city: user.city ?? null,
      country: user.country ?? null,
      usageLocation: user.usageLocation ?? null,
      onPremisesSyncEnabled: user.onPremisesSyncEnabled === true,
      lastPasswordChangeAt: user.lastPasswordChangeDateTime ?? null,
      signInActivity:
        signInActivityAvailable && user.signInActivity
          ? {
              lastSignInAt: user.signInActivity.lastSignInDateTime ?? null,
              lastNonInteractiveSignInAt:
                user.signInActivity.lastNonInteractiveSignInDateTime ?? null,
            }
          : null,
    };
  }

  /**
   * Gruppenmitgliedschaften (direkt)
   */
  async getUserGroups(ctx: ProviderContext, userId: string): Promise<UserGroup[]> {
    this.validateContext(ctx);

    // Alle Seiten: Benutzer in mehr als 100 Gruppen sind in Unternehmen normal
    const { items } = await this.graphClient.getAllPages<GraphGroup>(
      ctx.tenantId as string,
      `/users/${encodeURIComponent(userId)}/memberOf/microsoft.graph.group?$select=id,displayName,groupTypes,securityEnabled,mailEnabled&$top=999`,
      this.requiredScopes
    );

    return items.map((group) => ({
      id: group.id,
      displayName: group.displayName,
      kind: classifyGroup(group),
    }));
  }

  /**
   * Registrierte Authentifizierungsmethoden (MFA-Status)
   */
  async getUserAuthenticationMethods(
    ctx: ProviderContext,
    userId: string
  ): Promise<CapabilityResult<AuthenticationMethodsSummary>> {
    this.validateContext(ctx);

    let response: GraphResponse<GraphAuthenticationMethod[]>;
    try {
      response = await this.graphClient.get<GraphResponse<GraphAuthenticationMethod[]>>(
        ctx.tenantId as string,
        `/users/${encodeURIComponent(userId)}/authentication/methods`,
        this.authMethodScopes
      );
    } catch (error) {
      const unavailable = asUnavailable(error, 'UserAuthenticationMethod.Read.All');
      if (unavailable) {
        return unavailable;
      }
      throw error;
    }

    const methods = response.value.map(mapAuthenticationMethod);

    return {
      available: true,
      data: {
        methods,
        mfaCapable: methods.some((m) => m.countsAsMfa),
        phishingResistant: methods.some((m) => m.isPhishingResistant),
      },
    };
  }

  /**
   * Anmeldeprotokoll (tenantweit oder pro Benutzer)
   */
  async listSignIns(
    ctx: ProviderContext,
    query: SignInQuery = {}
  ): Promise<CapabilityResult<SignInEvent[]>> {
    this.validateContext(ctx);

    const top = Math.min(Math.max(query.top ?? 50, 1), 500);
    const filters: string[] = [];
    if (query.userId) {
      filters.push(`userId eq '${escapeODataString(query.userId)}'`);
    }
    if (query.since) {
      filters.push(`createdDateTime ge ${new Date(query.since).toISOString()}`);
    }

    // Fehlschlaege werden clientseitig gefiltert: status/errorCode unterstuetzt
    // in Graph kein "ne", daher groesseres Fenster anfordern
    const requestTop = query.failuresOnly ? Math.min(top * 4, 1000) : top;
    const params = [`$top=${requestTop}`];
    if (filters.length > 0) {
      params.push(`$filter=${encodeURIComponent(filters.join(' and '))}`);
    }

    let response: GraphResponse<GraphSignIn[]>;
    try {
      response = await this.graphClient.get<GraphResponse<GraphSignIn[]>>(
        ctx.tenantId as string,
        `/auditLogs/signIns?${params.join('&')}`,
        this.auditScopes
      );
    } catch (error) {
      const unavailable = asUnavailable(error, 'AuditLog.Read.All');
      if (unavailable) {
        return unavailable;
      }
      throw error;
    }

    let events = response.value.map(mapSignIn);
    if (query.failuresOnly) {
      events = events.filter((e) => e.outcome === 'failure').slice(0, top);
    }

    return { available: true, data: events };
  }

  /**
   * Alle Anmeldungen eines Zeitfensters bis maxItems (Seiten zu 1000).
   * Fuer Kennzahlen und Alerts: statt still bei 500 abzuschneiden, meldet
   * truncated, dass das Fenster mehr enthielt.
   */
  async listSignInWindow(ctx: ProviderContext, query: { since: string; maxItems?: number }): Promise<CapabilityResult<{ events: SignInEvent[]; truncated: boolean }>> {
    this.validateContext(ctx);
    const maxItems = Math.min(Math.max(query.maxItems ?? 5000, 1), 20000);
    const filter = encodeURIComponent(`createdDateTime ge ${new Date(query.since).toISOString()}`);
    try {
      const { items, truncated } = await this.graphClient.getAllPages<GraphSignIn>(ctx.tenantId as string, `/auditLogs/signIns?$top=1000&$filter=${filter}`, this.auditScopes, { maxItems });
      return { available: true, data: { events: items.map(mapSignIn), truncated } };
    } catch (error) {
      const unavailable = asUnavailable(error, 'AuditLog.Read.All');
      if (unavailable) return unavailable;
      throw error;
    }
  }

  /**
   * Verzeichnis-Audit (Entra-Aenderungen), tenantweit oder pro Zielbenutzer
   */
  async listDirectoryAudits(
    ctx: ProviderContext,
    query: DirectoryAuditQuery = {}
  ): Promise<CapabilityResult<DirectoryAuditEvent[]>> {
    this.validateContext(ctx);

    const top = Math.min(Math.max(query.top ?? 50, 1), 500);
    const filters: string[] = [];
    if (query.userId) {
      filters.push(`targetResources/any(t:t/id eq '${escapeODataString(query.userId)}')`);
    }
    if (query.since) {
      filters.push(`activityDateTime ge ${new Date(query.since).toISOString()}`);
    }

    const params = [`$top=${top}`];
    if (filters.length > 0) {
      params.push(`$filter=${encodeURIComponent(filters.join(' and '))}`);
    }

    let response: GraphResponse<GraphDirectoryAudit[]>;
    try {
      response = await this.graphClient.get<GraphResponse<GraphDirectoryAudit[]>>(
        ctx.tenantId as string,
        `/auditLogs/directoryAudits?${params.join('&')}`,
        this.auditScopes
      );
    } catch (error) {
      const unavailable = asUnavailable(error, 'AuditLog.Read.All');
      if (unavailable) {
        return unavailable;
      }
      throw error;
    }

    return { available: true, data: response.value.map(mapDirectoryAudit) };
  }

  /**
   * Generiert ein sicheres temporaeres Passwort
   * Erfuellt Azure AD Passwort-Anforderungen
   */
  private generateSecurePassword(): string {
    const length = 16;
    const uppercase = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lowercase = 'abcdefghjkmnpqrstuvwxyz';
    const numbers = '23456789';
    const special = '!@#$%&*';
    const all = uppercase + lowercase + numbers + special;

    // Kryptografischer Zufall; Math.random ist fuer Passwoerter ungeeignet
    const pick = (set: string): string => set[randomInt(set.length)];
    const chars = [pick(uppercase), pick(lowercase), pick(numbers), pick(special)];
    for (let i = chars.length; i < length; i++) chars.push(pick(all));

    // Fisher-Yates statt sort(() => random): gleichverteilt
    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
  }

  private mapGraphUserToSyncedUser(tenantId: TenantId, user: GraphUser): SyncedUser {
    return {
      id: user.id as UserId,
      tenantId,
      microsoftId: user.id as MicrosoftId,
      userPrincipalName: user.userPrincipalName,
      displayName: user.displayName,
      mail: user.mail,
      accountEnabled: user.accountEnabled,
      userType: user.userType ?? 'Member',
      createdAt: user.createdDateTime ? new Date(user.createdDateTime) : null,
      syncedAt: new Date(),
    };
  }

  private getSkuDisplayName(skuPartNumber: string): string {
    return skuDisplayName(skuPartNumber);
  }
}

type Unavailable = Exclude<CapabilityResult<never>, { available: true }>;

// 403 wegen fehlender Lizenz oder Berechtigung ist ein Zustand, kein Fehler
function asUnavailable(error: unknown, permission: string): Unavailable | null {
  if (!(error instanceof GraphApiError) || !error.isAuthError) {
    return null;
  }
  if (error.graphErrorCode === PREMIUM_REQUIRED_CODE) {
    return { available: false, reason: 'premium-required', missingPermission: null, detail: error.message };
  }
  return { available: false, reason: 'permission-missing', missingPermission: permission, detail: error.message };
}

function classifyGroup(group: GraphGroup): UserGroupKind {
  if (group.groupTypes?.includes('Unified')) {
    return 'microsoft365';
  }
  if (group.mailEnabled && group.securityEnabled) {
    return 'mail-enabled-security';
  }
  if (group.mailEnabled) {
    return 'distribution';
  }
  return 'security';
}

function mapAuthenticationMethod(method: GraphAuthenticationMethod): AuthenticationMethod {
  const kind = AUTH_METHOD_KINDS[method['@odata.type']] ?? 'unknown';
  let detail: string | null = null;

  switch (kind) {
    case 'phone':
      detail = [method.phoneType, maskTail(method.phoneNumber)].filter(Boolean).join(' ') || null;
      break;
    case 'email':
      detail = maskEmail(method.emailAddress);
      break;
    case 'fido2':
      detail = method.model ?? null;
      break;
    case 'microsoft-authenticator':
      detail = method.deviceTag ?? null;
      break;
  }

  return {
    id: method.id,
    kind,
    displayName: method.displayName ?? null,
    detail,
    isPhishingResistant: PHISHING_RESISTANT_KINDS.has(kind),
    countsAsMfa: MFA_METHOD_KINDS.has(kind),
  };
}

function signInOutcome(errorCode: number): SignInOutcome {
  if (errorCode === 0) {
    return 'success';
  }
  return INTERRUPTED_SIGN_IN_CODES.has(errorCode) ? 'interrupted' : 'failure';
}

function mapSignIn(signIn: GraphSignIn): SignInEvent {
  const errorCode = signIn.status?.errorCode ?? 0;
  return {
    id: signIn.id,
    createdAt: signIn.createdDateTime,
    userId: signIn.userId,
    userPrincipalName: signIn.userPrincipalName,
    userDisplayName: signIn.userDisplayName,
    appDisplayName: signIn.appDisplayName,
    clientAppUsed: signIn.clientAppUsed ?? null,
    ipAddress: signIn.ipAddress ?? null,
    location: signIn.location
      ? {
          city: signIn.location.city ?? null,
          state: signIn.location.state ?? null,
          countryOrRegion: signIn.location.countryOrRegion ?? null,
        }
      : null,
    outcome: signInOutcome(errorCode),
    errorCode,
    failureReason: errorCode === 0 ? null : signIn.status?.failureReason ?? null,
    conditionalAccessStatus: oneOf(
      signIn.conditionalAccessStatus,
      ['success', 'failure', 'notApplied'] as const,
      'unknown'
    ),
    authenticationRequirement: oneOf(
      signIn.authenticationRequirement,
      ['singleFactorAuthentication', 'multiFactorAuthentication'] as const,
      'unknown'
    ),
    riskLevel: oneOf(
      signIn.riskLevelDuringSignIn,
      ['none', 'low', 'medium', 'high', 'hidden'] as const,
      'unknown'
    ),
    isInteractive: signIn.isInteractive ?? true,
    device: signIn.deviceDetail
      ? {
          operatingSystem: signIn.deviceDetail.operatingSystem ?? null,
          browser: signIn.deviceDetail.browser ?? null,
          isCompliant: signIn.deviceDetail.isCompliant ?? null,
          isManaged: signIn.deviceDetail.isManaged ?? null,
          trustType: signIn.deviceDetail.trustType ?? null,
        }
      : null,
  };
}

function mapDirectoryAudit(audit: GraphDirectoryAudit): DirectoryAuditEvent {
  const initiatedByUser = audit.initiatedBy?.user;
  const initiatedByApp = audit.initiatedBy?.app;

  return {
    id: audit.id,
    activityAt: audit.activityDateTime,
    activity: audit.activityDisplayName,
    category: audit.category,
    result: oneOf(audit.result, ['success', 'failure', 'timeout'] as const, 'unknown'),
    resultReason: audit.resultReason || null,
    initiatedBy: initiatedByUser?.userPrincipalName || initiatedByUser?.displayName
      ? {
          kind: 'user',
          displayName: initiatedByUser.displayName ?? null,
          userPrincipalName: initiatedByUser.userPrincipalName ?? null,
        }
      : initiatedByApp?.displayName
        ? { kind: 'app', displayName: initiatedByApp.displayName, userPrincipalName: null }
        : { kind: 'unknown', displayName: null, userPrincipalName: null },
    targets: (audit.targetResources ?? []).map((target) => ({
      id: target.id ?? null,
      displayName: target.displayName ?? null,
      type: target.type ?? null,
      userPrincipalName: target.userPrincipalName ?? null,
      modifiedProperties: (target.modifiedProperties ?? [])
        .filter((p) => p.displayName)
        .map((p) => ({
          name: p.displayName as string,
          oldValue: p.oldValue ?? null,
          newValue: p.newValue ?? null,
        })),
    })),
  };
}

function oneOf<T extends string, F extends string>(
  value: string | null | undefined,
  allowed: readonly T[],
  fallback: F
): T | F {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function escapeODataString(value: string): string {
  return value.replace(/'/g, "''");
}

function maskTail(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const digits = value.replace(/\s+/g, '');
  return `***${digits.slice(-3)}`;
}

function maskEmail(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const [local, domain] = value.split('@');
  if (!domain) {
    return '***';
  }
  return `${local.slice(0, 1)}***@${domain}`;
}

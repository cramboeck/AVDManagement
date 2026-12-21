/**
 * ZeroStress Cockpit - Shared Type Definitions
 */

// Branded Types fuer Typsicherheit
declare const brand: unique symbol;
type Brand<T, B> = T & { readonly [brand]: B };

export type TenantId = Brand<string, 'TenantId'>;
export type UserId = Brand<string, 'UserId'>;
export type MspId = Brand<string, 'MspId'>;
export type JobId = Brand<string, 'JobId'>;
export type CorrelationId = Brand<string, 'CorrelationId'>;
export type MicrosoftId = Brand<string, 'MicrosoftId'>;

// Rollen fuer RBAC
export type UserRole = 'owner' | 'engineer' | 'readonly';

// MSP-Organisation
export interface MspOrganization {
  id: MspId;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: Date;
}

// MSP-Benutzer (Konsolen-Admin)
export interface MspUser {
  id: UserId;
  mspId: MspId;
  entraObjectId: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: Date | null;
}

// Authentifizierungsmethode fuer Tenants
export type TenantAuthMethod = 'gdap' | 'app-consent';

// Tenant-Verbindungsstatus
export type TenantConnectionStatus =
  | 'connected'
  | 'consent-required'
  | 'permissions-insufficient'
  | 'error';

// Fehlende Scopes
export interface MissingScope {
  scope: string;
  reason: string;
}

// Verwalteter Tenant
export interface ManagedTenant {
  id: TenantId;
  mspId: MspId;
  microsoftTenantId: string;
  displayName: string;
  primaryDomain: string;
  authMethod: TenantAuthMethod;
  connectionStatus: TenantConnectionStatus;
  missingScopes: MissingScope[];
  onboardedAt: Date;
  lastSyncAt: Date | null;
  isActive: boolean;
  // Nur-Lese-Betrieb je Tenant: die Konsole legt fuer ihn keine schreibenden Jobs an
  accessMode: TenantAccessMode;
}

export type TenantAccessMode = 'full' | 'read-only';

// Betriebsart der Konsole fuer die Oberflaeche
export interface ConsoleMode {
  // CONSOLE_READ_ONLY=true: kein schreibender Job fuer irgendeinen Tenant
  readOnly: boolean;
}

// Gespiegelter Benutzer aus Graph
export interface SyncedUser {
  id: UserId;
  tenantId: TenantId;
  microsoftId: MicrosoftId;
  userPrincipalName: string;
  displayName: string;
  mail: string | null;
  accountEnabled: boolean;
  userType: 'Member' | 'Guest';
  createdAt: Date | null;
  syncedAt: Date;
}

// Lizenz-SKU
export interface LicenseSku {
  skuId: string;
  skuPartNumber: string;
  displayName: string;
  // Aktive gekaufte Einheiten, davon vergeben, frei (nie negativ)
  totalUnits: number;
  consumedUnits: number;
  availableUnits: number;
  // Einheiten in Kulanz (Abo abgelaufen, noch nutzbar) bzw. gesperrt
  warningUnits: number;
  suspendedUnits: number;
}

// Kaufvertrag im Tenant (Graph directory/subscriptions)
export interface LicenseSubscriptionInfo {
  id: string;
  skuId: string;
  skuPartNumber: string;
  // Enabled, Warning, Suspended, Deleted, LockedOut
  status: string;
  totalLicenses: number;
  isTrial: boolean;
  // Wechsel in den naechsten Status (Verlaengerung oder Ablauf), wenn nicht verlaengert
  nextLifecycleDateTime: string | null;
  createdDateTime: string | null;
}

// Benutzer mit Lizenzen; fuer die Auswertung "ungenutzt" und Zuweisungsfehler
export interface LicensedUserInfo {
  id: string;
  displayName: string;
  userPrincipalName: string;
  accountEnabled: boolean;
  skuIds: string[];
  // Lizenzen, deren Zuweisung (meist ueber Gruppe) im Fehler steht
  errorSkuIds: string[];
  // null: unbekannt (kein Entra ID P1 oder AuditLog.Read.All) oder nie angemeldet
  lastSignInAt: string | null;
  createdDateTime: string | null;
}

export type LicenseFinding =
  | 'expiring'
  | 'expired-grace'
  | 'suspended'
  | 'trial'
  | 'over-assigned'
  | 'unassigned-units'
  | 'disabled-users'
  | 'inactive-users'
  | 'assignment-errors';

// paid: gekauft; trial: nur Testversion(en); free: kostenlos/viral (z. B. 10000 Einheiten ohne Kauf)
export type LicenseSkuKind = 'paid' | 'trial' | 'free';

export interface LicenseSkuOverview {
  skuId: string;
  skuPartNumber: string;
  displayName: string;
  kind: LicenseSkuKind;
  // Kostenlose/virale Angebote (Power Automate Free usw.): nicht in Summen
  free: boolean;
  total: number;
  consumed: number;
  available: number;
  warningUnits: number;
  suspendedUnits: number;
  trial: boolean;
  nextRenewalAt: string | null;
  daysToRenewal: number | null;
  subscriptions: number;
  disabledUsers: number;
  // null: keine Anmeldedaten verfuegbar
  inactiveUsers: number | null;
  assignmentErrors: number;
  findings: LicenseFinding[];
}

export type LicenseUserIssueKind = 'disabled' | 'inactive' | 'assignment-error';

export interface LicenseUserIssue {
  userId: string;
  displayName: string;
  userPrincipalName: string;
  kind: LicenseUserIssueKind;
  skuIds: string[];
  lastSignInAt: string | null;
}

export interface LicenseOverview {
  generatedAt: string;
  skus: LicenseSkuOverview[];
  totals: {
    // nur gekaufte SKUs (ohne Testversionen und kostenlose Angebote)
    purchased: number;
    assigned: number;
    unassigned: number;
    // Lizenzen an deaktivierten oder inaktiven Konten
    reclaimable: number;
  };
  issues: LicenseUserIssue[];
  issuesTruncated: boolean;
  inactiveDays: number;
  signInDataAvailable: boolean;
  usersTruncated: boolean;
  // Vertragsdaten (Verlaengerung, Testversion) lesbar?
  subscriptionsAvailable: boolean;
}

export interface LicenseTenantRow {
  tenantId: string;
  tenantName: string;
  purchased: number;
  assigned: number;
  unassigned: number;
  reclaimable: number;
  // SKUs mit Verlaengerung/Ablauf innerhalb der Warnfrist oder in Kulanz/gesperrt
  expiringSkus: number;
  problemSkus: number;
  nextRenewalAt: string | null;
  error: string | null;
}

// Benutzer-Lizenzzuweisung
export interface UserLicense {
  skuId: string;
  skuPartNumber: string;
  displayName: string;
  // Direkt zugewiesen: laesst sich am Benutzer entfernen
  assignedDirectly: boolean;
  // Ueber Gruppen geerbt: nur ueber die Gruppenmitgliedschaft entfernbar
  inheritedFromGroupIds: string[];
}

// Job-Status
export type JobStatus =
  | 'pending_approval'
  // Erste Freigabe erteilt, zweite Person muss bestaetigen (Vier-Augen-Prinzip)
  | 'pending_second_approval'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type JobPriority = 'low' | 'normal' | 'high' | 'critical';

// Geplante Aenderung (Preview)
export interface PlannedChange {
  objectType: string;
  objectId: string;
  objectDisplayName: string;
  action: 'create' | 'update' | 'delete';
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

// Job-Preview
export interface JobPreview {
  changes: PlannedChange[];
  warnings: string[];
  estimatedDurationSeconds: number;
  expiresAt: Date;
}

// Job-Fehler
export interface JobError {
  code: string;
  message: string;
  retryable: boolean;
}

// Job
export interface Job {
  id: JobId;
  type: string;
  tenantId: TenantId;
  mspId: MspId;
  payload: Record<string, unknown>;
  status: JobStatus;
  priority: JobPriority;
  createdBy: UserId;
  createdByEmail: string;
  targetCount: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  result: Record<string, unknown> | null;
  error: string | null;
  retryCount: number;
  maxRetries: number;
  correlationId: CorrelationId;
  preview: JobPreview | null;
  // Erteilte Freigaben in Reihenfolge
  approvals: JobApproval[];
  // Vier-Augen-Prinzip: braucht der Job eine zweite Freigabe und warum
  secondApproval: { required: boolean; reason: string | null };
}

export interface JobApproval {
  userId: UserId;
  email: string;
  at: string;
}

/** Sicherheitseinstellungen je MSP (Tabelle msp_organizations.settings). */
export interface MspSettings {
  fourEyes: {
    enabled: boolean;
    // Ab so vielen Objekten in der Vorschau braucht ein Job eine zweite Freigabe (0 = nie ueber die Anzahl)
    minObjects: number;
    // Jobtypen, die immer eine zweite Freigabe brauchen
    jobTypes: string[];
  };
  // Betriebs-Alerts: Schwellen fuer Regeln, die nicht Anmeldungen, sondern den Betrieb betreffen
  alerts: MspAlertSettings;
}

export interface MspAlertSettings {
  // Veraltete Software laut winget-Katalog ab so vielen Geraeten je Programm
  outdatedSoftware: { enabled: boolean; minDevices: number };
  // Postfach ueber so viel Prozent der Sendesperre
  mailboxQuota: { enabled: boolean; percent: number };
  // Azure-VMs, die ausserhalb der Arbeitszeit laufen (Stunden in der angegebenen Zeitzone)
  vmOutsideHours: {
    enabled: boolean;
    startHour: number;
    endHour: number;
    timeZone: string;
    weekdaysOnly: boolean;
    excludeSessionHosts: boolean;
    // VMs mit diesem Tag (Name, beliebiger Wert) werden nicht gemeldet
    excludeTag: string;
  };
  // Geraete-Monitor (Skript ZSC-monitor, stuendlich per Intune-Zuweisung)
  monitor: {
    enabled: boolean;
    // Ohne Meldung seit so vielen Stunden gilt ein Geraet als ohne Lebenszeichen
    heartbeatHours: number;
    // Freier Speicher je Laufwerk unter so vielen Prozent
    diskFreePercent: number;
    // Laufzeit ohne Neustart ab so vielen Tagen
    uptimeDays: number;
    // Defender-Signaturen aelter als so viele Tage
    defenderSignatureDays: number;
  };
}

// Audit-Ergebnis
export type AuditOutcome = 'success' | 'failure' | 'partial';

// Audit-Eintrag
export interface AuditEntry {
  id: string;
  mspId: MspId;
  tenantId: TenantId | null;
  timestamp: string;
  actorId: UserId;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  targetDisplayName: string;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  outcome: AuditOutcome;
  errorMessage: string | null;
  correlationId: CorrelationId;
}

// Paginierung
export interface PaginatedResponse<T> {
  items: T[];
  nextPageToken: string | null;
  totalCount?: number;
}

// API-Fehler (RFC 9457)
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  correlationId?: string;
  // Maschinenlesbarer Fehlercode (z. B. PREVIEW_EXPIRED), wenn die Oberflaeche darauf reagieren soll
  code?: string;
}

// Session-Daten
export interface SessionUser {
  id: UserId;
  mspId: MspId;
  email: string;
  displayName: string;
  role: UserRole;
}

// ============================================
// Identity: Detail, Sicherheit, Protokolle
// ============================================

// Optionale Datenquelle (Lizenz oder Berechtigung koennen fehlen)
export type CapabilityUnavailableReason =
  | 'premium-required'
  | 'permission-missing'
  | 'not-licensed'
  | 'not-onboarded'
  // Quelle antwortete mit einem Fehler; Detail traegt die Meldung
  | 'error';

export type CapabilityResult<T> =
  | { available: true; data: T }
  | {
      available: false;
      reason: CapabilityUnavailableReason;
      missingPermission: string | null;
      detail: string | null;
    };

export interface UserSignInActivity {
  lastSignInAt: string | null;
  lastNonInteractiveSignInAt: string | null;
}

export interface UserDetail extends SyncedUser {
  jobTitle: string | null;
  department: string | null;
  officeLocation: string | null;
  mobilePhone: string | null;
  businessPhones: string[];
  city: string | null;
  country: string | null;
  usageLocation: string | null;
  onPremisesSyncEnabled: boolean;
  lastPasswordChangeAt: string | null;
  // null, wenn AuditLog.Read.All oder Entra ID P1 fehlt
  signInActivity: UserSignInActivity | null;
}

export type UserGroupKind = 'security' | 'microsoft365' | 'distribution' | 'mail-enabled-security';

export interface UserGroup {
  id: string;
  displayName: string;
  kind: UserGroupKind;
}

export type AuthenticationMethodKind =
  | 'password'
  | 'microsoft-authenticator'
  | 'phone'
  | 'fido2'
  | 'windows-hello'
  | 'software-oath'
  | 'email'
  | 'temporary-access-pass'
  | 'unknown';

export interface AuthenticationMethod {
  id: string;
  kind: AuthenticationMethodKind;
  displayName: string | null;
  detail: string | null;
  isPhishingResistant: boolean;
  countsAsMfa: boolean;
}

export interface AuthenticationMethodsSummary {
  methods: AuthenticationMethod[];
  mfaCapable: boolean;
  phishingResistant: boolean;
}

export type SignInOutcome = 'success' | 'failure' | 'interrupted';

export interface SignInEvent {
  id: string;
  createdAt: string;
  userId: string;
  userPrincipalName: string;
  userDisplayName: string;
  appDisplayName: string;
  clientAppUsed: string | null;
  ipAddress: string | null;
  location: { city: string | null; state: string | null; countryOrRegion: string | null } | null;
  outcome: SignInOutcome;
  errorCode: number;
  failureReason: string | null;
  conditionalAccessStatus: 'success' | 'failure' | 'notApplied' | 'unknown';
  authenticationRequirement: 'singleFactorAuthentication' | 'multiFactorAuthentication' | 'unknown';
  riskLevel: 'none' | 'low' | 'medium' | 'high' | 'hidden' | 'unknown';
  isInteractive: boolean;
  device: {
    operatingSystem: string | null;
    browser: string | null;
    isCompliant: boolean | null;
    isManaged: boolean | null;
    trustType: string | null;
  } | null;
}

export interface SignInQuery {
  userId?: string;
  top?: number;
  since?: string;
  failuresOnly?: boolean;
}

export interface DirectoryAuditModifiedProperty {
  name: string;
  oldValue: string | null;
  newValue: string | null;
}

export interface DirectoryAuditTarget {
  id: string | null;
  displayName: string | null;
  type: string | null;
  userPrincipalName: string | null;
  modifiedProperties: DirectoryAuditModifiedProperty[];
}

export interface DirectoryAuditEvent {
  id: string;
  activityAt: string;
  activity: string;
  category: string;
  result: 'success' | 'failure' | 'timeout' | 'unknown';
  resultReason: string | null;
  initiatedBy: {
    kind: 'user' | 'app' | 'unknown';
    displayName: string | null;
    userPrincipalName: string | null;
  };
  targets: DirectoryAuditTarget[];
}

export interface DirectoryAuditQuery {
  userId?: string;
  top?: number;
  since?: string;
}

// ============================================
// Geraete (Intune + Defender for Endpoint)
// ============================================

export type DeviceComplianceState =
  | 'compliant'
  | 'noncompliant'
  | 'inGracePeriod'
  | 'conflict'
  | 'error'
  | 'notApplicable'
  | 'unknown';

export type DeviceExposureLevel = 'None' | 'Low' | 'Medium' | 'High' | 'Unknown';
export type DeviceRiskScore = 'None' | 'Informational' | 'Low' | 'Medium' | 'High' | 'Unknown';
export type DeviceHealthStatus =
  | 'Active'
  | 'Inactive'
  | 'ImpairedCommunication'
  | 'NoSensorData'
  | 'NoSensorDataImpairedCommunication'
  | 'Unknown';

export interface DeviceIntuneInfo {
  managedDeviceId: string;
  complianceState: DeviceComplianceState;
  lastSyncAt: string | null;
  enrolledAt: string | null;
  ownerType: string | null;
  isEncrypted: boolean | null;
  model: string | null;
  manufacturer: string | null;
  serialNumber: string | null;
  managementAgent: string | null;
  totalStorageBytes: number | null;
  freeStorageBytes: number | null;
  physicalMemoryBytes: number | null;
  wifiMacAddress: string | null;
}

export interface DeviceDefenderInfo {
  machineId: string;
  healthStatus: DeviceHealthStatus;
  exposureLevel: DeviceExposureLevel;
  riskScore: DeviceRiskScore;
  onboardingStatus: string | null;
  lastSeenAt: string | null;
  lastIpAddress: string | null;
  lastExternalIpAddress: string | null;
  osPlatform: string | null;
  osBuild: string | null;
  isAadJoined: boolean | null;
  tags: string[];
}

// Netzwerkschnittstellen laut Defender-Sensor (letzter bekannter Stand)
export interface DeviceNetworkInterface {
  ipAddress: string;
  macAddress: string | null;
  type: string | null;
  status: string | null;
}

// Azure-VMs (ARM): Bestand, Aktionen, Bereitstellung aus Vorlagen

export type VmPowerState = 'running' | 'stopped' | 'deallocated' | 'starting' | 'stopping' | 'deallocating' | 'unknown';

export interface AzureVm {
  id: string;
  name: string;
  subscriptionId: string;
  resourceGroup: string;
  location: string;
  vmSize: string;
  osType: 'Windows' | 'Linux' | 'unknown';
  powerState: VmPowerState;
  provisioningState: string | null;
  computerName: string | null;
  imageReference: string | null;
  timeCreated: string | null;
  tags: Record<string, string>;
  // Kennzeichen, ob die VM als AVD-Sitzungshost registriert ist (Tag oder Erweiterung)
  isSessionHost: boolean;
}

export interface AzureVmNic {
  id: string;
  name: string;
  privateIp: string | null;
  publicIp: string | null;
  subnetId: string | null;
  macAddress: string | null;
}

export interface AzureVmDisk {
  name: string;
  role: 'os' | 'data';
  sizeGb: number | null;
  storageType: string | null;
}

export interface AzureVmDetail extends AzureVm {
  nics: AzureVmNic[];
  disks: AzureVmDisk[];
  statuses: string[];
  licenseType: string | null;
  securityType: string | null;
  extensions: string[];
  identity: string | null;
}

export interface VmSizeOption {
  name: string;
  cores: number;
  memoryMb: number;
  maxDataDisks: number;
}

export interface AzureResourceGroup {
  name: string;
  location: string;
}

export interface AzureSubnet {
  id: string;
  name: string;
  virtualNetwork: string;
  resourceGroup: string;
  location: string;
  addressPrefix: string | null;
}

export interface VmTemplateParameter {
  name: string;
  type: 'string' | 'int' | 'bool' | 'securestring' | 'object';
  description: string;
  defaultValue: unknown;
  allowedValues: unknown[] | null;
  // Wird vom Cockpit gesetzt (z. B. generiertes Passwort), nicht vom Nutzer
  managed: boolean;
}

export interface VmTemplateSummary {
  id: string;
  displayName: string;
  description: string;
  version: string;
  osType: 'Windows' | 'Linux';
  parameters: VmTemplateParameter[];
  // Ressourcentypen, die die Vorlage anlegt
  resources: string[];
  hash: string;
}

export interface VmCostEstimate {
  vmSize: string;
  location: string;
  currency: string;
  hourly: number;
  monthly: number;
  productName: string;
  // Stand der Preisliste
  retrievedAt: string;
}

// Netzwerkverbindungen aus Defender Advanced Hunting (DeviceNetworkEvents)

export type RemoteScope = 'private' | 'public' | 'loopback' | 'link-local' | 'multicast' | 'unknown';

export interface ConnectionSummary {
  remoteIp: string;
  remoteUrl: string | null;
  scope: RemoteScope;
  ports: number[];
  processes: string[];
  direction: 'outbound' | 'inbound' | 'mixed';
  count: number;
  // Nur tenantweit: Anzahl Geraete mit Verbindungen zu diesem Ziel
  deviceCount: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface ConnectionReport {
  days: number;
  scope: 'all' | 'external' | 'internal';
  generatedAt: string;
  totalConnections: number;
  items: ConnectionSummary[];
  truncated: boolean;
}

export type ConnectionResult = CapabilityResult<ConnectionReport>;

// Regelvorschlag fuer ausgehende Firewall-Regeln aus den Verbindungsdaten

export type FirewallRuleKind = 'microsoft365' | 'microsoft' | 'known-vendor' | 'other';

export interface FirewallRule {
  id: string;
  kind: FirewallRuleKind;
  // Anzeigename der Gruppe, z. B. "Microsoft 365: Exchange Online" oder "update.code.visualstudio.com"
  name: string;
  // Microsoft-Kategorie Optimize/Allow/Default, sonst null
  m365Category: string | null;
  required: boolean | null;
  destinations: string[];
  ports: number[];
  devices: number;
  connections: number;
  processes: string[];
  lastSeen: string | null;
  note: string | null;
}

export interface FirewallProposal {
  days: number;
  generatedAt: string;
  endpointsVersion: string | null;
  rules: FirewallRule[];
  // Ziele ohne Hostname, die keiner Regel zugeordnet werden konnten
  unmatchedIps: number;
  totalDestinations: number;
}

export type FirewallProposalResult = CapabilityResult<FirewallProposal>;


export interface DeviceNetworkInfo {
  lastIpAddress: string | null;
  lastExternalIpAddress: string | null;
  interfaces: DeviceNetworkInterface[];
}

// Abgeleitete Topologie: oeffentliche IP = Standort, /24 = Subnetz
export interface NetworkTopologyDevice {
  id: string;
  name: string;
  ipAddress: string;
  operatingSystem: string | null;
  lastActivityAt: string | null;
}

export interface NetworkSubnet {
  cidr: string;
  devices: NetworkTopologyDevice[];
}

export interface NetworkSite {
  // null: Defender kennt keine externe Adresse
  externalIp: string | null;
  deviceCount: number;
  subnets: NetworkSubnet[];
}

export interface NetworkTopology {
  sites: NetworkSite[];
  // Geraete ohne bekannte interne Adresse (kein Defender oder nie gesehen)
  withoutAddress: NetworkTopologyDevice[];
  snapshot: SnapshotMeta | null;
  generatedAt: string;
}

// Zusammengefuehrtes Geraet; id ist die Entra-Geraete-ID oder ein Quell-Praefix
export interface Device {
  id: string;
  name: string;
  azureAdDeviceId: string | null;
  operatingSystem: string | null;
  osVersion: string | null;
  primaryUser: string | null;
  lastActivityAt: string | null;
  intune: DeviceIntuneInfo | null;
  defender: DeviceDefenderInfo | null;
}

export interface DeviceInventory {
  items: Device[];
  intune: CapabilityResult<{ count: number }>;
  defender: CapabilityResult<{ count: number }>;
  // Gesetzt, wenn die Antwort aus dem Bestands-Snapshot stammt
  snapshot?: SnapshotMeta;
}

// ============================================
// Bestands-Snapshot (Cache je Tenant)
// ============================================

export type InventoryKind = 'devices' | 'vulnerabilities' | 'groups' | 'mail' | 'apps' | 'sharepoint' | 'software';

// ============================================
// SharePoint und OneDrive: Websites und externe Freigaben (Graph-Berichte)
// ============================================

export interface SharePointSite {
  siteId: string;
  url: string | null;
  kind: 'team' | 'communication' | 'classic' | 'onedrive' | 'other';
  template: string | null;
  ownerPrincipalName: string | null;
  ownerDisplayName: string | null;
  lastActivityAt: string | null;
  fileCount: number | null;
  activeFileCount: number | null;
  storageUsedBytes: number | null;
  storageAllocatedBytes: number | null;
  // Freigabelinks laut Bericht (je Website)
  secureLinkForGuestCount: number | null;
  secureLinkForMemberCount: number | null;
  anonymousLinkCount: number | null;
  companyLinkCount: number | null;
}

export interface SharingUser {
  userPrincipalName: string;
  lastActivityAt: string | null;
  sharedExternallyFileCount: number;
  sharedInternallyFileCount: number;
  viewedOrEditedFileCount: number;
}

export interface SharePointTotals {
  sites: number;
  teamSites: number;
  storageUsedBytes: number;
  sitesWithAnonymousLinks: number;
  sitesWithGuestLinks: number;
  usersSharingExternally: number;
  filesSharedExternally: number;
  inactiveSites90Days: number;
}

export interface SharePointOverviewSet {
  periodDays: number;
  refreshedAt: string | null;
  anonymised: boolean;
  sites: SharePointSite[];
  sharingUsers: SharingUser[];
  totals: SharePointTotals;
}

export type SharePointOverview = CapabilityResult<SharePointOverviewSet> & { snapshot?: SnapshotMeta };

// ============================================
// Apps (Intune-Anwendungen, Zuweisungen, Installationsstatus)
// ============================================

export type IntuneAppType =
  | 'win32LobApp'
  | 'winGetApp'
  | 'windowsMobileMSI'
  | 'officeSuiteApp'
  | 'windowsMicrosoftEdgeApp'
  | 'microsoftStoreForBusinessApp'
  | 'webApp'
  | 'windowsUniversalAppX'
  | 'other';

export type AppAssignmentIntent = 'required' | 'available' | 'uninstall' | 'availableWithoutEnrollment';
export type AppAssignmentTargetType = 'group' | 'exclusionGroup' | 'allUsers' | 'allDevices';

export interface AppAssignment {
  id: string;
  intent: AppAssignmentIntent;
  targetType: AppAssignmentTargetType;
  groupId: string | null;
  // Aus dem Gruppen-Snapshot aufgeloest; null, wenn unbekannt
  groupName: string | null;
  filterId: string | null;
  filterType: 'include' | 'exclude' | null;
  // Einstellungen der Zuweisung (Benachrichtigung, Frist, Neustart, Delivery Optimization) unveraendert aus Graph
  settings: Record<string, unknown> | null;
}

export interface AppInstallSummary {
  installed: number;
  failed: number;
  pending: number;
  notInstalled: number;
  notApplicable: number;
}

export interface IntuneApp {
  id: string;
  displayName: string;
  publisher: string | null;
  type: IntuneAppType;
  version: string | null;
  createdAt: string | null;
  modifiedAt: string | null;
  isAssigned: boolean;
  assignments: AppAssignment[];
  // null: Bericht nicht verfuegbar
  install: AppInstallSummary | null;
}

export interface AppStats {
  total: number;
  assigned: number;
  withFailures: number;
  win32: number;
  winget: number;
}

export interface AppInventorySet {
  items: IntuneApp[];
  stats: AppStats;
  // Installationszahlen aus dem Intune-Bericht (kann fehlen)
  summaryAvailable: boolean;
}

export type AppInventory = CapabilityResult<AppInventorySet> & { snapshot?: SnapshotMeta };

export type AppInstallState = 'installed' | 'failed' | 'pending' | 'notInstalled' | 'notApplicable' | 'uninstallFailed' | 'unknown';

export interface AppDeviceStatus {
  deviceId: string | null;
  deviceName: string;
  userPrincipalName: string | null;
  installState: AppInstallState;
  installStateDetail: string | null;
  errorCode: string | null;
  // Klartext zu bekannten Intune-Fehlercodes
  errorHint: string | null;
  appVersion: string | null;
  lastModifiedAt: string | null;
}

export interface AppAssignmentInput {
  intent: AppAssignmentIntent;
  targetType: AppAssignmentTargetType;
  groupId: string | null;
  filterId?: string | null;
  filterType?: 'include' | 'exclude' | null;
  // Nur beim Zurueckschreiben bestehender Zuweisungen; neue Zuweisungen nutzen die Intune-Standards
  settings?: Record<string, unknown> | null;
}

// ============================================
// Exchange Online: Postfaecher und Mailaktivitaet (Graph-Berichte)
// ============================================

export type MailboxRecipientType = 'UserMailbox' | 'SharedMailbox' | 'RoomMailbox' | 'EquipmentMailbox' | 'unknown';

export interface MailboxUsage {
  userPrincipalName: string;
  displayName: string;
  recipientType: MailboxRecipientType;
  isDeleted: boolean;
  createdAt: string | null;
  lastActivityAt: string | null;
  itemCount: number | null;
  storageUsedBytes: number | null;
  warningQuotaBytes: number | null;
  prohibitSendQuotaBytes: number | null;
  prohibitSendReceiveQuotaBytes: number | null;
  // Belegung relativ zur Sendesperre in Prozent
  usagePercent: number | null;
  hasArchive: boolean | null;
  // Aus dem Aktivitaetsbericht des gleichen Zeitraums
  sentCount: number | null;
  receivedCount: number | null;
  readCount: number | null;
}

export interface MailActivityDay {
  date: string;
  sent: number;
  received: number;
  read: number;
}

export interface MailStorageDay {
  date: string;
  storageUsedBytes: number;
}

export interface MailTotals {
  mailboxes: number;
  userMailboxes: number;
  sharedMailboxes: number;
  storageUsedBytes: number;
  over80Percent: number;
  over95Percent: number;
  inactive30Days: number;
  sentInPeriod: number;
  receivedInPeriod: number;
}

export interface MailOverviewSet {
  periodDays: number;
  // Stand des Berichts laut Microsoft (Berichte laufen etwa 48 Stunden nach)
  refreshedAt: string | null;
  // true: der Tenant verbirgt Namen in Berichten (Einstellung "Anzeigenamen verbergen")
  anonymised: boolean;
  totals: MailTotals;
  mailboxes: MailboxUsage[];
  activityByDay: MailActivityDay[];
  storageByDay: MailStorageDay[];
}

export type MailOverview = CapabilityResult<MailOverviewSet> & { snapshot?: SnapshotMeta };

// Postfachdetail: Einstellungen und Posteingangsregeln live aus Graph
// (MailboxSettings.Read / MailboxSettings.ReadWrite)

export type AutoReplyStatus = 'disabled' | 'alwaysEnabled' | 'scheduled';
export type AutoReplyAudience = 'none' | 'contactsOnly' | 'all';

export interface MailboxAutoReply {
  status: AutoReplyStatus;
  externalAudience: AutoReplyAudience;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  internalMessage: string;
  externalMessage: string;
}

export interface MailboxSettingsInfo {
  autoReply: MailboxAutoReply;
  timeZone: string | null;
  language: string | null;
  // user, shared, room, equipment, others, unknown
  userPurpose: string | null;
}

export type InboxRuleActionKind = 'forward' | 'forwardAsAttachment' | 'redirect' | 'delete' | 'move' | 'markAsRead' | 'permanentDelete' | 'other';

export interface InboxRuleAction {
  kind: InboxRuleActionKind;
  recipients: string[];
}

export interface InboxRule {
  id: string;
  displayName: string;
  sequence: number;
  isEnabled: boolean;
  hasError: boolean;
  isReadOnly: boolean;
  actions: InboxRuleAction[];
  conditions: string[];
  // Alle Adressen, an die die Regel weiterleitet oder umleitet
  forwardsTo: string[];
  // Mindestens ein Ziel liegt ausserhalb der Tenant-Domaenen
  forwardsExternally: boolean;
}

export interface MailboxDetail {
  userPrincipalName: string;
  displayName: string;
  userId: string | null;
  mail: string | null;
  aliases: string[];
  accountEnabled: boolean | null;
  // Aus dem Nutzungsbericht (Snapshot), null wenn dort nicht enthalten
  usage: MailboxUsage | null;
  settings: CapabilityResult<MailboxSettingsInfo>;
  rules: CapabilityResult<InboxRule[]>;
  // Aus dem Exchange-Worker (Kontingente, Weiterleitung auf Postfachebene, Berechtigungen)
  exchange: MailboxExchangeInfo;
}

// Exchange-Worker: Daten und Operationen, die nur Exchange-PowerShell liefert

export type ExchangeOperation =
  | 'collect-facts'
  | 'set-quota'
  | 'set-forwarding'
  | 'set-full-access'
  | 'set-send-as'
  | 'enable-archive'
  | 'convert-mailbox'
  | 'set-litigation-hold';

export type ExchangeJobStatus = 'queued' | 'claimed' | 'running' | 'succeeded' | 'failed';

export interface ExchangeMailboxFacts {
  userPrincipalName: string;
  displayName: string;
  primarySmtpAddress: string;
  recipientTypeDetails: string;
  forwardingSmtpAddress: string | null;
  forwardingAddress: string | null;
  deliverToMailboxAndForward: boolean;
  issueWarningQuota: string | null;
  prohibitSendQuota: string | null;
  prohibitSendReceiveQuota: string | null;
  archiveStatus: string | null;
  litigationHoldEnabled: boolean;
  litigationHoldDuration: string | null;
  retentionPolicy: string | null;
  hiddenFromAddressLists: boolean;
  auditEnabled: boolean | null;
  // null = vom Worker nicht gelesen (Obergrenze erreicht oder Fehler); [] = niemand
  fullAccess: string[] | null;
  sendAs: string[] | null;
  sendOnBehalf: string[];
}

export interface ExchangeFacts {
  collectedAt: string;
  workerId: string;
  // AutomaticForwardingMode der Standard-Outbound-Spam-Richtlinie: Off, On, Automatic
  autoForwardingMode: string | null;
  mailboxes: ExchangeMailboxFacts[];
}

export interface ExchangeJobRecord {
  id: string;
  tenantId: string;
  operation: ExchangeOperation;
  parameters: Record<string, unknown>;
  status: ExchangeJobStatus;
  workerId: string | null;
  log: string | null;
  error: string | null;
  result: Record<string, unknown> | null;
  createdAt: string;
  finishedAt: string | null;
}

/** Auftrag, wie ihn der Exchange-Worker beim Claim bekommt. */
export interface ExchangeWorkerClaim {
  jobId: string;
  tenantId: string;
  microsoftTenantId: string;
  // .onmicrosoft.com-Domaene fuer Connect-ExchangeOnline -Organization
  organization: string;
  operation: ExchangeOperation;
  parameters: Record<string, unknown>;
}

export interface MailboxExchangeInfo {
  // null: noch keine Daten vom Worker fuer diesen Tenant
  collectedAt: string | null;
  autoForwardingMode: string | null;
  facts: ExchangeMailboxFacts | null;
}

export interface ForwardingFinding {
  userPrincipalName: string;
  displayName: string;
  rule: InboxRule;
}

export interface ForwardingScan {
  scannedMailboxes: number;
  failedMailboxes: number;
  // Davon auch nach drei Runden noch gedrosselt (Scan spaeter wiederholen)
  throttledMailboxes?: number;
  tenantDomains: string[];
  findings: ForwardingFinding[];
  externalCount: number;
  scannedAt: string;
  // Woher die Postfachliste stammt: Nutzungsbericht, Exchange-Worker oder Verzeichnis (Bericht verbirgt Namen)
  mailboxSource?: 'report' | 'exchange-facts' | 'directory';
}

// ============================================
// Apps: Paketkatalog (Stufe C) und Build-Worker (Stufe D)
// ============================================

// winget: Installer aus dem winget-Community-Katalog, der Worker baut daraus ein Win32-Paket.
// store: Microsoft-Store-App (Produkt-Id), Intune installiert selbst (winGetApp).
export type PackageInstallerType = 'msi' | 'exe' | 'psadt' | 'intunewin' | 'winget' | 'store';

export type SourceInstallerType = 'msi' | 'wix' | 'exe' | 'inno' | 'nullsoft' | 'burn';

/** Aus dem winget-Manifest aufgeloester Installer; der Worker laedt ihn von der URL. */
export interface SourceInstaller {
  packageIdentifier: string;
  version: string;
  url: string;
  sha256: string;
  installerType: SourceInstallerType;
  architecture: PackageArchitecture;
  scope: 'machine' | 'user' | null;
  silentSwitch: string | null;
  productCode: string | null;
  // Anzeigename unter Apps und Features, fuer die Deinstallation von EXE-Installern
  displayName: string | null;
  // true: Name aus AppsAndFeaturesEntries (exakt); false: Paketname aus dem Manifest (Namensteil)
  displayNameExact: boolean;
  fileName: string;
  resolvedAt: string;
}
export type PackageArchitecture = 'x64' | 'x86' | 'arm64' | 'neutral';
export type DetectionOperator = 'equal' | 'notEqual' | 'greaterThan' | 'greaterThanOrEqual' | 'lessThan' | 'lessThanOrEqual';

export type AppDetectionRule =
  | { type: 'registry'; keyPath: string; valueName: string | null; detectionType: 'exists' | 'string' | 'version' | 'integer'; operator: DetectionOperator | null; value: string | null; check32BitOn64System: boolean }
  | { type: 'msi'; productCode: string; productVersion: string | null; operator: DetectionOperator | null }
  | { type: 'file'; path: string; fileOrFolderName: string; detectionType: 'exists' | 'version' | 'sizeInMB' | 'modifiedDate' | 'createdDate'; operator: DetectionOperator | null; value: string | null; check32BitOn64System: boolean }
  | { type: 'script'; script: string; enforceSignatureCheck: boolean; runAs32Bit: boolean };

export type ReturnCodeType = 'success' | 'softReboot' | 'hardReboot' | 'retry' | 'failed';

export interface AppManifest {
  schemaVersion: 1;
  vendor: string;
  name: string;
  version: string;
  architecture: PackageArchitecture;
  language: string;
  revision: string;
  installerType: PackageInstallerType;
  // Dateiname des Installers im Paket (msi/exe/psadt), null bei winget
  installerFileName: string | null;
  // msi/exe/intunewin: vollstaendige Intune-Kommandozeilen.
  // psadt: installCommand = stille Parameter des Installers, die der Wrapper
  // anhaengt; uninstallCommand = optionale Deinstallationszeile, die der
  // Wrapper ausfuehrt. Die Intune-Kommandozeile ist bei psadt immer der Wrapper.
  installCommand: string | null;
  uninstallCommand: string | null;
  msiProductCode: string | null;
  processesToClose: string[];
  detection: AppDetectionRule[];
  requirements: {
    minimumWindowsRelease: string | null;
    architecture: 'x64' | 'x86' | 'both';
    minDiskMb: number | null;
    minRamMb: number | null;
  };
  returnCodes: { code: number; type: ReturnCodeType }[];
  restartBehavior: 'basedOnReturnCode' | 'allow' | 'suppress' | 'force';
  installContext: 'system' | 'user';
  description: string;
  publisher: string;
  informationUrl: string | null;
  privacyUrl: string | null;
  owner: string | null;
  notes: string | null;
  // winget: Community-Id (z. B. 7zip.7zip); store: Store-Produkt-Id (z. B. 9NBLGGH4NNS1)
  wingetPackageIdentifier: string | null;
  // winget: gewuenschte Version ('latest' oder fest), version traegt die aufgeloeste
  wingetVersion: string | null;
  // winget: aufgeloester Installer aus dem Katalog
  sourceInstaller: SourceInstaller | null;
}

export type PackageStatus = 'draft' | 'installer-uploaded' | 'queued' | 'building' | 'ready' | 'failed';

export interface StoredFile {
  fileName: string;
  sha256: string;
  sizeBytes: number;
  storageKey: string;
  uploadedAt: string;
}

export interface AppPackage {
  id: string;
  manifest: AppManifest;
  status: PackageStatus;
  // Fertiges .intunewin, fuer winget nicht noetig
  artifact: StoredFile | null;
  // Roh-Installer fuer den Build-Worker
  installer: StoredFile | null;
  buildLog: string | null;
  buildError: string | null;
  // Erkennungsschluessel, den der Worker in das Paket schreibt (psadt, winget)
  detectionKeyPath: string | null;
  // winget: zuletzt im Katalog gesehene Version und Zeitpunkt der Pruefung
  latestVersion: string | null;
  latestCheckedAt: string | null;
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
  deployments: AppDeployment[];
}

export type DeploymentStatus = 'pending' | 'publishing' | 'published' | 'failed' | 'superseded';

export interface AppDeployment {
  id: string;
  packageId: string;
  tenantId: TenantId;
  tenantDisplayName: string;
  intuneAppId: string | null;
  contentVersion: string | null;
  status: DeploymentStatus;
  error: string | null;
  jobId: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

export type BuildStatus = 'queued' | 'claimed' | 'building' | 'succeeded' | 'failed';

export interface BuildJob {
  id: string;
  packageId: string;
  status: BuildStatus;
  workerId: string | null;
  claimedAt: string | null;
  finishedAt: string | null;
  log: string | null;
  error: string | null;
  createdAt: string;
}

/**
 * Bauplan, den der Windows-Worker beim Claim erhaelt. Alles, was der
 * Worker braucht, steht hier; er liest weder DB noch Manifest-Rohdaten.
 */
export interface BuildPlan {
  buildId: string;
  packageId: string;
  packageIdentifier: string;
  displayName: string;
  manifest: AppManifest;
  installer: Pick<StoredFile, 'fileName' | 'sha256' | 'sizeBytes'>;
  // psadt: Wrapper erzeugen; plain: Installer unveraendert verpacken
  wrapper: 'psadt' | 'plain';
  // Datei, die IntuneWinAppUtil als Setup-Datei bekommt
  setupFile: string;
  // Registry-Marker in PowerShell-Schreibweise (HKLM:\...), null ohne Wrapper
  markerKeyPath: string | null;
  installerArguments: string;
  uninstallCommand: string | null;
  // Deinstallation ohne Befehl: Produktcode oder Anzeigename unter Apps und Features
  uninstallProductCode: string | null;
  uninstallDisplayName: string | null;
  // Exact oder Contains fuer Uninstall-ADTApplication -NameMatch
  uninstallNameMatch: 'Exact' | 'Contains';
  uninstallArguments: string | null;
  // winget: der Worker laedt den Installer von hier statt von der API
  downloadUrl: string | null;
  processesToClose: string[];
  artifactFileName: string;
}

/** Eintrag des mitgelieferten Basis-Sets gaengiger winget-Pakete. */
export interface WingetCatalogEntry {
  id: string;
  name: string;
  publisher: string;
  category: string;
  note: string | null;
  // Weitere Anzeigenamen, unter denen Intune oder Defender das Programm melden
  aliases?: string[];
  // runtime: Laufzeitkomponente, die andere Programme brauchen; nicht zum Deinstallieren anbieten
  kind?: 'app' | 'runtime';
}

/** Ergebnis der Katalogaufloesung fuer das Formular. */
export interface WingetResolution {
  packageIdentifier: string;
  version: string;
  availableVersions: string[];
  publisher: string;
  name: string;
  description: string | null;
  homepage: string | null;
  license: string | null;
  installer: SourceInstaller;
  // Installer, die nicht in Frage kamen (Typ, Architektur), zur Erklaerung
  skipped: string[];
}

// ============================================
// Remotehilfe (TeamViewer)
// ============================================

export interface RemoteSupportMatch {
  provider: 'teamviewer';
  found: boolean;
  deviceId: string | null;
  alias: string | null;
  online: boolean | null;
  // URI fuer den Client auf dem Technikerrechner
  uri: string | null;
  // Diagnose: wie viele Geraete die Liste hat bzw. wie viele auf den Namen passen
  candidates: number;
}

// ============================================
// Alerts: Auffaelligkeiten bei Anmeldungen (Regelwerk, kein ML)
// ============================================

export type AlertSeverity_ = 'high' | 'medium' | 'low';
export type AlertStatus = 'open' | 'acknowledged' | 'resolved';

export type AnomalyRuleId =
  | 'failed-burst'
  | 'password-spray'
  | 'success-after-failures'
  | 'country-hop'
  | 'legacy-auth-success'
  | 'risky-success'
  | 'blocked-software'
  | 'outdated-software'
  | 'mailbox-quota'
  | 'vm-outside-hours'
  | 'device-heartbeat'
  | 'disk-space'
  | 'service-stopped'
  | 'system-events'
  | 'certificate-expiry'
  | 'restart-due'
  | 'defender-stale';

export interface AnomalyFinding {
  ruleId: AnomalyRuleId;
  severity: AlertSeverity_;
  // Stabil je Regel, Benutzer und Tag, damit derselbe Vorfall nicht mehrfach alarmiert
  fingerprint: string;
  title: string;
  summary: string;
  userId: string | null;
  userPrincipalName: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  occurrences: number;
  evidence: Record<string, string | number | string[] | null>;
}

export interface Alert {
  id: string;
  tenantId: TenantId;
  ruleId: AnomalyRuleId;
  severity: AlertSeverity_;
  status: AlertStatus;
  title: string;
  summary: string;
  userId: string | null;
  userPrincipalName: string | null;
  evidence: Record<string, unknown>;
  firstSeenAt: string;
  lastSeenAt: string;
  occurrences: number;
  notifiedAt: string | null;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
}

// ============================================
// Best-Practice-Checks je Tenant (eigener Katalog aus Microsoft-Doku)
// ============================================

export type SecurityCheckStatus = 'pass' | 'warn' | 'fail' | 'unknown' | 'not-applicable';
export type SecurityCheckCategory = 'identity' | 'access' | 'governance' | 'devices' | 'mail';

// ============================================
// Intune-Sicherheitsbaselines und Compliance-Richtlinien (nur lesend)
// ============================================

export type BaselineKind = 'windows' | 'defender' | 'edge' | 'm365-apps' | 'windows365' | 'other';

// Geraetestatus einer Richtlinie; null-Werte heissen "nicht gemeldet"
export interface PolicyDeviceStatus {
  success: number;
  failed: number;
  error: number;
  conflict: number;
  notApplicable: number;
  pending: number;
}

export interface SecurityBaselineInfo {
  id: string;
  name: string;
  kind: BaselineKind;
  // settings-catalog: neues Format (configurationPolicies), template: aeltere Baseline (intents)
  source: 'settings-catalog' | 'template';
  templateName: string | null;
  templateVersion: string | null;
  assigned: boolean;
  lastModified: string | null;
  status: PolicyDeviceStatus | null;
}

export type CompliancePlatform = 'windows' | 'macos' | 'ios' | 'android' | 'other';

export interface CompliancePolicyInfo {
  id: string;
  name: string;
  platform: CompliancePlatform;
  assigned: boolean;
  lastModified: string | null;
  status: PolicyDeviceStatus | null;
}

export interface BaselineOverviewSet {
  baselines: SecurityBaselineInfo[];
  compliance: CompliancePolicyInfo[];
  collectedAt: string;
}

export type BaselineOverview = CapabilityResult<BaselineOverviewSet>;

// ============================================
// Geraete-Haertung (Skript ZSC-hardening, taeglich per Intune-Zuweisung)
// ============================================

export type HardeningArea = 'network' | 'credentials' | 'system' | 'logging' | 'encryption' | 'defender' | 'accounts';

export interface HardeningControl {
  id: string;
  area: HardeningArea;
  title: string;
  recommendation: string;
  // 3 = wesentlich, 1 = Zusatz
  weight: 1 | 2 | 3;
}

export interface HardeningControlResult extends HardeningControl {
  failing: number;
  passing: number;
  notApplicable: number;
  unreadable: number;
}

export interface HardeningDeviceResult {
  managedDeviceId: string;
  deviceName: string;
  reportedAt: string | null;
  failedIds: string[];
  // Gewichteter Erfuellungsgrad dieses Geraets in Prozent
  scorePercent: number;
}

export interface HardeningSummary {
  devicesReporting: number;
  // Geraete mit Meldung aelter als 3 Tage
  staleDevices: number;
  scorePercent: number | null;
  controls: HardeningControlResult[];
  devices: HardeningDeviceResult[];
}

export interface HardeningStatus {
  enabled: boolean;
  tenantScriptId: string | null;
  summary: HardeningSummary | null;
  catalog: HardeningControl[];
}

export interface SecurityCheck {
  id: string;
  category: SecurityCheckCategory;
  title: string;
  status: SecurityCheckStatus;
  // Ein Satz zum Befund
  summary: string;
  // Was zu tun ist
  recommendation: string;
  // Belege, die der Admin nachvollziehen kann (Zahlen, Namen von Richtlinien)
  evidence: Record<string, string | number | boolean | null>;
  docsUrl: string | null;
  // 1 = Hinweis, 3 = wesentlich
  weight: 1 | 2 | 3;
}

export interface SecurityCheckReport {
  checks: SecurityCheck[];
  counts: Record<SecurityCheckStatus, number>;
  // Punkte der bestandenen Checks relativ zu allen bewertbaren
  scorePercent: number | null;
  // Quellen, die nicht lesbar waren, mit Grund
  unavailableSources: { source: string; reason: CapabilityUnavailableReason; missingPermission: string | null; detail: string | null }[];
  generatedAt: string;
}

// ============================================
// Gruppen (Teams, Microsoft 365, Sicherheit, Verteiler)
// ============================================

export type GroupKind = 'team' | 'microsoft365' | 'security' | 'distribution' | 'mail-enabled-security';
export type GroupVisibility = 'Public' | 'Private' | 'HiddenMembership' | 'unknown';

// Auffaelligkeiten, die ein Admin sehen will
export type GroupFlag = 'ownerless' | 'single-owner' | 'public-team' | 'has-guests' | 'dynamic' | 'empty';

export interface GroupSummary {
  id: string;
  displayName: string;
  description: string | null;
  kind: GroupKind;
  visibility: GroupVisibility;
  mail: string | null;
  createdAt: string | null;
  renewedAt: string | null;
  isDynamic: boolean;
  onPremisesSynced: boolean;
  ownerCount: number;
  // null: Zaehlung nicht moeglich (Throttling, Berechtigung)
  memberCount: number | null;
  guestCount: number | null;
  flags: GroupFlag[];
}

export interface GroupStats {
  total: number;
  teams: number;
  microsoft365: number;
  security: number;
  distribution: number;
  ownerless: number;
  withGuests: number;
  publicTeams: number;
  dynamic: number;
}

export interface GroupInventorySet {
  items: GroupSummary[];
  stats: GroupStats;
  // Zaehlungen fehlen bei sehr grossen Tenants ab einer Obergrenze
  countsTruncated: boolean;
}

export type GroupInventory = CapabilityResult<GroupInventorySet> & { snapshot?: SnapshotMeta };

export type GroupMemberType = 'user' | 'guest' | 'group' | 'servicePrincipal' | 'device' | 'other';

export interface GroupMember {
  id: string;
  displayName: string;
  userPrincipalName: string | null;
  type: GroupMemberType;
  accountEnabled: boolean | null;
}

export interface GroupDetail {
  group: GroupSummary;
  owners: GroupMember[];
  members: GroupMember[];
  membersTruncated: boolean;
}

// missing: noch nie geladen; running: Sync laeuft; ready: Stand vorhanden;
// error: letzter Sync fehlgeschlagen (ein aelterer Stand kann trotzdem vorliegen)
export type SnapshotStatus = 'missing' | 'running' | 'ready' | 'error';

export interface SnapshotMeta {
  kind: InventoryKind;
  status: SnapshotStatus;
  // Zeitpunkt des letzten erfolgreichen Stands
  syncedAt: string | null;
  startedAt: string | null;
  durationMs: number | null;
  itemCount: number;
  error: string | null;
  // Aelter als das Zielintervall dieser Bestandsart
  stale: boolean;
  // Gerade aus Microsoft geladen statt aus dem Snapshot
  live: boolean;
}

export interface TenantInventoryStatus {
  tenantId: TenantId;
  snapshots: SnapshotMeta[];
  generatedAt: string;
}

export interface TenantVulnerabilitySet {
  items: TenantVulnerability[];
  truncated: boolean;
}

export type TenantVulnerabilityList = CapabilityResult<TenantVulnerabilitySet> & { snapshot?: SnapshotMeta };

// ============================================
// Skriptbibliothek (Intune Remediations auf Abruf)
// ============================================

export type LibraryScriptId = 'update-status' | 'update-scan' | 'system-info' | 'winget-updates' | 'winget-inventory' | 'network-info' | 'storage-info' | 'local-admins' | 'battery-info' | 'monitor' | 'hardening';

// Vom Intune-Client erkannte Software (Inventar, wird woechentlich gemeldet)
export interface DetectedApp {
  id: string;
  displayName: string;
  version: string | null;
  publisher: string | null;
  platform: string | null;
  sizeBytes: number | null;
  source: 'intune' | 'defender';
}

// Tenantweites Softwareinventar (Intune detectedApps mit Geraetezahl)

export interface SoftwareInventoryItem {
  id: string;
  displayName: string;
  version: string | null;
  publisher: string | null;
  platform: string | null;
  sizeBytes: number | null;
  deviceCount: number;
}

export interface SoftwareInventorySet {
  items: SoftwareInventoryItem[];
}

export type SoftwareCatalogStatus = 'current' | 'outdated' | 'unknown';

/** Eine Software ueber alle Versionen hinweg, mit Katalogstand und Sperre. */
export interface SoftwareOverviewRow {
  key: string;
  displayName: string;
  publisher: string | null;
  platform: string | null;
  versions: Array<{ id: string; version: string | null; deviceCount: number }>;
  deviceCount: number;
  wingetId: string | null;
  // Paket im eigenen Katalog, falls vorhanden
  packageId: string | null;
  latestVersion: string | null;
  status: SoftwareCatalogStatus;
  outdatedDevices: number;
  blockedBy: string | null;
}

export interface SoftwareOverviewSet {
  rows: SoftwareOverviewRow[];
  totals: { software: number; matched: number; outdated: number; blocked: number };
}

export type SoftwareOverview = CapabilityResult<SoftwareOverviewSet> & { snapshot?: SnapshotMeta };

export interface SoftwareBlockRule {
  id: string;
  // name: Anzeigename enthaelt (ohne Gross/Klein); winget-id: exakte winget-Id
  kind: 'name' | 'winget-id';
  pattern: string;
  note: string | null;
  createdByEmail: string;
  createdAt: string;
}

export interface BulkWingetDevice {
  managedDeviceId: string;
  deviceName: string;
}

export interface BulkWingetOutcome {
  managedDeviceId: string;
  deviceName: string;
  success: boolean;
  message: string | null;
  installedVersion: string | null;
}

export interface DeviceWingetUpdate {
  name: string;
  id: string;
  installed: string;
  available: string;
}

// Zuordnung einer installierten Software zu winget und Katalog (vom Backend berechnet)
export interface DeviceSoftwareMatch {
  update: DeviceWingetUpdate | null;
  catalog: { id: string; name: string; packageId: string | null; packageVersion: string | null } | null;
  wingetId: string | null;
  wingetState: 'update' | 'catalog' | 'none';
  blockedBy: string | null;
}

export interface DeviceSoftwareSet {
  items: DetectedApp[];
  intune: CapabilityResult<{ count: number }>;
  defender: CapabilityResult<{ count: number }>;
  // Zuordnung je items[].id; leer, wenn die API sie nicht berechnen konnte
  matches?: Record<string, DeviceSoftwareMatch>;
  // Zeitpunkte der letzten winget-Pruefung und -Inventarisierung auf dem Geraet
  wingetCheckedAt?: string | null;
  wingetInventoryAt?: string | null;
  wingetInventoryTruncated?: boolean;
}

export type DeviceSoftwareInventory = CapabilityResult<DeviceSoftwareSet>;

// ============================================
// Sicherheitsstandard (Katalog SEC-BASELINE-KMU)
// ============================================

export type StandardArea = 'identitaet' | 'geraete' | 'mail' | 'daten' | 'web' | 'organisation' | 'verhalten' | 'notfall' | 'kunden';
export type StandardLevel = 'basis' | 'erweitert';
// massnahme = technisch/organisatorisch umzusetzen, regel = Verhaltensregel, dokument = gepflegte Liste
export type StandardMeasureKind = 'massnahme' | 'regel' | 'dokument';
export type StandardEvidenceKind = 'beleg' | 'bestaetigung' | 'register' | 'keiner';

export interface StandardMeasure {
  id: string;
  area: StandardArea;
  level: StandardLevel;
  kind: StandardMeasureKind;
  title: string;
  description: string;
  evidence: StandardEvidenceKind;
  // Best-Practice-Checks, die diese Massnahme automatisch belegen (leer = nur Bestaetigung)
  checkIds: string[];
  // Hinweis fuer die manuelle Pruefung
  hint: string | null;
}

export interface StandardCatalog {
  id: string;
  title: string;
  version: string;
  measures: StandardMeasure[];
}

// confirmed = erfuellt bestaetigt; not-applicable = trifft fuer diesen Kunden nicht zu (mit Begruendung)
export type StandardAttestationStatus = 'confirmed' | 'not-applicable';

export interface StandardAttestation {
  measureId: string;
  status: StandardAttestationStatus;
  comment: string;
  // Ablageort des Nachweises (z. B. Pfad im Kundenordner), kein Upload
  evidenceRef: string | null;
  validUntil: string | null;
  attestedByEmail: string;
  attestedAt: string;
  catalogVersion: string;
}

// fulfilled = erfuellt; partial = teilweise (Check mit Warnung); open = offen; expired = Bestaetigung abgelaufen;
// unknown = automatisch nicht pruefbar; not-applicable = trifft nicht zu
export type StandardMeasureStatus = 'fulfilled' | 'partial' | 'open' | 'expired' | 'unknown' | 'not-applicable';

export interface StandardMeasureResult {
  measure: StandardMeasure;
  status: StandardMeasureStatus;
  // automatic = aus Checks; attestation = aus Bestaetigung; none = noch nichts
  source: 'automatic' | 'attestation' | 'none';
  checks: Array<{ id: string; title: string; status: SecurityCheckStatus; summary: string }>;
  attestation: StandardAttestation | null;
  // Bestaetigung laeuft innerhalb von 30 Tagen ab
  expiresSoon: boolean;
}

export interface StandardLevelScore {
  total: number;
  fulfilled: number;
  partial: number;
  open: number;
  notApplicable: number;
  // erfuellt / (gesamt - nicht zutreffend); teilweise zaehlt halb
  percent: number | null;
}

export interface StandardEvaluation {
  catalog: { id: string; title: string; version: string };
  generatedAt: string;
  checksGeneratedAt: string | null;
  results: StandardMeasureResult[];
  score: Record<StandardLevel, StandardLevelScore>;
}

export interface StandardTenantRow {
  tenantId: string;
  tenantName: string;
  basisPercent: number | null;
  erweitertPercent: number | null;
  openBasis: number;
  expiringSoon: number;
  expired: number;
  error: string | null;
}

// Register fuer Nachweise (ORG-01 Administratoren, ORG-02 Anwendungen)
export interface EnterpriseAppFact {
  id: string;
  displayName: string;
  publisher: string | null;
  // Microsoft-eigene App (nicht vom Kunden hinzugefuegt)
  microsoftFirstParty: boolean;
  // Delegierte Berechtigungen aus erteilten Consents
  delegatedScopes: string[];
  consentForAllUsers: boolean;
  enabled: boolean;
}

// ============================================
// Fakten fuer Basisanforderungen (z. B. SEC-BASELINE-KMU)
// ============================================

// Konto mit aktiver Verzeichnisrolle (ohne PIM-berechtigte, nicht aktivierte Rollen)
export interface AdminAccountFact {
  id: string;
  displayName: string;
  userPrincipalName: string;
  roles: string[];
  accountEnabled: boolean;
  // Lizenz mit Exchange-Postfach: Hinweis auf ein Alltagskonto mit Adminrechten
  hasMailboxLicense: boolean;
}

// Schutzstatus von Microsoft Defender je Windows-Geraet laut Intune
export interface DeviceProtectionFact {
  managedDeviceId: string;
  malwareProtectionEnabled: boolean | null;
  realTimeProtectionEnabled: boolean | null;
  signatureUpdateOverdue: boolean | null;
}

export interface AppProtectionPolicyFact {
  id: string;
  displayName: string;
  platform: 'ios' | 'android' | 'windows' | 'other';
  assigned: boolean;
}

// Gruppierung der Bibliothek in der Oberflaeche
export type ScriptCategory = 'updates' | 'software' | 'system' | 'security' | 'hardware';

export interface ScriptLibraryEntry {
  id: LibraryScriptId;
  displayName: string;
  category: ScriptCategory;
  description: string;
  version: string;
  // SHA-256 ueber Version, Erkennungs- und Behebungsskript
  hash: string;
  runAsAccount: 'system';
  // true: das Skript veraendert etwas auf dem Geraet (Behebungsteil vorhanden)
  hasRemediation: boolean;
  // Was die Behebung tut, fuer die Preview
  remediationSummary: string | null;
  expectedDurationSeconds: number;
  // true: Ausgabe enthaelt personenbezogene Daten; Ergebnis wird verschluesselt gespeichert
  containsPersonalData: boolean;
}

// in-sync: Tenant hat genau diese Version; outdated: aeltere Version im Tenant;
// missing: wird beim ersten Lauf angelegt
export type TenantScriptState = 'in-sync' | 'outdated' | 'missing';

export interface TenantScriptStatus extends ScriptLibraryEntry {
  tenantState: TenantScriptState;
  tenantScriptId: string | null;
  tenantHash: string | null;
  tenantModifiedAt: string | null;
}

export type ScriptLibraryStatus = CapabilityResult<TenantScriptStatus[]>;

export type RemediationRunState =
  | 'unknown'
  | 'success'
  | 'fail'
  | 'scriptError'
  | 'pending'
  | 'notApplicable'
  | 'skipped'
  | 'remediationFailed';

export interface ScriptRunResult {
  scriptId: LibraryScriptId;
  version: string;
  hash: string;
  tenantScriptId: string;
  managedDeviceId: string;
  requestedAt: string;
  completedAt: string;
  detectionState: RemediationRunState;
  remediationState: RemediationRunState;
  // Ausgabe der Erkennung nach der Behebung, sonst davor
  output: string | null;
  // Ausgabe, wenn sie gueltiges JSON ist
  outputJson: Record<string, unknown> | null;
  detectionError: string | null;
  remediationError: string | null;
  deviceReportedAt: string | null;
  // Zeitpunkt, zu dem die Konsole das Ergebnis in Graph gesehen hat (Verzug der Intune-Berichte)
  observedAt?: string;
  // true: Wartezeit abgelaufen, gezeigt wird der letzte bekannte Zustand
  possiblyStale: boolean;
  stateSource: 'device' | 'script' | 'run-command';
  // true: output, outputJson und Fehlertexte liegen verschluesselt in cipher
  sealed?: boolean;
  cipher?: SealedCipher | null;
  // true: Klartext nach Aufbewahrungsfrist geloescht
  purged?: boolean;
}

export interface SealedCipher {
  alg: 'aes-256-gcm';
  keyId: string;
  iv: string;
  tag: string;
  data: string;
}

// Entschluesselter Teil eines versiegelten Ergebnisses
export interface RevealedScriptResult {
  output: string | null;
  outputJson: Record<string, unknown> | null;
  detectionError: string | null;
  remediationError: string | null;
}

export type VulnerabilitySeverity = 'Critical' | 'High' | 'Medium' | 'Low' | 'Unknown';

export interface DeviceVulnerability {
  cveId: string;
  name: string;
  severity: VulnerabilitySeverity;
  cvssScore: number | null;
  publishedAt: string | null;
  updatedAt: string | null;
  publicExploit: boolean;
  exploitVerified: boolean;
  description: string | null;
}

export interface MissingKb {
  id: string;
  name: string;
  osBuild: string | null;
  products: string[];
  url: string | null;
  cveAddressed: number;
  missingSince: string | null;
}

// Verwundbare Software auf einem Geraet, aus den Schwachstellenzeilen abgeleitet
export interface VulnerableSoftware {
  vendor: string | null;
  name: string;
  version: string | null;
  cveCount: number;
  highestSeverity: VulnerabilitySeverity;
  fixingKbIds: string[];
}

export interface DeviceSecurityPosture {
  vulnerabilities: CapabilityResult<DeviceVulnerability[]>;
  missingKbs: CapabilityResult<MissingKb[]>;
  // 'derived': aus den Schwachstellen des Geraets abgeleitet, weil der KB-Endpunkt nicht verfuegbar war
  missingKbsSource: 'defender' | 'derived' | null;
  software: CapabilityResult<VulnerableSoftware[]>;
}

// Schwachstelle aus Sicht des Tenants (Defender)
export interface VulnerabilityDetail {
  cveId: string;
  name: string;
  description: string | null;
  severity: VulnerabilitySeverity;
  cvssScore: number | null;
  cvssVector: string | null;
  exposedMachines: number;
  publishedAt: string | null;
  updatedAt: string | null;
  firstDetectedAt: string | null;
  publicExploit: boolean;
  exploitVerified: boolean;
  exploitInKit: boolean;
  exploitTypes: string[];
  exploitUrls: string[];
  epssFromDefender: number | null;
}

export interface VulnerabilityMachineRef {
  machineId: string;
  name: string;
  osPlatform: string | null;
  rbacGroupName: string | null;
  detectedAt: string | null;
  // Betroffene Software auf diesem Geraet (aus den Schwachstellenzeilen)
  products: { name: string; version: string | null; fixingKbId: string | null }[];
}

export interface TenantVulnerability {
  cveId: string;
  severity: VulnerabilitySeverity;
  deviceCount: number;
  products: string[];
  fixingKbIds: string[];
}

export interface KevEntry {
  dateAdded: string;
  dueDate: string | null;
  requiredAction: string | null;
  knownRansomwareUse: boolean;
  vendorProject: string | null;
  product: string | null;
}

export interface EpssScore {
  probability: number;
  percentile: number;
  date: string;
}

export interface NvdSummary {
  description: string | null;
  cvssScore: number | null;
  cvssSeverity: string | null;
  cvssVector: string | null;
  cweIds: string[];
  publishedAt: string | null;
  lastModifiedAt: string | null;
  references: { url: string; source: string | null; tags: string[] }[];
}

export interface EnrichmentSource<T> {
  status: 'ok' | 'not-listed' | 'error';
  data: T | null;
  reason: string | null;
  fetchedAt: string;
}

export interface CveEnrichment {
  kev: EnrichmentSource<KevEntry>;
  epss: EnrichmentSource<EpssScore>;
  nvd: EnrichmentSource<NvdSummary>;
  msrcUrl: string;
  nvdUrl: string;
}

export interface CveExplanation {
  cveId: string;
  language: string;
  model: string;
  summary: string;
  attackPath: string;
  remediation: string[];
  urgency: 'sofort' | 'diese-woche' | 'naechster-patchzyklus' | 'informativ';
  urgencyReason: string;
  customerNote: string;
  sources: string[];
  generatedAt: string;
}

export interface CveDetail {
  cveId: string;
  defender: CapabilityResult<VulnerabilityDetail>;
  machines: CapabilityResult<VulnerabilityMachineRef[]>;
  enrichment: CveEnrichment;
  explanation: CveExplanation | null;
  explanationAvailable: boolean;
}

// ============================================
// Wiederherstellung: BitLocker- und LAPS-Schluessel
// Metadaten und Geheimnisse sind getrennte Typen; Geheimnisse werden nie
// gelistet, exportiert oder protokolliert.
// ============================================

export interface BitLockerKeyMetadata {
  id: string;
  createdAt: string;
  volumeType: 'operatingSystemVolume' | 'fixedDataVolume' | 'removableDataVolume' | 'unknown';
}

export interface LapsMetadata {
  deviceName: string | null;
  lastBackupAt: string | null;
  refreshAt: string | null;
}

export interface DeviceRecoveryMetadata {
  azureAdDeviceId: string | null;
  bitlocker: CapabilityResult<BitLockerKeyMetadata[]>;
  laps: CapabilityResult<LapsMetadata>;
}

export interface RevealedBitLockerKey {
  id: string;
  key: string;
  volumeType: BitLockerKeyMetadata['volumeType'];
  revealedAt: string;
}

export interface RevealedLocalCredential {
  accountName: string;
  password: string;
  backupAt: string | null;
}

export interface RevealedLaps {
  deviceName: string | null;
  credentials: RevealedLocalCredential[];
  revealedAt: string;
}

// ============================================
// Sicherheitslage (Security Posture)
// ============================================

export interface SecureScoreSummary {
  currentScore: number;
  maxScore: number;
  percent: number;
  createdAt: string;
  // Vergleichswerte von Microsoft (alle Tenants, gleiche Groesse, Branche)
  comparisons: { basis: string; averagePercent: number }[];
  // Verbesserungsmassnahmen mit dem groessten Punktgewinn (aus den Control-Profilen)
  topImprovements: SecureScoreImprovement[];
}

export interface SecureScoreImprovement {
  control: string;
  title: string;
  category: string;
  currentScore: number;
  maxScore: number;
  scoreGain: number;
  implementationStatus: string | null;
  userImpact: string | null;
  implementationCost: string | null;
  actionUrl: string | null;
  remediation: string | null;
}

export interface ExposureScoreSummary {
  score: number;
  measuredAt: string | null;
}

// Konto aus dem Registrierungsbericht (nur fuer Anzeige und Prueflisten, nie in Logs)
export interface AccountRef {
  userPrincipalName: string;
  displayName: string;
}

export interface MfaRegistrationSummary {
  // Mitglieder ohne registrierte MFA-Methode (hoechstens 200 aufgelistet)
  usersWithoutMfa?: AccountRef[];
  // Administratoren ohne phishing-resistente Methode (Passkey, FIDO2, Windows Hello for Business)
  adminsWithoutPhishingResistant?: AccountRef[];
  totalUsers: number;
  mfaRegistered: number;
  mfaCapable: number;
  passwordlessCapable: number;
  ssprRegistered: number;
  admins: number;
  adminsWithoutMfa: number;
}

export type AlertSeverity = 'high' | 'medium' | 'low' | 'informational' | 'unknown';

export interface OpenAlertsSummary {
  total: number;
  bySeverity: Record<AlertSeverity, number>;
  newest: { id: string; title: string; severity: AlertSeverity; createdAt: string; source: string | null }[];
}

export interface DistributionBucket {
  key: string;
  label: string;
  count: number;
}

export interface SignInsByDay {
  day: string;
  success: number;
  failure: number;
  interrupted: number;
}

export interface SecurityPosture {
  secureScore: CapabilityResult<SecureScoreSummary>;
  exposureScore: CapabilityResult<ExposureScoreSummary>;
  mfa: CapabilityResult<MfaRegistrationSummary>;
  alerts: CapabilityResult<OpenAlertsSummary>;
  devices: CapabilityResult<{
    total: number;
    compliance: DistributionBucket[];
    exposure: DistributionBucket[];
    osVersions: DistributionBucket[];
  }>;
  vulnerabilities: CapabilityResult<{ bySeverity: DistributionBucket[]; truncated: boolean }>;
  signIns: CapabilityResult<{ days: SignInsByDay[]; sampled: boolean }>;
  generatedAt: string;
}

// ============================================
// Dashboard
// ============================================

export type DashboardTileStatus = 'ok' | 'unavailable' | 'error';

export interface DashboardTile<T> {
  status: DashboardTileStatus;
  data: T | null;
  // Maschinenlesbarer Grund bei unavailable/error (z. B. premium-required, timeout)
  reason: string | null;
}

export interface AvdOverview {
  hostPools: number;
  totalHosts: number;
  availableHosts: number;
  unavailableHosts: number;
  shutdownHosts: number;
  drainingHosts: number;
  activeSessions: number;
  maxSessions: number;
  warnings: string[];
}

export interface UserStats {
  total: number;
  disabled: number;
  guests: number;
}

export interface SecurityOverview {
  windowHours: number;
  signIns: number;
  failures: number;
  usersWithFailures: number;
  legacyAuthSuccesses: number;
  riskySuccesses: number;
  // Mehr Anmeldungen im Fenster als gelesen (Obergrenze erreicht)
  truncated?: boolean;
}

export interface JobStats {
  pendingApproval: number;
  running: number;
  failedLast24h: number;
  completedLast24h: number;
}

export interface AlertStats {
  open: number;
  high: number;
  medium: number;
  low: number;
}

export interface TenantDashboard {
  tenant: ManagedTenant;
  avd: DashboardTile<AvdOverview>;
  users: DashboardTile<UserStats>;
  security: DashboardTile<SecurityOverview>;
  jobs: DashboardTile<JobStats>;
  alerts: DashboardTile<AlertStats>;
  // Anzahl der Punkte, die Aufmerksamkeit brauchen (Sortierschluessel)
  attention: number;
  generatedAt: string;
}

// ============================================
// AVD-Typen (Azure Virtual Desktop)
// ============================================

export type HostPoolId = Brand<string, 'HostPoolId'>;
export type SessionHostId = Brand<string, 'SessionHostId'>;
export type UserSessionId = Brand<string, 'UserSessionId'>;
export type AzureSubscriptionId = Brand<string, 'AzureSubscriptionId'>;
export type AzureResourceId = Brand<string, 'AzureResourceId'>;

// Host-Pool-Typ
export type HostPoolType = 'Personal' | 'Pooled';

// Load-Balancer-Typ fuer Pooled Host Pools
export type LoadBalancerType = 'BreadthFirst' | 'DepthFirst' | 'Persistent';

// Bevorzugter Application-Group-Typ
export type PreferredAppGroupType = 'Desktop' | 'RailApplications' | 'None';

// Session-Host-Status
export type SessionHostStatus =
  | 'Available'
  | 'Unavailable'
  | 'Shutdown'
  | 'Disconnected'
  | 'Upgrading'
  | 'UpgradeFailed'
  | 'NoHeartbeat'
  | 'NotJoinedToDomain'
  | 'DomainTrustRelationshipLost'
  | 'SxSStackListenerNotReady'
  | 'FSLogixNotHealthy'
  | 'NeedsAssistance';

// Session-Host-Health-Status
export type SessionHostHealthStatus =
  | 'Healthy'
  | 'Unhealthy'
  | 'NeedsAssistance'
  | 'SessionHostNotJoined';

// Benutzer-Session-Zustand
export type UserSessionState =
  | 'Active'
  | 'Disconnected'
  | 'Pending'
  | 'LogOff'
  | 'UserProfileDiskMounted';

// Host Pool (gespiegelt aus Azure)
export interface SyncedHostPool {
  // Kennzahlen aus den mitgeladenen Hosts (Liste); fehlt bei aelteren Aufrufern
  summary?: HostPoolSummary;
  id: HostPoolId;
  tenantId: TenantId;
  mspId: MspId;
  azureResourceId: AzureResourceId;
  azureSubscriptionId: AzureSubscriptionId;
  resourceGroupName: string;
  name: string;
  friendlyName: string | null;
  description: string | null;
  hostPoolType: HostPoolType;
  loadBalancerType: LoadBalancerType;
  maxSessionLimit: number;
  preferredAppGroupType: PreferredAppGroupType;
  validationEnvironment: boolean;
  startVMOnConnect: boolean;
  customRdpProperty: string | null;
  personalDesktopAssignmentType: 'Automatic' | 'Direct' | null;
  vmTemplate: string | null;
  sessionHostCount: number;
  activeSessionCount: number;
  syncedAt: Date;
}

// Session Host (gespiegelt aus Azure)
export interface SyncedSessionHost {
  id: SessionHostId;
  tenantId: TenantId;
  mspId: MspId;
  hostPoolId: HostPoolId;
  azureResourceId: AzureResourceId;
  vmResourceId: AzureResourceId | null;
  name: string;
  status: SessionHostStatus;
  healthStatus: SessionHostHealthStatus;
  allowNewSession: boolean;
  sessions: number;
  assignedUser: string | null;
  lastHeartbeat: Date | null;
  osVersion: string | null;
  sxSStackVersion: string | null;
  lastUpdateTime: Date | null;
  statusTimestamp: Date | null;
  vmId: string | null;
  resourceId: string;
  syncedAt: Date;
}

// Benutzer-Session
export interface UserSession {
  id: UserSessionId;
  sessionHostId: SessionHostId;
  hostPoolId: HostPoolId;
  userPrincipalName: string;
  activeDirectoryUserName: string | null;
  sessionState: UserSessionState;
  createTime: Date;
  applicationType: 'Desktop' | 'RemoteApp';
}

// Host-Pool-Zusammenfassung fuer Dashboard
export interface HostPoolSummary {
  id: HostPoolId;
  name: string;
  friendlyName: string | null;
  hostPoolType: HostPoolType;
  totalHosts: number;
  availableHosts: number;
  unavailableHosts: number;
  shutdownHosts: number;
  hostsInDrainMode: number;
  totalSessions: number;
  maxSessions: number;
  utilizationPercent: number;
}

// Session-Host-Aktion
export type SessionHostAction =
  | 'start'
  | 'stop'
  | 'restart'
  | 'enable-drain'
  | 'disable-drain';

// Job-Payloads fuer AVD-Aktionen
export interface StartSessionHostPayload {
  hostPoolId: string;
  hostPoolName: string;
  sessionHostId: string;
  sessionHostName: string;
  vmResourceId: string;
}

export interface StopSessionHostPayload {
  hostPoolId: string;
  hostPoolName: string;
  sessionHostId: string;
  sessionHostName: string;
  vmResourceId: string;
  force: boolean;
}

export interface SetDrainModePayload {
  hostPoolId: string;
  hostPoolName: string;
  sessionHostId: string;
  sessionHostName: string;
  allowNewSession: boolean;
}

export interface DisconnectSessionPayload {
  hostPoolId: string;
  hostPoolName: string;
  sessionHostId: string;
  sessionHostName: string;
  sessionId: string;
  userPrincipalName: string;
}

export interface LogoffSessionPayload {
  hostPoolId: string;
  hostPoolName: string;
  sessionHostId: string;
  sessionHostName: string;
  sessionId: string;
  userPrincipalName: string;
  force: boolean;
}

export interface SendMessagePayload {
  hostPoolId: string;
  hostPoolName: string;
  sessionHostId: string;
  sessionHostName: string;
  sessionId: string;
  userPrincipalName: string;
  messageTitle: string;
  messageBody: string;
}

// ============================================
// Windows-Updates: Patch-Stand, Richtlinien, Feature- und Treiberfreigabe
// ============================================

// Eine Build-Revision aus dem Windows-Update-Katalog (normalisiert)
export interface WindowsCatalogRevision {
  build: number;
  ubr: number;
  // z. B. "Windows 11", "24H2"
  product: string;
  version: string;
  releaseDate: string | null;
  classification: 'security' | 'nonSecurity' | 'unknown';
  cadence: 'monthly' | 'outOfBand' | 'unknown';
  catalogEntryId: string;
  catalogDisplayName: string;
}

export interface WindowsBuildRelease {
  build: number;
  product: string;
  version: string;
  latestUbr: number;
  latestReleaseDate: string | null;
  latestSecurityUbr: number | null;
  // Monatliche Revisionen, neueste zuerst
  monthlyUbrs: number[];
}

// preview: Build neuer als jedes Release im Katalog (Insider/Vorabversion), nicht bewertbar
export type WindowsPatchStatus = 'current' | 'behind-1' | 'behind-more' | 'unsupported' | 'preview' | 'unknown';

export interface WindowsDevicePatchState {
  managedDeviceId: string;
  deviceName: string;
  osVersion: string | null;
  build: number | null;
  releaseLabel: string | null;
  status: WindowsPatchStatus;
  behind: number | null;
  lastSyncAt: string | null;
}

export interface WindowsReleaseBucket {
  build: number | null;
  label: string;
  devices: number;
  current: number;
  // null: nicht beurteilbar (Katalog fehlt, Vorab-Build, Version unbekannt)
  supported: boolean | null;
}

/** Patch-Stand eines einzelnen Geraets fuer die Geraeteansicht. */
export interface WindowsDevicePatchInfo {
  catalogAvailable: boolean;
  // Berechtigung, die fuer den Katalog fehlt (sonst null)
  missingPermission: string | null;
  status: WindowsPatchStatus;
  behind: number | null;
  releaseLabel: string | null;
  // Neueste Revision des Releases laut Katalog, z. B. "26100.4652"
  latestBuild: string | null;
  latestReleaseDate: string | null;
}

/** Antwort von GET /tenants/:id/devices/:deviceId/patch */
export type DevicePatchResponse = { applicable: false } | ({ applicable: true } & WindowsDevicePatchInfo);

export interface WindowsUpdateSummary {
  generatedAt: string;
  // false: Katalog nicht lesbar (WindowsUpdates.Read.All fehlt); Status dann "unknown"
  catalogAvailable: boolean;
  devices: number;
  counts: Record<WindowsPatchStatus, number>;
  currentPercent: number | null;
  releases: WindowsReleaseBucket[];
  latest: Array<{ build: number; label: string; latestUbr: number; releaseDate: string | null }>;
  deviceStates: WindowsDevicePatchState[];
}

export type UpdateAssignmentTarget = { kind: 'group'; groupId: string; exclude: boolean } | { kind: 'allDevices' } | { kind: 'allUsers' } | { kind: 'other' };

export interface UpdateRingInfo {
  id: string;
  name: string;
  qualityDeferralDays: number | null;
  featureDeferralDays: number | null;
  qualityDeadlineDays: number | null;
  featureDeadlineDays: number | null;
  graceDays: number | null;
  qualityPaused: boolean;
  featurePaused: boolean;
  qualityPauseExpiry: string | null;
  featurePauseExpiry: string | null;
  allowWindows11Upgrade: boolean | null;
  driversExcluded: boolean | null;
  assignments: UpdateAssignmentTarget[];
  // Von der Konsole angelegt (Praefix ZSC-) und damit von ihr aenderbar
  managedByConsole: boolean;
}

export interface FeatureUpdateProfileInfo {
  id: string;
  name: string;
  featureUpdateVersion: string;
  rollout: { start: string | null; end: string | null; intervalDays: number | null } | null;
  endOfSupportDate: string | null;
  assignments: UpdateAssignmentTarget[];
  managedByConsole: boolean;
  // Autopatch legt eigene Richtlinien an; die Konsole schreibt dort nie
  managedByAutopatch: boolean;
}

export interface QualityUpdateProfileInfo {
  id: string;
  name: string;
  releaseDisplayName: string | null;
  assignments: UpdateAssignmentTarget[];
  managedByAutopatch: boolean;
}

export interface DriverUpdateProfileInfo {
  id: string;
  name: string;
  approvalType: 'manual' | 'automatic';
  deferralDays: number | null;
  newUpdates: number;
  deviceReporting: number;
  lastInventorySync: string | null;
  assignments: UpdateAssignmentTarget[];
  managedByConsole: boolean;
  managedByAutopatch: boolean;
}

export interface WindowsUpdatePolicies {
  rings: UpdateRingInfo[];
  featureProfiles: FeatureUpdateProfileInfo[];
  qualityProfiles: QualityUpdateProfileInfo[];
  driverProfiles: DriverUpdateProfileInfo[];
}

export interface FeatureUpdateVersionOption {
  // Exakter Wert fuer featureUpdateVersion (aus Intunes Katalog, nicht selbst gebildet)
  version: string;
  displayName: string;
  releaseDate: string | null;
  endOfSupportDate: string | null;
}

export type DriverApprovalStatus = 'needsReview' | 'approved' | 'declined' | 'suspended';

export interface DriverInventoryItem {
  id: string;
  name: string;
  version: string | null;
  manufacturer: string | null;
  driverClass: string | null;
  releaseDate: string | null;
  applicableDevices: number;
  approvalStatus: DriverApprovalStatus;
  category: 'recommended' | 'previouslyApproved' | 'other';
  deployDate: string | null;
}

export interface WindowsUpdateTenantView {
  summary: WindowsUpdateSummary;
  policies: CapabilityResult<WindowsUpdatePolicies>;
  featureVersions: CapabilityResult<FeatureUpdateVersionOption[]>;
  catalog: CapabilityResult<{ revisions: number }>;
}

// Treiber im Posteingang ueber alle Tenants (gleicher Treiber = Name, Version, Hersteller)
export interface DriverInboxEntry {
  key: string;
  name: string;
  version: string | null;
  manufacturer: string | null;
  driverClass: string | null;
  releaseDate: string | null;
  tenants: Array<{
    tenantId: string;
    tenantName: string;
    pilot: { profileId: string; driverId: string; status: DriverApprovalStatus; deployDate: string | null; devices: number } | null;
    broad: { profileId: string; driverId: string; status: DriverApprovalStatus; deployDate: string | null; devices: number } | null;
    // Im Pilot seit mindestens N Tagen freigegeben und breit noch offen
    readyForBroad: boolean;
  }>;
}

export interface WindowsUpdateTenantRow {
  tenantId: string;
  tenantName: string;
  devices: number;
  currentPercent: number | null;
  behindMore: number;
  unsupported: number;
  hasFeatureProfile: boolean;
  catalogAvailable: boolean;
  error: string | null;
}

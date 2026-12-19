/**
 * Gemeinsame Microsoft-Clients der API
 *
 * Provider und Jobs arbeiten durchgehend mit unserer TenantId. Entra
 * braucht als Authority aber die Microsoft-Tenant-ID; die Aufloesung
 * passiert ausschliesslich hier, damit keine Route sie vergessen kann.
 */

import { clientCredential } from './secrets.js';
import { eq } from 'drizzle-orm';
import {
  TokenProvider,
  GraphClient,
  ArmClient,
  IdentityProvider,
  AvdProvider,
  DeviceProvider,
  SecurityProvider,
  RemediationProvider,
  GroupProvider,
  MailProvider,
  MailboxProvider,
  HuntingProvider,
  VmProvider,
  PolicyProvider,
  BaselineProvider,
  AppProvider,
  TeamViewerProvider,
  SharePointProvider,
  DEFENDER_API_BASE_URL,
  DEFENDER_ORIGINS,
  WindowsUpdateProvider,
  BaselineFactsProvider,
  NotFoundError,
} from '@zerostress/core';
import { db, managedTenants } from '../db/index.js';

const microsoftTenantIds = new Map<string, string>();

export function rememberMicrosoftTenantId(tenantId: string, microsoftTenantId: string): void {
  microsoftTenantIds.set(tenantId, microsoftTenantId);
}

export async function resolveMicrosoftTenantId(tenantId: string): Promise<string> {
  const cached = microsoftTenantIds.get(tenantId);
  if (cached) {
    return cached;
  }

  const tenant = await db.query.managedTenants.findFirst({
    where: eq(managedTenants.id, tenantId),
    columns: { microsoftTenantId: true },
  });

  if (!tenant) {
    throw new NotFoundError('Tenant', tenantId);
  }

  microsoftTenantIds.set(tenantId, tenant.microsoftTenantId);
  return tenant.microsoftTenantId;
}

let tokenProvider: TokenProvider | null = null;

export function getTokenProvider(): TokenProvider {
  if (!tokenProvider) {
    const credential = clientCredential();
    tokenProvider = new TokenProvider({
      clientId: process.env.ENTRA_CLIENT_ID!,
      tenantId: process.env.ENTRA_TENANT_ID!,
      ...(credential.kind === 'certificate'
        ? { clientCertificate: { privateKeyPem: credential.certificate.privateKeyPem, thumbprintSha1: credential.certificate.thumbprintSha1, thumbprintSha256: credential.certificate.thumbprintSha256 } }
        : { clientSecret: credential.clientSecret }),
    });
  }
  return tokenProvider;
}

async function getAccessTokenForManagedTenant(tenantId: string, scopes: string[]): Promise<string> {
  const microsoftTenantId = await resolveMicrosoftTenantId(tenantId);
  return getTokenProvider().getAccessToken(microsoftTenantId, scopes);
}

let graphClient: GraphClient | null = null;
let defenderClient: GraphClient | null = null;
let armClient: ArmClient | null = null;
let identityProvider: IdentityProvider | null = null;
let avdProvider: AvdProvider | null = null;
let deviceProvider: DeviceProvider | null = null;

// Defender-for-Endpoint-API spricht dasselbe OData-Protokoll wie Graph;
// EU-Datenresidenz optional ueber DEFENDER_API_BASE_URL (api-eu.securitycenter.microsoft.com)
export function getDefenderClient(): GraphClient {
  if (!defenderClient) {
    defenderClient = new GraphClient({
      getAccessToken: getAccessTokenForManagedTenant,
      baseUrl: process.env.DEFENDER_API_BASE_URL ?? DEFENDER_API_BASE_URL,
      extraOrigins: DEFENDER_ORIGINS,
    });
  }
  return defenderClient;
}

export function getDeviceProvider(): DeviceProvider {
  if (!deviceProvider) {
    deviceProvider = new DeviceProvider(getGraphClient(), getDefenderClient());
  }
  return deviceProvider;
}

let remediationProvider: RemediationProvider | null = null;

export function getRemediationProvider(): RemediationProvider {
  if (!remediationProvider) {
    remediationProvider = new RemediationProvider(getGraphClient());
  }
  return remediationProvider;
}

let groupProvider: GroupProvider | null = null;

export function getGroupProvider(): GroupProvider {
  if (!groupProvider) {
    groupProvider = new GroupProvider(getGraphClient());
  }
  return groupProvider;
}

let mailProvider: MailProvider | null = null;

export function getMailProvider(): MailProvider {
  if (!mailProvider) {
    mailProvider = new MailProvider(getGraphClient());
  }
  return mailProvider;
}

let mailboxProvider: MailboxProvider | null = null;

export function getMailboxProvider(): MailboxProvider {
  if (!mailboxProvider) {
    mailboxProvider = new MailboxProvider(getGraphClient());
  }
  return mailboxProvider;
}

let huntingProvider: HuntingProvider | null = null;

export function getHuntingProvider(): HuntingProvider {
  if (!huntingProvider) {
    huntingProvider = new HuntingProvider(getDefenderClient());
  }
  return huntingProvider;
}

let vmProvider: VmProvider | null = null;

export function getVmProvider(): VmProvider {
  if (!vmProvider) {
    vmProvider = new VmProvider(getArmClient());
  }
  return vmProvider;
}

let windowsUpdateProvider: WindowsUpdateProvider | null = null;

export function getWindowsUpdateProvider(): WindowsUpdateProvider {
  if (!windowsUpdateProvider) windowsUpdateProvider = new WindowsUpdateProvider(getGraphClient());
  return windowsUpdateProvider;
}

let baselineProvider: BaselineProvider | null = null;

export function getBaselineProvider(): BaselineProvider {
  if (!baselineProvider) baselineProvider = new BaselineProvider(getGraphClient());
  return baselineProvider;
}

let policyProvider: PolicyProvider | null = null;

let baselineFactsProvider: BaselineFactsProvider | null = null;

export function getBaselineFactsProvider(): BaselineFactsProvider {
  if (!baselineFactsProvider) baselineFactsProvider = new BaselineFactsProvider(getGraphClient());
  return baselineFactsProvider;
}

export function getPolicyProvider(): PolicyProvider {
  if (!policyProvider) {
    policyProvider = new PolicyProvider(getGraphClient());
  }
  return policyProvider;
}

let appProvider: AppProvider | null = null;

export function getAppProvider(): AppProvider {
  if (!appProvider) {
    appProvider = new AppProvider(getGraphClient());
  }
  return appProvider;
}

let teamViewerProvider: TeamViewerProvider | null = null;

// Token je MSP; heute aus der Umgebung, spaeter aus dem Key Vault
export function getTeamViewerProvider(): TeamViewerProvider {
  if (!teamViewerProvider) {
    teamViewerProvider = new TeamViewerProvider({ token: process.env.TEAMVIEWER_API_TOKEN || null });
  }
  return teamViewerProvider;
}

let sharePointProvider: SharePointProvider | null = null;

export function getSharePointProvider(): SharePointProvider {
  if (!sharePointProvider) {
    sharePointProvider = new SharePointProvider(getGraphClient());
  }
  return sharePointProvider;
}

let securityProvider: SecurityProvider | null = null;

export function getSecurityProvider(): SecurityProvider {
  if (!securityProvider) {
    securityProvider = new SecurityProvider(getGraphClient());
  }
  return securityProvider;
}

export function getGraphClient(): GraphClient {
  if (!graphClient) {
    graphClient = new GraphClient({ getAccessToken: getAccessTokenForManagedTenant });
  }
  return graphClient;
}

export function getArmClient(): ArmClient {
  if (!armClient) {
    armClient = new ArmClient({ getAccessToken: getAccessTokenForManagedTenant });
  }
  return armClient;
}

export function getIdentityProvider(): IdentityProvider {
  if (!identityProvider) {
    identityProvider = new IdentityProvider(getGraphClient());
  }
  return identityProvider;
}

export function getAvdProvider(): AvdProvider {
  if (!avdProvider) {
    avdProvider = new AvdProvider(getArmClient());
  }
  return avdProvider;
}

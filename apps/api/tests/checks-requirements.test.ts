/**
 * Tests: Basisanforderungen im Best-Practice-Bericht (Quellen gemockt)
 */

import { describe, it, expect, vi } from 'vitest';
import type { ManagedTenant } from '@zerostress/types';

const unavailable = { available: false, reason: 'permission-missing', missingPermission: 'x', detail: null };
const snapshot = {
  conditionalAccess: { available: true, data: [] },
  securityDefaultsEnabled: { available: true, data: false },
  authenticationMethods: unavailable,
  authorization: unavailable,
  globalAdminCount: { available: true, data: 2 },
  domains: { available: true, data: [{ domain: 'contoso.onmicrosoft.com', isDefault: true, passwordValidityPeriodInDays: null, isVerified: true, supportsEmail: true }] },
  compliancePolicyCount: { available: true, data: 1 },
  sharePointSharing: unavailable,
};
const facts = {
  listAdminAccounts: vi.fn(async () => ({ available: true, data: [{ id: '1', displayName: 'Chef', userPrincipalName: 'chef@contoso.de', roles: ['Global Administrator'], accountEnabled: true, hasMailboxLicense: true }] })),
  // Serverfehler einer Quelle darf den Bericht nicht abbrechen
  listBitLockerEscrowedDevices: vi.fn(async () => {
    throw new Error('Graph 503');
  }),
  listLapsDeviceIds: vi.fn(async () => ({ available: true, data: ['aad-1'] })),
  getProtectionStates: vi.fn(async () => ({ available: true, data: [] })),
  listAppProtectionPolicies: vi.fn(async () => ({ available: true, data: [] })),
};

vi.mock('../src/services/microsoft-clients.js', () => ({
  getPolicyProvider: () => ({ getSnapshot: async () => snapshot }),
  getSecurityProvider: () => ({ getMfaRegistration: async () => ({ available: true, data: { totalUsers: 3, mfaRegistered: 2, mfaCapable: 2, passwordlessCapable: 0, ssprRegistered: 0, admins: 1, adminsWithoutMfa: 0, usersWithoutMfa: [{ userPrincipalName: 'x@contoso.de', displayName: 'X' }], adminsWithoutPhishingResistant: [] } }) }),
  getBaselineProvider: () => ({ getOverview: async () => ({ available: true, data: { baselines: [], compliance: [], collectedAt: '' } }) }),
  getBaselineFactsProvider: () => facts,
}));
vi.mock('../src/services/inventory.js', () => ({
  getDeviceInventory: async () => ({ items: [{ id: 'd', name: 'PC1', operatingSystem: 'Windows', azureAdDeviceId: 'aad-1', intune: { managedDeviceId: 'm1', isEncrypted: true }, defender: null }], intune: { available: true, data: { count: 1 } }, defender: { available: true, data: { count: 0 } } }),
}));
vi.mock('../src/services/exchange.js', () => ({ getExchangeFacts: async () => null }));
vi.mock('../src/services/hardening.js', () => ({ getHardeningStatus: async () => ({ enabled: false, summary: null }) }));
vi.mock('../src/services/windows-updates.js', () => ({ getTenantUpdateView: async () => Promise.reject(new Error('skip')) }));

const { buildSecurityChecks } = await import('../src/services/checks.js');

describe('requirement checks in the security report', () => {
  it('adds the new checks and turns a failing source into "unknown" for that check only', async () => {
    const report = await buildSecurityChecks({ id: 'tenant-a', primaryDomain: 'contoso.onmicrosoft.com' } as unknown as ManagedTenant);
    const status = Object.fromEntries(report.checks.map((c) => [c.id, c.status]));
    expect(status['mfa-registered-users']).toBe('fail');
    expect(status['admin-separate-accounts']).toBe('fail');
    expect(status['bitlocker-escrow']).toBe('unknown');
    expect(report.checks.find((c) => c.id === 'bitlocker-escrow')!.summary).toContain('Graph 503');
    expect(status['device-encryption']).toBe('pass');
    expect(status['laps-enabled']).toBe('pass');
    expect(status['edr-coverage']).toBe('fail');
    expect(status['screen-lock']).toBe('unknown');
    expect(status['mailbox-forwarding']).toBe('unknown');
    expect(facts.getProtectionStates).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-a' }), ['m1']);
  });
});

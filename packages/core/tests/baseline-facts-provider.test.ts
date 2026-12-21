/**
 * Tests: BaselineFactsProvider gegen aufgezeichnete Graph-Antworten
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BaselineFactsProvider, mailboxSkuIds } from '../src/providers/baseline-facts-provider.js';
import { GraphClient } from '../src/providers/graph-client.js';
import { GraphApiError } from '../src/errors.js';
import type { TenantId } from '@zerostress/types';
import fixtures from './fixtures/graph-baseline-facts.json';

// Echte Paging- und Batch-Logik ueber die gemockten get/post
function withClientHelpers<T extends object>(mock: T): T {
  return Object.assign(mock, {
    getAllPages(this: unknown, ...args: Parameters<GraphClient['getAllPages']>) {
      return GraphClient.prototype.getAllPages.apply(this as GraphClient, args);
    },
    batch(this: unknown, ...args: Parameters<GraphClient['batch']>) {
      return GraphClient.prototype.batch.apply(this as GraphClient, args);
    },
    delay: async () => undefined,
  });
}

describe('BaselineFactsProvider', () => {
  let graph: { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };
  let provider: BaselineFactsProvider;
  const ctx = { tenantId: 'tenant-a' as TenantId, correlationId: 'c' };

  beforeEach(() => {
    graph = { get: vi.fn(), post: vi.fn() };
    provider = new BaselineFactsProvider(withClientHelpers(graph) as unknown as GraphClient);
  });

  describe('listAdminAccounts', () => {
    it('merges roles per user, skips service principals and detects mailbox licenses', async () => {
      graph.get.mockImplementation(async (_t: string, url: string) => (url.startsWith('/directoryRoles') ? fixtures.directoryRoles : fixtures.subscribedSkus));
      graph.post.mockImplementation(async (_t: string, _u: string, _s: string[], body: { requests: Array<{ id: string }> }) => ({
        responses: body.requests.map((r) => ({ id: r.id, status: 200, body: (fixtures.users as Record<string, unknown>)[r.id] })),
      }));
      const result = await provider.listAdminAccounts(ctx);
      expect(result.available && result.data).toEqual([
        { id: 'u-adm', displayName: 'Adm Chef', userPrincipalName: 'adm-chef@contoso.de', roles: ['Global Administrator'], accountEnabled: true, hasMailboxLicense: false },
        { id: 'u-chef', displayName: 'Chef', userPrincipalName: 'chef@contoso.de', roles: ['Global Administrator', 'User Administrator'], accountEnabled: true, hasMailboxLicense: true },
      ]);
      expect(graph.get.mock.calls.every((c) => c[0] === 'tenant-a')).toBe(true);
    });

    it('treats EXCHANGE_S_FOUNDATION as no mailbox', () => {
      expect(Array.from(mailboxSkuIds(fixtures.subscribedSkus.value))).toEqual(['sku-bp']);
    });

    it('maps 403 to permission-missing and propagates 429 and 401', async () => {
      graph.get.mockRejectedValue(new GraphApiError(403, 'Authorization_RequestDenied', 'denied'));
      expect(await provider.listAdminAccounts(ctx)).toMatchObject({ available: false, reason: 'permission-missing', missingPermission: 'Directory.Read.All' });
      graph.get.mockReset().mockRejectedValue(new GraphApiError(429, 'TooManyRequests', 'slow'));
      await expect(provider.listAdminAccounts(ctx)).rejects.toMatchObject({ statusCode: 429 });
    });
  });

  describe('listBitLockerEscrowedDevices', () => {
    it('returns lower-cased device ids with an OS volume key only', async () => {
      graph.get.mockResolvedValueOnce(fixtures.recoveryKeys);
      expect(await provider.listBitLockerEscrowedDevices(ctx)).toEqual({ available: true, data: ['aad-1'] });
    });

    it('maps 401 to permission-missing and propagates 404', async () => {
      graph.get.mockRejectedValueOnce(new GraphApiError(401, 'InvalidAuthenticationToken', 'no'));
      expect(await provider.listBitLockerEscrowedDevices(ctx)).toMatchObject({ available: false, missingPermission: 'BitLockerKey.ReadBasic.All' });
      graph.get.mockRejectedValueOnce(new GraphApiError(404, 'NotFound', 'gone'));
      await expect(provider.listBitLockerEscrowedDevices(ctx)).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('getProtectionStates', () => {
    it('batches per device and skips devices without Defender status (404)', async () => {
      graph.post.mockResolvedValueOnce({
        responses: [
          { id: 'm1', status: 200, body: fixtures.protectionState },
          { id: 'm2', status: 404, body: { error: { code: 'NotFound' } } },
        ],
      });
      const result = await provider.getProtectionStates(ctx, ['m1', 'm2']);
      expect(result).toEqual({ available: true, data: [{ managedDeviceId: 'm1', malwareProtectionEnabled: true, realTimeProtectionEnabled: false, signatureUpdateOverdue: false }] });
      expect(graph.post.mock.calls[0][1]).toBe('/$batch');
    });

    it('reports permission-missing when every sub-request is denied and needs no call without devices', async () => {
      graph.post.mockResolvedValueOnce({ responses: [{ id: 'm1', status: 403, body: {} }] });
      expect(await provider.getProtectionStates(ctx, ['m1'])).toMatchObject({ available: false, reason: 'permission-missing' });
      expect(await provider.getProtectionStates(ctx, [])).toEqual({ available: true, data: [] });
      expect(graph.post).toHaveBeenCalledTimes(1);
    });
  });

  describe('listAppProtectionPolicies', () => {
    it('keeps app protection policies with platform and assignment', async () => {
      graph.get.mockResolvedValueOnce(fixtures.managedAppPolicies);
      expect(await provider.listAppProtectionPolicies(ctx)).toEqual({
        available: true,
        data: [
          { id: 'a1', displayName: 'iOS Schutz', platform: 'ios', assigned: true },
          { id: 'a2', displayName: 'Android Schutz', platform: 'android', assigned: false },
        ],
      });
    });

    it('maps 403 and propagates 429', async () => {
      graph.get.mockRejectedValueOnce(new GraphApiError(403, 'Forbidden', 'no'));
      expect(await provider.listAppProtectionPolicies(ctx)).toMatchObject({ available: false, missingPermission: 'DeviceManagementApps.Read.All' });
      graph.get.mockRejectedValueOnce(new GraphApiError(429, 'TooManyRequests', 'slow'));
      await expect(provider.listAppProtectionPolicies(ctx)).rejects.toMatchObject({ statusCode: 429 });
    });
  });

  describe('listLapsDeviceIds', () => {
    it('returns lower-cased Entra device ids, never passwords', async () => {
      graph.get.mockResolvedValueOnce(fixtures.deviceLocalCredentials);
      expect(await provider.listLapsDeviceIds(ctx)).toEqual({ available: true, data: ['aad-1'] });
      expect(graph.get.mock.calls[0][1]).not.toContain('credentials');
    });

    it('maps 403 and propagates 429', async () => {
      graph.get.mockRejectedValueOnce(new GraphApiError(403, 'Forbidden', 'no'));
      expect(await provider.listLapsDeviceIds(ctx)).toMatchObject({ available: false, missingPermission: 'DeviceLocalCredential.ReadBasic.All' });
      graph.get.mockRejectedValueOnce(new GraphApiError(429, 'TooManyRequests', 'slow'));
      await expect(provider.listLapsDeviceIds(ctx)).rejects.toMatchObject({ statusCode: 429 });
    });
  });

  describe('listEnterpriseApps', () => {
    it('lists third-party apps and any app with consent, with delegated scopes', async () => {
      graph.get.mockImplementation(async (_t: string, url: string) => (url.startsWith('/servicePrincipals') ? fixtures.servicePrincipals : fixtures.oauth2PermissionGrants));
      const result = await provider.listEnterpriseApps(ctx);
      expect(result.available && result.data).toEqual([
        { id: 'sp-crm', displayName: 'Branchen-CRM', publisher: 'CRM GmbH', microsoftFirstParty: false, delegatedScopes: ['Mail.Read', 'User.Read', 'openid'], consentForAllUsers: true, enabled: true },
        { id: 'sp-graph-ex', displayName: 'Graph Explorer', publisher: null, microsoftFirstParty: true, delegatedScopes: ['User.Read'], consentForAllUsers: false, enabled: true },
      ]);
    });

    it('maps 401 and propagates 404', async () => {
      graph.get.mockRejectedValue(new GraphApiError(401, 'InvalidAuthenticationToken', 'no'));
      expect(await provider.listEnterpriseApps(ctx)).toMatchObject({ available: false, reason: 'permission-missing' });
      graph.get.mockReset().mockRejectedValue(new GraphApiError(404, 'NotFound', 'gone'));
      await expect(provider.listEnterpriseApps(ctx)).rejects.toMatchObject({ statusCode: 404 });
    });
  });
});

/**
 * Tests: Lizenzuebersicht (gekauft, vergeben, Verlaengerung, zurueckholbar)
 */

import { describe, it, expect } from 'vitest';
import { buildLicenseOverview, isInactive, skuDisplayName, isFreeSku } from '../src/index.js';
import type { LicensedUserInfo, LicenseSku, LicenseSubscriptionInfo } from '@zerostress/types';

const now = new Date('2026-12-11T12:00:00Z');
const sku = (over: Partial<LicenseSku>): LicenseSku => ({ skuId: 'bp', skuPartNumber: 'SPB', displayName: 'Microsoft 365 Business Premium', totalUnits: 10, consumedUnits: 8, availableUnits: 2, warningUnits: 0, suspendedUnits: 0, ...over });
const sub = (over: Partial<LicenseSubscriptionInfo>): LicenseSubscriptionInfo => ({ id: 's1', skuId: 'bp', skuPartNumber: 'SPB', status: 'Enabled', totalLicenses: 10, isTrial: false, nextLifecycleDateTime: '2027-06-01T00:00:00Z', createdDateTime: '2025-06-01T00:00:00Z', ...over });
const user = (over: Partial<LicensedUserInfo>): LicensedUserInfo => ({ id: 'u1', displayName: 'Max', userPrincipalName: 'max@contoso.com', accountEnabled: true, skuIds: ['bp'], errorSkuIds: [], lastSignInAt: '2026-12-10T08:00:00Z', createdDateTime: '2024-01-01T00:00:00Z', ...over });

describe('license overview', () => {
  it('sums only paid SKUs and lists free ones last', () => {
    const o = buildLicenseOverview([sku({ skuId: 'free', skuPartNumber: 'FLOW_FREE', displayName: 'Power Automate (kostenlos)', totalUnits: 10000, consumedUnits: 3, availableUnits: 9997 }), sku({})], [], [], { now, signInDataAvailable: true, usersTruncated: false });
    expect(o.totals).toEqual({ purchased: 10, assigned: 8, unassigned: 2, reclaimable: 0 });
    expect(o.skus.map((s) => s.skuPartNumber)).toEqual(['SPB', 'FLOW_FREE']);
    expect(o.skus[1].findings).not.toContain('unassigned-units');
  });

  it('flags renewal within the warning window, grace, suspension and trials', () => {
    const o = buildLicenseOverview(
      [sku({ warningUnits: 2, suspendedUnits: 1 })],
      [sub({ nextLifecycleDateTime: '2026-12-25T00:00:00Z' }), sub({ id: 's2', isTrial: true, nextLifecycleDateTime: '2027-02-01T00:00:00Z' })],
      [],
      { now, signInDataAvailable: true, usersTruncated: false }
    );
    const row = o.skus[0];
    expect(row.nextRenewalAt).toBe('2026-12-25T00:00:00Z');
    expect(row.daysToRenewal).toBe(14);
    expect(row.findings).toEqual(expect.arrayContaining(['expiring', 'expired-grace', 'suspended', 'trial', 'unassigned-units']));
    expect(row.subscriptions).toBe(2);
  });

  it('ignores deleted subscriptions for the renewal date and works without contract data', () => {
    const o = buildLicenseOverview([sku({})], [sub({ status: 'Deleted', nextLifecycleDateTime: '2026-12-12T00:00:00Z' })], [], { now, signInDataAvailable: true, usersTruncated: false });
    expect(o.skus[0].nextRenewalAt).toBeNull();
    const without = buildLicenseOverview([sku({})], null, [], { now, signInDataAvailable: true, usersTruncated: false });
    expect(without.subscriptionsAvailable).toBe(false);
  });

  it('finds licenses on disabled and long inactive accounts as reclaimable', () => {
    const users = [
      user({ id: 'a' }),
      user({ id: 'b', accountEnabled: false }),
      user({ id: 'c', lastSignInAt: '2026-05-01T00:00:00Z' }),
      user({ id: 'd', lastSignInAt: null, createdDateTime: '2026-12-01T00:00:00Z' }),
      user({ id: 'e', lastSignInAt: null, createdDateTime: '2025-01-01T00:00:00Z' }),
      user({ id: 'f', skuIds: [], errorSkuIds: ['bp'] }),
    ];
    const o = buildLicenseOverview([sku({ consumedUnits: 11, availableUnits: 0 })], [], users, { now, signInDataAvailable: true, usersTruncated: false });
    expect(o.issues.map((i) => `${i.userId}:${i.kind}`)).toEqual(['b:disabled', 'c:inactive', 'e:inactive', 'f:assignment-error']);
    expect(o.totals.reclaimable).toBe(3);
    expect(o.skus[0]).toMatchObject({ disabledUsers: 1, inactiveUsers: 2, assignmentErrors: 1 });
    expect(o.skus[0].findings).toEqual(expect.arrayContaining(['over-assigned', 'disabled-users', 'inactive-users', 'assignment-errors']));
  });

  it('does not guess inactivity without sign-in data', () => {
    const o = buildLicenseOverview([sku({})], [], [user({ lastSignInAt: null })], { now, signInDataAvailable: false, usersTruncated: false });
    expect(o.skus[0].inactiveUsers).toBeNull();
    expect(o.issues).toEqual([]);
    expect(isInactive(user({ accountEnabled: false, lastSignInAt: '2020-01-01T00:00:00Z' }), now, 90)).toBe(false);
  });

  it('caps the issue list and reports it', () => {
    const users = Array.from({ length: 5 }, (_, i) => user({ id: `x${i}`, accountEnabled: false }));
    const o = buildLicenseOverview([sku({})], [], users, { now, signInDataAvailable: true, usersTruncated: false, maxIssues: 3 });
    expect(o.issues).toHaveLength(3);
    expect(o.issuesTruncated).toBe(true);
  });
});

describe('sku names', () => {
  it('maps common SKUs and keeps unknown identifiers', () => {
    expect(skuDisplayName('SPB')).toBe('Microsoft 365 Business Premium');
    expect(skuDisplayName('ENTERPRISEPACK')).toBe('Office 365 E3');
    expect(skuDisplayName('SOMETHING_NEW')).toBe('SOMETHING_NEW');
    expect(isFreeSku('FLOW_FREE')).toBe(true);
    expect(isFreeSku('SPB')).toBe(false);
  });
});

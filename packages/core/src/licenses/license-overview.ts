/**
 * Lizenzuebersicht eines Tenants: gekauft, vergeben, frei, Verlaengerung,
 * Kulanz/Sperre, Testversionen und Lizenzen, die sich zurueckholen lassen
 * (deaktivierte oder lange inaktive Konten, Zuweisungsfehler).
 *
 * Rein, ohne Netzwerk: der Provider liefert SKUs, Vertraege und Benutzer.
 */

import type {
  LicenseFinding,
  LicenseOverview,
  LicensedUserInfo,
  LicenseSku,
  LicenseSkuOverview,
  LicenseSubscriptionInfo,
  LicenseUserIssue,
} from '@zerostress/types';
import { isFreeSku } from './sku-names.js';

export interface LicenseOverviewOptions {
  now?: Date;
  // Ab so vielen Tagen ohne Anmeldung gilt ein Konto als inaktiv
  inactiveDays?: number;
  // Verlaengerung/Ablauf innerhalb dieser Frist wird hervorgehoben
  renewalWarnDays?: number;
  signInDataAvailable: boolean;
  usersTruncated: boolean;
  maxIssues?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_STATES = new Set(['Enabled', 'Warning']);

function daysBetween(from: Date, iso: string): number {
  return Math.ceil((Date.parse(iso) - from.getTime()) / DAY_MS);
}

/** Konto gilt als inaktiv: letzte Anmeldung zu alt, oder nie angemeldet und alt genug. */
export function isInactive(user: LicensedUserInfo, now: Date, inactiveDays: number): boolean {
  if (!user.accountEnabled) return false;
  const limit = now.getTime() - inactiveDays * DAY_MS;
  if (user.lastSignInAt) return Date.parse(user.lastSignInAt) < limit;
  // Nie angemeldet: neue Konten nicht melden
  return user.createdDateTime !== null && Date.parse(user.createdDateTime) < limit;
}

export function buildLicenseOverview(
  skus: LicenseSku[],
  subscriptions: LicenseSubscriptionInfo[] | null,
  users: LicensedUserInfo[],
  options: LicenseOverviewOptions
): LicenseOverview {
  const now = options.now ?? new Date();
  const inactiveDays = options.inactiveDays ?? 90;
  const renewalWarnDays = options.renewalWarnDays ?? 30;
  const maxIssues = options.maxIssues ?? 500;
  const paidSkuIds = new Set(skus.filter((s) => !isFreeSku(s.skuPartNumber)).map((s) => s.skuId));

  const inactive = new Set(options.signInDataAvailable ? users.filter((u) => isInactive(u, now, inactiveDays)).map((u) => u.id) : []);

  const rows: LicenseSkuOverview[] = skus.map((sku) => {
    const free = isFreeSku(sku.skuPartNumber);
    const subs = (subscriptions ?? []).filter((s) => s.skuId === sku.skuId);
    const upcoming = subs
      .filter((s) => ACTIVE_STATES.has(s.status) && s.nextLifecycleDateTime)
      .map((s) => s.nextLifecycleDateTime as string)
      .sort();
    const nextRenewalAt = upcoming[0] ?? null;
    const daysToRenewal = nextRenewalAt ? daysBetween(now, nextRenewalAt) : null;
    const holders = users.filter((u) => u.skuIds.includes(sku.skuId));
    const disabledUsers = holders.filter((u) => !u.accountEnabled).length;
    const inactiveUsers = options.signInDataAvailable ? holders.filter((u) => inactive.has(u.id)).length : null;
    const assignmentErrors = users.filter((u) => u.errorSkuIds.includes(sku.skuId)).length;
    const trial = subs.some((s) => s.isTrial);

    const findings: LicenseFinding[] = [];
    if (daysToRenewal !== null && daysToRenewal <= renewalWarnDays) findings.push('expiring');
    if (sku.warningUnits > 0 || subs.some((s) => s.status === 'Warning')) findings.push('expired-grace');
    if (sku.suspendedUnits > 0 || subs.some((s) => s.status === 'Suspended' || s.status === 'LockedOut')) findings.push('suspended');
    if (trial) findings.push('trial');
    if (sku.consumedUnits > sku.totalUnits) findings.push('over-assigned');
    if (!free && sku.availableUnits > 0) findings.push('unassigned-units');
    if (!free && disabledUsers > 0) findings.push('disabled-users');
    if (!free && inactiveUsers) findings.push('inactive-users');
    if (assignmentErrors > 0) findings.push('assignment-errors');

    return {
      skuId: sku.skuId,
      skuPartNumber: sku.skuPartNumber,
      displayName: sku.displayName,
      free,
      total: sku.totalUnits,
      consumed: sku.consumedUnits,
      available: sku.availableUnits,
      warningUnits: sku.warningUnits,
      suspendedUnits: sku.suspendedUnits,
      trial,
      nextRenewalAt,
      daysToRenewal,
      subscriptions: subs.length,
      disabledUsers,
      inactiveUsers,
      assignmentErrors,
      findings,
    };
  });

  // Benutzer, bei denen sich eine kostenpflichtige Lizenz zurueckholen laesst oder die Zuweisung klemmt
  const issues: LicenseUserIssue[] = [];
  for (const u of users) {
    const paid = u.skuIds.filter((id) => paidSkuIds.has(id));
    const base = { userId: u.id, displayName: u.displayName, userPrincipalName: u.userPrincipalName, lastSignInAt: u.lastSignInAt };
    if (paid.length > 0 && !u.accountEnabled) issues.push({ ...base, kind: 'disabled', skuIds: paid });
    else if (paid.length > 0 && inactive.has(u.id)) issues.push({ ...base, kind: 'inactive', skuIds: paid });
    if (u.errorSkuIds.length > 0) issues.push({ ...base, kind: 'assignment-error', skuIds: u.errorSkuIds });
  }
  const reclaimable = issues.filter((i) => i.kind !== 'assignment-error').reduce((sum, i) => sum + i.skuIds.length, 0);

  const paidRows = rows.filter((r) => !r.free);
  return {
    generatedAt: now.toISOString(),
    // Kostenpflichtige zuerst, groesste Menge oben; kostenlose am Ende
    skus: rows.sort((a, b) => Number(a.free) - Number(b.free) || b.total - a.total || a.displayName.localeCompare(b.displayName, 'de')),
    totals: {
      purchased: paidRows.reduce((sum, r) => sum + r.total, 0),
      assigned: paidRows.reduce((sum, r) => sum + r.consumed, 0),
      unassigned: paidRows.reduce((sum, r) => sum + r.available, 0),
      reclaimable,
    },
    issues: issues.slice(0, maxIssues),
    issuesTruncated: issues.length > maxIssues,
    inactiveDays,
    signInDataAvailable: options.signInDataAvailable,
    usersTruncated: options.usersTruncated,
    subscriptionsAvailable: subscriptions !== null,
  };
}

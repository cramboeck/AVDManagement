/**
 * Lizenzuebersicht eines Tenants: gekauft, vergeben, frei, Verlaengerung,
 * Kulanz/Sperre, Testversionen und Lizenzen, die sich zurueckholen lassen
 * (deaktivierte oder lange inaktive Konten, Zuweisungsfehler).
 *
 * Rein, ohne Netzwerk: der Provider liefert SKUs, Vertraege und Benutzer.
 */

import type {
  LicenseFinding,
  LicenseSkuKind,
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
// Ab so vielen Einheiten ist ein Angebot virales/automatisches Kontingent, kein Kauf (z. B. 10000)
const VIRAL_MIN_UNITS = 10000;

/**
 * Art einer SKU: kostenlos (bekannte Liste oder virales Kontingent), Testversion
 * (alle nicht geloeschten Vertraege sind Tests) oder gekauft.
 */
export function licenseSkuKind(sku: LicenseSku, subscriptions: LicenseSubscriptionInfo[] | null): LicenseSkuKind {
  if (isFreeSku(sku.skuPartNumber) || sku.totalUnits >= VIRAL_MIN_UNITS) return 'free';
  const live = (subscriptions ?? []).filter((s) => s.skuId === sku.skuId && s.status !== 'Deleted');
  if (live.length > 0 && live.every((s) => s.isTrial)) return 'trial';
  return 'paid';
}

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
  const kinds = new Map(skus.map((s) => [s.skuId, licenseSkuKind(s, subscriptions)]));
  const paidSkuIds = new Set(skus.filter((s) => kinds.get(s.skuId) === 'paid').map((s) => s.skuId));

  const inactive = new Set(options.signInDataAvailable ? users.filter((u) => isInactive(u, now, inactiveDays)).map((u) => u.id) : []);

  const rows: LicenseSkuOverview[] = skus.map((sku) => {
    const kind = kinds.get(sku.skuId) ?? 'paid';
    const free = kind === 'free';
    const paid = kind === 'paid';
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
    const trial = kind === 'trial';

    const findings: LicenseFinding[] = [];
    if (daysToRenewal !== null && daysToRenewal <= renewalWarnDays) findings.push('expiring');
    // Nur tatsaechlich betroffene Einheiten zaehlen; alte, beendete Vertraege derselben SKU nicht
    if (sku.warningUnits > 0) findings.push('expired-grace');
    // Gesperrt ist nur relevant, wenn Benutzer auf gesperrte Einheiten angewiesen sind;
    // gesperrte Einheiten eines alten Vertrags neben einem aktiven, ausreichenden Vertrag nicht
    if (sku.suspendedUnits > 0 && sku.consumedUnits > sku.totalUnits) findings.push('suspended');
    if (trial) findings.push('trial');
    // Gesperrte/Kulanz-Einheiten sind noch zugewiesen, aber nicht in "enabled" enthalten
    if (sku.consumedUnits > sku.totalUnits + sku.warningUnits + sku.suspendedUnits) findings.push('over-assigned');
    if (paid && sku.availableUnits > 0) findings.push('unassigned-units');
    if (paid && disabledUsers > 0) findings.push('disabled-users');
    if (paid && inactiveUsers) findings.push('inactive-users');
    if (assignmentErrors > 0) findings.push('assignment-errors');

    return {
      skuId: sku.skuId,
      skuPartNumber: sku.skuPartNumber,
      displayName: sku.displayName,
      kind,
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

  const paidRows = rows.filter((r) => r.kind === 'paid');
  const kindOrder: Record<LicenseSkuKind, number> = { paid: 0, trial: 1, free: 2 };
  return {
    generatedAt: now.toISOString(),
    // Gekaufte zuerst, groesste Menge oben; dann Testversionen, kostenlose am Ende
    skus: rows.sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind] || b.total - a.total || a.displayName.localeCompare(b.displayName, 'de')),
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

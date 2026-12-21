/**
 * Sicherheitsstandard je Kunde: Bewertung aus Best-Practice-Checks und
 * Bestaetigungen, Bestaetigungen pflegen, Register fuer Nachweise.
 *
 * Die Checks sind teuer (viele Graph-Abfragen); ihr Bericht wird je Tenant
 * 15 Minuten gehalten, "Aktualisieren" liest neu. Bestaetigungen sind Daten
 * der Konsole, keine Aenderung im Kundentenant; jede Aenderung steht im Audit.
 */

import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { evaluateStandard, mapWithLimit, SEC_BASELINE_KMU } from '@zerostress/core';
import type {
  AdminAccountFact,
  CapabilityResult,
  EnterpriseAppFact,
  ManagedTenant,
  SecurityCheckReport,
  StandardAttestation,
  StandardAttestationStatus,
  StandardEvaluation,
  StandardTenantRow,
  TenantId,
} from '@zerostress/types';
import { db, mspUsers, standardAttestations } from '../db/index.js';
import { buildSecurityChecks } from './checks.js';
import { getBaselineFactsProvider } from './microsoft-clients.js';

export const STANDARD = SEC_BASELINE_KMU;
const REPORT_TTL_MS = 15 * 60 * 1000;
const reportCache = new Map<string, { at: number; report: SecurityCheckReport }>();

export class StandardError extends Error {
  constructor(
    readonly status: 400 | 404,
    message: string
  ) {
    super(message);
  }
}

async function checkReport(tenant: ManagedTenant, refresh: boolean): Promise<SecurityCheckReport> {
  const cached = reportCache.get(tenant.id);
  if (!refresh && cached && Date.now() - cached.at < REPORT_TTL_MS) return cached.report;
  const report = await buildSecurityChecks(tenant);
  reportCache.set(tenant.id, { at: Date.now(), report });
  return report;
}

export function forgetStandardReport(tenantId: string): void {
  reportCache.delete(tenantId);
}

export async function listAttestations(tenantId: string): Promise<StandardAttestation[]> {
  const rows = await db
    .select({ a: standardAttestations, email: mspUsers.email })
    .from(standardAttestations)
    .innerJoin(mspUsers, eq(mspUsers.id, standardAttestations.attestedBy))
    .where(and(eq(standardAttestations.tenantId, tenantId), eq(standardAttestations.catalogId, STANDARD.id)));
  return rows.map(({ a, email }) => ({
    measureId: a.measureId,
    status: a.status as StandardAttestationStatus,
    comment: a.comment,
    evidenceRef: a.evidenceRef,
    validUntil: a.validUntil ? a.validUntil.toISOString() : null,
    attestedByEmail: email,
    attestedAt: a.attestedAt.toISOString(),
    catalogVersion: a.catalogVersion,
  }));
}

export async function getStandardEvaluation(tenant: ManagedTenant, options: { refresh?: boolean } = {}): Promise<StandardEvaluation> {
  const [report, attestations] = await Promise.all([checkReport(tenant, options.refresh === true), listAttestations(tenant.id)]);
  return evaluateStandard(STANDARD, report, attestations);
}

export interface AttestationInput {
  status: StandardAttestationStatus;
  comment: string;
  evidenceRef: string | null;
  validUntil: string | null;
}

/** Legt eine Bestaetigung an oder ersetzt sie; liefert den vorherigen Stand fuer das Audit. */
export async function setAttestation(tenant: ManagedTenant, userId: string, measureId: string, input: AttestationInput): Promise<{ before: StandardAttestation | null; after: StandardAttestation }> {
  const measure = STANDARD.measures.find((m) => m.id === measureId);
  if (!measure) throw new StandardError(404, `Massnahme ${measureId} gibt es im Standard nicht`);
  if (input.status === 'not-applicable' && input.comment.trim().length < 10) throw new StandardError(400, '"Trifft nicht zu" braucht eine Begruendung (mindestens 10 Zeichen)');
  if (input.validUntil && Date.parse(input.validUntil) < Date.now()) throw new StandardError(400, 'Gueltig bis liegt in der Vergangenheit');

  const before = (await listAttestations(tenant.id)).find((a) => a.measureId === measureId) ?? null;
  const values = {
    mspId: tenant.mspId,
    tenantId: tenant.id,
    catalogId: STANDARD.id,
    catalogVersion: STANDARD.version,
    measureId,
    status: input.status,
    comment: input.comment.trim(),
    evidenceRef: input.evidenceRef?.trim() || null,
    validUntil: input.validUntil ? new Date(input.validUntil) : null,
    attestedBy: userId,
    attestedAt: new Date(),
  };
  await db
    .insert(standardAttestations)
    .values(values)
    .onConflictDoUpdate({
      target: [standardAttestations.tenantId, standardAttestations.catalogId, standardAttestations.measureId],
      set: { catalogVersion: values.catalogVersion, status: values.status, comment: values.comment, evidenceRef: values.evidenceRef, validUntil: values.validUntil, attestedBy: values.attestedBy, attestedAt: values.attestedAt },
    });
  const after = (await listAttestations(tenant.id)).find((a) => a.measureId === measureId);
  if (!after) throw new Error('Attestation not stored');
  return { before, after };
}

export async function removeAttestation(tenant: ManagedTenant, measureId: string): Promise<StandardAttestation | null> {
  const before = (await listAttestations(tenant.id)).find((a) => a.measureId === measureId) ?? null;
  if (!before) return null;
  await db.delete(standardAttestations).where(and(eq(standardAttestations.tenantId, tenant.id), eq(standardAttestations.catalogId, STANDARD.id), eq(standardAttestations.measureId, measureId)));
  return before;
}

export async function getStandardRows(tenants: ManagedTenant[]): Promise<StandardTenantRow[]> {
  const rows = await mapWithLimit(tenants, 3, async (tenant): Promise<StandardTenantRow> => {
    try {
      const evaluation = await getStandardEvaluation(tenant);
      const basisOpen = evaluation.results.filter((r) => r.measure.level === 'basis' && (r.status === 'open' || r.status === 'expired' || r.status === 'unknown')).length;
      return {
        tenantId: tenant.id,
        tenantName: tenant.displayName,
        basisPercent: evaluation.score.basis.percent,
        erweitertPercent: evaluation.score.erweitert.percent,
        openBasis: basisOpen,
        expiringSoon: evaluation.results.filter((r) => r.expiresSoon).length,
        expired: evaluation.results.filter((r) => r.status === 'expired').length,
        error: null,
      };
    } catch (error) {
      return { tenantId: tenant.id, tenantName: tenant.displayName, basisPercent: null, erweitertPercent: null, openBasis: 0, expiringSoon: 0, expired: 0, error: error instanceof Error ? error.message : String(error) };
    }
  });
  // Handlungsbedarf zuerst: niedriger Basis-Erfuellungsgrad, dann abgelaufene Bestaetigungen
  return rows.sort((a, b) => (a.basisPercent ?? -1) - (b.basisPercent ?? -1) || b.expired - a.expired || a.tenantName.localeCompare(b.tenantName, 'de'));
}

/** Register ORG-01: Konten mit aktiven Verzeichnisrollen. */
export function adminRegister(tenant: ManagedTenant): Promise<CapabilityResult<AdminAccountFact[]>> {
  return getBaselineFactsProvider().listAdminAccounts({ tenantId: tenant.id as TenantId, correlationId: randomUUID() });
}

/** Register ORG-02: Unternehmensanwendungen mit Consents. */
export function appRegister(tenant: ManagedTenant): Promise<CapabilityResult<EnterpriseAppFact[]>> {
  return getBaselineFactsProvider().listEnterpriseApps({ tenantId: tenant.id as TenantId, correlationId: randomUUID() });
}

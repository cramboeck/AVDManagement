/**
 * Integrationstest: Bestaetigungen zum Sicherheitsstandard gegen ein echtes
 * Postgres (nur mit TEST_DATABASE_URL). Beweist Tenant-Isolation und das
 * Ersetzen statt Doppeln einer Bestaetigung.
 */

import { describe, it, expect, beforeAll, vi } from 'vitest';
import type { ManagedTenant } from '@zerostress/types';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) process.env.DATABASE_URL = databaseUrl;

vi.mock('../src/services/checks.js', () => ({ buildSecurityChecks: async () => ({ checks: [], counts: {}, scorePercent: null, unavailableSources: [], generatedAt: new Date().toISOString() }) }));
vi.mock('../src/services/microsoft-clients.js', () => ({ getBaselineFactsProvider: () => ({}) }));

describe.skipIf(!databaseUrl)('standard attestations with Postgres', () => {
  let svc: typeof import('../src/services/standard.js');
  let tenantA: ManagedTenant;
  let tenantB: ManagedTenant;
  let userId: string;

  beforeAll(async () => {
    const schema = await import('../src/db/index.js');
    svc = await import('../src/services/standard.js');
    const [msp] = await schema.db.insert(schema.mspOrganizations).values({ name: 'Std Test', slug: `std-${Date.now()}` }).returning();
    const [user] = await schema.db.insert(schema.mspUsers).values({ mspId: msp.id, entraObjectId: `oid-${Date.now()}`, email: 'std@example.test', displayName: 'Std' }).returning();
    userId = user.id;
    const make = async (name: string) => {
      const [t] = await schema.db.insert(schema.managedTenants).values({ mspId: msp.id, microsoftTenantId: `${name}-${Date.now()}`, displayName: name, primaryDomain: `${name}.example`, authMethod: 'certificate' }).returning();
      return { id: t.id, mspId: msp.id, displayName: name } as unknown as ManagedTenant;
    };
    tenantA = await make('a');
    tenantB = await make('b');
  });

  it('keeps attestations per tenant and replaces instead of duplicating', async () => {
    await svc.setAttestation(tenantA, userId, 'DAT-01', { status: 'confirmed', comment: 'erste', evidenceRef: null, validUntil: null });
    const { before, after } = await svc.setAttestation(tenantA, userId, 'DAT-01', { status: 'confirmed', comment: 'zweite', evidenceRef: 'Ordner', validUntil: '2099-01-01T00:00:00Z' });
    expect(before?.comment).toBe('erste');
    expect(after).toMatchObject({ comment: 'zweite', evidenceRef: 'Ordner', attestedByEmail: 'std@example.test' });
    expect(await svc.listAttestations(tenantA.id)).toHaveLength(1);
    expect(await svc.listAttestations(tenantB.id)).toHaveLength(0);
    const evaluation = await svc.getStandardEvaluation(tenantB);
    expect(evaluation.results.find((r) => r.measure.id === 'DAT-01')!.status).toBe('open');
    const evalA = await svc.getStandardEvaluation(tenantA);
    expect(evalA.results.find((r) => r.measure.id === 'DAT-01')).toMatchObject({ status: 'fulfilled', source: 'attestation' });
  });

  it('refuses unknown measures and not-applicable without a reason', async () => {
    await expect(svc.setAttestation(tenantA, userId, 'NOPE-1', { status: 'confirmed', comment: 'x', evidenceRef: null, validUntil: null })).rejects.toMatchObject({ status: 404 });
    await expect(svc.setAttestation(tenantA, userId, 'WEB-01', { status: 'not-applicable', comment: 'kurz', evidenceRef: null, validUntil: null })).rejects.toMatchObject({ status: 400 });
    expect(await svc.removeAttestation(tenantA, 'DAT-01')).toMatchObject({ comment: 'zweite' });
    expect(await svc.listAttestations(tenantA.id)).toHaveLength(0);
  });
});

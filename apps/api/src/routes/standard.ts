/**
 * Sicherheitsstandard (SEC-BASELINE-KMU)
 *
 * tenantStandardRouter unter /tenants/:tenantId/standard: Bewertung,
 * Bestaetigungen, Register. standardRouter unter /standard: alle sichtbaren
 * Kunden. Bestaetigungen sind Konsolendaten (kein Schreibzugriff im
 * Kundentenant) und deshalb kein Job; jede Aenderung und jeder abgelehnte
 * Versuch steht im Audit.
 */

import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type { CorrelationId, TenantId } from '@zerostress/types';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { tenantContextMiddleware, requireConnectedTenant } from '../middleware/tenant-context.js';
import { validate } from '../middleware/validate.js';
import { DrizzleAuditLogger } from '../services/audit-logger.js';
import { visibleConnectedTenants } from '../services/visible-tenants.js';
import { adminRegister, appRegister, getStandardEvaluation, getStandardRows, removeAttestation, setAttestation, STANDARD, StandardError } from '../services/standard.js';

const audit = new DrizzleAuditLogger();

const tenantStandardRouter = new Hono();
tenantStandardRouter.use('*', authMiddleware);
tenantStandardRouter.use('*', tenantContextMiddleware);

tenantStandardRouter.get('/', requireConnectedTenant, async (c) => {
  return c.json(await getStandardEvaluation(c.get('tenant'), { refresh: c.req.query('refresh') === '1' }));
});

tenantStandardRouter.get('/catalog', (c) => c.json(STANDARD));

const attestationSchema = z.object({
  status: z.enum(['confirmed', 'not-applicable']),
  comment: z.string().trim().min(3, 'Kommentar mit mindestens 3 Zeichen').max(2000),
  evidenceRef: z.string().trim().max(500).nullable().default(null),
  validUntil: z.string().datetime({ offset: true }).nullable().default(null),
});

tenantStandardRouter.put('/attestations/:measureId', requireRole('engineer'), validate('json', attestationSchema), async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('tenant');
  const measureId = c.req.param('measureId');
  const body = c.req.valid('json');
  const base = {
    mspId: auth.mspId,
    tenantId: tenant.id as TenantId,
    userId: auth.user.id,
    action: 'standard.attest',
    targetType: 'standard-measure',
    targetId: `${STANDARD.id}:${measureId}`,
    targetDisplayName: STANDARD.measures.find((m) => m.id === measureId)?.title ?? measureId,
    correlationId: randomUUID() as CorrelationId,
  };
  try {
    const { before, after } = await setAttestation(tenant, auth.user.id, measureId, body);
    await audit.log({
      ...base,
      beforeState: before ? { status: before.status, comment: before.comment, validUntil: before.validUntil, evidenceRef: before.evidenceRef } : undefined,
      afterState: { status: after.status, comment: after.comment, validUntil: after.validUntil, evidenceRef: after.evidenceRef, catalogVersion: after.catalogVersion },
      result: 'success',
    });
    return c.json(after);
  } catch (error) {
    if (error instanceof StandardError) {
      await audit.log({ ...base, afterState: { status: body.status }, result: 'failure', errorMessage: error.message });
      return c.json({ type: 'https://api.zerostress.io/problems/validation', title: error.message, status: error.status }, error.status);
    }
    throw error;
  }
});

tenantStandardRouter.delete('/attestations/:measureId', requireRole('engineer'), async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('tenant');
  const measureId = c.req.param('measureId');
  const before = await removeAttestation(tenant, measureId);
  if (!before) return c.json({ type: 'https://api.zerostress.io/problems/not-found', title: 'Keine Bestaetigung vorhanden', status: 404 }, 404);
  await audit.log({
    mspId: auth.mspId,
    tenantId: tenant.id as TenantId,
    userId: auth.user.id,
    action: 'standard.attest.remove',
    targetType: 'standard-measure',
    targetId: `${STANDARD.id}:${measureId}`,
    targetDisplayName: STANDARD.measures.find((m) => m.id === measureId)?.title ?? measureId,
    beforeState: { status: before.status, comment: before.comment, validUntil: before.validUntil },
    result: 'success',
    correlationId: randomUUID() as CorrelationId,
  });
  return c.body(null, 204);
});

// Register fuer Nachweise (ORG-01, ORG-02); Geraete (ORG-03) liefert die Geraeteliste
tenantStandardRouter.get('/registers/admins', requireConnectedTenant, async (c) => c.json(await adminRegister(c.get('tenant'))));
tenantStandardRouter.get('/registers/apps', requireConnectedTenant, async (c) => c.json(await appRegister(c.get('tenant'))));

const standardRouter = new Hono();
standardRouter.use('*', authMiddleware);
standardRouter.get('/', async (c) => {
  const tenants = await visibleConnectedTenants(c.get('auth'));
  return c.json({ catalog: { id: STANDARD.id, title: STANDARD.title, version: STANDARD.version }, items: await getStandardRows(tenants), generatedAt: new Date().toISOString() });
});

export { tenantStandardRouter, standardRouter };

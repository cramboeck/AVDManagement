/**
 * Windows-Updates: Patch-Stand, Richtlinien, Feature- und Treiberfreigabe.
 *
 * tenantUpdatesRouter haengt unter /tenants/:tenantId/updates (ein Tenant),
 * updatesRouter unter /updates (alle sichtbaren Tenants des MSP). Schreiben
 * geht nur ueber Jobs mit Vorschau; die Queue prueft Nur-Lese-Betrieb und
 * Vier-Augen-Prinzip.
 */

import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import type { TenantId } from '@zerostress/types';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { tenantContextMiddleware, requireConnectedTenant } from '../middleware/tenant-context.js';
import { validate } from '../middleware/validate.js';
import { getJobQueue } from '../services/job-queue.js';
import { getWindowsUpdateProvider } from '../services/microsoft-clients.js';
import { getDriverInbox, getTenantUpdateRows, getTenantUpdateView } from '../services/windows-updates.js';
import { tenantFilter } from '../services/access.js';
import { toManagedTenant } from '../services/tenant-mapper.js';
import { db, managedTenants } from '../db/index.js';

const tenantUpdatesRouter = new Hono();
tenantUpdatesRouter.use('*', authMiddleware);
tenantUpdatesRouter.use('*', tenantContextMiddleware);

tenantUpdatesRouter.get('/', requireConnectedTenant, async (c) => {
  return c.json(await getTenantUpdateView(c.get('tenant')));
});

// Treiberliste einer Treiberrichtlinie (nur lesend)
tenantUpdatesRouter.get('/drivers/:profileId', requireConnectedTenant, async (c) => {
  const tenant = c.get('tenant');
  const items = await getWindowsUpdateProvider().listDriverInventory({ tenantId: tenant.id, correlationId: c.req.header('X-Correlation-ID') ?? randomUUID() }, c.req.param('profileId'));
  return c.json({ items });
});

const groupsSchema = { groupIds: z.array(z.string().uuid()).min(1).max(20), groupNames: z.array(z.string().min(1).max(256)).min(1).max(20) };

const featureSchema = z.object({
  stage: z.enum(['standard', 'pilot']),
  featureUpdateVersion: z.string().min(1).max(100),
  ...groupsSchema,
  rollout: z.object({ start: z.string().datetime(), end: z.string().datetime().nullable().optional(), intervalDays: z.number().int().min(1).max(30).nullable().optional() }).nullable().optional(),
});

tenantUpdatesRouter.post('/feature-profile', requireRole('engineer'), requireConnectedTenant, validate('json', featureSchema), async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('tenant');
  const body = c.req.valid('json');
  const job = await getJobQueue().createJob({
    type: 'updates.feature-profile',
    tenantId: tenant.id,
    mspId: auth.mspId,
    userId: auth.user.id,
    userEmail: auth.user.email,
    payload: { ...body, tenantDisplayName: tenant.displayName, targetType: 'feature-update-policy', targetId: body.stage, targetDisplayName: `${tenant.displayName}: ${body.stage === 'standard' ? 'Release festhalten' : 'Pilot freigeben'} (${body.featureUpdateVersion})` },
  });
  return c.json(job, 202);
});

const ringPauseSchema = z.object({ ringId: z.string().min(1).max(100), ringName: z.string().min(1).max(256), kind: z.enum(['quality', 'feature']), paused: z.boolean() });

tenantUpdatesRouter.post('/ring-pause', requireRole('engineer'), requireConnectedTenant, validate('json', ringPauseSchema), async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('tenant');
  const body = c.req.valid('json');
  const job = await getJobQueue().createJob({
    type: 'updates.ring-pause',
    tenantId: tenant.id,
    mspId: auth.mspId,
    userId: auth.user.id,
    userEmail: auth.user.email,
    payload: { ...body, targetType: 'update-ring', targetId: body.ringId, targetDisplayName: `${body.ringName}: ${body.kind === 'quality' ? 'Qualitaetsupdates' : 'Feature-Updates'} ${body.paused ? 'pausieren' : 'fortsetzen'}` },
  });
  return c.json(job, 202);
});

const driverProfileSchema = z.object({ stage: z.enum(['pilot', 'broad']), ...groupsSchema });

tenantUpdatesRouter.post('/driver-profile', requireRole('engineer'), requireConnectedTenant, validate('json', driverProfileSchema), async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('tenant');
  const body = c.req.valid('json');
  const job = await getJobQueue().createJob({
    type: 'updates.driver-profile',
    tenantId: tenant.id,
    mspId: auth.mspId,
    userId: auth.user.id,
    userEmail: auth.user.email,
    payload: { ...body, tenantDisplayName: tenant.displayName, targetType: 'driver-update-policy', targetId: body.stage, targetDisplayName: `${tenant.displayName}: Treiber ${body.stage === 'pilot' ? 'Pilot' : 'Breit'} einrichten` },
  });
  return c.json(job, 202);
});

const driverActionSchema = z.object({
  profileId: z.string().min(1).max(100),
  profileName: z.string().min(1).max(256),
  action: z.enum(['approve', 'decline', 'suspend']),
  drivers: z.array(z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(300), version: z.string().max(100).nullable() })).min(1).max(100),
  deploymentDate: z.string().datetime().nullable().optional(),
});

tenantUpdatesRouter.post('/driver-action', requireRole('engineer'), requireConnectedTenant, validate('json', driverActionSchema), async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('tenant');
  const body = c.req.valid('json');
  const job = await getJobQueue().createJob({
    type: 'updates.driver-action',
    tenantId: tenant.id,
    mspId: auth.mspId,
    userId: auth.user.id,
    userEmail: auth.user.email,
    // drivers zaehlt fuer das Vier-Augen-Prinzip nicht als Geraete; targetIds macht die Menge sichtbar
    payload: { ...body, targetIds: body.drivers.map((d) => d.id), targetType: 'driver', targetId: body.profileId, targetDisplayName: `${tenant.displayName}: ${body.drivers.length} Treiber ${body.action}` },
  });
  return c.json(job, 202);
});

// ---- Ueber alle Tenants ----

const updatesRouter = new Hono();
updatesRouter.use('*', authMiddleware);

async function visibleTenants(auth: Parameters<typeof tenantFilter>[0]) {
  const rows = await db.query.managedTenants.findMany({ where: and(eq(managedTenants.mspId, auth.mspId), eq(managedTenants.isActive, true), eq(managedTenants.connectionStatus, 'connected')) });
  const visible = await tenantFilter(auth);
  return rows.filter((t) => visible === null || visible.includes(t.id)).map(toManagedTenant);
}

updatesRouter.get('/', async (c) => {
  const tenants = await visibleTenants(c.get('auth'));
  return c.json({ items: await getTenantUpdateRows(tenants), generatedAt: new Date().toISOString() });
});

updatesRouter.get('/drivers', async (c) => {
  const requested = parseInt(c.req.query('pilotDays') ?? '7', 10);
  const pilotDays = Number.isFinite(requested) ? Math.min(Math.max(requested, 0), 60) : 7;
  const tenants = await visibleTenants(c.get('auth'));
  return c.json({ ...(await getDriverInbox(tenants, pilotDays)), pilotDays });
});

// Sammelfreigabe aus dem Posteingang: ein Job je Tenant, jeder mit eigener Vorschau
const bulkDriverSchema = z.object({
  action: z.enum(['approve', 'decline', 'suspend']),
  items: z.array(z.object({ tenantId: z.string().uuid(), profileId: z.string().min(1).max(100), profileName: z.string().min(1).max(256), drivers: driverActionSchema.shape.drivers })).min(1).max(50),
  deploymentDate: z.string().datetime().nullable().optional(),
});

updatesRouter.post('/drivers/bulk', requireRole('engineer'), validate('json', bulkDriverSchema), async (c) => {
  const auth = c.get('auth');
  const body = c.req.valid('json');
  const tenants = new Map((await visibleTenants(auth)).map((t) => [t.id, t]));
  const created = [];
  const skipped: Array<{ tenantId: string; reason: string }> = [];
  for (const item of body.items) {
    const tenant = tenants.get(item.tenantId as TenantId);
    if (!tenant) {
      skipped.push({ tenantId: item.tenantId, reason: 'Tenant nicht sichtbar oder nicht verbunden' });
      continue;
    }
    try {
      created.push(
        await getJobQueue().createJob({
          type: 'updates.driver-action',
          tenantId: tenant.id,
          mspId: auth.mspId,
          userId: auth.user.id,
          userEmail: auth.user.email,
          payload: { profileId: item.profileId, profileName: item.profileName, action: body.action, drivers: item.drivers, deploymentDate: body.deploymentDate ?? null, targetIds: item.drivers.map((d) => d.id), targetType: 'driver', targetId: item.profileId, targetDisplayName: `${tenant.displayName}: ${item.drivers.length} Treiber ${body.action}` },
        })
      );
    } catch (error) {
      skipped.push({ tenantId: item.tenantId, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return c.json({ jobs: created, skipped }, 202);
});

export { tenantUpdatesRouter, updatesRouter };

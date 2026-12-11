/**
 * Lizenz-Routen
 */

import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth.js';
import { tenantContextMiddleware, requireConnectedTenant } from '../middleware/tenant-context.js';
import { getIdentityProvider } from '../services/microsoft-clients.js';
import { getLicenseOverview, getLicenseTenantRows } from '../services/licenses.js';
import { visibleConnectedTenants } from '../services/visible-tenants.js';

const app = new Hono();

app.use('*', authMiddleware);
app.use('*', tenantContextMiddleware);

// Verfuegbare SKUs auflisten
app.get('/skus', requireConnectedTenant, async (c) => {
  const tenant = c.get('tenant');
  const provider = getIdentityProvider();

  const skus = await provider.getAvailableSkus({
    tenantId: tenant.id,
    correlationId: crypto.randomUUID(),
  });

  return c.json({ items: skus });
});

// Uebersicht: gekauft/vergeben/frei, Verlaengerung, zurueckholbare Lizenzen
app.get('/overview', requireConnectedTenant, async (c) => {
  return c.json(await getLicenseOverview(c.get('tenant'), { refresh: c.req.query('refresh') === '1' }));
});

// Lizenzen eines Benutzers abrufen
app.get('/users/:userId', requireConnectedTenant, async (c) => {
  const tenant = c.get('tenant');
  const userId = c.req.param('userId');
  const provider = getIdentityProvider();

  const licenses = await provider.getUserLicenses(
    {
      tenantId: tenant.id,
      correlationId: crypto.randomUUID(),
    },
    userId
  );

  return c.json({ items: licenses });
});

// Alle sichtbaren Kunden (haengt unter /licenses)
const allTenants = new Hono();
allTenants.use('*', authMiddleware);
allTenants.get('/', async (c) => {
  const tenants = await visibleConnectedTenants(c.get('auth'));
  return c.json({ items: await getLicenseTenantRows(tenants), generatedAt: new Date().toISOString() });
});

export { app as licensesRouter, allTenants as licensesOverviewRouter };

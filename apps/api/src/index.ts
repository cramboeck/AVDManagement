/**
 * ZeroStress Cockpit API
 */

// Muss der erste Import bleiben, siehe env.ts
import { assertSecretsPresent } from './env.js';
import { loadSecrets } from './services/secrets.js';

// Secrets aus dem Key Vault, bevor irgendetwas sie liest (Top-Level await, ESM)
const secretReport = await loadSecrets();
if (secretReport.source === 'key-vault') {
  console.log(`Key Vault: loaded ${secretReport.loaded.join(', ') || 'nothing'}${secretReport.missing.length ? `; not present: ${secretReport.missing.join(', ')}` : ''}`);
}
assertSecretsPresent();

import { serve } from '@hono/node-server';
import { isConsoleReadOnly as isConsoleReadOnlyAtStart } from './services/access-mode.js';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { secureHeaders } from 'hono/secure-headers';
import { errorHandler } from './middleware/error-handler.js';
import { bodyLimits, createRateLimiter } from './middleware/security.js';
import { allowedOrigins } from './middleware/csrf.js';
import { startSessionPruning } from './services/sessions.js';
import { tenantsRouter } from './routes/tenants.js';
import { usersRouter } from './routes/users.js';
import { jobsRouter } from './routes/jobs.js';
import { auditRouter } from './routes/audit.js';
import { licensesRouter, licensesOverviewRouter } from './routes/licenses.js';
import { tenantStandardRouter, standardRouter } from './routes/standard.js';
import { avdRouter } from './routes/avd.js';
import { authRouter } from './routes/auth.js';
import { securityRouter } from './routes/security.js';
import { tenantDashboardRouter, dashboardRouter } from './routes/dashboard.js';
import { tenantUpdatesRouter, updatesRouter } from './routes/updates.js';
import { devicesRouter } from './routes/devices.js';
import { vulnerabilitiesRouter } from './routes/vulnerabilities.js';
import { inventoryRouter } from './routes/inventory.js';
import { scriptsRouter } from './routes/scripts.js';
import { networkRouter } from './routes/network.js';
import { groupsRouter } from './routes/groups.js';
import { mailRouter } from './routes/mail.js';
import { appsRouter } from './routes/apps.js';
import { alertsRouter } from './routes/alerts.js';
import { mcpRouter } from './routes/mcp.js';
import { sharepointRouter } from './routes/sharepoint.js';
import { packagesRouter } from './routes/packages.js';
import { workerRouter } from './routes/worker.js';
import { vmsRouter } from './routes/vms.js';
import { softwareRouter } from './routes/software.js';
import { settingsRouter } from './routes/settings.js';
import { getJobQueue, getJobHealth } from './services/job-queue.js';
import { startInventorySync, getInventoryHealth } from './services/inventory.js';
import { startAlerting, getAlertingHealth } from './services/alerting.js';
import { reportSchemaAtStartup, getSchemaHealth } from './services/schema-check.js';
import { startVersionSweep } from './services/winget-catalog.js';

const app = new Hono();

// Middleware
app.use('*', logger());
// Antworten sind JSON; kein Einbetten, kein Skript, HSTS nur hinter TLS in Produktion
app.use(
  '*',
  secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    strictTransportSecurity: process.env.NODE_ENV === 'production' && process.env.HSTS_DISABLED !== 'true' ? 'max-age=31536000; includeSubDomains' : false,
    crossOriginResourcePolicy: false,
    referrerPolicy: 'no-referrer',
  })
);
app.use('*', cors({ origin: allowedOrigins(), credentials: true }));
app.use('*', bodyLimits);

// Rate-Limits: Login streng je IP, Worker je Token, Rest je Token oder IP (siehe middleware/security.ts)
const authLimiter = createRateLimiter({ name: 'auth', limit: 20, windowMs: 60 * 1000 });
const workerLimiter = createRateLimiter({ name: 'worker', limit: 300, windowMs: 60 * 1000 });
const mcpLimiter = createRateLimiter({ name: 'mcp', limit: 120, windowMs: 60 * 1000 });
const approveLimiter = createRateLimiter({ name: 'approve', limit: 30, windowMs: 60 * 1000 });
const apiLimiter = createRateLimiter({ name: 'api', limit: 600, windowMs: 60 * 1000 });
app.use('/auth/*', authLimiter.middleware);
app.use('/worker/*', workerLimiter.middleware);
app.use('/mcp', mcpLimiter.middleware);
app.use('/mcp/*', mcpLimiter.middleware);
app.post('/tenants/:tenantId/jobs/:jobId/approve', approveLimiter.middleware);
app.use('/tenants/*', apiLimiter.middleware);
app.use('/settings/*', apiLimiter.middleware);
app.use('/settings', apiLimiter.middleware);
app.use('/packages/*', apiLimiter.middleware);
app.use('/packages', apiLimiter.middleware);
app.use('/dashboard', apiLimiter.middleware);
app.use('/dashboard/*', apiLimiter.middleware);

// Error-Handler
app.onError(errorHandler);

// Health-Check
app.get('/health', (c) => {
  const jobs = getJobHealth();
  const inventory = getInventoryHealth();
  const alerting = getAlertingHealth();
  const schema = getSchemaHealth();
  return c.json({
    status: jobs.worker && jobs.redis === 'ready' && inventory.worker && alerting.worker && schema?.ok !== false ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    jobs,
    inventory,
    alerting,
    schema,
  });
});

// API-Info
app.get('/', (c) => {
  return c.json({
    name: 'ZeroStress Cockpit API',
    version: '0.1.0',
    docs: '/docs',
  });
});

// Auth-Routen (ohne Auth-Middleware)
app.route('/auth', authRouter);

// Nur mit aktivem Dev-Bypass: ungeschuetzte Tenant-Liste zur Diagnose
if (process.env.DEV_AUTH_BYPASS === 'true') {
  app.get('/dev/tenants', async (c) => {
    const { db } = await import('./db/index.js');
    const tenants = await db.query.managedTenants.findMany({
      limit: 20,
    });
    return c.json({ items: tenants });
  });
}

// Routen
app.route('/tenants', tenantsRouter);
app.route('/tenants/:tenantId/users', usersRouter);
app.route('/tenants/:tenantId/jobs', jobsRouter);
app.route('/tenants/:tenantId/licenses', licensesRouter);
app.route('/licenses', licensesOverviewRouter);
app.route('/tenants/:tenantId/standard', tenantStandardRouter);
app.route('/standard', standardRouter);
app.route('/tenants/:tenantId/audit', auditRouter);
app.route('/tenants/:tenantId/avd', avdRouter);
app.route('/tenants/:tenantId/vms', vmsRouter);
app.route('/tenants/:tenantId/software', softwareRouter);
app.route('/settings', settingsRouter);
app.route('/tenants/:tenantId/security', securityRouter);
app.route('/tenants/:tenantId/dashboard', tenantDashboardRouter);
app.route('/tenants/:tenantId/devices', devicesRouter);
app.route('/tenants/:tenantId/vulnerabilities', vulnerabilitiesRouter);
app.route('/tenants/:tenantId/inventory', inventoryRouter);
app.route('/tenants/:tenantId/scripts', scriptsRouter);
app.route('/tenants/:tenantId/network', networkRouter);
app.route('/tenants/:tenantId/groups', groupsRouter);
app.route('/tenants/:tenantId/mail', mailRouter);
app.route('/tenants/:tenantId/apps', appsRouter);
app.route('/tenants/:tenantId/alerts', alertsRouter);
app.route('/tenants/:tenantId/sharepoint', sharepointRouter);
app.route('/dashboard', dashboardRouter);
app.route('/tenants/:tenantId/updates', tenantUpdatesRouter);
app.route('/updates', updatesRouter);
app.route('/packages', packagesRouter);
app.route('/worker', workerRouter);
// MCP: JSON-RPC ueber POST, gleiche Auth und Dienste wie die Web-Oberflaeche
app.route('/mcp', mcpRouter);

// Server starten
const port = parseInt(process.env.API_PORT ?? '3001', 10);

console.log(`Starting ZeroStress API on port ${port}...`);

// Auf dem Server API_HOST=127.0.0.1: erreichbar nur ueber den Reverse Proxy
const hostname = process.env.API_HOST || undefined;
serve({
  fetch: app.fetch,
  port,
  hostname,
});

console.log(`ZeroStress API running at http://${hostname ?? 'localhost'}:${port}${isConsoleReadOnlyAtStart() ? ' (CONSOLE_READ_ONLY: write jobs blocked)' : ''}`);
// Consent-Ablauf: Rueckruf an die API, danach Weiterleitung ins Web. Falsche Werte hier fuehren nach dem Consent ins Leere.
{
  const consentApiUrl = process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? '3001'}`;
  const consentAppUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3002';
  console.log(`Consent redirect: ${consentApiUrl}/auth/consent-callback -> ${consentAppUrl}/tenants`);
  if (/:3000\/?$/.test(consentAppUrl) || /:3000\/?$/.test(consentApiUrl)) {
    console.warn('WARNING: consent URLs point to port 3000, the web runs on 3002 and the API on 3001. Fix API_URL / NEXT_PUBLIC_APP_URL in .env.local.');
  }
}

// Schema-Stand pruefen: fehlende Spalten einmal deutlich melden (npm run db:push)
void reportSchemaAtStartup();

// Worker sofort starten, damit Jobs nicht erst nach dem ersten /jobs-Aufruf laufen
getJobQueue();

// Bestands-Sync: erster Takt sofort, danach alle fuenf Minuten
startInventorySync().catch((error: Error) => {
  console.error('Inventory sync could not start:', error.message);
});

// Anmelde-Alerts: alle zehn Minuten
startAlerting().catch((error: Error) => {
  console.error('Alerting could not start:', error.message);
});

// winget-Katalog: Versionen der Quellpakete einmal am Tag pruefen
startVersionSweep();

// Abgelaufene Browser-Sitzungen stuendlich aufraeumen
startSessionPruning();

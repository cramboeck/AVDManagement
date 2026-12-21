/**
 * Tests: Routen des Sicherheitsstandards (Service, Middleware und Audit gemockt)
 */

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { Hono } from 'hono';

const auditLog = vi.fn(async () => undefined);
const service = {
  STANDARD: { id: 'SEC-BASELINE-KMU', title: 'T', version: '1.1', measures: [{ id: 'DAT-01', title: 'Datensicherung' }] },
  StandardError: class extends Error {
    constructor(
      readonly status: 400 | 404,
      message: string
    ) {
      super(message);
    }
  },
  setAttestation: vi.fn(),
  removeAttestation: vi.fn(),
  getStandardEvaluation: vi.fn(async () => ({ results: [] })),
  getStandardRows: vi.fn(async () => []),
  adminRegister: vi.fn(),
  appRegister: vi.fn(),
};

vi.mock('../src/middleware/auth.js', async () => {
  const { createMiddleware } = await import('hono/factory');
  return {
    authMiddleware: createMiddleware(async (c, next) => {
      c.set('auth', { mspId: 'msp-1', user: { id: 'user-1', email: 'tech@example.test', role: 'engineer' } });
      await next();
    }),
    requireRole: () => createMiddleware(async (_c, next) => next()),
  };
});
vi.mock('../src/middleware/tenant-context.js', async () => {
  const { createMiddleware } = await import('hono/factory');
  return {
    tenantContextMiddleware: createMiddleware(async (c, next) => {
      c.set('tenant', { id: c.req.param('tenantId'), mspId: 'msp-1' });
      await next();
    }),
    requireConnectedTenant: createMiddleware(async (_c, next) => next()),
  };
});
vi.mock('../src/services/standard.js', () => service);
vi.mock('../src/services/audit-logger.js', () => ({ DrizzleAuditLogger: class { log = auditLog; } }));
vi.mock('../src/services/visible-tenants.js', () => ({ visibleConnectedTenants: async () => [] }));

let app: Hono;
beforeAll(async () => {
  const { tenantStandardRouter } = await import('../src/routes/standard.js');
  app = new Hono();
  app.route('/tenants/:tenantId/standard', tenantStandardRouter);
});
beforeEach(() => vi.clearAllMocks());

const put = (body: unknown, measure = 'DAT-01') => app.request(`/tenants/tenant-a/standard/attestations/${measure}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('standard attestation routes', () => {
  it('stores an attestation for the tenant from the context and audits before/after', async () => {
    service.setAttestation.mockResolvedValueOnce({ before: null, after: { measureId: 'DAT-01', status: 'confirmed', comment: 'Veeam taeglich', validUntil: null, evidenceRef: 'Kundenordner/Backup', catalogVersion: '1.1' } });
    const res = await put({ status: 'confirmed', comment: 'Veeam taeglich', evidenceRef: 'Kundenordner/Backup' });
    expect(res.status).toBe(200);
    expect(service.setAttestation).toHaveBeenCalledWith(expect.objectContaining({ id: 'tenant-a' }), 'user-1', 'DAT-01', expect.objectContaining({ status: 'confirmed' }));
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'standard.attest', tenantId: 'tenant-a', targetId: 'SEC-BASELINE-KMU:DAT-01', result: 'success', afterState: expect.objectContaining({ comment: 'Veeam taeglich' }) }));
  });

  it('audits a refused attestation as failure', async () => {
    service.setAttestation.mockRejectedValueOnce(new service.StandardError(400, '"Trifft nicht zu" braucht eine Begruendung'));
    const res = await put({ status: 'not-applicable', comment: 'kurz' });
    expect(res.status).toBe(400);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ result: 'failure', errorMessage: expect.stringContaining('Begruendung') }));
  });

  it('rejects invalid input before touching data', async () => {
    const res = await put({ status: 'maybe', comment: '' });
    expect(res.status).toBe(400);
    expect(service.setAttestation).not.toHaveBeenCalled();
  });

  it('removes an attestation with audit and answers 404 when there is none', async () => {
    service.removeAttestation.mockResolvedValueOnce({ status: 'confirmed', comment: 'x', validUntil: null });
    expect((await app.request('/tenants/tenant-a/standard/attestations/DAT-01', { method: 'DELETE' })).status).toBe(204);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'standard.attest.remove' }));
    service.removeAttestation.mockResolvedValueOnce(null);
    expect((await app.request('/tenants/tenant-a/standard/attestations/DAT-01', { method: 'DELETE' })).status).toBe(404);
  });
});

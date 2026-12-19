/**
 * Tests: Deaktivieren eines Teammitglieds beendet seine Sitzungen
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const revokeUserSessions = vi.fn(async () => 2);
const updates: Array<Record<string, unknown>> = [];
let user = { id: 'u2', mspId: 'm1', role: 'engineer', isActive: true, email: 'e@x.de' };

vi.mock('../src/services/sessions.js', () => ({ revokeUserSessions }));
vi.mock('../src/db/index.js', () => ({
  db: {
    query: {
      mspUsers: { findFirst: vi.fn(async () => user), findMany: vi.fn(async () => [user]) },
      mspUserTenants: { findMany: vi.fn(async () => []) },
    },
    update: () => ({ set: (values: Record<string, unknown>) => ({ where: async () => updates.push(values) }) }),
    select: () => ({ from: () => ({ where: async () => [] }) }),
    delete: () => ({ where: async () => undefined }),
    insert: () => ({ values: () => ({ onConflictDoNothing: async () => undefined }) }),
  },
  managedTenants: {},
  mspUserTenants: {},
  mspUsers: {},
}));

const { updateTeamMember } = await import('../src/services/access.js');

describe('updateTeamMember', () => {
  beforeEach(() => {
    revokeUserSessions.mockClear();
    updates.length = 0;
    user = { id: 'u2', mspId: 'm1', role: 'engineer', isActive: true, email: 'e@x.de' };
  });

  it('revokes all sessions when a member is deactivated', async () => {
    await updateTeamMember('m1', 'u1', 'u2', { isActive: false }).catch(() => undefined);
    expect(updates).toContainEqual({ isActive: false });
    expect(revokeUserSessions).toHaveBeenCalledWith('u2');
  });

  it('does not touch sessions when a member is reactivated or only the role changes', async () => {
    user = { ...user, isActive: false };
    await updateTeamMember('m1', 'u1', 'u2', { isActive: true }).catch(() => undefined);
    await updateTeamMember('m1', 'u1', 'u2', { role: 'readonly' }).catch(() => undefined);
    expect(revokeUserSessions).not.toHaveBeenCalled();
  });

  it('refuses to deactivate the own account', async () => {
    await expect(updateTeamMember('m1', 'u2', 'u2', { isActive: false })).rejects.toThrow('eigene Konto');
    expect(revokeUserSessions).not.toHaveBeenCalled();
  });
});

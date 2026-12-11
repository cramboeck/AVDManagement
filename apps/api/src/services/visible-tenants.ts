/**
 * Verbundene, aktive Tenants des MSP, die der angemeldete Benutzer sehen darf.
 * Grundlage aller tenant-uebergreifenden Sichten ("Alle Kunden").
 */

import { and, eq } from 'drizzle-orm';
import type { ManagedTenant } from '@zerostress/types';
import { db, managedTenants } from '../db/index.js';
import { tenantFilter } from './access.js';
import { toManagedTenant } from './tenant-mapper.js';

export async function visibleConnectedTenants(auth: Parameters<typeof tenantFilter>[0]): Promise<ManagedTenant[]> {
  const rows = await db.query.managedTenants.findMany({ where: and(eq(managedTenants.mspId, auth.mspId), eq(managedTenants.isActive, true), eq(managedTenants.connectionStatus, 'connected')) });
  const visible = await tenantFilter(auth);
  return rows.filter((t) => visible === null || visible.includes(t.id)).map(toManagedTenant);
}

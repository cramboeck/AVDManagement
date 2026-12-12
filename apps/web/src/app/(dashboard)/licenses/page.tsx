'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useTenant } from '@/hooks/use-tenant';
import { api } from '@/lib/api';
import { LoadingTable } from '@/components/ui/loading';
import { ErrorState } from '@/components/ui/error-state';
import { NoTenantSelected, EmptyState } from '@/components/ui/empty-state';
import { DataTable, type ColumnDef } from '@/components/ui/data-table';
import type { LicenseFinding, LicenseOverview, LicenseSkuOverview, LicenseTenantRow, LicenseUserIssue } from '@zerostress/types';

type Tab = 'tenant' | 'all';

// Kurztexte der Hinweise; Ton je nach Dringlichkeit
const findingLabels: Record<LicenseFinding, { label: string; tone: string }> = {
  suspended: { label: 'Gesperrt', tone: 'bg-destructive/10 text-destructive' },
  'expired-grace': { label: 'Abgelaufen (Kulanz)', tone: 'bg-destructive/10 text-destructive' },
  'over-assigned': { label: 'Mehr vergeben als gekauft', tone: 'bg-destructive/10 text-destructive' },
  'assignment-errors': { label: 'Zuweisungsfehler', tone: 'bg-destructive/10 text-destructive' },
  expiring: { label: 'Verlaengerung bald', tone: 'bg-warning/10 text-warning' },
  trial: { label: 'Testversion', tone: 'bg-warning/10 text-warning' },
  'disabled-users': { label: 'An deaktivierten Konten', tone: 'bg-warning/10 text-warning' },
  'inactive-users': { label: 'An inaktiven Konten', tone: 'bg-warning/10 text-warning' },
  'unassigned-units': { label: 'Frei', tone: 'bg-muted text-muted-foreground' },
};

const issueLabels: Record<LicenseUserIssue['kind'], string> = {
  disabled: 'Konto deaktiviert',
  inactive: 'Lange nicht angemeldet',
  'assignment-error': 'Zuweisung fehlerhaft',
};

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('de-DE') : '—';
}

export default function LicensesPage() {
  const { activeTenant, isLoading } = useTenant();
  const [tab, setTab] = useState<Tab>('tenant');

  if (isLoading) return <LoadingTable />;

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'tenant', label: activeTenant ? activeTenant.displayName : 'Dieser Kunde' },
    { id: 'all', label: 'Alle Kunden' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Lizenzen</h1>
        <p className="text-sm text-muted-foreground">Gekauft, vergeben und frei je Lizenz, Verlaengerung und Status der Vertraege sowie Lizenzen an deaktivierten oder lange inaktiven Konten.</p>
      </div>
      <div role="tablist" className="flex flex-wrap gap-1 border-b">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={clsx('-mb-px border-b-2 px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary', tab === t.id ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'all' ? <AllTenants onOpen={() => setTab('tenant')} /> : !activeTenant ? <NoTenantSelected /> : <TenantLicenses tenantId={activeTenant.id} />}
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={clsx('text-2xl font-semibold tabular-nums', tone)}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Findings({ findings, row }: { findings: LicenseFinding[]; row: LicenseSkuOverview }) {
  if (findings.length === 0) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {findings.map((f) => (
        <span key={f} className={clsx('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium', findingLabels[f].tone)}>
          {f === 'expiring' && row.daysToRenewal !== null
            ? `${row.kind === 'trial' ? 'Test endet' : 'Verlaengerung'} ${row.daysToRenewal <= 0 ? 'heute' : row.daysToRenewal === 1 ? 'morgen' : `in ${row.daysToRenewal} T.`}`
            : findingLabels[f].label}
        </span>
      ))}
    </span>
  );
}

function TenantLicenses({ tenantId }: { tenantId: string }) {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const [showFree, setShowFree] = useState(false);
  const query = useQuery({
    queryKey: ['licenses-overview', tenantId],
    queryFn: () => api.get<LicenseOverview>(`/tenants/${tenantId}/licenses/overview`),
    staleTime: 5 * 60 * 1000,
  });

  const refresh = async () => {
    setRefreshing(true);
    try {
      const fresh = await api.get<LicenseOverview>(`/tenants/${tenantId}/licenses/overview?refresh=1`);
      queryClient.setQueryData(['licenses-overview', tenantId], fresh);
    } finally {
      setRefreshing(false);
    }
  };

  const o = query.data;
  const skuNames = useMemo(() => new Map((o?.skus ?? []).map((s) => [s.skuId, s.displayName])), [o]);

  if (query.isLoading) return <LoadingTable rows={6} />;
  if (query.error) return <ErrorState error={query.error as Error} onRetry={query.refetch} />;
  if (!o) return null;
  if (o.skus.length === 0) return <EmptyState title="Keine Lizenzen" description="Dieser Tenant hat keine Lizenz-Abonnements." />;

  const rows = o.skus.filter((s) => showFree || !s.free);
  const freeCount = o.skus.filter((s) => s.free).length;

  const columns: ColumnDef<LicenseSkuOverview>[] = [
    {
      id: 'name',
      header: 'Lizenz',
      accessor: (r) => r.displayName,
      cell: (r) => (
        <span>
          <span className={clsx('font-medium', r.kind !== 'paid' && 'text-muted-foreground')}>{r.displayName}</span>
          {r.kind === 'free' && <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">kostenlos</span>}
          {r.displayName !== r.skuPartNumber && <span className="block font-mono text-[11px] text-muted-foreground">{r.skuPartNumber}</span>}
        </span>
      ),
    },
    { id: 'total', header: 'Gekauft', accessor: (r) => r.total, align: 'right' },
    { id: 'consumed', header: 'Vergeben', accessor: (r) => r.consumed, align: 'right', cell: (r) => <span className={clsx(r.consumed > r.total && 'font-medium text-destructive')}>{r.consumed}</span> },
    { id: 'available', header: 'Frei', accessor: (r) => r.available, align: 'right', cell: (r) => (r.kind === 'free' ? '—' : r.available) },
    { id: 'renewal', header: 'Verlaengerung / Ablauf', accessor: (r) => r.nextRenewalAt, sortValue: (r) => r.nextRenewalAt ?? '9999', cell: (r) => <span className={clsx(r.daysToRenewal !== null && r.daysToRenewal <= 30 && 'font-medium text-warning')}>{formatDate(r.nextRenewalAt)}</span> },
    { id: 'reclaim', header: 'Zurueckholbar', accessor: (r) => r.disabledUsers + (r.inactiveUsers ?? 0), align: 'right', cell: (r) => (r.kind !== 'paid' ? '—' : r.disabledUsers + (r.inactiveUsers ?? 0)) },
    { id: 'findings', header: 'Hinweise', accessor: (r) => r.findings.map((f) => findingLabels[f].label).join(', '), sortable: false, cell: (r) => <Findings findings={r.findings} row={r} /> },
  ];

  const issueColumns: ColumnDef<LicenseUserIssue>[] = [
    { id: 'user', header: 'Benutzer', accessor: (i) => i.displayName, cell: (i) => <Link href={`/users/${encodeURIComponent(i.userId)}`} className="font-medium text-primary hover:underline">{i.displayName || i.userPrincipalName}</Link> },
    { id: 'upn', header: 'Anmeldename', accessor: (i) => i.userPrincipalName, className: 'text-xs' },
    { id: 'kind', header: 'Grund', accessor: (i) => issueLabels[i.kind], filterOptions: Object.entries(issueLabels).map(([value, label]) => ({ value: label, label })), filterLabel: 'Grund' },
    { id: 'skus', header: 'Lizenzen', accessor: (i) => i.skuIds.map((id) => skuNames.get(id) ?? id).join(', ') },
    { id: 'signin', header: 'Letzte Anmeldung', accessor: (i) => i.lastSignInAt, sortValue: (i) => i.lastSignInAt ?? '', cell: (i) => formatDate(i.lastSignInAt) },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Gekauft" value={o.totals.purchased} hint="ohne Testversionen und kostenlose Angebote" />
        <Stat label="Vergeben" value={o.totals.assigned} />
        <Stat label="Frei" value={o.totals.unassigned} tone={o.totals.unassigned > 0 ? 'text-warning' : undefined} hint={o.totals.unassigned > 0 ? 'bezahlt, aber keinem Konto zugewiesen' : undefined} />
        <Stat label="Zurueckholbar" value={o.totals.reclaimable} tone={o.totals.reclaimable > 0 ? 'text-warning' : undefined} hint={`deaktiviert oder > ${o.inactiveDays} Tage inaktiv`} />
      </div>

      <div className="space-y-1 text-xs text-muted-foreground">
        {!o.subscriptionsAvailable && <p>Vertragsdaten (Verlaengerung, Testversion) nicht lesbar: der App fehlt Organization.Read.All oder der Consent ist nicht erneuert.</p>}
        {!o.signInDataAvailable && <p>Ohne Anmeldedaten (Entra ID P1 und AuditLog.Read.All) zaehlen nur deaktivierte Konten als zurueckholbar.</p>}
        {o.usersTruncated && <p>Sehr viele Benutzer: nur die ersten 5000 wurden ausgewertet.</p>}
      </div>

      <section className="space-y-2">
        <DataTable
          rows={rows}
          columns={columns}
          getRowId={(r) => r.skuId}
          storageKey="licenses-skus"
          exportFileName="lizenzen"
          searchPlaceholder="Lizenz suchen..."
          toolbar={
            <div className="flex items-center gap-3">
              {freeCount > 0 && (
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <input type="checkbox" checked={showFree} onChange={(e) => setShowFree(e.target.checked)} className="h-3.5 w-3.5" />
                  Kostenlose anzeigen ({freeCount})
                </label>
              )}
              <button onClick={refresh} disabled={refreshing} className="rounded-md border px-2.5 py-1 text-xs hover:bg-muted disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                {refreshing ? 'Lese neu...' : 'Aktualisieren'}
              </button>
            </div>
          }
        />
        <p className="text-xs text-muted-foreground">Stand {new Date(o.generatedAt).toLocaleString('de-DE')}. Verlaengerung/Ablauf: Datum, an dem das Abo ohne Verlaengerung in den naechsten Status wechselt.</p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Konten mit Handlungsbedarf</h2>
        {o.issues.length === 0 ? (
          <p className="text-sm text-muted-foreground">Keine Lizenzen an deaktivierten oder inaktiven Konten, keine Zuweisungsfehler.</p>
        ) : (
          <>
            <DataTable rows={o.issues} columns={issueColumns} getRowId={(i) => `${i.userId}-${i.kind}`} storageKey="licenses-issues" exportFileName="lizenzen-handlungsbedarf" searchPlaceholder="Benutzer suchen..." />
            {o.issuesTruncated && <p className="text-xs text-muted-foreground">Nur die ersten 500 Eintraege.</p>}
            <p className="text-xs text-muted-foreground">Lizenz entziehen: im Benutzer unter Lizenzen (als Job mit Vorschau). Zuweisungsfehler entstehen meist bei Gruppenlizenzen, wenn keine Lizenz mehr frei ist.</p>
          </>
        )}
      </section>
    </div>
  );
}

function AllTenants({ onOpen }: { onOpen: () => void }) {
  const query = useQuery({
    queryKey: ['licenses-all'],
    queryFn: () => api.get<{ items: LicenseTenantRow[]; generatedAt: string }>('/licenses'),
    staleTime: 5 * 60 * 1000,
  });
  const { tenants, setActiveTenantId } = useTenant();

  const columns: ColumnDef<LicenseTenantRow>[] = [
    {
      id: 'tenant',
      header: 'Kunde',
      accessor: (r) => r.tenantName,
      cell: (r) => {
        const tenant = tenants.find((t) => t.id === r.tenantId);
        return tenant ? (
          <button onClick={() => {
              setActiveTenantId(tenant.id);
              onOpen();
            }} className="font-medium text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">{r.tenantName}</button>
        ) : (
          <span className="font-medium">{r.tenantName}</span>
        );
      },
    },
    { id: 'purchased', header: 'Gekauft', accessor: (r) => r.purchased, align: 'right' },
    { id: 'assigned', header: 'Vergeben', accessor: (r) => r.assigned, align: 'right' },
    { id: 'unassigned', header: 'Frei', accessor: (r) => r.unassigned, align: 'right', cell: (r) => <span className={clsx(r.unassigned > 0 && 'text-warning')}>{r.unassigned}</span> },
    { id: 'reclaimable', header: 'Zurueckholbar', accessor: (r) => r.reclaimable, align: 'right', cell: (r) => <span className={clsx(r.reclaimable > 0 && 'text-warning')}>{r.reclaimable}</span> },
    { id: 'renewal', header: 'Naechste Verlaengerung', accessor: (r) => r.nextRenewalAt, sortValue: (r) => r.nextRenewalAt ?? '9999', cell: (r) => <span className={clsx(r.expiringSkus > 0 && 'font-medium text-warning')}>{formatDate(r.nextRenewalAt)}</span> },
    { id: 'problems', header: 'Probleme', accessor: (r) => (r.error ? -1 : r.problemSkus), align: 'right', cell: (r) => (r.error ? <span className="text-xs text-destructive" title={r.error}>nicht lesbar</span> : <span className={clsx(r.problemSkus > 0 && 'font-medium text-destructive')}>{r.problemSkus}</span>) },
  ];

  if (query.isLoading) return <LoadingTable rows={5} />;
  if (query.error) return <ErrorState error={query.error as Error} onRetry={query.refetch} />;
  const items = query.data?.items ?? [];
  if (items.length === 0) return <EmptyState title="Keine verbundenen Kunden" description="Sobald ein Tenant verbunden ist, erscheinen hier seine Lizenzen." />;
  const failed = items.filter((r) => r.error).length;

  return (
    <div className="space-y-2">
      {failed > 0 && <p className="text-sm text-warning">{failed} von {items.length} Kunden konnten nicht gelesen werden (Spalte Probleme).</p>}
      <DataTable rows={items} columns={columns} getRowId={(r) => r.tenantId} storageKey="licenses-all" exportFileName="lizenzen-kunden" searchPlaceholder="Kunde suchen..." />
      <p className="text-xs text-muted-foreground">Probleme: gesperrt, abgelaufen in Kulanz, mehr vergeben als gekauft oder Zuweisungsfehler. Ein Klick auf den Kunden wechselt in seine Ansicht.</p>
    </div>
  );
}

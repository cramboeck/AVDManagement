'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useTenant } from '@/hooks/use-tenant';
import { api } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { LoadingTable } from '@/components/ui/loading';
import { ErrorState } from '@/components/ui/error-state';
import { NoTenantSelected, EmptyState } from '@/components/ui/empty-state';
import { DataTable, type ColumnDef } from '@/components/ui/data-table';
import { CapabilityNotice } from '@/components/identity/capability-notice';
import { areaLabels, areaOrder, statusLabels, StatusBadge, formatDate, checkDot } from '@/components/standard/standard-labels';
import type {
  AdminAccountFact,
  CapabilityResult,
  DeviceInventory,
  EnterpriseAppFact,
  StandardAttestationStatus,
  StandardEvaluation,
  StandardMeasureResult,
  StandardMeasureStatus,
  StandardTenantRow,
} from '@zerostress/types';

type Tab = 'tenant' | 'all';

export default function StandardPage() {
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
        <h1 className="text-2xl font-semibold">Sicherheitsstandard</h1>
        <p className="text-sm text-muted-foreground">
          Basisanforderungen fuer kleine und mittlere Unternehmen (SEC-BASELINE-KMU). Was sich im Tenant pruefen laesst, prueft die Konsole selbst; alles andere wird je Kunde bestaetigt und laeuft nach der Gueltigkeit ab.
        </p>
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
      {tab === 'all' ? <AllTenants onOpen={() => setTab('tenant')} /> : !activeTenant ? <NoTenantSelected /> : <TenantStandard tenantId={activeTenant.id} tenantName={activeTenant.displayName} />}
    </div>
  );
}

function Score({ label, score, hint }: { label: string; score: StandardEvaluation['score']['basis']; hint: string }) {
  const tone = score.percent === null ? undefined : score.percent >= 90 ? 'text-success' : score.percent >= 60 ? 'text-warning' : 'text-destructive';
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={clsx('text-2xl font-semibold tabular-nums', tone)}>{score.percent === null ? '—' : `${score.percent} %`}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {score.fulfilled} erfuellt, {score.partial} teilweise, {score.open} offen{score.notApplicable > 0 ? `, ${score.notApplicable} trifft nicht zu` : ''} · {hint}
      </p>
    </div>
  );
}

type StatusFilter = 'all' | 'todo' | StandardMeasureStatus;

function TenantStandard({ tenantId, tenantName }: { tenantId: string; tenantName: string }) {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const [level, setLevel] = useState<'all' | 'basis' | 'erweitert'>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todo');
  const [editing, setEditing] = useState<StandardMeasureResult | null>(null);
  const key = ['standard', tenantId];
  const query = useQuery({ queryKey: key, queryFn: () => api.get<StandardEvaluation>(`/tenants/${tenantId}/standard`), staleTime: 5 * 60 * 1000 });

  const refresh = async () => {
    setRefreshing(true);
    try {
      queryClient.setQueryData(key, await api.get<StandardEvaluation>(`/tenants/${tenantId}/standard?refresh=1`));
    } finally {
      setRefreshing(false);
    }
  };

  const evaluation = query.data;
  const visible = useMemo(() => {
    if (!evaluation) return [];
    return evaluation.results.filter((r) => {
      if (level !== 'all' && r.measure.level !== level) return false;
      if (statusFilter === 'all') return true;
      if (statusFilter === 'todo') return r.status === 'open' || r.status === 'expired' || r.status === 'partial' || r.status === 'unknown' || r.expiresSoon;
      return r.status === statusFilter;
    });
  }, [evaluation, level, statusFilter]);

  if (query.isLoading) return <LoadingTable rows={8} />;
  if (query.error) return <ErrorState error={query.error as Error} onRetry={query.refetch} />;
  if (!evaluation) return null;

  const expiring = evaluation.results.filter((r) => r.expiresSoon).length;
  return (
    <div className="space-y-6">
      <div className="grid gap-3 md:grid-cols-3">
        <Score label="Basis" score={evaluation.score.basis} hint="sollte jedes Unternehmen erfuellen" />
        <Score label="Erweitert" score={evaluation.score.erweitert} hint="hoeheres Schutzniveau" />
        <div className="rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">Bestaetigungen</p>
          <p className={clsx('text-2xl font-semibold tabular-nums', expiring > 0 && 'text-warning')}>{expiring}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">laufen in 30 Tagen ab</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select value={level} onChange={(e) => setLevel(e.target.value as typeof level)} aria-label="Stufe" className="rounded-md border bg-background px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          <option value="all">Alle Stufen</option>
          <option value="basis">Basis</option>
          <option value="erweitert">Erweitert</option>
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} aria-label="Status" className="rounded-md border bg-background px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          <option value="todo">Handlungsbedarf</option>
          <option value="all">Alle Massnahmen</option>
          {(Object.keys(statusLabels) as StandardMeasureStatus[]).map((s) => (
            <option key={s} value={s}>
              {statusLabels[s].label}
            </option>
          ))}
        </select>
        <span className="text-xs text-muted-foreground">{visible.length} von {evaluation.results.length}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Registers tenantId={tenantId} tenantName={tenantName} />
          <Link href="/standard/report" className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            Bericht
          </Link>
          <button onClick={refresh} disabled={refreshing} className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            {refreshing ? 'Pruefe neu...' : 'Neu pruefen'}
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState title={statusFilter === 'todo' ? 'Kein Handlungsbedarf' : 'Keine Massnahmen'} description={statusFilter === 'todo' ? 'Alle Massnahmen dieser Auswahl sind erfuellt oder treffen nicht zu.' : 'Filter anpassen.'} />
      ) : (
        areaOrder
          .filter((area) => visible.some((r) => r.measure.area === area))
          .map((area) => (
            <section key={area} className="space-y-2">
              <h2 className="text-sm font-medium text-muted-foreground">{areaLabels[area]}</h2>
              <ul className="divide-y rounded-lg border">
                {visible
                  .filter((r) => r.measure.area === area)
                  .map((r) => (
                    <MeasureRow key={r.measure.id} result={r} onEdit={() => setEditing(r)} />
                  ))}
              </ul>
            </section>
          ))
      )}

      <p className="text-xs text-muted-foreground">
        Katalog {evaluation.catalog.id} Version {evaluation.catalog.version}. Checks vom {evaluation.checksGeneratedAt ? new Date(evaluation.checksGeneratedAt).toLocaleString('de-DE') : '—'}; Details unter{' '}
        <Link href="/security" className="underline">
          Sicherheit &gt; Best Practices
        </Link>
        .
      </p>

      {editing && <AttestationDialog tenantId={tenantId} result={editing} onClose={() => setEditing(null)} onSaved={() => queryClient.invalidateQueries({ queryKey: key })} />}
    </div>
  );
}

function MeasureRow({ result, onEdit }: { result: StandardMeasureResult; onEdit: () => void }) {
  const { measure, attestation } = result;
  const automatic = measure.checkIds.length > 0;
  // Bestaetigen nur, wo kein Check entscheidet (keine Checks oder Checks nicht pruefbar); "trifft nicht zu" immer
  const canConfirm = !automatic || result.status === 'unknown' || result.source === 'attestation';
  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-muted-foreground">{measure.id}</span>
          <span className="font-medium">{measure.title}</span>
          <StatusBadge status={result.status} />
          {measure.level === 'erweitert' && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">Erweitert</span>}
          {result.expiresSoon && <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] text-warning">laeuft bald ab</span>}
        </div>
        <p className="text-sm text-muted-foreground">{measure.description}</p>
        {result.checks.length > 0 && (
          <ul className="space-y-0.5 text-xs">
            {result.checks.map((c) => (
              <li key={c.id} className="flex items-start gap-2">
                <span className={clsx('mt-1 h-2 w-2 shrink-0 rounded-full', checkDot[c.status])} aria-hidden="true" />
                <span>
                  <span className="font-medium">{c.title}:</span> <span className="text-muted-foreground">{c.summary}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {automatic && result.checks.length === 0 && <p className="text-xs text-muted-foreground">Automatische Pruefung lief fuer diesen Kunden nicht (Quelle nicht verfuegbar).</p>}
        {attestation && (
          <p className="text-xs text-muted-foreground">
            {attestation.status === 'not-applicable' ? 'Trifft nicht zu' : 'Bestaetigt'} von {attestation.attestedByEmail} am {formatDate(attestation.attestedAt)}
            {attestation.validUntil && <> · gueltig bis {formatDate(attestation.validUntil)}</>}: {attestation.comment}
            {attestation.evidenceRef && <> · Nachweis: {attestation.evidenceRef}</>}
          </p>
        )}
        {!attestation && measure.hint && <p className="text-xs text-muted-foreground">Hinweis: {measure.hint}</p>}
      </div>
      <button onClick={onEdit} className="shrink-0 rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        {attestation ? 'Aendern' : canConfirm ? 'Bestaetigen' : 'Trifft nicht zu'}
      </button>
    </li>
  );
}

function defaultValidUntil(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

function AttestationDialog({ tenantId, result, onClose, onSaved }: { tenantId: string; result: StandardMeasureResult; onClose: () => void; onSaved: () => void }) {
  const existing = result.attestation;
  const automatic = result.measure.checkIds.length > 0;
  const confirmAllowed = !automatic || result.status === 'unknown' || result.source === 'attestation';
  const [status, setStatus] = useState<StandardAttestationStatus>(existing?.status ?? (confirmAllowed ? 'confirmed' : 'not-applicable'));
  const [comment, setComment] = useState(existing?.comment ?? '');
  const [evidenceRef, setEvidenceRef] = useState(existing?.evidenceRef ?? '');
  const [validUntil, setValidUntil] = useState(existing?.validUntil ? existing.validUntil.slice(0, 10) : status === 'confirmed' ? defaultValidUntil() : '');
  const first = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = useMutation({
    mutationFn: () =>
      api.put(`/tenants/${tenantId}/standard/attestations/${result.measure.id}`, {
        status,
        comment,
        evidenceRef: evidenceRef.trim() || null,
        validUntil: validUntil ? new Date(`${validUntil}T23:59:59Z`).toISOString() : null,
      }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/tenants/${tenantId}/standard/attestations/${result.measure.id}`),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const commentTooShort = status === 'not-applicable' ? comment.trim().length < 10 : comment.trim().length < 3;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="attest-title" className="w-full max-w-lg space-y-4 rounded-lg border bg-background p-5 shadow-lg" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 id="attest-title" className="font-medium">
            {result.measure.id} {result.measure.title}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">{result.measure.description}</p>
        </div>
        <fieldset className="space-y-1 text-sm">
          <legend className="sr-only">Art</legend>
          <label className={clsx('flex items-center gap-2', !confirmAllowed && 'opacity-50')}>
            <input type="radio" name="status" value="confirmed" checked={status === 'confirmed'} disabled={!confirmAllowed} onChange={() => setStatus('confirmed')} />
            Erfuellt (bestaetigt)
          </label>
          {!confirmAllowed && <p className="pl-6 text-xs text-muted-foreground">Diese Massnahme prueft die Konsole selbst; bestaetigen geht nur, wenn die Pruefung nicht moeglich ist.</p>}
          <label className="flex items-center gap-2">
            <input type="radio" name="status" value="not-applicable" checked={status === 'not-applicable'} onChange={() => setStatus('not-applicable')} />
            Trifft fuer diesen Kunden nicht zu
          </label>
        </fieldset>
        <label className="block space-y-1 text-sm">
          <span>{status === 'not-applicable' ? 'Begruendung (mindestens 10 Zeichen)' : 'Wie ist es umgesetzt?'}</span>
          <textarea ref={first} value={comment} onChange={(e) => setComment(e.target.value)} rows={3} className="w-full rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary" />
        </label>
        <label className="block space-y-1 text-sm">
          <span>Ablage des Nachweises (optional, z. B. Pfad im Kundenordner)</span>
          <input value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)} className="w-full rounded-md border bg-background px-3 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary" />
        </label>
        <label className="block space-y-1 text-sm">
          <span>Gueltig bis (leer = unbegrenzt)</span>
          <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="rounded-md border bg-background px-3 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary" />
        </label>
        {(save.error || remove.error) && <p className="text-sm text-destructive">{((save.error ?? remove.error) as Error).message}</p>}
        <div className="flex flex-wrap justify-between gap-2">
          <div>
            {existing && (
              <button onClick={() => remove.mutate()} disabled={remove.isPending} className="rounded-md border px-3 py-1.5 text-sm text-destructive hover:bg-destructive/5 disabled:opacity-50">
                Bestaetigung entfernen
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent">
              Abbrechen
            </button>
            <button onClick={() => save.mutate()} disabled={save.isPending || commentTooShort} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:opacity-90 disabled:opacity-50">
              {save.isPending ? 'Speichere...' : 'Speichern'}
            </button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Jede Aenderung steht mit Vorher und Nachher im Audit-Log.</p>
      </div>
    </div>
  );
}

function Registers({ tenantId, tenantName }: { tenantId: string; tenantName: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slug = tenantName.replace(/[^A-Za-z0-9.-]+/g, '-');
  const stamp = new Date().toISOString().slice(0, 10);

  const run = async (kind: 'admins' | 'apps' | 'devices') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'admins') {
        const r = await api.get<CapabilityResult<AdminAccountFact[]>>(`/tenants/${tenantId}/standard/registers/admins`);
        if (!r.available) throw new Error(r.missingPermission ? `Berechtigung fehlt: ${r.missingPermission}` : r.reason);
        downloadCsv(`${slug}-administratoren-${stamp}`, ['Anzeigename', 'Anmeldename', 'Rollen', 'Konto aktiv', 'Postfach-Lizenz', 'Anwendung'], r.data.map((a) => [a.displayName, a.userPrincipalName, a.roles.join(', '), a.accountEnabled, a.hasMailboxLicense, 'Microsoft 365 / Entra ID']));
      } else if (kind === 'apps') {
        const r = await api.get<CapabilityResult<EnterpriseAppFact[]>>(`/tenants/${tenantId}/standard/registers/apps`);
        if (!r.available) throw new Error(r.missingPermission ? `Berechtigung fehlt: ${r.missingPermission}` : r.reason);
        downloadCsv(`${slug}-anwendungen-${stamp}`, ['Anwendung', 'Herausgeber', 'Microsoft', 'Aktiv', 'Consent fuer alle Benutzer', 'Delegierte Berechtigungen'], r.data.map((a) => [a.displayName, a.publisher, a.microsoftFirstParty, a.enabled, a.consentForAllUsers, a.delegatedScopes.join(' ')]));
      } else {
        const r = await api.get<DeviceInventory>(`/tenants/${tenantId}/devices`);
        downloadCsv(`${slug}-geraete-${stamp}`, ['Geraet', 'Betriebssystem', 'Version', 'Benutzer', 'Intune', 'Defender', 'Verschluesselt', 'Zuletzt aktiv'], r.items.map((d) => [d.name, d.operatingSystem, d.osVersion, d.primaryUser, !!d.intune, !!d.defender, d.intune?.isEncrypted ?? null, d.lastActivityAt]));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">Register (CSV):</span>
      {(
        [
          ['admins', 'Admins'],
          ['apps', 'Anwendungen'],
          ['devices', 'Geraete'],
        ] as const
      ).map(([kind, label]) => (
        <button key={kind} onClick={() => run(kind)} disabled={busy !== null} className="rounded-md border px-2.5 py-1.5 text-sm hover:bg-accent disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {busy === kind ? '...' : label}
        </button>
      ))}
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}

function AllTenants({ onOpen }: { onOpen: () => void }) {
  const query = useQuery({ queryKey: ['standard-all'], queryFn: () => api.get<{ items: StandardTenantRow[] }>('/standard'), staleTime: 5 * 60 * 1000 });
  const { tenants, setActiveTenantId } = useTenant();
  const pct = (v: number | null) => (v === null ? '—' : `${v} %`);
  const tone = (v: number | null) => (v === null ? undefined : v >= 90 ? 'text-success' : v >= 60 ? 'text-warning' : 'text-destructive');

  const columns: ColumnDef<StandardTenantRow>[] = [
    {
      id: 'tenant',
      header: 'Kunde',
      accessor: (r) => r.tenantName,
      cell: (r) => {
        const tenant = tenants.find((t) => t.id === r.tenantId);
        return tenant ? (
          <button
            onClick={() => {
              setActiveTenantId(tenant.id);
              onOpen();
            }}
            className="font-medium text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {r.tenantName}
          </button>
        ) : (
          <span className="font-medium">{r.tenantName}</span>
        );
      },
    },
    { id: 'basis', header: 'Basis', accessor: (r) => r.basisPercent, align: 'right', cell: (r) => <span className={clsx('font-medium tabular-nums', tone(r.basisPercent))}>{pct(r.basisPercent)}</span> },
    { id: 'erweitert', header: 'Erweitert', accessor: (r) => r.erweitertPercent, align: 'right', cell: (r) => <span className={clsx('tabular-nums', tone(r.erweitertPercent))}>{pct(r.erweitertPercent)}</span> },
    { id: 'open', header: 'Offen (Basis)', accessor: (r) => r.openBasis, align: 'right' },
    { id: 'expiring', header: 'Laeuft ab', accessor: (r) => r.expiringSoon, align: 'right', cell: (r) => <span className={clsx(r.expiringSoon > 0 && 'text-warning')}>{r.expiringSoon}</span> },
    { id: 'expired', header: 'Abgelaufen', accessor: (r) => r.expired, align: 'right', cell: (r) => (r.error ? <span className="text-xs text-destructive" title={r.error}>nicht lesbar</span> : <span className={clsx(r.expired > 0 && 'text-destructive')}>{r.expired}</span>) },
  ];

  if (query.isLoading) return <LoadingTable rows={5} />;
  if (query.error) return <ErrorState error={query.error as Error} onRetry={query.refetch} />;
  const items = query.data?.items ?? [];
  if (items.length === 0) return <EmptyState title="Keine verbundenen Kunden" description="Sobald ein Tenant verbunden ist, erscheint hier sein Stand." />;
  const failed = items.filter((r) => r.error).length;
  return (
    <div className="space-y-2">
      {failed > 0 && <CapabilityNotice what={`den Stand von ${failed} Kunden`} reason="error" missingPermission={null} detail={items.find((r) => r.error)?.error ?? null} compact />}
      <DataTable rows={items} columns={columns} getRowId={(r) => r.tenantId} storageKey="standard-all" exportFileName="sicherheitsstandard-kunden" searchPlaceholder="Kunde suchen..." />
      <p className="text-xs text-muted-foreground">Sortiert nach Handlungsbedarf. Die erste Ansicht je Kunde dauert, weil alle Pruefungen laufen; danach 15 Minuten aus dem Zwischenspeicher.</p>
    </div>
  );
}

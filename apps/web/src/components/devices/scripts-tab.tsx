'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useJobs } from '@/hooks/use-jobs';
import { api } from '@/lib/api';
import { LoadingTable } from '@/components/ui/loading';
import { ErrorState } from '@/components/ui/error-state';
import { CapabilityNotice } from '@/components/identity/capability-notice';
import { JobActionDialog } from '@/components/jobs/job-action-dialog';
import { formatDateTime } from '@/components/identity/sign-in-table';
import { DataTable, type ColumnDef } from '@/components/ui/data-table';
import Link from 'next/link';
import { SealedResult, entraObjectIdFromSid } from '@/components/devices/sealed-result';
import type { Device, Job, ScriptCategory, ScriptLibraryStatus, ScriptRunResult, TenantScriptStatus, TenantScriptState } from '@zerostress/types';

const stateLabels: Record<TenantScriptState, { label: string; className: string }> = {
  'in-sync': { label: 'Im Tenant aktuell', className: 'bg-success/10 text-success' },
  outdated: { label: 'Wird beim naechsten Lauf aktualisiert', className: 'bg-warning/10 text-warning' },
  missing: { label: 'Wird beim ersten Lauf angelegt', className: 'bg-muted text-muted-foreground' },
};

const categoryLabels: Record<ScriptCategory, string> = {
  updates: 'Windows-Updates',
  software: 'Software',
  system: 'System und Netzwerk',
  security: 'Sicherheit',
  hardware: 'Hardware',
};
const categoryOrder: ScriptCategory[] = ['updates', 'software', 'system', 'security', 'hardware'];

// Phase eines Laufs, wie sie der Admin versteht
type RunPhase = 'approval' | 'queued' | 'waiting-device' | 'done' | 'failed' | 'cancelled';

function runPhase(job: Job): RunPhase {
  switch (job.status) {
    case 'pending_approval':
    case 'pending_second_approval':
      return 'approval';
    case 'queued':
      return 'queued';
    case 'running':
      return 'waiting-device';
    case 'completed':
      return 'done';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'failed';
  }
}

const phaseLabels: Record<RunPhase, { label: string; className: string }> = {
  approval: { label: 'Wartet auf Freigabe', className: 'bg-warning/10 text-warning' },
  queued: { label: 'In Warteschlange', className: 'bg-muted text-muted-foreground' },
  'waiting-device': { label: 'Wartet auf das Geraet', className: 'bg-primary/10 text-primary' },
  done: { label: 'Fertig', className: 'bg-success/10 text-success' },
  failed: { label: 'Fehlgeschlagen', className: 'bg-destructive/10 text-destructive' },
  cancelled: { label: 'Abgebrochen', className: 'bg-muted text-muted-foreground' },
};

function minutesSince(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 60_000)) : null;
}

function durationText(job: Job): string {
  const start = Date.parse(job.startedAt ?? job.createdAt);
  const end = job.completedAt ? Date.parse(job.completedAt) : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '—';
  const s = Math.max(0, Math.round((end - start) / 1000));
  return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`;
}

function PhaseBadge({ job }: { job: Job }) {
  const phase = phaseLabels[runPhase(job)];
  return <span className={clsx('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium', phase.className)}>{phase.label}</span>;
}

export function ScriptsTab({ tenantId, device }: { tenantId: string; device: Device }) {
  const queryClient = useQueryClient();
  const [running, setRunning] = useState<TenantScriptStatus | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const managedDeviceId = device.intune?.managedDeviceId ?? null;

  const scriptsQuery = useQuery({
    queryKey: ['scripts', tenantId],
    queryFn: () => api.get<ScriptLibraryStatus>(`/tenants/${tenantId}/scripts`),
    staleTime: 5 * 60 * 1000,
  });

  const jobsQuery = useJobs(tenantId, { type: 'device.run-script', managedDeviceId: managedDeviceId ?? undefined, limit: 100 }, { enabled: !!managedDeviceId });
  const runs = useMemo(
    () => (jobsQuery.data?.items ?? []).filter((j) => j.type === 'device.run-script' && j.payload.managedDeviceId === managedDeviceId),
    [jobsQuery.data, managedDeviceId]
  );

  if (!managedDeviceId) {
    return (
      <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
        Skripte laufen ueber Intune Remediations. Dieses Geraet ist nicht in Intune verwaltet, daher gibt es hier keine Ausfuehrung.
      </p>
    );
  }
  if (scriptsQuery.isLoading) return <LoadingTable rows={3} />;
  if (scriptsQuery.error) return <ErrorState error={scriptsQuery.error as Error} onRetry={scriptsQuery.refetch} />;
  const status = scriptsQuery.data;
  if (!status) return null;
  if (!status.available) {
    return <CapabilityNotice what="die Skriptbibliothek (Intune Remediations)" reason={status.reason} missingPermission={status.missingPermission} detail={status.detail} />;
  }

  const scripts = status.data;
  const byId = new Map(scripts.map((s) => [s.id, s]));
  const selectedRun = runs.find((r) => r.id === selectedRunId) ?? null;
  const lastSync = minutesSince(device.intune?.lastSyncAt ?? null);
  const active = runs.filter((r) => ['pending_approval', 'pending_second_approval', 'queued', 'running'].includes(r.status)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">
          Skripte aus der Bibliothek der Konsole, ausgefuehrt als SYSTEM ueber Intune Remediations. Kein Freitext; Version und Pruefsumme jedes Laufs stehen im
          Audit. Das Ergebnis kommt, sobald sich das Geraet bei Intune meldet.
        </p>
        <dl className="flex gap-4 text-xs">
          <div>
            <dt className="text-muted-foreground">Letzter Check-in</dt>
            <dd className={clsx('font-medium', lastSync !== null && lastSync > 24 * 60 && 'text-warning')}>{lastSync === null ? 'unbekannt' : lastSync < 60 ? `vor ${lastSync} min` : `vor ${Math.round(lastSync / 60)} h`}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Aktive Laeufe</dt>
            <dd className="font-medium">{active}</dd>
          </div>
        </dl>
      </div>

      {categoryOrder
        .filter((cat) => scripts.some((s) => s.category === cat))
        .map((cat) => (
          <section key={cat} className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">{categoryLabels[cat]}</h2>
            <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
              {scripts
                .filter((s) => s.category === cat)
                .map((script) => (
                  <ScriptCard
                    key={script.id}
                    script={script}
                    latest={runs.find((j) => j.payload.scriptId === script.id) ?? null}
                    tenantId={tenantId}
                    managedDeviceId={managedDeviceId}
                    onRun={() => setRunning(script)}
                    onOpenRun={(id) => setSelectedRunId(id)}
                  />
                ))}
            </div>
          </section>
        ))}

      <section className="space-y-2">
        <h2 className="font-medium">Verlauf auf diesem Geraet</h2>
        {jobsQuery.isLoading ? (
          <LoadingTable rows={3} />
        ) : jobsQuery.error ? (
          <ErrorState error={jobsQuery.error as Error} onRetry={jobsQuery.refetch} />
        ) : runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">Noch keine Laeufe auf diesem Geraet.</p>
        ) : (
          <RunHistory runs={runs} scripts={byId} selectedId={selectedRunId} onSelect={setSelectedRunId} />
        )}
        {selectedRun && (
          <RunDetail
            job={selectedRun}
            script={byId.get(selectedRun.payload.scriptId as TenantScriptStatus['id']) ?? null}
            previous={runs.find((r) => r.payload.scriptId === selectedRun.payload.scriptId && r.status === 'completed' && Date.parse(r.createdAt) < Date.parse(selectedRun.createdAt)) ?? null}
            tenantId={tenantId}
            lastSyncAt={device.intune?.lastSyncAt ?? null}
            onClose={() => setSelectedRunId(null)}
          />
        )}
      </section>

      {running && (
        <JobActionDialog
          title={`${running.displayName} ausfuehren`}
          description={`Auf ${device.name}. Version ${running.version}. Ueblich etwa ${Math.max(1, Math.round(running.expectedDurationSeconds / 60))} min, sobald sich das Geraet meldet.`}
          confirmLabel="Skript starten"
          createJob={() =>
            api.post<Job>(`/tenants/${tenantId}/jobs/run-script`, {
              managedDeviceId,
              deviceName: device.name,
              scriptId: running.id,
            })
          }
          renderResult={(job) => <ScriptResultView result={job.result as unknown as ScriptRunResult | null} error={job.error} />}
          onClose={() => setRunning(null)}
          onCompleted={() => {
            queryClient.invalidateQueries({ queryKey: ['jobs', tenantId] });
            queryClient.invalidateQueries({ queryKey: ['scripts', tenantId] });
          }}
        />
      )}
    </div>
  );
}

function ScriptCard({
  script,
  latest,
  tenantId,
  managedDeviceId,
  onRun,
  onOpenRun,
}: {
  script: TenantScriptStatus;
  latest: Job | null;
  tenantId: string;
  managedDeviceId: string;
  onRun: () => void;
  onOpenRun: (id: string) => void;
}) {
  const state = stateLabels[script.tenantState];
  return (
    <article className="flex flex-col rounded-lg border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-medium">{script.displayName}</h3>
          <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground" title={script.description}>
            {script.description}
          </p>
        </div>
        <button onClick={onRun} className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
          Ausfuehren
        </button>
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        {script.hasRemediation ? <span className="rounded-full bg-warning/10 px-2 py-0.5 text-warning">Veraendert das Geraet</span> : <span className="rounded-full bg-muted px-2 py-0.5">Nur lesend</span>}
        {script.containsPersonalData && <span className="rounded-full bg-muted px-2 py-0.5">Personenbezogen, verschluesselt</span>}
        <span className="rounded-full bg-muted px-2 py-0.5">ca. {Math.max(1, Math.round(script.expectedDurationSeconds / 60))} min</span>
        <span className={clsx('rounded-full px-2 py-0.5', state.className)}>{state.label}</span>
        <span className="font-mono" title={`SHA-256 ${script.hash}`}>
          v{script.version} · {script.hash.slice(0, 8)}
        </span>
      </p>
      <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2 text-xs">
        {latest ? (
          <button onClick={() => onOpenRun(latest.id)} className="flex min-w-0 items-center gap-2 text-left hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            <PhaseBadge job={latest} />
            <span className="truncate text-muted-foreground">
              {latest.status === 'completed' || latest.status === 'failed' ? resultHeadline(latest) : formatDateTime(latest.createdAt)}
            </span>
          </button>
        ) : (
          <span className="text-muted-foreground">Noch nie auf diesem Geraet gelaufen</span>
        )}
        {script.tenantScriptId && <IntuneStateButton tenantId={tenantId} scriptId={script.id} managedDeviceId={managedDeviceId} />}
      </div>
    </article>
  );
}

function RunHistory({ runs, scripts, selectedId, onSelect }: { runs: Job[]; scripts: Map<string, TenantScriptStatus>; selectedId: string | null; onSelect: (id: string) => void }) {
  const columns: ColumnDef<Job>[] = [
    { id: 'time', header: 'Gestartet', accessor: (j) => j.createdAt, cell: (j) => formatDateTime(j.createdAt) },
    { id: 'script', header: 'Skript', accessor: (j) => scripts.get(String(j.payload.scriptId))?.displayName ?? String(j.payload.scriptId) },
    {
      id: 'status',
      header: 'Status',
      accessor: (j) => phaseLabels[runPhase(j)].label,
      filterOptions: Object.values(phaseLabels).map((p) => ({ value: p.label, label: p.label })),
      filterLabel: 'Status',
      cell: (j) => <PhaseBadge job={j} />,
    },
    { id: 'duration', header: 'Dauer', accessor: (j) => durationText(j), sortable: false, align: 'right' },
    { id: 'by', header: 'Von', accessor: (j) => j.createdByEmail, className: 'text-xs' },
    { id: 'result', header: 'Ergebnis', accessor: (j) => (j.status === 'completed' || j.status === 'failed' ? resultHeadline(j) : ''), sortable: false },
  ];
  return (
    <DataTable
      rows={runs}
      columns={columns}
      getRowId={(j) => j.id}
      storageKey="device-script-runs"
      initialSort={{ columnId: 'time', direction: 'desc' }}
      initialPageSize={10}
      searchPlaceholder="Skript, Ergebnis..."
      onRowClick={(j) => onSelect(j.id)}
      rowClassName={(j) => (j.id === selectedId ? 'bg-accent' : undefined)}
      dense
    />
  );
}

type DetailTab = 'result' | 'raw' | 'timeline' | 'compare';

function RunDetail({ job, script, previous, tenantId, lastSyncAt, onClose }: { job: Job; script: TenantScriptStatus | null; previous: Job | null; tenantId: string; lastSyncAt: string | null; onClose: () => void }) {
  const [tab, setTab] = useState<DetailTab>('result');
  const ref = useRef<HTMLDivElement>(null);
  const result = job.result as unknown as ScriptRunResult | null;
  // Beim Oeffnen (auch aus einer Karte weiter oben) in den sichtbaren Bereich holen
  useEffect(() => {
    setTab('result');
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [job.id]);
  const finished = job.status === 'completed' || job.status === 'failed';
  const sealed = result?.sealed === true;
  const tabs: Array<{ id: DetailTab; label: string; disabled?: boolean }> = [
    { id: 'result', label: 'Ergebnis' },
    { id: 'raw', label: 'Rohausgabe', disabled: !finished || sealed },
    { id: 'timeline', label: 'Ablauf' },
    { id: 'compare', label: 'Vergleich', disabled: !finished || sealed || !previous },
  ];

  return (
    <div ref={ref} className="rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate font-medium">{script?.displayName ?? String(job.payload.scriptId)}</h3>
          <PhaseBadge job={job} />
          <span className="text-xs text-muted-foreground">
            {formatDateTime(job.createdAt)} · {job.createdByEmail}
          </span>
        </div>
        <button onClick={onClose} className="rounded-md border px-2 py-1 text-xs hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          Schliessen
        </button>
      </div>
      <div role="tablist" className="flex gap-1 border-b px-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            disabled={t.disabled}
            onClick={() => setTab(t.id)}
            className={clsx('-mb-px border-b-2 px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40', tab === t.id ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="p-4">
        {tab === 'result' &&
          (!finished ? (
            <WaitingInfo job={job} script={script} lastSyncAt={lastSyncAt} />
          ) : sealed ? (
            <SealedResult tenantId={tenantId} jobId={job.id} result={result as ScriptRunResult} render={(r) => <ScriptResultView result={r} error={job.error} />} />
          ) : (
            <ScriptResultView result={result} error={job.error} />
          ))}
        {tab === 'raw' && <RawOutput job={job} result={result} />}
        {tab === 'timeline' && <Timeline job={job} result={result} />}
        {tab === 'compare' && previous && <CompareRuns current={result} previous={previous} />}
      </div>
    </div>
  );
}

function WaitingInfo({ job, script, lastSyncAt }: { job: Job; script: TenantScriptStatus | null; lastSyncAt: string | null }) {
  const phase = runPhase(job);
  const waited = minutesSince(job.startedAt ?? job.createdAt) ?? 0;
  const expected = script ? Math.max(1, Math.round(script.expectedDurationSeconds / 60)) : null;
  const lastSync = minutesSince(lastSyncAt);
  if (phase === 'approval') return <p className="text-sm">Der Lauf wartet auf eine Freigabe unter Jobs.</p>;
  if (phase === 'queued') return <p className="text-sm">Der Lauf steht in der Warteschlange und startet gleich.</p>;
  if (phase === 'cancelled') return <p className="text-sm text-muted-foreground">Der Lauf wurde abgebrochen.</p>;
  return (
    <div className="space-y-2 text-sm">
      <p>
        An Intune uebergeben, das Geraet holt das Skript beim naechsten Kontakt ab. Wartet seit {waited} min{expected !== null && <> (ueblich etwa {expected} min)</>}.
      </p>
      {lastSync !== null && lastSync > 60 && (
        <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2">
          Das Geraet hat sich zuletzt vor {lastSync < 24 * 60 ? `${Math.round(lastSync / 60)} h` : `${Math.round(lastSync / 1440)} Tagen`} bei Intune gemeldet. Ist es aus oder offline, kommt das Ergebnis erst
          danach.
        </p>
      )}
    </div>
  );
}

function RawOutput({ job, result }: { job: Job; result: ScriptRunResult | null }) {
  const [copied, setCopied] = useState(false);
  const text = result?.outputJson ? JSON.stringify(result.outputJson, null, 2) : (result?.output ?? job.error ?? '');
  const isJson = !!result?.outputJson;
  const download = () => {
    const blob = new Blob([text], { type: isJson ? 'application/json' : 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${String(job.payload.scriptId)}-${job.id.slice(0, 8)}.${isJson ? 'json' : 'txt'}`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  if (!text) return <p className="text-sm text-muted-foreground">Keine Ausgabe.</p>;
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button onClick={copy} className="rounded-md border px-2.5 py-1 text-xs hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {copied ? 'Kopiert' : 'Kopieren'}
        </button>
        <button onClick={download} className="rounded-md border px-2.5 py-1 text-xs hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          Herunterladen
        </button>
      </div>
      {(result?.detectionError || result?.remediationError) && (
        <pre className="overflow-x-auto rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">{[result.detectionError, result.remediationError].filter(Boolean).join('\n')}</pre>
      )}
      <pre className="max-h-[28rem] overflow-auto rounded-md bg-muted p-3 text-xs">{text}</pre>
    </div>
  );
}

function Timeline({ job, result }: { job: Job; result: ScriptRunResult | null }) {
  const steps: Array<{ label: string; at: string | null | undefined; hint?: string }> = [
    { label: 'Angefordert', at: job.createdAt, hint: job.createdByEmail },
    ...(job.approvals ?? []).map((a) => ({ label: 'Freigegeben', at: a.at, hint: a.email })),
    { label: 'Gestartet', at: job.startedAt },
    { label: 'An Intune uebergeben', at: result?.requestedAt },
    { label: 'Geraet hat gemeldet', at: result?.deviceReportedAt },
    { label: 'In Graph sichtbar', at: result?.observedAt, hint: 'Verzug der Intune-Berichte' },
    { label: job.status === 'failed' ? 'Fehlgeschlagen' : 'Abgeschlossen', at: job.completedAt },
  ];
  return (
    <ol className="space-y-2 text-sm">
      {steps.map((s, i) => (
        <li key={`${s.label}-${i}`} className="flex gap-3">
          <span className={clsx('mt-1.5 h-2 w-2 shrink-0 rounded-full', s.at ? 'bg-primary' : 'bg-muted-foreground/30')} />
          <span className="w-44 shrink-0">{s.label}</span>
          <span className={clsx('tabular-nums', !s.at && 'text-muted-foreground')}>{s.at ? formatDateTime(s.at) : 'noch nicht'}</span>
          {s.hint && s.at && <span className="truncate text-xs text-muted-foreground">{s.hint}</span>}
        </li>
      ))}
      {result?.possiblyStale && <li className="text-xs text-warning">Wartezeit abgelaufen: gezeigt wird der letzte bekannte Zustand, er kann von einem frueheren Lauf stammen.</li>}
    </ol>
  );
}

// Flache Pfade fuer den Vergleich zweier Ergebnisse ("adapters.0.ipv4" -> Wert)
function flatten(value: unknown, prefix = '', out: Map<string, string> = new Map()): Map<string, string> {
  if (value !== null && typeof value === 'object') {
    const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value as Record<string, unknown>);
    for (const [k, v] of entries) flatten(v, prefix ? `${prefix}.${k}` : k, out);
    if (entries.length === 0 && prefix) out.set(prefix, Array.isArray(value) ? '[]' : '{}');
  } else if (prefix) {
    out.set(prefix, value === null || value === undefined ? '—' : String(value));
  }
  return out;
}

// Zeitangaben aendern sich bei jedem Lauf und sind kein inhaltlicher Unterschied
const VOLATILE = /(time|date|at|uptime|generated|timestamp)$/i;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function isVolatile(key: string, before: string | undefined, after: string | undefined): boolean {
  if (VOLATILE.test(key.split('.').pop() ?? '')) return true;
  // Feld mit Zeitstempel in beiden Laeufen (z. B. lastSearch)
  return before !== undefined && after !== undefined && ISO_TIME.test(before) && ISO_TIME.test(after);
}

function CompareRuns({ current, previous }: { current: ScriptRunResult | null; previous: Job }) {
  const prev = previous.result as unknown as ScriptRunResult | null;
  if (!current?.outputJson || !prev?.outputJson) return <p className="text-sm text-muted-foreground">Vergleich nur fuer strukturierte Ergebnisse.</p>;
  const a = flatten(prev.outputJson);
  const b = flatten(current.outputJson);
  const keys = Array.from(new Set([...a.keys(), ...b.keys()])).filter((k) => !isVolatile(k, a.get(k), b.get(k)));
  const changes = keys.filter((k) => a.get(k) !== b.get(k)).sort();
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-muted-foreground">Gegenueber dem Lauf vom {formatDateTime(previous.createdAt)}. Zeitangaben sind ausgenommen.</p>
      {changes.length === 0 ? (
        <p>Keine inhaltlichen Aenderungen.</p>
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-1 pr-3 font-normal">Feld</th>
              <th className="py-1 pr-3 font-normal">Vorher</th>
              <th className="py-1 font-normal">Jetzt</th>
            </tr>
          </thead>
          <tbody>
            {changes.slice(0, 200).map((k) => (
              <tr key={k} className="border-b last:border-0">
                <td className="py-1 pr-3 font-mono">{k}</td>
                <td className={clsx('py-1 pr-3', !a.has(k) && 'text-muted-foreground')}>{a.get(k) ?? 'neu'}</td>
                <td className={clsx('py-1', !b.has(k) && 'text-muted-foreground')}>{b.get(k) ?? 'entfernt'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {changes.length > 200 && <p className="text-xs text-muted-foreground">Nur die ersten 200 Aenderungen.</p>}
    </div>
  );
}

/** Beliebiges Ergebnis als Schluessel/Wert-Tabelle statt rohem JSON. */
function KeyValueView({ data }: { data: Record<string, unknown> }) {
  const rows = Array.from(flatten(data).entries()).filter(([k]) => k !== 'schema');
  return (
    <table className="w-full text-xs">
      <tbody>
        {rows.slice(0, 300).map(([k, v]) => (
          <tr key={k} className="border-b last:border-0">
            <td className="py-1 pr-3 align-top font-mono text-muted-foreground">{k}</td>
            <td className="py-1 break-all">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface IntuneStateResponse {
  available: boolean;
  data?: { tenantScriptId: string | null; state: Record<string, unknown> | null };
}

// Diagnose ohne Wartezeit: was Intune fuer dieses Skript auf diesem Geraet gerade meldet
function IntuneStateButton({ tenantId, scriptId, managedDeviceId }: { tenantId: string; scriptId: string; managedDeviceId: string }) {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ['script-state', tenantId, scriptId, managedDeviceId],
    queryFn: () => api.get<IntuneStateResponse>(`/tenants/${tenantId}/scripts/${scriptId}/state?managedDeviceId=${encodeURIComponent(managedDeviceId)}`),
    enabled: open,
    staleTime: 0,
  });
  return (
    <>
      <button
        onClick={() => {
          setOpen(true);
          if (open) void query.refetch();
        }}
        className="shrink-0 text-muted-foreground hover:text-foreground hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        title="Zeigt den aktuellen Zustand laut Intune, ohne einen Lauf zu starten"
      >
        Intune-Zustand
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setOpen(false)}>
          <div className="max-h-[80vh] w-full max-w-2xl overflow-auto rounded-lg border bg-background p-4 shadow-lg" role="dialog" aria-modal="true" aria-label="Zustand laut Intune" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-medium">Zustand laut Intune</h3>
              <button onClick={() => setOpen(false)} autoFocus className="rounded-md border px-2 py-1 text-xs hover:bg-accent">
                Schliessen
              </button>
            </div>
            {query.isFetching && <LoadingTable rows={2} />}
            {query.error && <p className="text-sm text-destructive">{(query.error as Error).message}</p>}
            {query.data && !query.isFetching &&
              (query.data.data?.state ? (
                <KeyValueView data={query.data.data.state} />
              ) : (
                <p className="text-sm text-muted-foreground">Intune meldet fuer dieses Skript auf diesem Geraet noch keinen Zustand.</p>
              ))}
          </div>
        </div>
      )}
    </>
  );
}

function resultHeadline(job: Job): string {
  const result = job.result as unknown as ScriptRunResult | null;
  const json = result?.outputJson;
  if (result?.sealed) return result.purged ? 'Klartext nach 30 Tagen geloescht' : 'Personenbezogen, verschluesselt gespeichert';
  if (!json) return job.status === 'failed' ? (job.error ?? 'fehlgeschlagen') : 'Ergebnis vorhanden';
  switch (json.schema) {
    case 'zsc.update-status/1':
    case 'zsc.update-scan/1':
      return `${text(json.pendingCount)} ausstehende Updates${json.rebootRequired === true ? ', Neustart erforderlich' : ''}`;
    case 'zsc.winget-updates/1':
      return `${text(json.updateCount)} Software-Updates verfuegbar`;
    case 'zsc.system-info/1':
      return `${text(json.os)}, ${text(json.uptimeHours)} h Laufzeit${json.rebootRequired === true ? ', Neustart erforderlich' : ''}`;
    case 'zsc.network-info/1':
      return `${Array.isArray(json.adapters) ? json.adapters.length : 0} aktive Adapter, Domaene ${text(json.domain)}`;
    case 'zsc.storage-info/1':
      return `${Array.isArray(json.volumes) ? json.volumes.length : 0} Laufwerke, ${Array.isArray(json.disks) ? json.disks.length : 0} Datentraeger`;
    case 'zsc.local-admins/1':
      return `${text(json.memberCount)} Mitglieder in Administratoren`;
    case 'zsc.battery-info/1': {
      const list = Array.isArray(json.batteries) ? json.batteries.map(asRecord).filter((b): b is Record<string, unknown> => b !== null) : [];
      if (json.hasBattery !== true || list.length === 0) return 'Kein Akku verbaut';
      return list.map((b) => `${text(b.healthPercent)} % Gesundheit, ${text(b.cycleCount)} Zyklen`).join(' · ');
    }
    default:
      return 'Ergebnis vorhanden';
  }
}

const KNOWN_SCHEMAS = new Set(['zsc.update-status/1', 'zsc.update-scan/1', 'zsc.system-info/1', 'zsc.winget-updates/1', 'zsc.winget-inventory/1', 'zsc.winget-install/1', 'zsc.app-uninstall/1', 'zsc.restart-prompt/1', 'zsc.monitor/1', 'zsc.network-info/1', 'zsc.storage-info/1', 'zsc.local-admins/1', 'zsc.battery-info/1', 'zsc.hardening/1']);

export interface WingetUpdate {
  name: string;
  id: string;
  installed: string;
  available: string;
}

// Updates aus einem winget-Lauf, fuer die Software-Tabelle
export function wingetUpdatesFrom(result: ScriptRunResult | null): WingetUpdate[] {
  const json = result?.outputJson;
  if (!json || json.schema !== 'zsc.winget-updates/1' || !Array.isArray(json.updates)) return [];
  return json.updates
    .map(asRecord)
    .filter((u): u is Record<string, unknown> => u !== null)
    .map((u) => ({ name: text(u.name), id: text(u.id), installed: text(u.installed), available: text(u.available) }));
}

// Paket-Ids aus einem winget-Inventarlauf (kompakte Liste, ; getrennt)
export function wingetInventoryFrom(result: ScriptRunResult | null): { ids: string[]; truncated: boolean } {
  const json = result?.outputJson;
  if (!json || json.schema !== 'zsc.winget-inventory/1') return { ids: [], truncated: false };
  const ids = typeof json.ids === 'string' ? json.ids.split(';').map((x) => x.trim()).filter(Boolean) : [];
  return { ids, truncated: json.truncated === true };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function yesNo(value: unknown): string {
  if (value === true) return 'Ja';
  if (value === false) return 'Nein';
  return '—';
}

function text(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

function dateText(value: unknown): string {
  return typeof value === 'string' && value ? formatDateTime(value) : '—';
}

// PowerShell 5.1 macht aus einem Ein-Element-Array einen String
function idList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((x): x is string => typeof x === 'string');
  return typeof value === 'string' && value ? [value] : [];
}

function HardeningResult({ data }: { data: Record<string, unknown> }) {
  const failed = idList(data.failed);
  const notApplicable = idList(data.notApplicable);
  const unreadable = idList(data.unreadable);
  const groups: Array<[string, string[], string]> = [
    ['Nicht erfuellt', failed, 'text-destructive'],
    ['Nicht zutreffend', notApplicable, 'text-muted-foreground'],
    ['Nicht lesbar', unreadable, 'text-warning'],
  ];
  return (
    <div className="space-y-2 text-sm">
      <p>
        {text(data.passed)} Kontrollen erfuellt, {failed.length} offen · Build {text(data.osBuild)}
      </p>
      {groups
        .filter(([, ids]) => ids.length > 0)
        .map(([label, ids, tone]) => (
          <div key={label}>
            <div className="text-xs text-muted-foreground">{label}</div>
            <ul className={clsx('flex flex-wrap gap-1.5 font-mono text-xs', tone)}>
              {ids.map((id) => (
                <li key={id} className="rounded border px-1.5 py-0.5">
                  {id}
                </li>
              ))}
            </ul>
          </div>
        ))}
      <p className="text-xs text-muted-foreground">Titel, Empfehlungen und der Vergleich ueber alle Geraete stehen unter Sicherheit &gt; Baselines.</p>
    </div>
  );
}

export function ScriptResultView({ result, error }: { result: ScriptRunResult | null; error: string | null }) {
  if (!result) {
    return error ? <p className="text-sm text-destructive">{error}</p> : <p className="text-sm text-muted-foreground">Kein Ergebnis.</p>;
  }
  const json = result.outputJson;
  const schema = typeof json?.schema === 'string' ? json.schema : null;

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Vom Geraet gemeldet {dateText(result.deviceReportedAt)} · Erkennung {result.detectionState}
        {result.remediationState !== 'skipped' && result.remediationState !== 'unknown' && <> · Behebung {result.remediationState}</>}
      </p>
      <TimingChain result={result} />
      {result.possiblyStale && (
        <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm">
          Das Geraet hat innerhalb der Wartezeit nichts Neues gemeldet. Gezeigt wird der letzte Zustand, den Intune fuer dieses Skript kennt; er kann von
          einem frueheren Lauf stammen.
        </p>
      )}
      {(result.detectionError || result.remediationError) && (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{result.remediationError || result.detectionError}</p>
      )}
      {!json && result.output && <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{result.output}</pre>}
      {json && (schema === 'zsc.update-status/1' || schema === 'zsc.update-scan/1') && <UpdateResult data={json} />}
      {json && schema === 'zsc.system-info/1' && <SystemInfoResult data={json} />}
      {json && schema === 'zsc.winget-updates/1' && <WingetResult data={json} />}
      {json && schema === 'zsc.winget-install/1' && <WingetInstallResult data={json} />}
      {json && schema === 'zsc.winget-inventory/1' && <WingetInventoryResult data={json} />}
      {json && schema === 'zsc.app-uninstall/1' && <AppUninstallResult data={json} />}
      {json && schema === 'zsc.monitor/1' && <KeyValueView data={json} />}
      {json && schema === 'zsc.network-info/1' && <NetworkInfoResult data={json} />}
      {json && schema === 'zsc.storage-info/1' && <StorageInfoResult data={json} />}
      {json && schema === 'zsc.local-admins/1' && <LocalAdminsResult data={json} />}
      {json && schema === 'zsc.battery-info/1' && <BatteryResult data={json} />}
      {json && schema === 'zsc.hardening/1' && <HardeningResult data={json} />}
      {json && !KNOWN_SCHEMAS.has(schema ?? '') && <KeyValueView data={json} />}
    </div>
  );
}

function WingetInventoryResult({ data }: { data: Record<string, unknown> }) {
  const ids = typeof data.ids === 'string' ? data.ids.split(';').filter(Boolean) : [];
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Stat label="winget-Pakete" value={String(typeof data.count === 'number' ? data.count : ids.length)} tone="good" />
        <Stat label="winget-Version" value={text(data.wingetVersion)} />
        <Stat label="Geprueft" value={dateText(data.collectedAt)} />
      </div>
      {typeof data.error === 'string' && data.error && <p className="text-sm text-destructive">{data.error}</p>}
      {data.truncated === true && <p className="text-xs text-warning">Liste gekuerzt: Intune begrenzt die Skriptausgabe auf 2048 Zeichen.</p>}
      {ids.length > 0 && <p className="break-words font-mono text-xs text-muted-foreground">{ids.join(' · ')}</p>}
    </div>
  );
}

function WingetInstallResult({ data }: { data: Record<string, unknown> }) {
  const ok = data.success === true;
  return (
    <div className="space-y-2 text-sm">
      <p className={ok ? 'text-success' : 'text-destructive'}>
        {ok ? 'Erfolgreich' : 'Fehlgeschlagen'}: winget {text(data.mode)} {text(data.id)}
        {data.installedVersion ? ` · installiert ${text(data.installedVersion)}` : ''}
        {data.note ? ` · ${text(data.note)}` : ''}
      </p>
      {data.message ? <p className="text-xs text-muted-foreground">{text(data.message)}</p> : null}
      {data.error ? <p className="text-xs text-destructive">{text(data.error)}</p> : null}
      <p className="text-xs text-muted-foreground">
        winget {text(data.wingetVersion) || '?'} · Exit-Code {String(data.exitCode ?? '—')}
      </p>
    </div>
  );
}

function UpdateResult({ data }: { data: Record<string, unknown> }) {
  const pending = Array.isArray(data.pending) ? data.pending.map(asRecord).filter((p): p is Record<string, unknown> => p !== null) : [];
  const count = typeof data.pendingCount === 'number' ? data.pendingCount : pending.length;
  const scanFailed = data.state === 'failed';
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-4">
        <Stat label="Ausstehende Updates" value={String(count)} tone={count > 0 ? 'warning' : 'good'} />
        <Stat label="Neustart erforderlich" value={yesNo(data.rebootRequired)} tone={data.rebootRequired === true ? 'warning' : undefined} />
        <Stat label={data.scannedAt ? 'Gescannt' : 'Letzte Suche'} value={dateText(data.scannedAt ?? data.lastSearchAt)} />
        <Stat label={data.durationSeconds !== undefined ? 'Scandauer' : 'Letzte Installation'} value={data.durationSeconds !== undefined ? `${text(data.durationSeconds)} s` : dateText(data.lastInstallAt)} />
      </div>
      {Boolean(scanFailed || data.error) && (
        <p className="text-sm text-destructive">
          {scanFailed ? 'Scan fehlgeschlagen: ' : ''}
          {text(data.error)}
        </p>
      )}
      {pending.length > 0 && (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-1.5 font-medium">KB</th>
                <th className="px-3 py-1.5 font-medium">Update</th>
                <th className="px-3 py-1.5 font-medium">Schwere</th>
                <th className="px-3 py-1.5 font-medium">Heruntergeladen</th>
              </tr>
            </thead>
            <tbody>
              {pending.map((p, i) => (
                <tr key={`${text(p.kb)}-${i}`} className="border-b last:border-0">
                  <td className="px-3 py-1.5 font-mono text-xs">{text(p.kb)}</td>
                  <td className="px-3 py-1.5">{text(p.title)}</td>
                  <td className="px-3 py-1.5">{text(p.severity)}</td>
                  <td className="px-3 py-1.5">{yesNo(p.downloaded)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.truncated === true && <p className="text-xs text-muted-foreground">Es werden nur die ersten Eintraege gezeigt; Intune begrenzt die Ausgabe.</p>}
    </div>
  );
}

function WingetResult({ data }: { data: Record<string, unknown> }) {
  const updates = Array.isArray(data.updates) ? data.updates.map(asRecord).filter((u): u is Record<string, unknown> => u !== null) : [];
  const count = typeof data.updateCount === 'number' ? data.updateCount : updates.length;
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Stat label="Updates verfuegbar" value={String(count)} tone={count > 0 ? 'warning' : 'good'} />
        <Stat label="winget-Version" value={text(data.wingetVersion)} />
        <Stat label="Geprueft" value={dateText(data.collectedAt)} />
      </div>
      {typeof data.error === 'string' && data.error && <p className="text-sm text-destructive">{data.error}</p>}
      {updates.length > 0 && (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-1.5 font-medium">Software</th>
                <th className="px-3 py-1.5 font-medium">winget-Id</th>
                <th className="px-3 py-1.5 font-medium">Installiert</th>
                <th className="px-3 py-1.5 font-medium">Verfuegbar</th>
              </tr>
            </thead>
            <tbody>
              {updates.map((u, i) => (
                <tr key={`${text(u.id)}-${i}`} className="border-b last:border-0">
                  <td className="px-3 py-1.5">{text(u.name)}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{text(u.id)}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{text(u.installed)}</td>
                  <td className="px-3 py-1.5 font-mono text-xs text-warning">{text(u.available)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.truncated === true && <p className="text-xs text-muted-foreground">Es werden nur die ersten Eintraege gezeigt; Intune begrenzt die Ausgabe.</p>}
    </div>
  );
}

function list(value: unknown): string {
  return Array.isArray(value) && value.length > 0 ? value.map(String).join(', ') : '—';
}

const adapterKinds: Record<string, string> = { wifi: 'WLAN', ethernet: 'Ethernet', vpn: 'VPN', other: 'Sonstige' };

function NetworkInfoResult({ data }: { data: Record<string, unknown> }) {
  const adapters = Array.isArray(data.adapters) ? data.adapters.map(asRecord).filter((a): a is Record<string, unknown> => a !== null) : [];
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Stat label="Domaene / Arbeitsgruppe" value={`${text(data.domain)}${data.domainJoined === true ? ' (Domaene)' : ''}`} />
        <Stat label="Aktive Adapter" value={String(adapters.length)} />
        <Stat label="WinHTTP-Proxy" value={text(data.proxy)} />
      </div>
      {typeof data.error === 'string' && data.error && <p className="text-sm text-destructive">{data.error}</p>}
      {adapters.length > 0 && (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-1.5 font-medium">Adapter</th>
                <th className="px-3 py-1.5 font-medium">IPv4</th>
                <th className="px-3 py-1.5 font-medium">Gateway</th>
                <th className="px-3 py-1.5 font-medium">DNS</th>
                <th className="px-3 py-1.5 font-medium">DHCP</th>
                <th className="px-3 py-1.5 font-medium">MAC</th>
                <th className="px-3 py-1.5 font-medium">Link</th>
              </tr>
            </thead>
            <tbody>
              {adapters.map((a, i) => (
                <tr key={`${text(a.mac)}-${i}`} className="border-b last:border-0">
                  <td className="px-3 py-1.5">
                    <span className="block">{text(a.name)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {adapterKinds[String(a.kind)] ?? text(a.kind)}
                      {typeof a.ssid === 'string' && a.ssid && <> · SSID {a.ssid}</>}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 font-mono text-xs">
                    {list(a.ipv4)}
                    {a.prefix !== null && a.prefix !== undefined && <span className="text-muted-foreground">/{text(a.prefix)}</span>}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-xs">{text(a.gateway)}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{list(a.dns)}</td>
                  <td className="px-3 py-1.5">{yesNo(a.dhcp)}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{text(a.mac)}</td>
                  <td className="px-3 py-1.5 text-xs">{text(a.speed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.truncated === true && <p className="text-xs text-muted-foreground">Es werden nur die ersten Adapter gezeigt; Intune begrenzt die Ausgabe.</p>}
    </div>
  );
}

function StorageInfoResult({ data }: { data: Record<string, unknown> }) {
  const volumes = Array.isArray(data.volumes) ? data.volumes.map(asRecord).filter((v): v is Record<string, unknown> => v !== null) : [];
  const disks = Array.isArray(data.disks) ? data.disks.map(asRecord).filter((d): d is Record<string, unknown> => d !== null) : [];
  return (
    <div className="space-y-3">
      {typeof data.error === 'string' && data.error && <p className="text-sm text-destructive">{data.error}</p>}
      {volumes.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Laufwerke</p>
          <div className="space-y-2">
            {volumes.map((v, i) => {
              const total = Number(v.totalGb) || 0;
              const free = Number(v.freeGb) || 0;
              const percent = total > 0 ? Math.round(((total - free) / total) * 100) : 0;
              const tone = percent >= 90 ? 'bg-destructive' : percent >= 75 ? 'bg-warning' : 'bg-primary';
              return (
                <div key={`${text(v.letter)}-${i}`} className="rounded-md border p-2">
                  <div className="flex items-center justify-between text-sm">
                    <span>
                      <span className="font-mono font-medium">{text(v.letter)}</span> {typeof v.label === 'string' && v.label && <>{v.label} · </>}
                      <span className="text-muted-foreground">
                        {text(v.fs)} · {text(v.health)}
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {free.toFixed(1)} GB frei von {total.toFixed(1)} GB ({percent} %)
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`Belegung ${text(v.letter)}`}>
                    <div className={clsx('h-full rounded-full', tone)} style={{ width: `${percent}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {disks.length > 0 && (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-1.5 font-medium">Datentraeger</th>
                <th className="px-3 py-1.5 font-medium">Typ</th>
                <th className="px-3 py-1.5 font-medium">Bus</th>
                <th className="px-3 py-1.5 font-medium">Groesse</th>
                <th className="px-3 py-1.5 font-medium">Zustand</th>
                <th className="px-3 py-1.5 font-medium">Firmware</th>
              </tr>
            </thead>
            <tbody>
              {disks.map((d, i) => (
                <tr key={`${text(d.id)}-${i}`} className="border-b last:border-0">
                  <td className="px-3 py-1.5">{text(d.model)}</td>
                  <td className="px-3 py-1.5">{text(d.media)}</td>
                  <td className="px-3 py-1.5">{text(d.bus)}</td>
                  <td className="px-3 py-1.5 tabular-nums">{text(d.sizeGb)} GB</td>
                  <td className={clsx('px-3 py-1.5', d.health !== 'Healthy' && d.health ? 'text-destructive' : '')}>{text(d.health)}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{text(d.firmware)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.truncated === true && <p className="text-xs text-muted-foreground">Es werden nur die ersten Eintraege gezeigt; Intune begrenzt die Ausgabe.</p>}
    </div>
  );
}

const sourceLabels: Record<string, string> = { Local: 'Lokal', AzureAD: 'Entra ID', Domain: 'Domaene', Unknown: 'Unbekannt' };

function BatteryResult({ data }: { data: Record<string, unknown> }) {
  const batteries = Array.isArray(data.batteries) ? data.batteries.map(asRecord).filter((b): b is Record<string, unknown> => b !== null) : [];
  if (data.hasBattery !== true || batteries.length === 0) {
    return <p className="text-sm text-muted-foreground">Kein Akku verbaut (Desktop oder virtuelle Maschine).</p>;
  }
  return (
    <div className="space-y-3">
      {typeof data.error === 'string' && data.error && <p className="text-sm text-destructive">{data.error}</p>}
      {batteries.map((b, i) => {
        const health = typeof b.healthPercent === 'number' ? b.healthPercent : null;
        const tone = health === null ? 'bg-muted-foreground' : health >= 80 ? 'bg-success' : health >= 60 ? 'bg-warning' : 'bg-destructive';
        return (
          <div key={`${text(b.name)}-${i}`} className="rounded-md border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium">
                {text(b.name)}
                {typeof b.manufacturer === 'string' && b.manufacturer && <span className="ml-2 text-xs text-muted-foreground">{b.manufacturer}</span>}
              </span>
              <span className={clsx('tabular-nums', health !== null && health < 60 && 'text-destructive', health !== null && health >= 60 && health < 80 && 'text-warning')}>
                {health === null ? 'Gesundheit unbekannt' : `${health} % Gesundheit`}
              </span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={health ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label="Akkugesundheit">
              <div className={clsx('h-full rounded-full', tone)} style={{ width: `${health ?? 0}%` }} />
            </div>
            <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs text-muted-foreground sm:grid-cols-3">
              <div className="flex gap-2">
                <dt>Auslegung</dt>
                <dd>{b.designCapacityMwh === null || b.designCapacityMwh === undefined ? '—' : `${text(b.designCapacityMwh)} mWh`}</dd>
              </div>
              <div className="flex gap-2">
                <dt>Vollladung</dt>
                <dd>{b.fullChargeCapacityMwh === null || b.fullChargeCapacityMwh === undefined ? '—' : `${text(b.fullChargeCapacityMwh)} mWh`}</dd>
              </div>
              <div className="flex gap-2">
                <dt>Zyklen</dt>
                <dd>{text(b.cycleCount)}</dd>
              </div>
              <div className="flex gap-2">
                <dt>Ladestand</dt>
                <dd>{b.chargePercent === null || b.chargePercent === undefined ? '—' : `${text(b.chargePercent)} %`}</dd>
              </div>
              <div className="flex gap-2">
                <dt>Status</dt>
                <dd>{text(b.status)}</dd>
              </div>
              <div className="flex gap-2">
                <dt>Netz</dt>
                <dd>{yesNo(data.onAcPower)}</dd>
              </div>
            </dl>
          </div>
        );
      })}
    </div>
  );
}

function LocalAdminsResult({ data }: { data: Record<string, unknown> }) {
  const members = Array.isArray(data.members) ? data.members.map(asRecord).filter((m): m is Record<string, unknown> => m !== null) : [];
  return (
    <div className="space-y-2">
      {typeof data.error === 'string' && data.error && <p className="text-sm text-destructive">{data.error}</p>}
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/50 text-left">
            <tr>
              <th className="px-3 py-1.5 font-medium">Konto</th>
              <th className="px-3 py-1.5 font-medium">Herkunft</th>
              <th className="px-3 py-1.5 font-medium">Klasse</th>
              <th className="px-3 py-1.5 font-medium">Status</th>
              <th className="px-3 py-1.5 font-medium">Hinweis</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m, i) => {
              const sid = text(m.sid);
              const objectId = entraObjectIdFromSid(sid);
              const localEnabledUser = m.source === 'Local' && m.class === 'User' && m.enabled === true && m.builtIn !== true;
              return (
                <tr key={`${sid}-${i}`} className="border-b last:border-0">
                  <td className="px-3 py-1.5">
                    {objectId ? (
                      <Link href={`/users/${objectId}`} className="text-primary hover:underline">
                        {text(m.name)}
                      </Link>
                    ) : (
                      text(m.name)
                    )}
                    <span className="block font-mono text-[10px] text-muted-foreground">{sid}</span>
                  </td>
                  <td className="px-3 py-1.5">{sourceLabels[String(m.source)] ?? text(m.source)}</td>
                  <td className="px-3 py-1.5">{text(m.class)}</td>
                  <td className="px-3 py-1.5">
                    {m.enabled === null || m.enabled === undefined ? '—' : m.enabled ? 'Aktiv' : 'Deaktiviert'}
                    {typeof m.lastLogonAt === 'string' && m.lastLogonAt && <span className="block text-xs text-muted-foreground">Anmeldung {dateText(m.lastLogonAt)}</span>}
                  </td>
                  <td className="px-3 py-1.5 text-xs">
                    {m.builtIn === true && <span className="text-muted-foreground">Eingebautes Administratorkonto{m.enabled === true ? ', aktiv: pruefen' : ''}</span>}
                    {localEnabledUser && <span className="text-warning">Aktives lokales Konto: pruefen, ob es das LAPS-Konto oder unerwartet ist</span>}
                    {m.source === 'Domain' && <span className="text-muted-foreground">Domaenenkonto</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {data.truncated === true && <p className="text-xs text-muted-foreground">Es werden nur die ersten Eintraege gezeigt; Intune begrenzt die Ausgabe.</p>}
    </div>
  );
}

function SystemInfoResult({ data }: { data: Record<string, unknown> }) {
  const drive = asRecord(data.systemDrive);
  const tpm = asRecord(data.tpm);
  const bitlocker = asRecord(data.bitlocker);
  const defender = asRecord(data.defender);
  const errors = Array.isArray(data.errors) ? data.errors.map(String) : [];
  const fields: [string, string][] = [
    ['Betriebssystem', `${text(data.os)} (${text(data.osVersion)})`],
    ['Laufzeit', data.uptimeHours !== undefined ? `${text(data.uptimeHours)} h seit ${dateText(data.lastBootAt)}` : '—'],
    ['Neustart erforderlich', yesNo(data.rebootRequired)],
    ['Systemlaufwerk', drive ? `${text(drive.freeGb)} GB frei von ${text(drive.totalGb)} GB (${text(drive.freePercent)} %)` : '—'],
    ['Arbeitsspeicher', data.memoryGb !== undefined ? `${text(data.memoryGb)} GB` : '—'],
    ['Prozessor', text(data.cpu)],
    ['Hersteller / Modell', [data.manufacturer, data.model].filter(Boolean).map(String).join(' ') || '—'],
    ['Firmware', text(data.biosVersion)],
    ['TPM', tpm ? `vorhanden: ${yesNo(tpm.present)}, bereit: ${yesNo(tpm.ready)}` : '—'],
    ['Secure Boot', yesNo(data.secureBoot)],
    ['BitLocker Systemlaufwerk', bitlocker ? `${text(bitlocker.status)}, Schutz ${text(bitlocker.protection)}, ${text(bitlocker.encryptedPercent)} %` : '—'],
    ['Defender', defender ? `${text(defender.mode)}, Echtzeitschutz ${yesNo(defender.realTime)}, Signaturen ${text(defender.signatureAgeDays)} Tage alt` : '—'],
    ['Letzter Schnellscan', dateText(defender?.lastQuickScanAt)],
    ['Installiert am', dateText(data.installedAt)],
  ];
  return (
    <div className="space-y-2">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm">{value}</dd>
          </div>
        ))}
      </dl>
      {errors.length > 0 && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Nicht ermittelbar ({errors.length})</summary>
          <ul className="mt-1 list-disc pl-4">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'warning' }) {
  return (
    <div className="rounded-md border p-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={clsx('text-sm font-medium', tone === 'warning' && 'text-warning', tone === 'good' && 'text-success')}>{value}</p>
    </div>
  );
}

/**
 * Zeitkette eines Laufs: Anstoss durch die Konsole, Meldung des Geraets,
 * Sichtbarkeit in Graph. Macht den Verzug der Intune-Berichte messbar.
 */
function TimingChain({ result }: { result: ScriptRunResult }) {
  const requested = Date.parse(result.requestedAt);
  const reported = result.deviceReportedAt ? Date.parse(result.deviceReportedAt) : NaN;
  const observed = result.observedAt ? Date.parse(result.observedAt) : NaN;
  if (!Number.isFinite(requested) || !Number.isFinite(reported)) return null;
  const seconds = (ms: number) => (ms < 0 ? '0 s' : ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);
  return (
    <p className="text-xs text-muted-foreground">
      Angestossen {dateText(result.requestedAt)} · Geraet hat nach {seconds(reported - requested)} gemeldet
      {Number.isFinite(observed) && <> · in Graph sichtbar nach weiteren {seconds(observed - reported)} (Verzug der Intune-Berichte)</>}
    </p>
  );
}

/** Ergebnis der Deinstallation ohne winget: Fund, Methode, Befehl, Exit-Code. */
function AppUninstallResult({ data }: { data: Record<string, unknown> }) {
  const matched = (data.matched ?? null) as { name?: string; version?: string; publisher?: string; scope?: string } | null;
  const method = String(data.method ?? 'none');
  const methodLabel: Record<string, string> = { msi: 'msiexec /x (MSI)', quiet: 'QuietUninstallString', inno: 'Inno Setup /VERYSILENT', nsis: 'NSIS /S', installshield: 'InstallShield /s', custom: 'Deinstaller mit deinen Argumenten', appx: 'Remove-AppxPackage', none: 'nicht ausgefuehrt' };
  return (
    <div className="space-y-2 text-sm">
      <div className="grid gap-2 sm:grid-cols-3">
        <Stat label="Gefunden" value={data.found === true ? `${matched?.name ?? ''} ${matched?.version ?? ''}`.trim() || 'ja' : 'nein'} />
        <Stat label="Methode" value={methodLabel[method] ?? method} />
        <Stat label="Ergebnis" value={data.success === true ? (data.rebootRequired === true ? 'entfernt, Neustart noetig' : 'entfernt') : typeof data.note === 'string' ? data.note : 'fehlgeschlagen'} />
      </div>
      {typeof data.command === 'string' && data.command && (
        <p className="text-xs text-muted-foreground">
          Befehl: <span className="font-mono">{data.command}</span>
          {data.exitCode !== null && data.exitCode !== undefined && <> · Exit-Code {String(data.exitCode)}</>}
        </p>
      )}
      {matched?.scope === 'user' && <p className="text-xs text-warning">Der Eintrag lag in einem Benutzerprofil; Deinstallation im Maschinenkontext kann bei Benutzerinstallationen scheitern.</p>}
    </div>
  );
}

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
import { CapabilityNotice } from '@/components/identity/capability-notice';
import { DataTable, type ColumnDef } from '@/components/ui/data-table';
import { JobActionDialog } from '@/components/jobs/job-action-dialog';
import { GroupPicker, type PickedGroup } from '@/components/updates/group-picker';
import type {
  DriverInboxEntry,
  DriverInventoryItem,
  DriverUpdateProfileInfo,
  Job,
  UpdateAssignmentTarget,
  UpdateRingInfo,
  WindowsDevicePatchState,
  WindowsPatchStatus,
  WindowsUpdateTenantRow,
  WindowsUpdateTenantView,
} from '@zerostress/types';

type Tab = 'patch' | 'policies' | 'release' | 'drivers' | 'all';

const statusLabels: Record<WindowsPatchStatus, string> = { current: 'Aktuell', 'behind-1': '1 Update zurueck', 'behind-more': 'Mehrere zurueck', unsupported: 'Release ohne Updates', preview: 'Vorab-Build', unknown: 'Unbekannt' };
const statusTone: Record<WindowsPatchStatus, string> = { current: 'text-success', 'behind-1': 'text-warning', 'behind-more': 'text-destructive', unsupported: 'text-destructive', preview: 'text-muted-foreground', unknown: 'text-muted-foreground' };
const driverStatusLabels = { needsReview: 'Zu pruefen', approved: 'Freigegeben', declined: 'Abgelehnt', suspended: 'Zurueckgestellt' } as const;

function targetsText(targets: UpdateAssignmentTarget[]): string {
  if (targets.length === 0) return 'nicht zugewiesen';
  const include = targets.filter((t) => t.kind !== 'group' || !t.exclude);
  const exclude = targets.filter((t) => t.kind === 'group' && t.exclude);
  const text = include.map((t) => (t.kind === 'allDevices' ? 'Alle Geraete' : t.kind === 'allUsers' ? 'Alle Benutzer' : t.kind === 'group' ? 'Gruppe' : 'andere')).join(', ');
  return `${include.length > 1 ? `${include.length} Ziele` : text}${exclude.length ? `, ${exclude.length} ausgeschlossen` : ''}`;
}

function dateText(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString('de-DE') : '-';
}

/**
 * Windows-Updates: Patch-Stand gegen den Microsoft-Katalog, Richtlinien,
 * kontrollierte Feature-Freigabe und Treiber. Bewertung im Backend.
 */
export default function UpdatesPage() {
  const { activeTenant, isLoading } = useTenant();
  const [tab, setTab] = useState<Tab>('patch');
  const view = useQuery({
    queryKey: ['windows-updates', activeTenant?.id],
    queryFn: () => api.get<WindowsUpdateTenantView>(`/tenants/${activeTenant!.id}/updates`),
    enabled: !!activeTenant && tab !== 'all',
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) return <LoadingTable />;

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'patch', label: 'Patch-Stand' },
    { id: 'policies', label: 'Richtlinien' },
    { id: 'release', label: 'Feature-Release' },
    { id: 'drivers', label: 'Treiber' },
    { id: 'all', label: 'Alle Kunden' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Windows-Updates</h1>
        <p className="text-sm text-muted-foreground">Patch-Stand gegen den Microsoft-Katalog, Update-Richtlinien und kontrollierte Freigabe von Releases und Treibern. Gesteuert wird ausschliesslich ueber Intune-Richtlinien.</p>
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

      {tab === 'all' ? (
        <AllTenants />
      ) : !activeTenant ? (
        <NoTenantSelected />
      ) : view.isLoading ? (
        <LoadingTable rows={6} />
      ) : view.error ? (
        <ErrorState error={view.error as Error} onRetry={view.refetch} />
      ) : view.data && activeTenant ? (
        <>
          {tab === 'patch' && <PatchTab view={view.data} />}
          {tab === 'policies' && <PoliciesTab tenantId={activeTenant.id} view={view.data} />}
          {tab === 'release' && <ReleaseTab tenantId={activeTenant.id} view={view.data} />}
          {tab === 'drivers' && <DriversTab tenantId={activeTenant.id} view={view.data} />}
        </>
      ) : null}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={clsx('text-2xl font-semibold tabular-nums', tone)}>{value}</p>
    </div>
  );
}

function PatchTab({ view }: { view: WindowsUpdateTenantView }) {
  const s = view.summary;
  const columns: ColumnDef<WindowsDevicePatchState>[] = [
    { id: 'name', header: 'Geraet', accessor: (d) => d.deviceName, cell: (d) => <Link href={`/devices/${encodeURIComponent(d.managedDeviceId)}`} className="font-medium text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{d.deviceName}</Link> },
    { id: 'release', header: 'Release', accessor: (d) => d.releaseLabel },
    { id: 'os', header: 'Build', accessor: (d) => d.osVersion, className: 'font-mono text-xs' },
    { id: 'status', header: 'Stand', accessor: (d) => d.status, filterOptions: (Object.keys(statusLabels) as WindowsPatchStatus[]).map((k) => ({ value: k, label: statusLabels[k] })), filterLabel: 'Stand', cell: (d) => <span className={statusTone[d.status]}>{statusLabels[d.status]}{d.behind && d.behind > 1 ? ` (${d.behind})` : ''}</span> },
    { id: 'sync', header: 'Letzte Synchronisierung', accessor: (d) => (d.lastSyncAt ? new Date(d.lastSyncAt) : null), cell: (d) => <span className="text-xs text-muted-foreground">{dateText(d.lastSyncAt)}</span> },
  ];
  return (
    <div className="space-y-4">
      {!view.catalog.available && <CapabilityNotice what="den Windows-Update-Katalog (welches Update aktuell ist)" {...view.catalog} compact />}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Windows-Geraete" value={s.devices} />
        <Stat label="Auf aktuellem Update" value={s.currentPercent === null ? '-' : `${s.currentPercent} %`} tone={s.currentPercent === null ? undefined : s.currentPercent >= 90 ? 'text-success' : s.currentPercent >= 70 ? 'text-warning' : 'text-destructive'} />
        <Stat label="1 Update zurueck" value={s.counts['behind-1']} tone={s.counts['behind-1'] ? 'text-warning' : undefined} />
        <Stat label="Mehrere zurueck" value={s.counts['behind-more']} tone={s.counts['behind-more'] ? 'text-destructive' : undefined} />
        <Stat label="Release ohne Updates" value={s.counts.unsupported} tone={s.counts.unsupported ? 'text-destructive' : undefined} />
      </div>
      {s.latest.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Aktuell laut Microsoft: {s.latest.slice(0, 4).map((l) => `${l.label} Build ${l.build}.${l.latestUbr} (${dateText(l.releaseDate)})`).join(' · ')}
        </p>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">Releases</h2>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Release</th>
                <th className="px-3 py-2 text-right font-medium">Geraete</th>
                <th className="px-3 py-2 text-right font-medium">Davon aktuell</th>
                <th className="px-3 py-2 font-medium">Unterstuetzt</th>
              </tr>
            </thead>
            <tbody>
              {s.releases.map((r) => (
                <tr key={r.label} className="border-t">
                  <td className="px-3 py-2">{r.label}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.devices}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.current}</td>
                  <td className={clsx('px-3 py-2', r.supported === null ? 'text-muted-foreground' : r.supported ? 'text-success' : 'text-destructive')}>{r.supported === null ? 'nicht beurteilbar' : r.supported ? 'ja' : 'nein'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {s.devices === 0 ? (
        <EmptyState title="Keine Intune-verwalteten Windows-Geraete" description="Update-Richtlinien wirken nur auf Geraete, die in Intune verwaltet sind." />
      ) : (
        <DataTable rows={s.deviceStates} columns={columns} getRowId={(d) => d.managedDeviceId} storageKey="windows-patch" exportFileName="windows-patchstand" searchPlaceholder="Geraet, Build..." />
      )}
    </div>
  );
}

function PoliciesTab({ tenantId, view }: { tenantId: string; view: WindowsUpdateTenantView }) {
  const queryClient = useQueryClient();
  const [pause, setPause] = useState<{ ring: UpdateRingInfo; kind: 'quality' | 'feature'; paused: boolean } | null>(null);
  if (!view.policies.available) return <CapabilityNotice what="die Update-Richtlinien" {...view.policies} />;
  const p = view.policies.data;
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="font-medium">Update-Ringe</h2>
        {p.rings.length === 0 ? (
          <EmptyState title="Kein Update-Ring" description="Ohne Ring folgen die Geraete den lokalen Windows-Standardeinstellungen ohne Fristen." />
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Aufschub Qualitaet / Feature</th>
                  <th className="px-3 py-2 font-medium">Frist Qualitaet / Feature, Kulanz</th>
                  <th className="px-3 py-2 font-medium">Zuweisung</th>
                  <th className="px-3 py-2 font-medium">Pause</th>
                </tr>
              </thead>
              <tbody>
                {p.rings.map((r) => (
                  <tr key={r.id} className="border-t align-top">
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2 tabular-nums">{r.qualityDeferralDays ?? '-'} / {r.featureDeferralDays ?? '-'} Tage</td>
                    <td className="px-3 py-2 tabular-nums">{r.qualityDeadlineDays ?? '-'} / {r.featureDeadlineDays ?? '-'} Tage, {r.graceDays ?? '-'}</td>
                    <td className="px-3 py-2 text-xs">{targetsText(r.assignments)}</td>
                    <td className="space-y-1 px-3 py-2 text-xs">
                      {(['quality', 'feature'] as const).map((kind) => {
                        const paused = kind === 'quality' ? r.qualityPaused : r.featurePaused;
                        return (
                          <div key={kind} className="flex items-center gap-2">
                            <span className={paused ? 'text-warning' : 'text-muted-foreground'}>{kind === 'quality' ? 'Qualitaet' : 'Feature'}: {paused ? `pausiert bis ${dateText(kind === 'quality' ? r.qualityPauseExpiry : r.featurePauseExpiry)}` : 'aktiv'}</span>
                            <button onClick={() => setPause({ ring: r, kind, paused: !paused })} className="rounded border px-2 py-0.5 hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                              {paused ? 'Fortsetzen' : 'Pausieren'}
                            </button>
                          </div>
                        );
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Feature-, Qualitaets- und Treiberrichtlinien</h2>
        <ul className="space-y-1 text-sm">
          {p.featureProfiles.map((f) => (
            <li key={f.id} className="rounded border px-3 py-2">
              <span className="font-medium">{f.name}</span> · Feature {f.featureUpdateVersion} · {targetsText(f.assignments)}
              {f.managedByConsole && <span className="ml-2 rounded-full bg-primary/10 px-2 text-[11px] text-primary">Konsole</span>}
              {f.managedByAutopatch && <span className="ml-2 rounded-full bg-muted px-2 text-[11px]">Autopatch</span>}
            </li>
          ))}
          {p.qualityProfiles.map((q) => (
            <li key={q.id} className="rounded border px-3 py-2">
              <span className="font-medium">{q.name}</span> · Qualitaet {q.releaseDisplayName ?? ''} · {targetsText(q.assignments)}
            </li>
          ))}
          {p.driverProfiles.map((d) => (
            <li key={d.id} className="rounded border px-3 py-2">
              <span className="font-medium">{d.name}</span> · Treiber {d.approvalType === 'manual' ? 'manuell' : `automatisch nach ${d.deferralDays ?? 0} Tagen`} · {d.newUpdates} neu · {targetsText(d.assignments)}
            </li>
          ))}
          {p.featureProfiles.length + p.qualityProfiles.length + p.driverProfiles.length === 0 && <li className="text-muted-foreground">Keine. Feature-Updates und Treiber laufen dann allein nach den Update-Ringen.</li>}
        </ul>
      </section>
      {pause && (
        <JobActionDialog
          title={`${pause.ring.name}: ${pause.kind === 'quality' ? 'Qualitaetsupdates' : 'Feature-Updates'} ${pause.paused ? 'pausieren' : 'fortsetzen'}`}
          confirmLabel={pause.paused ? 'Pausieren' : 'Fortsetzen'}
          tone={pause.paused ? 'destructive' : 'default'}
          createJob={() => api.post<Job>(`/tenants/${tenantId}/updates/ring-pause`, { ringId: pause.ring.id, ringName: pause.ring.name, kind: pause.kind, paused: pause.paused })}
          onClose={() => setPause(null)}
          onCompleted={() => queryClient.invalidateQueries({ queryKey: ['windows-updates', tenantId] })}
        />
      )}
    </div>
  );
}

function ReleaseTab({ tenantId, view }: { tenantId: string; view: WindowsUpdateTenantView }) {
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<'standard' | 'pilot'>('standard');
  const [version, setVersion] = useState('');
  const [groups, setGroups] = useState<PickedGroup[]>([]);
  const [rolloutStart, setRolloutStart] = useState('');
  const [interval, setInterval_] = useState('');
  const [submit, setSubmit] = useState(false);
  if (!view.featureVersions.available) return <CapabilityNotice what="die Feature-Update-Versionen" {...view.featureVersions} />;
  const autopatch = view.policies.available && view.policies.data.featureProfiles.some((f) => f.managedByAutopatch);
  const existing = view.policies.available ? view.policies.data.featureProfiles.filter((f) => f.managedByConsole) : [];
  const valid = version && groups.length > 0;

  return (
    <div className="max-w-3xl space-y-4">
      {autopatch && <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm" role="status">Windows Autopatch steuert in diesem Tenant die Feature-Updates. Die Konsole legt keine konkurrierende Richtlinie an.</div>}
      <p className="text-sm text-muted-foreground">
        <strong>Release festhalten</strong> setzt die Zielversion fuer alle gewaehlten Geraete (ZSC-Feature-Standard); neuere Releases kommen erst, wenn du die Version hier aenderst. <strong>Pilot</strong> hebt nur die Pilotgruppe auf ein neues Release (ZSC-Feature-Pilot); sie wird in der Standard-Richtlinie automatisch ausgeschlossen.
      </p>
      {existing.length > 0 && <p className="text-xs text-muted-foreground">Aktuell: {existing.map((f) => `${f.name}: ${f.featureUpdateVersion}`).join(' · ')}</p>}
      <div className="flex gap-4 text-sm">
        {(['standard', 'pilot'] as const).map((s) => (
          <label key={s} className="flex items-center gap-2">
            <input type="radio" name="stage" checked={stage === s} onChange={() => setStage(s)} />
            {s === 'standard' ? 'Release festhalten (alle)' : 'Neues Release im Pilot'}
          </label>
        ))}
      </div>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Zielversion</span>
        <select value={version} onChange={(e) => setVersion(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm">
          <option value="">Bitte waehlen</option>
          {view.featureVersions.data.map((v) => (
            <option key={v.version} value={v.version}>
              {v.displayName}
              {v.endOfSupportDate ? ` (Support bis ${dateText(v.endOfSupportDate)})` : ''}
            </option>
          ))}
        </select>
      </label>
      <GroupPicker tenantId={tenantId} value={groups} onChange={setGroups} label={stage === 'standard' ? 'Zielgruppen (z. B. alle Windows-Geraete)' : 'Pilotgruppen'} />
      {stage === 'standard' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Gestaffelt anbieten ab (optional)</span>
            <input type="date" value={rolloutStart} onChange={(e) => setRolloutStart(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Abstand der Wellen in Tagen (1-30)</span>
            <input type="number" min={1} max={30} value={interval} onChange={(e) => setInterval_(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
          </label>
        </div>
      )}
      <button onClick={() => setSubmit(true)} disabled={!valid || autopatch} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50">
        Weiter zur Vorschau
      </button>
      {submit && (
        <JobActionDialog
          title={stage === 'standard' ? `Release festhalten: ${version}` : `Pilot freigeben: ${version}`}
          confirmLabel="Uebernehmen"
          createJob={() =>
            api.post<Job>(`/tenants/${tenantId}/updates/feature-profile`, {
              stage,
              featureUpdateVersion: version,
              groupIds: groups.map((g) => g.id),
              groupNames: groups.map((g) => g.name),
              rollout: stage === 'standard' && rolloutStart ? { start: new Date(`${rolloutStart}T00:00:00Z`).toISOString(), intervalDays: interval ? Number(interval) : null } : null,
            })
          }
          onClose={() => setSubmit(false)}
          onCompleted={() => queryClient.invalidateQueries({ queryKey: ['windows-updates', tenantId] })}
        />
      )}
    </div>
  );
}

function DriversTab({ tenantId, view }: { tenantId: string; view: WindowsUpdateTenantView }) {
  const queryClient = useQueryClient();
  const [setup, setSetup] = useState<'pilot' | 'broad' | null>(null);
  const [groups, setGroups] = useState<PickedGroup[]>([]);
  const [submitSetup, setSubmitSetup] = useState(false);
  if (!view.policies.available) return <CapabilityNotice what="die Treiberrichtlinien" {...view.policies} />;
  const own = view.policies.data.driverProfiles.filter((d) => d.managedByConsole);
  const autopatch = view.policies.data.driverProfiles.some((d) => d.managedByAutopatch);

  return (
    <div className="space-y-6">
      {autopatch && <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm" role="status">Windows Autopatch steuert in diesem Tenant die Treiber. Die Konsole legt keine konkurrierende Richtlinie an.</div>}
      <section className="space-y-2">
        <h2 className="font-medium">Treiberrichtlinien der Konsole</h2>
        <p className="text-sm text-muted-foreground">Zwei Richtlinien mit manueller Freigabe: ZSC-Treiber-Pilot fuer Testgeraete, ZSC-Treiber-Breit fuer alle anderen (Pilotgruppen ausgeschlossen).</p>
        <div className="flex flex-wrap gap-2">
          {(['pilot', 'broad'] as const).map((s) => (
            <button key={s} onClick={() => { setSetup(s); setGroups([]); }} disabled={autopatch} className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50">
              {own.some((d) => d.name.endsWith(s === 'pilot' ? 'Pilot' : 'Breit')) ? 'Gruppen aendern' : 'Einrichten'}: {s === 'pilot' ? 'Pilot' : 'Breit'}
            </button>
          ))}
        </div>
        {setup && (
          <div className="max-w-xl space-y-3 rounded-lg border p-3">
            <GroupPicker tenantId={tenantId} value={groups} onChange={setGroups} label={setup === 'pilot' ? 'Pilotgruppen' : 'Zielgruppen fuer Breit'} />
            <button onClick={() => setSubmitSetup(true)} disabled={groups.length === 0} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">Weiter zur Vorschau</button>
          </div>
        )}
      </section>
      {own.map((profile) => (
        <DriverInventoryTable key={profile.id} tenantId={tenantId} profile={profile} />
      ))}
      {submitSetup && setup && (
        <JobActionDialog
          title={`Treiber ${setup === 'pilot' ? 'Pilot' : 'Breit'} einrichten`}
          confirmLabel="Einrichten"
          createJob={() => api.post<Job>(`/tenants/${tenantId}/updates/driver-profile`, { stage: setup, groupIds: groups.map((g) => g.id), groupNames: groups.map((g) => g.name) })}
          onClose={() => {
            setSubmitSetup(false);
            setSetup(null);
          }}
          onCompleted={() => queryClient.invalidateQueries({ queryKey: ['windows-updates', tenantId] })}
        />
      )}
    </div>
  );
}

function DriverInventoryTable({ tenantId, profile }: { tenantId: string; profile: DriverUpdateProfileInfo }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [action, setAction] = useState<'approve' | 'decline' | 'suspend' | null>(null);
  const query = useQuery({ queryKey: ['driver-inventory', tenantId, profile.id], queryFn: () => api.get<{ items: DriverInventoryItem[] }>(`/tenants/${tenantId}/updates/drivers/${profile.id}`), staleTime: 5 * 60 * 1000 });
  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const columns: ColumnDef<DriverInventoryItem>[] = [
    { id: 'name', header: 'Treiber', accessor: (d) => d.name, cell: (d) => <span className="font-medium">{d.name}</span> },
    { id: 'version', header: 'Version', accessor: (d) => d.version, className: 'font-mono text-xs' },
    { id: 'manufacturer', header: 'Hersteller', accessor: (d) => d.manufacturer },
    { id: 'class', header: 'Klasse', accessor: (d) => d.driverClass },
    { id: 'devices', header: 'Geraete', accessor: (d) => d.applicableDevices, align: 'right' },
    { id: 'status', header: 'Status', accessor: (d) => d.approvalStatus, filterOptions: Object.entries(driverStatusLabels).map(([value, label]) => ({ value, label })), filterLabel: 'Status', cell: (d) => driverStatusLabels[d.approvalStatus] },
    { id: 'release', header: 'Veroeffentlicht', accessor: (d) => (d.releaseDate ? new Date(d.releaseDate) : null), cell: (d) => <span className="text-xs">{dateText(d.releaseDate)}</span> },
  ];
  const picked = items.filter((d) => selected.has(d.id));
  return (
    <section className="space-y-2">
      <h3 className="font-medium">
        {profile.name} <span className="text-xs font-normal text-muted-foreground">· {profile.deviceReporting} Geraete melden · Inventar {dateText(profile.lastInventorySync)}</span>
      </h3>
      {query.isLoading ? (
        <LoadingTable rows={3} />
      ) : query.error ? (
        <ErrorState error={query.error as Error} onRetry={query.refetch} />
      ) : items.length === 0 ? (
        <EmptyState title="Keine Treiber im Inventar" description="Intune braucht nach dem Einrichten einige Stunden, bis die Geraete ihre Treiber gemeldet haben." />
      ) : (
        <>
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border bg-accent/50 px-3 py-2 text-sm">
              <span>{selected.size} ausgewaehlt</span>
              <button onClick={() => setAction('approve')} className="rounded border px-2 py-0.5 text-xs hover:bg-accent">Freigeben</button>
              <button onClick={() => setAction('suspend')} className="rounded border px-2 py-0.5 text-xs hover:bg-accent">Zurueckstellen</button>
              <button onClick={() => setAction('decline')} className="rounded border border-destructive/40 px-2 py-0.5 text-xs text-destructive hover:bg-destructive/10">Ablehnen</button>
            </div>
          )}
          <DataTable rows={items} columns={columns} getRowId={(d) => d.id} storageKey={`drivers-${profile.name}`} selectedIds={selected} onSelectionChange={setSelected} searchPlaceholder="Treiber, Hersteller..." />
        </>
      )}
      {action && picked.length > 0 && (
        <JobActionDialog
          title={`${picked.length} Treiber ${action === 'approve' ? 'freigeben' : action === 'decline' ? 'ablehnen' : 'zurueckstellen'} in ${profile.name}`}
          confirmLabel="Uebernehmen"
          tone={action === 'decline' ? 'destructive' : 'default'}
          createJob={() => api.post<Job>(`/tenants/${tenantId}/updates/driver-action`, { profileId: profile.id, profileName: profile.name, action, drivers: picked.map((d) => ({ id: d.id, name: d.name, version: d.version })) })}
          onClose={() => setAction(null)}
          onCompleted={() => {
            setSelected(new Set());
            queryClient.invalidateQueries({ queryKey: ['driver-inventory', tenantId, profile.id] });
          }}
        />
      )}
    </section>
  );
}

function AllTenants() {
  const queryClient = useQueryClient();
  const [pilotDays, setPilotDays] = useState(7);
  const [promote, setPromote] = useState<DriverInboxEntry | null>(null);
  const rows = useQuery({ queryKey: ['windows-updates-all'], queryFn: () => api.get<{ items: WindowsUpdateTenantRow[] }>('/updates'), staleTime: 5 * 60 * 1000 });
  const inbox = useQuery({ queryKey: ['driver-inbox', pilotDays], queryFn: () => api.get<{ entries: DriverInboxEntry[]; errors: Array<{ tenantName: string; message: string }> }>(`/updates/drivers?pilotDays=${pilotDays}`), staleTime: 5 * 60 * 1000 });
  const rowColumns: ColumnDef<WindowsUpdateTenantRow>[] = [
    { id: 'tenant', header: 'Kunde', accessor: (r) => r.tenantName, cell: (r) => <span className="font-medium">{r.tenantName}</span> },
    { id: 'devices', header: 'Geraete', accessor: (r) => r.devices, align: 'right' },
    { id: 'current', header: 'Aktuell', accessor: (r) => r.currentPercent, align: 'right', cell: (r) => (r.currentPercent === null ? (r.catalogAvailable ? '-' : <span className="text-xs text-muted-foreground">Katalog fehlt</span>) : `${r.currentPercent} %`) },
    { id: 'behind', header: 'Mehrere zurueck', accessor: (r) => r.behindMore, align: 'right' },
    { id: 'unsupported', header: 'Ohne Updates', accessor: (r) => r.unsupported, align: 'right', cell: (r) => <span className={r.unsupported ? 'text-destructive' : undefined}>{r.unsupported}</span> },
    { id: 'feature', header: 'Feature kontrolliert', accessor: (r) => (r.hasFeatureProfile ? 'ja' : 'nein'), cell: (r) => <span className={r.hasFeatureProfile ? 'text-success' : 'text-warning'}>{r.hasFeatureProfile ? 'ja' : 'nein'}</span> },
    { id: 'error', header: 'Fehler', accessor: (r) => r.error, defaultHidden: true, className: 'text-xs text-destructive' },
  ];
  const ready = (e: DriverInboxEntry) => e.tenants.filter((t) => t.readyForBroad && t.broad);

  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <h2 className="font-medium">Patch-Stand je Kunde</h2>
        {rows.isLoading ? <LoadingTable rows={5} /> : rows.error ? <ErrorState error={rows.error as Error} onRetry={rows.refetch} /> : <DataTable rows={rows.data?.items ?? []} columns={rowColumns} getRowId={(r) => r.tenantId} storageKey="windows-updates-all" exportFileName="windows-updates-kunden" />}
      </section>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-medium">Treiber-Posteingang</h2>
          <label className="flex items-center gap-2 text-sm">
            Breit vorschlagen nach
            <input type="number" min={0} max={60} value={pilotDays} onChange={(e) => setPilotDays(Math.min(60, Math.max(0, Number(e.target.value) || 0)))} className="w-16 rounded-md border bg-background px-2 py-1 text-sm" />
            Tagen im Pilot
          </label>
        </div>
        <p className="text-xs text-muted-foreground">Microsoft meldet keinen Installationsstatus je Geraet fuer Treiber; der Vorschlag stuetzt sich auf die Wartezeit im Pilot. Fehler auf Pilotgeraeten zeigt der Geraete-Monitor.</p>
        {inbox.data?.errors.length ? <p className="text-xs text-warning">Nicht lesbar: {inbox.data.errors.map((e) => `${e.tenantName} (${e.message})`).join(', ')}</p> : null}
        {inbox.isLoading ? (
          <LoadingTable rows={4} />
        ) : inbox.error ? (
          <ErrorState error={inbox.error as Error} onRetry={inbox.refetch} />
        ) : !inbox.data?.entries.length ? (
          <EmptyState title="Keine Treiber" description="Erst je Kunde unter Treiber die Richtlinien Pilot und Breit einrichten." />
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Treiber</th>
                  <th className="px-3 py-2 font-medium">Kunden (Pilot / Breit)</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {inbox.data.entries.slice(0, 200).map((e) => (
                  <tr key={e.key} className="border-t align-top">
                    <td className="px-3 py-2">
                      <span className="font-medium">{e.name}</span> <span className="font-mono text-xs">{e.version}</span>
                      <span className="block text-xs text-muted-foreground">{[e.manufacturer, e.driverClass, dateText(e.releaseDate)].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {e.tenants.map((t) => (
                        <div key={t.tenantId}>
                          {t.tenantName}: {t.pilot ? driverStatusLabels[t.pilot.status] : '-'} / {t.broad ? driverStatusLabels[t.broad.status] : '-'}
                          {t.readyForBroad && <span className="ml-1 text-success">bereit fuer Breit</span>}
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {ready(e).length > 0 && (
                        <button onClick={() => setPromote(e)} className="rounded-md border px-2 py-1 text-xs hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                          Breit freigeben ({ready(e).length})
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {promote && (
        <PromoteDialog
          entry={promote}
          onClose={() => setPromote(null)}
          onDone={() => {
            setPromote(null);
            queryClient.invalidateQueries({ queryKey: ['driver-inbox'] });
          }}
        />
      )}
    </div>
  );
}

/** Ein Job je Kunde; jede Freigabe hat eigene Vorschau und Audit im Jobs-Bereich des Kunden. */
function PromoteDialog({ entry, onClose, onDone }: { entry: DriverInboxEntry; onClose: () => void; onDone: () => void }) {
  const [state, setState] = useState<'confirm' | 'sending' | 'done'>('confirm');
  const [error, setError] = useState<Error | null>(null);
  const [result, setResult] = useState<{ jobs: number; skipped: Array<{ tenantId: string; reason: string }> } | null>(null);
  const targets = entry.tenants.filter((t) => t.readyForBroad && t.broad);
  const send = async () => {
    setState('sending');
    setError(null);
    try {
      const res = await api.post<{ jobs: Job[]; skipped: Array<{ tenantId: string; reason: string }> }>('/updates/drivers/bulk', {
        action: 'approve',
        items: targets.map((t) => ({ tenantId: t.tenantId, profileId: t.broad!.profileId, profileName: 'ZSC-Treiber-Breit', drivers: [{ id: t.broad!.driverId, name: entry.name, version: entry.version }] })),
      });
      setResult({ jobs: res.jobs.length, skipped: res.skipped });
      setState('done');
    } catch (err) {
      setError(err as Error);
      setState('confirm');
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div role="dialog" aria-modal="true" aria-labelledby="promote-title" className="w-full max-w-md space-y-3 rounded-lg border bg-background p-4 shadow-lg">
        <h2 id="promote-title" className="font-medium">Breit freigeben: {entry.name} {entry.version}</h2>
        {state !== 'done' ? (
          <>
            {error && <p className="text-sm text-destructive" role="alert">{error.message}</p>}
            <p className="text-sm">Je Kunde entsteht ein Job mit eigener Vorschau; freigegeben wird erst, wenn du den Job im jeweiligen Kunden bestaetigst.</p>
            <ul className="text-sm">
              {targets.map((t) => (
                <li key={t.tenantId}>{t.tenantName}: {t.broad?.devices ?? 0} Geraete</li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <button onClick={onClose} className="rounded-md border px-3 py-1.5 text-sm">Abbrechen</button>
              <button onClick={send} disabled={state === 'sending'} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">{state === 'sending' ? 'Lege Jobs an...' : `${targets.length} Jobs anlegen`}</button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm">{result?.jobs} Jobs angelegt. Freigeben unter Jobs im jeweiligen Kunden.</p>
            {result?.skipped.length ? <p className="text-xs text-warning">Uebersprungen: {result.skipped.map((s) => s.reason).join('; ')}</p> : null}
            <div className="flex justify-end">
              <button onClick={onDone} className="rounded-md border px-3 py-1.5 text-sm">Schliessen</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

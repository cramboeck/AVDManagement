'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/use-tenant';
import { api } from '@/lib/api';
import { LoadingTable } from '@/components/ui/loading';
import { ErrorState } from '@/components/ui/error-state';
import { NoTenantSelected } from '@/components/ui/empty-state';
import { areaLabels, areaOrder, StatusBadge, formatDate } from '@/components/standard/standard-labels';
import type { StandardEvaluation, StandardMeasureResult } from '@zerostress/types';

/** Nachweis einer Massnahme in einem Satz: Check-Befunde oder Bestaetigung. */
function evidenceText(r: StandardMeasureResult): string {
  if (r.attestation) {
    const kind = r.attestation.status === 'not-applicable' ? 'Trifft nicht zu' : 'Bestaetigt';
    const valid = r.attestation.validUntil ? `, gueltig bis ${formatDate(r.attestation.validUntil)}` : '';
    const ref = r.attestation.evidenceRef ? ` Ablage: ${r.attestation.evidenceRef}.` : '';
    return `${kind} von ${r.attestation.attestedByEmail} am ${formatDate(r.attestation.attestedAt)}${valid}: ${r.attestation.comment}.${ref}`;
  }
  if (r.checks.length > 0) return r.checks.map((c) => c.summary).join(' ');
  return r.measure.checkIds.length > 0 ? 'Automatische Pruefung nicht verfuegbar.' : 'Noch nicht bestaetigt.';
}

export default function StandardReportPage() {
  const { activeTenant, isLoading } = useTenant();
  const query = useQuery({
    queryKey: ['standard', activeTenant?.id],
    queryFn: () => api.get<StandardEvaluation>(`/tenants/${activeTenant!.id}/standard`),
    enabled: !!activeTenant,
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) return <LoadingTable />;
  if (!activeTenant) return <NoTenantSelected />;
  if (query.isLoading) return <LoadingTable rows={10} />;
  if (query.error) return <ErrorState error={query.error as Error} onRetry={query.refetch} />;
  const e = query.data;
  if (!e) return null;

  const pct = (v: number | null) => (v === null ? '—' : `${v} %`);
  return (
    <article className="mx-auto max-w-4xl space-y-6 text-sm print:max-w-none print:text-[11px]">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <Link href="/standard" className="text-sm text-muted-foreground hover:underline">
          Zurueck zum Sicherheitsstandard
        </Link>
        <button onClick={() => window.print()} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
          Drucken / als PDF speichern
        </button>
      </div>

      <header className="space-y-1 border-b pb-4">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">Nachweis Sicherheitsstandard</p>
        <h1 className="text-2xl font-semibold">{activeTenant.displayName}</h1>
        <p className="text-muted-foreground">
          {e.catalog.title} ({e.catalog.id}, Version {e.catalog.version}) · Stand {new Date(e.generatedAt).toLocaleString('de-DE')} · technische Pruefung vom {e.checksGeneratedAt ? new Date(e.checksGeneratedAt).toLocaleString('de-DE') : '—'}
        </p>
      </header>

      <section className="grid grid-cols-2 gap-3">
        {(['basis', 'erweitert'] as const).map((level) => (
          <div key={level} className="rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">{level === 'basis' ? 'Basis' : 'Erweitert'}</p>
            <p className="text-2xl font-semibold tabular-nums">{pct(e.score[level].percent)}</p>
            <p className="text-xs text-muted-foreground">
              {e.score[level].fulfilled} erfuellt, {e.score[level].partial} teilweise, {e.score[level].open} offen, {e.score[level].notApplicable} trifft nicht zu
            </p>
          </div>
        ))}
      </section>

      {areaOrder
        .filter((area) => e.results.some((r) => r.measure.area === area))
        .map((area) => (
          <section key={area} className="space-y-2 break-inside-avoid-page">
            <h2 className="font-semibold">{areaLabels[area]}</h2>
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="w-16 py-1 pr-2 font-normal">ID</th>
                  <th className="py-1 pr-2 font-normal">Massnahme</th>
                  <th className="w-36 py-1 pr-2 font-normal">Stand</th>
                  <th className="w-[45%] py-1 font-normal">Nachweis</th>
                </tr>
              </thead>
              <tbody>
                {e.results
                  .filter((r) => r.measure.area === area)
                  .map((r) => (
                    <tr key={r.measure.id} className="break-inside-avoid border-b align-top">
                      <td className="py-1.5 pr-2 font-mono text-xs">{r.measure.id}</td>
                      <td className="py-1.5 pr-2">
                        {r.measure.title}
                        {r.measure.level === 'erweitert' && <span className="ml-1 text-xs text-muted-foreground">(erweitert)</span>}
                      </td>
                      <td className="py-1.5 pr-2">
                        <StatusBadge status={r.status} />
                        <span className="mt-0.5 block text-[10px] text-muted-foreground">{r.source === 'automatic' ? 'technisch geprueft' : r.source === 'attestation' ? 'bestaetigt' : ''}</span>
                      </td>
                      <td className="py-1.5 text-xs text-muted-foreground">{evidenceText(r)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </section>
        ))}

      <footer className="space-y-1 border-t pt-3 text-xs text-muted-foreground">
        <p>"Technisch geprueft": automatisch im Microsoft-365-Tenant bzw. per DNS ermittelt. "Bestaetigt": von einer verantwortlichen Person mit Datum und Gueltigkeit erklaert; die Aenderungen sind im Audit-Log der Konsole nachvollziehbar.</p>
        <p>Teilweise erfuellte Massnahmen zaehlen halb, nicht zutreffende nicht. Der Bericht ersetzt keine Pruefung durch Dritte.</p>
      </footer>
    </article>
  );
}

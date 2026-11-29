'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { DevicePatchResponse, WindowsPatchStatus } from '@zerostress/types';

const toneClasses: Record<WindowsPatchStatus, string> = {
  current: 'bg-success/10 text-success',
  'behind-1': 'bg-warning/10 text-warning',
  'behind-more': 'bg-destructive/10 text-destructive',
  unsupported: 'bg-destructive/10 text-destructive',
  preview: 'bg-muted text-muted-foreground',
  unknown: 'bg-muted text-muted-foreground',
};

function label(info: Extract<DevicePatchResponse, { applicable: true }>): string {
  if (!info.catalogAvailable) return info.missingPermission ? 'Patch-Stand: Berechtigung fehlt' : 'Patch-Stand: Katalog nicht lesbar';
  switch (info.status) {
    case 'current':
      return 'Windows aktuell';
    case 'behind-1':
      return '1 Update zurueck';
    case 'behind-more':
      return `${info.behind ?? 'Mehrere'} Updates zurueck`;
    case 'unsupported':
      return 'Release ohne Updates';
    case 'preview':
      return 'Vorab-Build';
    case 'unknown':
      return 'Patch-Stand unbekannt';
  }
}

function tooltip(info: Extract<DevicePatchResponse, { applicable: true }>): string {
  if (!info.catalogAvailable) return info.missingPermission ? `Fuer den Windows-Update-Katalog fehlt ${info.missingPermission}. Details unter Updates.` : 'Der Windows-Update-Katalog ist gerade nicht lesbar.';
  const parts = [info.releaseLabel ?? 'Unbekanntes Release'];
  if (info.latestBuild) parts.push(`aktuell laut Katalog: ${info.latestBuild}`);
  if (info.status === 'preview') parts.push('Build ist neuer als jedes Release im Katalog (Insider oder Vorabversion) und wird nicht bewertet');
  if (info.status === 'unsupported') parts.push('Release erhaelt keine Updates mehr');
  return parts.join(' - ');
}

/**
 * Patch-Stand des Geraets gegen den Windows-Update-Katalog; fuehrt zur
 * Updates-Seite. Fuer Nicht-Windows-Geraete wird nichts angezeigt.
 */
export function PatchBadge({ basePath }: { basePath: string }) {
  const query = useQuery({
    queryKey: ['device-patch', basePath],
    queryFn: () => api.get<DevicePatchResponse>(`${basePath}/patch`),
    enabled: !!basePath,
    staleTime: 15 * 60 * 1000,
    retry: false,
  });

  const pill = 'inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium';

  if (query.isLoading) return <span className={clsx(pill, 'bg-muted text-muted-foreground')} aria-busy="true">Patch-Stand...</span>;
  if (query.error) {
    return (
      <span className={clsx(pill, 'bg-muted text-muted-foreground')} title={(query.error as Error).message}>
        Patch-Stand nicht lesbar
      </span>
    );
  }
  const info = query.data;
  if (!info || !info.applicable) return null;

  return (
    <Link
      href="/updates"
      title={tooltip(info)}
      className={clsx(pill, info.catalogAvailable ? toneClasses[info.status] : 'bg-muted text-muted-foreground', 'hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary')}
    >
      {label(info)}
    </Link>
  );
}

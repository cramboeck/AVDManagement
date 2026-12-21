'use client';

import clsx from 'clsx';
import type { StandardArea, StandardMeasureStatus } from '@zerostress/types';

export const areaLabels: Record<StandardArea, string> = {
  identitaet: 'Identitaet und Anmeldung',
  geraete: 'Geraete',
  mail: 'E-Mail',
  daten: 'Daten und Sicherung',
  web: 'Website und Domains',
  organisation: 'Organisation',
  verhalten: 'Verhaltensregeln',
  notfall: 'Notfall',
  kunden: 'Eigene Kunden',
};
export const areaOrder: StandardArea[] = ['identitaet', 'geraete', 'mail', 'daten', 'web', 'organisation', 'verhalten', 'notfall', 'kunden'];

export const statusLabels: Record<StandardMeasureStatus, { label: string; className: string }> = {
  fulfilled: { label: 'Erfuellt', className: 'bg-success/10 text-success' },
  partial: { label: 'Teilweise', className: 'bg-warning/10 text-warning' },
  open: { label: 'Offen', className: 'bg-destructive/10 text-destructive' },
  expired: { label: 'Bestaetigung abgelaufen', className: 'bg-destructive/10 text-destructive' },
  unknown: { label: 'Nicht pruefbar', className: 'bg-muted text-muted-foreground' },
  'not-applicable': { label: 'Trifft nicht zu', className: 'bg-muted text-muted-foreground' },
};

export const checkDot: Record<string, string> = { pass: 'bg-success', warn: 'bg-warning', fail: 'bg-destructive', unknown: 'bg-muted-foreground/40', 'not-applicable': 'bg-muted-foreground/20' };

export function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('de-DE') : '—';
}

export function StatusBadge({ status }: { status: StandardMeasureStatus }) {
  const s = statusLabels[status];
  return <span className={clsx('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium', s.className)}>{s.label}</span>;
}


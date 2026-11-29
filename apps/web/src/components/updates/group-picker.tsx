'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { LoadingSpinner } from '@/components/ui/loading';
import type { GroupInventory } from '@zerostress/types';

export interface PickedGroup {
  id: string;
  name: string;
}

/**
 * Mehrfachauswahl von Entra-Gruppen des Tenants (aus dem Gruppen-Snapshot).
 * Verteilerlisten fehlen: Intune-Richtlinien lassen sich ihnen nicht zuweisen.
 */
export function GroupPicker({ tenantId, value, onChange, label }: { tenantId: string; value: PickedGroup[]; onChange: (groups: PickedGroup[]) => void; label: string }) {
  const [term, setTerm] = useState('');
  const query = useQuery({ queryKey: ['groups', tenantId], queryFn: () => api.get<GroupInventory>(`/tenants/${tenantId}/groups`), staleTime: 5 * 60 * 1000 });
  const groups = useMemo(() => (query.data?.available ? query.data.data.items.filter((g) => g.kind !== 'distribution') : []), [query.data]);
  const shown = groups.filter((g) => !term || g.displayName.toLowerCase().includes(term.toLowerCase())).slice(0, 50);
  const toggle = (id: string, name: string) => onChange(value.some((v) => v.id === id) ? value.filter((v) => v.id !== id) : [...value, { id, name }]);

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      {value.length > 0 && <p className="text-xs text-muted-foreground">Gewaehlt: {value.map((v) => v.name).join(', ')}</p>}
      <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Gruppe suchen..." aria-label={`${label} suchen`} className="w-full rounded-md border bg-background px-3 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary" />
      {query.isLoading ? (
        <LoadingSpinner size="sm" />
      ) : query.error ? (
        <p className="text-sm text-destructive">{(query.error as Error).message}</p>
      ) : query.data && !query.data.available ? (
        <p className="text-sm text-muted-foreground">Gruppen nicht lesbar: {query.data.detail ?? query.data.reason}</p>
      ) : (
        <ul className="max-h-48 space-y-1 overflow-auto rounded-md border p-2 text-sm">
          {shown.length === 0 && <li className="text-muted-foreground">Keine passende Gruppe.</li>}
          {shown.map((g) => (
            <li key={g.id}>
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={value.some((v) => v.id === g.id)} onChange={() => toggle(g.id, g.displayName)} className="h-4 w-4" />
                <span>{g.displayName}</span>
                {g.isDynamic && <span className="text-[11px] text-muted-foreground">dynamisch</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

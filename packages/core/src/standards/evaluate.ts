/**
 * Bewertung eines Kunden gegen einen Sicherheitsstandard.
 *
 * Massnahmen mit Checks: Status aus den Checks (schlechtester zaehlt). Eine
 * Bestaetigung kann einen fehlschlagenden Check nicht ueberstimmen; sie
 * greift nur, wenn die Checks nicht pruefbar sind (z. B. fehlende Lizenz).
 * Massnahmen ohne Checks: Status aus der Bestaetigung (mit Ablaufdatum).
 * "Trifft nicht zu" gilt immer und braucht eine Begruendung.
 *
 * Rein, ohne Netzwerk und Datenbank.
 */

import type {
  SecurityCheck,
  SecurityCheckReport,
  StandardAttestation,
  StandardCatalog,
  StandardEvaluation,
  StandardLevel,
  StandardLevelScore,
  StandardMeasureResult,
  StandardMeasureStatus,
} from '@zerostress/types';

const DAY_MS = 24 * 60 * 60 * 1000;
export const EXPIRY_WARNING_DAYS = 30;

function isExpired(a: StandardAttestation, now: Date): boolean {
  return a.validUntil !== null && Date.parse(a.validUntil) < now.getTime();
}

function expiresSoon(a: StandardAttestation | null, now: Date): boolean {
  if (!a || a.status !== 'confirmed' || a.validUntil === null) return false;
  const left = Date.parse(a.validUntil) - now.getTime();
  return left >= 0 && left <= EXPIRY_WARNING_DAYS * DAY_MS;
}

export function evaluateStandard(catalog: StandardCatalog, report: SecurityCheckReport | null, attestations: StandardAttestation[], now = new Date()): StandardEvaluation {
  const checksById = new Map<string, SecurityCheck>((report?.checks ?? []).map((c) => [c.id, c]));
  const attestationById = new Map(attestations.map((a) => [a.measureId, a]));

  const results: StandardMeasureResult[] = catalog.measures.map((measure) => {
    const attestation = attestationById.get(measure.id) ?? null;
    const checks = measure.checkIds
      .map((id) => checksById.get(id))
      .filter((c): c is SecurityCheck => !!c)
      .map((c) => ({ id: c.id, title: c.title, status: c.status, summary: c.summary }));
    const base = { measure, checks, attestation, expiresSoon: expiresSoon(attestation, now) };

    if (attestation?.status === 'not-applicable') return { ...base, status: 'not-applicable', source: 'attestation' };

    const relevant = checks.filter((c) => c.status !== 'not-applicable');
    if (measure.checkIds.length > 0 && relevant.length > 0) {
      if (relevant.some((c) => c.status === 'fail')) return { ...base, status: 'open', source: 'automatic' };
      if (relevant.some((c) => c.status === 'warn')) return { ...base, status: 'partial', source: 'automatic' };
      if (relevant.every((c) => c.status === 'pass')) return { ...base, status: 'fulfilled', source: 'automatic' };
      // Teilweise nicht pruefbar: Bestaetigung darf die Luecke schliessen
    } else if (measure.checkIds.length > 0 && checks.length > 0) {
      // Alle Checks "trifft nicht zu" (z. B. keine Mobilgeraete)
      return { ...base, status: 'not-applicable', source: 'automatic' };
    }

    if (attestation?.status === 'confirmed') {
      const status: StandardMeasureStatus = isExpired(attestation, now) ? 'expired' : 'fulfilled';
      return { ...base, status, source: 'attestation' };
    }
    const status: StandardMeasureStatus = measure.checkIds.length > 0 ? 'unknown' : 'open';
    return { ...base, status, source: 'none' };
  });

  const score = (level: StandardLevel): StandardLevelScore => {
    const list = results.filter((r) => r.measure.level === level);
    const notApplicable = list.filter((r) => r.status === 'not-applicable').length;
    const fulfilled = list.filter((r) => r.status === 'fulfilled').length;
    const partial = list.filter((r) => r.status === 'partial').length;
    const counted = list.length - notApplicable;
    return {
      total: list.length,
      fulfilled,
      partial,
      open: counted - fulfilled - partial,
      notApplicable,
      percent: counted > 0 ? Math.round(((fulfilled + partial / 2) / counted) * 100) : null,
    };
  };

  return {
    catalog: { id: catalog.id, title: catalog.title, version: catalog.version },
    generatedAt: now.toISOString(),
    checksGeneratedAt: report?.generatedAt ?? null,
    results,
    score: { basis: score('basis'), erweitert: score('erweitert') },
  };
}

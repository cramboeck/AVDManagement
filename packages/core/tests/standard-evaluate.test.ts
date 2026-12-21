/**
 * Tests: Bewertung gegen den Sicherheitsstandard SEC-BASELINE-KMU
 */

import { describe, it, expect } from 'vitest';
import { evaluateStandard, SEC_BASELINE_KMU } from '../src/standards/index.js';
import type { SecurityCheck, SecurityCheckReport, SecurityCheckStatus, StandardAttestation, StandardCatalog } from '@zerostress/types';

const now = new Date('2026-12-21T12:00:00Z');

const check = (id: string, status: SecurityCheckStatus): SecurityCheck => ({ id, category: 'identity', title: id, status, summary: `${id} ${status}`, recommendation: '', evidence: {}, docsUrl: null, weight: 2 });
const report = (checks: SecurityCheck[]): SecurityCheckReport => ({ checks, counts: { pass: 0, warn: 0, fail: 0, unknown: 0, 'not-applicable': 0 }, scorePercent: null, unavailableSources: [], generatedAt: '2026-12-21T11:00:00Z' });
const attest = (measureId: string, over: Partial<StandardAttestation> = {}): StandardAttestation => ({ measureId, status: 'confirmed', comment: 'ok', evidenceRef: null, validUntil: null, attestedByEmail: 'a@x.de', attestedAt: '2026-12-01T00:00:00Z', catalogVersion: '1.1', ...over });

const catalog: StandardCatalog = {
  id: 'T',
  title: 'Test',
  version: '1',
  measures: [
    { id: 'A', area: 'identitaet', level: 'basis', kind: 'massnahme', title: 'A', description: '', evidence: 'beleg', checkIds: ['c1', 'c2'], hint: null },
    { id: 'B', area: 'daten', level: 'basis', kind: 'massnahme', title: 'B', description: '', evidence: 'beleg', checkIds: [], hint: null },
    { id: 'C', area: 'geraete', level: 'erweitert', kind: 'massnahme', title: 'C', description: '', evidence: 'beleg', checkIds: ['c3'], hint: null },
  ],
};

const statusOf = (r: ReturnType<typeof evaluateStandard>, id: string) => r.results.find((x) => x.measure.id === id)!;

describe('evaluateStandard', () => {
  it('takes the worst mapped check and lets no attestation overrule a failing check', () => {
    expect(statusOf(evaluateStandard(catalog, report([check('c1', 'pass'), check('c2', 'pass')]), [], now), 'A')).toMatchObject({ status: 'fulfilled', source: 'automatic' });
    expect(statusOf(evaluateStandard(catalog, report([check('c1', 'pass'), check('c2', 'warn')]), [], now), 'A').status).toBe('partial');
    expect(statusOf(evaluateStandard(catalog, report([check('c1', 'fail'), check('c2', 'pass')]), [attest('A')], now), 'A')).toMatchObject({ status: 'open', source: 'automatic' });
  });

  it('accepts an attestation when the checks cannot be evaluated', () => {
    const r = evaluateStandard(catalog, report([check('c1', 'unknown'), check('c2', 'pass')]), [], now);
    expect(statusOf(r, 'A')).toMatchObject({ status: 'unknown', source: 'none' });
    const confirmed = evaluateStandard(catalog, report([check('c1', 'unknown')]), [attest('A')], now);
    expect(statusOf(confirmed, 'A')).toMatchObject({ status: 'fulfilled', source: 'attestation' });
  });

  it('manual measures: open without attestation, expired after validUntil, warns 30 days ahead', () => {
    expect(statusOf(evaluateStandard(catalog, null, [], now), 'B').status).toBe('open');
    expect(statusOf(evaluateStandard(catalog, null, [attest('B', { validUntil: '2026-12-01T00:00:00Z' })], now), 'B').status).toBe('expired');
    const soon = statusOf(evaluateStandard(catalog, null, [attest('B', { validUntil: '2027-01-10T00:00:00Z' })], now), 'B');
    expect(soon).toMatchObject({ status: 'fulfilled', expiresSoon: true });
  });

  it('not-applicable by attestation or because every mapped check is not applicable', () => {
    expect(statusOf(evaluateStandard(catalog, report([check('c3', 'fail')]), [attest('C', { status: 'not-applicable', comment: 'keine Geraete' })], now), 'C').status).toBe('not-applicable');
    expect(statusOf(evaluateStandard(catalog, report([check('c3', 'not-applicable')]), [], now), 'C')).toMatchObject({ status: 'not-applicable', source: 'automatic' });
  });

  it('scores per level, partial counts half, not-applicable is left out', () => {
    const r = evaluateStandard(catalog, report([check('c1', 'pass'), check('c2', 'warn'), check('c3', 'not-applicable')]), [attest('B')], now);
    expect(r.score.basis).toEqual({ total: 2, fulfilled: 1, partial: 1, open: 0, notApplicable: 0, percent: 75 });
    expect(r.score.erweitert).toMatchObject({ total: 1, notApplicable: 1, percent: null });
    expect(r.checksGeneratedAt).toBe('2026-12-21T11:00:00Z');
  });
});

describe('SEC-BASELINE-KMU catalog', () => {
  it('has unique ids and only known check ids', () => {
    const ids = SEC_BASELINE_KMU.measures.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    const known = new Set([
      'mfa-all-users', 'mfa-registered-users', 'mfa-exclusions', 'admin-separate-accounts', 'global-admins', 'admin-phishing-resistant', 'legacy-auth-blocked', 'laps-enabled',
      'device-encryption', 'bitlocker-escrow', 'antivirus-active', 'update-ring-present', 'windows-current-cu', 'windows-supported-release', 'screen-lock', 'mobile-protection', 'edr-coverage',
      'spf', 'dkim', 'dmarc', 'external-forwarding', 'mailbox-forwarding', 'mx-filter',
    ]);
    for (const m of SEC_BASELINE_KMU.measures) for (const c of m.checkIds) expect(known.has(c), `${m.id} -> ${c}`).toBe(true);
    // 45 aus dem Katalog vom 19.12. plus ID-08 (LAPS) und GER-08 (EDR)
    expect(SEC_BASELINE_KMU.measures.length).toBe(47);
  });
});

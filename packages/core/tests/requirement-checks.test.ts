/**
 * Tests: Pruefungen fuer Basisanforderungen (SEC-BASELINE-KMU)
 */

import { describe, it, expect } from 'vitest';
import { evaluateRequirementChecks, evaluateMailDomainChecks, evaluateMxFilter, gatewayFor, type MailDomainRecords, type RequirementDevice } from '../src/security/requirement-checks.js';
import type { ConditionalAccessPolicy } from '../src/providers/policy-provider.js';
import type { HardeningSummary, MfaRegistrationSummary } from '@zerostress/types';

const byId = (checks: ReturnType<typeof evaluateRequirementChecks>, id: string) => checks.find((c) => c.id === id);

const registration = (over: Partial<MfaRegistrationSummary> = {}) => ({
  available: true as const,
  data: { totalUsers: 10, mfaRegistered: 10, mfaCapable: 10, passwordlessCapable: 2, ssprRegistered: 5, admins: 2, adminsWithoutMfa: 0, usersWithoutMfa: [], adminsWithoutPhishingResistant: [], ...over },
});

const policy = (over: Partial<ConditionalAccessPolicy> & { excludeUsers?: string[]; excludeGroups?: string[]; roles?: string[]; strength?: boolean }): ConditionalAccessPolicy =>
  ({
    id: 'p',
    displayName: 'MFA all',
    state: 'enabled',
    conditions: {
      users: { includeUsers: over.roles ? [] : ['All'], excludeUsers: over.excludeUsers ?? [], excludeGroups: over.excludeGroups ?? [], includeRoles: over.roles ?? [] },
      applications: { includeApplications: ['All'] },
    },
    grantControls: { builtInControls: over.strength ? [] : ['mfa'], authenticationStrength: over.strength ? { id: 'phish' } : null },
  }) as unknown as ConditionalAccessPolicy;

const device = (over: Partial<RequirementDevice>): RequirementDevice => ({ managedDeviceId: 'm1', azureAdDeviceId: 'AAD-1', name: 'PC1', platform: 'windows', isEncrypted: true, ...over });

describe('identity requirements', () => {
  it('ID-01: lists accounts without MFA and reports unknown without the report', () => {
    const fail = evaluateRequirementChecks({ registration: registration({ mfaRegistered: 8, usersWithoutMfa: [{ userPrincipalName: 'a@x.de', displayName: 'A' }, { userPrincipalName: 'b@x.de', displayName: 'B' }] }) });
    expect(byId(fail, 'mfa-registered-users')).toMatchObject({ status: 'fail', evidence: { missing: 2 } });
    expect(byId(fail, 'mfa-registered-users')!.summary).toContain('a@x.de');
    expect(byId(evaluateRequirementChecks({ registration: registration() }), 'mfa-registered-users')!.status).toBe('pass');
    const premium = evaluateRequirementChecks({ registration: { available: false, reason: 'premium-required', missingPermission: null, detail: null } });
    expect(byId(premium, 'mfa-registered-users')).toMatchObject({ status: 'unknown' });
    expect(byId(premium, 'mfa-registered-users')!.summary).toContain('P1');
  });

  it('ID-01: tolerates break-glass exclusions but warns on more', () => {
    const ok = evaluateRequirementChecks({ conditionalAccess: { available: true, data: [policy({ excludeUsers: ['bg1', 'bg2'] })] } });
    expect(byId(ok, 'mfa-exclusions')!.status).toBe('pass');
    const many = evaluateRequirementChecks({ conditionalAccess: { available: true, data: [policy({ excludeUsers: ['a', 'b', 'c'], excludeGroups: ['g1', 'g2'] })] } });
    expect(byId(many, 'mfa-exclusions')).toMatchObject({ status: 'warn', evidence: { excludedUsers: 3, excludedGroups: 2 } });
  });

  it('ID-04: flags admin roles on accounts with a mailbox license, ignores disabled ones', () => {
    const checks = evaluateRequirementChecks({
      admins: {
        available: true,
        data: [
          { id: '1', displayName: 'Chef', userPrincipalName: 'chef@x.de', roles: ['Global Administrator'], accountEnabled: true, hasMailboxLicense: true },
          { id: '2', displayName: 'Adm', userPrincipalName: 'adm-chef@x.de', roles: ['Global Administrator'], accountEnabled: true, hasMailboxLicense: false },
          { id: '3', displayName: 'Old', userPrincipalName: 'old@x.de', roles: ['User Administrator'], accountEnabled: false, hasMailboxLicense: true },
        ],
      },
    });
    expect(byId(checks, 'admin-separate-accounts')).toMatchObject({ status: 'fail', evidence: { dailyAccounts: 1 } });
    expect(byId(checks, 'admin-separate-accounts')!.summary).toContain('chef@x.de (Global Administrator)');
  });

  it('ID-05: passes only with phishing-resistant methods and an enforced strength for admins', () => {
    const strength = { available: true as const, data: [policy({ roles: ['62e90394-69f5-4237-9190-012177145e10'], strength: true })] };
    expect(byId(evaluateRequirementChecks({ registration: registration(), conditionalAccess: strength }), 'admin-phishing-resistant')!.status).toBe('pass');
    const missing = evaluateRequirementChecks({ registration: registration({ adminsWithoutPhishingResistant: [{ userPrincipalName: 'adm@x.de', displayName: 'Adm' }] }), conditionalAccess: strength });
    expect(byId(missing, 'admin-phishing-resistant')).toMatchObject({ status: 'warn', evidence: { withoutPhishingResistant: 1 } });
    expect(byId(evaluateRequirementChecks({ registration: registration(), conditionalAccess: { available: true, data: [] } }), 'admin-phishing-resistant')!.status).toBe('warn');
  });
});

describe('device requirements', () => {
  it('GER-01: encryption of Windows and Mac devices, mobile devices ignored', () => {
    const checks = evaluateRequirementChecks({ devices: [device({}), device({ managedDeviceId: 'm2', name: 'MAC1', platform: 'macos', isEncrypted: false }), device({ managedDeviceId: 'm3', platform: 'ios', isEncrypted: false })] });
    expect(byId(checks, 'device-encryption')).toMatchObject({ status: 'fail', evidence: { unencrypted: 1, devices: 2 } });
    expect(byId(evaluateRequirementChecks({ devices: [device({ platform: 'android' })] }), 'device-encryption')!.status).toBe('not-applicable');
  });

  it('GER-01: BitLocker key escrow compared case-insensitively', () => {
    const devices = [device({}), device({ managedDeviceId: 'm2', azureAdDeviceId: 'aad-2', name: 'PC2' })];
    const checks = evaluateRequirementChecks({ devices, bitlockerEscrow: { available: true, data: ['aad-1'] } });
    expect(byId(checks, 'bitlocker-escrow')).toMatchObject({ status: 'fail', evidence: { missing: 1 } });
    expect(byId(checks, 'bitlocker-escrow')!.summary).toContain('PC2');
    const denied = evaluateRequirementChecks({ devices, bitlockerEscrow: { available: false, reason: 'permission-missing', missingPermission: 'BitLockerKey.ReadBasic.All', detail: null } });
    expect(byId(denied, 'bitlocker-escrow')!.summary).toContain('BitLockerKey.ReadBasic.All');
  });

  it('GER-02: real-time protection off fails, overdue signatures warn, no reports are unknown', () => {
    const devices = [device({}), device({ managedDeviceId: 'm2', name: 'PC2' })];
    const off = evaluateRequirementChecks({ devices, protection: { available: true, data: [{ managedDeviceId: 'm1', malwareProtectionEnabled: true, realTimeProtectionEnabled: false, signatureUpdateOverdue: false }] } });
    expect(byId(off, 'antivirus-active')).toMatchObject({ status: 'fail', evidence: { protectionOff: 1 } });
    const stale = evaluateRequirementChecks({ devices, protection: { available: true, data: [{ managedDeviceId: 'm2', malwareProtectionEnabled: true, realTimeProtectionEnabled: true, signatureUpdateOverdue: true }] } });
    expect(byId(stale, 'antivirus-active')!.status).toBe('warn');
    expect(byId(evaluateRequirementChecks({ devices, protection: { available: true, data: [] } }), 'antivirus-active')!.status).toBe('unknown');
  });

  it('GER-08: EDR coverage for Windows and Mac, unknown when Defender is not readable', () => {
    const devices = [device({ defenderOnboarded: true }), device({ managedDeviceId: 'm2', name: 'MAC1', platform: 'macos', defenderOnboarded: false }), device({ managedDeviceId: 'm3', platform: 'ios', defenderOnboarded: false })];
    const checks = evaluateRequirementChecks({ devices, defenderSource: { available: true, data: { count: 1 } } });
    expect(byId(checks, 'edr-coverage')).toMatchObject({ status: 'fail', evidence: { missing: 1, devices: 2 } });
    const unlicensed = evaluateRequirementChecks({ devices, defenderSource: { available: false, reason: 'not-licensed', missingPermission: null, detail: null } });
    expect(byId(unlicensed, 'edr-coverage')!.status).toBe('unknown');
  });

  it('ID-08: LAPS per Windows device, warn when only some devices miss it', () => {
    const devices = [device({}), device({ managedDeviceId: 'm2', azureAdDeviceId: 'AAD-2', name: 'PC2' })];
    expect(byId(evaluateRequirementChecks({ devices, lapsDevices: { available: true, data: ['aad-1', 'aad-2'] } }), 'laps-enabled')!.status).toBe('pass');
    expect(byId(evaluateRequirementChecks({ devices, lapsDevices: { available: true, data: ['aad-1'] } }), 'laps-enabled')).toMatchObject({ status: 'warn', evidence: { missing: 1 } });
    expect(byId(evaluateRequirementChecks({ devices, lapsDevices: { available: true, data: [] } }), 'laps-enabled')!.status).toBe('fail');
  });

  it('GER-05: screen lock from the hardening control', () => {
    const hardening = (failing: number, passing: number) => ({ devicesReporting: 3, staleDevices: 0, scorePercent: 80, devices: [], controls: [{ id: 'screen-lock-5min', area: 'system', title: 't', recommendation: 'r', weight: 2, failing, passing, notApplicable: 0, unreadable: 0 }] }) as unknown as HardeningSummary;
    expect(byId(evaluateRequirementChecks({ hardening: hardening(1, 2) }), 'screen-lock')!.status).toBe('fail');
    expect(byId(evaluateRequirementChecks({ hardening: hardening(0, 3) }), 'screen-lock')!.status).toBe('pass');
    expect(byId(evaluateRequirementChecks({ hardening: null }), 'screen-lock')!.status).toBe('unknown');
    expect(byId(evaluateRequirementChecks({}), 'screen-lock')).toBeUndefined();
  });

  it('GER-06: mobile protection via app protection or compliance per platform', () => {
    const mam = { available: true as const, data: [{ id: '1', displayName: 'iOS MAM', platform: 'ios' as const, assigned: true }] };
    expect(byId(evaluateRequirementChecks({ appProtection: mam }), 'mobile-protection')!.status).toBe('warn');
    const both = evaluateRequirementChecks({ appProtection: mam, compliance: [{ id: 'c', name: 'Android', platform: 'android', assigned: true, lastModified: null, status: null }] });
    expect(byId(both, 'mobile-protection')!.status).toBe('pass');
    const none = evaluateRequirementChecks({ appProtection: { available: true, data: [] }, devices: [device({ platform: 'ios' })] });
    expect(byId(none, 'mobile-protection')!.status).toBe('fail');
  });
});

describe('mail requirements', () => {
  const domain = (over: Partial<MailDomainRecords>): MailDomainRecords => ({
    domain: 'example.de',
    spf: 'v=spf1 include:spf.protection.outlook.com -all',
    dmarc: 'v=DMARC1; p=reject; rua=mailto:dmarc@example.de',
    dkim: { selector1: 's1', selector2: 's2' },
    mx: ['example-de.mail.protection.outlook.com'],
    error: null,
    ...over,
  });

  it('MAIL-01..03: checks every domain and names the weak one', () => {
    const checks = evaluateMailDomainChecks([domain({}), domain({ domain: 'second.de', spf: 'v=spf1 include:x ~all', dmarc: 'v=DMARC1; p=none', dkim: { selector1: null, selector2: null } })]);
    const spf = checks.find((c) => c.id === 'spf')!;
    expect(spf).toMatchObject({ status: 'warn', title: 'SPF fuer alle Maildomains' });
    expect(spf.summary).toContain('second.de');
    expect(checks.find((c) => c.id === 'dmarc')!.summary).toContain('ohne Berichtsadresse');
    expect(checks.find((c) => c.id === 'dkim')!.status).toBe('fail');
  });

  it('MAIL-03: DMARC with quarantine but without rua is only a warning', () => {
    expect(evaluateMailDomainChecks([domain({ dmarc: 'v=DMARC1; p=quarantine' })]).find((c) => c.id === 'dmarc')!.status).toBe('warn');
  });

  it('MAIL-02: missing Microsoft selectors behind a gateway are a warning, not a failure', () => {
    const viaGateway = evaluateMailDomainChecks([domain({ dkim: { selector1: null, selector2: null }, mx: ['mx01.hornetsecurity.com'] })]);
    expect(viaGateway.find((c) => c.id === 'dkim')!.status).toBe('warn');
  });

  it('MAIL-05: known filters pass, unknown MX targets warn', () => {
    expect(gatewayFor('mx01.hornetsecurity.com.')).toBe('Hornetsecurity');
    expect(evaluateMxFilter([domain({})])!.status).toBe('pass');
    expect(evaluateMxFilter([domain({ mx: ['mail.eigener-server.de'] })])).toMatchObject({ status: 'warn' });
    expect(evaluateMxFilter([domain({ mx: [] })])).toBeNull();
  });

  it('MAIL-04: external forwarding per mailbox, own domains are fine', () => {
    const tenantDomains = [{ domain: 'example.de', isDefault: true, passwordValidityPeriodInDays: null }];
    const checks = evaluateRequirementChecks({ tenantDomains, mailboxForwarding: [{ userPrincipalName: 'a@example.de', target: 'b@example.de' }, { userPrincipalName: 'c@example.de', target: 'privat@gmail.com' }] });
    expect(byId(checks, 'mailbox-forwarding')).toMatchObject({ status: 'fail', evidence: { external: 1 } });
    expect(byId(evaluateRequirementChecks({ mailboxForwarding: null }), 'mailbox-forwarding')!.status).toBe('unknown');
  });
});

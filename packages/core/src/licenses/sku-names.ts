/**
 * Lesbare Namen fuer Lizenz-SKUs (skuPartNumber aus Graph subscribedSkus).
 *
 * Quelle: Microsofts oeffentliche Liste "Product names and service plan
 * identifiers for licensing" (Microsoft Learn). Die kuratierte Liste deckt
 * die im KMU-Umfeld ueblichen SKUs ab; scripts/update-sku-names.mjs
 * erzeugt die vollstaendige Liste, die Vorrang hat. Unbekannte SKUs zeigen
 * ihre technische Kennung.
 */

import { GENERATED_SKU_NAMES } from './sku-names.generated.js';

const CURATED: Readonly<Record<string, string>> = {
  O365_BUSINESS_ESSENTIALS: 'Microsoft 365 Business Basic',
  O365_BUSINESS_PREMIUM: 'Microsoft 365 Business Standard',
  SPB: 'Microsoft 365 Business Premium',
  O365_BUSINESS: 'Microsoft 365 Apps for business',
  OFFICESUBSCRIPTION: 'Microsoft 365 Apps for enterprise',
  SMB_BUSINESS: 'Microsoft 365 Apps for business (Legacy)',
  SMB_BUSINESS_ESSENTIALS: 'Microsoft 365 Business Basic (Legacy)',
  SMB_BUSINESS_PREMIUM: 'Microsoft 365 Business Standard (Legacy)',
  STANDARDPACK: 'Office 365 E1',
  ENTERPRISEPACK: 'Office 365 E3',
  ENTERPRISEPREMIUM: 'Office 365 E5',
  DESKLESSPACK: 'Office 365 F3',
  SPE_E3: 'Microsoft 365 E3',
  SPE_E5: 'Microsoft 365 E5',
  SPE_F1: 'Microsoft 365 F3',
  DEVELOPERPACK_E5: 'Microsoft 365 E5 Developer',
  EXCHANGESTANDARD: 'Exchange Online (Plan 1)',
  EXCHANGEENTERPRISE: 'Exchange Online (Plan 2)',
  EXCHANGEDESKLESS: 'Exchange Online Kiosk',
  EXCHANGEARCHIVE_ADDON: 'Exchange Online Archiving',
  AAD_PREMIUM: 'Microsoft Entra ID P1',
  AAD_PREMIUM_P2: 'Microsoft Entra ID P2',
  EMS: 'Enterprise Mobility + Security E3',
  EMSPREMIUM: 'Enterprise Mobility + Security E5',
  INTUNE_A: 'Microsoft Intune Plan 1',
  ATP_ENTERPRISE: 'Microsoft Defender for Office 365 (Plan 1)',
  THREAT_INTELLIGENCE: 'Microsoft Defender for Office 365 (Plan 2)',
  DEFENDER_ENDPOINT_P1: 'Microsoft Defender for Endpoint P1',
  WIN_DEF_ATP: 'Microsoft Defender for Endpoint P2',
  WIN10_VDA_E3: 'Windows Enterprise E3',
  WIN10_VDA_E5: 'Windows Enterprise E5',
  PROJECT_P1: 'Project Plan 1',
  PROJECTPROFESSIONAL: 'Project Plan 3',
  VISIOCLIENT: 'Visio Plan 2',
  VISIO_PLAN1_DEPT: 'Visio Plan 1',
  POWER_BI_PRO: 'Power BI Pro',
  PBI_PREMIUM_PER_USER: 'Power BI Premium Per User',
  POWER_BI_STANDARD: 'Power BI (kostenlos)',
  MCOEV: 'Microsoft Teams Phone Standard',
  MCOMEETADV: 'Microsoft 365 Audio Conferencing',
  PHONESYSTEM_VIRTUALUSER: 'Microsoft Teams Phone Resource Account',
  Microsoft_Teams_Premium: 'Microsoft Teams Premium',
  Microsoft_Teams_Rooms_Pro: 'Microsoft Teams Rooms Pro',
  Microsoft_365_Copilot: 'Microsoft 365 Copilot',
  TEAMS_EXPLORATORY: 'Microsoft Teams Exploratory',
  FLOW_FREE: 'Power Automate (kostenlos)',
  POWERAPPS_VIRAL: 'Power Apps Plan 2 (Test)',
  POWERAPPS_DEV: 'Power Apps for Developer',
  CCIBOTS_PRIVPREV_VIRAL: 'Power Virtual Agents (Test)',
  STREAM: 'Microsoft Stream',
  WINDOWS_STORE: 'Windows Store for Business',
  RIGHTSMANAGEMENT_ADHOC: 'Rights Management Adhoc',
  MICROSOFT_BUSINESS_CENTER: 'Microsoft Business Center',
  SPZA_IW: 'App Connect IW (kostenlos)',
  RMSBASIC: 'Rights Management Basic',
  MICROSOFT_AGENT_FRONTIER_NO_TEAMS: 'Microsoft Agent (Frontier-Programm)',
};

// Kostenlose oder virale Angebote: zaehlen nicht als gekaufte Lizenzen
const FREE_SKUS: ReadonlySet<string> = new Set([
  'FLOW_FREE',
  'POWER_BI_STANDARD',
  'POWERAPPS_VIRAL',
  'POWERAPPS_DEV',
  'CCIBOTS_PRIVPREV_VIRAL',
  'TEAMS_EXPLORATORY',
  'STREAM',
  'WINDOWS_STORE',
  'RIGHTSMANAGEMENT_ADHOC',
  'MICROSOFT_BUSINESS_CENTER',
  'SPZA_IW',
  'RMSBASIC',
  // Frontier: Vorabprogramm von Microsoft, ohne Kauf zugeteilt
  'MICROSOFT_AGENT_FRONTIER_NO_TEAMS',
]);

// Windows 365: CPC_B_4C_16RAM_128GB -> "Windows 365 Business 4 vCPU, 16 GB RAM, 128 GB"
const W365 = /^CPC_([BE])_(\d+)C_(\d+)(?:GB)?RAM_(\d+)GB$/;

export function skuDisplayName(skuPartNumber: string): string {
  const known = GENERATED_SKU_NAMES[skuPartNumber] ?? CURATED[skuPartNumber];
  if (known) return known;
  const w = W365.exec(skuPartNumber);
  if (w) return `Windows 365 ${w[1] === 'B' ? 'Business' : 'Enterprise'} ${w[2]} vCPU, ${w[3]} GB RAM, ${w[4]} GB`;
  return skuPartNumber;
}

export function isFreeSku(skuPartNumber: string): boolean {
  return FREE_SKUS.has(skuPartNumber);
}

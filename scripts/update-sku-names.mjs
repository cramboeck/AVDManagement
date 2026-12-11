#!/usr/bin/env node
/**
 * Erzeugt packages/core/src/licenses/sku-names.generated.ts aus Microsofts
 * CSV "Product names and service plan identifiers for licensing".
 *
 *   node scripts/update-sku-names.mjs                 # laedt die CSV von Microsoft
 *   node scripts/update-sku-names.mjs pfad/zur.csv    # nutzt eine heruntergeladene Datei
 *
 * Spalten der CSV: Product_Display_Name, String_Id, GUID, ...
 * Nur String_Id -> Product_Display_Name wird uebernommen.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CSV_URL = 'https://download.microsoft.com/download/e/3/e/e3e9faf2-f28b-490a-9ada-c6089a1fc5b0/Product%20names%20and%20service%20plan%20identifiers%20for%20licensing.csv';
const target = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'core', 'src', 'licenses', 'sku-names.generated.ts');

// CSV mit Anfuehrungszeichen und Kommas in Feldern
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const source = process.argv[2];
const text = source ? readFileSync(source, 'utf8') : await (await fetch(CSV_URL)).text();
const [header, ...rows] = parseCsv(text.replace(/^﻿/, ''));
const nameIdx = header.indexOf('Product_Display_Name');
const idIdx = header.indexOf('String_Id');
if (nameIdx < 0 || idIdx < 0) throw new Error('Unexpected CSV header: ' + header.join(','));

const names = new Map();
for (const r of rows) {
  const id = (r[idIdx] ?? '').trim();
  const name = (r[nameIdx] ?? '').trim();
  if (id && name && !names.has(id)) names.set(id, name);
}

const entries = [...names.entries()].sort(([a], [b]) => a.localeCompare(b));
const body = entries.map(([id, name]) => `  ${JSON.stringify(id)}: ${JSON.stringify(name)},`).join('\n');
writeFileSync(target, `/**
 * Erzeugt von scripts/update-sku-names.mjs aus Microsofts Liste
 * "Product names and service plan identifiers for licensing".
 * Nicht von Hand bearbeiten. Stand: ${new Date().toISOString().slice(0, 10)}, ${entries.length} SKUs.
 */

export const GENERATED_SKU_NAMES: Readonly<Record<string, string>> = {
${body}
};
`);
console.log(`Wrote ${entries.length} SKU names to ${target}`);

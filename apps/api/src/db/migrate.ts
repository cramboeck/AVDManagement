/**
 * Versionierte Migrationen anwenden (npm run db:migrate)
 *
 * Fuer den Server statt drizzle-kit push: push fragt interaktiv und kann bei
 * Typaenderungen Tabellen leeren. Migrationen liegen unter apps/api/drizzle
 * und werden mit "npm run db:generate" aus schema.ts erzeugt.
 *
 * Datenbanken, die bisher per push angelegt wurden, haben die Tabellen schon,
 * aber kein Migrationsprotokoll. Fuer sie wird die erste Migration (baseline)
 * als angewendet eingetragen, statt sie erneut auszufuehren.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';

const here = dirname(fileURLToPath(import.meta.url));
// Gleicher Pfad aus src/db (tsx) und dist/db (gebaut)
const apiRoot = resolve(here, '..', '..');
export const MIGRATIONS_FOLDER = resolve(apiRoot, 'drizzle');
const MIGRATIONS_SCHEMA = 'drizzle';
const MIGRATIONS_TABLE = '__drizzle_migrations';

export interface DatabaseState {
  // Anzahl Eintraege im Migrationsprotokoll (0, wenn die Tabelle fehlt)
  appliedMigrations: number;
  // Tabellen der Anwendung vorhanden (Datenbank wurde frueher per push angelegt)
  hasApplicationTables: boolean;
}

export type MigrationPlan = 'fresh' | 'adopt-baseline' | 'incremental';

/** Entscheidet, wie eine Datenbank auf den Migrationsstand gebracht wird. */
export function planMigration(state: DatabaseState): MigrationPlan {
  if (state.appliedMigrations > 0) return 'incremental';
  return state.hasApplicationTables ? 'adopt-baseline' : 'fresh';
}

interface JournalEntry {
  idx: number;
  when: number;
  tag: string;
}

function readJournal(folder: string): JournalEntry[] {
  const journal = JSON.parse(readFileSync(resolve(folder, 'meta', '_journal.json'), 'utf8')) as { entries: JournalEntry[] };
  return journal.entries.sort((a, b) => a.idx - b.idx);
}

/** Hash wie der drizzle-Migrator: SHA-256 ueber den Dateiinhalt. */
export function migrationHash(sqlText: string): string {
  return createHash('sha256').update(sqlText).digest('hex');
}

function loadRootEnv(): void {
  const candidates = ['.env.local', '.env'].map((name) => resolve(apiRoot, '..', '..', name));
  const envFile = candidates.find((path) => existsSync(path));
  if (envFile) config({ path: envFile });
}

async function main(): Promise<void> {
  loadRootEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');

  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const [{ exists: hasProtocol }] = await sql<{ exists: boolean }[]>`select to_regclass(${`${MIGRATIONS_SCHEMA}.${MIGRATIONS_TABLE}`}) is not null as exists`;
    const applied = hasProtocol ? Number((await sql.unsafe(`select count(*)::int as n from "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`))[0].n) : 0;
    const [{ exists: hasTables }] = await sql<{ exists: boolean }[]>`select to_regclass('public.managed_tenants') is not null as exists`;
    const plan = planMigration({ appliedMigrations: applied, hasApplicationTables: hasTables });

    if (plan === 'adopt-baseline') {
      const [baseline] = readJournal(MIGRATIONS_FOLDER);
      if (!baseline) throw new Error(`No migrations found in ${MIGRATIONS_FOLDER}`);
      const text = readFileSync(resolve(MIGRATIONS_FOLDER, `${baseline.tag}.sql`), 'utf8');
      // Protokoll wie der Migrator anlegen und die Baseline als angewendet eintragen
      await sql.unsafe(`create schema if not exists "${MIGRATIONS_SCHEMA}"`);
      await sql.unsafe(`create table if not exists "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" (id serial primary key, hash text not null, created_at bigint)`);
      await sql.unsafe(`insert into "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" (hash, created_at) values ($1, $2)`, [migrationHash(text), baseline.when]);
      console.log(`Existing database adopted: migration ${baseline.tag} marked as applied (schema was created by db:push; run db:push once before if the code changed since)`);
    }

    await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS_FOLDER, migrationsSchema: MIGRATIONS_SCHEMA, migrationsTable: MIGRATIONS_TABLE });
    const total = Number((await sql.unsafe(`select count(*)::int as n from "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`))[0].n);
    console.log(`Migrations up to date (${total} applied, plan: ${plan})`);
  } finally {
    await sql.end();
  }
}

// Nur als Skript ausfuehren, nicht beim Import im Test
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: Error) => {
    console.error('db:migrate failed:', error.message);
    process.exit(1);
  });
}

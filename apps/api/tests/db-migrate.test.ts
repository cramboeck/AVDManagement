/**
 * Tests: Entscheidung, wie eine Datenbank auf den Migrationsstand kommt
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MIGRATIONS_FOLDER, migrationHash, planMigration } from '../src/db/migrate.js';

describe('planMigration', () => {
  it('runs all migrations on an empty database', () => {
    expect(planMigration({ appliedMigrations: 0, hasApplicationTables: false })).toBe('fresh');
  });

  it('adopts a database created by db:push instead of recreating its tables', () => {
    expect(planMigration({ appliedMigrations: 0, hasApplicationTables: true })).toBe('adopt-baseline');
  });

  it('only applies newer migrations once a protocol exists', () => {
    expect(planMigration({ appliedMigrations: 3, hasApplicationTables: true })).toBe('incremental');
  });
});

describe('migration files', () => {
  it('has a baseline migration in the journal with a stable hash', () => {
    const journal = JSON.parse(readFileSync(resolve(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8')) as { entries: Array<{ tag: string }> };
    expect(journal.entries[0]?.tag).toMatch(/^0000_/);
    const text = readFileSync(resolve(MIGRATIONS_FOLDER, `${journal.entries[0].tag}.sql`), 'utf8');
    expect(migrationHash(text)).toMatch(/^[0-9a-f]{64}$/);
  });
});

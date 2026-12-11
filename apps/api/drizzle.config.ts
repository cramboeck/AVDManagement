import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from 'dotenv';
import { defineConfig } from 'drizzle-kit';

// Gemeinsame .env.local im Monorepo-Root (wie die API), damit push/generate dieselbe Datenbank treffen
const rootEnv = ['.env.local', '.env'].map((name) => resolve(__dirname, '..', '..', name)).find((path) => existsSync(path));
if (rootEnv) config({ path: rootEnv });

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  // Versionierte Migrationen; auf dem Server werden nur diese angewendet (npm run db:migrate)
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgresql://zerostress:dev_password_only@127.0.0.1:5432/zerostress',
  },
});

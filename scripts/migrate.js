// Applies pending migrations from ./drizzle. Used locally, in Docker at start-up, and in the Vercel build.
// Run with: node --env-file-if-exists=.env scripts/migrate.js
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';

// DATABASE_* wins; TURSO_* are the names the Turso integration on Vercel creates.
const url = process.env.DATABASE_URL || process.env.TURSO_DATABASE_URL || 'file:./data/vaultear.db';
if (url.startsWith('file:')) mkdirSync(dirname(url.slice('file:'.length)), { recursive: true });

const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN || undefined });
await migrate(drizzle(client), { migrationsFolder: './drizzle' });
client.close();
console.log('Migrations applied.');

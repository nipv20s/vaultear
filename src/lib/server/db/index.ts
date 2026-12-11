import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { building } from '$app/env';
import {
	DATABASE_AUTH_TOKEN,
	DATABASE_URL,
	TURSO_AUTH_TOKEN,
	TURSO_DATABASE_URL
} from '$app/env/private';
import * as schema from './schema.ts';

/**
 * The connection opens on first use, not on import: SvelteKit imports server modules
 * while analysing routes at build time, and the build must not touch the database.
 */
let client: Client | null = null;
let ready: Promise<void> | null = null;

function connect(): Client {
	if (building) throw new Error('The database is not available during the build');
	if (client) return client;
	// DATABASE_* wins; TURSO_* are the names the Turso integration on Vercel creates.
	const url = DATABASE_URL || TURSO_DATABASE_URL || 'file:./data/vaultear.db';
	const authToken = DATABASE_AUTH_TOKEN || TURSO_AUTH_TOKEN || undefined;
	const isFile = url.startsWith('file:');
	if (isFile) mkdirSync(dirname(url.slice('file:'.length)), { recursive: true });
	client = createClient({ url, authToken });
	// SQLite files ship with foreign keys off; cascading deletes rely on them.
	if (isFile) ready = client.executeMultiple('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
	return client;
}

/** Waits for connection setup (pragmas) before the first query. Cheap after that. */
export async function dbReady() {
	connect();
	await ready;
}

class LazyLibsqlClient {}

const lazyClient = new Proxy(new LazyLibsqlClient() as unknown as Client, {
	get(target, prop) {
		// drizzle() inspects `constructor` to tell a client from a config object; answer
		// without connecting so the build's route analysis never opens the database.
		if (prop === 'constructor') return Reflect.get(target, prop);
		const c = connect();
		const v = Reflect.get(c, prop, c);
		return typeof v === 'function' ? v.bind(c) : v;
	}
});

export const db = drizzle(lazyClient, { schema });
export { schema };

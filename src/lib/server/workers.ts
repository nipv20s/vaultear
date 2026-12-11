import { error, type RequestEvent } from '@sveltejs/kit';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { randomToken, sha256Hex, uuidv7 } from './crypto';
import { db } from './db';
import { workers } from './db/schema';
import { hit, MINUTE } from './ratelimit';
import { isLocked } from './settings';

/** Worker tokens are recognisable in logs and secret scanners, and never stored in clear. */
export const WORKER_TOKEN_PREFIX = 'vew_';
export const MAX_WORKERS = 5;

export type Worker = typeof workers.$inferSelect;

export async function listWorkers() {
	return db.select().from(workers).where(isNull(workers.revokedAt)).orderBy(desc(workers.createdAt));
}

/** Returns the token once. Only its hash is kept. */
export async function createWorker(name: string, createdBy: string) {
	const active = await listWorkers();
	if (active.length >= MAX_WORKERS) throw new Error(`Up to ${MAX_WORKERS} workers`);
	const token = WORKER_TOKEN_PREFIX + randomToken();
	const id = uuidv7();
	await db.insert(workers).values({ id, name, tokenHash: sha256Hex(token), createdBy });
	return { id, token };
}

export async function revokeWorker(id: string) {
	await db.update(workers).set({ revokedAt: new Date() }).where(eq(workers.id, id));
}

/**
 * Authenticates a worker request by its bearer token. Cookies are never read here,
 * so a browser session can't act as a worker and a worker token can't open pages.
 */
export async function requireWorker(event: RequestEvent): Promise<Worker> {
	const auth = event.request.headers.get('authorization') ?? '';
	const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
	if (!token.startsWith(WORKER_TOKEN_PREFIX) || token.length > 100) error(401, 'Worker token required');
	const worker = await db
		.select()
		.from(workers)
		.where(and(eq(workers.tokenHash, sha256Hex(token)), isNull(workers.revokedAt)))
		.get();
	if (!worker) error(401, 'Unknown or revoked worker token');
	if (!(await hit(`worker:${worker.id}`, 120, MINUTE))) error(429, 'Slow down');
	if (await isLocked()) error(503, 'This VaultEar is locked by its owner');
	return worker;
}

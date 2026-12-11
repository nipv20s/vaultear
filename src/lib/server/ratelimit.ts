import { sql } from 'drizzle-orm';
import { db } from './db';
import { rateLimits } from './db/schema';

/**
 * Fixed-window rate limit stored in the database, so it holds across serverless
 * instances without an extra service. Returns false once `limit` is exceeded.
 */
export async function hit(key: string, limit: number, windowMs: number): Promise<boolean> {
	const now = Date.now();
	const windowStart = now - (now % windowMs);
	const row = await db
		.insert(rateLimits)
		.values({ key, windowStart, count: 1 })
		.onConflictDoUpdate({
			target: rateLimits.key,
			set: {
				count: sql`CASE WHEN ${rateLimits.windowStart} = ${windowStart} THEN ${rateLimits.count} + 1 ELSE 1 END`,
				windowStart
			}
		})
		.returning({ count: rateLimits.count })
		.get();
	return row.count <= limit;
}

export async function reset(key: string) {
	await db.delete(rateLimits).where(sql`${rateLimits.key} = ${key}`);
}

export const MINUTE = 60_000;

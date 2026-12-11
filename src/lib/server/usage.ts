import { count, gte, sql, sum } from 'drizzle-orm';
import { db } from './db/index.ts';
import { plays, tracks } from './db/schema.ts';
import { monthStartUtc } from '#lib/usage.ts';

export type Usage = {
	storedBytes: number;
	trackCount: number;
	audioMs: number;
	uploadsThisMonth: number;
	playsThisMonth: number;
	listenedMsThisMonth: number;
	/** Start of the current month in UTC: storage providers bill by UTC calendar month. */
	monthStart: number;
};

/** Instance-wide totals for the Admin page. Three aggregate queries. */
export async function loadUsage(now = new Date()): Promise<Usage> {
	const since = monthStartUtc(now);
	const [stored, uploads, played] = await Promise.all([
		db
			.select({
				bytes: sum(tracks.sizeBytes),
				n: sql<number>`count(case when ${tracks.status} = 'ready' then 1 end)`,
				ms: sql<number>`coalesce(sum(case when ${tracks.status} = 'ready' then ${tracks.durationMs} end), 0)`
			})
			.from(tracks)
			.get(),
		db.select({ n: count() }).from(tracks).where(gte(tracks.createdAt, since)).get(),
		db
			.select({
				n: sql<number>`count(case when ${plays.counted} then 1 end)`,
				ms: sql<number>`coalesce(sum(${plays.listenedMs}), 0)`
			})
			.from(plays)
			.where(gte(plays.startedAt, since))
			.get()
	]);
	return {
		// Pending uploads count too: their bytes are already in storage or about to be.
		storedBytes: Number(stored?.bytes ?? 0),
		trackCount: Number(stored?.n ?? 0),
		audioMs: Number(stored?.ms ?? 0),
		uploadsThisMonth: Number(uploads?.n ?? 0),
		playsThisMonth: Number(played?.n ?? 0),
		listenedMsThisMonth: Number(played?.ms ?? 0),
		monthStart: since.getTime()
	};
}

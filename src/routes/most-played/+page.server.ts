import { and, count, desc, eq, gte, inArray } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { plays, trackMeta, tracks, users } from '#lib/server/db/schema.ts';
import { requireUser } from '#lib/server/guards.ts';
import { toView, visibleTo } from '#lib/server/tracks.ts';
import type { PageServerLoad } from './$types';

const PERIODS = {
	all: null,
	'30d': () => new Date(Date.now() - 30 * 24 * 3600 * 1000),
	year: () => new Date(new Date().getFullYear(), 0, 1)
} as const;
type Period = keyof typeof PERIODS;

const LIMIT = 50;

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const p = event.url.searchParams.get('period');
	const period: Period = p === '30d' || p === 'year' ? p : 'all';
	const since = PERIODS[period]?.() ?? null;

	const n = count(plays.id);
	const top = await db
		.select({ trackId: plays.trackId, plays: n })
		.from(plays)
		.innerJoin(tracks, eq(tracks.id, plays.trackId))
		.where(
			and(
				eq(plays.userId, user.id),
				eq(plays.counted, true),
				visibleTo(user.id),
				since ? gte(plays.startedAt, since) : undefined
			)
		)
		.groupBy(plays.trackId)
		.orderBy(desc(n))
		.limit(LIMIT);

	if (!top.length) return { period, tracks: [], counts: {} };

	const rows = await db
		.select({
			id: tracks.id,
			ownerId: tracks.ownerId,
			shared: tracks.shared,
			durationMs: tracks.durationMs,
			createdAt: tracks.createdAt,
			title: trackMeta.title,
			artist: trackMeta.artist,
			album: trackMeta.album,
			genre: trackMeta.genreNorm,
			year: trackMeta.year,
			ownerName: users.displayName
		})
		.from(tracks)
		.innerJoin(trackMeta, eq(trackMeta.trackId, tracks.id))
		.innerJoin(users, eq(users.id, tracks.ownerId))
		.where(inArray(tracks.id, top.map((t) => t.trackId)));

	const byId = new Map(rows.map((r) => [r.id, toView(r, user.id)]));
	return {
		period,
		tracks: top.map((t) => byId.get(t.trackId)).filter((t) => t !== undefined),
		counts: Object.fromEntries(top.map((t) => [t.trackId, t.plays]))
	};
};

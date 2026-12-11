import { and, desc, eq, sql } from 'drizzle-orm';
import type { ProposerTrack } from '#lib/proposer.ts';
import type { TrackView } from '#lib/types.ts';
import { db } from './db';
import { plays, trackMeta, tracks, users } from './db/schema';
import { toView, viewColumns, visibleTo } from './tracks';

/** A visible track plus the viewer's own listening stats: what smart rules and the proposer read. */
export type LibTrack = TrackView & ProposerTrack;

/**
 * Every track the user may play, with their counted plays and last play time.
 * Smart playlists and suggestions are computed from this in memory: a library of
 * a few thousand tracks is a few hundred KB, cheaper than translating rules to SQL.
 */
export async function loadLibrary(userId: string): Promise<LibTrack[]> {
	const stats = db
		.select({
			trackId: plays.trackId,
			n: sql<number>`count(*)`.as('n'),
			last: sql<number>`max(${plays.startedAt})`.as('last')
		})
		.from(plays)
		.where(and(eq(plays.userId, userId), eq(plays.counted, true)))
		.groupBy(plays.trackId)
		.as('stats');

	const rows = await db
		.select({ ...viewColumns, bpm: trackMeta.bpm, n: stats.n, last: stats.last })
		.from(tracks)
		.innerJoin(trackMeta, eq(trackMeta.trackId, tracks.id))
		.innerJoin(users, eq(users.id, tracks.ownerId))
		.leftJoin(stats, eq(stats.trackId, tracks.id))
		.where(visibleTo(userId))
		.orderBy(desc(tracks.createdAt))
		.limit(10_000);

	return rows.map((r) => ({
		...toView(r, userId),
		bpm: r.bpm,
		plays: Number(r.n ?? 0),
		lastPlayedAt: r.last == null ? null : Number(r.last)
	}));
}

/** The user's counted plays, newest first, for the played-together rule. */
export async function loadPlayHistory(userId: string, limit = 5000) {
	const rows = await db
		.select({ trackId: plays.trackId, startedAt: plays.startedAt })
		.from(plays)
		.where(and(eq(plays.userId, userId), eq(plays.counted, true)))
		.orderBy(desc(plays.startedAt))
		.limit(limit);
	return rows.map((p) => ({ trackId: p.trackId, startedAt: p.startedAt.getTime() }));
}

/** Strips the stats before sending tracks to pages that only need TrackView. */
export function viewOf(t: LibTrack): TrackView {
	const { bpm: _b, plays: _p, lastPlayedAt: _l, ...view } = t;
	return view;
}

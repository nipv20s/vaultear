import { and, desc, eq, or, sql } from 'drizzle-orm';
import type { TrackView } from '#lib/types.ts';
import { db } from './db';
import { trackMeta, tracks, users } from './db/schema';
import type { SessionUser } from './auth/session';

export const viewColumns = {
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
};

type Row = {
	id: string;
	ownerId: string;
	shared: boolean;
	durationMs: number | null;
	createdAt: Date;
	title: string | null;
	artist: string | null;
	album: string | null;
	genre: string | null;
	year: number | null;
	ownerName: string;
};

export function toView(row: Row, viewerId: string): TrackView {
	return {
		id: row.id,
		title: row.title ?? 'Untitled',
		artist: row.artist,
		album: row.album,
		genre: row.genre,
		year: row.year,
		durationMs: row.durationMs,
		shared: row.shared,
		isMine: row.ownerId === viewerId,
		ownerName: row.ownerName,
		createdAt: row.createdAt.getTime()
	};
}

/** Tracks the user may play: their own, plus tracks other members marked shared. */
export function visibleTo(userId: string) {
	return and(eq(tracks.status, 'ready'), or(eq(tracks.ownerId, userId), eq(tracks.shared, true)));
}

export async function listLibrary(user: SessionUser, scope: 'mine' | 'group'): Promise<TrackView[]> {
	const where =
		scope === 'mine'
			? and(eq(tracks.status, 'ready'), eq(tracks.ownerId, user.id))
			: and(eq(tracks.status, 'ready'), eq(tracks.shared, true));
	const rows = await db
		.select(viewColumns)
		.from(tracks)
		.innerJoin(trackMeta, eq(trackMeta.trackId, tracks.id))
		.innerJoin(users, eq(users.id, tracks.ownerId))
		.where(where)
		.orderBy(desc(tracks.createdAt))
		.limit(5000);
	return rows.map((r) => toView(r, user.id));
}

/** Loads a playable track, or null when it does not exist or the user may not see it. */
export async function findPlayable(trackId: string, userId: string) {
	return (
		(await db
			.select({ id: tracks.id, objectKey: tracks.objectKey, durationMs: tracks.durationMs, mime: tracks.mime })
			.from(tracks)
			.where(and(eq(tracks.id, trackId), visibleTo(userId)))
			.get()) ?? null
	);
}

/** Loads a track the user owns (any status), for changes and deletion. */
export async function findOwned(trackId: string, userId: string) {
	return (
		(await db
			.select()
			.from(tracks)
			.where(and(eq(tracks.id, trackId), eq(tracks.ownerId, userId)))
			.get()) ?? null
	);
}

export async function adjustStorageUsed(userId: string, delta: number) {
	await db
		.update(users)
		.set({ storageUsedBytes: sql`max(0, ${users.storageUsedBytes} + ${delta})` })
		.where(eq(users.id, userId));
}

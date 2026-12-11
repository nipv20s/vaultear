import { error } from '@sveltejs/kit';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { UUID_RE } from './crypto';
import { db } from './db';
import { tracks } from './db/schema';
import { findPlaylist, PlaylistError } from './playlists';
import { visibleTo } from './tracks';

export const nameField = z.string().trim().min(1, 'Give the playlist a name').max(100);
export const trackIdList = z.array(z.string().regex(UUID_RE)).max(1000);

export async function ownedPlaylistOr404(id: string, userId: string) {
	if (!UUID_RE.test(id)) error(404, 'Not found');
	const p = await findPlaylist(id, userId);
	if (!p) error(404, 'Not found');
	return p;
}

/** Keeps only ids of tracks the user may play, so a playlist can never point at someone's private track. */
export async function visibleIds(ids: string[], userId: string) {
	if (!ids.length) return [];
	const rows = await db
		.select({ id: tracks.id })
		.from(tracks)
		.where(and(inArray(tracks.id, ids), visibleTo(userId)));
	const ok = new Set(rows.map((r) => r.id));
	return ids.filter((id) => ok.has(id));
}

/** Turns service-level limits into 400 responses. */
export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof PlaylistError) error(400, e.message);
		throw e;
	}
}

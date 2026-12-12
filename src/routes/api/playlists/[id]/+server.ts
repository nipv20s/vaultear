import { error, json } from '@sveltejs/kit';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { smartSchema } from '#lib/smart.ts';
import { UUID_RE } from '#lib/server/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import { playlists, tracks } from '#lib/server/db/schema.ts';
import { readJson, requireUser } from '#lib/server/guards.ts';
import { nameField, ownedPlaylistOr404 } from '#lib/server/playlist-api.ts';
import { deletePlaylist, MAX_PLAYLIST_TRACKS } from '#lib/server/playlists.ts';
import type { RequestHandler } from './$types';

const patchSchema = z.object({
	name: nameField.optional(),
	rules: smartSchema.optional(),
	shared: z.boolean().optional(),
	/**
	 * Private tracks to share with the group too. The exact ids the owner was shown and agreed to,
	 * never "all of them", so a track added in the meantime is not shared by accident.
	 */
	shareTracks: z.array(z.string().regex(UUID_RE)).max(MAX_PLAYLIST_TRACKS).optional()
});
/** Room for a full playlist of ids in shareTracks. */
const PATCH_MAX_BYTES = 256 * 1024;

export const PATCH: RequestHandler = async (event) => {
	const user = requireUser(event);
	const p = await ownedPlaylistOr404(event.params.id, user.id);
	const body = await readJson(event.request, patchSchema, PATCH_MAX_BYTES);
	if (body.rules && p.kind !== 'smart') error(400, 'Only smart playlists have rules');
	if (body.shareTracks?.length) {
		// Only the owner's own tracks: nobody can share someone else's.
		await db
			.update(tracks)
			.set({ shared: true })
			.where(and(eq(tracks.ownerId, user.id), inArray(tracks.id, body.shareTracks)));
	}
	await db
		.update(playlists)
		.set({
			...(body.name !== undefined && { name: body.name }),
			...(body.rules !== undefined && { rules: JSON.stringify(body.rules) }),
			...(body.shared !== undefined && { shared: body.shared }),
			updatedAt: new Date()
		})
		.where(eq(playlists.id, p.id));
	return json({ ok: true });
};

export const DELETE: RequestHandler = async (event) => {
	const user = requireUser(event);
	const p = await ownedPlaylistOr404(event.params.id, user.id);
	await deletePlaylist(p.id);
	return json({ ok: true });
};

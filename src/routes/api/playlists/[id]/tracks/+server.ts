import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { UUID_RE } from '#lib/server/crypto.ts';
import { readJson, requireUser } from '#lib/server/guards.ts';
import { asHttp, ownedPlaylistOr404, trackIdList, visibleIds } from '#lib/server/playlist-api.ts';
import { addTracks, moveTrack, removeTracks } from '#lib/server/playlists.ts';
import type { RequestHandler } from './$types';

const changeSchema = z
	.object({
		add: trackIdList.optional(),
		remove: trackIdList.optional(),
		move: z.object({ trackId: z.string().regex(UUID_RE), before: z.string().regex(UUID_RE).nullable() }).optional()
	})
	.refine((b) => b.add || b.remove || b.move, 'Nothing to change');

/** Adds, removes or reorders tracks in a manual playlist. */
export const POST: RequestHandler = async (event) => {
	const user = requireUser(event);
	const p = await ownedPlaylistOr404(event.params.id, user.id);
	if (p.kind !== 'manual') error(400, 'Smart playlists fill themselves from their rules');
	const body = await readJson(event.request, changeSchema);

	let added = 0;
	await asHttp(async () => {
		if (body.add) added = await addTracks(p.id, await visibleIds(body.add, user.id));
		if (body.remove) await removeTracks(p.id, body.remove);
		if (body.move) await moveTrack(p.id, body.move.trackId, body.move.before);
	});
	return json({ ok: true, added });
};

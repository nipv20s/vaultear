import { error, json } from '@sveltejs/kit';
import { UUID_RE } from '#lib/server/crypto.ts';
import { requireUser } from '#lib/server/guards.ts';
import { loadLibrary } from '#lib/server/library.ts';
import { asHttp } from '#lib/server/playlist-api.ts';
import { createPlaylist, findSharedPlaylist, resolveShared } from '#lib/server/playlists.ts';
import type { RequestHandler } from './$types';

/** Saves a playlist someone shares as the user's own: the tracks they can see now, in order. */
export const POST: RequestHandler = async (event) => {
	const user = requireUser(event);
	if (!UUID_RE.test(event.params.id)) error(404, 'Not found');
	const p = await findSharedPlaylist(event.params.id, user.id);
	if (!p) error(404, 'Not found');
	const visible = (await resolveShared([p], await loadLibrary(user.id))).get(p.id) ?? [];
	const id = await asHttp(() =>
		createPlaylist(user.id, { kind: 'manual', name: p.name, trackIds: visible.map((t) => t.id) })
	);
	return json({ id }, { status: 201 });
};

import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { smartSchema } from '#lib/smart.ts';
import { readJson, requireUser } from '#lib/server/guards.ts';
import { asHttp, nameField, trackIdList, visibleIds } from '#lib/server/playlist-api.ts';
import { createPlaylist, listPlaylists } from '#lib/server/playlists.ts';
import type { RequestHandler } from './$types';

const createSchema = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('manual'), name: nameField, trackIds: trackIdList.optional() }),
	z.object({ kind: z.literal('smart'), name: nameField, rules: smartSchema })
]);

/** The user's playlists, for the "Add to playlist" menu. */
export const GET: RequestHandler = async (event) => {
	const user = requireUser(event);
	const list = await listPlaylists(user.id);
	return json(list.map((p) => ({ id: p.id, name: p.name, kind: p.kind, shared: p.shared })));
};

export const POST: RequestHandler = async (event) => {
	const user = requireUser(event);
	const body = await readJson(event.request, createSchema);
	const id = await asHttp(async () =>
		body.kind === 'manual'
			? createPlaylist(user.id, {
					kind: 'manual',
					name: body.name,
					trackIds: await visibleIds(body.trackIds ?? [], user.id)
				})
			: createPlaylist(user.id, { kind: 'smart', name: body.name, rules: body.rules })
	);
	return json({ id }, { status: 201 });
};

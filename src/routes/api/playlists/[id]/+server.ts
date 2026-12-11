import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { smartSchema } from '#lib/smart.ts';
import { db } from '#lib/server/db/index.ts';
import { playlists } from '#lib/server/db/schema.ts';
import { readJson, requireUser } from '#lib/server/guards.ts';
import { nameField, ownedPlaylistOr404 } from '#lib/server/playlist-api.ts';
import { deletePlaylist } from '#lib/server/playlists.ts';
import type { RequestHandler } from './$types';

const patchSchema = z.object({ name: nameField.optional(), rules: smartSchema.optional() });

export const PATCH: RequestHandler = async (event) => {
	const user = requireUser(event);
	const p = await ownedPlaylistOr404(event.params.id, user.id);
	const body = await readJson(event.request, patchSchema);
	if (body.rules && p.kind !== 'smart') error(400, 'Only smart playlists have rules');
	await db
		.update(playlists)
		.set({
			...(body.name !== undefined && { name: body.name }),
			...(body.rules !== undefined && { rules: JSON.stringify(body.rules) }),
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

import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { readJson, requireUser } from '#lib/server/guards.ts';
import { loadLibrary } from '#lib/server/library.ts';
import { asHttp, nameField } from '#lib/server/playlist-api.ts';
import { createPlaylist, dismissSuggestion, suggestionsFor } from '#lib/server/playlists.ts';
import type { RequestHandler } from './$types';

const bodySchema = z.object({
	key: z.string().min(1).max(200),
	action: z.enum(['accept', 'dismiss']),
	name: nameField.optional()
});

/**
 * Accepting re-computes the suggestion on the server and saves what the server
 * computed: the client only names which one, it never supplies rules or tracks.
 */
export const POST: RequestHandler = async (event) => {
	const user = requireUser(event);
	const body = await readJson(event.request, bodySchema);

	if (body.action === 'dismiss') {
		await dismissSuggestion(user.id, body.key);
		return json({ ok: true });
	}

	const library = await loadLibrary(user.id);
	const s = (await suggestionsFor(user.id, library)).find((x) => x.key === body.key);
	if (!s) error(404, 'That suggestion is no longer available');

	const id = await asHttp(() =>
		s.kind === 'smart' && s.rules
			? createPlaylist(user.id, { kind: 'smart', name: body.name ?? s.name, rules: s.rules, sourceKey: s.key })
			: createPlaylist(user.id, { kind: 'manual', name: body.name ?? s.name, trackIds: s.trackIds, sourceKey: s.key })
	);
	return json({ id }, { status: 201 });
};

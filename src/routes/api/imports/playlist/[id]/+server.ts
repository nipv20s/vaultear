import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { UUID_RE } from '#lib/server/crypto.ts';
import { readJson, requireOwner } from '#lib/server/guards.ts';
import { actOnPlaylist } from '#lib/server/imports.ts';
import type { RequestHandler } from './$types';

/** Cancels the waiting songs of an imported playlist, or retries the failed ones, in one go. */
export const POST: RequestHandler = async (event) => {
	const user = requireOwner(event);
	if (!UUID_RE.test(event.params.id)) error(404, 'Not found');
	const { action } = await readJson(event.request, z.object({ action: z.enum(['cancel', 'retry']) }));
	await actOnPlaylist(user.id, event.params.id, action);
	return json({ ok: true });
};

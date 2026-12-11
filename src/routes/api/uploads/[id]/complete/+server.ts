import { error, json } from '@sveltejs/kit';
import { UUID_RE } from '#lib/server/crypto.ts';
import { requireUser } from '#lib/server/guards.ts';
import { completeUpload } from '#lib/server/uploads.ts';
import type { RequestHandler } from './$types';

/** Step 2 of an upload: the browser says it finished; the server verifies what was stored. */
export const POST: RequestHandler = async (event) => {
	const user = requireUser(event);
	if (!UUID_RE.test(event.params.id)) error(404, 'Not found');
	const r = await completeUpload(user.id, event.params.id);
	return json({ ok: true, trackId: r.trackId });
};

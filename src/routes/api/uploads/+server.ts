import { error, json } from '@sveltejs/kit';
import { readJson, requireUser } from '#lib/server/guards.ts';
import { hit, MINUTE } from '#lib/server/ratelimit.ts';
import { approveUpload, uploadSchema } from '#lib/server/uploads.ts';
import type { RequestHandler } from './$types';

/** Step 1 of an upload: approve it and return a presigned URL the browser uploads to directly. */
export const POST: RequestHandler = async (event) => {
	const user = requireUser(event);
	if (!(await hit(`upload:${user.id}`, 300, 60 * MINUTE))) error(429, 'Upload limit reached. Try again later.');
	const r = await approveUpload(user, await readJson(event.request, uploadSchema));
	if (r.duplicate) return json({ duplicate: true, trackId: r.trackId }, { status: 409 });
	return json({ trackId: r.trackId, uploadUrl: r.uploadUrl, headers: r.headers }, { status: 201 });
};

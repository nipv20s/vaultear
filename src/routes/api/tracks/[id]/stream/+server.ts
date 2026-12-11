import { error, json, redirect } from '@sveltejs/kit';
import { UUID_RE } from '#lib/server/crypto.ts';
import { requireUser } from '#lib/server/guards.ts';
import { storage } from '#lib/server/storage/index.ts';
import { findPlayable } from '#lib/server/tracks.ts';
import type { RequestHandler } from './$types';

/** Long enough for a long track plus pauses; short enough that a leaked URL soon dies. */
const STREAM_URL_TTL = 60 * 60;

/**
 * Checks access, then hands out a short-lived storage URL. Audio bytes never pass
 * through this function; storage serves them, including Range requests for seeking.
 *
 * Default: 302 redirect, for <audio src>. `?mode=url` returns the URL as JSON instead,
 * for downloads: fetch() following a redirect to another origin would send `Origin: null`.
 */
export const GET: RequestHandler = async (event) => {
	const user = requireUser(event);
	if (!UUID_RE.test(event.params.id)) error(404, 'Not found');
	const track = await findPlayable(event.params.id, user.id);
	if (!track) error(404, 'Not found');

	const url = await storage.presignGet(track.objectKey, { expiresIn: STREAM_URL_TTL, contentType: track.mime });
	event.setHeaders({ 'Cache-Control': 'private, no-store' });
	if (event.url.searchParams.get('mode') === 'url') return json({ url });
	redirect(302, url);
};

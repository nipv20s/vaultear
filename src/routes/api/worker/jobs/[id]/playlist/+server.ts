import { error, json } from '@sveltejs/kit';
import { isPlaylistSource } from '#lib/importers.ts';
import { readJson } from '#lib/server/guards.ts';
import { playlistSchema, saveListing, workerJob } from '#lib/server/imports.ts';
import { requireWorker } from '#lib/server/workers.ts';
import type { RequestHandler } from './$types';

/** The worker read a playlist. Nothing is downloaded until the owner picks songs. */
export const POST: RequestHandler = async (event) => {
	const worker = await requireWorker(event);
	const job = await workerJob(worker, event.params.id);
	if (!isPlaylistSource(job.source)) error(400, 'This job is not a playlist');
	await saveListing(job, await readJson(event.request, playlistSchema, 256 * 1024));
	return json({ ok: true });
};

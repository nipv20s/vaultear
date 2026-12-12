import { json } from '@sveltejs/kit';
import { readJson } from '#lib/server/guards.ts';
import { settleTrack, updateJob, workerJob } from '#lib/server/imports.ts';
import { approveUpload, uploadSchema } from '#lib/server/uploads.ts';
import { jobOwner } from '#lib/server/worker-api.ts';
import { requireWorker } from '#lib/server/workers.ts';
import type { RequestHandler } from './$types';

/**
 * The worker asks to upload its result. Approval runs exactly as for a browser
 * upload, under the account that queued the import: same size cap, quota and
 * duplicate check. The track id is remembered on the job, so "complete" can only
 * ever finish this upload.
 */
export const POST: RequestHandler = async (event) => {
	const worker = await requireWorker(event);
	const job = await workerJob(worker, event.params.id);
	const owner = await jobOwner(job);
	const body = await readJson(event.request, uploadSchema);
	const r = await approveUpload(owner, { ...body, meta: { ...body.meta, fromTags: true } });

	if (r.duplicate) {
		await settleTrack(job, r.trackId);
		await updateJob(job.id, { status: 'done', trackId: r.trackId, progress: 'Already in your library', heartbeatAt: new Date() });
		return json({ duplicate: true, trackId: r.trackId });
	}
	await updateJob(job.id, { trackId: r.trackId, progress: 'Uploading', heartbeatAt: new Date() });
	return json({
		duplicate: false,
		trackId: r.trackId,
		// Relative for the local storage driver: the worker resolves it against the URL it
		// reaches the app on, which may differ from ORIGIN (e.g. inside Docker).
		uploadUrl: r.uploadUrl,
		headers: r.headers
	});
};

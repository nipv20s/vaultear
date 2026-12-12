import { error, json } from '@sveltejs/kit';
import { settleTrack, updateJob, workerJob } from '#lib/server/imports.ts';
import { completeUpload } from '#lib/server/uploads.ts';
import { requireWorker } from '#lib/server/workers.ts';
import type { RequestHandler } from './$types';

/** The worker finished uploading. The server verifies the stored file like any upload. */
export const POST: RequestHandler = async (event) => {
	const worker = await requireWorker(event);
	const job = await workerJob(worker, event.params.id);
	if (!job.trackId) error(409, 'Nothing was uploaded for this job');
	try {
		await completeUpload(job.ownerId, job.trackId, { keepGivenNames: true });
	} catch (e) {
		// A rejected file fails the job with the server's reason, which the owner sees.
		const message = (e as { body?: { message?: string } })?.body?.message ?? 'Upload could not be verified';
		await updateJob(job.id, { status: 'failed', error: message, trackId: null, progress: null });
		throw e;
	}
	await settleTrack(job, job.trackId);
	await updateJob(job.id, { status: 'done', progress: null, itemsDone: job.itemsDone + 1, heartbeatAt: new Date() });
	return json({ ok: true, trackId: job.trackId });
};

import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { readJson } from '#lib/server/guards.ts';
import { updateJob, workerJob } from '#lib/server/imports.ts';
import { cleanMessage } from '#lib/server/worker-api.ts';
import { requireWorker } from '#lib/server/workers.ts';
import type { RequestHandler } from './$types';

/** The worker gave up. The owner sees the reason and can retry. */
export const POST: RequestHandler = async (event) => {
	const worker = await requireWorker(event);
	const job = await workerJob(worker, event.params.id);
	const body = await readJson(event.request, z.object({ error: z.string().max(2000) }));
	await updateJob(job.id, { status: 'failed', error: cleanMessage(body.error, 300) || 'Import failed', progress: null });
	return json({ ok: true });
};

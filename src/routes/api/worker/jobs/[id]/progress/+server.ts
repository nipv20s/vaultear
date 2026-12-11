import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { readJson } from '#lib/server/guards.ts';
import { updateJob, workerJob } from '#lib/server/imports.ts';
import { cleanMessage } from '#lib/server/worker-api.ts';
import { requireWorker } from '#lib/server/workers.ts';
import type { RequestHandler } from './$types';

/** Heartbeat with a short status line. Answers 409 once the owner cancels, so the worker can stop. */
export const POST: RequestHandler = async (event) => {
	const worker = await requireWorker(event);
	const job = await workerJob(worker, event.params.id);
	const body = await readJson(event.request, z.object({ progress: z.string().max(200) }));
	await updateJob(job.id, { progress: cleanMessage(body.progress, 100), heartbeatAt: new Date() });
	return json({ ok: true });
};

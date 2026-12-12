import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { MAX_UPLOAD_MB } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { workers } from '#lib/server/db/schema.ts';
import { readJson } from '#lib/server/guards.ts';
import { claimJob } from '#lib/server/imports.ts';
import { cleanMessage } from '#lib/server/worker-api.ts';
import { requireWorker } from '#lib/server/workers.ts';
import type { RequestHandler } from './$types';

const schema = z.object({
	plugins: z.array(z.string().regex(/^[a-z0-9-]{1,30}$/)).max(20),
	version: z.string().max(100).optional(),
	/** Sent by workers that can read playlists (1.1 and later). */
	lists: z.boolean().optional()
});

/** The worker's poll: reports what it can run and takes the next job, if any. */
export const POST: RequestHandler = async (event) => {
	const worker = await requireWorker(event);
	const body = await readJson(event.request, schema);
	await db
		.update(workers)
		.set({
			lastSeenAt: new Date(),
			plugins: JSON.stringify(body.plugins),
			version: body.version ? cleanMessage(body.version, 80) : null
		})
		.where(eq(workers.id, worker.id));
	const job = await claimJob(worker, body.plugins, body.lists ?? false);
	return json({
		job: job ? { id: job.id, plugin: job.plugin, source: job.source } : null,
		limits: { maxUploadBytes: MAX_UPLOAD_MB * 1024 * 1024 }
	});
};

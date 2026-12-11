import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { UUID_RE } from '#lib/server/crypto.ts';
import { readJson, requireOwner } from '#lib/server/guards.ts';
import { cancelJob, findJob, retryJob } from '#lib/server/imports.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	const user = requireOwner(event);
	if (!UUID_RE.test(event.params.id)) error(404, 'Not found');
	const job = await findJob(event.params.id, user.id);
	if (!job) error(404, 'Not found');
	const { action } = await readJson(event.request, z.object({ action: z.enum(['cancel', 'retry']) }));
	if (action === 'cancel') await cancelJob(job.id);
	else await retryJob(job.id);
	return json({ ok: true });
};

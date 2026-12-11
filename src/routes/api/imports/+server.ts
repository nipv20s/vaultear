import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { parseImportUrl } from '#lib/importers.ts';
import { audit } from '#lib/server/audit.ts';
import { readJson, requireOwner } from '#lib/server/guards.ts';
import { clearFinished, createJob, jobView, listJobViews } from '#lib/server/imports.ts';
import { hit, MINUTE } from '#lib/server/ratelimit.ts';
import { enabledPlugins } from '#lib/server/settings.ts';
import { listWorkers } from '#lib/server/workers.ts';
import type { RequestHandler } from './$types';

/** A worker counts as online if it polled within this window. */
const ONLINE_MS = 2 * 60_000;

export const GET: RequestHandler = async (event) => {
	const user = requireOwner(event);
	const [jobs, workers] = await Promise.all([listJobViews(user.id), listWorkers()]);
	const now = Date.now();
	return json({
		jobs,
		workersOnline: workers.filter((w) => w.lastSeenAt && now - w.lastSeenAt.getTime() < ONLINE_MS).length
	});
};

/** Queues an import. Only the owner may import, and only through enabled plugins. */
export const POST: RequestHandler = async (event) => {
	const user = requireOwner(event);
	if (!(await hit(`import:${user.id}`, 60, 60 * MINUTE))) error(429, 'Import limit reached. Try again later.');
	const body = await readJson(event.request, z.object({ url: z.string().max(2000) }));
	const parsed = parseImportUrl(body.url, await enabledPlugins());
	if ('error' in parsed) error(400, parsed.error);
	const job = await createJob(user.id, parsed);
	await audit(event, user.id, 'import.create', `${parsed.plugin} ${parsed.source}`);
	return json(jobView(job), { status: 201 });
};

/** Removes finished, failed and cancelled imports from the list. */
export const DELETE: RequestHandler = async (event) => {
	const user = requireOwner(event);
	await clearFinished(user.id);
	return json({ ok: true });
};

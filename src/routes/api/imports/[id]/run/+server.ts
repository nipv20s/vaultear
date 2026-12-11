import { error, json } from '@sveltejs/kit';
import { PLUGINS, type PluginId } from '#lib/importers.ts';
import { UUID_RE } from '#lib/server/crypto.ts';
import { requireOwner } from '#lib/server/guards.ts';
import { runArchiveStep } from '#lib/server/importers/archive.ts';
import { findJob, jobViewWithTitle } from '#lib/server/imports.ts';
import { hit, MINUTE } from '#lib/server/ratelimit.ts';
import { enabledPlugins } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';

/** Each step downloads at most one file; give it room on Vercel. */
export const config = { maxDuration: 60 };

const SERVER_RUNNERS: Partial<Record<PluginId, typeof runArchiveStep>> = { archive: runArchiveStep };

/** Advances an in-app import by one step. The import screen calls this until the job finishes. */
export const POST: RequestHandler = async (event) => {
	const user = requireOwner(event);
	if (!UUID_RE.test(event.params.id)) error(404, 'Not found');
	const job = await findJob(event.params.id, user.id);
	if (!job) error(404, 'Not found');
	const plugin = job.plugin as PluginId;
	const run = SERVER_RUNNERS[plugin];
	if (!run || PLUGINS[plugin]?.runs !== 'server') error(400, 'This import runs on a worker');
	if (!(await enabledPlugins()).includes(plugin)) error(403, 'That plugin is turned off');
	if (job.status !== 'queued' && job.status !== 'running') return json(await jobViewWithTitle(job));
	if (!(await hit(`import-run:${user.id}`, 120, MINUTE))) error(429, 'Slow down');

	await run(job);
	return json(await jobViewWithTitle((await findJob(job.id, user.id))!));
};

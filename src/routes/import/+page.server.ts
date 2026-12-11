import { IMPORT_DISCLAIMER, PLUGINS } from '#lib/importers.ts';
import { requireOwner } from '#lib/server/guards.ts';
import { listJobViews } from '#lib/server/imports.ts';
import { enabledPlugins } from '#lib/server/settings.ts';
import { listWorkers } from '#lib/server/workers.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = requireOwner(event);
	const [enabled, jobs, workers] = await Promise.all([enabledPlugins(), listJobViews(user.id), listWorkers()]);
	const now = Date.now();
	return {
		enabled,
		plugins: enabled.map((id) => ({ id, name: PLUGINS[id].name, runs: PLUGINS[id].runs, example: PLUGINS[id].example })),
		jobs,
		workersOnline: workers.filter((w) => w.lastSeenAt && now - w.lastSeenAt.getTime() < 2 * 60_000).length,
		disclaimer: IMPORT_DISCLAIMER
	};
};

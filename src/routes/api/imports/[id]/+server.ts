import { error, json, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { MAX_PLAYLIST_IMPORT, type PluginId } from '#lib/importers.ts';
import { audit } from '#lib/server/audit.ts';
import { UUID_RE } from '#lib/server/crypto.ts';
import { readJson, requireOwner } from '#lib/server/guards.ts';
import { cancelJob, chooseFromListing, findJob, retryJob, reviewListing } from '#lib/server/imports.ts';
import { asHttp, nameField } from '#lib/server/playlist-api.ts';
import { enabledPlugins } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';

const actionSchema = z.union([
	z.object({ action: z.enum(['cancel', 'retry']) }),
	z.object({ action: z.literal('choose'), ids: z.array(z.string().max(20)).max(MAX_PLAYLIST_IMPORT), name: nameField })
]);

async function ownJob(event: RequestEvent) {
	const user = requireOwner(event);
	const id = event.params.id ?? '';
	if (!UUID_RE.test(id)) error(404, 'Not found');
	const job = await findJob(id, user.id);
	if (!job) error(404, 'Not found');
	return { user, job };
}

/** The songs of a playlist that waits for the owner to pick. */
export const GET: RequestHandler = async (event) => {
	const { job } = await ownJob(event);
	return json(await reviewListing(job));
};

export const POST: RequestHandler = async (event) => {
	const { user, job } = await ownJob(event);
	const body = await readJson(event.request, actionSchema);
	if (body.action === 'choose') {
		if (!(await enabledPlugins()).includes(job.plugin as PluginId)) error(403, 'That plugin is turned off');
		const r = await asHttp(() => chooseFromListing(job, body.ids, body.name));
		await audit(event, user.id, 'import.create', `${job.plugin} ${r.queued} songs from ${job.source}`);
		return json(r);
	}
	if (body.action === 'cancel') await cancelJob(job.id);
	else await retryJob(job.id);
	return json({ ok: true });
};

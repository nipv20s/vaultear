import { error, json } from '@sveltejs/kit';
import { countPending, enrichBatch, enrichEnabled } from '#lib/server/enrich/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { hit, MINUTE } from '#lib/server/ratelimit.ts';
import type { RequestHandler } from './$types';

/** How many of the user's tracks still wait for a lookup, and whether lookups are configured. */
export const GET: RequestHandler = async (event) => {
	const user = requireUser(event);
	return json({ enabled: enrichEnabled(), remaining: enrichEnabled() ? await countPending(user.id) : 0 });
};

/** Processes one small batch. The client calls again while `remaining` is above zero. */
export const POST: RequestHandler = async (event) => {
	const user = requireUser(event);
	if (!enrichEnabled()) error(404, 'Metadata lookups are not configured on this server');
	if (!(await hit(`enrich:${user.id}`, 30, MINUTE))) error(429, 'Too many requests. Try again in a minute.');
	return json(await enrichBatch(user.id));
};

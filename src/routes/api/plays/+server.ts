import { error, json } from '@sveltejs/kit';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { isCountedPlay } from '#lib/media.ts';
import { db } from '#lib/server/db/index.ts';
import { plays } from '#lib/server/db/schema.ts';
import { readJson, requireUser } from '#lib/server/guards.ts';
import { hit, MINUTE } from '#lib/server/ratelimit.ts';
import { findPlayable } from '#lib/server/tracks.ts';
import type { RequestHandler } from './$types';

const schema = z.object({
	id: z.uuid(),
	trackId: z.uuid(),
	listenedMs: z.number().int().min(0).max(24 * 3600 * 1000),
	startedAt: z.number().int().positive()
});

/**
 * Records listening time for one playback. The client reports when a play crosses the
 * threshold and again when it ends; the server applies the counting rule itself.
 */
export const POST: RequestHandler = async (event) => {
	const user = requireUser(event);
	if (!(await hit(`plays:${user.id}`, 120, MINUTE))) error(429, 'Too many requests');
	const body = await readJson(event.request, schema);

	const track = await findPlayable(body.trackId, user.id);
	if (!track) error(404, 'Not found');

	// Never trust a client clock far from ours, and never more listening than the track allows.
	const now = Date.now();
	const startedAt = Math.abs(body.startedAt - now) < 7 * 24 * 3600 * 1000 ? body.startedAt : now;
	const maxListen = track.durationMs ? track.durationMs + 5_000 : body.listenedMs;
	const listenedMs = Math.min(body.listenedMs, maxListen);
	const counted = isCountedPlay(listenedMs, track.durationMs);

	const existing = await db.select({ userId: plays.userId, trackId: plays.trackId }).from(plays).where(eq(plays.id, body.id)).get();
	if (existing && (existing.userId !== user.id || existing.trackId !== body.trackId)) error(409, 'Conflict');

	await db
		.insert(plays)
		.values({ id: body.id, userId: user.id, trackId: body.trackId, startedAt: new Date(startedAt), listenedMs, counted })
		.onConflictDoUpdate({
			target: plays.id,
			set: {
				listenedMs: sql`max(${plays.listenedMs}, ${listenedMs})`,
				counted: sql`${plays.counted} OR ${counted ? 1 : 0}`
			},
			setWhere: and(eq(plays.userId, user.id), eq(plays.trackId, body.trackId))
		});
	return json({ counted });
};

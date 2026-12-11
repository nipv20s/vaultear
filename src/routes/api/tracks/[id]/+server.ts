import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { audit } from '#lib/server/audit.ts';
import { UUID_RE } from '#lib/server/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import { normalizeGenre } from '#lib/genres.ts';
import { playlistTracks, plays, trackMeta, tracks } from '#lib/server/db/schema.ts';
import { readJson, requireUser } from '#lib/server/guards.ts';
import { storage } from '#lib/server/storage/index.ts';
import { adjustStorageUsed, findOwned } from '#lib/server/tracks.ts';
import type { RequestHandler } from './$types';

const opt = (max: number) => z.string().trim().max(max).nullable().optional();

const patchSchema = z.object({
	shared: z.boolean().optional(),
	meta: z
		.object({
			title: z.string().trim().min(1).max(300).optional(),
			artist: opt(300),
			album: opt(300),
			genre: opt(100),
			year: z.number().int().min(1000).max(3000).nullable().optional()
		})
		.optional()
});

async function ownedOr404(id: string, userId: string) {
	if (!UUID_RE.test(id)) error(404, 'Not found');
	const track = await findOwned(id, userId);
	if (!track) error(404, 'Not found');
	return track;
}

/** Owners can share or unshare a track and correct its metadata. */
export const PATCH: RequestHandler = async (event) => {
	const user = requireUser(event);
	const track = await ownedOr404(event.params.id, user.id);
	const body = await readJson(event.request, patchSchema);

	if (body.shared !== undefined) {
		await db.update(tracks).set({ shared: body.shared }).where(eq(tracks.id, track.id));
	}
	if (body.meta && Object.keys(body.meta).length) {
		const m = body.meta;
		await db
			.update(trackMeta)
			.set({
				...(m.title !== undefined && { title: m.title }),
				...(m.artist !== undefined && { artist: m.artist || null }),
				...(m.album !== undefined && { album: m.album || null }),
				...(m.genre !== undefined && { genreRaw: m.genre || null, genreNorm: normalizeGenre(m.genre) }),
				...(m.year !== undefined && { year: m.year }),
				// Manual edits are never overwritten by automatic lookups.
				source: 'manual'
			})
			.where(eq(trackMeta.trackId, track.id));
	}
	return json({ ok: true });
};

export const DELETE: RequestHandler = async (event) => {
	const user = requireUser(event);
	const track = await ownedOr404(event.params.id, user.id);
	await storage.delete(track.objectKey);
	await db.batch([
		db.delete(plays).where(eq(plays.trackId, track.id)),
		db.delete(playlistTracks).where(eq(playlistTracks.trackId, track.id)),
		db.delete(trackMeta).where(eq(trackMeta.trackId, track.id)),
		db.delete(tracks).where(eq(tracks.id, track.id))
	]);
	if (track.status === 'ready') await adjustStorageUsed(user.id, -track.sizeBytes);
	await audit(event, user.id, 'track.delete', track.id);
	return json({ ok: true });
};

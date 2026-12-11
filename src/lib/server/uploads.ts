import { error } from '@sveltejs/kit';
import { and, eq, sql } from 'drizzle-orm';
import { parseBuffer } from 'music-metadata';
import { z } from 'zod';
import { MAX_UPLOAD_MB } from '$app/env/private';
import { normalizeGenre } from '#lib/genres.ts';
import { familyMatches, isAudioMime, sniffAudio } from '#lib/media.ts';
import type { SessionUser } from './auth/session';
import { uuidv7 } from './crypto';
import { db } from './db';
import { trackMeta, tracks } from './db/schema';
import { storage } from './storage';
import { adjustStorageUsed, findOwned } from './tracks';

/**
 * The one upload path. Browser uploads, worker imports and in-app plugins all go
 * through approveUpload and completeUpload, so every check applies to all of them.
 */

const text = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.transform((v) => v || null)
		.nullable()
		.optional();

export const uploadSchema = z.object({
	filename: z.string().min(1).max(255),
	size: z.number().int().positive(),
	mime: z.string().refine(isAudioMime, 'Unsupported audio type'),
	sha256: z.string().regex(/^[0-9a-f]{64}$/),
	meta: z.object({
		title: z.string().trim().min(1).max(300),
		artist: text(300),
		album: text(300),
		albumArtist: text(300),
		genre: text(100),
		year: z.number().int().min(1000).max(3000).nullable().optional(),
		trackNo: z.number().int().min(0).max(9999).nullable().optional(),
		bpm: z.number().int().min(1).max(400).nullable().optional(),
		durationMs: z.number().int().min(0).max(24 * 3600 * 1000).nullable().optional(),
		fromTags: z.boolean()
	})
});
export type UploadRequest = z.infer<typeof uploadSchema>;

type Uploader = Pick<SessionUser, 'id' | 'storageQuotaBytes' | 'storageUsedBytes'>;

const UPLOAD_URL_TTL = 10 * 60;
/** Enough to cover the container header and typical leading tags without downloading the file. */
const HEAD_BYTES = 256 * 1024;

export type Approval =
	| { duplicate: true; trackId: string }
	| { duplicate: false; trackId: string; objectKey: string; uploadUrl: string; headers: Record<string, string> };

/** Step 1: check size, quota and duplicates, record a pending track, and sign an upload URL. */
export async function approveUpload(user: Uploader, body: UploadRequest): Promise<Approval> {
	const maxBytes = MAX_UPLOAD_MB * 1024 * 1024;
	if (body.size > maxBytes) error(413, `Files are limited to ${MAX_UPLOAD_MB} MB`);

	// Same file uploaded before: finished uploads are reported, abandoned ones are resumed.
	const existing = await db
		.select({ id: tracks.id, status: tracks.status, objectKey: tracks.objectKey, sizeBytes: tracks.sizeBytes })
		.from(tracks)
		.where(and(eq(tracks.ownerId, user.id), eq(tracks.sha256, body.sha256)))
		.get();
	if (existing?.status === 'ready') return { duplicate: true, trackId: existing.id };

	if (user.storageQuotaBytes !== null) {
		const pending = await db
			.select({ total: sql<number>`coalesce(sum(${tracks.sizeBytes}), 0)` })
			.from(tracks)
			.where(and(eq(tracks.ownerId, user.id), eq(tracks.status, 'pending')))
			.get();
		const reserved = (pending?.total ?? 0) - (existing?.sizeBytes ?? 0);
		if (user.storageUsedBytes + reserved + body.size > user.storageQuotaBytes) {
			error(413, 'This upload would exceed your storage quota');
		}
	}

	const trackId = existing?.id ?? uuidv7();
	const objectKey = existing?.objectKey ?? `audio/${user.id}/${trackId}`;
	const metaValues = {
		title: body.meta.title,
		artist: body.meta.artist ?? null,
		album: body.meta.album ?? null,
		albumArtist: body.meta.albumArtist ?? null,
		genreRaw: body.meta.genre ?? null,
		genreNorm: normalizeGenre(body.meta.genre),
		year: body.meta.year ?? null,
		trackNo: body.meta.trackNo ?? null,
		bpm: body.meta.bpm ?? null,
		source: body.meta.fromTags ? ('tags' as const) : ('filename' as const)
	};

	if (existing) {
		await db
			.update(tracks)
			.set({ mime: body.mime, sizeBytes: body.size, durationMs: body.meta.durationMs ?? null })
			.where(eq(tracks.id, trackId));
		await db.update(trackMeta).set(metaValues).where(eq(trackMeta.trackId, trackId));
	} else {
		await db.insert(tracks).values({
			id: trackId,
			ownerId: user.id,
			objectKey,
			mime: body.mime,
			sizeBytes: body.size,
			durationMs: body.meta.durationMs ?? null,
			sha256: body.sha256
		});
		await db.insert(trackMeta).values({ trackId, ...metaValues });
	}

	const { url, headers } = await storage.presignPut(objectKey, {
		contentType: body.mime,
		size: body.size,
		expiresIn: UPLOAD_URL_TTL
	});
	return { duplicate: false, trackId, objectKey, uploadUrl: url, headers };
}

/**
 * Step 2: nothing uploaded is trusted until the stored object's size and actual
 * bytes are checked. Files that fail are deleted.
 *
 * `keepGivenNames`: imports already carry clean title/artist/album from their
 * source, so embedded tags only fill what is missing instead of replacing them.
 */
export async function completeUpload(userId: string, id: string, opts: { keepGivenNames?: boolean } = {}) {
	const track = await findOwned(id, userId);
	if (!track) error(404, 'Not found');
	if (track.status === 'ready') return { trackId: id };

	const reject = async (message: string): Promise<never> => {
		await storage.delete(track.objectKey).catch(() => {});
		await db.batch([db.delete(trackMeta).where(eq(trackMeta.trackId, id)), db.delete(tracks).where(eq(tracks.id, id))]);
		error(422, message);
	};

	const stored = await storage.head(track.objectKey);
	if (!stored) error(409, 'Upload not found in storage. Try uploading again.');
	if (stored.size !== track.sizeBytes) await reject('Uploaded size does not match');

	const head = await storage.readRange(track.objectKey, 0, Math.min(HEAD_BYTES, track.sizeBytes) - 1);
	if (!isAudioMime(track.mime) || !familyMatches(track.mime, sniffAudio(head))) {
		await reject('That file is not a supported audio file');
	}

	// Re-read tags server-side where the header allows. Client-supplied values remain the fallback.
	try {
		const parsed = await parseBuffer(head, { mimeType: track.mime, size: track.sizeBytes }, { skipCovers: true, duration: false });
		const c = parsed.common;
		const clip = (v: string | undefined, n: number) => (v ? v.trim().slice(0, n) || null : null);
		const names = opts.keepGivenNames
			? {}
			: {
					...(clip(c.title, 300) && { title: clip(c.title, 300)! }),
					...(clip(c.artist, 300) && { artist: clip(c.artist, 300) }),
					...(clip(c.album, 300) && { album: clip(c.album, 300) })
				};
		const updates = {
			...names,
			...(c.genres?.[0] && { genreRaw: clip(c.genres[0], 100), genreNorm: normalizeGenre(c.genres[0]) }),
			...(c.year && c.year >= 1000 && c.year <= 3000 && { year: c.year }),
			...(c.bpm && c.bpm > 0 && c.bpm < 400 && { bpm: Math.round(c.bpm) })
		};
		if (Object.keys(updates).length) await db.update(trackMeta).set(updates).where(eq(trackMeta.trackId, id));
		const dur = parsed.format.duration;
		if (!track.durationMs && dur && Number.isFinite(dur)) {
			await db.update(tracks).set({ durationMs: Math.round(dur * 1000) }).where(eq(tracks.id, id));
		}
	} catch {
		// Unreadable tags are not an error; the file itself passed the signature check.
	}

	// Conditional update: if two completes race, only one counts the bytes against the quota.
	const flipped = await db
		.update(tracks)
		.set({ status: 'ready' })
		.where(and(eq(tracks.id, id), eq(tracks.status, 'pending')))
		.returning({ id: tracks.id });
	if (flipped.length) await adjustStorageUsed(userId, track.sizeBytes);
	return { trackId: id };
}

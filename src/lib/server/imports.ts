import { error } from '@sveltejs/kit';
import { and, asc, count, desc, eq, inArray, isNull, lt, notLike, sql } from 'drizzle-orm';
import { z } from 'zod';
import { likelySame } from '#lib/dupes.ts';
import { isPlaylistSource, MAX_PLAYLIST_IMPORT, PLUGINS, youtubeSource, type ParsedSource, type PluginId } from '#lib/importers.ts';
import type { ImportJobView, PlaylistReview } from '#lib/types.ts';
import { uuidv7 } from './crypto';
import { db } from './db';
import { importJobs, playlists, playlistTracks, trackMeta, tracks, type ImportJob } from './db/schema';
import { createPlaylist } from './playlists';
import { enabledPlugins } from './settings';
import type { Worker } from './workers';

/** A running job with no heartbeat for this long is handed to another worker (or failed). */
export const STALE_MS = 10 * 60_000;
export const MAX_ATTEMPTS = 3;
export const MAX_OPEN_JOBS = 50;
/** Room for a full playlist on top of what is already waiting. */
export const MAX_OPEN_WITH_PLAYLIST = 200;

const OPEN = ['queued', 'running'] as const;
const sqlIncrement = () => sql`${importJobs.attempts} + 1`;
const CLOSED = ['done', 'failed', 'cancelled'] as const;

/** What the owner's import screen shows. Never includes plugin-private payloads. */
export function jobView(j: ImportJob, title: string | null = null, playlistName: string | null = null): ImportJobView {
	return {
		id: j.id,
		plugin: j.plugin,
		pluginName: PLUGINS[j.plugin as PluginId]?.name ?? j.plugin,
		runs: PLUGINS[j.plugin as PluginId]?.runs ?? 'worker',
		source: j.source,
		status: j.status,
		progress: j.progress,
		itemsTotal: j.itemsTotal,
		itemsDone: j.itemsDone,
		attempts: j.attempts,
		error: j.error,
		trackId: j.trackId,
		title,
		playlistId: j.playlistId,
		playlistName,
		isPlaylist: isPlaylistSource(j.source),
		createdAt: j.createdAt.getTime(),
		updatedAt: j.updatedAt.getTime()
	};
}

export async function listJobs(ownerId: string, limit = 400) {
	await sweepStale();
	return db.select().from(importJobs).where(eq(importJobs.ownerId, ownerId)).orderBy(desc(importJobs.createdAt)).limit(limit);
}

export async function jobViewWithTitle(j: ImportJob): Promise<ImportJobView> {
	const meta = j.trackId
		? await db.select({ title: trackMeta.title }).from(trackMeta).where(eq(trackMeta.trackId, j.trackId)).get()
		: undefined;
	return jobView(j, meta?.title ?? null);
}

/** The name of a playlist that was read, or the one it gave a song that isn't imported yet. */
function plannedTitle(j: ImportJob): string | null {
	if (!j.payload) return null;
	try {
		return (JSON.parse(j.payload) as { title?: string }).title ?? null;
	} catch {
		return null;
	}
}

/** Job views with the titles of their imported tracks, in one extra query. */
export async function listJobViews(ownerId: string): Promise<ImportJobView[]> {
	const jobs = await listJobs(ownerId);
	const ids = jobs.map((j) => j.trackId).filter((id): id is string => !!id);
	const listIds = [...new Set(jobs.map((j) => j.playlistId).filter((id): id is string => !!id))];
	const names = listIds.length
		? new Map(
				(await db.select({ id: playlists.id, name: playlists.name }).from(playlists).where(inArray(playlists.id, listIds))).map((r) => [
					r.id,
					r.name
				])
			)
		: new Map<string, string>();
	const titles = ids.length
		? new Map(
				(await db.select({ id: trackMeta.trackId, title: trackMeta.title }).from(trackMeta).where(inArray(trackMeta.trackId, ids))).map(
					(r) => [r.id, r.title]
				)
			)
		: new Map<string, string>();
	return jobs.map((j) => jobView(j, (j.trackId && titles.get(j.trackId)) || plannedTitle(j), (j.playlistId && names.get(j.playlistId)) || null));
}

export async function createJob(ownerId: string, parsed: ParsedSource) {
	const open = await db
		.select({ n: count() })
		.from(importJobs)
		.where(and(eq(importJobs.ownerId, ownerId), inArray(importJobs.status, [...OPEN])))
		.get();
	if ((open?.n ?? 0) >= MAX_OPEN_JOBS) error(429, `Up to ${MAX_OPEN_JOBS} imports can wait at once`);
	// The same source already waiting or running is reused instead of downloaded twice.
	const dup = await db
		.select()
		.from(importJobs)
		.where(and(eq(importJobs.ownerId, ownerId), eq(importJobs.source, parsed.source), inArray(importJobs.status, [...OPEN, 'review'])))
		.get();
	if (dup) return dup;
	// Imported before and still in the library: nothing to download.
	const have = (await tracksBySource(ownerId, [parsed.source])).get(parsed.source);
	const [job] = await db
		.insert(importJobs)
		.values({
			id: uuidv7(),
			ownerId,
			plugin: parsed.plugin,
			source: parsed.source,
			...(have && { status: 'done' as const, trackId: have, progress: ALREADY })
		})
		.returning();
	return job;
}

const ALREADY = 'Already in your library';

/** The user's finished tracks that came from these links, as link → track id. */
async function tracksBySource(ownerId: string, sources: string[]) {
	const rows = sources.length
		? await db
				.select({ id: tracks.id, source: tracks.sourceUrl })
				.from(tracks)
				.where(and(eq(tracks.ownerId, ownerId), eq(tracks.status, 'ready'), inArray(tracks.sourceUrl, sources)))
		: [];
	return new Map(rows.map((r) => [r.source!, r.id]));
}

/** Remembers where an imported track came from and puts it in its place in the playlist, if any. */
export async function settleTrack(job: ImportJob, trackId: string) {
	await db
		.update(tracks)
		.set({ sourceUrl: job.source })
		.where(and(eq(tracks.id, trackId), eq(tracks.ownerId, job.ownerId), isNull(tracks.sourceUrl)));
	if (!job.playlistId) return;
	const list = await db
		.select({ id: playlists.id })
		.from(playlists)
		.where(and(eq(playlists.id, job.playlistId), eq(playlists.ownerId, job.ownerId)))
		.get();
	if (!list) return; // Deleted while importing: the track still lands in the library.
	await db
		.insert(playlistTracks)
		.values({ playlistId: list.id, trackId, position: job.position ?? 0 })
		.onConflictDoNothing();
}

// --- Playlists: a worker lists the songs, the owner picks, each pick becomes its own job.

const entrySchema = z.object({
	id: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
	title: z.string().trim().min(1).max(300),
	artist: z.string().trim().max(300).nullable(),
	durationMs: z.number().int().min(0).nullable()
});
export const playlistSchema = z.object({
	title: z.string().max(300).nullable(),
	/** Songs in the playlist that are not in `entries`. */
	omitted: z.number().int().min(0).max(100_000),
	entries: z.array(entrySchema).max(MAX_PLAYLIST_IMPORT)
});
type Listing = z.infer<typeof playlistSchema>;

export async function saveListing(job: ImportJob, listing: Listing) {
	const seen = new Set<string>();
	const entries = listing.entries.filter((e) => !seen.has(e.id) && seen.add(e.id));
	if (!entries.length) {
		await updateJob(job.id, { status: 'failed', error: 'That playlist has no videos that can be imported', progress: null });
		return;
	}
	await updateJob(job.id, {
		status: 'review',
		payload: JSON.stringify({ ...listing, entries }),
		itemsTotal: entries.length,
		progress: null,
		heartbeatAt: null
	});
}

function readListing(job: ImportJob): Listing {
	if (job.status !== 'review' || !job.payload) error(409, 'This playlist is not waiting for a choice');
	return playlistSchema.parse(JSON.parse(job.payload));
}

/** The songs of a playlist, marked with what the owner already has. */
export async function reviewListing(job: ImportJob): Promise<PlaylistReview> {
	const listing = readListing(job);
	const [have, own] = await Promise.all([
		tracksBySource(
			job.ownerId,
			listing.entries.map((e) => youtubeSource(e.id))
		),
		db
			.select({ title: trackMeta.title, artist: trackMeta.artist, durationMs: tracks.durationMs })
			.from(tracks)
			.innerJoin(trackMeta, eq(trackMeta.trackId, tracks.id))
			.where(and(eq(tracks.ownerId, job.ownerId), eq(tracks.status, 'ready')))
	]);
	return {
		title: listing.title || 'YouTube playlist',
		omitted: listing.omitted,
		entries: listing.entries.map((e) => {
			const known = have.has(youtubeSource(e.id));
			const similar = known ? undefined : own.find((t) => likelySame(e, t));
			return { ...e, have: known, maybe: similar ? [similar.title, similar.artist].filter(Boolean).join(' · ') : null };
		})
	};
}

/**
 * Creates the playlist and queues the chosen songs in order. Songs already in the
 * library go straight in. The choice can be made once: a second click finds nothing to do.
 */
export async function chooseFromListing(job: ImportJob, ids: string[], name: string) {
	const chosen = new Set(ids);
	const picked = readListing(job).entries.filter((e) => chosen.has(e.id));
	if (!picked.length) error(400, 'Pick at least one song');
	const have = await tracksBySource(
		job.ownerId,
		picked.map((e) => youtubeSource(e.id))
	);
	const toQueue = picked.length - have.size;
	const open = await db
		.select({ n: count() })
		.from(importJobs)
		.where(and(eq(importJobs.ownerId, job.ownerId), inArray(importJobs.status, [...OPEN])))
		.get();
	if ((open?.n ?? 0) + toQueue > MAX_OPEN_WITH_PLAYLIST) error(429, 'Too many imports are waiting. Let some finish first.');

	const claimed = await db
		.update(importJobs)
		.set({ status: 'done', updatedAt: new Date() })
		.where(and(eq(importJobs.id, job.id), eq(importJobs.status, 'review')))
		.returning({ id: importJobs.id });
	if (!claimed.length) error(409, 'This playlist is already being imported');

	let playlistId: string | null = null;
	try {
		playlistId = await createPlaylist(job.ownerId, { kind: 'manual', name });
		const start = Date.now();
		const ready: (typeof playlistTracks.$inferInsert)[] = [];
		const queue: (typeof importJobs.$inferInsert)[] = [];
		picked.forEach((e, i) => {
			const source = youtubeSource(e.id);
			const trackId = have.get(source);
			if (trackId) ready.push({ playlistId: playlistId!, trackId, position: i + 1 });
			// Creation times step by 1 ms, so workers take the songs in playlist order.
			else
				queue.push({
					id: uuidv7(),
					ownerId: job.ownerId,
					plugin: job.plugin,
					source,
					playlistId,
					position: i + 1,
					payload: JSON.stringify({ title: [e.title, e.artist].filter(Boolean).join(' · ') }),
					createdAt: new Date(start + i)
				});
		});
		await db.batch([
			db
				.update(importJobs)
				.set({ playlistId, itemsTotal: picked.length, itemsDone: ready.length, payload: null }).where(eq(importJobs.id, job.id)),
			...(ready.length ? [db.insert(playlistTracks).values(ready).onConflictDoNothing()] : []),
			...(queue.length ? [db.insert(importJobs).values(queue)] : [])
		]);
	} catch (e) {
		// Nothing was queued: let the owner try again instead of losing the list.
		if (playlistId) await db.delete(playlists).where(eq(playlists.id, playlistId));
		await updateJob(job.id, { status: 'review' });
		throw e;
	}
	return { playlistId, queued: toQueue, ready: have.size };
}

/** Cancels what is still waiting, or retries what failed, for all songs of one playlist. */
export async function actOnPlaylist(ownerId: string, playlistId: string, action: 'cancel' | 'retry') {
	const mine = and(eq(importJobs.ownerId, ownerId), eq(importJobs.playlistId, playlistId));
	if (action === 'cancel') {
		await db
			.update(importJobs)
			.set({ status: 'cancelled', progress: null, updatedAt: new Date() })
			.where(and(mine, inArray(importJobs.status, [...OPEN])));
	} else {
		await db
			.update(importJobs)
			.set({ status: 'queued', attempts: 0, error: null, progress: null, workerId: null, updatedAt: new Date() })
			.where(and(mine, inArray(importJobs.status, ['failed', 'cancelled'])));
	}
}

export async function findJob(id: string, ownerId: string) {
	return (
		(await db
			.select()
			.from(importJobs)
			.where(and(eq(importJobs.id, id), eq(importJobs.ownerId, ownerId)))
			.get()) ?? null
	);
}

export async function updateJob(id: string, values: Partial<typeof importJobs.$inferInsert>) {
	await db
		.update(importJobs)
		.set({ ...values, updatedAt: new Date() })
		.where(eq(importJobs.id, id));
}

export async function cancelJob(id: string) {
	await db
		.update(importJobs)
		.set({ status: 'cancelled', progress: null, updatedAt: new Date() })
		.where(and(eq(importJobs.id, id), inArray(importJobs.status, [...OPEN, 'review'])));
}

export async function retryJob(id: string) {
	await db
		.update(importJobs)
		.set({ status: 'queued', attempts: 0, error: null, progress: null, workerId: null, updatedAt: new Date() })
		.where(and(eq(importJobs.id, id), inArray(importJobs.status, ['failed', 'cancelled'])));
}

export async function clearFinished(ownerId: string) {
	await db.delete(importJobs).where(and(eq(importJobs.ownerId, ownerId), inArray(importJobs.status, [...CLOSED])));
}

/** Requeues jobs whose worker went quiet, or fails them after too many attempts. */
export async function sweepStale(now = Date.now()) {
	const cutoff = new Date(now - STALE_MS);
	const quiet = and(eq(importJobs.status, 'running'), lt(importJobs.heartbeatAt, cutoff));
	await db.batch([
		db
			.update(importJobs)
			.set({ status: 'failed', error: 'The worker stopped responding', workerId: null, updatedAt: new Date(now) })
			.where(and(quiet, eq(importJobs.attempts, MAX_ATTEMPTS))),
		db
			.update(importJobs)
			.set({ status: 'queued', workerId: null, progress: 'Waiting for a worker (retrying)', updatedAt: new Date(now) })
			.where(and(quiet, lt(importJobs.attempts, MAX_ATTEMPTS)))
	]);
}

/**
 * Atomically hands the oldest queued job this worker can run to it, or returns null.
 * `lists`: whether the worker can read playlists (older versions can't).
 */
export async function claimJob(worker: Worker, offered: string[], lists: boolean): Promise<ImportJob | null> {
	await sweepStale();
	const enabled = await enabledPlugins();
	const plugins = enabled.filter((p) => PLUGINS[p].runs === 'worker' && offered.includes(p));
	if (!plugins.length) return null;

	const oldest = db
		.select({ id: importJobs.id })
		.from(importJobs)
		.where(
			and(
				eq(importJobs.status, 'queued'),
				inArray(importJobs.plugin, plugins),
				lists ? undefined : notLike(importJobs.source, 'https://www.youtube.com/playlist?%')
			)
		)
		.orderBy(asc(importJobs.createdAt))
		.limit(1);
	const now = new Date();
	const [job] = await db
		.update(importJobs)
		.set({
			status: 'running',
			workerId: worker.id,
			attempts: sqlIncrement(),
			heartbeatAt: now,
			progress: 'Starting',
			error: null,
			updatedAt: now
		})
		.where(and(inArray(importJobs.id, oldest), eq(importJobs.status, 'queued')))
		.returning();
	if (!job) return null;
	// The same video may have arrived since this was queued, e.g. through another playlist.
	const have = (await tracksBySource(job.ownerId, [job.source])).get(job.source);
	if (!have) return job;
	await settleTrack(job, have);
	await updateJob(job.id, { status: 'done', trackId: have, progress: ALREADY });
	return claimJob(worker, offered, lists);
}

/**
 * Loads a job for a worker call. Only the worker that claimed it may touch it, and
 * only while it runs; a cancelled job answers 409 so the worker stops early.
 */
export async function workerJob(worker: Worker, id: string): Promise<ImportJob> {
	const job = await db.select().from(importJobs).where(eq(importJobs.id, id)).get();
	if (!job || job.workerId !== worker.id) error(404, 'Not your job');
	if (job.status !== 'running') error(409, job.status === 'cancelled' ? 'Cancelled by the owner' : `Job is ${job.status}`);
	return job;
}

export const isOpen = (j: ImportJob) => j.status === 'queued' || j.status === 'running';

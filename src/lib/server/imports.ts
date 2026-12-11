import { error } from '@sveltejs/kit';
import { and, asc, count, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { PLUGINS, type ParsedSource, type PluginId } from '#lib/importers.ts';
import type { ImportJobView } from '#lib/types.ts';
import { uuidv7 } from './crypto';
import { db } from './db';
import { importJobs, trackMeta, type ImportJob } from './db/schema';
import { enabledPlugins } from './settings';
import type { Worker } from './workers';

/** A running job with no heartbeat for this long is handed to another worker (or failed). */
export const STALE_MS = 10 * 60_000;
export const MAX_ATTEMPTS = 3;
export const MAX_OPEN_JOBS = 50;

const OPEN = ['queued', 'running'] as const;
const sqlIncrement = () => sql`${importJobs.attempts} + 1`;
const CLOSED = ['done', 'failed', 'cancelled'] as const;

/** What the owner's import screen shows. Never includes plugin-private payloads. */
export function jobView(j: ImportJob, title: string | null = null): ImportJobView {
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
		createdAt: j.createdAt.getTime(),
		updatedAt: j.updatedAt.getTime()
	};
}

export async function listJobs(ownerId: string, limit = 100) {
	await sweepStale();
	return db.select().from(importJobs).where(eq(importJobs.ownerId, ownerId)).orderBy(desc(importJobs.createdAt)).limit(limit);
}

export async function jobViewWithTitle(j: ImportJob): Promise<ImportJobView> {
	const meta = j.trackId
		? await db.select({ title: trackMeta.title }).from(trackMeta).where(eq(trackMeta.trackId, j.trackId)).get()
		: undefined;
	return jobView(j, meta?.title ?? null);
}

/** Job views with the titles of their imported tracks, in one extra query. */
export async function listJobViews(ownerId: string): Promise<ImportJobView[]> {
	const jobs = await listJobs(ownerId);
	const ids = jobs.map((j) => j.trackId).filter((id): id is string => !!id);
	const titles = ids.length
		? new Map(
				(await db.select({ id: trackMeta.trackId, title: trackMeta.title }).from(trackMeta).where(inArray(trackMeta.trackId, ids))).map(
					(r) => [r.id, r.title]
				)
			)
		: new Map<string, string>();
	return jobs.map((j) => jobView(j, (j.trackId && titles.get(j.trackId)) || null));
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
		.where(and(eq(importJobs.ownerId, ownerId), eq(importJobs.source, parsed.source), inArray(importJobs.status, [...OPEN])))
		.get();
	if (dup) return dup;
	const id = uuidv7();
	const [job] = await db.insert(importJobs).values({ id, ownerId, plugin: parsed.plugin, source: parsed.source }).returning();
	return job;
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
		.where(and(eq(importJobs.id, id), inArray(importJobs.status, [...OPEN])));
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

/** Atomically hands the oldest queued job this worker can run to it, or returns null. */
export async function claimJob(worker: Worker, offered: string[]): Promise<ImportJob | null> {
	await sweepStale();
	const enabled = await enabledPlugins();
	const plugins = enabled.filter((p) => PLUGINS[p].runs === 'worker' && offered.includes(p));
	if (!plugins.length) return null;

	const oldest = db
		.select({ id: importJobs.id })
		.from(importJobs)
		.where(and(eq(importJobs.status, 'queued'), inArray(importJobs.plugin, plugins)))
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
	return job ?? null;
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

import { error } from '@sveltejs/kit';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { MAX_UPLOAD_MB } from '$app/env/private';
import { parseArchiveSource } from '#lib/importers.ts';
import { sha256Hex } from '../crypto';
import { db } from '../db';
import { importJobs, type ImportJob } from '../db/schema';
import { updateJob } from '../imports';
import { storage } from '../storage';
import { approveUpload, completeUpload } from '../uploads';
import { jobOwner } from '../worker-api';
import { downloadUrl, isArchiveHost, parseArchiveItem, type ArchiveFile } from './archive-parse';

const MAX_REDIRECTS = 5;
const METADATA_MAX_BYTES = 8 * 1024 * 1024;
/** A step holds the job for this long, so two open tabs can't import the same file twice. */
const LEASE_MS = 2 * 60_000;

interface Payload {
	files: ArchiveFile[];
}

/**
 * GET with every hop checked: HTTPS to archive.org or its data nodes only, a hop
 * limit, a timeout and a byte cap. Redirects are followed by hand so a redirect
 * can never lead the server to another host (SSRF).
 */
async function archiveGet(url: string, maxBytes: number, timeoutMs: number): Promise<Uint8Array> {
	let current = new URL(url);
	const signal = AbortSignal.timeout(timeoutMs);
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		if (!isArchiveHost(current)) throw new Error('archive.org redirected to an unexpected host');
		const res = await fetch(current, { redirect: 'manual', signal, headers: { 'User-Agent': 'VaultEar importer' } });
		if (res.status >= 300 && res.status < 400) {
			const loc = res.headers.get('location');
			await res.body?.cancel();
			if (!loc) throw new Error('archive.org sent a redirect without a location');
			current = new URL(loc, current);
			continue;
		}
		if (!res.ok) {
			await res.body?.cancel();
			throw new Error(res.status === 404 ? 'Not found on archive.org' : `archive.org answered ${res.status}`);
		}
		const declared = Number(res.headers.get('content-length'));
		if (declared > maxBytes) {
			await res.body?.cancel();
			throw new Error('File is larger than the upload limit');
		}
		return readCapped(res, maxBytes);
	}
	throw new Error('Too many redirects');
}

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
	const reader = res.body!.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > maxBytes) {
			await reader.cancel();
			throw new Error('File is larger than the upload limit');
		}
		chunks.push(value);
	}
	const out = new Uint8Array(total);
	let at = 0;
	for (const c of chunks) {
		out.set(c, at);
		at += c.byteLength;
	}
	return out;
}

/** Takes the job for one step, or returns false when another request holds it. */
async function lease(job: ImportJob) {
	const now = new Date();
	const got = await db
		.update(importJobs)
		.set({ status: 'running', heartbeatAt: now, updatedAt: now })
		.where(
			and(
				eq(importJobs.id, job.id),
				or(eq(importJobs.status, 'queued'), eq(importJobs.status, 'running')),
				or(isNull(importJobs.heartbeatAt), lt(importJobs.heartbeatAt, new Date(now.getTime() - LEASE_MS)))
			)
		)
		.returning({ id: importJobs.id });
	return got.length > 0;
}

/**
 * One step of an archive.org import: the first step lists the item's audio files,
 * each later step imports one file. The browser calls again until the job is done,
 * so every request stays short enough for serverless time limits.
 */
export async function runArchiveStep(job: ImportJob): Promise<void> {
	const src = parseArchiveSource(job.source);
	if (!src) {
		await updateJob(job.id, { status: 'failed', error: 'Invalid archive source' });
		return;
	}
	if (!(await lease(job))) error(409, 'This import is already running');
	const maxBytes = MAX_UPLOAD_MB * 1024 * 1024;

	try {
		let payload: Payload | null = job.payload ? (JSON.parse(job.payload) as Payload) : null;
		if (!payload) {
			await updateJob(job.id, { progress: 'Reading item' });
			const bytes = await archiveGet(`https://archive.org/metadata/${encodeURIComponent(src.id)}`, METADATA_MAX_BYTES, 20_000);
			const { files, skipped } = parseArchiveItem(JSON.parse(new TextDecoder().decode(bytes)), src.file, maxBytes);
			if (!files.length) {
				const why = skipped ? `Its audio files are over the ${MAX_UPLOAD_MB} MB limit` : 'No audio files found in that item';
				await updateJob(job.id, { status: 'failed', error: why, progress: null, heartbeatAt: null });
				return;
			}
			payload = { files };
			await updateJob(job.id, {
				payload: JSON.stringify(payload),
				itemsTotal: files.length,
				progress: `Found ${files.length} file${files.length === 1 ? '' : 's'}`,
				heartbeatAt: null
			});
			return;
		}

		const file = payload.files[job.itemsDone];
		if (!file) {
			await updateJob(job.id, { status: 'done', progress: null, heartbeatAt: null });
			return;
		}
		await updateJob(job.id, { progress: `Downloading ${job.itemsDone + 1} of ${payload.files.length}` });
		const bytes = await archiveGet(downloadUrl(src.id, file.name), maxBytes, 50_000);

		const owner = await jobOwner(job);
		const approval = await approveUpload(owner, {
			filename: file.name.split('/').pop()!.slice(0, 255),
			size: bytes.byteLength,
			mime: file.mime,
			sha256: sha256Hex(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)),
			meta: {
				title: file.title,
				artist: file.artist,
				album: file.album,
				genre: file.genre,
				year: file.year,
				trackNo: file.trackNo,
				durationMs: file.durationMs,
				fromTags: true
			}
		});
		if (!approval.duplicate) {
			await storage.put(approval.objectKey, bytes, file.mime);
			await completeUpload(owner.id, approval.trackId, { keepGivenNames: true });
		}
		const done = job.itemsDone + 1;
		const finished = done >= payload.files.length;
		await updateJob(job.id, {
			itemsDone: done,
			trackId: approval.trackId,
			status: finished ? 'done' : 'running',
			progress: finished ? null : `Imported ${done} of ${payload.files.length}`,
			heartbeatAt: null
		});
	} catch (e) {
		const message =
			(e as { body?: { message?: string } })?.body?.message ??
			(e instanceof Error && e.name !== 'TimeoutError' ? e.message : 'archive.org took too long to answer');
		await updateJob(job.id, { status: 'failed', error: message.slice(0, 300), progress: null, heartbeatAt: null });
	}
}

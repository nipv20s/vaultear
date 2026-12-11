import { createWriteStream } from 'node:fs';
import { rename, rm, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { error } from '@sveltejs/kit';
import { localStorage } from '#lib/server/storage/index.ts';
import type { RequestHandler } from './$types';

/**
 * Local-disk stand-in for S3 presigned URLs (STORAGE_DRIVER=local only).
 * Every request must carry a valid, unexpired HMAC signature for its exact key and operation.
 */
function local() {
	if (!localStorage) error(404, 'Not found');
	return localStorage;
}

export const PUT: RequestHandler = async ({ params, url, request }) => {
	const store = local();
	const approved = store.verify('put', params.key, url.searchParams);
	if (!approved) error(403, 'Invalid or expired upload URL');
	if (request.headers.get('content-type') !== approved.type) error(400, 'Content-Type does not match');
	if (!request.body) error(400, 'Empty body');

	await store.ensureDir(params.key);
	const dest = store.pathFor(params.key);
	const tmp = `${dest}.part`;
	let written = 0;
	const limit = approved.size;

	// Count bytes as they stream in and stop at the approved size, whatever Content-Length claims.
	const body = Readable.fromWeb(request.body as import('node:stream/web').ReadableStream);
	body.on('data', (chunk: Buffer) => {
		written += chunk.length;
		if (written > limit) body.destroy(new Error('too large'));
	});
	try {
		await pipeline(body, createWriteStream(tmp));
	} catch {
		await rm(tmp, { force: true });
		error(413, 'Upload exceeds the approved size');
	}
	if (written !== limit) {
		await rm(tmp, { force: true });
		error(400, 'Upload size does not match');
	}
	await rename(tmp, dest);
	return new Response(null, { status: 200 });
};

export const GET: RequestHandler = async ({ params, url, request }) => {
	const store = local();
	const approved = store.verify('get', params.key, url.searchParams);
	if (!approved) error(403, 'Invalid or expired URL');

	const path = store.pathFor(params.key);
	let size: number;
	try {
		size = (await stat(path)).size;
	} catch {
		error(404, 'Not found');
	}

	const headers: Record<string, string> = {
		'Accept-Ranges': 'bytes',
		// The type was fixed by the app when it signed the URL; responses are sent with nosniff.
		'Content-Type': approved.type || 'application/octet-stream',
		'Cache-Control': 'private, max-age=3600',
		'Content-Disposition': 'inline'
	};

	// Range support is required for seeking, and Safari refuses to play audio without it.
	const range = request.headers.get('range');
	const m = range?.match(/^bytes=(\d*)-(\d*)$/);
	if (m && (m[1] || m[2])) {
		let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
		let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
		if (start >= size || start > end) {
			return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
		}
		const stream = store.createReadStream(path, { start, end });
		return new Response(Readable.toWeb(stream) as ReadableStream, {
			status: 206,
			headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) }
		});
	}

	const stream = store.createReadStream(path);
	return new Response(Readable.toWeb(stream) as ReadableStream, {
		status: 200,
		headers: { ...headers, 'Content-Length': String(size) }
	});
};

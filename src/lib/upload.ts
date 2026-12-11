import { mimeFor, parseFilename } from './media';

export type UploadStatus = 'queued' | 'reading' | 'uploading' | 'checking' | 'done' | 'duplicate' | 'error';

export interface UploadItem {
	key: string;
	file: File;
	status: UploadStatus;
	progress: number;
	title: string;
	message?: string;
}

interface Tags {
	title: string;
	artist: string | null;
	album: string | null;
	albumArtist: string | null;
	genre: string | null;
	year: number | null;
	trackNo: number | null;
	bpm: number | null;
	durationMs: number | null;
	fromTags: boolean;
}

/** Reads tags in the browser. music-metadata loads only when someone uploads. */
export async function readTags(file: File): Promise<Tags> {
	const fallback = parseFilename(file.name);
	try {
		const { parseBlob } = await import('music-metadata');
		const { common, format } = await parseBlob(file, { skipCovers: true, duration: false });
		const clip = (v: string | undefined, n = 300) => v?.trim().slice(0, n) || null;
		const int = (v: number | undefined | null) => (v && Number.isFinite(v) ? Math.round(v) : null);
		const title = clip(common.title);
		return {
			title: title ?? fallback.title,
			artist: clip(common.artist) ?? fallback.artist,
			album: clip(common.album),
			albumArtist: clip(common.albumArtist),
			genre: clip(common.genres?.[0], 100),
			year: common.year && common.year >= 1000 && common.year <= 3000 ? common.year : null,
			trackNo: int(common.trackNumber),
			bpm: common.bpm && common.bpm > 0 && common.bpm <= 400 ? Math.round(common.bpm) : null,
			durationMs: format.duration ? Math.round(format.duration * 1000) : null,
			fromTags: !!title
		};
	} catch {
		return { ...fallback, album: null, albumArtist: null, genre: null, year: null, trackNo: null, bpm: null, durationMs: null, fromTags: false };
	}
}

export async function sha256Hex(file: File): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** PUT with progress events; fetch() cannot report upload progress in every browser. */
function put(url: string, file: File, headers: Record<string, string>, onProgress: (p: number) => void) {
	return new Promise<void>((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open('PUT', url);
		for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
		xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
		xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
		xhr.onerror = () => reject(new Error('Network error during upload'));
		xhr.send(file);
	});
}

async function api(path: string, body?: unknown) {
	const res = await fetch(path, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const data = await res.json().catch(() => ({}));
	return { res, data };
}

/** Runs the three-step upload and reports progress through `update`. */
export async function uploadOne(item: UploadItem, update: (patch: Partial<UploadItem>) => void) {
	try {
		const mime = mimeFor(item.file);
		if (!mime) throw new Error('Not a supported audio file');

		update({ status: 'reading' });
		const [tags, sha256] = await Promise.all([readTags(item.file), sha256Hex(item.file)]);
		update({ title: tags.title });

		const { res, data } = await api('/api/uploads', {
			filename: item.file.name.slice(0, 255),
			size: item.file.size,
			mime,
			sha256,
			meta: tags
		});
		if (res.status === 409 && data.duplicate) return update({ status: 'duplicate', progress: 1, message: 'Already in your library' });
		if (!res.ok) throw new Error(data.message ?? `Upload refused (${res.status})`);

		update({ status: 'uploading' });
		await put(data.uploadUrl, item.file, data.headers, (p) => update({ progress: p }));

		update({ status: 'checking', progress: 1 });
		const done = await api(`/api/uploads/${data.trackId}/complete`);
		if (!done.res.ok) throw new Error(done.data.message ?? 'The server rejected this file');
		update({ status: 'done' });
	} catch (err) {
		update({ status: 'error', message: err instanceof Error ? err.message : 'Upload failed' });
	}
}

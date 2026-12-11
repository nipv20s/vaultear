import { mimeFor, type AudioMime } from '#lib/media.ts';

/** One audio file chosen from an archive.org item. */
export interface ArchiveFile {
	name: string;
	mime: AudioMime;
	size: number;
	title: string;
	artist: string | null;
	album: string | null;
	trackNo: number | null;
	year: number | null;
	genre: string | null;
	durationMs: number | null;
}

export const MAX_ARCHIVE_FILES = 50;

/** Smaller, widely playable formats first: iPhones play MP3 and AAC everywhere, FLAC and Ogg less so. */
const PREFERENCE: Record<string, number> = { mp3: 0, m4a: 1, mp4: 1, aac: 1, ogg: 2, opus: 2, flac: 3, wav: 4 };

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => {
	const s = Array.isArray(v) ? v[0] : v;
	return typeof s === 'string' && s.trim() ? s.trim().slice(0, 300) : null;
};
const yearOf = (v: unknown) => {
	const m = str(v)?.match(/\b(1[0-9]{3}|2[0-9]{3})\b/);
	return m ? Number(m[1]) : null;
};
/** The recording a file belongs to: "x.mp3", "x_64kb.mp3" and "x.ogg" are all "x". */
const baseName = (name: string) =>
	name
		.replace(/\.[^./]+$/, '')
		.replace(/_(?:\d{2,3}kb|vbr)$/i, '')
		.toLowerCase();

/** archive.org lengths come as seconds ("138.38") or clock time ("02:18", "1:02:18"). */
function lengthMs(v: unknown): number | null {
	const s = str(v);
	if (!s) return null;
	const parts = s.split(':').map(Number);
	if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
	const seconds = parts.reduce((acc, n) => acc * 60 + n, 0);
	return seconds > 0 && seconds < 24 * 3600 ? Math.round(seconds * 1000) : null;
}
const extOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

/**
 * Picks the audio files to import from an item's metadata. Each recording often
 * exists in several formats (an original FLAC plus derived MP3 and Ogg); one copy
 * of each is kept, in the most playable format. With `only`, just that file.
 */
export function parseArchiveItem(json: unknown, only: string | null, maxBytes: number): { files: ArchiveFile[]; skipped: number } {
	const root = (json ?? {}) as Raw;
	const meta = (root.metadata ?? {}) as Raw;
	const rawFiles = Array.isArray(root.files) ? (root.files as Raw[]) : [];
	const itemTitle = str(meta.title);
	const itemCreator = str(meta.creator);
	const itemYear = yearOf(meta.year) ?? yearOf(meta.date);
	const itemGenre = str(meta.subject)?.split(/[;,]/)[0]?.trim() || null;

	const best = new Map<string, { f: Raw; rank: number }>();
	let skipped = 0;
	for (const f of rawFiles) {
		const name = str(f.name);
		if (!name || name.includes('..') || name.startsWith('/')) continue;
		if (only !== null && name !== only) continue;
		const ext = extOf(name);
		if (!(ext in PREFERENCE) || !mimeFor({ name, type: '' })) continue;
		const size = Number(f.size);
		if (!Number.isFinite(size) || size <= 0) continue;
		if (size > maxBytes) {
			skipped++;
			continue;
		}
		const key = baseName(name);
		// Format first; within a format the original (usually the higher bitrate) wins.
		const rank = PREFERENCE[ext] * 2 + (f.source === 'original' ? 0 : 1);
		const cur = best.get(key);
		if (!cur || rank < cur.rank) best.set(key, { f, rank });
	}

	const files: ArchiveFile[] = [...best.values()].map(({ f }) => {
		const name = str(f.name)!;
		const track = str(f.track)?.match(/^\d+/);
		let title = str(f.title) ?? name.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
		// Chapter files are often titled just "1", "2"…: name them after the item.
		if (/^\d{1,4}$/.test(title) && itemTitle) title = `${itemTitle} ${title}`;
		return {
			name,
			mime: mimeFor({ name, type: '' })!,
			size: Number(f.size),
			title,
			durationMs: lengthMs(f.length),
			artist: str(f.creator) ?? str(f.artist) ?? itemCreator,
			album: str(f.album) ?? itemTitle,
			trackNo: track ? Number(track[0]) : null,
			year: yearOf(f.year) ?? itemYear,
			genre: str(f.genre) ?? itemGenre
		};
	});
	files.sort((a, b) => (a.trackNo ?? 1e9) - (b.trackNo ?? 1e9) || a.name.localeCompare(b.name));
	return { files: files.slice(0, MAX_ARCHIVE_FILES), skipped };
}

/** Hosts the importer may contact, redirects included: archive.org and its data nodes, over HTTPS. */
export function isArchiveHost(url: URL) {
	const h = url.hostname.toLowerCase();
	return url.protocol === 'https:' && !url.port && !url.username && (h === 'archive.org' || h.endsWith('.archive.org'));
}

export function downloadUrl(id: string, file: string) {
	return `https://archive.org/download/${encodeURIComponent(id)}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

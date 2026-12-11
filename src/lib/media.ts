/** Audio container families VaultEar accepts, keyed by the MIME types browsers report. */
export const AUDIO_TYPES = {
	'audio/mpeg': 'mp3',
	'audio/mp3': 'mp3',
	'audio/mp4': 'mp4',
	'audio/x-m4a': 'mp4',
	'audio/m4a': 'mp4',
	'audio/aac': 'aac',
	'audio/flac': 'flac',
	'audio/x-flac': 'flac',
	'audio/ogg': 'ogg',
	'audio/opus': 'ogg',
	'audio/wav': 'wav',
	'audio/x-wav': 'wav',
	'audio/wave': 'wav',
	'audio/webm': 'webm'
} as const;

export type AudioMime = keyof typeof AUDIO_TYPES;
export type AudioFamily = (typeof AUDIO_TYPES)[AudioMime];

export const ACCEPT_ATTR = '.mp3,.m4a,.aac,.flac,.ogg,.opus,.wav,.webm,' + Object.keys(AUDIO_TYPES).join(',');

const EXT_TO_MIME: Record<string, AudioMime> = {
	mp3: 'audio/mpeg',
	m4a: 'audio/mp4',
	mp4: 'audio/mp4',
	aac: 'audio/aac',
	flac: 'audio/flac',
	ogg: 'audio/ogg',
	oga: 'audio/ogg',
	opus: 'audio/opus',
	wav: 'audio/wav',
	webm: 'audio/webm'
};

export function isAudioMime(mime: string): mime is AudioMime {
	return Object.hasOwn(AUDIO_TYPES, mime);
}

/** Browsers sometimes report an empty or generic type; fall back to the extension. */
export function mimeFor(file: { name: string; type: string }): AudioMime | null {
	if (isAudioMime(file.type)) return file.type;
	const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
	return EXT_TO_MIME[ext] ?? null;
}

const ascii = (b: Uint8Array, at: number, s: string) =>
	b.length >= at + s.length && [...s].every((c, i) => b[at + i] === c.charCodeAt(0));

/** Skips a leading ID3v2 tag (common before MP3, and sometimes before FLAC or AAC). */
function afterId3(b: Uint8Array): number {
	if (!ascii(b, 0, 'ID3') || b.length < 10) return 0;
	const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
	return 10 + size + (b[5] & 0x10 ? 10 : 0);
}

/**
 * Identifies the container from the file's first bytes. The declared type is never
 * trusted on its own: a renamed executable or HTML page fails this check.
 * Returns null when the bytes match no supported audio format.
 */
export function sniffAudio(head: Uint8Array): AudioFamily | null {
	if (ascii(head, 4, 'ftyp')) return 'mp4';
	if (ascii(head, 0, 'OggS')) return 'ogg';
	if (ascii(head, 0, 'fLaC')) return 'flac';
	if (ascii(head, 0, 'RIFF') && ascii(head, 8, 'WAVE')) return 'wav';
	if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'webm';

	const id3End = afterId3(head);
	if (id3End > 0) {
		// The tag can be larger than the bytes we read; an ID3 header alone is accepted as MP3-family.
		if (id3End + 4 > head.length) return 'mp3';
		if (ascii(head, id3End, 'fLaC')) return 'flac';
		return frameSync(head, id3End) ?? 'mp3';
	}
	return frameSync(head, 0);
}

function frameSync(b: Uint8Array, at: number): AudioFamily | null {
	if (b[at] !== 0xff || (b[at + 1] & 0xe0) !== 0xe0) return null;
	// ADTS AAC has layer bits 00; MPEG audio layers are non-zero.
	return (b[at + 1] & 0x06) === 0 ? 'aac' : 'mp3';
}

/** True when the sniffed family is acceptable for the declared MIME type. */
export function familyMatches(declared: AudioMime, sniffed: AudioFamily | null): boolean {
	if (!sniffed) return false;
	const want = AUDIO_TYPES[declared];
	if (want === sniffed) return true;
	// AAC is often wrapped in MP4, and MP3/AAC frames look alike after an ID3 tag.
	if (want === 'aac' && (sniffed === 'mp4' || sniffed === 'mp3')) return true;
	if (want === 'mp3' && sniffed === 'aac') return true;
	return false;
}

/** A play counts after 30 seconds or half the track, whichever comes first (Last.fm's rule). */
export const PLAY_THRESHOLD_MS = 30_000;

export function playThreshold(durationMs: number | null | undefined): number {
	if (!durationMs || durationMs <= 0) return PLAY_THRESHOLD_MS;
	return Math.min(PLAY_THRESHOLD_MS, Math.floor(durationMs / 2));
}

export function isCountedPlay(listenedMs: number, durationMs: number | null | undefined): boolean {
	return listenedMs >= playThreshold(durationMs);
}

/** Parses "Artist - Title.mp3" when a file has no tags. */
export function parseFilename(name: string): { artist: string | null; title: string } {
	const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
	const m = base.match(/^(?:\d{1,3}[\s.-]+)?(.+?)\s+-\s+(.+)$/);
	return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: null, title: base || 'Untitled' };
}

/** "1 track", "3 tracks". */
export function plural(n: number, word: string): string {
	return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function formatDuration(ms: number | null | undefined): string {
	if (!ms || ms < 0) return '–:––';
	const s = Math.round(ms / 1000);
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function formatBytes(n: number): string {
	if (n < 1024) return `${n} B`;
	const units = ['KB', 'MB', 'GB', 'TB'];
	let v = n / 1024;
	let i = 0;
	while (v >= 1024 && i < units.length - 1) {
		v /= 1024;
		i++;
	}
	return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

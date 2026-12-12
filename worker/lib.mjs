// Pure helpers for the VaultEar worker. No I/O here, so they are unit tested (lib.test.mjs).

/** The only shape of YouTube source the app ever hands out. Checked again here, in case. */
export const YT_SOURCE = /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/;

/** The only shape of YouTube playlist the app ever hands out. */
export const YT_LIST_SOURCE = /^https:\/\/www\.youtube\.com\/playlist\?list=(?!RD)[A-Za-z0-9_-]{12,64}$/;

const MIME_BY_EXT = {
	m4a: 'audio/mp4',
	mp4: 'audio/mp4',
	aac: 'audio/aac',
	mp3: 'audio/mpeg',
	webm: 'audio/webm',
	opus: 'audio/ogg',
	ogg: 'audio/ogg',
	flac: 'audio/flac',
	wav: 'audio/wav'
};

export function mimeForFile(path) {
	const ext = path.split('.').pop()?.toLowerCase() ?? '';
	return MIME_BY_EXT[ext] ?? null;
}

/** Decorations YouTube uploaders add to titles, which make poor track names. */
const NOISE =
	/\s*[([](?:official\s*(?:music\s*|lyric\s*|audio\s*|hd\s*|4k\s*)*(?:video|audio|visualizer|visualiser|clip)?|lyrics?(?:\s*video)?|audio(?:\s*only)?|music\s*video|hd|hq|4k|visuali[sz]er|explicit|clean)[)\]]\s*/gi;

const clip = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

/**
 * Turns yt-dlp's info JSON into VaultEar track details. YouTube Music uploads carry
 * proper track/artist/album fields; plain videos often only have "Artist - Title".
 */
export function metaFromInfo(info) {
	const raw = clip(info.track, 300) ?? clip(info.title, 300) ?? 'Untitled';
	let title = raw.replace(NOISE, ' ').replace(/\s{2,}/g, ' ').trim() || raw;
	let artist = clip(info.artist, 300) ?? clip(info.creator, 300);
	if (artist?.includes(',') && Array.isArray(info.artists) && info.artists.length) artist = clip(info.artists.join(', '), 300);

	if (!info.track) {
		const dash = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
		if (dash && !artist) {
			artist = dash[1].trim();
			title = dash[2].trim();
		} else if (dash && artist && dash[1].trim().toLowerCase() === artist.toLowerCase()) {
			title = dash[2].trim();
		}
	}
	if (!artist) {
		const channel = clip(info.uploader, 300) ?? clip(info.channel, 300);
		artist = channel ? channel.replace(/\s+-\s+Topic$/i, '').replace(/VEVO$/, '').trim() || null : null;
	}
	const year = Number.isInteger(info.release_year) && info.release_year >= 1000 && info.release_year <= 3000 ? info.release_year : null;
	const duration = Number(info.duration);
	return {
		title: title.slice(0, 300),
		artist,
		album: clip(info.album, 300),
		genre: clip(Array.isArray(info.genres) ? info.genres[0] : info.genre, 100),
		year,
		trackNo: Number.isInteger(info.track_number) && info.track_number >= 0 ? info.track_number : null,
		durationMs: Number.isFinite(duration) && duration > 0 ? Math.round(duration * 1000) : null,
		fromTags: true
	};
}

/**
 * Turns yt-dlp's flat playlist JSON into the list the owner picks from. Private,
 * deleted and not-yet-aired videos can't be imported, so they are only counted.
 */
export function playlistFromInfo(info, limit) {
	const all = Array.isArray(info?.entries) ? info.entries.filter(Boolean) : [];
	const entries = [];
	const seen = new Set();
	for (const e of all) {
		if (!/^[A-Za-z0-9_-]{11}$/.test(e.id ?? '') || seen.has(e.id)) continue;
		if (!e.title || /^\[(?:private|deleted) video\]$/i.test(e.title)) continue;
		if (e.live_status === 'is_live' || e.live_status === 'is_upcoming') continue;
		seen.add(e.id);
		const m = metaFromInfo(e);
		entries.push({ id: e.id, title: m.title, artist: m.artist, durationMs: m.durationMs });
		if (entries.length >= limit) break;
	}
	const total = Number.isInteger(info?.playlist_count) ? info.playlist_count : all.length;
	return { title: clip(info?.title, 300), entries, omitted: Math.max(0, total - entries.length) };
}

/** yt-dlp progress lines, as printed with our --progress-template. */
export function parseProgress(line) {
	const m = line.match(/^download:\s*([\d.]+)%/);
	return m ? Math.min(100, Number(m[1])) : null;
}

/** Keeps tokens and local paths out of error messages sent to the app. */
export function redact(message, secrets) {
	let out = String(message);
	for (const s of secrets) if (s) out = out.split(s).join('[redacted]');
	return out
		.split('\n')
		.map((l) => l.trim())
		.filter(Boolean)
		.slice(-3)
		.join(' ')
		.slice(0, 300);
}

/** The app URL must be HTTPS, except on this machine or when explicitly allowed. */
export function checkAppUrl(value, allowInsecure = false) {
	let u;
	try {
		u = new URL(value);
	} catch {
		return { error: 'VAULTEAR_URL is not a valid URL' };
	}
	const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
	if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (local || allowInsecure))) {
		return { error: 'VAULTEAR_URL must use https:// (the worker token would otherwise travel in clear text)' };
	}
	return { url: u.origin };
}

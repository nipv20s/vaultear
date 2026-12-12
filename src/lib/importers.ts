/**
 * Import plugins. All are off until the owner turns them on.
 *
 * A URL pasted by the user is never passed on as typed: it is parsed, matched
 * against each plugin's exact host list, reduced to an id, and rebuilt in a
 * canonical form. Workers and fetches only ever see that rebuilt value, which
 * shuts out SSRF (no arbitrary hosts) and argument injection (no free text).
 */

export const PLUGINS = {
	ytdlp: {
		name: 'YouTube (yt-dlp)',
		runs: 'worker',
		description:
			'Saves the audio of a YouTube or YouTube Music video. Runs on your companion worker, which needs yt-dlp (and ideally ffmpeg) installed.',
		example: 'https://music.youtube.com/watch?v=…'
	},
	archive: {
		name: 'Internet Archive',
		runs: 'server',
		description:
			'Imports the audio files of an archive.org item: live recordings, old-time radio, public domain and Creative Commons music. Runs in the app.',
		example: 'https://archive.org/details/…'
	}
} as const;

export type PluginId = keyof typeof PLUGINS;
export const PLUGIN_IDS = Object.keys(PLUGINS) as PluginId[];
export const isPluginId = (v: unknown): v is PluginId => typeof v === 'string' && Object.hasOwn(PLUGINS, v);

export const IMPORT_DISCLAIMER =
	'You are responsible for what you import. Only import content you have the right to download and keep, and follow each site\'s terms of service. VaultEar stores files for you; it does not grant any rights to them.';

export type ParsedSource = {
	plugin: PluginId;
	source: string;
	label: string;
	/** Set when a single video was opened from a playlist: the link to the whole playlist. */
	playlistUrl?: string;
};
export type ParseResult = ParsedSource | { error: string };

const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
/** Playlists and albums. Mixes (RD…) are endless and made up per viewer, so they are refused. */
const YT_LIST_ID = /^(?!RD)[A-Za-z0-9_-]{12,64}$/;
const YT_LIST_SOURCE = /^https:\/\/www\.youtube\.com\/playlist\?list=([A-Za-z0-9_-]{12,64})$/;
/** Songs read from one playlist. More would strain storage and get the worker blocked. */
export const MAX_PLAYLIST_IMPORT = 100;
const ARCHIVE_HOSTS = new Set(['archive.org', 'www.archive.org']);
const ARCHIVE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
/** A file inside an item: relative path segments, no traversal, no control characters. */
const ARCHIVE_FILE = /^(?!.*(?:^|\/)\.\.?(?:\/|$))[^\x00-\x1f\\?#]{1,300}$/;

export function youtubeSource(id: string) {
	return `https://www.youtube.com/watch?v=${id}`;
}

export const youtubeListSource = (id: string) => `https://www.youtube.com/playlist?list=${id}`;
export const isPlaylistSource = (source: string) => YT_LIST_SOURCE.test(source);

function youtubeId(u: URL): string | null {
	if (u.hostname === 'youtu.be') return u.pathname.slice(1).split('/')[0];
	if (!YT_HOSTS.has(u.hostname)) return null;
	if (u.pathname === '/watch') return u.searchParams.get('v');
	const m = u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/);
	return m ? m[1] : null;
}

/** Matches a pasted URL to an enabled plugin and returns its canonical source. */
export function parseImportUrl(input: string, enabled: readonly PluginId[] = PLUGIN_IDS): ParseResult {
	const raw = input.trim();
	if (raw.length > 2000) return { error: 'That link is too long' };
	let u: URL;
	try {
		u = new URL(raw);
	} catch {
		return { error: 'Paste a full link, starting with https://' };
	}
	if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: 'Only web links can be imported' };
	if (u.username || u.password || u.port) return { error: 'That link is not supported' };
	const host = u.hostname.toLowerCase();

	if (host === 'youtu.be' || YT_HOSTS.has(host)) {
		if (!enabled.includes('ytdlp')) return { error: 'The YouTube plugin is turned off' };
		const id = youtubeId(u);
		const list = u.searchParams.get('list');
		const goodList = list !== null && YT_LIST_ID.test(list);
		if (id && YT_ID.test(id)) {
			return {
				plugin: 'ytdlp',
				source: youtubeSource(id),
				label: `YouTube ${id}`,
				...(goodList && { playlistUrl: youtubeListSource(list) })
			};
		}
		if (id === null && u.pathname === '/playlist' && list !== null) {
			if (goodList) return { plugin: 'ytdlp', source: youtubeListSource(list), label: `playlist ${list}` };
			if (/^(?:WL|LL|LM)$/.test(list)) return { error: 'Watch later and liked videos are private to your account. Use a public or unlisted playlist' };
			if (list.startsWith('RD')) return { error: 'Mixes change for every listener and can’t be imported. Use a regular playlist' };
		}
		return { error: 'That is not a YouTube video or playlist link' };
	}

	if (ARCHIVE_HOSTS.has(host)) {
		if (!enabled.includes('archive')) return { error: 'The Internet Archive plugin is turned off' };
		const m = u.pathname.match(/^\/(?:details|download)\/([^/]+)(?:\/(.+?))?\/?$/);
		if (!m) return { error: 'Paste an archive.org item link (archive.org/details/…)' };
		const id = m[1];
		let file: string | null = null;
		try {
			file = m[2] ? decodeURIComponent(m[2]) : null;
		} catch {
			return { error: 'That archive.org link is malformed' };
		}
		if (!ARCHIVE_ID.test(id)) return { error: 'That archive.org item name is not valid' };
		if (file !== null && !ARCHIVE_FILE.test(file)) return { error: 'That archive.org file name is not valid' };
		return { plugin: 'archive', source: file ? `archive:${id}/${file}` : `archive:${id}`, label: file ? `${id} / ${file}` : id };
	}

	return { error: 'No enabled plugin handles links from that site' };
}

/** Splits a stored archive source back into item id and optional file. */
export function parseArchiveSource(source: string): { id: string; file: string | null } | null {
	const m = source.match(/^archive:([^/]+)(?:\/(.+))?$/);
	if (!m || !ARCHIVE_ID.test(m[1])) return null;
	if (m[2] !== undefined && !ARCHIVE_FILE.test(m[2])) return null;
	return { id: m[1], file: m[2] ?? null };
}

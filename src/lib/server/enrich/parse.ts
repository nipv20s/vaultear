import { canonicalGenre } from '../../genres.ts';

/** Fields a lookup can fill. Only empty fields are ever filled. */
export interface Found {
	album?: string;
	year?: number;
	mbid?: string;
	genre?: string;
}

/** Comparison key: case, accents, punctuation and "(Remastered 2011)"-style suffixes ignored. */
export function matchKey(s: string): string {
	return s
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/\s*[([][^)\]]*(remaster|version|edit|mix|mono|stereo|live|feat|deluxe)[^)\]]*[)\]]/g, '')
		.replace(/\s+-\s+.*(remaster|version|edit|mono|stereo).*$/g, '')
		.replace(/&/g, 'and')
		.replace(/[^a-z0-9]+/g, '');
}

interface MbRelease {
	title?: string;
	date?: string;
	'release-group'?: { 'primary-type'?: string; 'secondary-types'?: string[] };
}
interface MbRecording {
	id?: string;
	score?: number;
	title?: string;
	'first-release-date'?: string;
	'artist-credit'?: { name?: string; artist?: { name?: string } }[];
	releases?: MbRelease[];
	tags?: { name?: string; count?: number }[];
}

const yearOf = (date?: string) => {
	const y = Number(date?.slice(0, 4));
	return y >= 1000 && y <= 3000 ? y : undefined;
};

/** MusicBrainz only answers with matches it is confident about. */
export const MB_MIN_SCORE = 90;

/**
 * Picks the recording that really is this artist + title from a MusicBrainz search,
 * or nothing. A wrong fill is worse than an empty field, so the match must be exact
 * after normalisation and MusicBrainz's own score must be high.
 */
export function parseMusicBrainz(json: unknown, artist: string, title: string): Found | null {
	const recs = (json as { recordings?: MbRecording[] })?.recordings;
	if (!Array.isArray(recs)) return null;
	const wantTitle = matchKey(title);
	const wantArtist = matchKey(artist);
	if (!wantTitle || !wantArtist) return null;

	const rec = recs
		.filter((r) => (r.score ?? 0) >= MB_MIN_SCORE && matchKey(r.title ?? '') === wantTitle)
		.filter((r) => {
			const credit = matchKey((r['artist-credit'] ?? []).map((c) => c.name ?? c.artist?.name ?? '').join(' '));
			return credit.includes(wantArtist) || wantArtist.includes(credit);
		})
		.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
	if (!rec) return null;

	// Prefer the earliest studio album over singles, compilations and live releases.
	const releases = [...(rec.releases ?? [])].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
	const isAlbum = (r: MbRelease) =>
		r['release-group']?.['primary-type'] === 'Album' && !(r['release-group']?.['secondary-types']?.length ?? 0);
	const album = releases.find(isAlbum) ?? releases[0];

	const genre = [...(rec.tags ?? [])]
		.sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
		.map((t) => canonicalGenre(t.name ?? ''))
		.find((g): g is string => !!g);

	const found: Found = {};
	if (rec.id && /^[0-9a-f-]{36}$/.test(rec.id)) found.mbid = rec.id;
	if (album?.title) found.album = album.title.slice(0, 300);
	const year = yearOf(rec['first-release-date']) ?? yearOf(releases[0]?.date);
	if (year) found.year = year;
	if (genre) found.genre = genre;
	return found;
}

/** First Last.fm tag that is a real genre; tags like "seen live" or "favourites" are skipped. */
export function parseLastFmTopTags(json: unknown): string | null {
	const tags = (json as { toptags?: { tag?: { name?: string; count?: number }[] } })?.toptags?.tag;
	if (!Array.isArray(tags)) return null;
	for (const t of tags.slice(0, 15)) {
		if ((t.count ?? 0) < 5) continue;
		const g = canonicalGenre(t.name ?? '');
		if (g) return g;
	}
	return null;
}

/** Lucene query for MusicBrainz search, with user text escaped. */
export function mbQuery(artist: string, title: string): string {
	const esc = (s: string) => s.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1');
	return `recording:"${esc(title)}" AND artist:"${esc(artist)}"`;
}

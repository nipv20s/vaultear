/**
 * Spots songs that are probably already in the library, by title, artist and length.
 * Only ever a hint for the user to decide on: a live take or a cover can look the same.
 */
export interface SongLike {
	title: string;
	artist: string | null;
	durationMs: number | null;
}

/** Decorations that don't change which recording it is. "Remix", "Live" and the like stay. */
const NOISE =
	/[([](?:official\s*(?:music\s*|lyrics?\s*|audio\s*|hd\s*|4k\s*)*(?:video|audio|visuali[sz]er|clip)?|lyrics?(?:\s*video)?|audio(?:\s*only)?|music\s*video|hd|hq|4k|visuali[sz]er|explicit|clean|(?:feat|ft)\.?\s[^)\]]*)[)\]]/gi;

/** Lower case, no accents or punctuation; keeps letters and digits of every script. */
export function plain(s: string): string {
	return s
		.normalize('NFKD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

export const titleKey = (title: string) => plain(title.replace(NOISE, ' ')) || plain(title);

/** Unknown artists, and "A" against "A, B" or "A feat. B", count as compatible. */
function artistsFit(a: string | null, b: string | null): boolean {
	const x = plain(a ?? '');
	const y = plain(b ?? '');
	return !x || !y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
}

const CLOSE_MS = 8000;
/** Near-identical length outweighs a different artist: video channels are often not the artist. */
const SAME_MS = 2000;

export function likelySame(a: SongLike, b: SongLike): boolean {
	const key = titleKey(a.title);
	if (!key || key !== titleKey(b.title)) return false;
	const gap = a.durationMs && b.durationMs ? Math.abs(a.durationMs - b.durationMs) : null;
	if (gap !== null && gap <= SAME_MS) return true;
	return (gap === null || gap <= CLOSE_MS) && artistsFit(a.artist, b.artist);
}

/**
 * Genre normalisation: tags say "Hip Hop", "hip-hop", "Rap" or "HIPHOP"; playlists and
 * suggestions need one name. Deterministic lookup only, no guessing.
 */
const CANONICAL: Record<string, string[]> = {
	'Hip-Hop': ['hip hop', 'hiphop', 'hip-hop', 'rap', 'hip hop/rap', 'hip-hop/rap', 'rap/hip hop', 'conscious hip hop', 'boom bap'],
	'R&B': ['r&b', 'rnb', 'r and b', 'rhythm and blues', 'rhythm & blues', 'contemporary r&b', 'r&b/soul'],
	Pop: ['pop', 'pop music', 'dance pop', 'synthpop', 'synth-pop', 'electropop'],
	Rock: ['rock', 'rock music', 'classic rock', 'hard rock', 'rock & roll', "rock 'n' roll", 'rock and roll'],
	Alternative: ['alternative', 'alt', 'alternative rock', 'alt rock', 'alt-rock', 'grunge'],
	Indie: ['indie', 'indie rock', 'indie pop', 'indie folk'],
	Electronic: ['electronic', 'electronica', 'electro', 'idm', 'synthwave'],
	House: ['house', 'deep house', 'tech house', 'progressive house'],
	Techno: ['techno', 'minimal techno'],
	'Drum & Bass': ['drum & bass', 'drum and bass', 'drum n bass', "drum'n'bass", 'dnb', 'd&b', 'jungle'],
	Dubstep: ['dubstep', 'brostep'],
	Dance: ['dance', 'edm', 'electronic dance music', 'club'],
	Ambient: ['ambient', 'chillout', 'chill out', 'chill', 'downtempo'],
	'Lo-Fi': ['lo-fi', 'lofi', 'lo fi', 'lo-fi hip hop', 'lofi hip hop', 'chillhop'],
	Jazz: ['jazz', 'smooth jazz', 'bebop', 'jazz fusion'],
	Blues: ['blues', 'delta blues', 'electric blues'],
	Soul: ['soul', 'neo soul', 'neo-soul', 'motown'],
	Funk: ['funk', 'p-funk'],
	Disco: ['disco', 'nu disco', 'nu-disco'],
	Classical: ['classical', 'classical music', 'orchestral', 'baroque', 'opera', 'piano'],
	Soundtrack: ['soundtrack', 'ost', 'score', 'film score', 'original soundtrack', 'video game music', 'game soundtrack'],
	Metal: ['metal', 'heavy metal', 'death metal', 'black metal', 'metalcore', 'thrash metal', 'nu metal'],
	Punk: ['punk', 'punk rock', 'pop punk', 'pop-punk', 'hardcore punk', 'post-punk'],
	Country: ['country', 'country music', 'americana', 'bluegrass'],
	Folk: ['folk', 'folk rock', 'acoustic', 'singer-songwriter', 'singer songwriter'],
	Reggae: ['reggae', 'dub', 'roots reggae', 'dancehall'],
	Afrobeats: ['afrobeats', 'afrobeat', 'afropop', 'afro pop', 'amapiano', 'afro house'],
	Latin: ['latin', 'latin pop', 'salsa', 'bachata', 'cumbia', 'bossa nova'],
	Reggaeton: ['reggaeton', 'reggaetón', 'latin urban'],
	'K-Pop': ['k-pop', 'kpop', 'korean pop'],
	'J-Pop': ['j-pop', 'jpop', 'japanese pop', 'anime'],
	Gospel: ['gospel', 'christian', 'worship', 'ccm', 'contemporary christian'],
	Trap: ['trap', 'trap music'],
	Drill: ['drill', 'uk drill'],
	Grime: ['grime'],
	'Garage': ['garage', 'uk garage', 'ukg', '2-step', 'speed garage'],
	World: ['world', 'world music', 'international'],
	Experimental: ['experimental', 'avant-garde', 'noise'],
	Instrumental: ['instrumental', 'beats']
};

const keyOf = (s: string) =>
	s
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/&/g, ' and ')
		.replace(/['’]n['’]/g, ' and ')
		.replace(/\bn\b/g, ' and ')
		.replace(/[^a-z0-9]+/g, '');

const LOOKUP = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(CANONICAL)) {
	for (const a of [canonical, ...aliases]) LOOKUP.set(keyOf(a), canonical);
}

export const KNOWN_GENRES = Object.keys(CANONICAL).sort();

/** The canonical genre for one tag, or null if it is not a known genre. */
export function canonicalGenre(tag: string): string | null {
	return LOOKUP.get(keyOf(tag)) ?? null;
}

/**
 * Normalises a raw genre field. Multi-genre values ("Rock; Pop", "Hip-Hop/Rap") resolve
 * to the first known genre. Unknown genres keep their own name, tidied.
 */
export function normalizeGenre(raw: string | null | undefined): string | null {
	const value = raw?.trim();
	if (!value) return null;
	// ID3v1 numeric genres like "(17)" carry no name we can use.
	if (/^\(?\d+\)?$/.test(value)) return null;
	const whole = canonicalGenre(value);
	if (whole) return whole;
	const parts = value.split(/\s*[;,|/]\s*|\s+\/\s+/).filter(Boolean);
	for (const p of parts) {
		const c = canonicalGenre(p);
		if (c) return c;
	}
	const first = parts[0] ?? value;
	return first
		.slice(0, 40)
		.toLowerCase()
		.replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());
}

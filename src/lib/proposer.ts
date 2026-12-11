import { applySmart, type RuleTrack, type SmartRules } from './smart.ts';

/**
 * Rule-based playlist suggestions from tags and listening history. No AI: every
 * suggestion comes from a counting rule below, and each one can be accepted or dismissed.
 */
export interface ProposerTrack extends RuleTrack {
	id: string;
}

export interface Suggestion {
	/** Stable id, e.g. "genre:jazz". Used to skip dismissed and already-accepted suggestions. */
	key: string;
	name: string;
	reason: string;
	kind: 'smart' | 'manual';
	rules?: SmartRules;
	trackIds: string[];
}

export const THRESHOLDS = {
	genre: 8,
	decade: 8,
	artist: 5,
	tempo: 8,
	/** Plays of a track before "Because you played" is considered. */
	togetherSeedPlays: 3,
	/** Sessions two tracks must share to count as "played together". */
	togetherMinShared: 2,
	togetherMinPartners: 3,
	sessionGapMs: 30 * 60_000,
	maxSuggestions: 8
};

const TEMPO_BANDS: { key: string; name: string; range: [number, number] }[] = [
	{ key: 'slow', name: 'Slow and steady', range: [60, 89] },
	{ key: 'mid', name: 'Mid-tempo', range: [90, 119] },
	{ key: 'workout', name: 'Workout', range: [120, 140] },
	{ key: 'high', name: 'High energy', range: [141, 220] }
];

const slug = (s: string) => s.trim().toLowerCase();

function groupCount<T>(items: T[], keyOf: (t: T) => string | null): Map<string, number> {
	const m = new Map<string, number>();
	for (const it of items) {
		const k = keyOf(it);
		if (k) m.set(k, (m.get(k) ?? 0) + 1);
	}
	return m;
}

function smart(rules: Omit<SmartRules, 'limit'> & { limit?: number }): SmartRules {
	return { limit: 200, ...rules };
}

export function propose(input: {
	tracks: ProposerTrack[];
	/** The user's counted plays, any order. */
	plays: { trackId: string; startedAt: number }[];
	/** Keys of suggestions already turned into playlists. */
	accepted: Set<string>;
	dismissed: Set<string>;
	now?: number;
}): Suggestion[] {
	const { tracks, plays, accepted, dismissed, now = Date.now() } = input;
	const out: Suggestion[] = [];
	const add = (s: Suggestion) => {
		if (!accepted.has(s.key) && !dismissed.has(s.key) && s.trackIds.length) out.push(s);
	};
	const fill = (s: Omit<Suggestion, 'trackIds'> & { rules: SmartRules }) =>
		add({ ...s, trackIds: applySmart(s.rules, tracks, now).map((t) => t.id) });

	// Genre clusters. Display names come from the tracks themselves.
	const genreName = new Map<string, string>();
	for (const t of tracks) if (t.genre) genreName.set(slug(t.genre), t.genre);
	for (const [g, n] of groupCount(tracks, (t) => (t.genre ? slug(t.genre) : null))) {
		if (n < THRESHOLDS.genre) continue;
		const name = genreName.get(g)!;
		fill({
			key: `genre:${g}`,
			name: `More ${name}`,
			reason: `${n} ${name} tracks`,
			kind: 'smart',
			rules: smart({ match: 'all', rules: [{ field: 'genre', op: 'is', value: name }], sort: 'plays' })
		});
	}

	// Decades.
	for (const [d, n] of groupCount(tracks, (t) => (t.year ? String(Math.floor(t.year / 10) * 10) : null))) {
		if (n < THRESHOLDS.decade) continue;
		const start = Number(d);
		fill({
			key: `decade:${d}`,
			name: `Your ${d}s`,
			reason: `${n} tracks from the ${d}s`,
			kind: 'smart',
			rules: smart({ match: 'all', rules: [{ field: 'year', op: 'between', value: [start, start + 9] }], sort: 'year' })
		});
	}

	// Artist deep dives.
	const artistName = new Map<string, string>();
	for (const t of tracks) if (t.artist) artistName.set(slug(t.artist), t.artist);
	for (const [a, n] of groupCount(tracks, (t) => (t.artist ? slug(t.artist) : null))) {
		if (n < THRESHOLDS.artist) continue;
		const name = artistName.get(a)!;
		fill({
			key: `artist:${a}`,
			name: `${name} mix`,
			reason: `${n} tracks by ${name}`,
			kind: 'smart',
			rules: smart({ match: 'all', rules: [{ field: 'artist', op: 'is', value: name }], sort: 'plays' })
		});
	}

	// Tempo bands, only where BPM tags exist.
	for (const band of TEMPO_BANDS) {
		const n = tracks.filter((t) => t.bpm != null && t.bpm >= band.range[0] && t.bpm <= band.range[1]).length;
		if (n < THRESHOLDS.tempo) continue;
		fill({
			key: `tempo:${band.key}`,
			name: band.name,
			reason: `${n} tracks at ${band.range[0]}–${band.range[1]} BPM`,
			kind: 'smart',
			rules: smart({ match: 'all', rules: [{ field: 'bpm', op: 'between', value: band.range }], sort: 'plays' })
		});
	}

	// Played together: tracks that share listening sessions with a favourite.
	for (const s of playedTogether(tracks, plays)) add(s);

	return out.sort((a, b) => b.trackIds.length - a.trackIds.length).slice(0, THRESHOLDS.maxSuggestions);
}

/** Splits plays into sessions (gaps over 30 minutes) and scores tracks that co-occur. */
export function playedTogether(tracks: ProposerTrack[], plays: { trackId: string; startedAt: number }[]): Suggestion[] {
	const known = new Map(tracks.map((t) => [t.id, t]));
	const sorted = plays.filter((p) => known.has(p.trackId)).sort((a, b) => a.startedAt - b.startedAt);

	const sessions: Set<string>[] = [];
	let current = new Set<string>();
	let last = -Infinity;
	for (const p of sorted) {
		if (p.startedAt - last > THRESHOLDS.sessionGapMs && current.size) {
			sessions.push(current);
			current = new Set();
		}
		current.add(p.trackId);
		last = p.startedAt;
	}
	if (current.size) sessions.push(current);

	const playCount = new Map<string, number>();
	for (const p of sorted) playCount.set(p.trackId, (playCount.get(p.trackId) ?? 0) + 1);
	const seeds = [...playCount]
		.filter(([, n]) => n >= THRESHOLDS.togetherSeedPlays)
		.sort((a, b) => b[1] - a[1])
		.slice(0, 3)
		.map(([id]) => id);

	const out: Suggestion[] = [];
	for (const seed of seeds) {
		const shared = new Map<string, number>();
		for (const s of sessions) {
			if (!s.has(seed)) continue;
			for (const other of s) if (other !== seed) shared.set(other, (shared.get(other) ?? 0) + 1);
		}
		const partners = [...shared]
			.filter(([, n]) => n >= THRESHOLDS.togetherMinShared)
			.sort((a, b) => b[1] - a[1])
			.slice(0, 24)
			.map(([id]) => id);
		if (partners.length < THRESHOLDS.togetherMinPartners) continue;
		const title = known.get(seed)!.title;
		out.push({
			key: `together:${seed}`,
			name: `Because you played ${title}`,
			reason: `${partners.length} tracks you often play in the same sitting`,
			kind: 'manual',
			trackIds: [seed, ...partners]
		});
	}
	return out;
}

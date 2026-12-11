import { expect, test } from 'vitest';
import { propose, playedTogether, type ProposerTrack } from './proposer';

const NOW = Date.UTC(2026, 11, 1);
let n = 0;
const track = (over: Partial<ProposerTrack> = {}): ProposerTrack => ({
	id: `t${++n}`,
	title: `Song ${n}`,
	artist: null,
	album: null,
	genre: null,
	year: null,
	bpm: null,
	durationMs: 180_000,
	plays: 0,
	createdAt: NOW,
	lastPlayedAt: null,
	...over
});
const many = (count: number, over: Partial<ProposerTrack>) => Array.from({ length: count }, () => track(over));
const empty = { plays: [], accepted: new Set<string>(), dismissed: new Set<string>(), now: NOW };

test('proposer: genre cluster at the threshold, not below', () => {
	const s = propose({ ...empty, tracks: [...many(8, { genre: 'Jazz' }), ...many(7, { genre: 'Rock' })] });
	expect(s.map((x) => x.key)).toEqual(['genre:jazz']);
	expect(s[0].name).toBe('More Jazz');
	expect(s[0].trackIds).toHaveLength(8);
	expect(s[0].kind).toBe('smart');
});

test('proposer: decades, artists and tempo', () => {
	const tracks = [...many(8, { year: 1994 }), ...many(5, { artist: 'Nina Simone' }), ...many(8, { bpm: 128 })];
	const keys = propose({ ...empty, tracks }).map((x) => x.key);
	expect(keys).toContain('decade:1990');
	expect(keys).toContain('artist:nina simone');
	expect(keys).toContain('tempo:workout');
});

test('proposer: dismissed and accepted suggestions do not come back', () => {
	const tracks = [...many(8, { genre: 'Jazz' }), ...many(8, { genre: 'Soul' })];
	const s = propose({ ...empty, tracks, dismissed: new Set(['genre:jazz']), accepted: new Set(['genre:soul']) });
	expect(s).toEqual([]);
});

test('proposer: played together groups tracks from the same sessions', () => {
	const [seed, a, b, c, lone] = many(5, {});
	const H = 3_600_000;
	const plays: { trackId: string; startedAt: number }[] = [];
	// Three sessions, hours apart: the seed always plays with a, b and c.
	for (let s = 0; s < 3; s++) {
		const base = NOW + s * 5 * H;
		[seed, a, b, c].forEach((t, i) => plays.push({ trackId: t.id, startedAt: base + i * 4 * 60_000 }));
	}
	plays.push({ trackId: lone.id, startedAt: NOW + 20 * H });
	const out = playedTogether([seed, a, b, c, lone], plays);
	// Every track in the group qualifies as a seed; the first one has the right partners.
	const first = out.find((x) => x.key === `together:${seed.id}`)!;
	expect(first.kind).toBe('manual');
	expect(first.trackIds[0]).toBe(seed.id);
	expect(new Set(first.trackIds.slice(1))).toEqual(new Set([a.id, b.id, c.id]));
	expect(first.trackIds).not.toContain(lone.id);
});

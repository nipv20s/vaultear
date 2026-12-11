import { expect, test } from 'vitest';
import { applySmart, describeRules, matchesRule, smartSchema, type RuleTrack } from './smart';

const NOW = Date.UTC(2026, 11, 1);
const DAY = 86_400_000;
const t = (over: Partial<RuleTrack>): RuleTrack => ({
	title: 'Song',
	artist: 'Artist',
	album: null,
	genre: null,
	year: null,
	bpm: null,
	durationMs: 200_000,
	plays: 0,
	createdAt: NOW - 100 * DAY,
	lastPlayedAt: null,
	...over
});

test('smart: text rules are case-insensitive', () => {
	expect(matchesRule({ field: 'genre', op: 'is', value: 'jazz' }, t({ genre: 'Jazz' }), NOW)).toBe(true);
	expect(matchesRule({ field: 'artist', op: 'contains', value: 'simone' }, t({ artist: 'Nina Simone' }), NOW)).toBe(true);
	expect(matchesRule({ field: 'genre', op: 'isNot', value: 'Jazz' }, t({ genre: 'Rock' }), NOW)).toBe(true);
});

test('smart: number rules ignore missing values', () => {
	expect(matchesRule({ field: 'year', op: 'between', value: [1950, 1969] }, t({ year: 1959 }), NOW)).toBe(true);
	expect(matchesRule({ field: 'year', op: 'between', value: [1969, 1950] }, t({ year: 1959 }), NOW)).toBe(true);
	expect(matchesRule({ field: 'bpm', op: 'gte', value: 120 }, t({ bpm: null }), NOW)).toBe(false);
	expect(matchesRule({ field: 'durationMin', op: 'lte', value: 3 }, t({ durationMs: 170_000 }), NOW)).toBe(true);
});

test('smart: day windows', () => {
	expect(matchesRule({ field: 'addedDays', op: 'within', value: 30 }, t({ createdAt: NOW - 3 * DAY }), NOW)).toBe(true);
	expect(matchesRule({ field: 'lastPlayedDays', op: 'notWithin', value: 30 }, t({ lastPlayedAt: null }), NOW)).toBe(true);
	expect(matchesRule({ field: 'lastPlayedDays', op: 'within', value: 30 }, t({ lastPlayedAt: null }), NOW)).toBe(false);
});

test('smart: all/any, sort and limit', () => {
	const tracks = [
		t({ title: 'B', genre: 'Jazz', year: 1960, plays: 5 }),
		t({ title: 'A', genre: 'Jazz', year: 1990, plays: 9 }),
		t({ title: 'C', genre: 'Rock', year: 1965, plays: 1 })
	];
	const rules = smartSchema.parse({
		match: 'all',
		rules: [{ field: 'genre', op: 'is', value: 'Jazz' }],
		sort: 'plays'
	});
	expect(applySmart(rules, tracks, NOW).map((x) => x.title)).toEqual(['A', 'B']);
	const any = smartSchema.parse({
		match: 'any',
		rules: [
			{ field: 'genre', op: 'is', value: 'Rock' },
			{ field: 'year', op: 'lte', value: 1960 }
		],
		sort: 'title',
		limit: 1
	});
	expect(applySmart(any, tracks, NOW).map((x) => x.title)).toEqual(['B']);
	expect(describeRules(any)).toBe('Genre is Rock or Year at most 1960');
});

test('smart: schema rejects rules that do not fit their field', () => {
	expect(smartSchema.safeParse({ match: 'all', rules: [{ field: 'genre', op: 'gte', value: 3 }] }).success).toBe(false);
	expect(smartSchema.safeParse({ match: 'all', rules: [{ field: 'year', op: 'between', value: 1990 }] }).success).toBe(false);
	expect(smartSchema.safeParse({ match: 'all', rules: [] }).success).toBe(false);
});

test('smart: "recently played" sort puts never-played tracks last', () => {
	const DAY = 86_400_000;
	const tracks = [
		t({ title: 'Never', lastPlayedAt: null }),
		t({ title: 'Old', lastPlayedAt: NOW - 20 * DAY }),
		t({ title: 'New', lastPlayedAt: NOW - DAY })
	];
	const rules = smartSchema.parse({ match: 'any', rules: [{ field: 'plays', op: 'gte', value: 0 }], sort: 'played' });
	expect(applySmart(rules, tracks, NOW).map((x) => x.title)).toEqual(['New', 'Old', 'Never']);
});

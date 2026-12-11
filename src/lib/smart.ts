import { z } from 'zod';

/** What a smart playlist rule can look at. */
export const RULE_FIELDS = {
	genre: { label: 'Genre', type: 'text' },
	artist: { label: 'Artist', type: 'text' },
	album: { label: 'Album', type: 'text' },
	title: { label: 'Title', type: 'text' },
	year: { label: 'Year', type: 'number' },
	bpm: { label: 'BPM', type: 'number' },
	durationMin: { label: 'Length (minutes)', type: 'number' },
	plays: { label: 'Play count', type: 'number' },
	addedDays: { label: 'Added', type: 'days' },
	lastPlayedDays: { label: 'Last played', type: 'days' }
} as const;

export type RuleField = keyof typeof RULE_FIELDS;

export const OPS_BY_TYPE = {
	text: { is: 'is', isNot: 'is not', contains: 'contains' },
	number: { eq: 'is', gte: 'at least', lte: 'at most', between: 'between' },
	days: { within: 'in the last (days)', notWithin: 'not in the last (days)' }
} as const;

const fields = Object.keys(RULE_FIELDS) as [RuleField, ...RuleField[]];
const ops = ['is', 'isNot', 'contains', 'eq', 'gte', 'lte', 'between', 'within', 'notWithin'] as const;
export type RuleOp = (typeof ops)[number];

export const ruleSchema = z
	.object({
		field: z.enum(fields),
		op: z.enum(ops),
		value: z.union([z.string().trim().min(1).max(100), z.number().finite(), z.tuple([z.number().finite(), z.number().finite()])])
	})
	.refine((r) => r.op in OPS_BY_TYPE[RULE_FIELDS[r.field].type], 'Operator does not fit the field')
	.refine((r) => {
		const t = RULE_FIELDS[r.field].type;
		if (t === 'text') return typeof r.value === 'string';
		if (r.op === 'between') return Array.isArray(r.value);
		return typeof r.value === 'number';
	}, 'Value does not fit the operator');

export const SORTS = { added: 'Recently added', title: 'Title', artist: 'Artist', plays: 'Most played', played: 'Recently played', year: 'Year' } as const;

export const smartSchema = z.object({
	match: z.enum(['all', 'any']),
	rules: z.array(ruleSchema).min(1).max(10),
	sort: z.enum(Object.keys(SORTS) as [keyof typeof SORTS, ...(keyof typeof SORTS)[]]).default('added'),
	limit: z.number().int().min(1).max(1000).default(200)
});

export type Rule = z.infer<typeof ruleSchema>;
export type SmartRules = z.infer<typeof smartSchema>;

/** The fields a rule reads from each track. */
export interface RuleTrack {
	title: string;
	artist: string | null;
	album: string | null;
	genre: string | null;
	year: number | null;
	bpm: number | null;
	durationMs: number | null;
	plays: number;
	createdAt: number;
	lastPlayedAt: number | null;
}

const DAY = 86_400_000;
const norm = (s: string | null) => (s ?? '').trim().toLowerCase();

function numberOf(field: RuleField, t: RuleTrack): number | null {
	switch (field) {
		case 'year':
			return t.year;
		case 'bpm':
			return t.bpm;
		case 'durationMin':
			return t.durationMs == null ? null : t.durationMs / 60_000;
		case 'plays':
			return t.plays;
		default:
			return null;
	}
}

export function matchesRule(rule: Rule, t: RuleTrack, now = Date.now()): boolean {
	const { field, op, value } = rule;
	const type = RULE_FIELDS[field].type;

	if (type === 'text') {
		const actual = norm(t[field as 'genre' | 'artist' | 'album' | 'title']);
		const want = norm(String(value));
		if (op === 'is') return actual === want;
		if (op === 'isNot') return actual !== want;
		if (op === 'contains') return actual.includes(want);
		return false;
	}

	if (type === 'days') {
		const at = field === 'addedDays' ? t.createdAt : t.lastPlayedAt;
		const days = Number(value);
		const inWindow = at != null && now - at <= days * DAY;
		return op === 'within' ? inWindow : op === 'notWithin' ? !inWindow : false;
	}

	const n = numberOf(field, t);
	if (n == null) return false;
	if (op === 'eq') return field === 'durationMin' ? Math.round(n) === value : n === value;
	if (op === 'gte') return n >= Number(value);
	if (op === 'lte') return n <= Number(value);
	if (op === 'between' && Array.isArray(value)) {
		const [lo, hi] = value[0] <= value[1] ? value : [value[1], value[0]];
		return n >= lo && n <= hi;
	}
	return false;
}

/** Applies a smart playlist: filter, sort, limit. Pure, so it runs the same anywhere. */
export function applySmart<T extends RuleTrack>(rules: SmartRules, tracks: T[], now = Date.now()): T[] {
	const test = (t: T) =>
		rules.match === 'all'
			? rules.rules.every((r) => matchesRule(r, t, now))
			: rules.rules.some((r) => matchesRule(r, t, now));
	const out = tracks.filter(test);
	const by = (f: (t: T) => string | number | null, desc = false) => (a: T, b: T) => {
		const x = f(a) ?? (desc ? -Infinity : '￿');
		const y = f(b) ?? (desc ? -Infinity : '￿');
		const c = x < y ? -1 : x > y ? 1 : 0;
		return desc ? -c : c;
	};
	const sorts: Record<SmartRules['sort'], (a: T, b: T) => number> = {
		added: by((t) => t.createdAt, true),
		title: by((t) => norm(t.title)),
		artist: (a, b) => by((t) => norm(t.artist))(a, b) || by((t) => norm(t.title))(a, b),
		plays: by((t) => t.plays, true),
		played: by((t) => t.lastPlayedAt, true),
		year: (a, b) => by((t) => t.year)(a, b) || by((t) => norm(t.title))(a, b)
	};
	return out.sort(sorts[rules.sort]).slice(0, rules.limit);
}

/** Human-readable summary of rules, for playlist cards. */
export function describeRules(rules: SmartRules): string {
	const parts = rules.rules.map((r) => {
		const f = RULE_FIELDS[r.field];
		const opLabel = (OPS_BY_TYPE[f.type] as Record<string, string>)[r.op] ?? r.op;
		const v = Array.isArray(r.value) ? `${r.value[0]}–${r.value[1]}` : String(r.value);
		return `${f.label} ${opLabel} ${v}`;
	});
	return parts.join(rules.match === 'all' ? ' and ' : ' or ');
}

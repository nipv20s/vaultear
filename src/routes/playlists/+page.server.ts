import { applySmart, describeRules } from '#lib/smart.ts';
import { countPending, enrichEnabled, enrichServices } from '#lib/server/enrich/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { loadLibrary } from '#lib/server/library.ts';
import { listPlaylists, parseRules, playlistCounts, suggestionsFor, SYSTEM_PLAYLISTS } from '#lib/server/playlists.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const library = await loadLibrary(user.id);
	const [lists, suggestions, pending] = await Promise.all([
		listPlaylists(user.id),
		suggestionsFor(user.id, library),
		enrichEnabled() ? countPending(user.id) : Promise.resolve(0)
	]);
	const counts = await playlistCounts(lists, library);
	const titleOf = new Map(library.map((t) => [t.id, t.title]));

	return {
		system: Object.entries(SYSTEM_PLAYLISTS).map(([id, s]) => ({
			id,
			name: s.name,
			count: applySmart(s.rules, library).length
		})),
		playlists: lists.map((p) => {
			const rules = p.kind === 'smart' ? parseRules(p.rules) : null;
			return {
				id: p.id,
				name: p.name,
				kind: p.kind,
				count: counts[p.id] ?? 0,
				summary: rules ? describeRules(rules) : null
			};
		}),
		suggestions: suggestions.map((s) => ({
			key: s.key,
			name: s.name,
			reason: s.reason,
			count: s.trackIds.length,
			sample: s.trackIds.slice(0, 3).map((id) => titleOf.get(id) ?? '')
		})),
		libraryCount: library.length,
		enrich: { enabled: enrichEnabled(), pending, services: enrichServices().join(' and ') }
	};
};

import { applySmart, describeRules } from '#lib/smart.ts';
import { countPending, enrichEnabled, enrichServices } from '#lib/server/enrich/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { loadLibrary } from '#lib/server/library.ts';
import { listPlaylists, listSharedPlaylists, parseRules, playlistCounts, resolveShared, suggestionsFor, SYSTEM_PLAYLISTS } from '#lib/server/playlists.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const library = await loadLibrary(user.id);
	const [lists, sharedLists, suggestions, pending] = await Promise.all([
		listPlaylists(user.id),
		listSharedPlaylists(user.id),
		suggestionsFor(user.id, library),
		enrichEnabled() ? countPending(user.id) : Promise.resolve(0)
	]);
	const [counts, sharedTracks] = await Promise.all([playlistCounts(lists, library), resolveShared(sharedLists, library)]);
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
				shared: p.shared,
				count: counts[p.id] ?? 0,
				summary: rules ? describeRules(rules) : null
			};
		}),
		sharedWithMe: sharedLists.map((p) => ({
			id: p.id,
			name: p.name,
			kind: p.kind,
			ownerName: p.ownerName,
			count: sharedTracks.get(p.id)?.length ?? 0
		})),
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

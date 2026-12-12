import { error } from '@sveltejs/kit';
import { applySmart, describeRules } from '#lib/smart.ts';
import { UUID_RE } from '#lib/server/crypto.ts';
import { requireUser } from '#lib/server/guards.ts';
import { loadLibrary, viewOf } from '#lib/server/library.ts';
import { findPlaylist, findSharedPlaylist, parseRules, resolveShared, resolveTracks, SYSTEM_PLAYLISTS } from '#lib/server/playlists.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const { id } = event.params;

	const system = Object.hasOwn(SYSTEM_PLAYLISTS, id) ? SYSTEM_PLAYLISTS[id] : null;
	if (system) {
		const library = await loadLibrary(user.id);
		return {
			playlist: {
				id,
				name: system.name,
				kind: 'smart' as const,
				system: true,
				shared: false,
				sharedBy: null,
				rules: system.rules,
				summary: describeRules(system.rules)
			},
			tracks: applySmart(system.rules, library).map(viewOf)
		};
	}

	if (!UUID_RE.test(id)) error(404, 'Not found');
	const p = await findPlaylist(id, user.id);
	if (!p) {
		const theirs = await findSharedPlaylist(id, user.id);
		if (!theirs) error(404, 'Not found');
		const tracks = (await resolveShared([theirs], await loadLibrary(user.id))).get(theirs.id) ?? [];
		return {
			playlist: {
				id: theirs.id,
				name: theirs.name,
				kind: theirs.kind,
				system: false,
				shared: true,
				sharedBy: theirs.ownerName,
				rules: null,
				summary: null
			},
			tracks: tracks.map(viewOf)
		};
	}
	const library = await loadLibrary(user.id);
	const rules = p.kind === 'smart' ? parseRules(p.rules) : null;
	return {
		playlist: {
			id: p.id,
			name: p.name,
			kind: p.kind,
			system: false,
			shared: p.shared,
			/** Who shares it, when it's someone else's. Null means it's the viewer's own. */
			sharedBy: null,
			rules,
			summary: rules ? describeRules(rules) : null
		},
		tracks: (await resolveTracks(p, library)).map(viewOf)
	};
};

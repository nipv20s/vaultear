import { requireUser } from '#lib/server/guards.ts';
import { listLibrary } from '#lib/server/tracks.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const scope = event.url.searchParams.get('view') === 'group' ? 'group' : 'mine';
	return { scope, tracks: await listLibrary(user, scope) } as const;
};

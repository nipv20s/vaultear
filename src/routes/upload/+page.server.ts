import { MAX_UPLOAD_MB } from '$app/env/private';
import { requireUser } from '#lib/server/guards.ts';
import { enabledPlugins } from '#lib/server/settings.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	return {
		// Imports are the owner's; the link only shows once a plugin is on.
		canImport: user.role === 'owner' && (await enabledPlugins()).length > 0,
		maxUploadMb: MAX_UPLOAD_MB,
		quotaBytes: user.storageQuotaBytes,
		usedBytes: user.storageUsedBytes
	};
};

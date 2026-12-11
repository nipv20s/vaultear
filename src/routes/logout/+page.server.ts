import { redirect } from '@sveltejs/kit';
import { audit } from '#lib/server/audit.ts';
import { clearSessionCookie, invalidateSession } from '#lib/server/auth/session.ts';
import type { Actions, PageServerLoad } from './$types';

// Logging out is a POST (form action), so a link or image on another site cannot sign users out.
export const load: PageServerLoad = () => redirect(303, '/');

export const actions: Actions = {
	default: async (event) => {
		if (event.locals.sessionId) {
			await invalidateSession(event.locals.sessionId);
			await audit(event, event.locals.user?.id ?? null, 'auth.logout');
		}
		clearSessionCookie(event.cookies);
		// Backup for the client-side wipe (and for the plain form on the locked page):
		// drops cached pages, downloads and offline queues on this device.
		event.setHeaders({ 'Clear-Site-Data': '"cache", "storage"' });
		redirect(303, '/login');
	}
};

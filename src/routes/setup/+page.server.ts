import { error, fail, redirect } from '@sveltejs/kit';
import { SETUP_TOKEN } from '$app/env/private';
import { audit, ipHash } from '#lib/server/audit.ts';
import { accountSchema, fieldErrors } from '#lib/server/auth/forms.ts';
import { hashPassword } from '#lib/server/auth/password.ts';
import { createSession, setSessionCookie } from '#lib/server/auth/session.ts';
import { uuidv7, safeEqual } from '#lib/server/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { hit, MINUTE } from '#lib/server/ratelimit.ts';
import type { Actions, PageServerLoad } from './$types';

async function ownerExists() {
	return !!(await db.select({ id: users.id }).from(users).limit(1).get());
}

export const load: PageServerLoad = async () => {
	// Setup disables itself for good once any account exists.
	if (await ownerExists()) error(404, 'Not found');
	return { configured: !!SETUP_TOKEN };
};

export const actions: Actions = {
	default: async (event) => {
		if (await ownerExists()) error(404, 'Not found');
		if (!SETUP_TOKEN) return fail(400, { message: 'Set SETUP_TOKEN in the environment first.' });
		if (!(await hit(`setup:${ipHash(event) ?? 'unknown'}`, 10, 15 * MINUTE))) {
			return fail(429, { message: 'Too many attempts. Wait 15 minutes.' });
		}

		const form = Object.fromEntries(await event.request.formData());
		const values = { email: String(form.email ?? ''), displayName: String(form.displayName ?? '') };
		if (!safeEqual(String(form.setupToken ?? ''), SETUP_TOKEN)) {
			return fail(403, { ...values, errors: { setupToken: 'Setup token is incorrect' } });
		}
		const parsed = accountSchema.safeParse(form);
		if (!parsed.success) return fail(400, { ...values, errors: fieldErrors(parsed.error) });

		const id = uuidv7();
		try {
			await db.insert(users).values({
				id,
				email: parsed.data.email,
				displayName: parsed.data.displayName,
				passwordHash: await hashPassword(parsed.data.password),
				role: 'owner',
				storageQuotaBytes: null
			});
		} catch {
			// Lost a race with another setup request.
			error(409, 'An owner already exists');
		}
		await audit(event, id, 'auth.setup');
		const { token, expiresAt } = await createSession(id, {
			userAgent: event.request.headers.get('user-agent'),
			ipHash: ipHash(event)
		});
		setSessionCookie(event.cookies, token, expiresAt);
		redirect(303, '/');
	}
};

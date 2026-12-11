import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { audit, ipHash } from '#lib/server/audit.ts';
import { emailField } from '#lib/server/auth/forms.ts';
import { burnPasswordCheck, verifyPassword } from '#lib/server/auth/password.ts';
import { createSession, setSessionCookie } from '#lib/server/auth/session.ts';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { hit, MINUTE, reset } from '#lib/server/ratelimit.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only same-site relative paths; blocks open redirects like //evil.example or /\evil. */
function safeNext(next: string | null): string {
	return next && /^\/(?![/\\])/.test(next) ? next : '/';
}

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user) redirect(303, safeNext(url.searchParams.get('next')));
	const anyUser = await db.select({ id: users.id }).from(users).limit(1).get();
	return { needsSetup: !anyUser };
};

const schema = z.object({ email: emailField, password: z.string().min(1).max(256) });
const GENERIC = 'Email or password is incorrect.';

export const actions: Actions = {
	default: async (event) => {
		const form = Object.fromEntries(await event.request.formData());
		const parsed = schema.safeParse(form);
		const email = typeof form.email === 'string' ? form.email.slice(0, 254) : '';
		if (!parsed.success) return fail(400, { email, message: GENERIC });

		const ip = ipHash(event) ?? 'unknown';
		const emailKey = `login:email:${parsed.data.email}`;
		const allowed =
			(await hit(`login:ip:${ip}`, 30, 15 * MINUTE)) && (await hit(emailKey, 5, 15 * MINUTE));
		if (!allowed) {
			return fail(429, { email, message: 'Too many attempts. Wait 15 minutes and try again.' });
		}

		const user = await db.select().from(users).where(eq(users.email, parsed.data.email)).get();
		if (!user) {
			await burnPasswordCheck(parsed.data.password);
			await audit(event, null, 'auth.login_failed', 'unknown email');
			return fail(400, { email, message: GENERIC });
		}
		const ok = await verifyPassword(user.passwordHash, parsed.data.password);
		if (!ok || user.status !== 'active') {
			await audit(event, user.id, 'auth.login_failed', ok ? 'suspended' : 'bad password');
			return fail(400, { email, message: ok ? 'This account is suspended.' : GENERIC });
		}

		await reset(emailKey);
		const { token, expiresAt } = await createSession(user.id, {
			userAgent: event.request.headers.get('user-agent'),
			ipHash: ipHash(event)
		});
		setSessionCookie(event.cookies, token, expiresAt);
		await audit(event, user.id, 'auth.login');
		redirect(303, safeNext(event.url.searchParams.get('next')));
	}
};

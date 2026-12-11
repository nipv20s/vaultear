import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { DEFAULT_QUOTA_MB } from '$app/env/private';
import { audit, ipHash } from '#lib/server/audit.ts';
import { accountSchema, fieldErrors } from '#lib/server/auth/forms.ts';
import { hashPassword } from '#lib/server/auth/password.ts';
import { createSession, setSessionCookie } from '#lib/server/auth/session.ts';
import { uuidv7 } from '#lib/server/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import { invites, users } from '#lib/server/db/schema.ts';
import { findOpenInvite, seatsLeft } from '#lib/server/invites.ts';
import { hit, MINUTE } from '#lib/server/ratelimit.ts';
import type { Actions, PageServerLoad } from './$types';

const INVALID = 'This invite link is invalid, expired or already used.';

export const load: PageServerLoad = async ({ params, locals, getClientAddress }) => {
	if (!(await hit(`invite:view:${ipHash({ getClientAddress }) ?? 'unknown'}`, 30, 15 * MINUTE))) {
		error(429, 'Too many requests');
	}
	if (locals.user) redirect(303, '/');
	const invite = await findOpenInvite(params.token);
	if (!invite) error(404, INVALID);
	if ((await seatsLeft()) === 0) error(409, 'This VaultEar is full. Ask the owner to free a seat.');
	return { role: invite.role, expiresAt: invite.expiresAt.getTime() };
};

export const actions: Actions = {
	default: async (event) => {
		const invite = await findOpenInvite(event.params.token);
		if (!invite) error(404, INVALID);
		if ((await seatsLeft()) === 0) return fail(409, { message: 'This VaultEar is full.' });

		const form = Object.fromEntries(await event.request.formData());
		const values = { email: String(form.email ?? ''), displayName: String(form.displayName ?? '') };
		const parsed = accountSchema.safeParse(form);
		if (!parsed.success) return fail(400, { ...values, errors: fieldErrors(parsed.error) });

		const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, parsed.data.email)).get();
		if (existing) return fail(400, { ...values, errors: { email: 'That email already has an account' } });

		const id = uuidv7();
		const passwordHash = await hashPassword(parsed.data.password);

		// Claim the invite first, conditionally, so two people racing on one link cannot both get in.
		const claimed = await db
			.update(invites)
			.set({ usedAt: new Date() })
			.where(and(eq(invites.id, invite.id), isNull(invites.usedAt), isNull(invites.revokedAt)))
			.returning({ id: invites.id });
		if (claimed.length === 0) error(404, INVALID);

		await db.insert(users).values({
			id,
			email: parsed.data.email,
			displayName: parsed.data.displayName,
			passwordHash,
			role: invite.role,
			storageQuotaBytes: DEFAULT_QUOTA_MB * 1024 * 1024
		});
		await db.update(invites).set({ usedBy: id }).where(eq(invites.id, invite.id));
		await audit(event, id, 'invite.accept', invite.id);

		const { token, expiresAt } = await createSession(id, {
			userAgent: event.request.headers.get('user-agent'),
			ipHash: ipHash(event)
		});
		setSessionCookie(event.cookies, token, expiresAt);
		redirect(303, '/');
	}
};

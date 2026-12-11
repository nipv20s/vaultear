import { and, count, eq, gt, isNull, ne } from 'drizzle-orm';
import { MAX_MEMBERS } from '$app/env/private';
import { db } from './db';
import { invites, users } from './db/schema';
import { randomToken, sha256Hex, uuidv7 } from './crypto';

export const INVITE_TTL_MS = 48 * 60 * 60 * 1000;

/** Members are every account except the owner. */
export async function memberCount(): Promise<number> {
	const row = await db.select({ n: count() }).from(users).where(ne(users.role, 'owner')).get();
	return row?.n ?? 0;
}

export async function seatsLeft(): Promise<number> {
	return Math.max(0, MAX_MEMBERS - (await memberCount()));
}

/** Returns the raw token once; only its hash is stored. */
export async function createInvite(createdBy: string, role: 'admin' | 'member') {
	const token = randomToken();
	const id = uuidv7();
	const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
	await db.insert(invites).values({ id, tokenHash: sha256Hex(token), createdBy, role, expiresAt });
	return { id, token, expiresAt };
}

/** A usable invite: not used, not revoked, not expired. */
export async function findOpenInvite(token: string) {
	if (!token || token.length > 64) return null;
	return (
		(await db
			.select()
			.from(invites)
			.where(
				and(
					eq(invites.tokenHash, sha256Hex(token)),
					isNull(invites.usedAt),
					isNull(invites.revokedAt),
					gt(invites.expiresAt, new Date())
				)
			)
			.get()) ?? null
	);
}

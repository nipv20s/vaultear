import type { Cookies } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { dev } from '$app/env';
import { db } from '../db';
import { sessions, users } from '../db/schema';
import { randomToken, sha256Hex } from '../crypto';

export const SESSION_COOKIE = 've_session';
const DAY = 24 * 60 * 60 * 1000;
const SESSION_TTL = 30 * DAY;
const RENEW_WHEN_LEFT = 15 * DAY;

export type SessionUser = Pick<
	typeof users.$inferSelect,
	'id' | 'email' | 'displayName' | 'role' | 'status' | 'storageQuotaBytes' | 'storageUsedBytes'
>;

export async function createSession(
	userId: string,
	meta: { userAgent: string | null; ipHash: string | null }
): Promise<{ token: string; expiresAt: Date }> {
	const token = randomToken();
	const expiresAt = new Date(Date.now() + SESSION_TTL);
	await db.insert(sessions).values({
		id: sha256Hex(token),
		userId,
		expiresAt,
		userAgent: meta.userAgent?.slice(0, 255) ?? null,
		ipHash: meta.ipHash
	});
	return { token, expiresAt };
}

/** Resolves a cookie token to its user. Expired sessions and suspended users resolve to null. */
export async function validateSession(
	token: string
): Promise<{ user: SessionUser; sessionId: string; expiresAt: Date } | null> {
	const id = sha256Hex(token);
	const row = await db
		.select({
			sessionId: sessions.id,
			expiresAt: sessions.expiresAt,
			user: {
				id: users.id,
				email: users.email,
				displayName: users.displayName,
				role: users.role,
				status: users.status,
				storageQuotaBytes: users.storageQuotaBytes,
				storageUsedBytes: users.storageUsedBytes
			}
		})
		.from(sessions)
		.innerJoin(users, eq(sessions.userId, users.id))
		.where(eq(sessions.id, id))
		.get();

	if (!row) return null;
	if (row.expiresAt.getTime() <= Date.now() || row.user.status !== 'active') {
		await db.delete(sessions).where(eq(sessions.id, id));
		return null;
	}

	// Sliding expiry: active users stay signed in without long-lived tokens.
	let expiresAt = row.expiresAt;
	if (expiresAt.getTime() - Date.now() < RENEW_WHEN_LEFT) {
		expiresAt = new Date(Date.now() + SESSION_TTL);
		await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, id));
	}
	return { user: row.user, sessionId: row.sessionId, expiresAt };
}

export function invalidateSession(sessionId: string) {
	return db.delete(sessions).where(eq(sessions.id, sessionId));
}

export function invalidateUserSessions(userId: string) {
	return db.delete(sessions).where(eq(sessions.userId, userId));
}

export function setSessionCookie(cookies: Cookies, token: string, expiresAt: Date) {
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		secure: !dev,
		sameSite: 'lax',
		expires: expiresAt
	});
}

export function clearSessionCookie(cookies: Cookies) {
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

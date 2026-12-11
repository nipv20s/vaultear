import { error, type RequestEvent } from '@sveltejs/kit';
import type { SessionUser } from './auth/session';

/** The hook already blocks anonymous requests; this narrows the type and double-checks. */
export function requireUser(event: Pick<RequestEvent, 'locals'>): SessionUser {
	const user = event.locals.user;
	if (!user) error(401, 'Sign in required');
	return user;
}

export function requireAdmin(event: Pick<RequestEvent, 'locals'>): SessionUser {
	const user = requireUser(event);
	if (user.role !== 'owner' && user.role !== 'admin') error(403, 'Admins only');
	return user;
}

export function requireOwner(event: Pick<RequestEvent, 'locals'>): SessionUser {
	const user = requireUser(event);
	if (user.role !== 'owner') error(403, 'Owner only');
	return user;
}

/** Parses a JSON body against a Zod schema; malformed input is a 400, never a 500. */
export async function readJson<T>(
	request: Request,
	schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
	maxBytes = 16 * 1024
): Promise<T> {
	const text = await request.text();
	if (text.length > maxBytes) error(413, 'Request body too large');
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		error(400, 'Invalid JSON');
	}
	const parsed = schema.safeParse(raw);
	if (!parsed.success) error(400, 'Invalid request');
	return parsed.data;
}

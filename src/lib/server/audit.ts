import type { RequestEvent } from '@sveltejs/kit';
import { AUTH_SECRET } from '$app/env/private';
import { db } from './db';
import { auditLog } from './db/schema';
import { hmacHex, uuidv7 } from './crypto';

export type AuditAction =
	| 'auth.login'
	| 'auth.login_failed'
	| 'auth.logout'
	| 'auth.setup'
	| 'invite.create'
	| 'invite.revoke'
	| 'invite.accept'
	| 'user.suspend'
	| 'user.reactivate'
	| 'user.remove'
	| 'user.sessions_revoked'
	| 'instance.lock'
	| 'instance.unlock'
	| 'track.delete'
	| 'plugin.enable'
	| 'plugin.disable'
	| 'worker.create'
	| 'worker.revoke'
	| 'import.create';

/** IPs are stored as keyed hashes: enough to spot repeats, useless if the database leaks. */
export function ipHash(event: Pick<RequestEvent, 'getClientAddress'>): string | null {
	try {
		return hmacHex(AUTH_SECRET, `ip:${event.getClientAddress()}`).slice(0, 32);
	} catch {
		return null;
	}
}

/** Never pass secrets, tokens or passwords as `target`. */
export async function audit(
	event: Pick<RequestEvent, 'getClientAddress'>,
	actorId: string | null,
	action: AuditAction,
	target?: string
) {
	await db.insert(auditLog).values({
		id: uuidv7(),
		actorId,
		action,
		target: target?.slice(0, 200) ?? null,
		ipHash: ipHash(event)
	});
}

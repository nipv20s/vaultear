import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** UUIDv7: time-ordered (good for indexes) with 74 random bits (unguessable). */
export function uuidv7(): string {
	const bytes = randomBytes(16);
	const ts = BigInt(Date.now());
	for (let i = 0; i < 6; i++) bytes[i] = Number((ts >> BigInt(8 * (5 - i))) & 0xffn);
	bytes[6] = (bytes[6] & 0x0f) | 0x70;
	bytes[8] = (bytes[8] & 0x3f) | 0x80;
	const hex = bytes.toString('hex');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** 256-bit random token, URL-safe. Used for sessions and invites. */
export function randomToken(): string {
	return randomBytes(32).toString('base64url');
}

export function sha256Hex(value: string | Buffer): string {
	return createHash('sha256').update(value).digest('hex');
}

export function hmacHex(secret: string, value: string): string {
	return createHmac('sha256', secret).update(value).digest('hex');
}

/** Constant-time string comparison. Unequal lengths return false without leaking position. */
export function safeEqual(a: string, b: string): boolean {
	const ab = Buffer.from(a);
	const bb = Buffer.from(b);
	if (ab.length !== bb.length) {
		timingSafeEqual(ab, ab);
		return false;
	}
	return timingSafeEqual(ab, bb);
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

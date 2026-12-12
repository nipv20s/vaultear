import { error, json, redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { dev } from '$app/env';
import {
	clearSessionCookie,
	SESSION_COOKIE,
	setSessionCookie,
	validateSession
} from '#lib/server/auth/session.ts';
import { bodyTooLarge } from '#lib/server/body-limit.ts';
import { dbReady } from '#lib/server/db/index.ts';
import { isLocked } from '#lib/server/settings.ts';

/** Routes reachable without a session. Everything else requires one. */
// /api/worker authenticates by bearer token in its own guard (requireWorker), never by cookie.
const PUBLIC_PREFIXES = ['/login', '/setup', '/invite/', '/api/blob/', '/api/worker/', '/locked'];
const PUBLIC_EXACT = new Set(['/manifest.webmanifest', '/favicon.svg', '/robots.txt']);

const isPublic = (path: string) =>
	PUBLIC_EXACT.has(path) || PUBLIC_PREFIXES.some((p) => path === p.replace(/\/$/, '') || path.startsWith(p));

const SECURITY_HEADERS: Record<string, string> = {
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
	'X-Frame-Options': 'DENY',
	'Cross-Origin-Opener-Policy': 'same-origin'
};

export const handle: Handle = async ({ event, resolve }) => {
	const { url, request, cookies } = event;
	const path = url.pathname;
	const isApi = path.startsWith('/api/');
	// /api/blob counts the bytes it streams and stops at the size approved for that upload.
	const isBlobUpload = request.method === 'PUT' && path.startsWith('/api/blob/');
	if (!isBlobUpload && (await bodyTooLarge(request))) {
		return new Response('Request body too large', { status: 413 });
	}
	await dbReady();

	// CSRF for JSON APIs. SvelteKit already checks form posts; fetch() calls with
	// JSON bodies are checked here. Browsers always send Origin on these requests.
	// /api/blob is exempt: it is authorised by a signed URL, never by cookies, so CSRF
	// does not apply, and non-browser uploaders (the companion worker) send no Origin.
	// /api/worker is exempt for the same reason: bearer tokens, no cookies.
	const noCookieAuth = path.startsWith('/api/blob/') || path.startsWith('/api/worker/');
	if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && isApi && !noCookieAuth) {
		const origin = request.headers.get('origin');
		if (origin !== url.origin) {
			return json({ message: 'Cross-origin request blocked' }, { status: 403 });
		}
	}

	event.locals.user = null;
	event.locals.sessionId = null;
	const token = cookies.get(SESSION_COOKIE);
	if (token) {
		const session = token.length <= 64 ? await validateSession(token) : null;
		if (session) {
			event.locals.user = session.user;
			event.locals.sessionId = session.sessionId;
			setSessionCookie(cookies, token, session.expiresAt);
		} else {
			clearSessionCookie(cookies);
		}
	}

	const user = event.locals.user;

	if (!isPublic(path)) {
		if (!user) {
			if (isApi) return json({ message: 'Sign in required' }, { status: 401 });
			redirect(303, `/login?next=${encodeURIComponent(path + url.search)}`);
		}
		// Lock mode: the instance stays up, but only the owner can use it.
		if (user.role !== 'owner' && path !== '/logout' && (await isLocked())) {
			if (isApi) return json({ message: 'This VaultEar is locked by its owner' }, { status: 503 });
			redirect(303, '/locked');
		}
		if (path.startsWith('/admin') && user.role === 'member') {
			error(403, 'Admins only');
		}
	}

	const response = await resolve(event);

	for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v);
	if (!dev) response.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
	// Personal libraries must never land in a shared cache.
	if (user && !response.headers.has('Cache-Control')) {
		response.headers.set('Cache-Control', 'private, no-store');
	}
	return response;
};

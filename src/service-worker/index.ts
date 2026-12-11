import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';
import { AUDIO_CACHE, PAGES_CACHE, SHELL_PREFIX, WARM_PAGES, type SwMessage } from '#lib/offline-keys.ts';

const SHELL_CACHE = `${SHELL_PREFIX}${version}`;
const origin = self.location.origin;
const abs = (p: string) => new URL(p.replace(/^\/?/, '/'), origin).href;

// Built JS/CSS (content-hashed) and static files. Everything the UI needs to start offline.
const SHELL = [...immutable, ...assets].map((a) => abs(a.path));
const SHELL_SET = new Set(SHELL);

self.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(SHELL_CACHE);
			await cache.addAll(SHELL);
			await self.skipWaiting();
		})()
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const key of await caches.keys()) {
				if (key.startsWith(SHELL_PREFIX) && key !== SHELL_CACHE) await caches.delete(key);
			}
			await self.clients.claim();
		})()
	);
});

/** SvelteKit adds cache-busting params to data requests; ignore them for the cache key. */
function pageKey(url: URL): string {
	const clean = new URL(url.pathname, origin);
	for (const [k, v] of url.searchParams) if (!k.startsWith('x-sveltekit')) clean.searchParams.append(k, v);
	return clean.href;
}

const isDataRequest = (url: URL) => url.pathname.endsWith('/__data.json');

/** Network first, so data is fresh online; the last good copy is used offline. */
async function networkFirst(request: Request, url: URL): Promise<Response> {
	const cache = await caches.open(PAGES_CACHE);
	const key = pageKey(url);
	try {
		const res = await fetch(request);
		// Only cache real pages: not redirects to /login, not errors.
		if (res.ok && !res.redirected && res.type === 'basic') await cache.put(key, res.clone());
		return res;
	} catch {
		const hit = await cache.match(key);
		if (hit) return hit;
		if (request.mode === 'navigate') {
			const home = (await cache.match(abs('/'))) ?? (await cache.match(abs('/downloads')));
			if (home) return home;
			return offlinePage();
		}
		return new Response(JSON.stringify({ type: 'error', error: { message: 'Offline' } }), {
			status: 503,
			headers: { 'Content-Type': 'application/json' }
		});
	}
}

function offlinePage(): Response {
	const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline · VaultEar</title><body style="font-family:system-ui;background:#0d0f12;color:#eef1f5;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center">
<div><h1>You're offline</h1><p style="color:#9aa3af">Open VaultEar once while online to make it available offline.</p></div>`;
	return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

/**
 * Serves a downloaded track from Cache Storage, honouring Range requests.
 * Seeking needs ranges, and Safari will not play audio without 206 responses.
 */
async function serveAudio(request: Request, url: URL): Promise<Response> {
	const cache = await caches.open(AUDIO_CACHE);
	const hit = await cache.match(url.pathname);
	if (!hit) return new Response('Not downloaded', { status: 404 });

	const type = hit.headers.get('Content-Type') ?? 'audio/mpeg';
	const range = request.headers.get('range');
	const m = range?.match(/^bytes=(\d*)-(\d*)$/);
	if (!m || (!m[1] && !m[2])) {
		const blob = await hit.blob();
		return new Response(blob, {
			status: 200,
			headers: { 'Content-Type': type, 'Content-Length': String(blob.size), 'Accept-Ranges': 'bytes' }
		});
	}

	const blob = await hit.blob();
	const size = blob.size;
	const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
	const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
	if (start >= size || start > end) {
		return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
	}
	return new Response(blob.slice(start, end + 1, type), {
		status: 206,
		headers: {
			'Content-Type': type,
			'Content-Length': String(end - start + 1),
			'Content-Range': `bytes ${start}-${end}/${size}`,
			'Accept-Ranges': 'bytes'
		}
	});
}

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	// Cross-origin requests (signed storage URLs) go straight to the network.
	if (url.origin !== origin) return;

	if (url.pathname.startsWith('/offline-audio/')) {
		event.respondWith(serveAudio(request, url));
		return;
	}
	// APIs and signed local blobs are never cached here.
	if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/offline-meta/')) return;

	if (SHELL_SET.has(url.href)) {
		event.respondWith(caches.match(url.href).then((hit) => hit ?? fetch(request)));
		return;
	}
	if (request.mode === 'navigate' || isDataRequest(url)) {
		event.respondWith(networkFirst(request, url));
	}
});

self.addEventListener('message', (event) => {
	const msg = event.data as SwMessage;
	if (msg?.type === 'warm') {
		// Fetch the main pages (and their data) with the user's cookie, for offline start-up.
		event.waitUntil(
			(async () => {
				const cache = await caches.open(PAGES_CACHE);
				for (const path of WARM_PAGES) {
					for (const target of [path, `${path === '/' ? '' : path}/__data.json`]) {
						try {
							const res = await fetch(target, { credentials: 'same-origin' });
							if (res.ok && !res.redirected) await cache.put(pageKey(new URL(target, origin)), res);
						} catch {
							/* offline: keep what we have */
						}
					}
				}
			})()
		);
	}
	if (msg?.type === 'clear') {
		event.waitUntil(Promise.all([caches.delete(PAGES_CACHE), caches.delete(AUDIO_CACHE)]));
	}
});

import { AUDIO_CACHE, audioKey, metaKey, type SwMessage } from './offline-keys.ts';
import type { TrackView } from './types.ts';

/**
 * Downloaded tracks, kept in Cache Storage. The browser reads the cache directly to
 * list downloads; the service worker serves the audio itself (with Range support).
 */
class Downloads {
	tracks = $state<Record<string, TrackView>>({});
	/** Download progress 0..1 by track id, while a download runs. */
	progress = $state<Record<string, number>>({});
	errors = $state<Record<string, string>>({});
	usage = $state<{ used: number; quota: number } | null>(null);
	supported = $state(false);
	ready = $state(false);

	list = $derived(Object.values(this.tracks).sort((a, b) => a.title.localeCompare(b.title)));

	async init() {
		this.supported = typeof caches !== 'undefined' && 'serviceWorker' in navigator;
		if (!this.supported) return void (this.ready = true);
		const cache = await caches.open(AUDIO_CACHE);
		const found: Record<string, TrackView> = {};
		for (const req of await cache.keys()) {
			const path = new URL(req.url).pathname;
			if (!path.startsWith('/offline-meta/')) continue;
			const res = await cache.match(req);
			const t = (await res?.json().catch(() => null)) as TrackView | null;
			// Only list a track if its audio is really there.
			if (t && (await cache.match(audioKey(t.id)))) found[t.id] = t;
		}
		this.tracks = found;
		this.ready = true;
		await this.refreshUsage();
	}

	has(id: string) {
		return id in this.tracks;
	}

	/** Where the player should load a track from. */
	src(id: string) {
		return this.has(id) ? audioKey(id) : `/api/tracks/${id}/stream`;
	}

	async download(track: TrackView) {
		if (!this.supported || this.has(track.id) || track.id in this.progress) return;
		this.progress[track.id] = 0;
		delete this.errors[track.id];
		try {
			// Ask for the signed URL instead of following a redirect: a same-origin request
			// redirected to storage would carry `Origin: null` and fail the bucket's CORS check.
			const meta = await fetch(`/api/tracks/${track.id}/stream?mode=url`);
			if (!meta.ok) throw new Error('Could not start download');
			const { url } = (await meta.json()) as { url: string };

			const res = await fetch(url);
			if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
			const total = Number(res.headers.get('content-length')) || 0;
			const reader = res.body.getReader();
			const chunks: Uint8Array<ArrayBuffer>[] = [];
			let received = 0;
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				chunks.push(value);
				received += value.length;
				if (total) this.progress[track.id] = received / total;
			}
			const type = res.headers.get('content-type') ?? 'audio/mpeg';
			const blob = new Blob(chunks, { type });

			const cache = await caches.open(AUDIO_CACHE);
			await cache.put(
				audioKey(track.id),
				new Response(blob, { headers: { 'Content-Type': type, 'Content-Length': String(blob.size) } })
			);
			await cache.put(metaKey(track.id), Response.json(track));
			this.tracks[track.id] = track;
			// Ask the browser not to evict downloads under storage pressure.
			await navigator.storage?.persist?.().catch(() => false);
		} catch (err) {
			this.errors[track.id] = err instanceof Error ? err.message : 'Download failed';
		} finally {
			delete this.progress[track.id];
			await this.refreshUsage();
		}
	}

	async downloadAll(tracks: TrackView[]) {
		for (const t of tracks) await this.download(t);
	}

	async remove(id: string) {
		const cache = await caches.open(AUDIO_CACHE);
		await cache.delete(audioKey(id));
		await cache.delete(metaKey(id));
		delete this.tracks[id];
		await this.refreshUsage();
	}

	/** On sign-out: remove every download and cached page from this device. */
	async clearAll() {
		if (!this.supported) return;
		const msg: SwMessage = { type: 'clear' };
		navigator.serviceWorker.controller?.postMessage(msg);
		await caches.delete(AUDIO_CACHE);
		this.tracks = {};
	}

	async refreshUsage() {
		const est = await navigator.storage?.estimate?.().catch(() => null);
		this.usage = est ? { used: est.usage ?? 0, quota: est.quota ?? 0 } : null;
	}
}

export const downloads = new Downloads();

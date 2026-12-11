/**
 * Play reports. When offline (or the request fails), reports wait in localStorage and
 * are sent once the connection returns. The server upserts by play id, so a report
 * sent twice is harmless.
 */
export interface PlayReport {
	id: string;
	trackId: string;
	listenedMs: number;
	startedAt: number;
}

const KEY = 've_pending_plays';
const MAX_QUEUED = 500;

function load(): PlayReport[] {
	try {
		const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
		return Array.isArray(v) ? v : [];
	} catch {
		return [];
	}
}

function save(list: PlayReport[]) {
	try {
		localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX_QUEUED)));
	} catch {
		/* storage full or blocked: drop silently, counts are best-effort */
	}
}

function enqueue(r: PlayReport) {
	// Keep only the longest report per play.
	const list = load().filter((p) => p.id !== r.id || p.listenedMs > r.listenedMs);
	if (!list.some((p) => p.id === r.id)) list.push(r);
	save(list);
}

async function send(r: PlayReport): Promise<'ok' | 'retry' | 'drop'> {
	try {
		const res = await fetch('/api/plays', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(r),
			keepalive: true
		});
		if (res.ok) return 'ok';
		// 4xx (deleted track, bad data) will never succeed; 401/429/5xx may later.
		return res.status === 401 || res.status === 429 || res.status >= 500 ? 'retry' : 'drop';
	} catch {
		return 'retry';
	}
}

export async function reportPlay(r: PlayReport) {
	if (!navigator.onLine || (await send(r)) === 'retry') enqueue(r);
}

let flushing = false;
export async function flushPlays() {
	if (flushing || !navigator.onLine) return;
	flushing = true;
	try {
		const batch = load();
		const remaining: PlayReport[] = [];
		for (const r of batch) {
			if ((await send(r)) === 'retry') remaining.push(r);
		}
		// Keep anything queued while this flush was running.
		const sent = new Set(batch.map((r) => r.id));
		save([...remaining, ...load().filter((r) => !sent.has(r.id))]);
	} finally {
		flushing = false;
	}
}

export function clearQueuedPlays() {
	try {
		localStorage.removeItem(KEY);
	} catch {
		/* ignore */
	}
}

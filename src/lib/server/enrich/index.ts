import { and, eq, isNull, ne } from 'drizzle-orm';
import { version } from '$app/env';
import { LASTFM_API_KEY, MUSICBRAINZ_CONTACT } from '$app/env/private';
import { db } from '../db';
import { trackMeta, tracks } from '../db/schema';
import { hit } from '../ratelimit';
import { mbQuery, parseLastFmTopTags, parseMusicBrainz, type Found } from './parse';

/** Tracks per request: keeps each call well inside serverless time limits. */
export const BATCH = 4;
const TIMEOUT_MS = 8000;

export const enrichEnabled = () => Boolean(MUSICBRAINZ_CONTACT || LASTFM_API_KEY);

/** Names of the services lookups will contact, shown to users before they start one. */
export const enrichServices = () => [MUSICBRAINZ_CONTACT && 'MusicBrainz', LASTFM_API_KEY && 'Last.fm'].filter(Boolean) as string[];

const userAgent = () => `VaultEar/${version} ( ${MUSICBRAINZ_CONTACT} )`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** MusicBrainz allows one request per second per application. The limit is shared by every instance. */
async function mbSlot() {
	for (let i = 0; i < 4; i++) {
		if (await hit('ext:musicbrainz', 1, 1000)) return true;
		await sleep(1050 - (Date.now() % 1000));
	}
	return false;
}

async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown | null> {
	try {
		const res = await fetch(url, {
			headers: { Accept: 'application/json', ...headers },
			signal: AbortSignal.timeout(TIMEOUT_MS),
			redirect: 'error'
		});
		if (!res.ok) return null;
		return await res.json();
	} catch {
		return null;
	}
}

async function lookupMusicBrainz(artist: string, title: string): Promise<Found | null> {
	if (!MUSICBRAINZ_CONTACT || !(await mbSlot())) return null;
	const url = new URL('https://musicbrainz.org/ws/2/recording');
	url.searchParams.set('query', mbQuery(artist, title));
	url.searchParams.set('fmt', 'json');
	url.searchParams.set('limit', '5');
	const json = await getJson(url.href, { 'User-Agent': userAgent() });
	return json ? parseMusicBrainz(json, artist, title) : null;
}

async function lookupLastFmGenre(artist: string): Promise<string | null> {
	if (!LASTFM_API_KEY) return null;
	const url = new URL('https://ws.audioscrobbler.com/2.0/');
	url.searchParams.set('method', 'artist.gettoptags');
	url.searchParams.set('artist', artist);
	url.searchParams.set('api_key', LASTFM_API_KEY);
	url.searchParams.set('format', 'json');
	const json = await getJson(url.href);
	return json ? parseLastFmTopTags(json) : null;
}

/** Which of the user's tracks still need a lookup. Manual edits are never touched. */
function pendingWhere(userId: string) {
	return and(
		eq(tracks.ownerId, userId),
		eq(tracks.status, 'ready'),
		isNull(tracks.enrichedAt),
		ne(trackMeta.source, 'manual')
	);
}

export async function countPending(userId: string) {
	const rows = await db
		.select({ id: tracks.id })
		.from(tracks)
		.innerJoin(trackMeta, eq(trackMeta.trackId, tracks.id))
		.where(pendingWhere(userId))
		.limit(10_000);
	return rows.length;
}

/**
 * Fills empty album, year and genre fields for a few of the user's tracks.
 * Only fields that are empty are written; existing tags always win.
 */
export async function enrichBatch(userId: string): Promise<{ processed: number; updated: number; remaining: number }> {
	const batch = await db
		.select({
			id: tracks.id,
			title: trackMeta.title,
			artist: trackMeta.artist,
			album: trackMeta.album,
			year: trackMeta.year,
			genre: trackMeta.genreNorm,
			mbid: trackMeta.mbid
		})
		.from(tracks)
		.innerJoin(trackMeta, eq(trackMeta.trackId, tracks.id))
		.where(pendingWhere(userId))
		.limit(BATCH);

	let updated = 0;
	for (const t of batch) {
		const missing = !t.album || !t.year || !t.genre;
		const updates: Partial<typeof trackMeta.$inferInsert> = {};
		if (missing && t.artist && t.title) {
			const mb = !t.album || !t.year || !t.mbid ? await lookupMusicBrainz(t.artist, t.title) : null;
			if (mb) {
				if (!t.album && mb.album) updates.album = mb.album;
				if (!t.year && mb.year) updates.year = mb.year;
				if (!t.mbid && mb.mbid) updates.mbid = mb.mbid;
				if (!t.genre && mb.genre) updates.genreNorm = mb.genre;
			}
			if (!t.genre && !updates.genreNorm) {
				const g = await lookupLastFmGenre(t.artist);
				if (g) updates.genreNorm = g;
			}
		}
		const changed = Object.keys(updates).length > 0;
		if (changed) {
			updated++;
			// Records where the newest information came from.
			updates.source = updates.album || updates.year || updates.mbid ? 'musicbrainz' : 'lastfm';
		}
		const markDone = db.update(tracks).set({ enrichedAt: new Date() }).where(eq(tracks.id, t.id));
		if (changed) {
			await db.batch([
				db.update(trackMeta).set(updates).where(and(eq(trackMeta.trackId, t.id), ne(trackMeta.source, 'manual'))),
				markDone
			]);
		} else await markDone;
	}
	return { processed: batch.length, updated, remaining: await countPending(userId) };
}

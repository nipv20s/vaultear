import { and, asc, count, eq, inArray, isNotNull, max, ne } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { propose, type Suggestion } from '#lib/proposer.ts';
import { applySmart, smartSchema, type SmartRules } from '#lib/smart.ts';
import { uuidv7 } from './crypto';
import { db } from './db';
import { importJobs, playlistTracks, playlists, suggestionDismissals, users, type Playlist } from './db/schema';
import { loadLibrary, loadPlayHistory, type LibTrack } from './library';

type Batch = [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]];

export const MAX_PLAYLISTS = 200;
export const MAX_PLAYLIST_TRACKS = 5000;

/** Built-in lists. They are smart definitions with fixed ids, never stored. */
export const SYSTEM_PLAYLISTS: Record<string, { name: string; rules: SmartRules }> = {
	'recently-added': {
		name: 'Recently added',
		rules: { match: 'all', rules: [{ field: 'addedDays', op: 'within', value: 30 }], sort: 'added', limit: 100 }
	},
	'recently-played': {
		name: 'Recently played',
		rules: { match: 'all', rules: [{ field: 'lastPlayedDays', op: 'within', value: 30 }], sort: 'played', limit: 100 }
	}
};

/** Stored rules are re-validated on every read, so a bad row degrades to "no rules", never a crash. */
export function parseRules(json: string | null): SmartRules | null {
	if (!json) return null;
	try {
		const r = smartSchema.safeParse(JSON.parse(json));
		return r.success ? r.data : null;
	} catch {
		return null;
	}
}

export async function listPlaylists(userId: string) {
	return db.select().from(playlists).where(eq(playlists.ownerId, userId)).orderBy(asc(playlists.name)).limit(MAX_PLAYLISTS);
}

export async function findPlaylist(id: string, userId: string): Promise<Playlist | null> {
	return (
		(await db
			.select()
			.from(playlists)
			.where(and(eq(playlists.id, id), eq(playlists.ownerId, userId)))
			.get()) ?? null
	);
}

export type SharedPlaylist = Playlist & { ownerName: string };

const sharedByOthers = (userId: string) => and(eq(playlists.shared, true), ne(playlists.ownerId, userId));

/** Playlists other members share with the group. */
export async function listSharedPlaylists(userId: string): Promise<SharedPlaylist[]> {
	const rows = await db
		.select({ playlist: playlists, ownerName: users.displayName })
		.from(playlists)
		.innerJoin(users, eq(users.id, playlists.ownerId))
		.where(sharedByOthers(userId))
		.orderBy(asc(playlists.name))
		.limit(500);
	return rows.map((r) => ({ ...r.playlist, ownerName: r.ownerName }));
}

/** A playlist someone else shares, or null. Grants reading only: changes go through findPlaylist. */
export async function findSharedPlaylist(id: string, userId: string): Promise<SharedPlaylist | null> {
	const r = await db
		.select({ playlist: playlists, ownerName: users.displayName })
		.from(playlists)
		.innerJoin(users, eq(users.id, playlists.ownerId))
		.where(and(eq(playlists.id, id), sharedByOthers(userId)))
		.get();
	return r ? { ...r.playlist, ownerName: r.ownerName } : null;
}

/**
 * What a member sees in playlists others share: only tracks that are themselves shared, taken
 * from the viewer's own library, so neither private tracks nor the owner's listening stats leak.
 * Smart rules run on the owner's library, because they describe the owner's listening.
 */
export async function resolveShared(list: Playlist[], viewerLibrary: LibTrack[]): Promise<Map<string, LibTrack[]>> {
	const shared = new Map(viewerLibrary.filter((t) => t.shared).map((t) => [t.id, t]));
	const out = await manualTracks(
		list.filter((p) => p.kind === 'manual').map((p) => p.id),
		shared
	);
	const smart = list.filter((p) => p.kind === 'smart');
	const owners = [...new Set(smart.map((p) => p.ownerId))];
	const libraries = new Map(await Promise.all(owners.map(async (id) => [id, await loadLibrary(id)] as const)));
	for (const p of smart) {
		const rules = parseRules(p.rules);
		const picked = rules ? applySmart(rules, libraries.get(p.ownerId) ?? []) : [];
		out.set(p.id, picked.flatMap((t) => shared.get(t.id) ?? []));
	}
	return out;
}

/** Manual entries in order, limited to tracks the user can still see (a shared track may have been unshared). */
async function manualTracks(playlistIds: string[], byId: Map<string, LibTrack>) {
	const out = new Map<string, LibTrack[]>();
	if (!playlistIds.length) return out;
	const rows = await db
		.select({ playlistId: playlistTracks.playlistId, trackId: playlistTracks.trackId })
		.from(playlistTracks)
		.where(inArray(playlistTracks.playlistId, playlistIds))
		.orderBy(asc(playlistTracks.position));
	for (const r of rows) {
		const t = byId.get(r.trackId);
		if (!t) continue;
		const list = out.get(r.playlistId) ?? [];
		list.push(t);
		out.set(r.playlistId, list);
	}
	return out;
}

export async function resolveTracks(p: Playlist, library: LibTrack[]): Promise<LibTrack[]> {
	if (p.kind === 'smart') {
		const rules = parseRules(p.rules);
		return rules ? applySmart(rules, library) : [];
	}
	const byId = new Map(library.map((t) => [t.id, t]));
	return (await manualTracks([p.id], byId)).get(p.id) ?? [];
}

/** Track counts for the playlist overview, in one query for all manual lists. */
export async function playlistCounts(list: Playlist[], library: LibTrack[]) {
	const byId = new Map(library.map((t) => [t.id, t]));
	const manual = await manualTracks(
		list.filter((p) => p.kind === 'manual').map((p) => p.id),
		byId
	);
	const counts: Record<string, number> = {};
	for (const p of list) {
		if (p.kind === 'manual') counts[p.id] = manual.get(p.id)?.length ?? 0;
		else {
			const rules = parseRules(p.rules);
			counts[p.id] = rules ? applySmart(rules, library).length : 0;
		}
	}
	return counts;
}

export async function createPlaylist(
	userId: string,
	input: { name: string; kind: 'manual' | 'smart'; rules?: SmartRules; sourceKey?: string; trackIds?: string[] }
) {
	const existing = await db.select({ n: count() }).from(playlists).where(eq(playlists.ownerId, userId)).get();
	if ((existing?.n ?? 0) >= MAX_PLAYLISTS) throw new PlaylistError(`You can have up to ${MAX_PLAYLISTS} playlists`);
	const id = uuidv7();
	await db.insert(playlists).values({
		id,
		ownerId: userId,
		name: input.name,
		kind: input.kind,
		rules: input.kind === 'smart' && input.rules ? JSON.stringify(input.rules) : null,
		sourceKey: input.sourceKey ?? null
	});
	if (input.kind === 'manual' && input.trackIds?.length) await addTracks(id, input.trackIds);
	return id;
}

export class PlaylistError extends Error {}

/** Appends tracks; ones already in the list are skipped. Callers must pass visible track ids only. */
export async function addTracks(playlistId: string, trackIds: string[]) {
	const ids = [...new Set(trackIds)];
	if (!ids.length) return 0;
	const current = await db
		.select({ n: count(), top: max(playlistTracks.position) })
		.from(playlistTracks)
		.where(eq(playlistTracks.playlistId, playlistId))
		.get();
	if ((current?.n ?? 0) + ids.length > MAX_PLAYLIST_TRACKS) {
		throw new PlaylistError(`A playlist can hold up to ${MAX_PLAYLIST_TRACKS} tracks`);
	}
	let pos = (current?.top ?? 0) + 1;
	const added = await db
		.insert(playlistTracks)
		.values(ids.map((trackId) => ({ playlistId, trackId, position: pos++ })))
		.onConflictDoNothing()
		.returning({ trackId: playlistTracks.trackId });
	await touch(playlistId);
	return added.length;
}

export async function removeTracks(playlistId: string, trackIds: string[]) {
	if (!trackIds.length) return;
	await db
		.delete(playlistTracks)
		.where(and(eq(playlistTracks.playlistId, playlistId), inArray(playlistTracks.trackId, trackIds)));
	await touch(playlistId);
}

/**
 * Moves one track to just before another (or to the end when `beforeId` is null).
 * Positions are fractional, so this rewrites a single row; when gaps get too small
 * the whole list is renumbered once.
 */
export async function moveTrack(playlistId: string, trackId: string, beforeId: string | null) {
	const rows = await db
		.select({ trackId: playlistTracks.trackId, position: playlistTracks.position })
		.from(playlistTracks)
		.where(eq(playlistTracks.playlistId, playlistId))
		.orderBy(asc(playlistTracks.position));
	const others = rows.filter((r) => r.trackId !== trackId);
	if (others.length === rows.length) throw new PlaylistError('That track is not in this playlist');

	const at = beforeId === null ? others.length : others.findIndex((r) => r.trackId === beforeId);
	if (at < 0) throw new PlaylistError('That track is not in this playlist');
	const prev = others[at - 1]?.position;
	const next = others[at]?.position;
	let pos = prev === undefined ? (next ?? 1) - 1 : next === undefined ? prev + 1 : (prev + next) / 2;

	if (prev !== undefined && next !== undefined && next - prev < 1e-9) {
		const order = [...others.slice(0, at).map((r) => r.trackId), trackId, ...others.slice(at).map((r) => r.trackId)];
		await db.batch(
			order.map((id, i) =>
				db
					.update(playlistTracks)
					.set({ position: i + 1 })
					.where(and(eq(playlistTracks.playlistId, playlistId), eq(playlistTracks.trackId, id)))
			) as unknown as Batch
		);
	} else {
		await db
			.update(playlistTracks)
			.set({ position: pos })
			.where(and(eq(playlistTracks.playlistId, playlistId), eq(playlistTracks.trackId, trackId)));
	}
	await touch(playlistId);
}

async function touch(playlistId: string) {
	await db.update(playlists).set({ updatedAt: new Date() }).where(eq(playlists.id, playlistId));
}

export async function deletePlaylist(id: string) {
	await db.batch([
		db.delete(playlistTracks).where(eq(playlistTracks.playlistId, id)),
		// Imports still filling it carry on into the library.
		db.update(importJobs).set({ playlistId: null }).where(eq(importJobs.playlistId, id)),
		db.delete(playlists).where(eq(playlists.id, id))
	]);
}

/** Suggestions for one user, skipping ones they accepted or dismissed. */
export async function suggestionsFor(userId: string, library: LibTrack[]): Promise<Suggestion[]> {
	const [history, accepted, dismissed] = await Promise.all([
		loadPlayHistory(userId),
		db
			.select({ key: playlists.sourceKey })
			.from(playlists)
			.where(and(eq(playlists.ownerId, userId), isNotNull(playlists.sourceKey))),
		db.select({ key: suggestionDismissals.key }).from(suggestionDismissals).where(eq(suggestionDismissals.userId, userId))
	]);
	return propose({
		tracks: library,
		plays: history,
		accepted: new Set(accepted.map((a) => a.key!)),
		dismissed: new Set(dismissed.map((d) => d.key))
	});
}

export async function dismissSuggestion(userId: string, key: string) {
	await db.insert(suggestionDismissals).values({ userId, key }).onConflictDoNothing();
}

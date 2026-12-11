import { eq } from 'drizzle-orm';
import { db } from './db';
import { isPluginId, type PluginId } from '#lib/importers.ts';
import { settings } from './db/schema';

// A short per-instance cache keeps lock checks off the database on every request.
// After a toggle, other serverless instances catch up within CACHE_MS.
const CACHE_MS = 5_000;
let cached: { locked: boolean; at: number } | null = null;

export async function isLocked(): Promise<boolean> {
	if (cached && Date.now() - cached.at < CACHE_MS) return cached.locked;
	const row = await db.select({ locked: settings.locked }).from(settings).where(eq(settings.id, 1)).get();
	cached = { locked: row?.locked ?? false, at: Date.now() };
	return cached.locked;
}

export async function setLocked(locked: boolean) {
	await db
		.insert(settings)
		.values({ id: 1, locked, updatedAt: new Date() })
		.onConflictDoUpdate({ target: settings.id, set: { locked, updatedAt: new Date() } });
	cached = { locked, at: Date.now() };
}

let pluginCache: { ids: PluginId[]; at: number } | null = null;

/** Plugins the owner turned on. Unknown ids in the stored JSON are ignored. */
export async function enabledPlugins(): Promise<PluginId[]> {
	if (pluginCache && Date.now() - pluginCache.at < CACHE_MS) return pluginCache.ids;
	const row = await db.select({ v: settings.enabledPlugins }).from(settings).where(eq(settings.id, 1)).get();
	let ids: PluginId[] = [];
	try {
		const parsed: unknown = JSON.parse(row?.v ?? '[]');
		if (Array.isArray(parsed)) ids = parsed.filter(isPluginId);
	} catch {
		ids = [];
	}
	pluginCache = { ids, at: Date.now() };
	return ids;
}

export async function setPluginEnabled(id: PluginId, on: boolean) {
	const current = new Set(await enabledPlugins());
	if (on) current.add(id);
	else current.delete(id);
	const ids = [...current];
	const v = JSON.stringify(ids);
	await db
		.insert(settings)
		.values({ id: 1, enabledPlugins: v, updatedAt: new Date() })
		.onConflictDoUpdate({ target: settings.id, set: { enabledPlugins: v, updatedAt: new Date() } });
	pluginCache = { ids, at: Date.now() };
}

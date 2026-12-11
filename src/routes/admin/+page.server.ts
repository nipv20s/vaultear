import { error, fail } from '@sveltejs/kit';
import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { MAX_MEMBERS, STORAGE_BUDGET_MB } from '$app/env/private';
import { audit } from '#lib/server/audit.ts';
import { invalidateUserSessions } from '#lib/server/auth/session.ts';
import { UUID_RE } from '#lib/server/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import {
	auditLog,
	importJobs,
	invites,
	playlistTracks,
	playlists,
	plays,
	sessions,
	suggestionDismissals,
	trackMeta,
	tracks,
	users,
	workers
} from '#lib/server/db/schema.ts';
import { requireAdmin, requireOwner } from '#lib/server/guards.ts';
import { createInvite, seatsLeft } from '#lib/server/invites.ts';
import { IMPORT_DISCLAIMER, isPluginId, PLUGIN_IDS, PLUGINS } from '#lib/importers.ts';
import { enabledPlugins, isLocked, setLocked, setPluginEnabled } from '#lib/server/settings.ts';
import { createWorker, listWorkers, revokeWorker } from '#lib/server/workers.ts';
import { storage } from '#lib/server/storage/index.ts';
import { loadUsage } from '#lib/server/usage.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const me = requireAdmin(event);
	const [members, openInvites, log, locked, seats, usage] = await Promise.all([
		db
			.select({
				id: users.id,
				email: users.email,
				displayName: users.displayName,
				role: users.role,
				status: users.status,
				usedBytes: users.storageUsedBytes,
				quotaBytes: users.storageQuotaBytes,
				createdAt: users.createdAt
			})
			.from(users)
			.orderBy(users.createdAt),
		db
			.select({ id: invites.id, role: invites.role, expiresAt: invites.expiresAt, createdAt: invites.createdAt })
			.from(invites)
			.where(and(isNull(invites.usedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date())))
			.orderBy(desc(invites.createdAt)),
		db
			.select({ action: auditLog.action, target: auditLog.target, createdAt: auditLog.createdAt, actor: users.displayName })
			.from(auditLog)
			.leftJoin(users, eq(users.id, auditLog.actorId))
			.orderBy(desc(auditLog.createdAt))
			.limit(50),
		isLocked(),
		seatsLeft(),
		loadUsage()
	]);
	const isOwner = me.role === 'owner';
	const [enabled, workerRows] = isOwner ? await Promise.all([enabledPlugins(), listWorkers()]) : [[], []];

	return {
		me: { id: me.id, role: me.role },
		members: members.map((m) => ({ ...m, createdAt: m.createdAt.getTime() })),
		invites: openInvites.map((i) => ({ ...i, expiresAt: i.expiresAt.getTime(), createdAt: i.createdAt.getTime() })),
		log: log.map((l) => ({ ...l, createdAt: l.createdAt.getTime() })),
		locked,
		seats,
		maxMembers: MAX_MEMBERS,
		usage,
		storageBudgetBytes: STORAGE_BUDGET_MB === null ? null : STORAGE_BUDGET_MB * 1024 * 1024,
		// Plugins and workers are the owner's alone.
		plugins: isOwner
			? PLUGIN_IDS.map((id) => ({ id, name: PLUGINS[id].name, runs: PLUGINS[id].runs, description: PLUGINS[id].description, on: enabled.includes(id) }))
			: [],
		disclaimer: IMPORT_DISCLAIMER,
		workers: workerRows.map((w) => ({
			id: w.id,
			name: w.name,
			version: w.version,
			plugins: w.plugins,
			lastSeenAt: w.lastSeenAt?.getTime() ?? null,
			createdAt: w.createdAt.getTime()
		}))
	};
};

const idField = z.string().regex(UUID_RE);

/** Loads a member the acting admin may manage: never the owner, never themselves. */
async function manageable(actor: { id: string; role: string }, id: string) {
	const target = await db.select().from(users).where(eq(users.id, id)).get();
	if (!target || target.role === 'owner' || target.id === actor.id) error(403, 'Not allowed');
	// Admins manage members; only the owner manages admins.
	if (target.role === 'admin' && actor.role !== 'owner') error(403, 'Only the owner can manage admins');
	return target;
}

export const actions: Actions = {
	invite: async (event) => {
		const me = requireAdmin(event);
		const form = await event.request.formData();
		const role = form.get('role') === 'admin' ? 'admin' : 'member';
		if (role === 'admin' && me.role !== 'owner') return fail(403, { message: 'Only the owner can invite admins' });
		if ((await seatsLeft()) === 0) return fail(409, { message: 'Every seat is taken. Remove a member first.' });

		const invite = await createInvite(me.id, role);
		await audit(event, me.id, 'invite.create', `${invite.id} (${role})`);
		// The raw token is shown once and never stored.
		return { inviteUrl: `${event.url.origin}/invite/${invite.token}`, inviteRole: role };
	},

	revokeInvite: async (event) => {
		const me = requireAdmin(event);
		const id = idField.safeParse((await event.request.formData()).get('id'));
		if (!id.success) return fail(400, { message: 'Invalid invite' });
		await db.update(invites).set({ revokedAt: new Date() }).where(and(eq(invites.id, id.data), isNull(invites.usedAt)));
		await audit(event, me.id, 'invite.revoke', id.data);
	},

	suspend: async (event) => {
		const me = requireAdmin(event);
		const id = idField.safeParse((await event.request.formData()).get('id'));
		if (!id.success) return fail(400, { message: 'Invalid user' });
		const target = await manageable(me, id.data);
		const next = target.status === 'active' ? 'suspended' : 'active';
		await db.update(users).set({ status: next }).where(eq(users.id, target.id));
		if (next === 'suspended') await invalidateUserSessions(target.id);
		await audit(event, me.id, next === 'suspended' ? 'user.suspend' : 'user.reactivate', target.id);
	},

	revokeSessions: async (event) => {
		const me = requireAdmin(event);
		const id = idField.safeParse((await event.request.formData()).get('id'));
		if (!id.success) return fail(400, { message: 'Invalid user' });
		const target = await manageable(me, id.data);
		await invalidateUserSessions(target.id);
		await audit(event, me.id, 'user.sessions_revoked', target.id);
	},

	remove: async (event) => {
		const me = requireAdmin(event);
		const id = idField.safeParse((await event.request.formData()).get('id'));
		if (!id.success) return fail(400, { message: 'Invalid user' });
		const target = await manageable(me, id.data);
		// Files first: once the rows are gone, nothing points at them any more.
		const owned = await db.select({ id: tracks.id, objectKey: tracks.objectKey }).from(tracks).where(eq(tracks.ownerId, target.id));
		for (const t of owned) await storage.delete(t.objectKey).catch(() => {});
		// Explicit deletes, so removal does not depend on the database enforcing foreign keys.
		const ownedIds = owned.map((t) => t.id);
		const theirLists = db.select({ id: playlists.id }).from(playlists).where(eq(playlists.ownerId, target.id));
		await db.batch([
			db.delete(plays).where(eq(plays.userId, target.id)),
			db.delete(playlistTracks).where(inArray(playlistTracks.playlistId, theirLists)),
			...(ownedIds.length ? [db.delete(playlistTracks).where(inArray(playlistTracks.trackId, ownedIds))] : []),
			db.delete(playlists).where(eq(playlists.ownerId, target.id)),
			db.delete(suggestionDismissals).where(eq(suggestionDismissals.userId, target.id)),
			db.delete(importJobs).where(eq(importJobs.ownerId, target.id)),
			db.update(workers).set({ createdBy: null }).where(eq(workers.createdBy, target.id)),
			...(ownedIds.length ? [db.delete(plays).where(inArray(plays.trackId, ownedIds))] : []),
			db.delete(trackMeta).where(inArray(trackMeta.trackId, ownedIds.length ? ownedIds : [''])),
			db.delete(tracks).where(eq(tracks.ownerId, target.id)),
			db.delete(sessions).where(eq(sessions.userId, target.id)),
			db.update(invites).set({ usedBy: null }).where(eq(invites.usedBy, target.id)),
			db.update(invites).set({ createdBy: null }).where(eq(invites.createdBy, target.id)),
			db.update(auditLog).set({ actorId: null }).where(eq(auditLog.actorId, target.id)),
			db.delete(users).where(eq(users.id, target.id))
		]);
		await audit(event, me.id, 'user.remove', `${target.id} (${owned.length} tracks)`);
	},

	lock: async (event) => {
		const me = requireOwner(event);
		const locked = !(await isLocked());
		await setLocked(locked);
		await audit(event, me.id, locked ? 'instance.lock' : 'instance.unlock');
	},

	plugin: async (event) => {
		const me = requireOwner(event);
		const form = await event.request.formData();
		const id = form.get('id');
		const on = form.get('on') === '1';
		if (!isPluginId(id)) return fail(400, { message: 'Unknown plugin' });
		if (on && form.get('accept') !== '1') {
			return fail(400, { message: 'Tick the box to confirm you accept responsibility for what you import' });
		}
		await setPluginEnabled(id, on);
		await audit(event, me.id, on ? 'plugin.enable' : 'plugin.disable', id);
	},

	createWorker: async (event) => {
		const me = requireOwner(event);
		const form = await event.request.formData();
		const name = z.string().trim().min(1).max(60).safeParse(form.get('name'));
		if (!name.success) return fail(400, { message: 'Give the worker a name, e.g. "Home PC"' });
		try {
			const { token } = await createWorker(name.data, me.id);
			await audit(event, me.id, 'worker.create', name.data);
			return { workerToken: token, workerName: name.data };
		} catch (e) {
			return fail(400, { message: (e as Error).message });
		}
	},

	revokeWorker: async (event) => {
		const me = requireOwner(event);
		const id = idField.safeParse((await event.request.formData()).get('id'));
		if (!id.success) return fail(400, { message: 'Unknown worker' });
		await revokeWorker(id.data);
		await audit(event, me.id, 'worker.revoke', id.data);
	}
};

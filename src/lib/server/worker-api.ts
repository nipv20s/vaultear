import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { users, type ImportJob } from './db/schema';

/** The account an import is stored under. Suspended or removed owners stop all their jobs. */
export async function jobOwner(job: ImportJob) {
	const owner = await db
		.select({ id: users.id, storageQuotaBytes: users.storageQuotaBytes, storageUsedBytes: users.storageUsedBytes })
		.from(users)
		.where(and(eq(users.id, job.ownerId), eq(users.status, 'active')))
		.get();
	if (!owner) error(409, 'The account this import belongs to is not active');
	return owner;
}

/** Keeps worker-supplied messages short and on one line before they reach the UI. */
export const cleanMessage = (s: string, max: number) => s.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, max);

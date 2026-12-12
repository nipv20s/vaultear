import { expect, test, type Page } from '@playwright/test';
import { signInOwner, wav } from './helpers';

const titles = (page: Page) => page.locator('main li .title');
const main = (page: Page) => page.locator('main');

/** Same-origin JSON call with the page's session, the way someone poking at the API would do it. */
async function api(page: Page, method: string, url: string, body?: unknown) {
	return page.evaluate(
		async ([method, url, body]) => {
			const res = await fetch(url as string, {
				method: method as string,
				headers: { 'Content-Type': 'application/json' },
				body: body === undefined ? undefined : JSON.stringify(body)
			});
			return { status: res.status, body: await res.json().catch(() => null) };
		},
		[method, url, body] as const
	);
}

test('shared playlists: friends can play and copy, private tracks never leak', async ({ page, browser }) => {
	test.setTimeout(120_000);
	await signInOwner(page);

	// --- Owner: one shared and one private track, in a manual and a smart playlist
	await page.goto('/upload');
	await page.locator('input[type=file]').setInputFiles([
		{ name: 'Duo - Open Song.wav', mimeType: 'audio/wav', buffer: wav(11) },
		{ name: 'Duo - Secret Song.wav', mimeType: 'audio/wav', buffer: wav(12) },
		{ name: 'Duo - Later Song.wav', mimeType: 'audio/wav', buffer: wav(13) }
	]);
	await expect(page.getByText('Added', { exact: true })).toHaveCount(3, { timeout: 20_000 });

	await page.goto('/');
	for (const title of ['Open Song', 'Secret Song']) {
		await page.getByRole('button', { name: `More options for ${title}` }).click();
		const sheet = page.getByRole('dialog');
		await sheet.getByRole('button', { name: 'Add to playlist' }).click();
		if (title === 'Open Song') {
			await sheet.getByPlaceholder('New playlist name').fill('Party');
			await sheet.getByRole('button', { name: 'Create' }).click();
		} else await sheet.getByRole('button', { name: 'Party' }).click();
		await expect(sheet.getByRole('status')).toHaveText('Added to Party');
		// Not shared yet, so there is nothing to ask.
		await expect(sheet.getByRole('button', { name: 'Share it too' })).toHaveCount(0);
		await sheet.getByRole('button', { name: 'Close' }).click();
	}
	await page.getByRole('button', { name: 'More options for Open Song' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Share with the group' }).click();
	await expect(page.getByRole('dialog')).toBeHidden();

	const smart = await api(page, 'POST', '/api/playlists', {
		kind: 'smart',
		name: 'Duo Radio',
		rules: { match: 'all', rules: [{ field: 'artist', op: 'is', value: 'Duo' }], sort: 'added', limit: 200 }
	});
	expect(smart.status).toBe(201);
	const smartId = smart.body.id as string;

	// --- A friend joins through an invite link
	await page.goto('/admin');
	await page.getByRole('button', { name: 'Create invite link' }).click();
	const invite = new URL((await page.locator('.invite code').textContent())!.trim());
	const context = await browser.newContext({ ...test.info().project.use });
	const friend = await context.newPage();
	await friend.goto(invite.pathname);
	await friend.getByLabel('Your name').fill('Friend');
	await friend.getByLabel('Email').fill('friend@example.com');
	await friend.getByLabel('Password').fill('another-long-password');
	await friend.getByRole('button', { name: 'Create account' }).click();
	await expect(friend.getByRole('heading', { name: 'Library' })).toBeVisible();

	await page.goto('/playlists');
	await page.getByRole('link', { name: /Party/ }).click();
	await expect(page.getByRole('heading', { name: 'Party' })).toBeVisible();
	const url = new URL(page.url()).pathname;
	const id = url.split('/').pop()!;

	// --- Before sharing, the friend can't find or open it
	await friend.goto('/playlists');
	await expect(friend.getByText('Shared with you')).toHaveCount(0);
	expect((await friend.goto(url))?.status()).toBe(404);
	expect((await api(friend, 'POST', `/api/playlists/${id}/copy`)).status).toBe(404);

	// --- Sharing asks about the private track; the owner keeps it private
	await page.getByRole('button', { name: 'Share with the group' }).click();
	await expect(page.getByText('1 of these 2 tracks is private. Share it too?')).toBeVisible();
	await page.screenshot({ path: 'test-results/share-ask.png', fullPage: true });
	await page.getByRole('button', { name: 'Keep private' }).click();
	await expect(page.getByRole('status')).toContainText('Shared.');
	expect((await api(page, 'PATCH', `/api/playlists/${smartId}`, { shared: true })).status).toBe(200);

	// --- The friend sees both lists, without any trace of the private tracks
	await friend.goto('/playlists');
	await expect(friend.getByRole('link', { name: /Party.*from Owner · 1 track/ })).toBeVisible();
	await expect(friend.getByRole('link', { name: /Duo Radio.*from Owner · 1 track/ })).toBeVisible();
	await friend.screenshot({ path: 'test-results/shared-with-you.png', fullPage: true });
	for (const path of ['/playlists', url, `/playlists/${smartId}`]) {
		await friend.goto(path);
		expect(await friend.content()).not.toContain('Secret Song');
		expect(await friend.content()).not.toContain('Later Song');
	}
	await expect(titles(friend)).toHaveText(['Open Song']);
	await friend.goto(url);
	await expect(titles(friend)).toHaveText(['Open Song']);
	await expect(main(friend).getByText('Shared by Owner')).toBeVisible();
	await friend.screenshot({ path: 'test-results/shared-view.png', fullPage: true });

	// --- They can play it, but have no way to change it
	await friend.getByRole('button', { name: 'Play all' }).click();
	await expect.poll(() => friend.evaluate(() => !document.querySelector('audio')!.paused)).toBe(true);
	for (const name of ['Rename', 'Delete', 'Stop sharing', 'Share with the group']) {
		await expect(main(friend).getByRole('button', { name, exact: true })).toHaveCount(0);
	}
	expect((await api(friend, 'PATCH', `/api/playlists/${id}`, { name: 'Hacked' })).status).toBe(404);
	expect((await api(friend, 'PATCH', `/api/playlists/${id}`, { shared: false })).status).toBe(404);
	expect((await api(friend, 'POST', `/api/playlists/${id}/tracks`, { remove: [id] })).status).toBe(404);
	expect((await api(friend, 'DELETE', `/api/playlists/${id}`)).status).toBe(404);

	// --- Nor can they share the owner's private track by naming its id in a playlist of their own
	const secretId = await page.evaluate(async (p) => {
		const html = await (await fetch(`${p}/__data.json`)).text();
		const at = html.indexOf('Secret Song');
		const ids = [...html.matchAll(/[0-9a-f]{8}-[0-9a-f-]{27}/g)].filter((m) => m.index < at);
		return ids.at(-1)![0];
	}, url);
	expect((await api(page, 'GET', `/api/tracks/${secretId}/stream`)).status).toBeLessThan(400);
	const mine = await api(friend, 'POST', '/api/playlists', { kind: 'manual', name: 'Sneaky' });
	await api(friend, 'PATCH', `/api/playlists/${mine.body.id}`, { shared: true, shareTracks: [secretId] });
	expect((await api(friend, 'GET', `/api/tracks/${secretId}/stream`)).status).toBe(404);
	await api(friend, 'DELETE', `/api/playlists/${mine.body.id}`);

	// --- Save a copy: the friend's own, with only what they could see
	await friend.goto(url);
	await friend.getByRole('button', { name: 'Save a copy' }).click();
	await expect(friend.getByRole('button', { name: 'Rename' })).toBeVisible();
	await expect(titles(friend)).toHaveText(['Open Song']);
	const copyUrl = new URL(friend.url()).pathname;
	expect(copyUrl).not.toBe(url);

	// --- Adding a private track to the shared playlist asks, and agreeing shares it
	await page.goto('/');
	await page.getByRole('button', { name: 'More options for Later Song' }).click();
	const sheet = page.getByRole('dialog');
	await sheet.getByRole('button', { name: 'Add to playlist' }).click();
	await sheet.getByRole('button', { name: 'Party' }).click();
	await expect(sheet.getByText("friends won't see it in Party")).toBeVisible();
	await page.screenshot({ path: 'test-results/share-ask-menu.png' });
	await friend.goto(url);
	await expect(titles(friend)).toHaveText(['Open Song']);
	await sheet.getByRole('button', { name: 'Share it too' }).click();
	await expect(sheet).toBeHidden();
	await friend.reload();
	await expect(titles(friend)).toHaveText(['Open Song', 'Later Song']);

	// --- The owner's page says what friends are missing
	await page.goto(url);
	await expect(page.getByText("1 of these 3 tracks is private, so friends don't see it here.")).toBeVisible();

	// --- Stop sharing: gone for the friend, whose copy stays
	await page.getByRole('button', { name: 'Stop sharing' }).click();
	await expect(page.getByRole('status')).toContainText('No longer shared');
	expect((await friend.goto(url))?.status()).toBe(404);
	await friend.goto(copyUrl);
	await expect(titles(friend)).toHaveText(['Open Song']);

	// --- Unsharing the track itself takes it out of the copy as well
	await page.goto('/');
	await page.getByRole('button', { name: 'More options for Open Song' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Stop sharing with the group' }).click();
	await expect(page.getByRole('dialog')).toBeHidden();
	await friend.reload();
	await expect(titles(friend)).toHaveCount(0);

	// --- Sharing again with "Share it too" shares the private tracks in the list
	await page.goto(url);
	await page.getByRole('button', { name: 'Share with the group' }).click();
	await page.getByRole('button', { name: 'Share them too' }).click();
	await expect(page.getByRole('status')).toContainText('Shared.');
	await friend.goto(url);
	await expect(titles(friend)).toHaveText(['Open Song', 'Secret Song', 'Later Song']);
	await context.close();
});

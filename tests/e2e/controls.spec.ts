import { expect, test, type Page } from '@playwright/test';
import { signInOwner, wav } from './helpers';

const audio = (page: Page) =>
	page.evaluate(() => {
		const a = document.querySelector('audio');
		return { paused: a?.paused ?? true, time: a?.currentTime ?? 0 };
	});
const bar = (page: Page) => page.getByRole('region', { name: 'Player' });
const nowPlaying = (page: Page) => bar(page).locator('.title').innerText();

async function waitPlaying(page: Page, past = 0.3) {
	await expect.poll(async () => (await audio(page)).time, { timeout: 10_000 }).toBeGreaterThan(past);
}

test.beforeEach(async ({ page }) => {
	page.on('dialog', (d) => d.accept());
	await signInOwner(page);
});

test('next, previous, restart, shuffle and repeat', async ({ page }) => {
	await page.goto('/upload');
	await page.locator('input[type=file]').setInputFiles(
		['One', 'Two', 'Three', 'Four'].map((n, i) => ({ name: `Ctl Artist - Ctl ${n}.wav`, mimeType: 'audio/wav', buffer: wav(20 + i) }))
	);
	await expect(page.getByText('4 of 4 added')).toBeVisible({ timeout: 30_000 });

	await page.goto('/');
	const count = await page.locator('ol.tracks > li').count();
	await page.locator('ol.tracks > li').first().getByRole('button').first().click();
	await waitPlaying(page);
	const first = await nowPlaying(page);

	// Next moves on; Previous within 3 seconds goes back to the track before.
	await bar(page).getByRole('button', { name: 'Next' }).click();
	await expect.poll(() => nowPlaying(page)).not.toBe(first);
	const second = await nowPlaying(page);
	await bar(page).getByRole('button', { name: 'Previous' }).click();
	await expect.poll(() => nowPlaying(page)).toBe(first);

	// Previous past 3 seconds restarts the same track instead.
	await waitPlaying(page, 3.5);
	await bar(page).getByRole('button', { name: 'Previous' }).click();
	await expect.poll(async () => (await audio(page)).time).toBeLessThan(2);
	expect(await nowPlaying(page)).toBe(first);
	expect(second).not.toBe(first);

	// Shuffle plays every track once before any repeats.
	await bar(page).getByRole('button', { name: 'Shuffle' }).click();
	await expect(bar(page).getByRole('button', { name: 'Shuffle' })).toHaveAttribute('aria-pressed', 'true');
	const seen = [await nowPlaying(page)];
	for (let i = 1; i < count; i++) {
		const before = await nowPlaying(page);
		await bar(page).getByRole('button', { name: 'Next' }).click();
		await expect.poll(() => nowPlaying(page)).not.toBe(before);
		seen.push(await nowPlaying(page));
	}
	expect(new Set(seen).size).toBe(count);
	await bar(page).getByRole('button', { name: 'Shuffle' }).click();
	await expect(bar(page).getByRole('button', { name: 'Shuffle' })).toHaveAttribute('aria-pressed', 'false');

	// Repeat cycles off → all → one → off.
	for (const mode of ['all', 'one', 'off']) {
		await bar(page).getByRole('button', { name: /^Repeat/ }).click();
		await expect(bar(page).getByRole('button', { name: `Repeat ${mode}` })).toBeVisible();
	}
});

test('deleting the playing track stops it', async ({ page }) => {
	await page.goto('/upload');
	await page.locator('input[type=file]').setInputFiles({ name: 'Ctl Artist - Ctl Doomed.wav', mimeType: 'audio/wav', buffer: wav(30) });
	await expect(page.getByText('Added', { exact: true })).toBeVisible({ timeout: 30_000 });
	await page.goto('/');
	await page.getByRole('button', { name: 'Play Ctl Doomed' }).click();
	await waitPlaying(page);

	await page.getByRole('button', { name: 'More options for Ctl Doomed' }).click();
	await page.getByRole('button', { name: 'Delete track' }).click();
	await expect(page.getByRole('button', { name: /Ctl Doomed/ })).toHaveCount(0);
	await expect.poll(async () => (await audio(page)).paused).toBe(true);
	await expect(bar(page)).toHaveCount(0);
});

test('a cleared number in a smart rule is required, not saved as zero', async ({ page }) => {
	await page.goto('/playlists');
	await page.getByRole('button', { name: 'New smart' }).click();
	await page.getByLabel('Smart playlist name').fill('Long ones');
	await page.getByLabel('Rule 1 field').selectOption('durationMin');
	await page.getByLabel('Rule 1 value').fill('');
	await page.getByRole('button', { name: 'Create' }).click();
	// The browser blocks the empty required box, so the page doesn't change.
	await expect(page.getByLabel('Rule 1 value')).toBeVisible();
	expect(await page.getByLabel('Rule 1 value').evaluate((i: HTMLInputElement) => i.validity.valueMissing)).toBe(true);
	await page.getByLabel('Rule 1 value').fill('2');
	await page.getByRole('button', { name: 'Create' }).click();
	await expect(page.getByRole('heading', { name: 'Long ones' })).toBeVisible();
	await expect(page.getByText(/Length.*at least 2/)).toBeVisible();
});

test('admin: invite, copy, revoke, and lock mode on and off', async ({ page }) => {
	await page.goto('/admin');
	await page.getByRole('button', { name: 'Create invite link' }).click();
	await expect(page.getByText('Send this link to your friend')).toBeVisible();

	// Copy either works or says to copy by hand; it never silently does nothing.
	await page.getByRole('button', { name: 'Copy link' }).click();
	await expect(page.getByRole('button', { name: 'Copied' }).or(page.getByText("Couldn't copy automatically"))).toBeVisible();

	const invites = page.locator('section', { has: page.getByRole('heading', { name: 'Invite someone' }) }).getByRole('button', { name: 'Revoke' });
	const before = await invites.count();
	await invites.first().click();
	await expect(invites).toHaveCount(before - 1);

	await page.getByRole('button', { name: 'Lock VaultEar' }).click();
	await expect(page.getByRole('button', { name: 'Unlock VaultEar' })).toBeVisible();
	await page.getByRole('button', { name: 'Unlock VaultEar' }).click();
	await expect(page.getByRole('button', { name: 'Lock VaultEar' })).toBeVisible();
});

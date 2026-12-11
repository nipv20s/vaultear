import { expect, test, type Page } from '@playwright/test';
import { signInOwner, wav } from './helpers';

const audioState = (page: Page) =>
	page.evaluate(() => {
		const a = document.querySelector('audio')!;
		return { src: a.currentSrc, time: a.currentTime, paused: a.paused, error: a.error?.code ?? null };
	});

const pendingPlays = (page: Page) =>
	page.evaluate(() => JSON.parse(localStorage.getItem('ve_pending_plays') ?? '[]').length as number);

test.describe.configure({ mode: 'serial' });

test('owner sets up, uploads, downloads and plays offline', async ({ page, context }) => {
	// --- Setup (or sign in, when another spec created the owner first)
	await signInOwner(page);

	// --- Mobile chrome: tab bar and a reachable sign-out
	await expect(page.locator('nav.tabbar')).toBeVisible();
	await expect(page.locator('header.topbar').getByRole('button', { name: 'Sign out' })).toBeVisible();

	// --- Upload a 4-second WAV
	await page.goto('/upload');
	await page.locator('input[type=file]').setInputFiles({ name: 'Test Artist - Sine Song.wav', mimeType: 'audio/wav', buffer: wav(4) });
	await expect(page.getByText('Added', { exact: true })).toBeVisible({ timeout: 20_000 });

	// --- Library shows it; play online
	await page.goto('/');
	const row = page.locator('li', { hasText: 'Sine Song' });
	await expect(row).toBeVisible();
	await expect(row).toContainText('Test Artist');
	await row.getByRole('button', { name: 'Play Sine Song' }).click();
	await expect.poll(async () => (await audioState(page)).time, { timeout: 10_000 }).toBeGreaterThan(0.3);
	expect((await audioState(page)).src).toContain('/api/tracks/'); // streamed (redirected to a signed URL)
	await page.screenshot({ path: 'test-results/library-playing.png' });
	await page.evaluate(() => document.querySelector('audio')!.pause());

	// --- Download for offline
	await row.getByRole('button', { name: 'Download Sine Song' }).click();
	await expect(row.getByRole('button', { name: 'Remove download of Sine Song' })).toBeVisible({ timeout: 15_000 });
	await page.evaluate(() => navigator.serviceWorker.ready);
	await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);
	// Give the service worker a moment to warm the page cache.
	await page.waitForTimeout(1500);

	// --- Go offline: the app still opens and the download plays from the device
	await context.setOffline(true);
	await page.goto('/downloads');
	await expect(page.getByRole('heading', { name: 'Downloads' })).toBeVisible();
	await expect(page.getByRole('status')).toContainText("You're offline");
	await expect(page.locator('li', { hasText: 'Sine Song' })).toBeVisible();
	await page.getByRole('button', { name: 'Play all' }).click();
	await expect.poll(async () => (await audioState(page)).time, { timeout: 10_000 }).toBeGreaterThan(2.2);
	const offline = await audioState(page);
	expect(offline.src).toContain('/offline-audio/');
	expect(offline.error).toBeNull();

	// Seeking needs Range responses from the service worker.
	await page.evaluate(() => (document.querySelector('audio')!.currentTime = 0.5));
	await expect.poll(async () => (await audioState(page)).time, { timeout: 5_000 }).toBeLessThan(2);
	await page.screenshot({ path: 'test-results/downloads-offline.png' });

	// The play crossed the threshold (half of 4 s) while offline, so it waits in the queue.
	await expect.poll(() => pendingPlays(page), { timeout: 5_000 }).toBeGreaterThan(0);

	// --- Back online: queued plays sync and show up in Most Played
	await page.evaluate(() => document.querySelector('audio')!.pause());
	await context.setOffline(false);
	await page.evaluate(() => dispatchEvent(new Event('online')));
	await expect.poll(() => pendingPlays(page), { timeout: 10_000 }).toBe(0);
	await page.goto('/most-played');
	await expect(page.locator('li', { hasText: 'Sine Song' }).locator('.meta')).toHaveText('1 play');

	// --- Sign out wipes downloads and cached pages from the device
	await page.locator('header.topbar').getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login/);
	const cachesLeft = await page.evaluate(async () => (await caches.keys()).filter((k) => !k.startsWith('vaultear-shell-')));
	expect(cachesLeft).toEqual([]);
});

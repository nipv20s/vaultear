import { expect, test, type Page } from '@playwright/test';
import { signInOwner, wav } from './helpers';

const audio = (page: Page) =>
	page.evaluate(() => {
		const a = document.querySelector('audio')!;
		return { paused: a.paused, time: a.currentTime };
	});

test('the player pauses and resumes, from the player bar and from the track row', async ({ page }) => {
	await signInOwner(page);
	await page.goto('/upload');
	await page.locator('input[type=file]').setInputFiles({ name: 'Player Artist - Pause Test.wav', mimeType: 'audio/wav', buffer: wav(60) });
	await expect(page.getByText('Added', { exact: true })).toBeVisible({ timeout: 30_000 });

	await page.goto('/');
	await page.getByRole('button', { name: 'Play Pause Test' }).first().click();
	await expect.poll(async () => (await audio(page)).time, { timeout: 10_000 }).toBeGreaterThan(0.5);

	// The pause button once did nothing: the sync effect returned before reading the state.
	const bar = page.getByRole('region', { name: 'Player' });
	await bar.getByRole('button', { name: 'Pause' }).click();
	await expect.poll(async () => (await audio(page)).paused).toBe(true);
	const stoppedAt = (await audio(page)).time;
	await page.waitForTimeout(1000);
	expect((await audio(page)).time).toBeCloseTo(stoppedAt, 1);

	await bar.getByRole('button', { name: 'Play' }).click();
	await expect.poll(async () => (await audio(page)).time, { timeout: 10_000 }).toBeGreaterThan(stoppedAt + 0.3);

	// Screen readers hear a time, not a number of seconds.
	await expect(bar.getByRole('slider', { name: 'Seek' })).toHaveAttribute('aria-valuetext', /^0:\d\d of 1:00$/);

	// The row of the playing track pauses it too.
	await page.getByRole('button', { name: 'Pause Pause Test' }).first().click();
	await expect.poll(async () => (await audio(page)).paused).toBe(true);
});

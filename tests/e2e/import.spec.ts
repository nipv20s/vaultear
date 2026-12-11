import { spawnSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { signInOwner } from './helpers';

/** Runs the real worker once, with the yt-dlp stand-in, against the test server. */
function runWorker(baseURL: string, token: string) {
	return spawnSync(process.execPath, ['worker/vaultear-worker.mjs'], {
		env: {
			...process.env,
			VAULTEAR_URL: baseURL,
			VAULTEAR_WORKER_TOKEN: token,
			YTDLP_PATH: 'tests/fixtures/fake-yt-dlp.mjs',
			ONCE: '1'
		},
		encoding: 'utf8',
		timeout: 60_000
	});
}

test('owner turns on the YouTube plugin, adds a worker and imports a video', async ({ page, baseURL }) => {
	await signInOwner(page);

	// --- Turn the plugin on: the responsibility box is required
	await page.goto('/admin');
	const yt = page.locator('#plugins li', { hasText: 'YouTube (yt-dlp)' });
	if (await yt.getByRole('button', { name: 'Turn on' }).isVisible()) {
		await yt.getByLabel('I accept responsibility').check();
		await yt.getByRole('button', { name: 'Turn on' }).click();
	}
	await expect(yt.getByRole('button', { name: 'Turn off' })).toBeVisible();

	// --- Create a worker token; it is shown once
	await page.getByPlaceholder('Worker name, e.g. Home PC').fill('Test worker');
	await page.getByRole('button', { name: 'Create worker token' }).click();
	const tokenText = await page.locator('#workers .token code').textContent();
	const token = tokenText?.trim() ?? '';
	expect(token).toMatch(/^vew_/);

	// --- Upload page links to Import once a plugin is on
	await page.goto('/upload');
	await page.getByRole('link', { name: 'Import from a link' }).click();
	await expect(page.getByRole('heading', { name: 'Import' })).toBeVisible();
	await expect(page.getByText('You are responsible for what you import')).toBeVisible();

	// --- The form explains links it can't take, then queues a good one
	const input = page.getByLabel('Paste a link');
	await input.fill('https://example.com/song.mp3');
	await expect(page.getByText('No enabled plugin handles links from that site')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Import' })).toBeDisabled();
	await input.fill('https://youtu.be/E2eTest0001?si=share');
	await expect(page.getByText('YouTube (yt-dlp): YouTube E2eTest0001')).toBeVisible();
	await page.getByRole('button', { name: 'Import' }).click();
	const job = page.locator('.jobs li', { hasText: 'E2eTest0001' });
	await expect(job).toContainText('Waiting');
	await page.screenshot({ path: 'test-results/import-queued.png', fullPage: true });

	// --- The worker picks it up; the page updates by itself
	const run = runWorker(baseURL!, token);
	expect(run.status, run.stdout + run.stderr).toBe(0);
	expect(run.stdout + run.stderr).not.toContain(token);
	await expect(job).toContainText('Done', { timeout: 15_000 });
	await page.screenshot({ path: 'test-results/import-done.png', fullPage: true });

	await job.getByRole('link', { name: 'Library' }).click();
	const row = page.locator('main li', { hasText: 'Fake Song' });
	await expect(row).toContainText('Fake Artist');
	await row.getByRole('button', { name: 'Play Fake Song' }).click();
	await expect.poll(() => page.evaluate(() => !document.querySelector('audio')!.paused)).toBe(true);
});

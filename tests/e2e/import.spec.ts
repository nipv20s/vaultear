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

test('owner imports a playlist: picks songs, keeps the order, downloads nothing twice', async ({ page, baseURL }) => {
	test.setTimeout(120_000);
	await signInOwner(page);
	await page.goto('/admin');
	await page.getByPlaceholder('Worker name, e.g. Home PC').fill('Playlist worker');
	await page.getByRole('button', { name: 'Create worker token' }).click();
	const token = (await page.locator('#workers .token code').textContent())!.trim();
	const work = () => {
		const run = runWorker(baseURL!, token);
		expect(run.status, run.stdout + run.stderr).toBe(0);
		return run.stdout;
	};

	// --- A video imported before is recognised by its id, without a download
	await page.goto('/import');
	const input = page.getByLabel('Paste a link');
	const importButton = page.getByRole('button', { name: 'Import', exact: true });
	await input.fill('https://youtu.be/E2eTest0001');
	await importButton.click();
	await expect(page.locator('.jobs li', { hasText: 'Already in your library' })).toContainText('Done');

	// --- A video opened from a playlist offers the whole playlist
	await input.fill('https://www.youtube.com/watch?v=listSong001&list=PLfakeplaylist0001');
	await page.getByRole('button', { name: 'Import the whole playlist instead' }).click();
	await expect(input).toHaveValue('https://www.youtube.com/playlist?list=PLfakeplaylist0001');
	await importButton.click();
	await expect(page.locator('.jobs li', { hasText: 'PLfakeplaylist0001' })).toContainText('Waiting');
	expect(work()).toContain('found 5 songs');

	// --- The songs are listed: known ones marked, look-alikes left unticked
	const picker = page.locator('.picker');
	await expect(picker.getByRole('heading', { name: 'Pick songs to import' })).toBeVisible({ timeout: 15_000 });
	await expect(picker.getByLabel('Playlist name')).toHaveValue('Fake Mix');
	await expect(picker.getByRole('checkbox', { name: /Already in your library/ })).toBeChecked();
	const lookalike = picker.getByRole('checkbox', { name: /You may already have this: Fake Song · Fake Artist/ });
	await expect(lookalike).not.toBeChecked();
	await expect(picker.getByText('4 of 5 songs picked')).toBeVisible();
	await expect(picker.getByText("1 more video can't be listed here")).toBeVisible();
	await page.screenshot({ path: 'test-results/playlist-pick.png', fullPage: true });
	await picker.getByRole('button', { name: 'Import 3 songs' }).click();

	// --- One card for the whole playlist; the known song is there at once
	const group = page.locator('.jobs .group', { hasText: 'Fake Mix' });
	await expect(group.getByRole('status')).toContainText('1 of 4 songs ready');
	work();
	work();
	work();
	await expect(group.getByRole('status')).toContainText('3 of 4 songs ready · 1 failed', { timeout: 15_000 });
	await group.getByText('What failed').click();
	await expect(group.getByText('Video unavailable')).toBeVisible();
	await page.screenshot({ path: 'test-results/playlist-import.png', fullPage: true });

	// --- Playlist order is the original's, whatever order the files arrived in
	await group.getByRole('link', { name: 'Open' }).click();
	await expect(page.getByRole('heading', { name: 'Fake Mix' })).toBeVisible();
	await expect(page.locator('main li .title')).toHaveText(['First Pick', 'Fake Song', 'Second Pick']);

	// --- Importing it again downloads nothing that is already here
	await page.goto('/import');
	await input.fill('https://www.youtube.com/playlist?list=PLfakeplaylist0001');
	await importButton.click();
	await expect(page.locator('.jobs li', { hasText: 'PLfakeplaylist0001' })).toContainText('Waiting');
	work();
	await expect(picker.getByRole('checkbox', { name: /Already in your library/ })).toHaveCount(3, { timeout: 15_000 });
	await picker.getByRole('checkbox', { name: /Broken Pick/ }).uncheck();
	await picker.getByLabel('Playlist name').fill('Fake Mix again');
	await picker.getByRole('button', { name: 'Create playlist' }).click();
	const again = page.locator('.jobs .group', { hasText: 'Fake Mix again' });
	await expect(again.getByRole('status')).toContainText('3 of 3 songs ready');

	// --- Deleting a playlist that imports still point at works
	await again.getByRole('link', { name: 'Open' }).click();
	page.once('dialog', (d) => d.accept());
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Playlists', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: /Fake Mix again/ })).toHaveCount(0);
});

import { expect, test, type Page } from '@playwright/test';
import { signInOwner, wav } from './helpers';

const row = (page: Page, title: string) => page.locator('main li', { hasText: title });

async function openMenu(page: Page, title: string) {
	await row(page, title).getByRole('button', { name: `More options for ${title}` }).click();
	const sheet = page.getByRole('dialog');
	await expect(sheet).toBeVisible();
	return sheet;
}

test('playlists: add from the track menu, reorder, edit info, smart rules', async ({ page }) => {
	await signInOwner(page);

	// --- Two tracks to work with
	await page.goto('/upload');
	await page.locator('input[type=file]').setInputFiles([
		{ name: 'Band A - Alpha Tune.wav', mimeType: 'audio/wav', buffer: wav(3) },
		{ name: 'Band A - Beta Tune.wav', mimeType: 'audio/wav', buffer: wav(2) }
	]);
	await expect(page.getByText('Added', { exact: true })).toHaveCount(2, { timeout: 20_000 });

	// --- Add Alpha to a new playlist from its menu
	await page.goto('/');
	let sheet = await openMenu(page, 'Alpha Tune');
	await sheet.getByRole('button', { name: 'Add to playlist' }).click();
	await sheet.getByPlaceholder('New playlist name').fill('Road Mix');
	await sheet.getByRole('button', { name: 'Create' }).click();
	await expect(sheet.getByRole('status')).toHaveText('Added to Road Mix');
	await page.screenshot({ path: 'test-results/menu-sheet.png' });
	await sheet.getByRole('button', { name: 'Close' }).click();
	await expect(sheet).toBeHidden();

	// --- Add Beta to the existing playlist, then give it a genre
	sheet = await openMenu(page, 'Beta Tune');
	await sheet.getByRole('button', { name: 'Add to playlist' }).click();
	await sheet.getByRole('button', { name: 'Road Mix' }).click();
	await expect(sheet.getByRole('status')).toHaveText('Added to Road Mix');
	await sheet.getByRole('button', { name: 'Close' }).click();

	sheet = await openMenu(page, 'Beta Tune');
	await sheet.getByRole('button', { name: 'Edit info' }).click();
	await sheet.getByLabel('Genre').fill('hip hop');
	await sheet.getByLabel('Year').fill('1994');
	await sheet.getByRole('button', { name: 'Save' }).click();
	await expect(sheet).toBeHidden();

	// --- Playlist page: order, reorder, play
	await page.getByRole('navigation').first().getByRole('link', { name: 'Playlists' }).click();
	await page.getByRole('link', { name: /Road Mix/ }).click();
	await expect(page.getByRole('heading', { name: 'Road Mix' })).toBeVisible();
	const titles = page.locator('main li .title');
	await expect(titles).toHaveText(['Alpha Tune', 'Beta Tune']);

	sheet = await openMenu(page, 'Beta Tune');
	await sheet.getByRole('button', { name: 'Move up' }).click();
	await expect(titles).toHaveText(['Beta Tune', 'Alpha Tune']);
	await page.reload();
	await expect(titles).toHaveText(['Beta Tune', 'Alpha Tune']);

	await page.getByRole('button', { name: 'Play all' }).click();
	await expect.poll(() => page.evaluate(() => !document.querySelector('audio')!.paused)).toBe(true);

	// --- Smart playlist: the edited, normalised genre is what the rule matches
	await page.goto('/playlists');
	await page.getByRole('button', { name: 'New smart' }).click();
	await page.getByLabel('Smart playlist name').fill('Nineties Rap');
	await page.getByLabel('Rule 1 value').fill('Hip-Hop');
	await page.getByRole('button', { name: 'Add rule' }).click();
	await page.getByLabel('Rule 2 field').selectOption('year');
	await expect(page.getByLabel('Rule 2 from')).toHaveValue('1990');
	await page.getByRole('button', { name: 'Create' }).click();

	await expect(page.getByRole('heading', { name: 'Nineties Rap' })).toBeVisible();
	await expect(page.getByText('Genre is Hip-Hop and Year between 1990–1999')).toBeVisible();
	await expect(titles).toHaveText(['Beta Tune']);
	await page.screenshot({ path: 'test-results/smart-playlist.png', fullPage: true });

	// --- Remove from playlist leaves the track in the library
	await page.goto('/playlists');
	await page.screenshot({ path: 'test-results/playlists.png', fullPage: true });
	await page.getByRole('link', { name: /Road Mix/ }).click();
	sheet = await openMenu(page, 'Alpha Tune');
	await sheet.getByRole('button', { name: 'Remove from this playlist' }).click();
	await expect(titles).toHaveText(['Beta Tune']);
	await page.goto('/');
	await expect(row(page, 'Alpha Tune')).toBeVisible();
});

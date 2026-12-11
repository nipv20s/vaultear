import { expect, test } from '@playwright/test';
import { signInOwner, wav } from './helpers';

test('the Admin usage panel reflects uploads and the storage budget', async ({ page }) => {
	await signInOwner(page);

	await page.goto('/admin');
	const panel = page.locator('section', { has: page.getByRole('heading', { name: 'Usage' }) });
	const tracks = panel.locator('div', { has: page.getByText('Tracks', { exact: true }) }).locator('dd');
	const before = Number((await tracks.innerText()).split('·')[0].trim());

	await page.goto('/upload');
	await page.locator('input[type=file]').setInputFiles({ name: 'Usage Artist - Budget Song.wav', mimeType: 'audio/wav', buffer: wav(6) });
	await expect(page.getByText('Added', { exact: true })).toBeVisible({ timeout: 20_000 });

	await page.goto('/admin');
	await expect(tracks).toContainText(String(before + 1));
	await expect(panel.getByText(/of 1(\.0)? MB/)).toBeVisible();
	await expect(panel.getByRole('meter', { name: 'Storage used' })).toBeVisible();
	await expect(panel.getByText(/Uploads in \w+/)).toBeVisible();
	await panel.screenshot({ path: process.env.USAGE_SHOT ?? 'test-results/usage-panel.png' });
});

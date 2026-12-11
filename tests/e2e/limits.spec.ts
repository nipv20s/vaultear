import { expect, test } from '@playwright/test';
import { signInOwner, wav } from './helpers';

test('song-sized uploads work, while other routes refuse large bodies', async ({ page, request }) => {
	await signInOwner(page);

	// About 1.6 MB: over the Node adapter's 512 KB default, which once broke every real upload.
	await page.goto('/upload');
	await page.locator('input[type=file]').setInputFiles({ name: 'Limits Artist - Long Song.wav', mimeType: 'audio/wav', buffer: wav(200) });
	await expect(page.getByText('Added', { exact: true })).toBeVisible({ timeout: 30_000 });

	// The public login form must not accept a large body.
	const big = await request.post('/login', {
		headers: { Origin: new URL(page.url()).origin },
		form: { email: 'x@example.com', password: 'p'.repeat(2 * 1024 * 1024) }
	});
	expect(big.status()).toBe(413);
});

import { request as httpRequest } from 'node:http';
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

/** Sends a chunked request, which has no Content-Length: what Vercel and some proxies pass on. */
function chunked(url: string, method: string, headers: Record<string, string>, bytes: number) {
	return new Promise<number>((resolve, reject) => {
		const req = httpRequest(url, { method, headers: { ...headers, 'Transfer-Encoding': 'chunked' } }, (res) => {
			res.resume();
			resolve(res.statusCode ?? 0);
		});
		req.on('error', reject);
		if (bytes) req.write(Buffer.alloc(bytes, 'a'));
		req.end();
	});
}

test('requests without a Content-Length are measured, not refused', async ({ baseURL }) => {
	const headers = { Origin: baseURL!, 'Content-Type': 'application/json' };
	const id = '00000000-0000-7000-8000-000000000000';
	// Signed out, so 401 means the request got past the size check. It once got 411, which broke
	// finishing an upload, deleting tracks and every other empty-bodied call on Vercel.
	expect(await chunked(`${baseURL}/api/uploads/${id}/complete`, 'POST', headers, 0)).toBe(401);
	expect(await chunked(`${baseURL}/api/tracks/${id}`, 'DELETE', headers, 0)).toBe(401);
	expect(await chunked(`${baseURL}/api/uploads`, 'POST', headers, 2 * 1024 * 1024)).toBe(413);
});

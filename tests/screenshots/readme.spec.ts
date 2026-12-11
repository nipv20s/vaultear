import { randomUUID } from 'node:crypto';
import { createClient } from '@libsql/client';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { SETUP_TOKEN, wav } from '../e2e/helpers';

// Every artist, album and title here is invented. The audio is a generated tone.
const CATALOGUE = [
	['Lumen Arcade', 'Afterglow Drive', 'Night Circuit', 'synthwave', 2021, 224, 11],
	['Lumen Arcade', 'Chrome Horizon', 'Night Circuit', 'synthwave', 2021, 251, 8],
	['Lumen Arcade', 'Static Hearts', 'Signal Bloom', 'synthwave', 2023, 198, 6],
	['Saltwater Static', 'Low Tide Letters', 'Harbor Songs', 'indie rock', 2019, 236, 9],
	['Saltwater Static', 'Gull Weather', 'Harbor Songs', 'indie rock', 2019, 183, 4],
	['Juniper Vale', 'Paper Lanterns', 'Slow Rooms', 'lofi', 2022, 162, 12],
	['Juniper Vale', 'Rain on Tin', 'Slow Rooms', 'lo-fi', 2022, 171, 7],
	['Juniper Vale', 'Sunday Kettle', 'Window Light', 'chillhop', 2024, 154, 5],
	['Velvet Transit', 'Midnight Ferry', 'Blue Platform', 'jazz', 2018, 262, 6],
	['Velvet Transit', 'Last Train Waltz', 'Blue Platform', 'smooth jazz', 2018, 245, 3],
	['Oro Bloom', 'Marigold', 'Gold Leaf', 'hip hop', 2020, 201, 10],
	['Oro Bloom', 'Corner Store Gospel', 'Gold Leaf', 'Rap', 2020, 189, 2],
	['Quiet Satellites', 'Orbit Lullaby', 'Small Planets', 'ambient', 2023, 248, 4],
	['Quiet Satellites', 'Signal Lost', 'Small Planets', 'chillout', 2023, 233, 1]
] as const;

const OWNER = { name: 'Sam Rivera', email: 'sam@example.com', password: 'correct-horse-battery-staple' };
const SHOTS = '.github/screenshots';
const DESKTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: 'dark' as const };
const PHONE = { ...devices['Pixel 7'], colorScheme: 'dark' as const };

test('README screenshots', async ({ browser, baseURL }) => {
	const desk = await signedIn(browser, DESKTOP, true);
	await seed(desk, baseURL!);

	// Desktop: library with a track playing, playlists with suggestions, most played.
	await desk.goto('/');
	await play(desk, 'Afterglow Drive', 84);
	await settle(desk);
	await desk.screenshot({ path: `${SHOTS}/library.png` });
	await desk.goto('/playlists');
	await expect(desk.getByText('Suggested', { exact: false }).first()).toBeVisible();
	await settle(desk);
	await desk.screenshot({ path: `${SHOTS}/playlists.png` });
	await desk.goto('/most-played');
	await settle(desk);
	await desk.screenshot({ path: `${SHOTS}/most-played.png` });

	// Phone: library, a playlist and the most-played chart, each with the mini player.
	const phone = await signedIn(browser, PHONE, false);
	await phone.goto('/');
	await play(phone, 'Paper Lanterns', 51);
	await settle(phone);
	await phone.screenshot({ path: `${SHOTS}/phone-library.png` });
	await phone.goto('/playlists');
	await phone.getByRole('link', { name: /Late Night Drive/ }).first().click();
	await expect(phone.getByRole('heading', { name: 'Late Night Drive' })).toBeVisible();
	await settle(phone);
	await phone.screenshot({ path: `${SHOTS}/phone-playlist.png` });
	await phone.goto('/most-played');
	await settle(phone);
	await phone.screenshot({ path: `${SHOTS}/phone-most-played.png` });
});

async function signedIn(browser: Browser, options: Parameters<Browser['newContext']>[0], create: boolean): Promise<Page> {
	const page = await (await browser.newContext(options)).newPage();
	if (create) {
		await page.goto('/setup');
		await page.getByLabel('Setup token').fill(SETUP_TOKEN);
		await page.getByLabel('Your name').fill(OWNER.name);
		await page.getByLabel('Email').fill(OWNER.email);
		await page.getByLabel('Password').fill(OWNER.password);
		await page.getByRole('button', { name: 'Create owner account' }).click();
	} else {
		await page.goto('/login');
		await page.getByLabel('Email').fill(OWNER.email);
		await page.getByLabel('Password').fill(OWNER.password);
		await page.getByRole('button', { name: 'Sign in' }).click();
	}
	await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
	return page;
}

/** Starts a track, jumps into it and lets the player settle, so the seek bar shows progress. */
async function play(page: Page, title: string, atSeconds: number) {
	await page.getByRole('button', { name: `Play ${title}` }).first().click();
	await page.waitForFunction(() => {
		const a = document.querySelector('audio');
		return !!a && a.readyState >= 1 && !a.paused;
	});
	await page.evaluate((t) => {
		document.querySelector('audio')!.currentTime = t;
	}, atSeconds);
	await page.evaluate(() => window.scrollTo(0, 0));
	await settle(page);
}

/** Moves the pointer off the page, so no row shows a hover highlight, and lets layout settle. */
async function settle(page: Page) {
	await page.mouse.move(0, 0);
	await page.waitForTimeout(600);
}

async function seed(page: Page, base: string) {
	await page.goto('/upload');
	await page.locator('input[type=file]').setInputFiles(
		CATALOGUE.map(([artist, title, , , , seconds]) => ({
			name: `${artist} - ${title}.wav`,
			mimeType: 'audio/wav',
			buffer: wav(seconds)
		}))
	);
	await expect(page.getByText(`${CATALOGUE.length} of ${CATALOGUE.length} added`)).toBeVisible({ timeout: 120_000 });

	const db = createClient({ url: 'file:./data/screens/vaultear.db' });
	const rows = (await db.execute('select t.id, m.title, t.duration_ms from tracks t join track_meta m on m.track_id = t.id')).rows;
	db.close();
	const byTitle = new Map(rows.map((r) => [String(r.title), { id: String(r.id), ms: Number(r.duration_ms) }]));

	const headers = { Origin: base };
	const now = Date.now();
	const evening = new Set(['Lumen Arcade', 'Velvet Transit', 'Quiet Satellites']);
	for (const [artist, title, album, genre, year, , plays] of CATALOGUE) {
		const t = byTitle.get(title)!;
		const res = await page.request.patch(`/api/tracks/${t.id}`, { headers, data: { meta: { album, genre, year } } });
		expect(res.ok()).toBeTruthy();
		for (let i = 0; i < plays; i++) {
			// Two listening moods, each its own sessions: evening (synthwave, jazz, ambient) and
			// daytime (lo-fi, indie, hip-hop). Twelve sessions each, inside the 7 days the API accepts.
			const session = now - (i + 1) * 12 * 3600_000 - (evening.has(artist) ? 0 : 6 * 3600_000);
			const startedAt = session - CATALOGUE.findIndex((c) => c[1] === title) * 4 * 60_000;
			const r = await page.request.post('/api/plays', {
				headers,
				data: { id: randomUUID(), trackId: t.id, listenedMs: t.ms, startedAt }
			});
			expect(r.ok()).toBeTruthy();
		}
	}

	const ids = (...titles: string[]) => titles.map((x) => byTitle.get(x)!.id);
	for (const data of [
		{ kind: 'manual', name: 'Late Night Drive', trackIds: ids('Afterglow Drive', 'Midnight Ferry', 'Chrome Horizon', 'Last Train Waltz', 'Static Hearts', 'Signal Lost') },
		{ kind: 'manual', name: 'Focus', trackIds: ids('Orbit Lullaby', 'Rain on Tin', 'Paper Lanterns', 'Signal Lost') },
		{ kind: 'smart', name: 'Lo-fi mornings', rules: { match: 'all', rules: [{ field: 'genre', op: 'is', value: 'Lo-Fi' }], sort: 'plays', limit: 50 } }
	]) {
		const r = await page.request.post('/api/playlists', { headers, data });
		expect(r.ok(), await r.text()).toBeTruthy();
	}
}

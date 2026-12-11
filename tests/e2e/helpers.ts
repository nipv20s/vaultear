import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

export const SETUP_TOKEN = readFileSync('.env', 'utf8').match(/^SETUP_TOKEN=(.+)$/m)?.[1]?.trim() ?? '';
export const OWNER = { name: 'Owner', email: 'owner@example.com', password: 'correct-horse-battery' };

/** A short, valid WAV (8 kHz mono 8-bit), so the test needs no fixture files. */
export function wav(seconds: number): Buffer {
	const n = 8000 * seconds;
	const b = Buffer.alloc(44 + n);
	for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(40 * Math.sin((i / 8000) * 2 * Math.PI * 440));
	b.write('RIFF', 0);
	b.writeUInt32LE(36 + n, 4);
	b.write('WAVE', 8);
	b.write('fmt ', 12);
	b.writeUInt32LE(16, 16);
	b.writeUInt16LE(1, 20);
	b.writeUInt16LE(1, 22);
	b.writeUInt32LE(8000, 24);
	b.writeUInt32LE(8000, 28);
	b.writeUInt16LE(1, 32);
	b.writeUInt16LE(8, 34);
	b.write('data', 36);
	b.writeUInt32LE(n, 40);
	return b;
}

/** Signs in as the owner, creating the account first if this is a fresh database. */
export async function signInOwner(page: Page) {
	const res = await page.goto('/setup');
	if (res?.status() === 200) {
		expect(SETUP_TOKEN, 'SETUP_TOKEN must be set in .env').not.toBe('');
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
}

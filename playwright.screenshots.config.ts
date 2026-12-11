import { defineConfig } from '@playwright/test';

const PORT = 4174;
const BASE = `http://localhost:${PORT}`;

/**
 * Regenerates the README screenshots in .github/screenshots from a throwaway instance
 * filled with made-up music. Run `npm run build` first, then `npm run screenshots`.
 */
export default defineConfig({
	testDir: 'tests/screenshots',
	timeout: 180_000,
	workers: 1,
	reporter: [['list']],
	use: { baseURL: BASE, channel: process.env.PW_CHANNEL ?? 'msedge', colorScheme: 'dark' },
	webServer: {
		command:
			"node -e \"require('fs').rmSync('data/screens',{recursive:true,force:true})\" && node --env-file=.env scripts/migrate.js && node --env-file=.env scripts/serve.js",
		url: `${BASE}/login`,
		reuseExistingServer: false,
		timeout: 60_000,
		env: {
			PORT: String(PORT),
			ORIGIN: BASE,
			DATABASE_URL: 'file:./data/screens/vaultear.db',
			STORAGE_DRIVER: 'local',
			LOCAL_STORAGE_DIR: './data/screens/blobs',
			STORAGE_BUDGET_MB: '10240'
		}
	}
});

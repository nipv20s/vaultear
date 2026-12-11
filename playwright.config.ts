import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const BASE = `http://localhost:${PORT}`;

/**
 * End-to-end tests against the production build, on a throwaway database.
 * Run `npm run build` first. Uses installed Microsoft Edge (or set PW_CHANNEL=chrome).
 */
export default defineConfig({
	testDir: 'tests/e2e',
	timeout: 60_000,
	fullyParallel: false,
	workers: 1,
	reporter: [['list']],
	use: {
		baseURL: BASE,
		channel: process.env.PW_CHANNEL ?? 'msedge',
		trace: 'retain-on-failure'
	},
	projects: [{ name: 'mobile', use: { ...devices['Pixel 7'], channel: process.env.PW_CHANNEL ?? 'msedge' } }],
	webServer: {
		command:
			"node -e \"require('fs').rmSync('data/e2e',{recursive:true,force:true})\" && node --env-file=.env scripts/migrate.js && node --env-file=.env scripts/serve.js",
		url: `${BASE}/login`,
		reuseExistingServer: false,
		timeout: 60_000,
		env: {
			PORT: String(PORT),
			ORIGIN: BASE,
			DATABASE_URL: 'file:./data/e2e/vaultear.db',
			STORAGE_DRIVER: 'local',
			LOCAL_STORAGE_DIR: './data/e2e/blobs',
			// 1 MB, so the Usage meter shows a visible share after a few test uploads.
			STORAGE_BUDGET_MB: '1'
		}
	}
});

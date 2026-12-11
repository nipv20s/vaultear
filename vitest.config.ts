import { defineConfig } from 'vitest/config';

/**
 * Unit tests cover plain modules (rules, parsers, URL checks), so they run without
 * the SvelteKit plugin; code that needs $app/* is covered by the smoke and browser tests.
 * Run them with `npm test` (scripts/test.js), which avoids a Windows drive-letter issue.
 */
export default defineConfig({
	test: {
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
});

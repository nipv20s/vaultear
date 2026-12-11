// Runs Vitest from a working directory whose Windows drive letter is upper case.
// Started from "d:\..." instead of "D:\...", Vitest 5 loads itself twice and every
// test file fails with "failed to find the current suite". Elsewhere this is a no-op.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const upper = (path) => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const cwd = upper(process.cwd());
const cli = upper(fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url)));
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(result.status ?? 1);

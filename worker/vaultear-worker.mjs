#!/usr/bin/env node
// VaultEar companion worker. Runs import plugins the app can't (yt-dlp) on a machine
// you control, and uploads results through the app's normal upload checks.
//
//   VAULTEAR_URL=https://music.example.com VAULTEAR_WORKER_TOKEN=vew_... node worker/vaultear-worker.mjs
//
// See worker/README.md for every setting.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { checkAppUrl, mimeForFile, redact, YT_LIST_SOURCE } from './lib.mjs';
import { hasFfmpeg, listPlaylist, probe, runYtdlp } from './ytdlp.mjs';

const VERSION = 'vaultear-worker/1.1';
const env = process.env;

const app = checkAppUrl(env.VAULTEAR_URL ?? '', env.ALLOW_INSECURE_HTTP === '1');
const token = env.VAULTEAR_WORKER_TOKEN ?? '';
if (app.error) fail(app.error);
if (!token.startsWith('vew_')) fail('Set VAULTEAR_WORKER_TOKEN to the token from VaultEar → Admin → Workers');

// A bare name is looked up on PATH; anything path-like is made absolute, because
// yt-dlp runs inside each job's own directory.
const ytdlpBin = /[\\/]/.test(env.YTDLP_PATH ?? '') ? resolve(env.YTDLP_PATH) : env.YTDLP_PATH || 'yt-dlp';
const pollMs = Math.max(5, Number(env.POLL_SECONDS) || 15) * 1000;
const workRoot = env.WORK_DIR || join(tmpdir(), 'vaultear-worker');
const once = env.ONCE === '1';
let extraArgs = [];
try {
	extraArgs = env.YTDLP_EXTRA_ARGS ? JSON.parse(env.YTDLP_EXTRA_ARGS) : [];
	if (!Array.isArray(extraArgs) || !extraArgs.every((a) => typeof a === 'string')) throw new Error();
} catch {
	fail('YTDLP_EXTRA_ARGS must be a JSON array of strings, e.g. ["--js-runtimes","node"]');
}

const ytdlpVersion = probe(ytdlpBin);
const ffmpeg = hasFfmpeg();
const plugins = ytdlpVersion ? ['ytdlp'] : [];
const secrets = [token, workRoot, env.YTDLP_COOKIES];

function fail(message) {
	console.error(`vaultear-worker: ${message}`);
	process.exit(1);
}
const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class HttpError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

async function call(path, body) {
	const res = await fetch(app.url + path, {
		method: 'POST',
		headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(body ?? {}),
		signal: AbortSignal.timeout(60_000)
	});
	const out = await res.json().catch(() => ({}));
	if (!res.ok) throw new HttpError(res.status, out?.message ?? `HTTP ${res.status}`);
	return out;
}

async function sha256File(path) {
	return createHash('sha256').update(await readFile(path)).digest('hex');
}

async function runJob(job, limits) {
	const dir = join(workRoot, job.id);
	await rm(dir, { recursive: true, force: true });
	await mkdir(dir, { recursive: true });
	const cancel = new AbortController();
	let lastReport = 0;

	// Heartbeat: keeps the job ours, and learns about cancellation within a few seconds.
	const report = async (progress, force = false) => {
		if (!force && Date.now() - lastReport < 5000) return;
		lastReport = Date.now();
		try {
			await call(`/api/worker/jobs/${job.id}/progress`, { progress });
		} catch (e) {
			if (e.status === 409 || e.status === 404) cancel.abort();
		}
	};

	try {
		if (job.plugin !== 'ytdlp') throw new Error(`This worker cannot run "${job.plugin}"`);
		if (YT_LIST_SOURCE.test(job.source)) {
			await report('Reading the playlist', true);
			const list = await listPlaylist({
				source: job.source,
				dir,
				bin: ytdlpBin,
				cookies: env.YTDLP_COOKIES || null,
				extraArgs,
				signal: cancel.signal
			});
			await call(`/api/worker/jobs/${job.id}/playlist`, list);
			log(`job ${job.id}: found ${list.entries.length} songs, waiting for a choice in VaultEar`);
			return;
		}
		await report('Downloading', true);
		const { file, meta } = await runYtdlp({
			source: job.source,
			dir,
			maxBytes: limits.maxUploadBytes,
			bin: ytdlpBin,
			ffmpeg,
			cookies: env.YTDLP_COOKIES || null,
			extraArgs,
			signal: cancel.signal,
			onProgress: (pct) => report(`Downloading ${Math.round(pct)}%`)
		});

		const mime = mimeForFile(file);
		if (!mime) throw new Error(`Unsupported audio format: ${basename(file)}`);
		const size = (await stat(file)).size;
		if (size > limits.maxUploadBytes) throw new Error('The audio is larger than the upload limit');
		await report('Uploading', true);
		const approval = await call(`/api/worker/jobs/${job.id}/upload`, {
			filename: basename(file).slice(0, 255),
			size,
			mime,
			sha256: await sha256File(file),
			meta
		});
		if (approval.duplicate) {
			log(`job ${job.id}: already in the library`);
			return;
		}
		const put = await fetch(new URL(approval.uploadUrl, app.url), {
			method: 'PUT',
			headers: approval.headers,
			body: await readFile(file),
			signal: AbortSignal.timeout(10 * 60_000)
		});
		if (!put.ok) throw new Error(`Storage refused the upload (HTTP ${put.status})`);
		await call(`/api/worker/jobs/${job.id}/complete`);
		log(`job ${job.id}: imported "${meta.title}"`);
	} catch (e) {
		if (cancel.signal.aborted) {
			log(`job ${job.id}: cancelled`);
			return;
		}
		const message = redact(e?.message ?? e, secrets);
		log(`job ${job.id}: failed: ${message}`);
		// A rejected upload already failed the job on the server; reporting again is harmless.
		await call(`/api/worker/jobs/${job.id}/fail`, { error: message }).catch(() => {});
	} finally {
		await rm(dir, { recursive: true, force: true }).catch(() => {});
	}
}

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
	process.on(sig, () => {
		if (stopping) process.exit(1);
		stopping = true;
		log('stopping after the current job (press again to quit now)');
	});
}

log(`${VERSION} → ${app.url}`);
log(ytdlpVersion ? `yt-dlp ${ytdlpVersion}${ffmpeg ? ', ffmpeg found' : ', no ffmpeg (metadata will not be embedded)'}` : `yt-dlp not found at "${ytdlpBin}": no plugins available`);
if (!plugins.length) log('waiting anyway, so the app shows this worker as online');

let backoff = pollMs;
while (!stopping) {
	try {
		const { job, limits } = await call('/api/worker/claim', { plugins, lists: true, version: [VERSION, ytdlpVersion && `yt-dlp ${ytdlpVersion}`].filter(Boolean).join(', ').slice(0, 100) });
		backoff = pollMs;
		if (job) {
			log(`job ${job.id}: ${job.plugin} ${job.source}`);
			await runJob(job, limits);
			if (once) break;
			continue;
		}
		if (once) break;
	} catch (e) {
		if (e.status === 401) fail('The app rejected the worker token (revoked or mistyped)');
		log(`cannot reach VaultEar: ${redact(e?.message ?? e, secrets)}`);
		backoff = Math.min(backoff * 2, 5 * 60_000);
		if (once) process.exit(1);
	}
	await sleep(backoff);
}

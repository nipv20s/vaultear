// yt-dlp plugin: saves the audio of one YouTube video.
import { spawn, spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { metaFromInfo, parseProgress, playlistFromInfo, YT_LIST_SOURCE, YT_SOURCE } from './lib.mjs';

const TIMEOUT_MS = 30 * 60_000;
const LIST_TIMEOUT_MS = 5 * 60_000;
/** The app takes at most this many songs from one playlist. */
const MAX_PLAYLIST = 100;

/** Runs yt-dlp itself, or a .mjs stand-in through Node (used by the tests). */
function command(bin, args) {
	return /\.m?js$/.test(bin) ? [process.execPath, [bin, ...args]] : [bin, args];
}

export function probe(bin) {
	const [cmd, args] = command(bin, ['--version']);
	const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20_000, shell: false });
	return r.status === 0 ? r.stdout.trim().split('\n')[0] : null;
}

export function hasFfmpeg() {
	const r = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 20_000, shell: false });
	return r.status === 0;
}

/** Runs yt-dlp without a shell, feeding its output to `onLine`. Throws its own error message on failure. */
async function exec(bin, args, { cwd, signal, timeoutMs, onLine }) {
	const [cmd, finalArgs] = command(bin, args);
	const child = spawn(cmd, finalArgs, { cwd, shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
	let timedOut = false;
	const kill = () => child.kill('SIGTERM');
	signal?.addEventListener('abort', kill, { once: true });
	const timer = setTimeout(() => {
		timedOut = true;
		kill();
	}, timeoutMs);

	let stderr = '';
	let buffered = '';
	child.stdout.setEncoding('utf8');
	child.stdout.on('data', (chunk) => {
		buffered += chunk;
		const lines = buffered.split(/\r?\n/);
		buffered = lines.pop() ?? '';
		lines.forEach(onLine);
	});
	child.stderr.setEncoding('utf8');
	child.stderr.on('data', (chunk) => {
		stderr = (stderr + chunk).slice(-4000);
	});

	const code = await new Promise((resolve, reject) => {
		child.on('error', reject);
		child.on('close', resolve);
	}).finally(() => {
		clearTimeout(timer);
		signal?.removeEventListener('abort', kill);
	});
	if (buffered.trim()) onLine(buffered);
	if (signal?.aborted) throw new Error('Cancelled');
	if (timedOut) throw new Error('yt-dlp took too long');
	if (code !== 0) {
		const reason = stderr.split('\n').filter((l) => l.includes('ERROR')).pop() ?? stderr;
		throw new Error(reason.replace(/^ERROR:\s*/, '').trim() || `yt-dlp exited with code ${code}`);
	}
}

/** Reads a playlist's songs without downloading any of them. */
export async function listPlaylist({ source, dir, bin, cookies, extraArgs, signal }) {
	if (!YT_LIST_SOURCE.test(source)) throw new Error('Refusing an unexpected source URL');
	const args = ['--flat-playlist', '--playlist-end', String(MAX_PLAYLIST), '--dump-single-json'];
	if (cookies) args.push('--cookies', cookies);
	args.push(...extraArgs, '--', source);
	let json = '';
	await exec(bin, args, {
		cwd: dir,
		signal,
		timeoutMs: LIST_TIMEOUT_MS,
		onLine: (line) => {
			if (line.startsWith('{')) json = line;
		}
	});
	if (!json) throw new Error('yt-dlp returned no playlist');
	return playlistFromInfo(JSON.parse(json), MAX_PLAYLIST);
}

/**
 * Downloads to `dir` and returns the audio file plus track details.
 * yt-dlp runs with an argument list (never a shell), the URL comes after "--",
 * and the URL itself is re-checked against the one shape the app produces.
 */
export async function runYtdlp({ source, dir, maxBytes, bin, ffmpeg, cookies, extraArgs, onProgress, signal }) {
	if (!YT_SOURCE.test(source)) throw new Error('Refusing an unexpected source URL');

	const args = [
		'--no-playlist',
		'--newline',
		'--progress-template',
		'download:%(progress._percent_str)s',
		// AAC in M4A plays everywhere, iPhones included; fall back to whatever is best.
		'-f',
		'bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]/bestaudio',
		'--max-filesize',
		String(maxBytes),
		'--write-info-json',
		'--no-write-comments',
		'--no-mtime',
		'-o',
		join(dir, '%(id)s.%(ext)s'),
		'--print',
		'after_move:filepath',
		'--no-simulate'
	];
	if (ffmpeg) args.push('--embed-metadata');
	if (cookies) args.push('--cookies', cookies);
	args.push(...extraArgs, '--', source);

	let lastPath = null;
	await exec(bin, args, {
		cwd: dir,
		signal,
		timeoutMs: TIMEOUT_MS,
		onLine: (line) => {
			const pct = parseProgress(line);
			if (pct !== null) onProgress?.(pct);
			else if (line.trim() && !line.startsWith('[')) lastPath = line.trim();
		}
	});

	// Trust only files inside our own job directory.
	const names = await readdir(dir);
	const file = lastPath && names.includes(lastPath.split(/[\\/]/).pop()) ? join(dir, lastPath.split(/[\\/]/).pop()) : null;
	const audio = file ?? names.filter((n) => !n.endsWith('.json') && !n.endsWith('.part')).map((n) => join(dir, n))[0];
	if (!audio) throw new Error('yt-dlp finished without producing an audio file (over the size limit?)');

	const infoName = names.find((n) => n.endsWith('.info.json'));
	const info = infoName ? JSON.parse(await readFile(join(dir, infoName), 'utf8')) : {};
	return { file: audio, meta: metaFromInfo(info) };
}

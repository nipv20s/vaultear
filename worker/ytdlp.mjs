// yt-dlp plugin: saves the audio of one YouTube video.
import { spawn, spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { metaFromInfo, parseProgress, YT_SOURCE } from './lib.mjs';

const TIMEOUT_MS = 30 * 60_000;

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

	const [cmd, finalArgs] = command(bin, args);
	const child = spawn(cmd, finalArgs, { cwd: dir, shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
	const kill = () => child.kill('SIGTERM');
	signal?.addEventListener('abort', kill, { once: true });
	const timer = setTimeout(kill, TIMEOUT_MS);

	let lastPath = null;
	let stderr = '';
	let buffered = '';
	child.stdout.setEncoding('utf8');
	child.stdout.on('data', (chunk) => {
		buffered += chunk;
		const lines = buffered.split(/\r?\n/);
		buffered = lines.pop() ?? '';
		for (const line of lines) {
			const pct = parseProgress(line);
			if (pct !== null) onProgress?.(pct);
			else if (line.trim() && !line.startsWith('[')) lastPath = line.trim();
		}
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
	if (buffered.trim() && parseProgress(buffered) === null) lastPath = buffered.trim();
	if (signal?.aborted) throw new Error('Cancelled');
	if (code !== 0) {
		const reason = stderr.split('\n').filter((l) => l.includes('ERROR')).pop() ?? stderr;
		throw new Error(reason.replace(/^ERROR:\s*/, '').trim() || `yt-dlp exited with code ${code}`);
	}

	// Trust only files inside our own job directory.
	const names = await readdir(dir);
	const file = lastPath && names.includes(lastPath.split(/[\\/]/).pop()) ? join(dir, lastPath.split(/[\\/]/).pop()) : null;
	const audio = file ?? names.filter((n) => !n.endsWith('.json') && !n.endsWith('.part')).map((n) => join(dir, n))[0];
	if (!audio) throw new Error('yt-dlp finished without producing an audio file (over the size limit?)');

	const infoName = names.find((n) => n.endsWith('.info.json'));
	const info = infoName ? JSON.parse(await readFile(join(dir, infoName), 'utf8')) : {};
	return { file: audio, meta: metaFromInfo(info) };
}

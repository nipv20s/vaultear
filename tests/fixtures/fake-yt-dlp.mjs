// Test stand-in for yt-dlp: same arguments, but writes a generated WAV and an info
// JSON instead of contacting YouTube. Video id "unavailabl1" fails like a removed video.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
if (args[0] === '--version') {
	console.log('2099.01.01 (fake)');
	process.exit(0);
}

const url = args[args.indexOf('--') + 1];
if (args.includes('--flat-playlist')) {
	const entry = (id, title, duration) => ({ id, title, uploader: 'Fake Artist - Topic', duration });
	console.log(
		JSON.stringify({
			title: 'Fake Mix',
			playlist_count: 6,
			entries: [
				entry('listSong001', 'First Pick', 3),
				entry('E2eTest0001', 'Fake Artist - Fake Song (Official Video)', 3),
				entry('unavailabl1', 'Broken Pick', 3),
				entry('lookalike01', 'Fake Song', 3),
				entry('listSong002', 'Second Pick', 3),
				entry('privatevid1', '[Private video]', null)
			]
		})
	);
	process.exit(0);
}
const id = new URL(url).searchParams.get('v');
const template = args[args.indexOf('-o') + 1];
if (args.includes('--no-playlist') === false || !template) {
	console.error('ERROR: fake yt-dlp expected --no-playlist and -o');
	process.exit(2);
}
if (id === 'unavailabl1') {
	console.error('ERROR: [youtube] unavailabl1: Video unavailable. This video has been removed by the uploader');
	process.exit(1);
}

const titles = { listSong001: 'First Pick', listSong002: 'Second Pick' };
const seconds = 3;
// Each video sounds different, so the files aren't exact copies of each other.
const hz = 200 + [...id].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 997, 0);
const n = 8000 * seconds;
const b = Buffer.alloc(44 + n);
for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(40 * Math.sin((i / 8000) * 2 * Math.PI * hz));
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

const dir = template.slice(0, template.lastIndexOf('%(id)s'));
const file = join(dir, `${id}.wav`);
for (const p of [12.5, 57, 100]) console.log(`download: ${p}%`);
writeFileSync(file, b);
writeFileSync(
	join(dir, `${id}.info.json`),
	JSON.stringify({ id, title: titles[id] ?? 'Fake Artist - Fake Song (Official Video)', uploader: 'Fake Artist - Topic', duration: seconds })
);
console.log(file);

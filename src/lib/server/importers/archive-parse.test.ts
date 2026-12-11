import { expect, test } from 'vitest';
import { downloadUrl, isArchiveHost, parseArchiveItem } from './archive-parse';

const item = {
	metadata: { identifier: 'demo', title: 'Live at the Hall', creator: 'The Band', date: '1977-05-08', subject: 'Rock; Live' },
	files: [
		{ name: 'd1t01.flac', source: 'original', format: 'Flac', size: '30000000', title: 'Opener', track: '1' },
		{ name: 'd1t01.mp3', source: 'derivative', format: 'VBR MP3', size: '9000000', title: 'Opener', track: '1' },
		{ name: 'd1t01.ogg', source: 'derivative', format: 'Ogg Vorbis', size: '7000000', title: 'Opener', track: '1' },
		{ name: 'd1t02.flac', source: 'original', format: 'Flac', size: '40000000', title: 'Second Song', track: '2/12' },
		{ name: 'huge.flac', source: 'original', size: '999000000' },
		{ name: 'cover.jpg', size: '20000' },
		{ name: '../escape.mp3', size: '100' },
		{ name: 'demo_meta.xml', size: '900' }
	]
};

test('archive: one playable copy per recording, item details as fallback', () => {
	const { files, skipped } = parseArchiveItem(item, null, 200 * 1024 * 1024);
	expect(files.map((f) => f.name)).toEqual(['d1t01.mp3', 'd1t02.flac']);
	expect(files[0]).toMatchObject({ mime: 'audio/mpeg', title: 'Opener', artist: 'The Band', album: 'Live at the Hall', trackNo: 1, year: 1977, genre: 'Rock' });
	expect(files[1].trackNo).toBe(2);
	expect(skipped).toBe(1); // huge.flac is over the size cap
});

test('archive: bitrate copies are one recording; numeric titles and lengths', () => {
	const librivox = {
		metadata: { title: 'Third Epistle of John', creator: 'ASV' },
		files: [
			{ name: '3_john_01_asv.mp3', source: 'original', size: '2214190', length: '138.38', title: '1', track: '1' },
			{ name: '3_john_01_asv.ogg', source: 'derivative', size: '1033914', length: '137.67' },
			{ name: '3_john_01_asv_64kb.mp3', source: 'derivative', size: '1106882', length: '02:18', title: '1' }
		]
	};
	const { files } = parseArchiveItem(librivox, null, 1e9);
	expect(files.map((f) => f.name)).toEqual(['3_john_01_asv.mp3']);
	expect(files[0]).toMatchObject({ title: 'Third Epistle of John 1', durationMs: 138380 });
	const only64 = parseArchiveItem({ files: [librivox.files[2]] }, null, 1e9).files[0];
	expect(only64.durationMs).toBe(138000);
});

test('archive: a named file imports just that file', () => {
	expect(parseArchiveItem(item, 'd1t01.ogg', 1e9).files.map((f) => f.name)).toEqual(['d1t01.ogg']);
	expect(parseArchiveItem(item, 'missing.mp3', 1e9).files).toEqual([]);
	expect(parseArchiveItem(null, null, 1e9).files).toEqual([]);
});

test('archive: only archive.org hosts over https, files encoded per segment', () => {
	expect(isArchiveHost(new URL('https://ia800300.us.archive.org/1/items/x/a.mp3'))).toBe(true);
	expect(isArchiveHost(new URL('https://archive.org/download/x'))).toBe(true);
	expect(isArchiveHost(new URL('http://archive.org/x'))).toBe(false);
	expect(isArchiveHost(new URL('https://archive.org.evil.example/x'))).toBe(false);
	expect(isArchiveHost(new URL('https://evilarchive.org/x'))).toBe(false);
	expect(downloadUrl('my item', 'disc 1/01 #1?.mp3')).toBe('https://archive.org/download/my%20item/disc%201/01%20%231%3F.mp3');
});

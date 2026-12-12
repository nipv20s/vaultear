import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAppUrl, metaFromInfo, mimeForFile, parseProgress, playlistFromInfo, redact, YT_LIST_SOURCE, YT_SOURCE } from './lib.mjs';

test('metaFromInfo: YouTube Music fields win', () => {
	const m = metaFromInfo({ track: 'Song', artist: 'Band', album: 'LP', release_year: 1999, duration: 201.4, title: 'Band - Song (Official Video)' });
	assert.deepEqual(
		{ title: m.title, artist: m.artist, album: m.album, year: m.year, durationMs: m.durationMs },
		{ title: 'Song', artist: 'Band', album: 'LP', year: 1999, durationMs: 201400 }
	);
});

test('metaFromInfo: "Artist - Title (Official Video)" is split and cleaned', () => {
	const m = metaFromInfo({ title: 'Some Artist - Great Tune (Official Music Video) [HD]', uploader: 'SomeArtistVEVO' });
	assert.equal(m.artist, 'Some Artist');
	assert.equal(m.title, 'Great Tune');
});

test('metaFromInfo: "- Topic" channels give the artist', () => {
	const m = metaFromInfo({ title: 'Quiet Piece', uploader: 'Pianist Name - Topic' });
	assert.equal(m.artist, 'Pianist Name');
	assert.equal(m.title, 'Quiet Piece');
	assert.equal(metaFromInfo({}).title, 'Untitled');
});

test('helpers: mime, progress, redaction, URL checks', () => {
	assert.equal(mimeForFile('/tmp/x/abc.m4a'), 'audio/mp4');
	assert.equal(mimeForFile('abc.exe'), null);
	assert.equal(parseProgress('download:  42.5%'), 42.5);
	assert.equal(parseProgress('[youtube] Extracting'), null);
	assert.equal(redact('failed with vew_secret at C:\\Users\\me\\tmp', ['vew_secret', 'C:\\Users\\me']), 'failed with [redacted] at [redacted]\\tmp');
	assert.ok(YT_SOURCE.test('https://www.youtube.com/watch?v=dQw4w9WgXcQ'));
	assert.ok(!YT_SOURCE.test('https://www.youtube.com/watch?v=dQw4w9WgXcQ&x=1'));
	assert.ok(!YT_SOURCE.test('https://www.youtube.com/watch?v=--exec=calc'));
	assert.equal(checkAppUrl('https://music.example.com/x').url, 'https://music.example.com');
	assert.ok(checkAppUrl('http://192.168.1.5:3000').error);
	assert.equal(checkAppUrl('http://192.168.1.5:3000', true).url, 'http://192.168.1.5:3000');
	assert.equal(checkAppUrl('http://localhost:3000').url, 'http://localhost:3000');
});

test('playlistFromInfo: keeps playable songs in order and counts the rest', () => {
	const p = playlistFromInfo(
		{
			title: 'Mix tape',
			playlist_count: 8,
			entries: [
				{ id: 'aaaaaaaaaaa', title: 'Band - One (Official Video)', channel: 'BandVEVO', duration: 100 },
				{ id: 'bbbbbbbbbbb', title: '[Private video]' },
				{ id: 'ccccccccccc', title: '[Deleted video]' },
				{ id: 'ddddddddddd', title: 'Soon', live_status: 'is_upcoming' },
				{ id: 'aaaaaaaaaaa', title: 'One again' },
				{ id: '--exec=calc', title: 'fits the id alphabet? no' },
				{ id: 'eeeeeeeeeee', title: 'Two', uploader: 'Duo - Topic', duration: null },
				{ id: 'fffffffffff', title: 'Three' }
			]
		},
		2
	);
	assert.deepEqual(p, {
		title: 'Mix tape',
		entries: [
			{ id: 'aaaaaaaaaaa', title: 'One', artist: 'Band', durationMs: 100000 },
			{ id: 'eeeeeeeeeee', title: 'Two', artist: 'Duo', durationMs: null }
		],
		omitted: 6
	});
	assert.deepEqual(playlistFromInfo({}, 100), { title: null, entries: [], omitted: 0 });
	assert.ok(YT_LIST_SOURCE.test('https://www.youtube.com/playlist?list=PL6B3937A5D230E335'));
	assert.ok(!YT_LIST_SOURCE.test('https://www.youtube.com/playlist?list=PL6B3937A5D230E335&x=1'));
});

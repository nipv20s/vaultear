import { expect, test } from 'vitest';
import { familyMatches, isCountedPlay, mimeFor, parseFilename, playThreshold, plural, sniffAudio } from './media';

const bytes = (...parts: (string | number[])[]) =>
	new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

test('sniffAudio: detects common containers', () => {
	expect(sniffAudio(bytes([0, 0, 0, 0x20], 'ftypM4A '))).toBe('mp4');
	expect(sniffAudio(bytes('OggS', [0, 2]))).toBe('ogg');
	expect(sniffAudio(bytes('fLaC', [0, 0, 0, 0x22]))).toBe('flac');
	expect(sniffAudio(bytes('RIFF', [0, 0, 0, 0], 'WAVEfmt '))).toBe('wav');
	expect(sniffAudio(bytes([0x1a, 0x45, 0xdf, 0xa3]))).toBe('webm');
});

test('sniffAudio: detects raw MPEG and ADTS frames', () => {
	expect(sniffAudio(bytes([0xff, 0xfb, 0x90, 0x00]))).toBe('mp3');
	expect(sniffAudio(bytes([0xff, 0xf1, 0x50, 0x80]))).toBe('aac');
});

test('sniffAudio: looks past an ID3 tag', () => {
	const id3 = bytes('ID3', [4, 0, 0, 0, 0, 0, 4], [1, 2, 3, 4]);
	expect(sniffAudio(new Uint8Array([...id3, 0xff, 0xfb, 0x90, 0]))).toBe('mp3');
	expect(sniffAudio(new Uint8Array([...id3, ...bytes('fLaC')]))).toBe('flac');
});

test('sniffAudio: rejects non-audio content', () => {
	expect(sniffAudio(bytes('<!DOCTYPE html>'))).toBeNull();
	expect(sniffAudio(bytes('MZ', [0x90, 0]))).toBeNull();
	expect(sniffAudio(bytes('%PDF-1.7'))).toBeNull();
	expect(sniffAudio(new Uint8Array())).toBeNull();
});

test('familyMatches: requires the declared type to match the bytes', () => {
	expect(familyMatches('audio/flac', 'flac')).toBe(true);
	expect(familyMatches('audio/mpeg', 'ogg')).toBe(false);
	expect(familyMatches('audio/mpeg', null)).toBe(false);
	expect(familyMatches('audio/aac', 'mp4')).toBe(true);
});

test('play counting: uses 30 seconds or half the track, whichever is shorter', () => {
	expect(playThreshold(240_000)).toBe(30_000);
	expect(playThreshold(40_000)).toBe(20_000);
	expect(playThreshold(null)).toBe(30_000);
	expect(isCountedPlay(29_999, 240_000)).toBe(false);
	expect(isCountedPlay(30_000, 240_000)).toBe(true);
	expect(isCountedPlay(20_000, 40_000)).toBe(true);
});

test('helpers: falls back to the extension for MIME type', () => {
	expect(mimeFor({ name: 'a.FLAC', type: '' })).toBe('audio/flac');
	expect(mimeFor({ name: 'a.exe', type: 'application/octet-stream' })).toBeNull();
});

test('helpers: parses "Artist - Title" filenames', () => {
	expect(parseFilename('03 - Nina Simone - Feeling Good.mp3')).toEqual({ artist: 'Nina Simone', title: 'Feeling Good' });
	expect(parseFilename('untitled_demo.wav')).toEqual({ artist: null, title: 'untitled demo' });
});

test('plural: one is singular, everything else plural', () => {
	expect(plural(1, 'track')).toBe('1 track');
	expect(plural(0, 'track')).toBe('0 tracks');
	expect(plural(12, 'play')).toBe('12 plays');
});

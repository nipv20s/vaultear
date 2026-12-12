import { expect, test } from 'vitest';
import { likelySame, titleKey } from './dupes';

const song = (title: string, artist: string | null, seconds: number | null) => ({ title, artist, durationMs: seconds && seconds * 1000 });

test('duplicates: the same song under slightly different names is spotted', () => {
	expect(likelySame(song('Café Song', 'Band', 200), song('cafe song (Official Video)', 'Band', 205))).toBe(true);
	expect(likelySame(song('Tune (feat. Guest)', 'Band', 200), song('Tune', 'Band, Guest', 200))).toBe(true);
	expect(likelySame(song('Tune', null, 200), song('Tune', 'Band', null))).toBe(true);
	// Uploaded by a label's channel, but the very same length.
	expect(likelySame(song('Tune', 'Some Records', 200), song('Tune', 'Band', 201))).toBe(true);
	expect(likelySame(song('夜に駆ける', 'YOASOBI', 260), song('夜に駆ける', 'YOASOBI', 261))).toBe(true);
});

test('duplicates: other versions and other songs are not', () => {
	expect(likelySame(song('Tune (Remix)', 'Band', 200), song('Tune', 'Band', 200))).toBe(false);
	expect(likelySame(song('Tune (Live)', 'Band', 200), song('Tune', 'Band', 200))).toBe(false);
	expect(likelySame(song('Tune', 'Band', 200), song('Tune', 'Band', 260))).toBe(false);
	expect(likelySame(song('Intro', 'Band', 60), song('Intro', 'Other', 65))).toBe(false);
	expect(likelySame(song('夜に駆ける', null, 200), song('群青', null, 200))).toBe(false);
	expect(likelySame(song('???', null, 200), song('!!!', null, 200))).toBe(false);
	expect(titleKey('(Audio)')).toBe('audio');
});

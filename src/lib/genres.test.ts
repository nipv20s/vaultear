import { expect, test } from 'vitest';
import { canonicalGenre, normalizeGenre } from './genres';

test('genres: aliases resolve to one canonical name', () => {
	for (const v of ['Hip Hop', 'hip-hop', 'HIPHOP', 'Rap', 'Hip-Hop/Rap']) expect(normalizeGenre(v)).toBe('Hip-Hop');
	for (const v of ['R&B', 'rnb', 'R and B', 'Rhythm & Blues']) expect(normalizeGenre(v)).toBe('R&B');
	for (const v of ['Drum & Bass', 'drum n bass', "Drum'n'Bass", 'DnB']) expect(normalizeGenre(v)).toBe('Drum & Bass');
	expect(normalizeGenre('lofi')).toBe('Lo-Fi');
	expect(normalizeGenre('Reggaetón')).toBe('Reggaeton');
});

test('genres: multi-genre fields take the first known genre', () => {
	expect(normalizeGenre('Seen Live; Indie Rock; Pop')).toBe('Indie');
	expect(normalizeGenre('Rock, Pop')).toBe('Rock');
});

test('genres: unknown genres are kept, tidied', () => {
	expect(normalizeGenre('  vaporwave  ')).toBe('Vaporwave');
	expect(normalizeGenre('city pop')).toBe('City Pop');
});

test('genres: empty and numeric ID3v1 genres give null', () => {
	expect(normalizeGenre('')).toBeNull();
	expect(normalizeGenre(null)).toBeNull();
	expect(normalizeGenre('(17)')).toBeNull();
	expect(canonicalGenre('seen live')).toBeNull();
});

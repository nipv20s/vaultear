import { expect, test } from 'vitest';
import { matchKey, mbQuery, parseLastFmTopTags, parseMusicBrainz } from './parse';

const MBID = 'b1a9c0e9-d987-4042-ae91-78d6a3267d69';

// Shape of https://musicbrainz.org/ws/2/recording?query=…&fmt=json, trimmed.
const search = {
	recordings: [
		{
			id: 'aaaaaaaa-0000-0000-0000-000000000000',
			score: 100,
			title: 'Feeling Good',
			'artist-credit': [{ name: 'Some Cover Band' }],
			releases: [{ title: 'Covers', date: '2010' }]
		},
		{
			id: MBID,
			score: 98,
			title: 'Feeling Good (Remastered)',
			'first-release-date': '1965-06',
			'artist-credit': [{ name: 'Nina Simone' }],
			releases: [
				{ title: 'Greatest Hits', date: '1990', 'release-group': { 'primary-type': 'Album', 'secondary-types': ['Compilation'] } },
				{ title: 'Feeling Good', date: '1965-05', 'release-group': { 'primary-type': 'Single' } },
				{ title: 'I Put a Spell on You', date: '1965-06', 'release-group': { 'primary-type': 'Album' } }
			],
			tags: [
				{ name: 'female vocalists', count: 9 },
				{ name: 'jazz', count: 7 },
				{ name: 'soul', count: 3 }
			]
		},
		{ id: 'bbbbbbbb-0000-0000-0000-000000000000', score: 60, title: 'Feeling Good', 'artist-credit': [{ name: 'Nina Simone' }] }
	]
};

test('musicbrainz: picks the confident exact match by the right artist', () => {
	expect(parseMusicBrainz(search, 'Nina Simone', 'Feeling Good')).toEqual({
		mbid: MBID,
		album: 'I Put a Spell on You',
		year: 1965,
		genre: 'Jazz'
	});
});

test('musicbrainz: no match means no fill', () => {
	expect(parseMusicBrainz(search, 'Nina Simone', 'Sinnerman')).toBeNull();
	expect(parseMusicBrainz(search, 'Muse', 'Feeling Good')).toBeNull();
	expect(parseMusicBrainz({ error: 'rate limited' }, 'a', 'b')).toBeNull();
	expect(parseMusicBrainz(null, 'a', 'b')).toBeNull();
});

test('lastfm: first real genre among top tags', () => {
	const json = {
		toptags: {
			tag: [
				{ name: 'seen live', count: 100 },
				{ name: 'favorites', count: 80 },
				{ name: 'Hip Hop', count: 60 },
				{ name: 'rap', count: 50 }
			]
		}
	};
	expect(parseLastFmTopTags(json)).toBe('Hip-Hop');
	expect(parseLastFmTopTags({ error: 6, message: 'The artist you supplied could not be found' })).toBeNull();
	expect(parseLastFmTopTags({ toptags: { tag: [{ name: 'jazz', count: 1 }] } })).toBeNull();
});

test('helpers: match keys and escaped queries', () => {
	expect(matchKey('Hey Jude - Remastered 2015')).toBe(matchKey('Hey Jude'));
	expect(matchKey('Rock & Roll (Live)')).toBe(matchKey('rock and roll'));
	expect(mbQuery('AC/DC', 'T.N.T. "live"')).toBe('recording:"T.N.T. \\"live\\"" AND artist:"AC\\/DC"');
});

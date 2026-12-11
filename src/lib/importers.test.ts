import { expect, test } from 'vitest';
import { parseArchiveSource, parseImportUrl } from './importers';

const ok = (url: string) => {
	const r = parseImportUrl(url);
	if ('error' in r) throw new Error(`${url}: ${r.error}`);
	return r;
};
const err = (url: string, enabled?: Parameters<typeof parseImportUrl>[1]) => {
	const r = parseImportUrl(url, enabled);
	expect('error' in r, url).toBe(true);
};

test('plugins: YouTube links of every shape become one canonical URL', () => {
	const want = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
	for (const u of [
		'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
		'https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=abc&list=RDAMVM',
		'https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ',
		'https://youtu.be/dQw4w9WgXcQ?t=42',
		'https://www.youtube.com/shorts/dQw4w9WgXcQ',
		'  https://YOUTUBE.com/watch?v=dQw4w9WgXcQ  '
	]) {
		expect(ok(u)).toMatchObject({ plugin: 'ytdlp', source: want });
	}
});

test('plugins: hostile or foreign links are refused', () => {
	err('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ'); // look-alike host
	err('https://evil.example/?u=https://youtube.com/watch?v=dQw4w9WgXcQ');
	err('https://user:pw@www.youtube.com/watch?v=dQw4w9WgXcQ'); // credentials
	err('https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ'); // port
	err('https://www.youtube.com/watch?v=--exec=calc'); // argument injection
	err('https://www.youtube.com/watch?v=dQw4w9WgXcQ;rm'); // not 11 safe chars
	err('https://www.youtube.com/playlist?list=PL123'); // playlists not yet
	err('file:///etc/passwd');
	err('javascript:alert(1)');
	err('http://169.254.169.254/latest/meta-data');
	err('not a url');
	err('https://www.youtube.com/watch?v=dQw4w9WgXcQ', ['archive']); // plugin off
});

test('plugins: archive.org items and files', () => {
	expect(ok('https://archive.org/details/gd1977-05-08.sbd')).toMatchObject({ plugin: 'archive', source: 'archive:gd1977-05-08.sbd' });
	expect(ok('https://archive.org/details/some_item/01%20Track%20One.mp3')).toMatchObject({
		source: 'archive:some_item/01 Track One.mp3'
	});
	err('https://archive.org/details/item/../../etc/passwd');
	// The URL parser resolves encoded dot segments first, so this lands on a different item, never outside one.
	expect(ok('https://archive.org/details/item/%2e%2e/secret').source).toBe('archive:secret');
	err('https://archive.org/details/item/a%2F..%2F..%2Fx'); // encoded slashes cannot smuggle a traversal
	err('https://archive.org/search?query=x');
	err('https://ia800300.us.archive.org/details/item'); // only the main host is accepted as input
	expect(parseArchiveSource('archive:item/disc 1/02.flac')).toEqual({ id: 'item', file: 'disc 1/02.flac' });
	expect(parseArchiveSource('archive:item/../x')).toBeNull();
	expect(parseArchiveSource('https://archive.org/x')).toBeNull();
});

import { describe, expect, it } from 'vitest';
import { bodyTooLarge } from './body-limit.ts';

/** A POST whose body is a stream, so it carries no Content-Length (as on Vercel). */
function streamed(chunks: number[]) {
	let pulled = 0;
	const body = new ReadableStream<Uint8Array>({
		pull(c) {
			if (pulled === chunks.length) c.close();
			else c.enqueue(new Uint8Array(chunks[pulled++]));
		}
	});
	const request = new Request('http://localhost/x', { method: 'POST', body, duplex: 'half' } as RequestInit);
	return { request, pulled: () => pulled };
}

describe('bodyTooLarge', () => {
	it('allows requests without a body', async () => {
		expect(await bodyTooLarge(new Request('http://localhost/x', { method: 'DELETE' }))).toBe(false);
	});
	it('allows an empty body of unknown length, as Vercel sends for empty POST and DELETE calls', async () => {
		const { request } = streamed([]);
		expect(request.body).not.toBeNull();
		expect(request.headers.get('content-length')).toBeNull();
		expect(await bodyTooLarge(request, 100)).toBe(false);
	});
	it('measures a body of unknown length and leaves it readable', async () => {
		const { request } = streamed([40, 60]);
		expect(await bodyTooLarge(request, 100)).toBe(false);
		expect((await request.arrayBuffer()).byteLength).toBe(100);
	});
	it('stops reading a body of unknown length once it passes the limit', async () => {
		const { request, pulled } = streamed(Array(1000).fill(60));
		expect(await bodyTooLarge(request, 100)).toBe(true);
		expect(pulled()).toBeLessThan(10);
	});
	it('trusts a stated length, and refuses a malformed one', async () => {
		const post = (length: string) =>
			new Request('http://localhost/x', { method: 'POST', body: 'hi', headers: { 'content-length': length } });
		expect(await bodyTooLarge(post('100'), 100)).toBe(false);
		expect(await bodyTooLarge(post('101'), 100)).toBe(true);
		expect(await bodyTooLarge(post('abc'), 100)).toBe(true);
	});
});

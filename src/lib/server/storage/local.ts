import { createReadStream } from 'node:fs';
import { mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { hmacHex, safeEqual } from '../crypto';
import { assertKey, type Storage } from './types';

/**
 * Disk storage for development and Docker. It mimics S3's presigned URLs with
 * HMAC-signed links to /api/blob/<key>, served by src/routes/api/blob.
 * Not usable on Vercel, whose filesystem is read-only and per-instance.
 */
export function createLocalStorage(cfg: { dir: string; secret: string }) {
	const root = resolve(cfg.dir);

	function pathFor(key: string): string {
		assertKey(key);
		const full = resolve(root, key);
		if (!full.startsWith(root + sep)) throw new Error('Invalid storage key');
		return full;
	}

	function sign(op: 'get' | 'put', key: string, exp: number, extra = ''): string {
		return hmacHex(cfg.secret, `blob:${op}:${key}:${exp}:${extra}`);
	}

	function signedUrl(op: 'get' | 'put', key: string, expiresIn: number, extra = '', params: Record<string, string> = {}) {
		const exp = Math.floor(Date.now() / 1000) + expiresIn;
		const qs = new URLSearchParams({ ...params, op, exp: String(exp), sig: sign(op, key, exp, extra) });
		return `/api/blob/${key}?${qs}`;
	}

	const storage: Storage = {
		async presignPut(key, { contentType, size, expiresIn }) {
			pathFor(key);
			const url = signedUrl('put', key, expiresIn, `${size}:${contentType}`, { size: String(size), type: contentType });
			return { url, headers: { 'Content-Type': contentType } };
		},
		async presignGet(key, { expiresIn, contentType }) {
			pathFor(key);
			return signedUrl('get', key, expiresIn, contentType, { type: contentType });
		},
		async head(key) {
			try {
				const s = await stat(pathFor(key));
				return { size: s.size };
			} catch {
				return null;
			}
		},
		async readRange(key, start, end) {
			const fh = await open(pathFor(key), 'r');
			try {
				const len = Math.max(0, end - start + 1);
				const buf = Buffer.alloc(len);
				const { bytesRead } = await fh.read(buf, 0, len, start);
				return new Uint8Array(buf.subarray(0, bytesRead));
			} finally {
				await fh.close();
			}
		},
		async put(key, bytes) {
			const path = pathFor(key);
			await mkdir(dirname(path), { recursive: true });
			await writeFile(path, bytes);
		},
		async delete(key) {
			await rm(pathFor(key), { force: true });
		}
	};

	return {
		storage,
		/** Checks a signed URL's query. Returns the approved size and type for PUTs. */
		verify(op: 'get' | 'put', key: string, q: URLSearchParams): { size: number; type: string } | null {
			const exp = Number(q.get('exp'));
			const sig = q.get('sig') ?? '';
			if (q.get('op') !== op || !Number.isInteger(exp) || exp < Date.now() / 1000) return null;
			try {
				assertKey(key);
			} catch {
				return null;
			}
			const size = Number(q.get('size') ?? 0);
			const type = q.get('type') ?? '';
			const extra = op === 'put' ? `${size}:${type}` : type;
			return safeEqual(sig, sign(op, key, exp, extra)) ? { size, type } : null;
		},
		pathFor,
		async ensureDir(key: string) {
			await mkdir(dirname(pathFor(key)), { recursive: true });
		},
		createReadStream
	};
}

export type LocalStorage = ReturnType<typeof createLocalStorage>;

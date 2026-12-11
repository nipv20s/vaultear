import {
	AUTH_SECRET,
	LOCAL_STORAGE_DIR,
	S3_ACCESS_KEY_ID,
	S3_BUCKET,
	S3_ENDPOINT,
	S3_REGION,
	S3_SECRET_ACCESS_KEY,
	STORAGE_DRIVER
} from '$app/env/private';
import { createLocalStorage, type LocalStorage } from './local';
import { createS3Storage } from './s3';
import type { Storage } from './types';

let local: LocalStorage | null = null;
let storage: Storage;

if (STORAGE_DRIVER === 's3') {
	if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
		throw new Error('STORAGE_DRIVER=s3 needs S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY');
	}
	storage = createS3Storage({
		endpoint: S3_ENDPOINT,
		region: S3_REGION,
		bucket: S3_BUCKET,
		accessKeyId: S3_ACCESS_KEY_ID,
		secretAccessKey: S3_SECRET_ACCESS_KEY
	});
} else {
	if (process.env.VERCEL) {
		throw new Error('STORAGE_DRIVER=local cannot work on Vercel. Set STORAGE_DRIVER=s3 and the S3_* variables.');
	}
	local = createLocalStorage({ dir: LOCAL_STORAGE_DIR, secret: AUTH_SECRET });
	storage = local.storage;
}

export { storage };
/** Only set when STORAGE_DRIVER=local; used by the /api/blob route. */
export const localStorage = local;

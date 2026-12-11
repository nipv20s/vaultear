import {
	DeleteObjectCommand,
	GetObjectCommand,
	HeadObjectCommand,
	PutObjectCommand,
	S3Client
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { assertKey, type Storage } from './types';

export function createS3Storage(cfg: {
	endpoint: string;
	region: string;
	bucket: string;
	accessKeyId: string;
	secretAccessKey: string;
}): Storage {
	const client = new S3Client({
		endpoint: cfg.endpoint,
		region: cfg.region,
		credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
		// R2 and MinIO both work with path-style addressing.
		forcePathStyle: true,
		// Otherwise the SDK puts a CRC32 of the (empty) request body into presigned upload URLs,
		// and R2 rejects every real upload as a checksum mismatch. Size is still enforced by
		// the signed content-length, and the server checks the file after upload.
		requestChecksumCalculation: 'WHEN_REQUIRED',
		responseChecksumValidation: 'WHEN_REQUIRED'
	});
	const Bucket = cfg.bucket;

	return {
		async presignPut(key, { contentType, size, expiresIn }) {
			assertKey(key);
			const cmd = new PutObjectCommand({ Bucket, Key: key, ContentType: contentType, ContentLength: size });
			// Signing content-type and content-length means the upload must match what was approved.
			const url = await getSignedUrl(client, cmd, {
				expiresIn,
				signableHeaders: new Set(['content-type', 'content-length'])
			});
			return { url, headers: { 'Content-Type': contentType } };
		},

		async presignGet(key, { expiresIn, contentType }) {
			assertKey(key);
			const cmd = new GetObjectCommand({ Bucket, Key: key, ResponseContentType: contentType });
			return getSignedUrl(client, cmd, { expiresIn });
		},

		async head(key) {
			assertKey(key);
			try {
				const res = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
				return { size: res.ContentLength ?? 0 };
			} catch (err) {
				const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
				if (status === 404) return null;
				throw err;
			}
		},

		async readRange(key, start, end) {
			assertKey(key);
			const res = await client.send(new GetObjectCommand({ Bucket, Key: key, Range: `bytes=${start}-${end}` }));
			return res.Body ? await res.Body.transformToByteArray() : new Uint8Array();
		},

		async put(key, bytes, contentType) {
			assertKey(key);
			await client.send(
				new PutObjectCommand({ Bucket, Key: key, Body: bytes, ContentType: contentType, ContentLength: bytes.byteLength })
			);
		},
		async delete(key) {
			assertKey(key);
			await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
		}
	};
}

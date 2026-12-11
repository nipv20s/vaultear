import { defineEnvVars } from '@sveltejs/kit/env';
import { z } from 'zod';

const optional = z.string().optional();
const int = (fallback: number, min: number, max: number) =>
	z
		.string()
		.optional()
		.transform((v) => (v === undefined || v === '' ? fallback : Number(v)))
		.pipe(z.number().int().min(min).max(max));

/**
 * Every environment variable VaultEar reads. Validated when the app starts,
 * so a missing or malformed value fails fast instead of at first use.
 */
export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'libSQL URL: libsql://… for Turso, or file:./data/vaultear.db locally (the default)',
		schema: optional
	},
	DATABASE_AUTH_TOKEN: { description: 'Turso auth token (not needed for a local file)', schema: optional },
	TURSO_DATABASE_URL: { description: 'Set by the Turso integration on Vercel; used when DATABASE_URL is unset', schema: optional },
	TURSO_AUTH_TOKEN: { description: 'Set by the Turso integration on Vercel; used when DATABASE_AUTH_TOKEN is unset', schema: optional },
	AUTH_SECRET: {
		description: 'At least 32 random characters. Signs local storage URLs and salts IP hashes.',
		schema: z.string().min(32, 'AUTH_SECRET must be at least 32 characters')
	},
	SETUP_TOKEN: {
		description: 'One-time token for /setup, which creates the owner account. Unset it afterwards.',
		schema: z.string().min(16).optional()
	},
	STORAGE_DRIVER: {
		description: '"s3" for R2/MinIO/any S3 API, "local" to store files on disk (not on Vercel)',
		schema: z.enum(['s3', 'local']).default('local')
	},
	LOCAL_STORAGE_DIR: { schema: z.string().default('./data/blobs') },
	S3_ENDPOINT: { description: 'e.g. https://<account>.r2.cloudflarestorage.com', schema: optional },
	S3_REGION: { schema: z.string().default('auto') },
	S3_BUCKET: { schema: optional },
	S3_ACCESS_KEY_ID: { schema: optional },
	S3_SECRET_ACCESS_KEY: { schema: optional },
	MUSICBRAINZ_CONTACT: {
		description:
			'Contact URL or email sent to MusicBrainz in the User-Agent, as their rules require. Set it to turn on metadata fill-in.',
		schema: z.string().trim().min(3).max(200).optional()
	},
	LASTFM_API_KEY: { description: 'Optional Last.fm API key, used to fill in missing genres', schema: optional },
	MAX_MEMBERS: { description: 'Invited members allowed besides the owner', schema: int(6, 1, 50) },
	MAX_UPLOAD_MB: { description: 'Per-file upload cap', schema: int(200, 1, 2048) },
	STORAGE_BUDGET_MB: {
		description: 'Optional storage budget for the whole instance (e.g. 10240 for the R2 free tier). Admin shows usage against it.',
		schema: z
			.string()
			.optional()
			.transform((v) => (v === undefined || v === '' ? null : Number(v)))
			.pipe(z.number().int().min(1).max(100_000_000).nullable())
	},
	DEFAULT_QUOTA_MB: { description: 'Storage quota for new members (owner is unlimited)', schema: int(20480, 100, 10_000_000) }
});

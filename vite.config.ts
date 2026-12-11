import adapterNode from '@sveltejs/adapter-node';
import adapterVercel from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// Vercel sets VERCEL=1 during its builds. Anything else (Docker, local) gets the Node adapter.
const onVercel = process.env.VERCEL === '1' || process.env.ADAPTER === 'vercel';

// Browsers talk to object storage directly (presigned upload, streaming), so its origin
// must be allowed by the CSP. The value is read at build time.
const storageOrigins: string[] = [];
if (process.env.S3_ENDPOINT) {
	try {
		storageOrigins.push(new URL(process.env.S3_ENDPOINT).origin);
	} catch {
		throw new Error('S3_ENDPOINT must be a full URL, e.g. https://<account>.r2.cloudflarestorage.com');
	}
}
// Origins are validated URLs above, so they are valid CSP host sources.
type Directives = NonNullable<NonNullable<NonNullable<Parameters<typeof sveltekit>[0]>['csp']>['directives']>;
type CspSource = NonNullable<Directives['img-src']>[number];
const storage = storageOrigins as CspSource[];

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: onVercel ? adapterVercel() : adapterNode(),
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					// Svelte may set inline style attributes; styles cannot execute code.
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:', 'blob:', ...storage],
					'media-src': ['self', 'blob:', ...storage],
					'connect-src': ['self', ...storage],
					'font-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self'],
					'frame-ancestors': ['none'],
					'worker-src': ['self'],
					'manifest-src': ['self']
				}
			}
		})
	]
});

// Starts the production server (adapter-node build) with an upload-sized body limit.
// Run with: node --env-file-if-exists=.env scripts/serve.js   (npm start also applies migrations first)
//
// The Node adapter rejects request bodies over BODY_SIZE_LIMIT, 512 KB by default. With
// STORAGE_DRIVER=local, audio uploads go through the app (/api/blob), so they need far more.
// That route stops at each upload's approved size, and hooks.server.ts caps every other
// route at 1 MB, so the larger server-wide limit only ever applies to approved uploads.
const maxUploadMb = Number(process.env.MAX_UPLOAD_MB || 200);
process.env.BODY_SIZE_LIMIT ??= `${maxUploadMb + 1}M`;

await import('../build/index.js');

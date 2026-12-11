# Deploy to Vercel

Vercel has no persistent disk, so VaultEar keeps its database on [Turso](https://turso.tech) and its files on [Cloudflare R2](https://developers.cloudflare.com/r2/). All three have free tiers that comfortably cover a small group.

Any S3-compatible storage works in place of R2, such as Backblaze B2 or Amazon S3. R2 is recommended because streaming from it costs nothing.

## 1. Storage (Cloudflare R2)

1. In the Cloudflare dashboard, open **R2** and create a bucket, for example `vaultear`.
   - Keep it **private**. VaultEar hands out short-lived signed links.
   - Use the **Standard** storage class, and a location near your listeners: browsers stream straight from the bucket.
2. Under **Manage API tokens**, create a token with **Object Read & Write**, applied to this bucket only. Copy the access key ID, the secret access key and the S3 endpoint (`https://<account-id>.r2.cloudflarestorage.com`).
3. Under the bucket's **Settings → CORS policy**, allow your site's exact address. Without this, uploads and downloads fail with a network error:

   ```json
   [
     {
       "AllowedOrigins": ["https://your-app.vercel.app"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["content-type", "range"],
       "ExposeHeaders": ["content-length", "content-range", "accept-ranges"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

   Add every address you use, such as a custom domain, to `AllowedOrigins`.

## 2. Project and database

1. Import the repository (or your fork) as a new Vercel project, or use the **Deploy with Vercel** button in the README.
2. Add the **Turso** integration and connect it to the project. It creates a database and sets `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`, which VaultEar reads directly. Leave the connection name empty, so the variables keep those names.
   - Alternatively, create a database at turso.tech and set `DATABASE_URL` and `DATABASE_AUTH_TOKEN` yourself.
   - Keep the database and the Vercel function region (**Settings → Functions**) close together. Every page makes several database round trips.

## 3. Environment variables

In **Settings → Environment Variables**, add the following, for both **Production** and **Preview**:

| Variable | Value |
| --- | --- |
| `AUTH_SECRET` | 32+ random characters (command below) |
| `SETUP_TOKEN` | Another random value. Used once, to create the owner account |
| `STORAGE_DRIVER` | `s3` |
| `S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |
| `S3_REGION` | `auto` |
| `S3_BUCKET` | Your bucket name |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | From the R2 token |
| `DEFAULT_QUOTA_MB` | Optional. For example `1500`, to keep a full group inside R2's 10 GB free tier |
| `STORAGE_BUDGET_MB` | Optional. For example `10240`, to show storage against a budget in Admin |

Generate random values with:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Variables apply to new builds only, so **redeploy** after changing them. `S3_ENDPOINT` is also built into the Content Security Policy.

All settings are listed in [Configuration](configuration.md).

## 4. First run

1. Deploy. The build applies database migrations, then builds the app.
2. Open `https://<your-app>/setup`, enter `SETUP_TOKEN`, and create the owner account. Setup disables itself once an owner exists.
3. Delete `SETUP_TOKEN` from Vercel.
4. Invite people from **Admin → Invites**.

## Keeping an eye on usage

- **Admin → Usage** in VaultEar shows storage, tracks, plays and uploads this month.
- **Cloudflare → R2** shows storage and operations. Add a billing notification to hear about any charge before it arrives.
- **Turso → Usage** shows rows read and written. Rows read grows with library size times page views.
- **Vercel → Usage** and **Logs** show function use and errors. Audio doesn't count toward Vercel bandwidth, because it streams straight from storage.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Build fails with `env_invalid` | A required variable, usually `AUTH_SECRET`, is missing for that environment. |
| Upload fails with "Network error during upload" | The bucket's CORS rule is missing, or its origin doesn't exactly match the address in the browser. |
| Upload fails with "Upload failed (403)" | The R2 token is read-only, or isn't applied to this bucket. |
| "Can't play this track" | Check `S3_ENDPOINT`, then redeploy. The request's error is in Vercel's **Logs**. |

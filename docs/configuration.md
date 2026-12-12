# Configuration

VaultEar is configured with environment variables, set in `.env` locally and in Docker, or in your host's settings. All of them are validated at start-up: a missing or malformed value stops the app with a clear message.

| Variable | Default | Purpose |
| --- | --- | --- |
| `AUTH_SECRET` | *required* | Signs local storage links and keys IP hashes. Changing it signs everyone out. |
| `SETUP_TOKEN` | unset | Enables `/setup` until the owner account exists |
| `DATABASE_URL` | `file:./data/vaultear.db` | libSQL URL (`libsql://…`) or a local SQLite file |
| `DATABASE_AUTH_TOKEN` | unset | Turso auth token |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | unset | Set by the Turso integration on Vercel. Used when the two above are unset. |
| `STORAGE_DRIVER` | `local` | `local` (disk) or `s3` (R2, MinIO, or any S3-compatible API). Vercel needs `s3`. |
| `LOCAL_STORAGE_DIR` | `./data/blobs` | Where `local` stores files |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | `S3_REGION=auto` | Storage settings for `s3` |
| `MAX_MEMBERS` | `6` | Invited people allowed besides the owner |
| `MAX_UPLOAD_MB` | `200` | Largest file that can be uploaded |
| `DEFAULT_QUOTA_MB` | `20480` | Storage quota for new members. The owner is unlimited. |
| `STORAGE_BUDGET_MB` | unset | Storage budget for the whole instance, shown in Admin |
| `MUSICBRAINZ_CONTACT` | unset | A contact URL or email for MusicBrainz. Turns on metadata lookups. |
| `LASTFM_API_KEY` | unset | Fills in missing genres from Last.fm |
| `ORIGIN` | unset | Node and Docker only: the exact public address of the site |

## Metadata lookups and privacy

Lookups stay off until `MUSICBRAINZ_CONTACT` or `LASTFM_API_KEY` is set. Then a **Fill in missing info** button appears on the Playlists page. It sends each track's **artist and title**, and nothing else, to the services you configured, in small batches that respect MusicBrainz's limit of one request per second. Only empty fields are filled: tags from the file and your own edits always win.

`MUSICBRAINZ_CONTACT` is sent in the User-Agent header, as MusicBrainz requires. Use a URL, such as your fork's repository, or an address you're happy for them to see.

## Import plugins

The owner can turn on import plugins in **Admin → Import plugins**, after accepting responsibility for what is imported. Only import content you have the right to download and keep, and follow each site's terms of service. Links are then pasted on the **Import** page.

| Plugin | Runs | Notes |
| --- | --- | --- |
| YouTube (yt-dlp) | On a [companion worker](../worker/README.md) | Single videos and playlists (up to 100 songs, picked before anything downloads) from youtube.com, music.youtube.com and youtu.be. YouTube blocks most datacenter addresses, so run the worker at home. |
| Internet Archive | In the app (works on Vercel) | archive.org items or single files. One playable copy of each recording is chosen. |

The worker is a single, dependency-free Node script. Its token, created in **Admin → Workers**, can only take import jobs and upload their results.

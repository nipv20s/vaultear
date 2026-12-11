# VaultEar

Private, invite-only music streaming for you and a few friends. Upload your own tracks from a phone or a computer, then stream them from any browser. Mobile-first, installable as an app, and deployable to Vercel or your own server.

> **Your content, your responsibility.** VaultEar stores and streams files its users upload. It ships no music. Whoever runs an instance is responsible for what is uploaded to it.

## Status

Phases 1 (core), 2 (offline and installable app), 3 (smart library) and 4 (import plugins) are implemented:

- Owner setup, single-use invite links, roles (owner, admin, member), member cap (default 6)
- Lock mode: pause access for everyone except the owner
- Uploads go straight from the browser to storage through presigned URLs, then are verified server-side (size and file signature)
- Personal libraries, plus tracks shared with the group
- Streaming with seeking (HTTP Range), a player with queue, shuffle and repeat, and lock-screen controls
- Play counting (30 seconds or half the track) and a Most Played chart
- Audit log of logins, invites, member changes and lock toggles
- Installable app (Add to Home Screen) with app icons
- Download tracks for offline playback, with seeking; the app opens without a network
- Plays recorded offline are queued and synced when the connection returns
- Signing out removes downloads and cached pages from the device
- Playlists: manual ones you order yourself, and smart ones that fill from rules (genre, artist, year, BPM, length, play count, when added or last played)
- Built-in Recently added and Recently played lists
- Playlist suggestions from rules, not AI: genres, decades, artists, tempo bands and tracks you play in the same sessions. Each can be added or dismissed, and some guesses will miss.
- Genre names are normalised ("hip hop", "Rap" and "HIPHOP" all become Hip-Hop), so rules and suggestions group them
- Edit a track's title, artist, album, genre and year; your edits are never overwritten
- Optional lookups fill in missing album, year and genre from MusicBrainz and Last.fm

- Import plugins, off by default and for the owner only: **YouTube** through yt-dlp on a companion worker, and **Internet Archive** inside the app

Ideas for later: Jamendo and other import plugins, Subsonic API compatibility for third-party apps, and AcoustID fingerprinting.

## Importing from links

The owner can turn on import plugins in **Admin → Import plugins**. Each requires accepting responsibility for what is imported: only import content you have the right to download and keep, and follow each site's terms of service. Then paste links on the **Import** page (also linked from Upload).

| Plugin | Runs | Notes |
| --- | --- | --- |
| YouTube (yt-dlp) | On a [companion worker](worker/README.md) | Single videos from youtube.com, music.youtube.com and youtu.be. Needs a worker with yt-dlp, ideally at home: YouTube blocks most datacenter IPs. |
| Internet Archive | In the app (works on Vercel) | archive.org items or single files. Picks one playable copy of each recording. |

Pasted links are never used as typed. Each is matched to an exact list of hosts, reduced to an id, and rebuilt in one canonical form; anything else is refused. The archive importer follows redirects by hand and only to archive.org hosts over HTTPS. Every imported file goes through the same size, quota, duplicate and file-signature checks as a normal upload.

The worker is a single dependency-free Node script in [worker/](worker/). Create its token in **Admin → Workers**; the token can only take import jobs and upload their results.

### Metadata lookups and privacy

Lookups are off until you set `MUSICBRAINZ_CONTACT` and/or `LASTFM_API_KEY`. When on, a "Fill in missing info" button appears on the Playlists page for tracks that have never been checked. Pressing it sends each track's **artist and title** (nothing else, no files) to the services you configured. Requests run in small batches and respect MusicBrainz's limit of one request per second. Only empty fields are filled; tags from the file and your own edits always win.

`MUSICBRAINZ_CONTACT` is sent to MusicBrainz in the User-Agent header, as their rules require. Use a URL (such as your fork's repository) or an address you are happy for them to see.

### Offline on iPhone and iPad

Safari may delete website data that has not been used for a while. Add VaultEar to the Home Screen (Share, then **Add to Home Screen**) and open it from there: installed apps keep their downloads.

## Run it locally

Requires Node 22.12 or newer.

```sh
npm install
cp .env.example .env
```

Fill in `.env`:

- `AUTH_SECRET`: generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
- `SETUP_TOKEN`: any random string of 16+ characters

Then:

```sh
npm run db:migrate
npm run dev
```

Open http://localhost:5173, follow the link to **Set up**, and enter your `SETUP_TOKEN` to create the owner account. Setup disables itself once an account exists. You can then remove `SETUP_TOKEN`.

Locally, files are stored on disk in `./data/blobs` and the database is `./data/vaultear.db`.

## Deploy to Vercel

Vercel has no persistent disk, so you need a hosted database and object storage. All three have free tiers.

1. **Database:** create a [Turso](https://turso.tech) database. Note its `libsql://…` URL and an auth token.
2. **Storage:** create a [Cloudflare R2](https://developers.cloudflare.com/r2/) bucket (keep it private) and an API token with read and write access to it. Add a CORS rule to the bucket allowing your app's domain:
   ```json
   [{ "AllowedOrigins": ["https://vaultear.com"], "AllowedMethods": ["GET", "PUT", "HEAD"], "AllowedHeaders": ["content-type", "range"], "ExposeHeaders": ["content-length", "content-range", "accept-ranges"], "MaxAgeSeconds": 3600 }]
   ```
3. **Vercel:** import the repository and set these environment variables:

   | Variable | Value |
   | --- | --- |
   | `AUTH_SECRET` | 32+ random characters |
   | `SETUP_TOKEN` | random string, remove after setup |
   | `DATABASE_URL` | `libsql://…` from Turso (or connect the Turso integration, which sets `TURSO_DATABASE_URL`) |
   | `DATABASE_AUTH_TOKEN` | Turso token (or `TURSO_AUTH_TOKEN` from the integration) |
   | `STORAGE_DRIVER` | `s3` |
   | `S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |
   | `S3_BUCKET` | bucket name |
   | `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | R2 API token credentials |

4. Deploy. Vercel runs `npm run vercel-build`, which applies database migrations and then builds.
5. Open `/setup` on your deployment and create the owner account.

`S3_ENDPOINT` is also read at build time to allow the storage origin in the Content Security Policy, so redeploy after changing it.

## Self-host with Docker

```sh
cp .env.example .env      # set AUTH_SECRET, SETUP_TOKEN, and ORIGIN=https://your.domain
docker compose up -d
```

Data lives in `./data` (database and files). Back it up. `ORIGIN` must be the exact URL people use, or form submissions are rejected. Behind a reverse proxy, set `ADDRESS_HEADER` and `XFF_DEPTH` (see `compose.yaml`) so rate limits see real client IPs.

For the smallest attack surface, run it on a private network such as Tailscale and invite your friends there.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `AUTH_SECRET` | (required) | Signs local storage URLs and salts IP hashes |
| `SETUP_TOKEN` | unset | Enables `/setup` until the owner exists |
| `DATABASE_URL` | `file:./data/vaultear.db` | libSQL URL or local file |
| `DATABASE_AUTH_TOKEN` | unset | Turso token |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | unset | Set by the Turso integration on Vercel; used when the two above are unset |
| `STORAGE_DRIVER` | `local` | `local` (disk) or `s3` (R2, MinIO, any S3 API) |
| `LOCAL_STORAGE_DIR` | `./data/blobs` | Where `local` stores files |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | | For `s3` |
| `MAX_MEMBERS` | `6` | Invited members allowed besides the owner |
| `MAX_UPLOAD_MB` | `200` | Per-file upload cap |
| `DEFAULT_QUOTA_MB` | `20480` | Storage quota for new members (owner is unlimited) |
| `MUSICBRAINZ_CONTACT` | unset | Contact URL or email for MusicBrainz; turns on metadata lookups |
| `LASTFM_API_KEY` | unset | Optional, fills in missing genres from Last.fm |

## Security

The design follows the OWASP Top 10:

- **Access control:** every query is scoped to the signed-in user; tracks are visible only to their owner unless shared; IDs are random UUIDv7s; role checks run on the server.
- **Authentication:** Argon2id password hashes; random 256-bit session and invite tokens stored only as SHA-256 hashes; HttpOnly, Secure, SameSite=Lax cookies; sliding 30-day sessions; login rate limits per IP and per email; equal response timing for unknown emails.
- **Injection and XSS:** parameterized queries (Drizzle), Zod validation on every input, Svelte escaping, and a strict nonce-based Content Security Policy.
- **CSRF:** SvelteKit's origin check for forms, plus an Origin check on every state-changing API call.
- **Uploads:** size and type approved before upload; after upload, the stored size and the file's actual bytes are checked, and anything that is not real audio is deleted. Files are stored under random keys and served with `nosniff`.
- **SSRF and imports:** import links are matched to exact host lists and rebuilt from a validated id; server-side fetches follow redirects only to allowed hosts over HTTPS, with size and time caps. yt-dlp runs with an argument list, never a shell.
- **Worker tokens:** scoped to import jobs, stored as SHA-256 hashes, revocable, rate-limited, and never accepted as a session (and sessions are never accepted as a worker).
- **Headers:** CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and a permissions policy.
- **Logging:** an audit log records security events; IPs are stored as keyed hashes, never in clear text.

Found a vulnerability? Please report it privately rather than opening a public issue.

## Development

```sh
npm run check        # type check
npm test             # unit tests (app and worker)
npm run build && npm run test:e2e   # browser tests (uses installed Microsoft Edge; PW_CHANNEL=chrome for Chrome)
npm run db:generate  # create a migration after editing src/lib/server/db/schema.ts
npm run db:studio    # browse the database
```

Project layout:

```
src/
  env.ts                    environment variables, validated at start-up
  hooks.server.ts           sessions, auth guard, lock mode, CSRF, security headers
  lib/
    media.ts                file signature sniffing, play-count rule (unit tested)
    player.svelte.ts        global playback state
    upload.ts               browser upload flow (tags, hash, presigned PUT)
    offline.svelte.ts       downloads kept in Cache Storage
    playsync.ts             play reports, queued while offline
    genres.ts               genre normalisation (unit tested)
    smart.ts                smart playlist rules, evaluated in memory (unit tested)
    proposer.ts             rule-based playlist suggestions (unit tested)
    importers.ts            import plugins and link validation (unit tested)
  service-worker/           app shell cache, offline pages, downloaded audio with Range support
    components/             Player, TrackList, TrackMenu, RuleEditor, forms, icons
    server/
      auth/                 passwords, sessions, form schemas
      db/                   Drizzle schema and client
      storage/              S3 and local-disk drivers behind one interface
      enrich/               MusicBrainz and Last.fm lookups (parsers unit tested)
      importers/            Internet Archive importer (parser unit tested)
      uploads.ts            the one upload path: approve, then verify (browser, worker and importers)
      imports.ts workers.ts import job queue, worker tokens
      library.ts            visible tracks with the viewer's play stats
      playlists.ts          playlist storage, ordering, suggestions
      ratelimit.ts audit.ts invites.ts settings.ts tracks.ts guards.ts
  routes/
    api/uploads             approve upload, then verify it
    api/tracks/[id]         share, edit, delete, stream
    api/plays               play reports
    api/playlists           create, rename, rules, add/remove/reorder tracks
    api/suggestions         accept or dismiss a suggestion
    api/enrich              one batch of metadata lookups
    api/imports             owner's imports: queue, cancel, retry, run in-app steps
    api/worker              companion worker: claim, progress, upload, complete, fail (bearer token)
    api/blob                local-disk stand-in for presigned URLs
    playlists, playlists/[id], import, admin, upload, most-played, login, setup, invite/[token]
drizzle/                    SQL migrations
tests/e2e/                  Playwright tests (offline flow, playlists, imports)
tests/fixtures/             a yt-dlp stand-in, so worker tests never contact YouTube
worker/                     companion worker (yt-dlp), with its own README and Dockerfile
scripts/                    migrations runner, icon generator
```

## License

AGPL-3.0. If you run a modified VaultEar for other people, share your changes.

# Development

Requires Node.js 22.12 or newer.

```sh
npm install
cp .env.example .env      # set AUTH_SECRET and SETUP_TOKEN
npm run db:migrate
npm run dev               # http://localhost:5173, then follow the link to Set up
```

Locally, the database is `./data/vaultear.db` and files are stored in `./data/blobs`.

| Command | What it does |
| --- | --- |
| `npm run check` | Type check |
| `npm test` | Unit tests for the app and the worker |
| `npm run build && npm run test:e2e` | Browser tests against a production build, in Microsoft Edge (`PW_CHANNEL=chrome` for Chrome) |
| `npm run build && npm run screenshots` | Regenerates the README screenshots from invented music |
| `npm run db:generate` | Create a migration after editing `src/lib/server/db/schema.ts` |
| `npm run db:studio` | Browse the database |

CI runs the type check, unit tests, build and a dependency audit on every push and pull request.

## Architecture

```
Browser (installable PWA)
  ├── app pages and API ─────────► SvelteKit server (Vercel function or Node)
  │                                  ├── Turso / SQLite: users, tracks, plays, playlists
  │                                  └── signs short-lived storage links
  └── audio upload and streaming ─► object storage (R2, S3, MinIO or local disk)

Companion worker (optional, at home) ── polls for import jobs ──► SvelteKit server
```

Audio never passes through the app server on Vercel. Browsers upload and stream directly to storage through presigned links, and the server checks every upload after it lands. With local storage, a signed `/api/blob` route stands in for those links. A service worker caches the app and downloaded tracks for offline use.

Built with SvelteKit and Svelte 5, Drizzle ORM on libSQL, and the AWS S3 SDK, in TypeScript throughout.

## Project layout

```
src/
  env.ts                  environment variables, validated at start-up
  hooks.server.ts         sessions, auth guard, lock mode, CSRF, body limits, security headers
  service-worker/         app shell cache, offline pages, downloaded audio with Range support
  lib/
    media.ts              file signature checks, play-count rule
    genres.ts             genre normalisation
    smart.ts              smart playlist rules
    dupes.ts              spots songs that look like ones already in the library
    proposer.ts           rule-based playlist suggestions
    importers.ts          import plugins and link validation
    upload.ts             browser upload flow
    offline.svelte.ts     downloads kept in Cache Storage
    player.svelte.ts      playback state
    components/           player, track list, track menu, rule editor, icons
    server/
      auth/               passwords, sessions
      db/                 Drizzle schema and client
      storage/            S3 and local-disk drivers behind one interface
      enrich/             MusicBrainz and Last.fm lookups
      importers/          Internet Archive importer
      uploads.ts          the single upload path: approve, then verify
      imports.ts          import job queue
      playlists.ts        playlists, ordering, suggestions
      usage.ts            totals for the Admin usage panel
  routes/                 pages, plus api/* endpoints
drizzle/                  SQL migrations
scripts/                  migrations, server start, icon generator, test launcher
tests/e2e/                Playwright browser tests
tests/screenshots/        README screenshot generator
worker/                   companion worker for yt-dlp, with its own README and Dockerfile
```

## Releasing

1. Run `npm version <new version> --no-git-tag-version`, then commit and push to `main`.
2. Once CI passes, tag that commit and push the tag: `git tag -a v0.1.0 -m v0.1.0 && git push origin v0.1.0`.
3. The release workflow tests the app image and publishes it to the GitHub Container Registry. When it finishes, create the GitHub release from the tag.

## Contributing

Contributions are welcome. For anything larger than a small fix, please open an issue first to discuss it. Run `npm run check`, `npm test` and the browser tests before opening a pull request.

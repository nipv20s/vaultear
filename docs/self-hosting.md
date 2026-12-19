# Self-hosting

VaultEar runs anywhere Node.js 22.12+ or Docker runs: a home server, a Raspberry Pi or a VPS. By default it keeps the database and the audio files on local disk, so nothing else is needed.

## Docker

```sh
git clone https://github.com/nipv20s/vaultear.git
cd vaultear
cp .env.example .env      # set AUTH_SECRET, SETUP_TOKEN and ORIGIN=https://your.domain
docker compose up -d
```

Then open `https://your.domain/setup`, enter `SETUP_TOKEN`, and create the owner account.

- The database and files live in `./data`, so back up that folder.
- `ORIGIN` must be the exact address people use, or form submissions are rejected.
- Behind a reverse proxy, set `ADDRESS_HEADER` and `XFF_DEPTH` (see [compose.yaml](../compose.yaml)), so rate limits see real client addresses.

### Prebuilt image

Each release is also published as an image for Intel/AMD and ARM (such as a Raspberry Pi), so you can skip the build:

```sh
docker run -d --name vaultear --restart unless-stopped -p 3000:3000 \
  --env-file .env -e ORIGIN=https://your.domain \
  -v vaultear-data:/app/data ghcr.io/nipv20s/vaultear:latest
```

It is for local disk storage only (`STORAGE_DRIVER=local`). With S3-compatible storage, build the app yourself with `S3_ENDPOINT` set, because the storage address goes into the Content Security Policy at build time.

### Optional profiles


| Command | Adds |
| --- | --- |
| `docker compose --profile s3 up -d` | A MinIO server, for S3-style storage on your own machine |
| `docker compose --profile worker up -d` | The [YouTube import worker](../worker/README.md), next to the app |

MinIO has no default login. Set `S3_ACCESS_KEY_ID` and a random `S3_SECRET_ACCESS_KEY` of at least 32 characters in `.env` first, or it won't start ([.env.example](../.env.example) has a command to generate one). Its admin console is only reachable from the server itself, at `http://localhost:9001`.

## Without Docker

```sh
npm ci
cp .env.example .env      # set AUTH_SECRET, SETUP_TOKEN and ORIGIN
npm run build
npm start                 # applies migrations, then serves on port 3000
```

`npm start` raises the server's request size limit to fit uploads (`MAX_UPLOAD_MB`). Every route other than the upload endpoint stays capped at 1 MB.

## Private networks

For the smallest attack surface, run VaultEar on a private network such as Tailscale, and invite your friends there. Nothing about the app needs to face the public internet.

## Installing on phones

VaultEar installs as an app from the browser:

- **iPhone and iPad:** open the site in Safari, then **Share → Add to Home Screen**. Open it from the Home Screen: Safari can delete data for websites that haven't been used for a while, but installed apps keep their downloads.
- **Android:** open the site in Chrome, then **⋮ → Install app**.
- **Desktop:** in Chrome or Edge, use the install icon in the address bar.

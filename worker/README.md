# VaultEar companion worker

A small program that runs import plugins the app itself can't, currently **yt-dlp** for YouTube and YouTube Music. Run it on a computer you control, such as your PC, a home server or a Raspberry Pi. It asks your VaultEar for import jobs, downloads the audio, and uploads it through the same checks as a normal upload.

It needs no database access and holds no secrets other than its own token. That token can only take import jobs and upload their results: it can't sign in, read anyone's library or change settings.

> **You are responsible for what you import.** Only import content you have the right to download and keep, and follow each site's terms of service.

## Why a separate worker?

- Vercel (and most serverless hosts) can't run yt-dlp: there's no Python, and functions are short-lived.
- YouTube blocks or challenges most datacenter IP addresses. Downloads work far more reliably from a home connection.

## Set up

1. In VaultEar, go to **Admin → Import plugins** and turn on **YouTube (yt-dlp)**.
2. In **Admin → Workers**, create a worker token. Copy it now: it's shown only once.
3. On the machine that will run the worker, install:
   - [Node.js](https://nodejs.org) 22 or later
   - [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation)
   - [ffmpeg](https://ffmpeg.org/download.html) (recommended: yt-dlp uses it to fix up and tag the audio files)
4. Copy this `worker/` folder there (or clone the whole repository) and start it:

```sh
VAULTEAR_URL=https://music.example.com \
VAULTEAR_WORKER_TOKEN=vew_... \
node worker/vaultear-worker.mjs
```

On Windows PowerShell:

```powershell
$env:VAULTEAR_URL = "https://music.example.com"
$env:VAULTEAR_WORKER_TOKEN = "vew_..."
node worker\vaultear-worker.mjs
```

### yt-dlp in a Python virtual environment

yt-dlp doesn't need to be installed system-wide. Put it in a venv and point `YTDLP_PATH` at the venv's executable; there's no need to activate the venv first.

```sh
python3 -m venv ~/yt-dlp-venv
~/yt-dlp-venv/bin/pip install -U "yt-dlp[default]"
YTDLP_PATH=~/yt-dlp-venv/bin/yt-dlp VAULTEAR_URL=... VAULTEAR_WORKER_TOKEN=... node worker/vaultear-worker.mjs
```

On Windows the executable is `<venv>\Scripts\yt-dlp.exe`. To update yt-dlp later, run the venv's `pip install -U "yt-dlp[default]"` again.

The worker shows as **Online** in Admin → Workers within a few seconds. Paste a link on VaultEar's **Import** page, and the worker picks it up at its next poll (every 15 seconds by default).

### Playlists

Paste a public or unlisted playlist link and the worker lists its songs, up to 100, without downloading them. Pick the ones you want on the **Import** page; each is then imported on its own and placed in a new VaultEar playlist in the original order. Videos you already imported are reused, and songs that look like ones you have start unticked. It is a one-time copy: later changes on YouTube are not followed.

Playlists need worker 1.1 or later. After updating these files, restart the worker.

### With Docker

```sh
docker build -t vaultear-worker worker
docker run -d --restart unless-stopped \
  -e VAULTEAR_URL=https://music.example.com \
  -e VAULTEAR_WORKER_TOKEN=vew_... \
  vaultear-worker
```

If you self-host VaultEar with the repository's `compose.yaml`, put the token in `.env` as `VAULTEAR_WORKER_TOKEN` and run `docker compose --profile worker up -d`.

## Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `VAULTEAR_URL` | (required) | Your VaultEar's address. Must be `https://`, except `http://localhost`. |
| `VAULTEAR_WORKER_TOKEN` | (required) | The token from Admin → Workers. |
| `YTDLP_PATH` | `yt-dlp` | yt-dlp's location, if it isn't on `PATH`. |
| `YTDLP_COOKIES` | unset | Path to a `cookies.txt` file, for videos YouTube only shows to signed-in users. |
| `YTDLP_EXTRA_ARGS` | unset | Extra yt-dlp options as a JSON array, e.g. `["--js-runtimes","node"]`. |
| `POLL_SECONDS` | `15` | How often to ask for work. |
| `WORK_DIR` | system temp folder | Where downloads are kept until uploaded. Cleared after each job. |
| `ALLOW_INSECURE_HTTP` | unset | Set to `1` to allow `http://` to a non-local address, such as a private Docker network. The token would otherwise travel unencrypted. |

## When downloads fail

The reason appears next to the import on VaultEar's Import page.

- **Keep yt-dlp up to date** (`yt-dlp -U`, or `pip install -U yt-dlp`). YouTube changes often, and old versions stop working.
- **"Sign in to confirm you're not a bot"**: YouTube is blocking the machine's IP address. Run the worker from a home connection, or export your browser's YouTube cookies to a file and set `YTDLP_COOKIES`.
- **Signature or "n challenge" errors**: recent yt-dlp versions need a JavaScript runtime for YouTube. Install [Deno](https://deno.com), or, if your yt-dlp supports it, set `YTDLP_EXTRA_ARGS='["--js-runtimes","node"]'` to use Node. The Docker image sets the latter.
- **Over the size limit**: the app's `MAX_UPLOAD_MB` applies to imports too.

## Security

- The app only queues links it has parsed and rebuilt as `https://www.youtube.com/watch?v=<id>` or `https://www.youtube.com/playlist?list=<id>`. The worker checks this shape again before running anything.
- yt-dlp runs with an argument list, never through a shell, and the URL comes after `--`, so it can't be read as an option.
- Files are uploaded through the same presigned-URL flow as a browser upload. The server re-checks the size and the actual bytes, and deletes anything that isn't audio.
- The token is never written to the log, and error messages sent to the app are cleaned of it.
- To stop a worker, revoke its token in Admin → Workers. It stops at its next poll.

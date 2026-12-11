# VaultEar companion worker: Node + yt-dlp + ffmpeg. No app code, no database access.
#   docker build -t vaultear-worker worker
#   docker run -d --restart unless-stopped -e VAULTEAR_URL=https://music.example.com \
#     -e VAULTEAR_WORKER_TOKEN=vew_... vaultear-worker
FROM node:24-alpine

RUN apk add --no-cache ffmpeg python3 py3-pip \
	&& pip install --no-cache-dir --break-system-packages "yt-dlp[default]"

WORKDIR /worker
COPY lib.mjs ytdlp.mjs vaultear-worker.mjs ./

# YouTube needs a JavaScript runtime for yt-dlp; Node is already here.
ENV YTDLP_EXTRA_ARGS='["--js-runtimes","node"]' \
	WORK_DIR=/tmp/vaultear-worker \
	NODE_ENV=production

USER node
CMD ["node", "vaultear-worker.mjs"]

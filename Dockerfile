# syntax=docker/dockerfile:1

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Storage address for the Content Security Policy. Only needed with STORAGE_DRIVER=s3.
ARG S3_ENDPOINT=""
# Env vars are validated when SvelteKit syncs; this placeholder only satisfies the build.
# The real AUTH_SECRET is read at runtime and is never baked into the image.
RUN AUTH_SECRET=build-placeholder-not-used-at-runtime-000000 ADAPTER=node npm run build \
	&& npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATABASE_URL=file:/app/data/vaultear.db LOCAL_STORAGE_DIR=/app/data/blobs
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/scripts ./scripts
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/login >/dev/null || exit 1
CMD ["sh", "-c", "node scripts/migrate.js && node scripts/serve.js"]

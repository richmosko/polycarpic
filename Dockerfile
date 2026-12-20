# The one app image: web, worker and migrate are entrypoints of it (ARCH 8.1, POLY-85 ruling R5).
#   docker build --build-arg GIT_COMMIT=$(git rev-parse HEAD) -t polycarpic .
# The final stage carries the source commit as org.opencontainers.image.revision, the label POLY-100's tag-to-digest check
# reads. The build fails unless GIT_COMMIT is a full 40-hex sha. No secret enters the image: not as a build arg, not as ENV.

# --- build: install the production dependencies of the whole workspace -------------------------------------------------
FROM node:26.12.0-slim@sha256:e556a144463cc8dc53afe8de6d2fa0db5c132fd39ffa232c17641bd40df2bf11 AS build
WORKDIR /app
# Node 26 ships no package-manager shim; --allow-scripts=pnpm lets the pnpm binary land
RUN npm i -g --allow-scripts=pnpm pnpm@12.18.0
COPY . .
# packages/db/migrations (with meta/_journal.json, which POLY-100 reads) travels in this copy
# Workspace links, not `pnpm deploy`: Node will not strip types from files under node_modules, and a workspace symlink
# resolves to packages/*/src outside it. Dev dependencies stay out.
RUN pnpm install --frozen-lockfile --prod
# The release bundle (POLY-100 F1): exactly R4's manifest, assembled apart from the app tree, so the box copies only it and the app tree stays whole
# for other uses. A file missing from the repository fails the build; the box code holds the same list.
RUN set -eu; mkdir /release; \
    cp --parents infra/compose/prod.yml infra/compose/staging.yml infra/compose/edge.yml infra/caddy/Caddyfile infra/postgres-major infra/release/images.env /release/; \
    cp --parents infra/postgres/*.conf infra/postgres/archive-wal.sh infra/backup/backup.sh infra/backup/upload.sh /release/; \
    find /release -type f -exec chmod 0644 {} +; \
    chmod 0755 /release/infra/backup/backup.sh /release/infra/backup/upload.sh /release/infra/postgres/archive-wal.sh
# The app runs nothing under infra/ (POLY-187 row 7): the runtime stage copies this stage's /app whole, so the tree goes here, after the bundle above took what the box needs.
RUN rm -rf /app/infra

# --- web: build the SvelteKit app (POLY-161 R1) ------------------------------------------------------------------------
# Dev dependencies (vite, the Svelte compiler) live in this stage only. Nothing but apps/web/build leaves it, and the final stage copies exactly that.
# The build itself runs with no network, so third-party build code can neither fetch nor send (seceng P3: this flag is not dropped without the Principal). It gets no build arg and no secret.
FROM node:26.12.0-slim@sha256:e556a144463cc8dc53afe8de6d2fa0db5c132fd39ffa232c17641bd40df2bf11 AS web
WORKDIR /app
RUN npm i -g --allow-scripts=pnpm pnpm@12.18.0
COPY . .
RUN pnpm install --frozen-lockfile --filter "@poly/web..."
# R14: the packages the bundle holds, taken before the maps go, compared with the committed list (picomatch is refused by name). build/packages.json stays.
# Then: no adapter entry point (main.ts mounts handler.js), no source maps.
RUN --network=none set -eu; \
    cd apps/web; node_modules/.bin/vite build; \
    node /app/infra/ci/bundle-packages.mjs /app/apps/web /app/apps/web/bundle-packages.txt; \
    rm -f build/index.js build/server/adapter-index.js; \
    find build -name '*.map' -delete; \
    chmod -R a-w build

# --- runtime ------------------------------------------------------------------------------------------------------------
FROM node:26.12.0-slim@sha256:e556a144463cc8dc53afe8de6d2fa0db5c132fd39ffa232c17641bd40df2bf11
ARG GIT_COMMIT
RUN echo "$GIT_COMMIT" | grep -Eq '^[0-9a-f]{40}$'
# POLY-96 (C-82): fixable HIGH findings fail the build. Debian security fixes land between base-image digests, so
# upgrade in place; and drop the node package manager tree, which the entrypoint never uses and which ships its own
# vulnerable copies of brace-expansion and undici.
RUN apt-get update \
 && apt-get -y --no-install-recommends upgrade \
 && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules \
 && find /usr/local/bin -xtype l -delete
LABEL org.opencontainers.image.revision=$GIT_COMMIT \
      org.opencontainers.image.source=https://github.com/richmosko/polycarpic
ENV POLY_IMAGE_REVISION=$GIT_COMMIT NODE_ENV=production
WORKDIR /app
COPY --chown=node:node --from=build /app /app
COPY --chown=root:root --from=build /release /release
# The only thing that comes from the web stage (POLY-161 R1): the built app, owned by root and not writable.
COPY --chown=root:root --from=web /app/apps/web/build /app/apps/web/build
RUN chmod -R a-w /release
USER node
ENTRYPOINT ["/app/bin/polycarpic"]
CMD ["web"]

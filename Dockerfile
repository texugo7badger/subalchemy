# syntax=docker/dockerfile:1
# SubAlchemy — VPS image.
# Multi-stage: oven/bun:1 installs deps, folds public/ into the source,
# compiles ONE static binary; runtime ships only that binary + ca-certificates.
# Keep this file aligned with scripts/build-bin.ts and scripts/embed-assets.ts.

ARG BUN_IMAGE=oven/bun:1
ARG RUNTIME_IMAGE=debian:bookworm-slim

# ---------------------------------------------------------------- build -----
FROM ${BUN_IMAGE} AS build
WORKDIR /src

# Dependencies first, so source edits do not invalidate the install layer.
COPY package.json bun.lock bunfig.toml tsconfig.json ./
RUN bun install --frozen-lockfile

# Full source + assets (build context is pruned by .dockerignore).
COPY . .

# Fold public/ into src/generated/assets.ts (compiled binary serves the UI
# without disk access), then cross-compile for the target architecture.
ARG TARGETARCH=amd64
RUN set -eu; \
    case "$TARGETARCH" in \
      amd64) target=bun-linux-x64 ;; \
      arm64) target=bun-linux-arm64 ;; \
      *) echo "unsupported TARGETARCH: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    bun run build:bin "$target"

# -------------------------------------------------------------- runtime -----
FROM ${RUNTIME_IMAGE} AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 subalchemy \
    && useradd --system --uid 10001 --gid subalchemy \
         --home-dir /data --shell /usr/sbin/nologin subalchemy \
    && mkdir -p /data \
    && chown subalchemy:subalchemy /data

COPY --from=build /src/bin/subalchemy-linux-x64 /usr/local/bin/subalchemy

# Server-mode defaults; keys and provider config arrive via env_file.
# HOME=/data so any stray write lands on the volume — the rootfs stays
# read-only friendly (compose sets read_only + tmpfs /tmp).
ENV SUBALCHEMY_MODE=server \
    PORT=10000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    LOG_LEVEL=info \
    HOME=/data

USER subalchemy:subalchemy
WORKDIR /data
EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:10000/healthz || exit 1

ENTRYPOINT ["/usr/local/bin/subalchemy"]
# --server: VPS mode (no browser, legacy OpenSubtitles API off)
# --no-open: never spawn a browser from a headless container
CMD ["--server", "--no-open"]

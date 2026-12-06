#!/usr/bin/env bash
# SubAlchemy VPS updater — idempotent, health-gated deploy with rollback.
#
#   ./deploy/update-vps.sh                  # pull current tag, deploy, verify
#   ./deploy/update-vps.sh --tag 0.2.0      # deploy an explicit tag
#   ./deploy/update-vps.sh --build          # build the image locally (no pull)
#   ./deploy/update-vps.sh --rollback       # redeploy the previous tag
#   ./deploy/update-vps.sh --rollback --tag 0.1.0
#
# Linux VPS assumed (sed -i, GNU userland). Safe to re-run at any time.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

ENV_FILE=".env.production"
EXAMPLE=".env.production.example"
PREV_TAG_FILE=".tag-previous"
HEALTH_WAIT=60

MODE="deploy" # deploy | rollback
TARGET_TAG=""
BUILD=0

usage() {
  cat <<'EOF'
Usage: update-vps.sh [options]
  --tag <tag>     Image tag to deploy (deploy mode) or roll back to
  --rollback      Redeploy the previously recorded tag
  --build         Build the image locally instead of pulling it
  --wait <secs>   Health-gate timeout in seconds (default: 60)
  -h, --help      Show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --tag) TARGET_TAG="${2:?--tag needs a value}"; shift 2 ;;
    --rollback) MODE="rollback"; shift ;;
    --build) BUILD=1; shift ;;
    --wait) HEALTH_WAIT="${2:?--wait needs a number}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

die() { echo "ERROR: $*" >&2; exit 1; }

compose() {
  if docker compose version >/dev/null 2>&1; then
    docker compose "$@"
  elif command -v docker-compose >/dev/null 2>&1; then
    docker-compose "$@"
  else
    die "docker compose is not available (install docker-compose-plugin)"
  fi
}

read_env() { # key -> value from ENV_FILE (empty if absent)
  grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- || true
}

write_tag() { # persist SUBALCHEMY_TAG idempotently
  if grep -qE '^SUBALCHEMY_TAG=' "$ENV_FILE"; then
    sed -i "s/^SUBALCHEMY_TAG=.*/SUBALCHEMY_TAG=$1/" "$ENV_FILE"
  else
    printf '\nSUBALCHEMY_TAG=%s\n' "$1" >>"$ENV_FILE"
  fi
}

# --- Preconditions ---------------------------------------------------------
command -v docker >/dev/null 2>&1 || die "docker is not installed"
docker info >/dev/null 2>&1 || die "docker daemon is not reachable"

if [ ! -f "$ENV_FILE" ]; then
  [ -f "$EXAMPLE" ] || die "missing $ENV_FILE and $EXAMPLE"
  cp "$EXAMPLE" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  echo "WARN: created $ENV_FILE from the example." >&2
  echo "WARN: fill ENCRYPTION_KEY and provider keys before going live." >&2
fi

# Data dir ownership must match the image's non-root user (uid 10001).
mkdir -p data
if [ "$(id -u)" = "0" ]; then
  chown -R 10001:10001 data
fi

PORT_VALUE="$(read_env PORT)"
PORT_VALUE="${PORT_VALUE:-10000}"
CURRENT_TAG="$(read_env SUBALCHEMY_TAG)"
CURRENT_TAG="${CURRENT_TAG:-0.1.0}"

# --- Resolve target tag ----------------------------------------------------
if [ "$MODE" = "rollback" ]; then
  TARGET_TAG="${TARGET_TAG:-$(cat "$PREV_TAG_FILE" 2>/dev/null || true)}"
  [ -n "$TARGET_TAG" ] || die "no previous tag recorded; use --rollback --tag <tag>"
  echo "rollback: ${CURRENT_TAG} -> ${TARGET_TAG}"
else
  TARGET_TAG="${TARGET_TAG:-$CURRENT_TAG}"
  # Remember what we are leaving so --rollback can return to it.
  printf '%s\n' "$CURRENT_TAG" >"$PREV_TAG_FILE"
fi

if [ "$TARGET_TAG" != "$CURRENT_TAG" ]; then
  echo "tag: ${CURRENT_TAG} -> ${TARGET_TAG}"
else
  echo "tag: ${TARGET_TAG}"
fi
write_tag "$TARGET_TAG"

# --- Ship it ---------------------------------------------------------------
if [ "$BUILD" = "1" ]; then
  echo "building image locally (tag ${TARGET_TAG})..."
  compose build subalchemy
else
  echo "pulling subalchemy:${TARGET_TAG}..."
  compose pull subalchemy
fi

compose up -d

# --- Migrations ------------------------------------------------------------
# None for v0.1.0 — SubAlchemy state in /data is file-based and versionless.
# When a schema ever appears, run it here, BEFORE the health gate:
#   compose run --rm subalchemy /usr/local/bin/subalchemy migrate

# --- Health gate (rollback hint on failure) --------------------------------
if ! "$ROOT/deploy/healthcheck.sh" --url "http://127.0.0.1:${PORT_VALUE}" --wait "$HEALTH_WAIT"; then
  echo "deploy FAILED the health gate; last 50 log lines:" >&2
  compose logs --tail 50 subalchemy >&2
  echo "recover with: ./deploy/update-vps.sh --rollback" >&2
  exit 1
fi

# --- Report ----------------------------------------------------------------
IMAGE_ID="$(docker inspect --format '{{.Image}}' subalchemy 2>/dev/null | cut -c1-19 || true)"
HEALTHZ="$(curl -fsS --max-time 5 "http://127.0.0.1:${PORT_VALUE}/healthz" || true)"
echo "deployed tag=${TARGET_TAG} image=${IMAGE_ID}"
echo "healthz: ${HEALTHZ}"

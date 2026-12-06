#!/usr/bin/env bash
# SubAlchemy health probe — runnable standalone and by deploy/update-vps.sh.
# Exit 0 only when /healthz, /manifest.json and /configure all answer HTTP 200.
#
#   ./deploy/healthcheck.sh                       # probe defaults now
#   ./deploy/healthcheck.sh --wait 60             # wait up to 60s for boot
#   ./deploy/healthcheck.sh --url https://subalchemy.example.com
set -eu

BASE_URL="http://127.0.0.1:10000"
WAIT_SECONDS=0

usage() {
  cat <<'EOF'
Usage: healthcheck.sh [--url BASE_URL] [--wait SECONDS] [--help]
  --url   Base URL to probe (default: http://127.0.0.1:10000)
  --wait  Seconds to wait for /healthz before failing (default: 0)
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --url)
      BASE_URL="${2:?--url needs a value}"
      shift 2
      ;;
    --wait)
      WAIT_SECONDS="${2:?--wait needs a number of seconds}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

# No trailing slash: paths below start with /.
BASE_URL="${BASE_URL%/}"

probe() {
  curl -fsS --max-time 10 "${BASE_URL}$1" >/dev/null
}

# --- Wait phase: only /healthz gates startup -------------------------------
deadline=$((SECONDS + WAIT_SECONDS))
until probe /healthz; do
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "FAIL /healthz not answering 200 at ${BASE_URL} after ${WAIT_SECONDS}s" >&2
    exit 1
  fi
  sleep 2
done

# --- Verify phase: addon surface required by Stremio/TV --------------------
failures=0
for path in /healthz /manifest.json /configure; do
  if probe "$path"; then
    echo "PASS ${path}"
  else
    echo "FAIL ${path}" >&2
    failures=$((failures + 1))
  fi
done

# /healthz payload is documented secret-free (ok, version, uptime, mode).
echo -n "healthz: "
curl -fsS --max-time 10 "${BASE_URL}/healthz" | head -c 400
echo

if [ "$failures" -gt 0 ]; then
  exit 1
fi
echo "OK ${BASE_URL}"

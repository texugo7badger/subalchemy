# SubAlchemy — Security Model (v0.1.11)

Scope: the HTTP server that runs on a user's PC (LAN mode), the Vercel public
lane and a self-hosted VPS (Docker), the `/api/*` surface, per-cookie config
persistence, provider key handling, and every outbound subtitle download.

## 1. Assets and data flow

| Asset | Where it lives | Sensitivity | Controls |
|---|---|---|---|
| Provider API keys (OS, SubDL, SubSource, Wyzie) | `DATA_DIR/configs/<sha256(uid)>.json`, AES-256-GCM | Critical | encrypted at rest, 0600, never logged, POST-body only |
| `sa_uid` cookie | Browser; hash used as filename | Medium | 32 random bytes, HttpOnly, SameSite=Lax, Secure on TLS, 1 year |
| User config (languages, allowLegacy) | Same encrypted file | Low | sanitized allow-list, 16 KB body cap |
| Subtitle bytes | Memory; `/srt/:id.srt` for ≈12 h | Low/Public | SSRF guard, 25 MB cap, 15 s timeout, immutable cache |
| Master key | `ENCRYPTION_KEY` or `DATA_DIR/.master-key` | Critical | 0600, never leaves the host |
| Logs | stdout / container log | Medium | structural + regex redaction before serialization |

Request path for config:

```
browser --POST /api/config/save (16 KB cap)--> api.ts
  -> sanitizeConfig (allow-list, key length/control-char checks)
  -> UserConfigStore.save (memory) -> debounce 250 ms
  -> AES-256-GCM -> tmp file 0600 -> rename -> configs/<sha256(uid)>.json
browser --GET /api/config/restore + sa_uid--> api.ts
  -> sha256(uid) -> decrypt -> sanitize -> JSON (Cache-Control: no-store)
```

Request path for a subtitle download:

```
provider candidate URL -> convertToSrt -> ssrf.safeFetch
  -> scheme check -> DNS resolve -> block private/loopback/link-local/metadata
  -> fetch redirect:manual -> re-validate each hop (max 5)
  -> stream cap 25 MB -> 15 s deadline -> convert -> /srt/<id>.srt
```

## 2. STRIDE threat model

| STRIDE | Threat | Impact | Mitigation | Residual |
|---|---|---|---|---|
| Spoofing | Attacker guesses/steals `sa_uid` and reads another user's config | Key disclosure | 256-bit random uid, HttpOnly, SameSite=Lax, Secure on TLS; hash-only filename | XSS or local browser compromise defeats cookies |
| Tampering | Config file modified on disk | Wrong provider / key substitution | AES-256-GCM auth tag; tampered file → `null` (unconfigured) | Attacker with write access + master key can re-encrypt |
| Repudiation | No audit trail of config changes | Forensics gap | structured `config saved` event (counts only, no keys) | single-user local app; no external SIEM |
| Information disclosure | **Config/key leakage via logs, HTML, health, errors** | Key exfiltration | keys never in query strings; logger redacts strings + secret keys; health rows contain no URLs; restore is JSON-only and cookie-bound; `Cache-Control: no-store` | provider error text is only logged redacted; upstream bodies are never returned |
| Denial of service | Flood of `/subtitles` or `/api/test-key`; huge downloads; config-store disk fill | PC/VPS exhaustion | token buckets 90/300/30 per IP per minute, 429 + Retry-After; 16 KB body cap; 25 MB download cap; 15 s timeout; bounded provider fan-out; config store TTL 90d + cap 2000 files (LRU by mtime) | in-memory per process; multi-replica needs shared limiter; per-IP churn bounded by the 30/min limiter + global cap, not by a persisted per-IP quota |
| Spoofing (inbound) | Drive-by/DNS-rebinding page reaches `127.0.0.1:7777` or the LAN IP; foreign Origin calls `/api/*` | Key-validation oracle, free proxy, config mutation | Host allowlist → 421; foreign `Origin` on `/api/*` → 403; state-changing `/api/*` requires same-origin `Origin`; `Sec-Fetch-Site: cross-site` → 403; CORS `*` only on `/manifest.json`, `/subtitles/*`, `/srt/*`; escape `SA_HOST_GUARD=0` | `SA_HOST_GUARD=0` disables it for debugging; non-browser clients with no Origin can still GET public read-only routes (no state change) |
| Elevation of privilege | **SSRF** from a provider-supplied URL | Reach LAN router, cloud metadata, internal services | `http/https` only; resolve and block loopback/RFC1918/CGNAT/link-local/multicast/ULA/metadata + IPv4-mapped/NAT64/6to4; re-validate 5 redirects | DNS rebinding TOCTOU (see §3) |
| Spoofing (network) | **DNS rebinding** | Bypass private-IP check between resolve and connect | reject mixed DNS answers, numeric/hex host deobfuscation, short 15 s window | not fully solvable in userspace; egress firewall is the real control |
| Info disclosure | **Key exfiltration through the key probe** | Attacker uses server as oracle / sees key | key arrives only in POST body; provider host is fixed by code; response contains status only; no body echo | outbound provider sees the key by design |
| Tampering | Zip bomb / malformed subtitle | CPU/memory DoS | 25 MB download cap, zip entry limits, converter validation | decompression ratio still bounded by converter limits |

### DNS-rebinding residual risk (documented, accepted)

`safeFetch` resolves the hostname, validates every answer, then lets the
runtime connect. A hostile DNS server can answer with a public IP during the
check and a private IP for the actual connection (TTL 0 rebinding). This app
only downloads from provider-returned URLs, which limits the attack surface,
but the check is not a network boundary. Production/VPS deployments must add
an egress firewall that denies RFC1918, loopback, link-local and
`169.254.169.254` at the host or container level (see §5). The userspace guard
is defence in depth, not the last line.

## 3. API surface

| Endpoint | Method | Auth | Rate | Notes |
|---|---|---|---|---|
| `/healthz` | GET | none | static 300/min | `ok`, version, uptime, mode — no secrets |
| `/api/version` | GET | none | static 300/min | name, version, addonId, runtime |
| `/api/providers` | GET | none | static 300/min | enabled/ok only; no keys, no URLs |
| `/api/test-key?provider=…` | POST | none (rate-limited) | 30/min | key in JSON body only; fixed upstream host per provider; requires same-origin `Origin` |
| `/api/config/save` | POST | `sa_uid` (created if absent) | 30/min | 16 KB cap; sanitized; returns `{ok:true}`; requires same-origin `Origin` |
| `/api/config/restore` | GET | `sa_uid` | 30/min | returns config only to the matching cookie; foreign `Origin` rejected |
| `/api/system/*` | any | desktop only | — | **404 in `mode=server`** (Vercel/VPS): hides status internals, selftest, updater, autostart, open-logs, shutdown (SEC-04); locally same-origin `Origin` required |
| `/.well-known/security.txt` | GET | none | static 300/min | RFC 9116 mirror (Contact `contato@7badger.com`) |

Every request passes the **inbound guard** before rate limiting: Host must be
in `{localhost, *.localhost, loopback/RFC1918/link-local/CGNAT literals,
BASE_URL host, SA_ALLOWED_HOSTS, Vercel deployment hosts}` (desktop also
accepts this machine's hostname and `*.local`), else **421**. On `/api/*`, an
`Origin` header must match the request Host (foreign → **403**); state-changing
methods without `Origin` are **403**; `Sec-Fetch-Site: cross-site` is **403**.
`SA_HOST_GUARD=0` is the explicit debug escape hatch; native Stremio clients
never call `/api/*`, so the TV flow is unaffected.

Cookies:
- `sa_uid`: `HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`, plus `Secure`
  on HTTPS (direct or trusted `X-Forwarded-Proto: https`). Always
  server-generated (32 random bytes, base64url); invalid/missing is replaced;
  on-disk file is `sha256(sa_uid).json`.
- `sa_lang`: `HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`, plus `Secure`
  on HTTPS; set only by the locale routes (`?lang=`, `/en`).
- Both are host-only (no `Domain` attribute) — portfolio rule: never
  `Domain=7badger.com`, because SameSite does not isolate subdomains.

Trusted proxy (`SA_TRUST_PROXY=1` or Vercel `VERCEL=1`): `X-Forwarded-For/
Proto/Host/Port` are read only when the deployment edge sets them; on direct
desktop/LAN access those headers are ignored and the rate limiter /
diagnostics use the socket address (or `unknown`). A self-hosted VPS must set
`SA_TRUST_PROXY=1` only when the container port is unpublished and Traefik
overwrites the forwarded headers.

Config store bounds (SA-3): files expire after `CONFIG_TTL_DAYS` (default 90)
and the directory keeps at most `CONFIG_MAX_FILES` (default 2000), evicting
the oldest by mtime on boot and periodically on save. Decompression limits:
ZIP ≤200 entries, ≤64 MB uncompressed total/per entry, compression ratio
≤100:1 (`ZipBombError`); XZ hard cap 64 MB output.

Offline brute force of a uid is infeasible (256 bits), but the cookie is a
bearer credential: anyone with the browser profile or a cookie dump can read
the config. This is acceptable for a single-user local app; it is not an
account system.

## 4. Secrets policy

1. Never commit keys. `.env` and `.env.*` are gitignored; `.env.example`
   contains placeholders only.
2. Never place a key in a URL query string on our own API. Provider APIs may
   require query params on outbound calls; those URLs are redacted before
   they can reach logs.
3. Never log request bodies, cookies, `Authorization`, `Api-Key`,
   `X-API-Key`, or full provider URLs. The logger redacts by key name and by
   regex; `redact.ts` is unit-tested.
4. Keys at rest are encrypted with AES-256-GCM (12-byte IV, 16-byte tag),
   key derived as `sha256(ENCRYPTION_KEY | .master-key)`. Rotating the master
   key invalidates existing configs (they decrypt to `null` and the user
   re-enters keys); rotate deliberately.
5. `ENCRYPTION_KEY` is **required on a public server** (VPS/Vercel) and must
   be supplied through the platform's secret mechanism (Docker secret /
   environment injected at runtime), never baked into the image; when absent
   the store generates `DATA_DIR/.master-key` (0600 in 0700 dir) — safe at
   rest on a persistent volume, but ephemeral `/tmp` on serverless means
   configs can disappear on cold start. Vercel production has
   `ENCRYPTION_KEY` set (`[MEASURED]` env list), and
   `.env.production.example` now carries the key placeholder.
6. `DATA_DIR/configs/` and `.master-key` are mode 0600 inside a 0700
   directory. Backups inherit the same sensitivity.

## 5. Deployment guidance

### LAN / desktop (PC-as-server)

- The desktop server binds `0.0.0.0` so the TV can reach it. **Anyone on the
  same LAN can use the addon and can call `/api/config/restore` only if they
  possess the cookie; they cannot read keys through `/healthz` or
  `/api/providers`.** Treat the LAN as semi-trusted.
- Use `--local-only` / `HOST=127.0.0.1` when the TV is not needed.
- Do not expose the desktop port to the internet. There is no user
  authentication in v0.1.0; the cookie is an identity, not a login.
- Close the app when not in use; it is a foreground process by design.

### Vercel public lane (2026-12-14)

- `VERCEL=1` sets trusted-proxy mode automatically; `BASE_URL` plus
  `VERCEL_URL`/`VERCEL_BRANCH_URL`/`VERCEL_PROJECT_PRODUCTION_URL` are in the
  Host allowlist. Functions run on Vercel's edge; the container/VPS egress
  guidance below applies only to self-hosted mode.
- Live headers measured 2026-12-14 (v0.1.11 deployed): strict CSP on HTML,
  HSTS `max-age=31536000; includeSubDomains`, `X-Frame-Options: DENY`,
  `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`;
  `/healthz` 200; `/.well-known/security.txt` 200. Production env
  `SA_ALLOWED_HOSTS` includes `subalchemy.vercel.app` and the team aliases
  (`subalchemy.vercel.app/api/version` → 200).

### VPS / Docker (self-hosted)

- Terminate TLS at Caddy/Traefik with a valid certificate; redirect HTTP→HTTPS.
  HSTS is emitted only when the request is HTTPS.
- Publish only 80/443. The container's Bun port stays on the private network.
  Set `SA_TRUST_PROXY=1` only in this topology.
- Firewall egress: deny RFC1918, loopback, link-local, multicast and
  `169.254.169.254`; allow 443 to provider hosts. This is the control that
  closes the DNS-rebinding residual risk. Runbook + probe (must print
  `BLOCKED`):
  ```bash
  # host: default-deny egress to private/metadata ranges, allow 443 to providers
  sudo iptables -A OUTPUT -m owner --uid-owner 10001 -d 10.0.0.0/8 -j REJECT
  sudo iptables -A OUTPUT -m owner --uid-owner 10001 -d 172.16.0.0/12 -j REJECT
  sudo iptables -A OUTPUT -m owner --uid-owner 10001 -d 192.168.0.0/16 -j REJECT
  sudo iptables -A OUTPUT -m owner --uid-owner 10001 -d 169.254.0.0/16 -j REJECT
  sudo iptables -A OUTPUT -m owner --uid-owner 10001 -d 127.0.0.0/8 -j REJECT
  docker exec subalchemy sh -c 'wget -qO- --timeout=3 http://169.254.169.254/ || echo BLOCKED'
  ```
- Run as a non-root user, read-only root filesystem where possible, and a
  writable volume only at `DATA_DIR`.
- Set `ENCRYPTION_KEY` from a secret store; persist `DATA_DIR` across
  updates.
- Put a reverse-proxy rate limit in front as a second layer; the in-process
  bucket is per replica.
- Disable directory listings and debug output; the app already returns a
  generic 500 envelope.

## 6. Dependency and supply-chain policy

- Pure-JS dependencies only (`fflate`, `chardet`, `iconv-lite`, `subsrt-ts`,
  `lzma`, `qrcode`, `@fontsource-variable/space-grotesk`) so cross-compiled
  binaries stay reproducible and free of native post-install scripts.
- `bun.lock` is committed. CI/release must install with the lockfile and fail
  on unexpected lockfile changes.
- Before each release: `bun audit` (or `bunx audit-ci`) with high/critical
  blocking, license check, and a review of new transitive packages.
- No `postinstall` scripts from untrusted packages; no CDN-hosted fonts or
  scripts (Space Grotesk is self-hosted woff2).
- Pin the Bun version used by Docker (`oven/bun:1`) and the release build.
- Generate an SBOM for the release artifact and attach it to the GitHub
  release; keep checksums next to the binaries.
- **Checksum enforcement (confirmed v0.1.11):** `downloadUpdate` in
  `src/runtime/updater.ts` streams to a temp file, hashes it and throws
  `sha256_mismatch` before rename; covered by `tests/updater.test.ts`.
  Landing/README now show the `sha256sum` / `shasum -a 256 -c` /
  `Get-FileHash` step; the release pipeline still needs minisign/sigstore
  signatures + SBOM attached (P2).
- **Docker:** the landing and README now build from source instead of
  referencing an unpublished mutable `:latest` image; publishing a GHCR image
  pinned by digest remains a P2 release-pipeline item.

## 7. Verification (v0.1.11)

- `bun run typecheck` exit 0; `bun test` **437 pass / 0 fail** across 26 files
  (baseline v0.1.10: 422 pass / 0 fail across 25 files).
- `tests/inbound-guard.test.ts`: foreign/missing Host → 421; localhost, LAN
  literals, `[::1]`, `BASE_URL` host, `SA_ALLOWED_HOSTS` allowed; foreign
  Origin on `/api/*` → 403; absent Origin on POST `/api/*` → 403; same-origin
  POST → 200; CORS `*` only on Stremio routes; `sa_lang` flags; security.txt
  200; `SA_HOST_GUARD=0` bypass.
- `tests/security-api.test.ts`: config store TTL/cap eviction; ZIP bomb
  fixtures (201 entries, ratio >100:1) throw `ZipBombError`.
- Live v0.1.11 deployment `[MEASURED]` 2026-12-14T20:45Z:
  `/api/version` reports `0.1.11`; `/.well-known/security.txt` → 200;
  foreign `Origin` POST `/api/test-key` → **403**; absent `Origin` POST →
  **403**; same-origin `POST /api/config/save` → **200**; `sa_lang` cookie
  `HttpOnly; SameSite=Lax; Secure`; CORS `*` on `/manifest.json` and absent
  on `/api/version`; foreign `Host` rejected at the Vercel edge (`404
  DEPLOYMENT_NOT_FOUND`) before reaching the function (app-level guard
  returns 421 locally).
- Local evidence: `evidence/security-benchmarks-0.1.11.json` (headers/TLS/DNS
  + local guard probes + test counts).

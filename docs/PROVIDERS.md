# SubAlchemy — Providers (v0.1.0)

**Last updated:** 2026-12-06 · All five providers fan out **in parallel** (per-provider deadline `PROVIDER_DEADLINE_MS`, default 10 s; global `REQUEST_DEADLINE_MS`, 15 s). Every call goes through one shared `request()` helper in `src/providers/base.ts`: `fetch` + `AbortSignal.timeout`, one jittered retry on 429/5xx, URL redaction before logging. `search()` **never throws** — a failing provider degrades to an empty list plus a health row.

## Fallback order & keys

There is no fixed serial order — all configured providers race in parallel and the **ranking layer** picks the winner per language. Providers without a key cost zero requests:

| Provider | Key needed? | Where it's set |
|---|---|---|
| OpenSubtitles | Optional (`OS_API_KEY` or UI) | official API; without a key it uses the legacy REST endpoint when `allowLegacy` is on (desktop default on, server off) |
| AnimeTosho | **No** (keyless HTML scrape) | always on |
| SubDL | Yes — `SUBDL_API_KEY` / UI | skipped if absent |
| SubSource | Yes — `SUBSOURCE_API_KEY` / UI | skipped if absent |
| Wyzie | Yes — `WYZIE_API_KEY` / UI | skipped if absent |

Keys live in the encrypted `UserConfig` (persisted in `DATA_DIR`) or env vars; they travel only as headers/query values and are **never logged or echoed** (`src/security/redact.ts` strips them from every log line and health row).

## Sources

### OpenSubtitles — `api.opensubtitles.com`
- Primary: official API v1 with an `Api-Key` header. Entries without a direct `file_url` are resolved via `POST /download` (cached 5 min, max 8 resolutions per search).
- Legacy fallback: `rest.opensubtitles.org` with the public VLSub 0.10.3 header — only when there is no key **or** the official API answers 401/403, and only with `allowLegacy` enabled (`OS_ALLOW_LEGACY`; desktop-mode default).
- Shared throttle: 1 request / 1.1 s across all upstream calls. Optional proxy: `OS_PROXY_URL` / per-config `proxyUrl` (official calls only; legacy never proxied).
- Get a free key: <https://www.opensubtitles.com> → account → API keys.

### AnimeTosho — `animetosho.org`
- Keyless scrape of the search results page with `disp=attachments` (mandatory), up to 2 pages, regex-parsed anchors (no DOM library). Query is `title [+ episode]`. Best for anime/fansubs.

### SubDL — `api.subdl.com`
- JSON API `POST /api/v1/subtitles`, browser-style Firefox UA (the API rejects non-browser clients). Downloads are normalized to `https://dl.subdl.com`; any `api_key` query param is **stripped** from download URLs — the download host answers 404/403 when the key travels along. Free key: <https://subdl.com>.

### SubSource — `api.subsource.net`
- Flow: `GET /movies/search?searchType=imdb&imdb=…[&season=…]` (text fallback by title) → `GET /subtitles?movieId=…&limit=100&sort=popular`. Auth `X-API-Key` on JSON endpoints; the download ZIP carries `api_key` as a query param because it is fetched headerless — the key may appear in a candidate URL and is only ever logged through `redactUrl`.
- SubSource returns **every** episode of a series → client-side episode filter. Throttle 60 req/min (1.1 s spacing). Free key: <https://subsource.net>.

### Wyzie — `sub.wyzie.io`
- `GET https://sub.wyzie.io/search`. The key travels both as the `x-api-key` header **and** the `key` query param (the server ignores the header). Free key: <https://opensubtitlesearch.com>.

## Resilience (ProviderManager, `src/providers/manager.ts`)

- Per-provider `AbortSignal` composed from the provider deadline and the global signal — one hung provider cannot stall the wave.
- Cache: `imdbId|kitsuId|season|episode|langs` — 10 min on success, 5 min on empty; only complete waves are cached; in-flight dedupe shares one promise.
- Circuit breaker: 5 consecutive failures → open 60 s → half-open single probe; success resets.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| 401/403 OpenSubtitles | invalid/expired key or quota | regenerate the key; ensure it is saved in `/configure`; legacy mode needs `OS_ALLOW_LEGACY=1` |
| 403 SubDL download | `api_key` sent to `dl.subdl.com` | should never happen (URLs are normalized + key stripped); if you see it, report it — do not pass keys via proxy rewriters |
| 401/403 Wyzie | wrong key (checked both header and query) | re-check the key in `/configure` |
| 403 SubSource | key missing/expired | set `X-API-Key`-valid key via UI |
| Timeouts on all providers | outbound network blocked (VPS/CGNAT/DNS) | check egress; on VPS prefer IPv4; raise `PROVIDER_DEADLINE_MS` |
| Everything empty but health says OK | ranking rejected all (wrong episode/encoding) | expected safety behavior, not a provider outage |
| Datacenter IP blocked (OpenSubtitles 403) | VPS ranges are throttled upstream | Cloudflare WARP helps: install `warp-cli` and set `warp-cli connect`, or run the container with `OS_PROXY_URL` pointing at a residential/SOCKS proxy. WARP is optional — desktop installs never need it. |

## WARP note (VPS only)

Some VPS ranges get rate-limited by OpenSubtitles/SubDL. Two supported escapes, both configured via env — never hardcoded: `OS_PROXY_URL=<socks|http proxy>` for OpenSubtitles, or host-level `warp-cli connect` (Cloudflare WARP) so egress leaves via a clean IP. On a home PC behind your own internet, skip both.

# SubAlchemy — Architecture (v0.1.0)

**Last updated:** 2026-12-06 · **Stack:** Bun 1.x + TypeScript strict + Hono + `Bun.serve` · static imports only · pure-JS deps (fflate, chardet, iconv-lite, subsrt-ts, lzma, qrcode, @fontsource-variable/space-grotesk)

## Request flow

```
Stremio/TV
  │  GET /{config}/manifest.json        → manifest (issuer+signature, id org.subalchemy.addon)
  │  GET /{config}/subtitles/:type/:id  → subtitles resource
  ▼
routes/subtitles.ts ── ProviderPool (per-config ProviderManager)
  │      1. parse SearchQuery (imdbId/kitsuId, season/episode, languages, capped at 3)
  │      2. in-flight dedupe + TTL cache check
  │      3. parallel fan-out → 5 providers (per-provider deadline 10 s, global 15 s)
  │      4. raw bytes: fetch + AbortSignal, size guard (MAX_SUB_BYTES 25 MB)
  ▼
converters/            vtt · ass · ssa · zip (fflate) · xz (lzma) · gz → SRT
  │      chardet + iconv-lite encoding fix · ads.ts strips ad lines ·
  │      retime.ts overlap/first-cue repair · validate.ts guards
  ▼
matching/              episode.ts (wrong-episode HARD REJECT) · score.ts
  │      episode score dominates · duration ratio 0.45–1.30 ·
  │      first-cue offset ≤ 180 s · SDH penalty · 23+ lang variants
  │      (pt-br/pob, pt-pt/ptg never collapsed into por) · English
  │      fallback ONLY when the requested language has no result ·
  │      best result PER requested language (max 3)
  ▼
store/subtitleStore.ts LRU: 200 entries / 64 MB / 12 h TTL
  ▼
routes/proxy.ts        GET/HEAD/OPTIONS /srt/:id.srt — TV-safe headers,
                       `attachment; filename="subalchemy-{lang}-{id}.srt"`
```

Stremio fetches the `/srt/:id.srt` URL from the response payload; nothing streams through the addon on playback.

## Module map (`src/`)

| Module | Purpose |
|---|---|
| `app.ts` / `server.ts` / `index.ts` | Hono app assembly, `Bun.serve` boot, CLI entry (`--port --host --lan --local-only --no-open --server --data-dir --help --version`) |
| `routes/` | `manifest`, `subtitles` (+ProviderPool), `proxy` (`/srt`), `api` (`/api/config/save`, `/api/config/restore`, `/api/providers`, `/api/test-key`, `/api/version`, `/api/install-url`), `http` |
| `providers/` | `base` (request/timeout/retry/throttle/redact contract), `manager` (fan-out, breaker, cache), 5 adapters, `index` (wiring) |
| `converters/` | format detect + VTT/ASS/SSA/ZIP/XZ/GZ → clean SRT |
| `matching/` | language aliases, episode matching, ranking, selection |
| `store/` | subtitle LRU store, user config store + persistence (encrypted API keys) |
| `security/` | `headers.ts`, `ssrf.ts`, `rateLimit.ts` (90 req/min default), `redact.ts` (URL/key redaction — **no key ever reaches a log**) |
| `ui/` | landing `/` + `/en`, configure `/configure` + `/en/configure`, tokens (gold `#F0B429`, Space Grotesk woff2, 3 elevation layers) |
| `runtime/` | desktop runtime: foreground server, PID lock, port fallback 7777–7787, LAN resolve |
| `meta/` | Cinemeta + Kitsu id/title resolution |
| `cache/` | `lru.ts`, `inflight.ts` |

## Data model

`SubtitleResult` (exposed by the addon): `id` (provider+language+candidate), `language` (canonical ISO 639-2/B), `languageName`, `provider`, `url` (`/srt/…`), `mimeType`, `score` 0–100, `meta?: ConversionMeta { sourceFormat, encoding, converted, cueCount, firstCueMs, durationMs, warnings[] }`.

`UserConfig` (persisted, keys encrypted with `ENCRYPTION_KEY`): `languages[]`, `subdlApiKey?`, `subsourceApiKey?`, `wyzieApiKey?`, `osApiKey?`, `allowLegacy?`. Never logged raw.

`AppEnv` (frozen at boot by `config/env.ts`): `mode` (desktop|server), `port` (7777), `host` (0.0.0.0), `baseUrl`, `dataDir`, `logLevel`, `providerDeadlineMs` (10 000), `requestDeadlineMs` (15 000), `rateLimitPerMin` (90), `maxSubBytes` (25 MB), `osAllowLegacy`, provider keys, `lan`, `openBrowser`. Overrides: CLI > env vars > platform defaults.

## Failure modes

| Failure | Behavior |
|---|---|
| Provider timeout/5xx/429 | one retry (250–750 ms jitter), then empty result + health row + breaker failure; **search never throws** |
| Circuit breaker | 5 consecutive failures → open 60 s → half-open single probe; success resets |
| Wrong episode | hard reject at `matching/episode.ts` — never ranked |
| Oversized payload | rejected above `MAX_SUB_BYTES` |
| Undetectable encoding | rejected (TV-safe guarantee) |
| No provider result | empty subtitle list per language; English only as fallback when the requested language has zero results |
| API key missing | SubDL/SubSource/Wyzie skipped at zero cost (health row still reported) |
| Port taken | falls back 7777→7787 |
| Stale cache | only complete waves are cached (10 min positive / 5 min negative); truncated/failed runs never cached |

Related: `docs/PROVIDERS.md` (upstream details) · `docs/INSTALL.md` · `docs/DEPLOY.md` · `docs/DESIGN.md`.

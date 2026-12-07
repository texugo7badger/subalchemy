# PUBLISHED — SubAlchemy v0.1.3

**Status: ✅ PUBLISHED** · hop `functional-publish` · 2026-12-07

The functional generation: subtitles on the TV, keyless, under the 10 s
provider deadline. Visual layer untouched by this hop.

## Coordinates

| Field | Value |
|---|---|
| Commit | `306f572af57afac0297b475e8eaab380b388d6b4` (`306f572`) |
| Commit message | `fix: keyless subtitles, Kitsu anime, TV diagnostics` |
| Tag | `v0.1.3` (annotated; tag object `804660fc35904ef89125dd3a037229f769468dfe` → `306f572`) |
| Release URL | https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.3 |
| Release name | SubAlchemy v0.1.3 — keyless subtitles, Kitsu anime, TV diagnostics · `isDraft: false` |
| Pushed | `origin/main` 8e1e6a9..306f572 and `refs/tags/v0.1.3` (new tag, no force) |

## Rebuild decision — SKIPPED (as the hop rule allows), gate re-run anyway

Step 1 applies only if something after `functional-release` changed `src/` or
`public/`. Deterministic check: `find src public -type f -newer
dist/subalchemy-linux-x64` → **empty**. Newest source files all predate the
artifact: `public/assets/app.css` 03:11, `public/assets/app.js` 03:12,
`src/config/constants.ts` 03:36:07, generated `src/generated/assets.ts`
03:37:34 vs binary `dist/subalchemy-linux-x64` 03:37:36. The
`ui-4317-*` evidence (03:42) was a read-only HTTP probe — it wrote only under
`evidence/`. `release/update-manifest.json` + `release/checksums.txt` were
already regenerated 5/5 by `functional-release` at 03:38 from those binaries.

So no rebuild ran, and instead a fresh pre-tag gate was executed this hop:

```
bun run typecheck  → tsc --noEmit, exit 0 (clean)
bun test           → 289 pass / 0 fail, 1859 expect() calls, 16 files
sha256sum -c checksums.txt (from dist/) → 5/5 OK; release/checksums.txt == dist/checksums.txt
```

Live probe of the exact shipped binary (fresh data dir, port 4491):
`GET /<cfg>/manifest.json` → `"version":"0.1.3"`; `GET /api/system/selftest
?type=movie&id=tt0133093` → `{"ok":true,"count":73,...}` (opensubtitles ok,
animetosho reported disabled).

## Assets on the release (10 — verified via `gh release view`)

1. `subalchemy-linux-x64` — 110,139,568 B · `606a10b9…efa8ca`
2. `subalchemy-linux-arm64` — 110,218,232 B · `797a19ad…b3e57`
3. `subalchemy-darwin-x64` — 99,168,560 B · `ca7b9896…468c1`
4. `subalchemy-darwin-arm64` — 90,084,738 B · `a4bb3b1c…1c38c3`
5. `subalchemy-windows-x64.exe` — 116,300,288 B · `4f4a2075…4a531a`
6. `checksums.txt` — sha256 for all five (5/5 verified with `sha256sum -c`)
7. `update-manifest.json` — stable channel, 5/5 artifacts, version 0.1.3
8. `stremio-submission.json` — version 0.1.3, `submittedAt: null`
9. `icon.ico` — Windows icon
10. `icon-512.png` — 512 px icon

## Measured functional numbers (copied from evidence/functional.json — measured, not claimed)

Live run against the rebuilt binary, keyless, **no API keys configured**:

| # | Request (cfg = base64url, allowLegacy omitted → defaults true) | Count | ms |
|---|---|---|---|
| 1 | `/eyJsYW5ndWFnZXMiOlsicG9iIl19/subtitles/movie/tt0133093.json` (pob) | **1** (pt-br) | 1889 |
| 2 | `/eyJsYW5ndWFnZXMiOlsiZW5nIl19/subtitles/series/tt0944947:1:1.json` (eng) | **1** EXACT | 2643 |
| 3 | `…/subtitles/series/kitsu:1555:1:1.json` (eng) | **1** EXACT | 1557 |
| 4 | `…/subtitles/series/kitsu:1555:1.json` (Stremio 2-part Kitsu id) | **1** | 790 |
| 5 | TV manifest (Tizen UA, XFF 192.168.0.50) → 200 | — | 2 |
| 6 | `/api/system/selftest?type=movie&id=tt0133093` | 73 | 24 |

- **v0.1.2 baseline for row 1 was 0 subtitles** (advanced toggle default OFF);
  keyless default now returns 1 — the headline fix.
- Kitsu rows 3–4 were 0 in v0.1.2 (regex + dead AnimeTosho); now OpenSubtitles
  legacy title search answers (20 results) for both id shapes.
- **Deadline: max observed 2643 ms; zero requests ≥ 10 000 ms.**
  AnimeTosho contributes **0 ms** — disabled by default (dead scraping would
  have burned ~5 s); `selftest` reports it `ms:0`.
- TV proof recorded by the server itself: `GET /api/system/requests` →
  `lastTv = {ip: 192.168.0.50, userAgent: "Tizen 9.0", path:
  /<cfg>/manifest.json, status: 200, isTv: true}`.
- Gate: typecheck clean · 289 tests / 0 fail / 1859 expects / 16 files ·
  build 5/5 · checksums 5/5.

## TV test steps (exact — run these, nothing invented)

1. **Install on the PC:** download `subalchemy-<your-OS>` from the release
   URL above, stop the old v0.1.2 process, run the new binary **with no
   flags** — it listens on `0.0.0.0` and prints `Local` and `Rede` URLs
   (default port 7777; fallback 7777–7787).
2. **Configure on the PC:** open `http://127.0.0.1:7777/configure`
   (`/en/configure` for English), pick languages, save. **No API key needed**
   and the advanced *allowLegacy* toggle may stay OFF — keyless legacy now
   defaults on.
3. **TV reaches the server (LAN, never `localhost`):** PC and TV on the same
   Wi-Fi/cable, TCP 7777 open in the firewall (commands in `docs/INSTALL.md`).
   On the TV: Stremio → Addons → **Instalar de URL** → paste
   `http://<PC-LAN-IP>:7777/<cfg>/manifest.json` (the configure page shows
   both URLs and a QR that always points at the LAN IP).
   Example cfg: `eyJsYW5ndWFnZXMiOlsicG9iIl19` = `{"languages":["pob"]}`.
4. **Prove the TV arrived:** on the PC run
   `curl http://127.0.0.1:7777/api/system/requests` → `lastTv` must show the
   TV's IP + User-Agent with `isTv: true` (or use the *Conexão da TV* card on
   the configure page). Empty `lastTv` = network/firewall/URL problem — the
   addon never reached the server; nothing else is wrong yet.
5. **Prove the providers answer:**
   `curl 'http://127.0.0.1:7777/api/system/selftest?type=movie&id=tt0133093'`
   → `ok: true`, `count ≥ 1`, opensubtitles `ok: true`. For anime, hit
   `…/subtitles/series/kitsu:1555:1:1.json` with your cfg → `count ≥ 1`.
6. **Play:** open any movie/series/anime episode on the TV — the subtitle
   appears. If still 0: step 4 first (did the TV arrive?), then step 5
   (did the source answer?). Honest caveat kept from the notes: *not every
   title has a subtitle* — a 0 with `isTv: true` and `ok: true` means this
   specific title has no candidate, not that the chain is broken.

## Verification results (step 5)

| Check | Result |
|---|---|
| `git log` | ✅ HEAD = `306f572 fix: keyless subtitles, Kitsu anime, TV diagnostics` |
| `git ls-remote --tags origin v0.1.3` | ✅ tag object `804660f…` derefs to `306f572…` |
| `gh release view v0.1.3` | ✅ **10/10 assets**, `isDraft: false`, `targetCommitish: main` |
| `sha256sum -c checksums.txt` | ✅ 5/5 OK; `release/` == `dist/` |
| shipped binary manifest | ✅ `"version":"0.1.3"`, selftest `ok:true count:73` |
| step-1 rebuild decision | ✅ SKIP justified (no `src/`/`public/` newer than the binary); gate re-run green |

## Team note (honest)

`olympus-dispatch` is **not in this session's catalog** (checked via search,
same finding recorded by `evidence/functional-release.json`), so no demigod
wave could be dispatched. The hop executed as a single operator over a
strictly sequential chain (decide → gate → commit → tag → push → release →
verify → publish), where each step consumes the previous step's output — no
independent sub-task existed to parallelize.

## Residual manual steps (honest list)

1. **User's real TV test** — steps 1–6 above; not automatable from here.
2. **Docker image not pushed** — `update-manifest.json` references
   `ghcr.io/texugo7badger/subalchemy:v0.1.3`; no `docker build/push` in this hop.
3. **Site manifest not redeployed** — `https://subalchemy.7badger.com/manifest.json`
   still serves the previous version until the VPS/site pipeline runs.
4. **Stremio submission not filed** — `stremio-submission.json` has
   `submittedAt: null` (human step).
5. **Working-tree note** — files modified by work after this hop's commit
   (`README*`, `bun.lock`, `desktop/*`) were deliberately **not** swept into
   the publication commit; only `release/PUBLISHED.md` was committed on top.

## Previous publications

- v0.1.2 — `git show 8e1e6a9:release/PUBLISHED.md`
- v0.1.1 — `git show b3c655d:release/PUBLISHED.md`

No check failed. No success is invented: every number above comes from
command output recorded in this hop or from `evidence/functional.json`.

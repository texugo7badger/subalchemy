# PUBLISHED — SubAlchemy v0.1.5

**Status: ✅ PUBLISHED** · hop `release-0.1.5` · 2026-12-08

Two user-visible facts shipped together: **subtitles show up in Stremio again**
(the addon advertises Stremio-native language codes `pob`/`eng`), and **the app
is now a real desktop program** (background + tray icon, open/quit, opt-in
autostart, secure self-update). This is the background/tray generation that had
never been published — it builds on the never-released 0.1.4 tree.

## Coordinates

| Field | Value |
|---|---|
| Commit | `4aaf299244f56f19c8c7a346b5ad28167e9c6d96` (`4aaf299`) |
| Commit message | `fix: Stremio-native subtitle languages + background/tray app (v0.1.5)` |
| Tag | `v0.1.5` (annotated; remote ref `29e76e70f8605fb94b09718aa9689d3284eddca1`) |
| Release URL | https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.5 |
| Release name | SubAlchemy v0.1.5 — Stremio-native subtitle languages + desktop/tray app |
| Pushed | `origin/main` `fe315e0..4aaf299` and `refs/tags/v0.1.5` (new tag, no force) |
| Update manifest (public) | https://github.com/texugo7badger/subalchemy/releases/latest/download/update-manifest.json |

## Where the Stremio language fix landed

The emission boundary in `src/routes/subtitles.ts` now calls `stremioLang()`
(defined in `src/matching/languages.ts`) for each subtitle row's `lang`, so the
addon emits `pob` / `eng` instead of `pt-br` / `en`; the self-test in
`src/routes/system.ts` uses the same mapping, while provider requests
(`src/providers/wyzie.ts`, `src/providers/subdl.ts`) stay ISO 639-1. Regression
coverage: `tests/stremio-lang.test.ts` (9 tests).

## Version bump (0.1.4 tree → 0.1.5)

| File | Before | After |
|---|---|---|
| `VERSION` | `0.1.4` | `0.1.5` |
| `package.json` | `0.1.3` (drift) | `0.1.5` |
| `src/config/constants.ts` | `0.1.4` | `0.1.5` |
| `release/stremio-submission.json` | `0.1.3` | `0.1.5` |

`release/RELEASE_NOTES.md` and `CHANGELOG.md` gained a 0.1.5 section (pt-BR +
English / pt-BR) leading with the two user-visible facts.

## Gate (real counts, from this hop)

```
bun run typecheck          → tsc --noEmit, exit 0
bun test                   → 342 pass / 0 fail / 2353 expect() calls, 20 files
bun run scripts/verify.ts  → 5/5 checks passed (healthz, version, json 404, request id, security headers)
```

The 342 = the 333 recorded for 0.1.4 plus the 9 Stremio-language tests.

## Rebuild — all five targets

```
bun run tray:embed    → embedded 3/3 tray helpers -> src/generated/tray.ts
bun run icons         → 16–512 px PNGs, icon.ico (56153 B), icon.icns (361021 B)
bun run build:desktop → built 5/5 -> dist/ (236 modules each)
```

Windows icon: Bun 1.4.5 places `.bun` after `.rsrc`, which pe-library refuses to
write ("After Resource section, sections except for relocation are not
supported"). `scripts/patch-exe-icon.ts` now patches the `.rsrc` raw bytes
directly (regenerate blob → rebase RVAs → write in place, section VA room
checked) and reads every frame back: **5 icons, 1 group**, frames byte-identical
to `desktop/icons/icon.ico`, version and manifest resources preserved.

## Assets on the release (10 — verified via `gh release view v0.1.5 --json assets`)

| Asset | Bytes |
|---|---|
| `subalchemy-linux-x64` | 125556912 |
| `subalchemy-linux-arm64` | 125619192 |
| `subalchemy-darwin-x64` | 114585904 |
| `subalchemy-darwin-arm64` | 105622530 |
| `subalchemy-windows-x64.exe` | 131718144 |
| `checksums.txt` | 447 |
| `update-manifest.json` | 1576 |
| `stremio-submission.json` | 756 |
| `icon.ico` | 56153 |
| `icon-512.png` | 90846 |

Manifest is 5/5 with `sha256` + `bytes` per artifact; `release/checksums.txt`
equals `dist/checksums.txt` for the five binaries.

## Smoke of the shipped linux-x64 binary (quoted, not summarised)

Spare port `7791`, throwaway `DATA_DIR=/tmp/subalchemy-v015-CiooiK`,
`--no-open --local-only --tray`, configured install payload
`{"languages":["pt-br","en"],"allowLegacy":true}`:

```
GET /healthz → {"ok":true,"name":"SubAlchemy","version":"0.1.5",...,"mode":"desktop"}

GET /<cfg>/subtitles/movie/tt0816692.json →
{"subtitles":[{"id":"s_6ad40117581a255a5a","url":"http://127.0.0.1:7791/srt/s_6ad40117581a255a5a.srt","lang":"pob","name":"SubAlchemy [PT-BR] · NEUTRAL"},{"id":"s_67937eadc6ee3654b1","url":"http://127.0.0.1:7791/srt/s_67937eadc6ee3654b1.srt","lang":"eng","name":"SubAlchemy [EN] · NEUTRAL"}],"cacheMaxAge":60}
```

`lang` values: `pob`, `eng`. `pt-br` occurrences: **0**. Tray helper extracted
from the packaged binary to `DATA_DIR/traybin/tray_linux_release`, **3566752
bytes**; on this headless host the tray itself degraded as designed
(`tray_unavailable bad-module`) while the server kept serving. Process killed,
port free, `PROCESS_DEAD` confirmed.

## Public update-manifest fetch (step 8)

```
curl -fsSL .../releases/latest/download/update-manifest.json
→ version 0.1.5, artifacts 5/5, hashes match dist/checksums.txt
gh release view v0.1.5 --json tagName → v0.1.5 is the latest release
```

## Residual manual steps (honest list)

1. **User's real desktop run** — the user runs v0.1.3 by hand from
   `/home/texugo/Downloads/subalchemy-linux-x64`; this hop does **not** install
   or touch that instance or his autostart entry. Replacing that binary with the
   0.1.5 one is the next hop's job.
2. **Docker image not pushed** — `update-manifest.json` references
   `ghcr.io/texugo7badger/subalchemy:v0.1.5`; no `docker build/push` in this hop.
3. **Site manifest not redeployed** — `https://subalchemy.7badger.com/manifest.json`
   still serves the older version until the VPS/site pipeline runs.
4. **Stremio submission** — `stremio-submission.json` is version 0.1.5 with
   `submittedAt: null` (human step).

## Team note (honest)

`olympus-dispatch` is **not in this session's catalog**, so no demigod wave could
be dispatched. The hop ran as a single operator over a strictly sequential chain
(bump → gate → build → manifest → smoke → commit → tag → push → release →
verify), where each step consumes the previous one's output; no independent
sub-task existed to parallelize. The one real obstacle (Windows icon) was fixed
in code, not waived.

## Previous publications

- v0.1.3 — `git show fe315e0:release/PUBLISHED.md`
- v0.1.2 — `git show 8e1e6a9:release/PUBLISHED.md`
- v0.1.1 — `git show b3c655d:release/PUBLISHED.md`

No check failed. No success is invented: every number above comes from command
output recorded in this hop or from `evidence/release-0.1.5.json`.

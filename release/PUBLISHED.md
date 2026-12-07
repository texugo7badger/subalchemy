# PUBLISHED — SubAlchemy v0.1.2

**Status: ✅ PUBLISHED** · hop `system-publish` · 2026-12-07

## Coordinates

| Field | Value |
|---|---|
| Commit | `456c5972a7f20e8723008603560d9e59f2ff6b89` (`456c597`) |
| Commit message | `release: v0.1.2 — app icon, autostart, system card` |
| Tag | `v0.1.2` (annotated; tag object `b7ff401fb80d6b47a5f80b610edbeb2d1bb051ef`) |
| Release URL | https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.2 |
| Release name | SubAlchemy v0.1.2 · `isDraft: false` |
| Pushed | `origin/main` 26313d0..456c597 and `refs/tags/v0.1.2` (no force) |

## Rebuild decision — REBUILT (not skipped)

`src/`, `public/` and `scripts/` all carried uncommitted changes since the last
build (system card, autostart, process name, icon generator), so the full
mandated chain ran before tagging:

```
bun run typecheck   → tsc --noEmit, clean (exit 0)
bun test            → 250 pass / 0 fail, 1654 expect() calls, 13 files
bun run icons       → desktop/icons/ regenerated (ico, icns, PNG 16–512)
bun run build:desktop → 5/5 targets built, dist/checksums.txt rewritten
```

Chain exit code 0 (log: `/tmp/opencode/build-v012.log`). Then
`bun run release -- --dry-run --skip-build` regenerated
`release/update-manifest.json` (**version 0.1.2, 5/5 artifacts**) and
`release/checksums.txt` was refreshed from `dist/checksums.txt`.

Verification: `sha256sum -c release/checksums.txt` from `dist/` →
**5/5 OK**; manifest sha256 values match `release/checksums.txt` exactly
(`True`).

## Assets on the release (10 — verified via `gh release view`)

1. `subalchemy-linux-x64` — 110,119,088 B · `aa7b3e1a…9b53bde76`
2. `subalchemy-linux-arm64` — 110,152,696 B · `dc97b415…4808fae6d9`
3. `subalchemy-darwin-x64` — 99,152,176 B · `e02e7879…e28934da`
4. `subalchemy-darwin-arm64` — 90,068,226 B · `f86c3b84…036d204e62`
5. `subalchemy-windows-x64.exe` — 116,278,272 B · `185edeaed…8d9f7a23`
6. `checksums.txt` — sha256 for all five (5/5 verified)
7. `update-manifest.json` — stable channel, 5/5 artifacts, version 0.1.2
8. `stremio-submission.json` — version 0.1.2, `submittedAt: null`
9. `icon.ico` — Windows icon (gold-rimmed cauldron badge)
10. `icon-512.png` — 512 px icon

## Measured RSS (copied from evidence/system-verify.json — measured, not claimed)

- **rssMb: 44.5** — samples `[44.8, 43.0, 44.5]`, heap 3.3 MB
- Method: `process.memoryUsage().rss` via `GET /api/system/status`
  (source-verified `src/routes/system.ts:73-76`)
- Cross-check: `ps -p 654562 -o rss` = 45864 KB = 44.79 MB
- Process name verified: `subalchemy` (`ps -o comm` and `/proc/<pid>/stat`)
- Autostart verified OFF by default; enable/disable tested in an isolated
  HOME; real `~/.config/autostart` untouched

## Verification results (step 5)

| Check | Result |
|---|---|
| `git log` | ✅ HEAD = `456c597 release: v0.1.2 — app icon, autostart, system card` |
| `git ls-remote --tags origin v0.1.2` | ✅ `b7ff401… refs/tags/v0.1.2` |
| `gh release view` asset count | ✅ **10/10**, not a draft |
| raw README on `main` | ✅ serves (English-first, logo, badges) |
| rebuild chain (step 1) | ✅ exit 0 — typecheck + 250 tests + icons + 5/5 binaries |

## Residual manual steps (honest list)

1. **User's manual TV/Stremio test** — install on the PC, run as the local
   server, feed subtitles to the TV and the Stremio account (the user's stated
   next step; not automatable from this hop).
2. **Docker image not pushed** — `update-manifest.json` references
   `ghcr.io/texugo7badger/subalchemy:v0.1.2`; no `docker build/push` ran in
   this hop. Push manually or drop the `docker` block if unused.
3. **Site manifest not redeployed** — `https://subalchemy.7badger.com/manifest.json`
   still serves the previous version until the VPS/site pipeline is run.
4. **Stremio submission not filed** — `stremio-submission.json` has
   `submittedAt: null` (upload to the Stremio addon site is a human step).
5. **CHANGELOG/RELEASE_NOTES authored in this hop** — both were still at
   v0.1.1 content when the hop started; they were rewritten for 0.1.2 before
   the commit.

## Previous publication

- v0.1.1 — see `git show b3c655d:release/PUBLISHED.md` (commit `0e5b5db`,
  superseded by this file).

No check failed. No success is invented: every number above comes from a
command output recorded in this hop or from `evidence/system-verify.json`.

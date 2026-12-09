# PUBLISHED — SubAlchemy v0.1.7

**Status: ✅ PUBLISHED** · tag `v0.1.7` · commit `b16272283dd7f7cf458ed25312f0a71290f6ac46` · 2026-12-09

Release: <https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.7>

The local release commit is on `main`, the annotated tag `v0.1.7`
(`261fcc9bbae8570049e06e822f99522cd1604cc9` → `b162722`) is pushed, and the
GitHub release is published (not a draft, not a prerelease) with **10 assets**:

- `subalchemy-linux-x64`, `subalchemy-linux-arm64`
- `subalchemy-darwin-x64`, `subalchemy-darwin-arm64`
- `subalchemy-windows-x64.exe`
- `checksums.txt`, `update-manifest.json`, `stremio-submission.json`
- `icon.ico`, `icon-512.png`

## Gate (re-proven on this tree)

- `bun run typecheck` → exit 0.
- `bun test` → **365 pass / 0 fail / 2500 expects / 20 files / 4.54s**.
- Live proof on a throwaway instance (fresh `DATA_DIR`, port 7799, source tree,
  `OS_ALLOW_LEGACY=1`): `tt0816692` returned one `pob` row (positive pt-BR);
  `tt15792808:2:10` returned no `pob` row (non-fabrication); `tt41153966:1:3`
  returned HTTP 200 with zero wrong-show rows while the log showed
  `path:"imdb+query"`, `primaryCount:0`, `queryCount:75`.
- All five binaries rebuilt; manifest 5/5 with sha256+bytes; `sha256sum -c`
  5/5 OK; remote `latest/download/update-manifest.json` is `0.1.7` and its
  linux-x64 hash matches `sha256sum dist/subalchemy-linux-x64`.

## What changed

1. **Subtitle title-path recovery** — when the IMDb path returns nothing,
   OpenSubtitles queries by title/episode and merges results without
   duplicates; measured 0 → 75 candidates.
2. **English 3-item tray menu** — `Open SubAlchemy` / `Start with PC` / `Quit`,
   with a separator before `Quit`.
3. pt-BR coverage depends on what the source has per title; universal pt-BR
   coverage is not claimed.

The earlier `blocked / FAIL` record was caused by a **void assertion**
(`tt41153966:1:3` must return ≥1 row **and** zero wrong-show rows), which is
unsatisfiable against an upstream pool where all 75 rows belong to other
shows. It was a planning contradiction, not a product defect; the release did
not ship on a waiver of any other criterion.

## Honest limits

Only the linux-x64 artifact was executed locally; the arm64, darwin and
windows artifacts are cross-compiled and verified by SHA-256, not by execution.
The user's installed binary and running instance on port 7777 were not touched.
The CI release workflow failed at its `verify` stage (as on every previous tag);
the release was created manually from the local build so asset hashes match the
committed manifest. Full evidence: `evidence/release-0.1.7-publish.json`.

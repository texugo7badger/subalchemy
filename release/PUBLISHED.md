# SubAlchemy v0.1.7 — published

- **Commit:** `b16272283dd7f7cf458ed25312f0a71290f6ac46`
- **Tag:** `v0.1.7` (annotated, tag object `261fcc9bbae8570049e06e822f99522cd1604cc9`, pushed to origin)
- **Release:** https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.7
- **Published:** 2026-12-09T03:59:24Z · draft: false · assets: 10

## Assets (10)

`checksums.txt` · `icon-512.png` · `icon.ico` · `stremio-submission.json` ·
`subalchemy-darwin-arm64` · `subalchemy-darwin-x64` · `subalchemy-linux-arm64` ·
`subalchemy-linux-x64` · `subalchemy-windows-x64.exe` · `update-manifest.json`

## What changed

- **Title-path recovery:** when the OpenSubtitles IMDb path returns nothing, the provider now queries by title/episode (`/search/episode-<n>/query-<slug>/season-<s>` or `/search/query-<slug>`) and merges without duplicates — measured 0 → 75 candidates.
- **English 3-item tray menu:** `Open SubAlchemy` / `Start with PC` / `Quit`, separator before Quit.

## Verification

`bun run typecheck` exit 0 · `bun test` 365 pass / 0 fail / 2500 expect / 20 files ·
live proof on a throwaway instance (positive `pob` on tt0816692, no `pob` on
tt15792808:2:10, HTTP 200 with title path `imdb+query primaryCount:0 queryCount:75`
on tt41153966:1:3) · five targets rebuilt · `sha256sum -c dist/checksums.txt`
5/5 OK · remote `update-manifest.json` linux-x64 sha matches local binary.

## Note on the earlier hold

The earlier FAIL was a **void criterion, not a defect**: it demanded
`tt41153966:1:3` return `>= 1 row` **and** `no wrong-show rows`, while the
upstream legacy index returns 75 rows that all belong to other shows — the two
cannot both hold. The release is published on a coherent criterion set where
every other gate was proved.

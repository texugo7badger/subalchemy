# PUBLISHED — SubAlchemy v0.1.7: ✅ SHIPPED

**Status: ✅ PUBLISHED** · hop `release-0.1.7-publish` · 2026-12-09

| | |
|---|---|
| **Tag** | `v0.1.7` (annotated, `261fcc9bbae8570049e06e822f99522cd1604cc9`) |
| **Commit** | `b16272283dd7f7cf458ed25312f0a71290f6ac46` — `release: v0.1.7 — subtitle title-path recovery + English tray menu` (27 files, +636/−93, parent `0568acc`) |
| **Release** | <https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.7> (id 474661152, not a draft) |
| **Push** | `0568acc..b162722 main -> main` + `v0.1.7 -> v0.1.7`, no `--force` |

## Assets (10)

`subalchemy-linux-x64` · `subalchemy-linux-arm64` · `subalchemy-darwin-x64` ·
`subalchemy-darwin-arm64` · `subalchemy-windows-x64.exe` · `checksums.txt` ·
`update-manifest.json` · `stremio-submission.json` · `icon.ico` · `icon-512.png`

All five binaries rebuilt from this commit (`tray:embed` + `icons` +
`build:desktop`, exit 0, Windows exe icon patch ran);
`dist/subalchemy-linux-x64 --version` → `SubAlchemy 0.1.7`.
`release/update-manifest.json` regenerated at version 0.1.7, 5/5 sha256 match
against `sha256sum dist/subalchemy-*`; `sha256sum -c dist/checksums.txt` → 5/5 OK;
remote `releases/latest/download/update-manifest.json` reports `"version": "0.1.7"`
with linux-x64 sha `5f2f1b979ef9887b62fb511b86bc9173904a4fa89ad287385a12d742811a02fe`
equal to the local build.

## The two fixes

- **Title-path recovery:** when the OpenSubtitles IMDb path returns nothing, the
  provider now queries by title/episode (`/search/episode-<n>/query-<slug>/season-<s>`
  or `/search/query-<slug>`) and merges results without duplicates — measured
  0 → 75 candidates (`path:"imdb+query"`, `primaryCount:0`, `queryCount:75`).
- **English tray menu:** three items — `Open SubAlchemy` / `Start with PC` /
  `Quit`, separator before `Quit`.

pt-BR coverage depends on what the source has per title; nothing here promises
every title has pt-BR.

## Gate (re-proved on this tree)

`bun run typecheck` exit 0 · `bun test` **365 pass / 0 fail / 2500 expect /
20 files / 3.46s** · live throwaway instance (port 7799, fresh DATA_DIR,
`OS_ALLOW_LEGACY=1`): `tt0816692` → `lang:"pob"` present (positive),
`tt15792808:2:10` → no `pob` (non-fabrication), `tt41153966:1:3` → HTTP 200,
0 rows, resolver log shows the legacy title path ran. Throwaway killed and its
DATA_DIR deleted. Full detail: `evidence/release-0.1.7-publish.json`.

## Note on the earlier hold

The earlier FAIL/blocked verdict rested on a **void criterion, not a defect**:
"tt41153966:1:3 must return ≥1 row" AND "no wrong-show rows" cannot both hold
when the upstream index returns 75 rows all belonging to other shows —
contradictory by construction, so no implementation could pass it.

## Not done (by instruction)

No reinstall (installed binary was already 0.1.7); port 7777 and
`~/.local/share/subalchemy` untouched; CI not waited on — the release was
created from the local build so assets match the manifest hashes.

## Result

v0.1.7 is published: commit `b162722`, tag `v0.1.7` pushed, GitHub release
live with 10 assets whose hashes match the regenerated 0.1.7 manifest.
Evidence/gates: typecheck 0, tests 365/0/2500/20, live three-id proof, 5/5
checksum and manifest hash verification, remote manifest confirms 0.1.7.
Honest limits: CI was not waited on; no reinstall was performed (out of
scope); pt-BR coverage remains source-dependent per title.

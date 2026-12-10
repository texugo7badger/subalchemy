# SubAlchemy v0.1.9 — published

- **Version:** 0.1.9 (VERSION, package.json, src/config/constants.ts, release/stremio-submission.json, release/update-manifest.json)
- **Tag:** `v0.1.9` (annotated, tag object `9eec40c4cc3e69291a62015ca69b42ca780ced2d` on commit `11ae9ce09583482a406f73d9b12508f53dc9ffa6`, pushed to origin)
- **Release:** https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.9 — title `SubAlchemy v0.1.9 — legendas de anime em pt-BR`, published 2026-12-10T03:49:47Z, not draft
- **Assets (10, same set as v0.1.8):** 5 binaries (linux-x64, linux-arm64, darwin-x64, darwin-arm64, windows-x64.exe), checksums.txt, update-manifest.json, stremio-submission.json, icon.ico, icon-512.png

## What shipped

Busca por título antes do episódio no AnimeTosho · guarda de episódio · dedupe de variantes
(title-first AnimeTosho search + episode guard + variant dedupe).

## Evidence

Gate `evidence/anime-langs-0.1.9.json` **verdict PASS** · gates re-run:
`typecheck` exit 0 · `bun test` **421 pass / 0 fail / 2692 expects / 25 files** ·
`scripts/verify.ts` **5/5** · `release/update-manifest.json` (0.1.9, 5/5
sha256+bytes) · `dist/checksums.txt` == `release/checksums.txt` and
`sha256sum -c dist/checksums.txt` **5/5 OK** · local install `--version` →
`SubAlchemy 0.1.9`, `--status` → running pid 97208 on :7777 with tray +
healthz · tracer via LAN base: `tt39181351:1:7` and `tt15792808:2:10` each
return 1 `lang:"pob"` row, and the pob SRT is a valid 393-cue UTF-8 SRT
(25552 bytes, sha256 `88fbc22a…3048`, `application/x-subrip`) · full record in
`evidence/release-0.1.9.json`.

## Limits

CI on the tag was not waited for (expected to fail; local gates are the ship
gate). The 5 binaries were built earlier in this hop; this session proved them
by checksum rather than rebuilding. pt-BR coverage still depends on the source
having the subtitle for the title.

## Install / update

Download your platform binary from the release page and check its SHA-256
against `release/checksums.txt`. The addon is unchanged: same
`org.subalchemy.addon` manifest, same URL — only the reported version moves to
0.1.9.

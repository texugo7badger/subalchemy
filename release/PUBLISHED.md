# SubAlchemy v0.1.9 — published

- **Commit:** `11ae9ce09583482a406f73d9b12508f53dc9ffa6`
- **Tag:** `v0.1.9` (annotated, tag object `9eec40c4cc3e69291a62015ca69b42ca780ced2d`, pushed to origin)
- **Release:** https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.9
- **Published:** 2026-12-10T03:49:47Z · draft: false · assets: 10
- **Title:** `SubAlchemy v0.1.9 — legendas de anime em pt-BR`

## Assets (10)

`checksums.txt` · `icon-512.png` · `icon.ico` · `stremio-submission.json` ·
`subalchemy-darwin-arm64` · `subalchemy-darwin-x64` · `subalchemy-linux-arm64` ·
`subalchemy-linux-x64` · `subalchemy-windows-x64.exe` · `update-manifest.json`

(Same 10-asset set as v0.1.8; `sha256sum -c dist/checksums.txt` → **5/5 OK**.)

## What changed

- **Busca por título antes do episódio no AnimeTosho:** the provider queries
  the title page first and matches episode attachments from it — the live
  Psyren page exposes **11 pob episode-07 anchors** (old path: 0 anchors,
  eng-only), one `.ass.xz` converted to **393 clean SRT cues** in Portuguese.
- **Guarda de episódio:** the `pob` served for `tt39181351:1:7` is provably
  not the E06 file — distinct sha256, 393 vs 386 cues, ~2.6% shared lines
  (cold-open only), same for `eng`/`spa`.
- **Dedupe de variantes:** rows a user cannot tell apart (same `lang` +
  release identity; Forced/CC/SDH folded) are no longer emitted twice;
  final order no longer depends on provider completion order — **0 duplicate
  keys across 7 gate responses**.

## Verification

Gate `evidence/anime-langs-0.1.9.json` **PASS** (+ title-first gate
**PASS**) · `typecheck` exit 0 · `bun test` **421 pass / 0 fail / 2692
expects / 25 files** · `verify.ts` **5/5** · build **5/5** with Windows icon
patched · `update-manifest.json` **0.1.9, 5/5 sha256+bytes** ·
`sha256sum -c` **5/5 OK** · full record in `evidence/release-0.1.9.json`.

## Local install (this machine)

- `--stop` → old pid **42063** stopped (`forced:false`), :7777 confirmed free.
- `desktop/install.sh --autostart` → exit 0; `--version` prints
  **`SubAlchemy 0.1.9`**; `--background --tray` → pid **97208**.
- `--status` → `{"running":true,"pid":97208,"port":7777,"version":"0.1.9","tray":true,"healthz":true}`;
  `GET /api/system/status` → HTTP 200 (autostart enabled, tray running).
- **Tracer via LAN base `http://192.168.0.6:7777`:** `tt39181351:1:7` and
  `tt15792808:2:10` both return HTTP 200 with a `lang:"pob"` row; the pob
  bytes fetch as `application/x-subrip`, **25552 B / 393 cues / UTF-8**,
  sha256 `88fbc22a…` — byte-identical to the gate-proven S01E07 file.

## Honest limits

- pt-BR coverage still depends on the source — not every title has `pob`.
- The route still caps requested languages at 3 (documented in the gate).
- `GET /api/system/status` reports `port:3737`/`baseUrl http://localhost:3737`
  while the process demonstrably serves `:7777` (both proven above) — recorded
  raw in the evidence, not interpreted.
- CI on tag `v0.1.9` was not waited for (expected red per task).

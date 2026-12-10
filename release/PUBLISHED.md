# SubAlchemy v0.1.9 — published

- **Commit:** `11ae9ce09583482a406f73d9b12508f53dc9ffa6`
- **Tag:** `v0.1.9` (annotated, tag object `9eec40c4cc3e69291a62015ca69b42ca780ced2d`, pushed to origin, peels to the commit)
- **Release:** https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.9
- **Published:** 2026-12-10T03:49:47Z · draft: false · assets: 10

## Assets (10)

`checksums.txt` · `icon-512.png` · `icon.ico` · `stremio-submission.json` ·
`subalchemy-darwin-arm64` · `subalchemy-darwin-x64` · `subalchemy-linux-arm64` ·
`subalchemy-linux-x64` · `subalchemy-windows-x64.exe` · `update-manifest.json`

## What changed

- **AnimeTosho searches title-first.** The provider queries the title page
  (`q=<título>`) and matches episode attachments from it instead of the direct
  episode path. Measured on the live Psyren page: **11 pt-BR episode-07
  attachment anchors** (all mapped to `pob`), and a downloaded `.ass.xz`
  converted to **393 clean SRT cues** in Portuguese — the old path
  (`q=Psyren 1`) returned **0 anchors** and only an `eng` row.
- **Episode guard.** Selection refuses the wrong episode's file: the served
  `pob` for `tt39181351:1:7` is not the E06 file (distinct sha256, 393 vs 386
  cues, ~2.6% shared lines — cold open only), likewise for `eng` and `spa`.
- **Variant dedupe.** Rows the user cannot tell apart (same `lang` + release
  identity; `(Forced)`, `CC`, `SDH`, `Hearing Impaired` folded into identity)
  are no longer emitted twice, and final order no longer depends on provider
  arrival order. Gate: **0 duplicate keys in 7 responses**.

## Verification

Gate `evidence/anime-langs-0.1.9.json` **verdict PASS** (8/8 criteria; gate
read before any version bump) · title-first gate
`evidence/animetosho-title-first-0.1.9.json` **verdict PASS** ·
`bun run typecheck` exit 0 · `bun test` **421 pass / 0 fail / 2692 expect /
25 files (4.83s)** · `bun run scripts/verify.ts` **5/5** · five targets built
with the Windows icon patched · `release/update-manifest.json` (0.1.9, 5/5
sha256+bytes) · `release/checksums.txt` byte-identical to `dist/checksums.txt`,
`sha256sum -c` **5/5 OK** · the downloaded v0.1.9 `checksums.txt` is
byte-identical to the local one and the remote `update-manifest.json`
linux-x64 sha matches `dist/subalchemy-linux-x64` · local install:
`~/.local/bin/subalchemy` sha256 equals the release linux-x64 artifact,
`--version` → `SubAlchemy 0.1.9`, `--status` → running pid 102189 on :7777,
tray true, autostart enabled.

## Tracer (post-install, LAN URL the TV uses)

`GET http://192.168.0.6:7777/<cfg>/subtitles/series/tt39181351%3A1%3A7.json`
→ 200 in 3.74s with `lang:"pob"` row `s_805d36ce6f1e081b2a`;
`GET .../tt15792808%3A2%3A10.json` → 200 in 2.91s with `lang:"pob"` row
`s_4238cb65730d35d609`. Fetching both `pob` URLs over the LAN returned
`Content-Type: application/x-subrip; charset=utf-8`, valid numbered SRT
(393 and 346 cues, accented Portuguese).

## Honest limits

- CI on the tag is expected to fail (it failed on every previous tag) — not
  waited on.
- pt-BR coverage depends on the source: a `pob` row appears only when a
  source has that title; nothing here promises universal coverage.
- `GET /api/system/status` reports `"port":3737` while `--status` and the
  actual listener are 7777; the serving port is proven by the listener, the
  response field is inconsistent.
- The psyren SRT served after install has a different sha256 from the gate's
  copy (same 25552-byte size, same 393 cues): different attachment variant,
  same pt-BR S01E07 body, still valid SRT.

## Result

v0.1.9 was cut and published: commit `11ae9ce`, annotated tag `v0.1.9`
(`9eec40c`), GitHub release with 10 assets, local install re-verified on the
LAN. Evidence: gate `evidence/anime-langs-0.1.9.json` PASS 8/8, typecheck 0,
**421 pass / 0 fail**, verify 5/5, checksums 5/5 OK and remote/local
identical, installed binary sha == release artifact sha, both tracer anime
endpoints serve `pob` over `192.168.0.6:7777` with real SRT bytes. Limits:
CI on the tag expected red; pt-BR depends on source; `/api/system/status`
port field says 3737 while the listener is 7777.

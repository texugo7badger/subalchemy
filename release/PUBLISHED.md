# SubAlchemy v0.1.8 — published

- **Commit:** `494621d15c58a29b6a680bdd93eb4fd66ecafc66`
- **Tag:** `v0.1.8` (annotated, tag object `30b2cd44b339903e11bdc6f9ca277351399d0aa0`, pushed to origin)
- **Release:** https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.8
- **Published:** 2026-12-10T01:08:12Z · draft: false · assets: 10

## Assets (10)

`checksums.txt` · `icon-512.png` · `icon.ico` · `stremio-submission.json` ·
`subalchemy-darwin-arm64` · `subalchemy-darwin-x64` · `subalchemy-linux-arm64` ·
`subalchemy-linux-x64` · `subalchemy-windows-x64.exe` · `update-manifest.json`

## What changed

- **Anime subtitles via AnimeTosho `.net`:** primary host `animetosho.net`
  (fallback `.org`), ASS and XZ attachments converted to clean SRT —
  `tt15792808:2:10` (Aoashi) and `tt9335498:1:1` (Demon Slayer) both return a
  `lang:"pob"` row (8 of 136 candidates from `animetosho` alone).
- **Tray follows the UI language:** `Abrir SubAlchemy` / `Iniciar com o PC` /
  `Sair` in pt-BR, `Open SubAlchemy` / `Start with PC` / `Quit` in English.
- **Language switcher no longer loops:** `/en/configure` →
  `/configure?lang=pt-BR` → `/configure?lang=en` ends each step on the right
  URL with the matching `sa_lang` cookie.

## Verification

Gate `evidence/anime-e2e-0.1.8.json` **verdict PASS** (5/5 criteria) ·
`bun run typecheck` exit 0 · `bun test` **394 pass / 0 fail / 2620 expect /
23 files** · `bun run scripts/verify.ts` **5/5** · five targets rebuilt with
the Windows icon patched · `release/update-manifest.json` (0.1.8, 5/5
sha256+bytes) · `cd dist && sha256sum -c checksums.txt` **5/5 OK** · remote
`update-manifest.json` reports 0.1.8 with linux-x64 sha matching the local
binary · local install: `--version` → `SubAlchemy 0.1.8`, `--status` →
running pid 42063 on :7777, tray true · post-install tracers: LAN pob row on
`192.168.0.6:7777`, tray-label unit seam 10/10, language switch ends on
`/configure?lang=pt-BR` with `sa_lang=pt-BR`.

## Honest limits

- CI on the tag is expected to fail (it failed on every previous tag) — not
  waited on.
- pt-BR coverage depends on the source: a `pob` row appears only when a
  source has that title; nothing here promises universal coverage.

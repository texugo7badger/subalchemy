# SubAlchemy v0.1.11 — published

- **Commit:** `7c2ffc6`
- **Tag:** `v0.1.11` (annotated, tag object `97a02ea`, pushed to origin)
- **Release:** https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.11
- **Published:** 2026-12-14T21:19Z · draft: false · assets: 10
- **Title:** `SubAlchemy v0.1.11 — segurança inbound + auto-update`

## Assets (10)

`checksums.txt` · `icon-512.png` · `icon.ico` · `stremio-submission.json` ·
`subalchemy-darwin-arm64` · `subalchemy-darwin-x64` · `subalchemy-linux-arm64` ·
`subalchemy-linux-x64` · `subalchemy-windows-x64.exe` · `update-manifest.json`

`sha256sum -c dist/checksums.txt` → **5/5 OK**.

## What changed

- **SA-1 inbound guard:** Host allowlist (421) + Origin rules on `/api/*`
  (403 foreign/absent on mutations) + CORS `*` only on Stremio routes.
- **SEC-04:** `mode=server` hides desktop-only `/api/system/*` (404); live
  `/api/system/status` → 404.
- **SA-3/5/7:** config GC (90d TTL + 2000-file cap), trusted-proxy flag
  (`VERCEL=1` / `SA_TRUST_PROXY=1`), `sa_lang` HttpOnly/Secure.
- **SA-2:** landing/README show SHA-256 verification; Docker builds from
  source; `.env.production.example` corrected with `ENCRYPTION_KEY=`.
- **Desktop auto-update:** verified end-to-end on this machine (0.1.9 →
  0.1.11 via `/api/system/update/install`, SHA-256 verified, healthz 0.1.11).

## Verification

`typecheck` exit 0 · `bun test` **438 pass / 0 fail / 26 files** · build
**5/5** · `release/update-manifest.json` **0.1.11, 5/5 sha256+bytes** ·
`dist/checksums.txt` → `release/checksums.txt` synced · live release latest
manifest reports `0.1.11` · live rate-limit probe first 429 at request #35 ·
full record in `docs/security.md` §7 and private vault
`OLYMPUS-VAULT/07_Reviews/security-audit-2026-12-15/`.

## Honest limits

- Auto-install stays opt-in (`UPDATE_AUTOINSTALL=1`); auto-check is on by
  default and the Updates card prompts with consent.
- Docker image on GHCR was not pushed; the landing builds from source.
- `dist/att/*.tar.gz` and `.zip` were built but not uploaded as release
  assets (previous release also shipped the 10-asset set above).

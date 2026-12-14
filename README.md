<p align="center">
  <img src="public/assets/logo.svg" width="132" alt="SubAlchemy — cauldron and subtitle scroll" />
</p>

<h1 align="center">SubAlchemy</h1>

<p align="center"><strong>Universal subtitles for Stremio — on your PC, on your TV, on your VPS.</strong></p>

<p align="center">
  <a href="https://github.com/texugo7badger/subalchemy/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/texugo7badger/subalchemy?color=F0B429&label=release" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-F0B429.svg" /></a>
  <a href="https://bun.sh"><img alt="Runtime: Bun 1.x" src="https://img.shields.io/badge/runtime-Bun%201.x-000?logo=bun" /></a>
  <a href="https://www.stremio.com"><img alt="Stremio addon" src="https://img.shields.io/badge/Stremio-addon-7B5BF2" /></a>
</p>

<p align="center"><strong>English</strong> · <a href="README.pt-BR.md">Português (Brasil)</a></p>

---

SubAlchemy is a **Stremio subtitle addon** that runs as a **single foreground executable** on Windows, Linux, or macOS. It fetches subtitles from five sources, converts **VTT, ASS, SSA, ZIP, XZ and GZ into clean SRT on the fly**, and serves the exact headers that Tizen and Android TV players expect. Your PC becomes the subtitle server for the TV and Stremio — no account, no cloud dependency — and the same binary deploys to a VPS.

> **The problem it solves.** Samsung Tizen 9 and several TV players do not load WebVTT or ASS subtitles inside Stremio, and most community uploads for movies and anime are exactly those formats. Cloud-hosted addons also collect `403` responses from OpenSubtitles datacenter IPs. SubAlchemy converts every format to SRT and lets the server live at home, where the connection is clean — or on a VPS with an official key.

## Screenshots

| Landing (English) | Configure (English) |
| --- | --- |
| [![Landing page](docs/screenshots/landing-en-hero.png)](docs/screenshots/landing-en.png) | [![Configure page](docs/screenshots/configure-en-hero.png)](docs/screenshots/configure-en.png) |

Portuguese versions: [landing](docs/screenshots/landing-pt-BR.png) · [configure](docs/screenshots/configure-pt-BR.png). Both locales ship in the same binary: `/` and `/configure` in **pt-BR**, `/en` and `/en/configure` in **English**, with a language switcher and a `sa_lang` cookie.

## Features

- **Five sources, one result list:** OpenSubtitles, AnimeTosho, SubDL, SubSource and Wyzie searched in parallel with per-provider deadlines, deduplication and a circuit breaker.
- **Format alchemy:** SRT, VTT, ASS, SSA, ZIP, XZ and GZ — detected by magic bytes, not filename — plus Shift-JIS/Big5/GBK/Windows-1252 encoding recovery and subtitle-ad removal that preserves dialogue.
- **Quality-first matching:** strict `SxxExx` parsing, wrong-episode hard reject, first-cue offset ≤ 180s, duration ratio 0.45–1.30, episode score that dominates, SDH penalty and FPS-retiming when the runtime reveals a 23.976/25 mismatch.
- **Complete choices:** returns the best subtitle **per requested language (up to 3)** instead of a single result; English is a fallback only when no requested language exists.
- **TV-safe delivery:** `/srt/:id.srt` with CORS, `application/x-subrip; charset=utf-8`, `nosniff`, `Content-Disposition`, immutable cache, ETag/304, gzip and **Range 206**.
- **Runs in the background with a tray icon:** one executable, no service, no daemon — start it hidden (`--background --tray`), close every window, and the TV keeps working; `subalchemy --stop` ends it cleanly. `--local-only` keeps it on loopback; the default binds the LAN so the TV works out of the box.
- **Bilingual UI:** pt-BR and English, with QR/copy install link, language priority chips, key test buttons, encrypted config and cookie-based restore.
- **VPS-ready:** multi-stage Docker, shared Traefik TLS, systemd unit, healthcheck, non-root runtime, persistent `/data`.
- **Security:** SSRF guard (private/loopback/metadata blocked), rate limiting, strict CSP on the UI, secrets redacted from logs and encrypted at rest.

## Quick start

### 1. Download

| Platform | Asset |
| --- | --- |
| Windows x64 | [`subalchemy-windows-x64.exe`](https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-windows-x64.exe) |
| Linux x64 | [`subalchemy-linux-x64`](https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-linux-x64) |
| Linux arm64 | [`subalchemy-linux-arm64`](https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-linux-arm64) |
| macOS Intel | [`subalchemy-darwin-x64`](https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-darwin-x64) |
| macOS Apple Silicon | [`subalchemy-darwin-arm64`](https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-darwin-arm64) |

Checksums: [`release/checksums.txt`](release/checksums.txt). Verify before running — Linux: `grep ' subalchemy-linux-x64$' checksums.txt | sha256sum -c -`; macOS: `grep ' subalchemy-darwin-arm64$' checksums.txt | shasum -a 256 -c -`; Windows: compare `(Get-FileHash .\subalchemy-windows-x64.exe -Algorithm SHA256).Hash.ToLower()` with the line in `checksums.txt`. Windows may show SmartScreen for an unsigned binary; macOS may need `xattr -d com.apple.quarantine ./subalchemy-darwin-arm64`.

### 2. Run

```bash
chmod +x ./subalchemy-linux-x64        # Linux / macOS
./subalchemy-linux-x64                 # opens http://127.0.0.1:7777/configure
./subalchemy-linux-x64 --background --tray   # hidden, tray icon, no terminal
```

Better: use the installer (next section) so it starts from the app menu with an
icon, keeps running with every window closed, and stops cleanly with `--stop`.

The server binds `0.0.0.0`, prints the local and LAN URLs, and falls back to the next free port (7777–7787). Useful flags:

```bash
./subalchemy --local-only --no-open          # loopback only, do not open a browser
./subalchemy --port 8080 --lan              # explicit port, keep LAN access
./subalchemy --background --tray             # detached server + tray icon
./subalchemy --open                         # open /configure (starts background if needed)
./subalchemy --status                       # JSON: running (0) or stopped (3)
./subalchemy --stop                         # stop the registered instance
./subalchemy --server --host 0.0.0.0        # VPS / headless mode
./subalchemy --version
```

Data lives under `~/.local/share/subalchemy` (Linux), `~/Library/Application Support/SubAlchemy` (macOS) or `%LOCALAPPDATA%\SubAlchemy` (Windows).

### 3. Install in Stremio

1. Keep SubAlchemy running on the PC.
2. Open `/configure` (pt-BR) or `/en/configure` (English), pick up to three languages in priority order, optionally paste provider keys, then use **Install in Stremio** or copy the manifest URL / scan the QR.
3. On the TV, Stremio → **Addons** → **Install from URL** → paste `http://<PC-LAN-IP>:7777/<config>/manifest.json`.
4. Allow TCP `7777` through the PC firewall and keep the TV and the PC on the same network. The PC must stay on while you watch.

The addon id is `org.subalchemy.addon`; existing installs keep working, and the `stremioAddonsConfig` signature is preserved for the catalog.

## Icon, tray and background

SubAlchemy ships the **gold-rimmed cauldron badge** as its app icon on every OS, generated from `public/assets/logo.svg` by `bun run icons` (→ `desktop/icons/`). Installers wire it into the app itself — the Windows **.exe carries the icon in its PE resource** (`scripts/patch-exe-icon.ts`, resedit, pure JS, run after every Windows build and read back to prove the icon group), not just the shortcut.

It is a **background app with a tray icon**: closing every window does not stop the server — the Stremio addon keeps answering until *Stop*.

| OS | Install | Icon shows up as | Runs as |
| --- | --- | --- | --- |
| Linux | `sh desktop/install.sh [--autostart]` | menu entry `SubAlchemy` (`.desktop` + `icon-256.png`) with *Open settings* and *Stop* actions | tray icon (`--tray`), no terminal |
| Windows | `powershell -ExecutionPolicy Bypass -File desktop\install.ps1 [-Autostart] [-DesktopShort]` | PE icon in `subalchemy.exe` + Start Menu/Desktop shortcut (`icon.ico`) → `wscript.exe launcher.vbs` | tray icon, **no console window** |
| macOS | `sh desktop/install-macos.sh [--autostart]` | `~/Applications/SubAlchemy.app` with `icon.icns` (`LSUIElement=true`) | menu bar, no Dock icon |

**Autostart (default OFF):** `--autostart` / `-Autostart` registers start-with-PC hidden (`--background --tray --no-open`; Linux `~/.config/autostart/subalchemy.desktop`, Windows `HKCU\…\Run`, macOS LaunchAgent) — `--no-autostart` / `-NoAutostart` removes it.

**Stop / open:** tray menu, `subalchemy --stop`, `subalchemy --open`, `subalchemy --status`. **Uninstall:** `sh desktop/install.sh --uninstall [--purge]` (or `install-macos.sh`), `desktop\install.ps1 -Uninstall [-Purge]` — stops the process, removes shortcuts/entries/icon/binaries, keeps data unless `--purge`.

**Memory:** one background process, no service. Linux `htop`/`btop` or `ps -o rss= -C subalchemy`; Windows Task Manager → Details → *Memory* (`Get-Process subalchemy | Select-Object @{n="RSS_MB";e={[math]::Round($_.WorkingSet64/1MB,1)}}`); macOS Activity Monitor → `subalchemy` → Memory. The measured value is reported at release time, not guessed.

## Local install (HTTP)

The local server speaks plain HTTP on purpose. The **stremio:// deep link is only offered for real HTTPS origins** (the VPS, with `BASE_URL=https://…`) — Stremio upgrades `stremio://` to HTTPS, and a plain-HTTP local server cannot answer that fetch. For a local install, **copy the HTTP manifest URL instead of clicking the deep link**:

1. Run the binary (Quick start, step 2) and open `/configure` (pt-BR) or `/en/configure`, pick your languages and save.
2. Copy the right URL for your device — both are shown on the page:

| Device | URL to copy |
| --- | --- |
| Desktop Stremio (same PC) | `http://127.0.0.1:<port>/<config>/manifest.json` |
| TV or other device | `http://<PC-LAN-IP>:<port>/<config>/manifest.json` — also shown as a QR (never `localhost`) |

3. **Desktop Stremio:** Addons → **Add addon** → paste the `http://127.0.0.1:…` manifest URL.
4. **TV:** Stremio → **Addons** → **Install from URL** → paste the LAN URL (or scan its QR). Keep the PC on, both devices on the same Wi-Fi, and allow TCP `<port>` through the PC firewall.

If Stremio shows **"Failed to get addon manifest from https://localhost:7777/… — Failed to fetch: Load failed"**, that is exactly the HTTPS-upgrade problem — see the [FAQ](docs/FAQ.en.md#stremio-says-failed-to-get-addon-manifest-from-httpslocalhost7777-manifestjson--failed-to-fetch-load-failed). Full walkthrough: [`docs/INSTALL.md`](docs/INSTALL.md#instalação-local-http--desktop-e-tv).

The HTTPS/VPS flow is unchanged: with `BASE_URL=https://…` the configure page shows the public HTTPS manifest and the `stremio://` deep link works as designed.

## TV shows no subtitles? — troubleshooting

Separate the two failures first: **the TV never reached the server** and
**the providers returned 0** are different problems.

1. **Install with the LAN URL, never `localhost`.** On the TV use
   `http://<PC-LAN-IP>:7777/<config>/manifest.json` — the **TV connection**
   card on `/configure` shows that address and offers a QR. `localhost` on
   the TV means the TV itself, not your PC.
2. **Same Wi-Fi, port open.** PC and TV on the same network, firewall
   allowing **TCP 7777**.
3. **Use the "TV connection" card and "Test subtitle".** The card shows the
   *last request the TV made* to the server; **Test subtitle** runs a real
   provider query (`Movie · The Matrix`, `Anime · Naruto Shippuden`) without
   opening Stremio. If the test passes on the PC but the card still says
   *no TV request yet*, the TV is not reaching the server — a network/install
   issue, not a subtitle issue. The server log records every `/subtitles/...`
   request (`subtitles_resolved` with counts) — never keys.
4. **Keyless mode: movies and series need no API key.** With no key, the
   OpenSubtitles legacy path is **ON by default on desktop** — the advanced
   *allowLegacy* toggle only needs flipping if you want API-only mode. API
   keys **improve coverage**; they are not required.
5. **Kitsu anime is supported by episode id:** `kitsu:<id>`,
   `kitsu:<id>:<ep>`, `kitsu:<id>:<season>:<ep>` — searched by title through
   OpenSubtitles legacy. **AnimeTosho is degraded and disabled by default**
   (the public source stopped serving subtitle attachments);
   `ANIMETOSHO_ENABLE=1` re-enables it, with no guarantee of results.
6. **Coverage is honest: some titles have no subtitle at all.** If the TV
   connection card proves the TV arrived and *Test subtitle* reports *no
   source returned a subtitle*, that title has no subtitle in the current
   sources — try another language or add API keys to widen the search. The
   addon does not promise universal coverage.

## Languages

23 variants out of the box, including **pt-BR**, **pt-PT**, generic **pt**, English, Spanish, French, German, Italian, Japanese, Chinese (Simplified/Traditional), Russian, Arabic, Hindi, Korean, Serbian, Croatian, Bosnian, Slovenian, Bulgarian, Greek, Turkish, Polish, Dutch, Hebrew and Vietnamese. Pick up to three priorities; SubAlchemy never auto-promotes pt-PT to satisfy a pt-BR request.

## Providers

| Provider | Auth | Notes |
| --- | --- | --- |
| **OpenSubtitles** | Official API key recommended (VPS) | Keyless legacy REST fallback on desktop; optional `OS_PROXY_URL`. No mandatory WARP. |
| **AnimeTosho** | None | HTML scraping, anime-focused, `.xz`-compressed ASS handled. |
| **SubDL** | API key | `subdl.com/panel/api`. |
| **SubSource** | API key | `X-API-Key` header. |
| **Wyzie** | API key | `store.wyzie.io/redeem`. |

Every key is optional at install time; the configure page has a **Test** button per provider. Keys are encrypted at rest and never logged. Details and troubleshooting: [`docs/PROVIDERS.md`](docs/PROVIDERS.md).

## VPS deployment

```bash
cp .env.production.example .env.production
# set BASE_URL=https://subalchemy.7badger.com, ENCRYPTION_KEY, OS_API_KEY, provider keys
docker compose up -d --build
curl -fsS https://subalchemy.7badger.com/healthz
```

The shared Traefik handles TLS on the `edge` network; the container runs non-root with a `/data` volume and a `healthcheck`. WARP is **not** required — use the official OpenSubtitles key for datacenter IPs, and `OS_PROXY_URL` only if you need a proxy. Full runbook: [`docs/DEPLOY.md`](docs/DEPLOY.md) · [`docs/UPDATE.md`](docs/UPDATE.md).

**Keyless by default.** A server install with no provider keys still serves subtitles: the public OpenSubtitles **legacy index is enabled by default** (`OS_ALLOW_LEGACY=1`), in desktop and server mode alike. Set `OS_ALLOW_LEGACY=0` to disable it. The other four providers are off without configuration — SubDL, SubSource and Wyzie need API keys, and AnimeTosho is opt-in via `ANIMETOSHO_ENABLE`. pt-BR coverage depends on what the legacy index holds for each title; titles with no upstream pt-BR file fall back to English.

## Build from source

Requires [Bun](https://bun.sh) 1.x:

```bash
bun install
bun run typecheck
bun test                     # 289 tests
bun run start                # dev server
bun run build:desktop        # 5 single-file binaries -> dist/
bun run release -- --dry-run --skip-build
```

`bun run build:desktop` embeds the UI assets and cross-compiles Linux x64/arm64, macOS x64/arm64 and Windows x64. `bun run release` writes `release/update-manifest.json`, checksums and the desktop archives.

## Architecture

```
src/
  index.ts        CLI, desktop/server mode, single-instance lock, port fallback
  server.ts       Hono + Bun.serve, security headers, static assets
  providers/      OpenSubtitles, AnimeTosho, SubDL, SubSource, Wyzie, manager
  converters/     detect, encoding, VTT, ASS, ZIP, ads, validate, retime
  matching/       strict episode parser, sync score, per-language selection
  routes/         manifest, subtitles, /srt proxy, API, configure, landing
  stremio/        manifest with preserved addon id and signature
  ui/             bilingual pt-BR/en landing + configure, tokens, i18n
  runtime/        desktop LAN, browser opener, single instance
public/assets/    logo.svg, favicon, CSS, JS, Space Grotesk woff2
deploy/           Dockerfile, compose, Traefik labels, systemd, update-vps.sh
release/          submission.json, update-manifest.json, checksums, notes
tests/            converters, matching, routes, security, i18n, fixtures
```

Request flow: Stremio → manifest → subtitles → providers (parallel) → convert/validate → strict rank → store → `/srt/:id.srt` with immutable headers. More: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Quality gates

- `bun run typecheck` clean; **289 tests / 0 failures** across 16 files.
- Strict subtitle matching regression fixtures (wrong episode, batch, `1080p` false positive, fansub dash).
- Design review **9/10** (floor 8), bilingual pages included.
- `bun audit`: 0 high/critical findings.
- Release checksums verified against all five binaries.

## Versioning

`VERSION` and `package.json` track the release version (currently `0.1.11`); releases are tagged `v0.1.11` and published with binaries, `checksums.txt`, `update-manifest.json`, `stremio-submission.json` and the bilingual release notes. See [`CHANGELOG.md`](CHANGELOG.md) and [`release/`](release/).

## Documentation

- [`docs/INSTALL.md`](docs/INSTALL.md) — Windows, macOS, Linux, LAN/TV and firewall notes.
- [`docs/DEPLOY.md`](docs/DEPLOY.md) — VPS, Docker, Traefik, systemd, backups.
- [`docs/UPDATE.md`](docs/UPDATE.md) — release and Stremio submission runbook.
- [`docs/PROVIDERS.md`](docs/PROVIDERS.md) — provider auth, limits, fallback.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — module map and failure modes.
- [`docs/FAQ.md`](docs/FAQ.md) · [`docs/FAQ.en.md`](docs/FAQ.en.md) — pt-BR and English FAQ.

## Support

SubAlchemy is free and MIT-licensed. If it saved a movie night, you can keep the cauldron bubbling:

<p>
  <a href="https://ko-fi.com/texugo7badger"><img alt="Ko-fi" src="https://img.shields.io/badge/Ko--fi-buy%20me%20a%20coffee-FF5E5B?logo=ko-fi&logoColor=white" /></a>
  <a href="https://livepix.gg/texugo7badger"><img alt="LivePix (PIX)" src="https://img.shields.io/badge/LivePix-PIX-00C2A8" /></a>
</p>

- **Ko-fi:** https://ko-fi.com/texugo7badger
- **LivePix (PIX, Brazil):** https://livepix.gg/texugo7badger
- **GitHub:** https://github.com/texugo7badger

Donations are optional and never gate a feature. Issues and pull requests are welcome.

## Decisions

- 2026-12-07 — The auto-update runtime source (`src/runtime/updater.ts`) is canonical, and `tests/updater.test.ts` is rewritten against it instead of adding compatibility aliases. Rationale: the source is the implementation the server actually boots and it matches the background/auto-update spec; aliases alone would have preserved a second, divergent swap-script realization (`$BACKUP` / `rollback()` vs the shipped `$CURRENT.old` inline rollback).
- 2026-12-07 — Update application stays consent-first: one-click install requires an explicit confirmation, `UPDATE_AUTOINSTALL` remains opt-in and OFF by default, and `mode=server` never self-updates (a VPS is updated with `docker compose pull`).
- 2026-12-08 — Subtitle rows announce Stremio's native language codes, not BCP-47. The `lang` field was `pt-br`/`en`; Stremio's language table row is `{name:"Portuguese (Brazil)",1:"pb",2:"pob","2B":"pob",3:"pob",ietf:"pt-BR"}` and its own OpenSubtitles addon returns `"lang":"pob"`. With `subtitlesLanguage:"pob"` and `subtitlesAutoSelect:true` in the profile, `pt-br` could never match, so the subtitle never reached the player on PC or TV.
- 2026-12-08 — A single `stremioLang()` mapper owns the boundary: internal canonical codes are ISO 639-2/B and already equal Stremio's `3` field for every supported language, with `ptg → por` because Stremio has no European-Portuguese row and its `por` row *is* the European one (`ietf: pt-PT`). `iso6391()` stays on the provider side (Wyzie/SubDL take ISO 639-1) and for the human `[PT-BR]` label; a test pins each side so the two contracts cannot drift together.
- 2026-12-08 — Shipping the app as a real program is a release prerequisite, not a polish step. The official installer was never run on the user's machine (no `~/.local/bin/subalchemy`, no `traybin/`, no menu entry) and the only autostart entry pointed at a hand-copied binary with `--no-open`, which starts an invisible, uncontrollable server on login. The fix is to publish the background/tray build first, then install through `desktop/install.sh --autostart` and prove the control surface — stop, disable, re-enable, start — with `--status` and `/api/system/status.tray`, never by assertion.
- 2026-12-08 — The tray is icon-only on Linux. `buildTrayMenu()` returned `title: 'SubAlchemy'`, and in systray2's `Menu` that field becomes the GNOME AppIndicator label rendered as text beside the icon. Linux now sends an empty `title` and keeps `tooltip` for hover; Windows/macOS keep `'SubAlchemy'` because systray2 uses `title` as the native tooltip there. The platform is an injectable argument so the test pins the matrix instead of inheriting the host's behaviour.
- 2026-12-09 — Empty subtitle lists were a search-path defect, not a language-code defect. The OpenSubtitles legacy IMDb path returns zero rows for many newer series (`/search/episode-3/imdbid-41153966/season-1` -> 0) while the title path for the same episode returns 75 rows including 10 `pob` (`/search/episode-3/query-the-vermilion-mask/season-1`). The provider now falls back to the title path when the IMDb path is empty or matches none of the requested languages, merging with a dedupe on `IDSubtitleFile` and honouring the caller's remaining timeout. Control case: Aoashi S02E10 returns 6 rows on both paths and zero Portuguese, so the fallback recovers what exists instead of fabricating what does not.
- 2026-12-09 — The tray menu is English and minimal: Open SubAlchemy / Start with PC / Quit. TV-address, update-check and RAM-status items were removed per the user; the QR and the Updates card remain in `/configure`, so removing the tray shortcut does not remove the capability.
- 2026-12-09 — A release gate must assert facts that can be true. v0.1.7 was correctly held because the verification demanded a `pob` row for `tt41153966:1:3`, a title with no Brazilian-Portuguese subtitle in the only live source — so no correct implementation could have passed. The corrected criterion gates on the empty body disappearing (`length >= 1`) with the title fallback proven in the log, plus a positive `pob` proof on a title that has one (Interstellar) and a non-fabrication proof on one that does not (Aoashi).
- 2026-12-09 — Verification environment matters as much as the assertion: `src/config/env.ts` defaults `osAllowLegacy` to 1 only in `mode=desktop`, so running the harness with `--server` and no API keys disables all five providers and returns empty lists. That is VPS policy, not a defect; future verification runs in desktop mode or with `OS_ALLOW_LEGACY=1`, and names which one it used.

## License

MIT — see [`LICENSE`](LICENSE). Made with 🧪 by [@texugo7badger](https://github.com/texugo7badger).

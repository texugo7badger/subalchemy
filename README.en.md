# SubAlchemy (English)

Universal subtitle addon for Stremio — 5 providers, on-the-fly conversion to clean SRT, TV-safe. Runs on your PC or a VPS. v0.1.0.
Portuguese contract: [`README.md`](README.md). FAQ: [`docs/FAQ.md`](docs/FAQ.md) · [`docs/FAQ.en.md`](docs/FAQ.en.md).

## Install (Windows / Linux / macOS)

Download the release binary for your platform (`linux-x64/arm64`, `darwin-x64/arm64`, `windows-x64`), or build from source with Bun 1.x:

```bash
bun install
bun run build:bin
```

Run it — it's a **foreground local server** (no tray, no service, no daemon):

```bash
./subalchemy            # or subalchemy.exe / subalchemy.dmg binary
bun run start           # from source
```

It binds `0.0.0.0` and serves at `http://127.0.0.1:7777/configure` (falls back to the next free port up to 7787). Ctrl+C stops it. CLI flags: `--port --host --lan --local-only --no-open --server --data-dir --help --version`. Configuration UI: pt-BR at `/configure`, English at `/en/configure`; landing at `/` and `/en`.

## LAN TV setup (Tizen / Android TV)

1. Keep the PC running with SubAlchemy up.
2. In Stremio **on the TV**, add the addon from the manifest URL shown at `/configure` (button "Copiar link do addon" / copy addon link): `http://<PC-IP>:7777/{config}/manifest.json`.
3. Allow TCP 7777 through the PC firewall and keep TV + PC on the same network.

## VPS deployment

```bash
docker compose up -d --build
```

Set `BASE_URL` to the exact public URL, expose the port, and configure provider keys at `/configure` (or `OS_API_KEY`, `SUBDL_API_KEY`, `SUBSOURCE_API_KEY`, `WYZIE_API_KEY`). Datacenter IPs may need the WARP/proxy note in [`docs/PROVIDERS.md`](docs/PROVIDERS.md). See [`docs/DEPLOY.md`](docs/DEPLOY.md).

## Stremio install

Stremio → Addons → URL (gear icon) → paste `http://<host>:7777/{config}/manifest.json` → install. Provider health and language picks live at `/configure`.

## Architecture & providers

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — request flow, module map, data model, failure modes.
- [`docs/PROVIDERS.md`](docs/PROVIDERS.md) — OpenSubtitles, AnimeTosho, SubDL, SubSource, Wyzie: auth, limits, fallback, troubleshooting.

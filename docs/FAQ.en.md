# SubAlchemy — FAQ (English)

**v0.1.0** · Quick answers. The UI ships in pt-BR; Portuguese version: [`docs/FAQ.md`](FAQ.md).

## My Samsung TV (Tizen) can't find subtitles. What should I check?

1. The PC running SubAlchemy must be **powered on and running** — it's a local server, not a cloud service.
2. TV and PC must share the **same network** (guest Wi-Fi and separated VLANs block access).
3. Verify the server: open `http://<PC-IP>:7777/configure` from any browser. If it loads, the server is up.
4. In Stremio on the TV, re-install the addon using the manifest URL shown at `/configure` ("Copy addon link").
5. The PC firewall must allow TCP 7777 on the LAN (see [port blocked](#port-7777-is-blocked-what-do-i-do)).

## How do I install it on the TV?

SubAlchemy is not a TV app. Install **Stremio** on the TV (Tizen/Android TV), then install the addon pointing at `http://<PC-IP>:7777/{config}/manifest.json`. The SubAlchemy binary runs on the PC.

## Does the PC need to stay on?

Yes. The PC (or VPS) is the server: it queries the 5 providers, converts to SRT on the fly, and serves the TV. No PC, no subtitles — the TV stores nothing. To free your PC, deploy to a VPS (`docs/DEPLOY.md`).

## Stremio says "Failed to get addon manifest from https://localhost:7777/... — Failed to fetch: Load failed"

You used (or clicked) a `stremio://` deep link on a local HTTP origin.
Stremio **upgrades `stremio://` to `https://`** — and the local SubAlchemy
server speaks plain HTTP only, so the fetch fails. On a TV there's a second
trap: `localhost` means **the TV itself**, not the PC. The fix:

- **Desktop Stremio:** at `/configure`, **copy** the URL
  `http://127.0.0.1:<port>/<config>/manifest.json` and paste it in
  Addons → Add addon. **Do not use the `stremio://` button** for a local
  install — it is only offered for real HTTPS origins (the VPS).
- **TV:** copy or scan the **LAN QR** —
  `http://<PC-IP>:<port>/<config>/manifest.json` (the QR never points to
  `localhost`) — and paste it in Addons → Install from URL.
- PC on, same network, TCP port allowed (see
  [port blocked](#port-7777-is-blocked-what-do-i-do)).

The VPS/HTTPS flow is unaffected: with `BASE_URL=https://…` the `stremio://`
deep link is the right path there.

## Port 7777 is blocked. What do I do?

- **Windows:** allow SubAlchemy in Defender Firewall (private networks); inbound rule for TCP 7777.
- **Linux:** `sudo ufw allow 7777/tcp`.
- **macOS:** System Settings → Network → Firewall → allow the binary.
- If the port is taken, the server automatically hops to the next free port up to 7787 — check the address printed in the terminal.
- For access over the internet use a **VPS + Docker** or a tunnel; don't port-forward 7777 directly.

## Windows SmartScreen blocked the file

Expected for unsigned binaries: click **"More info" → "Run anyway"**. The binary is built locally with `bun build --compile`; if you downloaded it from elsewhere, verify the checksum published with the release first.

## macOS says the file is "damaged" / quarantined

That's Gatekeeper quarantine for non-notarized apps. Run:

```bash
xattr -dr com.apple.quarantine /path/to/SubAlchemy
```

## VPS install: Stremio shows 403

- In server mode (`SUBALCHEMY_MODE=server`) the OpenSubtitles legacy endpoint is **off by default** and keyless paid providers are never called. Set keys at `/configure` or via `OS_API_KEY`, `SUBDL_API_KEY`, `SUBSOURCE_API_KEY`, `WYZIE_API_KEY`.
- If you set `BASE_URL` behind a proxy, it must be the exact public URL (no trailing slash) — manifest and `/srt` links are built from it.
- Datacenter IPs get rate-limited upstream: see the **WARP** note in `docs/PROVIDERS.md`.
- `/healthz` must return 200; if it doesn't, the container/port isn't exposed correctly (see `docker-compose.yml`).

## Do I need API keys?

- OpenSubtitles: recommended (much better results); free at opensubtitles.com.
- With no key at all it still works: AnimeTosho is open and desktop OpenSubtitles falls back to legacy mode.
- SubDL, SubSource, Wyzie: without a key they stay disabled (zero cost).

## Privacy

No tracking, no accounts, no telemetry. Requests to sources carry only what's needed to find the subtitle (IMDb/TMDB/Kitsu ids, season/episode, languages) and **API keys are never logged** (automatic redaction). Keys are stored **encrypted** in your local `DATA_DIR`. Details in `docs/security.md`.

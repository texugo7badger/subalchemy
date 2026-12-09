# PUBLISHED — SubAlchemy v0.1.7: ❌ HELD, NOT PUBLISHED

**Status: ⛔ NOT PUBLISHED** · hop `release-0.1.7` · 2026-12-09 · gate `evidence/verify-subtitles-v2.json`

v0.1.7 was **stopped at the gate (step 0)**. The gate evidence carries
**verdict `FAIL`**, and no release ships on a red gate: no version bump, no
build, no commit, no `v0.1.7` tag, no `gh release create`, no reinstall.

**Why it is red.** The engine and the language pipeline are healthy —
`typecheck` exit 0, **365 pass / 0 fail / 2500 expects / 20 files / 3.36s**, and
criteria 1,3,4,5,6,7,8,9 PASS on both keyless server and keyless desktop. Only
criterion 2 fails, and it fails for an honest reason:

`GET /subtitles/series/tt41153966%3A1%3A3.json` → HTTP 200 `{"subtitles":[],"cacheMaxAge":60}`

The legacy title fallback **does** fire (IMDb path 0 → 75 candidate rows), but all
75 upstream rows for this query belong to **other** shows (*The Penguin*,
*House of the Dragon*, *The Rookie*, *The Man in the High Castle* — all S01E03)
and **zero** belong to *The Vermilion Mask*. The resolver tried the 32 pob-matching
candidates, converted 32, and rejected **32** with `rejectReasons.titleMismatch: 32`.
The cross-show guard refused to serve another show's file, so the body is
honestly empty. Criterion 2 (≥1 row) and criterion 5 (no wrong-show row) are
**mutually unsatisfiable** for this id as written — the only way to serve ≥1 row
here is fabrication.

**The four fixes are real and evidenced, but unshipped** (working tree, uncommitted):

1. **Subtitle recovery** — the legacy provider searches by title when the IMDb
   path returns nothing: measured **0 → 75 candidate rows**.
2. **Keyless server/VPS index on by default** — `/api/providers` showed
   `opensubtitles enabled:true ok:true`, `/api/system/status` `enabledCount:1`
   in `mode:server`; opt out with `OS_ALLOW_LEGACY=0`; a startup line names the
   enabled providers.
3. **Cross-show guard** — title-scoped fallback rows are hard-rejected on show-name
   mismatch: attempted 32, converted 32, rejected 32 (`titleMismatch: 32`),
   `selected: ""` — **no wrong-show row reached Stremio**.
4. **Tray menu** — English, reduced to *Open SubAlchemy / Start with PC / Quit*
   (plus separator); removed labels grep to 0 in the 42-module bundle. Icon-only
   ship landed in v0.1.6.

**Limitation (stated plainly, pt-BR & EN):** titles with no genuine pt-BR
subtitle upstream still fall back to English — the addon never fabricates a
pt-BR row. / Títulos sem legenda pt-BR genuína no upstream continuam caindo para
o inglês — o addon nunca fabrica uma linha pt-BR. This release does **not** claim
every title now has pt-BR.

**Not done, deliberately:** everything stays `0.1.6`. `release/update-manifest.json`
and `release/checksums.txt` remain `0.1.6` — they must describe what users can
actually download. Installed instance untouched: **v0.1.6, pid 5151, port 7777,
`tray:true`**, `~/.local/share/subalchemy` never touched. HEAD at stop:
`0568acc`. Full trace: `evidence/release-0.1.7-final.json`,
`release/verification.json` (status `blocked`, `published:false`).

**Path to green:** amend the criterion for `tt41153966:1:3` — accept an empty body
with `rejectReasons.titleMismatch > 0` as PASS for the cross-show guard, **or**
use a series id with genuine upstream pt-BR coverage for the ≥1-row proof. Re-run
the verification hop to PASS, then re-dispatch this release from step 1.

---

# PUBLISHED — SubAlchemy v0.1.6

**Status: ✅ PUBLISHED** · hop `tray-icon-only-ship` · 2026-12-08

One user-visible fact ships: **the tray shows only the icon on Linux** — the
`SubAlchemy` text that sat beside the icon in the GNOME status bar (the
AppIndicator label) is gone, the hover tooltip stays, and Windows/macOS keep
their native `title` because there the same field *is* the tooltip. The same
release also carries the fix that lets the compiled binary start its tray at
all (nested systray2 `default` unwrapped).

**The tray is now icon-only** (`title: ''` on Linux, `tooltip` unchanged).

## Coordinates

| Field | Value |
|---|---|
| Commit | `fa1913cb57fd661e75e4fbe873ef0c4a6775a472` (`fa1913c`) |
| Commit message | `fix: tray shows icon only, no label (v0.1.6)` |
| Tag | `v0.1.6` (annotated; object `6f654cca3fc70275be503fe4cd71931ed63ab1c1`, peeled `fa1913c`) |
| Release URL | https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.6 |
| Release name | SubAlchemy v0.1.6 — tray icon-only (no label beside the icon) |
| Latest release | yes — `gh release list` shows v0.1.6 as **Latest** |
| Pushed | `origin/main` = `fa1913c`, `refs/tags/v0.1.6` = `6f654cc` (both via `git ls-remote`, no force) |
| Update manifest (public) | https://github.com/texugo7badger/subalchemy/releases/latest/download/update-manifest.json → `version 0.1.6`, 5/5 artifacts, docker tag `v0.1.6` |

## What changed (the tray)

`buildTrayMenu()` in `src/runtime/tray.ts` now takes the platform as an
injectable argument and sends `title: platform === 'linux' ? '' : 'SubAlchemy'`.
On Linux systray2's `Conf.menu.title` becomes the GNOME AppIndicator label
rendered as text beside the icon — that text is what the user asked to remove.
`tooltip` (`SubAlchemy — servidor de legendas`), menu items, order, autostart
`checked` state and click handlers are untouched. `tests/tray.test.ts` pins the
platform matrix (linux `''` / win32 `SubAlchemy` / darwin `SubAlchemy`, 7 items,
tooltip kept).

## Version bump (0.1.5 → 0.1.6)

| File | Before | After |
|---|---|---|
| `VERSION` | `0.1.5` | `0.1.6` |
| `package.json` | `0.1.5` | `0.1.6` |
| `src/config/constants.ts` | `0.1.5` | `0.1.6` |
| `release/stremio-submission.json` | `0.1.5` | `0.1.6` |

`release/RELEASE_NOTES.md` gained a bilingual 0.1.6 section (pt-BR + English);
`CHANGELOG.md` gained `[0.1.6] - 2026-12-08` — *a bandeja mostra apenas o
ícone; o texto ao lado saiu; o tooltip continua no hover*.

## Gate (real counts, re-run in this hop at fa1913c)

```
bun run typecheck          → tsc --noEmit, exit 0
bun test                   → 344 pass / 0 fail / 2363 expect() calls, 20 files, 7.31s
bun run scripts/verify.ts  → 5/5 checks passed (healthz, version, json 404,
                             request id, security headers)
```

344 = the 342 recorded for 0.1.5 plus the 2 new platform-matrix tray tests.
Nothing was published on a red gate.

## Rebuild — five targets, and how it was proven

Built 2026-12-08 18:41 -0300, *after* `src/runtime/tray.ts` (18:35) and the
version bump (18:40):

```
bun run tray:embed    → src/generated/tray.ts written 18:41:06 (before every binary)
bun run icons         → re-run this hop: "all outputs already current",
                        git status clean → published binaries still match desktop/icons/
bun run build:desktop → 5/5 in dist/ (linux x64+arm64, darwin x64+arm64, windows x64)
```

Windows icon — proved **read-only**, because re-running the patcher would
rewrite the published exe: all **5 frames** of `desktop/icons/icon.ico`
(16/32/48/64/256 px, 893/2477/4581/6945/41171 B) were byte-searched inside
`dist/subalchemy-windows-x64.exe` → **present 5/5**. The exe mtime (18:41:42)
precedes `dist/checksums.txt` (18:41:54), so the patch landed before hashing.

`release/update-manifest.json`: version `0.1.6`, **5/5 artifacts** with `sha256`
+ `bytes`; every entry re-hashed against `dist/` in this hop — all match.
`release/checksums.txt` is byte-identical to `dist/checksums.txt`.
Updater URL shape `releases/latest/download/update-manifest.json` unchanged.

## Assets on the release (10 — real count from `gh release view v0.1.6 --json assets`)

| Asset | Bytes |
|---|---|
| `subalchemy-linux-x64` | 125556912 |
| `subalchemy-linux-arm64` | 125619192 |
| `subalchemy-darwin-x64` | 114585904 |
| `subalchemy-darwin-arm64` | 105622530 |
| `subalchemy-windows-x64.exe` | 131718656 |
| `checksums.txt` | 447 |
| `update-manifest.json` | 1630 |
| `stremio-submission.json` | 756 |
| `icon.ico` | 56153 |
| `icon-512.png` | 90846 |

All 10 `state=uploaded`; the five binary digests reported by GitHub equal the
`dist/` sha256 values in the update manifest.

## Reinstalled on this machine (user can test now)

```
sh desktop/install.sh --autostart        → 18:48 -0300
old pid 198427                           → gone (ps returns nothing)
~/.local/bin/subalchemy --version        → SubAlchemy 0.1.6
~/.local/bin/subalchemy --background --tray → pid 239649 on port 7777
autostart                                → enabled, ~/.config/autostart/subalchemy.desktop
~/.local/share/subalchemy                → NOT touched: .master-key (mtime 12-06),
                                           configs/ (2 files, mtimes 12-07 and 12-08)
                                           all survived
```

## Proof the server still works after the reinstall (raw, not summarised)

`--status`:
```json
{"running":true,"pid":239649,"port":7777,"url":"http://127.0.0.1:7777","version":"0.1.6","uptimeSec":53,"tray":true,"healthz":true}
```

`GET /healthz` → 200:
```json
{"ok":true,"name":"SubAlchemy","version":"0.1.6","uptime":53,"uptimeSec":53,"rssMb":78,"mode":"desktop","providers":[]}
```

`GET /api/system/status` (tray + autostart excerpt of the raw body):
```json
{"version":"0.1.6", ..., "autostart":{"supported":true,"enabled":true,"path":"/home/texugo/.config/autostart/subalchemy.desktop"}, "tray":{"supported":true,"running":true,"reason":null,"platform":"linux","helper":"/home/texugo/.local/share/subalchemy/traybin/tray_linux_release","source":"installer"}}
```

`GET /<config>/subtitles/movie/tt0816692.json`:
```json
{"subtitles":[{"id":"s_67937eadc6ee3654b1","url":"http://127.0.0.1:7777/srt/s_67937eadc6ee3654b1.srt","lang":"eng","name":"SubAlchemy [EN] · NEUTRAL"}],"cacheMaxAge":60}
```

`lang` values: `eng`. `pt-br` occurrences: **0**. The second configured key
returns `eng` as well. One row came back on this pass — provider availability
varies per call (wyzie answered 429 during the test run) — the contract that
matters is `lang ∈ {pob, eng}`, never `pt-br`.

## Honest limits

1. **Visual confirmation belongs to the user.** An unattended session cannot
   observe pixels: the evidence for the icon-only tray is the **empty `title`
   field** on Linux (platform matrix in `evidence/tray-icon-only.json`, pinned by
   `tests/tray.test.ts`), **not a screenshot**. The user must look at the GNOME
   status bar and confirm no text sits beside the icon, and that hovering still
   shows *SubAlchemy — servidor de legendas*.
2. **Docker image not pushed** — `update-manifest.json` references
   `ghcr.io/texugo7badger/subalchemy:v0.1.6`; no `docker build/push` in this hop.
3. **Site manifest not redeployed** — `https://subalchemy.7badger.com/manifest.json`
   still serves the older version until the VPS/site pipeline runs.
4. **Stremio submission** — `stremio-submission.json` is version 0.1.6 with
   `submittedAt: null` (human step).
5. **Evidence vs. the letter of step 4.** The five targets, the icon patch, the
   manifest and the checksums were produced by the ship sequence at 18:41–18:44
   and published at 18:47; this hop **re-verified** them (icons idempotent
   "already current", 5/5 frames in the exe, dist hashes == manifest == GitHub
   digests) rather than rebuilding, because rebuilding after publish would
   desync the binaries the user can already download. `bun run icon:patch` was
   deliberately not re-executed: it writes in place.

## Diff-scope check (task step 1)

The working tree was clean at ship start. The tray *behaviour* change is
confined to `src/runtime/tray.ts` + `tests/tray.test.ts`; every other file in
`fa1913c` is a version bump, release note, manifest/checksum regeneration,
`scripts/release.ts` (updater `notes` text only), one README line, and the
pre-existing documented `README.pt-BR.md` / `desktop/install.sh` BIN_PATH
deliverables from the background/tray generation. Attribution is recorded in
`evidence/tray-icon-only-ship.json` → `step1_diff_scope`. No runtime code
outside `src/runtime/tray.ts` changed; no stop condition triggered.

## Team note (honest)

`olympus-dispatch` is not in this session's catalog, so no demigod wave could be
dispatched; the hop ran as a single operator over a strictly sequential chain
(verify → prove → document → commit), where each step consumes the previous
one's output. The work that *was* independent — the three gate commands, the
hash cross-checks, the icon read-back, the public-manifest fetch — was batched
into parallel shell calls instead of a team.

## Previous publications

- v0.1.5 — `git show 0a718b0:release/PUBLISHED.md`
- v0.1.3 — `git show fe315e0:release/PUBLISHED.md`
- v0.1.2 — `git show 8e1e6a9:release/PUBLISHED.md`
- v0.1.1 — `git show b3c655d:release/PUBLISHED.md`

No check failed. No success is invented: every number above comes from command
output captured in this hop or from `evidence/tray-icon-only-ship.json`.

## Local-only install (not a publication) - 2026-12-09

- Local tree stamped 0.1.7 and installed at `~/.local/bin/subalchemy`
  (atomic same-directory swap; running pid 194991 on port 7777, tray true).
- Public release stays HELD at 0.1.6 — no tag, no commit, no push, no manifest change.
- Backup binary: `~/.local/share/subalchemy/backup/subalchemy-0.1.6-20261209T023541`
  (sha256 `e10d8bc9686e216bb1e4f2d34250249de05e597bf29e5e6b47d458335a06573a`).
- Evidence: `evidence/local-install-0.1.7.json`.

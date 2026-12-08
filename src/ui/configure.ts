/**
 * /configure and /en/configure pages — bilingual.
 *
 * Left column: language priority chips (max 3) + API-key accordions with a
 * live "Test" button hitting POST /api/test-key + advanced toggles + the
 * System card (RAM badge, process identity, opt-in autostart switch fed by
 * /api/system/status and POST /api/system/autostart).
 * Right column: sticky install card — segmented Desktop/TV tabs with HTTP
 * manifest URLs (copy-first, server QR of the LAN URL) and the gold
 * "Install in Stremio" CTA only for public HTTPS origins (stremio:// deep link).
 *
 * Server renders the full chip list so the page works without JS; app.js only
 * wires selection, search, save and redirect. All copy comes from i18n.
 */

import { brandBadge, icon, pageShell } from './components';
import { esc, LANGUAGES_UI } from './tokens';
import { langSwitcher } from './landing';
import { t, languageLabel, type Locale, DEFAULT_LOCALE } from './i18n';
import { PROCESS_NAME, VERSION } from '../config/constants';
import { resolveLan } from '../runtime/lan';

const KEYS = ['subdl', 'subsource', 'wyzie', 'opensubtitles'] as const;
const KEY_LABELS: Record<(typeof KEYS)[number], string> = {
  subdl: 'SubDL',
  subsource: 'SubSource',
  wyzie: 'Wyzie',
  opensubtitles: 'OpenSubtitles',
};

type TFn = (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => string;

function languagePicker(locale: Locale, tr: TFn): string {
  const chips = LANGUAGES_UI.map(
    (l) =>
      `<button type="button" class="chip-toggle" data-lang="${l.code}" aria-pressed="false"><span class="chip-order" aria-hidden="true"></span>${languageLabel(l.code, locale)}</button>`,
  ).join('');
  return `<section aria-labelledby="langs-h">
<h2 id="langs-h">${tr('cfg.langs.h2')}</h2>
<p class="muted">${tr('cfg.langs.lead')}</p>
<search class="chip-search">
${'<svg class="icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16.5 16.5 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'}
<label class="sr-only" for="lang-filter">${tr('cfg.langs.filterLabel')}</label>
<input id="lang-filter" type="search" placeholder="${tr('cfg.langs.filterPlaceholder')}" autocomplete="off">
</search>
<div class="chip-cloud" role="group" aria-label="${tr('cfg.langs.groupAria')}">${chips}</div>
<p id="chip-status" class="chip-status" aria-live="polite"></p>
</section>`;
}

function keyAccordions(tr: TFn): string {
  const items = KEYS.map(
    (k) => `<details class="key-card" data-provider="${k}">
<summary><span class="key-icon">${icon('key')}</span>${KEY_LABELS[k]}<span class="tag">${tr('cfg.langs.optional')}</span>${icon('chevron')}</summary>
<div class="key-body">
<p class="muted">${tr(`key.${k}.hint` as const)}</p>
<div class="key-row">
<label class="sr-only" for="key-${k}">${tr('cfg.keys.keyLabel', { p: KEY_LABELS[k] })}</label>
<input id="key-${k}" name="${k}" type="password" inputmode="text" autocomplete="off" spellcheck="false" placeholder="${tr('cfg.keys.placeholder')}">
<button type="button" class="btn btn-outline btn-test" data-provider="${k}">${tr('cfg.keys.test')}</button>
</div>
<p class="test-result" aria-live="polite" data-result="${k}"></p>
</div>
</details>`,
  ).join('');
  return `<section aria-labelledby="keys-h">
<h2 id="keys-h">${tr('cfg.keys.h2')} <span class="muted inline">${tr('cfg.keys.h2Note')}</span></h2>
${items}
</section>`;
}

function advancedToggles(tr: TFn, allowLegacyDefault: boolean): string {
  const checked = allowLegacyDefault ? ' checked' : '';
  return `<section aria-labelledby="adv-h">
<h2 id="adv-h">${tr('cfg.adv.h2')}</h2>
<div class="toggle-row">
<input id="allow-legacy" type="checkbox" role="switch" aria-checked="${allowLegacyDefault ? 'true' : 'false'}" data-default-legacy="${allowLegacyDefault ? 'true' : 'false'}"${checked}>
<label for="allow-legacy">${tr('cfg.adv.label')}</label>
</div>
<p class="muted">${tr('cfg.adv.note')}</p>
</section>`;
}

/**
 * The TV-connection block inside the System card. Three honest signals:
 *  1. the last TV request the server actually saw (or "none yet"),
 *  2. the LAN manifest base URL (copyable, never loopback) + QR,
 *  3. a real subtitle self-test against the live providers.
 * The fixes stay server-rendered visible: without JS they are the only
 * diagnostic a user has; app.js hides them once a TV request exists.
 */
function tvConnection(tr: TFn, port: number): string {
  const lan = resolveLan(port);
  const lanBase = lan.best ? `${lan.best}/manifest.json` : '';
  const lanLine = lanBase
    ? `<p><code class="tv-fix-url">${esc(lanBase)}</code></p>`
    : '';
  const firewallWin = `netsh advfirewall firewall add rule name="SubAlchemy" dir=in action=allow protocol=TCP localport=${port}`;
  const firewallLinux = `sudo ufw allow ${port}/tcp`;
  return `<div class="sys-tv" id="sys-tv" aria-labelledby="tv-h">
<h3 id="tv-h">${tr('cfg.tv.h2')}</h3>
<p class="muted sys-tv-lead">${tr('cfg.tv.lead')}</p>
<p id="tv-last" class="tv-last" role="status" aria-live="polite">${esc(tr('cfg.tv.none'))}</p>
<label class="sr-only" for="tv-lan-url">${tr('cfg.tv.lanLabel')}</label>
<div class="manifest-row">
<input id="tv-lan-url" type="text" readonly value="${esc(lanBase)}" placeholder="${tr('cfg.install.urlPlaceholder')}" aria-readonly="true">
<button type="button" class="btn btn-outline btn-copy" data-copy="tv-lan-url" aria-label="${tr('cfg.tv.copyAria')}">${icon('copy')}</button>
</div>
<p id="tv-local-only" class="install-warn" hidden>${tr('cfg.install.localOnly')}</p>
<div class="qr-box" id="tv-qr-box" hidden>
<img id="tv-qr-img" src="" alt="${tr('cfg.install.qrAria')}" width="180" height="180">
<p class="muted">${tr('cfg.install.qrNote')}</p>
</div>
<div class="tv-test">
<p class="tv-test-title">${tr('cfg.tv.testH3')}</p>
<p class="muted sys-tv-lead">${tr('cfg.tv.testLead')}</p>
<div class="tv-test-buttons">
<button type="button" class="btn btn-outline" data-selftest="movie" data-id="tt0133093">${tr('cfg.tv.btnMovie')}</button>
<button type="button" class="btn btn-outline" data-selftest="series" data-id="kitsu:1555:1:1">${tr('cfg.tv.btnAnime')}</button>
</div>
<p id="tv-selftest" class="test-result" aria-live="polite"></p>
</div>
<details class="tv-fixes" id="tv-fixes" open>
<summary>${tr('cfg.tv.fixesH3')}${icon('chevron')}</summary>
<div class="tv-fixes-body">
<p class="muted">${tr('cfg.tv.fix1')}</p>
${lanLine}
<p class="muted">${tr('cfg.tv.fix2', { port })}</p>
<p class="tv-fix-os">${tr('cfg.tv.fixWin')}</p>
<pre data-copyable><code>${esc(firewallWin)}</code></pre>
<p class="tv-fix-os">${tr('cfg.tv.fixLinux')}</p>
<pre data-copyable><code>${esc(firewallLinux)}</code></pre>
</div>
</details>
</div>`;
}

/**
 * The "Execução / Execution" group inside the System card. Every value is a
 * placeholder at render time ("do not guess" rule): app.js fills mode, tray
 * state and the autostart-written command from GET /api/system/status, and
 * wires the three actions (open/copy logs, confirmed shutdown, copy the
 * start command). Server-rendered HTML stays honest without JS.
 */
function executionGroup(tr: TFn): string {
  return `<div class="sys-exec" id="sys-exec" aria-labelledby="exec-h">
<h3 id="exec-h">${tr('cfg.exec.h2')}</h3>
<p class="muted sys-exec-lead">${tr('cfg.exec.lead')}</p>
<p class="bg-line">
<span class="bg-pill" id="bg-mode" role="status" aria-live="polite">—</span>
<span class="muted bg-detail" id="bg-detail"></span>
</p>
<p class="tray-line" id="bg-tray" role="status" aria-live="polite">—</p>
<p class="muted tray-hint" id="bg-tray-hint" hidden></p>
<div class="exec-actions">
<button type="button" class="btn btn-outline" id="btn-logs">${tr('cfg.exec.btnLogs')}</button>
<button type="button" class="btn btn-outline btn-stop" id="btn-stop">${tr('cfg.exec.btnStop')}</button>
<button type="button" class="btn btn-outline" id="btn-copy-start">${tr('cfg.exec.btnCopyStart')}</button>
</div>
<p id="exec-status" class="test-result" role="status" aria-live="polite"></p>
</div>`;
}

/**
 * System card: what the process IS right now — RSS badge, uptime, identity —
 * plus the opt-in autostart switch. Server renders honest placeholders ("—"
 * for values it cannot know at render time); app.js fills them from
 * GET /api/system/status and posts the switch to POST /api/system/autostart.
 * Rendered after advancedToggles in the left column, styled like the
 * install card (same surface elevation, gold hairline, no new accent).
 */
function systemCard(tr: TFn, port: number): string {
  return `<section class="card system-card" id="system-card" aria-labelledby="sys-h">
<h2 id="sys-h"><span class="sys-ring" aria-hidden="true"></span>${tr('cfg.sys.h2')}</h2>
<p class="muted sys-lead">${tr('cfg.sys.lead')}</p>
<p class="ram-badge" id="sys-ram-badge">
<span class="ram-pulse" aria-hidden="true"></span><span class="ram-num" id="sys-rss">—</span>
<span class="ram-unit">${tr('cfg.sys.ramUnit')}</span>
</p>
<dl class="sys-facts">
<div class="sys-fact"><dt>${tr('cfg.sys.uptime')}</dt><dd id="sys-uptime">—</dd></div>
<div class="sys-fact"><dt>${tr('cfg.sys.process')}</dt><dd id="sys-proc">${esc(PROCESS_NAME)}</dd></div>
<div class="sys-fact"><dt>${tr('cfg.sys.port')}</dt><dd id="sys-port">${port}</dd></div>
<div class="sys-fact"><dt>${tr('cfg.sys.mode')}</dt><dd id="sys-mode">—</dd></div>
<div class="sys-fact"><dt>${tr('cfg.sys.version')}</dt><dd id="sys-version">v${esc(VERSION)}</dd></div>
</dl>
<div class="sys-autostart">
<div class="toggle-row">
<input id="allow-autostart" type="checkbox" role="switch" data-autostart aria-checked="false">
<label for="allow-autostart">${tr('cfg.sys.autostartLabel')}</label>
</div>
<p class="muted sys-autostart-note" id="sys-autostart-note">${tr('cfg.sys.autostartNote')}</p>
<p class="muted sys-autostart-cmd">${tr('cfg.exec.autostartCmdNote')} <code>${tr('cfg.exec.cmdStart')}</code></p>
</div>
${executionGroup(tr)}
${tvConnection(tr, port)}
<p id="sys-live" class="sys-live" role="status" aria-live="polite"></p>
</section>`;
}

/**
 * The "Atualizações / Updates" card — the UI face of runtime/updater.ts.
 * Server renders the current version plus honest placeholders ("—" for the
 * latest version, "nunca" for last check: the render cannot know them).
 * app.js fills status from GET /api/system/update, wires the check button to
 * POST /api/system/update/check and the confirmed install to
 * POST /api/system/update/install. The install button is dead until an
 * update exists and is force-disabled in server mode (compose owns the VPS).
 * The auto switches reflect the environment contract: daily check default ON,
 * auto-install default OFF with its warning spelled out.
 */
function updateCard(tr: TFn): string {
  return `<section class="card update-card" id="updates" aria-labelledby="upd-h">
<h2 id="upd-h"><span class="upd-ring" aria-hidden="true"></span>${tr('cfg.upd.h2')}</h2>
<p class="muted sys-lead">${tr('cfg.upd.lead')}</p>
<dl class="sys-facts upd-facts">
<div class="sys-fact"><dt>${tr('cfg.upd.current')}</dt><dd id="upd-current">v${esc(VERSION)}</dd></div>
<div class="sys-fact"><dt>${tr('cfg.upd.latest')}</dt><dd id="upd-latest">—</dd></div>
<div class="sys-fact"><dt>${tr('cfg.upd.lastCheck')}</dt><dd id="upd-last-check">${esc(tr('client.updNever'))}</dd></div>
</dl>
<p id="upd-status" class="test-result" role="status" aria-live="polite"></p>
<div class="upd-actions">
<button type="button" class="btn btn-outline" id="btn-upd-check" aria-label="${tr('cfg.upd.checkAria')}">${icon('check')} ${tr('cfg.upd.checkBtn')}</button>
<button type="button" class="btn btn-gold btn-lg" id="btn-upd-install" aria-label="${tr('cfg.upd.installAria')}" hidden>${icon('zap')} ${tr('cfg.upd.installBtn')}</button>
</div>
<p id="upd-server-note" class="install-warn" hidden>${esc(tr('cfg.upd.serverNote'))}</p>
<p id="upd-notes-line" class="muted">${tr('cfg.upd.notes')}: <span id="upd-notes">${esc(tr('cfg.upd.notesNone'))}</span></p>
<div class="sys-autostart upd-toggles">
<div class="toggle-row">
<input id="upd-auto-check" type="checkbox" role="switch" data-update-auto-check aria-checked="true" checked disabled aria-label="${tr('cfg.upd.autoCheckAria')}">
<label for="upd-auto-check">${tr('cfg.upd.autoCheckLabel')}</label>
</div>
<p class="muted sys-autostart-note">${tr('cfg.upd.autoCheckNote')}</p>
<div class="toggle-row">
<input id="upd-auto-install" type="checkbox" role="switch" data-update-auto-install aria-checked="false" disabled aria-label="${tr('cfg.upd.autoInstallAria')}">
<label for="upd-auto-install">${tr('cfg.upd.autoInstallLabel')}</label>
</div>
<p class="muted sys-autostart-note upd-install-note">${tr('cfg.upd.autoInstallNote')}</p>
</div>
</section>`;
}

/**
 * Port shown in the firewall note: parsed from the render base URL, 7777
 * fallback (mirrors resolveInstallPort in src/ui/api.ts).
 */
function baseUrlPort(baseUrl: string): number {
  try {
    const port = Number(new URL(baseUrl).port);
    if (Number.isInteger(port) && port > 0 && port <= 65535) return port;
  } catch {
    /* relative base — use the default port */
  }
  return 7777;
}

function installCard(tr: TFn, port: number): string {
  return `<aside class="install-card" id="install-card" data-mode="http-copy" aria-labelledby="install-h">
<h2 id="install-h">${tr('cfg.install.h2')}</h2>
<ol class="install-steps">
<li>${tr('cfg.install.step1')}</li>
<li>${tr('cfg.install.step2')}</li>
<li>${tr('cfg.install.step3')}</li>
</ol>
<div class="install-mode" role="tablist" aria-label="${tr('cfg.install.modeAria')}">
<button type="button" class="install-tab" id="tab-desktop" role="tab" aria-selected="true" aria-controls="pane-desktop">${tr('cfg.install.tabDesktop')}</button>
<button type="button" class="install-tab" id="tab-tv" role="tab" aria-selected="false" aria-controls="pane-tv" tabindex="-1">${tr('cfg.install.tabTv')}</button>
</div>
<p id="install-warn" class="install-warn" hidden>${tr('cfg.install.localhostWarn')}</p>
<section id="pane-desktop" class="install-pane" role="tabpanel" aria-labelledby="tab-desktop">
<h3>${tr('cfg.install.desktopLabel')}</h3>
<label class="sr-only" for="manifest-url">${tr('cfg.install.urlLabel')}</label>
<div class="manifest-row">
<input id="manifest-url" type="text" readonly value="${tr('cfg.install.urlPlaceholder')}" aria-readonly="true">
<button type="button" class="btn btn-outline btn-copy" data-copy="manifest-url" aria-label="${tr('cfg.install.copyAria')}">${icon('copy')}</button>
</div>
<p class="muted pane-note">${tr('cfg.install.desktopHow')}</p>
</section>
<section id="pane-tv" class="install-pane" role="tabpanel" aria-labelledby="tab-tv" hidden>
<h3>${tr('cfg.install.tvLabel')}</h3>
<label class="sr-only" for="lan-url">${tr('cfg.install.lanUrlLabel')}</label>
<div class="manifest-row">
<input id="lan-url" type="text" readonly value="${tr('cfg.install.urlPlaceholder')}" aria-readonly="true">
<button type="button" class="btn btn-outline btn-copy" data-copy="lan-url" aria-label="${tr('cfg.install.copyLanAria')}">${icon('copy')}</button>
</div>
<div class="qr-box" id="qr-box" hidden>
<img id="qr-img" src="" alt="${tr('cfg.install.qrAria')}" width="180" height="180">
<p class="muted">${tr('cfg.install.qrNote')}</p>
</div>
<p class="muted pane-note" id="tv-note">${tr('cfg.install.tvNote', { port })}</p>
<p id="install-local-only" class="install-warn" hidden>${tr('cfg.install.localOnly')}</p>
</section>
<button type="button" class="btn btn-gold btn-lg btn-save" id="btn-save">${icon('check')} ${tr('cfg.install.save')}</button>
<button type="button" class="btn btn-gold btn-lg btn-copy-primary" id="btn-copy-primary" hidden>${icon('copy')} ${tr('cfg.install.copyPrimary')}</button>
<a class="btn btn-gold btn-lg btn-install" id="btn-install" href="#" hidden rel="noopener">${icon('zap')} ${tr('cfg.install.install')}</a>
<p id="copy-status" class="copy-status" role="status" aria-live="polite"></p>
<p class="muted note" data-note-https>${tr('cfg.install.note')}</p>
<p class="muted note" data-note-http hidden>${tr('cfg.install.noteHttp')}</p>
</aside>`;
}

export function renderConfigure(
  locale: Locale = DEFAULT_LOCALE,
  baseUrl = 'https://subalchemy.local',
  allowLegacyDefault = true,
): string {
  const tr: TFn = (key, vars) => t(locale, key, vars);
  const enPrefix = locale === 'en' ? '/en' : '';
  const port = baseUrlPort(baseUrl);
  const body = `
<a class="skip-link" href="#conteudo">${tr('skip.toContent')}</a>
<header class="site-header">
  <div class="wrap nav-row">
    <a class="brand" href="${enPrefix}/">${brandBadge(38, tr('badge.aria'))}<span>Sub<em>Alchemy</em></span></a>
    <nav aria-label="${tr('nav.main')}">
      ${langSwitcher(locale, '/configure')}
      <a class="btn btn-ghost" href="${enPrefix}/">${tr('nav.backHome')}</a>
    </nav>
  </div>
</header>
<main id="conteudo">
<section class="wrap">
<h1>${tr('cfg.h1')}</h1>
<p class="lead muted">${tr('cfg.lead')}</p>
</section>
<div class="wrap configure-grid">
<div class="configure-left">
${languagePicker(locale, tr)}
${keyAccordions(tr)}
${advancedToggles(tr, allowLegacyDefault)}
${systemCard(tr, port)}
${updateCard(tr)}
</div>
<div class="configure-right">
${installCard(tr, port)}
</div>
</div>
</main>
<footer class="site-footer">
<div class="wrap footer-row">
  <p>SubAlchemy · ${tr('footer.madeBy')} <a href="https://github.com/texugo7badger" target="_blank" rel="noopener">texugo7badger</a></p>
</div>
</footer>`;

  return pageShell(
    {
      title: tr('meta.configure.title'),
      description: tr('meta.configure.desc'),
      locale,
      baseUrl,
      path: '/configure',
    },
    body,
  );
}

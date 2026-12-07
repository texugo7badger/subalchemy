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

function advancedToggles(tr: TFn): string {
  return `<section aria-labelledby="adv-h">
<h2 id="adv-h">${tr('cfg.adv.h2')}</h2>
<div class="toggle-row">
<input id="allow-legacy" type="checkbox" role="switch">
<label for="allow-legacy">${tr('cfg.adv.label')}</label>
</div>
<p class="muted">${tr('cfg.adv.note')}</p>
</section>`;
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
</div>
<p id="sys-live" class="sys-live" role="status" aria-live="polite"></p>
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

export function renderConfigure(locale: Locale = DEFAULT_LOCALE, baseUrl = 'https://subalchemy.local'): string {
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
${advancedToggles(tr)}
${systemCard(tr, port)}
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

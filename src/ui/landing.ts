/**
 * Landing page — bilingual (pt-BR default, /en English). Server-rendered
 * static HTML; app.js only wires tabs, copy buttons and the pipeline draw-in.
 * All copy comes from the i18n dictionary; sections follow py-20+ rhythm.
 */

import { VERSION } from '../config/constants';
import { brandBadge, icon, pageShell } from './components';
import { LANGUAGES_UI, PROVIDERS_UI } from './tokens';
import { t, languageLabel, type Locale, DEFAULT_LOCALE } from './i18n';

const GITHUB = 'https://github.com/texugo7badger/subalchemy';
const RELEASES = `${GITHUB}/releases/latest`;

type TFn = (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => string;

/** Segmented PT | EN switcher — gold active fill, 44px targets, aria-current. */
export function langSwitcher(locale: Locale, page: '/' | '/configure'): string {
  // Explicit `?lang=` on both options: the cookie alone would 302 the user
  // straight back (resolveLocale prefers the cookie), so the escape hatch
  // must ride in the URL — honored once, then re-set by the redirect route.
  const ptPath = page === '/' ? '/?lang=pt-BR' : '/configure?lang=pt-BR';
  const enPath = page === '/' ? '/en?lang=en' : '/en/configure?lang=en';
  const link = (to: string, label: string, hreflang: string, active: boolean) =>
    `<a class="lang-opt${active ? ' active' : ''}" href="${to}" hreflang="${hreflang}"${
      active ? ' aria-current="true"' : ''
    }>${label}</a>`;
  return `<nav class="lang-switch" aria-label="${t(locale, 'lang.switcherAria')}">
${link(ptPath, 'PT', 'pt-BR', locale === DEFAULT_LOCALE)}
${link(enPath, 'EN', 'en', locale === 'en')}
</nav>`;
}

function header(locale: Locale, tr: TFn): string {
  return `<a class="skip-link" href="#conteudo">${tr('skip.toContent')}</a>
<header class="site-header">
  <div class="wrap nav-row">
    <a class="brand" href="/${locale === 'en' ? 'en' : ''}">${brandBadge(38, tr('badge.aria'))}<span>Sub<em>Alchemy</em></span></a>
    <nav aria-label="${tr('nav.main')}">
      ${langSwitcher(locale, '/')}
      <a class="btn btn-ghost" href="${RELEASES}" target="_blank" rel="noopener">${icon('github')} ${tr('nav.releases')}</a>
      <a class="btn btn-gold" href="${locale === 'en' ? '/en/configure' : '/configure'}">${tr('nav.configure')}</a>
    </nav>
  </div>
</header>`;
}

/** Hero pipeline: VTT/ASS/ZIP/XZ chips flow into the cauldron, clean SRT leaves. */
function pipelineScene(tr: TFn): string {
  return `<figure class="cauldron-scene" aria-label="${tr('hero.sceneAria')}">
<svg viewBox="0 0 520 300" role="img" focusable="false">
  <defs>
    <radialGradient id="cauldronGlow" cx="50%" cy="60%" r="60%">
      <stop offset="0" stop-color="rgba(240,180,41,0.22)"/><stop offset="1" stop-color="rgba(240,180,41,0)"/>
    </radialGradient>
    <linearGradient id="streamGold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#F0B429"/><stop offset="1" stop-color="#FFC94D"/>
    </linearGradient>
  </defs>
  <ellipse cx="270" cy="170" rx="200" ry="110" fill="url(#cauldronGlow)"/>
  <g class="chip"><rect x="8" y="26" width="64" height="26" rx="13"/><text x="40" y="43">VTT</text></g>
  <g class="chip"><rect x="8" y="70" width="64" height="26" rx="13"/><text x="40" y="87">ASS</text></g>
  <g class="chip"><rect x="8" y="114" width="64" height="26" rx="13"/><text x="40" y="131">SSA</text></g>
  <g class="chip"><rect x="8" y="158" width="64" height="26" rx="13"/><text x="40" y="175">ZIP</text></g>
  <g class="chip"><rect x="8" y="202" width="64" height="26" rx="13"/><text x="40" y="219">XZ</text></g>
  <g class="flow">
    <path class="draw" d="M78 40 C 150 40 160 96 232 128" pathLength="1"/>
    <path class="draw" d="M78 83 C 150 83 160 108 232 136" pathLength="1"/>
    <path class="draw" d="M78 127 C 150 127 160 122 232 146" pathLength="1"/>
    <path class="draw" d="M78 171 C 150 171 170 140 232 156" pathLength="1"/>
    <path class="draw" d="M78 215 C 150 215 180 158 232 166" pathLength="1"/>
  </g>
  <g class="cauldron">
    <path d="M262 132h96c2 0 4 2 3 4l-9 66a16 16 0 0 1-16 14h-52a16 16 0 0 1-16-14l-9-66c-1-2 1-4 3-4z" fill="#131A33" stroke="#F0B429" stroke-width="3"/>
    <ellipse cx="310" cy="132" rx="48" ry="10" fill="none" stroke="url(#streamGold)" stroke-width="3"/>
    <path class="smoke" d="M296 118c-8-16 8-22 0-40" pathLength="1"/>
    <path class="smoke" d="M322 120c-7-13 7-19 0-34" pathLength="1"/>
  </g>
  <path class="draw out" d="M370 138 H 452" pathLength="1"/>
  <g class="chip gold"><rect x="452" y="124" width="62" height="28" rx="14"/><text x="483" y="142">SRT</text></g>
</svg>
</figure>`;
}

function hero(tr: TFn): string {
  return `<section class="hero wrap" aria-labelledby="hero-t">
<div class="hero-copy">
  <p class="eyebrow">${tr('hero.eyebrow', { v: VERSION })}</p>
  <h1 id="hero-t">${tr('hero.titlePre')}<span class="gold-text">${tr('hero.titleAccent')}</span>${tr('hero.titlePost')}</h1>
  <p class="lead">${tr('hero.lead')}</p>
  <div class="cta-row">
    <a class="btn btn-gold btn-lg" href="#instalacao">${icon('download')} ${tr('hero.ctaDownload')}</a>
    <a class="btn btn-outline btn-lg" href="${GITHUB}" target="_blank" rel="noopener">${icon('github')} ${tr('hero.ctaGithub')}</a>
  </div>
  <ul class="hero-notes">
    <li>${icon('check')} ${tr('hero.note1')}</li>
    <li>${icon('check')} ${tr('hero.note2')}</li>
    <li>${icon('check')} ${tr('hero.note3')}</li>
  </ul>
</div>
${pipelineScene(tr)}
</section>`;
}

function howItWorks(tr: TFn): string {
  const steps = [
    { n: '1', t: tr('how.1.t'), d: tr('how.1.d') },
    { n: '2', t: tr('how.2.t'), d: tr('how.2.d') },
    { n: '3', t: tr('how.3.t'), d: tr('how.3.d') },
  ];
  return `<section class="section wrap" aria-labelledby="how-t">
<h2 id="how-t">${tr('how.h2')}</h2>
<ol class="steps">${steps.map((s) => `<li class="card step"><span class="step-n">${s.n}</span><h3>${s.t}</h3><p>${s.d}</p></li>`).join('')}</ol>
</section>`;
}

function faqSection(tr: TFn): string {
  const FAQ = [
    { q: tr('faq.1.q'), a: tr('faq.1.a') },
    { q: tr('faq.2.q'), a: tr('faq.2.a') },
    { q: tr('faq.3.q'), a: tr('faq.3.a') },
    { q: tr('faq.4.q'), a: tr('faq.4.a') },
    { q: tr('faq.5.q'), a: tr('faq.5.a') },
  ];
  return `<section class="section wrap narrow" aria-labelledby="faq-t">
<h2 id="faq-t">${tr('faq.h2')}</h2>
<div class="faq-list">${FAQ.map((f, i) => `<details class="faq"${i === 0 ? ' open' : ''}><summary>${f.q}</summary><p>${f.a}</p></details>`).join('')}</div>
</section>`;
}

function languagesCloud(locale: Locale, tr: TFn): string {
  const chips = LANGUAGES_UI.slice(0, 23)
    .map((l) => `<span class="lang-chip">${languageLabel(l.code, locale)}</span>`)
    .join('');
  return `<section class="section wrap narrow" aria-labelledby="langs-t">
<h2 id="langs-t">${tr('langs.h2')}</h2>
<p class="muted">${tr('langs.lead')}</p>
<div class="lang-cloud">${chips}</div>
</section>`;
}

export function renderLanding(locale: Locale = DEFAULT_LOCALE, baseUrl = 'https://subalchemy.local'): string {
  const tr: TFn = (key, vars) => t(locale, key, vars);
  const body = `
${header(locale, tr)}
<main id="conteudo">
${hero(tr)}

<section class="section wrap" aria-labelledby="problem-t">
<h2 id="problem-t">${tr('problem.h2')}</h2>
<p class="lead muted">${tr('problem.lead')}</p>
<div class="grid-3">${([['problem.1.t', 'problem.1.d'], ['problem.2.t', 'problem.2.d'], ['problem.3.t', 'problem.3.d']] as const).map(([tk, dk]) => `<article class="card"><h3>${tr(tk)}</h3><p>${tr(dk)}</p></article>`).join('')}</div>
</section>

${howItWorks(tr)}

<section class="section wrap" aria-labelledby="fonts-t">
<h2 id="fonts-t">${tr('fonts.h2')}</h2>
<p class="muted">${tr('fonts.leadPre')}<em>${tr('fonts.leadAccent')}</em>${tr('fonts.leadPost')}</p>
<div class="grid-5">${PROVIDERS_UI.map((p) => {
  const noteKey = ({ OpenSubtitles: 'prov.opensubtitles.d', AnimeTosho: 'prov.animetosho.d', SubDL: 'prov.subdl.d', SubSource: 'prov.subsource.d', Wyzie: 'prov.wyzie.d' } as const)[p.name];
  return `<article class="card provider"><h3>${p.name}</h3><p>${tr(noteKey)}</p></article>`;
}).join('')}</div>
</section>

${languagesCloud(locale, tr)}

<section class="section wrap narrow" id="instalacao" aria-labelledby="inst-t">
<h2 id="inst-t">${tr('inst.h2')}</h2>
<p class="muted">${tr('inst.lead', { v: VERSION })}</p>
<div class="tabs" data-tabs>
  <div class="tab-list" role="tablist" aria-label="${tr('inst.tablistAria')}">
    <button role="tab" id="tab-win" aria-selected="true" aria-controls="pane-win" type="button">Windows</button>
    <button role="tab" id="tab-linux" aria-selected="false" aria-controls="pane-linux" type="button" tabindex="-1">Linux</button>
    <button role="tab" id="tab-macos" aria-selected="false" aria-controls="pane-macos" type="button" tabindex="-1">macOS</button>
  </div>
  <div role="tabpanel" id="pane-win" aria-labelledby="tab-win">
    <p>${tr('inst.win.p1')}</p>
    <pre data-copyable><code>curl.exe -fLO https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-windows-x64.exe
curl.exe -fLO https://github.com/texugo7badger/subalchemy/releases/latest/download/checksums.txt</code></pre>
    <p class="muted">${tr('inst.verify')}</p>
    <pre data-copyable><code>$h = (Get-FileHash .\\subalchemy-windows-x64.exe -Algorithm SHA256).Hash.ToLower()
if (-not (Select-String -Path .\\checksums.txt -Pattern "^$h  subalchemy-windows-x64.exe$" -Quiet)) { throw "SHA-256 mismatch" }</code></pre>
    <p>${tr('inst.win.p2')}</p>
  </div>
  <div role="tabpanel" id="pane-linux" aria-labelledby="tab-linux" hidden>
    <pre data-copyable><code>curl -fL https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-linux-x64 -o subalchemy
curl -fL https://github.com/texugo7badger/subalchemy/releases/latest/download/checksums.txt -o checksums.txt</code></pre>
    <p class="muted">${tr('inst.verify')}</p>
    <pre data-copyable><code>grep ' subalchemy-linux-x64$' checksums.txt | sha256sum -c -
chmod +x subalchemy &amp;&amp; ./subalchemy</code></pre>
    <p>${tr('inst.linux.p1')}</p>
  </div>
  <div role="tabpanel" id="pane-macos" aria-labelledby="tab-macos" hidden>
    <pre data-copyable><code>curl -fL https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-darwin-arm64 -o subalchemy
curl -fL https://github.com/texugo7badger/subalchemy/releases/latest/download/checksums.txt -o checksums.txt</code></pre>
    <p class="muted">${tr('inst.verify')}</p>
    <pre data-copyable><code>grep ' subalchemy-darwin-arm64$' checksums.txt | shasum -a 256 -c -
chmod +x subalchemy &amp;&amp; ./subalchemy</code></pre>
    <p>${tr('inst.macos.p1')}</p>
  </div>
</div>
</section>

<section class="section wrap narrow" aria-labelledby="vps-t">
<h2 id="vps-t">${tr('vps.h2')}</h2>
<p class="muted">${tr('vps.lead')}</p>
<pre data-copyable><code>git clone --depth 1 https://github.com/texugo7badger/subalchemy.git
cd subalchemy &amp;&amp; docker build -t subalchemy .
docker run -d --name subalchemy -p 7777:7777 -v subalchemy:/data subalchemy</code></pre>
<p class="muted">${tr('vps.note')}</p>
</section>

<section class="section wrap narrow cta-final" aria-labelledby="cta2-t">
<h2 id="cta2-t">${tr('cta2.h2')}</h2>
<p class="lead muted">${tr('cta2.lead')}</p>
<div class="cta-row center">
  <a class="btn btn-gold btn-lg" href="${locale === 'en' ? '/en/configure' : '/configure'}">${tr('cta2.btnConfigure')}</a>
  <a class="btn btn-outline btn-lg" href="${GITHUB}" target="_blank" rel="noopener">${icon('github')} ${tr('cta2.btnSource')}</a>
</div>
</section>

${faqSection(tr)}
</main>

<footer class="site-footer">
<div class="wrap footer-row">
  <p>SubAlchemy v${VERSION} · ${tr('footer.madeBy')} <a href="https://github.com/texugo7badger" target="_blank" rel="noopener">texugo7badger</a></p>
  <p class="footer-links">
    <a href="${GITHUB}" target="_blank" rel="noopener">GitHub</a>
    <a href="https://ko-fi.com/texugo7badger" target="_blank" rel="noopener">Ko-fi</a>
    <a href="https://livepix.gg/texugo7badger" target="_blank" rel="noopener">Livepix</a>
    <a href="/.well-known/security.txt">security.txt</a>
  </p>
</div>
</footer>`;

  return pageShell(
    {
      title: tr('meta.landing.title'),
      description: tr('meta.landing.desc'),
      locale,
      baseUrl,
      path: '/',
    },
    body,
  );
}

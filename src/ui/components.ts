/**
 * Shared UI building blocks: document shell, inline SVG icons, brand mark and
 * the hero cauldron scene. All SVGs are inline (CSP-safe, no CDN, no images).
 */

import { clientBundle, type Locale, DEFAULT_LOCALE } from './i18n';
import { esc, escJson } from './tokens';

export interface PageMeta {
  title: string;
  description: string;
  /** Locale of this render — drives <html lang>, og:locale and app.js strings. */
  locale?: Locale;
  /** Absolute origin (no trailing slash) for canonical + hreflang. */
  baseUrl?: string;
  /** Current path, used for aria-current + canonical hint. */
  path: '/' | '/configure';
}

/** Paired paths for hreflang alternates (pt-BR is un-prefixed). */
function alternatePaths(path: '/' | '/configure'): { pt: string; en: string } {
  return { pt: path, en: path === '/' ? '/en' : '/en/configure' };
}

/** Document shell shared by both pages. */
export function pageShell(meta: PageMeta, body: string): string {
  const locale = meta.locale ?? DEFAULT_LOCALE;
  const base = (meta.baseUrl ?? 'https://subalchemy.local').replace(/\/+$/, '');
  const alts = alternatePaths(meta.path);
  const servedPath = locale === 'en' ? (meta.path === '/' ? '/en' : '/en/configure') : meta.path;
  const ogLocale = locale === 'en' ? 'en_US' : 'pt_BR';
  const ogAlt = locale === 'en' ? 'pt_BR' : 'en_US';
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#05060F">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">
<meta name="application-name" content="SubAlchemy">
<meta name="apple-mobile-web-app-title" content="SubAlchemy">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="canonical" href="${esc(base)}${esc(servedPath)}">
<link rel="alternate" hreflang="pt-BR" href="${esc(base)}${esc(alts.pt)}">
<link rel="alternate" hreflang="en" href="${esc(base)}${esc(alts.en)}">
<link rel="alternate" hreflang="x-default" href="${esc(base)}${esc(alts.pt)}">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/icon-192.png">
<link rel="icon" type="image/png" sizes="512x512" href="/assets/icon-512.png">
<link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon.png">
<link rel="image_src" href="${esc(base)}/assets/og.png">
<link rel="preload" href="/assets/fonts/space-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/app.css">
<link rel="stylesheet" href="/assets/texugo.css">
${ogTags(meta, base, servedPath, ogLocale, ogAlt)}
${jsonLd(base)}
</head>
<body data-page="${esc(meta.path)}">
${body}
<canvas class="texugo-canvas" data-texugo-canvas aria-hidden="true"></canvas>
<script type="application/json" id="i18n-data">${escJson(JSON.stringify(clientBundle(locale)))}</script>
<script src="/assets/app.js" defer></script>
<script src="/assets/texugo.js" defer></script>
<div class="texugo-sig-wrap">
<a href="https://texugo.7badger.com/" class="texugo-sig" aria-label="Texugo Signature" title="Texugo Signature">
<svg viewBox="0 0 128 128" width="22" height="22" aria-hidden="true"><rect width="128" height="128" fill="#05060F"/><text x="8" y="20" font-family="ui-monospace,'JetBrains Mono',Menlo,monospace" font-size="13" font-weight="600" fill="currentColor" xml:space="preserve"><tspan x="8" dy="0">    /\  /\</tspan><tspan x="8" dy="15">   (  \/  )</tspan><tspan x="8" dy="15">  .--------.</tspan><tspan x="8" dy="15">  |  o  o  |</tspan><tspan x="8" dy="15">  |__/  \__|</tspan><tspan x="8" dy="15">   /|    |\</tspan><tspan x="8" dy="15">  (_|    |_)</tspan></text></svg>
</a>
</div>
<style>.texugo-sig-wrap{padding:16px 0;text-align:right;margin-right:14px}.texugo-sig{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:#05060F;color:#E8B45A;text-decoration:none;box-shadow:0 4px 16px rgba(0,0,0,.35);transition:transform .2s ease,border-color .2s ease}.texugo-sig:hover{transform:translateY(-2px);border-color:#E8B45A}</style>
</body>
</html>`;
}

function ogTags(meta: PageMeta, base: string, servedPath: string, ogLocale: string, ogAlt: string): string {
  const title = esc(meta.title);
  const desc = esc(meta.description);
  const image = `${esc(base)}/assets/og.png`;
  return `<meta property="og:site_name" content="SubAlchemy">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${esc(base)}${esc(servedPath)}">
<meta property="og:image" content="${image}">
<meta property="og:image:secure_url" content="${image}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="SubAlchemy — legendas de cinco fontes convertidas para SRT na hora">
<meta property="og:logo" content="${esc(base)}/assets/icon-512.png">
<meta property="og:type" content="website">
<meta property="og:locale" content="${ogLocale}">
<meta property="og:locale:alternate" content="${ogAlt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="SubAlchemy — legendas de cinco fontes convertidas para SRT na hora">`;
}

/** SoftwareApplication JSON-LD: one entity, no invented ratings or prices. */
function jsonLd(base: string): string {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'SubAlchemy',
    applicationCategory: 'MultimediaApplication',
    applicationSubCategory: 'Stremio subtitle addon',
    operatingSystem: 'Stremio, Windows, macOS, Linux, Android TV, Samsung Tizen',
    description:
      'Addon universal de legendas para Stremio: cinco fontes, conversão de VTT, ASS, SSA, ZIP, XZ e GZ para SRT limpo na hora, seguro para TVs.',
    url: `${base}/`,
    image: `${base}/assets/og.png`,
    codeRepository: 'https://github.com/texugo7badger/subalchemy',
    license: 'https://opensource.org/licenses/MIT',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'BRL' },
    sameAs: [
      'https://github.com/texugo7badger/subalchemy',
      'https://subalchemy.7badger.com/',
    ],
  };
  return `<script type="application/ld+json">${escJson(JSON.stringify(data))}</script>`;
}

/** Inline brand badge (identical geometry to logo.svg). */
export function brandBadge(size = 40, label = 'SubAlchemy symbol'): string {
  return `<svg class="badge" width="${size}" height="${size}" viewBox="0 0 120 120" role="img" aria-label="${esc(label)}">
<circle cx="60" cy="60" r="55" fill="var(--surface)" stroke="url(#ringGold)" stroke-width="4"/>
<defs><linearGradient id="ringGold" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="#F0B429"/><stop offset="1" stop-color="#FFC94D"/>
</linearGradient></defs>
<path d="M38 70h44l-5 16a8 8 0 0 1-7.7 5.8H50.7A8 8 0 0 1 43 86z" fill="#232C4D" stroke="#F0B429" stroke-width="2.5"/>
<ellipse cx="60" cy="70" rx="23" ry="6" fill="none" stroke="#F0B429" stroke-width="2.5"/>
<path d="M52 62c-5-9 5-13 0-22m8 22c-4-7 4-11 0-18" stroke="#9AA3C7" stroke-width="3" stroke-linecap="round" fill="none"/>
<rect x="47" y="34" width="26" height="7" rx="3.5" fill="#F0B429"/>
</svg>`;
}

const ICONS: Record<string, string> = {
  github: '<path d="M12 2a10 10 0 0 0-3.16 19.5c.5.08.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.1.39-2 1.03-2.7-.1-.26-.45-1.28.1-2.65 0 0 .84-.27 2.75 1.03a9.56 9.56 0 0 1 5 0c1.91-1.3 2.75-1.03 2.75-1.03.55 1.37.2 2.39.1 2.65.64.7 1.03 1.6 1.03 2.7 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85V21c0 .27.18.57.69.48A10 10 0 0 0 12 2z"/>',
  copy: '<path d="M9 9h10v12H9z"/><path d="M5 3h10v4H7v10H5z" fill="none" stroke="currentColor" stroke-width="2"/>',
  check: '<path d="M4 12.5 9.5 18 20 6.5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>',
  chevron: '<path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  search: '<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16.5 16.5 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  key: '<circle cx="8" cy="15" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="m11 12 9-9m-3 0 3 3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  download: '<path d="M12 3v11m0 0 4-4m-4 4-4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M4 19h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  shield: '<path d="M12 3 5 6v6c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  zap: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"/>',
};

export function icon(name: keyof typeof ICONS, label?: string): string {
  const aria = label ? ` role="img" aria-label="${esc(label)}"` : ' aria-hidden="true"';
  return `<svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"${aria}>${ICONS[name]}</svg>`;
}

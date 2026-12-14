/**
 * Brand, protocol and provider constants.
 *
 * STREMIO_ADDONS_CONFIG is copied verbatim from the reference addon manifest
 * (stremio-addons.net issuer + signature). Never edit those two values: the
 * signature is bound to the issuer and will fail validation otherwise.
 */

export const APP_NAME = 'SubAlchemy';
export const ADDON_ID = 'org.subalchemy.addon';
/** OS-visible process identity. Linux: /proc comm; Windows: subalchemy.exe. */
export const PROCESS_NAME = 'subalchemy';
export const VERSION = '0.1.10';
export const USER_AGENT = `SubAlchemy/${VERSION}`;

/** Base hosts only; paths live in the provider adapters (later hops). */
export const PROVIDER_HOSTS = {
  opensubtitlesApi: 'https://api.opensubtitles.com',
  opensubtitlesDownload: 'https://dl.opensubtitles.org',
  animetosho: 'https://animetosho.xyz',
  subdlApi: 'https://api.subdl.com',
  subdlDownload: 'https://dl.subdl.com',
  subsource: 'https://api.subsource.net',
  wyzie: 'https://sub.wyzie.io',
} as const;

/**
 * Canonical language codes, in display order. Variants matter: `pob` and
 * `ptg` are distinct targets, never collapsed into `por`.
 */
export const SUPPORTED_LANGUAGES = [
  'pob',
  'ptg',
  'por',
  'eng',
  'spa',
  'fra',
  'deu',
  'ita',
  'jpn',
  'zho',
  'zht',
  'rus',
  'ara',
  'hin',
  'kor',
  'srp',
  'hrv',
  'bos',
  'slv',
  'bul',
  'ell',
  'tur',
  'pol',
  'nld',
  'heb',
  'vie',
] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const LANGUAGE_NAMES: Record<string, string> = {
  pob: 'Portuguese (Brazil)',
  ptg: 'Portuguese (Portugal)',
  por: 'Portuguese',
  eng: 'English',
  spa: 'Spanish',
  fra: 'French',
  deu: 'German',
  ita: 'Italian',
  jpn: 'Japanese',
  zho: 'Chinese (Simplified)',
  zht: 'Chinese (Traditional)',
  rus: 'Russian',
  ara: 'Arabic',
  hin: 'Hindi',
  kor: 'Korean',
  srp: 'Serbian',
  hrv: 'Croatian',
  bos: 'Bosnian',
  slv: 'Slovenian',
  bul: 'Bulgarian',
  ell: 'Greek',
  tur: 'Turkish',
  pol: 'Polish',
  nld: 'Dutch',
  heb: 'Hebrew',
  vie: 'Vietnamese',
};

/** Alias → canonical code. Covers Stremio config input and fan-sub quirks. */
export const LANGUAGE_ALIASES: Record<string, string> = {
  'pt-br': 'pob', ptbr: 'pob', pt_br: 'pob', 'por-br': 'pob', por_br: 'pob',
  pob: 'pob', brazilian: 'pob', brazilian_cr: 'pob', 'portuguese-brazil': 'pob',
  'pt-pt': 'ptg', ptpt: 'ptg', pt_pt: 'ptg', 'por-pt': 'ptg', por_pt: 'ptg',
  ptg: 'ptg', 'portuguese-portugal': 'ptg', 'european portuguese': 'ptg',
  pt: 'por', por: 'por', portuguese: 'por',
  en: 'eng', eng: 'eng', english: 'eng',
  es: 'spa', spa: 'spa', spanish: 'spa', 'spa-la': 'spa',
  fr: 'fra', fra: 'fra', fre: 'fra', french: 'fra',
  de: 'deu', deu: 'deu', ger: 'deu', german: 'deu',
  it: 'ita', ita: 'ita', italian: 'ita',
  ja: 'jpn', jpn: 'jpn', japanese: 'jpn',
  zh: 'zho', 'zh-cn': 'zho', zho: 'zho', chinese: 'zho',
  'zh-tw': 'zht', zht: 'zht', 'chinese traditional': 'zht',
  ru: 'rus', rus: 'rus', russian: 'rus',
  ar: 'ara', ara: 'ara', arabic: 'ara',
  hi: 'hin', hin: 'hin', hindi: 'hin',
  ko: 'kor', kor: 'kor', korean: 'kor',
  sr: 'srp', srp: 'srp', serbian: 'srp',
  hr: 'hrv', hrv: 'hrv', croatian: 'hrv',
  bs: 'bos', bos: 'bos', bosnian: 'bos',
  sl: 'slv', slv: 'slv', slovenian: 'slv',
  bg: 'bul', bul: 'bul', bulgarian: 'bul',
  el: 'ell', ell: 'ell', gre: 'ell', greek: 'ell',
  tr: 'tur', tur: 'tur', turkish: 'tur',
  pl: 'pol', pol: 'pol', polish: 'pol',
  nl: 'nld', nld: 'nld', dutch: 'nld',
  he: 'heb', heb: 'heb', hebrew: 'heb',
  vi: 'vie', vie: 'vie', vietnamese: 'vie',
};

/** Stremio Addon protocol manifest config — copied EXACTLY from the reference. */
export const STREMIO_ADDONS_CONFIG = {
  issuer: 'https://stremio-addons.net',
  signature:
    'eyJhbGciOiJkaXIiLCJlbmMiOiJBMTI4Q0JDLUhTMjU2In0..ezJe__BEcuVb9Y0aChzNeQ.mxI17tUcdBeB-XITmwMhCHaR0-kH9iPiDJtW6manWIOM-9XAQfBJy9VnwP6fFTmAVVPb9wuRxTj0kbkDgZycGrVGiuzjkB4od71OgTIZloYIgHD7JxdJh2Msx_3trGoz.-MBCmSbXkDq-6X4OL7ThtA',
} as const;

/** Extension → MIME map for the static layer. */
export const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

export const DEFAULT_CONFIG_LANGUAGES = ['en', 'pt-br', 'es', 'fr', 'de', 'it', 'ja', 'zh', 'ru', 'ar', 'hi', 'ko'];

/**
 * Strict CSP for the configuration UI: no inline scripts, no third-party
 * origins. Fonts are self-hosted Space Grotesk woff2; images allow data: URIs
 * for inline SVG icons. `connect-src 'self'` keeps the page LAN-only.
 */
export const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

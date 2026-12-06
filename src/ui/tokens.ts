/**
 * Design tokens for the SubAlchemy UI (single source of truth).
 *
 * app.css mirrors these values as CSS custom properties; this module exists so
 * server-rendered pages (landing.ts, configure.ts) and any future surface can
 * consume the same values without drift. Unattended-hop decision, recorded in
 * docs/DESIGN.md: alchemy gold accent + violet background atmosphere.
 */

export const COLORS = {
  bg: '#05060F',
  surface: '#0B0E1E',
  elevated: '#131A33',
  line: '#232C4D',
  text: '#F2F0FF',
  muted: '#9AA3C7',
  accent: '#F0B429',
  accentStrong: '#FFC94D',
  goldGlow: 'rgba(240, 180, 41, 0.18)',
} as const;

/** Elevation ladder must stay visually distinguishable: bg < surface < elevated. */
export const ELEVATION = [
  { name: 'bg', value: COLORS.bg, usage: 'page background' },
  { name: 'surface', value: COLORS.surface, usage: 'cards, sections' },
  { name: 'elevated', value: COLORS.elevated, usage: 'sticky panels, popovers' },
] as const;

/** Type scale — Space Grotesk Variable, self-hosted woff2. */
export const TYPE_SCALE = {
  '2xl': 'clamp(2.1rem, 4vw + 1rem, 3.2rem)',
  xl: 'clamp(1.6rem, 2.5vw + 1rem, 2.1rem)',
  lg: '1.25rem',
  md: '1rem',
  sm: '0.9rem',
  xs: '0.78rem',
} as const;

export const SPACE = {
  section: 'clamp(5rem, 9vw, 8rem)',
  card: '1.5rem',
  radius: '14px',
  radiusLg: '22px',
} as const;

/** Canonical language list with pt-BR display names (UI copy contract). */
export const LANGUAGES_UI: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'pob', label: 'Português (Brasil)' },
  { code: 'ptg', label: 'Português (Portugal)' },
  { code: 'por', label: 'Português' },
  { code: 'eng', label: 'Inglês' },
  { code: 'spa', label: 'Espanhol' },
  { code: 'fra', label: 'Francês' },
  { code: 'deu', label: 'Alemão' },
  { code: 'ita', label: 'Italiano' },
  { code: 'jpn', label: 'Japonês' },
  { code: 'zho', label: 'Chinês (simplificado)' },
  { code: 'zht', label: 'Chinês (tradicional)' },
  { code: 'rus', label: 'Russo' },
  { code: 'ara', label: 'Árabe' },
  { code: 'hin', label: 'Hindi' },
  { code: 'kor', label: 'Coreano' },
  { code: 'srp', label: 'Sérvio' },
  { code: 'hrv', label: 'Croata' },
  { code: 'bos', label: 'Bósnio' },
  { code: 'slv', label: 'Esloveno' },
  { code: 'bul', label: 'Búlgaro' },
  { code: 'ell', label: 'Grego' },
  { code: 'tur', label: 'Turco' },
  { code: 'pol', label: 'Polonês' },
  { code: 'nld', label: 'Holandês' },
  { code: 'heb', label: 'Hebraico' },
  { code: 'vie', label: 'Vietnamita' },
];

/** Provider list rendered on the landing page (pt-BR copy). */
export const PROVIDERS_UI = [
  { name: 'OpenSubtitles', note: 'A maior base aberta; opcional com chave da API.' },
  { name: 'AnimeTosho', note: 'Fan legends para anime, sem chave.' },
  { name: 'SubDL', note: 'Grande acervo multilíngue; chave opcional.' },
  { name: 'SubSource', note: 'Comunidade ativa; chave opcional.' },
  { name: 'Wyzie', note: 'Busca rápida e leve; chave opcional.' },
] as const;

/** Escaped HTML text (never feeds it attribute names or unquoted attrs). */
export function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safe JSON for embedding in a `<script type="application/json">` element.
 * Script elements are raw text: HTML entities inside them are NOT decoded,
 * so entity-escaping quotes here would break the client's JSON.parse. Instead
 * we escape `<` and `>` as unicode escapes — neutralizes `</script>` and
 * `<!--` breakouts while leaving every JSON structural character intact.
 */
export function escJson(value: string): string {
  return value.replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

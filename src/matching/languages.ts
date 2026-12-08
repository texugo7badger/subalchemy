// Canonical language normalization for SubAlchemy.
// Internal canonical codes are ISO 639-2/B (pob, ptg, por, eng, spa, fra, ...)
// matching config/constants SUPPORTED_LANGUAGES. Accepts ISO 639-1 / 2B / 2T
// and common provider variants as input. Preserves the reference
// pt-br/pt-pt/pob/ptg rules:
//   - 'pt-br' / 'pob' normalizes to 'pob' (Brazilian)
//   - 'pt-pt' / 'ptg' normalizes to 'ptg' (European)
//   - 'pt' / 'por' normalizes to 'por' (generic, Brazil-friendly)
// 'pob' and 'por' are interchangeable for matching (isSameLanguage); 'ptg'
// stays distinct.

const ALIAS: Record<string, string> = {
  // Portuguese
  'pob': 'pob', 'pt-br': 'pob', ptbr: 'pob', 'pt_br': 'pob', 'por-br': 'pob', por_br: 'pob',
  'brazilian': 'pob', 'portuguese-brazil': 'pob', 'portuguesebr': 'pob', 'portuguese-br': 'pob',
  'ptg': 'ptg', 'pt-pt': 'ptg', ptpt: 'ptg', 'pt_pt': 'ptg', 'por-pt': 'ptg', por_pt: 'ptg',
  'portugal': 'ptg', 'portuguese-pt': 'ptg', 'portuguese-portugal': 'ptg', 'european portuguese': 'ptg',
  'por': 'por', 'pt': 'por', 'portuguese': 'por',
  // English
  'eng': 'eng', 'en': 'eng', 'english': 'eng',
  // Spanish
  'spa': 'spa', 'es': 'spa', 'spanish': 'spa', 'spa-la': 'spa', 'latin american': 'spa',
  // French
  'fra': 'fra', 'fr': 'fra', 'fre': 'fra', 'french': 'fra',
  // German
  'deu': 'deu', 'de': 'deu', 'ger': 'deu', 'german': 'deu',
  // Italian
  'ita': 'ita', 'it': 'ita', 'italian': 'ita',
  // Japanese
  'jpn': 'jpn', 'ja': 'jpn', 'japanese': 'jpn',
  // Chinese
  'zho': 'zho', 'zh': 'zho', 'zh-cn': 'zho', 'chi': 'zho', 'chinese': 'zho',
  'zht': 'zht', 'zh-tw': 'zht', 'chinese traditional': 'zht',
  // Russian
  'rus': 'rus', 'ru': 'rus', 'russian': 'rus',
  // Arabic
  'ara': 'ara', 'ar': 'ara', 'arabic': 'ara',
  // Hindi
  'hin': 'hin', 'hi': 'hin', 'hindi': 'hin',
  // Korean
  'kor': 'kor', 'ko': 'kor', 'korean': 'kor',
  // Serbian / Croatian / Bosnian / Slovenian / Slovak
  'srp': 'srp', 'sr': 'srp', 'serbian': 'srp', 'scc': 'srp', 'srb': 'srp',
  'hrv': 'hrv', 'hr': 'hrv', 'croatian': 'hrv', 'scr': 'hrv', 'cro': 'hrv',
  'bos': 'bos', 'bs': 'bos', 'bosnian': 'bos',
  'slv': 'slv', 'sl': 'slv', 'slovenian': 'slv',
  'slk': 'slk', 'sk': 'slk', 'slo': 'slk', 'slovak': 'slk',
  // Bulgarian / Greek
  'bul': 'bul', 'bg': 'bul', 'bulgarian': 'bul',
  'ell': 'ell', 'el': 'ell', 'gre': 'ell', 'greek': 'ell',
  // Turkish / Polish / Dutch
  'tur': 'tur', 'tr': 'tur', 'turkish': 'tur',
  'pol': 'pol', 'pl': 'pol', 'polish': 'pol',
  'nld': 'nld', 'nl': 'nld', 'dutch': 'nld',
  // Hebrew / Vietnamese
  'heb': 'heb', 'he': 'heb', 'hebrew': 'heb',
  'vie': 'vie', 'vi': 'vie', 'vietnamese': 'vie',
  // Malay / Romanian
  'msa': 'msa', 'ms': 'msa', 'may': 'msa', 'malay': 'msa',
  'ron': 'ron', 'ro': 'ron', 'rum': 'ron', 'romanian': 'ron',
};

const NAMES: Record<string, string> = {
  'pob': 'Portuguese (Brazil)', 'ptg': 'Portuguese (Portugal)', 'por': 'Portuguese',
  'eng': 'English', 'spa': 'Spanish', 'fra': 'French', 'deu': 'German', 'ita': 'Italian',
  'jpn': 'Japanese', 'zho': 'Chinese (Simplified)', 'zht': 'Chinese (Traditional)',
  'rus': 'Russian', 'ara': 'Arabic', 'hin': 'Hindi', 'kor': 'Korean',
  'srp': 'Serbian', 'hrv': 'Croatian', 'bos': 'Bosnian', 'slv': 'Slovenian', 'slk': 'Slovak',
  'bul': 'Bulgarian', 'ell': 'Greek', 'tur': 'Turkish', 'pol': 'Polish',
  'nld': 'Dutch', 'heb': 'Hebrew', 'vie': 'Vietnamese', 'msa': 'Malay', 'ron': 'Romanian',
};

/** ISO 639-2/B -> BCP-47-ish ISO 639-1 (pt-br, pt-pt, pt, en, es, ...). */
const ISO639_1: Record<string, string> = {
  'pob': 'pt-br', 'ptg': 'pt-pt', 'por': 'pt',
  'eng': 'en', 'spa': 'es', 'fra': 'fr', 'deu': 'de', 'ita': 'it', 'jpn': 'ja',
  'zho': 'zh', 'zht': 'zh-tw', 'rus': 'ru', 'ara': 'ar', 'hin': 'hi', 'kor': 'ko',
  'srp': 'sr', 'hrv': 'hr', 'bos': 'bs', 'slv': 'sl', 'slk': 'sk',
  'bul': 'bg', 'ell': 'el', 'tur': 'tr', 'pol': 'pl', 'nld': 'nl', 'heb': 'he', 'vie': 'vi', 'msa': 'ms', 'ron': 'ro',
};

/** ISO 639-2/B -> plain ISO 639-1 (pt, en, es, ...). */
const ISO639_1_BASIC: Record<string, string> = {
  'pob': 'pt', 'ptg': 'pt', 'por': 'pt',
  'eng': 'en', 'spa': 'es', 'fra': 'fr', 'deu': 'de', 'ita': 'it', 'jpn': 'ja',
  'zho': 'zh', 'zht': 'zh', 'rus': 'ru', 'ara': 'ar', 'hin': 'hi', 'kor': 'ko',
  'srp': 'sr', 'hrv': 'hr', 'bos': 'bs', 'slv': 'sl', 'slk': 'sk',
  'bul': 'bg', 'ell': 'el', 'tur': 'tr', 'pol': 'pl', 'nld': 'nl', 'heb': 'he', 'vie': 'vi', 'msa': 'ms', 'ron': 'ro',
};

const BRAZIL_FRIENDLY = new Set(['pob', 'por']);

/** Normalize any language code/alias/name into a canonical ISO 639-2/B code. */
export function normalizeLanguage(input: string | null | undefined): string | null {
  if (!input) return null;
  const key = String(input).toLowerCase().trim();
  if (ALIAS[key]) return ALIAS[key];
  if (key.includes('portugal') || key.includes('european portuguese') || key.includes('pt-pt')) return 'ptg';
  if (key.includes('brazil') || key.includes('pob')) return 'pob';
  if (key.includes('portuguese') || key.includes('por')) return 'por';
  if (key.includes('english')) return 'eng';
  if (key.includes('spanish') || key.includes('spa-la')) return 'spa';
  if (key.includes('french')) return 'fra';
  if (key.includes('german')) return 'deu';
  if (key.includes('italian')) return 'ita';
  if (key.includes('japanese')) return 'jpn';
  if (key.includes('chinese')) return key.includes('traditional') ? 'zht' : 'zho';
  if (key.includes('russian')) return 'rus';
  if (key.includes('arabic')) return 'ara';
  if (key.includes('hindi')) return 'hin';
  if (key.includes('korean')) return 'kor';
  if (key.includes('serbian') || key.includes('srb')) return 'srp';
  if (key.includes('croatian') || key.includes('hrv')) return 'hrv';
  if (key.includes('bosnian')) return 'bos';
  if (key.includes('slovenian')) return 'slv';
  if (key.includes('slovak')) return 'slk';
  if (key.includes('bulgarian')) return 'bul';
  if (key.includes('greek')) return 'ell';
  if (key.includes('turkish')) return 'tur';
  if (key.includes('polish')) return 'pol';
  if (key.includes('dutch')) return 'nld';
  if (key.includes('hebrew')) return 'heb';
  if (key.includes('vietnamese')) return 'vie';
  if (key.includes('malay')) return 'msa';
  if (key.includes('romanian')) return 'ron';
  return key; // unknown -> keep lowercased for grouping
}

/** Like normalizeLanguage but defaults to 'eng' for null/undefined input. */
export function normalizeLang(input: string | null | undefined): string {
  return normalizeLanguage(input) ?? 'eng';
}

/** Human-readable display name for a canonical 2B code (falls back to upper). */
export function getLanguageName(code: string): string {
  const norm = normalizeLanguage(code) ?? code;
  return NAMES[norm] ?? String(code).toUpperCase();
}

/**
 * True when two codes refer to the same language for matching purposes.
 * Brazil-friendly: 'pob' and 'por' match each other; 'ptg' stays distinct.
 */
export function isSameLanguage(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeLanguage(a);
  const nb = normalizeLanguage(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (BRAZIL_FRIENDLY.has(na) && BRAZIL_FRIENDLY.has(nb)) return true;
  return false;
}

/**
 * ISO 639-2/B canonical -> the code Stremio emits/consumes in subtitle rows.
 *
 * Stremio's `lang` field is NOT BCP-47. It uses the `3` field of Stremio's own
 * bundled language table. SubAlchemy's internal canonical codes are already
 * ISO 639-2/B and, for every supported language, they equal that field: pob,
 * eng, spa, fra, deu, ita, jpn, zho, zht, rus, ara, hin, kor, srp, hrv, bos,
 * slv, slk, bul, ell, tur, pol, nld, heb, vie, msa, ron, por.
 *
 * The single exception is `ptg` (European Portuguese), which Stremio has no
 * row for. Stremio's `por` row IS the European one (ietf pt-PT), so `ptg`
 * maps to `por`. Emitting BCP-47 here (pt-br, en) makes Stremio's auto-select
 * (settings.subtitlesLanguage = "pob") fail to match and the row never
 * reaches the player.
 */
const STREMIO_LANG_OVERRIDE: Record<string, string> = { ptg: 'por' };

/** Canonical ISO 639-2/B -> Stremio subtitle-row `lang` code. */
export function stremioLang(code: string): string {
  const norm = normalizeLanguage(code) ?? String(code).toLowerCase();
  return STREMIO_LANG_OVERRIDE[norm] ?? norm;
}

/** Map a canonical 2B code to BCP-47 ISO 639-1 (pt-br, en, ...). */
export function iso6391(code: string): string {
  const norm = normalizeLanguage(code) ?? code;
  return ISO639_1[norm] ?? norm;
}

/** Map a canonical 2B code to plain ISO 639-1 (pt, en, ...). */
export function iso6391Basic(code: string): string {
  const norm = normalizeLanguage(code) ?? code;
  return ISO639_1_BASIC[norm] ?? norm;
}

/**
 * Cap a requested-language list to `max` entries (default 3). Each entry is
 * normalized to its canonical 2B code, de-duplicated by language identity
 * (pt-br == pob), and the empty list defaults to ['eng'].
 */
export function capRequestedLanguages(langs: string[] | undefined, max = 3): string[] {
  if (!langs || langs.length === 0) return ['eng'];
  const out: string[] = [];
  for (const l of langs) {
    const norm = normalizeLanguage(l);
    if (!norm) continue;
    // Dedupe by exact canonical code: `pob` and `por` are BOTH kept (the
    // variant-agnostic `por` match belongs to the matcher, not the request
    // list), so callers can ask for both and rank them separately.
    if (out.includes(norm)) continue;
    out.push(norm);
    if (out.length >= max) break;
  }
  return out.length ? out : ['eng'];
}

export const LANG_MAP = ALIAS;
export const LANG_NAMES = NAMES;

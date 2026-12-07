/**
 * AnimeTosho — keyless HTML scrape of the search results page.
 *
 * Behavior contract (reference: AnimeToshoProvider.js, no CommonJS, no cheerio):
 *  - query text is `query.title` (SearchQuery has `title`, not `searchQuery`);
 *    appending ` <episode>` narrows fansub rows and cuts cross-episode misses;
 *  - `disp=attachments` is mandatory — without it the page shows episode rows
 *    instead of subtitle files;
 *  - up to 2 pages, stop after page 1 when it yields fewer than 10 hits;
 *  - parsing is regex over anchor tags (attribute-order tolerant), never a DOM;
 *  - search() NEVER throws: any failure degrades to `{ subtitles: [] }`.
 */

import { createLogger } from '../logging/logger';
import { normalizeLang } from '../matching/languages';
import type { SearchQuery, SubtitleCandidate, SubtitleFormat } from '../types';
import { request } from './base';
import type {
  Provider,
  ProviderHealth,
  ProviderSearchResult,
  SearchOptions,
} from './base';

const BASE_URL = 'https://animetosho.org';
/** Browser UA — the search page is scraped, not called as an API. */
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';
/** Per-request budget when the caller does not supply one (task contract). */
const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_PAGES = 2;
/** Page 1 with fewer hits than this means there are no further pages. */
const MIN_RESULTS_FOR_NEXT_PAGE = 10;

const log = createLogger('info', { provider: 'animetosho' });

/**
 * Public reason surfaced through provider health when the source is left off:
 * as of the current site the attachment links are gone from both the search
 * page and the view pages, so every scrape is a guaranteed 5s miss.
 */
export const ANIMETOSHO_DEGRADED_REASON = 'site no longer exposes subtitle attachments';


/**
 * Download rows: `<a ... href="/download/<id>/subs/file/<fileId>" ...>label</a>`.
 * `<a\b[^>]*\shref` tolerates any attribute order while requiring href to be
 * a real attribute of the anchor (not `data-href`); both quote styles work.
 * Group 1 = double-quoted href, group 2 = single-quoted href, group 3 = inner text.
 */
const ANCHOR_RE =
  /<a\b[^>]*\shref\s*=\s*(?:"([^"]*\/download\/[^"]*\/subs\/file\/[^"]*)"|'([^']*\/download\/[^']*\/subs\/file\/[^']*)')[^>]*>([\s\S]*?)<\/a>/gi;

/** Format tokens the label bracket may carry (reference pattern). */
const BRACKET_FORMAT_RE = /\[([a-z]+),\s*(ASS|SRT|VTT|SUB)\]/i;
/** SubtitleFormat union minus `unknown` — the recognized file extensions. */
const KNOWN_EXTENSIONS = ['srt', 'vtt', 'ass', 'ssa', 'zip', 'xz', 'gz'];
/** Marker of the site's per-result row wrapper, used to scope release lookup. */
const ROW_MARKER = 'home_list_entry';
/** Title/link anchors that carry the release name near an attachment. */
const TITLE_LINK_RE =
  /class="[^"]*(?:link|title)[^"]*"[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>|<a[^>]*class="[^"]*(?:link|title)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
const TAG_RE = /<[^>]+>/g;

export class AnimeToshoProvider implements Provider {
  readonly name = 'animetosho';
  /**
   * Off by default: the site stopped exposing subtitle attachments, so the
   * scrape can only burn the 5s budget and return zero. Opt in for
   * experiments with `ANIMETOSHO_ENABLE=1`; the class itself is kept intact.
   */
  readonly enabled: boolean;

  constructor() {
    // Stateless scraper: no credentials, only the env opt-in.
    this.enabled = process.env.ANIMETOSHO_ENABLE === '1';
  }

  health(): ProviderHealth {
    return {
      id: this.name,
      name: this.name,
      ok: this.enabled,
      lastError: this.enabled ? undefined : ANIMETOSHO_DEGRADED_REASON,
      checkedAt: new Date().toISOString(),
    };
  }

  async search(query: SearchQuery, opts: SearchOptions = {}): Promise<ProviderSearchResult> {
    try {
      if (!this.enabled) return { subtitles: [] };
      if (!query.title) return { subtitles: [] };

      // Fansub convention: "Title 11" returns only episode-11 rows, while a
      // bare "Wistoria" returns every episode (reference behavior).
      const term = query.episode != null ? `${query.title} ${query.episode}` : query.title;

      const all: SubtitleCandidate[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const res = await request(
          buildSearchUrl(term, page),
          { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' } },
          { signal: opts.signal, timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS },
        );
        if (!res.ok) {
          log.warn('search http error', { status: res.status });
          return { subtitles: [] };
        }
        const hits = parsePage(await res.text(), page);
        all.push(...hits);
        // Page 1 (or any page) came back short → no further pages exist.
        if (hits.length < MIN_RESULTS_FOR_NEXT_PAGE) break;
      }

      const seen = new Set<string>();
      const unique = all.filter((sub) => {
        if (seen.has(sub.id)) return false;
        seen.add(sub.id);
        return true;
      });
      log.info('search complete', { found: unique.length });
      return { subtitles: unique };
    } catch (err) {
      log.warn('search failed', { error: err instanceof Error ? err.message : String(err) });
      return { subtitles: [] };
    }
  }
}

/** `disp=attachments` is required; page 2+ appends `&page=N`. */
function buildSearchUrl(term: string, page: number): string {
  const url = `${BASE_URL}/search?q=${encodeURIComponent(term)}&disp=attachments`;
  return page > 1 ? `${url}&page=${page}` : url;
}

/** Extract every attachment anchor from one results page. */
function parsePage(html: string, page: number): SubtitleCandidate[] {
  const out: SubtitleCandidate[] = [];
  ANCHOR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ANCHOR_RE.exec(html)) !== null) {
    const href = m[1] ?? m[2] ?? '';
    if (!href) continue;
    const label = stripTags(m[3] ?? '');
    if (!label) continue;

    const url = href.startsWith('/') ? `${BASE_URL}${href}` : href;
    const fileId = href.match(/\/subs\/file\/(\d+)/)?.[1] ?? `x${page}-${out.length}`;
    const format = detectFormat(label, href);

    out.push({
      provider: 'animetosho',
      id: `animetosho-${fileId}`,
      url,
      language: detectLanguage(label),
      release: extractRelease(html, m.index, label),
      format,
      // Spec: fileName from the path tail (query/hash stripped).
      fileName: pathTail(href) || fileId,
    });
  }
  return out;
}

/**
 * Reference language rules — order matters:
 * 1. European markers (Portuguese[PT], pt-pt, Portugal…) → `ptg`;
 * 2. generic Portuguese / Brazilian markers → `pob`;
 * 3. the reference pattern list, canonical ISO 639-2/B codes;
 * 4. normalizeLang(label) — shared normalizer, 'eng' default.
 */
function detectLanguage(label: string): string {
  if (/portuguese\s*\[\s*pt\s*\]|por-pt|pt-pt|portugal|european\s+portuguese/i.test(label)) {
    return 'ptg';
  }
  if (/portuguese|brazilian|por-br|pt-br|\bpob\b|\bpb\b/i.test(label)) {
    return 'pob';
  }

  const patterns: Array<[RegExp, string]> = [
    [/english|ENG/i, 'eng'],
    [/spanish|latin.american|spa-la/i, 'spa'],
    [/french|fre/i, 'fra'],
    [/german|ger/i, 'deu'],
    [/italian|ita/i, 'ita'],
    [/arabic|ara/i, 'ara'],
    [/russian|rus/i, 'rus'],
    [/japanese|jpn/i, 'jpn'],
    [/korean|kor/i, 'kor'],
    [/chinese.*traditional|zh-tw|zht/i, 'zht'],
    [/chinese|zho|zh-cn/i, 'zho'],
    [/serbian|\bsrp\b|\bsrb\b|scc/i, 'srp'],
    [/croatian|\bhrv\b|\bcro\b|scr/i, 'hrv'],
    [/bosnian|\bbos\b/i, 'bos'],
    [/slovenian|\bslv\b/i, 'slv'],
    [/bulgarian|\bbul\b/i, 'bul'],
    [/greek|\bell\b|\bgre\b/i, 'ell'],
    [/turkish|\btur\b/i, 'tur'],
    [/polish|\bpol\b/i, 'pol'],
    [/dutch|\bnld\b|\bdut\b/i, 'nld'],
    [/hebrew|\bheb\b/i, 'heb'],
    [/vietnamese|\bvie\b/i, 'vie'],
  ];
  for (const [re, code] of patterns) {
    if (re.test(label)) return code;
  }
  // Spec: language = normalizeLang(label text) — shared normalizer, 'eng' default.
  return normalizeLang(label);
}

/**
 * Format from the label bracket (`[por, ASS]`), else the href filename
 * extension, else the AnimeTosho default `ass`. `sub` maps to
 * SubtitleFormat `unknown`.
 */
function detectFormat(label: string, href: string): SubtitleFormat {
  const bracket = label.match(BRACKET_FORMAT_RE);
  let ext = bracket?.[2]?.toLowerCase();
  if (!ext) {
    const path = href.split(/[?#]/)[0] ?? '';
    const dot = path.lastIndexOf('.');
    ext = dot >= 0 ? path.slice(dot + 1).toLowerCase() : '';
  }
  // Reject path fragments / junk so the format stays well-formed.
  if (!/^[a-z0-9]{1,8}$/.test(ext)) ext = '';
  if (!ext) ext = 'ass';

  return ext === 'sub'
    ? 'unknown'
    : KNOWN_EXTENSIONS.includes(ext)
      ? (ext as SubtitleFormat)
      : 'ass';
}

/**
 * Best-effort release name: prefer the title/link anchor inside the result
 * row (`home_list_entry` chunk), then the nearest preceding title/link
 * anchor anywhere above, finally the attachment label itself.
 */
function extractRelease(html: string, anchorIndex: number, label: string): string {
  const rowStart = html.lastIndexOf(ROW_MARKER, anchorIndex);
  const from = rowStart === -1 ? 0 : rowStart;
  const nextRow = html.indexOf(ROW_MARKER, anchorIndex);
  const to = nextRow === -1 ? html.length : nextRow;

  const chunk = html.slice(from, to);
  const inRow = nearestTitleLink(chunk, anchorIndex - from);
  if (inRow) return inRow;

  const above = html.slice(0, anchorIndex);
  return nearestTitleLink(above, above.length) || label;
}

/** Last title/link anchor text strictly before `limit` within `text`. */
function nearestTitleLink(text: string, limit: number): string {
  TITLE_LINK_RE.lastIndex = 0;
  let best = '';
  let m: RegExpExecArray | null;
  while ((m = TITLE_LINK_RE.exec(text)) !== null) {
    if (m.index >= limit) break;
    const candidate = stripTags(m[1] ?? m[2] ?? '');
    if (candidate) best = candidate;
  }
  return best;
}

/** Strip markup, decode the entities the site actually emits, collapse space. */
function stripTags(html: string): string {
  return html
    .replace(TAG_RE, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Last path segment of the href (query/hash stripped) — the candidate fileName. */
function pathTail(href: string): string {
  const path = href.split(/[?#]/)[0] ?? '';
  const segments = path.split('/').filter(Boolean);
  return segments[segments.length - 1] ?? '';
}

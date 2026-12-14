/**
 * AnimeTosho — keyless HTML scrape of the search results page.
 *
 * Behavior contract (reference: AnimeToshoProvider.js, no CommonJS, no cheerio):
 *  - search is TITLE-FIRST: `query.title` is the only query text by default.
 *    `"<title> <episode>"` is a SUPPLEMENT used only when the title-only pass
 *    carries no candidate with the requested episode marker. Both result sets
 *    are unioned, deduped by candidate id, and capped at MAX_CANDIDATES;
 *  - episode filtering is client-side on the release row name: when
 *    `query.episode != null`, only candidates whose `episodeFromRelease()`
 *    equals the request survive. Rows with another episode or no marker at all
 *    are dropped; an empty exact set returns `[]` rather than a guess;
 *  - `disp=attachments` is mandatory — without it the page shows episode rows
 *    instead of subtitle files;
 *  - primary host is animetosho.net; when it answers non-200 or yields zero
 *    parsed anchors, the same term is retried once on the legacy .org host;
 *  - up to 2 pages, stop after a page yields fewer than 10 hits;
 *  - parsing is regex over anchor tags (attribute-order tolerant), never a DOM;
 *  - search() NEVER throws: any failure degrades to `{ subtitles: [] }`.
 */

import { createLogger } from '../logging/logger';
import { normalizeLanguage, normalizeLang } from '../matching/languages';
import type { SearchQuery, SubtitleCandidate, SubtitleFormat } from '../types';
import { request } from './base';
import type {
  Provider,
  ProviderHealth,
  ProviderSearchResult,
  SearchOptions,
} from './base';

/** Live host (2026-12): the .org domain no longer serves attachments. */
const BASE_URL = 'https://animetosho.net';
/** Legacy host — one retry only, never primary. */
const FALLBACK_BASE_URL = 'https://animetosho.org';
/** Browser UA — the search page is scraped, not called as an API. */
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';
/** Per-request budget when the caller does not supply one (task contract). */
const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_PAGES = 2;
/** A page with fewer hits than this means there are no further pages. */
const MIN_RESULTS_FOR_NEXT_PAGE = 10;
/** Hard ceiling after union+dedupe so a broad title cannot balloon the scorer. */
const MAX_CANDIDATES = 200;

const log = createLogger('info', { provider: 'animetosho' });

/**
 * Health reason surfaced only when the operator opts out. The source is
 * healthy by default; `ANIMETOSHO_DISABLE=1` is the explicit opt-out.
 */
export const ANIMETOSHO_DISABLED_REASON = 'disabled via ANIMETOSHO_DISABLE=1';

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
/**
 * Bare single-token bracket the live site also emits (`eng [SRT]`,
 * `ger [ASS]`, `tha [ASS]`): no language token, no comma. Without this
 * the bare rows fell through to the extension-less `/subs/file/<id>` href
 * and were reported as `ass` even when the label said `SRT`.
 */
const BARE_FORMAT_RE = /\[(ASS|SRT|VTT|SSA|SUB)\]/i;
/** Language token in the same bracket, e.g. `[por, ASS]`. */
const BRACKET_LANGUAGE_RE = /\[\s*([a-z]{2,3})\s*,/i;
/** SubtitleFormat union minus `unknown` — the recognized file extensions. */
const KNOWN_EXTENSIONS = ['srt', 'vtt', 'ass', 'ssa', 'zip', 'xz', 'gz'];
/** Marker of the site's per-result row wrapper, used to scope release lookup. */
const ROW_MARKER = 'home_list_entry';
/** Title/link anchors that carry the release name near an attachment. */
const TITLE_LINK_RE =
  /class="(?:link|title)"[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>|<a[^>]*class="(?:link|title)"[^>]*>([\s\S]*?)<\/a>/gi;
const TAG_RE = /<[^>]+>/g;

export class AnimeToshoProvider implements Provider {
  readonly name = 'animetosho';
  /**
   * On by default: the live host serves subtitle attachments again and the
   * scrape is keyless. `ANIMETOSHO_DISABLE=1` is the explicit opt-out.
   */
  readonly enabled: boolean;

  constructor() {
    // Stateless scraper: no credentials, only the env opt-out.
    this.enabled = process.env.ANIMETOSHO_DISABLE !== '1';
  }

  health(): ProviderHealth {
    return {
      id: this.name,
      name: this.name,
      ok: this.enabled,
      lastError: this.enabled ? undefined : ANIMETOSHO_DISABLED_REASON,
      checkedAt: new Date().toISOString(),
    };
  }

  async search(query: SearchQuery, opts: SearchOptions = {}): Promise<ProviderSearchResult> {
    try {
      if (!this.enabled) return { subtitles: [] };
      if (!query.title) return { subtitles: [] };

      const episode = query.episode;

      // Pass 1 — title only. Appending the episode to the query text is what
      // destroyed the result set ("Psyren 1" -> 0 anchors vs "Psyren" -> 52
      // Portuguese anchors): fansub rows name the episode in the release row,
      // not in the searchable title.
      let candidates = await this.collect(query.title, opts);

      // Pass 2 — supplement, only when the title-only pass has no row carrying
      // the requested episode. Union by id so hot rows are never duplicated.
      if (episode != null && !candidates.some((c) => episodeFromRelease(c.release ?? '') === episode)) {
        if (!opts.signal?.aborted) {
          const extra = await this.collect(`${query.title} ${episode}`, opts);
          const seenIds = new Set(candidates.map((c) => c.id));
          for (const c of extra) {
            if (seenIds.has(c.id)) continue;
            seenIds.add(c.id);
            candidates.push(c);
          }
        }
      }

      // Client-side episode gate. A wrong subtitle on the TV is worse than
      // none: S01E06 must never be served for E07 and a season batch must
      // never masquerade as E07.
      if (episode != null) {
        candidates = candidates.filter(
          (c) => episodeFromRelease(c.release ?? '') === episode,
        );
      }

      // Dedupe by candidate id, then cap the total.
      const seen = new Set<string>();
      const unique = candidates.filter((sub) => {
        if (seen.has(sub.id)) return false;
        seen.add(sub.id);
        return true;
      });
      const capped = unique.slice(0, MAX_CANDIDATES);
      log.info('search complete', {
        found: capped.length,
        titleOnly: query.title.length > 0,
        episode: episode ?? null,
      });
      return { subtitles: capped };
    } catch (err) {
      log.warn('search failed', { error: err instanceof Error ? err.message : String(err) });
      return { subtitles: [] };
    }
  }

  /**
   * One search term against the live host, with a single .org retry when the
   * primary is non-200 or parsed nothing. Never throws; a dead pair yields [].
   */
  private async collect(term: string, opts: SearchOptions): Promise<SubtitleCandidate[]> {
    let hits = await this.searchHost(BASE_URL, term, opts);
    if ((!hits || hits.length === 0) && !opts.signal?.aborted) {
      log.warn('primary host empty, retrying fallback', { fallback: FALLBACK_BASE_URL });
      const fallbackHits = await this.searchHost(FALLBACK_BASE_URL, term, opts);
      if (fallbackHits && fallbackHits.length > 0) hits = fallbackHits;
    }
    return hits ?? [];
  }

  /**
   * Scrape up to MAX_PAGES from one host. Returns null when page 1 failed
   * (network/non-200) so the caller can fall back; returns [] when the host
   * answered but exposed zero attachment anchors.
   */
  private async searchHost(
    baseUrl: string,
    term: string,
    opts: SearchOptions,
  ): Promise<SubtitleCandidate[] | null> {
    const all: SubtitleCandidate[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      let res: Response;
      try {
        res = await request(
          buildSearchUrl(baseUrl, term, page),
          { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' } },
          { signal: opts.signal, timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS },
        );
      } catch (err) {
        log.warn('search request failed', {
          host: baseUrl,
          error: err instanceof Error ? err.message : String(err),
        });
        return page === 1 ? null : all.length > 0 ? all : null;
      }
      if (!res.ok) {
        log.warn('search http error', { host: baseUrl, status: res.status });
        return page === 1 ? null : all.length > 0 ? all : null;
      }
      const hits = parsePage(await res.text(), page, baseUrl);
      all.push(...hits);
      // Page 1 (or any page) came back short → no further pages exist.
      if (hits.length < MIN_RESULTS_FOR_NEXT_PAGE) break;
    }
    return all;
  }
}

/**
 * Episode number encoded in a release row name, or null when there is none.
 *
 * Order: `SxxExx` (most specific), then ` - NN` followed by a boundary
 * (`PSYREN - 07`, `[Erai-raws] Psyren - 07 [1080p...]`), then `Ep`/`Episode`
 * (`Ep 7`, `Episode 7`). A resolution (` - 1080p`) or audio (`5.1`) never
 * matches because the digits must end on a word boundary. `naruto 12v2`
 * (a version tag, not an episode marker) returns null.
 */
export function episodeFromRelease(release: string): number | null {
  if (!release) return null;
  const se = release.match(/\bS(\d{1,2})E(\d{1,3})\b/i);
  if (se) return Number(se[2]);
  const dash = release.match(/\s-\s(\d{1,3})(?=\b)/);
  if (dash) return Number(dash[1]);
  const ep = release.match(/\b(?:Ep|Episode)\.?\s*(\d{1,3})\b/i);
  if (ep) return Number(ep[1]);
  return null;
}

/** `disp=attachments` is required; page 2+ appends `&page=N`. */
function buildSearchUrl(baseUrl: string, term: string, page: number): string {
  const url = `${baseUrl}/search?q=${encodeURIComponent(term)}&disp=attachments`;
  return page > 1 ? `${url}&page=${page}` : url;
}

/** Extract every attachment anchor from one results page. */
export function parsePage(html: string, page: number, baseUrl = BASE_URL): SubtitleCandidate[] {
  const out: SubtitleCandidate[] = [];
  ANCHOR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ANCHOR_RE.exec(html)) !== null) {
    const href = m[1] ?? m[2] ?? '';
    if (!href) continue;
    const label = stripTags(m[3] ?? '');
    if (!label) continue;

    const url = href.startsWith('/') ? `${baseUrl}${href}` : href;
    const fileId = href.match(/\/subs\/file\/(\d+)/)?.[1] ?? `x${page}-${out.length}`;
    const format = detectFormat(label, href);
    const flag = detectFlag(label);
    const release = markRelease(extractRelease(html, m.index, label), flag.tag);

    out.push({
      provider: 'animetosho',
      id: `animetosho-${fileId}`,
      url,
      language: detectLanguage(label),
      release,
      format,
      // Spec: fileName from the path tail (query/hash stripped).
      fileName: pathTail(href) || fileId,
      ...(flag.hearingImpaired ? { hearingImpaired: true } : {}),
    });
  }
  return out;
}

/**
 * Reference language rules — order matters:
 * 1. European markers (Portuguese[PT], pt-pt, Portugal…) → `ptg`;
 * 2. Brazilian markers (`[por]` + Brazil / Brazilian / Brazil) → `pob`;
 *    generic Portuguese / pt-br → `pob` as before;
 * 3. the reference pattern list, canonical ISO 639-2/B codes;
 * 4. the bracket token (`[ind, SRT]`) through the shared table;
 * 5. normalizeLang(label) — shared normalizer, 'eng' default.
 */
export function detectLanguage(label: string): string {
  if (/portuguese\s*\[\s*pt\s*\]|por-pt|pt-pt|portugal|european\s+portuguese/i.test(label)) {
    return 'ptg';
  }
  if (/portuguese|brazilian|\bbrazil\b|por-br|pt-br|\bpob\b|\bpb\b/i.test(label)) {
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
  // Bracket token (`[ind, SRT]`, `[may, ASS]`) is a real ISO/2B code and is
  // safer than feeding the whole label to the loose normalizer.
  const bracketCode = label.match(BRACKET_LANGUAGE_RE)?.[1];
  if (bracketCode) {
    const normalized = normalizeLanguage(bracketCode);
    if (normalized) return normalized;
  }
  // Some rows are a bare code + format bracket (`ind [SRT]`); the leading
  // token is the language unless it is a variant marker.
  const bareCode = label.match(/^([a-z]{2,3})\s*\[\s*(?:ass|srt|vtt|sub)\s*\]$/i)?.[1];
  if (bareCode && !/^(?:sdh|cc|hi|forced)$/i.test(bareCode)) {
    const normalized = normalizeLanguage(bareCode);
    if (normalized) return normalized;
  }
  // Spec: language = normalizeLang(label text) — shared normalizer, 'eng' default.
  return normalizeLang(label);
}

/**
 * Variant marker carried by the label: `(Forced)` / `(SDH)` / `(CC)`.
 * Full subtitles carry no marker so the scorer can prefer them. SDH/CC also
 * set the existing `hearingImpaired` flag; Forced is exposed through the
 * release string (`[Forced]`) — no new candidate fields.
 */
function detectFlag(label: string): { tag?: string; hearingImpaired: boolean } {
  if (/\bforced\b/i.test(label)) return { tag: 'Forced', hearingImpaired: false };
  if (/\bsdh\b/i.test(label) || /hearing[-\s]?impaired/i.test(label)) {
    return { tag: 'SDH', hearingImpaired: true };
  }
  if (/\(\s*cc\s*\)|\bclosed\s+captions?\b/i.test(label)) {
    return { tag: 'CC', hearingImpaired: true };
  }
  return { hearingImpaired: false };
}

/** Append `[Forced]` / `[SDH]` / `[CC]` once, preserving the release string. */
function markRelease(release: string, tag?: string): string {
  if (!tag) return release;
  if (new RegExp(`\\b${tag}\\b`, 'i').test(release)) return release;
  return `${release} [${tag}]`;
}

/**
 * Format from the label bracket (`[por, ASS]`), else a bare bracket
 * (`eng [SRT]`), else the href filename extension, else the AnimeTosho
 * default `ass`. `sub` maps to SubtitleFormat `unknown`.
 */
function detectFormat(label: string, href: string): SubtitleFormat {
  const bracket = label.match(BRACKET_FORMAT_RE);
  let ext = bracket?.[2]?.toLowerCase();
  if (!ext) ext = label.match(BARE_FORMAT_RE)?.[1]?.toLowerCase();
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

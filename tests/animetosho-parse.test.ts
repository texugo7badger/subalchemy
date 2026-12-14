/**
 * AnimeTosho offline parse + host-fallback contract — REAL captured page,
 * zero network.
 *
 * Fixture: tests/fixtures/animetosho-net.html — a trimmed capture of
 * https://animetosho.net/search?q=aoashi&disp=attachments (HTTP 200,
 * 6 rows / 70 attachment anchors, provenance comment inside the file).
 *
 * Host-fallback tests request a title WITHOUT an episode: under the
 * title-first strategy the fallback contract is exercised on the plain
 * term, and the first request is asserted as q=Aoashi. The episode gate
 * itself is covered by animetosho-search.test.ts.
 */

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { AnimeToshoProvider, detectLanguage, parsePage } from '../src/providers/animetosho';
import type { SearchQuery } from '../src/types';

const FIXTURE = readFileSync(
  new URL('./fixtures/animetosho-net.html', import.meta.url),
  'utf8',
);

const originalFetch = globalThis.fetch;
type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function mock(handler: Handler): void {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return handler(url, init);
  }) as typeof fetch;
}

// Host-fallback contract only: no episode here (episode filtering is
// covered by animetosho-search.test.ts), so the whole fixture page is kept.
function query(partial: Partial<SearchQuery> = {}): SearchQuery {
  return { type: 'series', title: 'Aoashi', languages: ['pob'], ...partial };
}

beforeEach(() => {
  delete process.env.ANIMETOSHO_DISABLE;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('parsePage (real animetosho.net fixture)', () => {
  const subtitles = parsePage(FIXTURE, 1);

  test('finds every attachment anchor on the trimmed page', () => {
    expect(subtitles).toHaveLength(70);
    expect(subtitles.every((s) => s.provider === 'animetosho')).toBe(true);
    expect(subtitles.every((s) => s.url.startsWith('https://animetosho.net/download/'))).toBe(true);
  });

  test('maps the Brazilian Portuguese rows to pob', () => {
    const crBrazil = subtitles.find((s) => s.id === 'animetosho-3859481');
    expect(crBrazil?.language).toBe('pob');
    expect(crBrazil?.format).toBe('ass');

    const brazil = subtitles.find((s) => s.id === 'animetosho-3813645');
    expect(brazil?.language).toBe('pob'); // bare "Brazil [por, ASS]"

    const plain = subtitles.find((s) => s.id === 'animetosho-3813522');
    expect(plain?.language).toBe('pob'); // "Brazilian [por, ASS]"
  });

  test('maps Portuguese (Portugal) to ptg', () => {
    const pt = subtitles.find((s) => s.id === 'animetosho-3862541');
    expect(pt?.language).toBe('ptg');
    expect(pt?.format).toBe('ass');
  });

  test('keeps eng/SRT exact', () => {
    const eng = subtitles.find((s) => s.id === 'animetosho-3857649');
    expect(eng?.language).toBe('eng');
    expect(eng?.format).toBe('srt');

    // Bare `eng [SRT]` row (no language token, no comma): the label bracket
    // alone must drive the format — the download href carries no extension.
    const bare = subtitles.find((s) => s.id === 'animetosho-3857491');
    expect(bare?.language).toBe('eng');
    expect(bare?.format).toBe('srt');
    expect(bare?.url).toBe('https://animetosho.net/download/710061/subs/file/3857491');
  });

  test('marks Forced and SDH so full subtitles win', () => {
    const forced = subtitles.find((s) => s.id === 'animetosho-3813521');
    expect(forced?.language).toBe('pob');
    expect(forced?.release).toContain('[Forced]');
    expect(forced?.hearingImpaired).toBeUndefined();

    const sdh = subtitles.find((s) => s.id === 'animetosho-3813523');
    expect(sdh?.language).toBe('pob');
    expect(sdh?.format).toBe('srt');
    expect(sdh?.release).toContain('[SDH]');
    expect(sdh?.hearingImpaired).toBe(true);

    const full = subtitles.find((s) => s.id === 'animetosho-3813522');
    expect(full?.release).not.toContain('[Forced]');
    expect(full?.hearingImpaired).toBeUndefined();
  });

  test('the shared bracket table handles non-Portuguese anime rows', () => {
    expect(detectLanguage('Bahasa Malaysia [may, SRT]')).toBe('msa');
    expect(detectLanguage('Thai [tha, SRT]')).toBe('tha');
    expect(detectLanguage('Bahasa Indonesia [ind, SRT]')).toBe('ind');
    expect(detectLanguage('German [ger, ASS]')).toBe('deu');
    expect(detectLanguage('French [fre, ASS]')).toBe('fra');
    expect(detectLanguage('Chinese [chi, SRT]')).toBe('zho');
    // Bare code + format bracket, no comma.
    expect(detectLanguage('ind [SRT]')).toBe('ind');
    expect(detectLanguage('may [ASS]')).toBe('msa');
    expect(detectLanguage('tha [SRT]')).toBe('tha');
    expect(detectLanguage('SDH [eng, SRT]')).toBe('eng');
  });
});

describe('AnimeToshoProvider host fallback', () => {
  test('primary .net hits return .net URLs without touching .org', async () => {
    const urls: string[] = [];
    mock((url) => {
      urls.push(url);
      return new Response(FIXTURE, { status: 200 });
    });

    const result = await new AnimeToshoProvider().search(query());
    expect(result.subtitles).toHaveLength(70);
    expect(result.subtitles.every((s) => s.url.startsWith('https://animetosho.net/'))).toBe(true);
    expect(urls.every((u) => new URL(u).host === 'animetosho.net')).toBe(true);
    // Title-first: the episode is never appended to the query text.
    expect(new URL(urls[0]!).searchParams.get('q')).toBe('Aoashi');
  });

  test('non-200 on .net retries the same term on .org', async () => {
    const hosts: string[] = [];
    mock((url) => {
      const host = new URL(url).host;
      hosts.push(host);
      return host === 'animetosho.net'
        ? new Response('upstream down', { status: 503 })
        : new Response(FIXTURE, { status: 200 });
    });

    const result = await new AnimeToshoProvider().search(query());
    expect(result.subtitles).toHaveLength(70);
    expect(result.subtitles.every((s) => s.url.startsWith('https://animetosho.org/'))).toBe(true);
    expect(hosts).toContain('animetosho.org');
  });

  test('zero parsed anchors on .net retries .org', async () => {
    const hosts: string[] = [];
    mock((url) => {
      const host = new URL(url).host;
      hosts.push(host);
      return host === 'animetosho.net'
        ? new Response('<html><body>no attachments</body></html>', { status: 200 })
        : new Response(FIXTURE, { status: 200 });
    });

    const result = await new AnimeToshoProvider().search(query());
    expect(result.subtitles).toHaveLength(70);
    expect(result.subtitles.every((s) => s.url.startsWith('https://animetosho.org/'))).toBe(true);
  });

  test('search stays total when both hosts fail', async () => {
    mock(() => new Response('down', { status: 503 }));
    const result = await new AnimeToshoProvider().search(query());
    expect(result.subtitles).toEqual([]);
  });

  test('missing title returns empty without fetching', async () => {
    let calls = 0;
    mock(() => {
      calls += 1;
      return new Response(FIXTURE);
    });
    const result = await new AnimeToshoProvider().search(query({ title: undefined }));
    expect(result.subtitles).toEqual([]);
    expect(calls).toBe(0);
  });
});

describe('opt-out contract', () => {
  test('enabled by default, disabled by ANIMETOSHO_DISABLE=1', () => {
    const on = new AnimeToshoProvider();
    expect(on.enabled).toBe(true);
    expect(on.health().ok).toBe(true);
    expect(on.health().lastError).toBeUndefined();

    process.env.ANIMETOSHO_DISABLE = '1';
    try {
      const off = new AnimeToshoProvider();
      expect(off.enabled).toBe(false);
      expect(off.health().ok).toBe(false);
      expect(off.health().lastError).toBe('disabled via ANIMETOSHO_DISABLE=1');
    } finally {
      delete process.env.ANIMETOSHO_DISABLE;
    }
  });
});

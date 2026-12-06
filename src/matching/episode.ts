/**
 * Episode marker parsing for subtitle candidate matching.
 *
 * Ported from the reference handler with hardened boundary guards. The old
 * loose pattern (`s?0?(\d{1,2})\s*[xe]\s*0?(\d{1,3})`) matched resolutions
 * such as "1920x1080" and marked wrong episodes as EXACT. Here every marker
 * is extracted with an explicit boundary guard, then judged as a single
 * ordered list: an EXACT hit counts only when the target is the FIRST marker
 * (the release's own episode label). Any later marker means the release is a
 * batch named after another episode, which is a wrong-episode hard reject.
 *
 * Scoring contract (same as reference):
 *   2 = exact match   (target is the release's primary episode marker)
 *   1 = neutral       (no episode marker at all: movie, batch, unknown)
 *   0 = wrong episode (markers exist but the target is absent or not first)
 */

export type EpisodeMatchScore = 0 | 1 | 2;

export type EpisodeMarkerKind = 'season-episode' | 'x-format' | 'label' | 'dash';

export interface EpisodeMarker {
  kind: EpisodeMarkerKind;
  /** Marker as written in the release name. */
  raw: string;
  /** Canonical short label used in evidence/logs (`S01E08`, `EP08`, `dash:08`). */
  label: string;
  season: number | null;
  episode: number;
  /** Character offset in the haystack; ordering decides the first marker. */
  index: number;
}

export interface EpisodeDetection {
  score: EpisodeMatchScore;
  markers: EpisodeMarker[];
  /** Normalized marker labels in order, for logs and evidence files. */
  evidence: string[];
  reason: string;
  requestedSeason: number | null;
  requestedEpisode: number | null;
}

const episodeMarker = (
  kind: EpisodeMarkerKind,
  raw: string,
  season: number | null,
  episode: number,
  index: number,
): EpisodeMarker => ({
  kind,
  raw,
  label: season == null ? `E${String(episode).padStart(2, '0')}` : `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`,
  season,
  episode,
  index,
});

/**
 * Extract every episode marker from a release/file-name haystack.
 *
 * Supported shapes:
 *   S01E08 / s1e8 / S01.E08 / S01-E08 / S01E08E09 / S01E08-E09
 *   1x08 (with resolution + decimal guards so 1920x1080 and 5.1x264 fail)
 *   Episode 8 / EP08 / Ep. 8
 *   Title - 08 [1080p] (fansub dash form)
 *
 * Results are ordered by character position; callers rely on index 0 being
 * the release's primary marker.
 */
export function extractEpisodeMarkers(haystack: string): EpisodeMarker[] {
  const text = typeof haystack === 'string' ? haystack : '';
  if (!text) return [];

  const markers: EpisodeMarker[] = [];

  // SxxExx, with an optional trailing episode list (E09, -E09, E09E10).
  // No lookbehind: scene names attach the marker to the title ("ShowS01E08").
  const seasonEp = /s(\d{1,2})[\s._-]*e(\d{1,3})((?:[\s._-]*e\d{1,3})*)/gi;
  for (const m of text.matchAll(seasonEp)) {
    const season = Number(m[1] ?? '');
    const episode = Number(m[2] ?? '');
    if (!Number.isFinite(season) || !Number.isFinite(episode)) continue;
    const base = m.index ?? 0;
    markers.push(episodeMarker('season-episode', m[0], season, episode, base));

    const tail = m[3] ?? '';
    if (tail) {
      const tailStart = m[0].length - tail.length;
      for (const t of tail.matchAll(/e(\d{1,3})/gi)) {
        const ep = Number(t[1] ?? '');
        if (!Number.isFinite(ep)) continue;
        markers.push(
          episodeMarker('season-episode', t[0], season, ep, base + tailStart + (t.index ?? 0)),
        );
      }
    }
  }

  // 1x08. `(?<!\d)` kills 1920x1080; `(?<!\d\.)` kills the "1" in 5.1x264
  // while still allowing a dotted title boundary ("Show.1x08").
  const xFormat = /(?<!\d)(?<!\d\.)(\d{1,2})[\s._-]*x[\s._-]*(\d{1,3})(?!\d)/gi;
  for (const m of text.matchAll(xFormat)) {
    const season = Number(m[1] ?? '');
    const episode = Number(m[2] ?? '');
    if (!Number.isFinite(season) || !Number.isFinite(episode)) continue;
    markers.push(episodeMarker('x-format', m[0], season, episode, m.index ?? 0));
  }

  // Episode 8 / EP08 / Ep. 8. Four-digit values (years) never match.
  const label = /\b(?:episode|ep)\.?[\s._-]*0?(\d{1,3})(?!\d)/gi;
  for (const m of text.matchAll(label)) {
    const episode = Number(m[1] ?? '');
    if (!Number.isFinite(episode)) continue;
    markers.push(episodeMarker('label', m[0], null, episode, m.index ?? 0));
  }

  // Fansub dash form: "Title - 08 [1080p]" / "Title - 08.mkv" / "Title - 8".
  const dash = /\s+-\s+0?(\d{1,3})(?=\s*[\[(.]|\s*$)/gi;
  for (const m of text.matchAll(dash)) {
    const episode = Number(m[1] ?? '');
    if (!Number.isFinite(episode)) continue;
    markers.push(episodeMarker('dash', m[0], null, episode, m.index ?? 0));
  }

  markers.sort((a, b) => a.index - b.index);

  // Drop exact duplicates produced by overlapping patterns at the same spot.
  const seen = new Set<string>();
  return markers.filter((m) => {
    const key = `${m.index}:${m.season ?? '*'}:${m.episode}:${m.kind}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** True when a marker answers the requested season/episode pair. */
export function markerMatches(marker: EpisodeMarker, season: number, episode: number): boolean {
  if (marker.episode !== episode) return false;
  // Labels and fansub dashes carry no season; the reference treated the
  // episode number alone as decisive for those forms.
  if (marker.season == null) return true;
  return marker.season === season;
}

/**
 * Decide whether a release belongs to the requested episode.
 *
 * `haystack` should contain every identifying string (release name, file
 * name, title) so filename-only episode markers are not missed.
 */
export function detectEpisode(
  haystack: string,
  season: number | null | undefined,
  episode: number | null | undefined,
): EpisodeDetection {
  const requestedSeason = season == null ? null : season;
  const requestedEpisode = episode == null ? null : episode;
  const base = { requestedSeason, requestedEpisode };

  if (requestedSeason == null || requestedEpisode == null) {
    return { score: 1, markers: [], evidence: [], reason: 'no episode context requested', ...base };
  }

  const markers = extractEpisodeMarkers(haystack);
  const evidence = markers.map((m) => m.label);
  if (markers.length === 0) {
    return { score: 1, markers, evidence, reason: 'no episode marker in release name', ...base };
  }

  const first = markers[0]!;
  const exact = markers.find((m) => markerMatches(m, requestedSeason, requestedEpisode));

  if (!exact) {
    return {
      score: 0,
      markers,
      evidence,
      reason: `requested S${requestedSeason}E${requestedEpisode}; release markers [${evidence.join(', ')}] do not include it`,
      ...base,
    };
  }

  if (markers.length > 1 && !markerMatches(first, requestedSeason, requestedEpisode)) {
    return {
      score: 0,
      markers,
      evidence,
      reason: `requested S${requestedSeason}E${requestedEpisode}; release starts at ${first.label} (batch named after another episode)`,
      ...base,
    };
  }

  return {
    score: 2,
    markers,
    evidence,
    reason:
      markers.length > 1
        ? `exact target is first marker ${first.label} of [${evidence.join(', ')}]`
        : `exact marker ${first.label}`,
    ...base,
  };
}

/** Reference-compatible helper: score a release name + file name pair. */
export function episodeMatchScore(
  releaseName: string | null | undefined,
  fileName: string | null | undefined,
  season: number | null | undefined,
  episode: number | null | undefined,
): EpisodeMatchScore {
  const hay = `${releaseName ?? ''} ${fileName ?? ''}`.trim();
  return detectEpisode(hay, season, episode).score;
}

/** True when the release positively belongs to a DIFFERENT episode. */
export function isWrongEpisode(
  haystack: string,
  season: number | null | undefined,
  episode: number | null | undefined,
): boolean {
  return detectEpisode(haystack, season, episode).score === 0;
}

/** Detection result plus the reference's `verdict` field name. */
export interface EpisodeMatch extends EpisodeDetection {
  verdict: EpisodeMatchScore;
}

/**
 * Reference-compatible matcher: release name + file name → verdict with
 * evidence markers. Used by the evidence script and by later hops.
 */
export function matchEpisode(
  releaseName: string | null | undefined,
  fileName: string | null | undefined,
  season: number | null | undefined,
  episode: number | null | undefined,
): EpisodeMatch {
  const hay = `${releaseName ?? ''} ${fileName ?? ''}`.trim();
  const detection = detectEpisode(hay, season, episode);
  return { ...detection, verdict: detection.score };
}

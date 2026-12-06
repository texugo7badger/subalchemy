#!/usr/bin/env node
/**
 * extract-page-styles.mjs — dependency-free style extraction probe.
 *
 * Fetches a page, follows its linked stylesheets, and reports:
 *   - @font-face declarations and font-family usage
 *   - color tokens (custom properties + most frequent hex/rgb values)
 *   - spacing, border-radius and box-shadow declarations
 *   - "slop signals": Inter/system-ui defaults, flat zinc palettes,
 *     generic two-stop gradients.
 *
 * Prints a JSON object to stdout. Usage:
 *   node scripts/extract-page-styles.mjs [url] [--out evidence/ui.json]
 */

import { writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outPath = outIdx >= 0 ? args[outIdx + 1] : null;
const targets = args.filter((a, i) => a !== '--out' && i !== outIdx + 1);
if (targets.length === 0) {
  console.error('usage: node scripts/extract-page-styles.mjs <url> [--out file.json]');
  process.exit(2);
}
const baseUrl = targets[0];

const fetchText = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'SubAlchemy-style-probe/1.0' } });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.text();
};

const abs = (href, from) => {
  try {
    return new URL(href, from).toString();
  } catch {
    return null;
  }
};

function collectHtmlAssets(html, pageUrl) {
  const cssUrls = [];
  for (const m of html.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]*>/gi)) {
    const href = m[0].match(/href=["']([^"']+)["']/i)?.[1];
    const u = href && abs(href, pageUrl);
    if (u) cssUrls.push(u);
  }
  const inline = [];
  for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) inline.push(m[1]);
  const fontPreloads = [...html.matchAll(/<link[^>]+as=["']font["'][^>]*>/gi)].map((m) => m[0]);
  return { cssUrls, inline, fontPreloads };
}

/** Recursively resolve @import (depth-capped) so token files are included. */
async function gatherCss(cssUrls, inlineBlocks, pageUrl, depth = 0) {
  let text = inlineBlocks.join('\n');
  if (depth > 2) return text;
  for (const url of cssUrls) {
    try {
      const css = await fetchText(url);
      const imports = [...css.matchAll(/@import\s+(?:url\()?["']?([^"')\s]+)["']?\)?[^;]*;/gi)]
        .map((m) => abs(m[1], url))
        .filter(Boolean);
      text += `\n/* ${url} */\n` + css.replace(/@import[^;]+;/g, '');
      text += await gatherCss(imports, [], url, depth + 1);
    } catch (err) {
      text += `\n/* unreachable: ${url}: ${String(err).slice(0, 120)} */\n`;
    }
  }
  return text;
}

const SLOP = {
  inter: /font-family\s*:[^;}{]*\binter\b/i,
  systemUi: /font-family\s*:[^;}{]*\bsystem-ui\b/i,
  zinc: /#(18181b|27272a|3f3f46|52525b|71717a|a1a1aa|d4d4d8|e4e4e7|f4f4f5)\b/i,
  genericGradient: /linear-gradient\(\s*(to (top|bottom|left|right)|180deg)\s*,\s*#[0-9a-f]{3,6}\s*,\s*#[0-9a-f]{3,6}\s*\)/i,
};

function extract(css) {
  const fontFamilies = new Set();
  const fontFaces = [];
  const colors = {};
  const spacings = new Set();
  const radii = new Set();
  const shadows = new Set();

  for (const m of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
    const block = m[1];
    const fam = block.match(/font-family\s*:\s*["']?([^"';}]+)/i)?.[1]?.trim();
    const src = block.match(/src\s*:\s*([^;}]*)/i)?.[1]?.trim();
    const weight = block.match(/font-weight\s*:\s*([^;}]+)/i)?.[1]?.trim();
    const display = block.match(/font-display\s*:\s*([^;}]+)/i)?.[1]?.trim();
    fontFaces.push({ family: fam ?? null, weight: weight ?? null, display: display ?? null, src: src?.slice(0, 140) ?? null });
  }

  for (const m of css.matchAll(/font-family\s*:\s*([^;{}]+)/gi)) {
    m[1].split(',').forEach((f) => fontFamilies.add(f.trim().replace(/["']/g, '')));
  }
  for (const m of css.matchAll(/(#[0-9a-f]{3,8}\b|rgba?\([^)]+\))/gi)) {
    const v = m[1].toLowerCase();
    colors[v] = (colors[v] ?? 0) + 1;
  }
  for (const m of css.matchAll(/(?:^|[{;\s])(?:padding|margin)(?:-[\w-]+)?\s*:\s*([^;{}]+)/gi)) spacings.add(m[1].trim().slice(0, 60));
  for (const m of css.matchAll(/border-radius\s*:\s*([^;{}]+)/gi)) radii.add(m[1].trim().slice(0, 60));
  for (const m of css.matchAll(/box-shadow\s*:\s*([^;{}]+)/gi)) shadows.add(m[1].trim().slice(0, 100));

  const tokens = {};
  for (const m of css.matchAll(/--([\w-]+)\s*:\s*([^;}]+)/g)) tokens[`--${m[1]}`] = m[2].trim().slice(0, 90);

  const slopSignals = Object.fromEntries(
    Object.entries(SLOP).map(([k, re]) => [k, re.test(css)]),
  );

  return {
    fontFamilies: [...fontFamilies],
    fontFaces,
    tokens,
    topColors: Object.entries(colors).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([value, count]) => ({ value, count })),
    spacing: [...spacings].slice(0, 30),
    radii: [...radii].slice(0, 20),
    shadows: [...shadows].slice(0, 20),
    slopSignals,
  };
}

const html = await fetchText(baseUrl);
const { cssUrls, inline, fontPreloads } = collectHtmlAssets(html, baseUrl);
const css = await gatherCss(cssUrls, inline, baseUrl);
const report = {
  url: baseUrl,
  fetchedAt: new Date().toISOString(),
  htmlBytes: html.length,
  stylesheetUrls: cssUrls,
  fontPreloads,
  ...extract(css),
};

const json = JSON.stringify(report, null, 2);
console.log(json);
if (outPath) await writeFile(outPath, json + '\n', 'utf8');

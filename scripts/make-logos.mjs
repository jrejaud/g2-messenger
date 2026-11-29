#!/usr/bin/env node
// README platform tiles: each network's Simple Icons glyph in white on its brand colour, a rounded 128 px PNG that
// reads on GitHub light and dark. LinkedIn (not in Simple Icons) is a plain "in" tile; Beeper uses its own favicon.
// Needs Playwright's headless Chromium (or CHROME=<binary>) and ImageMagick.
// Usage: npm pack simple-icons (in a scratch dir, tar xzf), then
//   node scripts/make-logos.mjs <path to extracted package/>
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const pkg = process.argv[2];
if (!pkg) throw new Error('usage: make-logos.mjs <simple-icons package dir>');
const out = new URL('../docs/media/logos/', import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), 'logos-'));
const data = JSON.parse(readFileSync(join(pkg, 'data/simple-icons.json'), 'utf8'));
const hex = (slug) => (data.icons ?? data).find((i) => (i.slug ?? i.title.toLowerCase()) === slug)?.hex;
const CHROME = process.env.CHROME ?? execFileSync('bash', ['-c', 'ls -d ~/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | tail -1']).toString().trim();
const SLUGS = ['whatsapp', 'signal', 'imessage', 'instagram', 'messenger', 'line', 'googlemessages', 'x', 'discord', 'googlechat', 'bluesky', 'telegram'];

const tile = (name, fill, inner) => {
  // X is black: a grey outline keeps the tile visible on GitHub's dark background.
  const stroke = fill === '#000000' ? ' stroke="#555" stroke-width="3"' : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" style="display:block"><rect x="2" y="2" width="124" height="124" rx="28" fill="${fill}"${stroke}/>${inner}</svg>`;
  const f = join(tmp, `${name}.html`);
  writeFileSync(f, `<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  // Headless Chromium draws the SVG: ImageMagick's own SVG renderer chokes on compact icon paths.
  const args = ['--headless', '--no-sandbox', '--hide-scrollbars', '--default-background-color=00000000', '--window-size=128,128'];
  execFileSync(CHROME, [...args, `--screenshot=${join(out, `${name}.png`)}`, `file://${f}`], { stdio: 'ignore' });
};

for (const s of SLUGS) {
  const path = readFileSync(join(pkg, 'icons', `${s}.svg`), 'utf8').match(/<path d="([^"]+)"/)[1];
  tile(s, `#${hex(s)}`, `<g transform="translate(32 32) scale(2.6667)"><path d="${path}" fill="#fff"/></g>`);
}
tile('linkedin', '#0A66C2', '<text x="64" y="90" font-family="DejaVu Sans, Arial, sans-serif" font-weight="bold" font-size="72" fill="#fff" text-anchor="middle">in</text>');
execFileSync('convert', [join(out, 'src/beeper-favicon.png'), '-resize', '128x128', join(out, 'beeper.png')]);
console.log(`wrote ${SLUGS.length + 2} tiles to ${out}`);

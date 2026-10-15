/**
 * Rewrites the href of every <a data-dno-link="{slug}"> from the
 * DNO_PAGES_LIVE flag in assets/dno.js, so the links are plain crawlable HTML
 * and the flag stays in one place:
 *   false -> /dno/#{slug}   (anchor on the Find My DNO page)
 *   true  -> /dno/{slug}/   (per-DNO page)
 *
 * Run: node build/dno-links.mjs (part of npm run build:site)
 */
import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
await import(path.join(ROOT, 'assets', 'dno.js'));
const { dnoHref, DNOS } = globalThis.GS_DNO;

async function htmlFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await htmlFiles(full)));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

const TAG = /<a\b[^>]*\bdata-dno-link="([a-z]+)"[^>]*>/g;

for (const file of await htmlFiles(ROOT)) {
  const original = await readFile(file, 'utf8');
  const html = original.replace(TAG, (tag, slug) => {
    if (!DNOS[slug]) throw new Error(`${path.relative(ROOT, file)}: unknown data-dno-link "${slug}"`);
    return tag.replace(/\bhref="[^"]*"/, `href="${dnoHref(slug)}"`);
  });
  if (html !== original) {
    await writeFile(file, html);
    console.log(`dno links: ${path.relative(ROOT, file)}`);
  }
}

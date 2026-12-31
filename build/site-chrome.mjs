/**
 * Writes the shared site header and footer into every page, so navigation is
 * identical everywhere and changes in one place. Replaces the page's main
 * sticky <header> and its site <footer> (old or new markup). Pages with their
 * own minimal chrome (the installer-lead funnel, account-suspended) are left
 * alone.
 *
 * Icons are written as <iconify-icon> tags; inline-icons.mjs turns them into
 * the per-page sprite, so run this first.
 *
 * Run: node build/site-chrome.mjs
 */
import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SKIP = new Set(['account-suspended', 'installer-lead']);

const NAV = [
  ['/services/', 'Services'],
  ['/pricing/', 'Pricing'],
  ['/dno/', 'Find your DNO'],
  ['/blog/', 'Guides'],
  ['/about/', 'About'],
  ['/contact/', 'Contact'],
];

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

function urlFor(file) {
  const rel = path.relative(ROOT, path.dirname(file)).split(path.sep).join('/');
  return rel ? `/${rel}/` : '/';
}

function isCurrent(href, url) {
  return href === url || (href !== '/' && url.startsWith(href));
}

const LOGO = `<a href="/" class="flex items-center gap-2.5 shrink-0 rounded-lg" aria-label="GridSubmit home">
          <span class="w-8 h-8 rounded-[10px] bg-forest flex items-center justify-center"><iconify-icon icon="solar:bolt-linear" class="text-lime text-lg"></iconify-icon></span>
          <span class="font-display text-[22px] leading-none text-ink">GridSubmit</span>
        </a>`;

function header(url) {
  // On the application form itself, don't send people back to the form.
  const onForm = url === '/dno-project-submission/';
  const desktopLinks = NAV.map(([href, label]) => {
    const current = isCurrent(href, url);
    return `<a href="${href}" class="px-3 py-2 rounded-full text-[15px] transition-colors ${current ? 'text-ink bg-sand' : 'text-muted hover:text-ink hover:bg-sand/70'}"${current ? ' aria-current="page"' : ''}>${label}</a>`;
  }).join('\n          ');
  const mobileLinks = NAV.map(([href, label]) => {
    const current = isCurrent(href, url);
    return `<a href="${href}" class="flex items-center justify-between py-3.5 border-b border-line text-lg ${current ? 'text-ink' : 'text-ink/80'}"${current ? ' aria-current="page"' : ''}>${label}<iconify-icon icon="solar:alt-arrow-right-linear" class="text-muted"></iconify-icon></a>`;
  }).join('\n            ');

  return `<header data-site-header class="sticky top-0 z-50 bg-canvas/85 backdrop-blur-md border-b border-line">
      <nav class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4" aria-label="Main">
        ${LOGO}
        <div class="hidden lg:flex items-center gap-1">
          ${desktopLinks}
        </div>
        <div class="flex items-center gap-2">
          ${onForm
            ? '<a href="/contact/" class="hidden sm:inline-flex btn btn-sm btn-ghost">Questions? Contact us</a>'
            : `<a href="/dno-letter/" class="hidden xl:inline-flex btn btn-sm btn-ghost">Homeowner? Get your DNO letter</a>
          <a href="/dno-project-submission/" class="hidden sm:inline-flex btn btn-sm btn-primary">Submit an application</a>`}
          <button type="button" data-menu-toggle aria-label="Open menu" aria-controls="mobile-menu" aria-expanded="false" class="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-full border border-line bg-white/60 text-ink">
            <iconify-icon icon="solar:hamburger-menu-linear" class="text-xl" data-menu-open="1"></iconify-icon>
            <svg class="hidden w-5 h-5" data-menu-close="1" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </div>
      </nav>
      <div id="mobile-menu" class="hidden lg:hidden border-t border-line bg-canvas h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 pt-2 pb-8">
          <nav aria-label="Mobile">
            ${mobileLinks}
          </nav>
          <div class="grid sm:grid-cols-2 gap-3 mt-6">
            <a href="/dno-project-submission/" class="rounded-2xl bg-forest text-canvas p-5 block">
              <span class="eyebrow !text-canvas/60">For installers</span>
              <span class="block font-display text-2xl mt-1">Submit an application</span>
              <span class="block text-sm text-canvas/70 mt-1">We prepare, submit and chase it.</span>
            </a>
            <a href="/dno-letter/" class="rounded-2xl bg-lime text-ink p-5 block">
              <span class="eyebrow !text-ink/60">For homeowners</span>
              <span class="block font-display text-2xl mt-1">Get your DNO letter</span>
              <span class="block text-sm text-ink/70 mt-1">Missing paperwork from your installer?</span>
            </a>
          </div>
          <p class="text-sm text-muted mt-6">Questions? <a href="mailto:submit@gridsubmit.co.uk" class="underline underline-offset-4">submit@gridsubmit.co.uk</a></p>
        </div>
      </div>
      <script>
        (function () {
          var btn = document.currentScript.parentElement.querySelector('[data-menu-toggle]');
          var menu = document.getElementById('mobile-menu');
          if (!btn || !menu) return;
          function set(open) {
            menu.classList.toggle('hidden', !open);
            btn.setAttribute('aria-expanded', String(open));
            btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
            btn.querySelector('[data-menu-open]').classList.toggle('hidden', open);
            btn.querySelector('[data-menu-close]').classList.toggle('hidden', !open);
            document.documentElement.style.overflow = open ? 'hidden' : '';
          }
          btn.addEventListener('click', function () { set(menu.classList.contains('hidden')); });
          document.addEventListener('keydown', function (e) { if (e.key === 'Escape') set(false); });
          window.matchMedia('(min-width: 1024px)').addEventListener('change', function (m) { if (m.matches) set(false); });
        })();
      </script>
    </header>`;
}

const FOOTER_COLS = [
  ['Services', [
    ['/services/', 'All services'],
    ['/dno-application-support/', 'DNO application support'],
    ['/solar-dno-application/', 'Solar DNO applications'],
    ['/g99-application/', 'G99 applications'],
    ['/g98-notification/', 'G98 notifications'],
    ['/pricing/', 'Pricing'],
  ]],
  ['Homeowners', [
    ['/dno/', 'Find your DNO'],
    ['/dno-letter/', 'Get your DNO letter'],
    ['/blog/what-is-an-export-number-solar/', 'Export numbers explained'],
    ['/blog/connecting-solar-panels-to-the-grid/', 'Connecting solar to the grid'],
  ]],
  ['Company', [
    ['/about/', 'About'],
    ['/blog/', 'Guides'],
    ['/contact/', 'Contact'],
    ['/privacy/', 'Privacy policy'],
    ['/terms/', 'Terms'],
  ]],
];

function footer() {
  const cols = FOOTER_COLS.map(([title, links]) => `<div>
            <h3 class="eyebrow !text-canvas/50 mb-4">${title}</h3>
            <ul class="space-y-2.5">
              ${links.map(([href, label]) => `<li><a href="${href}" class="text-canvas/80 hover:text-canvas transition-colors">${label}</a></li>`).join('\n              ')}
            </ul>
          </div>`).join('\n          ');

  return `<footer data-site-footer class="band-dark mt-auto">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 md:pt-20 pb-10">
        <div class="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-8 pb-12 md:pb-16 border-b border-canvas/10">
          <p class="font-display text-4xl md:text-5xl leading-[1.1] max-w-xl">Grid connections, <span class="text-lime">handled.</span></p>
          <div class="flex flex-wrap gap-3">
            <a href="/dno-project-submission/" class="btn btn-lg btn-lime">Submit an application<iconify-icon icon="solar:arrow-right-linear"></iconify-icon></a>
            <a href="/contact/" class="btn btn-lg btn-ondark">Talk to us</a>
          </div>
        </div>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-10 py-12">
          <div class="col-span-2 md:col-span-1">
            <a href="/" class="flex items-center gap-2.5 mb-4" aria-label="GridSubmit home">
              <span class="w-8 h-8 rounded-[10px] bg-lime flex items-center justify-center"><iconify-icon icon="solar:bolt-linear" class="text-forest text-lg"></iconify-icon></span>
              <span class="font-display text-[22px] leading-none">GridSubmit</span>
            </a>
            <p class="text-canvas/70 text-[15px] leading-relaxed max-w-xs">The UK's specialist DNO application service for solar installers and homeowners.</p>
            <p class="mt-4"><a href="mailto:submit@gridsubmit.co.uk" class="text-canvas/80 hover:text-canvas underline underline-offset-4 decoration-canvas/30">submit@gridsubmit.co.uk</a></p>
            <address class="not-italic text-sm text-canvas/50 mt-3 leading-relaxed">Flat 15, Heather Court, Mountain Ash Close<br>Southampton, SO18 5SJ</address>
          </div>
          ${cols}
        </div>
        <div class="pt-8 border-t border-canvas/10 flex flex-col sm:flex-row justify-between gap-3 text-sm text-canvas/50">
          <p>&copy; <span data-current-year>${new Date().getFullYear()}</span> GridSubmit. All rights reserved.</p>
          <p>Applications to every UK distribution network operator.</p>
        </div>
      </div>
      <script>document.querySelectorAll('[data-current-year]').forEach(function (el) { el.textContent = String(new Date().getFullYear()); });</script>
    </footer>`;
}

const HEADER_RE = /<header (?:data-site-header |class="sticky top-0)[\s\S]*?<\/header>/;
const FOOTER_RE = /<footer (?:data-site-footer |class="border-t-2 border-black)[\s\S]*?<\/footer>/;

for (const file of await htmlFiles(ROOT)) {
  const rel = path.relative(ROOT, file);
  if (SKIP.has(rel.split(path.sep)[0])) continue;
  const original = await readFile(file, 'utf8');
  const url = urlFor(file);
  let html = original;
  if (HEADER_RE.test(html)) html = html.replace(HEADER_RE, header(url));
  if (FOOTER_RE.test(html)) html = html.replace(FOOTER_RE, footer());
  if (html !== original) {
    await writeFile(file, html);
    console.log(`chrome: ${rel}`);
  }
}

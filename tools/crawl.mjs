import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ORIGIN = 'https://www.podologoszaragoza.com';
const OUT = path.resolve('site');

const PAGES = [
  '/',
  '/quienes-somos/',
  '/contacta/',
  '/podologia-en-zaragoza/',
  '/estudio-biomecanico-de-la-pisada-y-plantillas-personalizadas/',
  '/cirugia-de-una-encarnada-y-partes-blandas/',
  '/reconstruccion-estetica-de-la-una-distrofica/',
  '/podologia-infantil/',
  '/aviso-legal/',
  '/politica-de-cookies/',
];
// Saved verbatim (sitemaps must keep absolute URLs).
const EXTRAS = ['/robots.txt', '/favicon.ico', '/sitemap.xml', '/sitemap-misc.xml', '/sitemap-pt-page-2019-01.xml'];

// Previous hosting/domain leftovers still referenced in markup (og:image on the
// old dev server; fonts and slider assets on the pre-rename domain podofit.es).
const OLD_HOST_RE = /https?:\/\/(?:clients\.29qbits\.com\/podofit|www\.podofit\.es)/g;

const downloaded = new Set();
const failures = [];

function localPathFor(urlPath) {
  let p = decodeURIComponent(urlPath.split(/[?#]/)[0]);
  if (p.endsWith('/')) p += 'index.html';
  return path.join(OUT, ...p.split('/').filter(Boolean));
}

async function fetchBuf(urlPath) {
  const res = await fetch(ORIGIN + urlPath, { redirect: 'follow' });
  if (!res.ok) { failures.push(`${urlPath} -> HTTP ${res.status}`); return null; }
  return Buffer.from(await res.arrayBuffer());
}

async function save(urlPath, data) {
  const file = localPathFor(urlPath);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
}

// Same-host file references (has a dot in the last path segment => asset, not page).
function extractAssetPaths(text) {
  const out = new Set();
  const re = /https?:\/\/www\.podologoszaragoza\.com(\/[^"'\s\\)<>]*)/g;
  for (const m of text.matchAll(re)) {
    const p = m[1].split(/[?#]/)[0].replace(/&#?\w+;.*$/, '');
    const last = p.split('/').pop();
    // Skip backend endpoints whose references are removed by cleanup anyway.
    if (last === 'xmlrpc.php' || last === 'wlwmanifest.xml') continue;
    if (last && last.includes('.')) out.add(p);
  }
  return [...out];
}

// url(...) and @import refs inside CSS, resolved against the CSS file's path.
function extractCssRefs(cssText, cssPath) {
  const out = new Set();
  const re = /url\(\s*['"]?([^'")]+)['"]?\s*\)|@import\s+['"]([^'"]+)['"]/g;
  for (const m of cssText.matchAll(re)) {
    let ref = (m[1] || m[2] || '').trim();
    if (!ref || ref.startsWith('data:') || ref.startsWith('#') || ref.startsWith('//')) continue;
    if (/^https?:/.test(ref)) {
      if (!ref.startsWith(ORIGIN)) continue;
      ref = ref.slice(ORIGIN.length);
    } else if (!ref.startsWith('/')) {
      ref = new URL(ref, 'https://x' + cssPath).pathname;
    }
    out.add(ref.split(/[?#]/)[0]);
  }
  return [...out];
}

// Root-relativize our host; keep canonical/og absolute.
function rewrite(text) {
  return text
    .replace(/https?:\\\/\\\/www\.podologoszaragoza\.com/g, '')   // JSON-escaped URLs in inline scripts
    .replace(/https?:\/\/www\.podologoszaragoza\.com/g, '')
    .replace(/(<link rel="canonical" href=")(\/[^"]*)/g, `$1${ORIGIN}$2`)
    .replace(/(<meta property="og:(?:url|image)" content=")(\/[^"]*)/g, `$1${ORIGIN}$2`);
}

function enqueueAssets(text, queue) {
  const flat = text.replace(/\\\//g, '/'); // un-escape JSON URLs so extraction sees them
  for (const a of extractAssetPaths(flat)) {
    if (!downloaded.has(a)) { downloaded.add(a); queue.push(a); }
  }
}

async function main() {
  const assetQueue = [];

  for (const p of PAGES) {
    const buf = await fetchBuf(p);
    if (!buf) continue;
    const html = buf.toString('utf8').replace(OLD_HOST_RE, ORIGIN);
    enqueueAssets(html, assetQueue);
    await save(p, rewrite(html));
    console.log('page ', p);
  }

  for (const p of EXTRAS) {
    const buf = await fetchBuf(p);
    if (buf) { await save(p, buf); console.log('extra', p); }
  }

  const res404 = await fetch(ORIGIN + '/esta-pagina-no-existe-para-el-404/');
  if (res404.status === 404) {
    const html = (await res404.text()).replace(OLD_HOST_RE, ORIGIN);
    enqueueAssets(html, assetQueue);
    await mkdir(OUT, { recursive: true });
    await writeFile(path.join(OUT, '404.html'), rewrite(html));
    console.log('page  /404.html');
  } else {
    failures.push(`404 probe returned HTTP ${res404.status}, expected 404`);
  }

  while (assetQueue.length) {
    const a = assetQueue.shift();
    const buf = await fetchBuf(a);
    if (!buf) continue;
    if (a.split(/[?#]/)[0].endsWith('.css')) {
      const css = buf.toString('utf8');
      for (const r of extractCssRefs(css, a)) {
        if (!downloaded.has(r)) { downloaded.add(r); assetQueue.push(r); }
      }
      await save(a, rewrite(css));
    } else {
      await save(a, buf);
    }
    console.log('asset', a);
  }

  if (failures.length) {
    console.log('\nFAILURES:');
    for (const f of failures) console.log('  ' + f);
  }
  console.log(`\nDone. ${downloaded.size} assets, ${failures.length} failures.`);
  if (failures.length) process.exitCode = 1;
}

main();

# WordPress → Static (podologoszaragoza.com) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mirror the live WordPress site `https://www.podologoszaragoza.com/` into `site/`, strip its dynamic/WordPress-backend features, and deploy to GitHub Pages under the same custom domain.

**Architecture:** Three small dependency-free Node scripts in `tools/` (crawl → cleanup → check-links) produce and validate a static copy in `site/`. `site/` is committed as the source of truth and published by a GitHub Actions Pages workflow. DNS switchover is a documented manual step for the user.

**Tech Stack:** Node ≥18 (global `fetch`, ESM), GitHub CLI (`gh`), GitHub Actions (`actions/deploy-pages`).

## Global Constraints

- Repo root: `C:\DATA\Development\Web\Podofit\STATIC` (already a git repo, branch `main`). All commands run from repo root.
- Live origin: `https://www.podologoszaragoza.com` — URL paths must be preserved exactly (folder-style, `/<slug>/index.html`).
- No npm dependencies; Node built-ins only. No wget/httrack (not installed).
- Remove: header search widget (`div.w-search.ush_search_1`), Contact Form 7 form + assets, wp-json/xmlrpc/feed/emoji/generator/shortlink/oembed head tags.
- Keep: cookie banner, Slider Revolution, all content, canonical/og tags (re-absolutized to `https://www.podologoszaragoza.com`).
- Old dev host `https://clients.29qbits.com/podofit` (appears in og:image) must be normalized to the real origin before extraction/rewriting.
- External hosts (fonts.googleapis.com, s.w.org images) other than the two above: leave references untouched.
- Never touch MX/email DNS records — only web A/CNAME records (documented, user executes).
- Windows/PowerShell environment; scripts must not assume POSIX paths.

---

### Task 1: Crawler (`tools/crawl.mjs`) → populated `site/`

**Files:**
- Create: `tools/crawl.mjs`
- Create (output): `site/**` (10 pages, assets, robots.txt, sitemaps, favicon, 404.html)

**Interfaces:**
- Produces: `site/` tree with root-relative asset URLs in HTML/CSS; absolute canonical/og:url/og:image; query strings stripped from saved asset filenames (requests like `/style.css?ver=5.6` are served the query-less file by GH Pages).
- Consumed by: Task 2 (cleanup mutates `site/**/*.html`), Task 3 (link check reads `site/`).

- [ ] **Step 1: Write `tools/crawl.mjs`**

```js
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

const OLD_HOST_RE = /https?:\/\/clients\.29qbits\.com\/podofit/g;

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
```

- [ ] **Step 2: Run the crawler**

Run (from repo root): `node tools/crawl.mjs`
Expected: `page` lines for all 10 pages + `/404.html`, `extra` lines for robots/sitemaps/favicon, dozens of `asset` lines (theme CSS/JS, uploads, fonts), final line `Done. N assets, 0 failures.` Non-fatal: favicon.ico or robots.txt may 404 on some WP installs — if so, note it and continue (drop from EXTRAS).

- [ ] **Step 3: Spot-check output**

Run: `Get-ChildItem site | Select-Object Name` and `Get-Content site\contacta\index.html -TotalCount 30`
Expected: folders per page slug + `index.html`, `404.html`, `wp-content/`, `wp-includes/`; HTML references like `href="/wp-content/..."` (root-relative), canonical still absolute.

- [ ] **Step 4: Commit**

```powershell
git add tools/crawl.mjs site
git commit -m "feat: mirror live site into site/ via tools/crawl.mjs"
```

---

### Task 2: Cleanup (`tools/cleanup.mjs`) — strip dynamic/WP-backend markup

**Files:**
- Create: `tools/cleanup.mjs`
- Modify (output): `site/**/*.html`, `site/404.html`

**Interfaces:**
- Consumes: `site/**/*.html` from Task 1 (root-relative URLs already applied).
- Produces: HTML with no search widget, no CF7 form/assets, no wp-json/xmlrpc/feed/emoji/generator/shortlink/oembed references. Verified by Task 3 greps.

- [ ] **Step 1: Write `tools/cleanup.mjs`**

```js
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SITE = path.resolve('site');

const REMOVALS = [
  // Header search widget: <div class="w-search ush_search_1 ..."> ... </form></div></div>
  [/<div class="w-search ush_search_1[\s\S]*?<\/form><\/div><\/div>/g, 'search widget'],
  // Contact Form 7 block: <div role="form" class="wpcf7" ...> ... </form></div>
  [/<div role="form" class="wpcf7"[\s\S]*?<\/form>\s*<\/div>/g, 'cf7 form'],
  [/<link[^>]*contact-form-7[^>]*>\s*/g, 'cf7 css'],
  [/<script[^>]*contact-form-7[^>]*><\/script>\s*/g, 'cf7 js'],
  [/<script[^>]*>[^<]*var wpcf7 = [\s\S]*?<\/script>\s*/g, 'cf7 inline settings'],
  // WordPress head cruft
  [/<link rel="alternate" type="application\/rss\+xml"[^>]*\/>\s*/g, 'rss feed link'],
  [/<link rel="https:\/\/api\.w\.org\/"[^>]*\/>/g, 'wp-json api link'],
  [/<link rel="alternate" type="application\/json"[^>]*\/>/g, 'wp-json page link'],
  [/<link rel="EditURI"[^>]*\/>/g, 'xmlrpc rsd'],
  [/<link rel='shortlink'[^>]*\/>\s*/g, 'shortlink'],
  [/<link rel="alternate" type="application\/json\+oembed"[^>]*\/>\s*/g, 'oembed json'],
  [/<link rel="alternate" type="text\/xml\+oembed"[^>]*\/>\s*/g, 'oembed xml'],
  [/<meta name="generator"[^>]*\/?>\s*/g, 'generator meta'],
  [/<link rel='dns-prefetch' href='\/\/s\.w\.org'[^>]*\/>\s*/g, 'emoji dns-prefetch'],
  [/<script[^>]*>\s*window\._wpemojiSettings[\s\S]*?<\/script>\s*/g, 'emoji script'],
  [/<style[^>]*>\s*img\.wp-smiley[\s\S]*?<\/style>\s*/g, 'emoji style'],
];

async function* htmlFiles(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith('.html')) yield p;
  }
}

let modified = 0;
for await (const file of htmlFiles(SITE)) {
  let html = await readFile(file, 'utf8');
  const before = html.length;
  const hits = [];
  for (const [re, label] of REMOVALS) {
    if (re.test(html)) { html = html.replace(re, ''); hits.push(label); }
    re.lastIndex = 0;
  }
  if (html.length !== before) {
    await writeFile(file, html);
    modified++;
    console.log(`${path.relative(SITE, file)}: -${before - html.length} bytes (${hits.join(', ')})`);
  }
}
console.log(`Done. ${modified} files modified.`);
```

- [ ] **Step 2: Run cleanup**

Run: `node tools/cleanup.mjs`
Expected: one line per HTML file (11 files: 10 pages + 404.html), each listing at least `search widget, rss feed link, wp-json api link, ...`; `contacta/index.html` additionally lists `cf7 form, cf7 css, cf7 js, cf7 inline settings`. Final: `Done. 11 files modified.`

- [ ] **Step 3: Verify no dead-backend references remain**

Run:
```powershell
Get-ChildItem site -Recurse -Filter *.html | Select-String -Pattern 'wp-json|xmlrpc|wpcf7|w-search|/feed/' -List
```
Expected: no output. If `w-search` still matches, the widget markup differs on some page — inspect that page, adjust the search-widget regex, re-run from Task 1 Step 2 (re-crawl restores pristine HTML) then cleanup again.

- [ ] **Step 4: Commit**

```powershell
git add tools/cleanup.mjs site
git commit -m "feat: strip search widget, CF7 form and WP backend references"
```

---

### Task 3: Link checker (`tools/check-links.mjs`) — every local reference resolves

**Files:**
- Create: `tools/check-links.mjs`

**Interfaces:**
- Consumes: `site/` from Tasks 1–2.
- Produces: exit code 0 + `OK` when every local href/src/srcset/url() target exists in `site/`; otherwise lists `<file>: <missing ref>` lines and exits 1.

- [ ] **Step 1: Write `tools/check-links.mjs`**

```js
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const SITE = path.resolve('site');
const problems = [];

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

function refsFrom(text, isCss) {
  const out = [];
  if (isCss) {
    for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) out.push(m[1]);
  } else {
    for (const m of text.matchAll(/(?:href|src)=["']([^"']+)["']/g)) out.push(m[1]);
    for (const m of text.matchAll(/srcset=["']([^"']+)["']/g))
      for (const part of m[1].split(',')) out.push(part.trim().split(/\s+/)[0]);
  }
  return out;
}

const SKIP = /^(https?:|\/\/|mailto:|tel:|data:|javascript:|#|$)/;

for await (const file of walk(SITE)) {
  const isCss = file.endsWith('.css');
  if (!isCss && !file.endsWith('.html')) continue;
  const text = await readFile(file, 'utf8');
  for (const raw of refsFrom(text, isCss)) {
    const ref = raw.trim();
    if (SKIP.test(ref)) continue;
    const clean = decodeURIComponent(ref.split(/[?#]/)[0]);
    if (!clean) continue;
    const target = clean.startsWith('/')
      ? path.join(SITE, clean)
      : path.resolve(path.dirname(file), clean);
    const ok = clean.endsWith('/')
      ? existsSync(path.join(target, 'index.html'))
      : existsSync(target) || existsSync(path.join(target, 'index.html'));
    if (!ok) problems.push(`${path.relative(SITE, file)}: ${ref}`);
  }
}

if (problems.length) {
  console.log('MISSING TARGETS:');
  for (const p of [...new Set(problems)]) console.log('  ' + p);
  process.exitCode = 1;
} else {
  console.log('OK — all local references resolve.');
}
```

- [ ] **Step 2: Run it**

Run: `node tools/check-links.mjs`
Expected: `OK — all local references resolve.` If targets are missing (e.g. an image referenced only from inline JS with relative path), download each missing file manually into place:
```powershell
Invoke-WebRequest -Uri "https://www.podologoszaragoza.com/<missing-path>" -OutFile "site\<missing-path>"
```
then re-run until OK. If a missing ref is generated dynamically by JS and doesn't exist on the live site either (404 there too), document it as pre-existing breakage and move on.

- [ ] **Step 3: Commit**

```powershell
git add tools/check-links.mjs site
git commit -m "feat: add link checker; all local references resolve"
```

---

### Task 4: Browser verification of the local static site

**Files:** none (verification only)

**Interfaces:**
- Consumes: `site/` (final content), `npx serve`.
- Produces: evidence the static site works — gate for deployment.

- [ ] **Step 1: Serve locally**

Run in background: `npx --yes serve site -l 3999`
Expected: `Serving! ... http://localhost:3999`

- [ ] **Step 2: Walk all pages in a browser**

Open `http://localhost:3999/` (Claude-in-Chrome tools or manually). For every one of the 10 pages:
- page renders with styling, images, header/footer (homepage: Slider Revolution slider animates);
- no search icon in the header;
- `/contacta/` shows phone/email/address but no form;
- browser console: no failed (404) requests, no requests to `podologoszaragoza.com` or `29qbits.com`;
- cookie banner appears and can be accepted.

Expected: all pass. Any failed asset request → add it via Task 3 Step 2's manual download, commit, re-check.

- [ ] **Step 3: Stop the server, commit any fixes**

```powershell
git add -A
git commit -m "fix: assets found during browser verification" # only if changes exist
```

---

### Task 5: GitHub repo, Pages workflow, custom domain

**Files:**
- Create: `.github/workflows/deploy.yml`
- Create: `.gitignore`

**Interfaces:**
- Consumes: verified `site/`, authenticated `gh` CLI.
- Produces: public repo `podologoszaragoza-static` with Pages enabled (workflow build), custom domain `www.podologoszaragoza.com` configured, successful deploy run.

- [ ] **Step 1: Write `.gitignore`**

```gitignore
node_modules/
```

- [ ] **Step 2: Write `.github/workflows/deploy.yml`**

```yaml
name: Deploy static site to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: site
      - id: deployment
        uses: actions/deploy-pages@v4
```

- [ ] **Step 3: Commit**

```powershell
git add .gitignore .github
git commit -m "feat: GitHub Pages deploy workflow"
```

- [ ] **Step 4: Create the repo and enable Pages (workflow build)**

Run:
```powershell
gh auth status
gh repo create podologoszaragoza-static --public --source . --remote origin
gh api -X POST repos/{owner}/podologoszaragoza-static/pages -f build_type=workflow
```
(`{owner}` is resolved by gh automatically.)
Expected: repo URL printed; Pages API returns JSON with `"build_type": "workflow"`. Note: repo must be **public** — GitHub Free doesn't allow Pages on private repos. The content is already public (it's a live website); confirm with user only if they object to the *repo* being public.

- [ ] **Step 5: Push and watch the deploy**

Run:
```powershell
git push -u origin main
gh run watch --repo "$(gh repo view --json nameWithOwner -q .nameWithOwner)" --exit-status
```
Expected: workflow `Deploy static site to GitHub Pages` completes successfully.

- [ ] **Step 6: Set the custom domain and verify the Pages URL**

Run:
```powershell
gh api -X PUT repos/{owner}/podologoszaragoza-static/pages -f cname=www.podologoszaragoza.com
gh api repos/{owner}/podologoszaragoza-static/pages
```
Expected: response shows `"cname": "www.podologoszaragoza.com"`. The site is now live at `https://<owner>.github.io/podologoszaragoza-static/` → redirects to the custom domain (which still points to the old host until DNS changes — that's expected). HTTPS cert for the custom domain provisions automatically after DNS switches.

---

### Task 6: DNS switchover instructions for the user

**Files:**
- Create: `DNS-CHANGES.md`

**Interfaces:**
- Consumes: GitHub username from `gh api user -q .login`.
- Produces: the user-facing runbook; final deliverable.

- [ ] **Step 1: Write `DNS-CHANGES.md`** (replace `<OWNER>` with the actual gh username)

```markdown
# DNS switchover — podologoszaragoza.com → GitHub Pages

At your domain registrar's DNS panel, change ONLY these records.
⚠️ Do NOT touch MX or TXT records — they handle the domain's email.

## 1. www subdomain
- Type: CNAME | Host: www | Value: <OWNER>.github.io

## 2. Apex domain (podologoszaragoza.com without www)
Replace existing A record(s) with GitHub Pages' four:
- 185.199.108.153
- 185.199.109.153
- 185.199.110.153
- 185.199.111.153

(Optional IPv6 AAAA: 2606:50c0:8000::153, :8001::153, :8002::153, :8003::153)

## 3. Verify (up to 24 h for DNS propagation, usually minutes)
- `nslookup www.podologoszaragoza.com` → shows github.io / 185.199.x.x
- Open https://www.podologoszaragoza.com — check the response header
  `server: GitHub.com` (browser dev tools → Network).
- In the repo: Settings → Pages → wait for the certificate, then tick
  **Enforce HTTPS**.

## 4. Retire WordPress (only after step 3 passes)
- Cancel/stop the old web hosting for the site.
- Local Docker: `docker compose down` in C:\DATA\Development\Web\Podofit
  (keep the DB volume backup for a while, just in case).
- Keep the domain registration + email service — only web hosting dies.
```

- [ ] **Step 2: Commit and push**

```powershell
git add DNS-CHANGES.md
git commit -m "docs: DNS switchover runbook"
git push
```

- [ ] **Step 3: Hand off to user**

Tell the user: deployment is live on GitHub's side; the remaining action is theirs — apply `DNS-CHANGES.md` at the registrar, then confirm, then retire hosting/Docker.

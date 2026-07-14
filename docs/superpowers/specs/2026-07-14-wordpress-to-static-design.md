# WordPress → Static Site Conversion: podologoszaragoza.com

**Date:** 2026-07-14
**Status:** Approved

## Goal

Convert the live WordPress site at `https://www.podologoszaragoza.com/` into a fully
static site hosted on GitHub Pages under the same domain, then retire WordPress
(Docker containers and hosting) entirely. One-time conversion; the static files in
this repo become the source of truth for future edits.

## Site inventory

- Homepage + 9 pages (from sitemap): quienes-somos, contacta, podologia-en-zaragoza,
  estudio-biomecanico-de-la-pisada-y-plantillas-personalizadas,
  cirugia-de-una-encarnada-y-partes-blandas,
  reconstruccion-estetica-de-la-una-distrofica, podologia-infantil,
  aviso-legal, politica-de-cookies.
- No comments, no e-commerce, no external embeds.
- Theme: Impreza (UpSolution), with WPBakery Page Builder and Slider Revolution —
  all client-side at render time, work statically.
- Dynamic feature 1: header search box (`div.w-search.ush_search_1` widget) →
  **removed** (10-page site, navigation suffices).
- Dynamic feature 2: Contact Form 7 form on `/contacta/` (posts to the WP REST
  API, dead after retirement) → **removed; page keeps phone, email and address**
  (user decision 2026-07-14). CF7 scripts/styles also stripped.
- Cookie banner is client-side JS → kept as-is.

## Approach

Mirror-crawl the live site (approach chosen over Simply Static plugin and SSG
rebuild): exact copy, no WP admin access needed, least effort for a frozen
brochure site.

### 1. Mirror

Recursive crawl of the live site into `site/` in this repo. Preserve URL structure
as folder-style paths (`/contacta/index.html`) so all URLs remain identical (SEO
intact). Also capture: assets referenced only from CSS (fonts, background images),
`robots.txt`, favicon, and the 404 page as `404.html`.

### 2. Cleanup

- Remove header search box markup.
- Strip dead-backend references: `wp-json` REST links, `xmlrpc.php`, RSS/feed
  links, WP emoji script, generator meta tags.
- Rewrite remaining absolute `podologoszaragoza.com` asset URLs to root-relative.

### 3. Verification

Serve locally over HTTP; click through all 10 pages; browser console must show no
failed requests and no requests to the old backend.

## Deployment

- GitHub repo; GitHub Pages deployed from the `site/` folder via the standard
  `actions/deploy-pages` workflow (repo root/`docs` publishing would also expose
  this spec). `CNAME` file in `site/` containing `www.podologoszaragoza.com`.
  HTTPS auto-provisioned by GitHub.

### DNS switchover (user's registrar)

- `www` CNAME → `<github-user>.github.io`
- apex `podologoszaragoza.com` → GitHub Pages A records (185.199.108–111.153)
- **Do not touch MX records** — the domain also handles email.
- Retire WordPress hosting only after DNS propagates and the new site is verified.

## Constraints / non-goals

- GH Pages has no server-side redirects — acceptable, all URLs preserved.
- No client-side search replacement (explicitly decided against).
- No SSG rebuild; exported theme HTML is edited directly for future changes.

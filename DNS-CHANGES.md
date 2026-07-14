# DNS switchover — podologoszaragoza.com → GitHub Pages

At your domain registrar's DNS panel, change ONLY these records.
⚠️ Do NOT touch MX or TXT records — they handle the domain's email.

## 1. www subdomain

| Type  | Host | Value            |
|-------|------|------------------|
| CNAME | www  | `wjax.github.io` |

(Replace any existing A/CNAME record for `www`.)

## 2. Apex domain (podologoszaragoza.com without www)

Replace the existing A record(s) with GitHub Pages' four:

- `185.199.108.153`
- `185.199.109.153`
- `185.199.110.153`
- `185.199.111.153`

Optional IPv6 (AAAA): `2606:50c0:8000::153`, `2606:50c0:8001::153`,
`2606:50c0:8002::153`, `2606:50c0:8003::153`

## 3. Verify (DNS can take up to 24 h, usually minutes)

- `nslookup www.podologoszaragoza.com` → should show `wjax.github.io` / `185.199.x.x`
- Open https://www.podologoszaragoza.com — in browser dev tools → Network,
  the response header should say `server: GitHub.com`.
- In the repo (https://github.com/wjax/podologoszaragoza-static):
  Settings → Pages → wait until the TLS certificate is issued, then tick
  **Enforce HTTPS**.

## 4. Retire WordPress (only after step 3 passes)

- Cancel/stop the old web hosting for the site.
- Local Docker: `docker compose down` in `C:\DATA\Development\Web\Podofit`
  (keep a backup of the DB volume for a while, just in case).
- Keep the domain registration and email service — only the web hosting dies.

## Future edits

The static files in `site/` are now the source of truth. Edit the HTML,
run `node tools/check-links.mjs`, commit and push — the GitHub Actions
workflow redeploys automatically.

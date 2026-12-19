# Getting Started

## Run it locally

Nothing to install — the playground is static files plus a vendored engine:

```bash
git clone https://github.com/chambtai-sys/Klomn.com.git
cd Klomn.com
npm run serve        # http://localhost:8000/
# alternatives: python3 -m http.server 8000
npm test             # node:test suite
```

Opening `index.html` via `file://` will not work: browsers block ES
module imports from disk. Use any static server.

## Deploy to GitHub Pages

1. Push to `main`. `.github/workflows/pages.yml` assembles the static
   site and deploys it with `actions/upload-pages-artifact` +
   `actions/deploy-pages`.
2. One-time: **Settings → Pages → Build and deployment → Source:
   GitHub Actions**.
3. Optional: set the custom domain `klomn.com` in Settings → Pages and
   add the DNS records GitHub shows. Until DNS points at Pages, use the
   `*.github.io` URL (the domain was unreachable when 2.0 was built).

## Updating the engine

```bash
npm run sync-engine   # copies ../Klomn/index.js + lib/*.js into vendor/klomn/
npm test
```

## Deep links

- `?preset=classes&run=1` — load a preset and run it
- `?preset=dicts&run=1&tab=vars` — open the Variables inspector
- `?theme=light` / `?theme=dark` — force a theme
- `#code=…` — shared code (the Share button builds this for you)

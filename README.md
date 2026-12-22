# Klomn.com 🐍

**The Klomn playground** — write Python-flavoured code and run it directly
in your browser. No server executes your code, there is no build step and
there are zero dependencies: the [Klomn 2.0 engine](https://github.com/chambtai-sys/Klomn)
is vendored into this repo and runs entirely client-side.

> ⚠️ The live **klomn.com** domain was down (connection refused) when 2.0 was
> built. This repo deploys to **GitHub Pages** instead — see
> [Deploy](#deploy-github-pages). Pointing the custom domain at Pages is a
> DNS step for the domain owner.

![Klomn.com playground running the Fibonacci example](docs/screenshots/playground-fibonacci.png)

*Real headless-Chrome capture of the playground running Fibonacci.*

![Variables inspector after running the Dicts example](docs/screenshots/playground-inspector.png)

*The variables inspector: globals with Python reprs and types.*

## Trailer

[![Watch the trailer](docs/trailer-poster.jpg)](docs/trailer.mp4)

*Click the poster to watch — 29 seconds — rescue #5, Python in your browser. Peace, Jules.*

## What's new in 2.0

Klomn.com started as a Vite + TypeScript playground for the Klomn beta.
**2.0 is a from-scratch, zero-dependency static site** (`index.html` +
`style.css` + `app.js`) on top of the Klomn 2.0 engine, so it deploys to
GitHub Pages with no build at all:

- **Editor** — line numbers, Tab / Shift+Tab indent, `Ctrl+Enter` to run
- **9 presets** — Basics, Fibonacci, Closures, Lists & comprehensions,
  Primes (sieve), Dicts & data, Classes, f-strings, try/except.
  Every preset is executed by the test suite, so examples can't rot.
- **Output console** — printed output, Python-style errors with line
  numbers, run duration
- **Inspector tabs** — Variables (globals table: name / value / type),
  AST (pretty JSON), Tokens (type / value / line / col)
- **REPL** — persistent state between lines, history (↑/↓), multiline
  blocks (`def …:` … empty line to execute), expression results echoed
- **Share links** — your code travels inside the URL hash (`#code=…`),
  copy button included; deep links like `?preset=classes&run=1&tab=vars`
- **Download `.py` / load a file**, dark/light theme (persisted,
  respects `prefers-color-scheme`), responsive layout
- **Language quick reference** on the page, with honest subset limits
- **Tests + CI** — `node:test` suite on Node 20 and 22, Pages deploy
  workflow, release zip workflow, MIT license, wiki

## Run locally

Nothing to install:

```bash
git clone https://github.com/chambtai-sys/Klomn.com.git
cd Klomn.com
npm run serve        # http://localhost:8000/
# or: python3 -m http.server 8000
npm test             # run the test suite
```

> Opening `index.html` as a `file://` URL won't work — browsers block ES
> module imports from disk. Use any static server (above).

## Deploy (GitHub Pages)

1. Push to `main` — `.github/workflows/pages.yml` assembles the static
   site (`index.html`, `style.css`, `app.js`, `presets.js`, `share.js`,
   `vendor/`) and deploys it with the official
   `actions/upload-pages-artifact` + `actions/deploy-pages`.
2. **One-time setup:** repo **Settings → Pages → Build and deployment →
   Source: GitHub Actions**. Without this, the deploy workflow cannot
   publish.
3. Optional custom domain: Settings → Pages → Custom domain
   (`klomn.com`), plus the DNS records GitHub shows you. The domain was
   unreachable at 2.0 build time; until DNS points at Pages, use the
   `*.github.io` URL.

## Project layout

```text
index.html  style.css  app.js     the playground (no build step)
presets.js                        the 9 examples (tested)
share.js                          share-link encode/decode (pure, tested)
vendor/klomn/                     vendored Klomn 2.0 engine (index.js + lib/)
serve.js                          zero-dep static server for local dev
scripts/sync-engine.mjs           re-vendor the engine from ../Klomn
test/playground.test.js           node:test suite
docs/wiki/                        wiki drafts (Home, Getting Started, …)
docs/screenshots/                 real captures
```

### Updating the vendored engine

The engine is copied, not a submodule, so the site stays self-contained:

```bash
npm run sync-engine              # copies ../Klomn/index.js + lib/*.js
# or: node scripts/sync-engine.mjs /path/to/Klomn
npm test                         # verify presets + playground still pass
```

## Honest limits

- Klomn is a **Python subset**, not CPython: functions/closures, classes
  with inheritance, dicts/tuples/sets, slicing, f-strings,
  comprehensions, try/except, `import math`, seedable `import random` —
  but no file/network I/O, no third-party packages, no `yield`
  generators or metaclasses. Infinite loops hit a step limit
  (`RuntimeError`) instead of freezing the tab.
- `input()` uses the browser's `prompt()` dialog.
- The editor is a styled `<textarea>`, not Monaco/CodeMirror — deliberate,
  to keep zero dependencies. No syntax highlighting (yet).
- Share links encode the whole program in the URL; very large programs
  make very long links.

## 🙏 Credits

Klomn and Klomn.com were originally built with **Jules**, Google's coding
agent, from Perseu's direction. **Klomn.com 2.0** is part of
**Project P.J — Peace, Jules 🖐😌**, the PawOps 🐾 rescue of Jules-era
projects before Jules shuts down. Peace, Jules — we'll take it from here.

## License

MIT © Perseu — see [LICENSE](LICENSE).

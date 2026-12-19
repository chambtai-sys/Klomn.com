# Changelog

## 2.0.0 — 2026-12-19

Project P.J 🖐😌 rescue #5: Klomn.com rebuilt as a zero-dependency
static playground on the Klomn 2.0 engine. The live klomn.com domain was
down at build time; 2.0 deploys to GitHub Pages.

### Added
- Editor with line numbers, Tab/Shift+Tab indent, Ctrl+Enter run
- 9 tested presets: Basics, Fibonacci, Closures, Lists & comprehensions,
  Primes, Dicts & data, Classes, f-strings, try/except
- Output console with run duration and Python-style errors
- Inspector tabs: Variables (name/value/type), AST (JSON), Tokens
- REPL with persistent state, history and multiline blocks
- Share links (code in URL hash), download `.py`, load file
- Dark/light theme persisted, responsive layout, language quick reference
- Vendored Klomn 2.0 engine (`vendor/klomn/`) + `scripts/sync-engine.mjs`
- `node:test` suite (presets execute, share round-trip, static server),
  CI on Node 20/22, GitHub Pages deploy workflow, release zip workflow
- MIT license, wiki (Home / Getting Started / Playground Guide / FAQ)

### Changed
- Dropped Vite + TypeScript and the build step entirely: plain
  `index.html` + `style.css` + `app.js`, deployable as static files
- Engine upgraded from the Klomn beta to Klomn 2.0 (dicts, classes,
  f-strings, comprehensions, try/except, …)

## 1.x — 2026 (Jules era)

- Original Vite/TypeScript playground: presets, web REPL with persistent
  state and history, inspector (console/vars/AST/tokens), browser tests,
  language reference — built with Jules, Google's coding agent.

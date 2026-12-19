# FAQ

**Is this real Python?**
Klomn is a Python *subset* interpreter written in JavaScript — not
CPython. It covers functions/closures, classes with inheritance,
dicts/tuples/sets, slicing, f-strings, comprehensions, try/except,
`import math` and seedable `import random`. No file/network I/O, no
third-party packages, no `yield` generators or metaclasses. Presets also
run unchanged in CPython.

**Does my code leave the browser?**
No. The engine is vendored into the page and runs locally. Share links
encode code in the URL fragment, which browsers never send to a server.

**What happens with an infinite loop?**
The engine has a step limit: runaway code raises `RuntimeError: step
limit exceeded` instead of freezing your tab.

**Why is klomn.com down?**
The domain was unreachable (connection refused) when 2.0 was built. The
playground now deploys to GitHub Pages from this repo; pointing the
custom domain at Pages is a DNS step for the domain owner
(Settings → Pages → Custom domain).

**Why no Monaco/CodeMirror editor?**
Zero dependencies is the point: the whole site is `index.html` +
`style.css` + `app.js` + the vendored engine, deployable anywhere static
files work. The editor is a styled textarea with line numbers and Tab
indent; syntax highlighting may come later.

**How do I update the engine?**
`npm run sync-engine` copies `index.js` + `lib/*.js` from a sibling
Klomn checkout into `vendor/klomn/`, then `npm test` verifies presets
and playground helpers against it.

**Who made this?**
Perseu, originally with **Jules** (Google's coding agent). Klomn.com 2.0
is part of **Project P.J — Peace, Jules 🖐😌**, PawOps' rescue of
Jules-era projects. MIT licensed.

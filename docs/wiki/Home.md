# Klomn.com 🐍

The **Klomn playground**: write Python-flavoured code and run it directly
in your browser. The [Klomn 2.0 engine](https://github.com/chambtai-sys/Klomn)
is vendored into this repo and runs entirely client-side — no server
executes your code, no build step, zero dependencies.

> The live klomn.com domain was down when 2.0 shipped; the playground
> deploys to GitHub Pages from this repo.

## Highlights

- **Editor** with line numbers, Tab indent, `Ctrl+Enter` to run
- **9 presets**: Basics, Fibonacci, Closures, Lists, Primes, Dicts,
  Classes, f-strings, try/except (all executed by the test suite)
- **Inspector**: Output, Variables, AST and Tokens tabs
- **REPL** with persistent state, history and multiline blocks
- **Share links** with your code inside the URL, download `.py`, load file
- Dark/light theme, responsive, language quick reference on the page

## Quick start

```bash
git clone https://github.com/chambtai-sys/Klomn.com.git
cd Klomn.com
npm run serve   # http://localhost:8000/
npm test
```

## Credits

Originally built with **Jules** (Google's coding agent) from Perseu's
direction; revived by **PawOps** 🐾 as part of
**Project P.J — Peace, Jules 🖐😌**. MIT licensed.

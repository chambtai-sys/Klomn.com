# Playground Guide

## Editor

- Line numbers, `Tab` / `Shift+Tab` indent, `Ctrl+Enter` (or ▶ Run) to execute
- Pick one of 9 presets from the Example menu; edit freely afterwards
- **Share** copies a link with your code encoded in the URL hash
- **⬇ .py** downloads `main.py`; **📂 Load** opens a local `.py` file
- `input()` prompts with the browser dialog

## Inspector tabs

- **Output** — printed output, Python-style errors with line numbers,
  and how long the run took
- **Variables** — globals after the run: name, Python repr, type
- **AST** — the parsed program as pretty JSON (great for learning parsers)
- **Tokens** — lexer output: type, value, line, column
- **REPL** — interactive session with its own persistent state

## REPL

```text
>>> x = 41
>>> x + 1
42
>>> def double(n):
...     return n * 2
...
>>> double(x)
82
```

- State persists between lines; expression results are echoed
- End a line with `:` to start a block; an empty line executes it
- `↑` / `↓` walk history; **Reset** clears the session
- The REPL is independent from the editor's Run (which starts fresh
  every time, like running a script)

## Presets

Basics · Fibonacci · Closures · Lists & comprehensions · Primes (sieve) ·
Dicts & data · Classes · f-strings & formatting · try/except.
Every preset is executed by `npm test`, so they always work on the
vendored engine.

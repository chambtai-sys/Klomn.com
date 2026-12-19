// Klomn.com 2.0 playground tests — zero dependencies, node:test.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  Interpreter, Parser, tokenize, KlomnError, VERSION, run,
} from '../vendor/klomn/index.js';
import { PRESETS, presetById } from '../presets.js';
import {
  encodeShareCode, decodeShareCode, shareHash, codeFromHash,
} from '../share.js';
import { createStaticServer } from '../serve.js';

test('vendored engine is Klomn 2.0 and browser-safe (no Node imports)', async () => {
  assert.equal(VERSION, '2.0.0');
  const files = [
    'vendor/klomn/index.js',
    'vendor/klomn/lib/builtins.js',
    'vendor/klomn/lib/errors.js',
    'vendor/klomn/lib/interpreter.js',
    'vendor/klomn/lib/lexer.js',
    'vendor/klomn/lib/parser.js',
    'vendor/klomn/lib/values.js',
  ];
  for (const file of files) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(!source.includes("from 'node:"), `${file} must not import Node builtins`);
    assert.ok(!source.includes('require('), `${file} must not use require()`);
  }
});

test('vendored engine runs code and reports Python-style errors', () => {
  assert.equal(run('print(6 * 7)'), '42\n');
  assert.throws(
    () => run('print(nope)'),
    (error) => error instanceof KlomnError && error.typeName === 'NameError',
  );
});

test('every preset executes without error and prints something', () => {
  assert.ok(PRESETS.length >= 9);
  const ids = new Set();
  for (const preset of PRESETS) {
    assert.ok(!ids.has(preset.id), `duplicate preset id ${preset.id}`);
    ids.add(preset.id);
    const output = run(preset.code);
    assert.ok(output.trim().length > 0, `preset ${preset.id} printed nothing`);
  }
  for (const required of [
    'basics', 'fibonacci', 'closures', 'lists', 'primes',
    'dicts', 'classes', 'fstrings', 'try-except',
  ]) {
    assert.ok(presetById(required), `missing preset ${required}`);
  }
});

test('fibonacci preset output is the known sequence', () => {
  const output = run(presetById('fibonacci').code);
  assert.match(output, /recursive fib\(15\) = 610/);
  assert.match(output, /\[0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89\]/);
});

test('inspector data: globals, AST and tokens are available', () => {
  const interp = new Interpreter();
  interp.run('answer = 41 + 1\nname = "Klomn"');
  assert.equal(interp.getGlobal('answer'), 42);
  assert.equal(interp.getGlobal('name'), 'Klomn');

  const ast = Parser.parse('x = 1 + 2');
  assert.equal(ast.kind, 'Program');
  assert.equal(ast.body[0].kind, 'Assign');
  assert.doesNotThrow(() => JSON.stringify(ast));

  const tokens = tokenize('x = 1\n');
  assert.deepEqual(
    tokens.map((t) => t.type),
    ['NAME', 'OP', 'NUMBER', 'NEWLINE', 'EOF'],
  );
});

test('REPL state persists across runRepl calls', () => {
  const interp = new Interpreter();
  interp.runRepl('x = 41');
  assert.deepEqual(interp.runRepl('x + 1'), { value: 42, isExpression: true });
  interp.runRepl('def double(n):\n    return n * 2');
  assert.equal(interp.runRepl('double(x)').value, 82);
});

test('share encode/decode round-trips, including Unicode', () => {
  const samples = [
    'print("hello")',
    '# comentário em português 🐍\nprint("olá, Jules 🖐😌")',
    'x = "a+b/c=d"\nprint(x)\n',
    'def f(n):\n    return n ** 2\n\nprint([f(i) for i in range(5)])',
  ];
  for (const code of samples) {
    const encoded = encodeShareCode(code);
    assert.match(encoded, /^[A-Za-z0-9_-]*$/, 'share code must be URL-safe');
    assert.equal(decodeShareCode(encoded), code);
    assert.equal(codeFromHash(shareHash(code)), code);
  }
});

test('share decoding rejects garbage instead of throwing', () => {
  assert.equal(decodeShareCode(''), null);
  assert.equal(decodeShareCode('!!!not-base64!!!'), null);
  assert.equal(codeFromHash(''), null);
  assert.equal(codeFromHash('#other=abc'), null);
  assert.equal(codeFromHash('#code='), null);
});

test('static server serves the playground and blocks traversal', async () => {
  const server = createStaticServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Klomn/);

    const app = await fetch(`${base}/app.js`);
    assert.equal(app.status, 200);
    assert.match(app.headers.get('content-type'), /javascript/);

    const engine = await fetch(`${base}/vendor/klomn/index.js`);
    assert.equal(engine.status, 200);

    const missing = await fetch(`${base}/nope.html`);
    assert.equal(missing.status, 404);

    const traversal = await fetch(`${base}/..%2f..%2fetc%2fpasswd`);
    assert.ok([403, 404].includes(traversal.status));
  } finally {
    server.close();
  }
});

test('index.html wires editor, tabs and module entry', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  for (const needle of [
    'id="editor"', 'id="preset"', 'id="run"', 'id="output"',
    'data-tab="vars"', 'data-tab="ast"', 'data-tab="tokens"', 'data-tab="repl"',
    'src="app.js"', 'href="style.css"', 'Project P.J',
  ]) {
    assert.ok(html.includes(needle), `index.html missing ${needle}`);
  }
});

// Klomn.com 2.0 playground — editor, inspector and REPL on top of the
// vendored Klomn 2.0 engine (vendor/klomn/, browser-safe, zero deps).
// Everything runs locally in the browser; code never leaves the page.

import {
  Interpreter, Parser, tokenize, KlomnError, VERSION, pyRepr, typeName,
} from './vendor/klomn/index.js';
import { PRESETS, presetById } from './presets.js';
import { shareHash, codeFromHash } from './share.js';

const $ = (id) => document.getElementById(id);
const editor = $('editor');
const lineNumbers = $('line-numbers');
const output = $('output');
const status = $('status');

let statusTimer = null;
function setStatus(message) {
  status.textContent = message;
  clearTimeout(statusTimer);
  if (message) statusTimer = setTimeout(() => { status.textContent = ''; }, 4000);
}

// ---------- theme (persisted) ----------
const themeToggle = $('theme-toggle');
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeToggle.textContent = theme === 'dark' ? '☀️' : '🌙';
  themeToggle.title = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  try { localStorage.setItem('klomn-theme', theme); } catch { /* private mode */ }
}
{
  let saved = new URLSearchParams(location.search).get('theme');
  if (saved !== 'dark' && saved !== 'light') {
    try { saved = localStorage.getItem('klomn-theme'); } catch { /* ignore */ }
  }
  if (saved !== 'dark' && saved !== 'light') {
    saved = window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  applyTheme(saved);
}
themeToggle.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});

// ---------- editor: line numbers, Tab indent, Ctrl+Enter ----------
function refreshEditorMeta() {
  const lines = editor.value.split('\n').length;
  lineNumbers.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
  lineNumbers.scrollTop = editor.scrollTop;
  $('editor-meta').textContent = `${lines} lines · Klomn ${VERSION}`;
}
editor.addEventListener('input', refreshEditorMeta);
editor.addEventListener('scroll', () => { lineNumbers.scrollTop = editor.scrollTop; });

editor.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    runEditor();
    return;
  }
  if (event.key === 'Tab') {
    event.preventDefault();
    const { selectionStart: start, selectionEnd: end, value } = editor;
    if (event.shiftKey) {
      // Dedent the current line by up to 4 spaces.
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const removable = /^ {1,4}/.exec(value.slice(lineStart, lineStart + 4))?.[0].length ?? 0;
      if (removable > 0) {
        editor.value = value.slice(0, lineStart) + value.slice(lineStart + removable);
        editor.selectionStart = editor.selectionEnd = Math.max(lineStart, start - removable);
      }
    } else if (start === end) {
      editor.setRangeText('    ', start, end, 'end');
    } else {
      // Indent every line touched by the selection.
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const block = value.slice(lineStart, end).replace(/^/gm, '    ');
      editor.value = value.slice(0, lineStart) + block + value.slice(end);
      editor.selectionStart = lineStart;
      editor.selectionEnd = lineStart + block.length;
    }
    refreshEditorMeta();
  }
});

// ---------- tabs ----------
const tabButtons = [...document.querySelectorAll('.tabs [role="tab"]')];
function selectTab(name) {
  for (const button of tabButtons) {
    button.setAttribute('aria-selected', String(button.dataset.tab === name));
  }
  for (const panel of document.querySelectorAll('.tab-panel')) {
    panel.hidden = panel.dataset.panel !== name;
  }
  if (name === 'repl') $('repl-input').focus();
}
for (const button of tabButtons) {
  button.addEventListener('click', () => selectTab(button.dataset.tab));
}

// ---------- run + inspector ----------
function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function formatError(error) {
  if (error instanceof KlomnError) return error.toString();
  return `${error?.name ?? 'Error'}: ${error?.message ?? error}`;
}

function renderVars(interp) {
  const body = $('vars-body');
  const entries = [...interp.globals.entries()]
    .filter(([name]) => name !== '__name__');
  if (entries.length === 0) {
    body.innerHTML = '<tr><td colspan="3" class="empty">No globals defined yet.</td></tr>';
    return;
  }
  body.innerHTML = entries.map(([name, value]) => {
    let repr;
    try { repr = pyRepr(value); } catch { repr = String(value); }
    if (repr.length > 120) repr = `${repr.slice(0, 117)}…`;
    return `<tr><td>${escapeHtml(name)}</td><td>${escapeHtml(repr)}</td>`
      + `<td>${escapeHtml(typeName(value))}</td></tr>`;
  }).join('');
}

function renderAst(code) {
  try {
    $('ast').textContent = JSON.stringify(Parser.parse(code), null, 2);
  } catch (error) {
    $('ast').textContent = formatError(error);
  }
}

function renderTokens(code) {
  const body = $('tokens-body');
  try {
    const tokens = tokenize(code);
    body.innerHTML = tokens.map((token, i) => {
      const value = token.value === null ? '—'
        : typeof token.value === 'object' ? JSON.stringify(token.value)
        : String(token.value).replaceAll('\n', '\\n');
      return `<tr><td>${i}</td><td>${escapeHtml(token.type)}</td>`
        + `<td>${escapeHtml(value)}</td><td>${token.line}</td><td>${token.col}</td></tr>`;
    }).join('');
  } catch (error) {
    body.innerHTML = `<tr><td colspan="5" class="empty">${escapeHtml(formatError(error))}</td></tr>`;
  }
}

function runEditor() {
  const code = editor.value;
  selectTab('output');
  const started = performance.now();
  const interp = new Interpreter({
    input: (prompt) => window.prompt(prompt || 'input()') ?? '',
  });
  let error = null;
  try {
    interp.run(code);
  } catch (caught) {
    error = caught;
  }
  const duration = performance.now() - started;

  const printed = interp.output;
  output.innerHTML = escapeHtml(printed)
    + (error ? `<span class="error">${escapeHtml(formatError(error))}\n</span>` : '')
    + (!printed && !error ? '<span class="echo">(no output — try print(...))</span>' : '');
  $('run-meta').textContent = error
    ? `Failed after ${duration.toFixed(1)} ms · Klomn ${VERSION}`
    : `Ran in ${duration.toFixed(1)} ms · Klomn ${VERSION} · ${printed.length} chars printed`;

  renderVars(interp);
  renderAst(code);
  renderTokens(code);
}

$('run').addEventListener('click', runEditor);
$('clear').addEventListener('click', () => {
  output.textContent = '';
  $('run-meta').textContent = '';
});

// ---------- presets ----------
const presetSelect = $('preset');
for (const preset of PRESETS) {
  const option = document.createElement('option');
  option.value = preset.id;
  option.textContent = preset.title;
  presetSelect.append(option);
}
presetSelect.addEventListener('change', () => {
  const preset = presetById(presetSelect.value);
  if (!preset) return;
  editor.value = preset.code;
  refreshEditorMeta();
  setStatus(`Loaded example: ${preset.title}`);
});

// ---------- share / download / load ----------
$('share').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}${shareHash(editor.value)}`;
  history.replaceState(null, '', shareHash(editor.value));
  try {
    await navigator.clipboard.writeText(url);
    setStatus('🔗 Share link copied — your code travels inside the URL.');
  } catch {
    window.prompt('Copy your share link:', url);
  }
});

$('download').addEventListener('click', () => {
  const blob = new Blob([editor.value], { type: 'text/x-python' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'main.py';
  link.click();
  URL.revokeObjectURL(link.href);
  setStatus('Downloaded main.py');
});

$('load-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  editor.value = await file.text();
  refreshEditorMeta();
  setStatus(`Loaded ${file.name}`);
  event.target.value = '';
});

// ---------- REPL (persistent state, history, multiline blocks) ----------
const replOutput = $('repl-output');
const replInput = $('repl-input');
const replPrompt = $('repl-prompt');
let replInterp = null;
let replBuffer = [];
const replHistory = [];
let historyIndex = -1;

function replPrint(html) {
  replOutput.innerHTML += `\n${html}`;
  replOutput.scrollTop = replOutput.scrollHeight;
}

function freshRepl() {
  replInterp = new Interpreter({
    stdout: (text) => replPrint(escapeHtml(text.replace(/\n$/, ''))),
    input: (prompt) => window.prompt(prompt || 'input()') ?? '',
  });
  replBuffer = [];
  replPrompt.textContent = '>>>';
}
freshRepl();

$('repl-reset').addEventListener('click', () => {
  freshRepl();
  replPrint('<span class="echo">— REPL state reset —</span>');
  replInput.focus();
});

// A block continues while brackets are unbalanced, the line ends with a
// colon/backslash, or we are already inside a block and the line is indented.
function replNeedsMore(lines) {
  const source = lines.join('\n');
  let depth = 0;
  for (const ch of source) {
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
  }
  if (depth > 0) return true;
  const last = lines[lines.length - 1];
  if (/[:\\]\s*(#.*)?$/.test(last)) return true;
  if (lines.length > 1 && /^\s+\S/.test(last)) return true;
  return false;
}

function submitReplLine() {
  const line = replInput.value;
  replInput.value = '';
  replInput.rows = 1;
  if (line.trim()) {
    replHistory.push(line);
    historyIndex = replHistory.length;
  }
  replPrint(`<span class="echo">${escapeHtml(replPrompt.textContent)} ${escapeHtml(line)}</span>`);

  if (replBuffer.length > 0 && line.trim() === '') {
    // Empty line closes a multiline block.
    const source = replBuffer.join('\n');
    replBuffer = [];
    replPrompt.textContent = '>>>';
    executeRepl(source);
    return;
  }
  replBuffer.push(line);
  if (replNeedsMore(replBuffer)) {
    replPrompt.textContent = '...';
    return;
  }
  const source = replBuffer.join('\n');
  replBuffer = [];
  replPrompt.textContent = '>>>';
  executeRepl(source);
}

function executeRepl(source) {
  try {
    const { value, isExpression } = replInterp.runRepl(source);
    if (isExpression && value !== null && value !== undefined) {
      replPrint(`<span class="result">${escapeHtml(pyRepr(value))}</span>`);
    }
  } catch (error) {
    replPrint(`<span class="error">${escapeHtml(formatError(error))}</span>`);
  }
}

replInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    submitReplLine();
  } else if (event.key === 'ArrowUp' && replHistory.length > 0) {
    event.preventDefault();
    historyIndex = Math.max(0, historyIndex - 1);
    replInput.value = replHistory[historyIndex] ?? '';
  } else if (event.key === 'ArrowDown' && replHistory.length > 0) {
    event.preventDefault();
    historyIndex = Math.min(replHistory.length, historyIndex + 1);
    replInput.value = replHistory[historyIndex] ?? '';
  } else if (event.key === 'Tab') {
    event.preventDefault();
    replInput.setRangeText('    ', replInput.selectionStart, replInput.selectionEnd, 'end');
  }
});

// ---------- initial code: share hash > ?preset= > Fibonacci ----------
{
  const params = new URLSearchParams(location.search);
  const shared = codeFromHash(location.hash);
  const requested = presetById(params.get('preset') ?? '');
  if (shared !== null) {
    editor.value = shared;
    setStatus('Loaded code from share link.');
  } else if (requested) {
    editor.value = requested.code;
    presetSelect.value = requested.id;
  } else {
    const fallback = presetById('fibonacci');
    editor.value = fallback.code;
    presetSelect.value = fallback.id;
  }
  refreshEditorMeta();
  if (params.get('run') === '1') runEditor();
  const tab = params.get('tab');
  if (tab && tabButtons.some((button) => button.dataset.tab === tab)) selectTab(tab);
}

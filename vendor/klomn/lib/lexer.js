// Klomn lexer — Python-style indentation, f-strings, comments.
// Browser-safe: no Node imports.
//
// tokenize(source) -> Array<{ type, value, line, col }>
// Token types: NUMBER, STRING, FSTRING, NAME, KEYWORD, OP,
//              NEWLINE, INDENT, DEDENT, EOF
// FSTRING value: array of parts, each either { text } or { expr, spec }
// where `expr` is raw source the parser sub-parses.

import { syntaxError } from './errors.js';

export const KEYWORDS = new Set([
  'and', 'as', 'assert', 'break', 'class', 'continue', 'def', 'del',
  'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global',
  'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'None', 'not', 'or',
  'pass', 'raise', 'return', 'True', 'try', 'while', 'with', 'yield',
]);

const OPERATORS = [
  '**=', '//=', '==', '!=', '<=', '>=', '**', '//', '+=', '-=', '*=',
  '/=', '%=', '->', '<<', '>>', '...',
  '+', '-', '*', '/', '%', '=', '<', '>', '(', ')', '[', ']', '{', '}',
  ',', ':', ';', '.', '@', '&', '|', '^', '~',
];

function decodeEscapes(raw, line) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c !== '\\') { out += c; continue; }
    const n = raw[++i];
    if (n === undefined) { out += '\\'; break; }
    switch (n) {
      case 'n': out += '\n'; break;
      case 't': out += '\t'; break;
      case 'r': out += '\r'; break;
      case '0': out += '\0'; break;
      case '\\': out += '\\'; break;
      case "'": out += "'"; break;
      case '"': out += '"'; break;
      case 'x': {
        const hex = raw.slice(i + 1, i + 3);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw syntaxError('invalid \\x escape', line);
        out += String.fromCharCode(parseInt(hex, 16));
        i += 2;
        break;
      }
      case 'u': {
        const hex = raw.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw syntaxError('invalid \\u escape', line);
        out += String.fromCharCode(parseInt(hex, 16));
        i += 4;
        break;
      }
      case '\n': break; // line continuation inside string
      default: out += '\\' + n; break; // Python keeps unknown escapes
    }
  }
  return out;
}

// Split an f-string body into literal / expression parts.
function splitFString(body, line) {
  const parts = [];
  let text = '';
  let i = 0;
  while (i < body.length) {
    const c = body[i];
    if (c === '{' && body[i + 1] === '{') { text += '{'; i += 2; continue; }
    if (c === '}' && body[i + 1] === '}') { text += '}'; i += 2; continue; }
    if (c === '{') {
      if (text) { parts.push({ text: decodeEscapes(text, line) }); text = ''; }
      // find matching } respecting nested braces and strings
      let depth = 1;
      let j = i + 1;
      let expr = '';
      let spec = null;
      while (j < body.length && depth > 0) {
        const ch = body[j];
        if (ch === '"' || ch === "'") {
          const q = ch;
          expr += ch; j++;
          while (j < body.length && body[j] !== q) {
            if (body[j] === '\\') { expr += body[j] + (body[j + 1] ?? ''); j += 2; }
            else { expr += body[j]; j++; }
          }
          expr += q; j++;
          continue;
        }
        if (ch === '{') depth++;
        if (ch === '}') {
          depth--;
          if (depth === 0) break;
        }
        if (ch === ':' && depth === 1 && spec === null) {
          spec = '';
          j++;
          // spec runs to matching } (may contain nested {} fields — kept simple)
          let d2 = 1;
          while (j < body.length) {
            if (body[j] === '{') d2++;
            if (body[j] === '}') { d2--; if (d2 === 0) break; }
            spec += body[j]; j++;
          }
          depth = 0;
          break;
        }
        if (ch === '!' && depth === 1 && (body[j + 1] === 'r' || body[j + 1] === 's') &&
            (body[j + 2] === '}' || body[j + 2] === ':')) {
          // conversion flag !r / !s — record in spec prefix
          spec = '!' + body[j + 1];
          j += 2;
          if (body[j] === ':') {
            j++;
            let rest = '';
            let d2 = 1;
            while (j < body.length) {
              if (body[j] === '{') d2++;
              if (body[j] === '}') { d2--; if (d2 === 0) break; }
              rest += body[j]; j++;
            }
            spec += ':' + rest;
          }
          depth = 0;
          break;
        }
        expr += ch;
        j++;
      }
      if (j >= body.length && depth !== 0) {
        throw syntaxError("f-string: expecting '}'", line);
      }
      parts.push({ expr: expr.trim(), spec });
      i = j + 1;
      continue;
    }
    text += c;
    i++;
  }
  if (text) parts.push({ text: decodeEscapes(text, line) });
  return parts;
}

export function tokenize(source) {
  if (typeof source !== 'string') throw syntaxError('source must be a string', 1);
  const tokens = [];
  const indentStack = [0];
  let pos = 0;
  let line = 1;
  let bracketDepth = 0;
  const bracketStack = [];
  let atLineStart = true;
  let pendingNewline = false;

  const push = (type, value, tokLine, col) => tokens.push({ type, value, line: tokLine, col });

  const src = source.replace(/\r\n?/g, '\n');

  while (pos < src.length) {
    // ---- indentation handling at start of a logical line ----
    if (atLineStart && bracketDepth === 0) {
      let indent = 0;
      let p = pos;
      while (p < src.length && (src[p] === ' ' || src[p] === '\t')) {
        indent += src[p] === '\t' ? 8 - (indent % 8) : 1;
        p++;
      }
      // blank line or comment-only line: skip entirely
      if (p >= src.length || src[p] === '\n' || src[p] === '#') {
        pos = p;
        if (src[pos] === '#') { while (pos < src.length && src[pos] !== '\n') pos++; }
        if (src[pos] === '\n') { pos++; line++; }
        continue;
      }
      pos = p;
      const top = indentStack[indentStack.length - 1];
      if (indent > top) {
        indentStack.push(indent);
        push('INDENT', indent, line, 1);
      } else if (indent < top) {
        while (indentStack.length > 1 && indentStack[indentStack.length - 1] > indent) {
          indentStack.pop();
          push('DEDENT', indent, line, 1);
        }
        if (indentStack[indentStack.length - 1] !== indent) {
          throw syntaxError('unindent does not match any outer indentation level', line);
        }
      }
      atLineStart = false;
      continue;
    }

    const c = src[pos];
    const col = pos - src.lastIndexOf('\n', pos - 1);

    if (c === ' ' || c === '\t' || c === '\f') { pos++; continue; }

    if (c === '#') {
      while (pos < src.length && src[pos] !== '\n') pos++;
      continue;
    }

    if (c === '\\' && src[pos + 1] === '\n') { pos += 2; line++; continue; }

    if (c === '\n') {
      pos++;
      line++;
      if (bracketDepth === 0) {
        if (pendingNewline) push('NEWLINE', '\n', line - 1, col);
        pendingNewline = false;
        atLineStart = true;
      }
      continue;
    }

    // ---- numbers ----
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[pos + 1] ?? ''))) {
      const start = pos;
      let isFloat = false;
      if (c === '0' && (src[pos + 1] === 'x' || src[pos + 1] === 'X')) {
        pos += 2;
        while (/[0-9a-fA-F_]/.test(src[pos] ?? '')) pos++;
        push('NUMBER', parseInt(src.slice(start, pos).replace(/_/g, ''), 16), line, col);
      } else if (c === '0' && (src[pos + 1] === 'b' || src[pos + 1] === 'B')) {
        pos += 2;
        while (/[01_]/.test(src[pos] ?? '')) pos++;
        push('NUMBER', parseInt(src.slice(start + 2, pos).replace(/_/g, ''), 2), line, col);
      } else if (c === '0' && (src[pos + 1] === 'o' || src[pos + 1] === 'O')) {
        pos += 2;
        while (/[0-7_]/.test(src[pos] ?? '')) pos++;
        push('NUMBER', parseInt(src.slice(start + 2, pos).replace(/_/g, ''), 8), line, col);
      } else {
        while (/[0-9_]/.test(src[pos] ?? '')) pos++;
        if (src[pos] === '.' && src[pos + 1] !== '.') {
          isFloat = true;
          pos++;
          while (/[0-9_]/.test(src[pos] ?? '')) pos++;
        }
        if (src[pos] === 'e' || src[pos] === 'E') {
          let q = pos + 1;
          if (src[q] === '+' || src[q] === '-') q++;
          if (/[0-9]/.test(src[q] ?? '')) {
            isFloat = true;
            pos = q;
            while (/[0-9_]/.test(src[pos] ?? '')) pos++;
          }
        }
        const text = src.slice(start, pos).replace(/_/g, '');
        push('NUMBER', isFloat ? parseFloat(text) : parseInt(text, 10), line, col);
      }
      pendingNewline = true;
      continue;
    }

    // ---- strings (with optional f / r prefix) ----
    const prefixMatch = /^([fFrRbB]{1,2})('''|"""|'|")/.exec(src.slice(pos, pos + 6));
    if (c === '"' || c === "'" || prefixMatch) {
      const startLine = line;
      let prefix = '';
      let quote;
      if (prefixMatch && !/^['"]/.test(c)) {
        prefix = prefixMatch[1].toLowerCase();
        quote = prefixMatch[2];
        pos += prefixMatch[1].length + quote.length;
      } else {
        quote = src.startsWith(c.repeat(3), pos) ? c.repeat(3) : c;
        pos += quote.length;
      }
      let body = '';
      let closed = false;
      while (pos < src.length) {
        if (src.startsWith(quote, pos)) { pos += quote.length; closed = true; break; }
        const ch = src[pos];
        if (ch === '\n') {
          if (quote.length === 1) throw syntaxError('EOL while scanning string literal', startLine);
          line++;
        }
        if (ch === '\\' && !prefix.includes('r') && pos + 1 < src.length) {
          body += ch + src[pos + 1];
          if (src[pos + 1] === '\n') line++;
          pos += 2;
          continue;
        }
        body += ch;
        pos++;
      }
      if (!closed) throw syntaxError('unterminated string literal', startLine);
      if (prefix.includes('f')) {
        push('FSTRING', splitFString(body, startLine), startLine, col);
      } else if (prefix.includes('r')) {
        push('STRING', body, startLine, col);
      } else {
        push('STRING', decodeEscapes(body, startLine), startLine, col);
      }
      pendingNewline = true;
      continue;
    }

    // ---- names / keywords ----
    if (/[A-Za-z_]/.test(c)) {
      const start = pos;
      while (/[A-Za-z0-9_]/.test(src[pos] ?? '')) pos++;
      const word = src.slice(start, pos);
      push(KEYWORDS.has(word) ? 'KEYWORD' : 'NAME', word, line, col);
      pendingNewline = true;
      continue;
    }

    // ---- operators ----
    let matched = null;
    for (const op of OPERATORS) {
      if (src.startsWith(op, pos)) { matched = op; break; }
    }
    if (matched) {
      if (matched === '(' || matched === '[' || matched === '{') {
        bracketDepth++;
        bracketStack.push({ char: matched, line });
      }
      if (matched === ')' || matched === ']' || matched === '}') {
        bracketDepth--;
        if (bracketDepth < 0) throw syntaxError(`unmatched '${matched}'`, line);
        bracketStack.pop();
      }
      push('OP', matched, line, col);
      pos += matched.length;
      pendingNewline = true;
      continue;
    }

    throw syntaxError(`invalid character '${c}'`, line);
  }

  if (bracketDepth > 0) {
    const open = bracketStack[bracketStack.length - 1];
    throw syntaxError(`unexpected EOF while parsing (unclosed '${open.char}')`, open.line);
  }
  if (pendingNewline) push('NEWLINE', '\n', line, 1);
  while (indentStack.length > 1) {
    indentStack.pop();
    push('DEDENT', 0, line, 1);
  }
  push('EOF', null, line, 1);
  return tokens;
}

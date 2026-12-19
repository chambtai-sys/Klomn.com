// Klomn builtins, type methods and stdlib modules (math, random).
// Browser-safe: no Node imports. Every builtin receives
// (interp, args, kwargs, line).

import {
  KlomnError, typeError, valueError, indexError, keyError,
  zeroDivisionError, attributeError,
} from './errors.js';
import {
  KlomnTuple, KlomnDict, KlomnSet, KlomnRange, KlomnBuiltin,
  KlomnBoundMethod, KlomnClass, KlomnInstance, KlomnModule, KlomnType,
  KlomnFunction, KlomnSuper, typeName, truthy, encodeKey, pyEquals,
} from './values.js';

function builtin(name, fn) { return new KlomnBuiltin(name, fn); }

function needArgs(name, args, min, max, line) {
  if (args.length < min || args.length > max) {
    const expected = min === max ? `${min}` : `${min} to ${max}`;
    throw typeError(
      `${name}() takes ${expected} argument(s) but ${args.length} were given`, line);
  }
}

function numArg(interp, value, line, what = 'argument') {
  return interp.asNumber(value, line, `${what} must be a number, not '${typeName(value)}'`);
}

function intArg(interp, value, line, what = 'argument') {
  const num = numArg(interp, value, line, what);
  if (!Number.isInteger(num)) {
    throw typeError(`${what} must be an integer, not '${typeName(value)}'`, line);
  }
  return num;
}

function strArg(value, line, what = 'argument') {
  if (typeof value !== 'string') {
    throw typeError(`${what} must be str, not ${typeName(value)}`, line);
  }
  return value;
}

export function makeBuiltins(interp) {
  const builtins = new Map();
  const def = (name, fn) => builtins.set(name, builtin(name, fn));

  def('print', (it, args, kwargs, line) => {
    const sep = kwargs.sep !== undefined && kwargs.sep !== null
      ? strArg(kwargs.sep, line, 'sep') : ' ';
    const end = kwargs.end !== undefined && kwargs.end !== null
      ? strArg(kwargs.end, line, 'end') : '\n';
    it.write(args.map((a) => it.strOf(a)).join(sep) + end);
    return null;
  });

  def('input', (it, args, kwargs, line) => {
    needArgs('input', args, 0, 1, line);
    const prompt = args.length ? it.strOf(args[0]) : '';
    return it.readInput(prompt);
  });

  def('len', (it, args, kwargs, line) => {
    needArgs('len', args, 1, 1, line);
    return it.lengthOf(args[0], line);
  });

  def('range', (it, args, kwargs, line) => {
    needArgs('range', args, 1, 3, line);
    const nums = args.map((a) => intArg(it, a, line, 'range() argument'));
    let start = 0;
    let stop;
    let step = 1;
    if (nums.length === 1) [stop] = nums;
    else if (nums.length === 2) [start, stop] = nums;
    else [start, stop, step] = nums;
    if (step === 0) throw valueError('range() arg 3 must not be zero', line);
    return new KlomnRange(start, stop, step);
  });

  def('str', (it, args, kwargs, line) => {
    needArgs('str', args, 0, 1, line);
    return args.length ? it.strOf(args[0]) : '';
  });
  def('repr', (it, args, kwargs, line) => {
    needArgs('repr', args, 1, 1, line);
    return it.reprOf(args[0]);
  });
  def('bool', (it, args, kwargs, line) => {
    needArgs('bool', args, 0, 1, line);
    return args.length ? it.truthyOf(args[0]) : false;
  });

  def('int', (it, args, kwargs, line) => {
    needArgs('int', args, 0, 2, line);
    if (args.length === 0) return 0;
    const value = args[0];
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'number') {
      if (args.length === 2) throw typeError("int() can't convert non-string with explicit base", line);
      return Math.trunc(value);
    }
    if (typeof value === 'string') {
      const base = args.length === 2 ? intArg(it, args[1], line, 'base') : 10;
      const text = value.trim().replace(/_/g, '');
      const parsed = base === 0
        ? (/^[-+]?0[xX]/.test(text) ? parseInt(text, 16)
          : /^[-+]?0[bB]/.test(text) ? parseInt(text.replace(/^([-+]?)0[bB]/, '$1'), 2)
          : /^[-+]?0[oO]/.test(text) ? parseInt(text.replace(/^([-+]?)0[oO]/, '$1'), 8)
          : parseInt(text, 10))
        : parseInt(text.replace(/^([-+]?)0[xXbBoO]/, '$1'), base);
      const valid = base === 10
        ? /^[-+]?\d+$/.test(text)
        : /^[-+]?[0-9a-zA-Z]+$/.test(text.replace(/^[-+]?0[xXbBoO]/, ''));
      if (!valid || Number.isNaN(parsed)) {
        throw valueError(
          `invalid literal for int() with base ${base}: ${it.reprOf(value)}`, line);
      }
      return parsed;
    }
    if (value instanceof KlomnInstance) {
      const intMethod = value.klass.lookup('__int__');
      if (intMethod) return it.callValue(intMethod, [value], {}, line);
    }
    throw typeError(
      `int() argument must be a string or a number, not '${typeName(value)}'`, line);
  });

  def('float', (it, args, kwargs, line) => {
    needArgs('float', args, 0, 1, line);
    if (args.length === 0) return 0.0;
    const value = args[0];
    if (typeof value === 'boolean') return value ? 1.0 : 0.0;
    if (typeof value === 'number') return value;
    if (typeof value === 'string') {
      const text = value.trim().toLowerCase().replace(/_/g, '');
      if (text === 'inf' || text === '+inf' || text === 'infinity') return Infinity;
      if (text === '-inf' || text === '-infinity') return -Infinity;
      if (text === 'nan') return NaN;
      const parsed = Number(text);
      if (text === '' || Number.isNaN(parsed)) {
        throw valueError(`could not convert string to float: ${it.reprOf(value)}`, line);
      }
      return parsed;
    }
    throw typeError(
      `float() argument must be a string or a number, not '${typeName(value)}'`, line);
  });

  def('list', (it, args, kwargs, line) => {
    needArgs('list', args, 0, 1, line);
    return args.length ? it.iterate(args[0], line) : [];
  });
  def('tuple', (it, args, kwargs, line) => {
    needArgs('tuple', args, 0, 1, line);
    return new KlomnTuple(args.length ? it.iterate(args[0], line) : []);
  });
  def('set', (it, args, kwargs, line) => {
    needArgs('set', args, 0, 1, line);
    const set = new KlomnSet();
    if (args.length) {
      for (const item of it.iterate(args[0], line)) it.setAdd(set, item, line);
    }
    return set;
  });
  def('dict', (it, args, kwargs, line) => {
    needArgs('dict', args, 0, 1, line);
    const dict = new KlomnDict();
    if (args.length) {
      const source = args[0];
      if (source instanceof KlomnDict) {
        for (const [k, e] of source.map) dict.map.set(k, e);
      } else {
        for (const pair of it.iterate(source, line)) {
          const items = it.iterate(pair, line);
          if (items.length !== 2) {
            throw valueError(
              `dictionary update sequence element has length ${items.length}; 2 is required`,
              line);
          }
          it.setItem(dict, items[0], items[1], line);
        }
      }
    }
    for (const [k, v] of Object.entries(kwargs)) it.setItem(dict, k, v, line);
    return dict;
  });

  def('type', (it, args, kwargs, line) => {
    needArgs('type', args, 1, 1, line);
    const value = args[0];
    if (value instanceof KlomnInstance) return value.klass;
    return new KlomnType(typeName(value));
  });

  def('isinstance', (it, args, kwargs, line) => {
    needArgs('isinstance', args, 2, 2, line);
    const [value, classInfo] = args;
    const candidates = classInfo instanceof KlomnTuple ? classInfo.items : [classInfo];
    return candidates.some((candidate) => {
      if (candidate instanceof KlomnBuiltin &&
          ['int', 'float', 'str', 'bool', 'list', 'dict', 'tuple', 'set'].includes(candidate.name)) {
        candidate = new KlomnType(candidate.name);
      }
      if (candidate instanceof KlomnType) {
        if (candidate.name === 'int') {
          return typeof value === 'number' && Number.isInteger(value) ||
            typeof value === 'boolean';
        }
        if (candidate.name === 'float') return typeof value === 'number';
        if (candidate.name === 'bool') return typeof value === 'boolean';
        if (candidate.name === 'object') return true;
        return typeName(value) === candidate.name;
      }
      if (candidate instanceof KlomnClass) {
        return value instanceof KlomnInstance &&
          (value.klass === candidate || it.classIsSubclass(value.klass, candidate.name) &&
            classChainIncludes(value.klass, candidate));
      }
      throw typeError('isinstance() arg 2 must be a type or tuple of types', line);
    });
  });

  def('callable', (it, args, kwargs, line) => {
    needArgs('callable', args, 1, 1, line);
    const v = args[0];
    return v instanceof KlomnFunction || v instanceof KlomnBuiltin ||
      v instanceof KlomnBoundMethod || v instanceof KlomnClass ||
      v instanceof KlomnType ||
      (v instanceof KlomnInstance && !!v.klass.lookup('__call__'));
  });

  def('hasattr', (it, args, kwargs, line) => {
    needArgs('hasattr', args, 2, 2, line);
    try {
      it.getAttribute(args[0], strArg(args[1], line, 'attribute name'), line);
      return true;
    } catch (e) {
      if (e instanceof KlomnError && e.typeName === 'AttributeError') return false;
      throw e;
    }
  });
  def('getattr', (it, args, kwargs, line) => {
    needArgs('getattr', args, 2, 3, line);
    try {
      return it.getAttribute(args[0], strArg(args[1], line, 'attribute name'), line);
    } catch (e) {
      if (e instanceof KlomnError && e.typeName === 'AttributeError' && args.length === 3) {
        return args[2];
      }
      throw e;
    }
  });
  def('setattr', (it, args, kwargs, line) => {
    needArgs('setattr', args, 3, 3, line);
    it.setAttribute(args[0], strArg(args[1], line, 'attribute name'), args[2], line);
    return null;
  });

  def('abs', (it, args, kwargs, line) => {
    needArgs('abs', args, 1, 1, line);
    return Math.abs(numArg(it, args[0], line, 'abs() argument'));
  });
  def('sum', (it, args, kwargs, line) => {
    needArgs('sum', args, 1, 2, line);
    let total = args.length === 2 ? args[1] : 0;
    for (const item of it.iterate(args[0], line)) {
      total = it.binaryOp('+', total, item, line);
    }
    return total;
  });

  const minMax = (name, isMin) => (it, args, kwargs, line) => {
    if (args.length === 0) throw typeError(`${name} expected at least 1 argument, got 0`, line);
    let items;
    if (args.length === 1) items = it.iterate(args[0], line);
    else items = args;
    if (items.length === 0) {
      if (kwargs.default !== undefined) return kwargs.default;
      throw valueError(`${name}() arg is an empty sequence`, line);
    }
    const keyFn = kwargs.key && kwargs.key !== null ? kwargs.key : null;
    let best = items[0];
    let bestKey = keyFn ? it.callValue(keyFn, [best], {}, line) : best;
    for (const item of items.slice(1)) {
      const key = keyFn ? it.callValue(keyFn, [item], {}, line) : item;
      const cmp = it.orderCompare(key, bestKey, line);
      if (isMin ? cmp < 0 : cmp > 0) { best = item; bestKey = key; }
    }
    return best;
  };
  def('min', minMax('min', true));
  def('max', minMax('max', false));

  def('sorted', (it, args, kwargs, line) => {
    needArgs('sorted', args, 1, 1, line);
    const items = it.iterate(args[0], line);
    sortInPlace(it, items, kwargs, line);
    return items;
  });
  def('reversed', (it, args, kwargs, line) => {
    needArgs('reversed', args, 1, 1, line);
    const value = args[0];
    if (typeof value === 'string') return [...value].reverse();
    if (value instanceof KlomnRange) return value.toArray().reverse();
    return it.iterate(value, line).reverse();
  });

  def('enumerate', (it, args, kwargs, line) => {
    needArgs('enumerate', args, 1, 2, line);
    const start = args.length === 2 ? intArg(it, args[1], line, 'start')
      : (kwargs.start !== undefined ? intArg(it, kwargs.start, line, 'start') : 0);
    return it.iterate(args[0], line)
      .map((item, i) => new KlomnTuple([start + i, item]));
  });
  def('zip', (it, args, kwargs, line) => {
    if (args.length === 0) return [];
    const lists = args.map((a) => it.iterate(a, line));
    const length = Math.min(...lists.map((l) => l.length));
    const out = [];
    for (let i = 0; i < length; i++) {
      out.push(new KlomnTuple(lists.map((l) => l[i])));
    }
    return out;
  });
  def('map', (it, args, kwargs, line) => {
    if (args.length < 2) throw typeError('map() requires at least 2 arguments', line);
    const [fn, ...iterables] = args;
    const lists = iterables.map((a) => it.iterate(a, line));
    const length = Math.min(...lists.map((l) => l.length));
    const out = [];
    for (let i = 0; i < length; i++) {
      out.push(it.callValue(fn, lists.map((l) => l[i]), {}, line));
    }
    return out;
  });
  def('filter', (it, args, kwargs, line) => {
    needArgs('filter', args, 2, 2, line);
    const [fn, iterable] = args;
    return it.iterate(iterable, line).filter((item) =>
      fn === null ? it.truthyOf(item) : it.truthyOf(it.callValue(fn, [item], {}, line)));
  });
  def('any', (it, args, kwargs, line) => {
    needArgs('any', args, 1, 1, line);
    return it.iterate(args[0], line).some((item) => it.truthyOf(item));
  });
  def('all', (it, args, kwargs, line) => {
    needArgs('all', args, 1, 1, line);
    return it.iterate(args[0], line).every((item) => it.truthyOf(item));
  });

  def('round', (it, args, kwargs, line) => {
    needArgs('round', args, 1, 2, line);
    const num = numArg(it, args[0], line, 'round() argument');
    if (args.length === 1) return roundHalfEven(num, 0);
    const digits = intArg(it, args[1], line, 'ndigits');
    return roundHalfEven(num, digits);
  });
  def('pow', (it, args, kwargs, line) => {
    needArgs('pow', args, 2, 3, line);
    const base = numArg(it, args[0], line);
    const exp = numArg(it, args[1], line);
    if (args.length === 3) {
      const mod = numArg(it, args[2], line);
      if (mod === 0) throw valueError('pow() 3rd argument cannot be 0', line);
      let result = 1 % mod;
      let b = ((base % mod) + mod) % mod;
      let e = exp;
      if (!Number.isInteger(base) || !Number.isInteger(exp) || !Number.isInteger(mod)) {
        throw typeError('pow() 3rd argument not allowed unless all arguments are integers', line);
      }
      while (e > 0) {
        if (e % 2 === 1) result = (result * b) % mod;
        b = (b * b) % mod;
        e = Math.floor(e / 2);
      }
      return result;
    }
    return it.binaryOp('**', base, exp, line);
  });
  def('divmod', (it, args, kwargs, line) => {
    needArgs('divmod', args, 2, 2, line);
    const a = numArg(it, args[0], line);
    const b = numArg(it, args[1], line);
    if (b === 0) throw zeroDivisionError('integer division or modulo by zero', line);
    return new KlomnTuple([Math.floor(a / b), ((a % b) + b) % b]);
  });
  def('chr', (it, args, kwargs, line) => {
    needArgs('chr', args, 1, 1, line);
    const code = intArg(it, args[0], line, 'chr() argument');
    if (code < 0 || code > 0x10FFFF) throw valueError('chr() arg not in range(0x110000)', line);
    return String.fromCodePoint(code);
  });
  def('ord', (it, args, kwargs, line) => {
    needArgs('ord', args, 1, 1, line);
    const text = strArg(args[0], line, 'ord() argument');
    if ([...text].length !== 1) {
      throw typeError(`ord() expected a character, but string of length ${[...text].length} found`, line);
    }
    return text.codePointAt(0);
  });
  def('hex', (it, args, kwargs, line) => {
    needArgs('hex', args, 1, 1, line);
    const num = intArg(it, args[0], line, 'hex() argument');
    return (num < 0 ? '-0x' : '0x') + Math.abs(num).toString(16);
  });
  def('bin', (it, args, kwargs, line) => {
    needArgs('bin', args, 1, 1, line);
    const num = intArg(it, args[0], line, 'bin() argument');
    return (num < 0 ? '-0b' : '0b') + Math.abs(num).toString(2);
  });
  def('oct', (it, args, kwargs, line) => {
    needArgs('oct', args, 1, 1, line);
    const num = intArg(it, args[0], line, 'oct() argument');
    return (num < 0 ? '-0o' : '0o') + Math.abs(num).toString(8);
  });
  def('format', (it, args, kwargs, line) => {
    needArgs('format', args, 1, 2, line);
    const spec = args.length === 2 ? strArg(args[1], line, 'format spec') : '';
    return it.applyFormatSpec(args[0], spec, line);
  });
  def('super', (it, args, kwargs, line) => {
    needArgs('super', args, 0, 2, line);
    if (args.length === 2) {
      if (!(args[0] instanceof KlomnClass)) {
        throw typeError('super() argument 1 must be a class', line);
      }
      return new KlomnSuper(args[1], args[0]);
    }
    const frame = it.methodFrames[it.methodFrames.length - 1];
    if (!frame || !frame.klass) {
      throw runtimeSuperError(line);
    }
    return new KlomnSuper(frame.instance, frame.klass);
  });
  def('id', (it, args, kwargs, line) => {
    needArgs('id', args, 1, 1, line);
    return objectId(args[0]);
  });
  def('sorted', builtins.get('sorted').fn); // (already defined above; harmless)

  return builtins;
}

function runtimeSuperError(line) {
  return new KlomnError('RuntimeError', 'super(): no arguments and no enclosing method', line);
}

let nextId = 1000;
const idMap = new WeakMap();
function objectId(value) {
  if (value === null) return 0;
  if (typeof value !== 'object') {
    return 100 + Math.abs([...String(value)].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % 100000;
  }
  if (!idMap.has(value)) idMap.set(value, nextId++);
  return idMap.get(value);
}

function classChainIncludes(klass, target) {
  if (klass === target) return true;
  return klass.bases.some((b) => b instanceof KlomnClass && classChainIncludes(b, target));
}

export function roundHalfEven(num, digits) {
  const factor = 10 ** digits;
  const scaled = num * factor;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  let rounded;
  if (diff > 0.5) rounded = floor + 1;
  else if (diff < 0.5) rounded = floor;
  else rounded = floor % 2 === 0 ? floor : floor + 1;
  return rounded / factor;
}

export function sortInPlace(interp, items, kwargs, line) {
  const keyFn = kwargs.key && kwargs.key !== null ? kwargs.key : null;
  const reverse = kwargs.reverse ? truthy(kwargs.reverse) : false;
  const decorated = items.map((item, i) => ({
    item,
    i,
    key: keyFn ? interp.callValue(keyFn, [item], {}, line) : item,
  }));
  decorated.sort((a, b) => {
    const cmp = interp.orderCompare(a.key, b.key, line);
    return cmp !== 0 ? cmp : a.i - b.i;
  });
  if (reverse) decorated.reverse();
  decorated.forEach((entry, i) => { items[i] = entry.item; });
  return items;
}

// ---------- methods ----------

function method(name, fn) {
  return new KlomnBuiltin(name, fn);
}

export function getMethod(interp, object, name, line) {
  if (typeof object === 'string') return stringMethod(object, name);
  if (Array.isArray(object)) return listMethod(object, name);
  if (object instanceof KlomnDict) return dictMethod(object, name);
  if (object instanceof KlomnSet) return setMethod(object, name);
  if (object instanceof KlomnTuple) return tupleMethod(object, name);
  if (object instanceof KlomnRange) return rangeMethod(object, name);
  if (typeof object === 'number') return numberMethod(object, name);
  return undefined;
}

function stringMethod(text, name) {
  const methods = {
    upper: (it, args, kwargs, line) => { needArgs('upper', args, 0, 0, line); return text.toUpperCase(); },
    lower: (it, args, kwargs, line) => { needArgs('lower', args, 0, 0, line); return text.toLowerCase(); },
    title: (it, args, kwargs, line) => {
      needArgs('title', args, 0, 0, line);
      return text.replace(/\b\w/g, (c) => c.toUpperCase())
        .replace(/(\w)(\w*)/g, (m, a, b) => a + b.toLowerCase());
    },
    capitalize: (it, args, kwargs, line) => {
      needArgs('capitalize', args, 0, 0, line);
      return text.length ? text[0].toUpperCase() + text.slice(1).toLowerCase() : text;
    },
    swapcase: (it, args, kwargs, line) => {
      needArgs('swapcase', args, 0, 0, line);
      return [...text].map((c) =>
        c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()).join('');
    },
    strip: (it, args, kwargs, line) => {
      needArgs('strip', args, 0, 1, line);
      return stripChars(text, args[0], line, true, true);
    },
    lstrip: (it, args, kwargs, line) => {
      needArgs('lstrip', args, 0, 1, line);
      return stripChars(text, args[0], line, true, false);
    },
    rstrip: (it, args, kwargs, line) => {
      needArgs('rstrip', args, 0, 1, line);
      return stripChars(text, args[0], line, false, true);
    },
    split: (it, args, kwargs, line) => {
      needArgs('split', args, 0, 2, line);
      const sep = args.length >= 1 && args[0] !== null ? strArg(args[0], line, 'sep') : null;
      const maxsplit = args.length === 2 ? intArg(it, args[1], line, 'maxsplit') : -1;
      if (sep === null) {
        const parts = text.trim() === '' ? [] : text.trim().split(/\s+/);
        if (maxsplit >= 0 && parts.length > maxsplit) {
          // re-split keeping remainder intact (approximation via regex)
          const re = new RegExp(`^\\s*(\\S+(?:\\s+\\S+){0,${Math.max(0, maxsplit - 1)}})\\s+([\\s\\S]*)$`);
          const m = re.exec(text);
          if (m && maxsplit > 0) return [...m[1].split(/\s+/), m[2]];
          return [text.trim()];
        }
        return parts;
      }
      if (sep === '') throw valueError('empty separator', line);
      if (maxsplit < 0) return text.split(sep);
      const out = [];
      let rest = text;
      for (let i = 0; i < maxsplit; i++) {
        const idx = rest.indexOf(sep);
        if (idx === -1) break;
        out.push(rest.slice(0, idx));
        rest = rest.slice(idx + sep.length);
      }
      out.push(rest);
      return out;
    },
    rsplit: (it, args, kwargs, line) => {
      needArgs('rsplit', args, 0, 2, line);
      const sep = args.length >= 1 && args[0] !== null ? strArg(args[0], line, 'sep') : null;
      const maxsplit = args.length === 2 ? intArg(it, args[1], line, 'maxsplit') : -1;
      if (maxsplit < 0) return stringMethod(text, 'split').fn(it, args, kwargs, line);
      if (sep === null) {
        const parts = text.trim() === '' ? [] : text.trim().split(/\s+/);
        if (parts.length <= maxsplit) return parts;
        return [parts.slice(0, parts.length - maxsplit).join(' '),
          ...parts.slice(parts.length - maxsplit)];
      }
      const parts = text.split(sep);
      if (parts.length <= maxsplit + 1) return parts;
      return [parts.slice(0, parts.length - maxsplit).join(sep),
        ...parts.slice(parts.length - maxsplit)];
    },
    splitlines: (it, args, kwargs, line) => {
      needArgs('splitlines', args, 0, 1, line);
      const keep = args.length && truthy(args[0]);
      const parts = text.split('\n');
      if (text.endsWith('\n')) parts.pop();
      return keep ? parts.map((p) => p + '\n') : parts;
    },
    join: (it, args, kwargs, line) => {
      needArgs('join', args, 1, 1, line);
      const items = it.iterate(args[0], line);
      for (const item of items) {
        if (typeof item !== 'string') {
          throw typeError(`sequence item: expected str instance, ${typeName(item)} found`, line);
        }
      }
      return items.join(text);
    },
    replace: (it, args, kwargs, line) => {
      needArgs('replace', args, 2, 3, line);
      const old = strArg(args[0], line, 'old');
      const replacement = strArg(args[1], line, 'new');
      const count = args.length === 3 ? intArg(it, args[2], line, 'count') : -1;
      if (count < 0) return text.split(old).join(replacement);
      let out = '';
      let rest = text;
      for (let i = 0; i < count; i++) {
        const idx = rest.indexOf(old);
        if (idx === -1) break;
        out += rest.slice(0, idx) + replacement;
        rest = rest.slice(idx + old.length);
      }
      return out + rest;
    },
    startswith: (it, args, kwargs, line) => {
      needArgs('startswith', args, 1, 1, line);
      const prefixes = args[0] instanceof KlomnTuple ? args[0].items : [args[0]];
      return prefixes.some((p) => text.startsWith(strArg(p, line, 'prefix')));
    },
    endswith: (it, args, kwargs, line) => {
      needArgs('endswith', args, 1, 1, line);
      const suffixes = args[0] instanceof KlomnTuple ? args[0].items : [args[0]];
      return suffixes.some((s) => text.endsWith(strArg(s, line, 'suffix')));
    },
    find: (it, args, kwargs, line) => {
      needArgs('find', args, 1, 3, line);
      return text.indexOf(strArg(args[0], line, 'sub'),
        args.length >= 2 ? intArg(it, args[1], line, 'start') : 0);
    },
    rfind: (it, args, kwargs, line) => {
      needArgs('rfind', args, 1, 3, line);
      return text.lastIndexOf(strArg(args[0], line, 'sub'));
    },
    index: (it, args, kwargs, line) => {
      needArgs('index', args, 1, 3, line);
      const idx = text.indexOf(strArg(args[0], line, 'sub'));
      if (idx === -1) throw valueError('substring not found', line);
      return idx;
    },
    count: (it, args, kwargs, line) => {
      needArgs('count', args, 1, 1, line);
      const sub = strArg(args[0], line, 'sub');
      if (sub === '') return [...text].length + 1;
      return text.split(sub).length - 1;
    },
    format: (it, args, kwargs, line) => {
      let autoIndex = 0;
      return text.replace(/\{\{|\}\}|\{([^{}]*)\}/g, (whole, field) => {
        if (whole === '{{') return '{';
        if (whole === '}}') return '}';
        const [namePart, ...specParts] = field.split(':');
        const spec = specParts.join(':');
        let value;
        const nameMatch = /^(\d+|[A-Za-z_]\w*)?((?:\[[^\]]+\]|\.\w+)*)$/.exec(namePart);
        if (!nameMatch) throw valueError(`invalid format field '${field}'`, line);
        const [, key, accessors] = nameMatch;
        if (key === undefined || key === '') value = args[autoIndex++];
        else if (/^\d+$/.test(key)) value = args[parseInt(key, 10)];
        else {
          if (!(key in kwargs)) throw keyError(it.reprOf(key), line);
          value = kwargs[key];
        }
        if (value === undefined) throw indexError('replacement index out of range', line);
        const accessorRe = /\[([^\]]+)\]|\.(\w+)/g;
        let m;
        while ((m = accessorRe.exec(accessors ?? '')) !== null) {
          if (m[2] !== undefined) value = it.getAttribute(value, m[2], line);
          else {
            const indexKey = /^\d+$/.test(m[1]) ? parseInt(m[1], 10) : m[1];
            value = it.getItem(value, indexKey, line);
          }
        }
        let conversion = null;
        let formatSpec = spec;
        if (formatSpec.startsWith('!r') || formatSpec.startsWith('!s')) {
          conversion = formatSpec[1];
          formatSpec = formatSpec.slice(2);
        }
        return it.formatValue(value,
          conversion ? `!${conversion}${formatSpec ? ':' + formatSpec : ''}` : formatSpec,
          line);
      });
    },
    zfill: (it, args, kwargs, line) => {
      needArgs('zfill', args, 1, 1, line);
      const width = intArg(it, args[0], line, 'width');
      if (text.length >= width) return text;
      const sign = text.startsWith('-') || text.startsWith('+') ? text[0] : '';
      return sign + '0'.repeat(width - text.length) + text.slice(sign.length);
    },
    center: (it, args, kwargs, line) => padString(text, args, line, 'center'),
    ljust: (it, args, kwargs, line) => padString(text, args, line, 'ljust'),
    rjust: (it, args, kwargs, line) => padString(text, args, line, 'rjust'),
    isdigit: (it, args, kwargs, line) => /^\d+$/.test(text),
    isalpha: (it, args, kwargs, line) => /^[A-Za-z]+$/.test(text),
    isalnum: (it, args, kwargs, line) => /^[A-Za-z0-9]+$/.test(text),
    isspace: (it, args, kwargs, line) => /^\s+$/.test(text),
    isupper: (it, args, kwargs, line) => /[A-Za-z]/.test(text) && text === text.toUpperCase(),
    islower: (it, args, kwargs, line) => /[A-Za-z]/.test(text) && text === text.toLowerCase(),
    partition: (it, args, kwargs, line) => {
      needArgs('partition', args, 1, 1, line);
      const sep = strArg(args[0], line, 'sep');
      const idx = text.indexOf(sep);
      if (idx === -1) return new KlomnTuple([text, '', '']);
      return new KlomnTuple([text.slice(0, idx), sep, text.slice(idx + sep.length)]);
    },
    removeprefix: (it, args, kwargs, line) => {
      needArgs('removeprefix', args, 1, 1, line);
      const prefix = strArg(args[0], line, 'prefix');
      return text.startsWith(prefix) ? text.slice(prefix.length) : text;
    },
    removesuffix: (it, args, kwargs, line) => {
      needArgs('removesuffix', args, 1, 1, line);
      const suffix = strArg(args[0], line, 'suffix');
      return suffix && text.endsWith(suffix) ? text.slice(0, -suffix.length) : text;
    },
  };
  return methods[name] ? method(name, methods[name]) : undefined;
}

function stripChars(text, chars, line, left, right) {
  if (chars === undefined || chars === null) {
    if (left && right) return text.trim();
    if (left) return text.replace(/^\s+/, '');
    return text.replace(/\s+$/, '');
  }
  const set = new Set([...strArg(chars, line, 'chars')]);
  let start = 0;
  let end = text.length;
  if (left) while (start < end && set.has(text[start])) start++;
  if (right) while (end > start && set.has(text[end - 1])) end--;
  return text.slice(start, end);
}

function padString(text, args, line, kind) {
  needArgs(kind, args, 1, 2, line);
  const width = args[0];
  const fill = args.length === 2 ? args[1] : ' ';
  if (typeof fill !== 'string' || [...fill].length !== 1) {
    throw typeError('the fill character must be exactly one character long', line);
  }
  if (text.length >= width) return text;
  const total = width - text.length;
  if (kind === 'ljust') return text + fill.repeat(total);
  if (kind === 'rjust') return fill.repeat(total) + text;
  const leftPad = Math.floor(total / 2) + (total % 2);
  return fill.repeat(leftPad) + text + fill.repeat(total - leftPad);
}

function listMethod(list, name) {
  const methods = {
    append: (it, args, kwargs, line) => {
      needArgs('append', args, 1, 1, line);
      list.push(args[0]);
      return null;
    },
    extend: (it, args, kwargs, line) => {
      needArgs('extend', args, 1, 1, line);
      list.push(...it.iterate(args[0], line));
      return null;
    },
    insert: (it, args, kwargs, line) => {
      needArgs('insert', args, 2, 2, line);
      let index = intArg(it, args[0], line, 'index');
      if (index < 0) index = Math.max(0, index + list.length);
      if (index > list.length) index = list.length;
      list.splice(index, 0, args[1]);
      return null;
    },
    remove: (it, args, kwargs, line) => {
      needArgs('remove', args, 1, 1, line);
      const idx = list.findIndex((item) => it.equalsOf(item, args[0]));
      if (idx === -1) throw valueError('list.remove(x): x not in list', line);
      list.splice(idx, 1);
      return null;
    },
    pop: (it, args, kwargs, line) => {
      needArgs('pop', args, 0, 1, line);
      if (list.length === 0) throw indexError('pop from empty list', line);
      const index = args.length
        ? it.normalizeIndex(args[0], list.length, line, 'list')
        : list.length - 1;
      return list.splice(index, 1)[0];
    },
    clear: (it, args, kwargs, line) => { list.length = 0; return null; },
    index: (it, args, kwargs, line) => {
      needArgs('index', args, 1, 3, line);
      const start = args.length >= 2 ? intArg(it, args[1], line, 'start') : 0;
      const stop = args.length === 3 ? intArg(it, args[2], line, 'stop') : list.length;
      for (let i = Math.max(0, start < 0 ? start + list.length : start);
           i < Math.min(list.length, stop < 0 ? stop + list.length : stop); i++) {
        if (it.equalsOf(list[i], args[0])) return i;
      }
      throw valueError(`${it.reprOf(args[0])} is not in list`, line);
    },
    count: (it, args, kwargs, line) => {
      needArgs('count', args, 1, 1, line);
      return list.filter((item) => it.equalsOf(item, args[0])).length;
    },
    sort: (it, args, kwargs, line) => {
      needArgs('sort', args, 0, 0, line);
      sortInPlace(it, list, kwargs, line);
      return null;
    },
    reverse: (it, args, kwargs, line) => { list.reverse(); return null; },
    copy: (it, args, kwargs, line) => [...list],
  };
  return methods[name] ? method(name, methods[name]) : undefined;
}

function dictMethod(dict, name) {
  const methods = {
    keys: (it, args, kwargs, line) => [...dict.map.values()].map((e) => e.key),
    values: (it, args, kwargs, line) => [...dict.map.values()].map((e) => e.value),
    items: (it, args, kwargs, line) =>
      [...dict.map.values()].map((e) => new KlomnTuple([e.key, e.value])),
    get: (it, args, kwargs, line) => {
      needArgs('get', args, 1, 2, line);
      const encoded = encodeKey(args[0]);
      if (encoded === null) throw typeError(`unhashable type: '${typeName(args[0])}'`, line);
      const entry = dict.map.get(encoded);
      return entry ? entry.value : (args.length === 2 ? args[1] : null);
    },
    pop: (it, args, kwargs, line) => {
      needArgs('pop', args, 1, 2, line);
      const encoded = encodeKey(args[0]);
      const entry = encoded !== null ? dict.map.get(encoded) : undefined;
      if (!entry) {
        if (args.length === 2) return args[1];
        throw keyError(it.reprOf(args[0]), line);
      }
      dict.map.delete(encoded);
      return entry.value;
    },
    popitem: (it, args, kwargs, line) => {
      const entries = [...dict.map.entries()];
      if (entries.length === 0) throw keyError('popitem(): dictionary is empty', line);
      const [encoded, entry] = entries[entries.length - 1];
      dict.map.delete(encoded);
      return new KlomnTuple([entry.key, entry.value]);
    },
    setdefault: (it, args, kwargs, line) => {
      needArgs('setdefault', args, 1, 2, line);
      const encoded = encodeKey(args[0]);
      if (encoded === null) throw typeError(`unhashable type: '${typeName(args[0])}'`, line);
      const entry = dict.map.get(encoded);
      if (entry) return entry.value;
      const value = args.length === 2 ? args[1] : null;
      dict.map.set(encoded, { key: args[0], value });
      return value;
    },
    update: (it, args, kwargs, line) => {
      needArgs('update', args, 0, 1, line);
      if (args.length) {
        const source = args[0];
        if (source instanceof KlomnDict) {
          for (const [k, e] of source.map) dict.map.set(k, e);
        } else {
          for (const pair of it.iterate(source, line)) {
            const items = it.iterate(pair, line);
            if (items.length !== 2) throw valueError('dictionary update sequence has wrong length', line);
            it.setItem(dict, items[0], items[1], line);
          }
        }
      }
      for (const [k, v] of Object.entries(kwargs)) it.setItem(dict, k, v, line);
      return null;
    },
    clear: (it, args, kwargs, line) => { dict.map.clear(); return null; },
    copy: (it, args, kwargs, line) => {
      const copy = new KlomnDict();
      for (const [k, e] of dict.map) copy.map.set(k, e);
      return copy;
    },
  };
  return methods[name] ? method(name, methods[name]) : undefined;
}

function setMethod(set, name) {
  const asSet = (it, value, line) => {
    if (value instanceof KlomnSet) return value;
    const result = new KlomnSet();
    for (const item of it.iterate(value, line)) it.setAdd(result, item, line);
    return result;
  };
  const methods = {
    add: (it, args, kwargs, line) => {
      needArgs('add', args, 1, 1, line);
      it.setAdd(set, args[0], line);
      return null;
    },
    remove: (it, args, kwargs, line) => {
      needArgs('remove', args, 1, 1, line);
      const encoded = encodeKey(args[0]);
      if (encoded === null || !set.map.delete(encoded)) {
        throw keyError(it.reprOf(args[0]), line);
      }
      return null;
    },
    discard: (it, args, kwargs, line) => {
      needArgs('discard', args, 1, 1, line);
      const encoded = encodeKey(args[0]);
      if (encoded !== null) set.map.delete(encoded);
      return null;
    },
    pop: (it, args, kwargs, line) => {
      const first = set.map.entries().next();
      if (first.done) throw keyError('pop from an empty set', line);
      set.map.delete(first.value[0]);
      return first.value[1];
    },
    clear: (it, args, kwargs, line) => { set.map.clear(); return null; },
    copy: (it, args, kwargs, line) => {
      const copy = new KlomnSet();
      for (const [k, v] of set.map) copy.map.set(k, v);
      return copy;
    },
    union: (it, args, kwargs, line) => {
      const result = new KlomnSet();
      for (const [k, v] of set.map) result.map.set(k, v);
      for (const arg of args) {
        for (const [k, v] of asSet(it, arg, line).map) result.map.set(k, v);
      }
      return result;
    },
    intersection: (it, args, kwargs, line) => {
      let result = new KlomnSet();
      for (const [k, v] of set.map) result.map.set(k, v);
      for (const arg of args) {
        const other = asSet(it, arg, line);
        const next = new KlomnSet();
        for (const [k, v] of result.map) if (other.map.has(k)) next.map.set(k, v);
        result = next;
      }
      return result;
    },
    difference: (it, args, kwargs, line) => {
      const result = new KlomnSet();
      for (const [k, v] of set.map) result.map.set(k, v);
      for (const arg of args) {
        for (const k of asSet(it, arg, line).map.keys()) result.map.delete(k);
      }
      return result;
    },
    symmetric_difference: (it, args, kwargs, line) => {
      needArgs('symmetric_difference', args, 1, 1, line);
      const other = asSet(it, args[0], line);
      const result = new KlomnSet();
      for (const [k, v] of set.map) if (!other.map.has(k)) result.map.set(k, v);
      for (const [k, v] of other.map) if (!set.map.has(k)) result.map.set(k, v);
      return result;
    },
    issubset: (it, args, kwargs, line) => {
      needArgs('issubset', args, 1, 1, line);
      const other = asSet(it, args[0], line);
      return [...set.map.keys()].every((k) => other.map.has(k));
    },
    issuperset: (it, args, kwargs, line) => {
      needArgs('issuperset', args, 1, 1, line);
      const other = asSet(it, args[0], line);
      return [...other.map.keys()].every((k) => set.map.has(k));
    },
    isdisjoint: (it, args, kwargs, line) => {
      needArgs('isdisjoint', args, 1, 1, line);
      const other = asSet(it, args[0], line);
      return [...set.map.keys()].every((k) => !other.map.has(k));
    },
    update: (it, args, kwargs, line) => {
      for (const arg of args) {
        for (const [k, v] of asSet(it, arg, line).map) set.map.set(k, v);
      }
      return null;
    },
  };
  return methods[name] ? method(name, methods[name]) : undefined;
}

function tupleMethod(tuple, name) {
  const methods = {
    index: (it, args, kwargs, line) => {
      needArgs('index', args, 1, 1, line);
      const idx = tuple.items.findIndex((item) => it.equalsOf(item, args[0]));
      if (idx === -1) throw valueError('tuple.index(x): x not in tuple', line);
      return idx;
    },
    count: (it, args, kwargs, line) => {
      needArgs('count', args, 1, 1, line);
      return tuple.items.filter((item) => it.equalsOf(item, args[0])).length;
    },
  };
  return methods[name] ? method(name, methods[name]) : undefined;
}

function rangeMethod(range, name) {
  const methods = {
    index: (it, args, kwargs, line) => {
      needArgs('index', args, 1, 1, line);
      const arr = range.toArray();
      const idx = arr.findIndex((item) => pyEquals(item, args[0]));
      if (idx === -1) throw valueError(`${it.reprOf(args[0])} is not in range`, line);
      return idx;
    },
    count: (it, args, kwargs, line) => {
      needArgs('count', args, 1, 1, line);
      return range.toArray().filter((item) => pyEquals(item, args[0])).length;
    },
  };
  if (name === 'start') return range.start;
  if (name === 'stop') return range.stop;
  if (name === 'step') return range.step;
  return methods[name] ? method(name, methods[name]) : undefined;
}

function numberMethod(num, name) {
  const methods = {
    bit_length: (it, args, kwargs, line) => {
      if (!Number.isInteger(num)) {
        throw attributeError("'float' object has no attribute 'bit_length'", line);
      }
      return Math.abs(num).toString(2).replace(/^0$/, '').length;
    },
    is_integer: (it, args, kwargs, line) => Number.isInteger(num),
  };
  return methods[name] ? method(name, methods[name]) : undefined;
}

// ---------- stdlib modules ----------

export function makeModule(interp, path, line) {
  if (path === 'math') return mathModule();
  if (path === 'random') return randomModule(interp);
  throw new KlomnError('ImportError', `No module named '${path}'`, line);
}

function mathModule() {
  const attrs = new Map();
  const fn = (name, f) => attrs.set(name, builtin(name, (it, args, kwargs, line) => {
    needArgs(name, args, 1, 1, line);
    const x = numArg(it, args[0], line, `${name}() argument`);
    const result = f(x, line);
    return result;
  }));
  attrs.set('pi', Math.PI);
  attrs.set('e', Math.E);
  attrs.set('tau', Math.PI * 2);
  attrs.set('inf', Infinity);
  attrs.set('nan', NaN);
  fn('sqrt', (x, line) => {
    if (x < 0) throw valueError('math domain error', line);
    return Math.sqrt(x);
  });
  fn('floor', (x) => Math.floor(x));
  fn('ceil', (x) => Math.ceil(x));
  fn('trunc', (x) => Math.trunc(x));
  fn('fabs', (x) => Math.abs(x));
  fn('sin', Math.sin);
  fn('cos', Math.cos);
  fn('tan', Math.tan);
  fn('asin', (x, line) => domain(x, -1, 1, line) ?? Math.asin(x));
  fn('acos', (x, line) => domain(x, -1, 1, line) ?? Math.acos(x));
  fn('atan', Math.atan);
  fn('sinh', Math.sinh);
  fn('cosh', Math.cosh);
  fn('tanh', Math.tanh);
  fn('exp', Math.exp);
  fn('log', (x, line) => {
    if (x <= 0) throw valueError('math domain error', line);
    return Math.log(x);
  });
  fn('log2', (x, line) => {
    if (x <= 0) throw valueError('math domain error', line);
    return Math.log2(x);
  });
  fn('log10', (x, line) => {
    if (x <= 0) throw valueError('math domain error', line);
    return Math.log10(x);
  });
  fn('degrees', (x) => x * 180 / Math.PI);
  fn('radians', (x) => x * Math.PI / 180);
  fn('isnan', (x) => Number.isNaN(x));
  fn('isinf', (x) => !Number.isFinite(x) && !Number.isNaN(x));
  fn('isfinite', (x) => Number.isFinite(x));
  attrs.set('pow', builtin('pow', (it, args, kwargs, line) => {
    needArgs('pow', args, 2, 2, line);
    return Math.pow(numArg(it, args[0], line), numArg(it, args[1], line));
  }));
  attrs.set('atan2', builtin('atan2', (it, args, kwargs, line) => {
    needArgs('atan2', args, 2, 2, line);
    return Math.atan2(numArg(it, args[0], line), numArg(it, args[1], line));
  }));
  attrs.set('hypot', builtin('hypot', (it, args, kwargs, line) => {
    if (args.length < 2) throw typeError('hypot expected at least 2 arguments', line);
    return Math.hypot(...args.map((a) => numArg(it, a, line)));
  }));
  attrs.set('gcd', builtin('gcd', (it, args, kwargs, line) => {
    if (args.length === 0) return 0;
    let result = 0;
    for (const arg of args) {
      let b = Math.abs(intArg(it, arg, line, 'gcd() argument'));
      let a = result;
      while (b) { [a, b] = [b, a % b]; }
      result = a;
    }
    return result;
  }));
  attrs.set('factorial', builtin('factorial', (it, args, kwargs, line) => {
    needArgs('factorial', args, 1, 1, line);
    const n = intArg(it, args[0], line, 'factorial() argument');
    if (n < 0) throw valueError('factorial() not defined for negative values', line);
    let result = 1;
    for (let i = 2; i <= n; i++) result *= i;
    return result;
  }));
  // log with explicit base: math.log(x, base)
  const plainLog = attrs.get('log');
  attrs.set('log', builtin('log', (it, args, kwargs, line) => {
    if (args.length === 2) {
      const x = numArg(it, args[0], line);
      const base = numArg(it, args[1], line);
      if (x <= 0 || base <= 0 || base === 1) throw valueError('math domain error', line);
      return Math.log(x) / Math.log(base);
    }
    return plainLog.fn(it, args, kwargs, line);
  }));
  return new KlomnModule('math', attrs);
}

function domain(x, lo, hi, line) {
  if (x < lo || x > hi) throw valueError('math domain error', line);
  return null;
}

// Deterministic PRNG (mulberry32) so programs are reproducible with a seed.
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomModule(interp) {
  const attrs = new Map();
  let next = mulberry32(interp.seed ?? 42);
  const def = (name, f) => attrs.set(name, builtin(name, f));
  def('seed', (it, args, kwargs, line) => {
    needArgs('seed', args, 0, 1, line);
    const seed = args.length && args[0] !== null
      ? intArg(it, args[0], line, 'seed') : 42;
    next = mulberry32(seed);
    return null;
  });
  def('random', (it, args, kwargs, line) => {
    needArgs('random', args, 0, 0, line);
    return next();
  });
  def('randint', (it, args, kwargs, line) => {
    needArgs('randint', args, 2, 2, line);
    const a = intArg(it, args[0], line, 'randint() argument');
    const b = intArg(it, args[1], line, 'randint() argument');
    if (b < a) throw valueError(`empty range for randint() (${a} > ${b})`, line);
    return a + Math.floor(next() * (b - a + 1));
  });
  def('randrange', (it, args, kwargs, line) => {
    needArgs('randrange', args, 1, 3, line);
    const nums = args.map((a) => intArg(it, a, line, 'randrange() argument'));
    const range = nums.length === 1 ? new KlomnRange(0, nums[0], 1)
      : new KlomnRange(nums[0], nums[1], nums[2] ?? 1);
    if (range.length === 0) throw valueError('empty range for randrange()', line);
    return range.at(Math.floor(next() * range.length));
  });
  def('choice', (it, args, kwargs, line) => {
    needArgs('choice', args, 1, 1, line);
    const items = it.iterate(args[0], line);
    if (items.length === 0) throw indexError('Cannot choose from an empty sequence', line);
    return items[Math.floor(next() * items.length)];
  });
  def('shuffle', (it, args, kwargs, line) => {
    needArgs('shuffle', args, 1, 1, line);
    if (!Array.isArray(args[0])) {
      throw typeError(`'${typeName(args[0])}' object is not mutable`, line);
    }
    const list = args[0];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return null;
  });
  def('sample', (it, args, kwargs, line) => {
    needArgs('sample', args, 2, 2, line);
    const items = it.iterate(args[0], line);
    const k = intArg(it, args[1], line, 'k');
    if (k < 0 || k > items.length) {
      throw valueError('sample larger than population or is negative', line);
    }
    const pool = [...items];
    const out = [];
    for (let i = 0; i < k; i++) {
      const idx = Math.floor(next() * pool.length);
      out.push(pool.splice(idx, 1)[0]);
    }
    return out;
  });
  def('uniform', (it, args, kwargs, line) => {
    needArgs('uniform', args, 2, 2, line);
    const a = numArg(it, args[0], line);
    const b = numArg(it, args[1], line);
    return a + next() * (b - a);
  });
  return new KlomnModule('random', attrs);
}

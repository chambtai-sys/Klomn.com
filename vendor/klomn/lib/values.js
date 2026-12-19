// Klomn runtime values + Python-flavoured formatting/equality helpers.
// Browser-safe: no Node imports.
//
// Value mapping:
//   int/float -> JS number        str -> JS string     bool -> JS boolean
//   None      -> null             list -> JS Array
//   tuple     -> KlomnTuple       dict -> KlomnDict    set -> KlomnSet
//   range     -> KlomnRange       function/class/instance/module -> classes below

export class KlomnTuple {
  constructor(items) { this.items = items; }
}
export class KlomnDict {
  constructor() { this.map = new Map(); } // encodedKey -> { key, value }
}
export class KlomnSet {
  constructor() { this.map = new Map(); } // encodedKey -> value
}
export class KlomnRange {
  constructor(start, stop, step) {
    this.start = start; this.stop = stop; this.step = step;
  }
  get length() {
    if (this.step > 0) return Math.max(0, Math.ceil((this.stop - this.start) / this.step));
    return Math.max(0, Math.ceil((this.start - this.stop) / -this.step));
  }
  at(i) { return this.start + i * this.step; }
  toArray() {
    const out = [];
    for (let i = 0; i < this.length; i++) out.push(this.at(i));
    return out;
  }
}
export class KlomnFunction {
  constructor({ name, params, vararg, kwarg, body, closure, isLambda = false }) {
    this.name = name; this.params = params; this.vararg = vararg;
    this.kwarg = kwarg; this.body = body; this.closure = closure;
    this.isLambda = isLambda;
  }
}
export class KlomnBuiltin {
  constructor(name, fn) { this.name = name; this.fn = fn; }
}
export class KlomnBoundMethod {
  constructor(receiver, fn, name) {
    this.receiver = receiver; this.fn = fn; this.name = name;
  }
}
export class KlomnClass {
  constructor(name, bases, namespace) {
    this.name = name; this.bases = bases; this.namespace = namespace; // Map
  }
  lookup(name) {
    if (this.namespace.has(name)) return this.namespace.get(name);
    for (const base of this.bases) {
      if (base instanceof KlomnClass) {
        const found = base.lookup(name);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  }
}
export class KlomnInstance {
  constructor(klass) {
    this.klass = klass;
    this.attrs = new Map();
  }
}
export class KlomnSuper {
  constructor(instance, klass) { this.instance = instance; this.klass = klass; }
}
export class KlomnModule {
  constructor(name, attrs) { this.name = name; this.attrs = attrs; } // Map
}
export class KlomnExceptionValue {
  constructor(typeName, message) {
    this.typeName = typeName; this.message = message;
  }
}
export class KlomnType {
  constructor(name) { this.name = name; }
}

export function typeName(v) {
  if (v === null) return 'NoneType';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float';
  if (typeof v === 'string') return 'str';
  if (Array.isArray(v)) return 'list';
  if (v instanceof KlomnTuple) return 'tuple';
  if (v instanceof KlomnDict) return 'dict';
  if (v instanceof KlomnSet) return 'set';
  if (v instanceof KlomnRange) return 'range';
  if (v instanceof KlomnFunction || v instanceof KlomnBuiltin ||
      v instanceof KlomnBoundMethod) return 'function';
  if (v instanceof KlomnClass) return 'type';
  if (v instanceof KlomnType) return 'type';
  if (v instanceof KlomnModule) return 'module';
  if (v instanceof KlomnExceptionValue) return v.typeName;
  if (v instanceof KlomnInstance) return v.klass.name;
  return 'object';
}

export function truthy(v) {
  if (v === null || v === false) return false;
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
  if (typeof v === 'string') return v.length > 0;
  if (Array.isArray(v)) return v.length > 0;
  if (v instanceof KlomnTuple) return v.items.length > 0;
  if (v instanceof KlomnDict || v instanceof KlomnSet) return v.map.size > 0;
  if (v instanceof KlomnRange) return v.length > 0;
  return true;
}

// Hashable-key encoding for dict/set. Returns null when unhashable.
export function encodeKey(v) {
  if (v === null) return 'None:';
  if (typeof v === 'boolean') return 'bool:' + v;
  if (typeof v === 'number') return 'num:' + v; // 1 and 1.0 share a key, like Python
  if (typeof v === 'string') return 'str:' + v;
  if (v instanceof KlomnTuple) {
    const parts = v.items.map(encodeKey);
    if (parts.some((p) => p === null)) return null;
    return 'tuple:(' + parts.join(',') + ')';
  }
  return null;
}

export function pyEquals(a, b) {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (typeof a === 'boolean' && typeof b === 'number') return (a ? 1 : 0) === b;
  if (typeof b === 'boolean' && typeof a === 'number') return a === (b ? 1 : 0);
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => pyEquals(x, b[i]));
  }
  if (a instanceof KlomnTuple && b instanceof KlomnTuple) {
    return a.items.length === b.items.length &&
      a.items.every((x, i) => pyEquals(x, b.items[i]));
  }
  if (a instanceof KlomnDict && b instanceof KlomnDict) {
    if (a.map.size !== b.map.size) return false;
    for (const [k, entry] of a.map) {
      const other = b.map.get(k);
      if (!other || !pyEquals(entry.value, other.value)) return false;
    }
    return true;
  }
  if (a instanceof KlomnSet && b instanceof KlomnSet) {
    if (a.map.size !== b.map.size) return false;
    for (const k of a.map.keys()) if (!b.map.has(k)) return false;
    return true;
  }
  if (a instanceof KlomnRange && b instanceof KlomnRange) {
    return a.length === b.length && a.toArray().every((x, i) => x === b.at(i));
  }
  return false;
}

export function pyIdentical(a, b) {
  if (a === null || b === null) return a === b;
  if (typeof a === 'boolean' || typeof b === 'boolean') return a === b;
  if (typeof a === 'object' && typeof b === 'object') return a === b;
  return a === b; // numbers/strings: value identity (documented simplification)
}

function floatRepr(v) {
  if (Number.isNaN(v)) return 'nan';
  if (v === Infinity) return 'inf';
  if (v === -Infinity) return '-inf';
  if (Number.isInteger(v)) return v.toFixed(1);
  let s = String(v);
  return s;
}

export function pyRepr(v) {
  if (v === null) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'number') {
    return Number.isInteger(v) ? String(v) : floatRepr(v);
  }
  if (typeof v === 'string') {
    const escaped = v
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/\t/g, '\\t')
      .replace(/\r/g, '\\r');
    if (!escaped.includes("'")) return `'${escaped}'`;
    return `"${escaped.replace(/"/g, '\\"')}"`;
  }
  if (Array.isArray(v)) return '[' + v.map(pyRepr).join(', ') + ']';
  if (v instanceof KlomnTuple) {
    if (v.items.length === 1) return `(${pyRepr(v.items[0])},)`;
    return '(' + v.items.map(pyRepr).join(', ') + ')';
  }
  if (v instanceof KlomnDict) {
    const parts = [...v.map.values()].map((e) => `${pyRepr(e.key)}: ${pyRepr(e.value)}`);
    return '{' + parts.join(', ') + '}';
  }
  if (v instanceof KlomnSet) {
    if (v.map.size === 0) return 'set()';
    return '{' + [...v.map.values()].map(pyRepr).join(', ') + '}';
  }
  if (v instanceof KlomnRange) {
    return v.step === 1
      ? `range(${v.start}, ${v.stop})`
      : `range(${v.start}, ${v.stop}, ${v.step})`;
  }
  if (v instanceof KlomnFunction) return `<function ${v.name}>`;
  if (v instanceof KlomnBuiltin) return `<built-in function ${v.name}>`;
  if (v instanceof KlomnBoundMethod) return `<built-in method ${v.name}>`;
  if (v instanceof KlomnClass) return `<class '${v.name}'>`;
  if (v instanceof KlomnType) return `<class '${v.name}'>`;
  if (v instanceof KlomnModule) return `<module '${v.name}'>`;
  if (v instanceof KlomnExceptionValue) {
    return v.message ? `${v.typeName}(${pyRepr(v.message)})` : `${v.typeName}()`;
  }
  if (v instanceof KlomnInstance) return `<${v.klass.name} object>`;
  return String(v);
}

export function pyStr(v) {
  if (typeof v === 'string') return v;
  if (v instanceof KlomnExceptionValue) return v.message;
  return pyRepr(v);
}

// Python slice index resolution. Returns array of indices.
export function sliceIndices(length, lower, upper, step) {
  const s = step === null || step === undefined ? 1 : step;
  if (s === 0) return null; // caller raises ValueError
  const indices = [];
  if (s > 0) {
    let start = lower === null || lower === undefined ? 0 : lower;
    let stop = upper === null || upper === undefined ? length : upper;
    if (start < 0) start += length;
    if (stop < 0) stop += length;
    start = Math.max(0, Math.min(length, start));
    stop = Math.max(0, Math.min(length, stop));
    for (let i = start; i < stop; i += s) indices.push(i);
  } else {
    let start = lower === null || lower === undefined ? length - 1 : lower;
    let stop = upper === null || upper === undefined ? -1 : upper;
    if (start < 0) start += length;
    if (stop < 0 && upper !== null && upper !== undefined) stop += length;
    start = Math.max(-1, Math.min(length - 1, start));
    stop = Math.max(-1, Math.min(length - 1, stop));
    for (let i = start; i > stop; i += s) indices.push(i);
  }
  return indices;
}

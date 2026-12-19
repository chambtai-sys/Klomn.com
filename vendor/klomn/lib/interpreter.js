// Klomn interpreter — tree-walking evaluator for the Klomn Python subset.
// Browser-safe: no Node imports. Host I/O is injected via options.
//
// new Interpreter({ stdout, input, maxSteps, seed })
//   stdout: function(string) | string[] | { write(string) }  (default: collect)
//   input:  function(prompt) -> string | string[] queue      (default: EOFError)
//   maxSteps: execution step budget (default 1_000_000)
// interp.run(codeOrProgram) -> last expression value (or null)
// interp.output             -> collected stdout when no stdout sink was given

import { Parser } from './parser.js';
import {
  KlomnError, EXCEPTION_NAMES, syntaxError, nameError, typeError,
  valueError, zeroDivisionError, indexError, keyError, attributeError,
  runtimeError,
} from './errors.js';
import {
  KlomnTuple, KlomnDict, KlomnSet, KlomnRange, KlomnFunction, KlomnBuiltin,
  KlomnBoundMethod, KlomnClass, KlomnInstance, KlomnModule,
  KlomnExceptionValue, KlomnType, KlomnSuper, typeName, truthy, encodeKey, pyEquals,
  pyIdentical, pyRepr, pyStr, sliceIndices,
} from './values.js';
import { makeBuiltins, getMethod, makeModule } from './builtins.js';

class ReturnSignal { constructor(value) { this.value = value; } }
class BreakSignal {}
class ContinueSignal {}
class RaiseSignal { constructor(exception) { this.exception = exception; } }

export class Env {
  constructor(parent = null, kind = 'function') {
    this.vars = new Map();
    this.parent = parent;
    this.kind = kind;
    this.globalNames = new Set();
    this.nonlocalNames = new Set();
  }
  root() {
    let env = this;
    while (env.parent) env = env.parent;
    return env;
  }
  moduleEnv() {
    let env = this;
    while (env && env.kind !== 'module') env = env.parent;
    return env;
  }
  lookup(name) {
    let env = this;
    while (env) {
      if (env.vars.has(name)) return env.vars.get(name);
      env = env.parent;
    }
    return undefined;
  }
  has(name) { return this.lookup(name) !== undefined; }
}

const EXCEPTION_PARENTS = {
  ZeroDivisionError: 'ArithmeticError',
  OverflowError: 'ArithmeticError',
  IndexError: 'LookupError',
  KeyError: 'LookupError',
  NameError: 'Exception',
  TypeError: 'Exception',
  ValueError: 'Exception',
  AttributeError: 'Exception',
  RuntimeError: 'Exception',
  SyntaxError: 'Exception',
  StopIteration: 'Exception',
  EOFError: 'Exception',
  AssertionError: 'Exception',
  ImportError: 'Exception',
  NotImplementedError: 'Exception',
  ArithmeticError: 'Exception',
  LookupError: 'Exception',
  RecursionError: 'RuntimeError',
};

export function exceptionMatches(thrownName, wantedName) {
  let current = thrownName;
  while (current) {
    if (current === wantedName) return true;
    current = EXCEPTION_PARENTS[current];
    if (current === undefined && thrownName !== 'Exception') current = 'Exception';
    if (current === 'Exception' && wantedName !== 'Exception') return false;
  }
  return wantedName === 'Exception';
}

export class Interpreter {
  constructor(options = {}) {
    this.maxSteps = options.maxSteps ?? 1_000_000;
    this.maxDepth = options.maxDepth ?? 250;
    this.steps = 0;
    this.depth = 0;
    this.seed = options.seed ?? 42;
    this.outputChunks = [];
    this.stdoutOption = options.stdout ?? null;
    this.inputOption = options.input ?? null;
    this.inputQueue = Array.isArray(options.input) ? [...options.input] : null;
    this.exceptionStack = [];
    this.methodFrames = [];
    this.lastValue = null;

    this.builtinsEnv = new Env(null, 'builtins');
    for (const [name, value] of makeBuiltins(this)) {
      this.builtinsEnv.vars.set(name, value);
    }
    for (const name of EXCEPTION_NAMES) {
      if (!this.builtinsEnv.vars.has(name)) {
        this.builtinsEnv.vars.set(name, new KlomnType(name));
      }
    }
    this.builtinsEnv.vars.set('ArithmeticError', new KlomnType('ArithmeticError'));
    this.builtinsEnv.vars.set('LookupError', new KlomnType('LookupError'));
    this.builtinsEnv.vars.set('RecursionError', new KlomnType('RecursionError'));
    this.globalsEnv = new Env(this.builtinsEnv, 'module');
    this.globalsEnv.vars.set('__name__', '__main__');
  }

  get output() { return this.outputChunks.join(''); }
  get globals() { return this.globalsEnv.vars; }
  getGlobal(name) { return this.globalsEnv.vars.get(name); }

  write(text) {
    if (typeof this.stdoutOption === 'function') this.stdoutOption(text);
    else if (Array.isArray(this.stdoutOption)) this.stdoutOption.push(text);
    else if (this.stdoutOption && typeof this.stdoutOption.write === 'function') {
      this.stdoutOption.write(text);
    } else {
      this.outputChunks.push(text);
    }
  }

  readInput(prompt) {
    if (prompt) this.write(prompt);
    if (typeof this.inputOption === 'function') {
      const value = this.inputOption(prompt);
      if (value === null || value === undefined) {
        throw new KlomnError('EOFError', 'EOF when reading a line');
      }
      return String(value).replace(/\n$/, '');
    }
    if (this.inputQueue) {
      if (this.inputQueue.length === 0) {
        throw new KlomnError('EOFError', 'EOF when reading a line');
      }
      return String(this.inputQueue.shift());
    }
    throw new KlomnError('EOFError', 'input() is not available in this host');
  }

  step(line) {
    if (++this.steps > this.maxSteps) {
      throw runtimeError(
        `step limit exceeded (${this.maxSteps}) — possible infinite loop`, line);
    }
  }

  run(codeOrProgram) {
    const program = typeof codeOrProgram === 'string'
      ? Parser.parse(codeOrProgram)
      : codeOrProgram;
    this.lastValue = null;
    try {
      this.execBlock(program.body, this.globalsEnv);
    } catch (e) {
      if (e instanceof RangeError) {
        throw new KlomnError('RecursionError', 'maximum recursion depth exceeded', null);
      }
      if (e instanceof RaiseSignal) {
        throw new KlomnError(e.exception.typeName, e.exception.message,
          e.exception.line ?? null);
      }
      throw e;
    }
    return this.lastValue;
  }

  // REPL helper: returns { value, isExpression }
  runRepl(code) {
    const program = Parser.parse(code);
    if (program.body.length === 1 && program.body[0].kind === 'ExprStmt') {
      const value = this.evalExpr(program.body[0].value, this.globalsEnv);
      this.lastValue = value;
      return { value, isExpression: true };
    }
    this.execBlock(program.body, this.globalsEnv);
    return { value: null, isExpression: false };
  }

  // ---------- statements ----------

  execBlock(body, env) {
    for (const stmt of body) this.execStmt(stmt, env);
  }

  execStmt(node, env) {
    this.step(node.line);
    switch (node.kind) {
      case 'Pass': return;
      case 'ExprStmt': {
        const value = this.evalExpr(node.value, env);
        if (env.kind === 'module') this.lastValue = value;
        return;
      }
      case 'Assign': {
        const value = this.evalExpr(node.value, env);
        for (const target of node.targets) this.assignTarget(target, value, env);
        return;
      }
      case 'AugAssign': {
        const current = this.evalTargetValue(node.target, env);
        const rhs = this.evalExpr(node.value, env);
        // list += iterable mutates in place, like Python
        if (node.op === '+' && Array.isArray(current)) {
          current.push(...this.iterate(rhs, node.line));
          return;
        }
        const result = this.binaryOp(node.op, current, rhs, node.line);
        this.assignTarget(node.target, result, env);
        return;
      }
      case 'If': {
        for (const branch of node.branches) {
          if (truthy(this.evalExpr(branch.test, env))) {
            this.execBlock(branch.body, env);
            return;
          }
        }
        if (node.elseBody) this.execBlock(node.elseBody, env);
        return;
      }
      case 'While': {
        let broke = false;
        while (truthy(this.evalExpr(node.test, env))) {
          this.step(node.line);
          try {
            this.execBlock(node.body, env);
          } catch (e) {
            if (e instanceof BreakSignal) { broke = true; break; }
            if (e instanceof ContinueSignal) continue;
            throw e;
          }
        }
        if (!broke && node.elseBody) this.execBlock(node.elseBody, env);
        return;
      }
      case 'For': {
        const iterable = this.evalExpr(node.iterable, env);
        let broke = false;
        for (const item of this.iterateLazy(iterable, node.line)) {
          this.step(node.line);
          this.assignTarget(node.target, item, env);
          try {
            this.execBlock(node.body, env);
          } catch (e) {
            if (e instanceof BreakSignal) { broke = true; break; }
            if (e instanceof ContinueSignal) continue;
            throw e;
          }
        }
        if (!broke && node.elseBody) this.execBlock(node.elseBody, env);
        return;
      }
      case 'FunctionDef': {
        const fn = this.makeFunction(node, env, node.name);
        this.assignName(node.name, fn, env);
        return;
      }
      case 'ClassDef': {
        const bases = node.bases.map((b) => this.evalExpr(b, env));
        for (const base of bases) {
          if (!(base instanceof KlomnClass) && !(base instanceof KlomnType)) {
            throw typeError(`base class must be a class, got ${typeName(base)}`, node.line);
          }
        }
        const classEnv = new Env(env, 'class');
        classEnv.vars.set('__name__', node.name);
        this.execBlock(node.body, classEnv);
        const klass = new KlomnClass(node.name, bases, classEnv.vars);
        this.assignName(node.name, klass, env);
        return;
      }
      case 'Return':
        throw new ReturnSignal(node.value ? this.evalExpr(node.value, env) : null);
      case 'Break': throw new BreakSignal();
      case 'Continue': throw new ContinueSignal();
      case 'Raise': {
        if (!node.value) {
          const current = this.exceptionStack[this.exceptionStack.length - 1];
          if (!current) throw runtimeError('no active exception to re-raise', node.line);
          throw new RaiseSignal(current);
        }
        const value = this.evalExpr(node.value, env);
        const exception = this.toException(value, node.line);
        if (exception.line === undefined) exception.line = node.line;
        throw new RaiseSignal(exception);
      }
      case 'Try': return this.execTry(node, env);
      case 'Assert': {
        if (!truthy(this.evalExpr(node.test, env))) {
          const message = node.message
            ? this.strOf(this.evalExpr(node.message, env))
            : '';
          throw new KlomnError('AssertionError', message, node.line);
        }
        return;
      }
      case 'Import': {
        for (const { path, alias } of node.names) {
          const mod = makeModule(this, path, node.line);
          this.assignName(alias ?? path.split('.')[0], mod, env);
        }
        return;
      }
      case 'FromImport': {
        const mod = makeModule(this, node.path, node.line);
        for (const { name, alias } of node.names) {
          if (name === '*') {
            for (const [k, v] of mod.attrs) {
              if (!k.startsWith('_')) this.assignName(k, v, env);
            }
          } else if (mod.attrs.has(name)) {
            this.assignName(alias ?? name, mod.attrs.get(name), env);
          } else {
            throw new KlomnError(
              'ImportError', `cannot import name '${name}' from '${node.path}'`, node.line);
          }
        }
        return;
      }
      case 'Global':
        for (const name of node.names) env.globalNames.add(name);
        return;
      case 'Nonlocal':
        for (const name of node.names) env.nonlocalNames.add(name);
        return;
      case 'Delete': {
        for (const target of node.targets) this.deleteTarget(target, env);
        return;
      }
      default:
        throw runtimeError(`unsupported statement '${node.kind}'`, node.line);
    }
  }

  execTry(node, env) {
    let pending = null;
    let sawException = false;
    try {
      try {
        this.execBlock(node.body, env);
      } catch (e) {
        sawException = true;
        const exception = this.catchable(e);
        if (exception === null) throw e;
        let handled = false;
        for (const handler of node.handlers) {
          if (handler.type === null || this.handlerMatches(handler.type, exception, env)) {
            handled = true;
            this.exceptionStack.push(exception);
            try {
              if (handler.name) this.assignName(handler.name, exception, env);
              this.execBlock(handler.body, env);
            } finally {
              this.exceptionStack.pop();
              if (handler.name) env.vars.delete(handler.name);
            }
            break;
          }
        }
        if (!handled) throw e;
      }
      if (node.elseBody && !sawException) this.execBlock(node.elseBody, env);
    } catch (e) {
      pending = e;
    }
    if (node.finallyBody) this.execBlock(node.finallyBody, env);
    if (pending) throw pending;
  }

  // Convert a thrown JS value to a Klomn exception value, or null if the
  // signal must propagate (return/break/continue).
  catchable(e) {
    if (e instanceof RaiseSignal) return e.exception;
    if (e instanceof KlomnError) {
      const value = new KlomnExceptionValue(e.typeName, e.message);
      value.line = e.line;
      return value;
    }
    return null;
  }

  handlerMatches(typeNode, exception, env) {
    const typeValue = this.evalExpr(typeNode, env);
    const candidates = typeValue instanceof KlomnTuple ? typeValue.items : [typeValue];
    for (const candidate of candidates) {
      let wanted = null;
      if (candidate instanceof KlomnType) wanted = candidate.name;
      else if (candidate instanceof KlomnClass) wanted = candidate.name;
      else {
        throw typeError('catching classes that do not inherit from Exception is not allowed',
          typeNode.line);
      }
      if (exceptionMatches(exception.typeName, wanted)) return true;
      // user-defined exception subclass: walk its class bases by name
      if (exception.klass && this.classIsSubclass(exception.klass, wanted)) return true;
    }
    return false;
  }

  classIsSubclass(klass, wantedName) {
    if (klass.name === wantedName) return true;
    for (const base of klass.bases) {
      if (base instanceof KlomnType && exceptionMatches(base.name, wantedName)) return true;
      if (base instanceof KlomnClass && this.classIsSubclass(base, wantedName)) return true;
    }
    return false;
  }

  toException(value, line) {
    if (value instanceof KlomnExceptionValue) return value;
    if (value instanceof KlomnType && EXCEPTION_NAMES.includes(value.name)) {
      return new KlomnExceptionValue(value.name, '');
    }
    if (value instanceof KlomnClass) {
      const exception = new KlomnExceptionValue(value.name, '');
      exception.klass = value;
      return exception;
    }
    if (value instanceof KlomnInstance) {
      const exception = new KlomnExceptionValue(
        value.klass.name, value.attrs.has('args') ? this.strOf(value.attrs.get('args')) : '');
      exception.klass = value.klass;
      exception.instance = value;
      return exception;
    }
    throw typeError('exceptions must derive from BaseException', line);
  }

  makeFunction(node, env, name) {
    // Methods must not capture the class namespace (Python semantics).
    const closure = env.kind === 'class' ? env.parent : env;
    const params = node.params.map((p) => ({
      name: p.name,
      keywordOnly: p.keywordOnly,
      hasDefault: p.default !== null,
      defaultValue: p.default !== null ? this.evalExpr(p.default, env) : undefined,
    }));
    return new KlomnFunction({
      name: name ?? '<lambda>',
      params,
      vararg: node.vararg,
      kwarg: node.kwarg,
      body: node.body,
      closure,
      isLambda: node.kind === 'Lambda',
    });
  }

  assignName(name, value, env) {
    if (env.globalNames.has(name)) {
      (env.moduleEnv() ?? this.globalsEnv).vars.set(name, value);
      return;
    }
    if (env.nonlocalNames.has(name)) {
      let scope = env.parent;
      while (scope && scope.kind !== 'function' && scope.kind !== 'comprehension') {
        scope = scope.parent;
      }
      if (!scope) throw syntaxError(`no binding for nonlocal '${name}' found`, null);
      scope.vars.set(name, value);
      return;
    }
    env.vars.set(name, value);
  }

  evalTargetValue(target, env) {
    return this.evalExpr(target, env);
  }

  assignTarget(target, value, env) {
    switch (target.kind) {
      case 'Name':
        this.assignName(target.id, value, env);
        return;
      case 'Attribute': {
        const object = this.evalExpr(target.object, env);
        this.setAttribute(object, target.name, value, target.line);
        return;
      }
      case 'Subscript': {
        const object = this.evalExpr(target.object, env);
        if (target.index.kind === 'Slice') {
          const [lower, upper, step] = this.evalSlice(target.index, env);
          this.setSlice(object, lower, upper, step, value, target.line);
        } else {
          const index = this.evalExpr(target.index, env);
          this.setItem(object, index, value, target.line);
        }
        return;
      }
      case 'Tuple':
      case 'List': {
        const items = this.iterate(value, target.line);
        const elements = target.elements;
        const starredAt = elements.findIndex((el) => el.kind === 'Starred');
        if (starredAt === -1) {
          if (items.length < elements.length) {
            throw valueError(
              `not enough values to unpack (expected ${elements.length}, got ${items.length})`,
              target.line);
          }
          if (items.length > elements.length) {
            throw valueError(
              `too many values to unpack (expected ${elements.length})`, target.line);
          }
          elements.forEach((el, i) => this.assignTarget(el, items[i], env));
        } else {
          const before = starredAt;
          const after = elements.length - starredAt - 1;
          if (items.length < before + after) {
            throw valueError(
              `not enough values to unpack (expected at least ${before + after}, got ${items.length})`,
              target.line);
          }
          for (let i = 0; i < before; i++) this.assignTarget(elements[i], items[i], env);
          const middle = items.slice(before, items.length - after);
          this.assignTarget(elements[starredAt].value, middle, env);
          for (let i = 0; i < after; i++) {
            this.assignTarget(elements[starredAt + 1 + i], items[items.length - after + i], env);
          }
        }
        return;
      }
      case 'Starred':
        this.assignTarget(target.value, value, env);
        return;
      default:
        throw syntaxError('cannot assign to this expression', target.line);
    }
  }

  deleteTarget(target, env) {
    if (target.kind === 'Name') {
      if (!env.vars.delete(target.id)) {
        throw nameError(`name '${target.id}' is not defined`, target.line);
      }
      return;
    }
    if (target.kind === 'Subscript') {
      const object = this.evalExpr(target.object, env);
      const index = this.evalExpr(target.index, env);
      if (Array.isArray(object)) {
        const i = this.normalizeIndex(index, object.length, target.line, 'list');
        object.splice(i, 1);
        return;
      }
      if (object instanceof KlomnDict) {
        const encoded = encodeKey(index);
        if (encoded === null || !object.map.delete(encoded)) {
          throw keyError(this.reprOf(index), target.line);
        }
        return;
      }
      throw typeError(`'${typeName(object)}' object does not support item deletion`, target.line);
    }
    if (target.kind === 'Attribute') {
      const object = this.evalExpr(target.object, env);
      if (object instanceof KlomnInstance && object.attrs.delete(target.name)) return;
      throw attributeError(
        `'${typeName(object)}' object has no attribute '${target.name}'`, target.line);
    }
    throw syntaxError('cannot delete this expression', target.line);
  }

  setAttribute(object, name, value, line) {
    if (object instanceof KlomnInstance) { object.attrs.set(name, value); return; }
    if (object instanceof KlomnClass) { object.namespace.set(name, value); return; }
    if (object instanceof KlomnModule) { object.attrs.set(name, value); return; }
    throw attributeError(
      `'${typeName(object)}' object has no attribute '${name}'`, line);
  }

  setItem(object, index, value, line) {
    if (Array.isArray(object)) {
      const i = this.normalizeIndex(index, object.length, line, 'list');
      object[i] = value;
      return;
    }
    if (object instanceof KlomnDict) {
      const encoded = encodeKey(index);
      if (encoded === null) {
        throw typeError(`unhashable type: '${typeName(index)}'`, line);
      }
      object.map.set(encoded, { key: index, value });
      return;
    }
    if (typeof object === 'string') {
      throw typeError("'str' object does not support item assignment", line);
    }
    if (object instanceof KlomnTuple) {
      throw typeError("'tuple' object does not support item assignment", line);
    }
    if (object instanceof KlomnInstance) {
      const setitem = object.klass.lookup('__setitem__');
      if (setitem) {
        this.callValue(setitem, [object, index, value], {}, line);
        return;
      }
    }
    throw typeError(`'${typeName(object)}' object is not subscriptable`, line);
  }

  setSlice(object, lower, upper, step, value, line) {
    if (!Array.isArray(object)) {
      throw typeError(`'${typeName(object)}' object does not support slice assignment`, line);
    }
    const indices = sliceIndices(object.length, lower, upper, step ?? 1);
    if (indices === null) throw valueError('slice step cannot be zero', line);
    const items = this.iterate(value, line);
    if ((step ?? 1) === 1) {
      const start = indices.length ? indices[0]
        : Math.max(0, Math.min(object.length,
            lower === null ? 0 : (lower < 0 ? lower + object.length : lower)));
      object.splice(start, indices.length, ...items);
    } else {
      if (items.length !== indices.length) {
        throw valueError(
          `attempt to assign sequence of size ${items.length} to extended slice of size ${indices.length}`,
          line);
      }
      indices.forEach((idx, i) => { object[idx] = items[i]; });
    }
  }

  normalizeIndex(index, length, line, what) {
    if (typeof index === 'boolean') index = index ? 1 : 0;
    if (typeof index !== 'number' || !Number.isInteger(index)) {
      throw typeError(`${what} indices must be integers, not ${typeName(index)}`, line);
    }
    const i = index < 0 ? index + length : index;
    if (i < 0 || i >= length) throw indexError(`${what} index out of range`, line);
    return i;
  }

  // ---------- iteration helpers ----------

  iterate(value, line) {
    return [...this.iterateLazy(value, line)];
  }

  *iterateLazy(value, line) {
    if (Array.isArray(value)) { yield* [...value]; return; }
    if (typeof value === 'string') { yield* [...value]; return; }
    if (value instanceof KlomnTuple) { yield* value.items; return; }
    if (value instanceof KlomnDict) {
      for (const entry of value.map.values()) yield entry.key;
      return;
    }
    if (value instanceof KlomnSet) { yield* value.map.values(); return; }
    if (value instanceof KlomnRange) {
      for (let i = 0; i < value.length; i++) yield value.at(i);
      return;
    }
    if (value instanceof KlomnInstance) {
      const iter = value.klass.lookup('__iter__');
      if (iter) {
        const result = this.callValue(iter, [value], {}, line);
        yield* this.iterateLazy(result, line);
        return;
      }
    }
    throw typeError(`'${typeName(value)}' object is not iterable`, line);
  }

  isIterable(value) {
    return Array.isArray(value) || typeof value === 'string' ||
      value instanceof KlomnTuple || value instanceof KlomnDict ||
      value instanceof KlomnSet || value instanceof KlomnRange ||
      (value instanceof KlomnInstance && !!value.klass.lookup('__iter__'));
  }

  lengthOf(value, line) {
    if (typeof value === 'string' || Array.isArray(value)) return value.length;
    if (value instanceof KlomnTuple) return value.items.length;
    if (value instanceof KlomnDict || value instanceof KlomnSet) return value.map.size;
    if (value instanceof KlomnRange) return value.length;
    if (value instanceof KlomnInstance) {
      const len = value.klass.lookup('__len__');
      if (len) return this.callValue(len, [value], {}, line);
    }
    throw typeError(`object of type '${typeName(value)}' has no len()`, line);
  }

  strOf(value) {
    if (value instanceof KlomnExceptionValue &&
        value.typeName === 'KeyError' && value.fromConstructor) {
      return this.reprOf(value.message);
    }
    if (value instanceof KlomnInstance) {
      const str = value.klass.lookup('__str__');
      if (str) return String(this.callValue(str, [value], {}, null));
      const repr = value.klass.lookup('__repr__');
      if (repr) return String(this.callValue(repr, [value], {}, null));
    }
    if (Array.isArray(value) || value instanceof KlomnTuple ||
        value instanceof KlomnDict || value instanceof KlomnSet) {
      return this.reprOf(value);
    }
    return pyStr(value);
  }

  reprOf(value) {
    if (value instanceof KlomnInstance) {
      const repr = value.klass.lookup('__repr__');
      if (repr) return String(this.callValue(repr, [value], {}, null));
    }
    if (Array.isArray(value)) return '[' + value.map((v) => this.reprOf(v)).join(', ') + ']';
    if (value instanceof KlomnTuple) {
      if (value.items.length === 1) return `(${this.reprOf(value.items[0])},)`;
      return '(' + value.items.map((v) => this.reprOf(v)).join(', ') + ')';
    }
    if (value instanceof KlomnDict) {
      return '{' + [...value.map.values()]
        .map((e) => `${this.reprOf(e.key)}: ${this.reprOf(e.value)}`).join(', ') + '}';
    }
    if (value instanceof KlomnSet) {
      if (value.map.size === 0) return 'set()';
      return '{' + [...value.map.values()].map((v) => this.reprOf(v)).join(', ') + '}';
    }
    return pyRepr(value);
  }

  truthyOf(value) {
    if (value instanceof KlomnInstance) {
      const bool = value.klass.lookup('__bool__');
      if (bool) return truthy(this.callValue(bool, [value], {}, null));
      const len = value.klass.lookup('__len__');
      if (len) return this.callValue(len, [value], {}, null) !== 0;
    }
    return truthy(value);
  }

  // ---------- expressions ----------

  evalExpr(node, env) {
    switch (node.kind) {
      case 'Constant': return node.value;
      case 'Name': {
        const value = env.lookup(node.id);
        if (value === undefined) {
          throw nameError(`name '${node.id}' is not defined`, node.line);
        }
        return value;
      }
      case 'List': {
        const out = [];
        for (const el of node.elements) {
          if (el.kind === 'Starred') out.push(...this.iterate(this.evalExpr(el.value, env), el.line));
          else out.push(this.evalExpr(el, env));
        }
        return out;
      }
      case 'Tuple': {
        const out = [];
        for (const el of node.elements) {
          if (el.kind === 'Starred') out.push(...this.iterate(this.evalExpr(el.value, env), el.line));
          else out.push(this.evalExpr(el, env));
        }
        return new KlomnTuple(out);
      }
      case 'Set': {
        const set = new KlomnSet();
        for (const el of node.elements) {
          if (el.kind === 'Starred') {
            for (const item of this.iterate(this.evalExpr(el.value, env), el.line)) {
              this.setAdd(set, item, el.line);
            }
          } else {
            this.setAdd(set, this.evalExpr(el, env), el.line);
          }
        }
        return set;
      }
      case 'Dict': {
        const dict = new KlomnDict();
        for (const pair of node.pairs) {
          if (pair.key === null) {
            const other = this.evalExpr(pair.value, env);
            if (!(other instanceof KlomnDict)) {
              throw typeError(`'${typeName(other)}' object is not a mapping`, node.line);
            }
            for (const [k, entry] of other.map) dict.map.set(k, entry);
          } else {
            const key = this.evalExpr(pair.key, env);
            const value = this.evalExpr(pair.value, env);
            this.setItem(dict, key, value, node.line);
          }
        }
        return dict;
      }
      case 'FString': {
        let out = '';
        for (const part of node.parts) {
          if (part.text !== undefined) out += part.text;
          else {
            const value = this.evalExpr(part.expr, env);
            out += this.formatValue(value, part.spec, node.line);
          }
        }
        return out;
      }
      case 'BoolOp': {
        const left = this.evalExpr(node.left, env);
        if (node.op === 'and') {
          return this.truthyOf(left) ? this.evalExpr(node.right, env) : left;
        }
        return this.truthyOf(left) ? left : this.evalExpr(node.right, env);
      }
      case 'Unary': {
        const operand = this.evalExpr(node.operand, env);
        if (node.op === 'not') return !this.truthyOf(operand);
        const num = this.asNumber(operand, node.line, `bad operand type for unary ${node.op}`);
        if (node.op === '-') return -num;
        if (node.op === '+') return +num;
        if (node.op === '~') {
          if (!Number.isInteger(num)) {
            throw typeError(`bad operand type for unary ~: '${typeName(operand)}'`, node.line);
          }
          return ~num;
        }
        throw runtimeError(`unsupported unary operator ${node.op}`, node.line);
      }
      case 'Binary': {
        const left = this.evalExpr(node.left, env);
        const right = this.evalExpr(node.right, env);
        return this.binaryOp(node.op, left, right, node.line);
      }
      case 'Compare': {
        let left = this.evalExpr(node.left, env);
        for (let i = 0; i < node.ops.length; i++) {
          const right = this.evalExpr(node.comparators[i], env);
          if (!this.compareOp(node.ops[i], left, right, node.line)) return false;
          left = right;
        }
        return true;
      }
      case 'IfExp':
        return this.truthyOf(this.evalExpr(node.test, env))
          ? this.evalExpr(node.body, env)
          : this.evalExpr(node.orelse, env);
      case 'Lambda':
        return this.makeFunction(node, env, '<lambda>');
      case 'ListComp':
      case 'SetComp':
      case 'DictComp':
        return this.evalComprehension(node, env);
      case 'Call': {
        const func = this.evalExpr(node.func, env);
        const args = [];
        for (const arg of node.args) {
          if (arg.kind === 'Starred') {
            args.push(...this.iterate(this.evalExpr(arg.value, env), arg.line));
          } else {
            args.push(this.evalExpr(arg, env));
          }
        }
        const kwargs = {};
        for (const kw of node.kwargs) {
          if (kw.name === null) {
            const other = this.evalExpr(kw.value, env);
            if (!(other instanceof KlomnDict)) {
              throw typeError('argument of type is not a mapping', node.line);
            }
            for (const entry of other.map.values()) {
              if (typeof entry.key !== 'string') {
                throw typeError('keywords must be strings', node.line);
              }
              kwargs[entry.key] = entry.value;
            }
          } else {
            if (kw.name in kwargs) {
              throw typeError(`got multiple values for keyword argument '${kw.name}'`, node.line);
            }
            kwargs[kw.name] = this.evalExpr(kw.value, env);
          }
        }
        return this.callValue(func, args, kwargs, node.line);
      }
      case 'Attribute': {
        const object = this.evalExpr(node.object, env);
        return this.getAttribute(object, node.name, node.line);
      }
      case 'Subscript': {
        const object = this.evalExpr(node.object, env);
        if (node.index.kind === 'Slice') {
          const [lower, upper, step] = this.evalSlice(node.index, env);
          return this.getSlice(object, lower, upper, step, node.line);
        }
        const index = this.evalExpr(node.index, env);
        return this.getItem(object, index, node.line);
      }
      case 'Starred':
        throw syntaxError('starred expression is not allowed here', node.line);
      default:
        throw runtimeError(`unsupported expression '${node.kind}'`, node.line);
    }
  }

  setAdd(set, value, line) {
    const encoded = encodeKey(value);
    if (encoded === null) throw typeError(`unhashable type: '${typeName(value)}'`, line);
    set.map.set(encoded, value);
  }

  evalComprehension(node, env) {
    const compEnv = new Env(env, 'comprehension');
    let result;
    if (node.kind === 'ListComp') result = [];
    else if (node.kind === 'SetComp') result = new KlomnSet();
    else result = new KlomnDict();

    const runClause = (index) => {
      if (index === node.clauses.length) {
        if (node.kind === 'ListComp') {
          result.push(this.evalExpr(node.element, compEnv));
        } else if (node.kind === 'SetComp') {
          this.setAdd(result, this.evalExpr(node.element, compEnv), node.line);
        } else {
          const key = this.evalExpr(node.keyElement, compEnv);
          const value = this.evalExpr(node.element, compEnv);
          this.setItem(result, key, value, node.line);
        }
        return;
      }
      const clause = node.clauses[index];
      // outermost iterable is evaluated in the enclosing scope (Python rule)
      const iterableEnv = index === 0 ? env : compEnv;
      const iterable = this.evalExpr(clause.iterable, iterableEnv);
      for (const item of this.iterateLazy(iterable, clause.line)) {
        this.step(clause.line);
        this.assignTarget(clause.target, item, compEnv);
        if (clause.conditions.every((c) => this.truthyOf(this.evalExpr(c, compEnv)))) {
          runClause(index + 1);
        }
      }
    };
    runClause(0);
    return result;
  }

  evalSlice(node, env) {
    const part = (expr) => {
      if (!expr) return null;
      const value = this.evalExpr(expr, env);
      if (value === null) return null;
      if (typeof value === 'boolean') return value ? 1 : 0;
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        throw typeError('slice indices must be integers or None', node.line);
      }
      return value;
    };
    return [part(node.lower), part(node.upper), part(node.step)];
  }

  getSlice(object, lower, upper, step, line) {
    const s = step ?? 1;
    if (s === 0) throw valueError('slice step cannot be zero', line);
    if (typeof object === 'string') {
      const chars = [...object];
      return sliceIndices(chars.length, lower, upper, s).map((i) => chars[i]).join('');
    }
    if (Array.isArray(object)) {
      return sliceIndices(object.length, lower, upper, s).map((i) => object[i]);
    }
    if (object instanceof KlomnTuple) {
      return new KlomnTuple(
        sliceIndices(object.items.length, lower, upper, s).map((i) => object.items[i]));
    }
    if (object instanceof KlomnRange) {
      const arr = object.toArray();
      const picked = sliceIndices(arr.length, lower, upper, s).map((i) => arr[i]);
      if (picked.length === 0) return new KlomnRange(0, 0, 1);
      const newStep = object.step * s;
      return new KlomnRange(picked[0], picked[picked.length - 1] + newStep, newStep);
    }
    throw typeError(`'${typeName(object)}' object is not subscriptable`, line);
  }

  getItem(object, index, line) {
    if (Array.isArray(object)) {
      return object[this.normalizeIndex(index, object.length, line, 'list')];
    }
    if (typeof object === 'string') {
      const chars = [...object];
      return chars[this.normalizeIndex(index, chars.length, line, 'string')];
    }
    if (object instanceof KlomnTuple) {
      return object.items[this.normalizeIndex(index, object.items.length, line, 'tuple')];
    }
    if (object instanceof KlomnDict) {
      const encoded = encodeKey(index);
      if (encoded === null) throw typeError(`unhashable type: '${typeName(index)}'`, line);
      const entry = object.map.get(encoded);
      if (!entry) throw keyError(this.reprOf(index), line);
      return entry.value;
    }
    if (object instanceof KlomnRange) {
      return object.at(this.normalizeIndex(index, object.length, line, 'range'));
    }
    if (object instanceof KlomnInstance) {
      const getitem = object.klass.lookup('__getitem__');
      if (getitem) return this.callValue(getitem, [object, index], {}, line);
    }
    throw typeError(`'${typeName(object)}' object is not subscriptable`, line);
  }

  getAttribute(object, name, line) {
    if (object instanceof KlomnSuper) {
      for (const base of object.klass.bases) {
        if (base instanceof KlomnClass) {
          const attr = base.lookup(name);
          if (attr !== undefined) {
            if (attr instanceof KlomnFunction) {
              const bound = new KlomnBoundMethod(object.instance, attr, name);
              bound.definingClass = base;
              return bound;
            }
            return attr;
          }
        }
      }
      throw attributeError(
        `'super' object has no attribute '${name}'`, line);
    }
    if (object instanceof KlomnInstance) {
      if (object.attrs.has(name)) return object.attrs.get(name);
      const classAttr = object.klass.lookup(name);
      if (classAttr !== undefined) {
        if (classAttr instanceof KlomnFunction) {
          const bound = new KlomnBoundMethod(object, classAttr, name);
          bound.definingClass = this.definingClassOf(object.klass, name);
          return bound;
        }
        return classAttr;
      }
      if (name === '__class__') return object.klass;
      if (name === '__dict__') {
        const dict = new KlomnDict();
        for (const [k, v] of object.attrs) this.setItem(dict, k, v, line);
        return dict;
      }
      throw attributeError(
        `'${object.klass.name}' object has no attribute '${name}'`, line);
    }
    if (object instanceof KlomnClass) {
      const attr = object.lookup(name);
      if (attr !== undefined) return attr;
      if (name === '__name__') return object.name;
      throw attributeError(`type object '${object.name}' has no attribute '${name}'`, line);
    }
    if (object instanceof KlomnModule) {
      if (object.attrs.has(name)) return object.attrs.get(name);
      throw attributeError(`module '${object.name}' has no attribute '${name}'`, line);
    }
    if (object instanceof KlomnExceptionValue) {
      if (name === 'args') {
        return new KlomnTuple(object.message ? [object.message] : []);
      }
      throw attributeError(
        `'${object.typeName}' object has no attribute '${name}'`, line);
    }
    const method = getMethod(this, object, name, line);
    if (method !== undefined) return method;
    throw attributeError(
      `'${typeName(object)}' object has no attribute '${name}'`, line);
  }

  definingClassOf(klass, name) {
    if (klass.namespace.has(name)) return klass;
    for (const base of klass.bases) {
      if (base instanceof KlomnClass) {
        const found = this.definingClassOf(base, name);
        if (found) return found;
      }
    }
    return klass;
  }

  asNumber(value, line, message) {
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'number') return value;
    throw typeError(message ?? `expected a number, got '${typeName(value)}'`, line);
  }

  isNumber(value) {
    return typeof value === 'number' || typeof value === 'boolean';
  }

  // ---------- operators ----------

  binaryOp(op, left, right, line) {
    // dunder dispatch for instances
    if (left instanceof KlomnInstance) {
      const dunder = {
        '+': '__add__', '-': '__sub__', '*': '__mul__', '/': '__truediv__',
        '//': '__floordiv__', '%': '__mod__', '**': '__pow__',
      }[op];
      if (dunder) {
        const method = left.klass.lookup(dunder);
        if (method) return this.callValue(method, [left, right], {}, line);
      }
    }

    if (op === '+') {
      if (typeof left === 'string' && typeof right === 'string') return left + right;
      if (Array.isArray(left) && Array.isArray(right)) return [...left, ...right];
      if (left instanceof KlomnTuple && right instanceof KlomnTuple) {
        return new KlomnTuple([...left.items, ...right.items]);
      }
    }
    if (op === '*') {
      const repeat = (seq, count) => {
        if (typeof seq !== 'string' && !Array.isArray(seq) &&
            !(seq instanceof KlomnTuple)) return undefined;
        if (typeof count === 'boolean') count = count ? 1 : 0;
        if (typeof count !== 'number' || !Number.isInteger(count)) return undefined;
        if (count <= 0) return Array.isArray(seq) ? [] : (typeof seq === 'string' ? '' : new KlomnTuple([]));
        if (typeof seq === 'string') return seq.repeat(count);
        if (Array.isArray(seq)) return Array.from({ length: count }, () => seq).flat();
        if (seq instanceof KlomnTuple) {
          return new KlomnTuple(Array.from({ length: count }, () => seq.items).flat());
        }
        return undefined;
      };
      const a = repeat(left, right);
      if (a !== undefined) return a;
      const b = repeat(right, left);
      if (b !== undefined) return b;
    }
    if (op === '%' && typeof left === 'string') {
      return this.percentFormat(left, right, line);
    }
    if (left instanceof KlomnDict && right instanceof KlomnDict && op === '|') {
      const merged = new KlomnDict();
      for (const [k, e] of left.map) merged.map.set(k, e);
      for (const [k, e] of right.map) merged.map.set(k, e);
      return merged;
    }
    if (left instanceof KlomnSet && right instanceof KlomnSet) {
      const result = new KlomnSet();
      if (op === '|') {
        for (const [k, v] of left.map) result.map.set(k, v);
        for (const [k, v] of right.map) result.map.set(k, v);
        return result;
      }
      if (op === '&') {
        for (const [k, v] of left.map) if (right.map.has(k)) result.map.set(k, v);
        return result;
      }
      if (op === '-') {
        for (const [k, v] of left.map) if (!right.map.has(k)) result.map.set(k, v);
        return result;
      }
      if (op === '^') {
        for (const [k, v] of left.map) if (!right.map.has(k)) result.map.set(k, v);
        for (const [k, v] of right.map) if (!left.map.has(k)) result.map.set(k, v);
        return result;
      }
    }

    if (!this.isNumber(left) || !this.isNumber(right)) {
      throw typeError(
        `unsupported operand type(s) for ${op}: '${typeName(left)}' and '${typeName(right)}'`,
        line);
    }
    const a = typeof left === 'boolean' ? (left ? 1 : 0) : left;
    const b = typeof right === 'boolean' ? (right ? 1 : 0) : right;
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/':
        if (b === 0) throw zeroDivisionError('division by zero', line);
        return a / b;
      case '//':
        if (b === 0) throw zeroDivisionError('integer division or modulo by zero', line);
        return Math.floor(a / b);
      case '%':
        if (b === 0) throw zeroDivisionError('integer division or modulo by zero', line);
        return ((a % b) + b) % b;
      case '**':
        if (a === 0 && b < 0) {
          throw zeroDivisionError('0.0 cannot be raised to a negative power', line);
        }
        return a ** b;
      case '&': case '|': case '^': case '<<': case '>>': {
        if (!Number.isInteger(a) || !Number.isInteger(b)) {
          throw typeError(
            `unsupported operand type(s) for ${op}: '${typeName(left)}' and '${typeName(right)}'`,
            line);
        }
        if ((op === '<<' || op === '>>') && b < 0) {
          throw valueError('negative shift count', line);
        }
        if (op === '&') return a & b;
        if (op === '|') return a | b;
        if (op === '^') return a ^ b;
        if (op === '<<') return a << b;
        return a >> b;
      }
      default:
        throw runtimeError(`unsupported operator ${op}`, line);
    }
  }

  compareOp(op, left, right, line) {
    if (op === '==') return this.equalsOf(left, right);
    if (op === '!=') return !this.equalsOf(left, right);
    if (op === 'is') return pyIdentical(left, right);
    if (op === 'is not') return !pyIdentical(left, right);
    if (op === 'in' || op === 'not in') {
      const found = this.contains(right, left, line);
      return op === 'in' ? found : !found;
    }
    // ordering
    if (left instanceof KlomnSet && right instanceof KlomnSet) {
      const subset = [...left.map.keys()].every((k) => right.map.has(k));
      const superset = [...right.map.keys()].every((k) => left.map.has(k));
      if (op === '<=') return subset;
      if (op === '<') return subset && left.map.size < right.map.size;
      if (op === '>=') return superset;
      if (op === '>') return superset && left.map.size > right.map.size;
    }
    const cmp = this.orderCompare(left, right, line);
    if (op === '<') return cmp < 0;
    if (op === '<=') return cmp <= 0;
    if (op === '>') return cmp > 0;
    if (op === '>=') return cmp >= 0;
    throw runtimeError(`unsupported comparison ${op}`, line);
  }

  equalsOf(left, right) {
    if (left instanceof KlomnInstance) {
      const eq = left.klass.lookup('__eq__');
      if (eq) return this.truthyOf(this.callValue(eq, [left, right], {}, null));
    }
    return pyEquals(left, right);
  }

  contains(container, item, line) {
    if (typeof container === 'string') {
      if (typeof item !== 'string') {
        throw typeError(
          `'in <string>' requires string as left operand, not ${typeName(item)}`, line);
      }
      return container.includes(item);
    }
    if (container instanceof KlomnDict) {
      const encoded = encodeKey(item);
      return encoded !== null && container.map.has(encoded);
    }
    if (container instanceof KlomnSet) {
      const encoded = encodeKey(item);
      return encoded !== null && container.map.has(encoded);
    }
    if (container instanceof KlomnRange) {
      if (!this.isNumber(item)) return false;
      const n = typeof item === 'boolean' ? (item ? 1 : 0) : item;
      if (!Number.isInteger(n)) return false;
      if (container.step > 0) {
        return n >= container.start && n < container.stop &&
          (n - container.start) % container.step === 0;
      }
      return n <= container.start && n > container.stop &&
        (container.start - n) % -container.step === 0;
    }
    if (this.isIterable(container)) {
      for (const element of this.iterateLazy(container, line)) {
        if (this.equalsOf(element, item)) return true;
      }
      return false;
    }
    throw typeError(`argument of type '${typeName(container)}' is not iterable`, line);
  }

  orderCompare(left, right, line) {
    if (this.isNumber(left) && this.isNumber(right)) {
      const a = typeof left === 'boolean' ? (left ? 1 : 0) : left;
      const b = typeof right === 'boolean' ? (right ? 1 : 0) : right;
      return a < b ? -1 : a > b ? 1 : 0;
    }
    if (typeof left === 'string' && typeof right === 'string') {
      return left < right ? -1 : left > right ? 1 : 0;
    }
    const seq = (v) => Array.isArray(v) ? v
      : v instanceof KlomnTuple ? v.items : null;
    const a = seq(left);
    const b = seq(right);
    if (a && b && ((Array.isArray(left) && Array.isArray(right)) ||
        (left instanceof KlomnTuple && right instanceof KlomnTuple))) {
      const len = Math.min(a.length, b.length);
      for (let i = 0; i < len; i++) {
        if (!this.equalsOf(a[i], b[i])) return this.orderCompare(a[i], b[i], line);
      }
      return a.length < b.length ? -1 : a.length > b.length ? 1 : 0;
    }
    throw typeError(
      `'<' not supported between instances of '${typeName(left)}' and '${typeName(right)}'`,
      line);
  }

  // ---------- formatting ----------

  formatValue(value, spec, line) {
    let conversion = null;
    let format = spec ?? '';
    if (format.startsWith('!r') || format.startsWith('!s')) {
      conversion = format[1];
      format = format.slice(2);
      if (format.startsWith(':')) format = format.slice(1);
    }
    if (conversion === 'r') value = this.reprOf(value);
    else if (conversion === 's') value = this.strOf(value);
    if (!format) {
      return typeof value === 'string' ? value : this.strOf(value);
    }
    return this.applyFormatSpec(value, format, line);
  }

  applyFormatSpec(value, spec, line) {
    // [[fill]align][sign][#][0][width][grouping][.precision][type]
    const match = /^(?:(.)?([<>=^]))?([+\- ])?(#)?(0)?(\d+)?([,_])?(?:\.(\d+))?([bcdeEfFgGnosxX%])?$/
      .exec(spec);
    if (!match) throw valueError(`invalid format specifier '${spec}'`, line);
    const [, fill, align, sign, alt, zero, widthStr, grouping, precisionStr, type] = match;
    const width = widthStr ? parseInt(widthStr, 10) : 0;
    const precision = precisionStr !== undefined ? parseInt(precisionStr, 10) : null;

    let text;
    let numeric = false;
    let negative = false;
    if (this.isNumber(value) && type !== 's') {
      numeric = true;
      let num = typeof value === 'boolean' ? (value ? 1 : 0) : value;
      negative = num < 0 || Object.is(num, -0);
      const abs = Math.abs(num);
      const t = type ?? (Number.isInteger(num) && precision === null ? 'd' : 'g');
      if (t === 'd' || t === 'b' || t === 'o' || t === 'x' || t === 'X' || t === 'c') {
        if (!Number.isInteger(num)) {
          throw valueError(`Unknown format code '${t}' for object of type 'float'`, line);
        }
        let digits;
        if (t === 'd') digits = String(Math.trunc(abs));
        else if (t === 'b') digits = Math.trunc(abs).toString(2);
        else if (t === 'o') digits = Math.trunc(abs).toString(8);
        else if (t === 'x') digits = Math.trunc(abs).toString(16);
        else if (t === 'X') digits = Math.trunc(abs).toString(16).toUpperCase();
        else digits = String.fromCodePoint(Math.trunc(abs));
        if (precision !== null && t !== 'c') digits = digits.padStart(precision, '0');
        if (grouping && t === 'd') digits = groupDigits(digits, grouping);
        const prefix = alt ? ({ b: '0b', o: '0o', x: '0x', X: '0X' }[t] ?? '') : '';
        text = prefix + digits;
      } else if (t === 'f' || t === 'F') {
        text = abs.toFixed(precision ?? 6);
        if (grouping) text = groupDecimal(text, grouping);
      } else if (t === 'e' || t === 'E') {
        text = abs.toExponential(precision ?? 6);
        if (t === 'E') text = text.toUpperCase();
      } else if (t === '%') {
        text = (abs * 100).toFixed(precision ?? 6) + '%';
        if (grouping) text = groupDecimal(text.slice(0, -1), grouping) + '%';
      } else { // g / G / n
        const p = precision ?? 6;
        text = formatGeneral(abs, p);
        if (grouping) text = groupDecimal(text, grouping);
        if (t === 'G') text = text.toUpperCase();
      }
      if (negative) text = '-' + text;
      else if (sign === '+') text = '+' + text;
      else if (sign === ' ') text = ' ' + text;
    } else {
      text = typeof value === 'string' ? value : this.strOf(value);
      if (precision !== null) text = text.slice(0, precision);
    }

    if (text.length >= width) return text;
    const padChar = fill ?? (zero && numeric ? '0' : ' ');
    const alignment = align ?? (numeric ? '>' : '<');
    const total = width - text.length;
    if (alignment === '<') return text + padChar.repeat(total);
    if (alignment === '>') {
      if (padChar === '0' && (text.startsWith('-') || text.startsWith('+') || text.startsWith(' '))) {
        return text[0] + '0'.repeat(total) + text.slice(1);
      }
      return padChar.repeat(total) + text;
    }
    if (alignment === '^') {
      const leftPad = Math.floor(total / 2);
      return padChar.repeat(leftPad) + text + padChar.repeat(total - leftPad);
    }
    // '=' alignment: pad after sign
    if (text.startsWith('-') || text.startsWith('+') || text.startsWith(' ')) {
      return text[0] + padChar.repeat(total) + text.slice(1);
    }
    return padChar.repeat(total) + text;
  }

  percentFormat(format, arg, line) {
    let args;
    let mapping = null;
    if (arg instanceof KlomnTuple) args = arg.items;
    else if (arg instanceof KlomnDict) { args = []; mapping = arg; }
    else args = [arg];
    let index = 0;
    return format.replace(
      /%(?:\(([^)]+)\))?([#0\- +]*)(\d+)?(?:\.(\d+))?([diouxXeEfFgGcsr%])/g,
      (whole, key, flags, width, precision, code) => {
        if (code === '%') return '%';
        let value;
        if (key !== undefined) {
          if (!mapping) throw typeError('format requires a mapping', line);
          value = this.getItem(mapping, key, line);
        } else {
          if (index >= args.length) {
            throw typeError('not enough arguments for format string', line);
          }
          value = args[index++];
        }
        let spec = '';
        if (flags.includes('-')) spec += '<';
        if (flags.includes('+')) spec += '+';
        else if (flags.includes(' ')) spec += ' ';
        if (flags.includes('#')) spec += '#';
        if (flags.includes('0') && !flags.includes('-')) spec += '0';
        if (width) spec += width;
        if (precision !== undefined) spec += '.' + precision;
        spec += code === 'i' || code === 'u' ? 'd' : code === 'r' ? 's' : code;
        if (code === 'r') value = this.reprOf(value);
        return this.applyFormatSpec(value, spec, line);
      });
  }

  // ---------- calls ----------

  callValue(func, args, kwargs, line) {
    this.step(line);
    if (func instanceof KlomnBoundMethod) {
      const receiver = func.receiver;
      const inner = func.fn;
      if (inner instanceof KlomnFunction) {
        const frameKlass = func.definingClass ??
          (receiver instanceof KlomnInstance ? receiver.klass : null);
        this.methodFrames.push({ instance: receiver, klass: frameKlass });
        try {
          return this.callFunction(inner, [receiver, ...args], kwargs, line);
        } finally {
          this.methodFrames.pop();
        }
      }
      return this.callValue(inner, [receiver, ...args], kwargs, line);
    }
    if (func instanceof KlomnFunction) {
      return this.callFunction(func, args, kwargs, line);
    }
    if (func instanceof KlomnBuiltin) {
      return func.fn(this, args, kwargs, line);
    }
    if (func instanceof KlomnClass) {
      // user-defined exception class?
      if (func.bases.some((b) =>
        (b instanceof KlomnType && exceptionMatches(b.name, 'Exception')) ||
        (b instanceof KlomnClass && this.classIsSubclass(b, 'Exception')))) {
        const message = args.length ? this.strOf(args[0]) : '';
        const exception = new KlomnExceptionValue(func.name, message);
        exception.klass = func;
        exception.fromConstructor = true;
        return exception;
      }
      const instance = new KlomnInstance(func);
      const init = func.lookup('__init__');
      if (init) {
        this.methodFrames.push({ instance, klass: func });
        let result;
        try {
          result = this.callValue(init, [instance, ...args], kwargs, line);
        } finally {
          this.methodFrames.pop();
        }
        if (result !== null && result !== undefined) {
          throw typeError(`__init__() should return None, not '${typeName(result)}'`, line);
        }
      } else if (args.length > 0 || Object.keys(kwargs).length > 0) {
        throw typeError(`${func.name}() takes no arguments`, line);
      }
      return instance;
    }
    if (func instanceof KlomnType) {
      // exception constructor, e.g. ValueError("boom")
      const message = args.length ? this.strOf(args[0]) : '';
      const exception = new KlomnExceptionValue(func.name, message);
      exception.fromConstructor = true;
      return exception;
    }
    if (func instanceof KlomnInstance) {
      const call = func.klass.lookup('__call__');
      if (call) return this.callValue(call, [func, ...args], kwargs, line);
    }
    throw typeError(`'${typeName(func)}' object is not callable`, line);
  }

  callFunction(fn, args, kwargs, line) {
    if (++this.depth > this.maxDepth) {
      this.depth--;
      throw new KlomnError('RecursionError', 'maximum recursion depth exceeded', line);
    }
    try {
      const env = new Env(fn.closure, 'function');
      const positional = fn.params.filter((p) => !p.keywordOnly);
      const remainingKwargs = { ...kwargs };
      let argIndex = 0;
      for (const param of positional) {
        if (argIndex < args.length) {
          if (param.name in remainingKwargs) {
            throw typeError(
              `${fn.name}() got multiple values for argument '${param.name}'`, line);
          }
          env.vars.set(param.name, args[argIndex++]);
        } else if (param.name in remainingKwargs) {
          env.vars.set(param.name, remainingKwargs[param.name]);
          delete remainingKwargs[param.name];
        } else if (param.hasDefault) {
          env.vars.set(param.name, param.defaultValue);
        } else {
          throw typeError(
            `${fn.name}() missing 1 required positional argument: '${param.name}'`, line);
        }
      }
      const extra = args.slice(argIndex);
      if (fn.vararg) {
        env.vars.set(fn.vararg, new KlomnTuple(extra));
      } else if (extra.length > 0) {
        throw typeError(
          `${fn.name}() takes ${positional.length} positional arguments but ${args.length} were given`,
          line);
      }
      for (const param of fn.params.filter((p) => p.keywordOnly)) {
        if (param.name in remainingKwargs) {
          env.vars.set(param.name, remainingKwargs[param.name]);
          delete remainingKwargs[param.name];
        } else if (param.hasDefault) {
          env.vars.set(param.name, param.defaultValue);
        } else {
          throw typeError(
            `${fn.name}() missing 1 required keyword-only argument: '${param.name}'`, line);
        }
      }
      if (fn.kwarg) {
        const dict = new KlomnDict();
        for (const [k, v] of Object.entries(remainingKwargs)) {
          this.setItem(dict, k, v, line);
        }
        env.vars.set(fn.kwarg, dict);
      } else if (Object.keys(remainingKwargs).length > 0) {
        const bad = Object.keys(remainingKwargs)[0];
        throw typeError(`${fn.name}() got an unexpected keyword argument '${bad}'`, line);
      }

      if (fn.isLambda) return this.evalExpr(fn.body, env);
      try {
        this.execBlock(fn.body, env);
      } catch (e) {
        if (e instanceof ReturnSignal) return e.value;
        throw e;
      }
      return null;
    } finally {
      this.depth--;
    }
  }
}

function groupDigits(digits, sep) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}
function groupDecimal(text, sep) {
  const [intPart, ...rest] = text.split('.');
  const grouped = /^\d+$/.test(intPart) ? groupDigits(intPart, sep) : intPart;
  return rest.length ? grouped + '.' + rest.join('.') : grouped;
}
function formatGeneral(num, precision) {
  if (num === 0) return '0';
  const exponent = Math.floor(Math.log10(Math.abs(num)));
  if (exponent < -4 || exponent >= precision) {
    let text = num.toExponential(precision - 1);
    text = text.replace(/\.?0+e/, 'e');
    return text.replace(/e([+-])(\d)$/, 'e$10$2');
  }
  let text = num.toPrecision(precision);
  if (text.includes('.')) text = text.replace(/0+$/, '').replace(/\.$/, '');
  return text;
}

// Convenience: run source, return everything printed (also honours options.stdout).
export function run(code, options = {}) {
  const interp = new Interpreter(options);
  interp.run(code);
  return interp.output;
}

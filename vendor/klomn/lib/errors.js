// Klomn error types — Python-style names with line numbers.
// Browser-safe: no Node imports anywhere in lib/.

export class KlomnError extends Error {
  constructor(typeName, message, line = null) {
    super(message);
    this.name = typeName;
    this.typeName = typeName;
    this.line = line;
  }
  toString() {
    const where = this.line != null ? ` (line ${this.line})` : '';
    return `${this.typeName}: ${this.message}${where}`;
  }
}

export const syntaxError = (msg, line) => new KlomnError('SyntaxError', msg, line);
export const nameError = (msg, line) => new KlomnError('NameError', msg, line);
export const typeError = (msg, line) => new KlomnError('TypeError', msg, line);
export const valueError = (msg, line) => new KlomnError('ValueError', msg, line);
export const zeroDivisionError = (msg, line) => new KlomnError('ZeroDivisionError', msg, line);
export const indexError = (msg, line) => new KlomnError('IndexError', msg, line);
export const keyError = (msg, line) => new KlomnError('KeyError', msg, line);
export const attributeError = (msg, line) => new KlomnError('AttributeError', msg, line);
export const runtimeError = (msg, line) => new KlomnError('RuntimeError', msg, line);

// Exception names a Klomn program can raise / catch by name.
export const EXCEPTION_NAMES = [
  'Exception', 'SyntaxError', 'NameError', 'TypeError', 'ValueError',
  'ZeroDivisionError', 'IndexError', 'KeyError', 'AttributeError',
  'RuntimeError', 'StopIteration', 'EOFError', 'AssertionError',
  'ImportError', 'NotImplementedError', 'OverflowError',
];

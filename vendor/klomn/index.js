// Klomn 2.0 — a zero-dependency Python-subset interpreter in JavaScript.
// Browser-safe: lib/ has no Node imports, so this entry works in browsers too.

export { tokenize, KEYWORDS } from './lib/lexer.js';
export { Parser } from './lib/parser.js';
export { Interpreter, Env, run } from './lib/interpreter.js';
export { KlomnError } from './lib/errors.js';
export {
  KlomnTuple, KlomnDict, KlomnSet, KlomnRange, KlomnFunction,
  KlomnBuiltin, KlomnClass, KlomnInstance, KlomnModule,
  typeName, truthy, pyRepr, pyStr,
} from './lib/values.js';

export const VERSION = '2.0.0';

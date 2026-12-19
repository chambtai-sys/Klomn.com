// Klomn parser — recursive descent producing a plain-object AST.
// Browser-safe: no Node imports.
//
// new Parser(tokens).parse() -> Program node
// Parser.parse(source)       -> Program node (convenience)

import { tokenize } from './lexer.js';
import { syntaxError } from './errors.js';

export class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  static parse(source) {
    return new Parser(tokenize(source)).parse();
  }

  peek(offset = 0) {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }
  next() { return this.tokens[this.pos++]; }
  at(type, value) {
    const t = this.peek();
    return t.type === type && (value === undefined || t.value === value);
  }
  atOp(v) { return this.at('OP', v); }
  atKw(v) { return this.at('KEYWORD', v); }
  eat(type, value) {
    if (this.at(type, value)) { this.pos++; return true; }
    return false;
  }
  expect(type, value) {
    const t = this.peek();
    if (!this.at(type, value)) {
      const want = value !== undefined ? `'${value}'` : type;
      const got = t.type === 'EOF' ? 'end of file' : `'${t.value}'`;
      throw syntaxError(`expected ${want}, got ${got}`, t.line);
    }
    return this.next();
  }
  expectOp(v) { return this.expect('OP', v); }
  expectKw(v) { return this.expect('KEYWORD', v); }
  node(kind, line, props) { return { kind, line, ...props }; }

  parse() {
    const body = [];
    while (!this.at('EOF')) {
      if (this.eat('NEWLINE')) continue;
      body.push(...this.parseStatement());
    }
    return this.node('Program', 1, { body });
  }

  // A suite: either `:` NEWLINE INDENT stmts DEDENT or `:` simple-stmt
  parseSuite() {
    this.expectOp(':');
    if (this.eat('NEWLINE')) {
      this.expect('INDENT');
      const body = [];
      while (!this.at('DEDENT') && !this.at('EOF')) {
        if (this.eat('NEWLINE')) continue;
        body.push(...this.parseStatement());
      }
      this.expect('DEDENT');
      if (body.length === 0) throw syntaxError('expected an indented block', this.peek().line);
      return body;
    }
    return this.parseSimpleStatement();
  }

  parseStatement() {
    const t = this.peek();
    if (t.type === 'KEYWORD') {
      switch (t.value) {
        case 'if': return [this.parseIf()];
        case 'while': return [this.parseWhile()];
        case 'for': return [this.parseFor()];
        case 'def': return [this.parseDef()];
        case 'class': return [this.parseClass()];
        case 'try': return [this.parseTry()];
        case 'with': throw syntaxError("'with' is not supported in Klomn 2.0", t.line);
      }
    }
    if (this.atOp('@')) throw syntaxError('decorators are not supported in Klomn 2.0', t.line);
    return this.parseSimpleStatement();
  }

  // One logical line: small statements separated by ';', ending NEWLINE/EOF/DEDENT
  parseSimpleStatement() {
    const stmts = [this.parseSmallStatement()];
    while (this.eat('OP', ';')) {
      if (this.at('NEWLINE') || this.at('EOF') || this.at('DEDENT')) break;
      stmts.push(this.parseSmallStatement());
    }
    if (!this.at('EOF') && !this.at('DEDENT')) this.expect('NEWLINE');
    else this.eat('NEWLINE');
    return stmts;
  }

  parseSmallStatement() {
    const t = this.peek();
    if (t.type === 'KEYWORD') {
      switch (t.value) {
        case 'return': {
          this.next();
          let value = null;
          if (!this.at('NEWLINE') && !this.at('EOF') && !this.at('DEDENT') && !this.atOp(';')) {
            value = this.parseExprList();
          }
          return this.node('Return', t.line, { value });
        }
        case 'break': this.next(); return this.node('Break', t.line, {});
        case 'continue': this.next(); return this.node('Continue', t.line, {});
        case 'pass': this.next(); return this.node('Pass', t.line, {});
        case 'raise': {
          this.next();
          let value = null;
          if (!this.at('NEWLINE') && !this.at('EOF') && !this.at('DEDENT') && !this.atOp(';')) {
            value = this.parseExpression();
          }
          return this.node('Raise', t.line, { value });
        }
        case 'assert': {
          this.next();
          const test = this.parseExpression();
          let message = null;
          if (this.eat('OP', ',')) message = this.parseExpression();
          return this.node('Assert', t.line, { test, message });
        }
        case 'import': {
          this.next();
          const names = [];
          do {
            const first = this.expect('NAME');
            let path = first.value;
            while (this.eat('OP', '.')) path += '.' + this.expect('NAME').value;
            let alias = null;
            if (this.eat('KEYWORD', 'as')) alias = this.expect('NAME').value;
            names.push({ path, alias });
          } while (this.eat('OP', ','));
          return this.node('Import', t.line, { names });
        }
        case 'from': {
          this.next();
          let path = this.expect('NAME').value;
          while (this.eat('OP', '.')) path += '.' + this.expect('NAME').value;
          this.expectKw('import');
          const names = [];
          const paren = this.eat('OP', '(');
          do {
            if (this.eat('OP', '*')) { names.push({ name: '*', alias: null }); continue; }
            const name = this.expect('NAME').value;
            let alias = null;
            if (this.eat('KEYWORD', 'as')) alias = this.expect('NAME').value;
            names.push({ name, alias });
          } while (this.eat('OP', ',') && !this.atOp(')'));
          if (paren) this.expectOp(')');
          return this.node('FromImport', t.line, { path, names });
        }
        case 'global': case 'nonlocal': {
          const kind = t.value === 'global' ? 'Global' : 'Nonlocal';
          this.next();
          const names = [this.expect('NAME').value];
          while (this.eat('OP', ',')) names.push(this.expect('NAME').value);
          return this.node(kind, t.line, { names });
        }
        case 'del': {
          this.next();
          const targets = [this.parseExpression()];
          while (this.eat('OP', ',')) targets.push(this.parseExpression());
          return this.node('Delete', t.line, { targets });
        }
      }
    }

    // expression / assignment / augmented assignment
    const first = this.parseExprList();
    const augOps = ['+=', '-=', '*=', '/=', '//=', '%=', '**='];
    if (this.peek().type === 'OP' && augOps.includes(this.peek().value)) {
      const opTok = this.next();
      const value = this.parseExprList();
      this.checkTarget(first, true);
      return this.node('AugAssign', opTok.line, {
        target: first, op: opTok.value.slice(0, -1), value,
      });
    }
    if (this.atOp('=')) {
      const targets = [first];
      let value;
      while (this.eat('OP', '=')) {
        const nextExpr = this.parseExprList();
        if (this.atOp('=')) targets.push(nextExpr);
        else value = nextExpr;
      }
      for (const target of targets) this.checkTarget(target, false);
      return this.node('Assign', first.line, { targets, value });
    }
    // annotated assignment: x: int = 5  (annotation ignored)
    if (this.atOp(':') && first.kind === 'Name') {
      this.next();
      this.parseExpression(); // annotation
      let value = null;
      if (this.eat('OP', '=')) value = this.parseExprList();
      if (value) return this.node('Assign', first.line, { targets: [first], value });
      return this.node('Pass', first.line, {});
    }
    return this.node('ExprStmt', first.line, { value: first });
  }

  checkTarget(node, single) {
    const ok = ['Name', 'Subscript', 'Attribute', 'Tuple', 'List', 'Starred'];
    if (!ok.includes(node.kind)) {
      throw syntaxError('cannot assign to this expression', node.line);
    }
    if (single && (node.kind === 'Tuple' || node.kind === 'List')) {
      throw syntaxError('cannot use augmented assignment with unpacking', node.line);
    }
    if (node.kind === 'Tuple' || node.kind === 'List') {
      for (const el of node.elements) this.checkTarget(el, false);
    }
  }

  parseIf() {
    const t = this.expectKw('if');
    const branches = [];
    const test = this.parseExpression();
    branches.push({ test, body: this.parseSuite() });
    let elseBody = null;
    while (this.atKw('elif')) {
      this.next();
      const elifTest = this.parseExpression();
      branches.push({ test: elifTest, body: this.parseSuite() });
    }
    if (this.eat('KEYWORD', 'else')) elseBody = this.parseSuite();
    return this.node('If', t.line, { branches, elseBody });
  }

  parseWhile() {
    const t = this.expectKw('while');
    const test = this.parseExpression();
    const body = this.parseSuite();
    let elseBody = null;
    if (this.eat('KEYWORD', 'else')) elseBody = this.parseSuite();
    return this.node('While', t.line, { test, body, elseBody });
  }

  parseFor() {
    const t = this.expectKw('for');
    const target = this.parseTargetList();
    this.expectKw('in');
    const iterable = this.parseExprList();
    const body = this.parseSuite();
    let elseBody = null;
    if (this.eat('KEYWORD', 'else')) elseBody = this.parseSuite();
    return this.node('For', t.line, { target, iterable, body, elseBody });
  }

  parseTargetList() {
    const first = this.parseTargetAtom();
    if (!this.atOp(',')) return first;
    const elements = [first];
    while (this.eat('OP', ',')) {
      if (this.atKw('in') || this.atOp(')') || this.atOp(']')) break;
      elements.push(this.parseTargetAtom());
    }
    return this.node('Tuple', first.line, { elements });
  }

  parseTargetAtom() {
    const t = this.peek();
    if (this.eat('OP', '*')) {
      return this.node('Starred', t.line, { value: this.parseTargetAtom() });
    }
    if (this.eat('OP', '(')) {
      const inner = this.parseTargetList();
      this.expectOp(')');
      return inner;
    }
    if (this.eat('OP', '[')) {
      const elements = [];
      if (!this.atOp(']')) {
        elements.push(this.parseTargetAtom());
        while (this.eat('OP', ',')) {
          if (this.atOp(']')) break;
          elements.push(this.parseTargetAtom());
        }
      }
      this.expectOp(']');
      return this.node('List', t.line, { elements });
    }
    // name, possibly with attribute/subscript chain
    let expr = this.parseAtom();
    expr = this.parsePostfix(expr);
    this.checkTarget(expr, false);
    return expr;
  }

  parseParams() {
    this.expectOp('(');
    const params = []; // {name, default|null}
    let vararg = null;
    let kwarg = null;
    let seenStar = false;
    while (!this.atOp(')')) {
      if (this.eat('OP', '**')) {
        kwarg = this.expect('NAME').value;
      } else if (this.eat('OP', '*')) {
        seenStar = true;
        if (this.at('NAME')) vararg = this.next().value;
      } else if (this.eat('OP', '/')) {
        // positional-only marker: accepted, not enforced
      } else {
        const nameTok = this.expect('NAME');
        if (this.eat('OP', ':')) this.parseExpression(); // annotation, ignored
        let def = null;
        if (this.eat('OP', '=')) def = this.parseExpression();
        params.push({ name: nameTok.value, default: def, keywordOnly: seenStar });
      }
      if (!this.eat('OP', ',')) break;
    }
    this.expectOp(')');
    return { params, vararg, kwarg };
  }

  parseDef() {
    const t = this.expectKw('def');
    const name = this.expect('NAME').value;
    const { params, vararg, kwarg } = this.parseParams();
    if (this.eat('OP', '->')) this.parseExpression(); // return annotation
    const body = this.parseSuite();
    return this.node('FunctionDef', t.line, { name, params, vararg, kwarg, body });
  }

  parseClass() {
    const t = this.expectKw('class');
    const name = this.expect('NAME').value;
    const bases = [];
    if (this.eat('OP', '(')) {
      while (!this.atOp(')')) {
        if (this.at('NAME') && this.peek(1).type === 'OP' && this.peek(1).value === '=') {
          this.next(); this.next(); this.parseExpression(); // e.g. metaclass=... ignored
        } else {
          bases.push(this.parseExpression());
        }
        if (!this.eat('OP', ',')) break;
      }
      this.expectOp(')');
    }
    const body = this.parseSuite();
    return this.node('ClassDef', t.line, { name, bases, body });
  }

  parseTry() {
    const t = this.expectKw('try');
    const body = this.parseSuite();
    const handlers = [];
    while (this.atKw('except')) {
      const et = this.next();
      let type = null;
      let name = null;
      if (!this.atOp(':')) {
        type = this.parseExpression();
        if (this.eat('KEYWORD', 'as')) name = this.expect('NAME').value;
      }
      const handlerBody = this.parseSuite();
      handlers.push({ type, name, body: handlerBody, line: et.line });
    }
    let elseBody = null;
    if (this.eat('KEYWORD', 'else')) elseBody = this.parseSuite();
    let finallyBody = null;
    if (this.eat('KEYWORD', 'finally')) finallyBody = this.parseSuite();
    if (handlers.length === 0 && !finallyBody) {
      throw syntaxError("expected 'except' or 'finally' after try block", t.line);
    }
    return this.node('Try', t.line, { body, handlers, elseBody, finallyBody });
  }

  // ---------- expressions ----------

  parseExprList() {
    const parseElement = () => {
      const t = this.peek();
      if (this.eat('OP', '*')) {
        return this.node('Starred', t.line, { value: this.parseExpression() });
      }
      return this.parseExpression();
    };
    const first = parseElement();
    if (!this.atOp(',')) return first;
    const elements = [first];
    while (this.eat('OP', ',')) {
      if (this.at('NEWLINE') || this.at('EOF') || this.at('DEDENT') ||
          this.atOp(')') || this.atOp(']') || this.atOp('=') || this.atOp(':') ||
          this.atOp(';')) break;
      elements.push(parseElement());
    }
    return this.node('Tuple', first.line, { elements });
  }

  parseExpression() {
    if (this.atKw('lambda')) return this.parseLambda();
    const expr = this.parseOr();
    if (this.atKw('if')) {
      const t = this.next();
      const test = this.parseOr();
      this.expectKw('else');
      const orelse = this.parseExpression();
      return this.node('IfExp', t.line, { test, body: expr, orelse });
    }
    return expr;
  }

  parseLambda() {
    const t = this.expectKw('lambda');
    const params = [];
    let vararg = null;
    let kwarg = null;
    let seenStar = false;
    while (!this.atOp(':')) {
      if (this.eat('OP', '**')) kwarg = this.expect('NAME').value;
      else if (this.eat('OP', '*')) {
        seenStar = true;
        if (this.at('NAME')) vararg = this.next().value;
      } else {
        const nameTok = this.expect('NAME');
        let def = null;
        if (this.eat('OP', '=')) def = this.parseExpression();
        params.push({ name: nameTok.value, default: def, keywordOnly: seenStar });
      }
      if (!this.eat('OP', ',')) break;
    }
    this.expectOp(':');
    const body = this.parseExpression();
    return this.node('Lambda', t.line, { params, vararg, kwarg, body });
  }

  parseOr() {
    let left = this.parseAnd();
    while (this.atKw('or')) {
      const t = this.next();
      left = this.node('BoolOp', t.line, { op: 'or', left, right: this.parseAnd() });
    }
    return left;
  }

  parseAnd() {
    let left = this.parseNot();
    while (this.atKw('and')) {
      const t = this.next();
      left = this.node('BoolOp', t.line, { op: 'and', left, right: this.parseNot() });
    }
    return left;
  }

  parseNot() {
    if (this.atKw('not')) {
      const t = this.next();
      return this.node('Unary', t.line, { op: 'not', operand: this.parseNot() });
    }
    return this.parseComparison();
  }

  parseComparison() {
    const first = this.parseBitwiseOr();
    const ops = [];
    const comparators = [];
    for (;;) {
      const t = this.peek();
      let op = null;
      if (t.type === 'OP' && ['==', '!=', '<', '<=', '>', '>='].includes(t.value)) {
        op = t.value; this.next();
      } else if (this.atKw('in')) {
        op = 'in'; this.next();
      } else if (this.atKw('not') && this.peek(1).type === 'KEYWORD' && this.peek(1).value === 'in') {
        op = 'not in'; this.next(); this.next();
      } else if (this.atKw('is')) {
        this.next();
        if (this.eat('KEYWORD', 'not')) op = 'is not';
        else op = 'is';
      } else break;
      ops.push(op);
      comparators.push(this.parseBitwiseOr());
    }
    if (ops.length === 0) return first;
    return this.node('Compare', first.line, { left: first, ops, comparators });
  }

  parseBitwiseOr() {
    let left = this.parseBitwiseXor();
    while (this.atOp('|')) {
      const t = this.next();
      left = this.node('Binary', t.line, { op: '|', left, right: this.parseBitwiseXor() });
    }
    return left;
  }
  parseBitwiseXor() {
    let left = this.parseBitwiseAnd();
    while (this.atOp('^')) {
      const t = this.next();
      left = this.node('Binary', t.line, { op: '^', left, right: this.parseBitwiseAnd() });
    }
    return left;
  }
  parseBitwiseAnd() {
    let left = this.parseShift();
    while (this.atOp('&')) {
      const t = this.next();
      left = this.node('Binary', t.line, { op: '&', left, right: this.parseShift() });
    }
    return left;
  }
  parseShift() {
    let left = this.parseAddSub();
    while (this.atOp('<<') || this.atOp('>>')) {
      const t = this.next();
      left = this.node('Binary', t.line, { op: t.value, left, right: this.parseAddSub() });
    }
    return left;
  }
  parseAddSub() {
    let left = this.parseMulDiv();
    while (this.atOp('+') || this.atOp('-')) {
      const t = this.next();
      left = this.node('Binary', t.line, { op: t.value, left, right: this.parseMulDiv() });
    }
    return left;
  }
  parseMulDiv() {
    let left = this.parseUnary();
    while (this.peek().type === 'OP' && ['*', '/', '//', '%', '@'].includes(this.peek().value)) {
      const t = this.next();
      if (t.value === '@') throw syntaxError("operator '@' (matmul) is not supported in Klomn 2.0", t.line);
      left = this.node('Binary', t.line, { op: t.value, left, right: this.parseUnary() });
    }
    return left;
  }
  parseUnary() {
    const t = this.peek();
    if (t.type === 'OP' && (t.value === '-' || t.value === '+' || t.value === '~')) {
      this.next();
      return this.node('Unary', t.line, { op: t.value, operand: this.parseUnary() });
    }
    return this.parsePower();
  }
  parsePower() {
    const base = this.parsePostfix(this.parseAtom());
    if (this.atOp('**')) {
      const t = this.next();
      // exponent may carry a unary sign; ** is right-associative
      const exponent = this.parseUnary();
      return this.node('Binary', t.line, { op: '**', left: base, right: exponent });
    }
    return base;
  }

  parsePostfix(expr) {
    for (;;) {
      const t = this.peek();
      if (this.atOp('(')) {
        this.next();
        const args = [];
        const kwargs = [];
        while (!this.atOp(')')) {
          if (this.eat('OP', '**')) {
            kwargs.push({ name: null, value: this.parseExpression() });
          } else if (this.eat('OP', '*')) {
            args.push(this.node('Starred', t.line, { value: this.parseExpression() }));
          } else if (this.at('NAME') && this.peek(1).type === 'OP' && this.peek(1).value === '=') {
            const name = this.next().value;
            this.next();
            kwargs.push({ name, value: this.parseExpression() });
          } else {
            const arg = this.parseExpression();
            // generator expression as sole argument: f(x for x in y)
            if (this.atKw('for')) {
              args.push(this.parseComprehensionRest(arg, 'ListComp'));
            } else {
              args.push(arg);
            }
          }
          if (!this.eat('OP', ',')) break;
        }
        this.expectOp(')');
        expr = this.node('Call', t.line, { func: expr, args, kwargs });
      } else if (this.atOp('[')) {
        this.next();
        expr = this.parseSubscript(expr, t.line);
      } else if (this.atOp('.')) {
        this.next();
        const nameTok = this.peek();
        if (nameTok.type !== 'NAME' && nameTok.type !== 'KEYWORD') {
          throw syntaxError('expected attribute name after .', nameTok.line);
        }
        this.next();
        expr = this.node('Attribute', t.line, { object: expr, name: nameTok.value });
      } else break;
    }
    return expr;
  }

  parseSubscript(object, line) {
    // slice or index, possibly a tuple of them
    const parts = [];
    let isSlice = false;
    for (;;) {
      let lower = null;
      let upper = null;
      let step = null;
      let partIsSlice = false;
      if (!this.atOp(':') && !this.atOp(']') && !this.atOp(',')) {
        lower = this.parseExpression();
      }
      if (this.eat('OP', ':')) {
        partIsSlice = true;
        isSlice = true;
        if (!this.atOp(':') && !this.atOp(']') && !this.atOp(',')) {
          upper = this.parseExpression();
        }
        if (this.eat('OP', ':')) {
          if (!this.atOp(']') && !this.atOp(',')) step = this.parseExpression();
        }
        parts.push(this.node('Slice', line, { lower, upper, step }));
      } else {
        if (lower === null) throw syntaxError('expected subscript', line);
        parts.push(lower);
      }
      if (!this.eat('OP', ',')) break;
      if (this.atOp(']')) break;
    }
    this.expectOp(']');
    const index = parts.length === 1 ? parts[0]
      : this.node('Tuple', line, { elements: parts });
    return this.node('Subscript', line, { object, index, isSlice });
  }

  parseComprehensionRest(element, kind, keyElement = null) {
    const clauses = [];
    while (this.atKw('for')) {
      const t = this.next();
      const target = this.parseTargetList();
      this.expectKw('in');
      const iterable = this.parseOr();
      const conditions = [];
      while (this.eat('KEYWORD', 'if')) conditions.push(this.parseOr());
      clauses.push({ target, iterable, conditions, line: t.line });
    }
    return this.node(kind, element.line, { element, keyElement, clauses });
  }

  parseAtom() {
    const t = this.peek();
    if (t.type === 'NUMBER') { this.next(); return this.node('Constant', t.line, { value: t.value }); }
    if (t.type === 'STRING') {
      this.next();
      let value = t.value;
      // adjacent string concatenation: "a" "b"
      while (this.at('STRING')) value += this.next().value;
      return this.node('Constant', t.line, { value });
    }
    if (t.type === 'FSTRING') {
      this.next();
      const parts = t.value.map((part) => {
        if (part.text !== undefined) return { text: part.text };
        const sub = new Parser(tokenize(part.expr));
        const expr = sub.parseExpression();
        return { expr, spec: part.spec };
      });
      return this.node('FString', t.line, { parts });
    }
    if (t.type === 'KEYWORD') {
      if (t.value === 'True') { this.next(); return this.node('Constant', t.line, { value: true }); }
      if (t.value === 'False') { this.next(); return this.node('Constant', t.line, { value: false }); }
      if (t.value === 'None') { this.next(); return this.node('Constant', t.line, { value: null }); }
      if (t.value === 'lambda') return this.parseLambda();
      throw syntaxError(`unexpected keyword '${t.value}'`, t.line);
    }
    if (t.type === 'NAME') { this.next(); return this.node('Name', t.line, { id: t.value }); }

    if (this.atOp('(')) {
      this.next();
      if (this.eat('OP', ')')) return this.node('Tuple', t.line, { elements: [] });
      if (this.eat('OP', '*')) {
        const starred = this.node('Starred', t.line, { value: this.parseExpression() });
        const elements = [starred];
        while (this.eat('OP', ',')) {
          if (this.atOp(')')) break;
          elements.push(this.parseExpression());
        }
        this.expectOp(')');
        return this.node('Tuple', t.line, { elements });
      }
      const first = this.parseExpression();
      if (this.atKw('for')) {
        const comp = this.parseComprehensionRest(first, 'ListComp');
        this.expectOp(')');
        return comp;
      }
      if (this.eat('OP', ',')) {
        const elements = [first];
        while (!this.atOp(')')) {
          if (this.eat('OP', '*')) {
            elements.push(this.node('Starred', t.line, { value: this.parseExpression() }));
          } else {
            elements.push(this.parseExpression());
          }
          if (!this.eat('OP', ',')) break;
        }
        this.expectOp(')');
        return this.node('Tuple', t.line, { elements });
      }
      this.expectOp(')');
      return first;
    }

    if (this.atOp('[')) {
      this.next();
      if (this.eat('OP', ']')) return this.node('List', t.line, { elements: [] });
      const first = this.parseListElement(t.line);
      if (this.atKw('for')) {
        const comp = this.parseComprehensionRest(first, 'ListComp');
        this.expectOp(']');
        return comp;
      }
      const elements = [first];
      while (this.eat('OP', ',')) {
        if (this.atOp(']')) break;
        elements.push(this.parseListElement(t.line));
      }
      this.expectOp(']');
      return this.node('List', t.line, { elements });
    }

    if (this.atOp('{')) {
      this.next();
      if (this.eat('OP', '}')) return this.node('Dict', t.line, { pairs: [] });
      // dict unpacking {**d}
      if (this.atOp('**')) {
        this.next();
        const pairs = [{ key: null, value: this.parseExpression() }];
        while (this.eat('OP', ',')) {
          if (this.atOp('}')) break;
          pairs.push(this.parseDictPair(t.line));
        }
        this.expectOp('}');
        return this.node('Dict', t.line, { pairs });
      }
      const first = this.parseExpression();
      if (this.eat('OP', ':')) {
        const value = this.parseExpression();
        if (this.atKw('for')) {
          const comp = this.parseComprehensionRest(value, 'DictComp', first);
          this.expectOp('}');
          return comp;
        }
        const pairs = [{ key: first, value }];
        while (this.eat('OP', ',')) {
          if (this.atOp('}')) break;
          pairs.push(this.parseDictPair(t.line));
        }
        this.expectOp('}');
        return this.node('Dict', t.line, { pairs });
      }
      if (this.atKw('for')) {
        const comp = this.parseComprehensionRest(first, 'SetComp');
        this.expectOp('}');
        return comp;
      }
      const elements = [first];
      while (this.eat('OP', ',')) {
        if (this.atOp('}')) break;
        if (this.eat('OP', '*')) {
          elements.push(this.node('Starred', t.line, { value: this.parseExpression() }));
        } else {
          elements.push(this.parseExpression());
        }
      }
      this.expectOp('}');
      return this.node('Set', t.line, { elements });
    }

    if (this.atOp('...')) { this.next(); return this.node('Constant', t.line, { value: null }); }

    const got = t.type === 'EOF' ? 'end of file' : `'${t.value}'`;
    throw syntaxError(`unexpected ${got}`, t.line);
  }

  parseListElement(line) {
    if (this.eat('OP', '*')) {
      return this.node('Starred', line, { value: this.parseExpression() });
    }
    return this.parseExpression();
  }

  parseDictPair(line) {
    if (this.eat('OP', '**')) return { key: null, value: this.parseExpression() };
    const key = this.parseExpression();
    this.expectOp(':');
    const value = this.parseExpression();
    return { key, value };
  }
}

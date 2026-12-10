
/**
 * MICRO-IMPACT // Charity Microloans Formal Regex-to-NFA/DFA Compiler & Visualizer
 * Issue #4746 - NSoC '26 Level 3 (Core Engine)
 *
 * Implements:
 * - Formal regular expression recursive-descent parser (concatenation, alternation `|`,
 *   Kleene star `*`, plus `+`, optional `?`, grouping `(...)`, character classes `[...]`, escapes)
 * - Thompson's construction (Regex AST -> NFA with explicit epsilon transitions)
 * - Powerset subset construction (NFA -> Deterministic Finite Automaton)
 * - Step-by-step and full-string simulation with transition table inspection
 * - Interactive SVG diagram & debugger UI mount (when running in a browser)
 */

export const EPSILON = 'ε';

/**
 * Parses a regular expression string into an Abstract Syntax Tree (AST).
 * Supports literals, escapes, grouping `(...)`, character classes `[a-z]`,
 * alternation `|`, concatenation, and quantifiers `*`, `+`, `?`.
 */
export function parseRegexToAst(pattern) {
  if (typeof pattern !== 'string') {
    throw new TypeError('Regex pattern must be a string.');
  }

  let pos = 0;

  function peek() {
    return pos < pattern.length ? pattern[pos] : null;
  }

  function consume() {
    const ch = pattern[pos];
    pos += 1;
    return ch;
  }

  function parseEscapedChar() {
    if (pos >= pattern.length) {
      throw new SyntaxError(`Trailing escape backslash at position ${pos - 1}.`);
    }
    const next = consume();
    switch (next) {
      case 'n': return '\n';
      case 't': return '\t';
      case 'r': return '\r';
      default: return next;
    }
  }

  function parseCharClass() {
    const startPos = pos - 1; // already consumed '['
    const literals = [];
    let closed = false;

    while (pos < pattern.length) {
      const ch = consume();
      if (ch === ']') {
        closed = true;
        break;
      }

      const startChar = ch === '\\' ? parseEscapedChar() : ch;

      if (peek() === '-' && pos + 1 < pattern.length && pattern[pos + 1] !== ']') {
        consume(); // '-'
        const endRaw = consume();
        const endChar = endRaw === '\\' ? parseEscapedChar() : endRaw;
        const startCode = startChar.codePointAt(0);
        const endCode = endChar.codePointAt(0);
        if (startCode > endCode) {
          throw new SyntaxError(
            `Invalid character range "${startChar}-${endChar}" in character class at position ${startPos}.`
          );
        }
        for (let code = startCode; code <= endCode; code += 1) {
          literals.push(String.fromCodePoint(code));
        }
      } else {
        literals.push(startChar);
      }
    }

    if (!closed) {
      throw new SyntaxError(`Unclosed character class "[" at position ${startPos}.`);
    }
    if (literals.length === 0) {
      throw new SyntaxError(`Empty character class "[]" at position ${startPos}.`);
    }

    const unique = [...new Set(literals)];
    let node = { type: 'literal', value: unique[0] };
    for (let i = 1; i < unique.length; i += 1) {
      node = { type: 'union', left: node, right: { type: 'literal', value: unique[i] } };
    }
    return node;
  }

  function parseAtom() {
    const ch = peek();
    if (ch === null || ch === '|' || ch === ')') {
      return null;
    }
    if (ch === '*' || ch === '+' || ch === '?') {
      throw new SyntaxError(`Quantifier "${ch}" has no preceding expression at position ${pos}.`);
    }

    consume();

    if (ch === '(') {
      const openPos = pos - 1;
      const inner = parseUnion();
      if (peek() !== ')') {
        throw new SyntaxError(`Unclosed "(" at position ${openPos}.`);
        
export const EPSILON = 'ε';
export const WILDCARD = '__ANY__';
export const DEAD_STATE = null;

const POSTFIX_OPERATORS = new Set(['*', '+', '?']);

const PRESET_EXAMPLES = [
  {
    id: 'loan-id',
    label: 'Microloan Voucher ID — (ML|MICRO)-[0-9]+',
    pattern: '(ML|MICRO)-[0-9]+',
    sample: 'ML-4082'
  },
  {
    id: 'impact-tier',
    label: 'Lender Tier & Currency — (SEED|GROW|IMPACT)(-(USD|KES|INR))?',
    pattern: '(SEED|GROW|IMPACT)(-(USD|KES|INR))?',
    sample: 'IMPACT-KES'
  },
  {
    id: 'binary-ending',
    label: 'Classic Subset DFA — (a|b)*abb',
    pattern: '(a|b)*abb',
    sample: 'ababb'
  },
  {
    id: 'repayment-code',
    label: 'Repayment Code — R[0-9][0-9]-(OK|DUE)',
    pattern: 'R[0-9][0-9]-(OK|DUE)',
    sample: 'R12-OK'
  },
  {
    id: 'wildcard-batch',
    label: 'Batch Tag with Wildcard — B.-[a-c]*',
    pattern: 'B.-[a-c]*',
    sample: 'B7-abca'
  }
];

/**
 * Formal Regular Expression Parser, Thompson NFA Builder,
 * Powerset Subset DFA Compiler, and Step-by-Step Debugger Engine
 * for Charity Microloans (MICRO-IMPACT).
 */
export class CharityMicroloansAutomatonEngine {
  constructor(options = {}) {
    this.pattern = null;
    this.ast = null;
    this.nfa = null;
    this.dfa = null;
    this.compiled = false;

    this.currentDfaState = null;
    this.currentNfaStates = [];
    this.stepIndex = 0;
    this.consumed = '';
    this.alive = false;
    this.steps = [];

    if (typeof options.pattern === 'string') {
      this.compileRegex(options.pattern);
    }
  }

  /**
   * Parses a regular expression, constructs a Thompson NFA with explicit
   * epsilon transitions, compiles a deterministic DFA via powerset subset
   * construction, and resets the debugger cursor.
   * @param {string} pattern
   */
  compileRegex(pattern) {
    if (typeof pattern !== 'string') {
      throw new TypeError('Regex pattern must be a string.');
    }

    const ast = parseRegexToAst(pattern);
    const nfa = buildThompsonNfa(ast);
    const dfa = subsetConstruction(nfa);

    this.pattern = pattern;
    this.ast = ast;
    this.nfa = nfa;
    this.dfa = dfa;
    this.compiled = true;

    this.resetSimulation();

    return {
      pattern: this.pattern,
      alphabet: [...this.dfa.alphabet],
      hasWildcard: this.dfa.hasWildcard,
      nfa: this.nfa,
      dfa: this.dfa,
      nfaStateCount: this.nfa.states.length,
      stateCount: this.dfa.states.length
    };
  }

  /**
   * Resets the step-by-step simulation cursor back to the start state.
   */
  resetSimulation() {
    this.#assertCompiled();
    this.currentDfaState = this.dfa.startState;
    this.currentNfaStates = [...this.dfa.stateMap[this.dfa.startState].nfaStates];
    this.stepIndex = 0;
    this.consumed = '';
    this.alive = true;
    this.steps = [];
    return this.getSnapshot();
  }

  /**
   * Consumes one character, advancing both DFA and NFA simulations.
   * @param {string} char
   */
  stepChar(char) {
    this.#assertCompiled();

    if (typeof char !== 'string' || char.length !== 1) {
      throw new RangeError('stepChar(char) requires a single-character string.');
    }

    const prevDfaState = this.currentDfaState;
    const prevNfaStates = [...this.currentNfaStates];

    let nextDfaState = DEAD_STATE;
    let dfaEdgeSymbol = null;

    if (prevDfaState !== DEAD_STATE) {
      const stateObj = this.dfa.stateMap[prevDfaState];
      if (Object.prototype.hasOwnProperty.call(stateObj.transitions, char)) {
        nextDfaState = stateObj.transitions[char];
        dfaEdgeSymbol = char;
      } else if (this.dfa.hasWildcard && stateObj.wildcardTarget !== null) {
        nextDfaState = stateObj.wildcardTarget;
        dfaEdgeSymbol = WILDCARD;
      }
    }

    const nfaStep = stepNfaStates(this.nfa, prevNfaStates, char);

    this.currentDfaState = nextDfaState;
    this.currentNfaStates = nfaStep.nextStates;
    this.consumed += char;
    this.stepIndex += 1;
    this.alive = nextDfaState !== DEAD_STATE;

    const isAccepting =
      nextDfaState !== DEAD_STATE && this.dfa.acceptStates.includes(nextDfaState);

    const stepRecord = {
      step: this.stepIndex,
      char,
      fromState: prevDfaState,
      toState: nextDfaState,
      dfaEdgeSymbol,
      fromNfaStates: prevNfaStates,
      toNfaStates: [...nfaStep.nextStates],
      nfaDirectEdges: nfaStep.directEdges,
      nfaEpsilonEdges: nfaStep.epsilonEdges,
      alive: this.alive,
      dead: !this.alive,
      isAccepting,
      accepted: isAccepting,
      consumed: this.consumed
    };

    this.steps.push(stepRecord);
    return stepRecord;
  }

  /**
   * Simulates an entire candidate string for exact full-string matching.
   * @param {string} inputString
   */
  simulate(inputString) {
    this.#assertCompiled();

    if (typeof inputString !== 'string') {
      throw new TypeError('Input to simulate() must be a string.');
    }

    this.resetSimulation();
    let rejectedAt = null;

    for (let i = 0; i < inputString.length; i += 1) {
      const result = this.stepChar(inputString[i]);
      if (!result.alive && rejectedAt === null) {
        rejectedAt = i;
      }
    }

    const accepted =
      this.currentDfaState !== DEAD_STATE &&
      this.dfa.acceptStates.includes(this.currentDfaState);

    return {
      pattern: this.pattern,
      input: inputString,
      accepted,
      finalState: this.currentDfaState,
      activeNfaStates: [...this.currentNfaStates],
      isAcceptingState: accepted,
      endedInDeadState: !this.alive,
      rejectedAt,
      steps: this.steps.map((s) => ({ ...s }))
    };
  }

  /**
   * Returns deterministic DFA and Thompson NFA transition tables.
   */
  getTransitionTable() {
    this.#assertCompiled();

    const rows = this.dfa.states.map((state) => {
      const transitions = {};
      for (const sym of this.dfa.alphabet) {
        transitions[sym] = Object.prototype.hasOwnProperty.call(state.transitions, sym)
          ? state.transitions[sym]
          : null;
      }
      return {
        id: state.id,
        nfaStates: [...state.nfaStates],
        nfaLabel: `{${state.nfaStates.map((id) => `q${id}`).join(', ')}}`,
        isStart: state.isStart,
        isAccept: state.isAccept,
        transitions,
        wildcardTarget: state.wildcardTarget
      };
    });

    const nfaRows = this.nfa.states.map((state) => {
      const transitions = {};
      for (const sym of this.nfa.alphabet) {
        transitions[sym] = [];
      }
      const epsilonTargets = [];
      const wildcardTargets = [];

      for (const edge of state.edges) {
        if (edge.symbol === EPSILON) {
          epsilonTargets.push(edge.to);
        } else if (edge.symbol === WILDCARD) {
          wildcardTargets.push(edge.to);
        } else {
          if (!transitions[edge.symbol]) {
            transitions[edge.symbol] = [];
          }
          transitions[edge.symbol].push(edge.to);
        }
      }

      return {
        id: state.id,
        label: `q${state.id}`,
        isStart: state.id === this.nfa.startState,
        isAccept: this.nfa.acceptStates.includes(state.id),
        epsilonTargets,
        wildcardTargets,
        transitions
      };
    });

    return {
      pattern: this.pattern,
      alphabet: [...this.dfa.alphabet],
      hasWildcard: this.dfa.hasWildcard,
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      states: rows,
      rows,
      nfa: {
        startState: this.nfa.startState,
        acceptStates: [...this.nfa.acceptStates],
        alphabet: [...this.nfa.alphabet],
        hasWildcard: this.nfa.hasWildcard,
        states: nfaRows
      }
    };
  }

  /**
   * Returns a snapshot of the current debugger cursor and active state sets.
   */
  getSnapshot() {
    const isAccepting =
      this.compiled &&
      this.currentDfaState !== DEAD_STATE &&
      this.dfa.acceptStates.includes(this.currentDfaState);

    return {
      compiled: this.compiled,
      pattern: this.pattern,
      currentDfaState: this.currentDfaState,
      currentNfaStates: [...this.currentNfaStates],
      stepIndex: this.stepIndex,
      consumed: this.consumed,
      alive: this.alive,
      isAccepting,
      steps: this.steps.map((s) => ({ ...s }))
    };
  }

  #assertCompiled() {
    if (!this.compiled || !this.dfa || !this.nfa) {
      throw new Error('No regex compiled. Call compileRegex(pattern) first.');
    }
  }
}

/* ============================================================================
 * 1. Recursive-Descent Regular Expression Parser -> AST
 * ========================================================================== */

function parseRegexToAst(pattern) {
  let cursor = 0;

  function peek() {
    return cursor < pattern.length ? pattern[cursor] : null;
  }

  function consume() {
    const ch = pattern[cursor];
    cursor += 1;
    return ch;
  }

  function parseExpression() {
    let node = parseConcat();
    while (peek() === '|') {
      consume();
      const right = parseConcat();
      node = { type: 'union', left: node, right };
    }
    return node;
  }

  function parseConcat() {
    const parts = [];
    while (true) {
      const ch = peek();
      if (ch === null || ch === '|' || ch === ')') {
        break;
      }
      parts.push(parseFactor());
    }

    if (parts.length === 0) {
      return { type: 'epsilon' };
    }

    return parts.reduce((acc, next) => ({ type: 'concat', left: acc, right: next }));
  }

  function parseFactor() {
    const ch = peek();
    if (POSTFIX_OPERATORS.has(ch)) {
      throw new SyntaxError(`Unexpected quantifier '${ch}' with nothing to repeat at index ${cursor}.`);
    }

    let node = parseAtom();

    if (POSTFIX_OPERATORS.has(peek())) {
      const op = consume();
      if (op === '*') {
        node = { type: 'star', expr: node };
      } else if (op === '+') {
        node = { type: 'plus', expr: node };
      } else {
        node = { type: 'optional', expr: node };
      }

      if (POSTFIX_OPERATORS.has(peek())) {
        throw new SyntaxError(`Nested quantifier '${peek()}' at index ${cursor} requires parentheses.`);
      }
    }

    return node;
  }

  function parseAtom() {
    const ch = peek();

    if (ch === '(') {
      const openPos = cursor;
      consume();
      const inner = parseExpression();
      if (peek() !== ')') {
        throw new SyntaxError(`Unclosed '(' opened at index ${openPos}.`);

      }
      consume();
      return inner;
    }

    if (ch === '[') {

      return parseCharClass();
    }

    if (ch === '\\') {
      return { type: 'literal', value: parseEscapedChar() };
    }

    return { type: 'literal', value: ch };
  }

  function parseQuantified() {
    const atom = parseAtom();
    if (!atom) return null;

    const next = peek();
    if (next === '*' || next === '+' || next === '?') {
      consume();
      const opType = next === '*' ? 'star' : next === '+' ? 'plus' : 'optional';
      const trailing = peek();
      if (trailing === '*' || trailing === '+' || trailing === '?') {
        throw new SyntaxError(
          `Unexpected stacked quantifier "${trailing}" at position ${pos}; wrap with parentheses first.`
        );
      }
      return { type: opType, expr: atom };
    }

    return atom;
  }

  function parseConcat() {
    const parts = [];
    while (true) {
      const item = parseQuantified();
      if (!item) break;
      parts.push(item);
    }
    if (parts.length === 0) {
      return { type: 'empty' };
    }
    let node = parts[0];
    for (let i = 1; i < parts.length; i += 1) {
      node = { type: 'concat', left: node, right: parts[i] };
    }
    return node;
  }

  function parseUnion() {
    let left = parseConcat();
    while (peek() === '|') {
      consume();
      const right = parseConcat();
      left = { type: 'union', left, right };
    }
    return left;
  }

  const ast = parseUnion();
  if (pos < pattern.length) {
    throw new SyntaxError(`Unexpected character "${pattern[pos]}" at position ${pos}.`);

      return parseCharClassAtom();
    }

    if (ch === '\\') {
      const escPos = cursor;
      consume();
      const next = peek();
      if (next === null) {
        throw new SyntaxError(`Trailing escape '\\' at index ${escPos}.`);
      }
      consume();
      if (next === 'e') {
        return { type: 'epsilon' };
      }
      return { type: 'literal', value: next };
    }

    if (ch === '.') {
      consume();
      return { type: 'wildcard' };
    }

    if (ch === EPSILON) {
      consume();
      return { type: 'epsilon' };
    }

    if (ch === ')' || ch === '|') {
      throw new SyntaxError(`Unexpected token '${ch}' at index ${cursor}.`);
    }

    consume();
    return { type: 'literal', value: ch };
  }

  function parseCharClassAtom() {
    const startPos = cursor;
    consume(); // '['

    if (peek() === '^') {
      throw new SyntaxError(`Negated character class '[^...]' is not supported at index ${startPos}.`);
    }

    const chars = [];
    while (peek() !== null && peek() !== ']') {
      let current;
      if (peek() === '\\') {
        consume();
        if (peek() === null) {
          throw new SyntaxError(`Unclosed escape inside character class at index ${startPos}.`);
        }
        current = consume();
      } else {
        current = consume();
      }

      if (peek() === '-' && cursor + 1 < pattern.length && pattern[cursor + 1] !== ']') {
        consume(); // '-'
        let rangeEnd;
        if (peek() === '\\') {
          consume();
          if (peek() === null) {
            throw new SyntaxError(`Unclosed escape in character range at index ${startPos}.`);
          }
          rangeEnd = consume();
        } else {
          rangeEnd = consume();
        }

        const startCode = current.charCodeAt(0);
        const endCode = rangeEnd.charCodeAt(0);
        if (startCode > endCode) {
          throw new SyntaxError(`Invalid character range '${current}-${rangeEnd}' at index ${startPos}.`);
        }
        for (let code = startCode; code <= endCode; code += 1) {
          chars.push(String.fromCharCode(code));
        }
      } else {
        chars.push(current);
      }
    }

    if (peek() !== ']') {
      throw new SyntaxError(`Unclosed character class '[' at index ${startPos}.`);
    }
    consume(); // ']'

    const uniqueChars = [...new Set(chars)];
    if (uniqueChars.length === 0) {
      throw new SyntaxError(`Empty character class '[]' at index ${startPos}.`);
    }

    return uniqueChars
      .map((sym) => ({ type: 'literal', value: sym }))
      .reduce((acc, next) => ({ type: 'union', left: acc, right: next }));
  }

  const ast = parseExpression();
  if (cursor < pattern.length) {
    throw new SyntaxError(`Unexpected character '${pattern[cursor]}' at index ${cursor}.`);

  }
  return ast;
}


/**
 * Builds an NFA with explicit epsilon transitions using Thompson's construction.
 */
function buildThompsonNfa(ast) {
  const statesById = new Map();
  let nextStateId = 0;

  function createState() {
    const id = nextStateId;
    nextStateId += 1;
    const state = { id, transitions: [] };
    statesById.set(id, state);
    return id;
  }

  function addEdge(from, symbol, to) {
    statesById.get(from).transitions.push({ symbol, to });

/* ============================================================================
 * 2. Thompson's Construction (AST -> NFA with explicit epsilon transitions)
 * ========================================================================== */

function buildThompsonNfa(ast) {
  let nextId = 0;
  const states = [];
  const alphabetSet = new Set();
  let hasWildcard = false;

  function createState() {
    const id = nextId;
    nextId += 1;
    const state = { id, edges: [] };
    states.push(state);
    return id;
  }

  function addEdge(from, to, symbol) {
    states[from].edges.push({ from, to, symbol });
    if (symbol === WILDCARD) {
      hasWildcard = true;
    } else if (symbol !== EPSILON) {
      alphabetSet.add(symbol);
    }

  }

  function compileNode(node) {
    switch (node.type) {

      case 'empty': {
        const start = createState();
        const accept = createState();
        addEdge(start, null, accept);

      case 'epsilon': {
        const start = createState();
        const accept = createState();
        addEdge(start, accept, EPSILON);

        return { start, accept };
      }

      case 'literal': {
        const start = createState();
        const accept = createState();

        addEdge(start, node.value, accept);

        addEdge(start, accept, node.value);
        return { start, accept };
      }

      case 'wildcard': {
        const start = createState();
        const accept = createState();
        addEdge(start, accept, WILDCARD);

        return { start, accept };
      }

      case 'concat': {
        const left = compileNode(node.left);
        const right = compileNode(node.right);

        // Merge left.accept with right.start (Thompson invariant: left.accept has out-degree 0)
        const rightStartState = statesById.get(right.start);
        for (const edge of rightStartState.transitions) {
          addEdge(left.accept, edge.symbol, edge.to);
        }
        statesById.delete(right.start);

        addEdge(left.accept, right.start, EPSILON);

        return { start: left.start, accept: right.accept };
      }

      case 'union': {
        const start = createState();

        const left = compileNode(node.left);
        const right = compileNode(node.right);
        const accept = createState();
        addEdge(start, null, left.start);
        addEdge(start, null, right.start);
        addEdge(left.accept, null, accept);
        addEdge(right.accept, null, accept);

        const accept = createState();
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        addEdge(start, left.start, EPSILON);
        addEdge(start, right.start, EPSILON);
        addEdge(left.accept, accept, EPSILON);
        addEdge(right.accept, accept, EPSILON);

        return { start, accept };
      }

      case 'star': {
        const start = createState();

        const inner = compileNode(node.expr);
        const accept = createState();
        addEdge(start, null, inner.start);
        addEdge(start, null, accept);
        addEdge(inner.accept, null, inner.start);
        addEdge(inner.accept, null, accept);

        const accept = createState();
        const inner = compileNode(node.expr);
        addEdge(start, inner.start, EPSILON);
        addEdge(start, accept, EPSILON);
        addEdge(inner.accept, inner.start, EPSILON);
        addEdge(inner.accept, accept, EPSILON);

        return { start, accept };
      }

      case 'plus': {
        const start = createState();

        const inner = compileNode(node.expr);
        const accept = createState();
        addEdge(start, null, inner.start);
        addEdge(inner.accept, null, inner.start);
        addEdge(inner.accept, null, accept);

        const accept = createState();
        const inner = compileNode(node.expr);
        addEdge(start, inner.start, EPSILON);
        addEdge(inner.accept, inner.start, EPSILON);
        addEdge(inner.accept, accept, EPSILON);

        return { start, accept };
      }

      case 'optional': {
        const start = createState();

        const inner = compileNode(node.expr);
        const accept = createState();
        addEdge(start, null, inner.start);
        addEdge(start, null, accept);
        addEdge(inner.accept, null, accept);

        const accept = createState();
        const inner = compileNode(node.expr);
        addEdge(start, inner.start, EPSILON);
        addEdge(start, accept, EPSILON);
        addEdge(inner.accept, accept, EPSILON);

        return { start, accept };
      }

      default:
        throw new Error(`Unsupported AST node type: ${node.type}`);
    }
  }


  const fragment = compileNode(ast);

  // Renumber states densely 0..N-1 in BFS order from start for readability
  const order = [];
  const visited = new Set([fragment.start]);
  const queue = [fragment.start];
  while (queue.length > 0) {
    const id = queue.shift();
    order.push(id);
    for (const edge of statesById.get(id).transitions) {
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        queue.push(edge.to);
      }
    }
  }
  for (const id of statesById.keys()) {
    if (!visited.has(id)) {
      order.push(id);
    }
  }

  const remap = new Map();
  order.forEach((oldId, idx) => remap.set(oldId, idx));

  const states = order.map((oldId, idx) => ({
    id: idx,
    transitions: statesById.get(oldId).transitions.map((edge) => ({
      symbol: edge.symbol,
      to: remap.get(edge.to)
    }))
  }));

  const alphabetSet = new Set();
  for (const state of states) {
    for (const edge of state.transitions) {
      if (edge.symbol !== null) {
        alphabetSet.add(edge.symbol);
      }
    }
  }

  return {
    start: remap.get(fragment.start),
    accept: remap.get(fragment.accept),
    states,
    alphabet: [...alphabetSet].sort()
  };
}

function computeEpsilonClosure(nfa, initialStateIds) {
  const closure = new Set(initialStateIds);
  const stack = [...closure];

  while (stack.length > 0) {
    const stateId = stack.pop();
    const state = nfa.states[stateId];
    if (!state) continue;
    for (const edge of state.transitions) {
      if (edge.symbol === null && !closure.has(edge.to)) {
        closure.add(edge.to);
        stack.push(edge.to);
      }
    }
  }

  return [...closure].sort((a, b) => a - b);
}

function moveNfaStates(nfa, stateIds, symbol) {
  const next = new Set();
  for (const stateId of stateIds) {
    const state = nfa.states[stateId];
    if (!state) continue;
    for (const edge of state.transitions) {
      if (edge.symbol === symbol) {
        next.add(edge.to);
      }
    }
  }
  return [...next].sort((a, b) => a - b);
}

/**
 * Converts an NFA into a DFA using powerset subset construction.
 */
function buildSubsetDfa(nfa) {
  const keyOf = (ids) => ids.join(',');
  const startNfaStates = computeEpsilonClosure(nfa, [nfa.start]);

  const states = [];
  const statesById = Object.create(null);
  const subsetToDfaId = new Map();
  const queue = [];

  function registerState(nfaStates, isStart = false) {
    const key = keyOf(nfaStates);
    if (subsetToDfaId.has(key)) {
      return subsetToDfaId.get(key);
    }
    const id = `D${states.length}`;
    const stateObj = {
      id,
      index: states.length,
      nfaStates,
      isStart,
      isAccept: nfaStates.includes(nfa.accept),
      transitions: Object.create(null)
    };
    states.push(stateObj);
    statesById[id] = stateObj;
    subsetToDfaId.set(key, id);
    queue.push(stateObj);
    return id;
  }

  const startState = registerState(startNfaStates, true);

  while (queue.length > 0) {
    const current = queue.shift();
    for (const symbol of nfa.alphabet) {
      const moved = moveNfaStates(nfa, current.nfaStates, symbol);
      if (moved.length === 0) {
        current.transitions[symbol] = null;
        continue;
      }
      const closure = computeEpsilonClosure(nfa, moved);
      const targetId = registerState(closure, false);
      current.transitions[symbol] = targetId;
    }
  }

  return {
    startState,
    acceptStates: states.filter((s) => s.isAccept).map((s) => s.id),
    alphabet: [...nfa.alphabet],
    states,
    statesById
  };
}

/**
 * Core Regex-to-NFA/DFA compiler and step-by-step simulation engine.
 */
export class CharityMicroloansAutomatonEngine {
  constructor(pattern = null) {
    this.pattern = null;
    this.ast = null;
    this.nfa = null;
    this.dfa = null;
    this.currentDfaState = null;
    this.currentNfaStates = [];
    this.consumedInput = '';
    this.stepIndex = 0;
    this.lastTransition = null;
    this.history = [];

    if (pattern !== null && pattern !== undefined) {
      this.compileRegex(pattern);
    }
  }

  #assertCompiled() {
    if (!this.dfa || !this.nfa) {
      throw new Error('No regular expression compiled. Call compileRegex(pattern) first.');
    }
  }

  /**
   * Compiles a regular expression string into an NFA (Thompson's construction)
   * and an equivalent DFA (powerset subset construction).
   */
  compileRegex(pattern) {
    const ast = parseRegexToAst(pattern);
    const nfa = buildThompsonNfa(ast);
    const dfa = buildSubsetDfa(nfa);

    this.pattern = pattern;
    this.ast = ast;
    this.nfa = nfa;
    this.dfa = dfa;

    this.resetSimulation();

    const epsilonTransitionCount = nfa.states.reduce(
      (count, state) => count + state.transitions.filter((t) => t.symbol === null).length,
      0
    );

    return {
      pattern: this.pattern,
      alphabet: [...this.dfa.alphabet],
      nfa: {
        startState: this.nfa.start,
        acceptStates: [this.nfa.accept],
        stateCount: this.nfa.states.length,
        epsilonTransitionCount
      },
      dfa: {
        startState: this.dfa.startState,
        acceptStates: [...this.dfa.acceptStates],
        stateCount: this.dfa.states.length
      }
    };
  }

  /**
   * Resets the interactive simulation cursor back to the start state.
   */
  resetSimulation() {
    this.#assertCompiled();
    const startObj = this.dfa.statesById[this.dfa.startState];
    this.currentDfaState = this.dfa.startState;
    this.currentNfaStates = [...startObj.nfaStates];
    this.consumedInput = '';
    this.stepIndex = 0;
    this.lastTransition = null;
    this.history = [];
    return this.getSimulationState();
  }

  /**
   * Returns a snapshot of the current simulation cursor.
   */
  getSimulationState() {
    this.#assertCompiled();
    const isDead = this.currentDfaState === null;
    const accepted = !isDead && this.dfa.statesById[this.currentDfaState].isAccept;
    return {
      pattern: this.pattern,
      step: this.stepIndex,
      consumed: this.consumedInput,
      currentDfaState: this.currentDfaState,
      currentNfaStates: [...this.currentNfaStates],
      accepted,
      isDead,
      status: isDead ? 'dead' : (accepted ? 'accepted' : 'active'),
      lastTransition: this.lastTransition ? { ...this.lastTransition } : null
    };
  }

  /**
   * Advances the simulation by exactly one character, updating both DFA and NFA state tracking.
   */
  stepChar(char) {
    this.#assertCompiled();
    if (typeof char !== 'string' || [...char].length !== 1) {
      throw new TypeError('stepChar(char) requires a single-character string.');
    }

    const fromDfaState = this.currentDfaState;
    const fromNfaStates = [...this.currentNfaStates];

    let toDfaState = null;
    if (fromDfaState !== null) {
      const stateObj = this.dfa.statesById[fromDfaState];
      toDfaState = Object.hasOwn(stateObj.transitions, char) ? stateObj.transitions[char] : null;
    }

    const movedNfaStates = moveNfaStates(this.nfa, fromNfaStates, char);
    const toNfaStates = movedNfaStates.length > 0
      ? computeEpsilonClosure(this.nfa, movedNfaStates)
      : [];

    this.currentDfaState = toDfaState;
    this.currentNfaStates = toNfaStates;
    this.consumedInput += char;
    this.stepIndex += 1;

    const isDead = toDfaState === null;
    const accepted = !isDead && this.dfa.statesById[toDfaState].isAccept;
    const status = isDead ? 'dead' : (accepted ? 'accepted' : 'active');

    const record = {
      step: this.stepIndex,
      char,
      consumed: this.consumedInput,
      fromState: fromDfaState,
      toState: toDfaState,
      fromNfaStates,
      movedNfaStates,
      toNfaStates: [...toNfaStates],
      accepted,
      isDead,
      status
    };

    this.lastTransition = {
      fromDfaState,
      toDfaState,
      symbol: char,
      fromNfaStates,
      movedNfaStates,
      toNfaStates: [...toNfaStates]
    };
    this.history.push(record);

    return record;
  }

  /**
   * Simulates the full candidate input string from the start state and returns
   * acceptance outcome along with the complete step-by-step trace.
   */
  simulate(inputString) {
    this.#assertCompiled();
    if (typeof inputString !== 'string') {
      throw new TypeError('simulate(inputString) requires a string input.');
    }

    this.resetSimulation();
    const steps = [];
    for (const ch of inputString) {
      steps.push(this.stepChar(ch));
    }

    const finalSnapshot = this.getSimulationState();
    return {
      pattern: this.pattern,
      input: inputString,
      accepted: finalSnapshot.accepted,
      isDead: finalSnapshot.isDead,
      startState: this.dfa.startState,
      finalState: this.currentDfaState,
      finalNfaStates: [...this.currentNfaStates],
      steps,
      stepCount: steps.length
    };
  }

  /**
   * Returns the complete DFA and NFA transition tables for inspection and rendering.
   */
  getTransitionTable() {
    this.#assertCompiled();

    const epsilonTransitions = [];
    const nfaStates = this.nfa.states.map((state) => {
      const transitions = state.transitions.map((edge) => {
        const isEpsilon = edge.symbol === null;
        if (isEpsilon) {
          epsilonTransitions.push({ from: state.id, to: edge.to });
        }
        return {
          symbol: edge.symbol,
          isEpsilon,
          label: isEpsilon ? EPSILON : edge.symbol,
          to: edge.to
        };
      });

      return {
        id: state.id,
        label: `q${state.id}`,
        isStart: state.id === this.nfa.start,
        isAccept: state.id === this.nfa.accept,
        transitions
      };
    });

    return {
      pattern: this.pattern,
      alphabet: [...this.dfa.alphabet],
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      states: this.dfa.states.map((state) => ({
        id: state.id,
        nfaStates: [...state.nfaStates],
        isStart: state.isStart,
        isAccept: state.isAccept,
        transitions: { ...state.transitions }
      })),
      nfa: {
        startState: this.nfa.start,
        acceptStates: [this.nfa.accept],
        stateCount: this.nfa.states.length,
        states: nfaStates,
        epsilonTransitions
      }
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser Interactive Visualizer & Step Debugger Mount                       */
/* -------------------------------------------------------------------------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, String(val));
  }
  return el;
}

function formatSymbolLabel(symbols) {
  const joined = symbols.join(', ');
  return joined.length > 16 ? `${joined.slice(0, 14)}…` : joined;
}

function computeBfsLayout(nodes, startId, getNeighbors) {
  const depthMap = new Map([[startId, 0]]);
  const queue = [startId];

  while (queue.length > 0) {
    const id = queue.shift();
    const depth = depthMap.get(id);
    for (const nextId of getNeighbors(id)) {
      if (nextId !== null && nextId !== undefined && !depthMap.has(nextId)) {
        depthMap.set(nextId, depth + 1);
        queue.push(nextId);

  const fragment = compileNode(ast);
  const transitions = [];
  for (const state of states) {
    for (const edge of state.edges) {
      transitions.push({ ...edge });
    }
  }

  return {
    startState: fragment.start,
    acceptStates: [fragment.accept],
    alphabet: [...alphabetSet].sort(),
    hasWildcard,
    states,
    transitions
  };
}

/* ============================================================================
 * 3. Powerset Subset Construction (NFA -> Deterministic Finite Automaton)
 * ========================================================================== */

function epsilonClosure(nfa, seedStates) {
  const closure = new Set(seedStates);
  const stack = [...seedStates];
  const epsilonEdges = [];

  while (stack.length > 0) {
    const stateId = stack.pop();
    for (const edge of nfa.states[stateId].edges) {
      if (edge.symbol === EPSILON) {
        epsilonEdges.push({ from: edge.from, to: edge.to, symbol: EPSILON });
        if (!closure.has(edge.to)) {
          closure.add(edge.to);
          stack.push(edge.to);
        }
      }
    }
  }

  return {
    states: [...closure].sort((a, b) => a - b),
    epsilonEdges
  };
}

function moveNfa(nfa, stateSet, symbol) {
  const targets = new Set();
  const directEdges = [];

  for (const stateId of stateSet) {
    for (const edge of nfa.states[stateId].edges) {
      const matchesSymbol =
        edge.symbol === symbol ||
        (symbol !== WILDCARD && edge.symbol === WILDCARD);
      if (matchesSymbol) {
        targets.add(edge.to);
        directEdges.push({ from: edge.from, to: edge.to, symbol: edge.symbol });
      }
    }
  }

  return {
    states: [...targets].sort((a, b) => a - b),
    directEdges
  };
}

function stepNfaStates(nfa, currentStates, char) {
  if (!currentStates.length) {
    return { nextStates: [], directEdges: [], epsilonEdges: [] };
  }
  const moved = moveNfa(nfa, currentStates, char);
  const closed = epsilonClosure(nfa, moved.states);
  return {
    nextStates: closed.states,
    directEdges: moved.directEdges,
    epsilonEdges: closed.epsilonEdges
  };
}

function subsetConstruction(nfa) {
  const initialClosure = epsilonClosure(nfa, [nfa.startState]).states;
  const queue = [initialClosure];
  const keyToId = new Map();
  const dfaStates = [];
  const stateMap = {};
  const transitions = [];
  const acceptSet = new Set(nfa.acceptStates);

  function registerState(nfaStateList) {
    const key = nfaStateList.join(',');
    if (keyToId.has(key)) {
      return keyToId.get(key);
    }
    const id = `D${dfaStates.length}`;
    keyToId.set(key, id);

    const isStart = dfaStates.length === 0;
    const isAccept = nfaStateList.some((s) => acceptSet.has(s));

    const stateObj = {
      id,
      nfaStates: [...nfaStateList],
      isStart,
      isAccept,
      transitions: {},
      wildcardTarget: null
    };

    dfaStates.push(stateObj);
    stateMap[id] = stateObj;
    if (!isStart) {
      queue.push(nfaStateList);
    }
    return id;
  }

  const startState = registerState(initialClosure);

  let idx = 0;
  while (idx < queue.length) {
    const currentSet = queue[idx];
    idx += 1;
    const fromId = keyToId.get(currentSet.join(','));
    const fromStateObj = stateMap[fromId];

    for (const sym of nfa.alphabet) {
      const moved = moveNfa(nfa, currentSet, sym);
      if (moved.states.length === 0) {
        continue;
      }
      const nextSet = epsilonClosure(nfa, moved.states).states;
      const toId = registerState(nextSet);
      fromStateObj.transitions[sym] = toId;
      transitions.push({ from: fromId, to: toId, symbol: sym });
    }

    if (nfa.hasWildcard) {
      const movedWild = moveNfa(nfa, currentSet, WILDCARD);
      if (movedWild.states.length > 0) {
        const nextSet = epsilonClosure(nfa, movedWild.states).states;
        const toId = registerState(nextSet);
        fromStateObj.wildcardTarget = toId;
        transitions.push({ from: fromId, to: toId, symbol: WILDCARD });
      }
    }
  }

  const acceptStates = dfaStates.filter((s) => s.isAccept).map((s) => s.id);

  return {
    startState,
    acceptStates,
    alphabet: [...nfa.alphabet],
    hasWildcard: nfa.hasWildcard,
    states: dfaStates,
    stateMap,
    transitions
  };
}

/* ============================================================================
 * 4. Interactive Visualizer & Step-by-Step Debugger Controller (Browser DOM)
 * ========================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';

function formatSymbolLabel(symbol) {
  if (symbol === WILDCARD) return '.';
  if (symbol === ' ') return '␣';
  return symbol;
}

function condenseSymbolLabels(symbols) {
  const formatted = [...new Set(symbols.map(formatSymbolLabel))];
  if (formatted.length <= 4) {
    return formatted.join(', ');
  }

  // Condense contiguous single-character ASCII runs like 0..9 or A..Z for clean graph edges.
  const singles = formatted.filter((s) => s.length === 1 && s !== '␣').sort();
  const others = formatted.filter((s) => s.length !== 1 || s === '␣');
  const ranges = [];

  let i = 0;
  while (i < singles.length) {
    const start = singles[i];
    let endIdx = i;
    while (
      endIdx + 1 < singles.length &&
      singles[endIdx + 1].charCodeAt(0) === singles[endIdx].charCodeAt(0) + 1
    ) {
      endIdx += 1;
    }
    if (endIdx - i >= 2) {
      ranges.push(`${start}-${singles[endIdx]}`);
    } else {
      for (let k = i; k <= endIdx; k += 1) {
        ranges.push(singles[k]);
      }
    }
    i = endIdx + 1;
  }

  return [...ranges, ...others].join(', ');
}

function computeLayeredPositions(nodeIds, startId, adjacencyMap) {
  const depthMap = new Map();
  const queue = [startId];
  depthMap.set(startId, 0);

  while (queue.length > 0) {
    const cur = queue.shift();
    const depth = depthMap.get(cur);
    const neighbors = adjacencyMap.get(cur) || [];
    for (const next of neighbors) {
      if (!depthMap.has(next)) {
        depthMap.set(next, depth + 1);
        queue.push(next);

      }
    }
  }

  let maxDepth = 0;

  for (const d of depthMap.values()) {
    if (d > maxDepth) maxDepth = d;
  }
  for (const node of nodes) {
    if (!depthMap.has(node.id)) {
      maxDepth += 1;
      depthMap.set(node.id, maxDepth);
    }
  }

  const layers = new Map();
  for (const node of nodes) {
    const depth = depthMap.get(node.id);
    if (!layers.has(depth)) layers.set(depth, []);
    layers.get(depth).push(node.id);
  }

  const colSpacing = 155;
  const rowSpacing = 120;
  const padX = 95;
  const padY = 85;
  const maxLayerCount = Math.max(1, ...[...layers.values()].map((arr) => arr.length));
  const totalHeight = Math.max(260, (maxLayerCount - 1) * rowSpacing + padY * 2);
  const totalWidth = Math.max(540, layers.size * colSpacing + padX * 1.4);

  const positions = new Map();
  for (const [depth, ids] of layers.entries()) {
    const x = padX + depth * colSpacing;
    const layerHeight = (ids.length - 1) * rowSpacing;
    const startY = (totalHeight - layerHeight) / 2;
    ids.forEach((id, idx) => {
      positions.set(id, { x, y: startY + idx * rowSpacing });
    });
  }

  return { positions, width: totalWidth, height: totalHeight };
}

function mountVisualizer() {
  const regexInput = document.getElementById('regex-input');
  const testInput = document.getElementById('test-string-input');
  const compileBtn = document.getElementById('compile-btn');
  const stepBtn = document.getElementById('step-btn');
  const simulateBtn = document.getElementById('simulate-btn');
  const autoplayBtn = document.getElementById('autoplay-btn');
  const resetBtn = document.getElementById('reset-btn');
  const compileErrorEl = document.getElementById('compile-error');
  const outcomeBanner = document.getElementById('outcome-banner');
  const outcomeTitle = document.getElementById('outcome-title');
  const outcomeDetail = document.getElementById('outcome-detail');
  const tapeEl = document.getElementById('char-tape');
  const svgEl = document.getElementById('automaton-svg');
  const tableHead = document.getElementById('transition-thead');
  const tableBody = document.getElementById('transition-tbody');
  const traceBody = document.getElementById('trace-tbody');
  const summaryStatsEl = document.getElementById('automaton-stats');
  const modeButtons = document.querySelectorAll('[data-view-mode]');
  const presetButtons = document.querySelectorAll('[data-preset-pattern]');

  if (!regexInput || !testInput || !svgEl) return;

  const engine = new CharityMicroloansAutomatonEngine();
  let viewMode = 'dfa';
  let candidateString = testInput.value;
  let cursorIndex = 0;
  let autoPlayTimer = null;

  function stopAutoPlay() {
    if (autoPlayTimer !== null) {
      clearInterval(autoPlayTimer);
      autoPlayTimer = null;
    }
    if (autoplayBtn) {
      autoplayBtn.textContent = 'Auto-Play';
      autoplayBtn.setAttribute('aria-pressed', 'false');
    }
  }

  function showError(message) {
    if (!compileErrorEl) return;
    if (message) {
      compileErrorEl.textContent = message;
      compileErrorEl.hidden = false;
    } else {
      compileErrorEl.textContent = '';
      compileErrorEl.hidden = true;
    }
  }

  function renderBanner(simState) {
    const chars = [...candidateString];
    const finished = cursorIndex >= chars.length;

    let bannerState = 'ready';
    let title = 'Ready to Step';
    let detail = `At start state ${simState.currentDfaState} (NFA {${simState.currentNfaStates.map((s) => `q${s}`).join(', ')}}).`;

    if (simState.isDead) {
      bannerState = 'rejected';
      title = finished ? 'REJECTED — Input Does Not Match' : 'DEAD / TRAP STATE — Early Rejection';
      detail = `Consumed "${simState.consumed}" (${cursorIndex}/${chars.length} chars). No valid transition remains.`;
    } else if (finished) {
      if (simState.accepted) {
        bannerState = 'accepted';
        title = 'ACCEPTED — Exact String Match';
        detail = `Matched "${candidateString}" in ${chars.length} step${chars.length === 1 ? '' : 's'} ending at accepting state ${simState.currentDfaState}.`;
      } else {
        bannerState = 'rejected';
        title = 'REJECTED — Ended in Non-Accepting State';
        detail = `Consumed "${candidateString}" and stopped at ${simState.currentDfaState} (not an accepting state).`;
      }
    } else if (cursorIndex > 0) {
      bannerState = 'stepping';
      title = simState.accepted
        ? `STEPPING (${cursorIndex}/${chars.length}) — Prefix Currently Accepting`
        : `STEPPING (${cursorIndex}/${chars.length}) — Prefix In Progress`;
      detail = `Active state: ${simState.currentDfaState} | NFA closure: {${simState.currentNfaStates.map((s) => `q${s}`).join(', ')}}.`;
    }

    outcomeBanner.dataset.outcome = bannerState;
    outcomeTitle.textContent = title;
    outcomeDetail.textContent = detail;
  }

  function renderTape() {
    const chars = [...candidateString];
    if (chars.length === 0) {
      const emptyTag = document.createElement('span');
      emptyTag.className = 'tape-empty';
      emptyTag.textContent = 'ε (empty string — click Simulate or observe start state acceptance)';
      tapeEl.replaceChildren(emptyTag);
      return;
    }

    const fragment = document.createDocumentFragment();
    chars.forEach((ch, idx) => {
      const cell = document.createElement('span');
      cell.className = 'tape-cell';
      if (idx < cursorIndex) {
        const stepRec = engine.history[idx];
        cell.classList.add(stepRec && stepRec.isDead ? 'is-dead-char' : 'is-consumed');
      } else if (idx === cursorIndex) {
        cell.classList.add('is-current');
      }
      cell.textContent = ch === ' ' ? '␣' : ch;
      fragment.appendChild(cell);
    });
    tapeEl.replaceChildren(fragment);
  }

  function renderSvgGraph(table, simState) {
    svgEl.replaceChildren();

    const defs = createSvgEl('defs');
    const createMarker = (id, color) => {
      const marker = createSvgEl('marker', {
        id,

  for (const id of nodeIds) {
    if (!depthMap.has(id)) {
      maxDepth += 1;
      depthMap.set(id, maxDepth);
    } else {
      maxDepth = Math.max(maxDepth, depthMap.get(id));
    }
  }

  const layers = [];
  for (let d = 0; d <= maxDepth; d += 1) {
    layers.push([]);
  }
  for (const id of nodeIds) {
    layers[depthMap.get(id)].push(id);
  }

  const colSpacing = 148;
  const rowSpacing = 112;
  const padX = 96;
  const padY = 82;

  const maxRows = Math.max(1, ...layers.map((l) => l.length));
  const width = Math.max(740, padX * 2 + Math.max(0, layers.length - 1) * colSpacing + 70);
  const height = Math.max(340, padY * 2 + Math.max(0, maxRows - 1) * rowSpacing);

  const positions = new Map();
  layers.forEach((layer, colIdx) => {
    const x = padX + colIdx * colSpacing;
    const totalHeight = (layer.length - 1) * rowSpacing;
    const startY = height / 2 - totalHeight / 2;
    layer.forEach((id, rowIdx) => {
      positions.set(id, { x, y: startY + rowIdx * rowSpacing });
    });
  });

  return { positions, width, height };
}

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function initAutomatonVisualizer(root) {
  const engine = new CharityMicroloansAutomatonEngine();

  const regexInput = root.querySelector('#regex-input');
  const testInput = root.querySelector('#test-string-input');
  const presetSelect = root.querySelector('#preset-select');

  const btnCompile = root.querySelector('#btn-compile');
  const btnStep = root.querySelector('#btn-step');
  const btnAutoStep = root.querySelector('#btn-auto-step');
  const btnSimulate = root.querySelector('#btn-simulate');
  const btnReset = root.querySelector('#btn-reset');
  const btnViewDfa = root.querySelector('#btn-view-dfa');
  const btnViewNfa = root.querySelector('#btn-view-nfa');

  const activeStateBadge = root.querySelector('#active-state-badge');
  const stepCounterBadge = root.querySelector('#step-counter-badge');
  const stateCountBadge = root.querySelector('#state-count-badge');
  const alphabetBadge = root.querySelector('#alphabet-badge');

  const characterTape = root.querySelector('#character-tape');
  const outcomeBanner = root.querySelector('#outcome-banner');
  const svgEl = root.querySelector('#automaton-svg');
  const tableHead = root.querySelector('#transition-table-head');
  const tableBody = root.querySelector('#transition-table-body');
  const traceLog = root.querySelector('#trace-log');

  let viewMode = 'dfa';
  let autoTimer = null;
  let compileError = null;
  let lastStep = null;

  for (const preset of PRESET_EXAMPLES) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.label;
    presetSelect.appendChild(opt);
  }

  function stopAutoStep() {
    if (autoTimer !== null) {
      clearInterval(autoTimer);
      autoTimer = null;
      btnAutoStep.textContent = 'Auto-Step';
      btnAutoStep.classList.remove('active');
    }
  }

  function getCandidateString() {
    return testInput.value;
  }

  function renderBanner() {
    if (compileError) {
      outcomeBanner.className = 'outcome-banner outcome-banner--rejected';
      outcomeBanner.textContent = `COMPILE ERROR // ${compileError}`;
      return;
    }

    const candidate = getCandidateString();
    const snap = engine.getSnapshot();
    const done = snap.stepIndex >= candidate.length;

    if (!snap.alive) {
      const failPos = Math.max(0, snap.stepIndex - 1);
      outcomeBanner.className = 'outcome-banner outcome-banner--rejected';
      outcomeBanner.textContent =
        `REJECTED // Entered Dead Trap State (∅) at index ${failPos} on '${snap.consumed.slice(-1)}' — consumed "${snap.consumed}"`;
      return;
    }

    if (done) {
      if (snap.isAccepting) {
        const displayStr = candidate.length === 0 ? 'ε (empty string)' : `"${candidate}"`;
        outcomeBanner.className = 'outcome-banner outcome-banner--accepted';
        outcomeBanner.textContent =
          `ACCEPTED // Input ${displayStr} matched in accepting state ${snap.currentDfaState} (NFA: {${snap.currentNfaStates.map((id) => `q${id}`).join(', ')}})`;
      } else {
        const displayStr = candidate.length === 0 ? 'ε (empty string)' : `"${candidate}"`;
        outcomeBanner.className = 'outcome-banner outcome-banner--rejected';
        outcomeBanner.textContent =
          `REJECTED // Input ${displayStr} halted in non-accepting state ${snap.currentDfaState}`;
      }
      return;
    }

    if (snap.stepIndex === 0) {
      outcomeBanner.className = 'outcome-banner outcome-banner--idle';
      outcomeBanner.textContent =
        `READY // Start state ${snap.currentDfaState} (NFA ε-closure: {${snap.currentNfaStates.map((id) => `q${id}`).join(', ')}}) — click "Step Char →" or "Simulate Full"`;
      return;
    }

    const nextCh = candidate[snap.stepIndex];
    outcomeBanner.className = 'outcome-banner outcome-banner--running';
    outcomeBanner.textContent =
      `STEPPING (${snap.stepIndex}/${candidate.length}) // At ${snap.currentDfaState}${snap.isAccepting ? ' (accepting)' : ''} — next symbol '${nextCh}'`;
  }

  function renderTelemetry() {
    if (compileError) {
      activeStateBadge.textContent = 'ERR';
      stepCounterBadge.textContent = '—';
      stateCountBadge.textContent = '—';
      alphabetBadge.textContent = '—';
      return;
    }

    const snap = engine.getSnapshot();
    const candidate = getCandidateString();

    if (viewMode === 'dfa') {
      activeStateBadge.textContent = snap.currentDfaState ?? '∅ (DEAD)';
    } else {
      activeStateBadge.textContent =
        snap.currentNfaStates.length > 0
          ? `{${snap.currentNfaStates.map((id) => `q${id}`).join(',')}}`
          : '∅';
    }

    stepCounterBadge.textContent = `${snap.stepIndex} / ${candidate.length}`;
    stateCountBadge.textContent = `${engine.dfa.states.length} / ${engine.nfa.states.length}`;

    const alphaParts = engine.dfa.alphabet.map(formatSymbolLabel);
    if (engine.dfa.hasWildcard) alphaParts.push('.');
    alphabetBadge.textContent = alphaParts.length > 0 ? `{${alphaParts.join(', ')}}` : '{ε}';
  }

  function renderTape() {
    const candidate = getCandidateString();
    const snap = engine.getSnapshot();
    characterTape.replaceChildren();

    if (candidate.length === 0) {
      const emptyCell = document.createElement('span');
      emptyCell.className = 'tape-cell tape-cell--empty';
      emptyCell.textContent = 'ε (empty candidate string)';
      characterTape.appendChild(emptyCell);
      return;
    }

    for (let i = 0; i < candidate.length; i += 1) {
      const cell = document.createElement('span');
      cell.className = 'tape-cell';
      cell.textContent = candidate[i] === ' ' ? '␣' : candidate[i];

      if (i < snap.stepIndex) {
        const stepRec = snap.steps[i];
        cell.classList.add(stepRec && !stepRec.alive ? 'tape-cell--rejected' : 'tape-cell--consumed');
      } else if (i === snap.stepIndex && snap.alive) {
        cell.classList.add('tape-cell--current');
      }
      characterTape.appendChild(cell);
    }
  }

  function renderSvgGraph() {
    svgEl.replaceChildren();
    if (compileError) {
      return;
    }

    const snap = engine.getSnapshot();
    const isDfa = viewMode === 'dfa';

    const nodeIds = isDfa
      ? engine.dfa.states.map((s) => s.id)
      : engine.nfa.states.map((s) => `q${s.id}`);
    const startId = isDfa ? engine.dfa.startState : `q${engine.nfa.startState}`;
    const acceptSet = new Set(
      isDfa ? engine.dfa.acceptStates : engine.nfa.acceptStates.map((id) => `q${id}`)
    );
    const activeSet = new Set(
      isDfa
        ? snap.currentDfaState
          ? [snap.currentDfaState]
          : []
        : snap.currentNfaStates.map((id) => `q${id}`)
    );

    const rawEdges = isDfa
      ? engine.dfa.transitions.map((e) => ({
          from: e.from,
          to: e.to,
          symbol: e.symbol,
          isEpsilon: false
        }))
      : engine.nfa.transitions.map((e) => ({
          from: `q${e.from}`,
          to: `q${e.to}`,
          symbol: e.symbol,
          isEpsilon: e.symbol === EPSILON
        }));

    const adjacencyMap = new Map();
    for (const edge of rawEdges) {
      if (!adjacencyMap.has(edge.from)) {
        adjacencyMap.set(edge.from, []);
      }
      adjacencyMap.get(edge.from).push(edge.to);
    }

    const { positions, width, height } = computeLayeredPositions(nodeIds, startId, adjacencyMap);
    svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);

    // Arrowhead markers
    const defs = createSvgElement('defs');
    const markerSpecs = [
      { id: 'arrow-default', cls: 'marker-default' },
      { id: 'arrow-epsilon', cls: 'marker-epsilon' },
      { id: 'arrow-active', cls: 'marker-active' }
    ];
    for (const spec of markerSpecs) {
      const marker = createSvgElement('marker', {
        id: spec.id,

        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse'
      });

      marker.appendChild(createSvgEl('path', { d: 'M 0 1.5 L 10 5 L 0 8.5 z', fill: color }));
      return marker;
    };
    defs.appendChild(createMarker('arrow-default', '#64748b'));
    defs.appendChild(createMarker('arrow-active', '#10b981'));
    defs.appendChild(createMarker('arrow-epsilon', '#38bdf8'));
    svgEl.appendChild(defs);

    const isNfa = viewMode === 'nfa';
    const rawNodes = isNfa
      ? table.nfa.states.map((s) => ({
          id: s.id,
          label: s.label,
          subLabel: '',
          isStart: s.isStart,
          isAccept: s.isAccept
        }))
      : table.states.map((s) => ({
          id: s.id,
          label: s.id,
          subLabel: `{${s.nfaStates.map((n) => `q${n}`).join(',')}}`,
          isStart: s.isStart,
          isAccept: s.isAccept
        }));

    // Group edges by (from -> to) so parallel transitions render cleanly
    const edgeGroups = new Map();
    if (isNfa) {
      for (const s of table.nfa.states) {
        for (const t of s.transitions) {
          const key = `${s.id}->${t.to}`;
          if (!edgeGroups.has(key)) {
            edgeGroups.set(key, { from: s.id, to: t.to, labels: [], hasEpsilon: false, symbols: [] });
          }
          const group = edgeGroups.get(key);
          group.labels.push(t.label);
          if (t.isEpsilon) group.hasEpsilon = true;
          else group.symbols.push(t.symbol);
        }
      }
    } else {
      for (const s of table.states) {
        for (const sym of table.alphabet) {
          const target = s.transitions[sym];
          if (target === null) continue;
          const key = `${s.id}->${target}`;
          if (!edgeGroups.has(key)) {
            edgeGroups.set(key, { from: s.id, to: target, labels: [], hasEpsilon: false, symbols: [] });
          }
          const group = edgeGroups.get(key);
          group.labels.push(sym);
          group.symbols.push(sym);
        }
      }
    }

    const startId = isNfa ? table.nfa.startState : table.startState;
    const layout = computeBfsLayout(rawNodes, startId, (id) => {
      const neighbors = [];
      for (const g of edgeGroups.values()) {
        if (g.from === id) neighbors.push(g.to);
      }
      return neighbors;
    });

    svgEl.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);

    const radius = isNfa ? 24 : 28;
    const lastTx = simState.lastTransition;

    // Draw edges first so nodes sit above edge endpoints
    const edgeLayer = createSvgEl('g', { class: 'edges-layer' });
    for (const group of edgeGroups.values()) {
      const p1 = layout.positions.get(group.from);
      const p2 = layout.positions.get(group.to);
      if (!p1 || !p2) continue;

      let isActiveEdge = false;
      if (lastTx) {
        if (isNfa) {
          isActiveEdge =
            lastTx.fromNfaStates.includes(group.from) &&
            lastTx.movedNfaStates.includes(group.to) &&
            group.symbols.includes(lastTx.symbol);
        } else {
          isActiveEdge =
            lastTx.fromDfaState === group.from &&
            lastTx.toDfaState === group.to &&
            group.symbols.includes(lastTx.symbol);
        }
      }

      const pathAttrs = {
        class: [
          'transition-edge',
          group.hasEpsilon && group.symbols.length === 0 ? 'is-epsilon' : '',
          isActiveEdge ? 'is-active-edge' : ''
        ].filter(Boolean).join(' '),
        'marker-end': isActiveEdge
          ? 'url(#arrow-active)'
          : (group.hasEpsilon && group.symbols.length === 0 ? 'url(#arrow-epsilon)' : 'url(#arrow-default)')
      };

      let labelX = 0;
      let labelY = 0;

      if (group.from === group.to) {
        // Self-loop above the node
        const sx = p1.x - 12;
        const sy = p1.y - radius + 2;
        const ex = p1.x + 12;
        const ey = p1.y - radius + 2;
        const c1x = p1.x - 28;
        const c1y = p1.y - radius - 46;
        const c2x = p1.x + 28;
        const c2y = p1.y - radius - 46;
        pathAttrs.d = `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${ex} ${ey}`;
        labelX = p1.x;
        labelY = p1.y - radius - 38;

      marker.appendChild(createSvgElement('path', { d: 'M 0 1.5 L 10 5 L 0 8.5 z', class: spec.cls }));
      defs.appendChild(marker);
    }
    svgEl.appendChild(defs);

    // Group edges sharing same (from, to, isEpsilon)
    const groupedMap = new Map();
    for (const edge of rawEdges) {
      const key = `${edge.from}->${edge.to}::${edge.isEpsilon ? 'eps' : 'sym'}`;
      if (!groupedMap.has(key)) {
        groupedMap.set(key, {
          from: edge.from,
          to: edge.to,
          isEpsilon: edge.isEpsilon,
          symbols: []
        });
      }
      groupedMap.get(key).symbols.push(edge.symbol);
    }

    const groupedEdges = [...groupedMap.values()];
    const edgePairCounts = new Set(groupedEdges.map((g) => `${g.from}->${g.to}`));

    const activeEdgePairs = new Set();
    if (lastStep) {
      if (isDfa && lastStep.fromState && lastStep.toState) {
        activeEdgePairs.add(`${lastStep.fromState}->${lastStep.toState}`);
      } else if (!isDfa) {
        for (const e of lastStep.nfaDirectEdges) {
          activeEdgePairs.add(`q${e.from}->q${e.to}`);
        }
        for (const e of lastStep.nfaEpsilonEdges) {
          activeEdgePairs.add(`q${e.from}->q${e.to}`);
        }
      }
    }

    const radius = 26;

    // Start arrow into start node
    const startPos = positions.get(startId);
    if (startPos) {
      svgEl.appendChild(
        createSvgElement('line', {
          x1: startPos.x - radius - 34,
          y1: startPos.y,
          x2: startPos.x - radius - 4,
          y2: startPos.y,
          class: 'start-arrow',
          'marker-end': 'url(#arrow-active)'
        })
      );
    }

    const edgesLayer = createSvgElement('g', { class: 'edges-layer' });
    const nodesLayer = createSvgElement('g', { class: 'nodes-layer' });

    for (const group of groupedEdges) {
      const p1 = positions.get(group.from);
      const p2 = positions.get(group.to);
      if (!p1 || !p2) continue;

      const isActiveEdge = activeEdgePairs.has(`${group.from}->${group.to}`);
      const labelText = group.isEpsilon ? EPSILON : condenseSymbolLabels(group.symbols);
      const markerUrl = isActiveEdge
        ? 'url(#arrow-active)'
        : group.isEpsilon
          ? 'url(#arrow-epsilon)'
          : 'url(#arrow-default)';

      const pathClasses = ['edge-path'];
      if (group.isEpsilon) pathClasses.push('edge-epsilon');
      if (isActiveEdge) pathClasses.push('edge-active');

      let d;
      let labelX;
      let labelY;

      if (group.from === group.to) {
        const sx = p1.x - 10;
        const sy = p1.y - radius;
        const ex = p1.x + 10;
        const ey = p1.y - radius;
        d = `M ${sx} ${sy} C ${p1.x - 30} ${p1.y - radius - 52}, ${p1.x + 30} ${p1.y - radius - 52}, ${ex} ${ey}`;
        labelX = p1.x;
        labelY = p1.y - radius - 44;

      } else {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;


        const hasReverse = edgeGroups.has(`${group.to}->${group.from}`);
        const curveOffset = hasReverse ? 28 : 10;
        const nx = -uy;
        const ny = ux;

        const startX = p1.x + ux * radius;
        const startY = p1.y + uy * radius;
        const endX = p2.x - ux * (radius + 3);
        const endY = p2.y - uy * (radius + 3);
        const ctrlX = (startX + endX) / 2 + nx * curveOffset;
        const ctrlY = (startY + endY) / 2 + ny * curveOffset;

        pathAttrs.d = `M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${endX} ${endY}`;
        labelX = (startX + 2 * ctrlX + endX) / 4;
        labelY = (startY + 2 * ctrlY + endY) / 4 - 6;
      }

      edgeLayer.appendChild(createSvgEl('path', pathAttrs));

      const textLabel = formatSymbolLabel(group.labels);
      const pillWidth = Math.max(22, textLabel.length * 7.5 + 10);
      edgeLayer.appendChild(createSvgEl('rect', {
        x: labelX - pillWidth / 2,
        y: labelY - 10,
        width: pillWidth,
        height: 18,
        rx: 5,
        class: `edge-label-bg ${isActiveEdge ? 'is-active-edge-bg' : ''}`
      }));
      const txt = createSvgEl('text', {
        x: labelX,
        y: labelY + 2,
        class: `edge-label ${group.hasEpsilon && group.symbols.length === 0 ? 'is-epsilon-label' : ''}`
      });
      txt.textContent = textLabel;
      edgeLayer.appendChild(txt);
    }
    svgEl.appendChild(edgeLayer);

    // Draw nodes
    const nodeLayer = createSvgEl('g', { class: 'nodes-layer' });
    for (const node of rawNodes) {
      const pos = layout.positions.get(node.id);
      if (!pos) continue;

      const isActive = isNfa
        ? simState.currentNfaStates.includes(node.id)
        : simState.currentDfaState === node.id;

      const g = createSvgEl('g', {
        class: [
          'state-node',
          node.isStart ? 'is-start' : '',
          node.isAccept ? 'is-accept' : '',
          isActive ? 'is-active' : '',
          isActive && simState.accepted ? 'is-active-accept' : ''
        ].filter(Boolean).join(' '),
        transform: `translate(${pos.x}, ${pos.y})`
      });

      if (node.isStart) {
        g.appendChild(createSvgEl('path', {
          d: `M ${-radius - 32} 0 L ${-radius - 4} 0`,
          class: 'start-arrow',
          'marker-end': 'url(#arrow-active)'
        }));
      }

      if (isActive) {
        g.appendChild(createSvgEl('circle', {
          r: radius + 7,
          class: 'state-pulse-ring'
        }));
      }

      g.appendChild(createSvgEl('circle', {
        r: radius,
        class: 'state-circle'
      }));

      if (node.isAccept) {
        g.appendChild(createSvgEl('circle', {
          r: radius - 5,
          class: 'state-accept-ring'
        }));
      }

      const labelEl = createSvgEl('text', {
        y: node.subLabel ? -2 : 4,
        class: 'state-label'
      });
      labelEl.textContent = node.label;
      g.appendChild(labelEl);

      if (node.subLabel) {
        const subEl = createSvgEl('text', {
          y: 12,
          class: 'state-sublabel'
        });
        subEl.textContent = node.subLabel.length > 10 ? `${node.subLabel.slice(0, 9)}…` : node.subLabel;
        g.appendChild(subEl);
      }

      nodeLayer.appendChild(g);
    }
    svgEl.appendChild(nodeLayer);
  }

  function renderTransitionTable(table, simState) {
    const headRow = document.createElement('tr');
    const headers = ['State', 'Type', 'NFA Subset', ...table.alphabet.map((sym) => (sym === ' ' ? '␣' : sym))];
    headers.forEach((text) => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = text;
      headRow.appendChild(th);
    });
    tableHead.replaceChildren(headRow);

    const rows = table.states.map((state) => {
      const tr = document.createElement('tr');
      if (simState.currentDfaState === state.id) {
        tr.classList.add('is-active-row');
      }

      const idCell = document.createElement('td');
      idCell.className = 'mono-cell';
      idCell.textContent = state.id;
      tr.appendChild(idCell);

      const typeCell = document.createElement('td');
      const badges = [];
      if (state.isStart) badges.push('START');
      if (state.isAccept) badges.push('ACCEPT');
      typeCell.textContent = badges.length > 0 ? badges.join(' · ') : 'INTERMEDIATE';
      tr.appendChild(typeCell);

      const subsetCell = document.createElement('td');
      subsetCell.className = 'mono-cell';
      subsetCell.textContent = `{${state.nfaStates.map((n) => `q${n}`).join(', ')}}`;
      tr.appendChild(subsetCell);

      table.alphabet.forEach((sym) => {
        const td = document.createElement('td');
        td.className = 'mono-cell';
        const target = state.transitions[sym];
        td.textContent = target === null ? '∅' : target;
        if (target === null) td.classList.add('is-null-cell');
        if (
          simState.lastTransition &&
          simState.lastTransition.fromDfaState === state.id &&
          simState.lastTransition.symbol === sym
        ) {
          td.classList.add('is-last-cell');
        }
        tr.appendChild(td);
      });

      return tr;
    });

    tableBody.replaceChildren(...rows);
  }

  function renderTraceLog() {
    if (engine.history.length === 0) {
      const emptyRow = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'trace-empty';
      td.textContent = 'No character steps executed yet. Click "Step Char" or "Simulate All".';
      emptyRow.appendChild(td);
      traceBody.replaceChildren(emptyRow);
      return;
    }

    const rows = [...engine.history].reverse().map((rec) => {
      const tr = document.createElement('tr');
      const cells = [
        `#${rec.step}`,
        rec.char === ' ' ? '␣' : rec.char,
        `${rec.fromState ?? '∅'} → ${rec.toState ?? '∅ (Dead)'}`,
        rec.toNfaStates.length > 0 ? `{${rec.toNfaStates.map((n) => `q${n}`).join(', ')}}` : '∅',
        rec.status.toUpperCase()
      ];
      cells.forEach((txt, idx) => {
        const td = document.createElement('td');
        if (idx === 1 || idx === 2 || idx === 3) td.className = 'mono-cell';
        if (idx === 4) {
          const pill = document.createElement('span');
          pill.className = `trace-pill trace-${rec.status}`;
          pill.textContent = txt;
          td.appendChild(pill);
        } else {
          td.textContent = txt;
        }
        tr.appendChild(td);
      });
      return tr;
    });

    traceBody.replaceChildren(...rows);
  }

  function renderStats(summary) {
    if (!summaryStatsEl) return;
    summaryStatsEl.textContent =
      `NFA: ${summary.nfa.stateCount} states (${summary.nfa.epsilonTransitionCount} ε-edges) · ` +
      `DFA: ${summary.dfa.stateCount} states · Σ = {${summary.alphabet.join(', ') || '∅'}}`;
  }

  function renderAll(summary = null) {
    const table = engine.getTransitionTable();
    const simState = engine.getSimulationState();
    if (summary) renderStats(summary);
    renderBanner(simState);
    renderTape();
    renderSvgGraph(table, simState);
    renderTransitionTable(table, simState);
    renderTraceLog();

    const chars = [...candidateString];
    if (stepBtn) {
      stepBtn.disabled = cursorIndex >= chars.length;
    }
  }

  function compileCurrentPattern() {
    stopAutoPlay();
    try {
      const summary = engine.compileRegex(regexInput.value);
      cursorIndex = 0;
      showError('');
      renderAll(summary);
    } catch (err) {
      showError(err.message);
    }
  }

  function stepNextChar() {
    const chars = [...candidateString];
    if (cursorIndex >= chars.length) {
      stopAutoPlay();
      return false;
    }
    engine.stepChar(chars[cursorIndex]);
    cursorIndex += 1;
    renderAll();
    if (cursorIndex >= chars.length) {
      stopAutoPlay();

        const nx = -uy;
        const ny = ux;

        const hasReverse = edgePairCounts.has(`${group.to}->${group.from}`);
        const curveOffset = hasReverse ? 24 : group.isEpsilon ? 14 : 0;

        const sx = p1.x + ux * radius;
        const sy = p1.y + uy * radius;
        const ex = p2.x - ux * (radius + 3);
        const ey = p2.y - uy * (radius + 3);

        const cx = (sx + ex) / 2 + nx * curveOffset;
        const cy = (sy + ey) / 2 + ny * curveOffset;

        d = `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`;
        labelX = (sx + 2 * cx + ex) / 4 + nx * (curveOffset >= 0 ? 11 : -11);
        labelY = (sy + 2 * cy + ey) / 4 + ny * (curveOffset >= 0 ? 11 : -11);
      }

      edgesLayer.appendChild(
        createSvgElement('path', {
          d,
          class: pathClasses.join(' '),
          'marker-end': markerUrl
        })
      );

      const labelEl = createSvgElement('text', {
        x: labelX,
        y: labelY,
        class: `edge-label${group.isEpsilon ? ' edge-label--epsilon' : ''}${isActiveEdge ? ' edge-label--active' : ''}`,
        'text-anchor': 'middle',
        'dominant-baseline': 'central'
      });
      labelEl.textContent = labelText;
      edgesLayer.appendChild(labelEl);
    }

    for (const id of nodeIds) {
      const pos = positions.get(id);
      if (!pos) continue;

      const isStart = id === startId;
      const isAccept = acceptSet.has(id);
      const isActive = activeSet.has(id);

      const nodeClasses = ['state-node'];
      if (isStart) nodeClasses.push('state-node--start');
      if (isAccept) nodeClasses.push('state-node--accept');
      if (isActive) nodeClasses.push('state-node--active');

      const g = createSvgElement('g', {
        class: nodeClasses.join(' '),
        transform: `translate(${pos.x}, ${pos.y})`
      });

      if (isActive) {
        g.appendChild(
          createSvgElement('circle', {
            r: radius + 7,
            class: 'state-pulse-ring'
          })
        );
      }

      g.appendChild(
        createSvgElement('circle', {
          r: radius,
          class: 'state-circle'
        })
      );

      if (isAccept) {
        g.appendChild(
          createSvgElement('circle', {
            r: radius - 5,
            class: 'state-accept-ring'
          })
        );
      }

      const text = createSvgElement('text', {
        class: 'state-label',
        'text-anchor': 'middle',
        'dominant-baseline': 'central'
      });
      text.textContent = id;
      g.appendChild(text);

      nodesLayer.appendChild(g);
    }

    svgEl.appendChild(edgesLayer);
    svgEl.appendChild(nodesLayer);
  }

  function renderTransitionTable() {
    tableHead.replaceChildren();
    tableBody.replaceChildren();

    if (compileError) {
      return;
    }

    const table = engine.getTransitionTable();
    const snap = engine.getSnapshot();

    if (viewMode === 'dfa') {
      const headRow = document.createElement('tr');
      const headers = ['State', 'NFA Subset', ...table.alphabet.map(formatSymbolLabel)];
      if (table.hasWildcard) headers.push('.');

      for (const title of headers) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = title;
        headRow.appendChild(th);
      }
      tableHead.appendChild(headRow);

      for (const row of table.rows) {
        const tr = document.createElement('tr');
        if (row.id === snap.currentDfaState) {
          tr.classList.add('row-active');
        }

        const stateCell = document.createElement('td');
        stateCell.className = 'cell-state';
        const prefix = row.isStart ? '→ ' : '';
        const suffix = row.isAccept ? ' ◎' : '';
        stateCell.textContent = `${prefix}${row.id}${suffix}`;
        tr.appendChild(stateCell);

        const subsetCell = document.createElement('td');
        subsetCell.className = 'cell-subset';
        subsetCell.textContent = row.nfaLabel;
        tr.appendChild(subsetCell);

        for (const sym of table.alphabet) {
          const td = document.createElement('td');
          const target = row.transitions[sym];
          td.textContent = target ?? '∅';
          if (target === null) td.classList.add('cell-trap');
          if (
            lastStep &&
            lastStep.fromState === row.id &&
            lastStep.dfaEdgeSymbol === sym
          ) {
            td.classList.add('cell-fired');
          }
          tr.appendChild(td);
        }

        if (table.hasWildcard) {
          const td = document.createElement('td');
          td.textContent = row.wildcardTarget ?? '∅';
          if (row.wildcardTarget === null) td.classList.add('cell-trap');
          if (
            lastStep &&
            lastStep.fromState === row.id &&
            lastStep.dfaEdgeSymbol === WILDCARD
          ) {
            td.classList.add('cell-fired');
          }
          tr.appendChild(td);
        }

        tableBody.appendChild(tr);
      }
    } else {
      const headRow = document.createElement('tr');
      const headers = ['NFA State', EPSILON, ...table.nfa.alphabet.map(formatSymbolLabel)];
      if (table.nfa.hasWildcard) headers.push('.');

      for (const title of headers) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = title;
        headRow.appendChild(th);
      }
      tableHead.appendChild(headRow);

      const activeNfaSet = new Set(snap.currentNfaStates);
      for (const row of table.nfa.states) {
        const tr = document.createElement('tr');
        if (activeNfaSet.has(row.id)) {
          tr.classList.add('row-active');
        }

        const stateCell = document.createElement('td');
        stateCell.className = 'cell-state';
        const prefix = row.isStart ? '→ ' : '';
        const suffix = row.isAccept ? ' ◎' : '';
        stateCell.textContent = `${prefix}${row.label}${suffix}`;
        tr.appendChild(stateCell);

        const epsCell = document.createElement('td');
        epsCell.textContent =
          row.epsilonTargets.length > 0
            ? `{${row.epsilonTargets.map((id) => `q${id}`).join(',')}}`
            : '∅';
        if (row.epsilonTargets.length === 0) epsCell.classList.add('cell-trap');
        tr.appendChild(epsCell);

        for (const sym of table.nfa.alphabet) {
          const td = document.createElement('td');
          const targets = row.transitions[sym] || [];
          td.textContent =
            targets.length > 0 ? `{${targets.map((id) => `q${id}`).join(',')}}` : '∅';
          if (targets.length === 0) td.classList.add('cell-trap');
          tr.appendChild(td);
        }

        if (table.nfa.hasWildcard) {
          const td = document.createElement('td');
          td.textContent =
            row.wildcardTargets.length > 0
              ? `{${row.wildcardTargets.map((id) => `q${id}`).join(',')}}`
              : '∅';
          if (row.wildcardTargets.length === 0) td.classList.add('cell-trap');
          tr.appendChild(td);
        }

        tableBody.appendChild(tr);
      }
    }
  }

  function renderTraceLog() {
    traceLog.replaceChildren();
    if (compileError) return;

    const snap = engine.getSnapshot();
    if (snap.steps.length === 0) {
      const li = document.createElement('li');
      li.className = 'trace-item trace-item--init';
      li.textContent =
        `[init] Start ${snap.currentDfaState} | NFA ε-closure {${snap.currentNfaStates.map((id) => `q${id}`).join(', ')}}`;
      traceLog.appendChild(li);
      return;
    }

    for (const s of snap.steps) {
      const li = document.createElement('li');
      li.className = `trace-item ${s.alive ? (s.isAccepting ? 'trace-item--accept' : 'trace-item--ok') : 'trace-item--dead'}`;
      const fromLabel = s.fromState ?? '∅';
      const toLabel = s.toState ?? '∅ (DEAD)';
      const nfaLabel =
        s.toNfaStates.length > 0
          ? `{${s.toNfaStates.map((id) => `q${id}`).join(',')}}`
          : '∅';
      li.textContent = `#${s.step} '${s.char}': ${fromLabel} → ${toLabel} | NFA ${nfaLabel}`;
      traceLog.appendChild(li);
    }
  }

  function renderAll() {
    renderTelemetry();
    renderTape();
    renderBanner();
    renderSvgGraph();
    renderTransitionTable();
    renderTraceLog();
  }

  function compileFromInput() {
    stopAutoStep();
    lastStep = null;
    try {
      engine.compileRegex(regexInput.value);
      compileError = null;
    } catch (err) {
      compileError = err.message;
    }
    renderAll();
  }

  function performStep() {
    if (compileError) return false;
    const candidate = getCandidateString();
    const snap = engine.getSnapshot();
    if (snap.stepIndex >= candidate.length) {
      stopAutoStep();
      renderAll();
      return false;
    }
    const nextChar = candidate[snap.stepIndex];
    lastStep = engine.stepChar(nextChar);
    renderAll();
    if (snap.stepIndex + 1 >= candidate.length) {
      stopAutoStep();

    }
    return true;
  }


  compileBtn.addEventListener('click', compileCurrentPattern);
  regexInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') compileCurrentPattern();
  });

  testInput.addEventListener('input', () => {
    stopAutoPlay();
    candidateString = testInput.value;
    cursorIndex = 0;
    if (engine.dfa) {
      engine.resetSimulation();
      renderAll();
    }
  });

  stepBtn.addEventListener('click', () => {
    stopAutoPlay();
    stepNextChar();
  });

  simulateBtn.addEventListener('click', () => {
    stopAutoPlay();
    if (!engine.dfa) return;
    engine.simulate(candidateString);
    cursorIndex = [...candidateString].length;
    renderAll();
  });

  resetBtn.addEventListener('click', () => {
    stopAutoPlay();
    if (!engine.dfa) return;
    engine.resetSimulation();
    cursorIndex = 0;
    renderAll();
  });

  autoplayBtn.addEventListener('click', () => {
    if (autoPlayTimer !== null) {
      stopAutoPlay();
      return;
    }
    const chars = [...candidateString];
    if (cursorIndex >= chars.length) {
      engine.resetSimulation();
      cursorIndex = 0;
      renderAll();
    }
    autoplayBtn.textContent = 'Pause';
    autoplayBtn.setAttribute('aria-pressed', 'true');
    autoPlayTimer = setInterval(() => {
      if (!stepNextChar()) stopAutoPlay();
    }, 550);
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      viewMode = btn.dataset.viewMode === 'nfa' ? 'nfa' : 'dfa';
      modeButtons.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-selected', active);
        b.setAttribute('aria-pressed', String(active));
      });
      if (engine.dfa) renderAll();
    });
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      regexInput.value = btn.dataset.presetPattern || '';
      if (btn.dataset.presetSample !== undefined) {
        testInput.value = btn.dataset.presetSample;
        candidateString = testInput.value;
      }
      compileCurrentPattern();
    });
  });

  compileCurrentPattern();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountVisualizer);
  } else {
    mountVisualizer();

  btnCompile.addEventListener('click', compileFromInput);
  regexInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') compileFromInput();
  });

  testInput.addEventListener('input', () => {
    stopAutoStep();
    lastStep = null;
    if (!compileError) {
      engine.resetSimulation();
    }
    renderAll();
  });

  btnStep.addEventListener('click', () => {
    stopAutoStep();
    performStep();
  });

  btnAutoStep.addEventListener('click', () => {
    if (autoTimer !== null) {
      stopAutoStep();
      return;
    }
    if (compileError) return;
    const candidate = getCandidateString();
    if (engine.getSnapshot().stepIndex >= candidate.length) {
      lastStep = null;
      engine.resetSimulation();
      renderAll();
    }
    btnAutoStep.textContent = 'Pause';
    btnAutoStep.classList.add('active');
    autoTimer = setInterval(() => {
      const moved = performStep();
      if (!moved) stopAutoStep();
    }, 550);
  });

  btnSimulate.addEventListener('click', () => {
    stopAutoStep();
    if (compileError) return;
    const res = engine.simulate(getCandidateString());
    lastStep = res.steps.length > 0 ? res.steps[res.steps.length - 1] : null;
    renderAll();
  });

  btnReset.addEventListener('click', () => {
    stopAutoStep();
    lastStep = null;
    if (!compileError) {
      engine.resetSimulation();
    }
    renderAll();
  });

  btnViewDfa.addEventListener('click', () => {
    viewMode = 'dfa';
    btnViewDfa.classList.add('active');
    btnViewNfa.classList.remove('active');
    renderAll();
  });

  btnViewNfa.addEventListener('click', () => {
    viewMode = 'nfa';
    btnViewNfa.classList.add('active');
    btnViewDfa.classList.remove('active');
    renderAll();
  });

  presetSelect.addEventListener('change', () => {
    const chosen = PRESET_EXAMPLES.find((p) => p.id === presetSelect.value);
    if (!chosen) return;
    regexInput.value = chosen.pattern;
    testInput.value = chosen.sample;
    compileFromInput();
  });

  // Initialize with first Charity Microloans preset
  const initialPreset = PRESET_EXAMPLES[0];
  presetSelect.value = initialPreset.id;
  regexInput.value = initialPreset.pattern;
  testInput.value = initialPreset.sample;
  compileFromInput();
}

if (typeof document !== 'undefined') {
  const mountNode = document.querySelector('[data-charity-microloans-automaton]');
  if (mountNode) {
    initAutomatonVisualizer(mountNode);

  }
}

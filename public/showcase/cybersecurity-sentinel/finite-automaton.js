/**
 * Cybersecurity Sentinel — Regex-to-NFA/DFA State Machine Compiler & Visualizer
 *
 * Implements:
 * 1. Recursive-descent Regular Expression Parser (concatenation, alternation |,
 *    Kleene star *, plus +, optional ?, grouping (...), character classes [...], escapes \).
 * 2. Thompson's Construction (AST -> NFA with explicit epsilon transitions).
 * 3. Powerset Subset Construction (NFA -> Deterministic Finite Automaton via epsilon-closure & move).
 * 4. Character-by-character stepper, full-string exact simulator, transition table exporter,
 *    and interactive SVG state-transition visualizer for Sentinel signature matching.
 */

export const EPSILON = 'ε';
export const AUTOMATON_MODES = Object.freeze({
  DFA: 'dfa',
  NFA: 'nfa'
});

const QUANTIFIERS = new Set(['*', '+', '?']);
const MAX_DFA_STATES = 512;

/**
 * Tokenizes a raw regular expression string into typed tokens.
 * Supports escaping (\*, \+, \?, \|, \(, \), \[, \], \\, \e), character classes [a-z],
 * grouping (), alternation |, quantifiers (*, +, ?), and explicit epsilon symbol ε.
 * @param {string} pattern
 * @returns {Array<{type: string, value?: string, pos: number}>}
 */
function tokenizeRegex(pattern) {
  if (typeof pattern !== 'string') {
    throw new TypeError('Regex pattern must be a string.');
  }

  const tokens = [];
  let i = 0;

  while (i < pattern.length) {
    const ch = pattern[i];

    if (ch === '\\') {
      if (i + 1 >= pattern.length) {
        throw new SyntaxError(`Trailing escape '\\' at position ${i}.`);
      }
      const next = pattern[i + 1];
      if (next === 'e') {
        tokens.push({ type: 'EPSILON', pos: i });
      } else {
        tokens.push({ type: 'CHAR', value: next, pos: i });
      }
      i += 2;
      continue;
    }

    if (ch === '[') {
      const classTokens = parseCharClass(pattern, i);
      tokens.push(...classTokens.tokens);
      i = classTokens.nextIndex;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', pos: i });
      i += 1;
    } else if (ch === ')') {
      tokens.push({ type: 'RPAREN', pos: i });
      i += 1;
    } else if (ch === '|') {
      tokens.push({ type: 'ALT', pos: i });
      i += 1;
    } else if (QUANTIFIERS.has(ch)) {
      tokens.push({ type: 'QUANT', value: ch, pos: i });
      i += 1;
    } else if (ch === EPSILON) {
      tokens.push({ type: 'EPSILON', pos: i });
      i += 1;
    } else {
      tokens.push({ type: 'CHAR', value: ch, pos: i });
      i += 1;
    }
  }

  return tokens;
}

/**
 * Expands a bracket character class like [a-c01] into parenthesized alternation tokens.
 * @param {string} pattern
 * @param {number} startIndex
 * @returns {{ tokens: Array<{type: string, value?: string, pos: number}>, nextIndex: number }}
 */
function parseCharClass(pattern, startIndex) {
  let i = startIndex + 1;
  if (i >= pattern.length) {
    throw new SyntaxError(`Unclosed character class '[' at position ${startIndex}.`);
  }
  if (pattern[i] === '^') {
    throw new SyntaxError(`Negated character classes '[^...]' are not supported (pos ${startIndex}).`);
  }

  const chars = [];
  let closed = false;

  while (i < pattern.length) {
    if (pattern[i] === ']') {
      closed = true;
      i += 1;
      break;
    }

    let currentChar = pattern[i];
    if (currentChar === '\\') {
      if (i + 1 >= pattern.length) {
        throw new SyntaxError(`Trailing escape inside character class at position ${i}.`);
      }
      currentChar = pattern[i + 1];
      i += 2;
    } else {
      i += 1;
    }

    if (i + 1 < pattern.length && pattern[i] === '-' && pattern[i + 1] !== ']') {
      i += 1; // consume '-'
      let endChar = pattern[i];
      if (endChar === '\\') {
        if (i + 1 >= pattern.length) {
          throw new SyntaxError(`Trailing escape in character range at position ${i}.`);
        }
        endChar = pattern[i + 1];
        i += 2;
      } else {
        i += 1;
      }

      const startCode = currentChar.charCodeAt(0);
      const endCode = endChar.charCodeAt(0);
      if (endCode < startCode) {
        throw new SyntaxError(`Invalid character range '${currentChar}-${endChar}' at position ${startIndex}.`);
      }
      if (endCode - startCode > 128) {
        throw new SyntaxError(`Character range '${currentChar}-${endChar}' exceeds maximum span of 128.`);
      }
      for (let code = startCode; code <= endCode; code += 1) {
        chars.push(String.fromCharCode(code));
      }
    } else {
      chars.push(currentChar);
    }
  }

  if (!closed) {
    throw new SyntaxError(`Unclosed character class '[' at position ${startIndex}.`);
  }
  if (chars.length === 0) {
    throw new SyntaxError(`Empty character class '[]' at position ${startIndex}.`);
  }

  const uniqueChars = [...new Set(chars)];
  const tokens = [{ type: 'LPAREN', pos: startIndex }];
  uniqueChars.forEach((c, idx) => {
    if (idx > 0) {
      tokens.push({ type: 'ALT', pos: startIndex });
    }
    tokens.push({ type: 'CHAR', value: c, pos: startIndex });
  });
  tokens.push({ type: 'RPAREN', pos: i - 1 });

  return { tokens, nextIndex: i };
}

/**
 * Recursive-descent parser building an AST from regex tokens.
 * Grammar:
 *   expr   := term ('|' term)*
 *   term   := factor*
 *   factor := atom ('*' | '+' | '?')*
 *   atom   := '(' expr ')' | CHAR | EPSILON
 * @param {Array<{type: string, value?: string, pos: number}>} tokens
 * @returns {object} AST root
 */
function parseTokensToAst(tokens) {
  let cursor = 0;

  function peek() {
    return tokens[cursor] || null;
  }

  function consume() {
    const tok = tokens[cursor];
    cursor += 1;
    return tok;
  }

  function parseExpr() {
    let left = parseTerm();
    while (peek()?.type === 'ALT') {
      consume();
      const right = parseTerm();
      left = { type: 'ALT', left, right };
    }
    return left;
  }

  function parseTerm() {
    const factors = [];
    while (true) {
      const tok = peek();
      if (!tok || tok.type === 'ALT' || tok.type === 'RPAREN') {
        break;
      }
      if (tok.type === 'QUANT') {
        throw new SyntaxError(`Unexpected quantifier '${tok.value}' at position ${tok.pos}.`);
      }
      factors.push(parseFactor());
    }

    if (factors.length === 0) {
      return { type: 'EPSILON' };
    }
    return factors.reduce((acc, node) => ({ type: 'CONCAT', left: acc, right: node }));
  }

  function parseFactor() {
    let node = parseAtom();
    while (peek()?.type === 'QUANT') {
      const quant = consume();
      if (quant.value === '*') {
        node = { type: 'STAR', child: node };
      } else if (quant.value === '+') {
        node = { type: 'PLUS', child: node };
      } else if (quant.value === '?') {
        node = { type: 'OPT', child: node };
      }
    }
    return node;
  }

  function parseAtom() {
    const tok = peek();
    if (!tok) {
      throw new SyntaxError('Unexpected end of regular expression.');
    }

    if (tok.type === 'LPAREN') {
      consume();
      const inner = parseExpr();
      const closing = peek();
      if (!closing || closing.type !== 'RPAREN') {
        throw new SyntaxError(`Unclosed '(' at position ${tok.pos}.`);
      }
      consume();
      return inner;
    }

    if (tok.type === 'CHAR') {
      consume();
      return { type: 'CHAR', value: tok.value };
    }

    if (tok.type === 'EPSILON') {
      consume();
      return { type: 'EPSILON' };
    }

    throw new SyntaxError(`Unexpected token '${tok.value || tok.type}' at position ${tok.pos}.`);
  }

  const ast = parseExpr();
  if (cursor < tokens.length) {
    const leftover = tokens[cursor];
    const label = leftover.value || (leftover.type === 'RPAREN' ? ')' : leftover.type);
    throw new SyntaxError(`Unexpected '${label}' at position ${leftover.pos}.`);
  }
  return ast;
}

/**
 * Builds an NFA using Thompson's Construction from a parsed regex AST.
 * @param {object} ast
 */
function buildThompsonNfa(ast) {
  let rawCounter = 0;
  const rawTransitions = new Map();
  const alphabetSet = new Set();

  function createRawState() {
    const id = rawCounter;
    rawCounter += 1;
    rawTransitions.set(id, new Map());
    return id;
  }

  function addEdge(from, symbol, to) {
    const edgeMap = rawTransitions.get(from);
    if (!edgeMap.has(symbol)) {
      edgeMap.set(symbol, new Set());
    }
    edgeMap.get(symbol).add(to);
  }

  function compileNode(node) {
    switch (node.type) {
      case 'EPSILON': {
        const start = createRawState();
        const accept = createRawState();
        addEdge(start, EPSILON, accept);
        return { start, accept };
      }

      case 'CHAR': {
        const start = createRawState();
        const accept = createRawState();
        alphabetSet.add(node.value);
        addEdge(start, node.value, accept);
        return { start, accept };
      }

      case 'CONCAT': {
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        addEdge(left.accept, EPSILON, right.start);
        return { start: left.start, accept: right.accept };
      }

      case 'ALT': {
        const start = createRawState();
        const accept = createRawState();
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        addEdge(start, EPSILON, left.start);
        addEdge(start, EPSILON, right.start);
        addEdge(left.accept, EPSILON, accept);
        addEdge(right.accept, EPSILON, accept);
        return { start, accept };
      }

      case 'STAR': {
        const start = createRawState();
        const accept = createRawState();
        const inner = compileNode(node.child);
        addEdge(start, EPSILON, inner.start);
        addEdge(start, EPSILON, accept);
        addEdge(inner.accept, EPSILON, inner.start);
        addEdge(inner.accept, EPSILON, accept);
        return { start, accept };
      }

      case 'PLUS': {
        const start = createRawState();
        const accept = createRawState();
        const inner = compileNode(node.child);
        addEdge(start, EPSILON, inner.start);
        addEdge(inner.accept, EPSILON, inner.start);
        addEdge(inner.accept, EPSILON, accept);
        return { start, accept };
      }

      case 'OPT': {
        const start = createRawState();
        const accept = createRawState();
        const inner = compileNode(node.child);
        addEdge(start, EPSILON, inner.start);
        addEdge(start, EPSILON, accept);
        addEdge(inner.accept, EPSILON, accept);
        return { start, accept };
      }

      default:
        throw new Error(`Unsupported AST node type: ${node.type}`);
    }
  }

  const root = compileNode(ast);
  const alphabet = [...alphabetSet].sort();

  const rawToName = new Map();
  const bfsOrder = [];
  const queue = [root.start];
  const visited = new Set([root.start]);

  while (queue.length > 0) {
    const curr = queue.shift();
    const stateName = `n${bfsOrder.length}`;
    rawToName.set(curr, stateName);
    bfsOrder.push(curr);

    const edgeMap = rawTransitions.get(curr);
    const symbols = [...edgeMap.keys()].sort((a, b) => {
      if (a === EPSILON) return -1;
      if (b === EPSILON) return 1;
      return a.localeCompare(b);
    });

    for (const sym of symbols) {
      const targets = [...edgeMap.get(sym)].sort((a, b) => a - b);
      for (const t of targets) {
        if (!visited.has(t)) {
          visited.add(t);
          queue.push(t);
        }
      }
    }
  }

  const startState = rawToName.get(root.start);
  const acceptState = rawToName.get(root.accept);
  const transitions = {};
  const edges = [];

  for (const rawId of bfsOrder) {
    const fromName = rawToName.get(rawId);
    transitions[fromName] = {};
    const edgeMap = rawTransitions.get(rawId);

    const symbols = [...edgeMap.keys()].sort((a, b) => {
      if (a === EPSILON) return -1;
      if (b === EPSILON) return 1;
      return a.localeCompare(b);
    });

    for (const sym of symbols) {
      const targetNames = [...edgeMap.get(sym)]
        .map((t) => rawToName.get(t))
        .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
      transitions[fromName][sym] = targetNames;
      for (const toName of targetNames) {
        edges.push({ from: fromName, symbol: sym, to: toName });
      }
    }
  }

  const states = bfsOrder.map((rawId) => {
    const id = rawToName.get(rawId);
    return {
      id,
      isStart: id === startState,
      isAccept: id === acceptState
    };
  });

  return {
    type: AUTOMATON_MODES.NFA,
    alphabet,
    startState,
    acceptStates: [acceptState],
    states,
    transitions,
    edges
  };
}

/**
 * Computes epsilon-closure for a collection of NFA state IDs.
 * @param {object} nfa
 * @param {Iterable<string>} stateIds
 * @returns {string[]} Sorted array of reachable NFA state IDs.
 */
export function computeEpsilonClosure(nfa, stateIds) {
  const closure = new Set(stateIds);
  const stack = [...closure];

  while (stack.length > 0) {
    const stateId = stack.pop();
    const epsTargets = nfa.transitions[stateId]?.[EPSILON] || [];
    for (const target of epsTargets) {
      if (!closure.has(target)) {
        closure.add(target);
        stack.push(target);
      }
    }
  }

  return [...closure].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

/**
 * Computes NFA move(stateIds, symbol) without epsilon-closure.
 * @param {object} nfa
 * @param {Iterable<string>} stateIds
 * @param {string} symbol
 * @returns {string[]} Sorted array of direct transition targets.
 */
export function computeNfaMove(nfa, stateIds, symbol) {
  const targets = new Set();
  for (const stateId of stateIds) {
    const nextList = nfa.transitions[stateId]?.[symbol] || [];
    for (const t of nextList) {
      targets.add(t);
    }
  }
  return [...targets].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

/**
 * Converts a Thompson NFA into an equivalent DFA via powerset subset construction.
 * @param {object} nfa
 */
function buildSubsetDfa(nfa) {
  const nfaAcceptSet = new Set(nfa.acceptStates);
  const startSubset = computeEpsilonClosure(nfa, [nfa.startState]);
  const subsetKey = (subset) => subset.join(',');

  const subsetToId = new Map();
  const dfaStates = [];
  const transitions = {};
  const edges = [];
  const queue = [];

  function registerSubset(subset) {
    const key = subsetKey(subset);
    if (subsetToId.has(key)) {
      return subsetToId.get(key);
    }
    if (dfaStates.length >= MAX_DFA_STATES) {
      throw new RangeError(`Subset construction exceeded ${MAX_DFA_STATES} DFA states.`);
    }
    const id = `D${dfaStates.length}`;
    subsetToId.set(key, id);
    const isAccept = subset.some((nfaId) => nfaAcceptSet.has(nfaId));
    const stateObj = {
      id,
      isStart: dfaStates.length === 0,
      isAccept,
      nfaStates: subset
    };
    dfaStates.push(stateObj);
    transitions[id] = {};
    queue.push(stateObj);
    return id;
  }

  const startState = registerSubset(startSubset);

  while (queue.length > 0) {
    const current = queue.shift();
    for (const symbol of nfa.alphabet) {
      const moved = computeNfaMove(nfa, current.nfaStates, symbol);
      if (moved.length === 0) {
        transitions[current.id][symbol] = null;
        continue;
      }
      const closure = computeEpsilonClosure(nfa, moved);
      const targetId = registerSubset(closure);
      transitions[current.id][symbol] = targetId;
      edges.push({ from: current.id, symbol, to: targetId });
    }
  }

  return {
    type: AUTOMATON_MODES.DFA,
    alphabet: [...nfa.alphabet],
    startState,
    acceptStates: dfaStates.filter((s) => s.isAccept).map((s) => s.id),
    states: dfaStates,
    transitions,
    edges
  };
}

/**
 * Core Cybersecurity Sentinel Finite Automaton Engine.
 */
export class CybersecuritySentinelAutomatonEngine {
  /**
   * @param {{ mode?: 'dfa' | 'nfa' }} [options]
   */
  constructor(options = {}) {
    this.mode = options.mode === AUTOMATON_MODES.NFA ? AUTOMATON_MODES.NFA : AUTOMATON_MODES.DFA;
    this.pattern = null;
    this.ast = null;
    this.nfa = null;
    this.dfa = null;
    this.alphabet = [];

    this.activeDfaState = null;
    this.activeNfaStates = [];
    this.dead = false;
    this.consumedInput = '';
    this.stepHistory = [];
  }

  /**
   * Sets active simulation mode ('dfa' or 'nfa') and resets stepper state if compiled.
   * @param {'dfa' | 'nfa'} mode
   */
  setMode(mode) {
    if (mode !== AUTOMATON_MODES.DFA && mode !== AUTOMATON_MODES.NFA) {
      throw new Error(`Invalid automaton mode '${mode}'. Expected 'dfa' or 'nfa'.`);
    }
    this.mode = mode;
    if (this.nfa) {
      this.reset();
    }
  }

  /**
   * Parses and compiles a regular expression into Thompson NFA and Subset DFA.
   * Initializes live stepper state to the start state(s).
   * @param {string} pattern
   */
  compileRegex(pattern) {
    const tokens = tokenizeRegex(pattern);
    const ast = parseTokensToAst(tokens);
    const nfa = buildThompsonNfa(ast);
    const dfa = buildSubsetDfa(nfa);

    this.pattern = pattern;
    this.ast = ast;
    this.nfa = nfa;
    this.dfa = dfa;
    this.alphabet = [...nfa.alphabet];

    this.reset();

    return {
      pattern: this.pattern,
      alphabet: [...this.alphabet],
      nfa,
      dfa,
      nfaStateCount: nfa.states.length,
      dfaStateCount: dfa.states.length
    };
  }

  /**
   * Ensures a regex has been compiled before simulation or inspection.
   */
  _ensureCompiled() {
    if (!this.nfa || !this.dfa) {
      throw new Error('No regular expression compiled. Call compileRegex(pattern) first.');
    }
  }

  /**
   * Resets live stepper back to the start state(s).
   */
  reset() {
    this._ensureCompiled();
    this.activeDfaState = this.dfa.startState;
    this.activeNfaStates = computeEpsilonClosure(this.nfa, [this.nfa.startState]);
    this.dead = false;
    this.consumedInput = '';
    this.stepHistory = [];
    return this.getExecutionState();
  }

  /**
   * Returns current snapshot of the live stepper.
   */
  getExecutionState() {
    this._ensureCompiled();
    const isAccepting = this.isCurrentStateAccepting();
    const activeStates = this.getActiveStates();
    return {
      mode: this.mode,
      pattern: this.pattern,
      consumedInput: this.consumedInput,
      stepCount: this.stepHistory.length,
      activeState: this.mode === AUTOMATON_MODES.DFA ? this.activeDfaState : activeStates[0] || null,
      activeStates,
      isAccepting,
      dead: this.dead
    };
  }

  /**
   * Returns active state IDs for the current mode.
   * @returns {string[]}
   */
  getActiveStates() {
    this._ensureCompiled();
    if (this.mode === AUTOMATON_MODES.DFA) {
      return this.activeDfaState ? [this.activeDfaState] : [];
    }
    return [...this.activeNfaStates];
  }

  /**
   * Checks whether current active state(s) include an accepting state.
   * @returns {boolean}
   */
  isCurrentStateAccepting() {
    this._ensureCompiled();
    if (this.dead) return false;
    if (this.mode === AUTOMATON_MODES.DFA) {
      return this.activeDfaState !== null && this.dfa.acceptStates.includes(this.activeDfaState);
    }
    const acceptSet = new Set(this.nfa.acceptStates);
    return this.activeNfaStates.some((id) => acceptSet.has(id));
  }

  /**
   * Advances the compiled automaton by a single input character.
   * Updates both DFA and NFA active state tracking simultaneously so mode switches stay consistent.
   * @param {string} char
   */
  stepChar(char) {
    this._ensureCompiled();
    if (typeof char !== 'string' || char.length !== 1) {
      throw new Error(`stepChar requires a single character string; received ${JSON.stringify(char)}.`);
    }

    const prevDfa = this.activeDfaState;
    const prevNfa = [...this.activeNfaStates];
    const previousStates = this.mode === AUTOMATON_MODES.DFA ? (prevDfa ? [prevDfa] : []) : prevNfa;

    let nextDfa = null;
    let nextNfa = [];
    const transitionsTaken = [];

    if (!this.dead) {
      if (prevDfa !== null && Object.prototype.hasOwnProperty.call(this.dfa.transitions[prevDfa], char)) {
        nextDfa = this.dfa.transitions[prevDfa][char];
      }

      const moved = computeNfaMove(this.nfa, prevNfa, char);
      nextNfa = moved.length > 0 ? computeEpsilonClosure(this.nfa, moved) : [];

      if (this.mode === AUTOMATON_MODES.DFA) {
        if (prevDfa && nextDfa) {
          transitionsTaken.push({ from: prevDfa, symbol: char, to: nextDfa });
        }
      } else {
        for (const fromId of prevNfa) {
          const directTargets = this.nfa.transitions[fromId]?.[char] || [];
          for (const toId of directTargets) {
            transitionsTaken.push({ from: fromId, symbol: char, to: toId });
            const closedTargets = computeEpsilonClosure(this.nfa, [toId]);
            for (const epsTarget of closedTargets) {
              if (epsTarget !== toId) {
                transitionsTaken.push({ from: toId, symbol: EPSILON, to: epsTarget });
              }
            }
          }
        }
      }
    }

    this.activeDfaState = nextDfa;
    this.activeNfaStates = nextNfa;
    this.dead = this.mode === AUTOMATON_MODES.DFA ? nextDfa === null : nextNfa.length === 0;
    this.consumedInput += char;

    const nextStates = this.getActiveStates();
    const isAccepting = this.isCurrentStateAccepting();

    const stepRecord = {
      stepIndex: this.stepHistory.length + 1,
      char,
      mode: this.mode,
      previousStates,
      nextStates,
      activeState: this.mode === AUTOMATON_MODES.DFA ? this.activeDfaState : nextStates[0] || null,
      isAccepting,
      dead: this.dead,
      matchedSoFar: this.consumedInput,
      transitionsTaken
    };

    this.stepHistory.push(stepRecord);
    return stepRecord;
  }

  /**
   * Simulates an entire candidate input string from start to finish for exact matching.
   * @param {string} inputString
   */
  simulate(inputString) {
    this._ensureCompiled();
    if (typeof inputString !== 'string') {
      throw new TypeError('Input string must be a string.');
    }

    this.reset();
    const initialState = this.getExecutionState();
    const steps = [];

    for (const ch of inputString) {
      steps.push(this.stepChar(ch));
    }

    const accepted = this.isCurrentStateAccepting();
    return {
      accepted,
      input: inputString,
      pattern: this.pattern,
      mode: this.mode,
      startStates: initialState.activeStates,
      finalState: this.mode === AUTOMATON_MODES.DFA ? this.activeDfaState : this.getActiveStates()[0] || null,
      activeStates: this.getActiveStates(),
      dead: this.dead,
      steps
    };
  }

  /**
   * Returns structured transition table data for the requested (or active) automaton mode.
   * @param {'dfa' | 'nfa'} [mode]
   */
  getTransitionTable(mode = this.mode) {
    this._ensureCompiled();
    const targetMode = mode === AUTOMATON_MODES.NFA ? AUTOMATON_MODES.NFA : AUTOMATON_MODES.DFA;
    const automaton = targetMode === AUTOMATON_MODES.NFA ? this.nfa : this.dfa;
    const columns =
      targetMode === AUTOMATON_MODES.NFA ? [EPSILON, ...automaton.alphabet] : [...automaton.alphabet];

    const rows = automaton.states.map((state) => {
      const rowTransitions = {};
      for (const col of columns) {
        if (targetMode === AUTOMATON_MODES.NFA) {
          rowTransitions[col] = [...(automaton.transitions[state.id]?.[col] || [])];
        } else {
          rowTransitions[col] = automaton.transitions[state.id]?.[col] ?? null;
        }
      }

      return {
        state: state.id,
        isStart: state.isStart,
        isAccept: state.isAccept,
        nfaSubset: state.nfaStates ? [...state.nfaStates] : [state.id],
        transitions: rowTransitions
      };
    });

    return {
      mode: targetMode,
      pattern: this.pattern,
      alphabet: [...automaton.alphabet],
      columns,
      startState: automaton.startState,
      acceptStates: [...automaton.acceptStates],
      states: automaton.states.map((s) => ({ ...s })),
      edges: automaton.edges.map((e) => ({ ...e })),
      rows
    };
  }
}

// ============================================================================
// Interactive Browser UI Controller & SVG State Diagram Renderer
// ============================================================================

const PRESET_PATTERNS = [
  { label: '(a|b)*abb', pattern: '(a|b)*abb', test: 'ababb', desc: 'Classic Threat Suffix' },
  { label: '(cmd|sh)+', pattern: '(cmd|sh)+', test: 'cmdsh', desc: 'Shell Execution Chain' },
  { label: '0(0|1)*1', pattern: '0(0|1)*1', test: '0101', desc: 'Framed Packet Bitstream' },
  { label: 'a+b*c?', pattern: 'a+b*c?', test: 'aabbc', desc: 'Quantifier Sequence' },
  { label: '[a-c0-1]+', pattern: '[a-c0-1]+', test: 'a0b1c', desc: 'Hex/Token Class' },
  { label: 'ε (Empty)', pattern: '', test: '', desc: 'Epsilon Identity' }
];

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Computes layered graph node positions from BFS depth starting at startState.
 */
function layoutAutomatonNodes(automaton) {
  const depthMap = new Map();
  const adj = new Map();
  for (const s of automaton.states) {
    adj.set(s.id, new Set());
  }
  for (const e of automaton.edges) {
    adj.get(e.from)?.add(e.to);
  }

  const queue = [automaton.startState];
  depthMap.set(automaton.startState, 0);

  while (queue.length > 0) {
    const curr = queue.shift();
    const d = depthMap.get(curr);
    for (const next of adj.get(curr) || []) {
      if (!depthMap.has(next)) {
        depthMap.set(next, d + 1);
        queue.push(next);
      }
    }
  }

  for (const s of automaton.states) {
    if (!depthMap.has(s.id)) {
      depthMap.set(s.id, 0);
    }
  }

  const layers = new Map();
  for (const s of automaton.states) {
    const d = depthMap.get(s.id);
    if (!layers.has(d)) layers.set(d, []);
    layers.get(d).push(s);
  }

  const maxDepth = Math.max(0, ...layers.keys());
  const maxLayerSize = Math.max(1, ...[...layers.values()].map((arr) => arr.length));

  const xGap = 158;
  const yGap = 114;
  const marginX = 96;
  const marginY = 88;
  const totalHeight = Math.max(270, (maxLayerSize - 1) * yGap + marginY * 2);
  const totalWidth = Math.max(560, maxDepth * xGap + marginX * 2);

  const positions = new Map();
  for (const [depth, nodes] of layers.entries()) {
    const layerHeight = (nodes.length - 1) * yGap;
    const startY = (totalHeight - layerHeight) / 2;
    nodes.forEach((node, idx) => {
      positions.set(node.id, {
        x: marginX + depth * xGap,
        y: startY + idx * yGap
      });
    });
  }

  return { positions, width: totalWidth, height: totalHeight };
}

function initSentinelAutomatonUI() {
  if (typeof document === 'undefined') return;

  const regexInput = document.getElementById('regex-input');
  const testStringInput = document.getElementById('test-string-input');
  const compileBtn = document.getElementById('compile-btn');
  const stepBtn = document.getElementById('step-btn');
  const stepBackBtn = document.getElementById('step-back-btn');
  const simulateBtn = document.getElementById('simulate-btn');
  const autoRunBtn = document.getElementById('auto-run-btn');
  const resetBtn = document.getElementById('reset-btn');
  const modeButtons = document.querySelectorAll('[data-mode]');
  const presetStrip = document.getElementById('preset-strip');
  const errorBanner = document.getElementById('regex-error-banner');
  const outcomeBanner = document.getElementById('outcome-banner');
  const tapeEl = document.getElementById('input-tape');
  const diagramSvg = document.getElementById('automaton-svg');
  const diagramMetaEl = document.getElementById('diagram-meta');
  const inspectorEl = document.getElementById('state-inspector');
  const tableEl = document.getElementById('transition-table');
  const traceEl = document.getElementById('step-trace-list');
  const metricNfaStates = document.getElementById('metric-nfa-states');
  const metricDfaStates = document.getElementById('metric-dfa-states');
  const metricAlphabet = document.getElementById('metric-alphabet');
  const metricActiveState = document.getElementById('metric-active-state');

  if (!regexInput || !diagramSvg) return;

  const engine = new CybersecuritySentinelAutomatonEngine({ mode: AUTOMATON_MODES.DFA });
  let candidateString = testStringInput ? testStringInput.value : 'ababb';
  let cursorIndex = 0;
  let autoTimer = null;
  let lastTransitions = [];
  let compileError = null;
  let selectedStateId = null;

  function stopAutoPlay() {
    if (autoTimer !== null) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
    if (autoRunBtn) {
      autoRunBtn.textContent = 'Auto Play';
      autoRunBtn.classList.remove('is-playing');
    }
  }

  function syncDebuggerToCursor(newCursor) {
    if (compileError) return;
    stopAutoPlay();
    cursorIndex = Math.max(0, Math.min(newCursor, candidateString.length));
    engine.reset();
    lastTransitions = [];
    for (let i = 0; i < cursorIndex; i += 1) {
      const stepRes = engine.stepChar(candidateString[i]);
      if (i === cursorIndex - 1) {
        lastTransitions = stepRes.transitionsTaken;
      }
    }
    renderAll();
  }

  function handleCompile() {
    stopAutoPlay();
    compileError = null;
    cursorIndex = 0;
    lastTransitions = [];
    selectedStateId = null;
    candidateString = testStringInput ? testStringInput.value : '';

    try {
      engine.compileRegex(regexInput.value);
      if (errorBanner) {
        errorBanner.hidden = true;
        errorBanner.textContent = '';
      }
    } catch (err) {
      compileError = err instanceof Error ? err.message : String(err);
      if (errorBanner) {
        errorBanner.hidden = false;
        errorBanner.textContent = `Syntax Error: ${compileError}`;
      }
    }

    renderAll();
  }

  function handleStepForward() {
    if (compileError) return;
    if (cursorIndex >= candidateString.length) {
      stopAutoPlay();
      renderAll();
      return;
    }
    const ch = candidateString[cursorIndex];
    const stepRes = engine.stepChar(ch);
    cursorIndex += 1;
    lastTransitions = stepRes.transitionsTaken;
    selectedStateId = stepRes.activeState || null;
    renderAll();
  }

  function handleStepBack() {
    if (compileError || cursorIndex === 0) return;
    syncDebuggerToCursor(cursorIndex - 1);
  }

  function handleSimulateAll() {
    if (compileError) return;
    stopAutoPlay();
    candidateString = testStringInput ? testStringInput.value : '';
    const sim = engine.simulate(candidateString);
    cursorIndex = candidateString.length;
    lastTransitions =
      sim.steps.length > 0 ? sim.steps[sim.steps.length - 1].transitionsTaken : [];
    selectedStateId = sim.finalState || null;
    renderAll();
  }

  function renderMetrics(table) {
    if (compileError || !table) {
      if (metricNfaStates) metricNfaStates.textContent = '—';
      if (metricDfaStates) metricDfaStates.textContent = '—';
      if (metricAlphabet) metricAlphabet.textContent = '—';
      if (metricActiveState) metricActiveState.textContent = 'Error';
      return;
    }
    const exec = engine.getExecutionState();
    if (metricNfaStates) metricNfaStates.textContent = String(engine.nfa.states.length);
    if (metricDfaStates) metricDfaStates.textContent = String(engine.dfa.states.length);
    if (metricAlphabet) {
      metricAlphabet.textContent =
        table.alphabet.length > 0 ? `{${table.alphabet.join(', ')}}` : '{ε}';
    }
    if (metricActiveState) {
      if (exec.dead) {
        metricActiveState.textContent = '∅ (Trap)';
      } else {
        metricActiveState.textContent = exec.activeStates.join(', ') || '—';
      }
    }
  }

  function renderOutcomeBanner() {
    if (!outcomeBanner) return;
    if (compileError) {
      outcomeBanner.className = 'outcome-banner status-rejected';
      outcomeBanner.textContent = 'Compilation failed — fix regex syntax to initialize automaton.';
      return;
    }

    const exec = engine.getExecutionState();
    const total = candidateString.length;

    if (cursorIndex < total) {
      if (exec.dead) {
        outcomeBanner.className = 'outcome-banner status-rejected';
        outcomeBanner.textContent = `TRAP STATE REACHED at step ${cursorIndex}/${total} on '${candidateString[cursorIndex - 1]}' — no valid transition exists (input will be rejected).`;
      } else {
        outcomeBanner.className = 'outcome-banner status-stepping';
        const stateText = exec.activeStates.join(', ');
        const acceptHint = exec.isAccepting ? ' (currently accepting)' : '';
        outcomeBanner.textContent = `STEPPING (${cursorIndex} / ${total} chars) · Active: ${stateText}${acceptHint} · Next char: '${candidateString[cursorIndex]}'`;
      }
      return;
    }

    if (exec.isAccepting) {
      outcomeBanner.className = 'outcome-banner status-accepted';
      outcomeBanner.textContent = `ACCEPTED — "${candidateString}" matches /${engine.pattern || 'ε'}/ (final state: ${exec.activeStates.join(', ')}).`;
    } else {
      outcomeBanner.className = 'outcome-banner status-rejected';
      const reason = exec.dead
        ? 'entered dead/trap state on missing transition'
        : `ended in non-accepting state (${exec.activeStates.join(', ')})`;
      outcomeBanner.textContent = `REJECTED — "${candidateString}" does not match /${engine.pattern || 'ε'}/ (${reason}).`;
    }
  }

  function renderInputTape() {
    if (!tapeEl) return;
    tapeEl.textContent = '';

    if (candidateString.length === 0) {
      const emptyCell = document.createElement('span');
      emptyCell.className = 'tape-cell empty-epsilon';
      emptyCell.textContent = 'ε (empty string)';
      tapeEl.appendChild(emptyCell);
      return;
    }

    for (let i = 0; i < candidateString.length; i += 1) {
      const cell = document.createElement('span');
      let cls = 'tape-cell';
      if (i < cursorIndex) {
        cls += ' consumed';
      } else if (i === cursorIndex) {
        cls += ' current';
      }
      cell.className = cls;
      cell.textContent = candidateString[i];
      cell.title = `Index ${i}: '${candidateString[i]}'`;
      tapeEl.appendChild(cell);
    }
  }

  function renderStateInspector(table) {
    if (!inspectorEl) return;
    if (compileError || !table) {
      inspectorEl.textContent = 'Compile a valid pattern to inspect state nodes and NFA subsets.';
      return;
    }
    const targetId = selectedStateId || engine.getActiveStates()[0] || table.startState;
    const row = table.rows.find((r) => r.state === targetId);
    if (!row) {
      inspectorEl.textContent = 'Trap state (∅): no valid transition for symbol; input rejected.';
      return;
    }
    const roles = [];
    if (row.isStart) roles.push('START');
    if (row.isAccept) roles.push('ACCEPT');
    if (roles.length === 0) roles.push('INTERMEDIATE');

    const transitionsSummary = table.columns
      .map((col) => {
        const val = row.transitions[col];
        if (Array.isArray(val)) {
          return val.length > 0 ? `${col} → {${val.join(',')}}` : null;
        }
        return val ? `${col} → ${val}` : null;
      })
      .filter(Boolean)
      .join('  |  ');

    const subsetPart =
      table.mode === AUTOMATON_MODES.DFA ? ` · NFA Subset: {${row.nfaSubset.join(', ')}}` : '';
    inspectorEl.textContent = `Inspecting ${row.state} [${roles.join(' / ')}]${subsetPart} · δ: ${transitionsSummary || 'no outgoing edges'}`;
  }

  function renderDiagram(table) {
    diagramSvg.textContent = '';
    if (compileError || !table) {
      diagramSvg.setAttribute('viewBox', '0 0 600 220');
      const text = createSvgElement('text', {
        x: 300,
        y: 110,
        'text-anchor': 'middle',
        fill: '#f87171',
        'font-size': 15
      });
      text.textContent = compileError || 'No automaton compiled.';
      diagramSvg.appendChild(text);
      return;
    }

    const automaton = engine.mode === AUTOMATON_MODES.NFA ? engine.nfa : engine.dfa;
    const { positions, width, height } = layoutAutomatonNodes(automaton);
    diagramSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    if (diagramMetaEl) {
      diagramMetaEl.textContent = `${engine.mode.toUpperCase()} · ${automaton.states.length} states · ${automaton.edges.length} transitions`;
    }

    const defs = createSvgElement('defs');
    const makeMarker = (id, color) => {
      const marker = createSvgElement('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: 8.5,
        refY: 5,
        markerWidth: 7,
        markerHeight: 7,
        orient: 'auto-start-reverse'
      });
      marker.appendChild(createSvgElement('path', { d: 'M 0 1.5 L 9 5 L 0 8.5 z', fill: color }));
      return marker;
    };
    defs.appendChild(makeMarker('arrow-default', '#64748b'));
    defs.appendChild(makeMarker('arrow-epsilon', '#22d3ee'));
    defs.appendChild(makeMarker('arrow-active', '#c084fc'));
    diagramSvg.appendChild(defs);

    const activeStateSet = new Set(engine.getActiveStates());
    const activeEdgeKeys = new Set(
      lastTransitions.map((t) => `${t.from}|${t.to}|${t.symbol}`)
    );

    const groupedEdges = new Map();
    for (const edge of automaton.edges) {
      const key = `${edge.from}->${edge.to}`;
      if (!groupedEdges.has(key)) {
        groupedEdges.set(key, {
          from: edge.from,
          to: edge.to,
          symbols: []
        });
      }
      groupedEdges.get(key).symbols.push(edge.symbol);
    }

    const nodeRadius = 25;
    const edgesLayer = createSvgElement('g', { class: 'edges-layer' });
    const nodesLayer = createSvgElement('g', { class: 'nodes-layer' });

    for (const group of groupedEdges.values()) {
      const p1 = positions.get(group.from);
      const p2 = positions.get(group.to);
      if (!p1 || !p2) continue;

      const hasReverse = groupedEdges.has(`${group.to}->${group.from}`);
      const isSelfLoop = group.from === group.to;
      const isEpsilonOnly = group.symbols.every((s) => s === EPSILON);
      const isActiveEdge = group.symbols.some((s) =>
        activeEdgeKeys.has(`${group.from}|${group.to}|${s}`)
      );

      let pathD = '';
      let labelX = 0;
      let labelY = 0;

      if (isSelfLoop) {
        const startX = p1.x - 10;
        const startY = p1.y - nodeRadius + 2;
        const endX = p1.x + 10;
        const endY = p1.y - nodeRadius + 2;
        pathD = `M ${startX} ${startY} C ${p1.x - 36} ${p1.y - 82}, ${p1.x + 36} ${p1.y - 82}, ${endX} ${endY}`;
        labelX = p1.x;
        labelY = p1.y - 70;
      } else {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;
        const nx = -uy;
        const ny = ux;
        const curveOffset = hasReverse ? 28 : dx < 0 ? 34 : 0;

        const mx = (p1.x + p2.x) / 2 + nx * curveOffset;
        const my = (p1.y + p2.y) / 2 + ny * curveOffset;

        const startX = p1.x + ux * nodeRadius;
        const startY = p1.y + uy * nodeRadius;

        const tdx = p2.x - mx;
        const tdy = p2.y - my;
        const tdist = Math.hypot(tdx, tdy) || 1;
        const endX = p2.x - (tdx / tdist) * (nodeRadius + 4);
        const endY = p2.y - (tdy / tdist) * (nodeRadius + 4);

        pathD =
          curveOffset === 0
            ? `M ${startX} ${startY} L ${endX} ${endY}`
            : `M ${startX} ${startY} Q ${mx} ${my} ${endX} ${endY}`;

        labelX = 0.25 * startX + 0.5 * mx + 0.25 * endX;
        labelY = 0.25 * startY + 0.5 * my + 0.25 * endY - 8;
      }

      const markerId = isActiveEdge
        ? 'url(#arrow-active)'
        : isEpsilonOnly
          ? 'url(#arrow-epsilon)'
          : 'url(#arrow-default)';

      const edgeClass = [
        'transition-path',
        isEpsilonOnly ? 'is-epsilon' : '',
        isActiveEdge ? 'is-active' : ''
      ]
        .filter(Boolean)
        .join(' ');

      edgesLayer.appendChild(
        createSvgElement('path', {
          d: pathD,
          class: edgeClass,
          'marker-end': markerId
        })
      );

      const labelText = group.symbols.join(', ');
      const pillWidth = Math.max(22, labelText.length * 8 + 10);
      edgesLayer.appendChild(
        createSvgElement('rect', {
          x: labelX - pillWidth / 2,
          y: labelY - 12,
          width: pillWidth,
          height: 17,
          rx: 5,
          class: `edge-label-bg${isActiveEdge ? ' is-active' : ''}`
        })
      );
      const label = createSvgElement('text', {
        x: labelX,
        y: labelY,
        'text-anchor': 'middle',
        class: `edge-label${isEpsilonOnly ? ' is-epsilon' : ''}${isActiveEdge ? ' is-active' : ''}`
      });
      label.textContent = labelText;
      edgesLayer.appendChild(label);
    }

    const startPos = positions.get(automaton.startState);
    if (startPos) {
      edgesLayer.appendChild(
        createSvgElement('path', {
          d: `M ${startPos.x - 62} ${startPos.y} L ${startPos.x - nodeRadius - 5} ${startPos.y}`,
          class: 'start-arrow',
          'marker-end': 'url(#arrow-epsilon)'
        })
      );
      const startLabel = createSvgElement('text', {
        x: startPos.x - 68,
        y: startPos.y + 4,
        'text-anchor': 'end',
        class: 'start-label'
      });
      startLabel.textContent = 'start';
      edgesLayer.appendChild(startLabel);
    }

    for (const state of automaton.states) {
      const pos = positions.get(state.id);
      if (!pos) continue;
      const isActive = activeStateSet.has(state.id);
      const isSelected = selectedStateId === state.id;
      const nodeClass = [
        'state-node',
        state.isStart ? 'is-start' : '',
        state.isAccept ? 'is-accept' : '',
        isActive ? 'is-active' : '',
        isSelected ? 'is-selected' : ''
      ]
        .filter(Boolean)
        .join(' ');

      const g = createSvgElement('g', {
        class: nodeClass,
        transform: `translate(${pos.x}, ${pos.y})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `State ${state.id}${state.isStart ? ' start' : ''}${state.isAccept ? ' accept' : ''}`
      });

      g.addEventListener('click', () => {
        selectedStateId = state.id;
        renderStateInspector(table);
        renderDiagram(table);
      });
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectedStateId = state.id;
          renderStateInspector(table);
          renderDiagram(table);
        }
      });

      if (isActive) {
        g.appendChild(
          createSvgElement('circle', {
            r: nodeRadius + 8,
            class: 'state-pulse-ring'
          })
        );
      }

      g.appendChild(
        createSvgElement('circle', {
          r: nodeRadius,
          class: 'state-circle'
        })
      );

      if (state.isAccept) {
        g.appendChild(
          createSvgElement('circle', {
            r: nodeRadius - 5,
            class: 'state-accept-ring'
          })
        );
      }

      const idText = createSvgElement('text', {
        y: 4,
        'text-anchor': 'middle',
        class: 'state-id-label'
      });
      idText.textContent = state.id;
      g.appendChild(idText);

      if (state.nfaStates) {
        const subLabel = createSvgElement('text', {
          y: nodeRadius + 16,
          'text-anchor': 'middle',
          class: 'state-subset-label'
        });
        subLabel.textContent = `{${state.nfaStates.join(',')}}`;
        g.appendChild(subLabel);
      }

      nodesLayer.appendChild(g);
    }

    diagramSvg.appendChild(edgesLayer);
    diagramSvg.appendChild(nodesLayer);
  }

  function renderTransitionTable(table) {
    if (!tableEl) return;
    tableEl.textContent = '';

    if (compileError || !table) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.textContent = 'Compile a valid regex to inspect its transition table.';
      row.appendChild(cell);
      tableEl.appendChild(row);
      return;
    }

    const activeStateSet = new Set(engine.getActiveStates());
    const lastActiveEdges = new Set(lastTransitions.map((t) => `${t.from}|${t.symbol}`));

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const headers = ['State', ...(table.mode === AUTOMATON_MODES.DFA ? ['NFA Subset'] : []), ...table.columns];
    for (const h of headers) {
      const th = document.createElement('th');
      th.textContent = h;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    tableEl.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const rowData of table.rows) {
      const tr = document.createElement('tr');
      if (activeStateSet.has(rowData.state)) {
        tr.className = 'is-active-row';
      }
      tr.addEventListener('click', () => {
        selectedStateId = rowData.state;
        renderStateInspector(table);
        renderDiagram(table);
      });

      const stateTd = document.createElement('td');
      stateTd.className = 'state-cell';
      const prefix = `${rowData.isStart ? '→ ' : ''}${rowData.isAccept ? '◎ ' : ''}`;
      stateTd.textContent = `${prefix}${rowData.state}`;
      tr.appendChild(stateTd);

      if (table.mode === AUTOMATON_MODES.DFA) {
        const subsetTd = document.createElement('td');
        subsetTd.className = 'subset-cell';
        subsetTd.textContent = `{${rowData.nfaSubset.join(', ')}}`;
        tr.appendChild(subsetTd);
      }

      for (const col of table.columns) {
        const td = document.createElement('td');
        if (lastActiveEdges.has(`${rowData.state}|${col}`)) {
          td.classList.add('is-active-transition');
        }
        const target = rowData.transitions[col];
        if (Array.isArray(target)) {
          td.textContent = target.length > 0 ? `{${target.join(', ')}}` : '∅';
        } else {
          td.textContent = target || '∅';
        }
        tr.appendChild(td);
      }

      tbody.appendChild(tr);
    }

    tableEl.appendChild(tbody);
  }

  function renderStepTrace() {
    if (!traceEl) return;
    traceEl.textContent = '';

    if (compileError) return;
    if (engine.stepHistory.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'trace-empty';
      empty.textContent = `Start state: ${engine.getActiveStates().join(', ')}. Click "Step Char" or "Simulate All".`;
      traceEl.appendChild(empty);
      return;
    }

    for (const step of engine.stepHistory) {
      const li = document.createElement('li');
      li.className = `trace-item${step.dead ? ' is-dead' : step.isAccepting ? ' is-accepting' : ''}`;
      const fromText = step.previousStates.join(', ') || '∅';
      const toText = step.nextStates.join(', ') || '∅ (Trap)';
      li.textContent = `#${step.stepIndex} '${step.char}': {${fromText}} → {${toText}}${step.isAccepting ? ' ✓' : ''}`;
      traceEl.appendChild(li);
    }
  }

  function renderAll() {
    modeButtons.forEach((btn) => {
      const isSelected = btn.dataset.mode === engine.mode;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });

    const table = compileError ? null : engine.getTransitionTable();
    renderMetrics(table);
    renderOutcomeBanner();
    renderInputTape();
    renderStateInspector(table);
    renderDiagram(table);
    renderTransitionTable(table);
    renderStepTrace();

    if (stepBtn) stepBtn.disabled = Boolean(compileError) || cursorIndex >= candidateString.length;
    if (stepBackBtn) stepBackBtn.disabled = Boolean(compileError) || cursorIndex <= 0;
  }

  if (presetStrip) {
    presetStrip.textContent = '';
    for (const preset of PRESET_PATTERNS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'preset-chip';
      chip.textContent = preset.label;
      chip.title = preset.desc;
      chip.addEventListener('click', () => {
        regexInput.value = preset.pattern;
        if (testStringInput) testStringInput.value = preset.test;
        handleCompile();
      });
      presetStrip.appendChild(chip);
    }
  }

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.mode;
      if (nextMode && nextMode !== engine.mode) {
        engine.setMode(nextMode);
        selectedStateId = null;
        syncDebuggerToCursor(cursorIndex);
      }
    });
  });

  if (compileBtn) {
    compileBtn.addEventListener('click', handleCompile);
  }
  regexInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleCompile();
  });

  if (testStringInput) {
    testStringInput.addEventListener('input', () => {
      candidateString = testStringInput.value;
      syncDebuggerToCursor(0);
    });
    testStringInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleSimulateAll();
    });
  }

  if (stepBtn) stepBtn.addEventListener('click', handleStepForward);
  if (stepBackBtn) stepBackBtn.addEventListener('click', handleStepBack);
  if (simulateBtn) simulateBtn.addEventListener('click', handleSimulateAll);
  if (resetBtn) resetBtn.addEventListener('click', () => syncDebuggerToCursor(0));

  if (autoRunBtn) {
    autoRunBtn.addEventListener('click', () => {
      if (compileError) return;
      if (autoTimer !== null) {
        stopAutoPlay();
        return;
      }
      if (cursorIndex >= candidateString.length) {
        syncDebuggerToCursor(0);
      }
      autoRunBtn.textContent = 'Pause';
      autoRunBtn.classList.add('is-playing');
      autoTimer = setInterval(() => {
        if (cursorIndex >= candidateString.length) {
          stopAutoPlay();
          return;
        }
        handleStepForward();
      }, 650);
    });
  }

  handleCompile();
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initSentinelAutomatonUI);
}

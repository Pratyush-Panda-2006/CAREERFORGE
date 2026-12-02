/**
 * Real Estate Luxe — Regex-to-NFA/DFA State Machine Compiler & Visualizer
 * Implements a formal regular expression parser, Thompson's construction (ε-NFA),
 * and powerset subset construction (DFA) in a self-contained module.
 */

export const EPSILON = 'ε';

/**
 * Recursive-descent parser turning a regular expression string into an AST.
 */
class RegexParser {
  /**
   * @param {string} pattern
   */
  constructor(pattern) {
    this.pattern = pattern;
    this.pos = 0;
  }

  peek() {
    return this.pos < this.pattern.length ? this.pattern[this.pos] : null;
  }

  consume() {
    return this.pattern[this.pos++];
  }

  parse() {
    const ast = this.parseRegex();
    if (this.pos < this.pattern.length) {
      const unexpected = this.peek();
      throw new SyntaxError(`Unexpected token '${unexpected}' at index ${this.pos}`);
    }
    return ast;
  }

  parseRegex() {
    let left = this.parseBranch();
    while (this.peek() === '|') {
      this.consume();
      const right = this.parseBranch();
      left = { type: 'union', left, right };
    }
    return left;
  }

  parseBranch() {
    const pieces = [];
    while (true) {
      const ch = this.peek();
      if (ch === null || ch === ')' || ch === '|') {
        break;
      }
      if (ch === '*' || ch === '+' || ch === '?') {
        throw new SyntaxError(`Quantifier '${ch}' missing target operand at index ${this.pos}`);
      }
      pieces.push(this.parsePiece());
    }

    if (pieces.length === 0) {
      return { type: 'empty' };
    }
    return pieces.reduce((acc, node) => ({ type: 'concat', left: acc, right: node }));
  }

  parsePiece() {
    let atom = this.parseAtom();
    const next = this.peek();
    if (next === '*' || next === '+' || next === '?') {
      this.consume();
      const after = this.peek();
      if (after === '*' || after === '+' || after === '?') {
        throw new SyntaxError(`Chained quantifier '${after}' at index ${this.pos}`);
      }
      const typeMap = { '*': 'star', '+': 'plus', '?': 'optional' };
      atom = { type: typeMap[next], child: atom };
    }
    return atom;
  }

  parseAtom() {
    const ch = this.peek();
    if (ch === '(') {
      this.consume();
      const inner = this.parseRegex();
      if (this.peek() !== ')') {
        throw new SyntaxError(`Unclosed '(' group in pattern '${this.pattern}'`);
      }
      this.consume();
      return inner;
    }

    if (ch === '[') {
      return this.parseCharClass();
    }

    if (ch === '\\') {
      return this.parseEscape();
    }

    this.consume();
    return { type: 'literal', value: ch };
  }

  parseEscape() {
    this.consume(); // consume '\'
    if (this.pos >= this.pattern.length) {
      throw new SyntaxError(`Trailing escape '\\' at end of pattern`);
    }
    const esc = this.consume();
    if (esc === 'd') {
      return charsToUnion('0123456789'.split(''));
    }
    if (esc === 's') {
      return { type: 'literal', value: ' ' };
    }
    return { type: 'literal', value: esc };
  }

  parseCharClass() {
    const startIdx = this.pos;
    this.consume(); // consume '['
    const chars = [];

    while (this.pos < this.pattern.length && this.peek() !== ']') {
      let current = this.consume();
      if (current === '\\') {
        if (this.pos >= this.pattern.length) {
          throw new SyntaxError(`Unterminated escape inside character class at index ${startIdx}`);
        }
        current = this.consume();
      }

      if (this.peek() === '-' && this.pos + 1 < this.pattern.length && this.pattern[this.pos + 1] !== ']') {
        this.consume(); // consume '-'
        const endChar = this.consume();
        const startCode = current.charCodeAt(0);
        const endCode = endChar.charCodeAt(0);
        if (endCode < startCode) {
          throw new SyntaxError(`Invalid character range '${current}-${endChar}' in class`);
        }
        for (let code = startCode; code <= endCode; code += 1) {
          chars.push(String.fromCharCode(code));
        }
      } else {
        chars.push(current);
      }
    }

    if (this.peek() !== ']') {
      throw new SyntaxError(`Unclosed character class '[' at index ${startIdx}`);
    }
    this.consume(); // consume ']'

    if (chars.length === 0) {
      throw new SyntaxError(`Empty character class '[]' at index ${startIdx}`);
    }

    return charsToUnion([...new Set(chars)]);
  }
}

function charsToUnion(chars) {
  return chars
    .map((value) => ({ type: 'literal', value }))
    .reduce((acc, node) => ({ type: 'union', left: acc, right: node }));
}

/**
 * Thompson's Construction: converts a regex AST into an ε-NFA.
 * @param {object} ast
 */
function buildThompsonNfa(ast) {
  let rawCounter = 0;
  const rawTransitions = new Map();

  function newState() {
    const id = rawCounter++;
    rawTransitions.set(id, []);
    return id;
  }

  function addEdge(from, symbol, to) {
    rawTransitions.get(from).push({ symbol, to });
  }

  function compileNode(node) {
    switch (node.type) {
      case 'empty': {
        const start = newState();
        const accept = newState();
        addEdge(start, EPSILON, accept);
        return { start, accept };
      }
      case 'literal': {
        const start = newState();
        const accept = newState();
        addEdge(start, node.value, accept);
        return { start, accept };
      }
      case 'concat': {
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        addEdge(left.accept, EPSILON, right.start);
        return { start: left.start, accept: right.accept };
      }
      case 'union': {
        const start = newState();
        const accept = newState();
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        addEdge(start, EPSILON, left.start);
        addEdge(start, EPSILON, right.start);
        addEdge(left.accept, EPSILON, accept);
        addEdge(right.accept, EPSILON, accept);
        return { start, accept };
      }
      case 'star': {
        const start = newState();
        const accept = newState();
        const inner = compileNode(node.child);
        addEdge(start, EPSILON, inner.start);
        addEdge(start, EPSILON, accept);
        addEdge(inner.accept, EPSILON, inner.start);
        addEdge(inner.accept, EPSILON, accept);
        return { start, accept };
      }
      case 'plus': {
        const start = newState();
        const accept = newState();
        const inner = compileNode(node.child);
        addEdge(start, EPSILON, inner.start);
        addEdge(inner.accept, EPSILON, inner.start);
        addEdge(inner.accept, EPSILON, accept);
        return { start, accept };
      }
      case 'optional': {
        const start = newState();
        const accept = newState();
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

  const fragment = compileNode(ast);

  // Relabel NFA states in BFS order from startState so IDs flow n0..nK cleanly.
  const idMap = new Map();
  const queue = [fragment.start];
  const orderedRaw = [];
  while (queue.length > 0) {
    const rawId = queue.shift();
    if (idMap.has(rawId)) continue;
    idMap.set(rawId, `n${orderedRaw.length}`);
    orderedRaw.push(rawId);
    for (const edge of rawTransitions.get(rawId) || []) {
      if (!idMap.has(edge.to)) {
        queue.push(edge.to);
      }
    }
  }

  const transitions = {};
  const epsilonTransitions = [];
  const alphabetSet = new Set();

  for (const rawId of orderedRaw) {
    const fromId = idMap.get(rawId);
    transitions[fromId] = [];
    for (const edge of rawTransitions.get(rawId) || []) {
      const toId = idMap.get(edge.to);
      transitions[fromId].push({ symbol: edge.symbol, to: toId });
      if (edge.symbol === EPSILON) {
        epsilonTransitions.push({ from: fromId, to: toId });
      } else {
        alphabetSet.add(edge.symbol);
      }
    }
  }

  const states = orderedRaw.map((rawId) => idMap.get(rawId));
  return {
    startState: idMap.get(fragment.start),
    acceptState: idMap.get(fragment.accept),
    acceptStates: [idMap.get(fragment.accept)],
    states,
    alphabet: [...alphabetSet].sort(),
    transitions,
    epsilonTransitions,
  };
}

/**
 * Computes ε-closure of an iterable of NFA state IDs.
 * @param {object} nfa
 * @param {Iterable<string>} seedStates
 * @returns {string[]}
 */
function epsilonClosure(nfa, seedStates) {
  const visited = new Set(seedStates);
  const stack = [...visited];
  while (stack.length > 0) {
    const state = stack.pop();
    const edges = nfa.transitions[state] || [];
    for (const edge of edges) {
      if (edge.symbol === EPSILON && !visited.has(edge.to)) {
        visited.add(edge.to);
        stack.push(edge.to);
      }
    }
  }
  return [...visited].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

/**
 * Computes NFA states reachable on a single non-epsilon symbol.
 * @param {object} nfa
 * @param {Iterable<string>} states
 * @param {string} symbol
 * @returns {string[]}
 */
function moveNfa(nfa, states, symbol) {
  const next = new Set();
  for (const state of states) {
    for (const edge of nfa.transitions[state] || []) {
      if (edge.symbol === symbol) {
        next.add(edge.to);
      }
    }
  }
  return [...next];
}

/**
 * Powerset Subset Construction: converts an ε-NFA into a deterministic finite automaton (DFA).
 * @param {object} nfa
 */
function buildSubsetDfa(nfa) {
  const startSet = epsilonClosure(nfa, [nfa.startState]);
  const subsetMap = new Map();
  const queue = [];
  const dfaStates = [];
  const transitions = {};

  function registerSubset(nfaStates) {
    const key = nfaStates.join(',');
    if (subsetMap.has(key)) {
      return subsetMap.get(key);
    }
    const id = `S${dfaStates.length}`;
    const isStart = dfaStates.length === 0;
    const isAccept = nfaStates.includes(nfa.acceptState);
    const descriptor = {
      id,
      isStart,
      isAccept,
      nfaStates: [...nfaStates],
    };
    subsetMap.set(key, id);
    dfaStates.push(descriptor);
    transitions[id] = {};
    queue.push(descriptor);
    return id;
  }

  const startState = registerSubset(startSet);

  while (queue.length > 0) {
    const current = queue.shift();
    for (const symbol of nfa.alphabet) {
      const moved = moveNfa(nfa, current.nfaStates, symbol);
      if (moved.length === 0) {
        transitions[current.id][symbol] = null;
        continue;
      }
      const targetSubset = epsilonClosure(nfa, moved);
      const targetId = registerSubset(targetSubset);
      transitions[current.id][symbol] = targetId;
    }
  }

  const acceptStates = dfaStates.filter((s) => s.isAccept).map((s) => s.id);
  return {
    startState,
    acceptStates,
    acceptStateSet: new Set(acceptStates),
    alphabet: [...nfa.alphabet],
    states: dfaStates,
    transitions,
  };
}

/**
 * Core Regex-to-NFA/DFA State Machine Engine for Real Estate Luxe.
 */
export class RealEstateLuxeAutomatonEngine {
  /**
   * @param {string|null} [initialPattern=null]
   */
  constructor(initialPattern = null) {
    this.pattern = '';
    this.nfa = null;
    this.dfa = null;
    this.currentState = null;
    this.activeNfaStates = [];
    this.dead = false;
    this.stepIndex = 0;
    this.history = [];
    this.lastTransition = null;

    if (typeof initialPattern === 'string') {
      this.compileRegex(initialPattern);
    }
  }

  /**
   * Parses a regex pattern, builds Thompson ε-NFA and subset-constructed DFA,
   * and resets the simulation cursor to the start state.
   * @param {string} pattern
   */
  compileRegex(pattern) {
    if (typeof pattern !== 'string') {
      throw new TypeError('Regex pattern must be a string');
    }
    const ast = new RegexParser(pattern).parse();
    const nfa = buildThompsonNfa(ast);
    const dfa = buildSubsetDfa(nfa);

    this.pattern = pattern;
    this.nfa = nfa;
    this.dfa = dfa;
    this.reset();

    return {
      pattern: this.pattern,
      alphabet: [...this.dfa.alphabet],
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      nfaStateCount: this.nfa.states.length,
      dfaStateCount: this.dfa.states.length,
      nfa: this.nfa,
      dfa: this.dfa,
    };
  }

  /**
   * Resets the simulation state back to the initial start state.
   */
  reset() {
    if (!this.dfa) {
      this.currentState = null;
      this.activeNfaStates = [];
      this.dead = false;
      this.stepIndex = 0;
      this.history = [];
      this.lastTransition = null;
      return this.getSnapshot();
    }

    const startDescriptor = this.dfa.states[0];
    this.currentState = this.dfa.startState;
    this.activeNfaStates = [...startDescriptor.nfaStates];
    this.dead = false;
    this.stepIndex = 0;
    this.history = [];
    this.lastTransition = null;
    return this.getSnapshot();
  }

  /**
   * Advances the state machine by a single input character.
   * @param {string} char
   */
  stepChar(char) {
    if (!this.dfa || !this.nfa) {
      throw new Error('Cannot step before compiling a regular expression via compileRegex()');
    }
    if (typeof char !== 'string' || char.length !== 1) {
      throw new TypeError('stepChar(char) requires a single-character string');
    }

    const fromState = this.dead ? null : this.currentState;
    const fromNfaStates = [...this.activeNfaStates];
    let toState = null;
    let nextNfaStates = [];

    if (!this.dead && fromState !== null) {
      const nextDfa = this.dfa.transitions[fromState]?.[char] ?? null;
      if (nextDfa !== null) {
        toState = nextDfa;
        nextNfaStates = epsilonClosure(this.nfa, moveNfa(this.nfa, fromNfaStates, char));
        this.currentState = toState;
        this.activeNfaStates = nextNfaStates;
      } else {
        this.dead = true;
        this.currentState = null;
        this.activeNfaStates = [];
      }
    }

    this.stepIndex += 1;
    const accepted = !this.dead && this.dfa.acceptStateSet.has(this.currentState);
    const rejected = this.dead;

    const record = {
      stepIndex: this.stepIndex,
      char,
      fromState,
      toState: this.currentState,
      fromNfaStates,
      activeNfaStates: [...this.activeNfaStates],
      accepted,
      rejected,
      dead: this.dead,
    };

    this.lastTransition = record;
    this.history.push(record);
    return record;
  }

  /**
   * Runs a full exact-match simulation over the entire candidate string.
   * @param {string} inputString
   */
  simulate(inputString) {
    if (!this.dfa || !this.nfa) {
      throw new Error('Cannot simulate before compiling a regular expression via compileRegex()');
    }
    if (typeof inputString !== 'string') {
      throw new TypeError('simulate(inputString) requires a string');
    }

    this.reset();
    for (const ch of inputString) {
      this.stepChar(ch);
    }

    const accepted = !this.dead && this.dfa.acceptStateSet.has(this.currentState);
    return {
      pattern: this.pattern,
      input: inputString,
      accepted,
      rejected: !accepted,
      finalState: this.currentState,
      activeNfaStates: [...this.activeNfaStates],
      dead: this.dead,
      steps: [...this.history],
      statesVisited: [this.dfa.startState, ...this.history.map((s) => s.toState)],
    };
  }

  /**
   * Returns the compiled DFA & NFA transition tables and state metadata.
   */
  getTransitionTable() {
    if (!this.dfa || !this.nfa) {
      return {
        compiled: false,
        pattern: '',
        alphabet: [],
        startState: null,
        acceptStates: [],
        states: [],
        transitions: {},
        nfa: null,
      };
    }

    const transitions = {};
    for (const state of this.dfa.states) {
      transitions[state.id] = { ...this.dfa.transitions[state.id] };
    }

    return {
      compiled: true,
      pattern: this.pattern,
      alphabet: [...this.dfa.alphabet],
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      states: this.dfa.states.map((s) => ({
        id: s.id,
        isStart: s.isStart,
        isAccept: s.isAccept,
        nfaStates: [...s.nfaStates],
      })),
      transitions,
      nfa: {
        startState: this.nfa.startState,
        acceptState: this.nfa.acceptState,
        acceptStates: [...this.nfa.acceptStates],
        states: [...this.nfa.states],
        alphabet: [...this.nfa.alphabet],
        transitions: Object.fromEntries(
          Object.entries(this.nfa.transitions).map(([k, list]) => [k, list.map((e) => ({ ...e }))]),
        ),
        epsilonTransitions: this.nfa.epsilonTransitions.map((e) => ({ ...e })),
      },
    };
  }

  /**
   * Returns current live simulation snapshot for UI rendering.
   */
  getSnapshot() {
    const isAccepting = Boolean(
      this.dfa && !this.dead && this.currentState && this.dfa.acceptStateSet.has(this.currentState),
    );
    return {
      pattern: this.pattern,
      currentState: this.currentState,
      activeNfaStates: [...this.activeNfaStates],
      dead: this.dead,
      isAccepting,
      stepIndex: this.stepIndex,
      history: [...this.history],
      lastTransition: this.lastTransition,
    };
  }
}

/* ============================================================================
 * Interactive Visualizer & Debugger UI Controller
 * ========================================================================== */

function formatSymbolLabel(symbols) {
  if (symbols.length === 1) return symbols[0];
  const unique = [...new Set(symbols)];
  if (unique.length >= 4 && unique.every((c) => c.length === 1)) {
    const codes = unique.map((c) => c.charCodeAt(0)).sort((a, b) => a - b);
    const isContiguous = codes.every((code, i) => i === 0 || code === codes[i - 1] + 1);
    if (isContiguous) {
      return `${String.fromCharCode(codes[0])}–${String.fromCharCode(codes[codes.length - 1])}`;
    }
  }
  if (unique.length > 5) {
    return `${unique.slice(0, 4).join(', ')} +${unique.length - 4}`;
  }
  return unique.join(', ');
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function computeLayeredLayout(stateIds, startState, adjacency) {
  const levels = new Map();
  const queue = [{ id: startState, depth: 0 }];
  levels.set(startState, 0);

  while (queue.length > 0) {
    const { id, depth } = queue.shift();
    for (const nextId of adjacency.get(id) || []) {
      if (!levels.has(nextId)) {
        levels.set(nextId, depth + 1);
        queue.push({ id: nextId, depth: depth + 1 });
      }
    }
  }

  for (const id of stateIds) {
    if (!levels.has(id)) {
      levels.set(id, 0);
    }
  }

  const columns = new Map();
  for (const id of stateIds) {
    const col = levels.get(id);
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col).push(id);
  }

  const maxCol = Math.max(0, ...columns.keys());
  const maxPerCol = Math.max(1, ...[...columns.values()].map((c) => c.length));

  const xSpacing = maxCol > 5 ? 140 : 165;
  const ySpacing = 112;
  const padLeft = 105;
  const padTop = 76;

  const width = Math.max(760, padLeft * 2 + maxCol * xSpacing);
  const height = Math.max(300, padTop * 2 + (maxPerCol - 1) * ySpacing);

  const positions = new Map();
  for (const [col, ids] of columns.entries()) {
    const x = padLeft + col * xSpacing;
    const totalHeight = (ids.length - 1) * ySpacing;
    const startY = height / 2 - totalHeight / 2;
    ids.forEach((id, idx) => {
      positions.set(id, { x, y: startY + idx * ySpacing, col });
    });
  }

  return { positions, width, height };
}

function buildSvgGraphMarkup(table, snapshot, viewMode) {
  const isNfa = viewMode === 'nfa';
  const states = isNfa ? table.nfa.states : table.states.map((s) => s.id);
  const startState = isNfa ? table.nfa.startState : table.startState;
  const acceptSet = new Set(isNfa ? table.nfa.acceptStates : table.acceptStates);
  const activeSet = new Set(
    isNfa
      ? snapshot.activeNfaStates
      : snapshot.currentState
        ? [snapshot.currentState]
        : [],
  );

  // Collect grouped edges (from -> to -> symbol[])
  const edgeMap = new Map();
  const adjacency = new Map(states.map((id) => [id, new Set()]));

  if (isNfa) {
    for (const from of states) {
      for (const edge of table.nfa.transitions[from] || []) {
        adjacency.get(from)?.add(edge.to);
        const key = `${from}->${edge.to}`;
        if (!edgeMap.has(key)) edgeMap.set(key, { from, to: edge.to, symbols: [] });
        edgeMap.get(key).symbols.push(edge.symbol);
      }
    }
  } else {
    for (const from of states) {
      for (const [sym, to] of Object.entries(table.transitions[from] || {})) {
        if (!to) continue;
        adjacency.get(from)?.add(to);
        const key = `${from}->${to}`;
        if (!edgeMap.has(key)) edgeMap.set(key, { from, to, symbols: [] });
        edgeMap.get(key).symbols.push(sym);
      }
    }
  }

  const { positions, width, height } = computeLayeredLayout(
    states,
    startState,
    new Map([...adjacency.entries()].map(([k, s]) => [k, [...s]])),
  );

  const lastTx = snapshot.lastTransition;
  const nodeRadius = 24;
  const edgeEls = [];

  for (const edge of edgeMap.values()) {
    const p1 = positions.get(edge.from);
    const p2 = positions.get(edge.to);
    if (!p1 || !p2) continue;

    const isEpsilonOnly = edge.symbols.every((s) => s === EPSILON);
    const label = formatSymbolLabel(edge.symbols);

    let isActiveEdge = false;
    if (lastTx && !lastTx.dead) {
      if (!isNfa) {
        isActiveEdge =
          lastTx.fromState === edge.from &&
          lastTx.toState === edge.to &&
          edge.symbols.includes(lastTx.char);
      } else {
        isActiveEdge =
          lastTx.fromNfaStates.includes(edge.from) &&
          lastTx.activeNfaStates.includes(edge.to) &&
          (edge.symbols.includes(lastTx.char) || edge.symbols.includes(EPSILON));
      }
    }

    const edgeClasses = [
      'fa-edge',
      isEpsilonOnly ? 'is-epsilon' : '',
      isActiveEdge ? 'is-active' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const markerId = isActiveEdge
      ? 'url(#fa-arrow-active)'
      : isEpsilonOnly
        ? 'url(#fa-arrow-epsilon)'
        : 'url(#fa-arrow)';

    if (edge.from === edge.to) {
      const sx = p1.x - 10;
      const sy = p1.y - nodeRadius + 2;
      const ex = p1.x + 10;
      const ey = p1.y - nodeRadius + 2;
      const pathD = `M ${sx} ${sy} C ${p1.x - 32} ${p1.y - 68}, ${p1.x + 32} ${p1.y - 68}, ${ex} ${ey}`;
      edgeEls.push(`
        <g class="${edgeClasses}">
          <path d="${pathD}" marker-end="${markerId}" />
          <rect class="fa-edge-label-bg" x="${p1.x - Math.max(12, label.length * 4 + 6)}" y="${p1.y - 67}" width="${Math.max(24, label.length * 8 + 12)}" height="18" rx="6" />
          <text class="fa-edge-label" x="${p1.x}" y="${p1.y - 54}">${escapeHtml(label)}</text>
        </g>
      `);
      continue;
    }

    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy;
    const ny = ux;

    const hasReverse = edgeMap.has(`${edge.to}->${edge.from}`);
    const colSpan = Math.abs(p2.col - p1.col);
    let curveOffset = 0;
    if (hasReverse) {
      curveOffset = 28;
    } else if (colSpan > 1 && Math.abs(dy) < 12) {
      curveOffset = p2.col < p1.col ? 44 : -40;
    } else if (p2.col < p1.col) {
      curveOffset = 34;
    }

    const startX = p1.x + ux * (nodeRadius + 2);
    const startY = p1.y + uy * (nodeRadius + 2);
    const endX = p2.x - ux * (nodeRadius + 7);
    const endY = p2.y - uy * (nodeRadius + 7);

    const midX = (startX + endX) / 2 + nx * curveOffset;
    const midY = (startY + endY) / 2 + ny * curveOffset;

    const pathD =
      curveOffset === 0
        ? `M ${startX.toFixed(1)} ${startY.toFixed(1)} L ${endX.toFixed(1)} ${endY.toFixed(1)}`
        : `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`;

    const labelX = curveOffset === 0 ? (startX + endX) / 2 : 0.25 * startX + 0.5 * midX + 0.25 * endX;
    const labelY = (curveOffset === 0 ? (startY + endY) / 2 : 0.25 * startY + 0.5 * midY + 0.25 * endY) - 4;
    const pillWidth = Math.max(22, label.length * 7.5 + 12);

    edgeEls.push(`
      <g class="${edgeClasses}">
        <path d="${pathD}" marker-end="${markerId}" />
        <rect class="fa-edge-label-bg" x="${(labelX - pillWidth / 2).toFixed(1)}" y="${(labelY - 12).toFixed(1)}" width="${pillWidth.toFixed(1)}" height="18" rx="6" />
        <text class="fa-edge-label" x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}">${escapeHtml(label)}</text>
      </g>
    `);
  }

  // Start arrow into startState
  const startPos = positions.get(startState);
  const startArrow = startPos
    ? `<g class="fa-start-indicator">
        <line x1="${startPos.x - 66}" y1="${startPos.y}" x2="${startPos.x - nodeRadius - 7}" y2="${startPos.y}" marker-end="url(#fa-arrow-start)" />
        <text x="${startPos.x - 70}" y="${startPos.y - 8}">START</text>
      </g>`
    : '';

  const nodeEls = states.map((id) => {
    const pos = positions.get(id);
    const isStart = id === startState;
    const isAccept = acceptSet.has(id);
    const isActive = activeSet.has(id);
    const isRejectedHere = !isNfa && snapshot.dead && snapshot.lastTransition?.fromState === id;

    const classes = [
      'fa-node',
      isStart ? 'is-start' : '',
      isAccept ? 'is-accept' : '',
      isActive ? 'is-active' : '',
      isActive && isAccept ? 'is-accepting-active' : '',
      isRejectedHere ? 'is-rejected-source' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const subLabel = !isNfa
      ? `{${(table.states.find((s) => s.id === id)?.nfaStates || []).join(',')}}`
      : isAccept
        ? 'ACCEPT'
        : isStart
          ? 'INIT'
          : '';

    return `
      <g class="${classes}" transform="translate(${pos.x}, ${pos.y})" data-state-id="${escapeHtml(id)}">
        ${isActive ? `<circle class="fa-node-halo" r="${nodeRadius + 10}" />` : ''}
        ${isAccept ? `<circle class="fa-node-outer" r="${nodeRadius + 5}" />` : ''}
        <circle class="fa-node-core" r="${nodeRadius}" />
        <text class="fa-node-title" y="4">${escapeHtml(id)}</text>
        ${subLabel ? `<text class="fa-node-sub" y="${nodeRadius + 18}">${escapeHtml(subLabel)}</text>` : ''}
      </g>
    `;
  });

  return `
    <svg class="fa-diagram-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${isNfa ? 'Thompson NFA' : 'Subset DFA'} state transition diagram">
      <defs>
        <marker id="fa-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="rgba(161, 161, 170, 0.85)" />
        </marker>
        <marker id="fa-arrow-epsilon" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="rgba(34, 211, 238, 0.9)" />
        </marker>
        <marker id="fa-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#eab308" />
        </marker>
        <marker id="fa-arrow-start" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#eab308" />
        </marker>
      </defs>
      ${startArrow}
      <g class="fa-edges-layer">${edgeEls.join('')}</g>
      <g class="fa-nodes-layer">${nodeEls.join('')}</g>
    </svg>
  `;
}

export function initFiniteAutomatonUI(doc = document) {
  const regexInput = doc.getElementById('regexInput');
  const testStringInput = doc.getElementById('testStringInput');
  const btnCompile = doc.getElementById('btnCompile');
  const btnStepChar = doc.getElementById('btnStepChar');
  const btnSimulate = doc.getElementById('btnSimulate');
  const btnAutoPlay = doc.getElementById('btnAutoPlay');
  const btnReset = doc.getElementById('btnReset');
  const modeButtons = [...doc.querySelectorAll('[data-view-mode]')];
  const presetButtons = [...doc.querySelectorAll('[data-preset-regex]')];

  const compileError = doc.getElementById('compileError');
  const diagramCanvas = doc.getElementById('diagramCanvas');
  const tapeDisplay = doc.getElementById('tapeDisplay');
  const outcomeBanner = doc.getElementById('outcomeBanner');
  const outcomeTitle = doc.getElementById('outcomeTitle');
  const outcomeDetail = doc.getElementById('outcomeDetail');
  const transitionTableEl = doc.getElementById('transitionTable');
  const traceLog = doc.getElementById('traceLog');

  const statPattern = doc.getElementById('statPattern');
  const statNfaCount = doc.getElementById('statNfaCount');
  const statDfaCount = doc.getElementById('statDfaCount');
  const statActiveState = doc.getElementById('statActiveState');

  const engine = new RealEstateLuxeAutomatonEngine();
  let viewMode = 'dfa';
  let autoTimer = null;

  function stopAutoPlay() {
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
    if (btnAutoPlay) {
      btnAutoPlay.textContent = 'Auto-Step';
      btnAutoPlay.setAttribute('aria-pressed', 'false');
    }
  }

  function renderTape(inputStr, stepIndex, isDead) {
    if (!tapeDisplay) return;
    if (inputStr.length === 0) {
      tapeDisplay.innerHTML = `<span class="tape-empty">ε (empty string)</span>`;
      return;
    }
    tapeDisplay.innerHTML = [...inputStr]
      .map((ch, idx) => {
        const cls =
          idx < stepIndex
            ? isDead && idx === stepIndex - 1
              ? 'tape-cell is-failed'
              : 'tape-cell is-consumed'
            : idx === stepIndex
              ? 'tape-cell is-next'
              : 'tape-cell';
        return `<span class="${cls}" title="Index ${idx}">${escapeHtml(ch)}</span>`;
      })
      .join('');
  }

  function renderOutcome(inputStr, snapshot, table) {
    if (!outcomeBanner || !outcomeTitle || !outcomeDetail) return;
    const finished = snapshot.stepIndex >= inputStr.length;

    outcomeBanner.classList.remove('is-accepted', 'is-rejected', 'is-stepping', 'is-idle');

    if (snapshot.dead) {
      outcomeBanner.classList.add('is-rejected');
      outcomeTitle.textContent = 'REJECTED — Dead Transition';
      const failedStep = snapshot.lastTransition;
      outcomeDetail.textContent = failedStep
        ? `No DFA transition from ${failedStep.fromState} on '${failedStep.char}' at index ${failedStep.stepIndex - 1}.`
        : 'Input rejected.';
      return;
    }

    if (finished) {
      if (snapshot.isAccepting) {
        outcomeBanner.classList.add('is-accepted');
        outcomeTitle.textContent = 'ACCEPTED — Exact String Match';
        outcomeDetail.textContent = `"${inputStr}" consumed completely and halted in accepting state ${snapshot.currentState}.`;
      } else {
        outcomeBanner.classList.add('is-rejected');
        outcomeTitle.textContent = 'REJECTED — Non-Accepting State';
        outcomeDetail.textContent = `"${inputStr}" consumed completely, ending in non-accepting state ${snapshot.currentState} (accept states: ${table.acceptStates.join(', ') || 'none'}).`;
      }
      return;
    }

    if (snapshot.stepIndex > 0) {
      outcomeBanner.classList.add('is-stepping');
      outcomeTitle.textContent = `STEPPING (${snapshot.stepIndex} / ${inputStr.length})`;
      outcomeDetail.textContent = `Currently in state ${snapshot.currentState}. Next character: '${inputStr[snapshot.stepIndex]}'.`;
      return;
    }

    outcomeBanner.classList.add('is-idle');
    outcomeTitle.textContent = 'READY — Awaiting Step or Simulation';
    outcomeDetail.textContent = `Start state ${table.startState} (${snapshot.isAccepting ? 'accepting' : 'non-accepting'}). Press Step Char or Simulate All.`;
  }

  function renderTransitionTable(table, snapshot) {
    if (!transitionTableEl) return;
    if (!table.compiled) {
      transitionTableEl.innerHTML = '';
      return;
    }

    const headerSymbols = table.alphabet.length > 0 ? table.alphabet : ['(ε-only)'];
    const headHtml = `
      <thead>
        <tr>
          <th>DFA State</th>
          <th>NFA Subset</th>
          ${headerSymbols.map((sym) => `<th><code>${escapeHtml(sym)}</code></th>`).join('')}
        </tr>
      </thead>
    `;

    const rowsHtml = table.states
      .map((state) => {
        const isCurrent = !snapshot.dead && snapshot.currentState === state.id;
        const badges = [
          state.isStart ? '<span class="tbl-badge is-start">START</span>' : '',
          state.isAccept ? '<span class="tbl-badge is-accept">ACCEPT</span>' : '',
        ]
          .filter(Boolean)
          .join('');

        const cells =
          table.alphabet.length > 0
            ? table.alphabet
                .map((sym) => {
                  const target = table.transitions[state.id]?.[sym];
                  const isLastCell =
                    snapshot.lastTransition &&
                    snapshot.lastTransition.fromState === state.id &&
                    snapshot.lastTransition.char === sym;
                  return `<td class="${isLastCell ? 'is-last-cell' : ''}">${
                    target ? `<code>${escapeHtml(target)}</code>` : '<span class="tbl-null">∅</span>'
                  }</td>`;
                })
                .join('')
            : '<td><span class="tbl-null">—</span></td>';

        return `
          <tr class="${isCurrent ? 'is-current-row' : ''}">
            <td><strong>${escapeHtml(state.id)}</strong> ${badges}</td>
            <td><code>{${escapeHtml(state.nfaStates.join(', '))}}</code></td>
            ${cells}
          </tr>
        `;
      })
      .join('');

    transitionTableEl.innerHTML = `${headHtml}<tbody>${rowsHtml}</tbody>`;
  }

  function renderTrace(snapshot) {
    if (!traceLog) return;
    if (snapshot.history.length === 0) {
      traceLog.innerHTML = '<li class="trace-empty">No transitions executed yet.</li>';
      return;
    }

    traceLog.innerHTML = snapshot.history
      .map((step) => {
        const targetLabel = step.dead ? '∅ (Dead)' : step.toState;
        const statusCls = step.dead
          ? 'is-rejected'
          : step.accepted
            ? 'is-accepted'
            : 'is-step';
        return `
          <li class="${statusCls}">
            <span class="trace-idx">#${step.stepIndex}</span>
            <span class="trace-arrow">
              <code>${escapeHtml(step.fromState ?? '∅')}</code>
              <span class="trace-char">--'${escapeHtml(step.char)}'→</span>
              <code>${escapeHtml(targetLabel)}</code>
            </span>
            <span class="trace-nfa">NFA {${escapeHtml(step.activeNfaStates.join(',') || '∅')}}</span>
          </li>
        `;
      })
      .join('');
  }

  function render() {
    const table = engine.getTransitionTable();
    const snapshot = engine.getSnapshot();
    const inputStr = testStringInput ? testStringInput.value : '';

    if (statPattern) statPattern.textContent = table.pattern === '' ? 'ε (empty)' : table.pattern;
    if (statNfaCount) statNfaCount.textContent = String(table.nfa ? table.nfa.states.length : 0);
    if (statDfaCount) statDfaCount.textContent = String(table.states.length);
    if (statActiveState) {
      if (snapshot.dead) {
        statActiveState.textContent = '∅ (Dead)';
        statActiveState.className = 'hud-value is-rejected';
      } else {
        statActiveState.textContent = snapshot.currentState || '—';
        statActiveState.className = snapshot.isAccepting ? 'hud-value is-accepted' : 'hud-value is-gold';
      }
    }

    if (diagramCanvas && table.compiled) {
      diagramCanvas.innerHTML = buildSvgGraphMarkup(table, snapshot, viewMode);
    }

    renderTape(inputStr, snapshot.stepIndex, snapshot.dead);
    renderOutcome(inputStr, snapshot, table);
    renderTransitionTable(table, snapshot);
    renderTrace(snapshot);

    if (btnStepChar) {
      btnStepChar.disabled = !table.compiled || snapshot.stepIndex >= inputStr.length || snapshot.dead;
    }
  }

  function compileCurrent() {
    stopAutoPlay();
    const pattern = regexInput ? regexInput.value : '';
    try {
      engine.compileRegex(pattern);
      if (compileError) {
        compileError.textContent = '';
        compileError.hidden = true;
      }
      render();
      return true;
    } catch (err) {
      if (compileError) {
        compileError.textContent = err.message;
        compileError.hidden = false;
      }
      return false;
    }
  }

  function handleStep() {
    const inputStr = testStringInput ? testStringInput.value : '';
    const snapshot = engine.getSnapshot();
    if (snapshot.stepIndex >= inputStr.length || snapshot.dead) {
      stopAutoPlay();
      return;
    }
    engine.stepChar(inputStr[snapshot.stepIndex]);
    render();
    const updated = engine.getSnapshot();
    if (updated.stepIndex >= inputStr.length || updated.dead) {
      stopAutoPlay();
    }
  }

  btnCompile?.addEventListener('click', compileCurrent);

  regexInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      compileCurrent();
    }
  });

  testStringInput?.addEventListener('input', () => {
    stopAutoPlay();
    engine.reset();
    render();
  });

  btnStepChar?.addEventListener('click', handleStep);

  btnSimulate?.addEventListener('click', () => {
    stopAutoPlay();
    if (!engine.dfa && !compileCurrent()) return;
    engine.simulate(testStringInput ? testStringInput.value : '');
    render();
  });

  btnReset?.addEventListener('click', () => {
    stopAutoPlay();
    engine.reset();
    render();
  });

  btnAutoPlay?.addEventListener('click', () => {
    if (autoTimer) {
      stopAutoPlay();
      return;
    }
    const inputStr = testStringInput ? testStringInput.value : '';
    const snap = engine.getSnapshot();
    if (snap.stepIndex >= inputStr.length || snap.dead) {
      engine.reset();
      render();
    }
    btnAutoPlay.textContent = 'Pause';
    btnAutoPlay.setAttribute('aria-pressed', 'true');
    autoTimer = setInterval(handleStep, 550);
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      viewMode = btn.getAttribute('data-view-mode') === 'nfa' ? 'nfa' : 'dfa';
      modeButtons.forEach((b) => {
        const active = b.getAttribute('data-view-mode') === viewMode;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      render();
    });
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const pattern = btn.getAttribute('data-preset-regex') || '';
      const sample = btn.getAttribute('data-preset-input') || '';
      if (regexInput) regexInput.value = pattern;
      if (testStringInput) testStringInput.value = sample;
      compileCurrent();
    });
  });

  compileCurrent();

  return {
    engine,
    destroy() {
      stopAutoPlay();
    },
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initFiniteAutomatonUI(document));
  } else {
    initFiniteAutomatonUI(document);
  }
}

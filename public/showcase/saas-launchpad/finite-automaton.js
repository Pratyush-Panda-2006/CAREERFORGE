/**
 * CloudPulse SaaS Launchpad — Formal Regex-to-NFA/DFA State Machine Compiler & Visualizer
 * Implements Thompson's construction (NFA with ε-transitions) and powerset subset construction (DFA).
 */

export const EPSILON = 'ε';
const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_AST_CHARS = 512;
const MAX_CHAR_CLASS_SIZE = 128;
const MAX_DFA_STATES = 256;

const METACHARS = new Set(['|', '*', '+', '?', '(', ')', '[', ']', '\\']);

/**
 * Parses a formal regular expression string into an AST.
 * Supported syntax:
 *   - Literals & escaped characters (`\\`, `\|`, `\*`, `\+`, `\?`, `\(`, `\)`, `\[`, `\]`, `\.`, `\n`, `\t`)
 *   - Concatenation (implicit)
 *   - Alternation / Union (`|`)
 *   - Grouping (`(...)`)
 *   - Quantifiers: Kleene star (`*`), plus (`+`), optional (`?`)
 *   - Positive character classes (`[abc]`, `[a-z0-9_-]`)
 */
function parseRegexToAst(pattern) {
  if (typeof pattern !== 'string') {
    throw new TypeError('Regex pattern must be a string.');
  }
  if (pattern.length > MAX_AST_CHARS) {
    throw new RangeError(`Regex pattern exceeds maximum length of ${MAX_AST_CHARS} characters.`);
  }

  let pos = 0;

  function peek() {
    return pos < pattern.length ? pattern[pos] : null;
  }

  function consume() {
    return pattern[pos++];
  }

  function parseUnion() {
    const branches = [parseConcat()];
    while (peek() === '|') {
      consume();
      branches.push(parseConcat());
    }
    if (branches.length === 1) return branches[0];
    return { type: 'union', branches };
  }

  function parseConcat() {
    const parts = [];
    while (true) {
      const ch = peek();
      if (ch === null || ch === ')' || ch === '|') break;
      parts.push(parseQuantified());
    }
    if (parts.length === 0) return { type: 'epsilon' };
    if (parts.length === 1) return parts[0];
    return { type: 'concat', parts };
  }

  function parseQuantified() {
    const ch = peek();
    if (ch === '*' || ch === '+' || ch === '?') {
      throw new SyntaxError(`Unexpected quantifier '${ch}' at index ${pos} with no preceding atom.`);
    }
    let node = parseAtom();
    const q = peek();
    if (q === '*' || q === '+' || q === '?') {
      consume();
      const next = peek();
      if (next === '*' || next === '+' || next === '?') {
        throw new SyntaxError(`Invalid consecutive quantifier '${next}' at index ${pos}. Wrap sub-expressions in parentheses.`);
      }
      const type = q === '*' ? 'star' : q === '+' ? 'plus' : 'optional';
      node = { type, node };
    }
    return node;
  }

  function parseEscape() {
    consume(); // consume '\\'
    const next = peek();
    if (next === null) {
      throw new SyntaxError(`Trailing escape backslash '\\' at index ${pos - 1}.`);
    }
    consume();
    if (next === 'n') return '\n';
    if (next === 't') return '\t';
    if (next === 'r') return '\r';
    return next;
  }

  function parseCharClass() {
    const startIdx = pos;
    consume(); // consume '['
    if (peek() === '^') {
      throw new SyntaxError(`Negated character classes '[^...]' are not supported in finite-alphabet mode (index ${pos}).`);
    }
    const chars = new Set();
    let closed = false;
    while (peek() !== null) {
      if (peek() === ']') {
        consume();
        closed = true;
        break;
      }
      const first = peek() === '\\' ? parseEscape() : consume();
      if (peek() === '-' && pos + 1 < pattern.length && pattern[pos + 1] !== ']') {
        consume(); // consume '-'
        const end = peek() === '\\' ? parseEscape() : consume();
        const startCode = first.codePointAt(0);
        const endCode = end.codePointAt(0);
        if (endCode < startCode) {
          throw new SyntaxError(`Invalid character range '${first}-${end}' inside class starting at index ${startIdx}.`);
        }
        if (chars.size + (endCode - startCode + 1) > MAX_CHAR_CLASS_SIZE) {
          throw new RangeError(`Character class exceeds ${MAX_CHAR_CLASS_SIZE} symbols.`);
        }
        for (let code = startCode; code <= endCode; code += 1) {
          chars.add(String.fromCodePoint(code));
        }
      } else {
        if (chars.size + 1 > MAX_CHAR_CLASS_SIZE) {
          throw new RangeError(`Character class exceeds ${MAX_CHAR_CLASS_SIZE} symbols.`);
        }
        chars.add(first);
      }
    }
    if (!closed) {
      throw new SyntaxError(`Unclosed character class '[' starting at index ${startIdx}.`);
    }
    if (chars.size === 0) {
      throw new SyntaxError(`Empty character class '[]' at index ${startIdx}.`);
    }
    return { type: 'charClass', chars: [...chars].sort() };
  }

  function parseAtom() {
    const ch = peek();
    if (ch === '(') {
      const openIdx = pos;
      consume();
      const inner = parseUnion();
      if (peek() !== ')') {
        throw new SyntaxError(`Unclosed '(' starting at index ${openIdx}.`);
      }
      consume();
      return inner;
    }
    if (ch === ')') {
      throw new SyntaxError(`Unexpected closing ')' at index ${pos}.`);
    }
    if (ch === '[') {
      return parseCharClass();
    }
    if (ch === ']') {
      throw new SyntaxError(`Unexpected closing ']' at index ${pos}.`);
    }
    if (ch === '\\') {
      return { type: 'literal', value: parseEscape() };
    }
    if (METACHARS.has(ch)) {
      throw new SyntaxError(`Unexpected token '${ch}' at index ${pos}.`);
    }
    consume();
    return { type: 'literal', value: ch };
  }

  const ast = parseUnion();
  if (pos < pattern.length) {
    throw new SyntaxError(`Unexpected trailing character '${pattern[pos]}' at index ${pos}.`);
  }
  return ast;
}

/**
 * Thompson's construction: compiles a regex AST into an NFA with explicit ε-transitions.
 */
function buildThompsonNfa(ast) {
  let stateCounter = 0;
  const states = [];
  const transitions = [];

  function newState() {
    const id = `n${stateCounter++}`;
    states.push(id);
    return id;
  }

  function addTransition(from, symbol, to) {
    transitions.push({ from, symbol, to });
  }

  function compile(node) {
    switch (node.type) {
      case 'epsilon': {
        const start = newState();
        const accept = newState();
        addTransition(start, EPSILON, accept);
        return { start, accept };
      }

      case 'literal': {
        const start = newState();
        const accept = newState();
        addTransition(start, node.value, accept);
        return { start, accept };
      }

      case 'charClass': {
        const start = newState();
        const accept = newState();
        for (const ch of node.chars) {
          addTransition(start, ch, accept);
        }
        return { start, accept };
      }

      case 'concat': {
        const first = compile(node.parts[0]);
        let currentStart = first.start;
        let currentAccept = first.accept;
        for (let i = 1; i < node.parts.length; i += 1) {
          const next = compile(node.parts[i]);
          addTransition(currentAccept, EPSILON, next.start);
          currentAccept = next.accept;
        }
        return { start: currentStart, accept: currentAccept };
      }

      case 'union': {
        const start = newState();
        const accept = newState();
        for (const branch of node.branches) {
          const compiled = compile(branch);
          addTransition(start, EPSILON, compiled.start);
          addTransition(compiled.accept, EPSILON, accept);
        }
        return { start, accept };
      }

      case 'star': {
        const start = newState();
        const inner = compile(node.node);
        const accept = newState();
        addTransition(start, EPSILON, inner.start);
        addTransition(start, EPSILON, accept);
        addTransition(inner.accept, EPSILON, inner.start);
        addTransition(inner.accept, EPSILON, accept);
        return { start, accept };
      }

      case 'plus': {
        const start = newState();
        const inner = compile(node.node);
        const accept = newState();
        addTransition(start, EPSILON, inner.start);
        addTransition(inner.accept, EPSILON, inner.start);
        addTransition(inner.accept, EPSILON, accept);
        return { start, accept };
      }

      case 'optional': {
        const start = newState();
        const inner = compile(node.node);
        const accept = newState();
        addTransition(start, EPSILON, inner.start);
        addTransition(start, EPSILON, accept);
        addTransition(inner.accept, EPSILON, accept);
        return { start, accept };
      }

      default:
        throw new Error(`Unsupported AST node type: ${node.type}`);
    }
  }

  const root = compile(ast);

  // Build adjacency maps for fast epsilon-closure and move operations
  const stateIndex = new Map(states.map((id, idx) => [id, idx]));
  const epsilonAdj = new Map(states.map((id) => [id, []]));
  const symbolAdj = new Map(states.map((id) => [id, new Map()]));
  const alphabetSet = new Set();

  for (const { from, symbol, to } of transitions) {
    if (symbol === EPSILON) {
      epsilonAdj.get(from).push(to);
    } else {
      alphabetSet.add(symbol);
      const map = symbolAdj.get(from);
      if (!map.has(symbol)) map.set(symbol, []);
      map.get(symbol).push(to);
    }
  }

  const sortStates = (iterable) =>
    [...iterable].sort((a, b) => stateIndex.get(a) - stateIndex.get(b));

  function epsilonClosure(inputStates) {
    const visited = new Set();
    const stack = [...inputStates];
    for (const s of stack) visited.add(s);
    while (stack.length > 0) {
      const current = stack.pop();
      for (const next of epsilonAdj.get(current) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          stack.push(next);
        }
      }
    }
    return sortStates(visited);
  }

  function move(inputStates, symbol) {
    const result = new Set();
    for (const s of inputStates) {
      const targets = symbolAdj.get(s)?.get(symbol);
      if (targets) {
        for (const t of targets) result.add(t);
      }
    }
    return sortStates(result);
  }

  return {
    startState: root.start,
    acceptStates: [root.accept],
    states,
    transitions,
    alphabet: [...alphabetSet].sort(),
    epsilonTransitionCount: transitions.filter((t) => t.symbol === EPSILON).length,
    epsilonClosure,
    move,
  };
}

/**
 * Powerset / Subset construction: converts a Thompson NFA into a deterministic finite automaton (DFA).
 */
function buildSubsetDfa(nfa) {
  const acceptNfaSet = new Set(nfa.acceptStates);
  const alphabet = [...nfa.alphabet];

  const subsetToId = new Map();
  const dfaStates = [];
  const dfaTransitions = [];
  const transitionLookup = new Map(); // `${fromId}\0${symbol}` -> toId

  function getOrCreateDfaState(nfaStateList) {
    const key = nfaStateList.join(',');
    if (subsetToId.has(key)) {
      return { id: subsetToId.get(key), isNew: false };
    }
    if (dfaStates.length >= MAX_DFA_STATES) {
      throw new RangeError(`Subset construction exceeded ${MAX_DFA_STATES} DFA states.`);
    }
    const id = `D${dfaStates.length}`;
    const isStart = dfaStates.length === 0;
    const isAccept = nfaStateList.some((s) => acceptNfaSet.has(s));
    const stateObj = {
      id,
      isStart,
      isAccept,
      nfaStates: [...nfaStateList],
    };
    subsetToId.set(key, id);
    dfaStates.push(stateObj);
    return { id, isNew: true };
  }

  const startSubset = nfa.epsilonClosure([nfa.startState]);
  const startEntry = getOrCreateDfaState(startSubset);
  const queue = [dfaStates[0]];

  while (queue.length > 0) {
    const current = queue.shift();
    for (const symbol of alphabet) {
      const moved = nfa.move(current.nfaStates, symbol);
      if (moved.length === 0) continue;
      const closure = nfa.epsilonClosure(moved);
      const target = getOrCreateDfaState(closure);
      dfaTransitions.push({
        from: current.id,
        symbol,
        to: target.id,
      });
      transitionLookup.set(`${current.id}\0${symbol}`, target.id);
      if (target.isNew) {
        queue.push(dfaStates[dfaStates.length - 1]);
      }
    }
  }

  return {
    startState: startEntry.id,
    acceptStates: dfaStates.filter((s) => s.isAccept).map((s) => s.id),
    states: dfaStates,
    alphabet,
    transitions: dfaTransitions,
    transitionLookup,
  };
}

/**
 * Core Regex-to-NFA/DFA compiler and step-by-step simulation engine.
 */
export class SaasLaunchpadAutomatonEngine {
  #pattern = null;
  #nfa = null;
  #dfa = null;
  #currentDfaState = null;
  #currentNfaStates = [];
  #dead = false;
  #consumed = '';
  #history = [];

  constructor(initialPattern = null) {
    if (initialPattern !== null && initialPattern !== undefined) {
      this.compileRegex(initialPattern);
    }
  }

  #assertCompiled() {
    if (!this.#dfa || !this.#nfa) {
      throw new Error('No regular expression compiled. Call compileRegex(pattern) first.');
    }
  }

  get isCompiled() {
    return Boolean(this.#dfa && this.#nfa);
  }

  get pattern() {
    return this.#pattern;
  }

  get currentState() {
    return this.#currentDfaState;
  }

  get currentNfaStates() {
    return [...this.#currentNfaStates];
  }

  get isDead() {
    return this.#dead;
  }

  get isAccepted() {
    if (!this.#dfa || this.#dead || this.#currentDfaState === null) return false;
    return this.#dfa.acceptStates.includes(this.#currentDfaState);
  }

  get consumed() {
    return this.#consumed;
  }

  get history() {
    return this.#history.map((entry) => ({
      ...entry,
      fromNfaStates: [...entry.fromNfaStates],
      toNfaStates: [...entry.toNfaStates],
    }));
  }

  /**
   * Compiles a regular expression pattern into a Thompson NFA and Subset DFA,
   * and resets the simulator to the initial state.
   */
  compileRegex(pattern) {
    const ast = parseRegexToAst(pattern);
    const nfa = buildThompsonNfa(ast);
    const dfa = buildSubsetDfa(nfa);

    this.#pattern = pattern;
    this.#nfa = nfa;
    this.#dfa = dfa;
    this.reset();

    return this.getAutomataSummary();
  }

  /**
   * Returns an isolated snapshot of the compiled NFA and DFA structures.
   */
  getAutomataSummary() {
    this.#assertCompiled();
    return {
      pattern: this.#pattern,
      alphabet: [...this.#dfa.alphabet],
      nfa: {
        startState: this.#nfa.startState,
        acceptStates: [...this.#nfa.acceptStates],
        stateCount: this.#nfa.states.length,
        states: [...this.#nfa.states],
        transitions: this.#nfa.transitions.map((t) => ({ ...t })),
        epsilonTransitionCount: this.#nfa.epsilonTransitionCount,
      },
      dfa: {
        startState: this.#dfa.startState,
        acceptStates: [...this.#dfa.acceptStates],
        stateCount: this.#dfa.states.length,
        states: this.#dfa.states.map((s) => ({
          id: s.id,
          isStart: s.isStart,
          isAccept: s.isAccept,
          nfaStates: [...s.nfaStates],
        })),
        transitions: this.#dfa.transitions.map((t) => ({ ...t })),
      },
    };
  }

  /**
   * Resets simulation cursor back to the start state without recompiling.
   */
  reset() {
    this.#assertCompiled();
    this.#currentDfaState = this.#dfa.startState;
    this.#currentNfaStates = this.#nfa.epsilonClosure([this.#nfa.startState]);
    this.#dead = false;
    this.#consumed = '';
    this.#history = [];
    return {
      currentState: this.#currentDfaState,
      currentNfaStates: [...this.#currentNfaStates],
      accepted: this.isAccepted,
      dead: false,
      consumed: '',
    };
  }

  /**
   * Advances both the DFA and Thompson NFA simulation by a single character.
   */
  stepChar(char) {
    this.#assertCompiled();
    if (typeof char !== 'string' || [...char].length !== 1) {
      throw new TypeError('stepChar(char) requires a single-character string.');
    }

    const fromState = this.#currentDfaState;
    const fromNfaStates = [...this.#currentNfaStates];
    let validTransition = false;

    if (!this.#dead && fromState !== null) {
      const nextDfaState = this.#dfa.transitionLookup.get(`${fromState}\0${char}`) ?? null;
      const movedNfa = this.#nfa.move(fromNfaStates, char);
      const nextNfaStates = this.#nfa.epsilonClosure(movedNfa);

      if (nextDfaState !== null) {
        this.#currentDfaState = nextDfaState;
        this.#currentNfaStates = nextNfaStates;
        validTransition = true;
      } else {
        this.#currentDfaState = null;
        this.#currentNfaStates = [];
        this.#dead = true;
      }
    }

    this.#consumed += char;
    const record = {
      stepIndex: this.#history.length,
      char,
      fromState,
      toState: this.#currentDfaState,
      fromNfaStates,
      toNfaStates: [...this.#currentNfaStates],
      validTransition,
      dead: this.#dead,
      accepted: this.isAccepted,
      consumed: this.#consumed,
    };
    this.#history.push(record);

    return {
      ...record,
      fromNfaStates: [...record.fromNfaStates],
      toNfaStates: [...record.toNfaStates],
    };
  }

  /**
   * Resets and runs a full exact-string simulation over inputString.
   */
  simulate(inputString) {
    this.#assertCompiled();
    if (typeof inputString !== 'string') {
      throw new TypeError('simulate(inputString) requires a string.');
    }

    this.reset();
    const steps = [];
    for (const ch of inputString) {
      steps.push(this.stepChar(ch));
    }

    return {
      pattern: this.#pattern,
      input: inputString,
      accepted: this.isAccepted,
      finalState: this.#currentDfaState,
      finalNfaStates: [...this.#currentNfaStates],
      dead: this.#dead,
      steps,
    };
  }

  /**
   * Returns the transition table for the compiled automaton ('dfa' by default, or 'nfa').
   */
  getTransitionTable(mode = 'dfa') {
    this.#assertCompiled();
    if (mode !== 'dfa' && mode !== 'nfa') {
      throw new RangeError("getTransitionTable(mode) mode must be 'dfa' or 'nfa'.");
    }

    if (mode === 'nfa') {
      const acceptSet = new Set(this.#nfa.acceptStates);
      const symbols = [EPSILON, ...this.#dfa.alphabet];
      const rows = this.#nfa.states.map((stateId) => {
        const transitions = {};
        for (const sym of symbols) {
          transitions[sym] = [];
        }
        for (const t of this.#nfa.transitions) {
          if (t.from === stateId) {
            transitions[t.symbol].push(t.to);
          }
        }
        return {
          state: stateId,
          isStart: stateId === this.#nfa.startState,
          isAccept: acceptSet.has(stateId),
          transitions,
        };
      });

      return {
        mode: 'nfa',
        epsilonSymbol: EPSILON,
        alphabet: [...this.#dfa.alphabet],
        startState: this.#nfa.startState,
        acceptStates: [...this.#nfa.acceptStates],
        states: [...this.#nfa.states],
        rows,
        transitions: this.#nfa.transitions.map((t) => ({ ...t })),
      };
    }

    const matrix = {};
    const rows = this.#dfa.states.map((stateObj) => {
      const transitions = {};
      for (const sym of this.#dfa.alphabet) {
        transitions[sym] = this.#dfa.transitionLookup.get(`${stateObj.id}\0${sym}`) ?? null;
      }
      matrix[stateObj.id] = { ...transitions };
      return {
        state: stateObj.id,
        isStart: stateObj.isStart,
        isAccept: stateObj.isAccept,
        nfaStates: [...stateObj.nfaStates],
        transitions,
      };
    });

    return {
      mode: 'dfa',
      alphabet: [...this.#dfa.alphabet],
      startState: this.#dfa.startState,
      acceptStates: [...this.#dfa.acceptStates],
      states: this.#dfa.states.map((s) => ({
        id: s.id,
        isStart: s.isStart,
        isAccept: s.isAccept,
        nfaStates: [...s.nfaStates],
      })),
      rows,
      matrix,
    };
  }
}

function formatSymbolLabel(symbol) {
  if (symbol === ' ') return '␣';
  if (symbol === '\n') return '\\n';
  if (symbol === '\t') return '\\t';
  if (symbol === '\r') return '\\r';
  return symbol;
}

function createSvgElement(tag, attrs = {}, text = '') {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  if (text !== '') {
    el.textContent = text;
  }
  return el;
}

/**
 * Computes clean layered/circular SVG coordinates for either DFA or Thompson NFA graphs.
 */
function computeNodePositions(states, startState, transitions, width, height) {
  const count = states.length;
  const positions = new Map();
  if (count === 0) return positions;
  if (count === 1) {
    positions.set(states[0], { x: width / 2, y: height / 2 });
    return positions;
  }

  // BFS layering from startState so left-to-right flow reads naturally
  const adj = new Map(states.map((s) => [s, []]));
  for (const t of transitions) {
    if (adj.has(t.from)) adj.get(t.from).push(t.to);
  }
  const layerOf = new Map([[startState, 0]]);
  const queue = [startState];
  while (queue.length > 0) {
    const curr = queue.shift();
    const nextLayer = layerOf.get(curr) + 1;
    for (const nxt of adj.get(curr) || []) {
      if (!layerOf.has(nxt)) {
        layerOf.set(nxt, nextLayer);
        queue.push(nxt);
      }
    }
  }
  for (const s of states) {
    if (!layerOf.has(s)) layerOf.set(s, 0);
  }

  const layers = new Map();
  for (const s of states) {
    const lvl = layerOf.get(s);
    if (!layers.has(lvl)) layers.set(lvl, []);
    layers.get(lvl).push(s);
  }

  const sortedLevels = [...layers.keys()].sort((a, b) => a - b);
  const padX = 92;
  const padY = 66;
  const usableW = Math.max(width - padX * 2, 120);
  const usableH = Math.max(height - padY * 2, 120);
  const maxCols = sortedLevels.length;

  sortedLevels.forEach((lvl, colIdx) => {
    const nodesInCol = layers.get(lvl);
    const x = maxCols === 1 ? width / 2 : padX + (colIdx / (maxCols - 1)) * usableW;
    nodesInCol.forEach((stateId, rowIdx) => {
      const y =
        nodesInCol.length === 1
          ? height / 2
          : padY + (rowIdx / (nodesInCol.length - 1)) * usableH;
      // Subtle vertical stagger for single-node columns so straight edges have room to breathe
      const stagger = nodesInCol.length === 1 && maxCols > 3 ? (colIdx % 2 === 0 ? -16 : 16) : 0;
      positions.set(stateId, { x, y: y + stagger });
    });
  });

  return positions;
}

function mountVisualizer(root) {
  const engine = new SaasLaunchpadAutomatonEngine();
  const el = (id) => root.querySelector(`#${id}`);

  const regexInput = el('regex-input');
  const testInput = el('test-input');
  const compileBtn = el('compile-btn');
  const stepBtn = el('step-btn');
  const runBtn = el('run-btn');
  const autoBtn = el('auto-btn');
  const resetBtn = el('reset-btn');
  const viewTabs = [...root.querySelectorAll('[data-view-mode]')];
  const presetBtns = [...root.querySelectorAll('[data-preset-pattern]')];

  const graphSvg = el('automaton-graph');
  const outcomeBanner = el('outcome-banner');
  const outcomeTitle = el('outcome-title');
  const outcomeDetail = el('outcome-detail');
  const compileError = el('compile-error');
  const tapeContainer = el('input-tape');
  const tableContainer = el('transition-table-wrap');
  const traceList = el('trace-list');
  const statsNfa = el('stat-nfa-states');
  const statsEpsilon = el('stat-epsilon-edges');
  const statsDfa = el('stat-dfa-states');
  const statsCurrent = el('stat-current-state');

  let viewMode = 'dfa';
  let cursorIndex = 0;
  let lastStep = null;
  let autoTimer = null;

  function stopAutoPlay() {
    if (autoTimer !== null) {
      window.clearInterval(autoTimer);
      autoTimer = null;
      autoBtn.textContent = 'Auto-Play';
      autoBtn.setAttribute('aria-pressed', 'false');
    }
  }

  function renderTape() {
    const candidate = testInput.value;
    tapeContainer.replaceChildren();
    if (candidate.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'fa-tape-empty';
      empty.textContent = 'ε (empty string — ready to evaluate)';
      tapeContainer.append(empty);
      return;
    }

    const chars = [...candidate];
    chars.forEach((ch, idx) => {
      const cell = document.createElement('span');
      cell.className = 'fa-tape-cell';
      if (idx < cursorIndex) {
        cell.classList.add('is-consumed');
      } else if (idx === cursorIndex) {
        cell.classList.add('is-next');
      }
      if (idx === cursorIndex - 1 && lastStep && !lastStep.validTransition) {
        cell.classList.add('is-rejected-char');
      }
      cell.textContent = formatSymbolLabel(ch);
      cell.title = `Index ${idx}: '${ch}'`;
      tapeContainer.append(cell);
    });
  }

  function renderOutcomeBanner() {
    if (!engine.isCompiled) return;
    const candidateChars = [...testInput.value];
    const finished = cursorIndex >= candidateChars.length;
    outcomeBanner.classList.remove('is-accepted', 'is-rejected', 'is-stepping', 'is-idle');

    if (engine.isDead) {
      outcomeBanner.classList.add('is-rejected');
      outcomeTitle.textContent = 'REJECTED (Sink / Trap State ∅)';
      outcomeDetail.textContent = lastStep
        ? `No transition for '${formatSymbolLabel(lastStep.char)}' from ${lastStep.fromState ?? '∅'}. Remaining input cannot be accepted.`
        : 'Input entered dead state.';
      return;
    }

    if (cursorIndex === 0 && !finished) {
      outcomeBanner.classList.add('is-idle');
      outcomeTitle.textContent = `READY AT START STATE (${engine.currentState})`;
      outcomeDetail.textContent = `Press "Step Char" or "Simulate Full String" to evaluate "${testInput.value}".`;
      return;
    }

    if (finished) {
      if (engine.isAccepted) {
        outcomeBanner.classList.add('is-accepted');
        outcomeTitle.textContent = `ACCEPTED at ${engine.currentState}`;
        outcomeDetail.textContent =
          candidateChars.length === 0
            ? `Empty string ε is accepted because start state ${engine.currentState} is an accepting state.`
            : `All ${candidateChars.length} character(s) consumed and halted in accepting state ${engine.currentState}.`;
      } else {
        outcomeBanner.classList.add('is-rejected');
        outcomeTitle.textContent = `REJECTED at ${engine.currentState}`;
        outcomeDetail.textContent =
          candidateChars.length === 0
            ? `Empty string ε is rejected because start state ${engine.currentState} is not accepting.`
            : `Input ended in non-accepting state ${engine.currentState}.`;
      }
      return;
    }

    outcomeBanner.classList.add('is-stepping');
    outcomeTitle.textContent = `STEPPING (${cursorIndex}/${candidateChars.length}) — Active: ${engine.currentState}`;
    outcomeDetail.textContent = `Active NFA closure: {${engine.currentNfaStates.join(', ')}}`;
  }

  function renderStats(summary) {
    statsNfa.textContent = String(summary.nfa.stateCount);
    statsEpsilon.textContent = String(summary.nfa.epsilonTransitionCount);
    statsDfa.textContent = String(summary.dfa.stateCount);
    if (engine.isDead) {
      statsCurrent.textContent = '∅ (Dead)';
    } else if (viewMode === 'nfa') {
      statsCurrent.textContent = `{${engine.currentNfaStates.join(', ')}}`;
    } else {
      statsCurrent.textContent = engine.currentState ?? '—';
    }
  }

  function renderTransitionTable() {
    if (!engine.isCompiled) return;
    const tableData = engine.getTransitionTable(viewMode);
    tableContainer.replaceChildren();

    const table = document.createElement('table');
    table.className = 'fa-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const stateTh = document.createElement('th');
    stateTh.textContent = viewMode === 'dfa' ? 'DFA State' : 'NFA State';
    headRow.append(stateTh);

    if (viewMode === 'dfa') {
      const subsetTh = document.createElement('th');
      subsetTh.textContent = 'NFA Subset';
      headRow.append(subsetTh);
    }

    const cols = viewMode === 'nfa' ? [EPSILON, ...tableData.alphabet] : tableData.alphabet;
    for (const sym of cols) {
      const th = document.createElement('th');
      th.textContent = formatSymbolLabel(sym);
      if (sym === EPSILON) th.classList.add('is-epsilon-col');
      headRow.append(th);
    }
    thead.append(headRow);
    table.append(thead);

    const tbody = document.createElement('tbody');
    const activeNfaSet = new Set(engine.currentNfaStates);

    for (const row of tableData.rows) {
      const tr = document.createElement('tr');
      const isActiveRow =
        viewMode === 'dfa'
          ? !engine.isDead && engine.currentState === row.state
          : activeNfaSet.has(row.state);

      if (isActiveRow) tr.classList.add('is-active-row');

      const stateTd = document.createElement('td');
      stateTd.className = 'fa-state-cell';
      const badges = [];
      if (row.isStart) badges.push('→');
      if (row.isAccept) badges.push('★');
      stateTd.textContent = `${badges.join('')} ${row.state}`.trim();
      tr.append(stateTd);

      if (viewMode === 'dfa') {
        const subsetTd = document.createElement('td');
        subsetTd.className = 'fa-subset-cell';
        subsetTd.textContent = `{${row.nfaStates.join(', ')}}`;
        tr.append(subsetTd);
      }

      for (const sym of cols) {
        const td = document.createElement('td');
        const target = row.transitions[sym];
        if (viewMode === 'dfa') {
          td.textContent = target ?? '∅';
          if (target === null) td.classList.add('is-empty-cell');
          if (
            lastStep &&
            lastStep.fromState === row.state &&
            lastStep.char === sym
          ) {
            td.classList.add(lastStep.validTransition ? 'is-traversed-cell' : 'is-dead-cell');
          }
        } else {
          td.textContent = target.length > 0 ? `{${target.join(', ')}}` : '—';
          if (target.length === 0) td.classList.add('is-empty-cell');
          if (sym === EPSILON && target.length > 0) td.classList.add('is-epsilon-cell');
        }
        tr.append(td);
      }
      tbody.append(tr);
    }

    table.append(tbody);
    tableContainer.append(table);
  }

  function renderGraph() {
    if (!engine.isCompiled) return;
    const tableData = engine.getTransitionTable(viewMode);
    const states = viewMode === 'dfa' ? tableData.states.map((s) => s.id) : tableData.states;
    const acceptSet = new Set(tableData.acceptStates);
    const startState = tableData.startState;

    // Group parallel transitions between same (from, to) pair to avoid overlapping labels
    const rawTransitions =
      viewMode === 'dfa'
        ? engine.getAutomataSummary().dfa.transitions
        : tableData.transitions;

    const groupedEdges = new Map();
    for (const t of rawTransitions) {
      const key = `${t.from}\0${t.to}`;
      if (!groupedEdges.has(key)) {
        groupedEdges.set(key, { from: t.from, to: t.to, symbols: [] });
      }
      groupedEdges.get(key).symbols.push(t.symbol);
    }

    const width = Math.max(820, Math.min(1400, states.length * 135));
    const height = Math.max(420, states.length > 10 ? 500 : 420);
    graphSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    graphSvg.replaceChildren();

    const defs = createSvgElement('defs');
    const makeMarker = (id, color) => {
      const m = createSvgElement('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: 9,
        refY: 5,
        markerWidth: 7,
        markerHeight: 7,
        orient: 'auto-start-reverse',
      });
      m.append(createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: color }));
      return m;
    };
    defs.append(
      makeMarker('fa-arrow-default', '#64748b'),
      makeMarker('fa-arrow-epsilon', '#a78bfa'),
      makeMarker('fa-arrow-active', '#06b6d4')
    );
    graphSvg.append(defs);

    const positions = computeNodePositions(states, startState, rawTransitions, width, height);
    const radius = states.length > 10 ? 22 : 26;

    // Draw incoming start arrow
    const startPos = positions.get(startState);
    if (startPos) {
      graphSvg.append(
        createSvgElement('path', {
          d: `M ${startPos.x - radius - 34} ${startPos.y} L ${startPos.x - radius - 3} ${startPos.y}`,
          class: 'fa-start-arrow',
          'marker-end': 'url(#fa-arrow-active)',
        })
      );
    }

    // Draw edges
    const edgesLayer = createSvgElement('g', { class: 'fa-edges-layer' });
    for (const edge of groupedEdges.values()) {
      const a = positions.get(edge.from);
      const b = positions.get(edge.to);
      if (!a || !b) continue;

      const hasReverse = groupedEdges.has(`${edge.to}\0${edge.from}`) && edge.from !== edge.to;
      const isEpsilonOnly = edge.symbols.every((s) => s === EPSILON);
      const isActiveEdge =
        viewMode === 'dfa' &&
        lastStep &&
        lastStep.validTransition &&
        lastStep.fromState === edge.from &&
        lastStep.toState === edge.to &&
        edge.symbols.includes(lastStep.char);

      const labelText = edge.symbols.map(formatSymbolLabel).join(', ');
      let d;
      let lx;
      let ly;

      if (edge.from === edge.to) {
        const loopHeight = radius + 44;
        d = `M ${a.x - radius * 0.55} ${a.y - radius * 0.82} C ${a.x - radius * 1.4} ${a.y - loopHeight}, ${a.x + radius * 1.4} ${a.y - loopHeight}, ${a.x + radius * 0.55} ${a.y - radius * 0.88}`;
        lx = a.x;
        ly = a.y - loopHeight + 8;
      } else {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;
        const curveOffset = hasReverse ? 34 : 12;
        const cx = (a.x + b.x) / 2 - uy * curveOffset;
        const cy = (a.y + b.y) / 2 + ux * curveOffset;

        const sx = a.x + ((cx - a.x) / Math.hypot(cx - a.x, cy - a.y)) * radius;
        const sy = a.y + ((cy - a.y) / Math.hypot(cx - a.x, cy - a.y)) * radius;
        const ex = b.x + ((cx - b.x) / Math.hypot(cx - b.x, cy - b.y)) * (radius + 4);
        const ey = b.y + ((cy - b.y) / Math.hypot(cx - b.x, cy - b.y)) * (radius + 4);

        d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
        lx = 0.25 * sx + 0.5 * cx + 0.25 * ex;
        ly = 0.25 * sy + 0.5 * cy + 0.25 * ey - 6;
      }

      const pathClasses = ['fa-edge'];
      if (isEpsilonOnly) pathClasses.push('is-epsilon');
      if (isActiveEdge) pathClasses.push('is-active');

      const markerId = isActiveEdge
        ? 'url(#fa-arrow-active)'
        : isEpsilonOnly
          ? 'url(#fa-arrow-epsilon)'
          : 'url(#fa-arrow-default)';

      edgesLayer.append(
        createSvgElement('path', {
          d,
          class: pathClasses.join(' '),
          'marker-end': markerId,
        })
      );

      edgesLayer.append(
        createSvgElement(
          'text',
          {
            x: lx.toFixed(1),
            y: ly.toFixed(1),
            class: `fa-edge-label${isEpsilonOnly ? ' is-epsilon' : ''}${isActiveEdge ? ' is-active' : ''}`,
          },
          labelText
        )
      );
    }
    graphSvg.append(edgesLayer);

    // Draw nodes
    const activeNfaSet = new Set(engine.currentNfaStates);
    const nodesLayer = createSvgElement('g', { class: 'fa-nodes-layer' });

    for (const stateId of states) {
      const pos = positions.get(stateId);
      const isAccept = acceptSet.has(stateId);
      const isActive =
        viewMode === 'dfa'
          ? !engine.isDead && engine.currentState === stateId
          : activeNfaSet.has(stateId);

      const nodeGroup = createSvgElement('g', {
        class: [
          'fa-node',
          stateId === startState ? 'is-start' : '',
          isAccept ? 'is-accept' : '',
          isActive ? 'is-active' : '',
        ]
          .filter(Boolean)
          .join(' '),
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
      });

      if (isActive) {
        nodeGroup.append(
          createSvgElement('circle', {
            r: radius + 7,
            class: 'fa-node-pulse',
          })
        );
      }

      nodeGroup.append(
        createSvgElement('circle', {
          r: radius,
          class: 'fa-node-circle',
        })
      );

      if (isAccept) {
        nodeGroup.append(
          createSvgElement('circle', {
            r: radius - 5,
            class: 'fa-node-accept-ring',
          })
        );
      }

      nodeGroup.append(
        createSvgElement('text', { dy: '0.35em', class: 'fa-node-label' }, stateId)
      );

      nodesLayer.append(nodeGroup);
    }
    graphSvg.append(nodesLayer);
  }

  function renderTrace() {
    traceList.replaceChildren();
    const steps = engine.history;
    if (steps.length === 0) {
      const li = document.createElement('li');
      li.className = 'fa-trace-empty';
      li.textContent = 'No character steps executed yet.';
      traceList.append(li);
      return;
    }

    for (const step of [...steps].reverse()) {
      const li = document.createElement('li');
      li.className = `fa-trace-item ${step.validTransition ? 'is-valid' : 'is-dead'}`;
      const fromLabel = step.fromState ?? '∅';
      const toLabel = step.toState ?? '∅ (Sink)';
      li.textContent = `#${step.stepIndex + 1} '${formatSymbolLabel(step.char)}': ${fromLabel} → ${toLabel} | NFA {${step.toNfaStates.join(', ') || '∅'}}`;
      traceList.append(li);
    }
  }

  function renderAll() {
    if (!engine.isCompiled) return;
    const summary = engine.getAutomataSummary();
    renderStats(summary);
    renderOutcomeBanner();
    renderTape();
    renderGraph();
    renderTransitionTable();
    renderTrace();
    const chars = [...testInput.value];
    stepBtn.disabled = cursorIndex >= chars.length;
  }

  function compileCurrentPattern() {
    stopAutoPlay();
    compileError.hidden = true;
    compileError.textContent = '';
    try {
      engine.compileRegex(regexInput.value);
      cursorIndex = 0;
      lastStep = null;
      renderAll();
    } catch (err) {
      compileError.hidden = false;
      compileError.textContent = err.message;
    }
  }

  function resetSimulation() {
    stopAutoPlay();
    if (!engine.isCompiled) return;
    engine.reset();
    cursorIndex = 0;
    lastStep = null;
    renderAll();
  }

  function stepOnce() {
    if (!engine.isCompiled) return false;
    const chars = [...testInput.value];
    if (cursorIndex >= chars.length) {
      stopAutoPlay();
      renderAll();
      return false;
    }
    lastStep = engine.stepChar(chars[cursorIndex]);
    cursorIndex += 1;
    renderAll();
    if (cursorIndex >= chars.length) {
      stopAutoPlay();
    }
    return true;
  }

  function simulateAll() {
    stopAutoPlay();
    if (!engine.isCompiled) return;
    const result = engine.simulate(testInput.value);
    cursorIndex = [...testInput.value].length;
    lastStep = result.steps.length > 0 ? result.steps[result.steps.length - 1] : null;
    renderAll();
  }

  compileBtn.addEventListener('click', compileCurrentPattern);
  regexInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      compileCurrentPattern();
    }
  });
  testInput.addEventListener('input', resetSimulation);
  stepBtn.addEventListener('click', stepOnce);
  runBtn.addEventListener('click', simulateAll);
  resetBtn.addEventListener('click', resetSimulation);

  autoBtn.addEventListener('click', () => {
    if (autoTimer !== null) {
      stopAutoPlay();
      return;
    }
    const chars = [...testInput.value];
    if (cursorIndex >= chars.length) {
      resetSimulation();
    }
    autoBtn.textContent = 'Pause';
    autoBtn.setAttribute('aria-pressed', 'true');
    autoTimer = window.setInterval(() => {
      if (!stepOnce()) stopAutoPlay();
    }, 650);
  });

  viewTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      viewMode = tab.dataset.viewMode;
      viewTabs.forEach((t) => t.setAttribute('aria-pressed', String(t === tab)));
      renderAll();
    });
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      regexInput.value = btn.dataset.presetPattern;
      if (btn.dataset.presetTest !== undefined) {
        testInput.value = btn.dataset.presetTest;
      }
      compileCurrentPattern();
    });
  });

  compileCurrentPattern();
}

if (typeof document !== 'undefined') {
  const boot = () => {
    const root = document.querySelector('[data-saas-automaton]');
    if (root) mountVisualizer(root);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}

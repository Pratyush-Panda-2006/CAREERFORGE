/**
 * METASPACE // VR Metaverse Hub — Regex-to-NFA/DFA State Machine Compiler & Visualizer
 *
 * Implements:
 *  1. Recursive-descent formal regular expression parser -> AST
 *  2. Thompson's construction (AST -> Epsilon-NFA)
 *  3. Powerset subset construction (Epsilon-NFA -> DFA)
 *  4. Character-by-character step execution & full-string simulation
 *  5. Interactive SVG state diagram, transition table, and step debugger UI
 */

export const EPSILON = 'ε';

const SVG_NS = 'http://www.w3.org/2000/svg';
const META_CHARS = new Set(['|', '*', '+', '?', '(', ')', '[', ']', '\\']);

/**
 * Formal Regex Compiler and Finite State Automaton Simulation Engine.
 */
export class VrMetaverseHubAutomatonEngine {
  /**
   * @param {string|null} [pattern=null] - Optional regular expression to compile on creation.
   */
  constructor(pattern = null) {
    this.pattern = null;
    this.ast = null;
    this.alphabet = [];
    this.nfa = null;
    this.dfa = null;

    this.currentState = null;
    this.activeNfaStates = [];
    this.isDead = false;
    this.accepted = false;
    this.stepIndex = 0;
    this.consumedInput = '';
    this.trace = [];

    if (pattern !== null && pattern !== undefined) {
      this.compileRegex(pattern);
    }
  }

  /**
   * Compile a regular expression into an Epsilon-NFA (Thompson's construction)
   * and determinize it into a DFA (Powerset subset construction).
   *
   * Supported syntax:
   *  - Literals & escaped operators (\*, \+, \?, \|, \(, \), \\, \[, \], \ε)
   *  - Empty pattern ("") or explicit epsilon ("ε") or empty group ("()")
   *  - Concatenation (ab), Alternation/Union (a|b)
   *  - Kleene star (a*), Kleene plus (a+), Optional (a?)
   *  - Grouping ((a|b)*)
   *  - Character classes ([a-z], [0-9], [abc])
   *
   * @param {string} pattern
   * @returns {object} Compilation summary including NFA, DFA, and transition table
   */
  compileRegex(pattern) {
    if (typeof pattern !== 'string') {
      throw new TypeError('Regular expression pattern must be a string.');
    }

    const ast = this._parseRegex(pattern);
    const nfa = this._buildThompsonNFA(ast);
    const alphabet = this._extractAlphabet(nfa);
    const dfa = this._buildPowersetDFA(nfa, alphabet);

    this.pattern = pattern;
    this.ast = ast;
    this.nfa = nfa;
    this.alphabet = alphabet;
    this.dfa = dfa;

    this.resetSimulation();

    return {
      pattern: this.pattern,
      alphabet: [...this.alphabet],
      nfa: this.nfa,
      dfa: this.dfa,
      startState: this.dfa.startState,
      acceptingStates: [...this.dfa.acceptingStates],
      transitionTable: this.getTransitionTable()
    };
  }

  /**
   * Reset the runtime simulation state to the DFA start state.
   *
   * @returns {object} Initial runtime snapshot
   */
  resetSimulation() {
    this._ensureCompiled();

    const startStateObj = this.dfa.stateMap.get(this.dfa.startState);
    this.currentState = this.dfa.startState;
    this.activeNfaStates = [...startStateObj.nfaStates];
    this.isDead = false;
    this.accepted = startStateObj.isAccepting;
    this.stepIndex = 0;
    this.consumedInput = '';
    this.trace = [];

    return this.getSnapshot();
  }

  /**
   * Advance the automaton by consuming exactly one input character.
   *
   * @param {string} char - Single character to consume
   * @returns {object} Step transition outcome and updated simulation state
   */
  stepChar(char) {
    this._ensureCompiled();

    if (typeof char !== 'string' || char.length !== 1) {
      throw new TypeError('stepChar(char) requires a single-character string.');
    }

    const fromState = this.currentState;
    this.stepIndex += 1;
    this.consumedInput += char;

    if (this.isDead || fromState === null) {
      this.isDead = true;
      this.accepted = false;
      this.currentState = null;
      this.activeNfaStates = [];

      const deadStep = {
        step: this.stepIndex,
        char,
        fromState: fromState ?? 'DEAD',
        toState: null,
        isDead: true,
        isAccepting: false,
        activeNfaStates: []
      };
      this.trace.push(deadStep);
      return deadStep;
    }

    const stateObj = this.dfa.stateMap.get(fromState);
    const nextState = stateObj && Object.hasOwn(stateObj.transitions, char)
      ? stateObj.transitions[char]
      : null;

    if (!nextState) {
      this.isDead = true;
      this.accepted = false;
      this.currentState = null;
      this.activeNfaStates = [];

      const rejectStep = {
        step: this.stepIndex,
        char,
        fromState,
        toState: null,
        isDead: true,
        isAccepting: false,
        activeNfaStates: []
      };
      this.trace.push(rejectStep);
      return rejectStep;
    }

    const nextObj = this.dfa.stateMap.get(nextState);
    this.currentState = nextState;
    this.activeNfaStates = [...nextObj.nfaStates];
    this.isDead = false;
    this.accepted = nextObj.isAccepting;

    const okStep = {
      step: this.stepIndex,
      char,
      fromState,
      toState: nextState,
      isDead: false,
      isAccepting: this.accepted,
      activeNfaStates: [...this.activeNfaStates]
    };
    this.trace.push(okStep);
    return okStep;
  }

  /**
   * Reset and run full-string exact matching simulation over inputString.
   *
   * @param {string} inputString
   * @returns {object} Full simulation report including accepted verdict and step trace
   */
  simulate(inputString) {
    this._ensureCompiled();

    if (typeof inputString !== 'string') {
      throw new TypeError('simulate(inputString) requires a string.');
    }

    this.resetSimulation();

    for (const ch of inputString) {
      this.stepChar(ch);
    }

    return {
      pattern: this.pattern,
      input: inputString,
      accepted: !this.isDead && this.accepted,
      isDead: this.isDead,
      finalState: this.currentState,
      activeNfaStates: [...this.activeNfaStates],
      steps: this.trace.map((entry) => ({
        ...entry,
        activeNfaStates: [...entry.activeNfaStates]
      })),
      transitionTable: this.getTransitionTable()
    };
  }

  /**
   * Return the compiled DFA transition table δ(q, a).
   *
   * @returns {object}
   */
  getTransitionTable() {
    this._ensureCompiled();

    return {
      startState: this.dfa.startState,
      acceptingStates: [...this.dfa.acceptingStates],
      alphabet: [...this.alphabet],
      states: this.dfa.states.map((s) => s.id),
      rows: this.dfa.states.map((state) => ({
        state: state.id,
        isStart: state.id === this.dfa.startState,
        isAccepting: state.isAccepting,
        nfaStates: [...state.nfaStates],
        transitions: { ...state.transitions }
      }))
    };
  }

  /**
   * Return a copy of the current runtime snapshot.
   *
   * @returns {object}
   */
  getSnapshot() {
    this._ensureCompiled();

    return {
      pattern: this.pattern,
      currentState: this.currentState,
      activeNfaStates: [...this.activeNfaStates],
      isDead: this.isDead,
      isAccepting: !this.isDead && this.accepted,
      stepIndex: this.stepIndex,
      consumedInput: this.consumedInput
    };
  }

  /**
   * Compute the epsilon-closure ε-closure(S) of a set of NFA state IDs.
   *
   * @param {number[]|Iterable<number>} stateIds
   * @returns {number[]} Sorted array of reachable NFA state IDs
   */
  epsilonClosure(stateIds) {
    this._ensureCompiled();
    return this._computeEpsilonClosure(this.nfa, stateIds);
  }

  /**
   * Compute NFA move(S, symbol) without epsilon-closure.
   *
   * @param {number[]|Iterable<number>} stateIds
   * @param {string} symbol
   * @returns {number[]} Sorted array of target NFA state IDs
   */
  move(stateIds, symbol) {
    this._ensureCompiled();
    return this._computeMove(this.nfa, stateIds, symbol);
  }

  /* ------------------------------------------------------------------------ */
  /*  1. Recursive-Descent Formal Regex Parser                                */
  /* ------------------------------------------------------------------------ */

  _parseRegex(pattern) {
    const state = { src: pattern, pos: 0 };
    if (pattern.length === 0) {
      return { type: 'epsilon' };
    }

    const ast = this._parseUnion(state);
    if (state.pos < state.src.length) {
      throw new SyntaxError(
        `Unexpected token "${state.src[state.pos]}" at index ${state.pos}.`
      );
    }
    return ast;
  }

  _parseUnion(state) {
    const branches = [this._parseConcat(state)];
    while (state.pos < state.src.length && state.src[state.pos] === '|') {
      state.pos += 1;
      branches.push(this._parseConcat(state));
    }
    if (branches.length === 1) {
      return branches[0];
    }
    return branches.reduce((left, right) => ({ type: 'union', left, right }));
  }

  _parseConcat(state) {
    const parts = [];
    while (state.pos < state.src.length) {
      const ch = state.src[state.pos];
      if (ch === ')' || ch === '|') {
        break;
      }
      parts.push(this._parseQuantified(state));
    }

    if (parts.length === 0) {
      return { type: 'epsilon' };
    }
    if (parts.length === 1) {
      return parts[0];
    }
    return parts.reduce((left, right) => ({ type: 'concat', left, right }));
  }

  _parseQuantified(state) {
    let node = this._parseAtom(state);

    while (state.pos < state.src.length) {
      const op = state.src[state.pos];
      if (op === '*') {
        state.pos += 1;
        node = { type: 'star', expr: node };
      } else if (op === '+') {
        state.pos += 1;
        node = { type: 'plus', expr: node };
      } else if (op === '?') {
        state.pos += 1;
        node = { type: 'optional', expr: node };
      } else {
        break;
      }
    }

    return node;
  }

  _parseAtom(state) {
    const ch = state.src[state.pos];

    if (ch === '*' || ch === '+' || ch === '?') {
      throw new SyntaxError(
        `Quantifier "${ch}" at index ${state.pos} has no preceding expression.`
      );
    }

    if (ch === ']') {
      throw new SyntaxError(`Unmatched "]" at index ${state.pos}.`);
    }

    if (ch === '(') {
      const openPos = state.pos;
      state.pos += 1;
      const inner = this._parseUnion(state);
      if (state.pos >= state.src.length || state.src[state.pos] !== ')') {
        throw new SyntaxError(`Unclosed "(" opened at index ${openPos}.`);
      }
      state.pos += 1;
      return inner;
    }

    if (ch === '[') {
      return this._parseCharClass(state);
    }

    if (ch === '\\') {
      state.pos += 1;
      if (state.pos >= state.src.length) {
        throw new SyntaxError('Trailing escape "\\" at end of pattern.');
      }
      const escaped = state.src[state.pos];
      state.pos += 1;
      return { type: 'literal', value: escaped };
    }

    state.pos += 1;
    if (ch === EPSILON) {
      return { type: 'epsilon' };
    }
    if (META_CHARS.has(ch)) {
      throw new SyntaxError(`Unexpected metacharacter "${ch}" at index ${state.pos - 1}.`);
    }
    return { type: 'literal', value: ch };
  }

  _parseCharClass(state) {
    const startIdx = state.pos;
    state.pos += 1; // skip '['

    const chars = [];
    const seen = new Set();

    const addChar = (c) => {
      if (!seen.has(c)) {
        seen.add(c);
        chars.push(c);
      }
    };

    const readClassChar = () => {
      if (state.pos >= state.src.length) {
        throw new SyntaxError(`Unclosed character class "[" at index ${startIdx}.`);
      }
      const c = state.src[state.pos];
      if (c === '\\') {
        state.pos += 1;
        if (state.pos >= state.src.length) {
          throw new SyntaxError(`Trailing escape inside character class at index ${state.pos - 1}.`);
        }
        const esc = state.src[state.pos];
        state.pos += 1;
        return esc;
      }
      state.pos += 1;
      return c;
    };

    while (state.pos < state.src.length && state.src[state.pos] !== ']') {
      const first = readClassChar();
      if (
        state.pos + 1 < state.src.length &&
        state.src[state.pos] === '-' &&
        state.src[state.pos + 1] !== ']'
      ) {
        state.pos += 1; // consume '-'
        const last = readClassChar();
        const fromCode = first.charCodeAt(0);
        const toCode = last.charCodeAt(0);
        if (fromCode > toCode) {
          throw new SyntaxError(
            `Invalid character class range "${first}-${last}" at index ${startIdx}.`
          );
        }
        for (let code = fromCode; code <= toCode; code += 1) {
          addChar(String.fromCharCode(code));
        }
      } else {
        addChar(first);
      }
    }

    if (state.pos >= state.src.length || state.src[state.pos] !== ']') {
      throw new SyntaxError(`Unclosed character class "[" at index ${startIdx}.`);
    }
    state.pos += 1; // consume ']'

    if (chars.length === 0) {
      throw new SyntaxError(`Empty character class "[]" at index ${startIdx}.`);
    }

    return { type: 'charClass', chars };
  }

  /* ------------------------------------------------------------------------ */
  /*  2. Thompson's Construction (AST -> Epsilon-NFA)                         */
  /* ------------------------------------------------------------------------ */

  _buildThompsonNFA(ast) {
    let nextStateId = 0;
    const states = new Set();
    const transitions = [];
    const epsilonAdj = new Map();
    const symbolAdj = new Map();

    const newState = () => {
      const id = nextStateId;
      nextStateId += 1;
      states.add(id);
      return id;
    };

    const addTransition = (from, to, symbol, isEpsilon) => {
      transitions.push({ from, to, symbol, isEpsilon });
      if (isEpsilon) {
        if (!epsilonAdj.has(from)) epsilonAdj.set(from, []);
        epsilonAdj.get(from).push(to);
      } else {
        if (!symbolAdj.has(from)) symbolAdj.set(from, new Map());
        const map = symbolAdj.get(from);
        if (!map.has(symbol)) map.set(symbol, []);
        map.get(symbol).push(to);
      }
    };

    const compileNode = (node) => {
      switch (node.type) {
        case 'epsilon': {
          const start = newState();
          const accept = newState();
          addTransition(start, accept, EPSILON, true);
          return { start, accept };
        }

        case 'literal': {
          const start = newState();
          const accept = newState();
          addTransition(start, accept, node.value, false);
          return { start, accept };
        }

        case 'charClass': {
          const start = newState();
          const accept = newState();
          for (const ch of node.chars) {
            const branchStart = newState();
            const branchAccept = newState();
            addTransition(start, branchStart, EPSILON, true);
            addTransition(branchStart, branchAccept, ch, false);
            addTransition(branchAccept, accept, EPSILON, true);
          }
          return { start, accept };
        }

        case 'concat': {
          const left = compileNode(node.left);
          const right = compileNode(node.right);
          addTransition(left.accept, right.start, EPSILON, true);
          return { start: left.start, accept: right.accept };
        }

        case 'union': {
          const start = newState();
          const accept = newState();
          const left = compileNode(node.left);
          const right = compileNode(node.right);
          addTransition(start, left.start, EPSILON, true);
          addTransition(start, right.start, EPSILON, true);
          addTransition(left.accept, accept, EPSILON, true);
          addTransition(right.accept, accept, EPSILON, true);
          return { start, accept };
        }

        case 'star': {
          const start = newState();
          const accept = newState();
          const inner = compileNode(node.expr);
          addTransition(start, inner.start, EPSILON, true);
          addTransition(start, accept, EPSILON, true);
          addTransition(inner.accept, inner.start, EPSILON, true);
          addTransition(inner.accept, accept, EPSILON, true);
          return { start, accept };
        }

        case 'plus': {
          const start = newState();
          const accept = newState();
          const inner = compileNode(node.expr);
          addTransition(start, inner.start, EPSILON, true);
          addTransition(inner.accept, inner.start, EPSILON, true);
          addTransition(inner.accept, accept, EPSILON, true);
          return { start, accept };
        }

        case 'optional': {
          const start = newState();
          const accept = newState();
          const inner = compileNode(node.expr);
          addTransition(start, inner.start, EPSILON, true);
          addTransition(start, accept, EPSILON, true);
          addTransition(inner.accept, accept, EPSILON, true);
          return { start, accept };
        }

        default:
          throw new Error(`Unsupported AST node type: ${node.type}`);
      }
    };

    const fragment = compileNode(ast);
    return {
      startState: fragment.start,
      acceptState: fragment.accept,
      states: Array.from(states).sort((a, b) => a - b),
      transitions,
      epsilonAdj,
      symbolAdj
    };
  }

  _extractAlphabet(nfa) {
    const symbols = new Set();
    for (const t of nfa.transitions) {
      if (!t.isEpsilon) {
        symbols.add(t.symbol);
      }
    }
    return Array.from(symbols).sort();
  }

  /* ------------------------------------------------------------------------ */
  /*  3. Powerset Subset Construction (Epsilon-NFA -> DFA)                    */
  /* ------------------------------------------------------------------------ */

  _computeEpsilonClosure(nfa, stateIds) {
    const visited = new Set();
    const stack = [];

    for (const id of stateIds) {
      if (!visited.has(id)) {
        visited.add(id);
        stack.push(id);
      }
    }

    while (stack.length > 0) {
      const current = stack.pop();
      const targets = nfa.epsilonAdj.get(current) || [];
      for (const next of targets) {
        if (!visited.has(next)) {
          visited.add(next);
          stack.push(next);
        }
      }
    }

    return Array.from(visited).sort((a, b) => a - b);
  }

  _computeMove(nfa, stateIds, symbol) {
    const targets = new Set();
    for (const id of stateIds) {
      const bySymbol = nfa.symbolAdj.get(id);
      if (!bySymbol) continue;
      const dests = bySymbol.get(symbol);
      if (!dests) continue;
      for (const d of dests) {
        targets.add(d);
      }
    }
    return Array.from(targets).sort((a, b) => a - b);
  }

  _buildPowersetDFA(nfa, alphabet) {
    const startClosure = this._computeEpsilonClosure(nfa, [nfa.startState]);
    const keyOf = (arr) => arr.join(',');

    const keyToState = new Map();
    const stateMap = new Map();
    const states = [];
    const transitions = [];
    const queue = [];

    const createDfaState = (nfaSubset) => {
      const key = keyOf(nfaSubset);
      if (keyToState.has(key)) {
        return keyToState.get(key);
      }
      const id = `q${states.length}`;
      const stateObj = {
        id,
        key,
        nfaStates: [...nfaSubset],
        isStart: states.length === 0,
        isAccepting: nfaSubset.includes(nfa.acceptState),
        transitions: {}
      };
      keyToState.set(key, stateObj);
      stateMap.set(id, stateObj);
      states.push(stateObj);
      queue.push(stateObj);
      return stateObj;
    };

    const startDfa = createDfaState(startClosure);

    while (queue.length > 0) {
      const current = queue.shift();
      for (const symbol of alphabet) {
        const moveSet = this._computeMove(nfa, current.nfaStates, symbol);
        if (moveSet.length === 0) {
          current.transitions[symbol] = null;
          continue;
        }
        const closureSet = this._computeEpsilonClosure(nfa, moveSet);
        const target = createDfaState(closureSet);
        current.transitions[symbol] = target.id;
        transitions.push({
          from: current.id,
          to: target.id,
          symbol,
          isEpsilon: false
        });
      }
    }

    return {
      startState: startDfa.id,
      acceptingStates: states.filter((s) => s.isAccepting).map((s) => s.id),
      states,
      stateMap,
      transitions
    };
  }

  _ensureCompiled() {
    if (!this.dfa || !this.nfa) {
      throw new Error('No regular expression compiled. Call compileRegex(pattern) first.');
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  4. Interactive SVG Graph & Debugger UI Controller (Browser Only)          */
/* -------------------------------------------------------------------------- */

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, String(val));
  }
  return el;
}

function computeLayeredLayout(nodes, edges, startId) {
  const adj = new Map();
  for (const id of nodes) adj.set(id, []);
  for (const edge of edges) {
    if (adj.has(edge.from) && edge.from !== edge.to) {
      adj.get(edge.from).push(edge.to);
    }
  }

  const layers = new Map();
  const queue = [];
  if (adj.has(startId)) {
    layers.set(startId, 0);
    queue.push(startId);
  }

  while (queue.length > 0) {
    const curr = queue.shift();
    const depth = layers.get(curr);
    for (const next of adj.get(curr) || []) {
      if (!layers.has(next)) {
        layers.set(next, depth + 1);
        queue.push(next);
      }
    }
  }

  let maxLayer = 0;
  for (const depth of layers.values()) {
    if (depth > maxLayer) maxLayer = depth;
  }
  for (const id of nodes) {
    if (!layers.has(id)) {
      maxLayer += 1;
      layers.set(id, maxLayer);
    }
  }

  const columns = new Map();
  for (const id of nodes) {
    const col = layers.get(id);
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col).push(id);
  }

  const colCount = Math.max(1, columns.size);
  const maxRows = Math.max(1, ...Array.from(columns.values(), (c) => c.length));

  const xGap = colCount > 7 ? 132 : 168;
  const yGap = maxRows > 4 ? 105 : 130;
  const padX = 115;
  const padY = 85;

  const width = Math.max(760, padX * 2 + (colCount - 1) * xGap);
  const height = Math.max(320, padY * 2 + (maxRows - 1) * yGap);
  const positions = new Map();

  const sortedCols = Array.from(columns.keys()).sort((a, b) => a - b);
  sortedCols.forEach((colKey, colIdx) => {
    const group = columns.get(colKey);
    const totalHeight = (group.length - 1) * yGap;
    const startY = (height - totalHeight) / 2;
    group.forEach((nodeId, rowIdx) => {
      positions.set(nodeId, {
        x: padX + colIdx * xGap,
        y: startY + rowIdx * yGap
      });
    });
  });

  return { width, height, positions };
}

function buildSvgMarkerDefs() {
  const defs = createSvgElement('defs');

  const markerSpecs = [
    { id: 'arrow-default', color: '#64748b' },
    { id: 'arrow-active', color: '#38bdf8' },
    { id: 'arrow-epsilon', color: '#a855f7' },
    { id: 'arrow-start', color: '#818cf8' }
  ];

  for (const spec of markerSpecs) {
    const marker = createSvgElement('marker', {
      id: spec.id,
      viewBox: '0 0 10 10',
      refX: '8.5',
      refY: '5',
      markerWidth: '6.5',
      markerHeight: '6.5',
      orient: 'auto-start-reverse'
    });
    const path = createSvgElement('path', {
      d: 'M 0 1.5 L 9 5 L 0 8.5 z',
      fill: spec.color
    });
    marker.appendChild(path);
    defs.appendChild(marker);
  }

  return defs;
}

function groupParallelEdges(transitions) {
  const grouped = new Map();
  for (const t of transitions) {
    const key = `${t.from}-->${t.to}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        from: t.from,
        to: t.to,
        labels: [],
        hasEpsilon: false
      });
    }
    const bucket = grouped.get(key);
    if (!bucket.labels.includes(t.symbol)) {
      bucket.labels.push(t.symbol);
    }
    if (t.isEpsilon) {
      bucket.hasEpsilon = true;
    }
  }
  return Array.from(grouped.values());
}

/**
 * Mount the interactive regex-to-NFA/DFA visualizer onto the DOM.
 *
 * @param {Document} doc
 * @returns {object|null} Controller handle for testing or external control
 */
export function mountAutomatonVisualizer(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return null;

  const regexInput = doc.getElementById('regex-input');
  const testInput = doc.getElementById('test-string-input');
  const compileBtn = doc.getElementById('compile-btn');
  const stepBtn = doc.getElementById('step-btn');
  const runBtn = doc.getElementById('run-btn');
  const autoplayBtn = doc.getElementById('autoplay-btn');
  const resetBtn = doc.getElementById('reset-btn');
  const modeDfaBtn = doc.getElementById('mode-dfa-btn');
  const modeNfaBtn = doc.getElementById('mode-nfa-btn');
  const svgEl = doc.getElementById('automaton-svg');
  const tapeEl = doc.getElementById('input-tape');
  const tableWrapEl = doc.getElementById('transition-table-wrap');
  const traceLogEl = doc.getElementById('trace-log');
  const bannerEl = doc.getElementById('outcome-banner');
  const bannerTitleEl = doc.getElementById('outcome-title');
  const bannerDetailEl = doc.getElementById('outcome-detail');
  const statStatesEl = doc.getElementById('stat-states');
  const statNfaStatesEl = doc.getElementById('stat-nfa-states');
  const statAlphabetEl = doc.getElementById('stat-alphabet');
  const statActiveEl = doc.getElementById('stat-active');
  const presetBtns = doc.querySelectorAll('[data-preset-regex]');

  if (!regexInput || !testInput || !svgEl) {
    return null;
  }

  const engine = new VrMetaverseHubAutomatonEngine();
  let viewMode = 'dfa';
  let lastStepEdge = null;
  let autoplayTimer = null;
  let compileError = null;

  const stopAutoplay = () => {
    if (autoplayTimer !== null) {
      clearInterval(autoplayTimer);
      autoplayTimer = null;
      if (autoplayBtn) {
        autoplayBtn.textContent = 'Auto Play';
        autoplayBtn.classList.remove('btn--active-play');
      }
    }
  };

  const setBanner = (variant, title, detail) => {
    if (!bannerEl || !bannerTitleEl || !bannerDetailEl) return;
    bannerEl.className = `outcome-banner outcome-banner--${variant}`;
    bannerTitleEl.textContent = title;
    bannerDetailEl.textContent = detail;
  };

  const renderTape = () => {
    if (!tapeEl) return;
    tapeEl.innerHTML = '';

    const candidate = testInput.value;
    if (candidate.length === 0) {
      const emptyCell = doc.createElement('span');
      emptyCell.className = 'tape-cell tape-cell--epsilon';
      emptyCell.textContent = `${EPSILON} (empty string)`;
      tapeEl.appendChild(emptyCell);
      return;
    }

    const cursor = engine.stepIndex;
    Array.from(candidate).forEach((ch, idx) => {
      const cell = doc.createElement('span');
      cell.className = 'tape-cell';
      if (idx < cursor) {
        const stepEntry = engine.trace[idx];
        cell.classList.add(stepEntry && stepEntry.isDead ? 'tape-cell--rejected' : 'tape-cell--consumed');
      } else if (idx === cursor && !engine.isDead) {
        cell.classList.add('tape-cell--next');
      }
      cell.textContent = ch;
      tapeEl.appendChild(cell);
    });
  };

  const renderStats = () => {
    if (compileError || !engine.dfa || !engine.nfa) {
      if (statStatesEl) statStatesEl.textContent = '0';
      if (statNfaStatesEl) statNfaStatesEl.textContent = '0';
      if (statAlphabetEl) statAlphabetEl.textContent = '{}';
      if (statActiveEl) statActiveEl.textContent = 'ERR';
      return;
    }

    if (statStatesEl) statStatesEl.textContent = String(engine.dfa.states.length);
    if (statNfaStatesEl) statNfaStatesEl.textContent = String(engine.nfa.states.length);
    if (statAlphabetEl) {
      statAlphabetEl.textContent = engine.alphabet.length > 0
        ? `{${engine.alphabet.join(', ')}}`
        : `{${EPSILON}}`;
    }
    if (statActiveEl) {
      if (engine.isDead) {
        statActiveEl.textContent = 'DEAD';
      } else if (viewMode === 'nfa') {
        statActiveEl.textContent = `{${engine.activeNfaStates.join(', ')}}`;
      } else {
        statActiveEl.textContent = engine.currentState || '—';
      }
    }
  };

  const renderDiagram = () => {
    svgEl.innerHTML = '';
    if (compileError || !engine.dfa || !engine.nfa) return;

    const isDfa = viewMode === 'dfa';
    const nodeIds = isDfa
      ? engine.dfa.states.map((s) => s.id)
      : engine.nfa.states.map((id) => `n${id}`);
    const startId = isDfa ? engine.dfa.startState : `n${engine.nfa.startState}`;
    const acceptingSet = new Set(
      isDfa ? engine.dfa.acceptingStates : [`n${engine.nfa.acceptState}`]
    );
    const activeSet = new Set(
      engine.isDead
        ? []
        : isDfa
          ? [engine.currentState]
          : engine.activeNfaStates.map((id) => `n${id}`)
    );

    const rawEdges = isDfa
      ? engine.dfa.transitions
      : engine.nfa.transitions.map((t) => ({
          from: `n${t.from}`,
          to: `n${t.to}`,
          symbol: t.symbol,
          isEpsilon: t.isEpsilon
        }));

    const groupedEdges = groupParallelEdges(rawEdges);
    const edgePairSet = new Set(groupedEdges.map((e) => `${e.from}-->${e.to}`));
    const { width, height, positions } = computeLayeredLayout(nodeIds, groupedEdges, startId);

    svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svgEl.appendChild(buildSvgMarkerDefs());

    const nodeRadius = isDfa ? 26 : 21;

    // Start incoming arrow
    const startPos = positions.get(startId);
    if (startPos) {
      const startArrow = createSvgElement('line', {
        x1: startPos.x - nodeRadius - 42,
        y1: startPos.y,
        x2: startPos.x - nodeRadius - 4,
        y2: startPos.y,
        class: 'fa-start-arrow',
        'marker-end': 'url(#arrow-start)'
      });
      svgEl.appendChild(startArrow);
    }

    // Edges
    for (const edge of groupedEdges) {
      const fromPos = positions.get(edge.from);
      const toPos = positions.get(edge.to);
      if (!fromPos || !toPos) continue;

      const labelText = edge.labels.join(', ');
      const isActiveEdge =
        isDfa &&
        lastStepEdge &&
        lastStepEdge.fromState === edge.from &&
        lastStepEdge.toState === edge.to &&
        edge.labels.includes(lastStepEdge.char);

      const markerId = isActiveEdge
        ? 'url(#arrow-active)'
        : edge.hasEpsilon
          ? 'url(#arrow-epsilon)'
          : 'url(#arrow-default)';

      const edgeClass = [
        'fa-edge',
        edge.hasEpsilon ? 'fa-edge--epsilon' : '',
        isActiveEdge ? 'fa-edge--active' : ''
      ]
        .filter(Boolean)
        .join(' ');

      let pathD = '';
      let labelX = 0;
      let labelY = 0;

      if (edge.from === edge.to) {
        // Self-loop above the node
        const loopTop = fromPos.y - nodeRadius - 48;
        const leftCtrlX = fromPos.x - 30;
        const rightCtrlX = fromPos.x + 30;
        const startX = fromPos.x - 12;
        const startY = fromPos.y - nodeRadius + 2;
        const endX = fromPos.x + 12;
        const endY = fromPos.y - nodeRadius + 2;
        pathD = `M ${startX} ${startY} C ${leftCtrlX} ${loopTop}, ${rightCtrlX} ${loopTop}, ${endX} ${endY}`;
        labelX = fromPos.x;
        labelY = loopTop + 6;
      } else {
        const dx = toPos.x - fromPos.x;
        const dy = toPos.y - fromPos.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;

        const hasReverse = edgePairSet.has(`${edge.to}-->${edge.from}`);
        const curveOffset = hasReverse ? 34 : 0;
        const nx = -uy;
        const ny = ux;

        const startX = fromPos.x + ux * (nodeRadius + 2);
        const startY = fromPos.y + uy * (nodeRadius + 2);
        const endX = toPos.x - ux * (nodeRadius + 5);
        const endY = toPos.y - uy * (nodeRadius + 5);

        const midX = (startX + endX) / 2 + nx * curveOffset;
        const midY = (startY + endY) / 2 + ny * curveOffset;

        pathD = `M ${startX} ${startY} Q ${midX} ${midY} ${endX} ${endY}`;
        labelX = 0.25 * startX + 0.5 * midX + 0.25 * endX;
        labelY = 0.25 * startY + 0.5 * midY + 0.25 * endY - 8;
      }

      const pathEl = createSvgElement('path', {
        d: pathD,
        class: edgeClass,
        'marker-end': markerId
      });
      svgEl.appendChild(pathEl);

      const pillWidth = Math.max(22, labelText.length * 8 + 12);
      const pill = createSvgElement('rect', {
        x: labelX - pillWidth / 2,
        y: labelY - 11,
        width: pillWidth,
        height: 18,
        rx: 6,
        class: isActiveEdge ? 'fa-edge-pill fa-edge-pill--active' : 'fa-edge-pill'
      });
      const text = createSvgElement('text', {
        x: labelX,
        y: labelY + 2,
        class: [
          'fa-edge-label',
          edge.hasEpsilon ? 'fa-edge-label--epsilon' : '',
          isActiveEdge ? 'fa-edge-label--active' : ''
        ]
          .filter(Boolean)
          .join(' ')
      });
      text.textContent = labelText;
      svgEl.appendChild(pill);
      svgEl.appendChild(text);
    }

    // Nodes
    for (const nodeId of nodeIds) {
      const pos = positions.get(nodeId);
      if (!pos) continue;

      const isAccepting = acceptingSet.has(nodeId);
      const isActive = activeSet.has(nodeId);
      const isStart = nodeId === startId;

      const group = createSvgElement('g', {
        class: [
          'fa-node-group',
          isStart ? 'fa-node--start' : '',
          isAccepting ? 'fa-node--accepting' : '',
          isActive ? 'fa-node--active' : '',
          engine.isDead ? 'fa-node--dead-context' : ''
        ]
          .filter(Boolean)
          .join(' ')
      });

      if (isActive) {
        const pulse = createSvgElement('circle', {
          cx: pos.x,
          cy: pos.y,
          r: nodeRadius + 7,
          class: 'fa-node-pulse'
        });
        group.appendChild(pulse);
      }

      const circle = createSvgElement('circle', {
        cx: pos.x,
        cy: pos.y,
        r: nodeRadius,
        class: 'fa-node-circle'
      });
      group.appendChild(circle);

      if (isAccepting) {
        const innerRing = createSvgElement('circle', {
          cx: pos.x,
          cy: pos.y,
          r: nodeRadius - 5,
          class: 'fa-node-accept-ring'
        });
        group.appendChild(innerRing);
      }

      const label = createSvgElement('text', {
        x: pos.x,
        y: pos.y + 4,
        class: 'fa-node-label'
      });
      label.textContent = nodeId;
      group.appendChild(label);

      if (isDfa) {
        const stateObj = engine.dfa.stateMap.get(nodeId);
        if (stateObj) {
          const title = createSvgElement('title');
          title.textContent = `${nodeId} = NFA {${stateObj.nfaStates.join(', ')}}`;
          group.appendChild(title);
        }
      }

      svgEl.appendChild(group);
    }
  };

  const renderTransitionTable = () => {
    if (!tableWrapEl) return;
    tableWrapEl.innerHTML = '';

    if (compileError || !engine.dfa) {
      tableWrapEl.textContent = 'Compile a valid regular expression to view its DFA transition table.';
      return;
    }

    const tableData = engine.getTransitionTable();
    const table = doc.createElement('table');
    table.className = 'transition-table';

    const thead = doc.createElement('thead');
    const headRow = doc.createElement('tr');
    const headers = ['DFA State', 'NFA Subset', ...tableData.alphabet];
    for (const h of headers) {
      const th = doc.createElement('th');
      th.textContent = h;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = doc.createElement('tbody');
    for (const row of tableData.rows) {
      const tr = doc.createElement('tr');
      if (!engine.isDead && engine.currentState === row.state) {
        tr.classList.add('row-active');
      }

      const stateCell = doc.createElement('td');
      stateCell.className = 'state-cell';
      const prefix = row.isStart ? '→ ' : '';
      const suffix = row.isAccepting ? ' ★' : '';
      stateCell.textContent = `${prefix}${row.state}${suffix}`;
      tr.appendChild(stateCell);

      const nfaCell = doc.createElement('td');
      nfaCell.className = 'nfa-subset-cell';
      nfaCell.textContent = `{${row.nfaStates.join(', ')}}`;
      tr.appendChild(nfaCell);

      for (const sym of tableData.alphabet) {
        const td = doc.createElement('td');
        const target = row.transitions[sym];
        td.textContent = target || '∅';
        if (!target) {
          td.classList.add('cell-dead');
        }
        if (
          lastStepEdge &&
          lastStepEdge.fromState === row.state &&
          lastStepEdge.char === sym
        ) {
          td.classList.add('cell-last-step');
        }
        tr.appendChild(td);
      }

      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    tableWrapEl.appendChild(table);
  };

  const renderTraceLog = () => {
    if (!traceLogEl) return;
    traceLogEl.innerHTML = '';

    if (compileError) {
      const errItem = doc.createElement('div');
      errItem.className = 'trace-empty';
      errItem.textContent = compileError;
      traceLogEl.appendChild(errItem);
      return;
    }

    if (engine.trace.length === 0) {
      const emptyItem = doc.createElement('div');
      emptyItem.className = 'trace-empty';
      emptyItem.textContent = 'No characters consumed yet. Click "Step Char →" or "Simulate All".';
      traceLogEl.appendChild(emptyItem);
      return;
    }

    for (const entry of engine.trace) {
      const row = doc.createElement('div');
      row.className = entry.isDead ? 'trace-row trace-row--dead' : 'trace-row';

      const stepBadge = doc.createElement('span');
      stepBadge.className = 'trace-step';
      stepBadge.textContent = `#${entry.step}`;

      const detail = doc.createElement('span');
      detail.className = 'trace-detail';
      if (entry.isDead) {
        detail.textContent = `δ(${entry.fromState}, '${entry.char}') → ∅ (TRAP / REJECT)`;
      } else {
        const accTag = entry.isAccepting ? ' [ACCEPT]' : '';
        detail.textContent = `δ(${entry.fromState}, '${entry.char}') → ${entry.toState}${accTag}`;
      }

      row.appendChild(stepBadge);
      row.appendChild(detail);
      traceLogEl.appendChild(row);
    }
  };

  const updateOutcomeFromState = () => {
    if (compileError) {
      setBanner('rejected', 'SYNTAX ERROR', compileError);
      return;
    }

    const candidate = testInput.value;
    const finished = engine.stepIndex >= candidate.length;

    if (engine.isDead) {
      setBanner(
        'rejected',
        'REJECTED (DEAD STATE)',
        `Transition failed on "${engine.consumedInput.slice(-1)}" at step ${engine.stepIndex}. Input "${candidate}" is not in L(${engine.pattern || EPSILON}).`
      );
      return;
    }

    if (finished) {
      if (engine.accepted) {
        setBanner(
          'accepted',
          'ACCEPTED',
          `Input "${candidate || EPSILON}" reached accepting DFA state ${engine.currentState} after ${engine.stepIndex} step(s).`
        );
      } else {
        setBanner(
          'rejected',
          'REJECTED',
          `Input "${candidate || EPSILON}" ended in non-accepting DFA state ${engine.currentState}.`
        );
      }
      return;
    }

    const nextChar = candidate[engine.stepIndex];
    setBanner(
      'stepping',
      `STEPPING (${engine.stepIndex}/${candidate.length})`,
      `Active state: ${engine.currentState} (${engine.accepted ? 'accepting' : 'non-accepting'}). Next character: '${nextChar}'.`
    );
  };

  const renderAll = () => {
    renderTape();
    renderStats();
    renderDiagram();
    renderTransitionTable();
    renderTraceLog();
    updateOutcomeFromState();
  };

  const handleCompile = () => {
    stopAutoplay();
    lastStepEdge = null;
    try {
      compileError = null;
      engine.compileRegex(regexInput.value);
    } catch (err) {
      compileError = err.message;
    }
    renderAll();
  };

  const handleReset = () => {
    stopAutoplay();
    lastStepEdge = null;
    if (!compileError) {
      engine.resetSimulation();
    }
    renderAll();
  };

  const handleStep = () => {
    if (compileError) return false;
    const candidate = testInput.value;
    if (engine.stepIndex >= candidate.length) {
      stopAutoplay();
      renderAll();
      return false;
    }

    const nextChar = candidate[engine.stepIndex];
    const stepResult = engine.stepChar(nextChar);
    lastStepEdge = stepResult.isDead ? null : stepResult;
    renderAll();

    if (engine.stepIndex >= candidate.length || engine.isDead) {
      stopAutoplay();
    }
    return true;
  };

  const handleRunAll = () => {
    stopAutoplay();
    if (compileError) return;
    engine.simulate(testInput.value);
    const last = engine.trace[engine.trace.length - 1];
    lastStepEdge = last && !last.isDead ? last : null;
    renderAll();
  };

  const handleAutoplay = () => {
    if (compileError) return;
    if (autoplayTimer !== null) {
      stopAutoplay();
      return;
    }

    if (engine.stepIndex >= testInput.value.length || engine.isDead) {
      handleReset();
    }

    if (autoplayBtn) {
      autoplayBtn.textContent = 'Pause';
      autoplayBtn.classList.add('btn--active-play');
    }

    if (testInput.value.length === 0) {
      renderAll();
      stopAutoplay();
      return;
    }

    autoplayTimer = setInterval(() => {
      const advanced = handleStep();
      if (!advanced || engine.stepIndex >= testInput.value.length || engine.isDead) {
        stopAutoplay();
      }
    }, 650);
  };

  const setViewMode = (mode) => {
    viewMode = mode;
    if (modeDfaBtn) modeDfaBtn.classList.toggle('toggle-btn--active', mode === 'dfa');
    if (modeNfaBtn) modeNfaBtn.classList.toggle('toggle-btn--active', mode === 'nfa');
    renderStats();
    renderDiagram();
  };

  if (compileBtn) compileBtn.addEventListener('click', handleCompile);
  if (resetBtn) resetBtn.addEventListener('click', handleReset);
  if (stepBtn) stepBtn.addEventListener('click', handleStep);
  if (runBtn) runBtn.addEventListener('click', handleRunAll);
  if (autoplayBtn) autoplayBtn.addEventListener('click', handleAutoplay);
  if (modeDfaBtn) modeDfaBtn.addEventListener('click', () => setViewMode('dfa'));
  if (modeNfaBtn) modeNfaBtn.addEventListener('click', () => setViewMode('nfa'));

  regexInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      handleCompile();
    }
  });

  testInput.addEventListener('input', () => {
    handleReset();
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const presetRegex = btn.getAttribute('data-preset-regex') ?? '';
      const presetTest = btn.getAttribute('data-preset-test') ?? '';
      regexInput.value = presetRegex;
      testInput.value = presetTest;
      handleCompile();
    });
  });

  // Initial compilation on load
  handleCompile();

  return {
    engine,
    compile: handleCompile,
    step: handleStep,
    simulate: handleRunAll,
    reset: handleReset,
    setViewMode
  };
}

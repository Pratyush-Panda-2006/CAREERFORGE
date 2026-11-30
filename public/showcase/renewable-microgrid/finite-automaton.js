/**
 * SOLIS-GRID // Renewable Microgrid Formal Regular Expression & Finite Automaton Engine
 * Implements Thompson's NFA construction (with epsilon transitions) and powerset
 * subset construction to deterministic finite automata (DFA) with linear-time stepping.
 */

const MAX_DFA_STATES = 256;
const MAX_CLASS_RANGE = 128;

/**
 * Tokenize a regular expression string into characters, escapes, operators, and classes.
 * @param {string} pattern
 * @returns {Array<{type: string, value: string|string[], index: number}>}
 */
function tokenizeRegex(pattern) {
  const codePoints = [...pattern];
  const tokens = [];
  let i = 0;

  while (i < codePoints.length) {
    const ch = codePoints[i];

    if (ch === '\\') {
      if (i + 1 >= codePoints.length) {
        throw new SyntaxError(`Trailing escape '\\' at end of regular expression (index ${i})`);
      }
      tokens.push({ type: 'CHAR', value: codePoints[i + 1], index: i });
      i += 2;
      continue;
    }

    if (ch === '[') {
      const startIndex = i;
      i += 1;
      if (i < codePoints.length && codePoints[i] === '^') {
        throw new SyntaxError(`Negated character classes '[^...]' are not supported (index ${startIndex})`);
      }
      const chars = [];
      let closed = false;
      while (i < codePoints.length) {
        if (codePoints[i] === ']') {
          closed = true;
          i += 1;
          break;
        }
        let firstChar;
        if (codePoints[i] === '\\') {
          if (i + 1 >= codePoints.length) {
            throw new SyntaxError(`Trailing escape inside character class (index ${i})`);
          }
          firstChar = codePoints[i + 1];
          i += 2;
        } else {
          firstChar = codePoints[i];
          i += 1;
        }

        if (i + 1 < codePoints.length && codePoints[i] === '-' && codePoints[i + 1] !== ']') {
          i += 1; // skip '-'
          let endChar;
          if (codePoints[i] === '\\') {
            if (i + 1 >= codePoints.length) {
              throw new SyntaxError(`Trailing escape inside character range (index ${i})`);
            }
            endChar = codePoints[i + 1];
            i += 2;
          } else {
            endChar = codePoints[i];
            i += 1;
          }
          const startCode = firstChar.codePointAt(0);
          const endCode = endChar.codePointAt(0);
          if (endCode < startCode) {
            throw new SyntaxError(`Invalid character range '${firstChar}-${endChar}' (index ${startIndex})`);
          }
          if (endCode - startCode + 1 > MAX_CLASS_RANGE) {
            throw new SyntaxError(`Character range '${firstChar}-${endChar}' exceeds ${MAX_CLASS_RANGE} symbols`);
          }
          for (let code = startCode; code <= endCode; code += 1) {
            chars.push(String.fromCodePoint(code));
          }
        } else {
          chars.push(firstChar);
        }
      }

      if (!closed) {
        throw new SyntaxError(`Unclosed character class '[' at index ${startIndex}`);
      }
      if (chars.length === 0) {
        throw new SyntaxError(`Empty character class '[]' at index ${startIndex}`);
      }
      const uniqueChars = [...new Set(chars)];
      tokens.push({ type: 'CLASS', value: uniqueChars, index: startIndex });
      continue;
    }

    if (ch === '|' || ch === '*' || ch === '+' || ch === '?' || ch === '(' || ch === ')') {
      tokens.push({ type: ch, value: ch, index: i });
      i += 1;
      continue;
    }

    tokens.push({ type: 'CHAR', value: ch, index: i });
    i += 1;
  }

  return tokens;
}

/**
 * Recursive-descent parser producing an AST for formal regular expressions.
 * Grammar:
 *   union      := concat ('|' concat)*
 *   concat     := quantified*
 *   quantified := atom ('*' | '+' | '?')?
 *   atom       := '(' union ')' | CHAR | CLASS
 */
function parseRegexToAst(pattern) {
  const tokens = tokenizeRegex(pattern);
  let pos = 0;

  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseUnion() {
    let left = parseConcat();
    while (peek() && peek().type === '|') {
      consume();
      const right = parseConcat();
      left = { type: 'ALT', left, right };
    }
    return left;
  }

  function parseConcat() {
    const parts = [];
    while (peek() && peek().type !== '|' && peek().type !== ')') {
      parts.push(parseQuantified());
    }
    if (parts.length === 0) {
      return { type: 'EMPTY' };
    }
    if (parts.length === 1) {
      return parts[0];
    }
    return { type: 'CONCAT', parts };
  }

  function parseQuantified() {
    const atom = parseAtom();
    const next = peek();
    if (next && (next.type === '*' || next.type === '+' || next.type === '?')) {
      consume();
      const after = peek();
      if (after && (after.type === '*' || after.type === '+' || after.type === '?')) {
        throw new SyntaxError(
          `Unexpected consecutive quantifier '${after.value}' at index ${after.index}; wrap sub-expression in parentheses`
        );
      }
      const kindMap = { '*': 'STAR', '+': 'PLUS', '?': 'OPT' };
      return { type: kindMap[next.type], child: atom };
    }
    return atom;
  }

  function parseAtom() {
    const token = peek();
    if (!token) {
      throw new SyntaxError('Unexpected end of regular expression');
    }
    if (token.type === '*' || token.type === '+' || token.type === '?') {
      throw new SyntaxError(`Quantifier '${token.value}' has no preceding operand at index ${token.index}`);
    }
    if (token.type === '(') {
      const openIdx = token.index;
      consume();
      const inner = parseUnion();
      const close = peek();
      if (!close || close.type !== ')') {
        throw new SyntaxError(`Unclosed '(' opened at index ${openIdx}`);
      }
      consume();
      return inner;
    }
    if (token.type === 'CHAR' || token.type === 'CLASS') {
      consume();
      return token.type === 'CHAR'
        ? { type: 'CHAR', value: token.value }
        : { type: 'CLASS', chars: token.value };
    }
    throw new SyntaxError(`Unexpected token '${token.value}' at index ${token.index}`);
  }

  const ast = parseUnion();
  if (pos < tokens.length) {
    const stray = tokens[pos];
    throw new SyntaxError(`Unexpected '${stray.value}' at index ${stray.index}`);
  }
  return ast;
}

/**
 * Build a Thompson NFA from the regex AST and renumber reachable states 0..N-1.
 * @param {object} ast
 */
function buildThompsonNfa(ast) {
  let rawId = 0;
  const rawStates = new Map();

  const createState = () => {
    const id = rawId++;
    const state = { id, transitions: new Map(), epsilon: new Set() };
    rawStates.set(id, state);
    return id;
  };

  const addSymbolEdge = (from, symbol, to) => {
    const state = rawStates.get(from);
    if (!state.transitions.has(symbol)) {
      state.transitions.set(symbol, new Set());
    }
    state.transitions.get(symbol).add(to);
  };

  const addEpsilonEdge = (from, to) => {
    rawStates.get(from).epsilon.add(to);
  };

  /**
   * Merge `bStart` into `aAccept` for Thompson concatenation.
   * By construction every fragment start has in-degree 0 and accept has out-degree 0.
   */
  const mergeStates = (aAcceptId, bStartId) => {
    const aAccept = rawStates.get(aAcceptId);
    const bStart = rawStates.get(bStartId);
    for (const [symbol, targets] of bStart.transitions.entries()) {
      for (const target of targets) {
        addSymbolEdge(aAcceptId, symbol, target);
      }
    }
    for (const target of bStart.epsilon) {
      aAccept.epsilon.add(target);
    }
    rawStates.delete(bStartId);
  };

  function compileNode(node) {
    switch (node.type) {
      case 'EMPTY': {
        const start = createState();
        const accept = createState();
        addEpsilonEdge(start, accept);
        return { start, accept };
      }
      case 'CHAR': {
        const start = createState();
        const accept = createState();
        addSymbolEdge(start, node.value, accept);
        return { start, accept };
      }
      case 'CLASS': {
        const start = createState();
        const accept = createState();
        for (const ch of node.chars) {
          addSymbolEdge(start, ch, accept);
        }
        return { start, accept };
      }
      case 'CONCAT': {
        let frag = compileNode(node.parts[0]);
        for (let i = 1; i < node.parts.length; i += 1) {
          const next = compileNode(node.parts[i]);
          mergeStates(frag.accept, next.start);
          frag = { start: frag.start, accept: next.accept };
        }
        return frag;
      }
      case 'ALT': {
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        const start = createState();
        const accept = createState();
        addEpsilonEdge(start, left.start);
        addEpsilonEdge(start, right.start);
        addEpsilonEdge(left.accept, accept);
        addEpsilonEdge(right.accept, accept);
        return { start, accept };
      }
      case 'STAR': {
        const inner = compileNode(node.child);
        const start = createState();
        const accept = createState();
        addEpsilonEdge(start, inner.start);
        addEpsilonEdge(start, accept);
        addEpsilonEdge(inner.accept, inner.start);
        addEpsilonEdge(inner.accept, accept);
        return { start, accept };
      }
      case 'PLUS': {
        const inner = compileNode(node.child);
        const start = createState();
        const accept = createState();
        addEpsilonEdge(start, inner.start);
        addEpsilonEdge(inner.accept, inner.start);
        addEpsilonEdge(inner.accept, accept);
        return { start, accept };
      }
      case 'OPT': {
        const inner = compileNode(node.child);
        const start = createState();
        const accept = createState();
        addEpsilonEdge(start, inner.start);
        addEpsilonEdge(start, accept);
        addEpsilonEdge(inner.accept, accept);
        return { start, accept };
      }
      default:
        throw new Error(`Unsupported AST node type: ${node.type}`);
    }
  }

  const fragment = compileNode(ast);

  // Renumber reachable states sequentially in BFS order starting from fragment.start
  const idMap = new Map();
  const queue = [fragment.start];
  idMap.set(fragment.start, 0);

  for (let head = 0; head < queue.length; head += 1) {
    const oldId = queue[head];
    const raw = rawStates.get(oldId);
    const nextNeighbors = [...raw.epsilon];
    for (const targets of raw.transitions.values()) {
      for (const target of targets) {
        nextNeighbors.push(target);
      }
    }
    for (const neighbor of nextNeighbors) {
      if (!idMap.has(neighbor)) {
        idMap.set(neighbor, idMap.size);
        queue.push(neighbor);
      }
    }
  }

  const states = [];
  const alphabetSet = new Set();
  const epsilonTransitions = [];
  const symbolTransitions = [];
  const startState = idMap.get(fragment.start);
  const acceptState = idMap.get(fragment.accept);

  for (const oldId of queue) {
    const newId = idMap.get(oldId);
    const raw = rawStates.get(oldId);
    const epsilon = [...raw.epsilon].map((t) => idMap.get(t)).sort((a, b) => a - b);
    const transitions = {};

    for (const [symbol, targets] of raw.transitions.entries()) {
      alphabetSet.add(symbol);
      const mappedTargets = [...targets].map((t) => idMap.get(t)).sort((a, b) => a - b);
      transitions[symbol] = mappedTargets;
      for (const target of mappedTargets) {
        symbolTransitions.push({ from: newId, symbol, to: target });
      }
    }
    for (const target of epsilon) {
      epsilonTransitions.push({ from: newId, to: target });
    }

    states.push({
      id: newId,
      label: `n${newId}`,
      isStart: newId === startState,
      isAccept: newId === acceptState,
      epsilon,
      transitions,
    });
  }

  return {
    startState,
    acceptState,
    alphabet: [...alphabetSet].sort(),
    states,
    epsilonTransitions,
    symbolTransitions,
  };
}

/**
 * Compute epsilon closure for a collection of NFA state IDs.
 * @param {object} nfa
 * @param {number[]} stateIds
 * @returns {number[]}
 */
function computeEpsilonClosure(nfa, stateIds) {
  const visited = new Set(stateIds);
  const stack = [...stateIds];

  while (stack.length > 0) {
    const current = stack.pop();
    const state = nfa.states[current];
    if (!state) continue;
    for (const next of state.epsilon) {
      if (!visited.has(next)) {
        visited.add(next);
        stack.push(next);
      }
    }
  }

  return [...visited].sort((a, b) => a - b);
}

/**
 * Compute NFA move(stateIds, symbol) without epsilon closure.
 * @param {object} nfa
 * @param {number[]} stateIds
 * @param {string} symbol
 * @returns {number[]}
 */
function computeNfaMove(nfa, stateIds, symbol) {
  const result = new Set();
  for (const id of stateIds) {
    const state = nfa.states[id];
    const targets = state?.transitions[symbol];
    if (targets) {
      for (const t of targets) {
        result.add(t);
      }
    }
  }
  return [...result].sort((a, b) => a - b);
}

/**
 * Convert a Thompson NFA into a Deterministic Finite Automaton via powerset subset construction.
 * Unreachable/dead transitions to the empty set are represented as `null` (trap state).
 * @param {object} nfa
 */
function buildSubsetDfa(nfa) {
  const startSubset = computeEpsilonClosure(nfa, [nfa.startState]);
  const subsetMap = new Map();
  const states = [];
  const statesById = {};
  const queue = [];

  const registerSubset = (subset) => {
    const key = subset.join(',');
    if (subsetMap.has(key)) {
      return subsetMap.get(key);
    }
    if (states.length >= MAX_DFA_STATES) {
      throw new RangeError(`Subset construction exceeded ${MAX_DFA_STATES} DFA states`);
    }
    const index = states.length;
    const id = `D${index}`;
    const state = {
      id,
      index,
      nfaStates: subset,
      isStart: index === 0,
      isAccept: subset.includes(nfa.acceptState),
      transitions: {},
    };
    subsetMap.set(key, id);
    states.push(state);
    statesById[id] = state;
    queue.push(state);
    return id;
  };

  const startState = registerSubset(startSubset);

  for (let head = 0; head < queue.length; head += 1) {
    const dfaState = queue[head];
    for (const symbol of nfa.alphabet) {
      const moved = computeNfaMove(nfa, dfaState.nfaStates, symbol);
      if (moved.length === 0) {
        dfaState.transitions[symbol] = null;
      } else {
        const closure = computeEpsilonClosure(nfa, moved);
        dfaState.transitions[symbol] = registerSubset(closure);
      }
    }
  }

  const acceptStates = states.filter((s) => s.isAccept).map((s) => s.id);

  return {
    startState,
    acceptStates,
    alphabet: [...nfa.alphabet],
    states,
    statesById,
  };
}

/**
 * Formal Regex-to-NFA/DFA compiler and step-by-step execution engine.
 */
export class RenewableMicrogridAutomatonEngine {
  /**
   * @param {string|null} [initialPattern]
   */
  constructor(initialPattern = null) {
    this.pattern = null;
    this.ast = null;
    this.nfa = null;
    this.dfa = null;
    this.currentDfaState = null;
    this.currentNfaStates = [];
    this.isDead = false;
    this.stepIndex = 0;
    this.consumed = '';
    this.history = [];

    if (initialPattern !== null && initialPattern !== undefined) {
      this.compileRegex(initialPattern);
    }
  }

  /**
   * Compile a regular expression using Thompson's NFA construction and subset DFA construction.
   * @param {string} pattern
   */
  compileRegex(pattern) {
    if (typeof pattern !== 'string') {
      throw new TypeError('Regular expression pattern must be a string');
    }

    const ast = parseRegexToAst(pattern);
    const nfa = buildThompsonNfa(ast);
    const dfa = buildSubsetDfa(nfa);

    this.pattern = pattern;
    this.ast = ast;
    this.nfa = nfa;
    this.dfa = dfa;
    this.reset();

    return {
      pattern: this.pattern,
      alphabet: [...this.dfa.alphabet],
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      nfa: this.nfa,
      dfa: this.dfa,
    };
  }

  /**
   * Reset simulation state back to the initial state (step 0) for the compiled pattern.
   */
  reset() {
    if (!this.dfa || !this.nfa) {
      throw new Error('No regular expression compiled; call compileRegex(pattern) first');
    }
    this.currentDfaState = this.dfa.startState;
    this.currentNfaStates = [...this.dfa.statesById[this.dfa.startState].nfaStates];
    this.isDead = false;
    this.stepIndex = 0;
    this.consumed = '';
    this.history = [];
    return this.getSnapshot();
  }

  /**
   * Advance the finite automaton by consuming a single character.
   * Updates both the active DFA state and the active NFA state set.
   * @param {string} char
   */
  stepChar(char) {
    if (!this.dfa || !this.nfa) {
      throw new Error('No regular expression compiled; call compileRegex(pattern) first');
    }
    if (typeof char !== 'string' || [...char].length !== 1) {
      throw new Error('stepChar(char) requires a single character string');
    }

    const fromDfaState = this.currentDfaState;
    const fromNfaStates = [...this.currentNfaStates];

    let nextDfaState = null;
    let movedNfaStates = [];
    let nextNfaStates = [];

    if (!this.isDead && fromDfaState !== null) {
      const stateObj = this.dfa.statesById[fromDfaState];
      nextDfaState = Object.prototype.hasOwnProperty.call(stateObj.transitions, char)
        ? stateObj.transitions[char]
        : null;
      movedNfaStates = computeNfaMove(this.nfa, fromNfaStates, char);
      nextNfaStates = movedNfaStates.length > 0 ? computeEpsilonClosure(this.nfa, movedNfaStates) : [];
    }

    this.currentDfaState = nextDfaState;
    this.currentNfaStates = nextNfaStates;
    this.isDead = nextDfaState === null;
    this.stepIndex += 1;
    this.consumed += char;

    const accepted = this.isAccepted();
    const epsilonReached = nextNfaStates.filter((id) => !movedNfaStates.includes(id));

    const record = {
      step: this.stepIndex,
      char,
      fromDfaState,
      toDfaState: this.currentDfaState,
      fromNfaStates,
      movedNfaStates,
      toNfaStates: [...this.currentNfaStates],
      epsilonReached,
      accepted,
      dead: this.isDead,
      consumed: this.consumed,
    };

    this.history.push(record);
    return record;
  }

  /**
   * Simulate full-string matching from initial state across every character of `inputString`.
   * @param {string} inputString
   */
  simulate(inputString) {
    if (!this.dfa || !this.nfa) {
      throw new Error('No regular expression compiled; call compileRegex(pattern) first');
    }
    if (typeof inputString !== 'string') {
      throw new TypeError('Input string must be a string');
    }

    this.reset();
    const initialDfaState = this.currentDfaState;
    const initialNfaStates = [...this.currentNfaStates];

    for (const ch of inputString) {
      this.stepChar(ch);
    }

    return {
      pattern: this.pattern,
      input: inputString,
      accepted: this.isAccepted(),
      initialDfaState,
      initialNfaStates,
      finalState: this.currentDfaState,
      finalNfaStates: [...this.currentNfaStates],
      dead: this.isDead,
      steps: [...this.history],
    };
  }

  /**
   * Check whether the automaton is currently in an accepting state.
   * @returns {boolean}
   */
  isAccepted() {
    if (this.isDead || this.currentDfaState === null || !this.dfa) {
      return false;
    }
    return this.dfa.acceptStates.includes(this.currentDfaState);
  }

  /**
   * Return the current execution snapshot without mutating state.
   */
  getSnapshot() {
    return {
      pattern: this.pattern,
      stepIndex: this.stepIndex,
      consumed: this.consumed,
      currentDfaState: this.currentDfaState,
      currentNfaStates: [...this.currentNfaStates],
      isDead: this.isDead,
      accepted: this.isAccepted(),
      history: [...this.history],
    };
  }

  /**
   * Return structured DFA and NFA transition tables for programmatic inspection and rendering.
   */
  getTransitionTable() {
    if (!this.dfa || !this.nfa) {
      return {
        pattern: null,
        alphabet: [],
        startState: null,
        acceptStates: [],
        states: [],
        rows: [],
        nfa: {
          startState: null,
          acceptState: null,
          alphabet: [],
          states: [],
          epsilonTransitions: [],
          symbolTransitions: [],
        },
      };
    }

    const rows = this.dfa.states.map((state) => ({
      stateId: state.id,
      nfaStates: [...state.nfaStates],
      isStart: state.isStart,
      isAccept: state.isAccept,
      transitions: { ...state.transitions },
    }));

    return {
      pattern: this.pattern,
      alphabet: [...this.dfa.alphabet],
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      states: this.dfa.states.map((s) => s.id),
      rows,
      nfa: {
        startState: this.nfa.startState,
        acceptState: this.nfa.acceptState,
        alphabet: [...this.nfa.alphabet],
        states: this.nfa.states.map((s) => ({
          id: s.id,
          label: s.label,
          isStart: s.isStart,
          isAccept: s.isAccept,
          epsilon: [...s.epsilon],
          transitions: { ...s.transitions },
        })),
        epsilonTransitions: [...this.nfa.epsilonTransitions],
        symbolTransitions: [...this.nfa.symbolTransitions],
      },
    };
  }
}

// --- Browser UI Controller (only active in DOM environments) ---
if (typeof document !== 'undefined') {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const engine = new RenewableMicrogridAutomatonEngine();

  const $ = (id) => document.getElementById(id);

  const state = {
    viewMode: 'dfa', // 'dfa' | 'nfa'
    candidate: '',
    cursor: 0,
    autoplayTimer: null,
    compileError: null,
    selectedNodeId: null,
  };

  function stopAutoplay() {
    if (state.autoplayTimer !== null) {
      clearInterval(state.autoplayTimer);
      state.autoplayTimer = null;
    }
    const btn = $('autoplay-btn');
    if (btn) {
      btn.textContent = 'Auto-Play';
      btn.setAttribute('aria-pressed', 'false');
    }
  }

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  /**
   * Compute layered BFS coordinates for either DFA or NFA graph.
   */
  function layoutGraph(nodes, startId, getNeighbors) {
    const depth = new Map();
    const queue = [startId];
    depth.set(startId, 0);

    for (let i = 0; i < queue.length; i += 1) {
      const u = queue[i];
      const d = depth.get(u);
      for (const v of getNeighbors(u)) {
        if (!depth.has(v)) {
          depth.set(v, d + 1);
          queue.push(v);
        }
      }
    }

    for (const node of nodes) {
      if (!depth.has(node.id)) {
        depth.set(node.id, 0);
      }
    }

    const layers = new Map();
    for (const node of nodes) {
      const d = depth.get(node.id);
      if (!layers.has(d)) layers.set(d, []);
      layers.get(d).push(node.id);
    }

    const maxLayer = Math.max(0, ...layers.keys());
    const maxPerLayer = Math.max(1, ...[...layers.values()].map((arr) => arr.length));
    const colGap = 155;
    const rowGap = 112;
    const padX = 95;
    const padY = 82;

    const width = Math.max(680, padX * 2 + maxLayer * colGap);
    const height = Math.max(280, padY * 2 + (maxPerLayer - 1) * rowGap);

    const positions = new Map();
    for (const [layerIdx, ids] of layers.entries()) {
      const totalSpan = (ids.length - 1) * rowGap;
      const startY = height / 2 - totalSpan / 2;
      ids.forEach((id, idx) => {
        positions.set(id, {
          x: padX + layerIdx * colGap,
          y: startY + idx * rowGap,
        });
      });
    }

    return { positions, width, height };
  }

  function renderDiagram() {
    const svg = $('automaton-svg');
    if (!svg) return;
    svg.replaceChildren();

    if (state.compileError || !engine.dfa || !engine.nfa) {
      svg.setAttribute('viewBox', '0 0 680 240');
      const txt = svgEl('text', {
        x: 340,
        y: 120,
        'text-anchor': 'middle',
        class: 'svg-empty-msg',
      });
      txt.textContent = state.compileError ? 'Fix regular expression syntax to render diagram' : 'Compile a pattern to inspect states';
      svg.appendChild(txt);
      return;
    }

    const snapshot = engine.getSnapshot();
    const lastStep = snapshot.history[snapshot.history.length - 1] || null;
    const isDfa = state.viewMode === 'dfa';

    const nodes = isDfa
      ? engine.dfa.states.map((s) => ({
          id: s.id,
          label: s.id,
          sublabel: `{${s.nfaStates.join(',')}}`,
          isStart: s.isStart,
          isAccept: s.isAccept,
        }))
      : engine.nfa.states.map((s) => ({
          id: String(s.id),
          label: s.label,
          sublabel: s.isAccept ? 'accept' : '',
          isStart: s.isStart,
          isAccept: s.isAccept,
        }));

    // Group edges by (from, to, isEpsilon)
    const edgeMap = new Map();
    const addEdge = (from, to, label, isEpsilon = false) => {
      const key = `${from}->${to}|${isEpsilon ? 'eps' : 'sym'}`;
      if (!edgeMap.has(key)) {
        edgeMap.set(key, { from, to, labels: [], isEpsilon });
      }
      if (!edgeMap.get(key).labels.includes(label)) {
        edgeMap.get(key).labels.push(label);
      }
    };

    if (isDfa) {
      for (const s of engine.dfa.states) {
        for (const [sym, target] of Object.entries(s.transitions)) {
          if (target !== null) addEdge(s.id, target, sym, false);
        }
      }
    } else {
      for (const s of engine.nfa.states) {
        const from = String(s.id);
        for (const target of s.epsilon) {
          addEdge(from, String(target), 'ε', true);
        }
        for (const [sym, targets] of Object.entries(s.transitions)) {
          for (const target of targets) {
            addEdge(from, String(target), sym, false);
          }
        }
      }
    }

    const startId = isDfa ? engine.dfa.startState : String(engine.nfa.startState);
    const neighborLookup = (id) => {
      const out = [];
      for (const e of edgeMap.values()) {
        if (e.from === id) out.push(e.to);
      }
      return out;
    };

    const { positions, width, height } = layoutGraph(nodes, startId, neighborLookup);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    // Marker definitions
    const defs = svgEl('defs');
    const makeMarker = (id, cls) => {
      const marker = svgEl('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: 8,
        refY: 5,
        markerWidth: 7,
        markerHeight: 7,
        orient: 'auto-start-reverse',
      });
      marker.appendChild(svgEl('path', { d: 'M 0 1.5 L 8.5 5 L 0 8.5 z', class: cls }));
      return marker;
    };
    defs.append(
      makeMarker('arrow-default', 'arrow-head'),
      makeMarker('arrow-epsilon', 'arrow-head arrow-head--epsilon'),
      makeMarker('arrow-active', 'arrow-head arrow-head--active')
    );
    svg.appendChild(defs);

    const edgesLayer = svgEl('g', { class: 'edges-layer' });
    const nodesLayer = svgEl('g', { class: 'nodes-layer' });
    svg.append(edgesLayer, nodesLayer);

    const nodeRadius = 26;
    const hasReverse = (u, v) => {
      for (const e of edgeMap.values()) {
        if (e.from === v && e.to === u) return true;
      }
      return false;
    };

    // Start indicator arrow
    const startPos = positions.get(startId);
    if (startPos) {
      edgesLayer.appendChild(
        svgEl('path', {
          d: `M ${startPos.x - 62} ${startPos.y} L ${startPos.x - nodeRadius - 5} ${startPos.y}`,
          class: 'start-arrow',
          'marker-end': 'url(#arrow-active)',
        })
      );
      const startTxt = svgEl('text', {
        x: startPos.x - 66,
        y: startPos.y - 8,
        'text-anchor': 'end',
        class: 'start-label',
      });
      startTxt.textContent = 'start';
      edgesLayer.appendChild(startTxt);
    }

    // Draw edges
    for (const edge of edgeMap.values()) {
      const p1 = positions.get(edge.from);
      const p2 = positions.get(edge.to);
      if (!p1 || !p2) continue;

      const labelText = edge.labels.join(', ');
      let isActiveEdge = false;
      if (lastStep && !lastStep.dead) {
        if (isDfa) {
          isActiveEdge =
            lastStep.fromDfaState === edge.from &&
            lastStep.toDfaState === edge.to &&
            edge.labels.includes(lastStep.char);
        } else if (!edge.isEpsilon) {
          isActiveEdge =
            lastStep.fromNfaStates.includes(Number(edge.from)) &&
            lastStep.movedNfaStates.includes(Number(edge.to)) &&
            edge.labels.includes(lastStep.char);
        } else {
          const epsSourceActive =
            lastStep.movedNfaStates.includes(Number(edge.from)) ||
            lastStep.epsilonReached.includes(Number(edge.from));
          isActiveEdge = epsSourceActive && lastStep.epsilonReached.includes(Number(edge.to));
        }
      }

      const pathClasses = ['edge-path'];
      if (edge.isEpsilon) pathClasses.push('edge-path--epsilon');
      if (isActiveEdge) pathClasses.push('edge-path--active');

      const markerId = isActiveEdge
        ? 'url(#arrow-active)'
        : edge.isEpsilon
          ? 'url(#arrow-epsilon)'
          : 'url(#arrow-default)';

      let d;
      let lx;
      let ly;

      if (edge.from === edge.to) {
        // Self-loop above the node
        const loopOffset = edge.isEpsilon ? 54 : 46;
        d = `M ${p1.x - 12} ${p1.y - nodeRadius + 2} C ${p1.x - 30} ${p1.y - nodeRadius - loopOffset}, ${p1.x + 30} ${p1.y - nodeRadius - loopOffset}, ${p1.x + 12} ${p1.y - nodeRadius + 2}`;
        lx = p1.x;
        ly = p1.y - nodeRadius - loopOffset + 6;
      } else {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy) || 1;
        const nx = -dy / dist;
        const ny = dx / dist;

        const bidirectional = hasReverse(edge.from, edge.to);
        const curveAmount = bidirectional ? 32 : edge.isEpsilon ? -22 : 12;

        const mx = (p1.x + p2.x) / 2 + nx * curveAmount;
        const my = (p1.y + p2.y) / 2 + ny * curveAmount;

        // Trim start and end at node circle boundary
        const a1 = Math.atan2(my - p1.y, mx - p1.x);
        const a2 = Math.atan2(my - p2.y, mx - p2.x);
        const sx = p1.x + Math.cos(a1) * (nodeRadius + 2);
        const sy = p1.y + Math.sin(a1) * (nodeRadius + 2);
        const ex = p2.x + Math.cos(a2) * (nodeRadius + 5);
        const ey = p2.y + Math.sin(a2) * (nodeRadius + 5);

        d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
        lx = 0.25 * sx + 0.5 * mx + 0.25 * ex;
        ly = 0.25 * sy + 0.5 * my + 0.25 * ey - 6;
      }

      edgesLayer.appendChild(
        svgEl('path', {
          d,
          class: pathClasses.join(' '),
          'marker-end': markerId,
        })
      );

      const pillWidth = Math.max(22, labelText.length * 8 + 10);
      edgesLayer.appendChild(
        svgEl('rect', {
          x: lx - pillWidth / 2,
          y: ly - 11,
          width: pillWidth,
          height: 16,
          rx: 5,
          class: `edge-label-bg ${isActiveEdge ? 'edge-label-bg--active' : ''}`,
        })
      );

      const lbl = svgEl('text', {
        x: lx,
        y: ly + 1,
        'text-anchor': 'middle',
        class: `edge-label ${edge.isEpsilon ? 'edge-label--epsilon' : ''} ${isActiveEdge ? 'edge-label--active' : ''}`,
      });
      lbl.textContent = labelText;
      edgesLayer.appendChild(lbl);
    }

    // Draw nodes
    const inputFinished = state.cursor >= state.candidate.length;
    for (const node of nodes) {
      const pos = positions.get(node.id);
      if (!pos) continue;

      const isActive = isDfa
        ? !snapshot.isDead && snapshot.currentDfaState === node.id
        : !snapshot.isDead && snapshot.currentNfaStates.includes(Number(node.id));

      const nodeClasses = ['state-node'];
      if (node.isStart) nodeClasses.push('state-node--start');
      if (node.isAccept) nodeClasses.push('state-node--accept');
      if (isActive) nodeClasses.push('state-node--active');
      if (isActive && inputFinished && snapshot.accepted) nodeClasses.push('state-node--accepted');
      if (state.selectedNodeId === node.id) nodeClasses.push('state-node--selected');

      const g = svgEl('g', {
        class: nodeClasses.join(' '),
        transform: `translate(${pos.x}, ${pos.y})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `State ${node.label}${node.isAccept ? ' accepting' : ''}${isActive ? ' active' : ''}`,
      });

      g.appendChild(svgEl('circle', { r: nodeRadius, class: 'state-circle' }));
      if (node.isAccept) {
        g.appendChild(svgEl('circle', { r: nodeRadius - 5, class: 'state-accept-ring' }));
      }

      const labelEl = svgEl('text', { y: 4, 'text-anchor': 'middle', class: 'state-name' });
      labelEl.textContent = node.label;
      g.appendChild(labelEl);

      if (node.sublabel && isDfa) {
        const subEl = svgEl('text', { y: nodeRadius + 16, 'text-anchor': 'middle', class: 'state-sublabel' });
        subEl.textContent = node.sublabel;
        g.appendChild(subEl);
      }

      g.addEventListener('click', () => {
        state.selectedNodeId = state.selectedNodeId === node.id ? null : node.id;
        renderInspector();
        renderDiagram();
      });

      nodesLayer.appendChild(g);
    }
  }

  function renderInspector() {
    const box = $('node-inspector');
    if (!box || !engine.dfa || !engine.nfa) return;
    if (!state.selectedNodeId) {
      box.textContent = 'Click any state node in the diagram to inspect its NFA subset mapping and outgoing transitions.';
      return;
    }

    if (state.viewMode === 'dfa') {
      const s = engine.dfa.statesById[state.selectedNodeId];
      if (!s) return;
      const transList = Object.entries(s.transitions)
        .map(([sym, t]) => `'${sym}'→${t ?? '∅'}`)
        .join(', ');
      box.textContent = `${s.id} = NFA {${s.nfaStates.join(', ')}} | ${s.isStart ? 'Start ' : ''}${s.isAccept ? 'Accepting' : 'Non-accepting'} | δ: ${transList || 'none'}`;
    } else {
      const s = engine.nfa.states[Number(state.selectedNodeId)];
      if (!s) return;
      const symList = Object.entries(s.transitions)
        .map(([sym, targets]) => `'${sym}'→{${targets.join(',')}}`)
        .join(', ');
      const epsList = s.epsilon.length ? `ε→{${s.epsilon.join(',')}}` : 'no ε';
      box.textContent = `${s.label} | ${s.isStart ? 'Start ' : ''}${s.isAccept ? 'Accepting' : 'Intermediate'} | ${epsList}${symList ? ` | ${symList}` : ''}`;
    }
  }

  function renderTape() {
    const tape = $('char-tape');
    if (!tape) return;
    tape.replaceChildren();

    const chars = [...state.candidate];
    if (chars.length === 0) {
      const emptyCell = document.createElement('span');
      emptyCell.className = 'tape-cell tape-cell--empty';
      emptyCell.textContent = 'ε (empty string)';
      tape.appendChild(emptyCell);
      return;
    }

    const snap = engine.getSnapshot();
    chars.forEach((ch, idx) => {
      const cell = document.createElement('span');
      cell.className = 'tape-cell';
      if (idx < state.cursor) {
        const stepRec = snap.history[idx];
        cell.classList.add(stepRec?.dead ? 'tape-cell--dead' : 'tape-cell--consumed');
      } else if (idx === state.cursor) {
        cell.classList.add('tape-cell--current');
      } else {
        cell.classList.add('tape-cell--pending');
      }
      cell.textContent = ch === ' ' ? '␣' : ch;
      tape.appendChild(cell);
    });
  }

  function renderBanner() {
    const banner = $('outcome-banner');
    const title = $('outcome-title');
    const detail = $('outcome-detail');
    if (!banner || !title || !detail) return;

    banner.className = 'outcome-banner';

    if (state.compileError) {
      banner.classList.add('outcome-banner--rejected');
      title.textContent = 'REGEX SYNTAX ERROR';
      detail.textContent = state.compileError;
      return;
    }

    const snap = engine.getSnapshot();
    const total = [...state.candidate].length;
    const finished = state.cursor >= total;

    if (snap.isDead) {
      banner.classList.add('outcome-banner--rejected');
      title.textContent = 'REJECTED (TRAP STATE ∅)';
      const last = snap.history[snap.history.length - 1];
      detail.textContent = last
        ? `No valid transition on '${last.char}' at step ${last.step}. Consumed "${snap.consumed}".`
        : 'Automaton entered dead state.';
      return;
    }

    if (finished) {
      if (snap.accepted) {
        banner.classList.add('outcome-banner--accepted');
        title.textContent = 'ACCEPTED';
        detail.textContent = `Full string "${state.candidate}" accepted in ${snap.currentDfaState} (NFA {${snap.currentNfaStates.join(', ')}}).`;
      } else {
        banner.classList.add('outcome-banner--rejected');
        title.textContent = 'REJECTED';
        detail.textContent = `Input "${state.candidate}" ended in non-accepting state ${snap.currentDfaState} (NFA {${snap.currentNfaStates.join(', ')}}).`;
      }
      return;
    }

    if (state.cursor === 0) {
      banner.classList.add('outcome-banner--ready');
      title.textContent = 'READY TO STEP';
      detail.textContent = `Start state ${snap.currentDfaState} (ε-closure {${snap.currentNfaStates.join(', ')}}). ${total} character(s) queued.`;
    } else {
      banner.classList.add('outcome-banner--stepping');
      title.textContent = `STEPPING (${state.cursor} / ${total})`;
      detail.textContent = `Active DFA: ${snap.currentDfaState} | Active NFA: {${snap.currentNfaStates.join(', ')}} | Consumed: "${snap.consumed}"`;
    }
  }

  function renderTransitionTable() {
    const container = $('transition-table-wrap');
    if (!container) return;
    container.replaceChildren();

    if (state.compileError || !engine.dfa) {
      const p = document.createElement('p');
      p.className = 'muted-note';
      p.textContent = 'Transition table unavailable until regex compiles cleanly.';
      container.appendChild(p);
      return;
    }

    const tableData = engine.getTransitionTable();
    const snap = engine.getSnapshot();
    const lastStep = snap.history[snap.history.length - 1] || null;
    const table = document.createElement('table');
    table.className = 'transition-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');

    if (state.viewMode === 'dfa') {
      const headers = ['DFA State', 'NFA Subset', ...tableData.alphabet];
      for (const h of headers) {
        const th = document.createElement('th');
        th.textContent = h;
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      for (const row of tableData.rows) {
        const tr = document.createElement('tr');
        if (!snap.isDead && snap.currentDfaState === row.stateId) {
          tr.classList.add('table-row--active');
        }
        const stateCell = document.createElement('td');
        stateCell.className = 'mono-cell';
        const prefix = row.isStart ? '→ ' : '';
        const suffix = row.isAccept ? ' *' : '';
        stateCell.textContent = `${prefix}${row.stateId}${suffix}`;
        tr.appendChild(stateCell);

        const subsetCell = document.createElement('td');
        subsetCell.className = 'mono-cell subset-cell';
        subsetCell.textContent = `{${row.nfaStates.join(', ')}}`;
        tr.appendChild(subsetCell);

        for (const sym of tableData.alphabet) {
          const td = document.createElement('td');
          td.className = 'mono-cell';
          const target = row.transitions[sym];
          td.textContent = target ?? '∅';
          if (target === null) td.classList.add('dead-cell');
          if (lastStep && lastStep.fromDfaState === row.stateId && lastStep.char === sym) {
            td.classList.add('table-cell--taken');
          }
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
    } else {
      const headers = ['NFA State', 'ε', ...tableData.nfa.alphabet];
      for (const h of headers) {
        const th = document.createElement('th');
        th.textContent = h;
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      for (const s of tableData.nfa.states) {
        const tr = document.createElement('tr');
        if (!snap.isDead && snap.currentNfaStates.includes(s.id)) {
          tr.classList.add('table-row--active');
        }
        const stateCell = document.createElement('td');
        stateCell.className = 'mono-cell';
        stateCell.textContent = `${s.isStart ? '→ ' : ''}${s.label}${s.isAccept ? ' *' : ''}`;
        tr.appendChild(stateCell);

        const epsCell = document.createElement('td');
        epsCell.className = 'mono-cell';
        epsCell.textContent = s.epsilon.length ? `{${s.epsilon.map((id) => `n${id}`).join(', ')}}` : '—';
        tr.appendChild(epsCell);

        for (const sym of tableData.nfa.alphabet) {
          const td = document.createElement('td');
          td.className = 'mono-cell';
          const targets = s.transitions[sym] || [];
          td.textContent = targets.length ? `{${targets.map((id) => `n${id}`).join(', ')}}` : '—';
          if (lastStep && lastStep.fromNfaStates.includes(s.id) && lastStep.char === sym) {
            td.classList.add('table-cell--taken');
          }
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
    }

    container.appendChild(table);
  }

  function renderTraceLog() {
    const log = $('trace-log');
    if (!log) return;
    log.replaceChildren();

    if (state.compileError || !engine.dfa) return;
    const snap = engine.getSnapshot();

    const initItem = document.createElement('li');
    initItem.className = 'trace-item trace-item--init';
    initItem.textContent = `Init: DFA ${engine.dfa.startState} | ε-closure(n${engine.nfa.startState}) = {${engine.dfa.statesById[engine.dfa.startState].nfaStates.join(', ')}}`;
    log.appendChild(initItem);

    for (const rec of snap.history) {
      const li = document.createElement('li');
      li.className = `trace-item ${rec.dead ? 'trace-item--dead' : rec.accepted ? 'trace-item--accept' : ''}`;
      const dfaTrans = rec.toDfaState ? `${rec.fromDfaState} → ${rec.toDfaState}` : `${rec.fromDfaState ?? '∅'} → ∅`;
      const nfaTrans = rec.toNfaStates.length ? `{${rec.toNfaStates.join(', ')}}` : '∅';
      li.textContent = `Step ${rec.step} ['${rec.char}']: DFA ${dfaTrans} | NFA ${nfaTrans}`;
      log.appendChild(li);
    }
  }

  function renderMetrics() {
    const nfaCount = $('metric-nfa-states');
    const dfaCount = $('metric-dfa-states');
    const alphaCount = $('metric-alphabet');
    if (state.compileError || !engine.nfa || !engine.dfa) {
      if (nfaCount) nfaCount.textContent = '—';
      if (dfaCount) dfaCount.textContent = '—';
      if (alphaCount) alphaCount.textContent = '—';
      return;
    }
    if (nfaCount) nfaCount.textContent = String(engine.nfa.states.length);
    if (dfaCount) dfaCount.textContent = String(engine.dfa.states.length);
    if (alphaCount) alphaCount.textContent = engine.dfa.alphabet.length ? engine.dfa.alphabet.join(' ') : 'ε';
  }

  function renderAll() {
    renderMetrics();
    renderBanner();
    renderTape();
    renderDiagram();
    renderInspector();
    renderTransitionTable();
    renderTraceLog();

    const stepBtn = $('step-btn');
    const runBtn = $('run-btn');
    const autoplayBtn = $('autoplay-btn');
    const total = [...state.candidate].length;
    const done = Boolean(state.compileError) || state.cursor >= total;
    if (stepBtn) stepBtn.disabled = done;
    if (runBtn) runBtn.disabled = Boolean(state.compileError);
    if (autoplayBtn) autoplayBtn.disabled = Boolean(state.compileError);
  }

  function compileFromInput() {
    stopAutoplay();
    const pattern = $('regex-input').value;
    state.candidate = $('test-input').value;
    state.cursor = 0;
    state.selectedNodeId = null;

    try {
      engine.compileRegex(pattern);
      state.compileError = null;
    } catch (err) {
      state.compileError = err.message;
    }
    renderAll();
  }

  function resetSimulation() {
    stopAutoplay();
    state.candidate = $('test-input').value;
    state.cursor = 0;
    if (!state.compileError && engine.dfa) {
      engine.reset();
    }
    renderAll();
  }

  function stepOnce() {
    if (state.compileError || !engine.dfa) return false;
    const chars = [...state.candidate];
    if (state.cursor >= chars.length) {
      stopAutoplay();
      return false;
    }
    engine.stepChar(chars[state.cursor]);
    state.cursor += 1;
    renderAll();
    if (state.cursor >= chars.length) {
      stopAutoplay();
    }
    return true;
  }

  function simulateAll() {
    stopAutoplay();
    if (state.compileError || !engine.dfa) return;
    state.candidate = $('test-input').value;
    engine.simulate(state.candidate);
    state.cursor = [...state.candidate].length;
    renderAll();
  }

  function toggleAutoplay() {
    if (state.autoplayTimer !== null) {
      stopAutoplay();
      return;
    }
    if (state.compileError || !engine.dfa) return;
    const chars = [...state.candidate];
    if (state.cursor >= chars.length) {
      resetSimulation();
    }
    const btn = $('autoplay-btn');
    if (btn) {
      btn.textContent = 'Pause';
      btn.setAttribute('aria-pressed', 'true');
    }
    state.autoplayTimer = setInterval(() => {
      if (!stepOnce()) {
        stopAutoplay();
      }
    }, 650);
  }

  $('compile-btn')?.addEventListener('click', compileFromInput);
  $('step-btn')?.addEventListener('click', stepOnce);
  $('run-btn')?.addEventListener('click', simulateAll);
  $('reset-btn')?.addEventListener('click', resetSimulation);
  $('autoplay-btn')?.addEventListener('click', toggleAutoplay);

  $('regex-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') compileFromInput();
  });

  $('test-input')?.addEventListener('input', () => {
    resetSimulation();
  });

  const setViewMode = (mode) => {
    state.viewMode = mode;
    state.selectedNodeId = null;
    $('mode-dfa')?.setAttribute('aria-pressed', String(mode === 'dfa'));
    $('mode-nfa')?.setAttribute('aria-pressed', String(mode === 'nfa'));
    renderAll();
  };

  $('mode-dfa')?.addEventListener('click', () => setViewMode('dfa'));
  $('mode-nfa')?.addEventListener('click', () => setViewMode('nfa'));

  document.querySelectorAll('[data-preset-regex]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('regex-input').value = btn.dataset.presetRegex;
      $('test-input').value = btn.dataset.presetInput ?? '';
      compileFromInput();
    });
  });

  // Initial compilation on load
  compileFromInput();
}

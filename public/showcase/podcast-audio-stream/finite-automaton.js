export const EPSILON = 'ε';
export const WILDCARD = '__ANY__';
export const DEAD_STATE = null;

const POSTFIX_OPERATORS = new Set(['*', '+', '?']);

/**
 * Formal Regular Expression Parser, Thompson NFA Builder,
 * Powerset Subset DFA Compiler, and Step-by-Step Visualizer Controller
 * for Podcast Audio Stream.
 */
export class PodcastAudioStreamAutomatonEngine {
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
   * Parses a regular expression, constructs its Thompson NFA (with epsilon transitions),
   * converts it to a deterministic finite automaton (DFA) via powerset subset construction,
   * and resets the simulation cursor to the start state.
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
   * Resets the step-by-step debugger cursor back to the automaton start state.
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
   * Advances both the DFA and NFA simulation by exactly one input character.
   */
  stepChar(char) {
    this.#assertCompiled();

    if (typeof char !== 'string' || char.length !== 1) {
      throw new RangeError('stepChar(char) requires a single-character string.');
    }

    const prevDfaState = this.currentDfaState;
    const prevNfaStates = [...this.currentNfaStates];

    let nextDfaState = null;
    let dfaEdgeSymbol = null;

    if (prevDfaState !== null) {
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
    this.alive = nextDfaState !== null;

    const isAccepting =
      nextDfaState !== null && this.dfa.acceptStates.includes(nextDfaState);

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
   * Simulates an entire candidate string from the start state for exact full-string matching.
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
      this.currentDfaState !== null &&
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
   * Returns structured transition tables for both the subset-constructed DFA
   * and the underlying Thompson NFA.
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
   * Returns a read-only snapshot of the current simulation state.
   */
  getSnapshot() {
    const isAccepting =
      this.compiled &&
      this.currentDfaState !== null &&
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
 * 1. Formal Regular Expression Parser (Recursive Descent -> AST)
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
        throw new SyntaxError(`Nested quantifier '${peek()}' at index ${cursor} requires grouping with parentheses.`);
      }
    }

    return node;
  }

  function parseAtom() {
    const ch = peek();

    if (ch === '(') {
      const openIdx = cursor;
      consume();
      const inner = parseExpression();
      if (peek() !== ')') {
        throw new SyntaxError(`Unmatched '(' opened at index ${openIdx}.`);
      }
      consume();
      return inner;
    }

    if (ch === '[') {
      return parseCharClass();
    }

    if (ch === ']') {
      throw new SyntaxError(`Unmatched ']' at index ${cursor}.`);
    }

    if (ch === '\\') {
      consume();
      if (peek() === null) {
        throw new SyntaxError(`Trailing escape '\\' at index ${cursor - 1}.`);
      }
      const escaped = parseEscapeChar(consume());
      return { type: 'literal', value: escaped };
    }

    if (ch === '.') {
      consume();
      return { type: 'wildcard' };
    }

    consume();
    return { type: 'literal', value: ch };
  }

  function parseEscapeChar(code) {
    switch (code) {
      case 'n':
        return '\n';
      case 't':
        return '\t';
      case 'r':
        return '\r';
      default:
        return code;
    }
  }

  function parseCharClass() {
    const openIdx = cursor;
    consume(); // '['

    if (peek() === '^') {
      throw new SyntaxError(`Negated character classes '[^...]' are not supported in finite-alphabet mode (index ${openIdx}).`);
    }

    const chars = [];
    const seen = new Set();

    const addChar = (c) => {
      if (!seen.has(c)) {
        seen.add(c);
        chars.push(c);
      }
    };

    while (peek() !== null && peek() !== ']') {
      let startChar;
      if (peek() === '\\') {
        consume();
        if (peek() === null) {
          throw new SyntaxError(`Unterminated escape inside character class at index ${cursor - 1}.`);
        }
        startChar = parseEscapeChar(consume());
      } else {
        startChar = consume();
      }

      if (peek() === '-' && cursor + 1 < pattern.length && pattern[cursor + 1] !== ']') {
        consume(); // '-'
        let endChar;
        if (peek() === '\\') {
          consume();
          if (peek() === null) {
            throw new SyntaxError(`Unterminated escape inside character class at index ${cursor - 1}.`);
          }
          endChar = parseEscapeChar(consume());
        } else {
          endChar = consume();
        }

        const startCode = startChar.charCodeAt(0);
        const endCode = endChar.charCodeAt(0);
        if (startCode > endCode) {
          throw new SyntaxError(`Out-of-order character range '${startChar}-${endChar}' in class at index ${openIdx}.`);
        }
        for (let code = startCode; code <= endCode; code += 1) {
          addChar(String.fromCharCode(code));
        }
      } else {
        addChar(startChar);
      }
    }

    if (peek() !== ']') {
      throw new SyntaxError(`Unterminated character class '[' opened at index ${openIdx}.`);
    }
    consume(); // ']'

    if (chars.length === 0) {
      throw new SyntaxError(`Empty character class '[]' at index ${openIdx}.`);
    }

    return chars
      .map((value) => ({ type: 'literal', value }))
      .reduce((acc, next) => ({ type: 'union', left: acc, right: next }));
  }

  const ast = parseExpression();
  if (peek() === ')') {
    throw new SyntaxError(`Unmatched ')' at index ${cursor}.`);
  }
  if (cursor < pattern.length) {
    throw new SyntaxError(`Unexpected token '${peek()}' at index ${cursor}.`);
  }

  return ast;
}

/* ============================================================================
 * 2. Thompson's Construction (AST -> Epsilon-NFA)
 * ========================================================================== */

function buildThompsonNfa(ast) {
  let nextId = 0;
  const statesById = new Map();

  function createState() {
    const id = nextId;
    nextId += 1;
    const state = { id, edges: [] };
    statesById.set(id, state);
    return id;
  }

  function addEdge(from, symbol, to) {
    statesById.get(from).edges.push({ from, symbol, to });
  }

  function compileNode(node) {
    switch (node.type) {
      case 'epsilon': {
        const start = createState();
        const accept = createState();
        addEdge(start, EPSILON, accept);
        return { start, accept };
      }

      case 'literal': {
        const start = createState();
        const accept = createState();
        addEdge(start, node.value, accept);
        return { start, accept };
      }

      case 'wildcard': {
        const start = createState();
        const accept = createState();
        addEdge(start, WILDCARD, accept);
        return { start, accept };
      }

      case 'concat': {
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        // Merge right.start into left.accept (valid since Thompson start states have in-degree 0).
        const mergedState = statesById.get(right.start);
        for (const edge of mergedState.edges) {
          addEdge(left.accept, edge.symbol, edge.to);
        }
        statesById.delete(right.start);
        const accept = right.accept === right.start ? left.accept : right.accept;
        return { start: left.start, accept };
      }

      case 'union': {
        const start = createState();
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        const accept = createState();

        addEdge(start, EPSILON, left.start);
        addEdge(start, EPSILON, right.start);
        addEdge(left.accept, EPSILON, accept);
        addEdge(right.accept, EPSILON, accept);

        return { start, accept };
      }

      case 'star': {
        const start = createState();
        const inner = compileNode(node.expr);
        const accept = createState();

        addEdge(start, EPSILON, inner.start);
        addEdge(start, EPSILON, accept);
        addEdge(inner.accept, EPSILON, inner.start);
        addEdge(inner.accept, EPSILON, accept);

        return { start, accept };
      }

      case 'plus': {
        const start = createState();
        const inner = compileNode(node.expr);
        const accept = createState();

        addEdge(start, EPSILON, inner.start);
        addEdge(inner.accept, EPSILON, inner.start);
        addEdge(inner.accept, EPSILON, accept);

        return { start, accept };
      }

      case 'optional': {
        const start = createState();
        const inner = compileNode(node.expr);
        const accept = createState();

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

  // Renumber surviving states sequentially 0..N-1 for deterministic display.
  const sortedOldIds = [...statesById.keys()].sort((a, b) => a - b);
  const renumber = new Map();
  sortedOldIds.forEach((oldId, idx) => renumber.set(oldId, idx));

  const states = [];
  const transitions = [];
  const alphabetSet = new Set();
  let hasWildcard = false;

  for (const oldId of sortedOldIds) {
    const newId = renumber.get(oldId);
    const oldState = statesById.get(oldId);
    const edges = oldState.edges.map((edge) => {
      const mapped = {
        from: newId,
        symbol: edge.symbol,
        to: renumber.get(edge.to)
      };
      if (mapped.symbol === WILDCARD) {
        hasWildcard = true;
      } else if (mapped.symbol !== EPSILON) {
        alphabetSet.add(mapped.symbol);
      }
      transitions.push(mapped);
      return mapped;
    });

    states.push({
      id: newId,
      edges,
      isStart: oldId === fragment.start,
      isAccept: oldId === fragment.accept
    });
  }

  const startState = renumber.get(fragment.start);
  const acceptState = renumber.get(fragment.accept);
  const stateMap = Object.fromEntries(states.map((s) => [s.id, s]));

  return {
    startState,
    acceptStates: [acceptState],
    states,
    stateMap,
    transitions,
    alphabet: [...alphabetSet].sort(),
    hasWildcard
  };
}

/* ============================================================================
 * 3. Powerset Subset Construction (Epsilon-NFA -> DFA)
 * ========================================================================== */

function computeEpsilonClosure(nfa, stateIds) {
  const closure = new Set(stateIds);
  const stack = [...stateIds];
  const epsilonEdges = [];

  while (stack.length > 0) {
    const current = stack.pop();
    const stateObj = nfa.stateMap[current];
    if (!stateObj) continue;

    for (const edge of stateObj.edges) {
      if (edge.symbol === EPSILON) {
        epsilonEdges.push(edge);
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

function moveNfa(nfa, stateIds, symbol, includeWildcard = true) {
  const targets = new Set();
  const directEdges = [];

  for (const id of stateIds) {
    const stateObj = nfa.stateMap[id];
    if (!stateObj) continue;
    for (const edge of stateObj.edges) {
      const matches =
        edge.symbol === symbol || (includeWildcard && edge.symbol === WILDCARD);
      if (matches) {
        targets.add(edge.to);
        directEdges.push(edge);
      }
    }
  }

  return {
    states: [...targets].sort((a, b) => a - b),
    directEdges
  };
}

function stepNfaStates(nfa, activeStateIds, char) {
  const moved = moveNfa(nfa, activeStateIds, char, true);
  const closed = computeEpsilonClosure(nfa, moved.states);
  return {
    nextStates: closed.states,
    directEdges: moved.directEdges,
    epsilonEdges: closed.epsilonEdges
  };
}

function subsetConstruction(nfa) {
  const alphabet = [...nfa.alphabet];
  const acceptSet = new Set(nfa.acceptStates);

  const initialClosure = computeEpsilonClosure(nfa, [nfa.startState]).states;
  const keyToId = new Map();
  const states = [];
  const transitionsList = [];
  const queue = [];

  function registerState(nfaStateList, isStart = false) {
    const key = nfaStateList.join(',');
    if (keyToId.has(key)) {
      return keyToId.get(key);
    }

    const id = `D${states.length}`;
    const isAccept = nfaStateList.some((sId) => acceptSet.has(sId));
    const stateObj = {
      id,
      nfaStates: nfaStateList,
      isStart,
      isAccept,
      transitions: {},
      wildcardTarget: null
    };

    keyToId.set(key, id);
    states.push(stateObj);
    queue.push(stateObj);
    return id;
  }

  const startState = registerState(initialClosure, true);

  while (queue.length > 0) {
    const current = queue.shift();

    for (const sym of alphabet) {
      const moved = moveNfa(nfa, current.nfaStates, sym, true);
      if (moved.states.length === 0) continue;

      const closure = computeEpsilonClosure(nfa, moved.states).states;
      if (closure.length === 0) continue;

      const targetId = registerState(closure, false);
      current.transitions[sym] = targetId;
      transitionsList.push({
        from: current.id,
        symbol: sym,
        to: targetId
      });
    }

    if (nfa.hasWildcard) {
      const movedAny = moveNfa(nfa, current.nfaStates, WILDCARD, false);
      if (movedAny.states.length > 0) {
        const closureAny = computeEpsilonClosure(nfa, movedAny.states).states;
        if (closureAny.length > 0) {
          const targetId = registerState(closureAny, false);
          current.wildcardTarget = targetId;
          transitionsList.push({
            from: current.id,
            symbol: WILDCARD,
            to: targetId
          });
        }
      }
    }
  }

  const acceptStates = states.filter((s) => s.isAccept).map((s) => s.id);
  const stateMap = Object.fromEntries(states.map((s) => [s.id, s]));

  return {
    startState,
    acceptStates,
    states,
    stateMap,
    transitionsList,
    alphabet,
    hasWildcard: nfa.hasWildcard
  };
}

/* ============================================================================
 * 4. Interactive Browser UI Controller (SVG Visualizer + Step Debugger)
 * ========================================================================== */

const PRESET_PATTERNS = [
  {
    name: 'Episode Code Matcher',
    pattern: '(EP|LIVE)-[0-9]+',
    sample: 'EP-142',
    rejectSample: 'POD-142'
  },
  {
    name: 'HLS Sync Frame',
    pattern: '(0|1)*01',
    sample: '10101',
    rejectSample: '10110'
  },
  {
    name: 'Audio Codec & Bitrate',
    pattern: '(MP3|AAC)-(128|320)?k',
    sample: 'AAC-320k',
    rejectSample: 'WAV-320k'
  },
  {
    name: 'Chapter Tag Loop',
    pattern: 'ch-(a|b)*c',
    sample: 'ch-abbac',
    rejectSample: 'ch-abba'
  }
];

function formatSymbolLabel(sym) {
  if (sym === WILDCARD) return 'ANY (.)';
  if (sym === ' ') return '␠';
  return sym;
}

function groupRangeLabel(symbols) {
  if (symbols.length <= 4) {
    return symbols.map(formatSymbolLabel).join(', ');
  }
  const allSingle = symbols.every((s) => s.length === 1);
  if (allSingle) {
    const sorted = [...symbols].sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0));
    const runs = [];
    let start = sorted[0];
    let prev = sorted[0];
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i].charCodeAt(0) === prev.charCodeAt(0) + 1) {
        prev = sorted[i];
      } else {
        runs.push(start === prev ? start : `${start}–${prev}`);
        start = sorted[i];
        prev = sorted[i];
      }
    }
    runs.push(start === prev ? start : `${start}–${prev}`);
    if (runs.join(', ').length <= 16) {
      return runs.join(', ');
    }
  }
  return `${symbols.slice(0, 3).map(formatSymbolLabel).join(', ')} (+${symbols.length - 3})`;
}

function computeLayeredPositions(nodes, edges, startId) {
  const adj = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (e.from !== e.to && adj.has(e.from)) {
      adj.get(e.from).push(e.to);
    }
  }

  const level = new Map();
  const queue = [startId];
  level.set(startId, 0);

  while (queue.length > 0) {
    const u = queue.shift();
    const nextLvl = level.get(u) + 1;
    for (const v of adj.get(u) ?? []) {
      if (!level.has(v)) {
        level.set(v, nextLvl);
        queue.push(v);
      }
    }
  }

  for (const n of nodes) {
    if (!level.has(n.id)) {
      level.set(n.id, 0);
    }
  }

  const layers = new Map();
  for (const n of nodes) {
    const lvl = level.get(n.id);
    if (!layers.has(lvl)) layers.set(lvl, []);
    layers.get(lvl).push(n);
  }

  const sortedLevels = [...layers.keys()].sort((a, b) => a - b);
  const maxRows = Math.max(1, ...[...layers.values()].map((arr) => arr.length));

  const xSpacing = sortedLevels.length > 6 ? 132 : 156;
  const ySpacing = maxRows > 3 ? 98 : 114;
  const padX = 95;
  const padY = 82;

  const width = Math.max(760, padX * 2 + Math.max(0, sortedLevels.length - 1) * xSpacing);
  const height = Math.max(360, padY * 2 + Math.max(0, maxRows - 1) * ySpacing);

  const positions = new Map();
  sortedLevels.forEach((lvl, colIdx) => {
    const colNodes = layers.get(lvl);
    const totalColHeight = (colNodes.length - 1) * ySpacing;
    const startY = height / 2 - totalColHeight / 2;
    const x = padX + colIdx * xSpacing;

    colNodes.forEach((n, rowIdx) => {
      positions.set(n.id, {
        x,
        y: startY + rowIdx * ySpacing,
        level: lvl
      });
    });
  });

  return { positions, width, height };
}

function mountAutomatonVisualizer(root) {
  const get = (id) => root.querySelector(`#${id}`) ?? document.getElementById(id);

  const engine = new PodcastAudioStreamAutomatonEngine();
  let viewMode = 'dfa'; // 'dfa' | 'nfa'
  let autoTimer = null;
  let lastStep = null;
  let compileError = null;

  const regexInput = get('regex-input');
  const testInput = get('test-string-input');
  const svgEl = get('automaton-svg');
  const tapeEl = get('character-tape');
  const bannerEl = get('outcome-banner');
  const tableHeadEl = get('transition-table-head');
  const tableBodyEl = get('transition-table-body');
  const traceEl = get('trace-log');
  const presetSelect = get('preset-select');

  function stopAuto() {
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
      const autoBtn = get('btn-auto-step');
      if (autoBtn) {
        autoBtn.textContent = 'Auto-Step';
        autoBtn.classList.remove('active');
      }
    }
  }

  function compileFromInputs() {
    stopAuto();
    lastStep = null;
    compileError = null;
    const pattern = regexInput ? regexInput.value : '';
    try {
      engine.compileRegex(pattern);
    } catch (err) {
      compileError = err.message;
    }
    render();
  }

  function resetCandidateRun() {
    stopAuto();
    lastStep = null;
    if (!compileError && engine.compiled) {
      engine.resetSimulation();
    }
    render();
  }

  function stepOneCharacter() {
    if (compileError || !engine.compiled) return false;
    const candidate = testInput ? testInput.value : '';
    const snap = engine.getSnapshot();
    if (snap.stepIndex >= candidate.length) {
      stopAuto();
      return false;
    }
    lastStep = engine.stepChar(candidate[snap.stepIndex]);
    render();
    return engine.getSnapshot().stepIndex < candidate.length;
  }

  function runFullSimulation() {
    stopAuto();
    if (compileError || !engine.compiled) return;
    const candidate = testInput ? testInput.value : '';
    const result = engine.simulate(candidate);
    lastStep = result.steps.length > 0 ? result.steps[result.steps.length - 1] : null;
    render();
  }

  function renderTelemetry(snap) {
    const stateBadge = get('active-state-badge');
    const stepBadge = get('step-counter-badge');
    const countBadge = get('state-count-badge');
    const alphabetBadge = get('alphabet-badge');

    if (compileError || !engine.compiled) {
      if (stateBadge) stateBadge.textContent = 'SYNTAX ERROR';
      if (stepBadge) stepBadge.textContent = '0 / 0';
      if (countBadge) countBadge.textContent = '—';
      if (alphabetBadge) alphabetBadge.textContent = '—';
      return;
    }

    if (stateBadge) {
      if (viewMode === 'dfa') {
        stateBadge.textContent = snap.currentDfaState ?? 'DEAD (∅)';
      } else {
        stateBadge.textContent =
          snap.currentNfaStates.length > 0
            ? `{${snap.currentNfaStates.map((id) => `q${id}`).join(', ')}}`
            : '∅';
      }
    }

    const candidate = testInput ? testInput.value : '';
    if (stepBadge) stepBadge.textContent = `${snap.stepIndex} / ${candidate.length}`;
    if (countBadge) {
      countBadge.textContent = `${engine.dfa.states.length} DFA / ${engine.nfa.states.length} NFA`;
    }
    if (alphabetBadge) {
      const syms = [...engine.dfa.alphabet.map(formatSymbolLabel)];
      if (engine.dfa.hasWildcard) syms.push('ANY (.)');
      alphabetBadge.textContent = syms.length > 0 ? `{${syms.join(', ')}}` : '{ε}';
    }
  }

  function renderBanner(snap) {
    if (!bannerEl) return;
    bannerEl.className = 'outcome-banner';

    if (compileError) {
      bannerEl.classList.add('outcome-banner--rejected');
      bannerEl.innerHTML = `
        <span class="banner-badge">PARSE ERROR</span>
        <span class="banner-text">${escapeHtml(compileError)}</span>
      `;
      return;
    }

    const candidate = testInput ? testInput.value : '';
    const finished = snap.stepIndex >= candidate.length;

    if (!snap.alive) {
      bannerEl.classList.add('outcome-banner--rejected');
      bannerEl.innerHTML = `
        <span class="banner-badge">REJECTED · DEAD TRAP</span>
        <span class="banner-text">No valid transition at index ${snap.stepIndex - 1} ('${escapeHtml(lastStep?.char ?? '')}'). Input "${escapeHtml(candidate)}" is rejected.</span>
      `;
      return;
    }

    if (finished) {
      if (snap.isAccepting) {
        bannerEl.classList.add('outcome-banner--accepted');
        bannerEl.innerHTML = `
          <span class="banner-badge">ACCEPTED</span>
          <span class="banner-text">Exact match verified! Ended in accepting state <strong>${escapeHtml(snap.currentDfaState)}</strong> after ${candidate.length} step(s).</span>
        `;
      } else {
        bannerEl.classList.add('outcome-banner--rejected');
        bannerEl.innerHTML = `
          <span class="banner-badge">REJECTED</span>
          <span class="banner-text">Consumed all ${candidate.length} character(s) and halted in non-accepting state <strong>${escapeHtml(snap.currentDfaState)}</strong>.</span>
        `;
      }
      return;
    }

    if (snap.stepIndex === 0) {
      bannerEl.classList.add('outcome-banner--idle');
      bannerEl.innerHTML = `
        <span class="banner-badge">READY</span>
        <span class="banner-text">Automaton compiled at start state <strong>${escapeHtml(snap.currentDfaState)}</strong>. Click <strong>Step Char</strong> or <strong>Simulate Full</strong>.</span>
      `;
      return;
    }

    bannerEl.classList.add('outcome-banner--stepping');
    bannerEl.innerHTML = `
      <span class="banner-badge">STEPPING</span>
      <span class="banner-text">Consumed <code>"${escapeHtml(snap.consumed)}"</code> → currently in <strong>${escapeHtml(snap.currentDfaState)}</strong> (${snap.isAccepting ? 'accepting prefix' : 'intermediate state'}).</span>
    `;
  }

  function renderTape(snap) {
    if (!tapeEl) return;
    tapeEl.replaceChildren();

    const candidate = testInput ? testInput.value : '';
    if (candidate.length === 0) {
      const emptyCell = document.createElement('span');
      emptyCell.className = 'tape-cell tape-cell--epsilon';
      emptyCell.textContent = 'ε (empty string)';
      tapeEl.append(emptyCell);
      return;
    }

    for (let i = 0; i < candidate.length; i += 1) {
      const cell = document.createElement('span');
      cell.className = 'tape-cell';
      if (i < snap.stepIndex) {
        const stepObj = snap.steps[i];
        cell.classList.add(stepObj?.alive ? 'tape-cell--consumed' : 'tape-cell--rejected');
      } else if (i === snap.stepIndex) {
        cell.classList.add('tape-cell--next');
      }
      cell.textContent = candidate[i] === ' ' ? '␠' : candidate[i];
      tapeEl.append(cell);
    }
  }

  function renderDiagram(snap) {
    if (!svgEl) return;
    svgEl.replaceChildren();

    if (compileError || !engine.compiled) return;

    const svgNs = 'http://www.w3.org/2000/svg';
    const createSvg = (tag, attrs = {}) => {
      const el = document.createElementNS(svgNs, tag);
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
      }
      return el;
    };

    const isDfa = viewMode === 'dfa';
    const nodes = isDfa
      ? engine.dfa.states.map((s) => ({
          id: s.id,
          label: s.id,
          subLabel: `{${s.nfaStates.map((id) => `q${id}`).join(',')}}`,
          isStart: s.isStart,
          isAccept: s.isAccept
        }))
      : engine.nfa.states.map((s) => ({
          id: `q${s.id}`,
          rawId: s.id,
          label: `q${s.id}`,
          subLabel: '',
          isStart: s.isStart,
          isAccept: s.isAccept
        }));

    const rawEdges = isDfa
      ? engine.dfa.transitionsList.map((e) => ({
          from: e.from,
          to: e.to,
          symbol: e.symbol
        }))
      : engine.nfa.transitions.map((e) => ({
          from: `q${e.from}`,
          to: `q${e.to}`,
          symbol: e.symbol
        }));

    const startId = isDfa ? engine.dfa.startState : `q${engine.nfa.startState}`;
    const { positions, width, height } = computeLayeredPositions(nodes, rawEdges, startId);
    svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const defs = createSvg('defs');
    const makeMarker = (id, color) => {
      const marker = createSvg('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: 8,
        refY: 5,
        markerWidth: 6,
        markerHeight: 6,
        orient: 'auto-start-reverse'
      });
      marker.append(createSvg('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: color }));
      return marker;
    };
    defs.append(
      makeMarker('fa-arrow-default', '#71717a'),
      makeMarker('fa-arrow-epsilon', '#c084fc'),
      makeMarker('fa-arrow-active', '#22d3ee'),
      makeMarker('fa-arrow-start', '#fbbf24')
    );
    svgEl.append(defs);

    const groupedMap = new Map();
    for (const edge of rawEdges) {
      const key = `${edge.from}=>${edge.to}`;
      if (!groupedMap.has(key)) {
        groupedMap.set(key, {
          from: edge.from,
          to: edge.to,
          symbols: [],
          hasEpsilon: false
        });
      }
      const entry = groupedMap.get(key);
      if (edge.symbol === EPSILON) {
        entry.hasEpsilon = true;
      } else {
        entry.symbols.push(edge.symbol);
      }
    }

    const activeDfaEdgeKey =
      isDfa && lastStep && lastStep.fromState && lastStep.toState
        ? `${lastStep.fromState}=>${lastStep.toState}`
        : null;

    const activeNfaEdgeSet = new Set();
    if (!isDfa && lastStep) {
      for (const e of lastStep.nfaDirectEdges ?? []) {
        activeNfaEdgeSet.add(`q${e.from}=>q${e.to}`);
      }
      for (const e of lastStep.nfaEpsilonEdges ?? []) {
        activeNfaEdgeSet.add(`q${e.from}=>q${e.to}`);
      }
    }

    const radius = 26;
    const edgesLayer = createSvg('g', { class: 'fa-edges-layer' });

    for (const [key, group] of groupedMap.entries()) {
      const p1 = positions.get(group.from);
      const p2 = positions.get(group.to);
      if (!p1 || !p2) continue;

      const labelParts = [];
      if (group.hasEpsilon) labelParts.push(EPSILON);
      if (group.symbols.length > 0) labelParts.push(groupRangeLabel(group.symbols));
      const edgeLabel = labelParts.join(', ');

      const isActiveEdge = isDfa ? key === activeDfaEdgeKey : activeNfaEdgeSet.has(key);
      const isPureEpsilon = group.hasEpsilon && group.symbols.length === 0;

      const edgeClass = [
        'fa-edge',
        isPureEpsilon ? 'fa-edge--epsilon' : '',
        isActiveEdge ? 'fa-edge--active' : ''
      ]
        .filter(Boolean)
        .join(' ');

      const markerId = isActiveEdge
        ? 'url(#fa-arrow-active)'
        : isPureEpsilon
          ? 'url(#fa-arrow-epsilon)'
          : 'url(#fa-arrow-default)';

      let pathD = '';
      let labelX = 0;
      let labelY = 0;

      if (group.from === group.to) {
        const sx = p1.x - 12;
        const sy = p1.y - radius + 3;
        const ex = p1.x + 12;
        const ey = p1.y - radius + 3;
        pathD = `M ${sx} ${sy} C ${p1.x - 30} ${p1.y - 76}, ${p1.x + 30} ${p1.y - 76}, ${ex} ${ey}`;
        labelX = p1.x;
        labelY = p1.y - 68;
      } else {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;

        const hasReverse = groupedMap.has(`${group.to}=>${group.from}`);
        const isBackward = p2.level <= p1.level;
        let curveOffset = 0;
        if (hasReverse) {
          curveOffset = 28;
        } else if (isBackward) {
          curveOffset = 58;
        }

        const nx = -uy;
        const ny = ux;
        const midX = (p1.x + p2.x) / 2 + nx * curveOffset;
        const midY = (p1.y + p2.y) / 2 + ny * curveOffset;

        const sx = p1.x + ux * radius;
        const sy = p1.y + uy * radius;
        const ex = p2.x - ux * (radius + 4);
        const ey = p2.y - uy * (radius + 4);

        if (curveOffset === 0) {
          pathD = `M ${sx} ${sy} L ${ex} ${ey}`;
          labelX = midX;
          labelY = midY - 10;
        } else {
          const ctrlX = (p1.x + p2.x) / 2 + nx * curveOffset * 1.8;
          const ctrlY = (p1.y + p2.y) / 2 + ny * curveOffset * 1.8;
          pathD = `M ${sx} ${sy} Q ${ctrlX} ${ctrlY} ${ex} ${ey}`;
          labelX = 0.25 * sx + 0.5 * ctrlX + 0.25 * ex;
          labelY = 0.25 * sy + 0.5 * ctrlY + 0.25 * ey - 6;
        }
      }

      const pathEl = createSvg('path', {
        d: pathD,
        class: edgeClass,
        'marker-end': markerId
      });
      edgesLayer.append(pathEl);

      const labelBg = createSvg('rect', {
        x: labelX - Math.max(12, edgeLabel.length * 4 + 6),
        y: labelY - 10,
        width: Math.max(24, edgeLabel.length * 8 + 12),
        height: 18,
        rx: 5,
        class: `fa-edge-pill ${isActiveEdge ? 'fa-edge-pill--active' : ''}`
      });
      const textEl = createSvg('text', {
        x: labelX,
        y: labelY + 2,
        'text-anchor': 'middle',
        class: `fa-edge-label ${isPureEpsilon ? 'fa-edge-label--epsilon' : ''} ${isActiveEdge ? 'fa-edge-label--active' : ''}`
      });
      textEl.textContent = edgeLabel;
      edgesLayer.append(labelBg, textEl);
    }

    const startPos = positions.get(startId);
    if (startPos) {
      edgesLayer.append(
        createSvg('line', {
          x1: startPos.x - 66,
          y1: startPos.y,
          x2: startPos.x - radius - 6,
          y2: startPos.y,
          class: 'fa-start-arrow',
          'marker-end': 'url(#fa-arrow-start)'
        })
      );
      const startLabel = createSvg('text', {
        x: startPos.x - 70,
        y: startPos.y - 8,
        'text-anchor': 'end',
        class: 'fa-start-text'
      });
      startLabel.textContent = 'START';
      edgesLayer.append(startLabel);
    }

    svgEl.append(edgesLayer);

    const nodesLayer = createSvg('g', { class: 'fa-nodes-layer' });
    const activeNfaSet = new Set(snap.currentNfaStates);

    for (const node of nodes) {
      const pos = positions.get(node.id);
      if (!pos) continue;

      const isActive = isDfa
        ? snap.currentDfaState === node.id
        : activeNfaSet.has(node.rawId);

      const nodeGroup = createSvg('g', {
        class: [
          'fa-node',
          node.isStart ? 'fa-node--start' : '',
          node.isAccept ? 'fa-node--accept' : '',
          isActive ? 'fa-node--active' : ''
        ]
          .filter(Boolean)
          .join(' ')
      });

      if (isActive) {
        nodeGroup.append(
          createSvg('circle', {
            cx: pos.x,
            cy: pos.y,
            r: radius + 9,
            class: 'fa-node-pulse'
          })
        );
      }

      nodeGroup.append(
        createSvg('circle', {
          cx: pos.x,
          cy: pos.y,
          r: radius,
          class: 'fa-node-circle'
        })
      );

      if (node.isAccept) {
        nodeGroup.append(
          createSvg('circle', {
            cx: pos.x,
            cy: pos.y,
            r: radius - 5,
            class: 'fa-node-accept-ring'
          })
        );
      }

      const title = createSvg('text', {
        x: pos.x,
        y: pos.y + 4,
        'text-anchor': 'middle',
        class: 'fa-node-label'
      });
      title.textContent = node.label;
      nodeGroup.append(title);

      if (node.subLabel) {
        const sub = createSvg('text', {
          x: pos.x,
          y: pos.y + radius + 15,
          'text-anchor': 'middle',
          class: 'fa-node-sublabel'
        });
        sub.textContent = node.subLabel;
        nodeGroup.append(sub);
      }

      nodesLayer.append(nodeGroup);
    }

    svgEl.append(nodesLayer);
  }

  function renderTransitionTable(snap) {
    if (!tableHeadEl || !tableBodyEl) return;
    tableHeadEl.replaceChildren();
    tableBodyEl.replaceChildren();

    if (compileError || !engine.compiled) return;
    const table = engine.getTransitionTable();

    const headRow = document.createElement('tr');
    if (viewMode === 'dfa') {
      const headers = ['State', 'NFA Subset', ...table.alphabet.map(formatSymbolLabel)];
      if (table.hasWildcard) headers.push('ANY (.)');
      headers.forEach((label) => {
        const th = document.createElement('th');
        th.textContent = label;
        headRow.append(th);
      });
      tableHeadEl.append(headRow);

      for (const row of table.rows) {
        const tr = document.createElement('tr');
        if (snap.currentDfaState === row.id) {
          tr.classList.add('table-row--active');
        }
        const stateTd = document.createElement('td');
        stateTd.className = 'state-cell';
        const tags = [];
        if (row.isStart) tags.push('→');
        if (row.isAccept) tags.push('◎');
        stateTd.textContent = `${tags.join('')} ${row.id}`.trim();

        const nfaTd = document.createElement('td');
        nfaTd.className = 'subset-cell';
        nfaTd.textContent = row.nfaLabel;

        tr.append(stateTd, nfaTd);

        for (const sym of table.alphabet) {
          const td = document.createElement('td');
          const target = row.transitions[sym];
          td.textContent = target ?? '∅';
          if (!target) td.classList.add('dead-cell');
          tr.append(td);
        }

        if (table.hasWildcard) {
          const td = document.createElement('td');
          td.textContent = row.wildcardTarget ?? '∅';
          if (!row.wildcardTarget) td.classList.add('dead-cell');
          tr.append(td);
        }

        tableBodyEl.append(tr);
      }
    } else {
      const headers = ['NFA State', EPSILON, ...table.nfa.alphabet.map(formatSymbolLabel)];
      if (table.nfa.hasWildcard) headers.push('ANY (.)');
      headers.forEach((label) => {
        const th = document.createElement('th');
        th.textContent = label;
        headRow.append(th);
      });
      tableHeadEl.append(headRow);

      const activeSet = new Set(snap.currentNfaStates);
      for (const row of table.nfa.states) {
        const tr = document.createElement('tr');
        if (activeSet.has(row.id)) {
          tr.classList.add('table-row--active');
        }
        const stateTd = document.createElement('td');
        stateTd.className = 'state-cell';
        const tags = [];
        if (row.isStart) tags.push('→');
        if (row.isAccept) tags.push('◎');
        stateTd.textContent = `${tags.join('')} ${row.label}`.trim();
        tr.append(stateTd);

        const epsTd = document.createElement('td');
        epsTd.textContent =
          row.epsilonTargets.length > 0
            ? `{${row.epsilonTargets.map((id) => `q${id}`).join(', ')}}`
            : '∅';
        if (row.epsilonTargets.length === 0) epsTd.classList.add('dead-cell');
        tr.append(epsTd);

        for (const sym of table.nfa.alphabet) {
          const td = document.createElement('td');
          const targets = row.transitions[sym] ?? [];
          td.textContent = targets.length > 0 ? `{${targets.map((id) => `q${id}`).join(', ')}}` : '∅';
          if (targets.length === 0) td.classList.add('dead-cell');
          tr.append(td);
        }

        if (table.nfa.hasWildcard) {
          const td = document.createElement('td');
          const targets = row.wildcardTargets ?? [];
          td.textContent = targets.length > 0 ? `{${targets.map((id) => `q${id}`).join(', ')}}` : '∅';
          if (targets.length === 0) td.classList.add('dead-cell');
          tr.append(td);
        }

        tableBodyEl.append(tr);
      }
    }
  }

  function renderTrace(snap) {
    if (!traceEl) return;
    traceEl.replaceChildren();
    if (snap.steps.length === 0) {
      const li = document.createElement('li');
      li.className = 'trace-empty';
      li.textContent = 'No characters consumed yet. Step through input to record state transitions.';
      traceEl.append(li);
      return;
    }

    for (const step of [...snap.steps].reverse()) {
      const li = document.createElement('li');
      li.className = step.alive ? 'trace-item' : 'trace-item trace-item--dead';
      const fromLbl = step.fromState ?? 'DEAD';
      const toLbl = step.toState ?? 'DEAD (∅)';
      li.textContent = `#${step.step} '${step.char}' : ${fromLbl} → ${toLbl} · NFA {${step.toNfaStates.map((id) => `q${id}`).join(',') || '∅'}}`;
      traceEl.append(li);
    }
  }

  function render() {
    const snap = engine.compiled
      ? engine.getSnapshot()
      : {
          compiled: false,
          currentDfaState: null,
          currentNfaStates: [],
          stepIndex: 0,
          consumed: '',
          alive: false,
          isAccepting: false,
          steps: []
        };
    renderTelemetry(snap);
    renderBanner(snap);
    renderTape(snap);
    renderDiagram(snap);
    renderTransitionTable(snap);
    renderTrace(snap);
  }

  function escapeHtml(text) {
    return String(text)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  if (presetSelect) {
    PRESET_PATTERNS.forEach((preset, idx) => {
      const option = document.createElement('option');
      option.value = String(idx);
      option.textContent = `${preset.name}: ${preset.pattern}`;
      presetSelect.append(option);
    });

    presetSelect.addEventListener('change', () => {
      const preset = PRESET_PATTERNS[Number(presetSelect.value)];
      if (!preset) return;
      if (regexInput) regexInput.value = preset.pattern;
      if (testInput) testInput.value = preset.sample;
      compileFromInputs();
    });
  }

  get('btn-compile')?.addEventListener('click', compileFromInputs);
  get('btn-step')?.addEventListener('click', stepOneCharacter);
  get('btn-simulate')?.addEventListener('click', runFullSimulation);
  get('btn-reset')?.addEventListener('click', resetCandidateRun);

  get('btn-auto-step')?.addEventListener('click', (e) => {
    if (autoTimer) {
      stopAuto();
      return;
    }
    if (compileError || !engine.compiled) return;
    const candidate = testInput ? testInput.value : '';
    if (engine.getSnapshot().stepIndex >= candidate.length) {
      resetCandidateRun();
    }
    e.currentTarget.textContent = 'Pause';
    e.currentTarget.classList.add('active');
    autoTimer = setInterval(() => {
      const hasMore = stepOneCharacter();
      if (!hasMore) stopAuto();
    }, 450);
  });

  get('btn-view-dfa')?.addEventListener('click', () => {
    viewMode = 'dfa';
    const dfaBtn = get('btn-view-dfa');
    const nfaBtn = get('btn-view-nfa');
    dfaBtn?.classList.add('active');
    dfaBtn?.setAttribute('aria-pressed', 'true');
    nfaBtn?.classList.remove('active');
    nfaBtn?.setAttribute('aria-pressed', 'false');
    render();
  });

  get('btn-view-nfa')?.addEventListener('click', () => {
    viewMode = 'nfa';
    const dfaBtn = get('btn-view-dfa');
    const nfaBtn = get('btn-view-nfa');
    nfaBtn?.classList.add('active');
    nfaBtn?.setAttribute('aria-pressed', 'true');
    dfaBtn?.classList.remove('active');
    dfaBtn?.setAttribute('aria-pressed', 'false');
    render();
  });

  regexInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      compileFromInputs();
    }
  });

  testInput?.addEventListener('input', () => {
    resetCandidateRun();
  });

  if (regexInput && !regexInput.value) {
    regexInput.value = PRESET_PATTERNS[0].pattern;
  }
  if (testInput && !testInput.value) {
    testInput.value = PRESET_PATTERNS[0].sample;
  }

  compileFromInputs();
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-podcast-audio-stream-automaton]');
  if (root) {
    mountAutomatonVisualizer(root);
  }
}

export const EPSILON = 'ε';
export const WILDCARD = '__ANY__';
export const DEAD_STATE = null;

const POSTFIX_OPERATORS = new Set(['*', '+', '?']);
const MAX_DFA_STATES = 512;

export const TRAVEL_ODYSSEY_PRESETS = [
  {
    id: 'flight-code',
    label: 'Flight Route Code — (ODY|EXP)-[0-9]+',
    pattern: '(ODY|EXP)-[0-9]+',
    sample: 'ODY-402'
  },
  {
    id: 'hub-union',
    label: 'Expedition Hubs — (TYO|KIX|KEF|PUQ)',
    pattern: '(TYO|KIX|KEF|PUQ)',
    sample: 'KEF'
  },
  {
    id: 'beacon-ending',
    label: 'Binary Beacon (NFA→DFA) — (0|1)*01',
    pattern: '(0|1)*01',
    sample: '1001'
  },
  {
    id: 'classic-abb',
    label: 'Classic Subset Benchmark — (a|b)*abb',
    pattern: '(a|b)*abb',
    sample: 'ababb'
  },
  {
    id: 'gear-tag',
    label: 'Gear Manifest Tag — TREK(ER|ING)?',
    pattern: 'TREK(ER|ING)?',
    sample: 'TREKING'
  },
  {
    id: 'gate-wildcard',
    label: 'Terminal Gate Wildcard — GATE-[A-C].',
    pattern: 'GATE-[A-C].',
    sample: 'GATE-B7'
  }
];

/**
 * Formal Regular Expression compiler and Finite State Automaton simulator
 * for Travel Odyssey using Thompson's construction (NFA with epsilon moves)
 * and powerset subset construction (deterministic DFA).
 */
export class TravelOdysseyAutomatonEngine {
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
   * Parses a regular expression into an AST, builds its Thompson NFA,
   * compiles the equivalent DFA via subset construction, and resets simulation state.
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
   * Resets the interactive debugger cursor back to the automaton start state.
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
   * Advances both DFA and NFA simulation by exactly one character.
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

    const nfaStep = advanceNfaStates(this.nfa, prevNfaStates, char);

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
   * Returns a defensive snapshot of the current simulation cursor.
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
 * 1. Formal Regular Expression Parser (Recursive Descent -> AST)
 * ========================================================================== */

function parseRegexToAst(pattern) {
  let cursor = 0;

  const peek = () => (cursor < pattern.length ? pattern[cursor] : null);
  const consume = () => {
    const ch = pattern[cursor];
    cursor += 1;
    return ch;
  };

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
      throw new SyntaxError(
        `Unexpected quantifier '${ch}' with nothing to repeat at index ${cursor}.`
      );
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
        throw new SyntaxError(
          `Nested quantifier '${peek()}' at index ${cursor} requires parentheses.`
        );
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
      return { type: 'literal', value: decodeEscapeChar(consume()) };
    }

    if (ch === '.') {
      consume();
      return { type: 'wildcard' };
    }

    consume();
    return { type: 'literal', value: ch };
  }

  function decodeEscapeChar(code) {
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

  function readClassChar() {
    if (peek() === '\\') {
      consume();
      if (peek() === null) {
        throw new SyntaxError(`Unterminated escape in character class at index ${cursor - 1}.`);
      }
      return decodeEscapeChar(consume());
    }
    return consume();
  }

  function parseCharClass() {
    const openIdx = cursor;
    consume(); // '['

    if (peek() === '^') {
      throw new SyntaxError(
        `Negated character classes '[^...]' are not supported (index ${openIdx}).`
      );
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
      const startChar = readClassChar();

      if (peek() === '-' && cursor + 1 < pattern.length && pattern[cursor + 1] !== ']') {
        consume(); // '-'
        const endChar = readClassChar();
        const startCode = startChar.charCodeAt(0);
        const endCode = endChar.charCodeAt(0);
        if (startCode > endCode) {
          throw new SyntaxError(
            `Out-of-order range '${startChar}-${endChar}' in character class at index ${openIdx}.`
          );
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
    consume();

    if (chars.length === 0) {
      throw new SyntaxError(`Empty character class '[]' at index ${openIdx}.`);
    }

    return { type: 'charClass', chars };
  }

  const ast = parseExpression();
  if (peek() !== null) {
    throw new SyntaxError(`Unexpected token '${peek()}' at index ${cursor}.`);
  }
  return ast;
}

/* ============================================================================
 * 2. Thompson's Construction (AST -> Epsilon-NFA)
 * ========================================================================== */

function buildThompsonNfa(ast) {
  let nextId = 0;
  const states = [];
  const transitions = [];
  const alphabetSet = new Set();
  let hasWildcard = false;

  const createState = () => {
    const id = nextId;
    nextId += 1;
    const state = { id, edges: [] };
    states.push(state);
    return id;
  };

  const addEdge = (from, to, symbol) => {
    const edge = { from, to, symbol };
    states[from].edges.push(edge);
    transitions.push(edge);
    if (symbol === WILDCARD) {
      hasWildcard = true;
    } else if (symbol !== EPSILON) {
      alphabetSet.add(symbol);
    }
  };

  function compileNode(node) {
    switch (node.type) {
      case 'epsilon': {
        const start = createState();
        const accept = createState();
        addEdge(start, accept, EPSILON);
        return { start, accept };
      }

      case 'literal': {
        const start = createState();
        const accept = createState();
        addEdge(start, accept, node.value);
        return { start, accept };
      }

      case 'wildcard': {
        const start = createState();
        const accept = createState();
        addEdge(start, accept, WILDCARD);
        return { start, accept };
      }

      case 'charClass': {
        const start = createState();
        const accept = createState();
        for (const ch of node.chars) {
          addEdge(start, accept, ch);
        }
        return { start, accept };
      }

      case 'concat': {
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        addEdge(left.accept, right.start, EPSILON);
        return { start: left.start, accept: right.accept };
      }

      case 'union': {
        const start = createState();
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        const accept = createState();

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

        addEdge(start, inner.start, EPSILON);
        addEdge(inner.accept, inner.start, EPSILON);
        addEdge(inner.accept, accept, EPSILON);
        return { start, accept };
      }

      case 'optional': {
        const start = createState();
        const inner = compileNode(node.expr);
        const accept = createState();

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
  const alphabet = Array.from(alphabetSet).sort();

  return {
    startState: fragment.start,
    acceptStates: [fragment.accept],
    states,
    transitions,
    alphabet,
    hasWildcard
  };
}

/* ============================================================================
 * 3. Powerset Subset Construction (NFA -> Deterministic DFA)
 * ========================================================================== */

function computeEpsilonClosure(nfa, seedStates) {
  const visited = new Set(seedStates);
  const stack = [...seedStates];
  const epsilonEdges = [];

  while (stack.length > 0) {
    const stateId = stack.pop();
    const state = nfa.states[stateId];
    if (!state) continue;

    for (const edge of state.edges) {
      if (edge.symbol === EPSILON) {
        epsilonEdges.push({ from: edge.from, to: edge.to, symbol: EPSILON });
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          stack.push(edge.to);
        }
      }
    }
  }

  return {
    states: Array.from(visited).sort((a, b) => a - b),
    epsilonEdges
  };
}

function moveNfa(nfa, stateSet, symbol) {
  const targets = new Set();
  const directEdges = [];

  for (const stateId of stateSet) {
    const state = nfa.states[stateId];
    if (!state) continue;

    for (const edge of state.edges) {
      if (edge.symbol === symbol || (symbol !== WILDCARD && edge.symbol === WILDCARD)) {
        targets.add(edge.to);
        directEdges.push({ from: edge.from, to: edge.to, symbol: edge.symbol });
      }
    }
  }

  return {
    targets: Array.from(targets).sort((a, b) => a - b),
    directEdges
  };
}

function advanceNfaStates(nfa, activeStates, char) {
  const moved = moveNfa(nfa, activeStates, char);
  if (moved.targets.length === 0) {
    return {
      nextStates: [],
      directEdges: [],
      epsilonEdges: []
    };
  }
  const closure = computeEpsilonClosure(nfa, moved.targets);
  return {
    nextStates: closure.states,
    directEdges: moved.directEdges,
    epsilonEdges: closure.epsilonEdges
  };
}

function subsetConstruction(nfa) {
  const nfaAcceptSet = new Set(nfa.acceptStates);
  const subsetKeyToDfaId = new Map();
  const states = [];
  const stateMap = {};
  const transitions = [];
  const queue = [];

  const registerSubset = (nfaStates, isStart = false) => {
    const key = nfaStates.join(',');
    if (subsetKeyToDfaId.has(key)) {
      return subsetKeyToDfaId.get(key);
    }

    if (states.length >= MAX_DFA_STATES) {
      throw new RangeError(
        `DFA state count exceeded limit (${MAX_DFA_STATES}); simplify pattern.`
      );
    }

    const id = `D${states.length}`;
    const isAccept = nfaStates.some((q) => nfaAcceptSet.has(q));
    const stateObj = {
      id,
      nfaStates: [...nfaStates],
      isStart,
      isAccept,
      transitions: {},
      wildcardTarget: null
    };

    subsetKeyToDfaId.set(key, id);
    states.push(stateObj);
    stateMap[id] = stateObj;
    queue.push(stateObj);
    return id;
  };

  const startClosure = computeEpsilonClosure(nfa, [nfa.startState]).states;
  const startStateId = registerSubset(startClosure, true);

  while (queue.length > 0) {
    const current = queue.shift();

    for (const sym of nfa.alphabet) {
      const moved = moveNfa(nfa, current.nfaStates, sym);
      if (moved.targets.length === 0) continue;

      const closure = computeEpsilonClosure(nfa, moved.targets).states;
      const targetId = registerSubset(closure, false);
      current.transitions[sym] = targetId;
      transitions.push({ from: current.id, to: targetId, symbol: sym });
    }

    if (nfa.hasWildcard) {
      const movedWild = moveNfa(nfa, current.nfaStates, WILDCARD);
      if (movedWild.targets.length > 0) {
        const wildClosure = computeEpsilonClosure(nfa, movedWild.targets).states;
        const wildTargetId = registerSubset(wildClosure, false);
        current.wildcardTarget = wildTargetId;
        transitions.push({ from: current.id, to: wildTargetId, symbol: WILDCARD });
      }
    }
  }

  return {
    startState: startStateId,
    acceptStates: states.filter((s) => s.isAccept).map((s) => s.id),
    alphabet: [...nfa.alphabet],
    hasWildcard: nfa.hasWildcard,
    states,
    stateMap,
    transitions
  };
}

/* ============================================================================
 * 4. Interactive Browser UI & SVG Diagram Renderer
 * ========================================================================== */

function formatSymbolLabel(sym) {
  if (sym === WILDCARD) return '. (any)';
  if (sym === ' ') return '␣';
  if (sym === '\t') return '\\t';
  if (sym === '\n') return '\\n';
  return sym;
}

function compactEdgeLabels(symbols) {
  if (symbols.length <= 3) {
    return symbols.map(formatSymbolLabel).join(', ');
  }
  const hasWild = symbols.includes(WILDCARD);
  const literals = symbols.filter((s) => s !== WILDCARD).sort();
  if (literals.length >= 6) {
    const first = formatSymbolLabel(literals[0]);
    const last = formatSymbolLabel(literals[literals.length - 1]);
    return hasWild ? `${first}..${last}, .` : `${first}..${last} (${literals.length})`;
  }
  return `${literals.slice(0, 2).map(formatSymbolLabel).join(', ')} +${literals.length - 2}`;
}

function computeLayeredLayout(nodeIds, startId, adjacency, width, height) {
  const depthMap = new Map();
  const queue = [];

  if (startId !== undefined && startId !== null) {
    depthMap.set(startId, 0);
    queue.push(startId);
  }

  while (queue.length > 0) {
    const id = queue.shift();
    const depth = depthMap.get(id);
    const neighbors = adjacency.get(id) || [];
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

  for (const id of nodeIds) {
    if (!depthMap.has(id)) {
      maxDepth += 1;
      depthMap.set(id, maxDepth);
    }
  }

  const layers = new Map();
  for (const id of nodeIds) {
    const d = depthMap.get(id);
    if (!layers.has(d)) layers.set(d, []);
    layers.get(d).push(id);
  }

  const sortedDepths = Array.from(layers.keys()).sort((a, b) => a - b);
  const padX = 88;
  const padY = 66;
  const usableW = Math.max(240, width - padX * 2);
  const usableH = Math.max(180, height - padY * 2);
  const colCount = Math.max(1, sortedDepths.length);

  const positions = new Map();
  sortedDepths.forEach((depth, colIdx) => {
    const group = layers.get(depth);
    const x =
      colCount === 1
        ? width / 2
        : padX + (colIdx / (colCount - 1)) * usableW;

    group.forEach((id, rowIdx) => {
      const y =
        group.length === 1
          ? height / 2
          : padY + ((rowIdx + 0.5) / group.length) * usableH;
      positions.set(id, { x, y });
    });
  });

  return positions;
}

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

export function bindTravelOdysseyAutomatonUI() {
  if (typeof document === 'undefined') return null;
  const root = document.querySelector('[data-travel-odyssey-automaton]');
  if (!root) return null;

  const engine = new TravelOdysseyAutomatonEngine();
  let viewMode = 'dfa';
  let autoTimer = null;
  let lastEdgeHighlight = null;

  const regexInput = document.getElementById('regex-input');
  const testStringInput = document.getElementById('test-string-input');
  const presetSelect = document.getElementById('preset-select');
  const compileBtn = document.getElementById('btn-compile');
  const stepBtn = document.getElementById('btn-step');
  const autoStepBtn = document.getElementById('btn-auto-step');
  const simulateBtn = document.getElementById('btn-simulate');
  const resetBtn = document.getElementById('btn-reset');
  const viewDfaBtn = document.getElementById('btn-view-dfa');
  const viewNfaBtn = document.getElementById('btn-view-nfa');

  const activeStateBadge = document.getElementById('active-state-badge');
  const stepCounterBadge = document.getElementById('step-counter-badge');
  const stateCountBadge = document.getElementById('state-count-badge');
  const alphabetBadge = document.getElementById('alphabet-badge');

  const tapeEl = document.getElementById('character-tape');
  const outcomeBanner = document.getElementById('outcome-banner');
  const svgEl = document.getElementById('automaton-svg');
  const tableHead = document.getElementById('transition-table-head');
  const tableBody = document.getElementById('transition-table-body');
  const tableMeta = document.getElementById('table-mode-meta');
  const traceFeed = document.getElementById('step-trace-feed');

  // Populate Travel Odyssey presets
  presetSelect.innerHTML = '';
  for (const preset of TRAVEL_ODYSSEY_PRESETS) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.label;
    presetSelect.appendChild(opt);
  }

  function stopAutoStep() {
    if (autoTimer !== null) {
      clearInterval(autoTimer);
      autoTimer = null;
      autoStepBtn.textContent = 'Auto-Step';
      autoStepBtn.classList.remove('is-running');
    }
  }

  function compileFromInputs() {
    stopAutoStep();
    lastEdgeHighlight = null;
    const pattern = regexInput.value;

    try {
      engine.compileRegex(pattern);
      renderAll();
    } catch (err) {
      renderCompileError(err.message);
    }
  }

  function renderCompileError(message) {
    outcomeBanner.className = 'outcome-banner outcome-banner--rejected';
    outcomeBanner.innerHTML = `
      <span class="outcome-pill">SYNTAX ERROR</span>
      <span>${escapeHtml(message)}</span>
    `;
    svgEl.innerHTML = '';
    tableHead.innerHTML = '';
    tableBody.innerHTML = '';
    activeStateBadge.textContent = 'ERR';
    stateCountBadge.textContent = '—';
    alphabetBadge.textContent = '—';
  }

  function renderTelemetry(snap, candidate) {
    const table = engine.getTransitionTable();

    if (viewMode === 'dfa') {
      activeStateBadge.textContent = snap.currentDfaState ?? 'DEAD (∅)';
    } else {
      activeStateBadge.textContent =
        snap.currentNfaStates.length > 0
          ? `{${snap.currentNfaStates.map((id) => `q${id}`).join(',')}}`
          : '∅ (DEAD)';
    }

    stepCounterBadge.textContent = `${snap.stepIndex} / ${candidate.length}`;
    stateCountBadge.textContent = `${table.states.length} DFA / ${table.nfa.states.length} NFA`;

    const alphaItems = table.alphabet.map(formatSymbolLabel);
    if (table.hasWildcard) alphaItems.push('. (wildcard)');
    alphabetBadge.textContent = alphaItems.length > 0 ? `{${alphaItems.join(', ')}}` : '{ε}';
  }

  function renderTape(snap, candidate) {
    tapeEl.innerHTML = '';

    if (candidate.length === 0) {
      const emptyPill = document.createElement('span');
      emptyPill.className = 'tape-empty';
      emptyPill.textContent = 'ε (empty string — ready to evaluate)';
      tapeEl.appendChild(emptyPill);
      return;
    }

    for (let i = 0; i < candidate.length; i += 1) {
      const cell = document.createElement('div');
      cell.className = 'tape-cell';
      cell.textContent = candidate[i] === ' ' ? '␣' : candidate[i];

      if (i < snap.stepIndex) {
        const stepRec = snap.steps[i];
        cell.classList.add(stepRec && stepRec.alive ? 'tape-cell--consumed' : 'tape-cell--dead');
      } else if (i === snap.stepIndex) {
        cell.classList.add('tape-cell--cursor');
      } else {
        cell.classList.add('tape-cell--pending');
      }

      tapeEl.appendChild(cell);
    }
  }

  function renderOutcomeBanner(snap, candidate) {
    const finished = snap.stepIndex >= candidate.length;

    if (!snap.alive) {
      outcomeBanner.className = 'outcome-banner outcome-banner--rejected';
      outcomeBanner.innerHTML = `
        <span class="outcome-pill">REJECTED · DEAD STATE</span>
        <span>
          Trapped in sink state <code>∅</code> at step ${snap.stepIndex} after consuming
          <code>"${escapeHtml(snap.consumed)}"</code>. No valid transition exists.
        </span>
      `;
      return;
    }

    if (finished) {
      if (snap.isAccepting) {
        outcomeBanner.className = 'outcome-banner outcome-banner--accepted';
        outcomeBanner.innerHTML = `
          <span class="outcome-pill">ACCEPTED</span>
          <span>
            Input <code>"${escapeHtml(candidate)}"</code> matched pattern
            <code>/${escapeHtml(snap.pattern)}/</code> and halted in accepting state
            <strong>${escapeHtml(snap.currentDfaState)}</strong>.
          </span>
        `;
      } else {
        outcomeBanner.className = 'outcome-banner outcome-banner--rejected';
        outcomeBanner.innerHTML = `
          <span class="outcome-pill">REJECTED</span>
          <span>
            Input <code>"${escapeHtml(candidate)}"</code> exhausted at non-accepting state
            <strong>${escapeHtml(snap.currentDfaState)}</strong> (not in accept set).
          </span>
        `;
      }
      return;
    }

    const nextChar = candidate[snap.stepIndex];
    outcomeBanner.className = 'outcome-banner outcome-banner--stepping';
    outcomeBanner.innerHTML = `
      <span class="outcome-pill">DEBUGGING · STEP ${snap.stepIndex}/${candidate.length}</span>
      <span>
        At state <strong>${escapeHtml(snap.currentDfaState)}</strong>
        (NFA: <code>{${snap.currentNfaStates.map((id) => `q${id}`).join(', ')}}</code>).
        Next symbol: <code>'${escapeHtml(formatSymbolLabel(nextChar))}'</code>.
      </span>
    `;
  }

  function renderDiagram(snap) {
    svgEl.innerHTML = '';

    const defs = createSvgElement('defs');
    const markers = [
      { id: 'arrow-default', color: '#64748b' },
      { id: 'arrow-active', color: '#22d3ee' },
      { id: 'arrow-epsilon', color: '#a855f7' }
    ];
    for (const m of markers) {
      const marker = createSvgElement('marker', {
        id: m.id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse'
      });
      marker.appendChild(
        createSvgElement('path', {
          d: 'M 0 1 L 10 5 L 0 9 z',
          fill: m.color
        })
      );
      defs.appendChild(marker);
    }
    svgEl.appendChild(defs);

    const width = 760;
    const height = 380;

    if (viewMode === 'dfa') {
      renderDfaGraph(snap, width, height);
    } else {
      renderNfaGraph(snap, width, height);
    }
  }

  function renderDfaGraph(snap, width, height) {
    const dfa = engine.dfa;
    const nodeIds = dfa.states.map((s) => s.id);
    const adjacency = new Map();
    const edgeGroups = new Map();

    for (const s of dfa.states) {
      adjacency.set(s.id, []);
    }

    for (const edge of dfa.transitions) {
      adjacency.get(edge.from).push(edge.to);
      const key = `${edge.from}->${edge.to}`;
      if (!edgeGroups.has(key)) {
        edgeGroups.set(key, { from: edge.from, to: edge.to, symbols: [] });
      }
      edgeGroups.get(key).symbols.push(edge.symbol);
    }

    const positions = computeLayeredLayout(nodeIds, dfa.startState, adjacency, width, height);
    const edgeLayer = createSvgElement('g', { class: 'svg-edges-layer' });
    const nodeLayer = createSvgElement('g', { class: 'svg-nodes-layer' });

    for (const group of edgeGroups.values()) {
      const reverseExists = edgeGroups.has(`${group.to}->${group.from}`);
      const isHighlighted =
        lastEdgeHighlight &&
        lastEdgeHighlight.mode === 'dfa' &&
        lastEdgeHighlight.from === group.from &&
        lastEdgeHighlight.to === group.to;

      drawGraphEdge(
        edgeLayer,
        positions.get(group.from),
        positions.get(group.to),
        compactEdgeLabels(group.symbols),
        {
          isSelfLoop: group.from === group.to,
          curveOffset: reverseExists ? 26 : 0,
          isEpsilon: false,
          isHighlighted
        }
      );
    }

    const startPos = positions.get(dfa.startState);
    if (startPos) {
      drawStartArrow(edgeLayer, startPos);
    }

    for (const state of dfa.states) {
      const pos = positions.get(state.id);
      const isActive = snap.currentDfaState === state.id;
      const isDeadTrap = !snap.alive && state.id === snap.currentDfaState;
      drawStateNode(nodeLayer, pos, {
        label: state.id,
        subLabel: `{${state.nfaStates.map((q) => `q${q}`).join(',')}}`,
        isStart: state.isStart,
        isAccept: state.isAccept,
        isActive,
        isRejected: isDeadTrap
      });
    }

    svgEl.appendChild(edgeLayer);
    svgEl.appendChild(nodeLayer);
  }

  function renderNfaGraph(snap, width, height) {
    const nfa = engine.nfa;
    const nodeIds = nfa.states.map((s) => s.id);
    const adjacency = new Map();
    const edgeGroups = new Map();

    for (const s of nfa.states) {
      adjacency.set(s.id, []);
    }

    for (const edge of nfa.transitions) {
      adjacency.get(edge.from).push(edge.to);
      const key = `${edge.from}->${edge.to}`;
      if (!edgeGroups.has(key)) {
        edgeGroups.set(key, { from: edge.from, to: edge.to, symbols: [] });
      }
      edgeGroups.get(key).symbols.push(edge.symbol);
    }

    const positions = computeLayeredLayout(nodeIds, nfa.startState, adjacency, width, height);
    const edgeLayer = createSvgElement('g', { class: 'svg-edges-layer' });
    const nodeLayer = createSvgElement('g', { class: 'svg-nodes-layer' });
    const activeNfaSet = new Set(snap.currentNfaStates);

    for (const group of edgeGroups.values()) {
      const reverseExists = edgeGroups.has(`${group.to}->${group.from}`);
      const hasEps = group.symbols.includes(EPSILON);
      const isHighlighted =
        lastEdgeHighlight &&
        lastEdgeHighlight.mode === 'nfa' &&
        lastEdgeHighlight.edges.some((e) => e.from === group.from && e.to === group.to);

      const label = group.symbols
        .map((s) => (s === EPSILON ? 'ε' : formatSymbolLabel(s)))
        .join(',');

      drawGraphEdge(
        edgeLayer,
        positions.get(group.from),
        positions.get(group.to),
        label.length > 10 ? `${label.slice(0, 9)}…` : label,
        {
          isSelfLoop: group.from === group.to,
          curveOffset: reverseExists ? 22 : 0,
          isEpsilon: hasEps && group.symbols.length === 1,
          isHighlighted
        }
      );
    }

    const startPos = positions.get(nfa.startState);
    if (startPos) {
      drawStartArrow(edgeLayer, startPos);
    }

    const acceptSet = new Set(nfa.acceptStates);
    for (const state of nfa.states) {
      const pos = positions.get(state.id);
      drawStateNode(nodeLayer, pos, {
        label: `q${state.id}`,
        subLabel: null,
        isStart: state.id === nfa.startState,
        isAccept: acceptSet.has(state.id),
        isActive: activeNfaSet.has(state.id),
        isRejected: false,
        radius: nfa.states.length > 12 ? 19 : 23
      });
    }

    svgEl.appendChild(edgeLayer);
    svgEl.appendChild(nodeLayer);
  }

  function drawStartArrow(layer, pos) {
    const startX = Math.max(10, pos.x - 54);
    const endX = pos.x - 27;
    layer.appendChild(
      createSvgElement('path', {
        d: `M ${startX} ${pos.y} L ${endX} ${pos.y}`,
        class: 'start-entry-arrow',
        'marker-end': 'url(#arrow-active)'
      })
    );
  }

  function drawGraphEdge(layer, fromPos, toPos, label, opts) {
    const r = 26;
    const edgeClasses = ['transition-path'];
    if (opts.isEpsilon) edgeClasses.push('transition-path--epsilon');
    if (opts.isHighlighted) edgeClasses.push('transition-path--active');

    const marker = opts.isHighlighted
      ? 'url(#arrow-active)'
      : opts.isEpsilon
        ? 'url(#arrow-epsilon)'
        : 'url(#arrow-default)';

    let pathD;
    let labelX;
    let labelY;

    if (opts.isSelfLoop) {
      const x1 = fromPos.x - 10;
      const y1 = fromPos.y - r + 2;
      const x2 = fromPos.x + 10;
      const y2 = fromPos.y - r + 2;
      pathD = `M ${x1} ${y1} C ${fromPos.x - 34} ${fromPos.y - 76}, ${fromPos.x + 34} ${fromPos.y - 76}, ${x2} ${y2}`;
      labelX = fromPos.x;
      labelY = fromPos.y - 62;
    } else {
      const dx = toPos.x - fromPos.x;
      const dy = toPos.y - fromPos.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const nx = -uy;
      const ny = ux;

      const offset = opts.curveOffset || 0;
      const sx = fromPos.x + ux * r;
      const sy = fromPos.y + uy * r;
      const ex = toPos.x - ux * (r + 4);
      const ey = toPos.y - uy * (r + 4);
      const cx = (fromPos.x + toPos.x) / 2 + nx * offset;
      const cy = (fromPos.y + toPos.y) / 2 + ny * offset;

      pathD = `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`;
      labelX = (sx + 2 * cx + ex) / 4;
      labelY = (sy + 2 * cy + ey) / 4 - 6;
    }

    layer.appendChild(
      createSvgElement('path', {
        d: pathD,
        class: edgeClasses.join(' '),
        'marker-end': marker
      })
    );

    const pillW = Math.max(22, label.length * 7.2 + 10);
    layer.appendChild(
      createSvgElement('rect', {
        x: labelX - pillW / 2,
        y: labelY - 10,
        width: pillW,
        height: 18,
        rx: 6,
        class: opts.isHighlighted ? 'edge-label-bg edge-label-bg--active' : 'edge-label-bg'
      })
    );

    const textEl = createSvgElement('text', {
      x: labelX,
      y: labelY + 3,
      class: opts.isEpsilon ? 'edge-label edge-label--epsilon' : 'edge-label'
    });
    textEl.textContent = label;
    layer.appendChild(textEl);
  }

  function drawStateNode(layer, pos, opts) {
    const r = opts.radius || 25;
    const g = createSvgElement('g', {
      class: [
        'state-node',
        opts.isStart ? 'state-node--start' : '',
        opts.isAccept ? 'state-node--accept' : '',
        opts.isActive ? 'state-node--active' : '',
        opts.isRejected ? 'state-node--rejected' : ''
      ]
        .filter(Boolean)
        .join(' ')
    });

    if (opts.isActive) {
      g.appendChild(
        createSvgElement('circle', {
          cx: pos.x,
          cy: pos.y,
          r: r + 7,
          class: 'state-pulse-ring'
        })
      );
    }

    g.appendChild(
      createSvgElement('circle', {
        cx: pos.x,
        cy: pos.y,
        r,
        class: 'state-circle'
      })
    );

    if (opts.isAccept) {
      g.appendChild(
        createSvgElement('circle', {
          cx: pos.x,
          cy: pos.y,
          r: r - 5,
          class: 'state-accept-ring'
        })
      );
    }

    const labelEl = createSvgElement('text', {
      x: pos.x,
      y: pos.y + 4,
      class: 'state-label'
    });
    labelEl.textContent = opts.label;
    g.appendChild(labelEl);

    if (opts.subLabel) {
      const subEl = createSvgElement('text', {
        x: pos.x,
        y: pos.y + r + 15,
        class: 'state-subset-label'
      });
      subEl.textContent = opts.subLabel;
      g.appendChild(subEl);
    }

    layer.appendChild(g);
  }

  function renderTransitionTable(snap) {
    const table = engine.getTransitionTable();
    tableHead.innerHTML = '';
    tableBody.innerHTML = '';

    if (viewMode === 'dfa') {
      tableMeta.textContent = 'DFA Subset δ(state, symbol)';
      const headRow = document.createElement('tr');
      const cols = ['State', 'NFA Subset', ...table.alphabet.map(formatSymbolLabel)];
      if (table.hasWildcard) cols.push('. (any)');
      for (const col of cols) {
        const th = document.createElement('th');
        th.textContent = col;
        headRow.appendChild(th);
      }
      tableHead.appendChild(headRow);

      for (const row of table.rows) {
        const tr = document.createElement('tr');
        if (snap.currentDfaState === row.id) {
          tr.classList.add('table-row--active');
        }

        const stateTd = document.createElement('td');
        stateTd.innerHTML = `${row.isStart ? '→ ' : ''}${row.isAccept ? '◎ ' : ''}<strong>${escapeHtml(row.id)}</strong>`;
        tr.appendChild(stateTd);

        const subsetTd = document.createElement('td');
        subsetTd.className = 'mono-cell';
        subsetTd.textContent = row.nfaLabel;
        tr.appendChild(subsetTd);

        for (const sym of table.alphabet) {
          const td = document.createElement('td');
          td.className = 'mono-cell';
          td.textContent = row.transitions[sym] ?? '∅';
          tr.appendChild(td);
        }

        if (table.hasWildcard) {
          const td = document.createElement('td');
          td.className = 'mono-cell';
          td.textContent = row.wildcardTarget ?? '∅';
          tr.appendChild(td);
        }

        tableBody.appendChild(tr);
      }
    } else {
      tableMeta.textContent = 'Thompson NFA δ(q, symbol ∪ {ε})';
      const headRow = document.createElement('tr');
      const cols = ['State', 'ε-Transitions', ...table.nfa.alphabet.map(formatSymbolLabel)];
      if (table.nfa.hasWildcard) cols.push('. (any)');
      for (const col of cols) {
        const th = document.createElement('th');
        th.textContent = col;
        headRow.appendChild(th);
      }
      tableHead.appendChild(headRow);

      const activeNfaSet = new Set(snap.currentNfaStates);
      for (const row of table.nfa.states) {
        const tr = document.createElement('tr');
        if (activeNfaSet.has(row.id)) {
          tr.classList.add('table-row--active');
        }

        const stateTd = document.createElement('td');
        stateTd.innerHTML = `${row.isStart ? '→ ' : ''}${row.isAccept ? '◎ ' : ''}<strong>${escapeHtml(row.label)}</strong>`;
        tr.appendChild(stateTd);

        const epsTd = document.createElement('td');
        epsTd.className = 'mono-cell';
        epsTd.textContent =
          row.epsilonTargets.length > 0
            ? row.epsilonTargets.map((t) => `q${t}`).join(', ')
            : '—';
        tr.appendChild(epsTd);

        for (const sym of table.nfa.alphabet) {
          const td = document.createElement('td');
          td.className = 'mono-cell';
          const targets = row.transitions[sym] || [];
          td.textContent = targets.length > 0 ? targets.map((t) => `q${t}`).join(', ') : '—';
          tr.appendChild(td);
        }

        if (table.nfa.hasWildcard) {
          const td = document.createElement('td');
          td.className = 'mono-cell';
          td.textContent =
            row.wildcardTargets.length > 0
              ? row.wildcardTargets.map((t) => `q${t}`).join(', ')
              : '—';
          tr.appendChild(td);
        }

        tableBody.appendChild(tr);
      }
    }
  }

  function renderTrace(snap) {
    traceFeed.innerHTML = '';
    if (snap.steps.length === 0) {
      const item = document.createElement('div');
      item.className = 'trace-item trace-item--idle';
      item.textContent = 'Ready at start state. Click "Step Char →" or "Simulate Full".';
      traceFeed.appendChild(item);
      return;
    }

    for (const step of [...snap.steps].reverse()) {
      const item = document.createElement('div');
      item.className = `trace-item ${step.alive ? 'trace-item--alive' : 'trace-item--dead'}`;
      const fromLabel = step.fromState ?? '∅';
      const toLabel = step.toState ?? '∅ (DEAD)';
      const nfaTo =
        step.toNfaStates.length > 0
          ? `{${step.toNfaStates.map((q) => `q${q}`).join(',')}}`
          : '∅';
      item.innerHTML = `
        <span class="trace-step">#${step.step}</span>
        <span class="trace-char">'${escapeHtml(formatSymbolLabel(step.char))}'</span>
        <span class="trace-arrow">${escapeHtml(fromLabel)} → ${escapeHtml(toLabel)}</span>
        <span class="trace-nfa">NFA ${escapeHtml(nfaTo)}</span>
      `;
      traceFeed.appendChild(item);
    }
  }

  function renderAll() {
    if (!engine.compiled) return;
    const snap = engine.getSnapshot();
    const candidate = testStringInput.value;

    renderTelemetry(snap, candidate);
    renderTape(snap, candidate);
    renderOutcomeBanner(snap, candidate);
    renderDiagram(snap);
    renderTransitionTable(snap);
    renderTrace(snap);
  }

  function stepOnce() {
    if (!engine.compiled) return false;
    const candidate = testStringInput.value;
    const snap = engine.getSnapshot();
    if (snap.stepIndex >= candidate.length) {
      return false;
    }

    const ch = candidate[snap.stepIndex];
    const record = engine.stepChar(ch);
    lastEdgeHighlight =
      viewMode === 'dfa'
        ? { mode: 'dfa', from: record.fromState, to: record.toState }
        : {
            mode: 'nfa',
            edges: [...record.nfaDirectEdges, ...record.nfaEpsilonEdges]
          };

    renderAll();
    return snap.stepIndex + 1 < candidate.length;
  }

  compileBtn.addEventListener('click', compileFromInputs);

  regexInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') compileFromInputs();
  });

  testStringInput.addEventListener('input', () => {
    stopAutoStep();
    lastEdgeHighlight = null;
    if (engine.compiled) {
      engine.resetSimulation();
      renderAll();
    }
  });

  presetSelect.addEventListener('change', () => {
    const preset = TRAVEL_ODYSSEY_PRESETS.find((p) => p.id === presetSelect.value);
    if (!preset) return;
    regexInput.value = preset.pattern;
    testStringInput.value = preset.sample;
    compileFromInputs();
  });

  stepBtn.addEventListener('click', () => {
    stopAutoStep();
    stepOnce();
  });

  autoStepBtn.addEventListener('click', () => {
    if (autoTimer !== null) {
      stopAutoStep();
      return;
    }
    if (!engine.compiled) return;
    const candidate = testStringInput.value;
    if (engine.getSnapshot().stepIndex >= candidate.length) {
      engine.resetSimulation();
      lastEdgeHighlight = null;
      renderAll();
    }

    autoStepBtn.textContent = '⏸ Pause';
    autoStepBtn.classList.add('is-running');
    autoTimer = setInterval(() => {
      const hasMore = stepOnce();
      if (!hasMore) {
        stopAutoStep();
      }
    }, 520);
  });

  simulateBtn.addEventListener('click', () => {
    stopAutoStep();
    if (!engine.compiled) return;
    lastEdgeHighlight = null;
    engine.simulate(testStringInput.value);
    renderAll();
  });

  resetBtn.addEventListener('click', () => {
    stopAutoStep();
    if (!engine.compiled) return;
    lastEdgeHighlight = null;
    engine.resetSimulation();
    renderAll();
  });

  viewDfaBtn.addEventListener('click', () => {
    viewMode = 'dfa';
    viewDfaBtn.classList.add('active');
    viewNfaBtn.classList.remove('active');
    lastEdgeHighlight = null;
    renderAll();
  });

  viewNfaBtn.addEventListener('click', () => {
    viewMode = 'nfa';
    viewNfaBtn.classList.add('active');
    viewDfaBtn.classList.remove('active');
    lastEdgeHighlight = null;
    renderAll();
  });

  // Boot with default Travel Odyssey preset
  const initialPreset = TRAVEL_ODYSSEY_PRESETS[0];
  presetSelect.value = initialPreset.id;
  regexInput.value = initialPreset.pattern;
  testStringInput.value = initialPreset.sample;
  compileFromInputs();

  return engine;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      bindTravelOdysseyAutomatonUI();
    });
  } else {
    bindTravelOdysseyAutomatonUI();
  }
}

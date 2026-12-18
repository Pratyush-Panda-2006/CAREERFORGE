/**
 * Agency Studio — Regular Expression to NFA/DFA State Machine Compiler & Visualizer
 * Implements Shunting-Yard regex parsing, Thompson's NFA construction,
 * and Powerset Subset Construction for deterministic simulation.
 */

export const EPSILON = 'ε';
const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_PATTERN_LENGTH = 128;

const PRECEDENCE = Object.freeze({
  OR: 1,
  CONCAT: 2,
});

const UNARY_OPS = new Set(['STAR', 'PLUS', 'OPT']);
const PREV_ALLOWS_CONCAT = new Set(['LITERAL', 'RPAREN', 'STAR', 'PLUS', 'OPT']);
const CURR_ALLOWS_CONCAT = new Set(['LITERAL', 'LPAREN']);

/**
 * Tokenize a regular expression string into formal tokens, supporting backslash escapes.
 * @param {string} pattern
 * @returns {Array<{type: string, value?: string}>}
 */
function tokenizeRegex(pattern) {
  if (typeof pattern !== 'string') {
    throw new TypeError('Regular expression pattern must be a string.');
  }
  if (pattern.length === 0) {
    throw new SyntaxError('Regular expression pattern cannot be empty.');
  }
  if (pattern.length > MAX_PATTERN_LENGTH) {
    throw new RangeError(`Pattern exceeds maximum length of ${MAX_PATTERN_LENGTH} characters.`);
  }

  const chars = [...pattern];
  const tokens = [];

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (ch === '\\') {
      if (i + 1 >= chars.length) {
        throw new SyntaxError('Trailing escape character "\\" in regular expression.');
      }
      i += 1;
      tokens.push({ type: 'LITERAL', value: chars[i] });
    } else if (ch === '|') {
      tokens.push({ type: 'OR' });
    } else if (ch === '*') {
      tokens.push({ type: 'STAR' });
    } else if (ch === '+') {
      tokens.push({ type: 'PLUS' });
    } else if (ch === '?') {
      tokens.push({ type: 'OPT' });
    } else if (ch === '(') {
      tokens.push({ type: 'LPAREN' });
    } else if (ch === ')') {
      tokens.push({ type: 'RPAREN' });
    } else {
      tokens.push({ type: 'LITERAL', value: ch });
    }
  }

  return tokens;
}

/**
 * Validate token grammar and insert explicit concatenation operators.
 * @param {Array<{type: string, value?: string}>} tokens
 * @returns {Array<{type: string, value?: string}>}
 */
function insertExplicitConcat(tokens) {
  let depth = 0;
  const output = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const curr = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;

    if (curr.type === 'LPAREN') {
      depth += 1;
    } else if (curr.type === 'RPAREN') {
      depth -= 1;
      if (depth < 0) {
        throw new SyntaxError('Unmatched closing parenthesis ")" in regular expression.');
      }
      if (prev && prev.type === 'LPAREN') {
        throw new SyntaxError('Empty group "()" is not allowed in regular expression.');
      }
      if (prev && prev.type === 'OR') {
        throw new SyntaxError('Unexpected "|" before closing parenthesis ")".');
      }
    } else if (curr.type === 'OR') {
      if (!prev || prev.type === 'LPAREN' || prev.type === 'OR') {
        throw new SyntaxError('Alternation "|" requires a left-hand expression.');
      }
      if (i === tokens.length - 1) {
        throw new SyntaxError('Alternation "|" requires a right-hand expression.');
      }
    } else if (UNARY_OPS.has(curr.type)) {
      if (!prev || prev.type === 'LPAREN' || prev.type === 'OR') {
        throw new SyntaxError(`Quantifier "${curr.type.toLowerCase()}" has no preceding operand.`);
      }
      if (UNARY_OPS.has(prev.type)) {
        throw new SyntaxError('Stacked quantifiers without grouping are not allowed.');
      }
    }

    if (prev && PREV_ALLOWS_CONCAT.has(prev.type) && CURR_ALLOWS_CONCAT.has(curr.type)) {
      output.push({ type: 'CONCAT' });
    }
    output.push(curr);
  }

  if (depth !== 0) {
    throw new SyntaxError('Unclosed opening parenthesis "(" in regular expression.');
  }

  return output;
}

/**
 * Convert explicit-concatenation infix tokens to postfix (RPN) using Shunting-Yard.
 * @param {Array<{type: string, value?: string}>} tokens
 * @returns {Array<{type: string, value?: string}>}
 */
function toPostfix(tokens) {
  const output = [];
  const stack = [];

  for (const token of tokens) {
    if (token.type === 'LITERAL' || UNARY_OPS.has(token.type)) {
      output.push(token);
    } else if (token.type === 'LPAREN') {
      stack.push(token);
    } else if (token.type === 'RPAREN') {
      while (stack.length > 0 && stack[stack.length - 1].type !== 'LPAREN') {
        output.push(stack.pop());
      }
      stack.pop();
    } else {
      while (
        stack.length > 0 &&
        stack[stack.length - 1].type !== 'LPAREN' &&
        PRECEDENCE[stack[stack.length - 1].type] >= PRECEDENCE[token.type]
      ) {
        output.push(stack.pop());
      }
      stack.push(token);
    }
  }

  while (stack.length > 0) {
    output.push(stack.pop());
  }

  return output;
}

/**
 * Build an NFA from postfix tokens using Thompson's construction.
 * @param {Array<{type: string, value?: string}>} postfix
 */
function buildThompsonNfa(postfix) {
  let nextStateId = 0;
  const transitions = [];
  const alphabetSet = new Set();

  const createState = () => {
    const id = nextStateId;
    nextStateId += 1;
    return id;
  };

  const addEdge = (from, symbol, to) => {
    transitions.push({ from, symbol, to });
    if (symbol !== EPSILON) {
      alphabetSet.add(symbol);
    }
  };

  const stack = [];

  for (const token of postfix) {
    if (token.type === 'LITERAL') {
      const start = createState();
      const accept = createState();
      addEdge(start, token.value, accept);
      stack.push({ start, accept });
    } else if (token.type === 'CONCAT') {
      const right = stack.pop();
      const left = stack.pop();
      addEdge(left.accept, EPSILON, right.start);
      stack.push({ start: left.start, accept: right.accept });
    } else if (token.type === 'OR') {
      const right = stack.pop();
      const left = stack.pop();
      const start = createState();
      const accept = createState();
      addEdge(start, EPSILON, left.start);
      addEdge(start, EPSILON, right.start);
      addEdge(left.accept, EPSILON, accept);
      addEdge(right.accept, EPSILON, accept);
      stack.push({ start, accept });
    } else if (token.type === 'STAR') {
      const inner = stack.pop();
      const start = createState();
      const accept = createState();
      addEdge(start, EPSILON, inner.start);
      addEdge(start, EPSILON, accept);
      addEdge(inner.accept, EPSILON, inner.start);
      addEdge(inner.accept, EPSILON, accept);
      stack.push({ start, accept });
    } else if (token.type === 'PLUS') {
      const inner = stack.pop();
      const start = createState();
      const accept = createState();
      addEdge(start, EPSILON, inner.start);
      addEdge(inner.accept, EPSILON, inner.start);
      addEdge(inner.accept, EPSILON, accept);
      stack.push({ start, accept });
    } else if (token.type === 'OPT') {
      const inner = stack.pop();
      const start = createState();
      const accept = createState();
      addEdge(start, EPSILON, inner.start);
      addEdge(start, EPSILON, accept);
      addEdge(inner.accept, EPSILON, accept);
      stack.push({ start, accept });
    }
  }

  const fragment = stack.pop();
  const alphabet = [...alphabetSet].sort();

  return {
    startState: fragment.start,
    acceptState: fragment.accept,
    stateCount: nextStateId,
    alphabet,
    transitions,
  };
}

/**
 * Formal Regex-to-NFA/DFA compiler and step-by-step simulation engine.
 */
export class AgencyStudioAutomatonEngine {
  #pattern = '';
  #alphabet = [];
  #nfa = null;
  #nfaAdj = new Map();
  #dfa = null;
  #dfaStateMap = new Map();
  #currentDfaState = null;
  #currentNfaStates = [];
  #stepIndex = 0;
  #history = [];
  #lastTransition = null;

  /**
   * @param {string | null} [pattern=null] Optional initial regex to compile immediately.
   */
  constructor(pattern = null) {
    if (pattern !== null) {
      this.compileRegex(pattern);
    }
  }

  get pattern() { return this.#pattern; }
  get alphabet() { return [...this.#alphabet]; }
  get currentDfaState() { return this.#currentDfaState; }
  get currentNfaStates() { return [...this.#currentNfaStates]; }
  get stepIndex() { return this.#stepIndex; }
  get lastTransition() { return this.#lastTransition ? { ...this.#lastTransition } : null; }
  get history() {
    return this.#history.map((entry) => ({
      ...entry,
      fromNfaStates: [...entry.fromNfaStates],
      toNfaStates: [...entry.toNfaStates],
    }));
  }

  get isAccepting() {
    if (!this.#dfa || this.#currentDfaState === null) return false;
    return this.#dfaStateMap.get(this.#currentDfaState)?.isAccepting ?? false;
  }

  get nfa() {
    if (!this.#nfa) return null;
    return {
      startState: this.#nfa.startState,
      acceptState: this.#nfa.acceptState,
      stateCount: this.#nfa.stateCount,
      alphabet: [...this.#nfa.alphabet],
      transitions: this.#nfa.transitions.map((t) => ({ ...t })),
    };
  }

  get dfa() {
    if (!this.#dfa) return null;
    return {
      startState: this.#dfa.startState,
      acceptStates: [...this.#dfa.acceptStates],
      states: this.#dfa.states.map((s) => ({
        id: s.id,
        nfaStates: [...s.nfaStates],
        isStart: s.isStart,
        isAccepting: s.isAccepting,
        transitions: { ...s.transitions },
      })),
    };
  }

  /**
   * Compile a regular expression string into an epsilon-NFA and deterministic DFA.
   * @param {string} pattern
   */
  compileRegex(pattern) {
    const tokens = tokenizeRegex(pattern);
    const expanded = insertExplicitConcat(tokens);
    const postfix = toPostfix(expanded);
    const nfa = buildThompsonNfa(postfix);

    const adj = new Map();
    for (let id = 0; id < nfa.stateCount; id += 1) {
      adj.set(id, []);
    }
    for (const edge of nfa.transitions) {
      adj.get(edge.from).push({ symbol: edge.symbol, to: edge.to });
    }

    this.#pattern = pattern;
    this.#alphabet = nfa.alphabet;
    this.#nfa = nfa;
    this.#nfaAdj = adj;
    this.#buildPowersetDfa();
    this.reset();

    return this.getTransitionTable();
  }

  /**
   * Compute epsilon-closure of a collection of NFA state IDs.
   * @param {Iterable<number>} stateIds
   * @returns {number[]}
   */
  epsilonClosure(stateIds) {
    this.#ensureNfa();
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
      const edges = this.#nfaAdj.get(current) || [];
      for (const edge of edges) {
        if (edge.symbol === EPSILON && !visited.has(edge.to)) {
          visited.add(edge.to);
          stack.push(edge.to);
        }
      }
    }

    return [...visited].sort((a, b) => a - b);
  }

  /**
   * Compute NFA states reachable from stateIds via a single literal symbol.
   * @param {Iterable<number>} stateIds
   * @param {string} symbol
   * @returns {number[]}
   */
  move(stateIds, symbol) {
    this.#ensureNfa();
    const targets = new Set();
    for (const id of stateIds) {
      const edges = this.#nfaAdj.get(id) || [];
      for (const edge of edges) {
        if (edge.symbol === symbol) {
          targets.add(edge.to);
        }
      }
    }
    return [...targets].sort((a, b) => a - b);
  }

  /**
   * Convert the compiled NFA into a deterministic DFA via Powerset Subset Construction.
   */
  #buildPowersetDfa() {
    const startSubset = this.epsilonClosure([this.#nfa.startState]);
    const subsetToDfaId = new Map();
    const dfaStates = [];
    const queue = [];

    const registerSubset = (subset, isStart = false) => {
      const key = subset.join(',');
      if (subsetToDfaId.has(key)) {
        return subsetToDfaId.get(key);
      }
      const id = `q${dfaStates.length}`;
      const isAccepting = subset.includes(this.#nfa.acceptState);
      const node = {
        id,
        nfaStates: subset,
        isStart,
        isAccepting,
        transitions: {},
      };
      subsetToDfaId.set(key, id);
      dfaStates.push(node);
      queue.push(node);
      return id;
    };

    const startId = registerSubset(startSubset, true);

    while (queue.length > 0) {
      const currentDfa = queue.shift();
      for (const symbol of this.#alphabet) {
        const moved = this.move(currentDfa.nfaStates, symbol);
        if (moved.length === 0) {
          currentDfa.transitions[symbol] = null;
        } else {
          const closure = this.epsilonClosure(moved);
          currentDfa.transitions[symbol] = registerSubset(closure, false);
        }
      }
    }

    this.#dfaStateMap = new Map(dfaStates.map((s) => [s.id, s]));
    this.#dfa = {
      startState: startId,
      acceptStates: dfaStates.filter((s) => s.isAccepting).map((s) => s.id),
      states: dfaStates,
    };
  }

  /**
   * Reset the simulator cursor back to the initial DFA and NFA epsilon-closure states.
   */
  reset() {
    this.#ensureCompiled();
    const startNode = this.#dfaStateMap.get(this.#dfa.startState);
    this.#currentDfaState = startNode.id;
    this.#currentNfaStates = [...startNode.nfaStates];
    this.#stepIndex = 0;
    this.#history = [];
    this.#lastTransition = null;

    return {
      currentDfaState: this.#currentDfaState,
      currentNfaStates: [...this.#currentNfaStates],
      isAccepting: startNode.isAccepting,
      stepIndex: 0,
    };
  }

  /**
   * Advance the automaton by consuming a single character.
   * @param {string} char
   */
  stepChar(char) {
    this.#ensureCompiled();
    if (typeof char !== 'string' || [...char].length !== 1) {
      throw new TypeError('stepChar(char) requires a single-character string.');
    }

    const fromDfaState = this.#currentDfaState;
    const fromNfaStates = [...this.#currentNfaStates];
    let toDfaState = null;
    let toNfaStates = [];

    if (fromDfaState !== null) {
      const stateObj = this.#dfaStateMap.get(fromDfaState);
      if (Object.hasOwn(stateObj.transitions, char)) {
        toDfaState = stateObj.transitions[char];
      }
      toNfaStates = this.epsilonClosure(this.move(fromNfaStates, char));
    }

    const transitionFound = toDfaState !== null;
    const isAccepting = transitionFound && this.#dfaStateMap.get(toDfaState).isAccepting;

    this.#currentDfaState = toDfaState;
    this.#currentNfaStates = toNfaStates;
    this.#stepIndex += 1;

    const entry = {
      stepIndex: this.#stepIndex,
      char,
      fromDfaState,
      toDfaState,
      fromNfaStates,
      toNfaStates: [...toNfaStates],
      transitionFound,
      isAccepting,
      halted: toDfaState === null,
    };

    this.#lastTransition = entry;
    this.#history.push(entry);

    return {
      ...entry,
      fromNfaStates: [...entry.fromNfaStates],
      toNfaStates: [...entry.toNfaStates],
    };
  }

  /**
   * Reset and run the automaton on a complete candidate input string.
   * @param {string} inputString
   */
  simulate(inputString) {
    this.#ensureCompiled();
    if (typeof inputString !== 'string') {
      throw new TypeError('simulate(inputString) requires a string.');
    }

    this.reset();
    const steps = [];
    for (const ch of [...inputString]) {
      steps.push(this.stepChar(ch));
    }

    return {
      pattern: this.#pattern,
      input: inputString,
      accepted: this.isAccepting,
      steps,
      finalDfaState: this.#currentDfaState,
      finalNfaStates: [...this.#currentNfaStates],
    };
  }

  /**
   * Return defensive copies of both the DFA subset transition table and Thompson NFA table.
   */
  getTransitionTable() {
    this.#ensureCompiled();
    return {
      pattern: this.#pattern,
      alphabet: [...this.#alphabet],
      dfa: {
        startState: this.#dfa.startState,
        acceptStates: [...this.#dfa.acceptStates],
        states: this.#dfa.states.map((s) => ({
          id: s.id,
          nfaStates: [...s.nfaStates],
          isStart: s.isStart,
          isAccepting: s.isAccepting,
          transitions: { ...s.transitions },
        })),
        rows: this.#dfa.states.map((s) => ({
          state: s.id,
          nfaSubset: [...s.nfaStates],
          isStart: s.isStart,
          isAccepting: s.isAccepting,
          transitions: { ...s.transitions },
        })),
      },
      nfa: {
        startState: this.#nfa.startState,
        acceptState: this.#nfa.acceptState,
        stateCount: this.#nfa.stateCount,
        epsilonSymbol: EPSILON,
        transitions: this.#nfa.transitions.map((t) => ({ ...t })),
      },
    };
  }

  #ensureNfa() {
    if (!this.#nfa) {
      throw new Error('No compiled automaton. Call compileRegex(pattern) first.');
    }
  }

  #ensureCompiled() {
    if (!this.#dfa || !this.#nfa) {
      throw new Error('No compiled automaton. Call compileRegex(pattern) first.');
    }
  }
}

/* ============================ Interactive Browser UI ============================ */

function svgEl(tag, attrs = {}, text = '') {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== '') {
    el.textContent = text;
  }
  return el;
}

/**
 * Compute layered graph coordinates using BFS distance from startState.
 */
function computeGraphLayout(nodeIds, startId, edges) {
  const adj = new Map(nodeIds.map((id) => [id, []]));
  for (const edge of edges) {
    if (edge.from !== edge.to && adj.has(edge.from)) {
      adj.get(edge.from).push(edge.to);
    }
  }

  const layers = new Map();
  const queue = [startId];
  layers.set(startId, 0);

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
  for (const id of nodeIds) {
    if (!layers.has(id)) {
      layers.set(id, maxLayer + 1);
    }
    maxLayer = Math.max(maxLayer, layers.get(id));
  }

  const buckets = Array.from({ length: maxLayer + 1 }, () => []);
  for (const id of nodeIds) {
    buckets[layers.get(id)].push(id);
  }

  const maxPerCol = Math.max(1, ...buckets.map((b) => b.length));
  const width = Math.max(760, (maxLayer + 1) * 165 + 140);
  const height = Math.max(340, maxPerCol * 116 + 110);
  const xStart = 110;
  const xSpan = Math.max(1, width - 220);

  const positions = new Map();
  buckets.forEach((bucket, layerIdx) => {
    const x = maxLayer === 0 ? width / 2 : xStart + (layerIdx / maxLayer) * xSpan;
    const stepY = height / (bucket.length + 1);
    bucket.forEach((id, rowIdx) => {
      positions.set(id, { x, y: stepY * (rowIdx + 1), layer: layerIdx });
    });
  });

  return { positions, width, height };
}

function mount(root) {
  const get = (id) => root.querySelector(`#${id}`);
  const engine = new AgencyStudioAutomatonEngine();

  let viewMode = 'dfa';
  let inputChars = [];
  let cursor = 0;
  let playTimer = null;
  let hasCompileError = false;
  let selectedStateId = null;

  const stopAutoPlay = () => {
    if (playTimer !== null) {
      clearInterval(playTimer);
      playTimer = null;
    }
    get('playBtn').textContent = '▶ Auto-Play';
    get('playBtn').setAttribute('aria-pressed', 'false');
  };

  const renderTape = () => {
    const tape = get('inputTape');
    tape.replaceChildren();

    if (inputChars.length === 0) {
      const emptyCell = document.createElement('span');
      emptyCell.className = 'tape-cell tape-empty';
      emptyCell.textContent = 'ε (empty string)';
      tape.append(emptyCell);
    } else {
      inputChars.forEach((ch, idx) => {
        const cell = document.createElement('span');
        cell.className = 'tape-cell';
        if (idx < cursor) {
          const step = engine.history[idx];
          cell.classList.add(step && !step.halted ? 'consumed' : 'failed');
        } else if (idx === cursor) {
          cell.classList.add('current');
        }
        cell.textContent = ch === ' ' ? '␣' : ch;
        tape.append(cell);
      });
    }

    const endMarker = document.createElement('span');
    endMarker.className = 'tape-cell tape-end';
    if (cursor >= inputChars.length) {
      endMarker.classList.add('current');
    }
    endMarker.textContent = '⊣';
    endMarker.title = 'End of input';
    tape.append(endMarker);
  };

  const renderBanner = (errorMessage = null) => {
    const banner = get('outcomeBanner');
    const title = get('outcomeTitle');
    const detail = get('outcomeDetail');
    banner.className = 'outcome-banner';

    if (errorMessage) {
      banner.classList.add('rejected');
      title.textContent = 'SYNTAX ERROR';
      detail.textContent = errorMessage;
      return;
    }

    const last = engine.lastTransition;
    const isFinished = cursor >= inputChars.length;
    const halted = engine.currentDfaState === null;

    if (halted) {
      banner.classList.add('rejected');
      title.textContent = 'REJECTED';
      detail.textContent = `No valid transition for '${last?.char ?? ''}' — automaton entered dead state at step ${cursor}.`;
    } else if (isFinished) {
      if (engine.isAccepting) {
        banner.classList.add('accepted');
        title.textContent = 'ACCEPTED';
        detail.textContent = `Input "${inputChars.join('')}" accepted in state ${engine.currentDfaState} (NFA {${engine.currentNfaStates.join(', ')}}).`;
      } else {
        banner.classList.add('rejected');
        title.textContent = 'REJECTED';
        detail.textContent = `Input "${inputChars.join('')}" ended in non-accepting state ${engine.currentDfaState}.`;
      }
    } else if (cursor === 0) {
      banner.classList.add('idle');
      const table = engine.getTransitionTable();
      title.textContent = 'READY TO STEP';
      detail.textContent = `Compiled "${table.pattern}" → ${table.nfa.stateCount} NFA states, ${table.dfa.states.length} DFA states. Next character: '${inputChars[0]}'.`;
    } else {
      banner.classList.add('stepping');
      title.textContent = `STEP ${cursor} / ${inputChars.length}`;
      detail.textContent = `Consumed '${last.char}': ${last.fromDfaState} → ${last.toDfaState} | NFA ε-closure {${last.toNfaStates.join(', ')}}.`;
    }
  };

  const renderInspectorSummary = (table) => {
    const inspector = get('diagramInspector');
    if (!inspector) return;
    if (selectedStateId === null) {
      inspector.textContent = 'Click any state node to inspect its outgoing transitions.';
      return;
    }

    if (viewMode === 'dfa') {
      const state = table.dfa.states.find((s) => s.id === selectedStateId);
      if (!state) {
        inspector.textContent = 'Click any state node to inspect its outgoing transitions.';
        return;
      }
      const edges = Object.entries(state.transitions)
        .filter(([, target]) => target !== null)
        .map(([sym, target]) => `'${sym}'→${target}`);
      inspector.textContent = `Selected ${state.id} (NFA {${state.nfaStates.join(', ')}}): ${edges.length > 0 ? edges.join(', ') : 'no outgoing transitions'}.`;
    } else {
      const edges = table.nfa.transitions
        .filter((t) => t.from === selectedStateId)
        .map((t) => `${t.symbol}→s${t.to}`);
      inspector.textContent = `Selected s${selectedStateId}: ${edges.length > 0 ? edges.join(', ') : 'accepting sink (no outgoing edges)'}.`;
    }
  };

  const renderDiagram = () => {
    const svg = get('automatonSvg');
    svg.replaceChildren();
    const table = engine.getTransitionTable();
    const isDfa = viewMode === 'dfa';
    renderInspectorSummary(table);

    const nodeRadius = isDfa ? 26 : 21;
    const nodes = isDfa
      ? table.dfa.states.map((s) => ({
          id: s.id,
          label: s.id,
          subLabel: `{${s.nfaStates.join(',')}}`,
          isStart: s.isStart,
          isAccepting: s.isAccepting,
          isActive: engine.currentDfaState === s.id,
          isSelected: selectedStateId === s.id,
        }))
      : Array.from({ length: table.nfa.stateCount }, (_, id) => ({
          id,
          label: `s${id}`,
          subLabel: '',
          isStart: id === table.nfa.startState,
          isAccepting: id === table.nfa.acceptState,
          isActive: engine.currentNfaStates.includes(id),
          isSelected: selectedStateId === id,
        }));

    const groupedEdges = new Map();
    if (isDfa) {
      for (const state of table.dfa.states) {
        for (const [sym, target] of Object.entries(state.transitions)) {
          if (target === null) continue;
          const key = `${state.id}->${target}`;
          if (!groupedEdges.has(key)) {
            groupedEdges.set(key, { from: state.id, to: target, symbols: [] });
          }
          groupedEdges.get(key).symbols.push(sym);
        }
      }
    } else {
      for (const t of table.nfa.transitions) {
        const key = `${t.from}->${t.to}`;
        if (!groupedEdges.has(key)) {
          groupedEdges.set(key, { from: t.from, to: t.to, symbols: [] });
        }
        groupedEdges.get(key).symbols.push(t.symbol);
      }
    }

    const edges = [...groupedEdges.values()];
    const startId = isDfa ? table.dfa.startState : table.nfa.startState;
    const { positions, width, height } = computeGraphLayout(nodes.map((n) => n.id), startId, edges);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const defs = svgEl('defs');
    const makeMarker = (id, cls) => {
      const marker = svgEl('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: 9,
        refY: 5,
        markerWidth: 6,
        markerHeight: 6,
        orient: 'auto-start-reverse',
      });
      marker.append(svgEl('path', { d: 'M 0 0 L 10 5 L 0 10 z', class: cls }));
      return marker;
    };
    defs.append(
      makeMarker('arrow-default', 'arrow-head'),
      makeMarker('arrow-active', 'arrow-head active'),
      makeMarker('arrow-epsilon', 'arrow-head epsilon'),
      makeMarker('arrow-inspected', 'arrow-head inspected')
    );
    svg.append(defs);

    const last = engine.lastTransition;

    for (const edge of edges) {
      const fromPos = positions.get(edge.from);
      const toPos = positions.get(edge.to);
      const labelText = edge.symbols.join(', ');
      const isEpsilonOnly = edge.symbols.every((s) => s === EPSILON);
      const isInspected = selectedStateId !== null && edge.from === selectedStateId;

      const isActiveEdge =
        last &&
        !last.halted &&
        (isDfa
          ? last.fromDfaState === edge.from && last.toDfaState === edge.to && edge.symbols.includes(last.char)
          : last.fromNfaStates.includes(edge.from) && last.toNfaStates.includes(edge.to) && edge.symbols.includes(last.char));

      let d = '';
      let labelX = 0;
      let labelY = 0;

      if (edge.from === edge.to) {
        const r = nodeRadius;
        d = `M ${fromPos.x - r * 0.52} ${fromPos.y - r * 0.85} C ${fromPos.x - 42} ${fromPos.y - r - 68}, ${fromPos.x + 42} ${fromPos.y - r - 68}, ${fromPos.x + r * 0.52} ${fromPos.y - r * 0.85 - 5}`;
        labelX = fromPos.x;
        labelY = fromPos.y - r - 56;
      } else {
        const dx = toPos.x - fromPos.x;
        const dy = toPos.y - fromPos.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;

        const hasReverse = groupedEdges.has(`${edge.to}->${edge.from}`);
        const layerGap = Math.abs(toPos.layer - fromPos.layer);
        const isBackward = toPos.layer < fromPos.layer;

        let curveOffset = 0;
        if (isBackward) {
          curveOffset = 52 + layerGap * 16;
        } else if (hasReverse) {
          curveOffset = 30;
        } else if (layerGap > 1) {
          curveOffset = -36;
        }

        if (curveOffset === 0) {
          const sx = fromPos.x + ux * nodeRadius;
          const sy = fromPos.y + uy * nodeRadius;
          const ex = toPos.x - ux * (nodeRadius + 7);
          const ey = toPos.y - uy * (nodeRadius + 7);
          d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;
          labelX = (sx + ex) / 2 - uy * 12;
          labelY = (sy + ey) / 2 + ux * 12;
        } else {
          const cx = (fromPos.x + toPos.x) / 2 - uy * curveOffset;
          const cy = (fromPos.y + toPos.y) / 2 + ux * curveOffset;
          const svx = cx - fromPos.x;
          const svy = cy - fromPos.y;
          const sLen = Math.hypot(svx, svy) || 1;
          const evx = cx - toPos.x;
          const evy = cy - toPos.y;
          const eLen = Math.hypot(evx, evy) || 1;

          const sx = fromPos.x + (svx / sLen) * nodeRadius;
          const sy = fromPos.y + (svy / sLen) * nodeRadius;
          const ex = toPos.x + (evx / eLen) * (nodeRadius + 7);
          const ey = toPos.y + (evy / eLen) * (nodeRadius + 7);

          d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
          labelX = 0.25 * sx + 0.5 * cx + 0.25 * ex;
          labelY = 0.25 * sy + 0.5 * cy + 0.25 * ey - 6;
        }
      }

      const pathClasses = ['transition-path'];
      if (isEpsilonOnly) pathClasses.push('epsilon');
      if (isInspected) pathClasses.push('inspected');
      if (isActiveEdge) pathClasses.push('active');

      const markerId = isActiveEdge
        ? 'url(#arrow-active)'
        : isInspected
          ? 'url(#arrow-inspected)'
          : isEpsilonOnly
            ? 'url(#arrow-epsilon)'
            : 'url(#arrow-default)';

      const path = svgEl('path', {
        d,
        class: pathClasses.join(' '),
        'marker-end': markerId,
      });
      path.append(svgEl('title', {}, `${edge.from} --[${labelText}]--> ${edge.to}`));
      svg.append(path);

      const labelClasses = ['transition-label'];
      if (isEpsilonOnly) labelClasses.push('epsilon');
      if (isInspected) labelClasses.push('inspected');
      if (isActiveEdge) labelClasses.push('active');
      svg.append(svgEl('text', { x: labelX.toFixed(1), y: labelY.toFixed(1), class: labelClasses.join(' ') }, labelText));
    }

    for (const node of nodes) {
      const pos = positions.get(node.id);
      const groupClasses = ['state-node'];
      if (node.isStart) groupClasses.push('start');
      if (node.isAccepting) groupClasses.push('accepting');
      if (node.isActive) groupClasses.push('active');
      if (node.isSelected) groupClasses.push('selected');

      const g = svgEl('g', {
        class: groupClasses.join(' '),
        tabindex: '0',
        role: 'button',
        'aria-pressed': String(node.isSelected),
        'aria-label': `State ${node.label}${node.isAccepting ? ', accepting' : ''}`,
      });

      const toggleSelect = () => {
        selectedStateId = selectedStateId === node.id ? null : node.id;
        renderDiagram();
        renderTransitionTable();
      };

      g.addEventListener('click', toggleSelect);
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleSelect();
        }
      });

      if (node.isStart) {
        const startArrow = svgEl('path', {
          d: `M ${pos.x - nodeRadius - 36} ${pos.y} L ${pos.x - nodeRadius - 7} ${pos.y}`,
          class: 'start-pointer',
          'marker-end': 'url(#arrow-default)',
        });
        g.append(startArrow);
        g.append(svgEl('text', { x: pos.x - nodeRadius - 42, y: pos.y + 4, class: 'start-text' }, 'Start'));
      }

      if (node.isActive) {
        g.append(svgEl('circle', { cx: pos.x, cy: pos.y, r: nodeRadius + 7, class: 'state-pulse-ring' }));
      }

      g.append(svgEl('circle', { cx: pos.x, cy: pos.y, r: nodeRadius, class: 'state-circle' }));

      if (node.isAccepting) {
        g.append(svgEl('circle', { cx: pos.x, cy: pos.y, r: nodeRadius - 5, class: 'accept-ring' }));
      }

      g.append(svgEl('text', { x: pos.x, y: pos.y + (node.subLabel ? 1 : 4), class: 'state-label' }, node.label));
      if (node.subLabel) {
        const displaySub = node.subLabel.length > 11 ? `${node.subLabel.slice(0, 10)}…}` : node.subLabel;
        g.append(svgEl('text', { x: pos.x, y: pos.y + 15, class: 'state-sublabel' }, displaySub));
      }
      g.append(svgEl('title', {}, `${node.label}${node.subLabel ? ` = NFA ${node.subLabel}` : ''}${node.isAccepting ? ' (Accepting)' : ''}`));
      svg.append(g);
    }
  };

  const renderTransitionTable = () => {
    const container = get('transitionTable');
    container.replaceChildren();
    const tableData = engine.getTransitionTable();

    const table = document.createElement('table');
    table.className = 'automaton-table';
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');

    const headers = viewMode === 'dfa'
      ? ['DFA State', 'NFA Subset', ...tableData.alphabet.map((s) => (s === ' ' ? '␣' : s))]
      : ['NFA State', 'Role', EPSILON, ...tableData.alphabet.map((s) => (s === ' ' ? '␣' : s))];

    for (const h of headers) {
      const th = document.createElement('th');
      th.textContent = h;
      headRow.append(th);
    }
    thead.append(headRow);
    table.append(thead);

    const tbody = document.createElement('tbody');
    const last = engine.lastTransition;

    if (viewMode === 'dfa') {
      for (const row of tableData.dfa.rows) {
        const tr = document.createElement('tr');
        if (engine.currentDfaState === row.state) tr.classList.add('active-row');
        if (selectedStateId === row.state) tr.classList.add('selected-row');

        const stateTd = document.createElement('td');
        stateTd.className = 'state-cell';
        const badges = [row.isStart ? '→' : '', row.isAccepting ? '◎' : ''].filter(Boolean).join('');
        stateTd.textContent = `${badges ? `${badges} ` : ''}${row.state}`;
        tr.append(stateTd);

        const subsetTd = document.createElement('td');
        subsetTd.className = 'subset-cell';
        subsetTd.textContent = `{${row.nfaSubset.join(', ')}}`;
        tr.append(subsetTd);

        for (const sym of tableData.alphabet) {
          const td = document.createElement('td');
          const target = row.transitions[sym];
          td.textContent = target ?? '∅';
          if (target === null) td.classList.add('dead-cell');
          if (last && last.fromDfaState === row.state && last.char === sym) {
            td.classList.add('active-cell');
          }
          tr.append(td);
        }
        tbody.append(tr);
      }
    } else {
      const symbols = [EPSILON, ...tableData.alphabet];
      for (let sId = 0; sId < tableData.nfa.stateCount; sId += 1) {
        const tr = document.createElement('tr');
        if (engine.currentNfaStates.includes(sId)) tr.classList.add('active-row');
        if (selectedStateId === sId) tr.classList.add('selected-row');

        const stateTd = document.createElement('td');
        stateTd.className = 'state-cell';
        stateTd.textContent = `s${sId}`;
        tr.append(stateTd);

        const roleTd = document.createElement('td');
        roleTd.className = 'subset-cell';
        const role = sId === tableData.nfa.startState
          ? 'Start'
          : sId === tableData.nfa.acceptState
            ? 'Accept'
            : 'Internal';
        roleTd.textContent = role;
        tr.append(roleTd);

        for (const sym of symbols) {
          const td = document.createElement('td');
          const targets = tableData.nfa.transitions
            .filter((t) => t.from === sId && t.symbol === sym)
            .map((t) => `s${t.to}`);
          td.textContent = targets.length > 0 ? `{${targets.join(', ')}}` : '∅';
          if (targets.length === 0) td.classList.add('dead-cell');
          tr.append(td);
        }
        tbody.append(tr);
      }
    }

    table.append(tbody);
    container.append(table);
  };

  const renderTrace = () => {
    const log = get('traceLog');
    log.replaceChildren();

    if (engine.history.length === 0) {
      const li = document.createElement('li');
      li.className = 'trace-empty';
      li.textContent = 'Click "Step Char" or "Simulate" to record character transitions.';
      log.append(li);
      return;
    }

    for (const entry of [...engine.history].reverse()) {
      const li = document.createElement('li');
      li.className = entry.halted ? 'trace-item rejected' : 'trace-item';
      const target = entry.toDfaState ?? 'DEAD (∅)';
      li.textContent = `#${entry.stepIndex} '${entry.char}': ${entry.fromDfaState ?? 'DEAD'} → ${target} · NFA {${entry.toNfaStates.join(', ')}}`;
      log.append(li);
    }
  };

  const renderAll = () => {
    const canStep = !hasCompileError && cursor < inputChars.length && engine.currentDfaState !== null;
    get('stepBtn').disabled = !canStep;
    get('playBtn').disabled = !canStep && playTimer === null;
    get('simulateBtn').disabled = hasCompileError;
    get('resetBtn').disabled = hasCompileError;
    renderTape();
    renderBanner();
    renderDiagram();
    renderTransitionTable();
    renderTrace();
  };

  const syncFromInputs = (preserveCursor = false) => {
    stopAutoPlay();
    const pattern = get('regexInput').value;
    const candidate = get('testStringInput').value;
    try {
      engine.compileRegex(pattern);
      hasCompileError = false;
      selectedStateId = null;
      inputChars = [...candidate];
      if (!preserveCursor) {
        cursor = 0;
      }
      renderAll();
      return true;
    } catch (err) {
      hasCompileError = true;
      selectedStateId = null;
      inputChars = [...candidate];
      cursor = 0;
      get('stepBtn').disabled = true;
      get('playBtn').disabled = true;
      get('simulateBtn').disabled = true;
      get('resetBtn').disabled = true;
      renderTape();
      renderBanner(err.message);
      return false;
    }
  };

  const performStep = () => {
    if (hasCompileError || cursor >= inputChars.length || engine.currentDfaState === null) {
      stopAutoPlay();
      return false;
    }
    engine.stepChar(inputChars[cursor]);
    cursor += 1;
    renderAll();
    if (cursor >= inputChars.length || engine.currentDfaState === null) {
      stopAutoPlay();
    }
    return true;
  };

  get('compileBtn').addEventListener('click', () => syncFromInputs(false));
  get('regexInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      syncFromInputs(false);
    }
  });

  get('testStringInput').addEventListener('input', () => {
    stopAutoPlay();
    inputChars = [...get('testStringInput').value];
    cursor = 0;
    if (hasCompileError) {
      syncFromInputs(false);
      return;
    }
    engine.reset();
    renderAll();
  });

  get('stepBtn').addEventListener('click', () => performStep());

  get('simulateBtn').addEventListener('click', () => {
    if (!syncFromInputs(false)) return;
    engine.simulate(inputChars.join(''));
    cursor = inputChars.length;
    renderAll();
  });

  get('resetBtn').addEventListener('click', () => {
    stopAutoPlay();
    if (hasCompileError) return;
    cursor = 0;
    engine.reset();
    renderAll();
  });

  get('playBtn').addEventListener('click', () => {
    if (playTimer !== null) {
      stopAutoPlay();
      return;
    }
    if (hasCompileError) return;
    if (cursor >= inputChars.length || engine.currentDfaState === null) {
      cursor = 0;
      engine.reset();
      renderAll();
    }
    get('playBtn').textContent = '⏸ Pause';
    get('playBtn').setAttribute('aria-pressed', 'true');
    playTimer = setInterval(() => {
      if (!performStep()) {
        stopAutoPlay();
      }
    }, 650);
  });

  root.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewMode = btn.getAttribute('data-view-mode');
      selectedStateId = null;
      root.querySelectorAll('[data-view-mode]').forEach((b) => {
        const active = b.getAttribute('data-view-mode') === viewMode;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      if (!hasCompileError) {
        renderDiagram();
        renderTransitionTable();
      }
    });
  });

  root.querySelectorAll('[data-preset-regex]').forEach((chip) => {
    chip.addEventListener('click', () => {
      get('regexInput').value = chip.getAttribute('data-preset-regex');
      get('testStringInput').value = chip.getAttribute('data-preset-input');
      syncFromInputs(false);
    });
  });

  syncFromInputs(false);
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-automaton-app]');
  if (root) {
    mount(root);
  }
}

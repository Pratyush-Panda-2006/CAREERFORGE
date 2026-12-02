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
  }

  function compileNode(node) {
    switch (node.type) {
      case 'empty': {
        const start = createState();
        const accept = createState();
        addEdge(start, null, accept);
        return { start, accept };
      }

      case 'literal': {
        const start = createState();
        const accept = createState();
        addEdge(start, node.value, accept);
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
        return { start, accept };
      }

      case 'plus': {
        const start = createState();
        const inner = compileNode(node.expr);
        const accept = createState();
        addEdge(start, null, inner.start);
        addEdge(inner.accept, null, inner.start);
        addEdge(inner.accept, null, accept);
        return { start, accept };
      }

      case 'optional': {
        const start = createState();
        const inner = compileNode(node.expr);
        const accept = createState();
        addEdge(start, null, inner.start);
        addEdge(start, null, accept);
        addEdge(inner.accept, null, accept);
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
  }
}

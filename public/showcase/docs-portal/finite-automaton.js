/**
 * Docs Portal — Regex-to-NFA/DFA State Machine Compiler & Simulation Engine
 *
 * Implements:
 * 1. Formal recursive-descent regular expression parser (concatenation, alternation |,
 *    Kleene star *, plus +, optional ?, grouping (), character classes [...], escapes \).
 * 2. Thompson's Construction compiling the AST into an epsilon-NFA (ε-NFA).
 * 3. Powerset Subset Construction computing ε-closures and converting the NFA into a DFA.
 * 4. Step-by-step deterministic & non-deterministic simulation with transition table export.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_PATTERN_LENGTH = 256;
const MAX_NFA_STATES = 512;
const MAX_DFA_STATES = 256;
const MAX_CHAR_CLASS_SIZE = 128;

function stateNumericOrder(id) {
  const match = /(\d+)$/.exec(id);
  return match ? Number.parseInt(match[1], 10) : 0;
}

function sortStateIds(ids) {
  return [...new Set(ids)].sort((a, b) => stateNumericOrder(a) - stateNumericOrder(b));
}

/**
 * Parses a regular expression string into an AST using recursive descent.
 * Supported operators (lowest to highest precedence):
 *   1. Alternation: r1 | r2
 *   2. Concatenation: r1 r2
 *   3. Quantifiers: r*, r+, r?
 *   4. Atoms: (r), [a-z0-9], \escaped, literal
 *
 * @param {string} pattern
 * @returns {object} AST root node
 */
export function parseRegex(pattern) {
  if (typeof pattern !== 'string') {
    throw new TypeError('Regular expression pattern must be a string.');
  }
  const chars = Array.from(pattern);
  if (chars.length > MAX_PATTERN_LENGTH) {
    throw new RangeError(`Pattern exceeds maximum length of ${MAX_PATTERN_LENGTH} characters.`);
  }

  let index = 0;

  const peek = () => (index < chars.length ? chars[index] : null);
  const consume = () => chars[index++];

  function parseUnion() {
    let left = parseConcat();
    while (peek() === '|') {
      consume();
      const right = parseConcat();
      left = { type: 'union', left, right };
    }
    return left;
  }

  function parseConcat() {
    const parts = [];
    while (index < chars.length) {
      const ch = peek();
      if (ch === ')' || ch === '|') break;
      parts.push(parseQuantified());
    }
    if (parts.length === 0) {
      return { type: 'epsilon' };
    }
    return parts.reduce((acc, part) => ({ type: 'concat', left: acc, right: part }));
  }

  function parseQuantified() {
    const ch = peek();
    if (ch === '*' || ch === '+' || ch === '?') {
      throw new SyntaxError(`Unexpected quantifier '${ch}' with no preceding atom at index ${index}.`);
    }
    let node = parseAtom();
    const next = peek();
    if (next === '*' || next === '+' || next === '?') {
      consume();
      const follow = peek();
      if (follow === '*' || follow === '+' || follow === '?') {
        throw new SyntaxError(`Consecutive quantifiers '${next}${follow}' at index ${index} are not allowed; use parentheses to group.`);
      }
      if (next === '*') {
        node = { type: 'star', expr: node };
      } else if (next === '+') {
        node = { type: 'plus', expr: node };
      } else {
        node = { type: 'optional', expr: node };
      }
    }
    return node;
  }

  function parseCharClass() {
    const startIdx = index;
    consume(); // consume '['
    if (peek() === '^') {
      throw new SyntaxError(`Negated character classes '[^...]' at index ${startIdx} are not supported in finite-alphabet compilation.`);
    }
    const literals = [];
    const readClassChar = () => {
      if (index >= chars.length) {
        throw new SyntaxError(`Unclosed character class '[' starting at index ${startIdx}.`);
      }
      const c = consume();
      if (c === '\\') {
        if (index >= chars.length) {
          throw new SyntaxError(`Trailing escape backslash inside character class at index ${index - 1}.`);
        }
        return consume();
      }
      return c;
    };

    while (index < chars.length && peek() !== ']') {
      const first = readClassChar();
      if (peek() === '-' && index + 1 < chars.length && chars[index + 1] !== ']') {
        consume(); // consume '-'
        const last = readClassChar();
        const startCode = first.codePointAt(0);
        const endCode = last.codePointAt(0);
        if (startCode > endCode) {
          throw new SyntaxError(`Invalid character range '${first}-${last}' inside character class.`);
        }
        if (endCode - startCode + 1 + literals.length > MAX_CHAR_CLASS_SIZE) {
          throw new RangeError(`Character class exceeds maximum expansion size (${MAX_CHAR_CLASS_SIZE}).`);
        }
        for (let cp = startCode; cp <= endCode; cp += 1) {
          literals.push(String.fromCodePoint(cp));
        }
      } else {
        literals.push(first);
      }
    }

    if (peek() !== ']') {
      throw new SyntaxError(`Unclosed character class '[' starting at index ${startIdx}.`);
    }
    consume(); // consume ']'

    const unique = [...new Set(literals)];
    if (unique.length === 0) {
      throw new SyntaxError(`Empty character class '[]' at index ${startIdx}.`);
    }
    return unique
      .map((value) => ({ type: 'literal', value }))
      .reduce((acc, item) => ({ type: 'union', left: acc, right: item }));
  }

  function parseAtom() {
    const ch = peek();
    if (ch === '(') {
      const openIdx = index;
      consume();
      const expr = parseUnion();
      if (peek() !== ')') {
        throw new SyntaxError(`Unclosed group '(' starting at index ${openIdx}.`);
      }
      consume();
      return expr;
    }
    if (ch === '[') {
      return parseCharClass();
    }
    if (ch === '\\') {
      consume();
      if (index >= chars.length) {
        throw new SyntaxError(`Trailing escape backslash at index ${index - 1}.`);
      }
      return { type: 'literal', value: consume() };
    }
    return { type: 'literal', value: consume() };
  }

  const ast = parseUnion();
  if (index < chars.length) {
    throw new SyntaxError(`Unexpected token '${chars[index]}' at index ${index}.`);
  }
  return ast;
}

/**
 * Compiles an AST into an ε-NFA using Thompson's construction.
 * Every fragment maintains a single start state and single accept state.
 *
 * @param {object} ast
 * @returns {object} NFA descriptor
 */
export function buildThompsonNfa(ast) {
  let stateCounter = 0;
  let edgeCounter = 0;
  const states = [];
  const transitions = [];
  const outgoing = new Map();

  function createState() {
    if (stateCounter >= MAX_NFA_STATES) {
      throw new RangeError(`NFA state count exceeded limit (${MAX_NFA_STATES}).`);
    }
    const id = `n${stateCounter++}`;
    states.push(id);
    outgoing.set(id, []);
    return id;
  }

  function addEdge(from, symbol, to, isEpsilon = false) {
    const edge = {
      id: `ne${edgeCounter++}`,
      from,
      symbol: isEpsilon ? null : symbol,
      isEpsilon,
      to,
    };
    transitions.push(edge);
    outgoing.get(from).push(edge);
  }

  function compile(node) {
    switch (node.type) {
      case 'epsilon': {
        const start = createState();
        const accept = createState();
        addEdge(start, null, accept, true);
        return { start, accept };
      }
      case 'literal': {
        const start = createState();
        const accept = createState();
        addEdge(start, node.value, accept, false);
        return { start, accept };
      }
      case 'concat': {
        const left = compile(node.left);
        const right = compile(node.right);
        addEdge(left.accept, null, right.start, true);
        return { start: left.start, accept: right.accept };
      }
      case 'union': {
        const start = createState();
        const accept = createState();
        const left = compile(node.left);
        const right = compile(node.right);
        addEdge(start, null, left.start, true);
        addEdge(start, null, right.start, true);
        addEdge(left.accept, null, accept, true);
        addEdge(right.accept, null, accept, true);
        return { start, accept };
      }
      case 'star': {
        const start = createState();
        const accept = createState();
        const inner = compile(node.expr);
        addEdge(start, null, inner.start, true);
        addEdge(start, null, accept, true);
        addEdge(inner.accept, null, inner.start, true);
        addEdge(inner.accept, null, accept, true);
        return { start, accept };
      }
      case 'plus': {
        const start = createState();
        const accept = createState();
        const inner = compile(node.expr);
        addEdge(start, null, inner.start, true);
        addEdge(inner.accept, null, inner.start, true);
        addEdge(inner.accept, null, accept, true);
        return { start, accept };
      }
      case 'optional': {
        const start = createState();
        const accept = createState();
        const inner = compile(node.expr);
        addEdge(start, null, inner.start, true);
        addEdge(start, null, accept, true);
        addEdge(inner.accept, null, accept, true);
        return { start, accept };
      }
      default:
        throw new Error(`Unsupported AST node type: ${node.type}`);
    }
  }

  const fragment = compile(ast);
  const alphabet = [...new Set(transitions.filter((t) => !t.isEpsilon).map((t) => t.symbol))].sort();

  return {
    startState: fragment.start,
    acceptState: fragment.accept,
    states,
    transitions,
    outgoing,
    alphabet,
  };
}

/**
 * DocsPortalAutomatonEngine
 * Compiles regular expressions into Thompson ε-NFAs and Powerset DFAs,
 * supporting character-by-character stepping, full-string simulation,
 * and structured transition table inspection.
 */
export class DocsPortalAutomatonEngine {
  #pattern = null;
  #ast = null;
  #nfa = null;
  #dfa = null;
  #dfaCurrentState = null;
  #nfaCurrentStates = [];
  #consumedInput = '';
  #stepHistory = [];

  /**
   * @param {string|null} [initialPattern=null]
   */
  constructor(initialPattern = null) {
    if (initialPattern !== null && initialPattern !== undefined) {
      this.compileRegex(initialPattern);
    }
  }

  /**
   * Compiles a regex pattern via AST -> Thompson NFA -> Powerset DFA
   * and resets simulation state to the initial state.
   *
   * @param {string} pattern
   * @returns {object} Compiled automaton summary
   */
  compileRegex(pattern) {
    const ast = parseRegex(pattern);
    const nfa = buildThompsonNfa(ast);
    const dfa = this.#buildPowersetDfa(nfa);

    this.#pattern = pattern;
    this.#ast = ast;
    this.#nfa = nfa;
    this.#dfa = dfa;
    this.reset();

    return {
      pattern: this.#pattern,
      alphabet: [...this.#nfa.alphabet],
      startState: this.#dfa.startState,
      acceptStates: [...this.#dfa.acceptStates],
      nfaStateCount: this.#nfa.states.length,
      dfaStateCount: this.#dfa.states.length,
    };
  }

  #ensureCompiled() {
    if (!this.#dfa || !this.#nfa) {
      throw new Error('No regular expression compiled. Call compileRegex(pattern) first.');
    }
  }

  /**
   * Computes ε-closure for a set of NFA state IDs.
   * @param {string[]} stateIds
   * @returns {string[]} Sorted NFA state IDs in closure
   */
  epsilonClosure(stateIds) {
    this.#ensureCompiled();
    return this.#epsilonClosureWithEdges(stateIds).states;
  }

  #epsilonClosureWithEdges(stateIds) {
    const visited = new Set(stateIds);
    const queue = [...visited];
    const traversedEdges = [];

    while (queue.length > 0) {
      const current = queue.shift();
      const edges = this.#nfa.outgoing.get(current) || [];
      for (const edge of edges) {
        if (!edge.isEpsilon) continue;
        traversedEdges.push(edge);
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          queue.push(edge.to);
        }
      }
    }

    return {
      states: sortStateIds(visited),
      edges: traversedEdges,
    };
  }

  /**
   * Computes NFA move(S, symbol) without ε-closure.
   * @param {string[]} stateIds
   * @param {string} symbol
   * @returns {string[]}
   */
  move(stateIds, symbol) {
    this.#ensureCompiled();
    return this.#moveWithEdges(stateIds, symbol).states;
  }

  #moveWithEdges(stateIds, symbol) {
    const targets = new Set();
    const edges = [];
    for (const id of stateIds) {
      const outgoing = this.#nfa.outgoing.get(id) || [];
      for (const edge of outgoing) {
        if (!edge.isEpsilon && edge.symbol === symbol) {
          targets.add(edge.to);
          edges.push(edge);
        }
      }
    }
    return {
      states: sortStateIds(targets),
      edges,
    };
  }

  #buildPowersetDfa(nfa) {
    const closureOf = (stateIds) => {
      const visited = new Set(stateIds);
      const queue = [...visited];
      while (queue.length > 0) {
        const cur = queue.shift();
        for (const edge of nfa.outgoing.get(cur) || []) {
          if (edge.isEpsilon && !visited.has(edge.to)) {
            visited.add(edge.to);
            queue.push(edge.to);
          }
        }
      }
      return sortStateIds(visited);
    };

    const moveSet = (stateIds, symbol) => {
      const next = new Set();
      for (const id of stateIds) {
        for (const edge of nfa.outgoing.get(id) || []) {
          if (!edge.isEpsilon && edge.symbol === symbol) {
            next.add(edge.to);
          }
        }
      }
      return sortStateIds(next);
    };

    const startNfaStates = closureOf([nfa.startState]);
    const subsetKeyToDfaId = new Map();
    const states = [];
    const transitions = [];
    const matrix = {};
    const queue = [];
    let dfaEdgeCounter = 0;

    function getOrCreateDfaState(nfaSubset) {
      const key = nfaSubset.join(',');
      if (subsetKeyToDfaId.has(key)) {
        return subsetKeyToDfaId.get(key);
      }
      if (states.length >= MAX_DFA_STATES) {
        throw new RangeError(`Powerset DFA state count exceeded limit (${MAX_DFA_STATES}).`);
      }
      const id = `q${states.length}`;
      const isStart = states.length === 0;
      const isAccept = nfaSubset.includes(nfa.acceptState);
      const descriptor = {
        id,
        nfaStates: nfaSubset,
        nfaSetLabel: `{${nfaSubset.join(', ')}}`,
        isStart,
        isAccept,
      };
      subsetKeyToDfaId.set(key, id);
      states.push(descriptor);
      matrix[id] = {};
      queue.push(descriptor);
      return id;
    }

    const startState = getOrCreateDfaState(startNfaStates);

    while (queue.length > 0) {
      const current = queue.shift();
      for (const symbol of nfa.alphabet) {
        const moved = moveSet(current.nfaStates, symbol);
        const nextNfaStates = closureOf(moved);
        if (nextNfaStates.length === 0) {
          matrix[current.id][symbol] = null;
        } else {
          const targetId = getOrCreateDfaState(nextNfaStates);
          matrix[current.id][symbol] = targetId;
          transitions.push({
            id: `de${dfaEdgeCounter++}`,
            from: current.id,
            symbol,
            to: targetId,
          });
        }
      }
    }

    const acceptStates = states.filter((s) => s.isAccept).map((s) => s.id);

    return {
      startState,
      acceptStates,
      acceptSet: new Set(acceptStates),
      states,
      transitions,
      matrix,
    };
  }

  /**
   * Resets simulation cursor back to initial NFA/DFA states.
   */
  reset() {
    this.#ensureCompiled();
    const initialClosure = this.#epsilonClosureWithEdges([this.#nfa.startState]);
    this.#dfaCurrentState = this.#dfa.startState;
    this.#nfaCurrentStates = initialClosure.states;
    this.#consumedInput = '';
    this.#stepHistory = [];

    return {
      dfaState: this.#dfaCurrentState,
      nfaStates: [...this.#nfaCurrentStates],
      initialEpsilonEdges: initialClosure.edges.map((e) => e.id),
      consumed: '',
      accepted: this.#dfa.acceptSet.has(this.#dfaCurrentState),
    };
  }

  /**
   * Advances both DFA and NFA simulations by exactly one character.
   *
   * @param {string} char Single character to consume
   * @returns {object} Step transition details
   */
  stepChar(char) {
    this.#ensureCompiled();
    if (typeof char !== 'string' || Array.from(char).length !== 1) {
      throw new TypeError('stepChar(char) requires a single-character string.');
    }

    const fromDfaState = this.#dfaCurrentState;
    const toDfaState = fromDfaState !== null && Object.prototype.hasOwnProperty.call(this.#dfa.matrix[fromDfaState], char)
      ? this.#dfa.matrix[fromDfaState][char]
      : null;

    const traversedDfaEdge = fromDfaState !== null && toDfaState !== null
      ? this.#dfa.transitions.find((t) => t.from === fromDfaState && t.symbol === char && t.to === toDfaState) || null
      : null;

    const fromNfaStates = [...this.#nfaCurrentStates];
    const moved = this.#moveWithEdges(fromNfaStates, char);
    const closure = this.#epsilonClosureWithEdges(moved.states);

    this.#dfaCurrentState = toDfaState;
    this.#nfaCurrentStates = closure.states;
    this.#consumedInput += char;

    const accepted = this.#dfaCurrentState !== null && this.#dfa.acceptSet.has(this.#dfaCurrentState);
    const isDead = this.#dfaCurrentState === null;

    const stepRecord = {
      stepIndex: this.#stepHistory.length + 1,
      char,
      consumed: this.#consumedInput,
      fromDfaState,
      toDfaState,
      fromNfaStates,
      movedNfaStates: moved.states,
      toNfaStates: [...closure.states],
      traversedDfaEdgeId: traversedDfaEdge ? traversedDfaEdge.id : null,
      traversedNfaSymbolEdgeIds: moved.edges.map((e) => e.id),
      traversedNfaEpsilonEdgeIds: closure.edges.map((e) => e.id),
      isDead,
      accepted,
    };

    this.#stepHistory.push(stepRecord);
    return { ...stepRecord };
  }

  /**
   * Resets and runs a full exact-match simulation over inputString.
   *
   * @param {string} inputString
   * @returns {object} Simulation outcome and step trace
   */
  simulate(inputString) {
    this.#ensureCompiled();
    if (typeof inputString !== 'string') {
      throw new TypeError('simulate(inputString) requires a string input.');
    }

    this.reset();
    const steps = [];
    let rejectedAtStep = null;

    for (const ch of Array.from(inputString)) {
      const step = this.stepChar(ch);
      steps.push(step);
      if (step.isDead && rejectedAtStep === null) {
        rejectedAtStep = step.stepIndex;
      }
    }

    const accepted = this.#dfaCurrentState !== null && this.#dfa.acceptSet.has(this.#dfaCurrentState);

    return {
      pattern: this.#pattern,
      input: inputString,
      accepted,
      finalDfaState: this.#dfaCurrentState,
      finalNfaStates: [...this.#nfaCurrentStates],
      steps,
      totalSteps: steps.length,
      rejectedAtStep: accepted ? null : rejectedAtStep,
    };
  }

  /**
   * Exports structured NFA & DFA transition tables for programmatic checks and UI rendering.
   *
   * @returns {object}
   */
  getTransitionTable() {
    this.#ensureCompiled();
    const alphabet = [...this.#nfa.alphabet];

    const nfaRows = this.#nfa.states.map((stateId) => {
      const rowMap = { 'ε': [] };
      for (const sym of alphabet) rowMap[sym] = [];
      for (const edge of this.#nfa.outgoing.get(stateId) || []) {
        if (edge.isEpsilon) {
          rowMap['ε'].push(edge.to);
        } else {
          rowMap[edge.symbol].push(edge.to);
        }
      }
      return {
        state: stateId,
        isStart: stateId === this.#nfa.startState,
        isAccept: stateId === this.#nfa.acceptState,
        transitions: rowMap,
      };
    });

    const dfaMatrixClone = {};
    const dfaRows = this.#dfa.states.map((s) => {
      const rowTransitions = {};
      for (const sym of alphabet) {
        rowTransitions[sym] = this.#dfa.matrix[s.id][sym] ?? null;
      }
      dfaMatrixClone[s.id] = { ...rowTransitions };
      return {
        state: s.id,
        nfaStates: [...s.nfaStates],
        nfaSetLabel: s.nfaSetLabel,
        isStart: s.isStart,
        isAccept: s.isAccept,
        transitions: rowTransitions,
      };
    });

    return {
      pattern: this.#pattern,
      alphabet,
      nfa: {
        startState: this.#nfa.startState,
        acceptState: this.#nfa.acceptState,
        acceptStates: [this.#nfa.acceptState],
        states: this.#nfa.states.map((id) => ({
          id,
          isStart: id === this.#nfa.startState,
          isAccept: id === this.#nfa.acceptState,
        })),
        transitions: this.#nfa.transitions.map((t) => ({ ...t })),
        epsilonTransitions: this.#nfa.transitions.filter((t) => t.isEpsilon).map((t) => ({ ...t })),
        symbolTransitions: this.#nfa.transitions.filter((t) => !t.isEpsilon).map((t) => ({ ...t })),
        rows: nfaRows,
      },
      dfa: {
        startState: this.#dfa.startState,
        acceptStates: [...this.#dfa.acceptStates],
        states: this.#dfa.states.map((s) => ({ ...s, nfaStates: [...s.nfaStates] })),
        transitions: this.#dfa.transitions.map((t) => ({ ...t })),
        matrix: dfaMatrixClone,
        rows: dfaRows,
      },
    };
  }

  /**
   * Returns current engine snapshot for UI synchronization.
   */
  getStateSnapshot() {
    this.#ensureCompiled();
    return {
      pattern: this.#pattern,
      ast: structuredClone(this.#ast),
      dfaCurrentState: this.#dfaCurrentState,
      nfaCurrentStates: [...this.#nfaCurrentStates],
      consumedInput: this.#consumedInput,
      stepHistory: this.#stepHistory.map((s) => ({ ...s })),
      isAccepted: this.#dfaCurrentState !== null && this.#dfa.acceptSet.has(this.#dfaCurrentState),
      isDead: this.#dfaCurrentState === null,
    };
  }
}

/* ==========================================================================
   Browser Visualizer Mount (only executed in DOM environments)
   ========================================================================== */

function computeBfsLayeredLayout(states, transitions, startId) {
  const adj = new Map(states.map((s) => [s.id, []]));
  for (const t of transitions) {
    if (adj.has(t.from) && !adj.get(t.from).includes(t.to)) {
      adj.get(t.from).push(t.to);
    }
  }

  const depth = new Map([[startId, 0]]);
  const queue = [startId];
  while (queue.length > 0) {
    const cur = queue.shift();
    const curDepth = depth.get(cur);
    for (const next of adj.get(cur) || []) {
      if (!depth.has(next)) {
        depth.set(next, curDepth + 1);
        queue.push(next);
      }
    }
  }

  let maxDepth = Math.max(0, ...depth.values());
  for (const s of states) {
    if (!depth.has(s.id)) {
      depth.set(s.id, ++maxDepth);
    }
  }

  const layers = new Map();
  for (const s of states) {
    const d = depth.get(s.id);
    if (!layers.has(d)) layers.set(d, []);
    layers.get(d).push(s);
  }

  const colCount = Math.max(1, layers.size);
  const maxRows = Math.max(1, ...[...layers.values()].map((arr) => arr.length));
  const colSpacing = 155;
  const rowSpacing = 115;
  const paddingX = 120;
  const paddingY = 105;

  const width = Math.max(760, paddingX * 2 + (colCount - 1) * colSpacing);
  const height = Math.max(360, paddingY * 2 + (maxRows - 1) * rowSpacing);

  const positions = new Map();
  const sortedDepths = [...layers.keys()].sort((a, b) => a - b);

  sortedDepths.forEach((d, colIdx) => {
    const group = layers.get(d);
    const totalGroupHeight = (group.length - 1) * rowSpacing;
    const startY = height / 2 - totalGroupHeight / 2;
    group.forEach((s, rowIdx) => {
      positions.set(s.id, {
        x: paddingX + colIdx * colSpacing,
        y: startY + rowIdx * rowSpacing,
      });
    });
  });

  return { positions, width, height };
}

function groupParallelEdges(transitions) {
  const groups = new Map();
  for (const t of transitions) {
    const key = `${t.from}->${t.to}::${t.isEpsilon ? 'eps' : 'sym'}`;
    if (!groups.has(key)) {
      groups.set(key, {
        from: t.from,
        to: t.to,
        isEpsilon: Boolean(t.isEpsilon),
        labels: [],
        edgeIds: [],
      });
    }
    const g = groups.get(key);
    g.labels.push(t.isEpsilon ? 'ε' : (t.symbol === ' ' ? '␠' : t.symbol));
    g.edgeIds.push(t.id);
  }
  return [...groups.values()];
}

function createSvgElement(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== null) {
    el.textContent = text;
  }
  return el;
}

export function mountAutomatonVisualizer(root = document) {
  const regexInput = root.querySelector('#regexInput');
  const testStringInput = root.querySelector('#testStringInput');
  const compileBtn = root.querySelector('#compileBtn');
  const stepBtn = root.querySelector('#stepBtn');
  const autoPlayBtn = root.querySelector('#autoPlayBtn');
  const simulateBtn = root.querySelector('#simulateBtn');
  const resetBtn = root.querySelector('#resetBtn');
  const modeDfaBtn = root.querySelector('#modeDfaBtn');
  const modeNfaBtn = root.querySelector('#modeNfaBtn');
  const presetBtns = root.querySelectorAll('[data-preset-regex]');

  const regexErrorEl = root.querySelector('#regexError');
  const diagramSvg = root.querySelector('#automatonSvg');
  const inputTapeEl = root.querySelector('#inputTape');
  const outcomeBannerEl = root.querySelector('#outcomeBanner');
  const transitionTableHeadEl = root.querySelector('#transitionTableHead');
  const transitionTableBodyEl = root.querySelector('#transitionTableBody');
  const stepLogEl = root.querySelector('#stepLog');

  const nfaCountBadge = root.querySelector('#nfaCountBadge');
  const dfaCountBadge = root.querySelector('#dfaCountBadge');
  const alphabetBadge = root.querySelector('#alphabetBadge');
  const statusBadge = root.querySelector('#statusBadge');

  if (!regexInput || !diagramSvg) return null;

  const engine = new DocsPortalAutomatonEngine();
  let viewMode = 'dfa'; // 'dfa' | 'nfa'
  let autoPlayTimer = null;
  let lastStep = null;
  let trackedInputString = testStringInput.value;
  let cursorIndex = 0;

  function stopAutoPlay() {
    if (autoPlayTimer !== null) {
      clearInterval(autoPlayTimer);
      autoPlayTimer = null;
    }
    if (autoPlayBtn) {
      autoPlayBtn.setAttribute('aria-pressed', 'false');
      autoPlayBtn.textContent = 'Auto-Play';
    }
  }

  function showError(message) {
    if (!regexErrorEl) return;
    if (message) {
      regexErrorEl.textContent = message;
      regexErrorEl.hidden = false;
    } else {
      regexErrorEl.textContent = '';
      regexErrorEl.hidden = true;
    }
  }

  function compileCurrentRegex() {
    stopAutoPlay();
    const pattern = regexInput.value;
    try {
      engine.compileRegex(pattern);
      showError('');
      lastStep = null;
      trackedInputString = testStringInput.value;
      cursorIndex = 0;
      renderAll();
      return true;
    } catch (err) {
      showError(err.message);
      if (statusBadge) statusBadge.textContent = 'Syntax Error';
      return false;
    }
  }

  function resetSimulation() {
    stopAutoPlay();
    try {
      engine.reset();
      lastStep = null;
      trackedInputString = testStringInput.value;
      cursorIndex = 0;
      renderAll();
    } catch {
      // ignore if pattern currently invalid
    }
  }

  function performSingleStep() {
    const currentInput = testStringInput.value;
    if (currentInput !== trackedInputString) {
      engine.reset();
      lastStep = null;
      trackedInputString = currentInput;
      cursorIndex = 0;
    }

    const chars = Array.from(trackedInputString);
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

  function runFullSimulation() {
    stopAutoPlay();
    if (!compileCurrentRegex()) return;
    const inputStr = testStringInput.value;
    trackedInputString = inputStr;
    const result = engine.simulate(inputStr);
    cursorIndex = Array.from(inputStr).length;
    lastStep = result.steps.length > 0 ? result.steps[result.steps.length - 1] : null;
    renderAll();
  }

  function toggleAutoPlay() {
    if (autoPlayTimer !== null) {
      stopAutoPlay();
      return;
    }
    const chars = Array.from(testStringInput.value);
    if (testStringInput.value !== trackedInputString || cursorIndex >= chars.length) {
      resetSimulation();
    }
    if (Array.from(testStringInput.value).length === 0) {
      renderAll();
      return;
    }
    autoPlayBtn.setAttribute('aria-pressed', 'true');
    autoPlayBtn.textContent = 'Pause';
    autoPlayTimer = setInterval(() => {
      const stepped = performSingleStep();
      if (!stepped) stopAutoPlay();
    }, 650);
  }

  function renderTelemetry(table, snapshot) {
    if (nfaCountBadge) nfaCountBadge.textContent = String(table.nfa.states.length);
    if (dfaCountBadge) dfaCountBadge.textContent = String(table.dfa.states.length);
    if (alphabetBadge) {
      alphabetBadge.textContent = table.alphabet.length > 0 ? `{${table.alphabet.join(', ')}}` : '∅';
    }

    const totalChars = Array.from(trackedInputString).length;
    const isFinished = cursorIndex >= totalChars;

    if (statusBadge) {
      if (snapshot.isDead) {
        statusBadge.textContent = 'Dead / Rejected';
        statusBadge.dataset.state = 'rejected';
      } else if (isFinished && (totalChars > 0 || snapshot.stepHistory.length === 0)) {
        statusBadge.textContent = snapshot.isAccepted ? 'Accepted' : 'Rejected';
        statusBadge.dataset.state = snapshot.isAccepted ? 'accepted' : 'rejected';
      } else {
        statusBadge.textContent = `Stepping (${cursorIndex}/${totalChars})`;
        statusBadge.dataset.state = 'stepping';
      }
    }
  }

  function renderTape(snapshot) {
    if (!inputTapeEl) return;
    inputTapeEl.replaceChildren();
    const chars = Array.from(trackedInputString);

    if (chars.length === 0) {
      const emptyChip = document.createElement('span');
      emptyChip.className = 'tape-cell tape-empty';
      emptyChip.textContent = 'ε (empty string)';
      inputTapeEl.append(emptyChip);
      return;
    }

    chars.forEach((ch, idx) => {
      const cell = document.createElement('div');
      cell.className = 'tape-cell';
      const stepForIdx = snapshot.stepHistory[idx];
      if (stepForIdx) {
        cell.classList.add(stepForIdx.isDead ? 'tape-dead' : 'tape-consumed');
      } else if (idx === cursorIndex) {
        cell.classList.add('tape-cursor');
      } else {
        cell.classList.add('tape-pending');
      }

      const idxSpan = document.createElement('span');
      idxSpan.className = 'tape-index';
      idxSpan.textContent = String(idx);

      const charSpan = document.createElement('span');
      charSpan.className = 'tape-char';
      charSpan.textContent = ch === ' ' ? '␠' : ch;

      cell.append(idxSpan, charSpan);
      inputTapeEl.append(cell);
    });
  }

  function renderOutcomeBanner(snapshot) {
    if (!outcomeBannerEl) return;
    const chars = Array.from(trackedInputString);
    const isFinished = cursorIndex >= chars.length;
    const activeDisplay = viewMode === 'dfa'
      ? (snapshot.dfaCurrentState ?? '∅ (Dead State)')
      : (snapshot.nfaCurrentStates.length > 0 ? `{${snapshot.nfaCurrentStates.join(', ')}}` : '∅ (Empty Set)');

    outcomeBannerEl.className = 'outcome-banner';

    if (snapshot.isDead || (isFinished && !snapshot.isAccepted)) {
      outcomeBannerEl.classList.add('is-rejected');
      outcomeBannerEl.innerHTML = '';
      const strong = document.createElement('strong');
      strong.textContent = 'REJECTED';
      const detail = document.createElement('span');
      detail.textContent = snapshot.isDead
        ? `No valid transition at step ${snapshot.stepHistory.find((s) => s.isDead)?.stepIndex ?? cursorIndex} — automaton entered dead state (∅).`
        : `End of input reached in non-accepting state ${activeDisplay}.`;
      outcomeBannerEl.append(strong, detail);
      return;
    }

    if (isFinished && snapshot.isAccepted) {
      outcomeBannerEl.classList.add('is-accepted');
      outcomeBannerEl.innerHTML = '';
      const strong = document.createElement('strong');
      strong.textContent = 'ACCEPTED';
      const detail = document.createElement('span');
      detail.textContent = `Exact match confirmed for "${trackedInputString}" in accepting state ${activeDisplay}.`;
      outcomeBannerEl.append(strong, detail);
      return;
    }

    outcomeBannerEl.classList.add('is-stepping');
    outcomeBannerEl.innerHTML = '';
    const strong = document.createElement('strong');
    strong.textContent = cursorIndex === 0 ? 'READY' : 'STEPPING';
    const detail = document.createElement('span');
    detail.textContent = `Active ${viewMode.toUpperCase()} state: ${activeDisplay} • Next char: '${chars[cursorIndex] === ' ' ? '␠' : chars[cursorIndex]}' (${cursorIndex + 1}/${chars.length})`;
    outcomeBannerEl.append(strong, detail);
  }

  function renderSvgGraph(table, snapshot) {
    diagramSvg.replaceChildren();
    const isDfa = viewMode === 'dfa';
    const model = isDfa ? table.dfa : table.nfa;
    const states = model.states;
    const groupedEdges = groupParallelEdges(model.transitions);

    const { positions, width, height } = computeBfsLayeredLayout(states, model.transitions, model.startState);
    diagramSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const defs = createSvgElement('defs');
    const makeMarker = (id, color) => {
      const marker = createSvgElement('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: 9,
        refY: 5,
        markerWidth: 7,
        markerHeight: 7,
        orient: 'auto-start-reverse',
      });
      marker.append(createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: color }));
      return marker;
    };
    defs.append(
      makeMarker('arrow-default', '#64748b'),
      makeMarker('arrow-epsilon', '#a855f7'),
      makeMarker('arrow-active', '#38bdf8')
    );
    diagramSvg.append(defs);

    const nodeRadius = isDfa ? 27 : 22;
    const activeEdgeIds = new Set();
    if (lastStep) {
      if (isDfa && lastStep.traversedDfaEdgeId) {
        activeEdgeIds.add(lastStep.traversedDfaEdgeId);
      } else if (!isDfa) {
        lastStep.traversedNfaSymbolEdgeIds.forEach((id) => activeEdgeIds.add(id));
        lastStep.traversedNfaEpsilonEdgeIds.forEach((id) => activeEdgeIds.add(id));
      }
    }

    const activeStateSet = new Set(
      isDfa
        ? (snapshot.dfaCurrentState ? [snapshot.dfaCurrentState] : [])
        : snapshot.nfaCurrentStates
    );

    const pairCounts = new Map();
    for (const g of groupedEdges) {
      if (g.from === g.to) continue;
      const pairKey = `${g.from}|${g.to}`;
      pairCounts.set(pairKey, (pairCounts.get(pairKey) || 0) + 1);
    }

    // Start entry arrow
    const startPos = positions.get(model.startState);
    if (startPos) {
      const entryLine = createSvgElement('path', {
        d: `M ${startPos.x - nodeRadius - 38} ${startPos.y} L ${startPos.x - nodeRadius - 4} ${startPos.y}`,
        class: 'start-entry-arrow',
        'marker-end': 'url(#arrow-active)',
      });
      const entryText = createSvgElement('text', {
        x: startPos.x - nodeRadius - 44,
        y: startPos.y - 8,
        class: 'start-entry-label',
        'text-anchor': 'end',
      }, 'start');
      diagramSvg.append(entryLine, entryText);
    }

    // Draw edges
    const edgesLayer = createSvgElement('g', { class: 'edges-layer' });
    groupedEdges.forEach((edge) => {
      const a = positions.get(edge.from);
      const b = positions.get(edge.to);
      if (!a || !b) return;

      const isActive = edge.edgeIds.some((id) => activeEdgeIds.has(id));
      const labelText = edge.labels.join(', ');
      let d;
      let labelX;
      let labelY;

      if (edge.from === edge.to) {
        const rx = nodeRadius * 0.72;
        const loopTop = nodeRadius + 38;
        d = `M ${a.x - rx} ${a.y - nodeRadius + 5} C ${a.x - 42} ${a.y - loopTop - 22}, ${a.x + 42} ${a.y - loopTop - 22}, ${a.x + rx} ${a.y - nodeRadius + 5}`;
        labelX = a.x;
        labelY = a.y - loopTop - 16;
      } else {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;

        const hasReverse = pairCounts.has(`${edge.to}|${edge.from}`);
        const isBackEdge = b.x < a.x;
        let curveOffset = 0;
        if (hasReverse) {
          curveOffset = 34;
        } else if (isBackEdge) {
          curveOffset = 52;
        } else if (Math.abs(dy) < 4 && Math.abs(dx) > 170) {
          curveOffset = -34;
        }

        const nx = -uy;
        const ny = ux;
        const midX = (a.x + b.x) / 2 + nx * curveOffset;
        const midY = (a.y + b.y) / 2 + ny * curveOffset;

        const sx = a.x + ux * nodeRadius;
        const sy = a.y + uy * nodeRadius;
        const ex = b.x - ux * (nodeRadius + 3);
        const ey = b.y - uy * (nodeRadius + 3);

        if (curveOffset === 0) {
          d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;
          labelX = midX;
          labelY = midY - 10;
        } else {
          d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
          labelX = 0.25 * sx + 0.5 * midX + 0.25 * ex;
          labelY = 0.25 * sy + 0.5 * midY + 0.25 * ey - 6;
        }
      }

      const markerId = isActive
        ? 'url(#arrow-active)'
        : (edge.isEpsilon ? 'url(#arrow-epsilon)' : 'url(#arrow-default)');

      const pathEl = createSvgElement('path', {
        d,
        class: [
          'transition-path',
          edge.isEpsilon ? 'is-epsilon' : '',
          isActive ? 'is-active' : '',
        ].filter(Boolean).join(' '),
        'marker-end': markerId,
      });

      const pillWidth = Math.max(22, labelText.length * 8 + 12);
      const pill = createSvgElement('rect', {
        x: labelX - pillWidth / 2,
        y: labelY - 11,
        width: pillWidth,
        height: 18,
        rx: 5,
        class: ['edge-label-bg', edge.isEpsilon ? 'is-epsilon' : '', isActive ? 'is-active' : ''].filter(Boolean).join(' '),
      });

      const textEl = createSvgElement('text', {
        x: labelX,
        y: labelY + 2,
        'text-anchor': 'middle',
        class: ['edge-label', edge.isEpsilon ? 'is-epsilon' : '', isActive ? 'is-active' : ''].filter(Boolean).join(' '),
      }, labelText);

      edgesLayer.append(pathEl, pill, textEl);
    });
    diagramSvg.append(edgesLayer);

    // Draw nodes
    const nodesLayer = createSvgElement('g', { class: 'nodes-layer' });
    const totalChars = Array.from(trackedInputString).length;
    const isFinished = cursorIndex >= totalChars;

    for (const s of states) {
      const pos = positions.get(s.id);
      if (!pos) continue;
      const isActive = activeStateSet.has(s.id);
      const isRejectedFinal = isActive && isFinished && !snapshot.isAccepted;
      const isAcceptedFinal = isActive && isFinished && snapshot.isAccepted;

      const group = createSvgElement('g', {
        class: [
          'state-node',
          s.isStart ? 'is-start' : '',
          s.isAccept ? 'is-accept' : '',
          isActive ? 'is-active' : '',
          isAcceptedFinal ? 'is-accepted-final' : '',
          isRejectedFinal ? 'is-rejected-final' : '',
        ].filter(Boolean).join(' '),
        transform: `translate(${pos.x}, ${pos.y})`,
      });

      if (isActive) {
        group.append(createSvgElement('circle', {
          r: nodeRadius + 8,
          class: 'node-pulse-ring',
        }));
      }

      group.append(createSvgElement('circle', {
        r: nodeRadius,
        class: 'node-circle',
      }));

      if (s.isAccept) {
        group.append(createSvgElement('circle', {
          r: nodeRadius - 5,
          class: 'node-accept-inner',
        }));
      }

      group.append(createSvgElement('text', {
        y: isDfa && s.nfaSetLabel ? -2 : 4,
        'text-anchor': 'middle',
        class: 'node-id-label',
      }, s.id));

      if (isDfa && s.nfaSetLabel) {
        const subsetDisplay = s.nfaSetLabel.length > 14 ? `${s.nfaSetLabel.slice(0, 12)}…}` : s.nfaSetLabel;
        group.append(createSvgElement('text', {
          y: 13,
          'text-anchor': 'middle',
          class: 'node-subset-label',
        }, subsetDisplay));
      }

      nodesLayer.append(group);
    }
    diagramSvg.append(nodesLayer);
  }

  function renderTransitionTable(table, snapshot) {
    if (!transitionTableHeadEl || !transitionTableBodyEl) return;
    const isDfa = viewMode === 'dfa';
    const symbols = isDfa ? table.alphabet : [...table.alphabet, 'ε'];
    const rows = isDfa ? table.dfa.rows : table.nfa.rows;
    const activeSet = new Set(
      isDfa
        ? (snapshot.dfaCurrentState ? [snapshot.dfaCurrentState] : [])
        : snapshot.nfaCurrentStates
    );

    transitionTableHeadEl.innerHTML = '';
    const headerRow = document.createElement('tr');
    const stateTh = document.createElement('th');
    stateTh.textContent = 'State';
    headerRow.append(stateTh);

    if (isDfa) {
      const subsetTh = document.createElement('th');
      subsetTh.textContent = 'NFA Subset';
      headerRow.append(subsetTh);
    }

    for (const sym of symbols) {
      const th = document.createElement('th');
      th.textContent = sym === ' ' ? '␠' : sym;
      headerRow.append(th);
    }
    transitionTableHeadEl.append(headerRow);

    transitionTableBodyEl.innerHTML = '';
    for (const row of rows) {
      const tr = document.createElement('tr');
      if (activeSet.has(row.state)) {
        tr.classList.add('row-active');
      }

      const stateTd = document.createElement('td');
      stateTd.className = 'state-cell';
      const prefix = row.isStart ? '→ ' : '';
      const suffix = row.isAccept ? ' ★' : '';
      stateTd.textContent = `${prefix}${row.state}${suffix}`;
      tr.append(stateTd);

      if (isDfa) {
        const subsetTd = document.createElement('td');
        subsetTd.className = 'subset-cell';
        subsetTd.textContent = row.nfaSetLabel;
        tr.append(subsetTd);
      }

      for (const sym of symbols) {
        const td = document.createElement('td');
        if (isDfa) {
          const target = row.transitions[sym];
          td.textContent = target ?? '∅';
          if (target === null) td.classList.add('cell-empty');
          if (lastStep && lastStep.fromDfaState === row.state && lastStep.char === sym) {
            td.classList.add(lastStep.isDead ? 'cell-dead' : 'cell-traversed');
          }
        } else {
          const targets = row.transitions[sym] || [];
          td.textContent = targets.length > 0 ? `{${targets.join(', ')}}` : '∅';
          if (targets.length === 0) td.classList.add('cell-empty');
        }
        tr.append(td);
      }

      transitionTableBodyEl.append(tr);
    }
  }

  function renderStepLog(snapshot) {
    if (!stepLogEl) return;
    stepLogEl.replaceChildren();

    if (snapshot.stepHistory.length === 0) {
      const li = document.createElement('li');
      li.className = 'step-log-empty';
      li.textContent = 'Click "Step Char" or "Simulate" to trace state transitions.';
      stepLogEl.append(li);
      return;
    }

    for (const step of snapshot.stepHistory) {
      const li = document.createElement('li');
      li.className = `step-log-item ${step.isDead ? 'is-dead' : (step.accepted ? 'is-accepting' : '')}`;

      const badge = document.createElement('span');
      badge.className = 'step-badge';
      badge.textContent = `#${step.stepIndex} '${step.char === ' ' ? '␠' : step.char}'`;

      const route = document.createElement('span');
      route.className = 'step-route';
      if (viewMode === 'dfa') {
        route.textContent = `${step.fromDfaState ?? '∅'} → ${step.toDfaState ?? '∅'}`;
      } else {
        const fromLabel = step.fromNfaStates.length ? `{${step.fromNfaStates.join(',')}}` : '∅';
        const toLabel = step.toNfaStates.length ? `{${step.toNfaStates.join(',')}}` : '∅';
        route.textContent = `${fromLabel} → ${toLabel}`;
      }

      li.append(badge, route);
      stepLogEl.append(li);
    }
  }

  function renderAll() {
    const table = engine.getTransitionTable();
    const snapshot = engine.getStateSnapshot();
    renderTelemetry(table, snapshot);
    renderTape(snapshot);
    renderOutcomeBanner(snapshot);
    renderSvgGraph(table, snapshot);
    renderTransitionTable(table, snapshot);
    renderStepLog(snapshot);
  }

  function setViewMode(mode) {
    viewMode = mode;
    if (modeDfaBtn) {
      modeDfaBtn.classList.toggle('is-active', mode === 'dfa');
      modeDfaBtn.setAttribute('aria-pressed', String(mode === 'dfa'));
    }
    if (modeNfaBtn) {
      modeNfaBtn.classList.toggle('is-active', mode === 'nfa');
      modeNfaBtn.setAttribute('aria-pressed', String(mode === 'nfa'));
    }
    try {
      renderAll();
    } catch {
      // ignore if uncompiled
    }
  }

  compileBtn?.addEventListener('click', compileCurrentRegex);
  regexInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') compileCurrentRegex();
  });
  testStringInput?.addEventListener('input', () => {
    resetSimulation();
  });
  stepBtn?.addEventListener('click', performSingleStep);
  autoPlayBtn?.addEventListener('click', toggleAutoPlay);
  simulateBtn?.addEventListener('click', runFullSimulation);
  resetBtn?.addEventListener('click', resetSimulation);
  modeDfaBtn?.addEventListener('click', () => setViewMode('dfa'));
  modeNfaBtn?.addEventListener('click', () => setViewMode('nfa'));

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      regexInput.value = btn.dataset.presetRegex || '';
      if (btn.dataset.presetSample !== undefined && testStringInput) {
        testStringInput.value = btn.dataset.presetSample;
      }
      compileCurrentRegex();
    });
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', stopAutoPlay);
  }

  compileCurrentRegex();
  return engine;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountAutomatonVisualizer(document));
  } else {
    mountAutomatonVisualizer(document);
  }
}

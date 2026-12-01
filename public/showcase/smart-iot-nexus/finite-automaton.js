/**
 * Smart IoT Nexus - Regular Expression to NFA/DFA State Machine Compiler & Simulator
 * Implements formal regex parsing, Thompson's construction (NFA with epsilon transitions),
 * and Powerset/Subset construction (DFA) with character-by-character step debugging.
 */

export const EPSILON = 'ε';

class RegexParser {
  constructor(pattern) {
    this.pattern = pattern;
    this.pos = 0;
  }

  parse() {
    if (this.pattern.length === 0) {
      return { type: 'epsilon' };
    }
    const ast = this.parseAlternation();
    if (this.pos < this.pattern.length) {
      throw new SyntaxError(`Unexpected character '${this.pattern[this.pos]}' at index ${this.pos}`);
    }
    return ast;
  }

  peek() {
    return this.pos < this.pattern.length ? this.pattern[this.pos] : null;
  }

  consume() {
    return this.pattern[this.pos++];
  }

  parseAlternation() {
    const branches = [this.parseConcat()];
    while (this.peek() === '|') {
      this.consume();
      branches.push(this.parseConcat());
    }
    if (branches.length === 1) return branches[0];
    return branches.reduce((left, right) => ({ type: 'union', left, right }));
  }

  parseConcat() {
    const parts = [];
    while (true) {
      const ch = this.peek();
      if (ch === null || ch === '|' || ch === ')') break;
      parts.push(this.parseQuantified());
    }
    if (parts.length === 0) {
      return { type: 'epsilon' };
    }
    return parts.reduce((left, right) => ({ type: 'concat', left, right }));
  }

  parseQuantified() {
    let node = this.parseAtom();
    const ch = this.peek();
    if (ch === '*' || ch === '+' || ch === '?') {
      this.consume();
      if (ch === '*') node = { type: 'star', expr: node };
      else if (ch === '+') node = { type: 'plus', expr: node };
      else node = { type: 'optional', expr: node };
    }
    return node;
  }

  parseAtom() {
    const ch = this.peek();
    if (ch === null) {
      throw new SyntaxError('Unexpected end of regular expression');
    }
    if (ch === '*' || ch === '+' || ch === '?') {
      throw new SyntaxError(`Quantifier '${ch}' has nothing to repeat at index ${this.pos}`);
    }
    if (ch === '(') {
      this.consume();
      const expr = this.parseAlternation();
      if (this.peek() !== ')') {
        throw new SyntaxError(`Unclosed '(' group in regular expression`);
      }
      this.consume();
      return expr;
    }
    if (ch === '[') {
      return this.parseCharClass();
    }
    if (ch === '\\') {
      this.consume();
      const escaped = this.peek();
      if (escaped === null) {
        throw new SyntaxError('Trailing backslash escape at end of regular expression');
      }
      this.consume();
      return { type: 'literal', value: this._decodeEscape(escaped) };
    }
    this.consume();
    return { type: 'literal', value: ch };
  }

  parseCharClass() {
    const startIdx = this.pos;
    this.consume(); // '['
    const chars = new Set();
    let closed = false;

    while (this.pos < this.pattern.length) {
      const ch = this.consume();
      if (ch === ']') {
        closed = true;
        break;
      }
      const first = ch === '\\' ? this._consumeEscapedChar() : ch;

      if (this.peek() === '-' && this.pos + 1 < this.pattern.length && this.pattern[this.pos + 1] !== ']') {
        this.consume(); // '-'
        const endRaw = this.consume();
        const last = endRaw === '\\' ? this._consumeEscapedChar() : endRaw;
        const startCode = first.charCodeAt(0);
        const endCode = last.charCodeAt(0);
        if (startCode > endCode) {
          throw new SyntaxError(`Invalid character range '${first}-${last}' at index ${startIdx}`);
        }
        for (let code = startCode; code <= endCode; code++) {
          chars.add(String.fromCharCode(code));
        }
      } else {
        chars.add(first);
      }
    }

    if (!closed) {
      throw new SyntaxError(`Unclosed character class '[' starting at index ${startIdx}`);
    }
    if (chars.size === 0) {
      throw new SyntaxError(`Empty character class '[]' at index ${startIdx}`);
    }
    return { type: 'charClass', chars: [...chars] };
  }

  _consumeEscapedChar() {
    if (this.pos >= this.pattern.length) {
      throw new SyntaxError('Trailing backslash inside character class');
    }
    return this._decodeEscape(this.consume());
  }

  _decodeEscape(ch) {
    if (ch === 'n') return '\n';
    if (ch === 't') return '\t';
    if (ch === 'r') return '\r';
    return ch;
  }
}

export class SmartIotNexusAutomatonEngine {
  constructor(pattern = null) {
    this.pattern = null;
    this.ast = null;
    this.nfa = null;
    this.dfa = null;
    this.alphabet = [];
    this.currentState = null;
    this.activeNfaStates = new Set();
    this.stepIndex = 0;
    this.history = [];
    this.inputString = '';
    this.compiled = false;

    if (pattern !== null) {
      this.compileRegex(pattern);
    }
  }

  /**
   * Compiles a regular expression pattern into a Thompson NFA and Subset-Constructed DFA.
   * @param {string} pattern
   */
  compileRegex(pattern) {
    if (typeof pattern !== 'string') {
      throw new TypeError('Regex pattern must be a string');
    }

    const parser = new RegexParser(pattern);
    const ast = parser.parse();
    const nfa = this._buildThompsonNfa(ast);
    const alphabet = this._extractAlphabet(nfa);
    const dfa = this._subsetConstruction(nfa, alphabet);

    this.pattern = pattern;
    this.ast = ast;
    this.nfa = nfa;
    this.alphabet = alphabet;
    this.dfa = dfa;
    this.compiled = true;

    this.reset('');

    return {
      pattern: this.pattern,
      alphabet: [...this.alphabet],
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      nfa: this._serializeNfa(),
      dfa: this._serializeDfa()
    };
  }

  /**
   * Resets simulation state back to the initial state (q0 and its epsilon closure).
   * @param {string} [inputString='']
   */
  reset(inputString = '') {
    this._ensureCompiled();
    this.inputString = typeof inputString === 'string' ? inputString : String(inputString);
    this.currentState = this.dfa.startState;
    this.activeNfaStates = this._epsilonClosure(new Set([this.nfa.start]), this.nfa);
    this.stepIndex = 0;
    this.history = [];

    return {
      currentState: this.currentState,
      nfaStates: [...this.activeNfaStates].sort((a, b) => a - b),
      isAccepting: this.dfa.acceptStates.has(this.currentState),
      stepIndex: 0
    };
  }

  /**
   * Advances the DFA (and parallel NFA state set) by consuming a single character.
   * @param {string} char
   */
  stepChar(char) {
    this._ensureCompiled();
    if (typeof char !== 'string' || char.length !== 1) {
      throw new TypeError('stepChar expects a single character string');
    }

    const fromState = this.currentState;
    const fromNfaStates = [...this.activeNfaStates].sort((a, b) => a - b);

    const nextDfaState =
      fromState !== null && this.dfa.transitions[fromState]?.[char] !== undefined
        ? this.dfa.transitions[fromState][char]
        : null;

    const movedNfa = this._moveNfa(this.activeNfaStates, char, this.nfa);
    const nextNfaSet = this._epsilonClosure(movedNfa, this.nfa);

    this.currentState = nextDfaState;
    this.activeNfaStates = nextNfaSet;
    this.stepIndex += 1;

    const isDead = nextDfaState === null;
    const isAccepting = !isDead && this.dfa.acceptStates.has(nextDfaState);
    const toNfaStates = [...nextNfaSet].sort((a, b) => a - b);

    const stepRecord = {
      step: this.stepIndex,
      char,
      fromState,
      toState: nextDfaState,
      currentState: nextDfaState,
      fromNfaStates,
      toNfaStates,
      nfaStates: toNfaStates,
      isAccepting,
      accepted: isAccepting,
      isDead
    };

    this.history.push(stepRecord);
    return stepRecord;
  }

  /**
   * Simulates the entire input string from q0 and reports acceptance/rejection and step trace.
   * @param {string} inputString
   */
  simulate(inputString) {
    this._ensureCompiled();
    if (typeof inputString !== 'string') {
      throw new TypeError('Input string must be a string');
    }

    this.reset(inputString);
    for (let i = 0; i < inputString.length; i++) {
      this.stepChar(inputString[i]);
    }

    const accepted = this.currentState !== null && this.dfa.acceptStates.has(this.currentState);
    return {
      pattern: this.pattern,
      input: inputString,
      accepted,
      finalState: this.currentState,
      nfaStates: [...this.activeNfaStates].sort((a, b) => a - b),
      steps: this.history.map((s) => ({ ...s }))
    };
  }

  /**
   * Returns the formal DFA transition table and NFA metadata for inspection and UI rendering.
   */
  getTransitionTable() {
    if (!this.compiled) {
      return {
        pattern: null,
        alphabet: [],
        startState: null,
        acceptStates: [],
        states: [],
        transitions: {},
        rows: [],
        nfa: null
      };
    }

    const rows = this.dfa.states.map((state) => ({
      state: state.id,
      isStart: state.isStart,
      isAccept: state.isAccept,
      nfaStates: [...state.nfaStates],
      transitions: { ...this.dfa.transitions[state.id] }
    }));

    const transitionsCopy = {};
    for (const state of this.dfa.states) {
      transitionsCopy[state.id] = { ...this.dfa.transitions[state.id] };
    }

    return {
      pattern: this.pattern,
      alphabet: [...this.alphabet],
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      states: this.dfa.states.map((s) => ({
        id: s.id,
        isStart: s.isStart,
        isAccept: s.isAccept,
        nfaStates: [...s.nfaStates]
      })),
      transitions: transitionsCopy,
      rows,
      nfa: this._serializeNfa()
    };
  }

  _ensureCompiled() {
    if (!this.compiled) {
      throw new Error('No regular expression compiled. Call compileRegex(pattern) first.');
    }
  }

  _buildThompsonNfa(ast) {
    let nextId = 0;
    const states = new Set();
    const transitions = new Map(); // stateId -> Map<char, Set<stateId>>
    const epsilonTransitions = new Map(); // stateId -> Set<stateId>

    const createState = () => {
      const id = nextId++;
      states.add(id);
      transitions.set(id, new Map());
      epsilonTransitions.set(id, new Set());
      return id;
    };

    const addEpsilon = (from, to) => {
      epsilonTransitions.get(from).add(to);
    };

    const addChar = (from, symbol, to) => {
      const stateMap = transitions.get(from);
      if (!stateMap.has(symbol)) {
        stateMap.set(symbol, new Set());
      }
      stateMap.get(symbol).add(to);
    };

    const build = (node) => {
      switch (node.type) {
        case 'epsilon': {
          const start = createState();
          const accept = createState();
          addEpsilon(start, accept);
          return { start, accept };
        }
        case 'literal': {
          const start = createState();
          const accept = createState();
          addChar(start, node.value, accept);
          return { start, accept };
        }
        case 'charClass': {
          const start = createState();
          const accept = createState();
          for (const ch of node.chars) {
            addChar(start, ch, accept);
          }
          return { start, accept };
        }
        case 'concat': {
          const leftFrag = build(node.left);
          const rightFrag = build(node.right);
          addEpsilon(leftFrag.accept, rightFrag.start);
          return { start: leftFrag.start, accept: rightFrag.accept };
        }
        case 'union': {
          const start = createState();
          const accept = createState();
          const leftFrag = build(node.left);
          const rightFrag = build(node.right);
          addEpsilon(start, leftFrag.start);
          addEpsilon(start, rightFrag.start);
          addEpsilon(leftFrag.accept, accept);
          addEpsilon(rightFrag.accept, accept);
          return { start, accept };
        }
        case 'star': {
          const start = createState();
          const accept = createState();
          const inner = build(node.expr);
          addEpsilon(start, inner.start);
          addEpsilon(start, accept);
          addEpsilon(inner.accept, inner.start);
          addEpsilon(inner.accept, accept);
          return { start, accept };
        }
        case 'plus': {
          const start = createState();
          const accept = createState();
          const inner = build(node.expr);
          addEpsilon(start, inner.start);
          addEpsilon(inner.accept, inner.start);
          addEpsilon(inner.accept, accept);
          return { start, accept };
        }
        case 'optional': {
          const start = createState();
          const accept = createState();
          const inner = build(node.expr);
          addEpsilon(start, inner.start);
          addEpsilon(start, accept);
          addEpsilon(inner.accept, accept);
          return { start, accept };
        }
        default:
          throw new Error(`Unknown AST node type: ${node.type}`);
      }
    };

    const root = build(ast);
    return {
      start: root.start,
      accept: root.accept,
      states: [...states],
      transitions,
      epsilonTransitions
    };
  }

  _extractAlphabet(nfa) {
    const symbols = new Set();
    for (const stateMap of nfa.transitions.values()) {
      for (const sym of stateMap.keys()) {
        symbols.add(sym);
      }
    }
    return [...symbols].sort();
  }

  _epsilonClosure(stateSet, nfa) {
    const closure = new Set(stateSet);
    const stack = [...stateSet];

    while (stack.length > 0) {
      const state = stack.pop();
      const epsTargets = nfa.epsilonTransitions.get(state);
      if (!epsTargets) continue;
      for (const target of epsTargets) {
        if (!closure.has(target)) {
          closure.add(target);
          stack.push(target);
        }
      }
    }
    return closure;
  }

  _moveNfa(stateSet, symbol, nfa) {
    const next = new Set();
    for (const state of stateSet) {
      const symMap = nfa.transitions.get(state);
      if (!symMap) continue;
      const targets = symMap.get(symbol);
      if (!targets) continue;
      for (const target of targets) {
        next.add(target);
      }
    }
    return next;
  }

  _subsetConstruction(nfa, alphabet) {
    const keyOf = (set) => [...set].sort((a, b) => a - b).join(',');

    const startClosure = this._epsilonClosure(new Set([nfa.start]), nfa);
    const startKey = keyOf(startClosure);

    const keyToState = new Map();
    const dfaStates = [];
    const dfaTransitions = {};
    const acceptStates = new Set();
    const queue = [];

    const registerState = (nfaSet, key) => {
      const id = `q${dfaStates.length}`;
      const isStart = dfaStates.length === 0;
      const isAccept = nfaSet.has(nfa.accept);
      const stateObj = {
        id,
        isStart,
        isAccept,
        nfaStates: [...nfaSet].sort((a, b) => a - b)
      };
      keyToState.set(key, stateObj);
      dfaStates.push(stateObj);
      dfaTransitions[id] = {};
      if (isAccept) {
        acceptStates.add(id);
      }
      queue.push({ id, nfaSet });
      return stateObj;
    };

    const startObj = registerState(startClosure, startKey);

    while (queue.length > 0) {
      const current = queue.shift();
      for (const sym of alphabet) {
        const moved = this._moveNfa(current.nfaSet, sym, nfa);
        if (moved.size === 0) {
          dfaTransitions[current.id][sym] = null;
          continue;
        }
        const targetClosure = this._epsilonClosure(moved, nfa);
        const targetKey = keyOf(targetClosure);
        let targetState = keyToState.get(targetKey);
        if (!targetState) {
          targetState = registerState(targetClosure, targetKey);
        }
        dfaTransitions[current.id][sym] = targetState.id;
      }
    }

    return {
      startState: startObj.id,
      acceptStates,
      states: dfaStates,
      transitions: dfaTransitions
    };
  }

  _serializeNfa() {
    const transitions = {};
    for (const [stateId, symMap] of this.nfa.transitions.entries()) {
      const entry = {};
      for (const [sym, targets] of symMap.entries()) {
        entry[sym] = [...targets].sort((a, b) => a - b);
      }
      transitions[stateId] = entry;
    }

    const epsilonTransitions = {};
    for (const [stateId, targets] of this.nfa.epsilonTransitions.entries()) {
      epsilonTransitions[stateId] = [...targets].sort((a, b) => a - b);
    }

    return {
      startState: this.nfa.start,
      acceptState: this.nfa.accept,
      stateCount: this.nfa.states.length,
      states: [...this.nfa.states],
      transitions,
      epsilonTransitions
    };
  }

  _serializeDfa() {
    return {
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      stateCount: this.dfa.states.length,
      states: this.dfa.states.map((s) => ({ ...s, nfaStates: [...s.nfaStates] })),
      transitions: structuredClone(this.dfa.transitions)
    };
  }
}

/* ============================================================================
 * Browser UI Controller & Interactive SVG State Diagram Visualizer
 * ========================================================================== */

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatEdgeLabels(labels) {
  if (labels.length <= 3) return labels.join(', ');
  const sorted = [...labels].sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0));
  const ranges = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i];
    if (curr.charCodeAt(0) === prev.charCodeAt(0) + 1) {
      prev = curr;
    } else {
      ranges.push(start === prev ? start : `${start}–${prev}`);
      start = curr;
      prev = curr;
    }
  }
  ranges.push(start === prev ? start : `${start}–${prev}`);
  return ranges.join(', ');
}

function buildGraphLayout(mode, table, engine) {
  const nodes = [];
  const rawEdges = [];

  if (mode === 'nfa' && engine.nfa) {
    const nfa = table.nfa;
    for (const id of nfa.states) {
      nodes.push({
        id: `n${id}`,
        rawId: id,
        label: `n${id}`,
        isStart: id === nfa.startState,
        isAccept: id === nfa.acceptState,
        subtitle: id === nfa.startState ? 'NFA Start' : id === nfa.acceptState ? 'NFA Accept' : 'NFA'
      });
    }
    for (const [fromId, symObj] of Object.entries(nfa.transitions)) {
      for (const [sym, targets] of Object.entries(symObj)) {
        for (const toId of targets) {
          rawEdges.push({ from: `n${fromId}`, to: `n${toId}`, label: sym, isEpsilon: false });
        }
      }
    }
    for (const [fromId, targets] of Object.entries(nfa.epsilonTransitions)) {
      for (const toId of targets) {
        rawEdges.push({ from: `n${fromId}`, to: `n${toId}`, label: EPSILON, isEpsilon: true });
      }
    }
  } else {
    for (const st of table.states) {
      nodes.push({
        id: st.id,
        rawId: st.id,
        label: st.id,
        isStart: st.isStart,
        isAccept: st.isAccept,
        subtitle: `{${st.nfaStates.join(',')}}`
      });
    }
    for (const [fromId, symMap] of Object.entries(table.transitions)) {
      for (const [sym, toId] of Object.entries(symMap)) {
        if (toId !== null) {
          rawEdges.push({ from: fromId, to: toId, label: sym, isEpsilon: false });
        }
      }
    }
  }

  // Merge parallel edges between the same (from, to)
  const edgeGroups = new Map();
  for (const edge of rawEdges) {
    const key = `${edge.from}=>${edge.to}`;
    if (!edgeGroups.has(key)) {
      edgeGroups.set(key, {
        from: edge.from,
        to: edge.to,
        labels: [],
        hasEpsilon: false
      });
    }
    const group = edgeGroups.get(key);
    if (!group.labels.includes(edge.label)) {
      group.labels.push(edge.label);
    }
    if (edge.isEpsilon) group.hasEpsilon = true;
  }

  const edges = [...edgeGroups.values()].map((g) => ({
    ...g,
    displayLabel: formatEdgeLabels(g.labels)
  }));

  // BFS layered layout from start node
  const adj = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    adj.get(e.from)?.push(e.to);
  }

  const layerOf = new Map();
  const startNode = nodes.find((n) => n.isStart) || nodes[0];
  if (startNode) {
    const q = [startNode.id];
    layerOf.set(startNode.id, 0);
    while (q.length > 0) {
      const curr = q.shift();
      const currLayer = layerOf.get(curr);
      for (const nxt of adj.get(curr) || []) {
        if (!layerOf.has(nxt)) {
          layerOf.set(nxt, currLayer + 1);
          q.push(nxt);
        }
      }
    }
  }

  for (const n of nodes) {
    if (!layerOf.has(n.id)) layerOf.set(n.id, 0);
  }

  const layers = new Map();
  for (const n of nodes) {
    const layer = layerOf.get(n.id);
    if (!layers.has(layer)) layers.set(layer, []);
    layers.get(layer).push(n);
  }

  const maxLayer = Math.max(0, ...layers.keys());
  const maxPerLayer = Math.max(1, ...[...layers.values()].map((arr) => arr.length));
  const xGap = 155;
  const yGap = 115;
  const padX = 95;
  const padY = 85;

  const width = Math.max(640, padX * 2 + maxLayer * xGap + 40);
  const height = Math.max(300, padY * 2 + (maxPerLayer - 1) * yGap + 40);

  const positions = new Map();
  for (const [layerIdx, layerNodes] of layers.entries()) {
    const totalH = (layerNodes.length - 1) * yGap;
    const startY = height / 2 - totalH / 2;
    layerNodes.forEach((n, idx) => {
      positions.set(n.id, {
        x: padX + layerIdx * xGap,
        y: startY + idx * yGap
      });
    });
  }

  return { nodes, edges, positions, width, height };
}

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const engine = new SmartIotNexusAutomatonEngine();

    const regexInput = document.getElementById('regex-input');
    const testStringInput = document.getElementById('test-string-input');
    const compileBtn = document.getElementById('compile-btn');
    const stepBtn = document.getElementById('step-btn');
    const simulateBtn = document.getElementById('simulate-btn');
    const playBtn = document.getElementById('play-btn');
    const resetBtn = document.getElementById('reset-btn');
    const modeDfaBtn = document.getElementById('mode-dfa-btn');
    const modeNfaBtn = document.getElementById('mode-nfa-btn');

    const regexError = document.getElementById('regex-error');
    const outcomeBanner = document.getElementById('outcome-banner');
    const outcomeBadge = document.getElementById('outcome-badge');
    const outcomeDetail = document.getElementById('outcome-detail');
    const charTape = document.getElementById('char-tape');
    const diagramSvg = document.getElementById('automaton-svg');
    const tableContainer = document.getElementById('transition-table-container');
    const traceLog = document.getElementById('trace-log');
    const statDfaCount = document.getElementById('stat-dfa-count');
    const statNfaCount = document.getElementById('stat-nfa-count');
    const statActiveState = document.getElementById('stat-active-state');
    const statAlphabet = document.getElementById('stat-alphabet');
    const presetButtons = document.querySelectorAll('.preset-chip');

    let viewMode = 'dfa';
    let autoPlayTimer = null;
    let lastTransition = null;

    const stopAutoPlay = () => {
      if (autoPlayTimer !== null) {
        clearInterval(autoPlayTimer);
        autoPlayTimer = null;
      }
      if (playBtn) playBtn.textContent = 'Auto-Play';
    };

    const renderTape = () => {
      if (!charTape) return;
      const input = testStringInput?.value ?? '';
      const idx = engine.stepIndex;

      if (input.length === 0) {
        charTape.innerHTML = `<span class="tape-empty">ε (empty input string)</span>`;
        return;
      }

      charTape.innerHTML = [...input]
        .map((ch, i) => {
          let cls = 'tape-cell';
          if (i < idx) cls += ' consumed';
          else if (i === idx) cls += ' current';
          const escaped = ch === ' ' ? '␣' : escapeHtml(ch);
          return `<span class="${cls}" title="Index ${i}">${escaped}</span>`;
        })
        .join('');
    };

    const renderBanner = () => {
      if (!outcomeBanner || !outcomeBadge || !outcomeDetail) return;
      outcomeBanner.classList.remove('status-accepted', 'status-rejected', 'status-stepping', 'status-idle');

      if (!engine.compiled) {
        outcomeBanner.classList.add('status-idle');
        outcomeBadge.textContent = 'IDLE';
        outcomeDetail.textContent = 'Compile a regular expression to begin simulation.';
        return;
      }

      const input = testStringInput?.value ?? '';
      const consumedAll = engine.stepIndex >= input.length;
      const isDead = engine.currentState === null;
      const isAccepting = !isDead && engine.dfa.acceptStates.has(engine.currentState);

      if (isDead) {
        outcomeBanner.classList.add('status-rejected');
        outcomeBadge.textContent = 'REJECTED (DEAD STATE)';
        const failedStep = engine.history[engine.history.length - 1];
        outcomeDetail.textContent = failedStep
          ? `No transition for '${failedStep.char}' from ${failedStep.fromState ?? 'DEAD'} at step ${failedStep.step}.`
          : 'Input entered dead trap state.';
      } else if (consumedAll) {
        if (isAccepting) {
          outcomeBanner.classList.add('status-accepted');
          outcomeBadge.textContent = 'ACCEPTED';
          outcomeDetail.textContent = `Input "${input}" reached accepting state ${engine.currentState} in ${engine.stepIndex} step(s).`;
        } else {
          outcomeBanner.classList.add('status-rejected');
          outcomeBadge.textContent = 'REJECTED';
          outcomeDetail.textContent = `Input "${input}" ended in non-accepting state ${engine.currentState}.`;
        }
      } else {
        outcomeBanner.classList.add('status-stepping');
        outcomeBadge.textContent = isAccepting ? 'STEPPING (ACCEPTING)' : 'STEPPING';
        outcomeDetail.textContent = `At state ${engine.currentState} (${engine.stepIndex}/${input.length} chars consumed). Next char: '${input[engine.stepIndex]}'.`;
      }
    };

    const renderDiagram = () => {
      if (!diagramSvg || !engine.compiled) return;
      const table = engine.getTransitionTable();
      const layout = buildGraphLayout(viewMode, table, engine);

      diagramSvg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
      diagramSvg.innerHTML = '';

      const defs = createSvgElement('defs');
      const makeMarker = (id, color) => {
        const marker = createSvgElement('marker', {
          id,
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
            fill: color
          })
        );
        return marker;
      };

      defs.appendChild(makeMarker('arrow-default', '#64748b'));
      defs.appendChild(makeMarker('arrow-epsilon', '#38bdf8'));
      defs.appendChild(makeMarker('arrow-active', '#f59e0b'));
      diagramSvg.appendChild(defs);

      const edgeSet = new Set(layout.edges.map((e) => `${e.from}=>${e.to}`));
      const nodeRadius = 26;

      // Draw start pointer arrow
      const startNode = layout.nodes.find((n) => n.isStart);
      if (startNode) {
        const pos = layout.positions.get(startNode.id);
        diagramSvg.appendChild(
          createSvgElement('path', {
            d: `M ${pos.x - 62} ${pos.y} L ${pos.x - nodeRadius - 4} ${pos.y}`,
            class: 'transition-path start-pointer',
            'marker-end': 'url(#arrow-active)'
          })
        );
      }

      // Draw edges
      for (const edge of layout.edges) {
        const p1 = layout.positions.get(edge.from);
        const p2 = layout.positions.get(edge.to);
        if (!p1 || !p2) continue;

        const isActiveEdge =
          viewMode === 'dfa' &&
          lastTransition &&
          lastTransition.fromState === edge.from &&
          lastTransition.toState === edge.to &&
          edge.labels.includes(lastTransition.char);

        let pathD = '';
        let labelX = 0;
        let labelY = 0;

        if (edge.from === edge.to) {
          // Self-loop above node
          const cx = p1.x;
          const cy = p1.y - nodeRadius;
          pathD = `M ${cx - 12} ${cy + 3} C ${cx - 28} ${cy - 48}, ${cx + 28} ${cy - 48}, ${cx + 12} ${cy + 3}`;
          labelX = cx;
          labelY = cy - 42;
        } else {
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const dist = Math.hypot(dx, dy) || 1;
          const ux = dx / dist;
          const uy = dy / dist;
          const hasReverse = edgeSet.has(`${edge.to}=>${edge.from}`);
          const curveOffset = hasReverse ? 28 : 0;

          const nx = -uy;
          const ny = ux;
          const mx = (p1.x + p2.x) / 2 + nx * curveOffset;
          const my = (p1.y + p2.y) / 2 + ny * curveOffset;

          const startAngle = Math.atan2(my - p1.y, mx - p1.x);
          const endAngle = Math.atan2(my - p2.y, mx - p2.x);
          const sx = p1.x + Math.cos(startAngle) * nodeRadius;
          const sy = p1.y + Math.sin(startAngle) * nodeRadius;
          const ex = p2.x + Math.cos(endAngle) * (nodeRadius + 4);
          const ey = p2.y + Math.sin(endAngle) * (nodeRadius + 4);

          if (curveOffset === 0) {
            pathD = `M ${sx} ${sy} L ${ex} ${ey}`;
            labelX = mx;
            labelY = my - 10;
          } else {
            pathD = `M ${sx} ${sy} Q ${mx} ${my} ${ex} ${ey}`;
            labelX = 0.25 * sx + 0.5 * mx + 0.25 * ex + nx * 10;
            labelY = 0.25 * sy + 0.5 * my + 0.25 * ey + ny * 10;
          }
        }

        const edgeCls = [
          'transition-path',
          edge.hasEpsilon ? 'epsilon-path' : '',
          isActiveEdge ? 'active-path' : ''
        ]
          .filter(Boolean)
          .join(' ');

        const marker = isActiveEdge
          ? 'url(#arrow-active)'
          : edge.hasEpsilon
            ? 'url(#arrow-epsilon)'
            : 'url(#arrow-default)';

        diagramSvg.appendChild(
          createSvgElement('path', {
            d: pathD,
            class: edgeCls,
            'marker-end': marker
          })
        );

        const labelText = createSvgElement('text', {
          x: labelX,
          y: labelY,
          class: `edge-label ${edge.hasEpsilon ? 'epsilon-label' : ''} ${isActiveEdge ? 'active-label' : ''}`
        });
        labelText.textContent = edge.displayLabel;
        diagramSvg.appendChild(labelText);
      }

      // Draw state nodes
      for (const node of layout.nodes) {
        const pos = layout.positions.get(node.id);
        const isActive =
          viewMode === 'dfa'
            ? engine.currentState === node.id
            : engine.activeNfaStates.has(node.rawId);

        const g = createSvgElement('g', {
          class: [
            'state-node',
            node.isStart ? 'start-node' : '',
            node.isAccept ? 'accept-node' : '',
            isActive ? 'active-node' : ''
          ]
            .filter(Boolean)
            .join(' '),
          transform: `translate(${pos.x}, ${pos.y})`
        });

        if (isActive) {
          g.appendChild(
            createSvgElement('circle', {
              r: nodeRadius + 7,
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

        if (node.isAccept) {
          g.appendChild(
            createSvgElement('circle', {
              r: nodeRadius - 5,
              class: 'state-accept-ring'
            })
          );
        }

        const label = createSvgElement('text', {
          y: 4,
          class: 'state-label'
        });
        label.textContent = node.label;
        g.appendChild(label);

        const sub = createSvgElement('text', {
          y: nodeRadius + 16,
          class: 'state-sublabel'
        });
        sub.textContent = node.subtitle;
        g.appendChild(sub);

        diagramSvg.appendChild(g);
      }
    };

    const renderTable = () => {
      if (!tableContainer || !engine.compiled) return;
      const table = engine.getTransitionTable();

      if (table.alphabet.length === 0) {
        tableContainer.innerHTML = `<p class="muted-note">Empty alphabet (ε-only automaton). Only empty string "" is accepted.</p>`;
        return;
      }

      const headerCells = table.alphabet
        .map((sym) => `<th><code>${sym === ' ' ? '␣' : escapeHtml(sym)}</code></th>`)
        .join('');

      const rowsHtml = table.rows
        .map((row) => {
          const isCurrent = engine.currentState === row.state;
          const badges = [
            row.isStart ? '<span class="tbl-tag start">START</span>' : '',
            row.isAccept ? '<span class="tbl-tag accept">ACCEPT</span>' : ''
          ].join('');

          const cells = table.alphabet
            .map((sym) => {
              const target = row.transitions[sym];
              const isHit =
                lastTransition &&
                lastTransition.fromState === row.state &&
                lastTransition.char === sym;
              const cellCls = isHit ? 'cell-active' : target === null ? 'cell-dead' : '';
              return `<td class="${cellCls}">${target ?? '∅'}</td>`;
            })
            .join('');

          return `
            <tr class="${isCurrent ? 'row-active' : ''}">
              <td><strong>${row.state}</strong> ${badges}</td>
              <td class="nfa-subset-col">{${row.nfaStates.join(', ')}}</td>
              ${cells}
            </tr>`;
        })
        .join('');

      tableContainer.innerHTML = `
        <table class="transition-table">
          <thead>
            <tr>
              <th>DFA State</th>
              <th>NFA Subset</th>
              ${headerCells}
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;
    };

    const renderTraceAndStats = () => {
      if (!engine.compiled) return;
      if (statDfaCount) statDfaCount.textContent = String(engine.dfa.states.length);
      if (statNfaCount) statNfaCount.textContent = String(engine.nfa.states.length);
      if (statActiveState) statActiveState.textContent = engine.currentState ?? 'DEAD (∅)';
      if (statAlphabet) statAlphabet.textContent = engine.alphabet.length > 0 ? `{${engine.alphabet.join(', ')}}` : '{ε}';

      if (!traceLog) return;
      if (engine.history.length === 0) {
        traceLog.innerHTML = `<div class="trace-empty">Initial State: <strong>${engine.currentState}</strong> | Active NFA closure: {${[...engine.activeNfaStates].sort((a, b) => a - b).join(', ')}}</div>`;
        return;
      }

      traceLog.innerHTML = engine.history
        .map((entry) => {
          const toLabel = entry.toState ?? 'DEAD (∅)';
          const cls = entry.isDead ? 'trace-item dead' : entry.isAccepting ? 'trace-item accept' : 'trace-item';
          return `
            <div class="${cls}">
              <span class="trace-step">#${entry.step}</span>
              <span class="trace-expr">δ(${entry.fromState ?? '∅'}, '${escapeHtml(entry.char)}') → <strong>${toLabel}</strong></span>
              <span class="trace-nfa">NFA: {${entry.toNfaStates.join(', ')}}</span>
            </div>`;
        })
        .join('');
    };

    const renderAll = () => {
      renderTape();
      renderBanner();
      renderDiagram();
      renderTable();
      renderTraceAndStats();
    };

    const compileCurrentRegex = () => {
      stopAutoPlay();
      lastTransition = null;
      const pattern = regexInput?.value ?? '';
      try {
        engine.compileRegex(pattern);
        if (regexError) {
          regexError.textContent = '';
          regexError.hidden = true;
        }
        renderAll();
      } catch (err) {
        if (regexError) {
          regexError.textContent = err.message;
          regexError.hidden = false;
        }
      }
    };

    const performStep = () => {
      if (!engine.compiled) return false;
      const input = testStringInput?.value ?? '';
      if (engine.stepIndex >= input.length) {
        stopAutoPlay();
        renderBanner();
        return false;
      }
      const ch = input[engine.stepIndex];
      lastTransition = engine.stepChar(ch);
      renderAll();
      if (engine.stepIndex >= input.length) {
        stopAutoPlay();
      }
      return true;
    };

    compileBtn?.addEventListener('click', compileCurrentRegex);

    regexInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') compileCurrentRegex();
    });

    testStringInput?.addEventListener('input', () => {
      stopAutoPlay();
      lastTransition = null;
      if (engine.compiled) {
        engine.reset(testStringInput.value);
        renderAll();
      }
    });

    stepBtn?.addEventListener('click', () => {
      stopAutoPlay();
      performStep();
    });

    simulateBtn?.addEventListener('click', () => {
      stopAutoPlay();
      if (!engine.compiled) return;
      const res = engine.simulate(testStringInput?.value ?? '');
      lastTransition = res.steps[res.steps.length - 1] ?? null;
      renderAll();
    });

    resetBtn?.addEventListener('click', () => {
      stopAutoPlay();
      lastTransition = null;
      if (engine.compiled) {
        engine.reset(testStringInput?.value ?? '');
        renderAll();
      }
    });

    playBtn?.addEventListener('click', () => {
      if (!engine.compiled) return;
      if (autoPlayTimer !== null) {
        stopAutoPlay();
        return;
      }
      const input = testStringInput?.value ?? '';
      if (engine.stepIndex >= input.length) {
        lastTransition = null;
        engine.reset(input);
        renderAll();
      }
      if (playBtn) playBtn.textContent = 'Pause';
      autoPlayTimer = setInterval(() => {
        const progressed = performStep();
        if (!progressed) stopAutoPlay();
      }, 650);
    });

    modeDfaBtn?.addEventListener('click', () => {
      viewMode = 'dfa';
      modeDfaBtn.classList.add('active');
      modeNfaBtn?.classList.remove('active');
      renderDiagram();
    });

    modeNfaBtn?.addEventListener('click', () => {
      viewMode = 'nfa';
      modeNfaBtn.classList.add('active');
      modeDfaBtn?.classList.remove('active');
      renderDiagram();
    });

    presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const pattern = btn.getAttribute('data-pattern') ?? '';
        const sample = btn.getAttribute('data-sample') ?? '';
        if (regexInput) regexInput.value = pattern;
        if (testStringInput) testStringInput.value = sample;
        compileCurrentRegex();
      });
    });

    compileCurrentRegex();
  });
}

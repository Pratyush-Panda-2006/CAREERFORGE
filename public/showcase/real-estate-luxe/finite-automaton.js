/**
 * Real Estate Luxe — Regex-to-NFA/DFA State Machine Compiler & Visualizer
 *
 * Implements:
 * 1. Recursive-descent regular expression parser (AST)
 * 2. Thompson's construction (AST -> ε-NFA with explicit epsilon transitions)
 * 3. Powerset subset construction (ε-NFA -> deterministic DFA with subset tracking)
 * 4. Interactive character-by-character debugger & SVG state diagram visualizer
 */

export const EPSILON = 'ε';

export const AUTOMATON_MODES = Object.freeze({
  DFA: 'dfa',
  NFA: 'nfa'
});

const DIGIT_CHARS = buildCharRange('0', '9');
const WORD_CHARS = [
  ...DIGIT_CHARS,
  ...buildCharRange('A', 'Z'),
  '_',
  ...buildCharRange('a', 'z')
];
const SPACE_CHARS = [' ', '\t'];
const OTHER_SENTINEL = '\uFFFF';

const PRESET_EXAMPLES = [
  { label: 'Penthouse Tier', regex: '(PH|VL)-(A|B)*', test: 'PH-ABA' },
  { label: 'Deed Serial', regex: 'DEED-(0|1)+', test: 'DEED-1011' },
  { label: 'Escrow Code', regex: 'ESC-[0-9]+(-[A-Z])?', test: 'ESC-409-A' },
  { label: 'Parcel Union', regex: '(NY|LA|MIA)-0*1', test: 'MIA-001' },
  { label: 'Classic (a|b)*abb', regex: '(a|b)*abb', test: 'ababb' },
  { label: 'Epsilon a*b?', regex: 'a*b?', test: 'aaab' }
];

function buildCharRange(startChar, endChar) {
  const start = startChar.charCodeAt(0);
  const end = endChar.charCodeAt(0);
  if (start > end) {
    throw new SyntaxError(`Invalid character range '${startChar}-${endChar}'`);
  }
  const chars = [];
  for (let code = start; code <= end; code += 1) {
    chars.push(String.fromCharCode(code));
  }
  return chars;
}

function formatSymbolList(symbols) {
  const unique = Array.from(new Set(symbols));
  if (unique.length <= 1) {
    return unique[0] ?? '';
  }

  const specials = unique.filter((sym) => sym === EPSILON || sym.length > 1);
  const singles = unique
    .filter((sym) => sym !== EPSILON && sym.length === 1)
    .sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0));

  const compressed = [];
  let idx = 0;
  while (idx < singles.length) {
    const runStart = idx;
    while (
      idx + 1 < singles.length &&
      singles[idx + 1].charCodeAt(0) === singles[idx].charCodeAt(0) + 1
    ) {
      idx += 1;
    }
    const runLen = idx - runStart + 1;
    if (runLen >= 3) {
      compressed.push(`${singles[runStart]}-${singles[idx]}`);
    } else {
      for (let j = runStart; j <= idx; j += 1) {
        compressed.push(singles[j] === ' ' ? '␣' : singles[j]);
      }
    }
    idx += 1;
  }

  const allTokens = [...specials, ...compressed];
  if (allTokens.length > 5) {
    return `${allTokens.slice(0, 4).join(', ')}, …`;
  }
  return allTokens.join(', ');
}

/**
 * Recursive-descent parser turning a regular expression string into an AST.
 * Precedence (lowest to highest): Alternation `|`, Concatenation, Quantifier `* + ?`, Atom.
 */
function parseRegexToAst(pattern) {
  if (typeof pattern !== 'string') {
    throw new TypeError('Regular expression pattern must be a string');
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

  function parseAlternation() {
    const branches = [parseConcat()];
    while (peek() === '|') {
      consume();
      branches.push(parseConcat());
    }
    if (branches.length === 1) {
      return branches[0];
    }
    return { type: 'alternation', branches };
  }

  function parseConcat() {
    const parts = [];
    while (pos < pattern.length) {
      const ch = peek();
      if (ch === ')' || ch === '|') {
        break;
      }
      parts.push(parseQuantified());
    }
    if (parts.length === 0) {
      return { type: 'empty' };
    }
    if (parts.length === 1) {
      return parts[0];
    }
    return { type: 'concat', parts };
  }

  function parseQuantified() {
    let node = parseAtom();
    const firstOp = peek();
    if (firstOp === '*' || firstOp === '+' || firstOp === '?') {
      consume();
      const chainedOp = peek();
      if (chainedOp === '*' || chainedOp === '+' || chainedOp === '?') {
        throw new SyntaxError(`Chained quantifier '${chainedOp}' at index ${pos}`);
      }
      node = { type: 'quantifier', op: firstOp, child: node };
    }
    return node;
  }

  function parseEscapeSequence(inClass = false) {
    if (pos >= pattern.length) {
      throw new SyntaxError('Trailing backslash escape in regular expression');
    }
    const esc = consume();
    switch (esc) {
      case 'd':
        return { kind: 'class', chars: [...DIGIT_CHARS] };
      case 'w':
        return { kind: 'class', chars: [...WORD_CHARS] };
      case 's':
        return { kind: 'class', chars: [...SPACE_CHARS] };
      case 'n':
        return { kind: 'char', char: '\n' };
      case 't':
        return { kind: 'char', char: '\t' };
      case 'r':
        return { kind: 'char', char: '\r' };
      default:
        if (inClass && esc === ']') {
          return { kind: 'char', char: ']' };
        }
        return { kind: 'char', char: esc };
    }
  }

  function parseCharClass() {
    consume(); // consume '['
    let negated = false;
    if (peek() === '^') {
      consume();
      negated = true;
    }

    const chars = [];
    let closed = false;

    while (pos < pattern.length) {
      const ch = peek();
      if (ch === ']') {
        consume();
        closed = true;
        break;
      }

      let item;
      if (ch === '\\') {
        consume();
        item = parseEscapeSequence(true);
      } else {
        item = { kind: 'char', char: consume() };
      }

      if (item.kind === 'class') {
        chars.push(...item.chars);
        continue;
      }

      if (peek() === '-' && pos + 1 < pattern.length && pattern[pos + 1] !== ']') {
        consume(); // consume '-'
        let endItem;
        if (peek() === '\\') {
          consume();
          endItem = parseEscapeSequence(true);
        } else {
          endItem = { kind: 'char', char: consume() };
        }
        if (endItem.kind !== 'char') {
          throw new SyntaxError('Invalid character range in character class');
        }
        chars.push(...buildCharRange(item.char, endItem.char));
      } else {
        chars.push(item.char);
      }
    }

    if (!closed) {
      throw new SyntaxError('Unclosed character class "[" in regular expression');
    }

    const uniqueChars = Array.from(new Set(chars));
    if (uniqueChars.length === 0) {
      throw new SyntaxError('Empty character class "[]" in regular expression');
    }

    if (negated) {
      return {
        type: 'negatedClass',
        excluded: uniqueChars,
        label: `[^${formatSymbolList(uniqueChars)}]`
      };
    }
    return { type: 'charClass', chars: uniqueChars };
  }

  function parseAtom() {
    const ch = peek();
    if (ch === null) {
      throw new SyntaxError('Unexpected end of regular expression');
    }
    if (ch === '*' || ch === '+' || ch === '?') {
      throw new SyntaxError(`Nothing to repeat before quantifier "${ch}" at index ${pos}`);
    }
    if (ch === '(') {
      consume();
      const inner = parseAlternation();
      if (peek() !== ')') {
        throw new SyntaxError('Unclosed group "(" in regular expression');
      }
      consume();
      return inner;
    }
    if (ch === '[') {
      return parseCharClass();
    }
    if (ch === '.') {
      consume();
      return { type: 'wildcard' };
    }
    if (ch === '\\') {
      consume();
      const escaped = parseEscapeSequence(false);
      if (escaped.kind === 'class') {
        return { type: 'charClass', chars: escaped.chars };
      }
      return { type: 'literal', char: escaped.char };
    }
    if (ch === ')' || ch === '|') {
      throw new SyntaxError(`Unexpected token "${ch}" at index ${pos}`);
    }
    consume();
    return { type: 'literal', char: ch };
  }

  const ast = parseAlternation();
  if (pos < pattern.length) {
    throw new SyntaxError(`Unexpected token "${pattern[pos]}" at index ${pos}`);
  }
  return ast;
}

/**
 * Computes epsilon closure of a set of NFA state IDs using BFS.
 *
 * @param {object} nfa Compiled NFA object.
 * @param {string[]} stateIds Starting NFA state IDs.
 * @returns {string[]} Sorted unique state IDs reachable via epsilon transitions.
 */
export function computeEpsilonClosure(nfa, stateIds) {
  const visited = new Set();
  const queue = [];

  for (const id of stateIds) {
    if (id && !visited.has(id)) {
      visited.add(id);
      queue.push(id);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    const epsTargets = nfa.transitions[current]?.[EPSILON] || [];
    for (const nextId of epsTargets) {
      if (!visited.has(nextId)) {
        visited.add(nextId);
        queue.push(nextId);
      }
    }
  }

  return Array.from(visited).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

/**
 * Computes all NFA states reachable from stateIds on a single input symbol.
 *
 * @param {object} nfa Compiled NFA object.
 * @param {string[]} stateIds Current NFA states.
 * @param {string} symbol Single input character.
 * @returns {string[]} Sorted unique target NFA state IDs.
 */
export function moveNfaStates(nfa, stateIds, symbol) {
  const targets = new Set();

  for (const stateId of stateIds) {
    const directTargets = nfa.transitions[stateId]?.[symbol] || [];
    for (const target of directTargets) {
      targets.add(target);
    }

    const matcherEdges = nfa.matcherTransitions[stateId] || [];
    for (const edge of matcherEdges) {
      if (edge.matchFn(symbol)) {
        targets.add(edge.to);
      }
    }
  }

  return Array.from(targets).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

/**
 * Builds an explicit ε-NFA from a parsed regex AST via Thompson's construction.
 */
function buildThompsonNfa(ast) {
  let rawCounter = 0;
  const rawEdges = [];
  const alphabetSet = new Set();
  let hasMatcherEdge = false;

  function newState() {
    const id = rawCounter;
    rawCounter += 1;
    return id;
  }

  function addEdge(from, to, symbol, extra = {}) {
    rawEdges.push({ from, to, symbol, ...extra });
  }

  function compileNode(node) {
    switch (node.type) {
      case 'empty': {
        const start = newState();
        const accept = newState();
        addEdge(start, accept, EPSILON);
        return { start, accept };
      }

      case 'literal': {
        const start = newState();
        const accept = newState();
        alphabetSet.add(node.char);
        addEdge(start, accept, node.char);
        return { start, accept };
      }

      case 'charClass': {
        const start = newState();
        const accept = newState();
        for (const ch of node.chars) {
          alphabetSet.add(ch);
          addEdge(start, accept, ch);
        }
        return { start, accept };
      }

      case 'wildcard': {
        const start = newState();
        const accept = newState();
        hasMatcherEdge = true;
        alphabetSet.add('\n');
        addEdge(start, accept, '.', {
          isMatcher: true,
          matchFn: (ch) => ch !== '\n'
        });
        return { start, accept };
      }

      case 'negatedClass': {
        const start = newState();
        const accept = newState();
        hasMatcherEdge = true;
        const excludedSet = new Set(node.excluded);
        for (const ch of node.excluded) {
          alphabetSet.add(ch);
        }
        addEdge(start, accept, node.label, {
          isMatcher: true,
          matchFn: (ch) => !excludedSet.has(ch)
        });
        return { start, accept };
      }

      case 'concat': {
        let current = compileNode(node.parts[0]);
        for (let i = 1; i < node.parts.length; i += 1) {
          const next = compileNode(node.parts[i]);
          addEdge(current.accept, next.start, EPSILON);
          current = { start: current.start, accept: next.accept };
        }
        return current;
      }

      case 'alternation': {
        const start = newState();
        const accept = newState();
        for (const branch of node.branches) {
          const compiled = compileNode(branch);
          addEdge(start, compiled.start, EPSILON);
          addEdge(compiled.accept, accept, EPSILON);
        }
        return { start, accept };
      }

      case 'quantifier': {
        const inner = compileNode(node.child);
        const start = newState();
        const accept = newState();

        if (node.op === '*') {
          addEdge(start, inner.start, EPSILON);
          addEdge(start, accept, EPSILON);
          addEdge(inner.accept, inner.start, EPSILON);
          addEdge(inner.accept, accept, EPSILON);
        } else if (node.op === '+') {
          addEdge(start, inner.start, EPSILON);
          addEdge(inner.accept, inner.start, EPSILON);
          addEdge(inner.accept, accept, EPSILON);
        } else if (node.op === '?') {
          addEdge(start, inner.start, EPSILON);
          addEdge(start, accept, EPSILON);
          addEdge(inner.accept, accept, EPSILON);
        }
        return { start, accept };
      }

      default:
        throw new SyntaxError(`Unsupported AST node type: ${node.type}`);
    }
  }

  const root = compileNode(ast);

  // Renumber NFA states in BFS order from startState (N0..Nk)
  const adj = new Map();
  for (let i = 0; i < rawCounter; i += 1) {
    adj.set(i, []);
  }
  for (const edge of rawEdges) {
    adj.get(edge.from).push(edge.to);
  }

  const bfsOrder = [];
  const seen = new Set([root.start]);
  const queue = [root.start];
  let qIdx = 0;
  while (qIdx < queue.length) {
    const cur = queue[qIdx];
    qIdx += 1;
    bfsOrder.push(cur);
    for (const nxt of adj.get(cur) || []) {
      if (!seen.has(nxt)) {
        seen.add(nxt);
        queue.push(nxt);
      }
    }
  }
  for (let i = 0; i < rawCounter; i += 1) {
    if (!seen.has(i)) {
      bfsOrder.push(i);
    }
  }

  const idMap = new Map();
  const states = bfsOrder.map((rawId, idx) => {
    const label = `N${idx}`;
    idMap.set(rawId, label);
    return label;
  });

  const startState = idMap.get(root.start);
  const acceptState = idMap.get(root.accept);
  const transitions = {};
  const matcherTransitions = {};

  for (const state of states) {
    transitions[state] = { [EPSILON]: [] };
    matcherTransitions[state] = [];
  }

  const epsilonTransitions = [];
  const edges = rawEdges.map((edge, index) => {
    const from = idMap.get(edge.from);
    const to = idMap.get(edge.to);
    if (edge.isMatcher) {
      matcherTransitions[from].push({ to, symbol: edge.symbol, matchFn: edge.matchFn });
    } else {
      if (!transitions[from][edge.symbol]) {
        transitions[from][edge.symbol] = [];
      }
      if (!transitions[from][edge.symbol].includes(to)) {
        transitions[from][edge.symbol].push(to);
      }
      if (edge.symbol === EPSILON) {
        epsilonTransitions.push({ from, to });
      }
    }
    return {
      id: `nfa-e${index}`,
      from,
      to,
      symbol: edge.symbol,
      isEpsilon: edge.symbol === EPSILON,
      isMatcher: Boolean(edge.isMatcher)
    };
  });

  const alphabet = Array.from(alphabetSet).sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0));

  return {
    states,
    startState,
    acceptState,
    acceptStates: [acceptState],
    alphabet,
    hasMatcherEdge,
    edges,
    epsilonTransitions,
    transitions,
    matcherTransitions
  };
}

/**
 * Converts a Thompson ε-NFA into a deterministic DFA using powerset subset construction.
 */
function buildDfaFromNfa(nfa) {
  const startSubset = computeEpsilonClosure(nfa, [nfa.startState]);
  const subsetKey = (subset) => subset.join(',');

  const stateByKey = new Map();
  const queue = [];
  const states = [];
  const subsets = {};
  const transitions = {};
  const wildcardTransitions = {};
  const acceptStates = [];
  const edges = [];

  function registerSubset(subset) {
    const key = subsetKey(subset);
    if (stateByKey.has(key)) {
      return stateByKey.get(key);
    }
    const id = `D${states.length}`;
    stateByKey.set(key, id);
    states.push(id);
    subsets[id] = subset;
    transitions[id] = {};
    wildcardTransitions[id] = null;
    if (subset.some((s) => nfa.acceptStates.includes(s))) {
      acceptStates.push(id);
    }
    queue.push({ id, subset });
    return id;
  }

  const startState = registerSubset(startSubset);
  let head = 0;

  while (head < queue.length) {
    const { id, subset } = queue[head];
    head += 1;

    for (const sym of nfa.alphabet) {
      const moved = moveNfaStates(nfa, subset, sym);
      if (moved.length === 0) {
        transitions[id][sym] = null;
        continue;
      }
      const nextSubset = computeEpsilonClosure(nfa, moved);
      const targetId = registerSubset(nextSubset);
      transitions[id][sym] = targetId;
      edges.push({
        id: `dfa-e${edges.length}`,
        from: id,
        to: targetId,
        symbol: sym,
        isEpsilon: false,
        isMatcher: false
      });
    }

    if (nfa.hasMatcherEdge) {
      const otherMoved = moveNfaStates(nfa, subset, OTHER_SENTINEL);
      if (otherMoved.length > 0) {
        const nextSubset = computeEpsilonClosure(nfa, otherMoved);
        const targetId = registerSubset(nextSubset);
        wildcardTransitions[id] = targetId;
        edges.push({
          id: `dfa-e${edges.length}`,
          from: id,
          to: targetId,
          symbol: 'OTHER',
          isEpsilon: false,
          isMatcher: true
        });
      }
    }
  }

  return {
    states,
    startState,
    acceptStates,
    alphabet: [...nfa.alphabet],
    hasMatcherEdge: nfa.hasMatcherEdge,
    edges,
    transitions,
    wildcardTransitions,
    subsets
  };
}

/**
 * Core Finite Automaton Engine for Real Estate Luxe.
 * Compiles formal regular expressions into Thompson NFAs and subset-constructed DFAs
 * and supports deterministic or non-deterministic step-by-step execution.
 */
export class RealEstateLuxeAutomatonEngine {
  /**
   * @param {string|{mode?: 'dfa'|'nfa', pattern?: string}} [optionsOrPattern]
   */
  constructor(optionsOrPattern = {}) {
    const opts =
      typeof optionsOrPattern === 'string'
        ? { pattern: optionsOrPattern }
        : (optionsOrPattern ?? {});

    this.mode = opts.mode === AUTOMATON_MODES.NFA ? AUTOMATON_MODES.NFA : AUTOMATON_MODES.DFA;
    this.pattern = '';
    this.ast = null;
    this.nfa = null;
    this.dfa = null;

    this.activeStates = [];
    this.activeState = null;
    this.dead = false;
    this.matchedSoFar = '';
    this.steps = [];
    this.lastTraversedEdgeIds = [];
    this.#history = [];

    if (typeof opts.pattern === 'string') {
      this.compileRegex(opts.pattern);
    }
  }

  #history;

  #ensureCompiled() {
    if (!this.nfa || !this.dfa) {
      throw new Error('No regular expression compiled. Call compileRegex(pattern) first.');
    }
  }

  #snapshotInternal() {
    return {
      activeStates: [...this.activeStates],
      activeState: this.activeState,
      dead: this.dead,
      matchedSoFar: this.matchedSoFar,
      stepsCount: this.steps.length,
      lastTraversedEdgeIds: [...this.lastTraversedEdgeIds]
    };
  }

  #isCurrentlyAccepting() {
    if (this.dead || this.activeStates.length === 0) {
      return false;
    }
    const acceptSet = this.mode === AUTOMATON_MODES.NFA ? this.nfa.acceptStates : this.dfa.acceptStates;
    return this.activeStates.some((id) => acceptSet.includes(id));
  }

  /**
   * Switches simulation mode between 'dfa' and 'nfa' and resets the cursor.
   *
   * @param {'dfa'|'nfa'} mode
   */
  setMode(mode) {
    if (mode !== AUTOMATON_MODES.DFA && mode !== AUTOMATON_MODES.NFA) {
      throw new RangeError(`Unsupported automaton mode: ${mode}`);
    }
    this.mode = mode;
    if (this.nfa && this.dfa) {
      this.resetSimulation();
    }
  }

  /**
   * Returns current simulation mode ('dfa' or 'nfa').
   */
  getMode() {
    return this.mode;
  }

  /**
   * Compiles a regular expression into a Thompson NFA and subset-constructed DFA.
   *
   * @param {string} pattern Regular expression pattern.
   */
  compileRegex(pattern) {
    const ast = parseRegexToAst(pattern);
    const nfa = buildThompsonNfa(ast);
    const dfa = buildDfaFromNfa(nfa);

    this.pattern = pattern;
    this.ast = ast;
    this.nfa = nfa;
    this.dfa = dfa;

    this.resetSimulation();

    return {
      pattern,
      ast,
      nfa,
      dfa,
      alphabet: [...dfa.alphabet],
      startState: dfa.startState,
      acceptStates: [...dfa.acceptStates],
      nfaStateCount: nfa.states.length,
      dfaStateCount: dfa.states.length
    };
  }

  /**
   * Resets simulation back to the start state (or start ε-closure in NFA mode).
   */
  resetSimulation() {
    this.#ensureCompiled();
    if (this.mode === AUTOMATON_MODES.NFA) {
      const startClosure = computeEpsilonClosure(this.nfa, [this.nfa.startState]);
      this.activeStates = startClosure;
      this.activeState = startClosure[0] ?? null;
    } else {
      this.activeStates = [this.dfa.startState];
      this.activeState = this.dfa.startState;
    }
    this.dead = false;
    this.matchedSoFar = '';
    this.steps = [];
    this.lastTraversedEdgeIds = [];
    this.#history = [];

    return this.getSnapshot();
  }

  /**
   * Alias for resetSimulation().
   */
  reset() {
    return this.resetSimulation();
  }

  /**
   * Returns a read-only snapshot of the current simulation state.
   */
  getSnapshot() {
    const isAccepting = this.#isCurrentlyAccepting();
    return {
      pattern: this.pattern,
      mode: this.mode,
      activeState: this.activeState,
      activeStates: [...this.activeStates],
      activeNfaStates:
        this.mode === AUTOMATON_MODES.NFA
          ? [...this.activeStates]
          : this.dead || !this.activeState
            ? []
            : [...(this.dfa?.subsets[this.activeState] || [])],
      isAccepting,
      dead: this.dead,
      matchedSoFar: this.matchedSoFar,
      stepIndex: this.steps.length,
      steps: [...this.steps],
      lastTraversedEdgeIds: [...this.lastTraversedEdgeIds],
      lastTransition: this.steps.length > 0 ? this.steps[this.steps.length - 1] : null
    };
  }

  /**
   * Advances the automaton by consuming a single input character.
   *
   * @param {string} char Single-character string.
   */
  stepChar(char) {
    this.#ensureCompiled();
    if (typeof char !== 'string') {
      throw new TypeError('stepChar(char) requires a string argument');
    }
    if (char.length !== 1) {
      throw new RangeError('stepChar(char) requires a single-character string');
    }

    this.#history.push(this.#snapshotInternal());
    const fromStates = [...this.activeStates];
    const fromState = this.dead ? null : this.activeState;
    const traversedEdgeIds = [];

    if (!this.dead) {
      if (this.mode === AUTOMATON_MODES.DFA) {
        const current = this.activeState;
        const row = this.dfa.transitions[current] || {};
        let next = Object.prototype.hasOwnProperty.call(row, char) ? row[char] : undefined;
        let usedWildcard = false;

        if (next === undefined) {
          if (this.dfa.hasMatcherEdge && this.dfa.wildcardTransitions[current]) {
            next = this.dfa.wildcardTransitions[current];
            usedWildcard = true;
          } else {
            next = null;
          }
        }

        if (!next) {
          this.dead = true;
          this.activeState = null;
          this.activeStates = [];
        } else {
          for (const edge of this.dfa.edges) {
            if (
              edge.from === current &&
              edge.to === next &&
              ((!usedWildcard && edge.symbol === char) || (usedWildcard && edge.isMatcher))
            ) {
              traversedEdgeIds.push(edge.id);
            }
          }
          this.activeState = next;
          this.activeStates = [next];
        }
      } else {
        const moved = moveNfaStates(this.nfa, fromStates, char);
        if (moved.length === 0) {
          this.dead = true;
          this.activeState = null;
          this.activeStates = [];
        } else {
          for (const edge of this.nfa.edges) {
            if (
              fromStates.includes(edge.from) &&
              moved.includes(edge.to) &&
              (edge.symbol === char ||
                (edge.isMatcher &&
                  this.nfa.matcherTransitions[edge.from].some(
                    (m) => m.to === edge.to && m.matchFn(char)
                  )))
            ) {
              traversedEdgeIds.push(edge.id);
            }
          }
          const closure = computeEpsilonClosure(this.nfa, moved);
          for (const edge of this.nfa.edges) {
            if (edge.isEpsilon && closure.includes(edge.from) && closure.includes(edge.to)) {
              traversedEdgeIds.push(edge.id);
            }
          }
          this.activeStates = closure;
          this.activeState = closure[0] ?? null;
        }
      }
    }

    this.matchedSoFar += char;
    this.lastTraversedEdgeIds = traversedEdgeIds;

    const isAccepting = this.#isCurrentlyAccepting();
    const stepResult = {
      char,
      stepIndex: this.steps.length + 1,
      fromState,
      toState: this.activeState,
      fromStates,
      activeState: this.activeState,
      activeStates: [...this.activeStates],
      traversedEdgeIds,
      isAccepting,
      accepted: isAccepting,
      rejected: this.dead,
      dead: this.dead,
      matchedSoFar: this.matchedSoFar,
      mode: this.mode
    };

    this.steps.push(stepResult);
    return stepResult;
  }

  /**
   * Reverts the most recent character step in the debugger.
   *
   * @returns {boolean} True if a step was reverted.
   */
  stepBack() {
    this.#ensureCompiled();
    if (this.#history.length === 0) {
      return false;
    }
    const prev = this.#history.pop();
    this.activeStates = prev.activeStates;
    this.activeState = prev.activeState;
    this.dead = prev.dead;
    this.matchedSoFar = prev.matchedSoFar;
    this.steps.length = prev.stepsCount;
    this.lastTraversedEdgeIds = prev.lastTraversedEdgeIds;
    return true;
  }

  /**
   * Simulates an entire candidate string from start to finish and reports exact-match acceptance.
   *
   * @param {string} inputString Candidate string to evaluate.
   */
  simulate(inputString) {
    this.#ensureCompiled();
    if (typeof inputString !== 'string') {
      throw new TypeError('simulate(inputString) requires a string input');
    }

    this.resetSimulation();
    const steps = [];

    for (const ch of inputString) {
      steps.push(this.stepChar(ch));
    }

    const accepted = this.#isCurrentlyAccepting();
    return {
      accepted,
      rejected: !accepted,
      pattern: this.pattern,
      input: inputString,
      finalState: this.activeState,
      finalStates: [...this.activeStates],
      dead: this.dead,
      steps,
      mode: this.mode
    };
  }

  /**
   * Returns a structured transition table for the DFA or NFA.
   *
   * @param {'dfa'|'nfa'} [mode=this.mode] Automaton mode to export.
   */
  getTransitionTable(mode = this.mode) {
    this.#ensureCompiled();
    if (mode !== AUTOMATON_MODES.DFA && mode !== AUTOMATON_MODES.NFA) {
      throw new RangeError(`Unsupported automaton mode: ${mode}`);
    }

    if (mode === AUTOMATON_MODES.NFA) {
      const columns = [EPSILON, ...this.nfa.alphabet];
      if (this.nfa.hasMatcherEdge) {
        columns.push('OTHER');
      }
      const rows = this.nfa.states.map((state) => {
        const transitions = {};
        for (const col of columns) {
          if (col === 'OTHER') {
            transitions[col] = moveNfaStates(this.nfa, [state], OTHER_SENTINEL);
          } else {
            transitions[col] = [...(this.nfa.transitions[state]?.[col] || [])];
          }
        }
        return {
          state,
          isStart: state === this.nfa.startState,
          isAccept: this.nfa.acceptStates.includes(state),
          transitions
        };
      });

      return {
        mode: AUTOMATON_MODES.NFA,
        pattern: this.pattern,
        alphabet: [...this.nfa.alphabet],
        columns,
        startState: this.nfa.startState,
        acceptStates: [...this.nfa.acceptStates],
        states: [...this.nfa.states],
        epsilonTransitions: this.nfa.epsilonTransitions.map((e) => ({ ...e })),
        rows
      };
    }

    const columns = [...this.dfa.alphabet];
    if (this.dfa.hasMatcherEdge) {
      columns.push('OTHER');
    }

    const rows = this.dfa.states.map((state) => {
      const transitions = {};
      for (const col of columns) {
        if (col === 'OTHER') {
          transitions[col] = this.dfa.wildcardTransitions[state] ?? null;
        } else {
          transitions[col] = this.dfa.transitions[state]?.[col] ?? null;
        }
      }
      return {
        state,
        isStart: state === this.dfa.startState,
        isAccept: this.dfa.acceptStates.includes(state),
        nfaSubset: [...(this.dfa.subsets[state] || [])],
        transitions
      };
    });

    return {
      mode: AUTOMATON_MODES.DFA,
      pattern: this.pattern,
      alphabet: [...this.dfa.alphabet],
      columns,
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      states: [...this.dfa.states],
      epsilonTransitions: this.nfa.epsilonTransitions.map((e) => ({ ...e })),
      rows
    };
  }

  /**
   * Computes layered node coordinates and grouped edges for SVG diagram rendering.
   *
   * @param {'dfa'|'nfa'} [mode=this.mode] Automaton mode to lay out.
   */
  getGraphData(mode = this.mode) {
    this.#ensureCompiled();
    const graph = mode === AUTOMATON_MODES.NFA ? this.nfa : this.dfa;

    const levels = new Map();
    const adj = new Map();
    for (const s of graph.states) {
      adj.set(s, []);
    }
    for (const edge of graph.edges) {
      adj.get(edge.from).push(edge.to);
    }

    levels.set(graph.startState, 0);
    const queue = [graph.startState];
    let qIdx = 0;
    while (qIdx < queue.length) {
      const cur = queue[qIdx];
      qIdx += 1;
      const curLevel = levels.get(cur);
      for (const nxt of adj.get(cur) || []) {
        if (!levels.has(nxt)) {
          levels.set(nxt, curLevel + 1);
          queue.push(nxt);
        }
      }
    }

    let maxLevel = 0;
    for (const lvl of levels.values()) {
      maxLevel = Math.max(maxLevel, lvl);
    }
    for (const s of graph.states) {
      if (!levels.has(s)) {
        maxLevel += 1;
        levels.set(s, maxLevel);
      }
    }

    const columns = new Map();
    for (const s of graph.states) {
      const lvl = levels.get(s);
      if (!columns.has(lvl)) {
        columns.set(lvl, []);
      }
      columns.get(lvl).push(s);
    }

    const colSpacing = 152;
    const rowSpacing = 114;
    const paddingX = 96;
    const paddingY = 82;

    let maxRows = 1;
    for (const list of columns.values()) {
      maxRows = Math.max(maxRows, list.length);
    }

    const width = Math.max(680, paddingX * 2 + maxLevel * colSpacing);
    const height = Math.max(380, paddingY * 2 + (maxRows - 1) * rowSpacing);

    const nodes = [];
    const nodePos = new Map();

    for (let lvl = 0; lvl <= maxLevel; lvl += 1) {
      const colStates = columns.get(lvl) || [];
      const colHeight = (colStates.length - 1) * rowSpacing;
      const startY = height / 2 - colHeight / 2;
      const x = paddingX + lvl * colSpacing;

      colStates.forEach((id, idx) => {
        const y = startY + idx * rowSpacing;
        const node = {
          id,
          x,
          y,
          isStart: id === graph.startState,
          isAccept: graph.acceptStates.includes(id),
          subset: mode === AUTOMATON_MODES.DFA ? graph.subsets[id] : null
        };
        nodes.push(node);
        nodePos.set(id, node);
      });
    }

    const groupedMap = new Map();
    for (const edge of graph.edges) {
      const key = `${edge.from}->${edge.to}:${edge.isEpsilon ? 'eps' : 'sym'}`;
      if (!groupedMap.has(key)) {
        groupedMap.set(key, {
          from: edge.from,
          to: edge.to,
          isEpsilon: edge.isEpsilon,
          symbols: [],
          rawEdgeIds: []
        });
      }
      const entry = groupedMap.get(key);
      entry.symbols.push(edge.symbol);
      entry.rawEdgeIds.push(edge.id);
    }

    const pairKeys = new Set(Array.from(groupedMap.values()).map((e) => `${e.from}->${e.to}`));
    const edges = Array.from(groupedMap.values()).map((group) => ({
      ...group,
      label: formatSymbolList(group.symbols),
      fromPos: nodePos.get(group.from),
      toPos: nodePos.get(group.to),
      hasReverse: group.from !== group.to && pairKeys.has(`${group.to}->${group.from}`)
    }));

    return { width, height, nodes, edges };
  }
}

/**
 * Mounts the interactive state machine compiler & debugger UI in the browser.
 *
 * @param {Document} [doc=document]
 */
export function mountAutomatonVisualizer(doc = document) {
  const engine = new RealEstateLuxeAutomatonEngine({ mode: AUTOMATON_MODES.DFA });

  const regexInput = doc.getElementById('regexInput');
  const testStringInput = doc.getElementById('testStringInput');
  const btnCompile = doc.getElementById('btnCompile');
  const btnSimulate = doc.getElementById('btnSimulate');
  const btnStepChar = doc.getElementById('btnStepChar');
  const btnStepBack = doc.getElementById('btnStepBack');
  const btnAutoPlay = doc.getElementById('btnAutoPlay');
  const btnReset = doc.getElementById('btnReset');
  const presetStrip = doc.getElementById('presetStrip');
  const errorBanner = doc.getElementById('compileError');
  const outcomeBanner = doc.getElementById('outcomeBanner');
  const outcomeTitle = doc.getElementById('outcomeTitle');
  const outcomeDetail = doc.getElementById('outcomeDetail');
  const inputTapeEl = doc.getElementById('tapeDisplay');
  const svgEl = doc.getElementById('automatonSvg');
  const diagramMetaEl = doc.getElementById('diagramMeta');
  const tableEl = doc.getElementById('transitionTable');
  const traceListEl = doc.getElementById('traceLog');
  const modeButtons = Array.from(doc.querySelectorAll('.mode-btn'));

  const statPatternEl = doc.getElementById('statPattern');
  const statNfaEl = doc.getElementById('statNfaCount');
  const statDfaEl = doc.getElementById('statDfaCount');
  const statAlphabetEl = doc.getElementById('statAlphabet');
  const statActiveEl = doc.getElementById('statActiveState');

  let autoTimer = null;
  let cursorIndex = 0;

  function stopAutoPlay() {
    if (autoTimer !== null) {
      window.clearInterval(autoTimer);
      autoTimer = null;
    }
    if (btnAutoPlay) {
      btnAutoPlay.textContent = 'Auto-Step';
      btnAutoPlay.classList.remove('is-playing');
      btnAutoPlay.setAttribute('aria-pressed', 'false');
    }
  }

  function createSvgEl(tag, attrs = {}) {
    const el = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function renderPresets() {
    if (!presetStrip) return;
    presetStrip.innerHTML = '';
    for (const preset of PRESET_EXAMPLES) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-chip';
      btn.textContent = `${preset.label}: /${preset.regex}/`;
      btn.addEventListener('click', () => {
        stopAutoPlay();
        if (regexInput) regexInput.value = preset.regex;
        if (testStringInput) testStringInput.value = preset.test;
        compileAndReset();
      });
      presetStrip.appendChild(btn);
    }
  }

  function renderTelemetry() {
    const nfaCount = engine.nfa ? engine.nfa.states.length : 0;
    const dfaCount = engine.dfa ? engine.dfa.states.length : 0;
    const alpha = engine.dfa ? engine.dfa.alphabet : [];

    if (statPatternEl) {
      statPatternEl.textContent = engine.pattern === '' ? 'ε (empty)' : `/${engine.pattern}/`;
    }
    if (statNfaEl) statNfaEl.textContent = String(nfaCount);
    if (statDfaEl) statDfaEl.textContent = String(dfaCount);
    if (statAlphabetEl) {
      statAlphabetEl.textContent = alpha.length > 0 ? `{${formatSymbolList(alpha)}}` : '∅';
    }
    if (statActiveEl) {
      statActiveEl.className = 'hud-value';
      if (engine.dead) {
        statActiveEl.textContent = 'TRAP (Dead)';
        statActiveEl.classList.add('is-rejected');
      } else if (engine.activeStates.length > 0) {
        statActiveEl.textContent = `{${engine.activeStates.join(', ')}}`;
        const snap = engine.getSnapshot();
        statActiveEl.classList.add(snap.isAccepting ? 'is-accepted' : 'is-gold');
      } else {
        statActiveEl.textContent = '—';
      }
    }
  }

  function renderInputTape() {
    if (!inputTapeEl) return;
    const candidate = testStringInput ? testStringInput.value : '';
    inputTapeEl.innerHTML = '';

    if (candidate.length === 0) {
      const emptyTag = doc.createElement('span');
      emptyTag.className = 'tape-empty';
      emptyTag.textContent = 'ε (empty string)';
      inputTapeEl.appendChild(emptyTag);
      return;
    }

    const firstDeadIndex = engine.steps.findIndex((step) => step.dead);

    Array.from(candidate).forEach((ch, idx) => {
      const cell = doc.createElement('span');
      cell.className = 'tape-cell';
      if (idx < cursorIndex) {
        const isFailed = firstDeadIndex !== -1 && idx >= firstDeadIndex;
        cell.classList.add(isFailed ? 'is-rejected-char' : 'is-consumed');
      } else if (idx === cursorIndex && !engine.dead) {
        cell.classList.add('is-current');
      }
      cell.textContent = ch === ' ' ? '␣' : ch;
      inputTapeEl.appendChild(cell);
    });
  }

  function renderOutcomeBanner() {
    if (!outcomeBanner || !outcomeTitle || !outcomeDetail) return;
    const candidate = testStringInput ? testStringInput.value : '';
    const chars = Array.from(candidate);
    const snap = engine.getSnapshot();

    outcomeBanner.classList.remove('is-accepted', 'is-rejected', 'is-stepping');

    if (engine.dead) {
      outcomeBanner.classList.add('is-rejected');
      outcomeTitle.textContent = 'REJECTED — Entered TRAP State';
      outcomeDetail.textContent = `No valid transition after consuming "${engine.matchedSoFar}".`;
      return;
    }

    if (cursorIndex >= chars.length) {
      if (snap.isAccepting) {
        outcomeBanner.classList.add('is-accepted');
        outcomeTitle.textContent = 'ACCEPTED — Exact String Match';
        outcomeDetail.textContent = `"${candidate}" matches /${engine.pattern}/ in accepting state {${engine.activeStates.join(', ')}}.`;
      } else {
        outcomeBanner.classList.add('is-rejected');
        outcomeTitle.textContent = 'REJECTED — Non-Accepting State';
        outcomeDetail.textContent = `End of input reached in non-accepting state {${engine.activeStates.join(', ')}}.`;
      }
      return;
    }

    outcomeBanner.classList.add('is-stepping');
    const nextChar = chars[cursorIndex] === ' ' ? '␣' : chars[cursorIndex];
    outcomeTitle.textContent = `STEPPING (${cursorIndex}/${chars.length})`;
    outcomeDetail.textContent = `Active state(s): {${engine.activeStates.join(', ')}} · Next char: '${nextChar}'.`;
  }

  function renderSvgGraph() {
    if (!svgEl || !engine.dfa) return;
    const mode = engine.mode;
    const graph = engine.getGraphData(mode);
    const activeEdgeSet = new Set(engine.lastTraversedEdgeIds);

    svgEl.innerHTML = '';
    svgEl.setAttribute('viewBox', `0 0 ${graph.width} ${graph.height}`);

    if (diagramMetaEl) {
      diagramMetaEl.textContent = `${mode.toUpperCase()} · ${graph.nodes.length} states · ${graph.edges.length} transitions`;
    }

    const defs = createSvgEl('defs');
    const markers = [
      { id: 'arrow-default', color: '#71717a' },
      { id: 'arrow-epsilon', color: '#a78bfa' },
      { id: 'arrow-active', color: '#eab308' },
      { id: 'arrow-start', color: '#eab308' }
    ];

    for (const m of markers) {
      const marker = createSvgEl('marker', {
        id: m.id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse'
      });
      marker.appendChild(createSvgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: m.color }));
      defs.appendChild(marker);
    }
    svgEl.appendChild(defs);

    const edgesLayer = createSvgEl('g', { class: 'edges-layer' });
    const nodesLayer = createSvgEl('g', { class: 'nodes-layer' });
    const nodeRadius = 25;

    for (const edge of graph.edges) {
      const { fromPos, toPos } = edge;
      const isActive = edge.rawEdgeIds.some((id) => activeEdgeSet.has(id));

      let pathD = '';
      let labelX = 0;
      let labelY = 0;

      if (edge.from === edge.to) {
        const loopTopY = fromPos.y - 68;
        pathD = `M ${fromPos.x - 10} ${fromPos.y - nodeRadius + 2} C ${fromPos.x - 28} ${loopTopY}, ${fromPos.x + 28} ${loopTopY}, ${fromPos.x + 10} ${fromPos.y - nodeRadius + 2}`;
        labelX = fromPos.x;
        labelY = loopTopY + 10;
      } else {
        const dx = toPos.x - fromPos.x;
        const dy = toPos.y - fromPos.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;
        const nx = -uy;
        const ny = ux;

        const curveOffset = edge.hasReverse ? 26 : fromPos.x > toPos.x ? 34 : 0;
        const ctrlX = (fromPos.x + toPos.x) / 2 + nx * curveOffset;
        const ctrlY = (fromPos.y + toPos.y) / 2 + ny * curveOffset;

        const startX = fromPos.x + ux * nodeRadius;
        const startY = fromPos.y + uy * nodeRadius;
        const endX = toPos.x - ux * (nodeRadius + 3);
        const endY = toPos.y - uy * (nodeRadius + 3);

        pathD = `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`;
        labelX = 0.25 * startX + 0.5 * ctrlX + 0.25 * endX;
        labelY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY;
      }

      const pathClass = ['edge-path'];
      if (edge.isEpsilon) pathClass.push('edge-epsilon');
      if (isActive) pathClass.push('edge-active');

      const markerId = isActive
        ? 'url(#arrow-active)'
        : edge.isEpsilon
          ? 'url(#arrow-epsilon)'
          : 'url(#arrow-default)';

      edgesLayer.appendChild(
        createSvgEl('path', {
          d: pathD,
          class: pathClass.join(' '),
          'marker-end': markerId
        })
      );

      const labelWidth = Math.max(22, edge.label.length * 7.2 + 12);
      edgesLayer.appendChild(
        createSvgEl('rect', {
          x: labelX - labelWidth / 2,
          y: labelY - 10,
          width: labelWidth,
          height: 20,
          rx: 5,
          class: `edge-label-bg${isActive ? ' edge-active' : ''}`
        })
      );

      const labelEl = createSvgEl('text', {
        x: labelX,
        y: labelY,
        class: `edge-label${edge.isEpsilon ? ' edge-epsilon' : ''}${isActive ? ' edge-active' : ''}`
      });
      labelEl.textContent = edge.label;
      edgesLayer.appendChild(labelEl);
    }

    const startNode = graph.nodes.find((n) => n.isStart);
    if (startNode) {
      edgesLayer.appendChild(
        createSvgEl('path', {
          d: `M ${startNode.x - 58} ${startNode.y} L ${startNode.x - nodeRadius - 4} ${startNode.y}`,
          class: 'start-arrow',
          'marker-end': 'url(#arrow-start)'
        })
      );
    }

    for (const node of graph.nodes) {
      const isActive = !engine.dead && engine.activeStates.includes(node.id);
      const classes = ['state-node'];
      if (node.isStart) classes.push('is-start');
      if (node.isAccept) classes.push('is-accept');
      if (isActive) classes.push('is-active');

      const g = createSvgEl('g', { class: classes.join(' ') });
      const title = createSvgEl('title');
      title.textContent = node.subset
        ? `${node.id} = {${node.subset.join(', ')}}`
        : node.id;
      g.appendChild(title);

      g.appendChild(
        createSvgEl('circle', {
          cx: node.x,
          cy: node.y,
          r: nodeRadius + 5,
          class: 'state-pulse-ring'
        })
      );

      g.appendChild(
        createSvgEl('circle', {
          cx: node.x,
          cy: node.y,
          r: nodeRadius,
          class: 'state-circle'
        })
      );

      if (node.isAccept) {
        g.appendChild(
          createSvgEl('circle', {
            cx: node.x,
            cy: node.y,
            r: nodeRadius - 5,
            class: 'state-accept-ring'
          })
        );
      }

      const textEl = createSvgEl('text', {
        x: node.x,
        y: node.y,
        class: 'state-label'
      });
      textEl.textContent = node.id;
      g.appendChild(textEl);

      if (node.subset && node.subset.length > 0) {
        const subEl = createSvgEl('text', {
          x: node.x,
          y: node.y + nodeRadius + 14,
          class: 'state-subset'
        });
        const subsetStr = `{${node.subset.join(',')}}`;
        subEl.textContent = subsetStr.length > 16 ? `${subsetStr.slice(0, 14)}…}` : subsetStr;
        g.appendChild(subEl);
      }

      nodesLayer.appendChild(g);
    }

    svgEl.appendChild(edgesLayer);
    svgEl.appendChild(nodesLayer);
  }

  function renderTransitionTable() {
    if (!tableEl || !engine.dfa) return;
    const tableData = engine.getTransitionTable(engine.mode);
    tableEl.innerHTML = '';

    const thead = doc.createElement('thead');
    const headRow = doc.createElement('tr');
    const stateTh = doc.createElement('th');
    stateTh.textContent = 'State';
    headRow.appendChild(stateTh);

    if (engine.mode === AUTOMATON_MODES.DFA) {
      const subTh = doc.createElement('th');
      subTh.textContent = 'NFA Subset';
      headRow.appendChild(subTh);
    }

    for (const col of tableData.columns) {
      const th = doc.createElement('th');
      th.textContent = col === ' ' ? '␣' : col;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    tableEl.appendChild(thead);

    const tbody = doc.createElement('tbody');
    for (const row of tableData.rows) {
      const tr = doc.createElement('tr');
      if (!engine.dead && engine.activeStates.includes(row.state)) {
        tr.classList.add('is-active-row');
      }

      const nameTd = doc.createElement('td');
      nameTd.textContent = row.state;
      if (row.isStart) {
        const tag = doc.createElement('span');
        tag.className = 'state-tag start';
        tag.textContent = 'START';
        nameTd.appendChild(tag);
      }
      if (row.isAccept) {
        const tag = doc.createElement('span');
        tag.className = 'state-tag accept';
        tag.textContent = 'ACCEPT';
        nameTd.appendChild(tag);
      }
      tr.appendChild(nameTd);

      if (engine.mode === AUTOMATON_MODES.DFA) {
        const subTd = doc.createElement('td');
        subTd.textContent = `{${row.nfaSubset.join(', ')}}`;
        tr.appendChild(subTd);
      }

      for (const col of tableData.columns) {
        const td = doc.createElement('td');
        const val = row.transitions[col];
        if (Array.isArray(val)) {
          if (val.length === 0) {
            td.textContent = '∅';
            td.classList.add('is-empty-cell');
          } else {
            td.textContent = `{${val.join(', ')}}`;
          }
        } else if (val === null || val === undefined) {
          td.textContent = '—';
          td.classList.add('is-empty-cell');
        } else {
          td.textContent = val;
        }
        tr.appendChild(td);
      }

      tbody.appendChild(tr);
    }
    tableEl.appendChild(tbody);
  }

  function renderTrace() {
    if (!traceListEl) return;
    traceListEl.innerHTML = '';

    if (engine.steps.length === 0) {
      const li = doc.createElement('li');
      li.className = 'trace-empty';
      li.textContent = 'Click "Step Char →" or "Simulate All" to inspect transitions.';
      traceListEl.appendChild(li);
      return;
    }

    for (let i = engine.steps.length - 1; i >= 0; i -= 1) {
      const step = engine.steps[i];
      const li = doc.createElement('li');
      li.className = 'trace-item';
      if (step.dead) li.classList.add('is-dead');
      else if (step.isAccepting) li.classList.add('is-accepting');

      const fromLabel = step.fromStates.length > 0 ? `{${step.fromStates.join(',')}}` : 'TRAP';
      const toLabel = step.dead ? 'TRAP' : `{${step.activeStates.join(',')}}`;
      const charLabel = step.char === ' ' ? '␣' : step.char;

      const leftSpan = doc.createElement('span');
      leftSpan.textContent = `#${step.stepIndex} δ(${fromLabel}, '${charLabel}') → ${toLabel}`;

      const rightSpan = doc.createElement('span');
      rightSpan.textContent = step.dead ? 'TRAP' : step.isAccepting ? 'ACCEPT' : 'ACTIVE';

      li.appendChild(leftSpan);
      li.appendChild(rightSpan);
      traceListEl.appendChild(li);
    }
  }

  function updateControlsState() {
    const candidate = testStringInput ? Array.from(testStringInput.value) : [];
    const atEnd = cursorIndex >= candidate.length;
    if (btnStepChar) btnStepChar.disabled = atEnd;
    if (btnStepBack) btnStepBack.disabled = cursorIndex === 0;
  }

  function renderAll() {
    renderTelemetry();
    renderInputTape();
    renderOutcomeBanner();
    renderSvgGraph();
    renderTransitionTable();
    renderTrace();
    updateControlsState();
  }

  function compileAndReset() {
    stopAutoPlay();
    const pattern = regexInput ? regexInput.value : '';
    try {
      engine.compileRegex(pattern);
      cursorIndex = 0;
      if (errorBanner) {
        errorBanner.hidden = true;
        errorBanner.textContent = '';
      }
      renderAll();
    } catch (err) {
      if (errorBanner) {
        errorBanner.hidden = false;
        errorBanner.textContent = `Compile Error: ${err.message}`;
      }
    }
  }

  function resetDebugger() {
    stopAutoPlay();
    if (!engine.dfa) return;
    engine.resetSimulation();
    cursorIndex = 0;
    renderAll();
  }

  function stepNextChar() {
    if (!engine.dfa) return false;
    const chars = Array.from(testStringInput ? testStringInput.value : '');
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

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetMode = btn.dataset.mode;
      if (!targetMode || targetMode === engine.mode) return;
      stopAutoPlay();
      modeButtons.forEach((other) => {
        const active = other === btn;
        other.classList.toggle('is-active', active);
        other.setAttribute('aria-pressed', String(active));
      });
      engine.setMode(targetMode);
      cursorIndex = 0;
      renderAll();
    });
  });

  btnCompile?.addEventListener('click', compileAndReset);

  regexInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      compileAndReset();
    }
  });

  testStringInput?.addEventListener('input', resetDebugger);

  btnSimulate?.addEventListener('click', () => {
    stopAutoPlay();
    if (!engine.dfa) return;
    const candidate = testStringInput ? testStringInput.value : '';
    engine.simulate(candidate);
    cursorIndex = Array.from(candidate).length;
    renderAll();
  });

  btnStepChar?.addEventListener('click', stepNextChar);

  btnStepBack?.addEventListener('click', () => {
    stopAutoPlay();
    if (engine.stepBack()) {
      cursorIndex = Math.max(0, cursorIndex - 1);
      renderAll();
    }
  });

  btnReset?.addEventListener('click', resetDebugger);

  btnAutoPlay?.addEventListener('click', () => {
    if (autoTimer !== null) {
      stopAutoPlay();
      return;
    }
    const chars = Array.from(testStringInput ? testStringInput.value : '');
    if (cursorIndex >= chars.length) {
      resetDebugger();
    }
    btnAutoPlay.textContent = 'Pause';
    btnAutoPlay.classList.add('is-playing');
    btnAutoPlay.setAttribute('aria-pressed', 'true');
    autoTimer = window.setInterval(() => {
      if (!stepNextChar()) {
        stopAutoPlay();
      }
    }, 550);
  });

  renderPresets();
  compileAndReset();

  return {
    engine,
    destroy() {
      stopAutoPlay();
    }
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountAutomatonVisualizer(document));
  } else {
    mountAutomatonVisualizer(document);
  }
}

/**
 * Virtual Museum 3D — Regex-to-NFA/DFA State Machine Compiler & Visualizer
 *
 * Implements:
 *  - Formal regular expression parser (concatenation, alternation '|',
 *    Kleene star '*', plus '+', optional '?', grouping '()', escapes,
 *    and character classes '[...]')
 *  - Thompson's construction (AST -> ε-NFA)
 *  - Powerset / subset construction (ε-NFA -> DFA)
 *  - Step-by-character & full-string simulation with transition table output
 *  - Interactive browser SVG visualizer & debugger UI
 */

export const EPSILON = 'ε';

/**
 * Formal recursive-descent regular expression parser.
 * Grammar:
 *   Regex       := Alternation EOF
 *   Alternation := Concat ('|' Concat)*
 *   Concat      := Quantified*
 *   Quantified  := Atom ('*' | '+' | '?')?
 *   Atom        := '(' Alternation ')' | CharClass | Escape | Literal
 */
class RegexParser {
  constructor(pattern) {
    this.pattern = pattern;
    this.pos = 0;
  }

  peek() {
    return this.pos < this.pattern.length ? this.pattern[this.pos] : null;
  }

  consume() {
    return this.pattern[this.pos++];
  }

  parse() {
    const ast = this.parseAlternation();
    if (this.pos < this.pattern.length) {
      throw new SyntaxError(
        `Unexpected character '${this.peek()}' at position ${this.pos}`
      );
    }
    return ast;
  }

  parseAlternation() {
    const branches = [this.parseConcat()];
    while (this.peek() === '|') {
      this.consume();
      branches.push(this.parseConcat());
    }
    if (branches.length === 1) {
      return branches[0];
    }
    return { type: 'alt', branches };
  }

  parseConcat() {
    const parts = [];
    while (true) {
      const ch = this.peek();
      if (ch === null || ch === ')' || ch === '|') {
        break;
      }
      if (ch === '*' || ch === '+' || ch === '?') {
        throw new SyntaxError(
          `Unexpected quantifier '${ch}' with nothing to repeat at position ${this.pos}`
        );
      }
      parts.push(this.parseQuantified());
    }

    if (parts.length === 0) {
      return { type: 'epsilon' };
    }
    if (parts.length === 1) {
      return parts[0];
    }
    return { type: 'concat', parts };
  }

  parseQuantified() {
    let node = this.parseAtom();
    const q = this.peek();
    if (q === '*' || q === '+' || q === '?') {
      this.consume();
      if (q === '*') node = { type: 'star', expr: node };
      else if (q === '+') node = { type: 'plus', expr: node };
      else node = { type: 'optional', expr: node };

      const nextQ = this.peek();
      if (nextQ === '*' || nextQ === '+' || nextQ === '?') {
        throw new SyntaxError(
          `Invalid chained quantifier '${nextQ}' at position ${this.pos}; wrap in parentheses instead`
        );
      }
    }
    return node;
  }

  parseAtom() {
    const ch = this.peek();
    if (ch === '(') {
      const openPos = this.pos;
      this.consume();
      const expr = this.parseAlternation();
      if (this.peek() !== ')') {
        throw new SyntaxError(`Unclosed group '(' opened at position ${openPos}`);
      }
      this.consume();
      return expr;
    }

    if (ch === '[') {
      return this.parseCharClass();
    }

    if (ch === '\\') {
      return this.parseEscape();
    }

    this.consume();
    return { type: 'literal', char: ch };
  }

  parseEscape() {
    this.consume(); // consume '\'
    if (this.pos >= this.pattern.length) {
      throw new SyntaxError('Trailing backslash at end of regular expression');
    }
    const next = this.consume();
    if (next === 'd') {
      return { type: 'charset', chars: expandRange('0', '9') };
    }
    if (next === 's') {
      return { type: 'charset', chars: [' ', '\t'] };
    }
    if (next === 'n') {
      return { type: 'literal', char: '\n' };
    }
    if (next === 't') {
      return { type: 'literal', char: '\t' };
    }
    return { type: 'literal', char: next };
  }

  parseCharClass() {
    const startPos = this.pos;
    this.consume(); // consume '['
    if (this.peek() === '^') {
      throw new SyntaxError(
        `Negated character class '[^...]' is not supported in finite-alphabet DFA at position ${startPos}`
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

    while (this.pos < this.pattern.length && this.peek() !== ']') {
      let first = this.consume();
      if (first === '\\') {
        if (this.pos >= this.pattern.length) {
          throw new SyntaxError(`Unclosed character class '[' at position ${startPos}`);
        }
        first = this.consume();
      }

      if (
        this.peek() === '-' &&
        this.pos + 1 < this.pattern.length &&
        this.pattern[this.pos + 1] !== ']'
      ) {
        this.consume(); // consume '-'
        let last = this.consume();
        if (last === '\\') {
          if (this.pos >= this.pattern.length) {
            throw new SyntaxError(`Unclosed character class '[' at position ${startPos}`);
          }
          last = this.consume();
        }
        for (const c of expandRange(first, last, startPos)) {
          addChar(c);
        }
      } else {
        addChar(first);
      }
    }

    if (this.peek() !== ']') {
      throw new SyntaxError(`Unclosed character class '[' opened at position ${startPos}`);
    }
    this.consume(); // consume ']'

    if (chars.length === 0) {
      throw new SyntaxError(`Empty character class '[]' at position ${startPos}`);
    }

    return chars.length === 1
      ? { type: 'literal', char: chars[0] }
      : { type: 'charset', chars };
  }
}

function expandRange(startChar, endChar, pos = 0) {
  const startCode = startChar.charCodeAt(0);
  const endCode = endChar.charCodeAt(0);
  if (endCode < startCode) {
    throw new SyntaxError(
      `Invalid character range '${startChar}-${endChar}' at position ${pos}`
    );
  }
  if (endCode - startCode > 128) {
    throw new SyntaxError(
      `Character range '${startChar}-${endChar}' exceeds maximum span of 128`
    );
  }
  const result = [];
  for (let code = startCode; code <= endCode; code++) {
    result.push(String.fromCharCode(code));
  }
  return result;
}

/**
 * Finite State Automaton Engine (Thompson's ε-NFA + Powerset DFA).
 */
export class VirtualMuseum3dAutomatonEngine {
  constructor() {
    this.pattern = null;
    this.ast = null;
    this.nfa = null;
    this.dfa = null;
    this.alphabet = [];
    this.compiled = false;

    // Simulation state
    this.currentDfaState = null;
    this.activeNfaStates = [];
    this.consumedInput = '';
    this.steps = [];
    this.isDead = false;
  }

  /**
   * Compile a regular expression into an ε-NFA via Thompson's construction
   * and determinize it into a DFA via powerset subset construction.
   * @param {string} pattern
   * @returns {Object} Compilation summary with nfa, dfa, alphabet, and transitionTable
   */
  compileRegex(pattern) {
    if (typeof pattern !== 'string') {
      throw new TypeError('Regular expression pattern must be a string');
    }

    const parser = new RegexParser(pattern);
    const ast = parser.parse();
    const nfa = this.#buildThompsonNfa(ast);
    const { dfa, alphabet } = this.#buildPowersetDfa(nfa);

    this.pattern = pattern;
    this.ast = ast;
    this.nfa = nfa;
    this.dfa = dfa;
    this.alphabet = alphabet;
    this.compiled = true;

    this.reset();

    return {
      pattern: this.pattern,
      alphabet: [...this.alphabet],
      nfa: this.nfa,
      dfa: this.dfa,
      startDfaState: this.dfa.startState,
      acceptDfaStates: [...this.dfa.acceptStates],
      transitionTable: this.getTransitionTable(),
    };
  }

  /**
   * Reset the active simulation cursor to the automaton start state.
   */
  reset() {
    this.#assertCompiled();
    this.currentDfaState = this.dfa.startState;
    this.activeNfaStates = this.getNfaEpsilonClosure([this.nfa.startState]);
    this.consumedInput = '';
    this.steps = [];
    this.isDead = false;
    return this.getState();
  }

  /**
   * Advance the automaton simulation by a single character.
   * @param {string} char
   * @returns {Object} Step result snapshot
   */
  stepChar(char) {
    this.#assertCompiled();
    if (typeof char !== 'string' || char.length !== 1) {
      throw new TypeError('stepChar(char) expects a single-character string');
    }

    const previousDfaState = this.currentDfaState;
    const previousNfaStates = [...this.activeNfaStates];
    const stepIndex = this.steps.length;

    let nextDfaState = null;
    if (!this.isDead && previousDfaState !== null) {
      const stateObj = this.dfa.stateMap.get(previousDfaState);
      if (stateObj && Object.prototype.hasOwnProperty.call(stateObj.transitions, char)) {
        nextDfaState = stateObj.transitions[char];
      }
    }

    // Advance ε-NFA states in parallel: ε-closure(move(activeNfaStates, char))
    const movedNfa = [];
    for (const nfaId of previousNfaStates) {
      const nfaState = this.nfa.stateMap.get(nfaId);
      if (!nfaState) continue;
      for (const edge of nfaState.transitions) {
        if (!edge.isEpsilon && edge.symbol === char) {
          movedNfa.push(edge.to);
        }
      }
    }
    const nextNfaStates = this.getNfaEpsilonClosure(movedNfa);

    this.consumedInput += char;
    this.currentDfaState = nextDfaState;
    this.activeNfaStates = nextNfaStates;

    if (nextDfaState === null) {
      this.isDead = true;
    }

    const dfaStateObj =
      this.currentDfaState !== null ? this.dfa.stateMap.get(this.currentDfaState) : null;
    const isAccepting = Boolean(dfaStateObj && dfaStateObj.isAccept);
    const status = this.isDead ? 'rejected' : isAccepting ? 'accepted' : 'active';

    const stepRecord = {
      index: stepIndex,
      char,
      previousDfaState,
      fromDfaState: previousDfaState,
      currentDfaState: this.currentDfaState,
      previousNfaStates,
      activeNfaStates: [...this.activeNfaStates],
      isAccepting,
      isDead: this.isDead,
      halted: this.isDead,
      status,
    };

    this.steps.push(stepRecord);
    return stepRecord;
  }

  /**
   * Simulate the compiled automaton over an entire candidate input string.
   * @param {string} inputString
   * @returns {Object} Full simulation outcome with acceptance boolean and step trace
   */
  simulate(inputString) {
    this.#assertCompiled();
    if (typeof inputString !== 'string') {
      throw new TypeError('simulate(inputString) expects a string');
    }

    this.reset();

    for (const ch of inputString) {
      this.stepChar(ch);
    }

    const finalStateObj =
      this.currentDfaState !== null ? this.dfa.stateMap.get(this.currentDfaState) : null;
    const accepted = !this.isDead && Boolean(finalStateObj && finalStateObj.isAccept);

    return {
      input: inputString,
      pattern: this.pattern,
      accepted,
      matched: accepted,
      isDead: this.isDead,
      finalState: this.currentDfaState,
      currentDfaState: this.currentDfaState,
      activeNfaStates: [...this.activeNfaStates],
      steps: this.steps.map((s) => ({ ...s })),
    };
  }

  /**
   * Return the compiled DFA and ε-NFA transition tables.
   * @returns {Object}
   */
  getTransitionTable() {
    this.#assertCompiled();

    const rows = this.dfa.states.map((state) => ({
      id: state.id,
      label: state.id,
      isStart: state.isStart,
      isAccept: state.isAccept,
      nfaStates: [...state.nfaStates],
      transitions: { ...state.transitions },
    }));

    return {
      pattern: this.pattern,
      alphabet: [...this.alphabet],
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      states: rows,
      rows,
      nfaStartState: this.nfa.startState,
      nfaAcceptState: this.nfa.acceptState,
      nfaStates: this.nfa.states.map((s) => ({
        id: s.id,
        isStart: s.isStart,
        isAccept: s.isAccept,
        transitions: s.transitions.map((t) => ({ ...t })),
      })),
      nfaTransitions: this.nfa.transitions.map((t) => ({ ...t })),
    };
  }

  /**
   * Return a snapshot of the current simulation state.
   */
  getState() {
    this.#assertCompiled();
    const stateObj =
      this.currentDfaState !== null ? this.dfa.stateMap.get(this.currentDfaState) : null;
    const isAccepting = !this.isDead && Boolean(stateObj && stateObj.isAccept);
    return {
      pattern: this.pattern,
      compiled: this.compiled,
      currentDfaState: this.currentDfaState,
      activeNfaStates: [...this.activeNfaStates],
      isAccepting,
      isDead: this.isDead,
      consumedInput: this.consumedInput,
      stepIndex: this.steps.length,
      steps: this.steps.map((s) => ({ ...s })),
    };
  }

  /**
   * Compute ε-closure of an array/Set of NFA state IDs.
   * @param {Iterable<string>} seedStateIds
   * @returns {string[]} Sorted unique NFA state IDs
   */
  getNfaEpsilonClosure(seedStateIds) {
    if (!this.nfa) return [];
    const visited = new Set();
    const stack = [];

    for (const id of seedStateIds) {
      if (!visited.has(id) && this.nfa.stateMap.has(id)) {
        visited.add(id);
        stack.push(id);
      }
    }

    while (stack.length > 0) {
      const current = stack.pop();
      const stateObj = this.nfa.stateMap.get(current);
      if (!stateObj) continue;
      for (const edge of stateObj.transitions) {
        if (edge.isEpsilon && !visited.has(edge.to)) {
          visited.add(edge.to);
          stack.push(edge.to);
        }
      }
    }

    return Array.from(visited).sort((a, b) => this.#compareStateIds(a, b));
  }

  #assertCompiled() {
    if (!this.compiled || !this.nfa || !this.dfa) {
      throw new Error('No regular expression compiled. Call compileRegex(pattern) first.');
    }
  }

  #compareStateIds(a, b) {
    const na = Number.parseInt(a.slice(1), 10);
    const nb = Number.parseInt(b.slice(1), 10);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) {
      return na - nb;
    }
    return a.localeCompare(b);
  }

  /**
   * Build an ε-NFA from the parsed regex AST using Thompson's construction.
   */
  #buildThompsonNfa(ast) {
    let nextId = 0;
    const stateMap = new Map();

    const createState = () => {
      const id = `q${nextId++}`;
      const state = {
        id,
        isStart: false,
        isAccept: false,
        transitions: [],
      };
      stateMap.set(id, state);
      return id;
    };

    const addEdge = (from, to, symbol, isEpsilon = false) => {
      const fromState = stateMap.get(from);
      fromState.transitions.push({
        from,
        to,
        symbol,
        isEpsilon,
      });
    };

    const mergeInto = (keepId, removeId) => {
      if (keepId === removeId) return;
      const removed = stateMap.get(removeId);
      const kept = stateMap.get(keepId);
      for (const edge of removed.transitions) {
        kept.transitions.push({
          from: keepId,
          to: edge.to === removeId ? keepId : edge.to,
          symbol: edge.symbol,
          isEpsilon: edge.isEpsilon,
        });
      }
      for (const state of stateMap.values()) {
        for (const edge of state.transitions) {
          if (edge.to === removeId) {
            edge.to = keepId;
          }
        }
      }
      stateMap.delete(removeId);
    };

    const buildFragment = (node) => {
      switch (node.type) {
        case 'epsilon': {
          const start = createState();
          const accept = createState();
          addEdge(start, accept, EPSILON, true);
          return { start, accept };
        }

        case 'literal': {
          const start = createState();
          const accept = createState();
          addEdge(start, accept, node.char, false);
          return { start, accept };
        }

        case 'charset': {
          const start = createState();
          const accept = createState();
          for (const ch of node.chars) {
            addEdge(start, accept, ch, false);
          }
          return { start, accept };
        }

        case 'concat': {
          const fragments = node.parts.map((part) => buildFragment(part));
          for (let i = 0; i < fragments.length - 1; i++) {
            const left = fragments[i];
            const right = fragments[i + 1];
            mergeInto(left.accept, right.start);
          }
          return {
            start: fragments[0].start,
            accept: fragments[fragments.length - 1].accept,
          };
        }

        case 'alt': {
          const start = createState();
          const accept = createState();
          for (const branch of node.branches) {
            const frag = buildFragment(branch);
            addEdge(start, frag.start, EPSILON, true);
            addEdge(frag.accept, accept, EPSILON, true);
          }
          return { start, accept };
        }

        case 'star': {
          const start = createState();
          const accept = createState();
          const inner = buildFragment(node.expr);
          addEdge(start, inner.start, EPSILON, true);
          addEdge(start, accept, EPSILON, true);
          addEdge(inner.accept, inner.start, EPSILON, true);
          addEdge(inner.accept, accept, EPSILON, true);
          return { start, accept };
        }

        case 'plus': {
          const start = createState();
          const accept = createState();
          const inner = buildFragment(node.expr);
          addEdge(start, inner.start, EPSILON, true);
          addEdge(inner.accept, inner.start, EPSILON, true);
          addEdge(inner.accept, accept, EPSILON, true);
          return { start, accept };
        }

        case 'optional': {
          const start = createState();
          const accept = createState();
          const inner = buildFragment(node.expr);
          addEdge(start, inner.start, EPSILON, true);
          addEdge(start, accept, EPSILON, true);
          addEdge(inner.accept, accept, EPSILON, true);
          return { start, accept };
        }

        default:
          throw new Error(`Unsupported AST node type: ${node.type}`);
      }
    };

    const root = buildFragment(ast);

    // Renumber NFA states cleanly q0..qN in BFS order from root.start
    const orderedIds = [];
    const seen = new Set([root.start]);
    const bfs = [root.start];
    while (bfs.length > 0) {
      const id = bfs.shift();
      orderedIds.push(id);
      const st = stateMap.get(id);
      for (const edge of st.transitions) {
        if (!seen.has(edge.to)) {
          seen.add(edge.to);
          bfs.push(edge.to);
        }
      }
    }
    for (const id of stateMap.keys()) {
      if (!seen.has(id)) orderedIds.push(id);
    }

    const remap = new Map();
    orderedIds.forEach((oldId, idx) => {
      remap.set(oldId, `q${idx}`);
    });

    const cleanStateMap = new Map();
    const states = [];
    const transitions = [];
    let epsilonTransitionsCount = 0;

    for (const oldId of orderedIds) {
      const oldState = stateMap.get(oldId);
      const newId = remap.get(oldId);
      const mappedEdges = oldState.transitions.map((edge) => {
        if (edge.isEpsilon) epsilonTransitionsCount++;
        const mapped = {
          from: newId,
          to: remap.get(edge.to),
          symbol: edge.symbol,
          isEpsilon: edge.isEpsilon,
        };
        transitions.push(mapped);
        return mapped;
      });
      const stateObj = {
        id: newId,
        isStart: oldId === root.start,
        isAccept: oldId === root.accept,
        transitions: mappedEdges,
      };
      cleanStateMap.set(newId, stateObj);
      states.push(stateObj);
    }

    return {
      startState: remap.get(root.start),
      acceptState: remap.get(root.accept),
      states,
      stateMap: cleanStateMap,
      transitions,
      epsilonTransitionsCount,
    };
  }

  /**
   * Determinize the ε-NFA into a DFA via powerset subset construction.
   */
  #buildPowersetDfa(nfa) {
    const alphabetSet = new Set();
    for (const edge of nfa.transitions) {
      if (!edge.isEpsilon) {
        alphabetSet.add(edge.symbol);
      }
    }
    const alphabet = Array.from(alphabetSet).sort();

    const epsilonClosure = (seedIds) => {
      const visited = new Set();
      const stack = [];
      for (const id of seedIds) {
        if (!visited.has(id)) {
          visited.add(id);
          stack.push(id);
        }
      }
      while (stack.length > 0) {
        const cur = stack.pop();
        const st = nfa.stateMap.get(cur);
        if (!st) continue;
        for (const edge of st.transitions) {
          if (edge.isEpsilon && !visited.has(edge.to)) {
            visited.add(edge.to);
            stack.push(edge.to);
          }
        }
      }
      return Array.from(visited).sort((a, b) => this.#compareStateIds(a, b));
    };

    const move = (nfaIds, symbol) => {
      const next = [];
      for (const id of nfaIds) {
        const st = nfa.stateMap.get(id);
        if (!st) continue;
        for (const edge of st.transitions) {
          if (!edge.isEpsilon && edge.symbol === symbol) {
            next.push(edge.to);
          }
        }
      }
      return next;
    };

    const subsetKey = (ids) => ids.join(',');

    let dfaCounter = 0;
    const subsetToDfaId = new Map();
    const dfaStateMap = new Map();
    const dfaStates = [];
    const queue = [];

    const registerSubset = (nfaIds, isStart = false) => {
      const key = subsetKey(nfaIds);
      if (subsetToDfaId.has(key)) {
        return subsetToDfaId.get(key);
      }
      const id = `D${dfaCounter++}`;
      const isAccept = nfaIds.includes(nfa.acceptState);
      const transitions = {};
      for (const sym of alphabet) {
        transitions[sym] = null;
      }
      const dfaState = {
        id,
        isStart,
        isAccept,
        nfaStates: nfaIds,
        transitions,
      };
      subsetToDfaId.set(key, id);
      dfaStateMap.set(id, dfaState);
      dfaStates.push(dfaState);
      queue.push(dfaState);
      return id;
    };

    const startSubset = epsilonClosure([nfa.startState]);
    const startDfaId = registerSubset(startSubset, true);

    while (queue.length > 0) {
      const currentDfa = queue.shift();
      for (const sym of alphabet) {
        const targetNfa = epsilonClosure(move(currentDfa.nfaStates, sym));
        if (targetNfa.length === 0) {
          currentDfa.transitions[sym] = null;
        } else {
          const targetId = registerSubset(targetNfa, false);
          currentDfa.transitions[sym] = targetId;
        }
      }
    }

    const acceptStates = dfaStates.filter((s) => s.isAccept).map((s) => s.id);
    const transitions = [];
    for (const s of dfaStates) {
      for (const sym of alphabet) {
        if (s.transitions[sym] !== null) {
          transitions.push({
            from: s.id,
            to: s.transitions[sym],
            symbol: sym,
          });
        }
      }
    }

    return {
      alphabet,
      dfa: {
        startState: startDfaId,
        acceptStates,
        states: dfaStates,
        stateMap: dfaStateMap,
        transitions,
      },
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Interactive Browser UI Controller (guarded for Node.js unit testing)       */
/* -------------------------------------------------------------------------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

function formatSymbolLabel(symbols) {
  if (symbols.length <= 2) return symbols.join(', ');
  // Collapse contiguous ASCII digit/letter runs for crisp edge labels
  const sorted = [...symbols].sort();
  if (sorted.length === 10 && sorted[0] === '0' && sorted[9] === '9') {
    return '0-9';
  }
  if (sorted.length === 26 && sorted[0] === 'a' && sorted[25] === 'z') {
    return 'a-z';
  }
  if (sorted.length === 26 && sorted[0] === 'A' && sorted[25] === 'Z') {
    return 'A-Z';
  }
  return `${sorted.slice(0, 2).join(',')}…(+${sorted.length - 2})`;
}

function computeLayeredLayout(states, edges, startId) {
  const depthMap = new Map();
  const queue = [startId];
  depthMap.set(startId, 0);

  while (queue.length > 0) {
    const id = queue.shift();
    const d = depthMap.get(id);
    for (const e of edges) {
      if (e.from === id && !depthMap.has(e.to)) {
        depthMap.set(e.to, d + 1);
        queue.push(e.to);
      }
    }
  }

  for (const s of states) {
    if (!depthMap.has(s.id)) depthMap.set(s.id, 0);
  }

  const columns = new Map();
  for (const s of states) {
    const col = depthMap.get(s.id);
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col).push(s.id);
  }

  const maxCol = Math.max(...columns.keys(), 0);
  const maxRows = Math.max(...Array.from(columns.values()).map((c) => c.length), 1);

  const colSpacing = 155;
  const rowSpacing = 105;
  const padX = 95;
  const padY = 85;

  const width = Math.max(760, padX * 2 + maxCol * colSpacing + 40);
  const height = Math.max(300, padY * 2 + (maxRows - 1) * rowSpacing + 30);

  const positions = new Map();
  for (const [col, ids] of columns.entries()) {
    const colHeight = (ids.length - 1) * rowSpacing;
    const startY = height / 2 - colHeight / 2;
    ids.forEach((id, rowIdx) => {
      positions.set(id, {
        x: padX + col * colSpacing,
        y: startY + rowIdx * rowSpacing,
      });
    });
  }

  return { positions, width, height };
}

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

class AutomatonVisualizerController {
  constructor() {
    this.engine = new VirtualMuseum3dAutomatonEngine();
    this.viewMode = 'dfa'; // 'dfa' | 'nfa'
    this.selectedStateId = null;
    this.autoplayTimer = null;
    this.candidateString = '';
    this.cursorIndex = 0;
    this.lastStep = null;

    this.els = {
      regexInput: document.getElementById('regex-input'),
      testInput: document.getElementById('test-string-input'),
      compileBtn: document.getElementById('compile-btn'),
      stepBtn: document.getElementById('step-btn'),
      simulateBtn: document.getElementById('simulate-btn'),
      autoplayBtn: document.getElementById('autoplay-btn'),
      resetBtn: document.getElementById('reset-btn'),
      regexError: document.getElementById('regex-error'),
      statusBadge: document.getElementById('status-badge'),
      outcomeBanner: document.getElementById('outcome-banner'),
      charTape: document.getElementById('char-tape'),
      svg: document.getElementById('automaton-svg'),
      tableContainer: document.getElementById('transition-table-container'),
      traceLog: document.getElementById('trace-log'),
      stateInspector: document.getElementById('state-inspector'),
      metricNfa: document.getElementById('metric-nfa-states'),
      metricEpsilon: document.getElementById('metric-epsilon-edges'),
      metricDfa: document.getElementById('metric-dfa-states'),
      metricAlphabet: document.getElementById('metric-alphabet-size'),
      modeDfaBtn: document.getElementById('mode-dfa-btn'),
      modeNfaBtn: document.getElementById('mode-nfa-btn'),
      presetButtons: document.querySelectorAll('.preset-chip'),
    };

    this.#bindEvents();
    this.compileFromInput();
  }

  #bindEvents() {
    this.els.compileBtn?.addEventListener('click', () => this.compileFromInput());

    this.els.regexInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.compileFromInput();
    });

    this.els.testInput?.addEventListener('input', () => {
      this.stopAutoplay();
      this.resetSimulation();
    });

    this.els.stepBtn?.addEventListener('click', () => this.stepOnce());
    this.els.simulateBtn?.addEventListener('click', () => this.runFullSimulation());
    this.els.resetBtn?.addEventListener('click', () => {
      this.stopAutoplay();
      this.resetSimulation();
    });

    this.els.autoplayBtn?.addEventListener('click', () => {
      if (this.autoplayTimer) {
        this.stopAutoplay();
      } else {
        this.startAutoplay();
      }
    });

    this.els.modeDfaBtn?.addEventListener('click', () => this.setViewMode('dfa'));
    this.els.modeNfaBtn?.addEventListener('click', () => this.setViewMode('nfa'));

    this.els.presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const pattern = btn.dataset.pattern ?? '';
        const sample = btn.dataset.sample ?? '';
        if (this.els.regexInput) this.els.regexInput.value = pattern;
        if (this.els.testInput) this.els.testInput.value = sample;
        this.compileFromInput();
      });
    });
  }

  setViewMode(mode) {
    this.viewMode = mode;
    this.selectedStateId = null;
    this.els.modeDfaBtn?.classList.toggle('active', mode === 'dfa');
    this.els.modeNfaBtn?.classList.toggle('active', mode === 'nfa');
    this.render();
  }

  compileFromInput() {
    this.stopAutoplay();
    const pattern = this.els.regexInput ? this.els.regexInput.value : '';
    try {
      this.engine.compileRegex(pattern);
      if (this.els.regexError) {
        this.els.regexError.textContent = '';
        this.els.regexError.hidden = true;
      }
      this.selectedStateId = this.engine.dfa.startState;
      this.resetSimulation();
    } catch (err) {
      if (this.els.regexError) {
        this.els.regexError.textContent = `Syntax Error: ${err.message}`;
        this.els.regexError.hidden = false;
      }
      this.#setBanner('rejected', `Compile Error — ${err.message}`);
      this.#setBadge('rejected', 'SYNTAX ERROR');
    }
  }

  resetSimulation() {
    if (!this.engine.compiled) return;
    this.candidateString = this.els.testInput ? this.els.testInput.value : '';
    this.cursorIndex = 0;
    this.lastStep = null;
    this.engine.reset();
    this.render();
  }

  stepOnce() {
    if (!this.engine.compiled) return;
    const candidate = this.els.testInput ? this.els.testInput.value : '';
    if (candidate !== this.candidateString) {
      this.candidateString = candidate;
      this.cursorIndex = 0;
      this.lastStep = null;
      this.engine.reset();
    }

    if (this.cursorIndex >= this.candidateString.length) {
      this.stopAutoplay();
      this.render();
      return;
    }

    const ch = this.candidateString[this.cursorIndex];
    this.lastStep = this.engine.stepChar(ch);
    this.cursorIndex += 1;
    this.render();

    if (this.cursorIndex >= this.candidateString.length) {
      this.stopAutoplay();
    }
  }

  runFullSimulation() {
    this.stopAutoplay();
    if (!this.engine.compiled) return;
    this.candidateString = this.els.testInput ? this.els.testInput.value : '';
    const result = this.engine.simulate(this.candidateString);
    this.cursorIndex = this.candidateString.length;
    this.lastStep = result.steps.length > 0 ? result.steps[result.steps.length - 1] : null;
    this.render();
  }

  startAutoplay() {
    if (!this.engine.compiled) return;
    const candidate = this.els.testInput ? this.els.testInput.value : '';
    if (candidate !== this.candidateString || this.cursorIndex >= this.candidateString.length) {
      this.resetSimulation();
    }
    if (this.candidateString.length === 0) {
      this.render();
      return;
    }
    if (this.els.autoplayBtn) this.els.autoplayBtn.textContent = 'Pause';
    this.autoplayTimer = window.setInterval(() => {
      if (this.cursorIndex >= this.candidateString.length) {
        this.stopAutoplay();
        return;
      }
      this.stepOnce();
    }, 550);
  }

  stopAutoplay() {
    if (this.autoplayTimer) {
      window.clearInterval(this.autoplayTimer);
      this.autoplayTimer = null;
    }
    if (this.els.autoplayBtn) this.els.autoplayBtn.textContent = 'Auto-Play';
  }

  render() {
    if (!this.engine.compiled) return;
    const state = this.engine.getState();

    this.#renderMetrics();
    this.#renderStatus(state);
    this.#renderCharTape();
    this.#renderDiagram(state);
    this.#renderTransitionTable(state);
    this.#renderTraceLog(state);
    this.#renderInspector(state);
  }

  #renderMetrics() {
    if (this.els.metricNfa) this.els.metricNfa.textContent = String(this.engine.nfa.states.length);
    if (this.els.metricEpsilon) {
      this.els.metricEpsilon.textContent = String(this.engine.nfa.epsilonTransitionsCount);
    }
    if (this.els.metricDfa) this.els.metricDfa.textContent = String(this.engine.dfa.states.length);
    if (this.els.metricAlphabet) {
      this.els.metricAlphabet.textContent = String(this.engine.alphabet.length);
    }
  }

  #renderStatus(state) {
    const total = this.candidateString.length;
    const done = this.cursorIndex >= total;

    if (state.isDead) {
      this.#setBanner(
        'rejected',
        `REJECTED — No transition for '${this.lastStep?.char ?? ''}' at index ${this.cursorIndex - 1} (halted in sink ∅)`
      );
      this.#setBadge('rejected', 'REJECTED');
      return;
    }

    if (done) {
      if (state.isAccepting) {
        this.#setBanner(
          'accepted',
          `ACCEPTED — "${this.candidateString}" reached accepting state ${state.currentDfaState}`
        );
        this.#setBadge('accepted', 'ACCEPTED');
      } else {
        this.#setBanner(
          'rejected',
          `REJECTED — "${this.candidateString}" ended in non-accepting state ${state.currentDfaState}`
        );
        this.#setBadge('rejected', 'REJECTED');
      }
      return;
    }

    if (this.cursorIndex === 0) {
      this.#setBanner(
        'idle',
        `READY — Start at ${state.currentDfaState} (NFA ε-closure {${state.activeNfaStates.join(', ')}}). Step or Simulate to trace.`
      );
      this.#setBadge('idle', 'COMPILED · READY');
    } else {
      this.#setBanner(
        'stepping',
        `STEPPING (${this.cursorIndex}/${total}) — Active DFA: ${state.currentDfaState} · NFA: {${state.activeNfaStates.join(', ')}}`
      );
      this.#setBadge('stepping', `STEP ${this.cursorIndex}/${total}`);
    }
  }

  #setBanner(variant, text) {
    if (!this.els.outcomeBanner) return;
    this.els.outcomeBanner.className = `outcome-banner ${variant}`;
    this.els.outcomeBanner.textContent = text;
  }

  #setBadge(variant, text) {
    if (!this.els.statusBadge) return;
    this.els.statusBadge.className = `status-badge ${variant}`;
    this.els.statusBadge.textContent = text;
  }

  #renderCharTape() {
    const container = this.els.charTape;
    if (!container) return;
    container.innerHTML = '';

    if (this.candidateString.length === 0) {
      const emptyCell = document.createElement('span');
      emptyCell.className = 'tape-cell empty-epsilon current';
      emptyCell.textContent = 'ε (empty string)';
      container.appendChild(emptyCell);
      return;
    }

    Array.from(this.candidateString).forEach((ch, idx) => {
      const cell = document.createElement('span');
      cell.className = 'tape-cell';
      if (idx < this.cursorIndex) {
        const step = this.engine.steps[idx];
        cell.classList.add(step?.isDead ? 'dead' : 'consumed');
      } else if (idx === this.cursorIndex) {
        cell.classList.add('current');
      }
      cell.textContent = ch === ' ' ? '␣' : ch;
      cell.title = `Index ${idx}: '${ch}'`;
      container.appendChild(cell);
    });
  }

  #renderDiagram(state) {
    const svg = this.els.svg;
    if (!svg) return;
    svg.innerHTML = '';

    const isDfa = this.viewMode === 'dfa';
    const states = isDfa ? this.engine.dfa.states : this.engine.nfa.states;
    const startId = isDfa ? this.engine.dfa.startState : this.engine.nfa.startState;

    // Group parallel transitions between same (from, to) pairs
    const rawEdges = isDfa ? this.engine.dfa.transitions : this.engine.nfa.transitions;
    const groupedMap = new Map();
    for (const e of rawEdges) {
      const key = `${e.from}->${e.to}`;
      if (!groupedMap.has(key)) {
        groupedMap.set(key, {
          from: e.from,
          to: e.to,
          symbols: [],
          hasEpsilon: false,
        });
      }
      const entry = groupedMap.get(key);
      entry.symbols.push(e.symbol);
      if (e.isEpsilon) entry.hasEpsilon = true;
    }
    const edges = Array.from(groupedMap.values());
    const edgeSet = new Set(edges.map((e) => `${e.from}->${e.to}`));

    const { positions, width, height } = computeLayeredLayout(states, edges, startId);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    // Arrowhead markers
    const defs = createSvgElement('defs');
    const makeMarker = (id, color) => {
      const marker = createSvgElement('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: color }));
      return marker;
    };
    defs.appendChild(makeMarker('arrow-default', '#64748b'));
    defs.appendChild(makeMarker('arrow-epsilon', '#38bdf8'));
    defs.appendChild(makeMarker('arrow-active', '#ec4899'));
    svg.appendChild(defs);

    const nodeRadius = 24;

    // Start arrow into start state
    const startPos = positions.get(startId);
    if (startPos) {
      svg.appendChild(
        createSvgElement('line', {
          x1: startPos.x - 58,
          y1: startPos.y,
          x2: startPos.x - nodeRadius - 3,
          y2: startPos.y,
          class: 'start-arrow',
          'marker-end': 'url(#arrow-active)',
        })
      );
      const startText = createSvgElement('text', {
        x: startPos.x - 62,
        y: startPos.y - 8,
        class: 'start-label',
      });
      startText.textContent = 'start';
      svg.appendChild(startText);
    }

    // Draw edges first
    for (const edge of edges) {
      const p1 = positions.get(edge.from);
      const p2 = positions.get(edge.to);
      if (!p1 || !p2) continue;

      const isActiveEdge =
        isDfa &&
        this.lastStep &&
        this.lastStep.fromDfaState === edge.from &&
        this.lastStep.currentDfaState === edge.to &&
        edge.symbols.includes(this.lastStep.char);

      const labelText = formatSymbolLabel(edge.symbols);
      let pathD = '';
      let labelX = 0;
      let labelY = 0;

      if (edge.from === edge.to) {
        // Self-loop above node
        const loopTop = p1.y - nodeRadius - 38;
        pathD = `M ${p1.x - 10} ${p1.y - nodeRadius + 2} C ${p1.x - 26} ${loopTop}, ${p1.x + 26} ${loopTop}, ${p1.x + 10} ${p1.y - nodeRadius + 2}`;
        labelX = p1.x;
        labelY = loopTop + 4;
      } else {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;
        const hasReverse = edgeSet.has(`${edge.to}->${edge.from}`);
        const curveOffset = hasReverse ? 28 : edge.from > edge.to ? -26 : 0;

        // Perpendicular normal
        const nx = -uy;
        const ny = ux;

        const sx = p1.x + ux * nodeRadius;
        const sy = p1.y + uy * nodeRadius;
        const ex = p2.x - ux * (nodeRadius + 3);
        const ey = p2.y - uy * (nodeRadius + 3);

        const cx = (sx + ex) / 2 + nx * curveOffset;
        const cy = (sy + ey) / 2 + ny * curveOffset;

        pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
        labelX = (sx + 2 * cx + ex) / 4 + nx * (curveOffset === 0 ? 10 : curveOffset > 0 ? 10 : -10);
        labelY = (sy + 2 * cy + ey) / 4 + ny * (curveOffset === 0 ? -10 : curveOffset > 0 ? 10 : -10);
      }

      const edgeClasses = ['edge-path'];
      if (edge.hasEpsilon) edgeClasses.push('is-epsilon');
      if (isActiveEdge) edgeClasses.push('is-active');

      const markerId = isActiveEdge
        ? 'url(#arrow-active)'
        : edge.hasEpsilon
          ? 'url(#arrow-epsilon)'
          : 'url(#arrow-default)';

      svg.appendChild(
        createSvgElement('path', {
          d: pathD,
          class: edgeClasses.join(' '),
          'marker-end': markerId,
        })
      );

      const labelBg = createSvgElement('rect', {
        x: labelX - Math.max(12, labelText.length * 4 + 6),
        y: labelY - 10,
        width: Math.max(24, labelText.length * 8 + 12),
        height: 18,
        rx: 5,
        class: `edge-label-bg ${isActiveEdge ? 'is-active' : ''}`,
      });
      svg.appendChild(labelBg);

      const labelEl = createSvgElement('text', {
        x: labelX,
        y: labelY + 3,
        class: `edge-label ${edge.hasEpsilon ? 'is-epsilon' : ''} ${isActiveEdge ? 'is-active' : ''}`,
      });
      labelEl.textContent = labelText;
      svg.appendChild(labelEl);
    }

    // Draw nodes on top
    const activeSet = new Set(
      isDfa
        ? state.currentDfaState
          ? [state.currentDfaState]
          : []
        : state.activeNfaStates
    );

    for (const s of states) {
      const pos = positions.get(s.id);
      if (!pos) continue;
      const isActive = activeSet.has(s.id);
      const isSelected = this.selectedStateId === s.id;

      const group = createSvgElement('g', {
        class: [
          'state-node',
          s.isStart ? 'is-start' : '',
          s.isAccept ? 'is-accept' : '',
          isActive ? 'is-active' : '',
          isSelected ? 'is-selected' : '',
        ]
          .filter(Boolean)
          .join(' '),
        tabindex: '0',
        role: 'button',
        'aria-label': `State ${s.id}${s.isStart ? ' start' : ''}${s.isAccept ? ' accepting' : ''}`,
      });

      if (isActive) {
        group.appendChild(
          createSvgElement('circle', {
            cx: pos.x,
            cy: pos.y,
            r: nodeRadius + 7,
            class: 'state-pulse-ring',
          })
        );
      }

      group.appendChild(
        createSvgElement('circle', {
          cx: pos.x,
          cy: pos.y,
          r: nodeRadius,
          class: 'state-circle',
        })
      );

      if (s.isAccept) {
        group.appendChild(
          createSvgElement('circle', {
            cx: pos.x,
            cy: pos.y,
            r: nodeRadius - 5,
            class: 'state-accept-ring',
          })
        );
      }

      const idText = createSvgElement('text', {
        x: pos.x,
        y: pos.y + 4,
        class: 'state-id-text',
      });
      idText.textContent = s.id;
      group.appendChild(idText);

      if (isDfa && s.nfaStates) {
        const subText = createSvgElement('text', {
          x: pos.x,
          y: pos.y + nodeRadius + 15,
          class: 'state-subset-text',
        });
        const subsetStr = `{${s.nfaStates.join(',')}}`;
        subText.textContent = subsetStr.length > 16 ? `${subsetStr.slice(0, 14)}…}` : subsetStr;
        group.appendChild(subText);
      }

      group.addEventListener('click', () => {
        this.selectedStateId = s.id;
        this.#renderDiagram(state);
        this.#renderInspector(state);
      });

      svg.appendChild(group);
    }
  }

  #renderTransitionTable(state) {
    const container = this.els.tableContainer;
    if (!container) return;

    const tableData = this.engine.getTransitionTable();
    if (tableData.alphabet.length === 0 && tableData.states.length <= 1) {
      container.innerHTML =
        '<p class="muted-note">Empty language / epsilon-only automaton (Σ = ∅).</p>';
      return;
    }

    const table = document.createElement('table');
    table.className = 'transition-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    ['DFA State', 'NFA Subset', ...tableData.alphabet].forEach((colLabel) => {
      const th = document.createElement('th');
      th.textContent = colLabel === ' ' ? '␣' : colLabel;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const row of tableData.states) {
      const tr = document.createElement('tr');
      if (state.currentDfaState === row.id) tr.classList.add('active-row');

      const stateTd = document.createElement('td');
      const prefix = `${row.isStart ? '→ ' : ''}${row.isAccept ? '★ ' : ''}`;
      stateTd.textContent = `${prefix}${row.id}`;
      stateTd.className = row.isAccept ? 'accept-cell' : '';
      tr.appendChild(stateTd);

      const subsetTd = document.createElement('td');
      subsetTd.className = 'subset-cell';
      subsetTd.textContent = `{${row.nfaStates.join(', ')}}`;
      tr.appendChild(subsetTd);

      for (const sym of tableData.alphabet) {
        const td = document.createElement('td');
        const target = row.transitions[sym];
        td.textContent = target ?? '∅';
        if (target === null) td.classList.add('dead-cell');
        if (
          this.lastStep &&
          this.lastStep.fromDfaState === row.id &&
          this.lastStep.char === sym
        ) {
          td.classList.add('active-cell');
        }
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);

    container.innerHTML = '';
    container.appendChild(table);
  }

  #renderTraceLog(state) {
    const container = this.els.traceLog;
    if (!container) return;
    container.innerHTML = '';

    if (state.steps.length === 0) {
      const item = document.createElement('div');
      item.className = 'trace-item neutral';
      item.textContent = `Init → DFA ${state.currentDfaState} | NFA ε-closure {${state.activeNfaStates.join(', ')}}`;
      container.appendChild(item);
      return;
    }

    for (const step of state.steps) {
      const item = document.createElement('div');
      item.className = `trace-item ${step.status}`;
      const targetStr = step.currentDfaState ?? '∅ (dead)';
      const nfaStr =
        step.activeNfaStates.length > 0 ? `{${step.activeNfaStates.join(', ')}}` : '∅';
      item.textContent = `#${step.index + 1} '${step.char}' : ${step.fromDfaState ?? '∅'} → ${targetStr}  |  NFA ${nfaStr}`;
      container.appendChild(item);
    }
  }

  #renderInspector(state) {
    const el = this.els.stateInspector;
    if (!el) return;

    const targetId =
      this.selectedStateId ??
      (this.viewMode === 'dfa' ? state.currentDfaState : state.activeNfaStates[0]);

    if (!targetId) {
      el.textContent = 'Automaton halted in dead/sink state (∅). Reset to inspect transitions.';
      return;
    }

    if (this.viewMode === 'dfa') {
      const s = this.engine.dfa.stateMap.get(targetId);
      if (!s) return;
      const flags = [s.isStart ? 'Start' : null, s.isAccept ? 'Accepting' : null]
        .filter(Boolean)
        .join(' · ') || 'Intermediate';
      const outs = Object.entries(s.transitions)
        .filter(([, dst]) => dst !== null)
        .map(([sym, dst]) => `${sym}→${dst}`)
        .join(', ');
      el.textContent = `DFA ${s.id} [${flags}] | NFA Subset: {${s.nfaStates.join(', ')}} | Out: ${outs || 'none'}`;
    } else {
      const s = this.engine.nfa.stateMap.get(targetId);
      if (!s) return;
      const flags = [s.isStart ? 'Start' : null, s.isAccept ? 'Accepting' : null]
        .filter(Boolean)
        .join(' · ') || 'Intermediate';
      const outs = s.transitions.map((t) => `${t.symbol}→${t.to}`).join(', ');
      el.textContent = `ε-NFA ${s.id} [${flags}] | Edges: ${outs || 'none'}`;
    }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    window.museumAutomatonController = new AutomatonVisualizerController();
  });
}

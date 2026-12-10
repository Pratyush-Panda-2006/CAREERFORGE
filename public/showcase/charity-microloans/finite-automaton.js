
/**
 * Charity Microloans — Regex-to-NFA/DFA State Machine Compiler & Visualizer
 *
 * Implements:
 *  1. Recursive-descent formal regular expression parser (AST)
 *  2. Thompson's construction (AST -> Epsilon-NFA)
 *  3. Powerset subset construction (Epsilon-NFA -> Deterministic Finite Automaton)
 *  4. Character-by-character stepping & full-string simulation
 *  5. Isolated SVG & DOM visualizer controller for finite-automaton.html
 */

export const EPSILON = 'ε';

/**
 * Formal Regex Compiler & Finite State Automaton Engine for Charity Microloans.
 */
export class CharityMicroloansAutomatonEngine {
  /**
   * @param {string|null} [pattern=null] - Optional initial regex pattern to compile.
   */
  constructor(pattern = null) {
    this.pattern = null;
    this.ast = null;
    this.alphabet = [];
    this.nfa = null;
    this.dfa = null;

    // Simulation runtime state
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
   * Compile a formal regular expression into an Epsilon-NFA (Thompson's construction)
   * and an equivalent DFA (Powerset subset construction).
   *
   * Supported syntax:
   *  - Literals & escaped operators (\*, \+, \?, \|, \(, \), \\, \[, \], \.)
   *  - Epsilon symbol (ε), \e, empty pattern "", or empty group ()
   *  - Concatenation (ab)
   *  - Alternation / Union (a|b)
   *  - Kleene Star (a*), Kleene Plus (a+), Optional (a?)
   *  - Grouping ((a|b)*)
   *  - Character classes ([a-z], [0-9], [abc])
   *
   * @param {string} pattern
   * @returns {object} Compiled automaton summary and transition table
   */
  compileRegex(pattern) {
    if (typeof pattern !== 'string') {
      throw new TypeError('Regular expression pattern must be a string.');
    }

    const ast = this._parseRegex(pattern);
    const nfa = this._buildThompsonNFA(ast);
    const alphabet = this._extractAlphabet(nfa);
    const dfa = this._buildPowersetDFA(nfa, alphabet);

export const EPSILON = 'ε';
export const WILDCARD = '__ANY__';
export const DEAD_STATE = null;

const POSTFIX_OPERATORS = new Set(['*', '+', '?']);

const PRESET_EXAMPLES = [
  {
    id: 'loan-id',
    label: 'Microloan Voucher ID — (ML|MICRO)-[0-9]+',
    pattern: '(ML|MICRO)-[0-9]+',
    sample: 'ML-4082'
  },
  {
    id: 'impact-tier',
    label: 'Lender Tier & Currency — (SEED|GROW|IMPACT)(-(USD|KES|INR))?',
    pattern: '(SEED|GROW|IMPACT)(-(USD|KES|INR))?',
    sample: 'IMPACT-KES'
  },
  {
    id: 'binary-ending',
    label: 'Classic Subset DFA — (a|b)*abb',
    pattern: '(a|b)*abb',
    sample: 'ababb'
  },
  {
    id: 'repayment-code',
    label: 'Repayment Code — R[0-9][0-9]-(OK|DUE)',
    pattern: 'R[0-9][0-9]-(OK|DUE)',
    sample: 'R12-OK'
  },
  {
    id: 'wildcard-batch',
    label: 'Batch Tag with Wildcard — B.-[a-c]*',
    pattern: 'B.-[a-c]*',
    sample: 'B7-abca'
  }
];

/**
 * Formal Regular Expression Parser, Thompson NFA Builder,
 * Powerset Subset DFA Compiler, and Step-by-Step Debugger Engine
 * for Charity Microloans (MICRO-IMPACT).
 */
export class CharityMicroloansAutomatonEngine {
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
   * Parses a regular expression, constructs a Thompson NFA with explicit
   * epsilon transitions, compiles a deterministic DFA via powerset subset
   * construction, and resets the debugger cursor.
   * @param {string} pattern
   */
  compileRegex(pattern) {
    if (typeof pattern !== 'string') {
      throw new TypeError('Regex pattern must be a string.');
    }

    const ast = parseRegexToAst(pattern);
    const nfa = buildThompsonNfa(ast);
    const dfa = subsetConstruction(nfa);
>

    this.pattern = pattern;
    this.ast = ast;
    this.nfa = nfa;

    this.alphabet = alphabet;
    this.dfa = dfa;

    this.dfa = dfa;
    this.compiled = true;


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
   * Reset the simulation cursor back to the initial DFA state and NFA ε-closure.
   *
   * @returns {object} Initial runtime snapshot
   */
  resetSimulation() {
    this._ensureCompiled();
    const startObj = this.dfa.stateMap.get(this.dfa.startState);
    this.currentState = this.dfa.startState;
    this.activeNfaStates = [...startObj.nfaStates];
    this.isDead = false;
    this.accepted = startObj.isAccepting;
    this.stepIndex = 0;
    this.consumedInput = '';
    this.trace = [];

    return {
      currentState: this.currentState,
      activeNfaStates: [...this.activeNfaStates],
      isAccepting: this.accepted,
      isDead: this.isDead,
      stepIndex: this.stepIndex
    };
  }

  /**
   * Advance the compiled automaton by a single input character.
   *
   * @param {string} char - Single character to consume
   * @returns {object} Step transition details
   */
  stepChar(char) {
    this._ensureCompiled();

    if (typeof char !== 'string' || char.length !== 1) {
      throw new TypeError('stepChar(char) requires a single-character string.');
    }

    const fromState = this.currentState;
    const prevNfaStates = [...this.activeNfaStates];
    this.stepIndex += 1;
    this.consumedInput += char;

    if (this.isDead || fromState === null) {
      return this._recordDeadStep(char, null, prevNfaStates);
    }

    const stateObj = this.dfa.stateMap.get(fromState);
    const nextDfaState = Object.prototype.hasOwnProperty.call(stateObj.transitions, char)
      ? stateObj.transitions[char]
      : null;

    if (!nextDfaState) {
      return this._recordDeadStep(char, fromState, prevNfaStates);
    }

    const targetObj = this.dfa.stateMap.get(nextDfaState);
    this.currentState = targetObj.id;
    this.activeNfaStates = [...targetObj.nfaStates];
    this.isDead = false;
    this.accepted = targetObj.isAccepting;

    const stepRecord = {
      stepIndex: this.stepIndex,
      char,
      fromState,
      toState: targetObj.id,
      fromNfaStates: prevNfaStates,
      activeNfaStates: [...targetObj.nfaStates],
      valid: true,
      isAccepting: targetObj.isAccepting,
      isDead: false,
      consumed: this.consumedInput
    };
    this.trace.push(stepRecord);

      alphabet: [...this.dfa.alphabet],
      hasWildcard: this.dfa.hasWildcard,
      nfa: this.nfa,
      dfa: this.dfa,
      nfaStateCount: this.nfa.states.length,
      stateCount: this.dfa.states.length
    };
  }

  /**
   * Resets the step-by-step simulation cursor back to the start state.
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
   * Consumes one character, advancing both DFA and NFA simulations.
   * @param {string} char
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

    const nfaStep = stepNfaStates(this.nfa, prevNfaStates, char);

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
   * Simulate full exact-string matching against the compiled automaton.
   *
   * @param {string} inputString - Candidate string to validate or reject
   * @returns {object} Full simulation report including accepted boolean and step trace
   */
  simulate(inputString) {
    this._ensureCompiled();

    if (typeof inputString !== 'string') {
      throw new TypeError('simulate(inputString) requires a string input.');
    }

    this.resetSimulation();
    const steps = [];

    for (const ch of inputString) {
      steps.push(this.stepChar(ch));
    }

    const accepted = !this.isDead && this.accepted;
    let reason;

    if (accepted) {
      reason = inputString.length === 0
        ? `Empty input accepted: start state ${this.currentState} is an accepting state.`
        : `Input "${inputString}" accepted at accepting state ${this.currentState}.`;
    } else if (this.isDead) {
      const failedStep = steps.find((s) => !s.valid);
      reason = failedStep
        ? `Input "${inputString}" rejected at step ${failedStep.stepIndex} on symbol '${failedStep.char}' (no valid transition).`
        : `Input "${inputString}" entered dead/rejected state.`;
    } else {
      reason = `Input "${inputString}" ended in non-accepting state ${this.currentState}.`;
    }

   * Simulates an entire candidate string for exact full-string matching.
   * @param {string} inputString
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

      isDead: this.isDead,
      finalState: this.currentState,
      activeNfaStates: [...this.activeNfaStates],
      steps,
      reason
    };
  }

  /**
   * Return the compiled DFA & NFA transition tables and state metadata.
   *
   * @returns {object} Transition table representation
   */
  getTransitionTable() {
    this._ensureCompiled();

    return {
      pattern: this.pattern,
      alphabet: [...this.alphabet],
      startState: this.dfa.startState,
      acceptingStates: [...this.dfa.acceptingStates],
      states: this.dfa.states.map((state) => ({
        id: state.id,
        nfaStates: [...state.nfaStates],
        isStart: state.isStart,
        isAccepting: state.isAccepting,
        transitions: { ...state.transitions }
      })),
      nfa: {
        startState: this.nfa.startState,
        acceptState: this.nfa.acceptState,
        states: this.nfa.states.map((s) => ({ ...s })),
        transitions: this.nfa.transitions.map((t) => ({ ...t }))
      }
    };
  }

  /**
   * Compute the epsilon-closure of a set of NFA state IDs.
   *
   * @param {Iterable<string>} stateIds
   * @returns {string[]} Sorted unique NFA state IDs reachable via zero or more ε-transitions
   */
  epsilonClosure(stateIds) {
    this._ensureCompiled();
    return this._computeEpsilonClosure(this.nfa, stateIds);
  }

  /**
   * Compute NFA states reachable from stateIds on a single input symbol (before ε-closure).
   *
   * @param {Iterable<string>} stateIds
   * @param {string} symbol
   * @returns {string[]} Sorted unique NFA state IDs
   */
  move(stateIds, symbol) {
    this._ensureCompiled();
    return this._computeMove(this.nfa, stateIds, symbol);
  }

  /* ------------------------------------------------------------------
   * Internal: Runtime Helpers
   * ------------------------------------------------------------------ */

  _recordDeadStep(char, fromState, prevNfaStates) {
    this.isDead = true;
    this.currentState = null;
    this.activeNfaStates = [];
    this.accepted = false;

    const deadStep = {
      stepIndex: this.stepIndex,
      char,
      fromState,
      toState: null,
      fromNfaStates: prevNfaStates,
      activeNfaStates: [],
      valid: false,
      isAccepting: false,
      isDead: true,
      consumed: this.consumedInput
    };
    this.trace.push(deadStep);
    return deadStep;
  }

  /* ------------------------------------------------------------------
   * Internal: Formal Regex Recursive-Descent Parser
   * Grammar:
   *   Expr    -> Concat ('|' Concat)*
   *   Concat  -> Postfix+
   *   Postfix -> Atom ('*' | '+' | '?')?
   *   Atom    -> '(' Expr ')' | '()' | '[' CharClass ']' | '\\' Char | 'ε' | Literal
   * ------------------------------------------------------------------ */

  _parseRegex(pattern) {
    if (pattern.length === 0) {
      return { type: 'epsilon' };
    }

    let pos = 0;
    const peek = () => (pos < pattern.length ? pattern[pos] : null);
    const consume = () => pattern[pos++];

    const parseExpr = () => {
      if (peek() === '|') {
        throw new SyntaxError(`Empty alternation branch before '|' at index ${pos} in "${pattern}".`);
      }

      const branches = [parseConcat()];
      while (peek() === '|') {
        consume(); // '|'
        if (pos >= pattern.length || peek() === ')' || peek() === '|') {
          throw new SyntaxError(`Empty or dangling alternation branch at index ${pos} in "${pattern}".`);
        }
        branches.push(parseConcat());
      }

      return branches.reduce((left, right) => ({
        type: 'alternation',
        left,
        right
      }));
    };

    const parseConcat = () => {
      const items = [];
      while (pos < pattern.length) {
        const ch = peek();
        if (ch === ')' || ch === '|') {
          break;
        }
        items.push(parsePostfix());
      }

      if (items.length === 0) {
        return { type: 'epsilon' };
      }

      return items.reduce((left, right) => ({
        type: 'concat',
        left,
        right
      }));
    };

    const parsePostfix = () => {
      let node = parseAtom();
      const ch = peek();

      if (ch === '*' || ch === '+' || ch === '?') {
        consume();
        const typeMap = { '*': 'star', '+': 'plus', '?': 'optional' };
        node = { type: typeMap[ch], child: node };

        const next = peek();
        if (next === '*' || next === '+' || next === '?') {
          throw new SyntaxError(
            `Repeated quantifier '${next}' at index ${pos} must be parenthesized in "${pattern}".`
          );
        }
      }

      return node;
    };

    const parseAtom = () => {
      const ch = peek();
      if (ch === null) {
        throw new SyntaxError(`Unexpected end of pattern "${pattern}".`);
      }

      if (ch === '*' || ch === '+' || ch === '?') {
        throw new SyntaxError(`Quantifier '${ch}' missing operand at index ${pos} in "${pattern}".`);
      }

      if (ch === '(') {
        consume(); // '('
        if (peek() === ')') {
          consume(); // ')'
          return { type: 'epsilon' };
        }
        const inner = parseExpr();
        if (peek() !== ')') {
          throw new SyntaxError(`Unclosed '(' group in pattern "${pattern}".`);
        }
        consume(); // ')'
        return inner;
      }

      if (ch === ')') {
        throw new SyntaxError(`Unmatched ')' at index ${pos} in pattern "${pattern}".`);
      }

      if (ch === '[') {
        return parseCharClass();
      }

      if (ch === '\\') {
        consume();
        if (pos >= pattern.length) {
          throw new SyntaxError(`Trailing escape '\\' at end of pattern "${pattern}".`);
        }
        const escaped = consume();
        if (escaped === 'e') {
          return { type: 'epsilon' };
        }
        return { type: 'literal', value: escaped };
      }

      consume();
      if (ch === EPSILON) {
        return { type: 'epsilon' };
      }
      return { type: 'literal', value: ch };
    };

    const parseCharClass = () => {
      const startPos = pos;
      consume(); // '['
      const chars = [];

      if (peek() === '^') {
        throw new SyntaxError(`Negated character classes [^...] are not supported at index ${startPos}.`);
      }

      while (pos < pattern.length && peek() !== ']') {
        let firstChar = consume();
        if (firstChar === '\\') {
          if (pos >= pattern.length) {
            throw new SyntaxError(`Unclosed escape inside character class at index ${startPos}.`);
          }
          firstChar = consume();
        }

        if (peek() === '-' && pos + 1 < pattern.length && pattern[pos + 1] !== ']') {
          consume(); // '-'
          let endChar = consume();
          if (endChar === '\\') {
            if (pos >= pattern.length) {
              throw new SyntaxError(`Unclosed escape inside range at index ${startPos}.`);
            }
            endChar = consume();
          }
          const startCode = firstChar.charCodeAt(0);
          const endCode = endChar.charCodeAt(0);
          if (startCode > endCode) {
            throw new SyntaxError(`Invalid character range '${firstChar}-${endChar}' in "${pattern}".`);
          }
          for (let code = startCode; code <= endCode; code += 1) {
            chars.push(String.fromCharCode(code));
          }
        } else {
          chars.push(firstChar);
        }
      }

      if (peek() !== ']') {
        throw new SyntaxError(`Unclosed character class '[' at index ${startPos} in "${pattern}".`);
      }
      consume(); // ']'

      const unique = [...new Set(chars)];
      if (unique.length === 0) {
        throw new SyntaxError(`Empty character class '[]' at index ${startPos} in "${pattern}".`);
      }

      return unique
        .map((c) => ({ type: 'literal', value: c }))
        .reduce((left, right) => ({ type: 'alternation', left, right }));
    };

    const ast = parseExpr();
    if (pos < pattern.length) {
      throw new SyntaxError(`Unexpected character '${peek()}' at index ${pos} in "${pattern}".`);
    }
    return ast;
  }

  /* ------------------------------------------------------------------
   * Internal: Thompson's Construction (AST -> Epsilon-NFA)
   * ------------------------------------------------------------------ */

  _buildThompsonNFA(ast) {
    let nextStateNum = 0;
    const statesMap = new Map();
    const transitions = [];
    const outgoing = new Map();

    const createState = () => {
      const id = `q${nextStateNum++}`;
      statesMap.set(id, { id, isStart: false, isAccept: false });
      outgoing.set(id, []);
      return id;
    };

    const addTransition = (from, symbol, to) => {
      const edge = { from, symbol, to, isEpsilon: symbol === EPSILON };
      transitions.push(edge);
      outgoing.get(from).push(edge);
    };

    const compileNode = (node) => {
      switch (node.type) {
        case 'epsilon': {
          const start = createState();
          const accept = createState();
          addTransition(start, EPSILON, accept);
          return { start, accept };
        }
        case 'literal': {
          const start = createState();
          const accept = createState();
          addTransition(start, node.value, accept);
          return { start, accept };
        }
        case 'concat': {
          const left = compileNode(node.left);
          const right = compileNode(node.right);
          addTransition(left.accept, EPSILON, right.start);
          return { start: left.start, accept: right.accept };
        }
        case 'alternation': {
          const start = createState();
          const accept = createState();
          const left = compileNode(node.left);
          const right = compileNode(node.right);
          addTransition(start, EPSILON, left.start);
          addTransition(start, EPSILON, right.start);
          addTransition(left.accept, EPSILON, accept);
          addTransition(right.accept, EPSILON, accept);
          return { start, accept };
        }
        case 'star': {
          const start = createState();
          const accept = createState();
          const inner = compileNode(node.child);
          addTransition(start, EPSILON, inner.start);
          addTransition(start, EPSILON, accept);
          addTransition(inner.accept, EPSILON, inner.start);
          addTransition(inner.accept, EPSILON, accept);
          return { start, accept };
        }
        case 'plus': {
          const start = createState();
          const accept = createState();
          const inner = compileNode(node.child);
          addTransition(start, EPSILON, inner.start);
          addTransition(inner.accept, EPSILON, inner.start);
          addTransition(inner.accept, EPSILON, accept);
          return { start, accept };
        }
        case 'optional': {
          const start = createState();
          const accept = createState();
          const inner = compileNode(node.child);
          addTransition(start, EPSILON, inner.start);
          addTransition(start, EPSILON, accept);
          addTransition(inner.accept, EPSILON, accept);
          return { start, accept };
        }
        default:
          throw new Error(`Unsupported AST node type: ${node.type}`);
      }
    };

    const fragment = compileNode(ast);
    statesMap.get(fragment.start).isStart = true;
    statesMap.get(fragment.accept).isAccept = true;

    return {
      startState: fragment.start,
      acceptState: fragment.accept,
      states: Array.from(statesMap.values()),
      transitions,
      outgoing
    };
  }

  _extractAlphabet(nfa) {
    const symbols = new Set();
    for (const edge of nfa.transitions) {
      if (!edge.isEpsilon) {
        symbols.add(edge.symbol);
      }
    }
    return Array.from(symbols).sort();
  }

  _sortNfaStateIds(ids) {
    return Array.from(ids).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  }

  _computeEpsilonClosure(nfa, stateIds) {
    const visited = new Set(stateIds);
    const queue = Array.from(visited);

    while (queue.length > 0) {
      const current = queue.shift();
      const edges = nfa.outgoing.get(current) || [];
      for (const edge of edges) {
        if (edge.isEpsilon && !visited.has(edge.to)) {
          visited.add(edge.to);
          queue.push(edge.to);
        }
      }
    }

    return this._sortNfaStateIds(visited);
  }

  _computeMove(nfa, stateIds, symbol) {
    const targets = new Set();
    for (const id of stateIds) {
      const edges = nfa.outgoing.get(id) || [];
      for (const edge of edges) {
        if (!edge.isEpsilon && edge.symbol === symbol) {
          targets.add(edge.to);
        }
      }
    }
    return this._sortNfaStateIds(targets);
  }

  /* ------------------------------------------------------------------
   * Internal: Powerset Subset Construction (NFA -> DFA)
   * ------------------------------------------------------------------ */

  _buildPowersetDFA(nfa, alphabet) {
    const startClosure = this._computeEpsilonClosure(nfa, [nfa.startState]);
    const keyOf = (arr) => arr.join(',');

    let dfaCounter = 0;
    const keyToDfa = new Map();
    const stateMap = new Map();
    const states = [];
    const queue = [];

    const registerState = (nfaStates, isStart = false) => {
      const key = keyOf(nfaStates);
      if (keyToDfa.has(key)) {
        return keyToDfa.get(key);
      }
      const id = `D${dfaCounter++}`;
      const isAccepting = nfaStates.includes(nfa.acceptState);
      const stateObj = {
        id,
        nfaKey: key,
        nfaStates: [...nfaStates],
        isStart,
        isAccepting,
        transitions: {}
      };
      keyToDfa.set(key, stateObj);
      stateMap.set(id, stateObj);
      states.push(stateObj);
      queue.push(stateObj);
      return stateObj;
    };

    const startDfa = registerState(startClosure, true);

    while (queue.length > 0) {
      const current = queue.shift();

      for (const symbol of alphabet) {
        const moved = this._computeMove(nfa, current.nfaStates, symbol);
        if (moved.length === 0) {
          current.transitions[symbol] = null;
          continue;
        }
        const closure = this._computeEpsilonClosure(nfa, moved);
        const target = registerState(closure, false);
        current.transitions[symbol] = target.id;
      }
    }

    const acceptingStates = states.filter((s) => s.isAccepting).map((s) => s.id);

    return {
      startState: startDfa.id,
      acceptingStates,
      states,
      stateMap
    };
  }

  _ensureCompiled() {
    if (!this.dfa || !this.nfa) {
      throw new Error('No regex compiled yet. Call compileRegex(pattern) first.');
    }
  }
}

/* --------------------------------------------------------------------
 * Visualizer Formatting & Graph Layout Helpers
 * -------------------------------------------------------------------- */

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatEdgeSymbols(symbols) {
  const unique = [...new Set(symbols)];
  if (unique.length <= 4) {
    return unique.join(', ');
  }

  // Collapse contiguous ASCII alphanumeric runs like 0,1,2,...,9 -> 0-9
  const sorted = [...unique].sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0));
  const ranges = [];
  let runStart = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i <= sorted.length; i += 1) {
    const curr = sorted[i];
    const isContiguous =
      curr !== undefined &&
      curr.charCodeAt(0) === prev.charCodeAt(0) + 1 &&
      /[a-zA-Z0-9]/.test(prev) &&
      /[a-zA-Z0-9]/.test(curr);

    if (isContiguous) {
      prev = curr;
      continue;
    }

    if (runStart === prev) {
      ranges.push(runStart);
    } else if (prev.charCodeAt(0) - runStart.charCodeAt(0) === 1) {
      ranges.push(runStart, prev);
    } else {
      ranges.push(`${runStart}-${prev}`);
    }
    runStart = curr;
    prev = curr;
  }

  return ranges.join(', ');
}

function computeGraphLayout(nodes, edges, startId) {
  const layers = new Map();
  const visited = new Set([startId]);
  const queue = [{ id: startId, depth: 0 }];
  layers.set(startId, 0);

  const adj = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (adj.has(e.from)) adj.get(e.from).push(e.to);
  }

  while (queue.length > 0) {
    const { id, depth } = queue.shift();
    for (const nextId of adj.get(id) || []) {
      if (!visited.has(nextId)) {
        visited.add(nextId);
        layers.set(nextId, depth + 1);
        queue.push({ id: nextId, depth: depth + 1 });
      }
    }
  }

  for (const n of nodes) {
    if (!layers.has(n.id)) layers.set(n.id, 0);
  }

  const buckets = new Map();
  for (const n of nodes) {
    const d = layers.get(n.id);
    if (!buckets.has(d)) buckets.set(d, []);
    buckets.get(d).push(n.id);
  }

  const colSpacing = 152;
  const rowSpacing = 112;
  const padX = 94;
  const padY = 84;

  const maxRows = Math.max(1, ...Array.from(buckets.values()).map((b) => b.length));
  const maxCols = Math.max(1, buckets.size);
  const width = Math.max(680, padX * 2 + (maxCols - 1) * colSpacing + 72);
  const height = Math.max(310, padY * 2 + (maxRows - 1) * rowSpacing);

  const positions = new Map();
  const sortedDepths = Array.from(buckets.keys()).sort((a, b) => a - b);

  for (const depth of sortedDepths) {
    const col = buckets.get(depth);
    const totalColHeight = (col.length - 1) * rowSpacing;
    const startY = height / 2 - totalColHeight / 2;
    col.forEach((id, idx) => {
      positions.set(id, {
        x: padX + depth * colSpacing,
        y: startY + idx * rowSpacing
      });
    });
  }

      finalState: this.currentDfaState,
      activeNfaStates: [...this.currentNfaStates],
      isAcceptingState: accepted,
      endedInDeadState: !this.alive,
      rejectedAt,
      steps: this.steps.map((s) => ({ ...s }))
    };
  }

  /**
   * Returns deterministic DFA and Thompson NFA transition tables.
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
   * Returns a snapshot of the current debugger cursor and active state sets.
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
 * 1. Recursive-Descent Regular Expression Parser -> AST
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
        throw new SyntaxError(`Nested quantifier '${peek()}' at index ${cursor} requires parentheses.`);
      }
    }

    return node;
  }

  function parseAtom() {
    const ch = peek();

    if (ch === '(') {
      const openPos = cursor;
      consume();
      const inner = parseExpression();
      if (peek() !== ')') {
        throw new SyntaxError(`Unclosed '(' opened at index ${openPos}.`);
      }
      consume();
      return inner;
    }

    if (ch === '[') {
      return parseCharClassAtom();
    }

    if (ch === '\\') {
      const escPos = cursor;
      consume();
      const next = peek();
      if (next === null) {
        throw new SyntaxError(`Trailing escape '\\' at index ${escPos}.`);
      }
      consume();
      if (next === 'e') {
        return { type: 'epsilon' };
      }
      return { type: 'literal', value: next };
    }

    if (ch === '.') {
      consume();
      return { type: 'wildcard' };
    }

    if (ch === EPSILON) {
      consume();
      return { type: 'epsilon' };
    }

    if (ch === ')' || ch === '|') {
      throw new SyntaxError(`Unexpected token '${ch}' at index ${cursor}.`);
    }

    consume();
    return { type: 'literal', value: ch };
  }

  function parseCharClassAtom() {
    const startPos = cursor;
    consume(); // '['

    if (peek() === '^') {
      throw new SyntaxError(`Negated character class '[^...]' is not supported at index ${startPos}.`);
    }

    const chars = [];
    while (peek() !== null && peek() !== ']') {
      let current;
      if (peek() === '\\') {
        consume();
        if (peek() === null) {
          throw new SyntaxError(`Unclosed escape inside character class at index ${startPos}.`);
        }
        current = consume();
      } else {
        current = consume();
      }

      if (peek() === '-' && cursor + 1 < pattern.length && pattern[cursor + 1] !== ']') {
        consume(); // '-'
        let rangeEnd;
        if (peek() === '\\') {
          consume();
          if (peek() === null) {
            throw new SyntaxError(`Unclosed escape in character range at index ${startPos}.`);
          }
          rangeEnd = consume();
        } else {
          rangeEnd = consume();
        }

        const startCode = current.charCodeAt(0);
        const endCode = rangeEnd.charCodeAt(0);
        if (startCode > endCode) {
          throw new SyntaxError(`Invalid character range '${current}-${rangeEnd}' at index ${startPos}.`);
        }
        for (let code = startCode; code <= endCode; code += 1) {
          chars.push(String.fromCharCode(code));
        }
      } else {
        chars.push(current);
      }
    }

    if (peek() !== ']') {
      throw new SyntaxError(`Unclosed character class '[' at index ${startPos}.`);
    }
    consume(); // ']'

    const uniqueChars = [...new Set(chars)];
    if (uniqueChars.length === 0) {
      throw new SyntaxError(`Empty character class '[]' at index ${startPos}.`);
    }

    return uniqueChars
      .map((sym) => ({ type: 'literal', value: sym }))
      .reduce((acc, next) => ({ type: 'union', left: acc, right: next }));
  }

  const ast = parseExpression();
  if (cursor < pattern.length) {
    throw new SyntaxError(`Unexpected character '${pattern[cursor]}' at index ${cursor}.`);
  }
  return ast;
}

/* ============================================================================
 * 2. Thompson's Construction (AST -> NFA with explicit epsilon transitions)
 * ========================================================================== */

function buildThompsonNfa(ast) {
  let nextId = 0;
  const states = [];
  const alphabetSet = new Set();
  let hasWildcard = false;

  function createState() {
    const id = nextId;
    nextId += 1;
    const state = { id, edges: [] };
    states.push(state);
    return id;
  }

  function addEdge(from, to, symbol) {
    states[from].edges.push({ from, to, symbol });
    if (symbol === WILDCARD) {
      hasWildcard = true;
    } else if (symbol !== EPSILON) {
      alphabetSet.add(symbol);
    }
  }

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

      case 'concat': {
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        addEdge(left.accept, right.start, EPSILON);
        return { start: left.start, accept: right.accept };
      }

      case 'union': {
        const start = createState();
        const accept = createState();
        const left = compileNode(node.left);
        const right = compileNode(node.right);
        addEdge(start, left.start, EPSILON);
        addEdge(start, right.start, EPSILON);
        addEdge(left.accept, accept, EPSILON);
        addEdge(right.accept, accept, EPSILON);
        return { start, accept };
      }

      case 'star': {
        const start = createState();
        const accept = createState();
        const inner = compileNode(node.expr);
        addEdge(start, inner.start, EPSILON);
        addEdge(start, accept, EPSILON);
        addEdge(inner.accept, inner.start, EPSILON);
        addEdge(inner.accept, accept, EPSILON);
        return { start, accept };
      }

      case 'plus': {
        const start = createState();
        const accept = createState();
        const inner = compileNode(node.expr);
        addEdge(start, inner.start, EPSILON);
        addEdge(inner.accept, inner.start, EPSILON);
        addEdge(inner.accept, accept, EPSILON);
        return { start, accept };
      }

      case 'optional': {
        const start = createState();
        const accept = createState();
        const inner = compileNode(node.expr);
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
  const transitions = [];
  for (const state of states) {
    for (const edge of state.edges) {
      transitions.push({ ...edge });
    }
  }

  return {
    startState: fragment.start,
    acceptStates: [fragment.accept],
    alphabet: [...alphabetSet].sort(),
    hasWildcard,
    states,
    transitions
  };
}

/* ============================================================================
 * 3. Powerset Subset Construction (NFA -> Deterministic Finite Automaton)
 * ========================================================================== */

function epsilonClosure(nfa, seedStates) {
  const closure = new Set(seedStates);
  const stack = [...seedStates];
  const epsilonEdges = [];

  while (stack.length > 0) {
    const stateId = stack.pop();
    for (const edge of nfa.states[stateId].edges) {
      if (edge.symbol === EPSILON) {
        epsilonEdges.push({ from: edge.from, to: edge.to, symbol: EPSILON });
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

function moveNfa(nfa, stateSet, symbol) {
  const targets = new Set();
  const directEdges = [];

  for (const stateId of stateSet) {
    for (const edge of nfa.states[stateId].edges) {
      const matchesSymbol =
        edge.symbol === symbol ||
        (symbol !== WILDCARD && edge.symbol === WILDCARD);
      if (matchesSymbol) {
        targets.add(edge.to);
        directEdges.push({ from: edge.from, to: edge.to, symbol: edge.symbol });
      }
    }
  }

  return {
    states: [...targets].sort((a, b) => a - b),
    directEdges
  };
}

function stepNfaStates(nfa, currentStates, char) {
  if (!currentStates.length) {
    return { nextStates: [], directEdges: [], epsilonEdges: [] };
  }
  const moved = moveNfa(nfa, currentStates, char);
  const closed = epsilonClosure(nfa, moved.states);
  return {
    nextStates: closed.states,
    directEdges: moved.directEdges,
    epsilonEdges: closed.epsilonEdges
  };
}

function subsetConstruction(nfa) {
  const initialClosure = epsilonClosure(nfa, [nfa.startState]).states;
  const queue = [initialClosure];
  const keyToId = new Map();
  const dfaStates = [];
  const stateMap = {};
  const transitions = [];
  const acceptSet = new Set(nfa.acceptStates);

  function registerState(nfaStateList) {
    const key = nfaStateList.join(',');
    if (keyToId.has(key)) {
      return keyToId.get(key);
    }
    const id = `D${dfaStates.length}`;
    keyToId.set(key, id);

    const isStart = dfaStates.length === 0;
    const isAccept = nfaStateList.some((s) => acceptSet.has(s));

    const stateObj = {
      id,
      nfaStates: [...nfaStateList],
      isStart,
      isAccept,
      transitions: {},
      wildcardTarget: null
    };

    dfaStates.push(stateObj);
    stateMap[id] = stateObj;
    if (!isStart) {
      queue.push(nfaStateList);
    }
    return id;
  }

  const startState = registerState(initialClosure);

  let idx = 0;
  while (idx < queue.length) {
    const currentSet = queue[idx];
    idx += 1;
    const fromId = keyToId.get(currentSet.join(','));
    const fromStateObj = stateMap[fromId];

    for (const sym of nfa.alphabet) {
      const moved = moveNfa(nfa, currentSet, sym);
      if (moved.states.length === 0) {
        continue;
      }
      const nextSet = epsilonClosure(nfa, moved.states).states;
      const toId = registerState(nextSet);
      fromStateObj.transitions[sym] = toId;
      transitions.push({ from: fromId, to: toId, symbol: sym });
    }

    if (nfa.hasWildcard) {
      const movedWild = moveNfa(nfa, currentSet, WILDCARD);
      if (movedWild.states.length > 0) {
        const nextSet = epsilonClosure(nfa, movedWild.states).states;
        const toId = registerState(nextSet);
        fromStateObj.wildcardTarget = toId;
        transitions.push({ from: fromId, to: toId, symbol: WILDCARD });
      }
    }
  }

  const acceptStates = dfaStates.filter((s) => s.isAccept).map((s) => s.id);

  return {
    startState,
    acceptStates,
    alphabet: [...nfa.alphabet],
    hasWildcard: nfa.hasWildcard,
    states: dfaStates,
    stateMap,
    transitions
  };
}

/* ============================================================================
 * 4. Interactive Visualizer & Step-by-Step Debugger Controller (Browser DOM)
 * ========================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';

function formatSymbolLabel(symbol) {
  if (symbol === WILDCARD) return '.';
  if (symbol === ' ') return '␣';
  return symbol;
}

function condenseSymbolLabels(symbols) {
  const formatted = [...new Set(symbols.map(formatSymbolLabel))];
  if (formatted.length <= 4) {
    return formatted.join(', ');
  }

  // Condense contiguous single-character ASCII runs like 0..9 or A..Z for clean graph edges.
  const singles = formatted.filter((s) => s.length === 1 && s !== '␣').sort();
  const others = formatted.filter((s) => s.length !== 1 || s === '␣');
  const ranges = [];

  let i = 0;
  while (i < singles.length) {
    const start = singles[i];
    let endIdx = i;
    while (
      endIdx + 1 < singles.length &&
      singles[endIdx + 1].charCodeAt(0) === singles[endIdx].charCodeAt(0) + 1
    ) {
      endIdx += 1;
    }
    if (endIdx - i >= 2) {
      ranges.push(`${start}-${singles[endIdx]}`);
    } else {
      for (let k = i; k <= endIdx; k += 1) {
        ranges.push(singles[k]);
      }
    }
    i = endIdx + 1;
  }

  return [...ranges, ...others].join(', ');
}

function computeLayeredPositions(nodeIds, startId, adjacencyMap) {
  const depthMap = new Map();
  const queue = [startId];
  depthMap.set(startId, 0);

  while (queue.length > 0) {
    const cur = queue.shift();
    const depth = depthMap.get(cur);
    const neighbors = adjacencyMap.get(cur) || [];
    for (const next of neighbors) {
      if (!depthMap.has(next)) {
        depthMap.set(next, depth + 1);
        queue.push(next);
      }
    }
  }

  let maxDepth = 0;
  for (const id of nodeIds) {
    if (!depthMap.has(id)) {
      maxDepth += 1;
      depthMap.set(id, maxDepth);
    } else {
      maxDepth = Math.max(maxDepth, depthMap.get(id));
    }
  }

  const layers = [];
  for (let d = 0; d <= maxDepth; d += 1) {
    layers.push([]);
  }
  for (const id of nodeIds) {
    layers[depthMap.get(id)].push(id);
  }

  const colSpacing = 148;
  const rowSpacing = 112;
  const padX = 96;
  const padY = 82;

  const maxRows = Math.max(1, ...layers.map((l) => l.length));
  const width = Math.max(740, padX * 2 + Math.max(0, layers.length - 1) * colSpacing + 70);
  const height = Math.max(340, padY * 2 + Math.max(0, maxRows - 1) * rowSpacing);

  const positions = new Map();
  layers.forEach((layer, colIdx) => {
    const x = padX + colIdx * colSpacing;
    const totalHeight = (layer.length - 1) * rowSpacing;
    const startY = height / 2 - totalHeight / 2;
    layer.forEach((id, rowIdx) => {
      positions.set(id, { x, y: startY + rowIdx * rowSpacing });
    });
  });


  return { positions, width, height };
}


/**
 * Interactive SVG & DOM Visualizer Controller for finite-automaton.html.
 * Kept isolated behind an explicit mount call so Node.js unit tests stay side-effect free.
 *
 * @param {Document} [doc=document]
 * @returns {CharityMicroloansAutomatonEngine}
 */
export function mountAutomatonVisualizer(doc = document) {
  const engine = new CharityMicroloansAutomatonEngine();

  const els = {
    regexInput: doc.getElementById('regex-input'),
    testInput: doc.getElementById('test-string-input'),
    compileBtn: doc.getElementById('compile-btn'),
    stepBtn: doc.getElementById('step-btn'),
    runBtn: doc.getElementById('run-btn'),
    autoPlayBtn: doc.getElementById('autoplay-btn'),
    resetBtn: doc.getElementById('reset-btn'),
    modeDfaBtn: doc.getElementById('mode-dfa-btn'),
    modeNfaBtn: doc.getElementById('mode-nfa-btn'),
    presetButtons: Array.from(doc.querySelectorAll('[data-preset-regex]')),
    banner: doc.getElementById('outcome-banner'),
    bannerTitle: doc.getElementById('outcome-title'),
    bannerDetail: doc.getElementById('outcome-detail'),
    tapeContainer: doc.getElementById('input-tape'),
    diagramSvg: doc.getElementById('automaton-svg'),
    tableContainer: doc.getElementById('transition-table-wrap'),
    traceLog: doc.getElementById('trace-log'),
    statStates: doc.getElementById('stat-states'),
    statNfaStates: doc.getElementById('stat-nfa-states'),
    statAlphabet: doc.getElementById('stat-alphabet'),
    statActive: doc.getElementById('stat-active')
  };

  let viewMode = 'dfa'; // 'dfa' | 'nfa'
  let lastEdge = null;
  let autoPlayTimer = null;

  const stopAutoPlay = () => {
    if (autoPlayTimer !== null) {
      clearInterval(autoPlayTimer);
      autoPlayTimer = null;
      els.autoPlayBtn.textContent = 'Auto Play';
      els.autoPlayBtn.classList.remove('btn--active');
    }
  };

  const setBanner = (variant, title, detail) => {
    els.banner.className = `outcome-banner outcome-banner--${variant}`;
    els.bannerTitle.textContent = title;
    els.bannerDetail.textContent = detail;
  };

  const renderDiagram = () => {
    const svg = els.diagramSvg;
    if (!engine.dfa || !engine.nfa) {
      svg.innerHTML = '';
      return;
    }

    const table = engine.getTransitionTable();
    let nodes = [];
    const groupedEdges = new Map();
    let startId;
    let activeSet;

    if (viewMode === 'dfa') {
      nodes = table.states.map((s) => ({
        id: s.id,
        label: s.id,
        sublabel: `{${s.nfaStates.join(',')}}`,
        isStart: s.isStart,
        isAccept: s.isAccepting
      }));
      startId = table.startState;
      activeSet = new Set(engine.currentState ? [engine.currentState] : []);

      for (const state of table.states) {
        for (const [sym, target] of Object.entries(state.transitions)) {
          if (!target) continue;
          const key = `${state.id}->${target}`;
          if (!groupedEdges.has(key)) {
            groupedEdges.set(key, { from: state.id, to: target, symbols: [], isEpsilon: false });
          }
          groupedEdges.get(key).symbols.push(sym);
        }
      }
    } else {
      nodes = table.nfa.states.map((s) => ({
        id: s.id,
        label: s.id,
        sublabel: s.isAccept ? 'accept' : s.isStart ? 'start' : '',
        isStart: s.isStart,
        isAccept: s.isAccept
      }));
      startId = table.nfa.startState;
      activeSet = new Set(engine.activeNfaStates);

      for (const edge of table.nfa.transitions) {
        const key = `${edge.from}->${edge.to}`;
        if (!groupedEdges.has(key)) {
          groupedEdges.set(key, { from: edge.from, to: edge.to, symbols: [], isEpsilon: edge.isEpsilon });
        }
        const entry = groupedEdges.get(key);
        entry.symbols.push(edge.symbol);
        if (edge.isEpsilon) entry.isEpsilon = true;
      }
    }

    const edges = Array.from(groupedEdges.values());
    const { positions, width, height } = computeGraphLayout(nodes, edges, startId);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const defs = `
      <defs>
        <marker id="arrow-default" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor"></path>
        </marker>
        <marker id="arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981"></path>
        </marker>
        <marker id="arrow-epsilon" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#a78bfa"></path>
        </marker>
      </defs>
    `;

    const edgeSet = new Set(edges.map((e) => `${e.from}->${e.to}`));
    const nodeRadius = viewMode === 'dfa' ? 26 : 22;

    const edgeMarkup = edges
      .map((edge) => {
        const p1 = positions.get(edge.from);
        const p2 = positions.get(edge.to);
        const label = formatEdgeSymbols(edge.symbols);
        const isActiveEdge =
          viewMode === 'dfa' &&
          lastEdge &&
          lastEdge.fromState === edge.from &&
          lastEdge.toState === edge.to;

        const isPureEpsilon = edge.isEpsilon && edge.symbols.every((s) => s === EPSILON);
        const classes = ['transition-edge'];
        if (isPureEpsilon) classes.push('transition-edge--epsilon');
        if (isActiveEdge) classes.push('transition-edge--active');

        const marker = isActiveEdge
          ? 'url(#arrow-active)'
          : isPureEpsilon
            ? 'url(#arrow-epsilon)'
            : 'url(#arrow-default)';

        if (edge.from === edge.to) {
          const lx = p1.x;
          const ly = p1.y - nodeRadius;
          const pathD = `M ${lx - 10} ${ly - 2} C ${lx - 26} ${ly - 52}, ${lx + 26} ${ly - 52}, ${lx + 10} ${ly - 2}`;
          return `
            <g class="${classes.join(' ')}">
              <path d="${pathD}" marker-end="${marker}" />
              <text class="transition-label" x="${lx}" y="${ly - 44}">${escapeHtml(label)}</text>
            </g>
          `;
        }


function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function initAutomatonVisualizer(root) {
  const engine = new CharityMicroloansAutomatonEngine();

  const regexInput = root.querySelector('#regex-input');
  const testInput = root.querySelector('#test-string-input');
  const presetSelect = root.querySelector('#preset-select');

  const btnCompile = root.querySelector('#btn-compile');
  const btnStep = root.querySelector('#btn-step');
  const btnAutoStep = root.querySelector('#btn-auto-step');
  const btnSimulate = root.querySelector('#btn-simulate');
  const btnReset = root.querySelector('#btn-reset');
  const btnViewDfa = root.querySelector('#btn-view-dfa');
  const btnViewNfa = root.querySelector('#btn-view-nfa');

  const activeStateBadge = root.querySelector('#active-state-badge');
  const stepCounterBadge = root.querySelector('#step-counter-badge');
  const stateCountBadge = root.querySelector('#state-count-badge');
  const alphabetBadge = root.querySelector('#alphabet-badge');

  const characterTape = root.querySelector('#character-tape');
  const outcomeBanner = root.querySelector('#outcome-banner');
  const svgEl = root.querySelector('#automaton-svg');
  const tableHead = root.querySelector('#transition-table-head');
  const tableBody = root.querySelector('#transition-table-body');
  const traceLog = root.querySelector('#trace-log');

  let viewMode = 'dfa';
  let autoTimer = null;
  let compileError = null;
  let lastStep = null;

  for (const preset of PRESET_EXAMPLES) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.label;
    presetSelect.appendChild(opt);
  }

  function stopAutoStep() {
    if (autoTimer !== null) {
      clearInterval(autoTimer);
      autoTimer = null;
      btnAutoStep.textContent = 'Auto-Step';
      btnAutoStep.classList.remove('active');
    }
  }

  function getCandidateString() {
    return testInput.value;
  }

  function renderBanner() {
    if (compileError) {
      outcomeBanner.className = 'outcome-banner outcome-banner--rejected';
      outcomeBanner.textContent = `COMPILE ERROR // ${compileError}`;
      return;
    }

    const candidate = getCandidateString();
    const snap = engine.getSnapshot();
    const done = snap.stepIndex >= candidate.length;

    if (!snap.alive) {
      const failPos = Math.max(0, snap.stepIndex - 1);
      outcomeBanner.className = 'outcome-banner outcome-banner--rejected';
      outcomeBanner.textContent =
        `REJECTED // Entered Dead Trap State (∅) at index ${failPos} on '${snap.consumed.slice(-1)}' — consumed "${snap.consumed}"`;
      return;
    }

    if (done) {
      if (snap.isAccepting) {
        const displayStr = candidate.length === 0 ? 'ε (empty string)' : `"${candidate}"`;
        outcomeBanner.className = 'outcome-banner outcome-banner--accepted';
        outcomeBanner.textContent =
          `ACCEPTED // Input ${displayStr} matched in accepting state ${snap.currentDfaState} (NFA: {${snap.currentNfaStates.map((id) => `q${id}`).join(', ')}})`;
      } else {
        const displayStr = candidate.length === 0 ? 'ε (empty string)' : `"${candidate}"`;
        outcomeBanner.className = 'outcome-banner outcome-banner--rejected';
        outcomeBanner.textContent =
          `REJECTED // Input ${displayStr} halted in non-accepting state ${snap.currentDfaState}`;
      }
      return;
    }

    if (snap.stepIndex === 0) {
      outcomeBanner.className = 'outcome-banner outcome-banner--idle';
      outcomeBanner.textContent =
        `READY // Start state ${snap.currentDfaState} (NFA ε-closure: {${snap.currentNfaStates.map((id) => `q${id}`).join(', ')}}) — click "Step Char →" or "Simulate Full"`;
      return;
    }

    const nextCh = candidate[snap.stepIndex];
    outcomeBanner.className = 'outcome-banner outcome-banner--running';
    outcomeBanner.textContent =
      `STEPPING (${snap.stepIndex}/${candidate.length}) // At ${snap.currentDfaState}${snap.isAccepting ? ' (accepting)' : ''} — next symbol '${nextCh}'`;
  }

  function renderTelemetry() {
    if (compileError) {
      activeStateBadge.textContent = 'ERR';
      stepCounterBadge.textContent = '—';
      stateCountBadge.textContent = '—';
      alphabetBadge.textContent = '—';
      return;
    }

    const snap = engine.getSnapshot();
    const candidate = getCandidateString();

    if (viewMode === 'dfa') {
      activeStateBadge.textContent = snap.currentDfaState ?? '∅ (DEAD)';
    } else {
      activeStateBadge.textContent =
        snap.currentNfaStates.length > 0
          ? `{${snap.currentNfaStates.map((id) => `q${id}`).join(',')}}`
          : '∅';
    }

    stepCounterBadge.textContent = `${snap.stepIndex} / ${candidate.length}`;
    stateCountBadge.textContent = `${engine.dfa.states.length} / ${engine.nfa.states.length}`;

    const alphaParts = engine.dfa.alphabet.map(formatSymbolLabel);
    if (engine.dfa.hasWildcard) alphaParts.push('.');
    alphabetBadge.textContent = alphaParts.length > 0 ? `{${alphaParts.join(', ')}}` : '{ε}';
  }

  function renderTape() {
    const candidate = getCandidateString();
    const snap = engine.getSnapshot();
    characterTape.replaceChildren();

    if (candidate.length === 0) {
      const emptyCell = document.createElement('span');
      emptyCell.className = 'tape-cell tape-cell--empty';
      emptyCell.textContent = 'ε (empty candidate string)';
      characterTape.appendChild(emptyCell);
      return;
    }

    for (let i = 0; i < candidate.length; i += 1) {
      const cell = document.createElement('span');
      cell.className = 'tape-cell';
      cell.textContent = candidate[i] === ' ' ? '␣' : candidate[i];

      if (i < snap.stepIndex) {
        const stepRec = snap.steps[i];
        cell.classList.add(stepRec && !stepRec.alive ? 'tape-cell--rejected' : 'tape-cell--consumed');
      } else if (i === snap.stepIndex && snap.alive) {
        cell.classList.add('tape-cell--current');
      }
      characterTape.appendChild(cell);
    }
  }

  function renderSvgGraph() {
    svgEl.replaceChildren();
    if (compileError) {
      return;
    }

    const snap = engine.getSnapshot();
    const isDfa = viewMode === 'dfa';

    const nodeIds = isDfa
      ? engine.dfa.states.map((s) => s.id)
      : engine.nfa.states.map((s) => `q${s.id}`);
    const startId = isDfa ? engine.dfa.startState : `q${engine.nfa.startState}`;
    const acceptSet = new Set(
      isDfa ? engine.dfa.acceptStates : engine.nfa.acceptStates.map((id) => `q${id}`)
    );
    const activeSet = new Set(
      isDfa
        ? snap.currentDfaState
          ? [snap.currentDfaState]
          : []
        : snap.currentNfaStates.map((id) => `q${id}`)
    );

    const rawEdges = isDfa
      ? engine.dfa.transitions.map((e) => ({
          from: e.from,
          to: e.to,
          symbol: e.symbol,
          isEpsilon: false
        }))
      : engine.nfa.transitions.map((e) => ({
          from: `q${e.from}`,
          to: `q${e.to}`,
          symbol: e.symbol,
          isEpsilon: e.symbol === EPSILON
        }));

    const adjacencyMap = new Map();
    for (const edge of rawEdges) {
      if (!adjacencyMap.has(edge.from)) {
        adjacencyMap.set(edge.from, []);
      }
      adjacencyMap.get(edge.from).push(edge.to);
    }

    const { positions, width, height } = computeLayeredPositions(nodeIds, startId, adjacencyMap);
    svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);

    // Arrowhead markers
    const defs = createSvgElement('defs');
    const markerSpecs = [
      { id: 'arrow-default', cls: 'marker-default' },
      { id: 'arrow-epsilon', cls: 'marker-epsilon' },
      { id: 'arrow-active', cls: 'marker-active' }
    ];
    for (const spec of markerSpecs) {
      const marker = createSvgElement('marker', {
        id: spec.id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse'
      });
      marker.appendChild(createSvgElement('path', { d: 'M 0 1.5 L 10 5 L 0 8.5 z', class: spec.cls }));
      defs.appendChild(marker);
    }
    svgEl.appendChild(defs);

    // Group edges sharing same (from, to, isEpsilon)
    const groupedMap = new Map();
    for (const edge of rawEdges) {
      const key = `${edge.from}->${edge.to}::${edge.isEpsilon ? 'eps' : 'sym'}`;
      if (!groupedMap.has(key)) {
        groupedMap.set(key, {
          from: edge.from,
          to: edge.to,
          isEpsilon: edge.isEpsilon,
          symbols: []
        });
      }
      groupedMap.get(key).symbols.push(edge.symbol);
    }

    const groupedEdges = [...groupedMap.values()];
    const edgePairCounts = new Set(groupedEdges.map((g) => `${g.from}->${g.to}`));

    const activeEdgePairs = new Set();
    if (lastStep) {
      if (isDfa && lastStep.fromState && lastStep.toState) {
        activeEdgePairs.add(`${lastStep.fromState}->${lastStep.toState}`);
      } else if (!isDfa) {
        for (const e of lastStep.nfaDirectEdges) {
          activeEdgePairs.add(`q${e.from}->q${e.to}`);
        }
        for (const e of lastStep.nfaEpsilonEdges) {
          activeEdgePairs.add(`q${e.from}->q${e.to}`);
        }
      }
    }

    const radius = 26;

    // Start arrow into start node
    const startPos = positions.get(startId);
    if (startPos) {
      svgEl.appendChild(
        createSvgElement('line', {
          x1: startPos.x - radius - 34,
          y1: startPos.y,
          x2: startPos.x - radius - 4,
          y2: startPos.y,
          class: 'start-arrow',
          'marker-end': 'url(#arrow-active)'
        })
      );
    }

    const edgesLayer = createSvgElement('g', { class: 'edges-layer' });
    const nodesLayer = createSvgElement('g', { class: 'nodes-layer' });

    for (const group of groupedEdges) {
      const p1 = positions.get(group.from);
      const p2 = positions.get(group.to);
      if (!p1 || !p2) continue;

      const isActiveEdge = activeEdgePairs.has(`${group.from}->${group.to}`);
      const labelText = group.isEpsilon ? EPSILON : condenseSymbolLabels(group.symbols);
      const markerUrl = isActiveEdge
        ? 'url(#arrow-active)'
        : group.isEpsilon
          ? 'url(#arrow-epsilon)'
          : 'url(#arrow-default)';

      const pathClasses = ['edge-path'];
      if (group.isEpsilon) pathClasses.push('edge-epsilon');
      if (isActiveEdge) pathClasses.push('edge-active');

      let d;
      let labelX;
      let labelY;

      if (group.from === group.to) {
        const sx = p1.x - 10;
        const sy = p1.y - radius;
        const ex = p1.x + 10;
        const ey = p1.y - radius;
        d = `M ${sx} ${sy} C ${p1.x - 30} ${p1.y - radius - 52}, ${p1.x + 30} ${p1.y - radius - 52}, ${ex} ${ey}`;
        labelX = p1.x;
        labelY = p1.y - radius - 44;
      } else {

        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;
        const hasReverse = edgeSet.has(`${edge.to}->${edge.from}`);
        const curveOffset = hasReverse ? 24 : p1.x > p2.x ? 36 : 0;
        const nx = -uy;
        const ny = ux;

        const sx = p1.x + ux * (nodeRadius + 2);
        const sy = p1.y + uy * (nodeRadius + 2);
        const ex = p2.x - ux * (nodeRadius + 6);
        const ey = p2.y - uy * (nodeRadius + 6);

        const nx = -uy;
        const ny = ux;

        const hasReverse = edgePairCounts.has(`${group.to}->${group.from}`);
        const curveOffset = hasReverse ? 24 : group.isEpsilon ? 14 : 0;

        const sx = p1.x + ux * radius;
        const sy = p1.y + uy * radius;
        const ex = p2.x - ux * (radius + 3);
        const ey = p2.y - uy * (radius + 3);


        const cx = (sx + ex) / 2 + nx * curveOffset;
        const cy = (sy + ey) / 2 + ny * curveOffset;


        const pathD = curveOffset === 0
          ? `M ${sx} ${sy} L ${ex} ${ey}`
          : `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`;

        const labelX = (sx + 2 * cx + ex) / 4 + nx * (curveOffset === 0 ? 12 : 10);
        const labelY = (sy + 2 * cy + ey) / 4 + ny * (curveOffset === 0 ? -10 : 10);

        return `
          <g class="${classes.join(' ')}">
            <path d="${pathD}" marker-end="${marker}" />
            <text class="transition-label" x="${labelX}" y="${labelY}">${escapeHtml(label)}</text>
          </g>
        `;
      })
      .join('');

    const startPos = positions.get(startId);
    const startArrow = startPos
      ? `<line class="start-pointer" x1="${startPos.x - nodeRadius - 34}" y1="${startPos.y}" x2="${startPos.x - nodeRadius - 5}" y2="${startPos.y}" marker-end="url(#arrow-default)" />`
      : '';

    const nodeMarkup = nodes
      .map((node) => {
        const pos = positions.get(node.id);
        const isActive = activeSet.has(node.id);
        const classes = ['state-node'];
        if (node.isStart) classes.push('state-node--start');
        if (node.isAccept) classes.push('state-node--accept');
        if (isActive) classes.push('state-node--active');
        if (isActive && engine.isDead) classes.push('state-node--dead');

        return `
          <g class="${classes.join(' ')}" transform="translate(${pos.x}, ${pos.y})">
            ${isActive ? `<circle class="state-pulse-ring" r="${nodeRadius + 7}" />` : ''}
            <circle class="state-circle" r="${nodeRadius}" />
            ${node.isAccept ? `<circle class="state-accept-ring" r="${nodeRadius - 5}" />` : ''}
            <text class="state-label" dy="0.35em">${escapeHtml(node.label)}</text>
            ${node.sublabel ? `<text class="state-sublabel" y="${nodeRadius + 15}">${escapeHtml(node.sublabel)}</text>` : ''}
          </g>
        `;
      })
      .join('');

    svg.innerHTML = `${defs}${startArrow}${edgeMarkup}${nodeMarkup}`;
  };

  const renderTape = () => {
    const str = els.testInput.value;
    if (str.length === 0) {
      els.tapeContainer.innerHTML = '<span class="tape-empty">ε (empty string)</span>';
      return;
    }

    const chars = Array.from(str);
    els.tapeContainer.innerHTML = chars
      .map((ch, idx) => {
        const stepRecord = engine.trace[idx];
        let cls = 'tape-cell';
        if (stepRecord) {
          cls += stepRecord.valid ? ' tape-cell--consumed' : ' tape-cell--failed';
        } else if (idx === engine.stepIndex && !engine.isDead) {
          cls += ' tape-cell--next';
        }
        return `<span class="${cls}" title="Index ${idx}">${escapeHtml(ch === ' ' ? '␣' : ch)}</span>`;
      })
      .join('');
  };

  const renderTransitionTable = () => {
    if (!engine.dfa) return;
    const table = engine.getTransitionTable();
    const alpha = table.alphabet;

    const headCells = [
      '<th>DFA State</th>',
      '<th>NFA Subset</th>',
      ...alpha.map((sym) => `<th><code>${escapeHtml(sym)}</code></th>`)
    ].join('');

    const bodyRows = table.states
      .map((state) => {
        const isActive = engine.currentState === state.id;
        const badges = [];
        if (state.isStart) badges.push('<span class="state-tag state-tag--start">START</span>');
        if (state.isAccepting) badges.push('<span class="state-tag state-tag--accept">ACCEPT</span>');

        const transitions = alpha
          .map((sym) => {
            const target = state.transitions[sym];
            const isHighlighted =
              lastEdge &&
              lastEdge.fromState === state.id &&
              lastEdge.char === sym;
            return `<td class="${isHighlighted ? 'cell-active' : ''}">${target ? `<code>${escapeHtml(target)}</code>` : '<span class="cell-dead">∅</span>'}</td>`;
          })
          .join('');

        return `
          <tr class="${isActive ? 'row-active' : ''}">
            <td><strong>${escapeHtml(state.id)}</strong> ${badges.join(' ')}</td>
            <td><code>{${escapeHtml(state.nfaStates.join(', '))}}</code></td>
            ${transitions}
          </tr>
        `;
      })
      .join('');

    els.tableContainer.innerHTML = `
      <table class="transition-table">
        <thead><tr>${headCells}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    `;
  };

  const renderTraceAndStats = () => {
    if (!engine.dfa) return;
    els.statStates.textContent = String(engine.dfa.states.length);
    els.statNfaStates.textContent = String(engine.nfa.states.length);
    els.statAlphabet.textContent = engine.alphabet.length > 0 ? `{${engine.alphabet.join(', ')}}` : '{ε}';
    els.statActive.textContent = engine.isDead ? '∅ (DEAD)' : engine.currentState || '—';

    if (engine.trace.length === 0) {
      els.traceLog.innerHTML = '<div class="trace-empty">Ready at start state. Click <strong>Step Char</strong> or <strong>Simulate All</strong>.</div>';
      return;
    }

    els.traceLog.innerHTML = engine.trace
      .map((step) => {
        const statusCls = step.valid ? 'trace-item--ok' : 'trace-item--fail';
        const target = step.toState || '∅ (REJECTED)';
        return `
          <div class="trace-item ${statusCls}">
            <span class="trace-step">#${step.stepIndex}</span>
            <code>δ(${escapeHtml(step.fromState || '∅')}, '${escapeHtml(step.char)}') → ${escapeHtml(target)}</code>
            <span class="trace-nfa">NFA: {${escapeHtml(step.activeNfaStates.join(', '))}}</span>
          </div>
        `;
      })
      .join('');
  };

  const syncOutcomeBanner = () => {
    const candidate = els.testInput.value;
    const totalChars = Array.from(candidate).length;

    if (engine.isDead) {
      const failed = engine.trace.find((t) => !t.valid);
      setBanner(
        'rejected',
        'REJECTED — Dead / Trap Transition',
        failed
          ? `No valid transition on '${failed.char}' from ${failed.fromState || '∅'} at step ${failed.stepIndex}.`
          : 'Input entered dead state.'
      );
      return;
    }

    if (engine.stepIndex >= totalChars) {
      if (engine.accepted) {
        setBanner(
          'accepted',
          'ACCEPTED — Exact String Match',
          totalChars === 0
            ? `Empty string ε accepted at start state ${engine.currentState}.`
            : `All ${totalChars} symbol(s) consumed; halted in accepting state ${engine.currentState}.`
        );
      } else {
        setBanner(
          'rejected',
          'REJECTED — Non-Accepting Final State',
          `Consumed "${candidate}" and halted in non-accepting state ${engine.currentState}.`
        );
      }
      return;
    }

    setBanner(
      'stepping',
      `STEPPING (${engine.stepIndex}/${totalChars})`,
      `Active DFA state: ${engine.currentState} | NFA closure: {${engine.activeNfaStates.join(', ')}}`
    );
  };

  const refreshAll = () => {
    renderDiagram();
    renderTape();
    renderTransitionTable();
    renderTraceAndStats();
  };

  const handleCompile = () => {
    stopAutoPlay();
    lastEdge = null;
    try {
      engine.compileRegex(els.regexInput.value);
      refreshAll();
      setBanner(
        'stepping',
        'COMPILED — Automaton Ready',
        `Compiled "${engine.pattern}" → ${engine.nfa.states.length} NFA states → ${engine.dfa.states.length} DFA states.`
      );
    } catch (err) {
      setBanner('error', 'REGEX SYNTAX ERROR', err.message);
      els.diagramSvg.innerHTML = '';
      els.tableContainer.innerHTML = '';
    }
  };

  const handleStep = () => {
    const chars = Array.from(els.testInput.value);
    if (!engine.dfa || els.regexInput.value !== engine.pattern) {
      handleCompile();
      if (!engine.dfa) return;
    }
    if (engine.stepIndex >= chars.length) {
      stopAutoPlay();
      syncOutcomeBanner();
      return;
    }
    const ch = chars[engine.stepIndex];
    const step = engine.stepChar(ch);
    lastEdge = step;
    refreshAll();
    syncOutcomeBanner();

    if (engine.stepIndex >= chars.length || engine.isDead) {
      stopAutoPlay();
    }
  };

  const handleSimulateAll = () => {
    stopAutoPlay();
    try {
      engine.compileRegex(els.regexInput.value);
      const result = engine.simulate(els.testInput.value);
      lastEdge = result.steps.length > 0 ? result.steps[result.steps.length - 1] : null;
      refreshAll();
      setBanner(
        result.accepted ? 'accepted' : 'rejected',
        result.accepted ? 'ACCEPTED — Exact String Match' : 'REJECTED — Input Mismatch',
        result.reason
      );
    } catch (err) {
      setBanner('error', 'REGEX SYNTAX ERROR', err.message);
    }
  };

  const handleReset = () => {
    stopAutoPlay();
    lastEdge = null;
    if (!engine.dfa) {
      handleCompile();
      return;
    }
    engine.resetSimulation();
    refreshAll();
    setBanner(
      'stepping',
      'RESET — Ready at Start State',
      `Cursor reset to ${engine.currentState}. Click Step Char to trace input.`
    );
  };

  els.compileBtn.addEventListener('click', handleCompile);
  els.stepBtn.addEventListener('click', handleStep);
  els.runBtn.addEventListener('click', handleSimulateAll);
  els.resetBtn.addEventListener('click', handleReset);

  els.autoPlayBtn.addEventListener('click', () => {
    if (autoPlayTimer !== null) {
      stopAutoPlay();
      return;
    }
    if (!engine.dfa || engine.stepIndex >= Array.from(els.testInput.value).length) {
      handleReset();
    }
    els.autoPlayBtn.textContent = 'Pause';
    els.autoPlayBtn.classList.add('btn--active');
    autoPlayTimer = setInterval(handleStep, 550);
  });

  els.testInput.addEventListener('input', () => {
    handleReset();
  });

  els.modeDfaBtn.addEventListener('click', () => {
    viewMode = 'dfa';
    els.modeDfaBtn.classList.add('toggle-btn--active');
    els.modeNfaBtn.classList.remove('toggle-btn--active');
    renderDiagram();
  });

  els.modeNfaBtn.addEventListener('click', () => {
    viewMode = 'nfa';
    els.modeNfaBtn.classList.add('toggle-btn--active');
    els.modeDfaBtn.classList.remove('toggle-btn--active');
    renderDiagram();
  });

  for (const btn of els.presetButtons) {
    btn.addEventListener('click', () => {
      els.regexInput.value = btn.dataset.presetRegex || '';
      els.testInput.value = btn.dataset.presetTest || '';
      handleCompile();
    });
  }

  // Initial compile on mount
  handleCompile();
  return engine;

        d = `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`;
        labelX = (sx + 2 * cx + ex) / 4 + nx * (curveOffset >= 0 ? 11 : -11);
        labelY = (sy + 2 * cy + ey) / 4 + ny * (curveOffset >= 0 ? 11 : -11);
      }

      edgesLayer.appendChild(
        createSvgElement('path', {
          d,
          class: pathClasses.join(' '),
          'marker-end': markerUrl
        })
      );

      const labelEl = createSvgElement('text', {
        x: labelX,
        y: labelY,
        class: `edge-label${group.isEpsilon ? ' edge-label--epsilon' : ''}${isActiveEdge ? ' edge-label--active' : ''}`,
        'text-anchor': 'middle',
        'dominant-baseline': 'central'
      });
      labelEl.textContent = labelText;
      edgesLayer.appendChild(labelEl);
    }

    for (const id of nodeIds) {
      const pos = positions.get(id);
      if (!pos) continue;

      const isStart = id === startId;
      const isAccept = acceptSet.has(id);
      const isActive = activeSet.has(id);

      const nodeClasses = ['state-node'];
      if (isStart) nodeClasses.push('state-node--start');
      if (isAccept) nodeClasses.push('state-node--accept');
      if (isActive) nodeClasses.push('state-node--active');

      const g = createSvgElement('g', {
        class: nodeClasses.join(' '),
        transform: `translate(${pos.x}, ${pos.y})`
      });

      if (isActive) {
        g.appendChild(
          createSvgElement('circle', {
            r: radius + 7,
            class: 'state-pulse-ring'
          })
        );
      }

      g.appendChild(
        createSvgElement('circle', {
          r: radius,
          class: 'state-circle'
        })
      );

      if (isAccept) {
        g.appendChild(
          createSvgElement('circle', {
            r: radius - 5,
            class: 'state-accept-ring'
          })
        );
      }

      const text = createSvgElement('text', {
        class: 'state-label',
        'text-anchor': 'middle',
        'dominant-baseline': 'central'
      });
      text.textContent = id;
      g.appendChild(text);

      nodesLayer.appendChild(g);
    }

    svgEl.appendChild(edgesLayer);
    svgEl.appendChild(nodesLayer);
  }

  function renderTransitionTable() {
    tableHead.replaceChildren();
    tableBody.replaceChildren();

    if (compileError) {
      return;
    }

    const table = engine.getTransitionTable();
    const snap = engine.getSnapshot();

    if (viewMode === 'dfa') {
      const headRow = document.createElement('tr');
      const headers = ['State', 'NFA Subset', ...table.alphabet.map(formatSymbolLabel)];
      if (table.hasWildcard) headers.push('.');

      for (const title of headers) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = title;
        headRow.appendChild(th);
      }
      tableHead.appendChild(headRow);

      for (const row of table.rows) {
        const tr = document.createElement('tr');
        if (row.id === snap.currentDfaState) {
          tr.classList.add('row-active');
        }

        const stateCell = document.createElement('td');
        stateCell.className = 'cell-state';
        const prefix = row.isStart ? '→ ' : '';
        const suffix = row.isAccept ? ' ◎' : '';
        stateCell.textContent = `${prefix}${row.id}${suffix}`;
        tr.appendChild(stateCell);

        const subsetCell = document.createElement('td');
        subsetCell.className = 'cell-subset';
        subsetCell.textContent = row.nfaLabel;
        tr.appendChild(subsetCell);

        for (const sym of table.alphabet) {
          const td = document.createElement('td');
          const target = row.transitions[sym];
          td.textContent = target ?? '∅';
          if (target === null) td.classList.add('cell-trap');
          if (
            lastStep &&
            lastStep.fromState === row.id &&
            lastStep.dfaEdgeSymbol === sym
          ) {
            td.classList.add('cell-fired');
          }
          tr.appendChild(td);
        }

        if (table.hasWildcard) {
          const td = document.createElement('td');
          td.textContent = row.wildcardTarget ?? '∅';
          if (row.wildcardTarget === null) td.classList.add('cell-trap');
          if (
            lastStep &&
            lastStep.fromState === row.id &&
            lastStep.dfaEdgeSymbol === WILDCARD
          ) {
            td.classList.add('cell-fired');
          }
          tr.appendChild(td);
        }

        tableBody.appendChild(tr);
      }
    } else {
      const headRow = document.createElement('tr');
      const headers = ['NFA State', EPSILON, ...table.nfa.alphabet.map(formatSymbolLabel)];
      if (table.nfa.hasWildcard) headers.push('.');

      for (const title of headers) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = title;
        headRow.appendChild(th);
      }
      tableHead.appendChild(headRow);

      const activeNfaSet = new Set(snap.currentNfaStates);
      for (const row of table.nfa.states) {
        const tr = document.createElement('tr');
        if (activeNfaSet.has(row.id)) {
          tr.classList.add('row-active');
        }

        const stateCell = document.createElement('td');
        stateCell.className = 'cell-state';
        const prefix = row.isStart ? '→ ' : '';
        const suffix = row.isAccept ? ' ◎' : '';
        stateCell.textContent = `${prefix}${row.label}${suffix}`;
        tr.appendChild(stateCell);

        const epsCell = document.createElement('td');
        epsCell.textContent =
          row.epsilonTargets.length > 0
            ? `{${row.epsilonTargets.map((id) => `q${id}`).join(',')}}`
            : '∅';
        if (row.epsilonTargets.length === 0) epsCell.classList.add('cell-trap');
        tr.appendChild(epsCell);

        for (const sym of table.nfa.alphabet) {
          const td = document.createElement('td');
          const targets = row.transitions[sym] || [];
          td.textContent =
            targets.length > 0 ? `{${targets.map((id) => `q${id}`).join(',')}}` : '∅';
          if (targets.length === 0) td.classList.add('cell-trap');
          tr.appendChild(td);
        }

        if (table.nfa.hasWildcard) {
          const td = document.createElement('td');
          td.textContent =
            row.wildcardTargets.length > 0
              ? `{${row.wildcardTargets.map((id) => `q${id}`).join(',')}}`
              : '∅';
          if (row.wildcardTargets.length === 0) td.classList.add('cell-trap');
          tr.appendChild(td);
        }

        tableBody.appendChild(tr);
      }
    }
  }

  function renderTraceLog() {
    traceLog.replaceChildren();
    if (compileError) return;

    const snap = engine.getSnapshot();
    if (snap.steps.length === 0) {
      const li = document.createElement('li');
      li.className = 'trace-item trace-item--init';
      li.textContent =
        `[init] Start ${snap.currentDfaState} | NFA ε-closure {${snap.currentNfaStates.map((id) => `q${id}`).join(', ')}}`;
      traceLog.appendChild(li);
      return;
    }

    for (const s of snap.steps) {
      const li = document.createElement('li');
      li.className = `trace-item ${s.alive ? (s.isAccepting ? 'trace-item--accept' : 'trace-item--ok') : 'trace-item--dead'}`;
      const fromLabel = s.fromState ?? '∅';
      const toLabel = s.toState ?? '∅ (DEAD)';
      const nfaLabel =
        s.toNfaStates.length > 0
          ? `{${s.toNfaStates.map((id) => `q${id}`).join(',')}}`
          : '∅';
      li.textContent = `#${s.step} '${s.char}': ${fromLabel} → ${toLabel} | NFA ${nfaLabel}`;
      traceLog.appendChild(li);
    }
  }

  function renderAll() {
    renderTelemetry();
    renderTape();
    renderBanner();
    renderSvgGraph();
    renderTransitionTable();
    renderTraceLog();
  }

  function compileFromInput() {
    stopAutoStep();
    lastStep = null;
    try {
      engine.compileRegex(regexInput.value);
      compileError = null;
    } catch (err) {
      compileError = err.message;
    }
    renderAll();
  }

  function performStep() {
    if (compileError) return false;
    const candidate = getCandidateString();
    const snap = engine.getSnapshot();
    if (snap.stepIndex >= candidate.length) {
      stopAutoStep();
      renderAll();
      return false;
    }
    const nextChar = candidate[snap.stepIndex];
    lastStep = engine.stepChar(nextChar);
    renderAll();
    if (snap.stepIndex + 1 >= candidate.length) {
      stopAutoStep();
    }
    return true;
  }

  btnCompile.addEventListener('click', compileFromInput);
  regexInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') compileFromInput();
  });

  testInput.addEventListener('input', () => {
    stopAutoStep();
    lastStep = null;
    if (!compileError) {
      engine.resetSimulation();
    }
    renderAll();
  });

  btnStep.addEventListener('click', () => {
    stopAutoStep();
    performStep();
  });

  btnAutoStep.addEventListener('click', () => {
    if (autoTimer !== null) {
      stopAutoStep();
      return;
    }
    if (compileError) return;
    const candidate = getCandidateString();
    if (engine.getSnapshot().stepIndex >= candidate.length) {
      lastStep = null;
      engine.resetSimulation();
      renderAll();
    }
    btnAutoStep.textContent = 'Pause';
    btnAutoStep.classList.add('active');
    autoTimer = setInterval(() => {
      const moved = performStep();
      if (!moved) stopAutoStep();
    }, 550);
  });

  btnSimulate.addEventListener('click', () => {
    stopAutoStep();
    if (compileError) return;
    const res = engine.simulate(getCandidateString());
    lastStep = res.steps.length > 0 ? res.steps[res.steps.length - 1] : null;
    renderAll();
  });

  btnReset.addEventListener('click', () => {
    stopAutoStep();
    lastStep = null;
    if (!compileError) {
      engine.resetSimulation();
    }
    renderAll();
  });

  btnViewDfa.addEventListener('click', () => {
    viewMode = 'dfa';
    btnViewDfa.classList.add('active');
    btnViewNfa.classList.remove('active');
    renderAll();
  });

  btnViewNfa.addEventListener('click', () => {
    viewMode = 'nfa';
    btnViewNfa.classList.add('active');
    btnViewDfa.classList.remove('active');
    renderAll();
  });

  presetSelect.addEventListener('change', () => {
    const chosen = PRESET_EXAMPLES.find((p) => p.id === presetSelect.value);
    if (!chosen) return;
    regexInput.value = chosen.pattern;
    testInput.value = chosen.sample;
    compileFromInput();
  });

  // Initialize with first Charity Microloans preset
  const initialPreset = PRESET_EXAMPLES[0];
  presetSelect.value = initialPreset.id;
  regexInput.value = initialPreset.pattern;
  testInput.value = initialPreset.sample;
  compileFromInput();
}

if (typeof document !== 'undefined') {
  const mountNode = document.querySelector('[data-charity-microloans-automaton]');
  if (mountNode) {
    initAutomatonVisualizer(mountNode);
  }

}

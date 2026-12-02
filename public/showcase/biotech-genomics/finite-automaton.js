/**
 * Biotech Genomics - Formal Regex-to-NFA/DFA State Machine Compiler & Visualizer
 * Implements:
 * 1. Formal regular expression tokenizer & Shunting-yard postfix parser
 * 2. Thompson's construction (Regex -> epsilon-NFA with explicit epsilon transitions)
 * 3. Powerset subset construction (epsilon-NFA -> deterministic finite automaton DFA)
 * 4. Character-by-character state transition simulation and interactive SVG diagram rendering
 */

export class BiotechGenomicsAutomatonEngine {
  constructor() {
    this.name = 'BiotechGenomicsAutomatonEngine';
    this.pattern = null;
    this.postfix = [];
    this.alphabet = [];
    this.hasWildcard = false;
    this.nfa = null;
    this.dfa = null;
    this.epsilonClosures = {};

    // Simulation cursor state
    this.currentState = null;
    this.activeNfaStates = [];
    this.isRejected = false;
    this.stepHistory = [];
    this.lastStep = null;
  }

  /**
   * Tokenizes a formal regular expression into structured AST tokens.
   * Supports literals, escapes (\x), character classes ([ACGT], [A-Z]),
   * grouping (), alternation |, concatenation, Kleene star *, plus +, optional ?,
   * wildcard ., and epsilon ε.
   * @param {string} pattern
   * @returns {Array<Object>}
   */
  #tokenize(pattern) {
    if (typeof pattern !== 'string') {
      throw new TypeError('Regex pattern must be a string.');
    }

    const tokens = [];
    let i = 0;

    while (i < pattern.length) {
      const ch = pattern[i];

      if (ch === '\\') {
        if (i + 1 >= pattern.length) {
          throw new SyntaxError('Invalid regex: trailing escape backslash.');
        }
        const escaped = pattern[++i];
        tokens.push({ type: 'LITERAL', value: escaped });
        i++;
        continue;
      }

      if (ch === '[') {
        const expanded = this.#parseCharClass(pattern, i);
        tokens.push(...expanded.tokens);
        i = expanded.nextIndex;
        continue;
      }

      if (ch === '(') {
        tokens.push({ type: 'LPAREN', value: '(' });
      } else if (ch === ')') {
        tokens.push({ type: 'RPAREN', value: ')' });
      } else if (ch === '|') {
        tokens.push({ type: 'UNION', value: '|' });
      } else if (ch === '*') {
        tokens.push({ type: 'STAR', value: '*' });
      } else if (ch === '+') {
        tokens.push({ type: 'PLUS', value: '+' });
      } else if (ch === '?') {
        tokens.push({ type: 'OPT', value: '?' });
      } else if (ch === '.') {
        tokens.push({ type: 'WILDCARD', value: '.' });
      } else if (ch === 'ε') {
        tokens.push({ type: 'EPSILON', value: 'ε' });
      } else {
        tokens.push({ type: 'LITERAL', value: ch });
      }

      i++;
    }

    return tokens;
  }

  /**
   * Expands a bracketed character class like [ACGT] or [A-D] into an alternation group.
   * @param {string} pattern
   * @param {number} startIndex
   * @returns {{ tokens: Array<Object>, nextIndex: number }}
   */
  #parseCharClass(pattern, startIndex) {
    let i = startIndex + 1;
    if (i < pattern.length && pattern[i] === '^') {
      throw new SyntaxError('Negated character classes [^...] are not supported in this formal finite automaton.');
    }

    const chars = [];
    let closed = false;

    while (i < pattern.length) {
      const ch = pattern[i];
      if (ch === ']') {
        closed = true;
        i++;
        break;
      }
      if (ch === '\\') {
        if (i + 1 >= pattern.length) {
          throw new SyntaxError('Invalid regex: trailing backslash inside character class.');
        }
        chars.push(pattern[++i]);
        i++;
        continue;
      }
      // Range A-Z
      if (i + 2 < pattern.length && pattern[i + 1] === '-' && pattern[i + 2] !== ']') {
        const fromCode = ch.charCodeAt(0);
        const toCode = pattern[i + 2].charCodeAt(0);
        if (toCode < fromCode) {
          throw new SyntaxError(`Invalid character range '${ch}-${pattern[i + 2]}' in character class.`);
        }
        for (let code = fromCode; code <= toCode; code++) {
          chars.push(String.fromCharCode(code));
        }
        i += 3;
        continue;
      }
      chars.push(ch);
      i++;
    }

    if (!closed) {
      throw new SyntaxError('Invalid regex: unclosed character class "[".');
    }
    if (chars.length === 0) {
      throw new SyntaxError('Invalid regex: empty character class "[]".');
    }

    const uniqueChars = [...new Set(chars)];
    const tokens = [{ type: 'LPAREN', value: '(' }];
    uniqueChars.forEach((c, idx) => {
      if (idx > 0) {
        tokens.push({ type: 'UNION', value: '|' });
      }
      tokens.push({ type: 'LITERAL', value: c });
    });
    tokens.push({ type: 'RPAREN', value: ')' });

    return { tokens, nextIndex: i };
  }

  /**
   * Validates token grammar and inserts explicit concatenation operators.
   * @param {Array<Object>} rawTokens
   * @returns {Array<Object>}
   */
  #validateAndInsertConcat(rawTokens) {
    if (rawTokens.length === 0) {
      return [{ type: 'EPSILON', value: 'ε' }];
    }

    const isOperandStart = (t) =>
      t.type === 'LITERAL' || t.type === 'WILDCARD' || t.type === 'EPSILON' || t.type === 'LPAREN';
    const isOperandEnd = (t) =>
      t.type === 'LITERAL' ||
      t.type === 'WILDCARD' ||
      t.type === 'EPSILON' ||
      t.type === 'RPAREN' ||
      t.type === 'STAR' ||
      t.type === 'PLUS' ||
      t.type === 'OPT';
    const isUnaryPostfix = (t) => t.type === 'STAR' || t.type === 'PLUS' || t.type === 'OPT';

    // Validate parentheses balance and operator placement
    let depth = 0;
    const normalized = [];

    for (let i = 0; i < rawTokens.length; i++) {
      const curr = rawTokens[i];
      const prev = i > 0 ? rawTokens[i - 1] : null;

      if (curr.type === 'LPAREN') {
        depth++;
      } else if (curr.type === 'RPAREN') {
        depth--;
        if (depth < 0) {
          throw new SyntaxError('Invalid regex: unmatched closing parenthesis ")".');
        }
        if (prev && prev.type === 'LPAREN') {
          // Empty group () represents epsilon
          normalized.push({ type: 'EPSILON', value: 'ε' });
        } else if (prev && prev.type === 'UNION') {
          throw new SyntaxError('Invalid regex: empty alternation branch before ")".');
        }
      } else if (curr.type === 'UNION') {
        if (!prev || prev.type === 'LPAREN' || prev.type === 'UNION') {
          throw new SyntaxError('Invalid regex: missing left operand for "|" alternation.');
        }
        if (i === rawTokens.length - 1) {
          throw new SyntaxError('Invalid regex: missing right operand after "|" alternation.');
        }
      } else if (isUnaryPostfix(curr)) {
        if (!prev || prev.type === 'LPAREN' || prev.type === 'UNION') {
          throw new SyntaxError(`Invalid regex: quantifier "${curr.value}" has no preceding operand.`);
        }
        if (isUnaryPostfix(prev)) {
          throw new SyntaxError(`Invalid regex: consecutive ungrouped quantifiers "${prev.value}${curr.value}". Use parentheses.`);
        }
      }

      normalized.push(curr);
    }

    if (depth !== 0) {
      throw new SyntaxError('Invalid regex: unclosed opening parenthesis "(".');
    }

    const withConcat = [];
    for (let i = 0; i < normalized.length; i++) {
      const curr = normalized[i];
      if (i > 0) {
        const prev = normalized[i - 1];
        if (isOperandEnd(prev) && isOperandStart(curr)) {
          withConcat.push({ type: 'CONCAT', value: '·' });
        }
      }
      withConcat.push(curr);
    }

    return withConcat;
  }

  /**
   * Converts infix token stream with explicit concatenation into postfix (RPN) using Shunting-yard.
   * @param {Array<Object>} tokens
   * @returns {Array<Object>}
   */
  #toPostfix(tokens) {
    const precedence = {
      UNION: 1,
      CONCAT: 2,
      STAR: 3,
      PLUS: 3,
      OPT: 3
    };

    const output = [];
    const opStack = [];

    for (const token of tokens) {
      if (token.type === 'LITERAL' || token.type === 'WILDCARD' || token.type === 'EPSILON') {
        output.push(token);
      } else if (token.type === 'STAR' || token.type === 'PLUS' || token.type === 'OPT') {
        output.push(token);
      } else if (token.type === 'LPAREN') {
        opStack.push(token);
      } else if (token.type === 'RPAREN') {
        while (opStack.length > 0 && opStack[opStack.length - 1].type !== 'LPAREN') {
          output.push(opStack.pop());
        }
        if (opStack.length === 0) {
          throw new SyntaxError('Invalid regex: mismatched parentheses.');
        }
        opStack.pop();
      } else {
        // Binary operators: CONCAT, UNION
        while (
          opStack.length > 0 &&
          opStack[opStack.length - 1].type !== 'LPAREN' &&
          precedence[opStack[opStack.length - 1].type] >= precedence[token.type]
        ) {
          output.push(opStack.pop());
        }
        opStack.push(token);
      }
    }

    while (opStack.length > 0) {
      const top = opStack.pop();
      if (top.type === 'LPAREN' || top.type === 'RPAREN') {
        throw new SyntaxError('Invalid regex: unmatched parenthesis.');
      }
      output.push(top);
    }

    return output;
  }

  /**
   * Constructs an epsilon-NFA from postfix tokens using Thompson's construction.
   * @param {Array<Object>} postfix
   * @returns {Object}
   */
  #buildNFA(postfix) {
    let nextStateId = 0;
    const states = [];
    const transitions = [];
    const alphabetSet = new Set();
    let hasWildcard = false;

    const createState = () => {
      const id = nextStateId++;
      states.push({ id, label: `q${id}` });
      return id;
    };

    const addTransition = (from, to, symbol, isWildcard = false) => {
      const isEpsilon = symbol === null;
      transitions.push({
        from,
        to,
        symbol,
        isEpsilon,
        isWildcard,
        label: isEpsilon ? 'ε' : isWildcard ? '.' : symbol
      });
    };

    const stack = [];

    for (const token of postfix) {
      if (token.type === 'LITERAL') {
        const start = createState();
        const accept = createState();
        addTransition(start, accept, token.value, false);
        alphabetSet.add(token.value);
        stack.push({ start, accept });
      } else if (token.type === 'WILDCARD') {
        const start = createState();
        const accept = createState();
        addTransition(start, accept, '.', true);
        hasWildcard = true;
        stack.push({ start, accept });
      } else if (token.type === 'EPSILON') {
        const start = createState();
        const accept = createState();
        addTransition(start, accept, null, false);
        stack.push({ start, accept });
      } else if (token.type === 'CONCAT') {
        const fragB = stack.pop();
        const fragA = stack.pop();
        if (!fragA || !fragB) {
          throw new SyntaxError('Invalid regex concatenation structure.');
        }
        addTransition(fragA.accept, fragB.start, null, false);
        stack.push({ start: fragA.start, accept: fragB.accept });
      } else if (token.type === 'UNION') {
        const fragB = stack.pop();
        const fragA = stack.pop();
        if (!fragA || !fragB) {
          throw new SyntaxError('Invalid regex alternation structure.');
        }
        const start = createState();
        const accept = createState();
        addTransition(start, fragA.start, null, false);
        addTransition(start, fragB.start, null, false);
        addTransition(fragA.accept, accept, null, false);
        addTransition(fragB.accept, accept, null, false);
        stack.push({ start, accept });
      } else if (token.type === 'STAR') {
        const frag = stack.pop();
        if (!frag) {
          throw new SyntaxError('Invalid regex Kleene star structure.');
        }
        const start = createState();
        const accept = createState();
        addTransition(start, frag.start, null, false);
        addTransition(start, accept, null, false);
        addTransition(frag.accept, frag.start, null, false);
        addTransition(frag.accept, accept, null, false);
        stack.push({ start, accept });
      } else if (token.type === 'PLUS') {
        const frag = stack.pop();
        if (!frag) {
          throw new SyntaxError('Invalid regex plus closure structure.');
        }
        const start = createState();
        const accept = createState();
        addTransition(start, frag.start, null, false);
        addTransition(frag.accept, frag.start, null, false);
        addTransition(frag.accept, accept, null, false);
        stack.push({ start, accept });
      } else if (token.type === 'OPT') {
        const frag = stack.pop();
        if (!frag) {
          throw new SyntaxError('Invalid regex optional quantifier structure.');
        }
        const start = createState();
        const accept = createState();
        addTransition(start, frag.start, null, false);
        addTransition(start, accept, null, false);
        addTransition(frag.accept, accept, null, false);
        stack.push({ start, accept });
      }
    }

    if (stack.length !== 1) {
      throw new SyntaxError('Invalid regex: incomplete expression.');
    }

    const finalFrag = stack[0];
    const adj = new Map();
    for (const s of states) {
      adj.set(s.id, []);
    }
    for (const t of transitions) {
      adj.get(t.from).push(t);
    }

    const alphabet = [...alphabetSet].sort();

    return {
      startState: finalFrag.start,
      acceptState: finalFrag.accept,
      acceptStates: [finalFrag.accept],
      states: states.map((s) => ({
        ...s,
        isStart: s.id === finalFrag.start,
        isAccept: s.id === finalFrag.accept
      })),
      transitions,
      adj,
      alphabet,
      hasWildcard
    };
  }

  /**
   * Computes the epsilon-closure of a set of NFA state IDs.
   * @param {Iterable<number>} stateIds
   * @param {Object} [nfaRef=this.nfa]
   * @returns {Array<number>} Sorted array of reachable NFA state IDs
   */
  epsilonClosure(stateIds, nfaRef = this.nfa) {
    if (!nfaRef) return [];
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
      const outgoing = nfaRef.adj.get(current) || [];
      for (const edge of outgoing) {
        if (edge.isEpsilon && !visited.has(edge.to)) {
          visited.add(edge.to);
          stack.push(edge.to);
        }
      }
    }

    return [...visited].sort((a, b) => a - b);
  }

  /**
   * Computes the NFA states reachable by consuming a single symbol from the given state set.
   * Includes wildcard transitions if present.
   * @param {Iterable<number>} stateIds
   * @param {string} symbol
   * @param {Object} [nfaRef=this.nfa]
   * @returns {Array<number>} Sorted array of target NFA state IDs
   */
  move(stateIds, symbol, nfaRef = this.nfa) {
    if (!nfaRef) return [];
    const reachable = new Set();

    for (const id of stateIds) {
      const outgoing = nfaRef.adj.get(id) || [];
      for (const edge of outgoing) {
        if (!edge.isEpsilon && (edge.symbol === symbol || edge.isWildcard)) {
          reachable.add(edge.to);
        }
      }
    }

    return [...reachable].sort((a, b) => a - b);
  }

  /**
   * Computes NFA states reachable strictly via wildcard (.) edges for symbols not in the explicit alphabet.
   * @param {Iterable<number>} stateIds
   * @param {Object} [nfaRef=this.nfa]
   * @returns {Array<number>}
   */
  #moveWildcardOnly(stateIds, nfaRef = this.nfa) {
    if (!nfaRef) return [];
    const reachable = new Set();

    for (const id of stateIds) {
      const outgoing = nfaRef.adj.get(id) || [];
      for (const edge of outgoing) {
        if (!edge.isEpsilon && edge.isWildcard) {
          reachable.add(edge.to);
        }
      }
    }

    return [...reachable].sort((a, b) => a - b);
  }

  /**
   * Converts the Thompson epsilon-NFA to an equivalent DFA via Powerset Subset Construction.
   * @param {Object} nfa
   * @returns {Object}
   */
  #buildDFA(nfa) {
    const startSubset = this.epsilonClosure([nfa.startState], nfa);
    const subsetKey = (arr) => arr.join(',');

    const dfaStates = [];
    const dfaTransitions = [];
    const statesMap = {};
    const keyToDfaId = new Map();
    const queue = [];

    const getOrCreateDfaState = (subset) => {
      const key = subsetKey(subset);
      if (keyToDfaId.has(key)) {
        return keyToDfaId.get(key);
      }
      const id = `D${dfaStates.length}`;
      const isStart = dfaStates.length === 0;
      const isAccept = subset.includes(nfa.acceptState);
      const stateObj = {
        id,
        label: id,
        nfaStates: subset,
        isStart,
        isAccept,
        transitions: {},
        wildcardTransition: null
      };
      dfaStates.push(stateObj);
      statesMap[id] = stateObj;
      keyToDfaId.set(key, id);
      queue.push(stateObj);
      return id;
    };

    const startStateId = getOrCreateDfaState(startSubset);

    while (queue.length > 0) {
      const currentDfa = queue.shift();

      for (const sym of nfa.alphabet) {
        const moved = this.move(currentDfa.nfaStates, sym, nfa);
        const nextSubset = this.epsilonClosure(moved, nfa);
        if (nextSubset.length > 0) {
          const targetId = getOrCreateDfaState(nextSubset);
          currentDfa.transitions[sym] = targetId;
          dfaTransitions.push({
            from: currentDfa.id,
            to: targetId,
            symbol: sym,
            label: sym,
            isWildcard: false
          });
        } else {
          currentDfa.transitions[sym] = null;
        }
      }

      if (nfa.hasWildcard) {
        const wildMoved = this.#moveWildcardOnly(currentDfa.nfaStates, nfa);
        const wildNextSubset = this.epsilonClosure(wildMoved, nfa);
        if (wildNextSubset.length > 0) {
          const targetId = getOrCreateDfaState(wildNextSubset);
          currentDfa.wildcardTransition = targetId;
          dfaTransitions.push({
            from: currentDfa.id,
            to: targetId,
            symbol: '.',
            label: '* (any)',
            isWildcard: true
          });
        }
      }
    }

    const acceptStates = dfaStates.filter((s) => s.isAccept).map((s) => s.id);

    return {
      startState: startStateId,
      acceptStates,
      states: dfaStates,
      statesMap,
      transitions: dfaTransitions
    };
  }

  /**
   * Compiles a regular expression pattern into Thompson NFA and Powerset DFA representations
   * and resets the simulation state to the start state.
   * @param {string} pattern
   * @returns {Object} Compiled automaton summary
   */
  compileRegex(pattern) {
    const rawTokens = this.#tokenize(pattern);
    const validatedTokens = this.#validateAndInsertConcat(rawTokens);
    const postfix = this.#toPostfix(validatedTokens);
    const nfa = this.#buildNFA(postfix);
    const dfa = this.#buildDFA(nfa);

    const closures = {};
    for (const s of nfa.states) {
      closures[s.id] = this.epsilonClosure([s.id], nfa);
    }

    this.pattern = pattern;
    this.postfix = postfix;
    this.alphabet = [...nfa.alphabet];
    this.hasWildcard = nfa.hasWildcard;
    this.nfa = nfa;
    this.dfa = dfa;
    this.epsilonClosures = closures;

    this.reset();

    return {
      pattern: this.pattern,
      alphabet: [...this.alphabet],
      hasWildcard: this.hasWildcard,
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      nfa: {
        startState: this.nfa.startState,
        acceptState: this.nfa.acceptState,
        states: this.nfa.states.map((s) => ({ ...s })),
        transitions: this.nfa.transitions.map((t) => ({ ...t }))
      },
      dfa: {
        startState: this.dfa.startState,
        acceptStates: [...this.dfa.acceptStates],
        states: this.dfa.states.map((s) => ({
          ...s,
          nfaStates: [...s.nfaStates],
          transitions: { ...s.transitions }
        })),
        transitions: this.dfa.transitions.map((t) => ({ ...t }))
      }
    };
  }

  /**
   * Resets the simulation cursor back to the compiled start state without recompiling.
   */
  reset() {
    if (!this.dfa || !this.nfa) {
      this.currentState = null;
      this.activeNfaStates = [];
      this.isRejected = false;
      this.stepHistory = [];
      this.lastStep = null;
      return;
    }

    this.currentState = this.dfa.startState;
    this.activeNfaStates = [...this.dfa.statesMap[this.dfa.startState].nfaStates];
    this.isRejected = false;
    this.stepHistory = [];
    this.lastStep = null;
  }

  /**
   * Advances the state machine by a single input character.
   * Updates both DFA active state and NFA epsilon-closed active state set.
   * @param {string} char
   * @returns {Object} Step transition telemetry
   */
  stepChar(char) {
    if (!this.dfa || !this.nfa) {
      throw new Error('No regular expression compiled. Call compileRegex(pattern) first.');
    }
    if (typeof char !== 'string' || char.length !== 1) {
      throw new TypeError('stepChar(char) requires a single character string.');
    }

    const stepIndex = this.stepHistory.length;
    const nfaFromStates = [...this.activeNfaStates];

    if (this.isRejected || this.currentState === null) {
      const deadStep = {
        stepIndex,
        char,
        fromState: null,
        toState: null,
        nfaFromStates,
        nfaToStates: [],
        accepted: false,
        rejected: true,
        dead: true
      };
      this.stepHistory.push(deadStep);
      this.lastStep = deadStep;
      return deadStep;
    }

    const fromState = this.currentState;
    const stateObj = this.dfa.statesMap[fromState];

    let nextState = null;
    if (Object.prototype.hasOwnProperty.call(stateObj.transitions, char)) {
      nextState = stateObj.transitions[char];
    } else if (stateObj.wildcardTransition) {
      nextState = stateObj.wildcardTransition;
    }

    const nfaToStates = this.epsilonClosure(this.move(nfaFromStates, char, this.nfa), this.nfa);

    if (nextState === null) {
      this.currentState = null;
      this.activeNfaStates = [];
      this.isRejected = true;

      const failedStep = {
        stepIndex,
        char,
        fromState,
        toState: null,
        nfaFromStates,
        nfaToStates: [],
        accepted: false,
        rejected: true,
        dead: true
      };
      this.stepHistory.push(failedStep);
      this.lastStep = failedStep;
      return failedStep;
    }

    this.currentState = nextState;
    this.activeNfaStates = nfaToStates;
    const targetObj = this.dfa.statesMap[nextState];

    const stepRecord = {
      stepIndex,
      char,
      fromState,
      toState: nextState,
      nfaFromStates,
      nfaToStates,
      accepted: targetObj.isAccept,
      rejected: false,
      dead: false
    };

    this.stepHistory.push(stepRecord);
    this.lastStep = stepRecord;
    return stepRecord;
  }

  /**
   * Simulates an entire candidate string from the start state for exact full-string matching.
   * @param {string} inputString
   * @returns {Object} Full simulation trace and acceptance verdict
   */
  simulate(inputString) {
    if (!this.dfa || !this.nfa) {
      throw new Error('No regular expression compiled. Call compileRegex(pattern) first.');
    }
    if (typeof inputString !== 'string') {
      throw new TypeError('simulate(inputString) requires a string input.');
    }

    this.reset();
    let haltedAt = null;

    for (let idx = 0; idx < inputString.length; idx++) {
      const step = this.stepChar(inputString[idx]);
      if (step.dead && haltedAt === null) {
        haltedAt = idx;
      }
    }

    const finalStateObj = this.currentState ? this.dfa.statesMap[this.currentState] : null;
    const accepted = Boolean(!this.isRejected && finalStateObj && finalStateObj.isAccept);

    return {
      pattern: this.pattern,
      input: inputString,
      accepted,
      finalState: this.currentState,
      finalNfaStates: [...this.activeNfaStates],
      steps: this.stepHistory.map((s) => ({ ...s })),
      haltedAt
    };
  }

  /**
   * Returns the complete DFA & NFA transition table for inspection or visualization.
   * @returns {Object}
   */
  getTransitionTable() {
    if (!this.dfa || !this.nfa) {
      return {
        pattern: null,
        alphabet: [],
        hasWildcard: false,
        startState: null,
        acceptStates: [],
        states: [],
        rows: [],
        nfa: null,
        nfaTransitions: [],
        epsilonClosures: {}
      };
    }

    return {
      pattern: this.pattern,
      alphabet: [...this.alphabet],
      hasWildcard: this.hasWildcard,
      startState: this.dfa.startState,
      acceptStates: [...this.dfa.acceptStates],
      states: this.dfa.states.map((s) => ({
        id: s.id,
        nfaStates: [...s.nfaStates],
        isStart: s.isStart,
        isAccept: s.isAccept,
        transitions: { ...s.transitions },
        wildcardTransition: s.wildcardTransition ?? null
      })),
      rows: this.dfa.states.map((s) => ({
        state: s.id,
        isStart: s.isStart,
        isAccept: s.isAccept,
        nfaSubset: [...s.nfaStates],
        transitions: { ...s.transitions },
        wildcardTransition: s.wildcardTransition ?? null
      })),
      nfa: {
        startState: this.nfa.startState,
        acceptState: this.nfa.acceptState,
        stateCount: this.nfa.states.length,
        states: this.nfa.states.map((s) => ({ ...s })),
        transitions: this.nfa.transitions.map((t) => ({ ...t }))
      },
      nfaTransitions: this.nfa.transitions.map((t) => ({ ...t })),
      epsilonClosures: Object.fromEntries(
        Object.entries(this.epsilonClosures).map(([k, v]) => [k, [...v]])
      )
    };
  }

  /**
   * Returns current snapshot of debugger cursor state.
   * @returns {Object}
   */
  getCurrentState() {
    const isAccepting = Boolean(
      !this.isRejected &&
        this.currentState &&
        this.dfa?.statesMap[this.currentState]?.isAccept
    );
    return {
      pattern: this.pattern,
      currentState: this.currentState,
      activeNfaStates: [...this.activeNfaStates],
      isRejected: this.isRejected,
      isAccepting,
      stepsTaken: this.stepHistory.length,
      lastStep: this.lastStep ? { ...this.lastStep } : null
    };
  }
}

// Browser DOM Controller (guarded so Node unit tests import cleanly)
if (typeof document !== 'undefined') {
  const initAutomatonVisualizer = () => {
    const root = document.querySelector('[data-automaton-lab]');
    if (!root) return;

    const engine = new BiotechGenomicsAutomatonEngine();

    // DOM Elements
    const regexInput = root.querySelector('#regex-input');
    const testStringInput = root.querySelector('#test-string-input');
    const compileBtn = root.querySelector('#compile-btn');
    const stepBtn = root.querySelector('#step-btn');
    const runAllBtn = root.querySelector('#run-all-btn');
    const autoplayBtn = root.querySelector('#autoplay-btn');
    const resetBtn = root.querySelector('#reset-btn');
    const presetButtons = root.querySelectorAll('[data-preset-regex]');
    const viewModeButtons = root.querySelectorAll('[data-view-mode]');

    const outcomeBanner = root.querySelector('#outcome-banner');
    const outcomeIcon = root.querySelector('#outcome-icon');
    const outcomeTitle = root.querySelector('#outcome-title');
    const outcomeDetail = root.querySelector('#outcome-detail');

    const metricDfaStates = root.querySelector('#metric-dfa-states');
    const metricNfaStates = root.querySelector('#metric-nfa-states');
    const metricEpsilonCount = root.querySelector('#metric-epsilon-count');
    const metricActiveState = root.querySelector('#metric-active-state');

    const charTape = root.querySelector('#char-tape');
    const diagramSvg = root.querySelector('#automaton-svg');
    const diagramCaption = root.querySelector('#diagram-caption');
    const transitionTableBody = root.querySelector('#transition-table-body');
    const transitionTableHead = root.querySelector('#transition-table-head');
    const stepLogContainer = root.querySelector('#step-log');
    const inspectorContent = root.querySelector('#node-inspector-content');

    let viewMode = 'dfa'; // 'dfa' | 'nfa'
    let cursorIndex = 0;
    let autoplayTimer = null;
    let selectedNodeId = null;

    function stopAutoplay() {
      if (autoplayTimer !== null) {
        clearInterval(autoplayTimer);
        autoplayTimer = null;
        if (autoplayBtn) autoplayBtn.textContent = '▶ Auto-Step';
      }
    }

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    /**
     * Computes layered coordinates via BFS from start state for clean SVG graph layout.
     */
    function computeGraphLayout(nodes, edges, startId) {
      const adj = new Map(nodes.map((n) => [n.id, []]));
      edges.forEach((e) => {
        if (adj.has(e.from)) adj.get(e.from).push(e.to);
      });

      const layerMap = new Map();
      const queue = [startId];
      layerMap.set(startId, 0);

      while (queue.length > 0) {
        const curr = queue.shift();
        const currLayer = layerMap.get(curr);
        for (const next of adj.get(curr) || []) {
          if (!layerMap.has(next)) {
            layerMap.set(next, currLayer + 1);
            queue.push(next);
          }
        }
      }

      // Assign fallback layer to any disconnected nodes
      let maxLayer = 0;
      for (const l of layerMap.values()) {
        if (l > maxLayer) maxLayer = l;
      }
      nodes.forEach((n) => {
        if (!layerMap.has(n.id)) {
          layerMap.set(n.id, maxLayer + 1);
        }
      });

      const layers = new Map();
      nodes.forEach((n) => {
        const l = layerMap.get(n.id);
        if (!layers.has(l)) layers.set(l, []);
        layers.get(l).push(n);
      });

      const sortedLayerKeys = [...layers.keys()].sort((a, b) => a - b);
      const colSpacing = 155;
      const rowSpacing = 115;
      const padX = 95;
      const padY = 85;

      let maxRows = 1;
      for (const list of layers.values()) {
        if (list.length > maxRows) maxRows = list.length;
      }

      const totalHeight = Math.max(290, (maxRows - 1) * rowSpacing + padY * 2);
      const totalWidth = Math.max(660, (sortedLayerKeys.length - 1) * colSpacing + padX * 2 + 40);
      const positions = new Map();

      sortedLayerKeys.forEach((layerIdx, colIdx) => {
        const list = layers.get(layerIdx);
        const x = padX + colIdx * colSpacing;
        const blockHeight = (list.length - 1) * rowSpacing;
        const startY = (totalHeight - blockHeight) / 2;
        list.forEach((node, rowIdx) => {
          positions.set(node.id, { x, y: startY + rowIdx * rowSpacing });
        });
      });

      return { positions, width: totalWidth, height: totalHeight };
    }

    function renderDiagram() {
      const table = engine.getTransitionTable();
      if (!table.nfa) return;

      const isDfa = viewMode === 'dfa';
      const nodes = isDfa
        ? table.states.map((s) => ({
            id: s.id,
            label: s.id,
            sublabel: `{${s.nfaStates.map((id) => `q${id}`).join(',')}}`,
            isStart: s.isStart,
            isAccept: s.isAccept,
            nfaStates: s.nfaStates
          }))
        : table.nfa.states.map((s) => ({
            id: `q${s.id}`,
            rawId: s.id,
            label: `q${s.id}`,
            sublabel: s.isStart ? 'start' : s.isAccept ? 'accept' : '',
            isStart: s.isStart,
            isAccept: s.isAccept
          }));

      // Aggregate parallel edges between same (from, to) pairs
      const rawEdges = isDfa
        ? engine.dfa.transitions.map((t) => ({
            from: t.from,
            to: t.to,
            label: t.label,
            isEpsilon: false,
            isWildcard: t.isWildcard
          }))
        : table.nfaTransitions.map((t) => ({
            from: `q${t.from}`,
            to: `q${t.to}`,
            label: t.label,
            isEpsilon: t.isEpsilon,
            isWildcard: t.isWildcard
          }));

      const edgeGroups = new Map();
      rawEdges.forEach((e) => {
        const key = `${e.from}->${e.to}`;
        if (!edgeGroups.has(key)) {
          edgeGroups.set(key, { ...e, labels: [e.label] });
        } else {
          const grp = edgeGroups.get(key);
          if (!grp.labels.includes(e.label)) {
            grp.labels.push(e.label);
          }
          grp.label = grp.labels.join(', ');
          grp.isEpsilon = grp.isEpsilon && e.isEpsilon;
        }
      });
      const edges = [...edgeGroups.values()];

      const startId = isDfa ? table.startState : `q${table.nfa.startState}`;
      const { positions, width, height } = computeGraphLayout(nodes, edges, startId);

      diagramSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);

      const nodeRadius = isDfa ? 27 : 22;
      const lastStep = engine.lastStep;
      const activeDfa = engine.currentState;
      const activeNfaSet = new Set(engine.activeNfaStates.map((id) => `q${id}`));

      const svgParts = [
        `<defs>
          <marker id="arrow-default" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#64748b" />
          </marker>
          <marker id="arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#10b981" />
          </marker>
          <marker id="arrow-epsilon" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#38bdf8" />
          </marker>
        </defs>`
      ];

      // Start arrow indicator
      const startPos = positions.get(startId);
      if (startPos) {
        const sx1 = Math.max(12, startPos.x - nodeRadius - 36);
        const sx2 = startPos.x - nodeRadius - 3;
        svgParts.push(
          `<g class="start-pointer">
            <line x1="${sx1}" y1="${startPos.y}" x2="${sx2}" y2="${startPos.y}" stroke="#10b981" stroke-width="2.2" marker-end="url(#arrow-active)" />
            <text x="${sx1}" y="${startPos.y - 8}" class="start-label">START</text>
          </g>`
        );
      }

      // Render edges
      edges.forEach((edge) => {
        const p1 = positions.get(edge.from);
        const p2 = positions.get(edge.to);
        if (!p1 || !p2) return;

        const isTraversed =
          isDfa &&
          lastStep &&
          !lastStep.dead &&
          lastStep.fromState === edge.from &&
          lastStep.toState === edge.to &&
          (edge.labels.includes(lastStep.char) || edge.isWildcard);

        const edgeClass = [
          'transition-edge',
          edge.isEpsilon ? 'edge-epsilon' : '',
          isTraversed ? 'active' : ''
        ]
          .filter(Boolean)
          .join(' ');

        const marker = isTraversed
          ? 'url(#arrow-active)'
          : edge.isEpsilon
            ? 'url(#arrow-epsilon)'
            : 'url(#arrow-default)';

        if (edge.from === edge.to) {
          // Self-loop above node
          const loopR = nodeRadius + 24;
          const xStart = p1.x - 10;
          const yStart = p1.y - nodeRadius + 2;
          const xEnd = p1.x + 10;
          const yEnd = p1.y - nodeRadius + 2;
          const pathD = `M ${xStart} ${yStart} C ${p1.x - 32} ${p1.y - loopR - 22}, ${p1.x + 32} ${p1.y - loopR - 22}, ${xEnd} ${yEnd}`;
          const labelX = p1.x;
          const labelY = p1.y - loopR - 14;

          svgParts.push(
            `<g class="${edgeClass}">
              <path d="${pathD}" class="edge-path" marker-end="${marker}" />
              <rect x="${labelX - 16}" y="${labelY - 11}" width="32" height="17" rx="4" class="edge-label-bg" />
              <text x="${labelX}" y="${labelY + 1}" class="edge-label">${escapeHtml(edge.label)}</text>
            </g>`
          );
          return;
        }

        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy) || 1;
        const hasReverse = edgeGroups.has(`${edge.to}->${edge.from}`);
        const isBackward = p2.x < p1.x;
        const curveOffset = hasReverse ? 28 : isBackward ? 42 : 0;

        const nx = -dy / dist;
        const ny = dx / dist;
        const midX = (p1.x + p2.x) / 2 + nx * curveOffset;
        const midY = (p1.y + p2.y) / 2 + ny * curveOffset;

        // Trim endpoints to circle boundaries along tangent to control point
        const v1x = midX - p1.x;
        const v1y = midY - p1.y;
        const d1 = Math.hypot(v1x, v1y) || 1;
        const sx = p1.x + (v1x / d1) * nodeRadius;
        const sy = p1.y + (v1y / d1) * nodeRadius;

        const v2x = p2.x - midX;
        const v2y = p2.y - midY;
        const d2 = Math.hypot(v2x, v2y) || 1;
        const ex = p2.x - (v2x / d2) * (nodeRadius + 3);
        const ey = p2.y - (v2y / d2) * (nodeRadius + 3);

        const pathD =
          curveOffset === 0
            ? `M ${sx} ${sy} L ${ex} ${ey}`
            : `M ${sx} ${sy} Q ${midX} ${midY} ${ex} ${ey}`;

        // Quadratic midpoint at t=0.5
        const labelX = curveOffset === 0 ? (sx + ex) / 2 : 0.25 * sx + 0.5 * midX + 0.25 * ex;
        const labelY = curveOffset === 0 ? (sy + ey) / 2 - 8 : 0.25 * sy + 0.5 * midY + 0.25 * ey;
        const badgeWidth = Math.max(24, edge.label.length * 8 + 12);

        svgParts.push(
          `<g class="${edgeClass}">
            <path d="${pathD}" class="edge-path" marker-end="${marker}" />
            <rect x="${labelX - badgeWidth / 2}" y="${labelY - 10}" width="${badgeWidth}" height="17" rx="4" class="edge-label-bg" />
            <text x="${labelX}" y="${labelY + 2}" class="edge-label">${escapeHtml(edge.label)}</text>
          </g>`
        );
      });

      // Render nodes
      nodes.forEach((node) => {
        const pos = positions.get(node.id);
        if (!pos) return;

        const isActive = isDfa ? activeDfa === node.id : activeNfaSet.has(node.id);
        const isSelected = selectedNodeId === node.id;
        const isDeadCursor = engine.isRejected && isActive;

        const nodeClasses = [
          'state-node',
          node.isStart ? 'start' : '',
          node.isAccept ? 'accepting' : '',
          isActive ? 'active' : '',
          isSelected ? 'selected' : '',
          isDeadCursor ? 'rejected' : ''
        ]
          .filter(Boolean)
          .join(' ');

        const outerCircle = node.isAccept
          ? `<circle cx="0" cy="0" r="${nodeRadius + 5}" class="state-accept-ring" />`
          : '';

        svgParts.push(
          `<g class="${nodeClasses}" transform="translate(${pos.x}, ${pos.y})" data-node-id="${escapeHtml(node.id)}">
            ${outerCircle}
            <circle cx="0" cy="0" r="${nodeRadius}" class="state-circle" />
            <text x="0" y="${isDfa ? '-1' : '4'}" class="state-label">${escapeHtml(node.label)}</text>
            ${isDfa ? `<text x="0" y="13" class="state-sublabel">${escapeHtml(node.sublabel)}</text>` : ''}
          </g>`
        );
      });

      diagramSvg.innerHTML = svgParts.join('');

      diagramSvg.querySelectorAll('.state-node').forEach((el) => {
        el.addEventListener('click', () => {
          selectedNodeId = el.getAttribute('data-node-id');
          renderNodeInspector();
          renderDiagram();
        });
      });

      if (diagramCaption) {
        diagramCaption.textContent = isDfa
          ? `Powerset DFA (${table.states.length} deterministic states) — click any node to inspect its NFA subset`
          : `Thompson ε-NFA (${table.nfa.stateCount} states, ${table.nfaTransitions.filter((t) => t.isEpsilon).length} ε-transitions)`;
      }
    }

    function renderNodeInspector() {
      if (!inspectorContent) return;
      const table = engine.getTransitionTable();
      if (!table.nfa) {
        inspectorContent.textContent = 'Compile a regex to inspect state subsets and epsilon closures.';
        return;
      }

      if (!selectedNodeId) {
        selectedNodeId = viewMode === 'dfa' ? engine.currentState || table.startState : `q${table.nfa.startState}`;
      }

      if (viewMode === 'dfa') {
        const dfaState = table.states.find((s) => s.id === selectedNodeId) || table.states[0];
        if (!dfaState) return;
        const outgoing = Object.entries(dfaState.transitions)
          .map(([sym, target]) => `${sym} → ${target || '∅ (Reject)'}`)
          .join(' | ');
        inspectorContent.innerHTML = `
          <div><strong>DFA State ${escapeHtml(dfaState.id)}</strong> ${dfaState.isStart ? '(Start)' : ''} ${dfaState.isAccept ? '★ Accepting' : ''}</div>
          <div>NFA Powerset Subset: <code>{${dfaState.nfaStates.map((id) => `q${id}`).join(', ')}}</code></div>
          <div>Transitions: <code>${escapeHtml(outgoing || 'None')}</code></div>
        `;
      } else {
        const numericId = Number(String(selectedNodeId).replace(/^q/, ''));
        const closure = table.epsilonClosures[numericId] || [];
        const edges = table.nfaTransitions.filter((t) => t.from === numericId);
        inspectorContent.innerHTML = `
          <div><strong>NFA State q${numericId}</strong> ${numericId === table.nfa.startState ? '(Start)' : ''} ${numericId === table.nfa.acceptState ? '★ Accept' : ''}</div>
          <div>ε-closure(q${numericId}): <code>{${closure.map((id) => `q${id}`).join(', ')}}</code></div>
          <div>Outgoing edges: <code>${escapeHtml(edges.map((e) => `${e.label} → q${e.to}`).join(' | ') || 'None')}</code></div>
        `;
      }
    }

    function renderTransitionTable() {
      const table = engine.getTransitionTable();
      if (!table.nfa) return;

      const syms = table.alphabet;
      transitionTableHead.innerHTML = `
        <tr>
          <th>DFA State</th>
          <th>NFA Subset</th>
          ${syms.map((sym) => `<th><code>${escapeHtml(sym)}</code></th>`).join('')}
          ${table.hasWildcard ? '<th><code>. (any)</code></th>' : ''}
        </tr>
      `;

      transitionTableBody.innerHTML = table.rows
        .map((row) => {
          const isActive = engine.currentState === row.state;
          const badges = [
            row.isStart ? '<span class="tbl-tag start">START</span>' : '',
            row.isAccept ? '<span class="tbl-tag accept">ACCEPT</span>' : ''
          ]
            .filter(Boolean)
            .join(' ');

          return `
            <tr class="${isActive ? 'active-row' : ''}">
              <td><strong>${escapeHtml(row.state)}</strong> ${badges}</td>
              <td><code>{${row.nfaSubset.map((id) => `q${id}`).join(', ')}}</code></td>
              ${syms
                .map((sym) => {
                  const target = row.transitions[sym];
                  return target
                    ? `<td><span class="tbl-target">${escapeHtml(target)}</span></td>`
                    : `<td><span class="tbl-dead">∅</span></td>`;
                })
                .join('')}
              ${
                table.hasWildcard
                  ? `<td>${row.wildcardTransition ? `<span class="tbl-target">${escapeHtml(row.wildcardTransition)}</span>` : '<span class="tbl-dead">∅</span>'}</td>`
                  : ''
              }
            </tr>
          `;
        })
        .join('');
    }

    function renderCharTape() {
      const text = testStringInput.value;
      if (text.length === 0) {
        charTape.innerHTML = '<span class="tape-empty">Empty candidate string (ε) — length 0</span>';
        return;
      }

      charTape.innerHTML = [...text]
        .map((ch, idx) => {
          const step = engine.stepHistory[idx];
          let cls = 'tape-cell';
          if (step) {
            cls += step.dead ? ' failed' : ' consumed';
          } else if (idx === cursorIndex) {
            cls += ' cursor';
          }
          return `<span class="${cls}" title="Index ${idx}: '${escapeHtml(ch)}'">${escapeHtml(ch)}</span>`;
        })
        .join('');
    }

    function renderOutcomeBanner(compileError = null) {
      if (compileError) {
        outcomeBanner.className = 'outcome-banner error';
        outcomeIcon.textContent = '⚠';
        outcomeTitle.textContent = 'Regex Compilation Error';
        outcomeDetail.textContent = compileError.message;
        return;
      }

      const text = testStringInput.value;
      const state = engine.getCurrentState();
      const finished = cursorIndex >= text.length;

      if (state.isRejected) {
        outcomeBanner.className = 'outcome-banner rejected';
        outcomeIcon.textContent = '✖';
        outcomeTitle.textContent = 'REJECTED — Invalid Transition';
        const failStep = engine.stepHistory.find((s) => s.dead);
        outcomeDetail.textContent = failStep
          ? `Halted at index ${failStep.stepIndex} on symbol '${failStep.char}' (no valid DFA transition).`
          : 'Automaton entered dead trap state.';
      } else if (finished && state.isAccepting) {
        outcomeBanner.className = 'outcome-banner accepted';
        outcomeIcon.textContent = '✔';
        outcomeTitle.textContent = `ACCEPTED — Exact Match (${state.currentState})`;
        outcomeDetail.textContent = `String "${text || 'ε'}" consumed completely and halted in accepting state ${state.currentState}.`;
      } else if (finished && !state.isAccepting) {
        outcomeBanner.className = 'outcome-banner rejected';
        outcomeIcon.textContent = '✖';
        outcomeTitle.textContent = `REJECTED — Non-Accepting Final State (${state.currentState})`;
        outcomeDetail.textContent = `Consumed "${text || 'ε'}", but halted in non-accepting state ${state.currentState}.`;
      } else {
        outcomeBanner.className = 'outcome-banner pending';
        outcomeIcon.textContent = '⏳';
        outcomeTitle.textContent = `STEPPING — Active State ${state.currentState}`;
        outcomeDetail.textContent = `Consumed ${cursorIndex} of ${text.length} character(s). Click "Step Char" or "Simulate Full String".`;
      }
    }

    function renderStepLog() {
      if (engine.stepHistory.length === 0) {
        stepLogContainer.innerHTML = `<div class="log-entry info">Initialized at start state <strong>${escapeHtml(engine.currentState || '—')}</strong> (NFA closure {${engine.activeNfaStates.map((id) => `q${id}`).join(', ')}}).</div>`;
        return;
      }

      stepLogContainer.innerHTML = engine.stepHistory
        .map((step) => {
          if (step.dead) {
            return `<div class="log-entry fail">#${step.stepIndex + 1} Read <code>'${escapeHtml(step.char)}'</code>: ${escapeHtml(step.fromState || 'DEAD')} → <strong>∅ REJECT</strong></div>`;
          }
          return `<div class="log-entry pass">#${step.stepIndex + 1} Read <code>'${escapeHtml(step.char)}'</code>: <strong>${escapeHtml(step.fromState)}</strong> → <strong>${escapeHtml(step.toState)}</strong> ${step.accepted ? '<span class="accept-pill">ACCEPTING</span>' : ''}</div>`;
        })
        .join('');
    }

    function renderMetrics() {
      const table = engine.getTransitionTable();
      const epsilonCount = table.nfaTransitions.filter((t) => t.isEpsilon).length;
      metricDfaStates.textContent = String(table.states.length);
      metricNfaStates.textContent = String(table.nfa ? table.nfa.stateCount : 0);
      metricEpsilonCount.textContent = String(epsilonCount);
      metricActiveState.textContent = engine.isRejected ? '∅ DEAD' : engine.currentState || '—';
    }

    function renderAll(compileError = null) {
      renderOutcomeBanner(compileError);
      if (compileError) return;
      renderMetrics();
      renderCharTape();
      renderDiagram();
      renderTransitionTable();
      renderStepLog();
      renderNodeInspector();
    }

    function compileCurrentPattern() {
      stopAutoplay();
      cursorIndex = 0;
      selectedNodeId = null;
      try {
        engine.compileRegex(regexInput.value);
        renderAll();
        return true;
      } catch (err) {
        renderAll(err);
        return false;
      }
    }

    function resetDebugger() {
      stopAutoplay();
      cursorIndex = 0;
      engine.reset();
      selectedNodeId = engine.currentState;
      renderAll();
    }

    function stepOnce() {
      const text = testStringInput.value;
      if (cursorIndex >= text.length || engine.isRejected) {
        stopAutoplay();
        renderAll();
        return false;
      }
      const ch = text[cursorIndex];
      engine.stepChar(ch);
      cursorIndex++;
      selectedNodeId = engine.currentState;
      renderAll();
      if (cursorIndex >= text.length || engine.isRejected) {
        stopAutoplay();
      }
      return true;
    }

    function runFullSimulation() {
      stopAutoplay();
      if (!engine.dfa) {
        if (!compileCurrentPattern()) return;
      }
      const text = testStringInput.value;
      engine.simulate(text);
      cursorIndex = text.length;
      selectedNodeId = engine.currentState;
      renderAll();
    }

    // Event bindings
    compileBtn.addEventListener('click', compileCurrentPattern);

    stepBtn.addEventListener('click', () => {
      if (!engine.dfa) {
        if (!compileCurrentPattern()) return;
      }
      stepOnce();
    });

    runAllBtn.addEventListener('click', runFullSimulation);

    resetBtn.addEventListener('click', resetDebugger);

    autoplayBtn.addEventListener('click', () => {
      if (autoplayTimer !== null) {
        stopAutoplay();
        return;
      }
      if (!engine.dfa) {
        if (!compileCurrentPattern()) return;
      }
      if (cursorIndex >= testStringInput.value.length || engine.isRejected) {
        resetDebugger();
      }
      autoplayBtn.textContent = '⏸ Pause';
      autoplayTimer = setInterval(() => {
        stepOnce();
      }, 650);
    });

    testStringInput.addEventListener('input', () => {
      if (engine.dfa) {
        resetDebugger();
      }
    });

    regexInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        compileCurrentPattern();
      }
    });

    presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        regexInput.value = btn.getAttribute('data-preset-regex') || '';
        testStringInput.value = btn.getAttribute('data-preset-sample') || '';
        compileCurrentPattern();
      });
    });

    viewModeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        viewMode = btn.getAttribute('data-view-mode') || 'dfa';
        viewModeButtons.forEach((b) => b.classList.toggle('active', b === btn));
        selectedNodeId = null;
        renderDiagram();
        renderNodeInspector();
      });
    });

    // Initial compile on load
    compileCurrentPattern();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAutomatonVisualizer);
  } else {
    initAutomatonVisualizer();
  }
}

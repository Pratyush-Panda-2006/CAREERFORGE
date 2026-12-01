import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AutomotiveHypercarAutomatonEngine,
  AUTOMATON_MODES,
  EPSILON,
  computeEpsilonClosure
} from './finite-automaton.js';

describe('AutomotiveHypercarAutomatonEngine', () => {
  it('compiles and simulates exact concatenation patterns', () => {
    const engine = new AutomotiveHypercarAutomatonEngine();
    engine.compileRegex('abc');

    assert.equal(engine.simulate('abc').accepted, true);
    assert.equal(engine.simulate('ab').accepted, false);
    assert.equal(engine.simulate('abcd').accepted, false);
    assert.equal(engine.simulate('xabc').accepted, false);
    assert.equal(engine.simulate('').accepted, false);

    engine.compileRegex('(ab)(cd)');
    assert.equal(engine.simulate('abcd').accepted, true);
    assert.equal(engine.simulate('abc').accepted, false);
  });

  it('compiles and simulates alternation (union) patterns', () => {
    const engine = new AutomotiveHypercarAutomatonEngine();
    engine.compileRegex('ECO|TRACK|BOOST');

    assert.equal(engine.simulate('ECO').accepted, true);
    assert.equal(engine.simulate('TRACK').accepted, true);
    assert.equal(engine.simulate('BOOST').accepted, true);

    assert.equal(engine.simulate('EC').accepted, false);
    assert.equal(engine.simulate('TRACKS').accepted, false);
    assert.equal(engine.simulate('ECOTRACK').accepted, false);
    assert.equal(engine.simulate('SPORT').accepted, false);
  });

  it('compiles and simulates Kleene star closure and compound expressions', () => {
    const engine = new AutomotiveHypercarAutomatonEngine();
    engine.compileRegex('(a|b)*abb');

    for (const valid of ['abb', 'aabb', 'babb', 'ababb', 'aaabababb']) {
      assert.equal(engine.simulate(valid).accepted, true, `Expected '${valid}' to be accepted`);
    }

    for (const invalid of ['', 'a', 'ab', 'aba', 'abba', 'abcabb', 'bba']) {
      assert.equal(engine.simulate(invalid).accepted, false, `Expected '${invalid}' to be rejected`);
    }

    engine.compileRegex('a*');
    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, true);
    assert.equal(engine.simulate('aaaa').accepted, true);
    assert.equal(engine.simulate('aaab').accepted, false);
  });

  it('constructs explicit epsilon transitions in Thompson NFA and computes epsilon closure', () => {
    const engine = new AutomotiveHypercarAutomatonEngine({ mode: AUTOMATON_MODES.NFA });
    const compiled = engine.compileRegex('a*b?');

    const nfaTable = engine.getTransitionTable(AUTOMATON_MODES.NFA);
    assert.equal(nfaTable.columns[0], EPSILON);

    const epsilonEdges = compiled.nfa.edges.filter((edge) => edge.symbol === EPSILON);
    assert.ok(epsilonEdges.length > 0, 'Expected Thompson NFA to contain epsilon transitions');

    const startClosure = computeEpsilonClosure(compiled.nfa, [compiled.nfa.startState]);
    assert.ok(startClosure.length > 1, 'Expected start state epsilon closure to reach multiple NFA states');
    assert.ok(
      startClosure.includes(compiled.nfa.acceptStates[0]),
      'Expected empty string acceptance via epsilon closure for a*b?'
    );

    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('aaa').accepted, true);
    assert.equal(engine.simulate('b').accepted, true);
    assert.equal(engine.simulate('aaab').accepted, true);
    assert.equal(engine.simulate('aaabb').accepted, false);

    // Explicit epsilon escape \e and empty alternation branch
    engine.compileRegex('a|\\e');
    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, true);
    assert.equal(engine.simulate('aa').accepted, false);
  });

  it('steps character-by-character with stepChar() and enters trap state on invalid symbols', () => {
    const engine = new AutomotiveHypercarAutomatonEngine({ mode: AUTOMATON_MODES.DFA });
    engine.compileRegex('(0|1)*101');

    const s1 = engine.stepChar('0');
    assert.equal(s1.char, '0');
    assert.equal(s1.isAccepting, false);
    assert.equal(s1.dead, false);

    const s2 = engine.stepChar('1');
    assert.equal(s2.isAccepting, false);

    const s3 = engine.stepChar('0');
    assert.equal(s3.isAccepting, false);

    const s4 = engine.stepChar('1');
    assert.equal(s4.isAccepting, true);
    assert.equal(s4.matchedSoFar, '0101');

    const s5 = engine.stepChar('z');
    assert.equal(s5.dead, true);
    assert.equal(s5.isAccepting, false);
    assert.equal(s5.activeState, null);

    const s6 = engine.stepChar('1');
    assert.equal(s6.dead, true);
    assert.equal(s6.isAccepting, false);
  });

  it('maintains equivalence between Thompson NFA and Subset DFA modes', () => {
    const patterns = ['(ab|ba)+', 'a?b+c*', 'APEX-[0-9]+', '[x-z]+0*', ''];
    const candidates = ['', 'a', 'ab', 'ba', 'abba', 'baba', 'abb', 'APEX-09', 'APEX-', 'x00', 'yz', 'z01', 'abc'];

    const dfaEngine = new AutomotiveHypercarAutomatonEngine({ mode: AUTOMATON_MODES.DFA });
    const nfaEngine = new AutomotiveHypercarAutomatonEngine({ mode: AUTOMATON_MODES.NFA });

    for (const pattern of patterns) {
      dfaEngine.compileRegex(pattern);
      nfaEngine.compileRegex(pattern);

      for (const candidate of candidates) {
        const dfaRes = dfaEngine.simulate(candidate);
        const nfaRes = nfaEngine.simulate(candidate);
        assert.equal(
          dfaRes.accepted,
          nfaRes.accepted,
          `Mismatch for pattern /${pattern}/ on input '${candidate}'`
        );
      }
    }
  });

  it('exports structured DFA and NFA transition tables via getTransitionTable()', () => {
    const engine = new AutomotiveHypercarAutomatonEngine();
    engine.compileRegex('a(b|c)*');

    const dfaTable = engine.getTransitionTable();
    assert.equal(dfaTable.mode, AUTOMATON_MODES.DFA);
    assert.deepEqual(dfaTable.alphabet, ['a', 'b', 'c']);
    assert.equal(dfaTable.startState, 'D0');
    assert.ok(dfaTable.acceptStates.length >= 1);
    assert.equal(dfaTable.rows.length, dfaTable.states.length);

    const startRow = dfaTable.rows.find((row) => row.state === 'D0');
    assert.equal(startRow.isStart, true);
    assert.ok(startRow.transitions.a !== null);
    assert.equal(startRow.transitions.b, null);
    assert.ok(Array.isArray(startRow.nfaSubset) && startRow.nfaSubset.length > 0);

    const nfaTable = engine.getTransitionTable(AUTOMATON_MODES.NFA);
    assert.equal(nfaTable.mode, AUTOMATON_MODES.NFA);
    assert.equal(nfaTable.columns[0], EPSILON);
    assert.equal(nfaTable.startState, 'n0');
  });

  it('supports escaped metacharacters and rejects malformed regex patterns or invalid calls', () => {
    const uncompiled = new AutomotiveHypercarAutomatonEngine();
    assert.throws(() => uncompiled.simulate('a'), Error);
    assert.throws(() => uncompiled.stepChar('a'), Error);
    assert.throws(() => uncompiled.getTransitionTable(), Error);

    const engine = new AutomotiveHypercarAutomatonEngine();
    engine.compileRegex('\\(a\\*\\)\\+');

    assert.equal(engine.simulate('(a*)+').accepted, true);
    assert.equal(engine.simulate('a').accepted, false);

    assert.throws(() => engine.compileRegex('(abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('abc)'), SyntaxError);
    assert.throws(() => engine.compileRegex('*abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('a|*'), SyntaxError);
    assert.throws(() => engine.compileRegex('[z-a]'), SyntaxError);
    assert.throws(() => engine.compileRegex('abc\\'), SyntaxError);
    assert.throws(() => engine.stepChar('ab'), Error);
  });
});

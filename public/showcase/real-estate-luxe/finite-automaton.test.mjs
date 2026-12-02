import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RealEstateLuxeAutomatonEngine,
  AUTOMATON_MODES,
  EPSILON,
  computeEpsilonClosure,
  moveNfaStates
} from './finite-automaton.js';

describe('RealEstateLuxeAutomatonEngine', () => {
  it('compiles and simulates exact concatenation patterns', () => {
    const engine = new RealEstateLuxeAutomatonEngine();
    engine.compileRegex('DEED-42');

    assert.equal(engine.simulate('DEED-42').accepted, true);
    assert.equal(engine.simulate('DEED-4').accepted, false);
    assert.equal(engine.simulate('DEED-420').accepted, false);
    assert.equal(engine.simulate('XDEED-42').accepted, false);
    assert.equal(engine.simulate('').accepted, false);

    engine.compileRegex('(ab)(cd)');
    assert.equal(engine.simulate('abcd').accepted, true);
    assert.equal(engine.simulate('abc').accepted, false);
    assert.equal(engine.simulate('abcde').accepted, false);
  });

  it('compiles and simulates alternation (union) patterns', () => {
    const engine = new RealEstateLuxeAutomatonEngine();
    engine.compileRegex('(NY|LA|MIA)-01');

    assert.equal(engine.simulate('NY-01').accepted, true);
    assert.equal(engine.simulate('LA-01').accepted, true);
    assert.equal(engine.simulate('MIA-01').accepted, true);

    assert.equal(engine.simulate('SF-01').accepted, false);
    assert.equal(engine.simulate('NYLA-01').accepted, false);
    assert.equal(engine.simulate('NY-011').accepted, false);
    assert.equal(engine.simulate('-01').accepted, false);
  });

  it('compiles and simulates Kleene star closure and nested closures', () => {
    const engine = new RealEstateLuxeAutomatonEngine();
    engine.compileRegex('(a|b)*abb');

    for (const valid of ['abb', 'aabb', 'babb', 'ababb', 'aaabababb']) {
      assert.equal(engine.simulate(valid).accepted, true, `Expected "${valid}" to be accepted`);
    }

    for (const invalid of ['', 'a', 'ab', 'aba', 'abba', 'abcabb', 'bba']) {
      assert.equal(engine.simulate(invalid).accepted, false, `Expected "${invalid}" to be rejected`);
    }

    engine.compileRegex('a*');
    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, true);
    assert.equal(engine.simulate('aaaa').accepted, true);
    assert.equal(engine.simulate('aaab').accepted, false);

    // Nested Kleene star closure must terminate cleanly without infinite epsilon loops
    engine.compileRegex('(a*b*)*');
    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('aaabbba').accepted, true);
    assert.equal(engine.simulate('c').accepted, false);
  });

  it('constructs explicit epsilon transitions in Thompson NFA and computes epsilon closure', () => {
    const engine = new RealEstateLuxeAutomatonEngine({ mode: AUTOMATON_MODES.NFA });
    const compiled = engine.compileRegex('a*b?');

    const nfaTable = engine.getTransitionTable(AUTOMATON_MODES.NFA);
    assert.equal(nfaTable.columns[0], EPSILON);
    assert.ok(nfaTable.epsilonTransitions.length > 0);

    const epsilonEdges = compiled.nfa.edges.filter((edge) => edge.symbol === EPSILON);
    assert.ok(epsilonEdges.length > 0, 'Expected Thompson NFA to contain explicit epsilon transitions');

    const startClosure = computeEpsilonClosure(compiled.nfa, [compiled.nfa.startState]);
    assert.ok(startClosure.length > 1, 'Expected epsilon closure from start state to expand across NFA states');
    assert.ok(
      startClosure.includes(compiled.nfa.acceptStates[0]),
      'Expected empty string acceptance via epsilon closure for a*b?'
    );

    const afterB = moveNfaStates(compiled.nfa, startClosure, 'b');
    assert.ok(afterB.length >= 1);

    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('aaa').accepted, true);
    assert.equal(engine.simulate('b').accepted, true);
    assert.equal(engine.simulate('aaab').accepted, true);
    assert.equal(engine.simulate('aaabb').accepted, false);

    // Empty regex matches only the empty string via epsilon transition
    engine.compileRegex('');
    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, false);
  });

  it('steps character-by-character with stepChar(), supports stepBack(), and traps invalid symbols', () => {
    const engine = new RealEstateLuxeAutomatonEngine({ mode: AUTOMATON_MODES.DFA });
    engine.compileRegex('(PH|VL)-(A|B)*');

    const s1 = engine.stepChar('P');
    assert.equal(s1.char, 'P');
    assert.equal(s1.stepIndex, 1);
    assert.equal(s1.isAccepting, false);
    assert.equal(s1.dead, false);

    const s2 = engine.stepChar('H');
    assert.equal(s2.isAccepting, false);

    const s3 = engine.stepChar('-');
    assert.equal(s3.isAccepting, true);
    assert.equal(s3.matchedSoFar, 'PH-');

    const s4 = engine.stepChar('B');
    assert.equal(s4.isAccepting, true);
    assert.equal(s4.matchedSoFar, 'PH-B');

    // Step back reverts to step 3
    assert.equal(engine.stepBack(), true);
    assert.equal(engine.matchedSoFar, 'PH-');
    assert.equal(engine.stepChar('A').isAccepting, true);

    // Stepping an unseen symbol transitions into dead/trap state
    const s5 = engine.stepChar('Z');
    assert.equal(s5.dead, true);
    assert.equal(s5.isAccepting, false);
    assert.equal(s5.activeState, null);
    assert.deepEqual(s5.activeStates, []);

    // Subsequent characters remain trapped
    const s6 = engine.stepChar('A');
    assert.equal(s6.dead, true);
    assert.equal(s6.isAccepting, false);

    // Reset restores start state
    const snap = engine.resetSimulation();
    assert.equal(snap.activeState, engine.getTransitionTable().startState);
    assert.equal(snap.dead, false);
    assert.equal(snap.stepIndex, 0);
  });

  it('maintains exact equivalence between Thompson NFA and Powerset DFA modes', () => {
    const patterns = [
      '(PH|VL) [0-9]+',
      'ESC-[0-9]+(-[A-Z])?',
      'a.b',
      '[^0-9]+',
      'a?b+c*',
      ''
    ];
    const candidates = [
      '',
      'PH 42',
      'VL 0',
      'PH ',
      'ESC-409',
      'ESC-409-A',
      'ESC-409-',
      'axb',
      'aab',
      'ab',
      'a\nb',
      'deed',
      'deed1',
      'abb',
      'bbc'
    ];

    const dfaEngine = new RealEstateLuxeAutomatonEngine({ mode: AUTOMATON_MODES.DFA });
    const nfaEngine = new RealEstateLuxeAutomatonEngine({ mode: AUTOMATON_MODES.NFA });

    for (const pattern of patterns) {
      dfaEngine.compileRegex(pattern);
      nfaEngine.compileRegex(pattern);

      for (const candidate of candidates) {
        const dfaRes = dfaEngine.simulate(candidate);
        const nfaRes = nfaEngine.simulate(candidate);
        assert.equal(
          dfaRes.accepted,
          nfaRes.accepted,
          `DFA vs NFA mismatch for /${pattern}/ on "${candidate}"`
        );
      }
    }
  });

  it('exports structured DFA and NFA transition tables and graph layout via getTransitionTable() & getGraphData()', () => {
    const engine = new RealEstateLuxeAutomatonEngine('a(b|c)*');

    const dfaTable = engine.getTransitionTable(AUTOMATON_MODES.DFA);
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

    const graph = engine.getGraphData(AUTOMATON_MODES.DFA);
    assert.equal(graph.nodes.length, dfaTable.states.length);
    assert.ok(graph.edges.length >= 1);
  });

  it('supports escaped metacharacters and rejects malformed regex patterns and invalid API calls', () => {
    const engine = new RealEstateLuxeAutomatonEngine();
    engine.compileRegex('\\(a\\*\\)\\+');

    assert.equal(engine.simulate('(a*)+').accepted, true);
    assert.equal(engine.simulate('a').accepted, false);

    assert.throws(() => engine.compileRegex('(abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('abc)'), SyntaxError);
    assert.throws(() => engine.compileRegex('*abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('a**'), SyntaxError);
    assert.throws(() => engine.compileRegex('a|*'), SyntaxError);
    assert.throws(() => engine.compileRegex('[z-a]'), SyntaxError);
    assert.throws(() => engine.compileRegex('[]'), SyntaxError);
    assert.throws(() => engine.compileRegex('[abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('abc\\'), SyntaxError);
    assert.throws(() => engine.compileRegex(123), TypeError);
    assert.throws(() => engine.stepChar('ab'), RangeError);
    assert.throws(() => engine.stepChar(42), TypeError);
    assert.throws(() => engine.simulate(null), TypeError);
  });
});

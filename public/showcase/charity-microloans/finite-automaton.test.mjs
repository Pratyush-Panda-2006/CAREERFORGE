
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CharityMicroloansAutomatonEngine, EPSILON } from './finite-automaton.js';

describe('CharityMicroloansAutomatonEngine (Issue #4746)', () => {
  it('compiles and validates exact concatenation patterns', () => {
    const engine = new CharityMicroloansAutomatonEngine('ab');

    assert.equal(engine.simulate('ab').accepted, true);
    assert.equal(engine.simulate('').accepted, false);
    assert.equal(engine.simulate('a').accepted, false);
    assert.equal(engine.simulate('b').accepted, false);
    assert.equal(engine.simulate('abc').accepted, false);
    assert.equal(engine.simulate('aab').accepted, false);

    engine.compileRegex('(ab)(cd)');
    assert.equal(engine.simulate('abcd').accepted, true);
    assert.equal(engine.simulate('abc').accepted, false);
    assert.equal(engine.simulate('abcde').accepted, false);
  });

  it('compiles and validates alternation (union) expressions', () => {
    const engine = new CharityMicroloansAutomatonEngine();
    engine.compileRegex('USD|EUR|KES');

    assert.equal(engine.simulate('USD').accepted, true);
    assert.equal(engine.simulate('EUR').accepted, true);
    assert.equal(engine.simulate('KES').accepted, true);
    assert.equal(engine.simulate('GBP').accepted, false);
    assert.equal(engine.simulate('US').accepted, false);
    assert.equal(engine.simulate('USDA').accepted, false);

    engine.compileRegex('a(b|c)d');
    assert.equal(engine.simulate('abd').accepted, true);
    assert.equal(engine.simulate('acd').accepted, true);
    assert.equal(engine.simulate('ad').accepted, false);
    assert.equal(engine.simulate('abcd').accepted, false);
  });

  it('compiles and validates Kleene star closure (*), plus (+), and optional (?)', () => {
    const engine = new CharityMicroloansAutomatonEngine('a*');

    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, true);
    assert.equal(engine.simulate('aaaa').accepted, true);
    assert.equal(engine.simulate('b').accepted, false);
    assert.equal(engine.simulate('aab').accepted, false);

    engine.compileRegex('a(b|c)*d');
    assert.equal(engine.simulate('ad').accepted, true);
    assert.equal(engine.simulate('abd').accepted, true);
    assert.equal(engine.simulate('acccbbd').accepted, true);
    assert.equal(engine.simulate('ab').accepted, false);
    assert.equal(engine.simulate('abdx').accepted, false);

    engine.compileRegex('LN-[0-9]+');
    assert.equal(engine.simulate('LN-1').accepted, true);
    assert.equal(engine.simulate('LN-482190').accepted, true);
    assert.equal(engine.simulate('LN-').accepted, false);
    assert.equal(engine.simulate('X-LN-4821').accepted, false);

    engine.compileRegex('V(OUCH)?-OK');
    assert.equal(engine.simulate('V-OK').accepted, true);
    assert.equal(engine.simulate('VOUCH-OK').accepted, true);
    assert.equal(engine.simulate('VOUCH-NO').accepted, false);
  });

  it('produces explicit Thompson epsilon transitions and computes epsilon closures accurately', () => {
    const engine = new CharityMicroloansAutomatonEngine('(a|b)*c');
    const table = engine.getTransitionTable();

    assert.ok(table.nfa.epsilonTransitions.length > 0, 'NFA must include epsilon transitions');
    const hasEpsilonEdge = table.nfa.states.some((s) =>
      s.transitions.some((t) => t.isEpsilon === true && t.symbol === null && t.label === EPSILON)
    );
    assert.equal(hasEpsilonEdge, true);

    // Start DFA state D0 must contain the full epsilon closure including the start of 'c'
    const startDfa = table.states.find((s) => s.id === table.startState);
    assert.ok(startDfa.nfaStates.length >= 3, 'Epsilon closure at start should span multiple NFA states');
    assert.equal(startDfa.isAccept, false);

    assert.equal(engine.simulate('c').accepted, true);
    assert.equal(engine.simulate('ababbac').accepted, true);
    assert.equal(engine.simulate('abab').accepted, false);

    // Empty regex matches empty string via epsilon transition
    engine.compileRegex('');
    const emptyTable = engine.getTransitionTable();
    assert.equal(emptyTable.nfa.epsilonTransitions.length, 1);
    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, false);
  });

  it('performs powerset subset construction for nondeterministic patterns like (0|1)*1(0|1)', () => {
    const engine = new CharityMicroloansAutomatonEngine('(0|1)*1(0|1)');
    const table = engine.getTransitionTable();

    assert.deepEqual(table.alphabet, ['0', '1']);
    assert.ok(table.states.length >= 4);
    assert.ok(table.acceptStates.length >= 1);

    assert.equal(engine.simulate('10').accepted, true);
    assert.equal(engine.simulate('11').accepted, true);
    assert.equal(engine.simulate('0010').accepted, true);
    assert.equal(engine.simulate('1111').accepted, true);

    assert.equal(engine.simulate('').accepted, false);
    assert.equal(engine.simulate('1').accepted, false);
    assert.equal(engine.simulate('00').accepted, false);
    assert.equal(engine.simulate('100').accepted, false);
  });

  it('steps character-by-character with stepChar(char) and transitions to dead state on invalid input', () => {
    const engine = new CharityMicroloansAutomatonEngine('a(b|c)*d');
    const initial = engine.getSimulationState();
    assert.equal(initial.currentDfaState, 'D0');
    assert.equal(initial.accepted, false);

    const s1 = engine.stepChar('a');
    assert.equal(s1.step, 1);
    assert.equal(s1.fromState, 'D0');
    assert.ok(s1.toState !== null);
    assert.equal(s1.accepted, false);
    assert.equal(s1.isDead, false);

    const s2 = engine.stepChar('b');
    assert.equal(s2.step, 2);
    assert.equal(s2.isDead, false);
    assert.equal(s2.accepted, false);

    const s3 = engine.stepChar('d');
    assert.equal(s3.step, 3);
    assert.equal(s3.accepted, true);
    assert.equal(s3.status, 'accepted');

    // Stepping with a character outside the alphabet (or invalid transition) enters dead state and stays dead
    const s4 = engine.stepChar('z');
    assert.equal(s4.toState, null);
    assert.equal(s4.isDead, true);
    assert.equal(s4.accepted, false);
    assert.equal(s4.status, 'dead');

    const s5 = engine.stepChar('d');
    assert.equal(s5.fromState, null);
    assert.equal(s5.toState, null);
    assert.equal(s5.isDead, true);
    assert.equal(s5.accepted, false);

    // Resetting restores start state
    const reset = engine.resetSimulation();
    assert.equal(reset.currentDfaState, 'D0');
    assert.equal(reset.step, 0);
    assert.equal(reset.consumed, '');
  });

  it('supports escaped metacharacters and returns complete transition tables', () => {
    const engine = new CharityMicroloansAutomatonEngine('\\(a\\+b\\)\\*');
    assert.equal(engine.simulate('(a+b)*').accepted, true);
    assert.equal(engine.simulate('aaab').accepted, false);

    const table = engine.getTransitionTable();
    assert.equal(table.pattern, '\\(a\\+b\\)\\*');
    assert.equal(table.startState, 'D0');
    assert.equal(table.acceptStates.length, 1);
    assert.ok(Array.isArray(table.states));
    for (const state of table.states) {
      assert.ok(Array.isArray(state.nfaStates));
      assert.equal(typeof state.transitions, 'object');
    }
  });

  it('throws clear errors on uncompiled usage and invalid regex or step inputs', () => {
    const uncompiled = new CharityMicroloansAutomatonEngine();
    assert.throws(() => uncompiled.stepChar('a'), /compileRegex/);
    assert.throws(() => uncompiled.simulate('a'), /compileRegex/);
    assert.throws(() => uncompiled.getTransitionTable(), /compileRegex/);

    assert.throws(() => new CharityMicroloansAutomatonEngine('(abc'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('abc)'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('*abc'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('a**'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('[z-a]'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('[]'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('abc\\'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine(123), TypeError);

    const engine = new CharityMicroloansAutomatonEngine('a');
    assert.throws(() => engine.stepChar(''), TypeError);
    assert.throws(() => engine.stepChar('ab'), TypeError);
    assert.throws(() => engine.simulate(null), TypeError);
  });

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CharityMicroloansAutomatonEngine,
  EPSILON,
  WILDCARD,
  DEAD_STATE
} from './finite-automaton.js';

test('CharityMicroloansAutomatonEngine - concatenation matches exact strings only', () => {
  const engine = new CharityMicroloansAutomatonEngine();
  engine.compileRegex('loan');

  assert.equal(engine.simulate('loan').accepted, true);
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('loa').accepted, false);
  assert.equal(engine.simulate('loans').accepted, false);
  assert.equal(engine.simulate('xloan').accepted, false);

  engine.compileRegex('(micro)(fund)');
  assert.equal(engine.simulate('microfund').accepted, true);
  assert.equal(engine.simulate('micro').accepted, false);
  assert.equal(engine.simulate('microfunds').accepted, false);
});

test('CharityMicroloansAutomatonEngine - alternation (union) evaluates branches and empty alternatives', () => {
  const engine = new CharityMicroloansAutomatonEngine();
  engine.compileRegex('seed|grow|impact');

  assert.equal(engine.simulate('seed').accepted, true);
  assert.equal(engine.simulate('grow').accepted, true);
  assert.equal(engine.simulate('impact').accepted, true);
  assert.equal(engine.simulate('seedgrow').accepted, false);
  assert.equal(engine.simulate('imp').accepted, false);
  assert.equal(engine.simulate('').accepted, false);

  engine.compileRegex('aid|');
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('aid').accepted, true);
  assert.equal(engine.simulate('aidaid').accepted, false);
  assert.equal(engine.simulate('ai').accepted, false);
});

test('CharityMicroloansAutomatonEngine - Kleene star closure accepts zero or more repetitions', () => {
  const engine = new CharityMicroloansAutomatonEngine();
  engine.compileRegex('a*');

  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, true);
  assert.equal(engine.simulate('aaaa').accepted, true);
  assert.equal(engine.simulate('b').accepted, false);
  assert.equal(engine.simulate('aab').accepted, false);

  // Classic powerset subset-construction benchmark: strings over {a, b} ending in 'abb'
  engine.compileRegex('(a|b)*abb');
  assert.equal(engine.simulate('abb').accepted, true);
  assert.equal(engine.simulate('aabb').accepted, true);
  assert.equal(engine.simulate('babb').accepted, true);
  assert.equal(engine.simulate('abababb').accepted, true);

  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('abba').accepted, false);
  assert.equal(engine.simulate('abbc').accepted, false);

  // Nested star closure should terminate cleanly without infinite epsilon loops
  engine.compileRegex('(a*)*b');
  assert.equal(engine.simulate('b').accepted, true);
  assert.equal(engine.simulate('aaab').accepted, true);
  assert.equal(engine.simulate('aaa').accepted, false);
});

test('CharityMicroloansAutomatonEngine - constructs explicit Thompson epsilon transitions and closure', () => {
  const engine = new CharityMicroloansAutomatonEngine();
  const compiled = engine.compileRegex('a*b');

  const epsilonEdges = compiled.nfa.transitions.filter((edge) => edge.symbol === EPSILON);
  assert.ok(epsilonEdges.length >= 4, 'Thompson Kleene star must emit explicit epsilon transitions');

  const initialSnap = engine.getSnapshot();
  assert.ok(initialSnap.currentNfaStates.length > 1);
  assert.deepEqual(
    initialSnap.currentNfaStates,
    engine.dfa.stateMap[initialSnap.currentDfaState].nfaStates
  );

  // Empty pattern '', '()', explicit 'ε', and '\\e' all accept only empty string
  for (const emptyPattern of ['', '()', EPSILON, '\\e']) {
    engine.compileRegex(emptyPattern);
    assert.ok(engine.nfa.transitions.some((e) => e.symbol === EPSILON));
    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, false);
  }
});

test('CharityMicroloansAutomatonEngine - supports domain patterns, quantifiers, classes, wildcard, and escapes', () => {
  const engine = new CharityMicroloansAutomatonEngine();

  engine.compileRegex('(ML|MICRO)-[0-9]+');
  assert.equal(engine.simulate('ML-4082').accepted, true);
  assert.equal(engine.simulate('MICRO-9').accepted, true);
  assert.equal(engine.simulate('ML-').accepted, false);
  assert.equal(engine.simulate('ML-40A').accepted, false);
  assert.equal(engine.simulate('AID-4082').accepted, false);

  engine.compileRegex('(SEED|GROW|IMPACT)(-(USD|KES|INR))?');
  assert.equal(engine.simulate('SEED').accepted, true);
  assert.equal(engine.simulate('GROW-USD').accepted, true);
  assert.equal(engine.simulate('IMPACT-KES').accepted, true);
  assert.equal(engine.simulate('SEED-').accepted, false);
  assert.equal(engine.simulate('IMPACT-EUR').accepted, false);

  // Escaped operators match literally
  engine.compileRegex('a\\*b\\.c');
  assert.equal(engine.simulate('a*b.c').accepted, true);
  assert.equal(engine.simulate('ab.c').accepted, false);
  assert.equal(engine.simulate('a*bxc').accepted, false);

  // Wildcard '.' matches any single char including symbols already in alphabet
  engine.compileRegex('a.c');
  assert.equal(engine.dfa.hasWildcard, true);
  assert.ok(engine.nfa.transitions.some((e) => e.symbol === WILDCARD));
  assert.equal(engine.simulate('axc').accepted, true);
  assert.equal(engine.simulate('aac').accepted, true);
  assert.equal(engine.simulate('acc').accepted, true);
  assert.equal(engine.simulate('ac').accepted, false);
  assert.equal(engine.simulate('axxc').accepted, false);
});

test('CharityMicroloansAutomatonEngine - stepChar tracks transitions, dead trap state, and resetSimulation', () => {
  const engine = new CharityMicroloansAutomatonEngine({ pattern: '(a|b)*abb' });

  const s1 = engine.stepChar('a');
  assert.equal(s1.alive, true);
  assert.equal(s1.isAccepting, false);
  assert.equal(s1.consumed, 'a');

  const s2 = engine.stepChar('b');
  assert.equal(s2.alive, true);
  assert.equal(s2.isAccepting, false);

  const s3 = engine.stepChar('b');
  assert.equal(s3.alive, true);
  assert.equal(s3.isAccepting, true);
  assert.equal(s3.accepted, true);

  // Out-of-alphabet character enters dead trap state and stays dead on subsequent chars
  const s4 = engine.stepChar('z');
  assert.equal(s4.alive, false);
  assert.equal(s4.dead, true);
  assert.equal(s4.toState, DEAD_STATE);
  assert.equal(s4.isAccepting, false);

  const s5 = engine.stepChar('a');
  assert.equal(s5.alive, false);
  assert.equal(s5.toState, DEAD_STATE);
  assert.equal(s5.isAccepting, false);

  const resetSnap = engine.resetSimulation();
  assert.equal(resetSnap.currentDfaState, engine.dfa.startState);
  assert.equal(resetSnap.stepIndex, 0);
  assert.equal(resetSnap.consumed, '');
  assert.equal(resetSnap.alive, true);
});

test('CharityMicroloansAutomatonEngine - getTransitionTable returns DFA and Thompson NFA tables', () => {
  const engine = new CharityMicroloansAutomatonEngine();
  engine.compileRegex('(0|1)*01');

  const table = engine.getTransitionTable();
  assert.deepEqual(table.alphabet, ['0', '1']);
  assert.equal(table.startState, 'D0');
  assert.ok(table.acceptStates.length >= 1);
  assert.equal(table.rows.length, table.states.length);

  for (const row of table.rows) {
    assert.ok(Array.isArray(row.nfaStates) && row.nfaStates.length > 0);
    for (const sym of table.alphabet) {
      const target = row.transitions[sym];
      assert.ok(target === null || /^D\d+$/.test(target));
    }
  }

  assert.ok(table.nfa.states.some((s) => s.epsilonTargets.length > 0));
});

test('CharityMicroloansAutomatonEngine - rejects invalid regex syntax and invalid API arguments', () => {
  const engine = new CharityMicroloansAutomatonEngine();

  assert.throws(() => engine.stepChar('a'), /No regex compiled/);
  assert.throws(() => engine.simulate('a'), /No regex compiled/);
  assert.throws(() => engine.getTransitionTable(), /No regex compiled/);

  assert.throws(() => engine.compileRegex(123), TypeError);
  assert.throws(() => engine.compileRegex('(abc'), SyntaxError);
  assert.throws(() => engine.compileRegex('abc)'), SyntaxError);
  assert.throws(() => engine.compileRegex('*abc'), SyntaxError);
  assert.throws(() => engine.compileRegex('a**'), SyntaxError);
  assert.throws(() => engine.compileRegex('[z-a]'), SyntaxError);
  assert.throws(() => engine.compileRegex('[]'), SyntaxError);
  assert.throws(() => engine.compileRegex('[^a]'), SyntaxError);
  assert.throws(() => engine.compileRegex('abc\\'), SyntaxError);

  engine.compileRegex('ab');
  assert.throws(() => engine.stepChar(''), RangeError);
  assert.throws(() => engine.stepChar('ab'), RangeError);
  assert.throws(() => engine.simulate(42), TypeError);

});

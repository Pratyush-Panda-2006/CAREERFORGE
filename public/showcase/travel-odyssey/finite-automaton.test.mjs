import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TravelOdysseyAutomatonEngine,
  EPSILON,
  WILDCARD,
  DEAD_STATE
} from './finite-automaton.js';

test('TravelOdysseyAutomatonEngine - concatenation performs exact full-string matching', () => {
  const engine = new TravelOdysseyAutomatonEngine();
  engine.compileRegex('abc');

  assert.equal(engine.simulate('abc').accepted, true);
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('a').accepted, false);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('abcd').accepted, false);
  assert.equal(engine.simulate('xabc').accepted, false);

  engine.compileRegex('(ODY)(EXP)');
  assert.equal(engine.simulate('ODYEXP').accepted, true);
  assert.equal(engine.simulate('ODY').accepted, false);
  assert.equal(engine.simulate('ODYEXP1').accepted, false);
});

test('TravelOdysseyAutomatonEngine - alternation (union) evaluates branches including empty branch', () => {
  const engine = new TravelOdysseyAutomatonEngine();
  engine.compileRegex('TYO|KIX|KEF');

  assert.equal(engine.simulate('TYO').accepted, true);
  assert.equal(engine.simulate('KIX').accepted, true);
  assert.equal(engine.simulate('KEF').accepted, true);
  assert.equal(engine.simulate('TYOKIX').accepted, false);
  assert.equal(engine.simulate('TY').accepted, false);
  assert.equal(engine.simulate('PUQ').accepted, false);
  assert.equal(engine.simulate('').accepted, false);

  engine.compileRegex('a|');
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, true);
  assert.equal(engine.simulate('aa').accepted, false);
  assert.equal(engine.simulate('b').accepted, false);
});

test('TravelOdysseyAutomatonEngine - Kleene star closure accepts zero or more repetitions', () => {
  const engine = new TravelOdysseyAutomatonEngine();
  engine.compileRegex('a*');

  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, true);
  assert.equal(engine.simulate('aaaaa').accepted, true);
  assert.equal(engine.simulate('b').accepted, false);
  assert.equal(engine.simulate('aab').accepted, false);

  engine.compileRegex('(a|b)*abb');
  assert.equal(engine.simulate('abb').accepted, true);
  assert.equal(engine.simulate('aabb').accepted, true);
  assert.equal(engine.simulate('babb').accepted, true);
  assert.equal(engine.simulate('abababb').accepted, true);
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('abba').accepted, false);
  assert.equal(engine.simulate('abbc').accepted, false);
});

test('TravelOdysseyAutomatonEngine - Thompson NFA produces epsilon transitions and epsilon closures', () => {
  const engine = new TravelOdysseyAutomatonEngine();
  const compiled = engine.compileRegex('a*b');

  const epsilonEdges = compiled.nfa.transitions.filter((edge) => edge.symbol === EPSILON);
  assert.ok(epsilonEdges.length >= 4, 'Thompson star and concat should emit epsilon transitions');

  const snap = engine.getSnapshot();
  assert.ok(snap.currentNfaStates.length > 1, 'Initial epsilon closure should include star skip/entry');
  assert.deepEqual(
    snap.currentNfaStates,
    engine.dfa.stateMap[snap.currentDfaState].nfaStates
  );

  // Empty pattern and empty group compile via epsilon edge and accept only ''
  engine.compileRegex('');
  assert.ok(engine.nfa.transitions.some((e) => e.symbol === EPSILON));
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, false);

  engine.compileRegex('()');
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('x').accepted, false);
});

test('TravelOdysseyAutomatonEngine - supports plus, optional, character classes, escapes, and wildcard', () => {
  const engine = new TravelOdysseyAutomatonEngine();

  engine.compileRegex('(ODY|EXP)-[0-9]+');
  assert.equal(engine.simulate('ODY-1').accepted, true);
  assert.equal(engine.simulate('EXP-402').accepted, true);
  assert.equal(engine.simulate('ODY-').accepted, false);
  assert.equal(engine.simulate('ODY-4A').accepted, false);
  assert.equal(engine.simulate('ICE-42').accepted, false);

  engine.compileRegex('TREK(ER|ING)?');
  assert.equal(engine.simulate('TREK').accepted, true);
  assert.equal(engine.simulate('TREKER').accepted, true);
  assert.equal(engine.simulate('TREKING').accepted, true);
  assert.equal(engine.simulate('TREKS').accepted, false);

  engine.compileRegex('a\\*b');
  assert.equal(engine.simulate('a*b').accepted, true);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('aab').accepted, false);

  // Wildcard combined with concrete symbol in same pattern
  engine.compileRegex('(a|.)b');
  assert.equal(engine.dfa.hasWildcard, true);
  assert.ok(engine.nfa.transitions.some((e) => e.symbol === WILDCARD));
  assert.equal(engine.simulate('ab').accepted, true);
  assert.equal(engine.simulate('zb').accepted, true);
  assert.equal(engine.simulate('bb').accepted, true);
  assert.equal(engine.simulate('b').accepted, false);
  assert.equal(engine.simulate('axb').accepted, false);
});

test('TravelOdysseyAutomatonEngine - stepChar tracks transitions, traps in dead state, and resets', () => {
  const engine = new TravelOdysseyAutomatonEngine({ pattern: '(0|1)*01' });

  const s1 = engine.stepChar('1');
  assert.equal(s1.alive, true);
  assert.equal(s1.isAccepting, false);
  assert.equal(s1.consumed, '1');

  const s2 = engine.stepChar('0');
  assert.equal(s2.alive, true);
  assert.equal(s2.isAccepting, false);

  const s3 = engine.stepChar('1');
  assert.equal(s3.alive, true);
  assert.equal(s3.isAccepting, true);
  assert.equal(s3.accepted, true);

  // Out-of-alphabet character enters dead state and stays dead
  const s4 = engine.stepChar('x');
  assert.equal(s4.alive, false);
  assert.equal(s4.dead, true);
  assert.equal(s4.toState, DEAD_STATE);
  assert.equal(s4.isAccepting, false);

  const s5 = engine.stepChar('0');
  assert.equal(s5.alive, false);
  assert.equal(s5.toState, DEAD_STATE);
  assert.equal(s5.isAccepting, false);

  const resetSnap = engine.resetSimulation();
  assert.equal(resetSnap.currentDfaState, engine.dfa.startState);
  assert.equal(resetSnap.stepIndex, 0);
  assert.equal(resetSnap.consumed, '');
  assert.equal(resetSnap.alive, true);
});

test('TravelOdysseyAutomatonEngine - getTransitionTable exposes deterministic DFA and Thompson NFA tables', () => {
  const engine = new TravelOdysseyAutomatonEngine();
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

test('TravelOdysseyAutomatonEngine - throws descriptive errors on invalid syntax and misuse', () => {
  const engine = new TravelOdysseyAutomatonEngine();

  assert.throws(() => engine.stepChar('a'), /No regex compiled/);
  assert.throws(() => engine.simulate('a'), /No regex compiled/);
  assert.throws(() => engine.getTransitionTable(), /No regex compiled/);

  assert.throws(() => engine.compileRegex(42), TypeError);
  assert.throws(() => engine.compileRegex('(abc'), SyntaxError);
  assert.throws(() => engine.compileRegex('abc)'), SyntaxError);
  assert.throws(() => engine.compileRegex('*abc'), SyntaxError);
  assert.throws(() => engine.compileRegex('a++'), SyntaxError);
  assert.throws(() => engine.compileRegex('[z-a]'), SyntaxError);
  assert.throws(() => engine.compileRegex('[]'), SyntaxError);
  assert.throws(() => engine.compileRegex('[^a]'), SyntaxError);
  assert.throws(() => engine.compileRegex('abc\\'), SyntaxError);

  engine.compileRegex('ab');
  assert.throws(() => engine.stepChar(''), RangeError);
  assert.throws(() => engine.stepChar('ab'), RangeError);
  assert.throws(() => engine.simulate(null), TypeError);
});

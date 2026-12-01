import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GamingEsportsHubAutomatonEngine,
  EPSILON,
  WILDCARD
} from './finite-automaton.js';

test('GamingEsportsHubAutomatonEngine - concatenation matches exact sequences only', () => {
  const engine = new GamingEsportsHubAutomatonEngine();
  engine.compileRegex('abc');

  assert.equal(engine.simulate('abc').accepted, true);
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('abcd').accepted, false);
  assert.equal(engine.simulate('xabc').accepted, false);

  engine.compileRegex('(pro)(arena)');
  assert.equal(engine.simulate('proarena').accepted, true);
  assert.equal(engine.simulate('pro').accepted, false);
  assert.equal(engine.simulate('proarena1').accepted, false);
});

test('GamingEsportsHubAutomatonEngine - alternation (union) handles branches including empty branch', () => {
  const engine = new GamingEsportsHubAutomatonEngine();
  engine.compileRegex('val|cs2');

  assert.equal(engine.simulate('val').accepted, true);
  assert.equal(engine.simulate('cs2').accepted, true);
  assert.equal(engine.simulate('lol').accepted, false);
  assert.equal(engine.simulate('valcs2').accepted, false);
  assert.equal(engine.simulate('va').accepted, false);
  assert.equal(engine.simulate('').accepted, false);

  // Empty right branch allows either 'a' or empty string ''.
  engine.compileRegex('a|');
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, true);
  assert.equal(engine.simulate('aa').accepted, false);
  assert.equal(engine.simulate('b').accepted, false);
});

test('GamingEsportsHubAutomatonEngine - Kleene star closure accepts zero or more repetitions', () => {
  const engine = new GamingEsportsHubAutomatonEngine();
  engine.compileRegex('a*');

  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, true);
  assert.equal(engine.simulate('aaaa').accepted, true);
  assert.equal(engine.simulate('b').accepted, false);
  assert.equal(engine.simulate('aab').accepted, false);

  // Classic subset-construction benchmark: strings over {a, b} ending in 'abb'.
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

test('GamingEsportsHubAutomatonEngine - builds explicit Thompson epsilon transitions and computes epsilon closure', () => {
  const engine = new GamingEsportsHubAutomatonEngine();
  const compiled = engine.compileRegex('a*b');

  const epsilonEdges = compiled.nfa.transitions.filter((edge) => edge.symbol === EPSILON);
  assert.ok(epsilonEdges.length >= 4, 'Thompson Kleene star should emit epsilon transitions');

  // At reset, epsilon closure from NFA start must already reach multiple NFA states (star skip + loop entry).
  const initialSnap = engine.getSnapshot();
  assert.ok(initialSnap.currentNfaStates.length > 1);
  assert.deepEqual(
    initialSnap.currentNfaStates,
    engine.dfa.stateMap[initialSnap.currentDfaState].nfaStates
  );

  // Empty regex '' and '()' compile using epsilon transition and match only empty string.
  engine.compileRegex('()');
  assert.ok(engine.nfa.transitions.some((e) => e.symbol === EPSILON));
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, false);
});

test('GamingEsportsHubAutomatonEngine - supports plus, optional, character classes, wildcard, and escapes', () => {
  const engine = new GamingEsportsHubAutomatonEngine();

  engine.compileRegex('(VAL|CS2)-[0-9]+');
  assert.equal(engine.simulate('VAL-7').accepted, true);
  assert.equal(engine.simulate('CS2-409').accepted, true);
  assert.equal(engine.simulate('VAL-').accepted, false);
  assert.equal(engine.simulate('VAL-4A').accepted, false);
  assert.equal(engine.simulate('APEX-7').accepted, false);

  engine.compileRegex('colou?r');
  assert.equal(engine.simulate('color').accepted, true);
  assert.equal(engine.simulate('colour').accepted, true);
  assert.equal(engine.simulate('colouur').accepted, false);

  // Escaped Kleene star matches literal '*'.
  engine.compileRegex('a\\*b');
  assert.equal(engine.simulate('a*b').accepted, true);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('aab').accepted, false);

  // Wildcard '.' matches any single character.
  engine.compileRegex('a.c');
  assert.equal(engine.dfa.hasWildcard, true);
  assert.ok(engine.nfa.transitions.some((e) => e.symbol === WILDCARD));
  assert.equal(engine.simulate('axc').accepted, true);
  assert.equal(engine.simulate('a-c').accepted, true);
  assert.equal(engine.simulate('ac').accepted, false);
  assert.equal(engine.simulate('axxc').accepted, false);
});

test('GamingEsportsHubAutomatonEngine - stepChar tracks state transitions and traps permanently on mismatch', () => {
  const engine = new GamingEsportsHubAutomatonEngine({ pattern: '(a|b)*abb' });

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

  // Feeding a symbol outside alphabet enters dead trap state and stays dead on subsequent valid symbols.
  const s4 = engine.stepChar('z');
  assert.equal(s4.alive, false);
  assert.equal(s4.dead, true);
  assert.equal(s4.toState, null);
  assert.equal(s4.isAccepting, false);

  const s5 = engine.stepChar('a');
  assert.equal(s5.alive, false);
  assert.equal(s5.toState, null);
  assert.equal(s5.isAccepting, false);

  // Resetting returns to start state cleanly.
  const resetSnap = engine.resetSimulation();
  assert.equal(resetSnap.currentDfaState, engine.dfa.startState);
  assert.equal(resetSnap.stepIndex, 0);
  assert.equal(resetSnap.alive, true);
});

test('GamingEsportsHubAutomatonEngine - getTransitionTable returns deterministic DFA and Thompson NFA tables', () => {
  const engine = new GamingEsportsHubAutomatonEngine();
  engine.compileRegex('(0|1)*01');

  const table = engine.getTransitionTable();
  assert.deepEqual(table.alphabet, ['0', '1']);
  assert.equal(table.startState, 'D0');
  assert.ok(table.acceptStates.length >= 1);
  assert.equal(table.rows.length, table.states.length);

  // Every DFA state transitions deterministically to a single state ID or null on each symbol.
  for (const row of table.rows) {
    assert.ok(Array.isArray(row.nfaStates) && row.nfaStates.length > 0);
    for (const sym of table.alphabet) {
      const target = row.transitions[sym];
      assert.ok(target === null || /^D\d+$/.test(target));
    }
  }

  // NFA table preserves epsilon targets.
  assert.ok(table.nfa.states.some((s) => s.epsilonTargets.length > 0));
});

test('GamingEsportsHubAutomatonEngine - validates invalid patterns and API misuse with clear errors', () => {
  const engine = new GamingEsportsHubAutomatonEngine();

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
  assert.throws(() => engine.compileRegex('abc\\'), SyntaxError);

  engine.compileRegex('ab');
  assert.throws(() => engine.stepChar(''), RangeError);
  assert.throws(() => engine.stepChar('ab'), RangeError);
  assert.throws(() => engine.simulate(42), TypeError);
});

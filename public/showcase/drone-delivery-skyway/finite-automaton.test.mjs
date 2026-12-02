import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DroneDeliverySkywayAutomatonEngine,
  EPSILON,
  WILDCARD
} from './finite-automaton.js';

test('DroneDeliverySkywayAutomatonEngine - concatenation matches exact sequences only', () => {
  const engine = new DroneDeliverySkywayAutomatonEngine();
  engine.compileRegex('sky');

  assert.equal(engine.simulate('sky').accepted, true);
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('sk').accepted, false);
  assert.equal(engine.simulate('skyway').accepted, false);
  assert.equal(engine.simulate('xsky').accepted, false);

  engine.compileRegex('(sky)(way)');
  assert.equal(engine.simulate('skyway').accepted, true);
  assert.equal(engine.simulate('sky').accepted, false);
  assert.equal(engine.simulate('skyway1').accepted, false);
});

test('DroneDeliverySkywayAutomatonEngine - alternation (union) handles branches and empty alternatives', () => {
  const engine = new DroneDeliverySkywayAutomatonEngine();
  engine.compileRegex('sky|aero|hawk');

  assert.equal(engine.simulate('sky').accepted, true);
  assert.equal(engine.simulate('aero').accepted, true);
  assert.equal(engine.simulate('hawk').accepted, true);
  assert.equal(engine.simulate('drone').accepted, false);
  assert.equal(engine.simulate('skyaero').accepted, false);
  assert.equal(engine.simulate('sk').accepted, false);
  assert.equal(engine.simulate('').accepted, false);

  engine.compileRegex('vip|');
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('vip').accepted, true);
  assert.equal(engine.simulate('vipvip').accepted, false);
  assert.equal(engine.simulate('vi').accepted, false);
});

test('DroneDeliverySkywayAutomatonEngine - Kleene star closure accepts zero or more repetitions', () => {
  const engine = new DroneDeliverySkywayAutomatonEngine();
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

test('DroneDeliverySkywayAutomatonEngine - builds explicit Thompson epsilon transitions and computes closure', () => {
  const engine = new DroneDeliverySkywayAutomatonEngine();
  const compiled = engine.compileRegex('a*b');

  const epsilonEdges = compiled.nfa.transitions.filter((edge) => edge.symbol === EPSILON);
  assert.ok(epsilonEdges.length >= 4, 'Thompson Kleene star should emit epsilon transitions');

  const initialSnap = engine.getSnapshot();
  assert.ok(initialSnap.currentNfaStates.length > 1);
  assert.deepEqual(
    initialSnap.currentNfaStates,
    engine.dfa.stateMap[initialSnap.currentDfaState].nfaStates
  );

  // Empty regex '' and '()' compile via epsilon transition and accept only empty string.
  engine.compileRegex('');
  assert.ok(engine.nfa.transitions.some((e) => e.symbol === EPSILON));
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, false);

  engine.compileRegex('()');
  assert.ok(engine.nfa.transitions.some((e) => e.symbol === EPSILON));
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, false);
});

test('DroneDeliverySkywayAutomatonEngine - supports plus, optional, character classes, wildcard, and escapes', () => {
  const engine = new DroneDeliverySkywayAutomatonEngine();

  engine.compileRegex('(SKY|AERO|HAWK)-[0-9]+');
  assert.equal(engine.simulate('SKY-402').accepted, true);
  assert.equal(engine.simulate('AERO-9').accepted, true);
  assert.equal(engine.simulate('HAWK-1200').accepted, true);
  assert.equal(engine.simulate('SKY-').accepted, false);
  assert.equal(engine.simulate('SKY-4A').accepted, false);
  assert.equal(engine.simulate('EAGLE-402').accepted, false);

  engine.compileRegex('(MED|EXP)(-(VIP|HAZ))?');
  assert.equal(engine.simulate('MED').accepted, true);
  assert.equal(engine.simulate('MED-VIP').accepted, true);
  assert.equal(engine.simulate('EXP-HAZ').accepted, true);
  assert.equal(engine.simulate('EXP-').accepted, false);
  assert.equal(engine.simulate('STD-VIP').accepted, false);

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

test('DroneDeliverySkywayAutomatonEngine - stepChar tracks transitions, dead trap state, and resetSimulation', () => {
  const engine = new DroneDeliverySkywayAutomatonEngine({ pattern: '(a|b)*abb' });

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

  // Out-of-alphabet input enters dead trap and remains dead on subsequent symbols.
  const s4 = engine.stepChar('z');
  assert.equal(s4.alive, false);
  assert.equal(s4.dead, true);
  assert.equal(s4.toState, null);
  assert.equal(s4.isAccepting, false);

  const s5 = engine.stepChar('a');
  assert.equal(s5.alive, false);
  assert.equal(s5.toState, null);
  assert.equal(s5.isAccepting, false);

  const resetSnap = engine.resetSimulation();
  assert.equal(resetSnap.currentDfaState, engine.dfa.startState);
  assert.equal(resetSnap.stepIndex, 0);
  assert.equal(resetSnap.alive, true);
});

test('DroneDeliverySkywayAutomatonEngine - getTransitionTable returns deterministic DFA and Thompson NFA tables', () => {
  const engine = new DroneDeliverySkywayAutomatonEngine();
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

test('DroneDeliverySkywayAutomatonEngine - validates invalid patterns and API misuse with clear errors', () => {
  const engine = new DroneDeliverySkywayAutomatonEngine();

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

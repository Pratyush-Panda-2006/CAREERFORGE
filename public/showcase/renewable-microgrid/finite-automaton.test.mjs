import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RenewableMicrogridAutomatonEngine } from './finite-automaton.js';

test('compiles and matches exact concatenation patterns', () => {
  const engine = new RenewableMicrogridAutomatonEngine();
  engine.compileRegex('PV-10');

  assert.equal(engine.simulate('PV-10').accepted, true);
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('PV-1').accepted, false);
  assert.equal(engine.simulate('PV-100').accepted, false);
  assert.equal(engine.simulate('XPV-10').accepted, false);
});

test('supports alternation (union) including grouped branches', () => {
  const engine = new RenewableMicrogridAutomatonEngine();
  engine.compileRegex('(SOLAR|WIND)-OK');

  assert.equal(engine.simulate('SOLAR-OK').accepted, true);
  assert.equal(engine.simulate('WIND-OK').accepted, true);
  assert.equal(engine.simulate('SOLARWIND-OK').accepted, false);
  assert.equal(engine.simulate('HYDRO-OK').accepted, false);
  assert.equal(engine.simulate('SOLAR-').accepted, false);
});

test('supports Kleene star closure and complex nested expressions', () => {
  const engine = new RenewableMicrogridAutomatonEngine();
  engine.compileRegex('a(b|c)*d');

  assert.equal(engine.simulate('ad').accepted, true);
  assert.equal(engine.simulate('abd').accepted, true);
  assert.equal(engine.simulate('acd').accepted, true);
  assert.equal(engine.simulate('abccbbd').accepted, true);
  assert.equal(engine.simulate('a').accepted, false);
  assert.equal(engine.simulate('abc').accepted, false);
  assert.equal(engine.simulate('abdc').accepted, false);

  engine.compileRegex('(ab)*');
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('ab').accepted, true);
  assert.equal(engine.simulate('ababab').accepted, true);
  assert.equal(engine.simulate('aba').accepted, false);
});

test('constructs explicit epsilon transitions and computes epsilon closures', () => {
  const engine = new RenewableMicrogridAutomatonEngine();
  const compiled = engine.compileRegex('a*');

  assert.ok(compiled.nfa.epsilonTransitions.length >= 4);
  // Start state closure must reach accept state via epsilon for empty string
  const startDfa = compiled.dfa.statesById[compiled.dfa.startState];
  assert.ok(startDfa.nfaStates.includes(compiled.nfa.acceptState));
  assert.equal(engine.simulate('').accepted, true);

  // Empty regex and empty alternation branch rely purely on epsilon transitions
  engine.compileRegex('');
  assert.ok(engine.getTransitionTable().nfa.epsilonTransitions.length >= 1);
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, false);

  engine.compileRegex('GRID-(A|)');
  assert.equal(engine.simulate('GRID-').accepted, true);
  assert.equal(engine.simulate('GRID-A').accepted, true);
  assert.equal(engine.simulate('GRID-B').accepted, false);
});

test('supports plus, optional, character classes, and escaped metacharacters', () => {
  const engine = new RenewableMicrogridAutomatonEngine();

  engine.compileRegex('(PV|WT)-[0-2]+');
  assert.equal(engine.simulate('PV-0').accepted, true);
  assert.equal(engine.simulate('WT-210').accepted, true);
  assert.equal(engine.simulate('PV-').accepted, false);
  assert.equal(engine.simulate('PV-3').accepted, false);

  engine.compileRegex('NODE\\*(\\(A\\))?');
  assert.equal(engine.simulate('NODE*').accepted, true);
  assert.equal(engine.simulate('NODE*(A)').accepted, true);
  assert.equal(engine.simulate('NODE*(A').accepted, false);
  assert.equal(engine.simulate('NODEE').accepted, false);
});

test('steps character-by-character with stepChar and locks into dead state on mismatch', () => {
  const engine = new RenewableMicrogridAutomatonEngine('(0|1)*01');

  const s1 = engine.stepChar('1');
  assert.equal(s1.step, 1);
  assert.equal(s1.dead, false);
  assert.equal(s1.accepted, false);

  const s2 = engine.stepChar('0');
  assert.equal(s2.dead, false);
  assert.equal(s2.accepted, false);

  const s3 = engine.stepChar('1');
  assert.equal(s3.dead, false);
  assert.equal(s3.accepted, true);
  assert.equal(s3.consumed, '101');

  // Stepping an out-of-alphabet character enters trap state and stays dead
  const s4 = engine.stepChar('X');
  assert.equal(s4.dead, true);
  assert.equal(s4.toDfaState, null);
  assert.deepEqual(s4.toNfaStates, []);
  assert.equal(s4.accepted, false);

  const s5 = engine.stepChar('0');
  assert.equal(s5.dead, true);
  assert.equal(s5.accepted, false);
});

test('returns complete DFA and NFA transition tables via getTransitionTable()', () => {
  const engine = new RenewableMicrogridAutomatonEngine('ab|c');
  const table = engine.getTransitionTable();

  assert.equal(table.pattern, 'ab|c');
  assert.deepEqual(table.alphabet, ['a', 'b', 'c']);
  assert.equal(table.startState, 'D0');
  assert.ok(table.acceptStates.length >= 1);
  assert.equal(table.rows.length, table.states.length);

  for (const row of table.rows) {
    for (const sym of table.alphabet) {
      assert.ok(Object.prototype.hasOwnProperty.call(row.transitions, sym));
    }
  }

  assert.ok(table.nfa.states.length > 0);
  assert.ok(table.nfa.epsilonTransitions.length >= 4);
});

test('rejects invalid regular expressions and invalid engine calls', () => {
  const engine = new RenewableMicrogridAutomatonEngine();

  assert.throws(() => engine.stepChar('a'), /No regular expression compiled/);
  assert.throws(() => engine.simulate('a'), /No regular expression compiled/);
  assert.throws(() => engine.compileRegex('*a'), SyntaxError);
  assert.throws(() => engine.compileRegex('(ab'), SyntaxError);
  assert.throws(() => engine.compileRegex('ab)'), SyntaxError);
  assert.throws(() => engine.compileRegex('a**'), SyntaxError);
  assert.throws(() => engine.compileRegex('abc\\'), SyntaxError);
  assert.throws(() => engine.compileRegex('[z-a]'), SyntaxError);

  engine.compileRegex('a');
  assert.throws(() => engine.stepChar(''), /single character/);
  assert.throws(() => engine.stepChar('ab'), /single character/);
});

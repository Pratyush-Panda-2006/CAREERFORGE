import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadAutomatonEngine, EPSILON } from './finite-automaton.js';

test('concatenation compiles Thompson NFA and Subset DFA for exact sequence matching', () => {
  const engine = new SaasLaunchpadAutomatonEngine();
  const summary = engine.compileRegex('abc');

  assert.deepEqual(summary.alphabet, ['a', 'b', 'c']);
  assert.ok(summary.nfa.stateCount >= 6);
  assert.ok(summary.dfa.stateCount >= 4);

  assert.equal(engine.simulate('abc').accepted, true);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('abcd').accepted, false);
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('axc').accepted, false);
});

test('alternation (union) accepts any valid branch and rejects mismatched strings', () => {
  const engine = new SaasLaunchpadAutomatonEngine('cat|dog|go');

  assert.equal(engine.simulate('cat').accepted, true);
  assert.equal(engine.simulate('dog').accepted, true);
  assert.equal(engine.simulate('go').accepted, true);

  assert.equal(engine.simulate('ca').accepted, false);
  assert.equal(engine.simulate('catdog').accepted, false);
  assert.equal(engine.simulate('bird').accepted, false);
  assert.equal(engine.simulate('').accepted, false);

  // Empty branch alternation acts as optional
  engine.compileRegex('(a|b|)z');
  assert.equal(engine.simulate('z').accepted, true);
  assert.equal(engine.simulate('az').accepted, true);
  assert.equal(engine.simulate('bz').accepted, true);
  assert.equal(engine.simulate('abz').accepted, false);
});

test('Kleene star closure handles zero, one, and many repetitions including (a|b)*abb', () => {
  const engine = new SaasLaunchpadAutomatonEngine('a*');
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, true);
  assert.equal(engine.simulate('aaaaa').accepted, true);
  assert.equal(engine.simulate('aaab').accepted, false);

  engine.compileRegex('(a|b)*abb');
  assert.equal(engine.simulate('abb').accepted, true);
  assert.equal(engine.simulate('aabb').accepted, true);
  assert.equal(engine.simulate('babb').accepted, true);
  assert.equal(engine.simulate('abababb').accepted, true);

  // Rejects strings that do not end with exact "abb"
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('abba').accepted, false);
  assert.equal(engine.simulate('abab').accepted, false);
});

test('Thompson NFA explicitly constructs epsilon transitions and tracks closures', () => {
  const engine = new SaasLaunchpadAutomatonEngine('(a|b)*');
  const nfaTable = engine.getTransitionTable('nfa');

  assert.equal(nfaTable.mode, 'nfa');
  assert.equal(nfaTable.epsilonSymbol, EPSILON);

  const epsilonEdges = nfaTable.transitions.filter((t) => t.symbol === EPSILON);
  assert.ok(epsilonEdges.length >= 6, 'Expected Thompson union + Kleene star ε-transitions');

  // At start state, epsilon-closure should already include NFA accept state
  assert.ok(engine.currentNfaStates.includes(nfaTable.startState));
  for (const acceptId of nfaTable.acceptStates) {
    assert.ok(engine.currentNfaStates.includes(acceptId));
  }
  assert.equal(engine.isAccepted, true);

  // Empty regex compiles purely with epsilon transition
  const emptySummary = engine.compileRegex('');
  assert.ok(emptySummary.nfa.epsilonTransitionCount >= 1);
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, false);
});

test('stepChar advances deterministically, handles dead trap state, and stays exact', () => {
  const engine = new SaasLaunchpadAutomatonEngine('a+b?');
  const table = engine.getTransitionTable();
  assert.equal(table.mode, 'dfa');
  assert.deepEqual(table.alphabet, ['a', 'b']);

  assert.equal(engine.isAccepted, false);
  const s1 = engine.stepChar('a');
  assert.equal(s1.validTransition, true);
  assert.equal(s1.accepted, true);
  assert.equal(s1.dead, false);

  const s2 = engine.stepChar('b');
  assert.equal(s2.validTransition, true);
  assert.equal(s2.accepted, true);

  // Cannot accept extra characters after optional 'b'
  const s3 = engine.stepChar('a');
  assert.equal(s3.validTransition, false);
  assert.equal(s3.toState, null);
  assert.equal(s3.dead, true);
  assert.equal(s3.accepted, false);

  // Subsequent characters remain trapped in dead state
  const s4 = engine.stepChar('b');
  assert.equal(s4.validTransition, false);
  assert.equal(s4.dead, true);
  assert.equal(s4.accepted, false);

  // Reset restores start state cleanly
  engine.reset();
  assert.equal(engine.currentState, table.startState);
  assert.equal(engine.isDead, false);
  assert.deepEqual(engine.history, []);
});

test('supports character classes, escapes, transition table isolation, and syntax validation', () => {
  const engine = new SaasLaunchpadAutomatonEngine('sk-[a-z0-9]+\\.');
  assert.equal(engine.simulate('sk-a9z.').accepted, true);
  assert.equal(engine.simulate('sk-.').accepted, false);
  assert.equal(engine.simulate('sk-a9zx').accepted, false);

  const dfaTable = engine.getTransitionTable('dfa');
  assert.ok(dfaTable.matrix[dfaTable.startState]);
  dfaTable.alphabet.push('Z');
  assert.ok(!engine.getTransitionTable('dfa').alphabet.includes('Z'));

  const uncompiled = new SaasLaunchpadAutomatonEngine();
  assert.throws(() => uncompiled.stepChar('a'), /compileRegex/);
  assert.throws(() => uncompiled.simulate('a'), /compileRegex/);
  assert.throws(() => uncompiled.getTransitionTable(), /compileRegex/);

  for (const invalid of ['(ab', 'ab)', '*a', 'a**', '[a-', '[z-a]', 'abc\\']) {
    assert.throws(() => engine.compileRegex(invalid), SyntaxError);
  }
  assert.throws(() => engine.stepChar('ab'), TypeError);
  assert.throws(() => engine.stepChar(''), TypeError);
});

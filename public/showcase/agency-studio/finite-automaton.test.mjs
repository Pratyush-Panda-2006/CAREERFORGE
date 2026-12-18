import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioAutomatonEngine, EPSILON } from './finite-automaton.js';

test('concatenation compiles and enforces exact sequence matching', () => {
  const engine = new AgencyStudioAutomatonEngine();
  engine.compileRegex('abc');

  assert.equal(engine.simulate('abc').accepted, true);
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('a').accepted, false);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('abcd').accepted, false);
  assert.equal(engine.simulate('xabc').accepted, false);
});

test('alternation (union) accepts any valid branch and rejects partial or mixed strings', () => {
  const engine = new AgencyStudioAutomatonEngine('(cat|dog)s');

  assert.equal(engine.simulate('cats').accepted, true);
  assert.equal(engine.simulate('dogs').accepted, true);
  assert.equal(engine.simulate('cat').accepted, false);
  assert.equal(engine.simulate('dog').accepted, false);
  assert.equal(engine.simulate('catdogs').accepted, false);
  assert.equal(engine.simulate('birds').accepted, false);
});

test('Kleene star closure handles zero, one, and many repetitions', () => {
  const engine = new AgencyStudioAutomatonEngine('(ab)*c');

  assert.equal(engine.simulate('c').accepted, true);
  assert.equal(engine.simulate('abc').accepted, true);
  assert.equal(engine.simulate('ababc').accepted, true);
  assert.equal(engine.simulate('abababc').accepted, true);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('ac').accepted, false);
  assert.equal(engine.simulate('aba').accepted, false);
});

test('classic (a|b)*abb pattern accepts strings ending in abb and rejects others', () => {
  const engine = new AgencyStudioAutomatonEngine('(a|b)*abb');

  for (const valid of ['abb', 'aabb', 'babb', 'ababb', 'bbbaabb']) {
    assert.equal(engine.simulate(valid).accepted, true, `Expected "${valid}" to be accepted`);
  }

  for (const invalid of ['', 'a', 'ab', 'aba', 'abba', 'abbb', 'abc', 'bbab']) {
    assert.equal(engine.simulate(invalid).accepted, false, `Expected "${invalid}" to be rejected`);
  }
});

test('Thompson NFA generates explicit epsilon transitions and computes epsilon closures', () => {
  const engine = new AgencyStudioAutomatonEngine('a*');
  const table = engine.getTransitionTable();

  const epsilonEdges = table.nfa.transitions.filter((t) => t.symbol === EPSILON);
  assert.ok(epsilonEdges.length >= 4, 'Kleene star NFA must contain Thompson epsilon transitions');

  // Empty string should be accepted because start state reaches accept state via epsilon closure
  const startClosure = engine.epsilonClosure([table.nfa.startState]);
  assert.ok(startClosure.includes(table.nfa.acceptState));
  assert.equal(engine.simulate('').accepted, true);

  // Union also builds epsilon branch splits and merges
  const unionEngine = new AgencyStudioAutomatonEngine('x|y');
  const unionTable = unionEngine.getTransitionTable();
  const unionEpsilons = unionTable.nfa.transitions.filter((t) => t.symbol === EPSILON);
  assert.equal(unionEpsilons.length, 4);
  assert.equal(unionEngine.simulate('').accepted, false);
});

test('plus (+) and optional (?) quantifiers preserve exact matching semantics', () => {
  const plusEngine = new AgencyStudioAutomatonEngine('a(b|c)+d');
  assert.equal(plusEngine.simulate('ad').accepted, false);
  assert.equal(plusEngine.simulate('abd').accepted, true);
  assert.equal(plusEngine.simulate('acd').accepted, true);
  assert.equal(plusEngine.simulate('abcbd').accepted, true);

  const optEngine = new AgencyStudioAutomatonEngine('colou?r');
  assert.equal(optEngine.simulate('color').accepted, true);
  assert.equal(optEngine.simulate('colour').accepted, true);
  assert.equal(optEngine.simulate('colouur').accepted, false);
});

test('stepChar advances step-by-step, tracks NFA & DFA states, and stays dead once rejected', () => {
  const engine = new AgencyStudioAutomatonEngine('ab*c');

  assert.equal(engine.stepIndex, 0);
  assert.equal(engine.currentDfaState, 'q0');
  assert.equal(engine.isAccepting, false);

  const s1 = engine.stepChar('a');
  assert.equal(s1.stepIndex, 1);
  assert.equal(s1.transitionFound, true);
  assert.equal(s1.isAccepting, false);

  const s2 = engine.stepChar('b');
  assert.equal(s2.stepIndex, 2);
  assert.equal(s2.transitionFound, true);
  assert.equal(s2.isAccepting, false);

  const s3 = engine.stepChar('c');
  assert.equal(s3.stepIndex, 3);
  assert.equal(s3.transitionFound, true);
  assert.equal(s3.isAccepting, true);
  assert.equal(engine.isAccepting, true);

  // Extra trailing character leaves accept state and halts in dead state
  const s4 = engine.stepChar('c');
  assert.equal(s4.transitionFound, false);
  assert.equal(s4.halted, true);
  assert.equal(s4.toDfaState, null);
  assert.equal(engine.isAccepting, false);

  // Subsequent characters after dead state remain dead
  const s5 = engine.stepChar('a');
  assert.equal(s5.halted, true);
  assert.equal(s5.toDfaState, null);

  // Reset restores initial state cleanly
  const resetState = engine.reset();
  assert.equal(resetState.stepIndex, 0);
  assert.equal(resetState.currentDfaState, 'q0');
  assert.equal(engine.history.length, 0);
});

test('getTransitionTable returns deterministic DFA subset table and defensive copies', () => {
  const engine = new AgencyStudioAutomatonEngine('(0|1)*01');
  const table = engine.getTransitionTable();

  assert.equal(table.pattern, '(0|1)*01');
  assert.deepEqual(table.alphabet, ['0', '1']);
  assert.equal(table.dfa.startState, 'q0');
  assert.ok(table.dfa.acceptStates.length >= 1);

  for (const row of table.dfa.rows) {
    assert.ok(Array.isArray(row.nfaSubset));
    assert.ok(row.nfaSubset.length > 0);
    for (const sym of table.alphabet) {
      assert.ok(Object.hasOwn(row.transitions, sym));
    }
  }

  // Mutating returned object does not mutate engine internals
  table.dfa.rows[0].transitions['0'] = 'TAMPERED';
  table.alphabet.push('2');
  const fresh = engine.getTransitionTable();
  assert.notEqual(fresh.dfa.rows[0].transitions['0'], 'TAMPERED');
  assert.deepEqual(fresh.alphabet, ['0', '1']);
});

test('escaped metacharacters and invalid syntax/input validation behave strictly', () => {
  const escaped = new AgencyStudioAutomatonEngine('a\\*b\\(c\\)');
  assert.equal(escaped.simulate('a*b(c)').accepted, true);
  assert.equal(escaped.simulate('aaab(c)').accepted, false);

  const uncompiled = new AgencyStudioAutomatonEngine();
  assert.throws(() => uncompiled.stepChar('a'), /compileRegex/);
  assert.throws(() => uncompiled.simulate('a'), /compileRegex/);
  assert.throws(() => uncompiled.getTransitionTable(), /compileRegex/);

  for (const bad of ['', '(abc', 'abc)', '()', '|a', 'a|', '*a', 'a**', 'abc\\']) {
    assert.throws(() => new AgencyStudioAutomatonEngine(bad), SyntaxError, `Expected SyntaxError for "${bad}"`);
  }

  assert.throws(() => escaped.stepChar(''), TypeError);
  assert.throws(() => escaped.stepChar('ab'), TypeError);
  assert.throws(() => escaped.simulate(123), TypeError);
});

test('nested Kleene closures and simulate trace preserve cycle safety and step metadata', () => {
  const engine = new AgencyStudioAutomatonEngine('(a|b*)*c');
  const res = engine.simulate('abbc');
  assert.equal(res.accepted, true);
  assert.equal(res.pattern, '(a|b*)*c');
  assert.equal(res.input, 'abbc');
  assert.equal(res.steps.length, 4);
  assert.equal(res.steps[3].isAccepting, true);
  assert.equal(res.finalDfaState, res.steps[3].toDfaState);
  assert.equal(engine.simulate('c').accepted, true);
  assert.equal(engine.simulate('abba').accepted, false);
});


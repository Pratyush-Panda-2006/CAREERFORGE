import test from 'node:test';
import assert from 'node:assert/strict';
import { BiotechGenomicsAutomatonEngine } from './finite-automaton.js';

test('BiotechGenomicsAutomatonEngine - concatenation exact string matching acceptance and rejection', () => {
  const engine = new BiotechGenomicsAutomatonEngine();
  engine.compileRegex('ATGC');

  // Exact match accepts
  const exact = engine.simulate('ATGC');
  assert.equal(exact.accepted, true);
  assert.equal(exact.steps.length, 4);
  assert.equal(exact.haltedAt, null);

  // Prefix, extended string, substring, and mismatch reject (exact full-string matching)
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('ATG').accepted, false);
  assert.equal(engine.simulate('ATGCG').accepted, false);
  assert.equal(engine.simulate('CCATGCC').accepted, false);
  assert.equal(engine.simulate('ATGT').accepted, false);
});

test('BiotechGenomicsAutomatonEngine - alternation (union) branches', () => {
  const engine = new BiotechGenomicsAutomatonEngine();
  engine.compileRegex('GG(A|T)CC');

  assert.equal(engine.simulate('GGACC').accepted, true);
  assert.equal(engine.simulate('GGTCC').accepted, true);

  assert.equal(engine.simulate('GGGCC').accepted, false);
  assert.equal(engine.simulate('GGCC').accepted, false);
  assert.equal(engine.simulate('GGATCC').accepted, false);

  // Multi-character union branches
  engine.compileRegex('ATG|TAA|TGA');
  assert.equal(engine.simulate('ATG').accepted, true);
  assert.equal(engine.simulate('TAA').accepted, true);
  assert.equal(engine.simulate('TGA').accepted, true);
  assert.equal(engine.simulate('TAG').accepted, false);
  assert.equal(engine.simulate('ATGTAA').accepted, false);
});

test('BiotechGenomicsAutomatonEngine - Kleene star closure (0, 1, and N repetitions)', () => {
  const engine = new BiotechGenomicsAutomatonEngine();
  engine.compileRegex('ATG(C|T)*GAA');

  // 0 repetitions of (C|T)*
  assert.equal(engine.simulate('ATGGAA').accepted, true);
  // 1 repetition
  assert.equal(engine.simulate('ATGCGAA').accepted, true);
  assert.equal(engine.simulate('ATGTGAA').accepted, true);
  // Multiple mixed repetitions
  assert.equal(engine.simulate('ATGCTCTCGAA').accepted, true);

  // Rejects invalid nucleotide in loop or missing tail
  assert.equal(engine.simulate('ATGAGAGAA').accepted, false);
  assert.equal(engine.simulate('ATGCTCT').accepted, false);

  // Classic (a|b)*abb pattern
  engine.compileRegex('(a|b)*abb');
  assert.equal(engine.simulate('abb').accepted, true);
  assert.equal(engine.simulate('aabb').accepted, true);
  assert.equal(engine.simulate('babababb').accepted, true);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('abba').accepted, false);
});

test('BiotechGenomicsAutomatonEngine - Thompson NFA epsilon transitions and epsilon-closure', () => {
  const engine = new BiotechGenomicsAutomatonEngine();
  const compiled = engine.compileRegex('(A|T)*');

  const epsilonTransitions = compiled.nfa.transitions.filter(
    (t) => t.isEpsilon && t.symbol === null && t.label === 'ε'
  );
  assert.ok(epsilonTransitions.length > 0, 'Thompson NFA must emit explicit epsilon transitions');

  // Start state epsilon closure must include the NFA accept state for (A|T)* (accepts empty string)
  const startClosure = engine.epsilonClosure([compiled.nfa.startState]);
  assert.ok(startClosure.includes(compiled.nfa.acceptState));

  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('A').accepted, true);
  assert.equal(engine.simulate('TATA').accepted, true);
  assert.equal(engine.simulate('ATG').accepted, false);

  // Empty regex pattern "" accepts only empty string via epsilon transition
  const emptyCompiled = engine.compileRegex('');
  assert.ok(emptyCompiled.nfa.transitions.some((t) => t.isEpsilon));
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('A').accepted, false);
});

test('BiotechGenomicsAutomatonEngine - stepChar() character-by-character transitions and dead state behavior', () => {
  const engine = new BiotechGenomicsAutomatonEngine();
  engine.compileRegex('A(C|G)+T');

  const step1 = engine.stepChar('A');
  assert.equal(step1.rejected, false);
  assert.equal(step1.accepted, false);
  assert.equal(step1.fromState, 'D0');

  const step2 = engine.stepChar('C');
  assert.equal(step2.rejected, false);
  assert.equal(step2.accepted, false);

  const step3 = engine.stepChar('G');
  assert.equal(step3.rejected, false);
  assert.equal(step3.accepted, false);

  const step4 = engine.stepChar('T');
  assert.equal(step4.rejected, false);
  assert.equal(step4.accepted, true);
  assert.equal(engine.getCurrentState().isAccepting, true);

  // Stepping past valid end with invalid symbol enters dead rejected state
  const step5 = engine.stepChar('A');
  assert.equal(step5.rejected, true);
  assert.equal(step5.dead, true);
  assert.equal(step5.toState, null);
  assert.equal(engine.getCurrentState().isRejected, true);

  // Subsequent characters stay trapped in dead state
  const step6 = engine.stepChar('T');
  assert.equal(step6.dead, true);
  assert.equal(step6.toState, null);

  // Reset restores start state
  engine.reset();
  assert.equal(engine.getCurrentState().currentState, 'D0');
  assert.equal(engine.getCurrentState().isRejected, false);
});

test('BiotechGenomicsAutomatonEngine - getTransitionTable() returns deterministic DFA rows and NFA metadata', () => {
  const engine = new BiotechGenomicsAutomatonEngine();
  engine.compileRegex('AT?');

  const table = engine.getTransitionTable();
  assert.equal(table.pattern, 'AT?');
  assert.deepEqual(table.alphabet, ['A', 'T']);
  assert.equal(table.startState, 'D0');
  assert.ok(table.acceptStates.length >= 1);
  assert.equal(table.rows.length, table.states.length);

  for (const row of table.rows) {
    assert.ok(typeof row.state === 'string');
    assert.ok(Array.isArray(row.nfaSubset));
    assert.ok(Object.prototype.hasOwnProperty.call(row.transitions, 'A'));
    assert.ok(Object.prototype.hasOwnProperty.call(row.transitions, 'T'));
  }

  assert.equal(engine.simulate('A').accepted, true);
  assert.equal(engine.simulate('AT').accepted, true);
  assert.equal(engine.simulate('ATT').accepted, false);
  assert.equal(engine.simulate('').accepted, false);
});

test('BiotechGenomicsAutomatonEngine - character classes, escaped operators, and syntax validation', () => {
  const engine = new BiotechGenomicsAutomatonEngine();

  // Character class expansion
  engine.compileRegex('[AC]T[GT]');
  assert.equal(engine.simulate('ATG').accepted, true);
  assert.equal(engine.simulate('CTT').accepted, true);
  assert.equal(engine.simulate('GTG').accepted, false);

  // Escaped regex metacharacters
  engine.compileRegex('A\\*B\\+');
  assert.equal(engine.simulate('A*B+').accepted, true);
  assert.equal(engine.simulate('AAAB').accepted, false);

  // Malformed regex errors
  assert.throws(() => engine.compileRegex('(AT'), SyntaxError);
  assert.throws(() => engine.compileRegex('AT)'), SyntaxError);
  assert.throws(() => engine.compileRegex('|ATG'), SyntaxError);
  assert.throws(() => engine.compileRegex('ATG|'), SyntaxError);
  assert.throws(() => engine.compileRegex('*ATG'), SyntaxError);
  assert.throws(() => engine.compileRegex('[]'), SyntaxError);
});

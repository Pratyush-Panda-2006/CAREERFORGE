import test from 'node:test';
import assert from 'node:assert/strict';
import { DocsPortalAutomatonEngine, parseRegex, buildThompsonNfa } from './finite-automaton.js';

test('concatenation matches exact sequences and rejects prefixes, suffixes, and partial matches', () => {
  const engine = new DocsPortalAutomatonEngine();
  engine.compileRegex('abc');

  assert.equal(engine.simulate('abc').accepted, true);
  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('abcd').accepted, false);
  assert.equal(engine.simulate('xabc').accepted, false);
  assert.equal(engine.simulate('abz').accepted, false);
});

test('alternation (union) accepts either branch and rejects unmatched strings', () => {
  const engine = new DocsPortalAutomatonEngine();
  engine.compileRegex('cat|dog');

  assert.equal(engine.simulate('cat').accepted, true);
  assert.equal(engine.simulate('dog').accepted, true);
  assert.equal(engine.simulate('ca').accepted, false);
  assert.equal(engine.simulate('dogs').accepted, false);
  assert.equal(engine.simulate('bat').accepted, false);

  engine.compileRegex('(get|post)/v(1|2)');
  assert.equal(engine.simulate('get/v1').accepted, true);
  assert.equal(engine.simulate('post/v2').accepted, true);
  assert.equal(engine.simulate('put/v1').accepted, false);
  assert.equal(engine.simulate('get/v3').accepted, false);
});

test('Kleene star closure handles zero, one, and multiple repetitions accurately', () => {
  const engine = new DocsPortalAutomatonEngine();
  engine.compileRegex('a*');

  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, true);
  assert.equal(engine.simulate('aaaa').accepted, true);
  assert.equal(engine.simulate('b').accepted, false);
  assert.equal(engine.simulate('aaab').accepted, false);

  // Classic compiler benchmark: (a|b)*abb
  engine.compileRegex('(a|b)*abb');
  assert.equal(engine.simulate('abb').accepted, true);
  assert.equal(engine.simulate('aabb').accepted, true);
  assert.equal(engine.simulate('babb').accepted, true);
  assert.equal(engine.simulate('ababb').accepted, true);
  assert.equal(engine.simulate('abababb').accepted, true);

  assert.equal(engine.simulate('').accepted, false);
  assert.equal(engine.simulate('ab').accepted, false);
  assert.equal(engine.simulate('abba').accepted, false);
  assert.equal(engine.simulate('abbc').accepted, false);
});

test('epsilon transitions and epsilon-closure work for Thompson NFA and empty patterns', () => {
  const engine = new DocsPortalAutomatonEngine();

  // Empty regex matches only empty string via ε-transition
  engine.compileRegex('');
  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('a').accepted, false);

  // Optional branch via empty alternation (|a)b*
  engine.compileRegex('(|a)b*');
  const table = engine.getTransitionTable();
  assert.ok(table.nfa.epsilonTransitions.length >= 6, 'Thompson NFA must emit explicit ε-transitions');

  const initialClosure = engine.epsilonClosure([table.nfa.startState]);
  assert.ok(initialClosure.includes(table.nfa.startState));
  assert.ok(initialClosure.length > 1, 'ε-closure should expand across Thompson ε-edges');

  assert.equal(engine.simulate('').accepted, true);
  assert.equal(engine.simulate('b').accepted, true);
  assert.equal(engine.simulate('bbb').accepted, true);
  assert.equal(engine.simulate('a').accepted, true);
  assert.equal(engine.simulate('abbb').accepted, true);
  assert.equal(engine.simulate('aa').accepted, false);
});

test('plus (+), optional (?), character classes, and escaped metacharacters behave formally', () => {
  const engine = new DocsPortalAutomatonEngine();

  engine.compileRegex('a+b?c');
  assert.equal(engine.simulate('ac').accepted, true);
  assert.equal(engine.simulate('abc').accepted, true);
  assert.equal(engine.simulate('aaabc').accepted, true);
  assert.equal(engine.simulate('bc').accepted, false);
  assert.equal(engine.simulate('abbc').accepted, false);

  engine.compileRegex('v[1-2]\\.[0-3]+');
  assert.equal(engine.simulate('v1.0').accepted, true);
  assert.equal(engine.simulate('v2.310').accepted, true);
  assert.equal(engine.simulate('v1x0').accepted, false);
  assert.equal(engine.simulate('v3.0').accepted, false);
  assert.equal(engine.simulate('v1.').accepted, false);

  engine.compileRegex('a\\*b\\+');
  assert.equal(engine.simulate('a*b+').accepted, true);
  assert.equal(engine.simulate('aaab').accepted, false);
});

test('stepChar advances deterministically, tracks dead states, and agrees with simulate()', () => {
  const engine = new DocsPortalAutomatonEngine('(0|1)*01');
  const table = engine.getTransitionTable();

  const step1 = engine.stepChar('1');
  assert.equal(step1.stepIndex, 1);
  assert.equal(step1.fromDfaState, table.dfa.startState);
  assert.equal(step1.accepted, false);
  assert.equal(step1.isDead, false);

  const step2 = engine.stepChar('0');
  assert.equal(step2.accepted, false);

  const step3 = engine.stepChar('1');
  assert.equal(step3.accepted, true);
  assert.ok(table.dfa.acceptStates.includes(step3.toDfaState));

  // Out-of-alphabet char forces dead state and remains dead on subsequent steps
  const step4 = engine.stepChar('x');
  assert.equal(step4.isDead, true);
  assert.equal(step4.toDfaState, null);
  assert.deepEqual(step4.toNfaStates, []);
  assert.equal(step4.accepted, false);

  const step5 = engine.stepChar('0');
  assert.equal(step5.isDead, true);
  assert.equal(step5.toDfaState, null);
  assert.equal(step5.accepted, false);

  // Full simulation matches step-by-step outcome
  const sim = engine.simulate('101');
  assert.equal(sim.accepted, true);
  assert.equal(sim.totalSteps, 3);
  assert.equal(sim.finalDfaState, step3.toDfaState);
});

test('getTransitionTable exposes complete NFA and DFA structures and subset mappings', () => {
  const engine = new DocsPortalAutomatonEngine('(a|b)*abb');
  const table = engine.getTransitionTable();

  assert.equal(table.pattern, '(a|b)*abb');
  assert.deepEqual(table.alphabet, ['a', 'b']);

  // Unminimized powerset DFA (Dragon Book Fig 3.36) for (a|b)*abb has 5 states
  assert.equal(table.dfa.states.length, 5);
  assert.equal(table.dfa.acceptStates.length, 1);

  for (const state of table.dfa.states) {
    assert.ok(Array.isArray(state.nfaStates) && state.nfaStates.length > 0);
    for (const sym of table.alphabet) {
      const target = table.dfa.matrix[state.id][sym];
      assert.ok(target === null || typeof target === 'string');
    }
  }

  assert.ok(table.nfa.states.length > table.dfa.states.length);
  assert.equal(table.nfa.rows.length, table.nfa.states.length);
  assert.equal(table.dfa.rows.length, table.dfa.states.length);
});

test('invalid regex syntax and improper engine calls throw descriptive errors', () => {
  const uncompiled = new DocsPortalAutomatonEngine();
  assert.throws(() => uncompiled.stepChar('a'), Error);
  assert.throws(() => uncompiled.simulate('a'), Error);
  assert.throws(() => uncompiled.getTransitionTable(), Error);

  assert.throws(() => parseRegex('(abc'), SyntaxError);
  assert.throws(() => parseRegex('abc)'), SyntaxError);
  assert.throws(() => parseRegex('*abc'), SyntaxError);
  assert.throws(() => parseRegex('a**'), SyntaxError);
  assert.throws(() => parseRegex('abc\\'), SyntaxError);
  assert.throws(() => parseRegex('[]'), SyntaxError);
  assert.throws(() => parseRegex('[z-a]'), SyntaxError);
  assert.throws(() => parseRegex('[^a]'), SyntaxError);
  assert.throws(() => parseRegex(123), TypeError);

  const engine = new DocsPortalAutomatonEngine('ab');
  assert.throws(() => engine.stepChar(''), TypeError);
  assert.throws(() => engine.stepChar('ab'), TypeError);
  assert.throws(() => engine.simulate(42), TypeError);

  const ast = parseRegex('a|b');
  const nfa = buildThompsonNfa(ast);
  assert.ok(nfa.startState && nfa.acceptState);
});

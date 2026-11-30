/**
 * Isolated unit tests for VrMetaverseHubAutomatonEngine
 * Uses node:test to validate Thompson NFA construction, Powerset DFA construction,
 * concatenation, alternation (union), Kleene star closure, epsilon transitions,
 * character-by-character stepping, transition tables, and exact string matching.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { VrMetaverseHubAutomatonEngine, EPSILON } from './finite-automaton.js';

describe('VrMetaverseHubAutomatonEngine - Concatenation', () => {
  test('compiles and matches exact literal concatenation', () => {
    const engine = new VrMetaverseHubAutomatonEngine();
    engine.compileRegex('portal');

    assert.equal(engine.simulate('portal').accepted, true);
    assert.equal(engine.simulate('porta').accepted, false);
    assert.equal(engine.simulate('portals').accepted, false);
    assert.equal(engine.simulate('xportal').accepted, false);
    assert.equal(engine.simulate('').accepted, false);
  });

  test('supports grouped concatenation across subexpressions', () => {
    const engine = new VrMetaverseHubAutomatonEngine('(vr)(hub)');

    assert.equal(engine.simulate('vrhub').accepted, true);
    assert.equal(engine.simulate('vr').accepted, false);
    assert.equal(engine.simulate('hub').accepted, false);
    assert.equal(engine.simulate('vrhub1').accepted, false);
  });
});

describe('VrMetaverseHubAutomatonEngine - Alternation (Union)', () => {
  test('matches exact branches of alternation operator |', () => {
    const engine = new VrMetaverseHubAutomatonEngine();
    engine.compileRegex('vr|xr|ar');

    assert.equal(engine.simulate('vr').accepted, true);
    assert.equal(engine.simulate('xr').accepted, true);
    assert.equal(engine.simulate('ar').accepted, true);

    assert.equal(engine.simulate('').accepted, false);
    assert.equal(engine.simulate('vrxr').accepted, false);
    assert.equal(engine.simulate('v').accepted, false);
    assert.equal(engine.simulate('mr').accepted, false);
  });

  test('combines union inside concatenated prefix/suffix groups', () => {
    const engine = new VrMetaverseHubAutomatonEngine('zone-(alpha|beta)9');

    assert.equal(engine.simulate('zone-alpha9').accepted, true);
    assert.equal(engine.simulate('zone-beta9').accepted, true);
    assert.equal(engine.simulate('zone-alphabeta9').accepted, false);
    assert.equal(engine.simulate('zone-gamma9').accepted, false);
  });
});

describe('VrMetaverseHubAutomatonEngine - Kleene Star Closure', () => {
  test('matches zero, one, and many repetitions for a*', () => {
    const engine = new VrMetaverseHubAutomatonEngine('a*');

    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, true);
    assert.equal(engine.simulate('aaaa').accepted, true);

    assert.equal(engine.simulate('b').accepted, false);
    assert.equal(engine.simulate('aab').accepted, false);
  });

  test('compiles (a|b)*abb accurately via powerset construction', () => {
    const engine = new VrMetaverseHubAutomatonEngine('(a|b)*abb');

    for (const valid of ['abb', 'aabb', 'babb', 'ababb', 'bbbabb']) {
      assert.equal(engine.simulate(valid).accepted, true, `Expected "${valid}" to be accepted`);
    }

    for (const invalid of ['', 'a', 'ab', 'aba', 'abba', 'abc', 'abbz']) {
      assert.equal(engine.simulate(invalid).accepted, false, `Expected "${invalid}" to be rejected`);
    }
  });

  test('supports Kleene plus (+) and optional (?) quantifiers', () => {
    const plusEngine = new VrMetaverseHubAutomatonEngine('(0|1)+');
    assert.equal(plusEngine.simulate('').accepted, false);
    assert.equal(plusEngine.simulate('0').accepted, true);
    assert.equal(plusEngine.simulate('10110').accepted, true);
    assert.equal(plusEngine.simulate('102').accepted, false);

    const optEngine = new VrMetaverseHubAutomatonEngine('avatar-(vr)?01');
    assert.equal(optEngine.simulate('avatar-01').accepted, true);
    assert.equal(optEngine.simulate('avatar-vr01').accepted, true);
    assert.equal(optEngine.simulate('avatar-vrvr01').accepted, false);
  });
});

describe('VrMetaverseHubAutomatonEngine - Epsilon Transitions', () => {
  test('Thompson NFA produces epsilon edges and computes epsilon-closure', () => {
    const engine = new VrMetaverseHubAutomatonEngine();
    const compiled = engine.compileRegex('a*|b');

    const epsilonEdges = compiled.nfa.transitions.filter(
      (edge) => edge.isEpsilon && edge.symbol === EPSILON
    );
    assert.ok(epsilonEdges.length > 0, 'Expected Thompson NFA to contain ε-transitions');

    const startClosure = engine.epsilonClosure([compiled.nfa.startState]);
    assert.ok(
      startClosure.includes(compiled.nfa.acceptState),
      'Start ε-closure of a*|b should reach NFA accept state without consuming input'
    );
    assert.equal(engine.simulate('').accepted, true);
  });

  test('handles empty pattern, empty group (), and explicit epsilon symbol', () => {
    const emptyPattern = new VrMetaverseHubAutomatonEngine('');
    assert.equal(emptyPattern.simulate('').accepted, true);
    assert.equal(emptyPattern.simulate('x').accepted, false);

    const emptyGroup = new VrMetaverseHubAutomatonEngine('()');
    assert.equal(emptyGroup.simulate('').accepted, true);
    assert.equal(emptyGroup.simulate('a').accepted, false);

    const explicitEps = new VrMetaverseHubAutomatonEngine(`(${EPSILON}|x)y`);
    assert.equal(explicitEps.simulate('y').accepted, true);
    assert.equal(explicitEps.simulate('xy').accepted, true);
    assert.equal(explicitEps.simulate('x').accepted, false);
  });

  test('supports empty alternation branches like a| and |a', () => {
    const rightEmpty = new VrMetaverseHubAutomatonEngine('a|');
    assert.equal(rightEmpty.simulate('').accepted, true);
    assert.equal(rightEmpty.simulate('a').accepted, true);
    assert.equal(rightEmpty.simulate('aa').accepted, false);

    const leftEmpty = new VrMetaverseHubAutomatonEngine('|b');
    assert.equal(leftEmpty.simulate('').accepted, true);
    assert.equal(leftEmpty.simulate('b').accepted, true);
    assert.equal(leftEmpty.simulate('bb').accepted, false);
  });
});

describe('VrMetaverseHubAutomatonEngine - Stepper, Transition Table & Exact Matching', () => {
  test('stepChar advances DFA deterministically and detects dead transitions', () => {
    const engine = new VrMetaverseHubAutomatonEngine('ab*c');

    const s1 = engine.stepChar('a');
    assert.equal(s1.isDead, false);
    assert.equal(s1.isAccepting, false);
    assert.equal(s1.fromState, 'q0');

    const s2 = engine.stepChar('b');
    assert.equal(s2.isDead, false);
    assert.equal(s2.isAccepting, false);

    const s3 = engine.stepChar('c');
    assert.equal(s3.isDead, false);
    assert.equal(s3.isAccepting, true);

    const s4 = engine.stepChar('c');
    assert.equal(s4.isDead, true);
    assert.equal(s4.isAccepting, false);
    assert.equal(s4.toState, null);

    // Remains dead on subsequent inputs until resetSimulation()
    const s5 = engine.stepChar('a');
    assert.equal(s5.isDead, true);
    assert.equal(s5.isAccepting, false);
  });

  test('getTransitionTable returns deterministic DFA states, alphabet, and transitions', () => {
    const engine = new VrMetaverseHubAutomatonEngine('(a|b)*abb');
    const table = engine.getTransitionTable();

    assert.equal(table.startState, 'q0');
    assert.deepEqual(table.alphabet, ['a', 'b']);
    assert.ok(table.states.length >= 4);
    assert.equal(table.acceptingStates.length, 1);

    for (const row of table.rows) {
      assert.ok(Array.isArray(row.nfaStates) && row.nfaStates.length > 0);
      for (const sym of table.alphabet) {
        const target = row.transitions[sym];
        assert.ok(target === null || table.states.includes(target));
      }
    }
  });

  test('supports character classes and escaped metacharacters for exact matching', () => {
    const engine = new VrMetaverseHubAutomatonEngine('room-[0-2]\\*[a-b]?');

    assert.equal(engine.simulate('room-0*').accepted, true);
    assert.equal(engine.simulate('room-2*a').accepted, true);
    assert.equal(engine.simulate('room-1*b').accepted, true);

    assert.equal(engine.simulate('room-3*').accepted, false);
    assert.equal(engine.simulate('room-0*c').accepted, false);
    assert.equal(engine.simulate('room-0').accepted, false);
  });

  test('throws descriptive errors for invalid patterns and invalid stepChar arguments', () => {
    const engine = new VrMetaverseHubAutomatonEngine();

    assert.throws(() => engine.compileRegex('(ab'), SyntaxError);
    assert.throws(() => engine.compileRegex('*abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('[z-a]'), SyntaxError);
    assert.throws(() => engine.compileRegex(123), TypeError);

    engine.compileRegex('vr');
    assert.throws(() => engine.stepChar(''), TypeError);
    assert.throws(() => engine.stepChar('vr'), TypeError);
  });
});

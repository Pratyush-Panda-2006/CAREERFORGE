/**
 * Isolated unit tests for CharityMicroloansAutomatonEngine
 * Covers Thompson's NFA construction, Powerset DFA construction,
 * concatenation, alternation (union), Kleene star closure,
 * epsilon transitions, step-by-step execution, transition tables,
 * and exact string matching acceptance and rejection.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CharityMicroloansAutomatonEngine, EPSILON } from './finite-automaton.js';

describe('CharityMicroloansAutomatonEngine - Concatenation', () => {
  test('compiles and matches exact literal concatenation', () => {
    const engine = new CharityMicroloansAutomatonEngine();
    engine.compileRegex('loan');

    assert.equal(engine.simulate('loan').accepted, true);
    assert.equal(engine.simulate('loa').accepted, false);
    assert.equal(engine.simulate('loans').accepted, false);
    assert.equal(engine.simulate('xloan').accepted, false);
    assert.equal(engine.simulate('').accepted, false);
  });

  test('supports concatenated parenthesized groups', () => {
    const engine = new CharityMicroloansAutomatonEngine('(mi)(cro)');

    assert.equal(engine.simulate('micro').accepted, true);
    assert.equal(engine.simulate('mi').accepted, false);
    assert.equal(engine.simulate('cro').accepted, false);
    assert.equal(engine.simulate('micros').accepted, false);
  });
});

describe('CharityMicroloansAutomatonEngine - Alternation (Union)', () => {
  test('accepts any exact branch of union operator |', () => {
    const engine = new CharityMicroloansAutomatonEngine();
    engine.compileRegex('USD|KES|INR');

    assert.equal(engine.simulate('USD').accepted, true);
    assert.equal(engine.simulate('KES').accepted, true);
    assert.equal(engine.simulate('INR').accepted, true);

    assert.equal(engine.simulate('').accepted, false);
    assert.equal(engine.simulate('USDKES').accepted, false);
    assert.equal(engine.simulate('US').accepted, false);
    assert.equal(engine.simulate('EUR').accepted, false);
  });

  test('combines union inside grouped concatenation', () => {
    const engine = new CharityMicroloansAutomatonEngine('(USD|KES)-(micro|seed)');

    assert.equal(engine.simulate('USD-micro').accepted, true);
    assert.equal(engine.simulate('KES-seed').accepted, true);
    assert.equal(engine.simulate('USD-nano').accepted, false);
    assert.equal(engine.simulate('EUR-micro').accepted, false);
  });
});

describe('CharityMicroloansAutomatonEngine - Kleene Star Closure', () => {
  test('matches zero, one, and many repetitions for a*', () => {
    const engine = new CharityMicroloansAutomatonEngine('a*');

    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, true);
    assert.equal(engine.simulate('aaaaa').accepted, true);

    assert.equal(engine.simulate('b').accepted, false);
    assert.equal(engine.simulate('aaab').accepted, false);
  });

  test('compiles classic (a|b)*abb pattern via powerset construction', () => {
    const engine = new CharityMicroloansAutomatonEngine('(a|b)*abb');

    for (const valid of ['abb', 'aabb', 'babb', 'ababb', 'bbbaabb']) {
      assert.equal(engine.simulate(valid).accepted, true, `Expected "${valid}" to be accepted`);
    }

    for (const invalid of ['', 'a', 'ab', 'aba', 'abba', 'abc', 'abbx']) {
      assert.equal(engine.simulate(invalid).accepted, false, `Expected "${invalid}" to be rejected`);
    }
  });

  test('supports Kleene plus (+) and optional (?) quantifiers', () => {
    const plusEngine = new CharityMicroloansAutomatonEngine('(0|1)+');
    assert.equal(plusEngine.simulate('').accepted, false);
    assert.equal(plusEngine.simulate('0').accepted, true);
    assert.equal(plusEngine.simulate('10110').accepted, true);
    assert.equal(plusEngine.simulate('102').accepted, false);

    const optEngine = new CharityMicroloansAutomatonEngine('aid-(fast)?ok');
    assert.equal(optEngine.simulate('aid-ok').accepted, true);
    assert.equal(optEngine.simulate('aid-fastok').accepted, true);
    assert.equal(optEngine.simulate('aid-fastfastok').accepted, false);
  });
});

describe('CharityMicroloansAutomatonEngine - Epsilon Transitions', () => {
  test('Thompson NFA creates epsilon transitions for star, union, and empty patterns', () => {
    const engine = new CharityMicroloansAutomatonEngine();
    const compiled = engine.compileRegex('a*|b');

    const epsilonEdges = compiled.nfa.transitions.filter((t) => t.isEpsilon && t.symbol === EPSILON);
    assert.ok(epsilonEdges.length > 0, 'Expected Thompson NFA to contain ε-transitions');

    const startClosure = engine.epsilonClosure([compiled.nfa.startState]);
    assert.ok(
      startClosure.includes(compiled.nfa.acceptState),
      'Start ε-closure for a*|b should reach NFA accept state without consuming input'
    );
    assert.equal(engine.simulate('').accepted, true);
  });

  test('handles empty pattern, empty group (), explicit ε, and \\e escape', () => {
    const emptyEngine = new CharityMicroloansAutomatonEngine('');
    assert.equal(emptyEngine.simulate('').accepted, true);
    assert.equal(emptyEngine.simulate('a').accepted, false);

    const emptyGroupEngine = new CharityMicroloansAutomatonEngine('()');
    assert.equal(emptyGroupEngine.simulate('').accepted, true);
    assert.equal(emptyGroupEngine.simulate('x').accepted, false);

    const explicitEps = new CharityMicroloansAutomatonEngine('(ε|a)b');
    assert.equal(explicitEps.simulate('b').accepted, true);
    assert.equal(explicitEps.simulate('ab').accepted, true);
    assert.equal(explicitEps.simulate('aab').accepted, false);

    const escapedEps = new CharityMicroloansAutomatonEngine('(\\e|x)y');
    assert.equal(escapedEps.simulate('y').accepted, true);
    assert.equal(escapedEps.simulate('xy').accepted, true);
  });

  test('terminates cleanly on cyclic epsilon closures such as (ε|a)*', () => {
    const engine = new CharityMicroloansAutomatonEngine('(ε|a)*');
    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('aaa').accepted, true);
    assert.equal(engine.simulate('ab').accepted, false);
  });
});

describe('CharityMicroloansAutomatonEngine - Step Debugger & Transition Table', () => {
  test('stepChar advances state machine character-by-character and detects dead transitions', () => {
    const engine = new CharityMicroloansAutomatonEngine();
    engine.compileRegex('a(b|c)*d');

    const s1 = engine.stepChar('a');
    assert.equal(s1.valid, true);
    assert.equal(s1.isAccepting, false);
    assert.ok(s1.toState !== null);

    const s2 = engine.stepChar('b');
    assert.equal(s2.valid, true);
    assert.equal(s2.isAccepting, false);

    const s3 = engine.stepChar('c');
    assert.equal(s3.valid, true);
    assert.equal(s3.isAccepting, false);

    const s4 = engine.stepChar('d');
    assert.equal(s4.valid, true);
    assert.equal(s4.isAccepting, true);

    // Stepping past 'd' has no outgoing transition from accept state -> dead state
    const s5 = engine.stepChar('d');
    assert.equal(s5.valid, false);
    assert.equal(s5.isDead, true);
    assert.equal(s5.isAccepting, false);
    assert.equal(s5.toState, null);
  });

  test('rejects out-of-alphabet characters via stepChar and stays dead on subsequent steps', () => {
    const engine = new CharityMicroloansAutomatonEngine('ab');
    const step1 = engine.stepChar('a');
    assert.equal(step1.valid, true);

    const step2 = engine.stepChar('z');
    assert.equal(step2.valid, false);
    assert.equal(step2.isDead, true);
    assert.equal(engine.accepted, false);

    const step3 = engine.stepChar('b');
    assert.equal(step3.valid, false);
    assert.equal(step3.isDead, true);
    assert.equal(step3.fromState, null);
  });

  test('getTransitionTable exposes complete DFA states, alphabet, and NFA metadata', () => {
    const engine = new CharityMicroloansAutomatonEngine('(a|b)*abb');
    const table = engine.getTransitionTable();

    assert.equal(table.pattern, '(a|b)*abb');
    assert.deepEqual(table.alphabet, ['a', 'b']);
    assert.ok(table.states.length >= 4);
    assert.equal(table.startState, 'D0');
    assert.equal(table.acceptingStates.length, 1);

    for (const state of table.states) {
      assert.ok(Array.isArray(state.nfaStates) && state.nfaStates.length > 0);
      assert.ok(Object.prototype.hasOwnProperty.call(state.transitions, 'a'));
      assert.ok(Object.prototype.hasOwnProperty.call(state.transitions, 'b'));
    }

    assert.ok(table.nfa.states.length > table.states.length);
    assert.ok(table.nfa.transitions.some((t) => t.isEpsilon));
  });

  test('supports escaped operators and character classes for microloan IDs', () => {
    const escaped = new CharityMicroloansAutomatonEngine('LN-[0-9]+\\.[a-c]?');
    assert.equal(escaped.simulate('LN-4092.a').accepted, true);
    assert.equal(escaped.simulate('LN-7.').accepted, true);
    assert.equal(escaped.simulate('LN-7x').accepted, false);
    assert.equal(escaped.simulate('LN-7.d').accepted, false);
  });

  test('throws descriptive errors for invalid regex syntax or invalid calls', () => {
    const engine = new CharityMicroloansAutomatonEngine();
    assert.throws(() => engine.stepChar('a'), /compileRegex/);
    assert.throws(() => engine.compileRegex('(a|b'), SyntaxError);
    assert.throws(() => engine.compileRegex('a)'), SyntaxError);
    assert.throws(() => engine.compileRegex('*abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('a|'), SyntaxError);
    assert.throws(() => engine.compileRegex('|a'), SyntaxError);
    assert.throws(() => engine.compileRegex('a**'), SyntaxError);
    assert.throws(() => engine.compileRegex('[z-a]'), SyntaxError);
    assert.throws(() => engine.compileRegex('[]'), SyntaxError);
    assert.throws(() => engine.compileRegex('[^a]'), SyntaxError);
    assert.throws(() => engine.compileRegex('abc\\'), SyntaxError);
    assert.throws(() => engine.compileRegex(123), TypeError);

    engine.compileRegex('a');
    assert.throws(() => engine.stepChar('ab'), TypeError);
    assert.throws(() => engine.stepChar(''), TypeError);
    assert.throws(() => engine.simulate(42), TypeError);
  });
});

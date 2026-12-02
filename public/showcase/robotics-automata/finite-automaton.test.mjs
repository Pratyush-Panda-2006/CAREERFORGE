/**
 * Unit tests for RoboticsAutomataAutomatonEngine
 * Covers Thompson's NFA construction, Powerset DFA construction,
 * concatenation, alternation (union), Kleene star closure,
 * epsilon transitions, step-by-step execution, transition tables,
 * and exact string matching acceptance and rejection.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsAutomataAutomatonEngine, EPSILON } from './finite-automaton.js';

describe('RoboticsAutomataAutomatonEngine - Concatenation', () => {
  test('compiles and matches exact literal concatenation', () => {
    const engine = new RoboticsAutomataAutomatonEngine();
    engine.compileRegex('robot');

    assert.equal(engine.simulate('robot').accepted, true);
    assert.equal(engine.simulate('robo').accepted, false);
    assert.equal(engine.simulate('robots').accepted, false);
    assert.equal(engine.simulate('xrobot').accepted, false);
    assert.equal(engine.simulate('').accepted, false);
  });

  test('supports concatenated parenthesized groups', () => {
    const engine = new RoboticsAutomataAutomatonEngine('(ab)(cd)');

    assert.equal(engine.simulate('abcd').accepted, true);
    assert.equal(engine.simulate('ab').accepted, false);
    assert.equal(engine.simulate('cd').accepted, false);
    assert.equal(engine.simulate('abcde').accepted, false);
  });
});

describe('RoboticsAutomataAutomatonEngine - Alternation (Union)', () => {
  test('accepts any exact branch of union operator |', () => {
    const engine = new RoboticsAutomataAutomatonEngine();
    engine.compileRegex('go|stop|halt');

    assert.equal(engine.simulate('go').accepted, true);
    assert.equal(engine.simulate('stop').accepted, true);
    assert.equal(engine.simulate('halt').accepted, true);

    assert.equal(engine.simulate('').accepted, false);
    assert.equal(engine.simulate('gostop').accepted, false);
    assert.equal(engine.simulate('st').accepted, false);
    assert.equal(engine.simulate('halted').accepted, false);
  });

  test('combines union inside grouped concatenation', () => {
    const engine = new RoboticsAutomataAutomatonEngine('cmd-(a|b)1');

    assert.equal(engine.simulate('cmd-a1').accepted, true);
    assert.equal(engine.simulate('cmd-b1').accepted, true);
    assert.equal(engine.simulate('cmd-ab1').accepted, false);
    assert.equal(engine.simulate('cmd-c1').accepted, false);
  });
});

describe('RoboticsAutomataAutomatonEngine - Kleene Star Closure', () => {
  test('matches zero, one, and many repetitions for a*', () => {
    const engine = new RoboticsAutomataAutomatonEngine('a*');

    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, true);
    assert.equal(engine.simulate('aaaaa').accepted, true);

    assert.equal(engine.simulate('b').accepted, false);
    assert.equal(engine.simulate('aaab').accepted, false);
  });

  test('compiles classic (a|b)*abb pattern via powerset construction', () => {
    const engine = new RoboticsAutomataAutomatonEngine('(a|b)*abb');

    for (const valid of ['abb', 'aabb', 'babb', 'ababb', 'bbbaabb']) {
      assert.equal(engine.simulate(valid).accepted, true, `Expected "${valid}" to be accepted`);
    }

    for (const invalid of ['', 'a', 'ab', 'aba', 'abba', 'abc', 'abbx']) {
      assert.equal(engine.simulate(invalid).accepted, false, `Expected "${invalid}" to be rejected`);
    }
  });

  test('supports Kleene plus (+) and optional (?) quantifiers', () => {
    const plusEngine = new RoboticsAutomataAutomatonEngine('(0|1)+');
    assert.equal(plusEngine.simulate('').accepted, false);
    assert.equal(plusEngine.simulate('0').accepted, true);
    assert.equal(plusEngine.simulate('10110').accepted, true);
    assert.equal(plusEngine.simulate('102').accepted, false);

    const optEngine = new RoboticsAutomataAutomatonEngine('nav-(fast)?ok');
    assert.equal(optEngine.simulate('nav-ok').accepted, true);
    assert.equal(optEngine.simulate('nav-fastok').accepted, true);
    assert.equal(optEngine.simulate('nav-fastfastok').accepted, false);
  });
});

describe('RoboticsAutomataAutomatonEngine - Epsilon Transitions', () => {
  test('Thompson NFA creates epsilon transitions for star, union, and empty patterns', () => {
    const engine = new RoboticsAutomataAutomatonEngine();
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

  test('handles explicit epsilon symbol and empty pattern exact match', () => {
    const emptyEngine = new RoboticsAutomataAutomatonEngine('');
    assert.equal(emptyEngine.simulate('').accepted, true);
    assert.equal(emptyEngine.simulate('a').accepted, false);

    const explicitEps = new RoboticsAutomataAutomatonEngine('(ε|a)b');
    assert.equal(explicitEps.simulate('b').accepted, true);
    assert.equal(explicitEps.simulate('ab').accepted, true);
    assert.equal(explicitEps.simulate('aab').accepted, false);
  });
});

describe('RoboticsAutomataAutomatonEngine - Step Debugger & Transition Table', () => {
  test('stepChar advances state machine character-by-character and detects dead transitions', () => {
    const engine = new RoboticsAutomataAutomatonEngine();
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

  test('rejects out-of-alphabet characters via stepChar', () => {
    const engine = new RoboticsAutomataAutomatonEngine('ab');
    const step1 = engine.stepChar('a');
    assert.equal(step1.valid, true);

    const step2 = engine.stepChar('z');
    assert.equal(step2.valid, false);
    assert.equal(step2.isDead, true);
    assert.equal(engine.accepted, false);
  });

  test('getTransitionTable exposes complete DFA states, alphabet, and NFA metadata', () => {
    const engine = new RoboticsAutomataAutomatonEngine('(a|b)*abb');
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

  test('supports escaped operators and character classes', () => {
    const escaped = new RoboticsAutomataAutomatonEngine('v[0-2]\\.[0-9]+');
    assert.equal(escaped.simulate('v1.42').accepted, true);
    assert.equal(escaped.simulate('v2.0').accepted, true);
    assert.equal(escaped.simulate('v1x42').accepted, false);
    assert.equal(escaped.simulate('v3.0').accepted, false);
  });

  test('throws descriptive errors for invalid regex syntax or invalid calls', () => {
    const engine = new RoboticsAutomataAutomatonEngine();
    assert.throws(() => engine.stepChar('a'), /compileRegex/);
    assert.throws(() => engine.compileRegex('(a|b'), SyntaxError);
    assert.throws(() => engine.compileRegex('*abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('a|'), SyntaxError);
    assert.throws(() => engine.compileRegex('a**'), SyntaxError);

    engine.compileRegex('a');
    assert.throws(() => engine.stepChar('ab'), TypeError);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CharityMicroloansAutomatonEngine, EPSILON } from './finite-automaton.js';

describe('CharityMicroloansAutomatonEngine (Issue #4746)', () => {
  it('compiles and validates exact concatenation patterns', () => {
    const engine = new CharityMicroloansAutomatonEngine('ab');

    assert.equal(engine.simulate('ab').accepted, true);
    assert.equal(engine.simulate('').accepted, false);
    assert.equal(engine.simulate('a').accepted, false);
    assert.equal(engine.simulate('b').accepted, false);
    assert.equal(engine.simulate('abc').accepted, false);
    assert.equal(engine.simulate('aab').accepted, false);

    engine.compileRegex('(ab)(cd)');
    assert.equal(engine.simulate('abcd').accepted, true);
    assert.equal(engine.simulate('abc').accepted, false);
    assert.equal(engine.simulate('abcde').accepted, false);
  });

  it('compiles and validates alternation (union) expressions', () => {
    const engine = new CharityMicroloansAutomatonEngine();
    engine.compileRegex('USD|EUR|KES');

    assert.equal(engine.simulate('USD').accepted, true);
    assert.equal(engine.simulate('EUR').accepted, true);
    assert.equal(engine.simulate('KES').accepted, true);
    assert.equal(engine.simulate('GBP').accepted, false);
    assert.equal(engine.simulate('US').accepted, false);
    assert.equal(engine.simulate('USDA').accepted, false);

    engine.compileRegex('a(b|c)d');
    assert.equal(engine.simulate('abd').accepted, true);
    assert.equal(engine.simulate('acd').accepted, true);
    assert.equal(engine.simulate('ad').accepted, false);
    assert.equal(engine.simulate('abcd').accepted, false);
  });

  it('compiles and validates Kleene star closure (*), plus (+), and optional (?)', () => {
    const engine = new CharityMicroloansAutomatonEngine('a*');

    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, true);
    assert.equal(engine.simulate('aaaa').accepted, true);
    assert.equal(engine.simulate('b').accepted, false);
    assert.equal(engine.simulate('aab').accepted, false);

    engine.compileRegex('a(b|c)*d');
    assert.equal(engine.simulate('ad').accepted, true);
    assert.equal(engine.simulate('abd').accepted, true);
    assert.equal(engine.simulate('acccbbd').accepted, true);
    assert.equal(engine.simulate('ab').accepted, false);
    assert.equal(engine.simulate('abdx').accepted, false);

    engine.compileRegex('LN-[0-9]+');
    assert.equal(engine.simulate('LN-1').accepted, true);
    assert.equal(engine.simulate('LN-482190').accepted, true);
    assert.equal(engine.simulate('LN-').accepted, false);
    assert.equal(engine.simulate('X-LN-4821').accepted, false);

    engine.compileRegex('V(OUCH)?-OK');
    assert.equal(engine.simulate('V-OK').accepted, true);
    assert.equal(engine.simulate('VOUCH-OK').accepted, true);
    assert.equal(engine.simulate('VOUCH-NO').accepted, false);
  });

  it('produces explicit Thompson epsilon transitions and computes epsilon closures accurately', () => {
    const engine = new CharityMicroloansAutomatonEngine('(a|b)*c');
    const table = engine.getTransitionTable();

    assert.ok(table.nfa.epsilonTransitions.length > 0, 'NFA must include epsilon transitions');
    const hasEpsilonEdge = table.nfa.states.some((s) =>
      s.transitions.some((t) => t.isEpsilon === true && t.symbol === null && t.label === EPSILON)
    );
    assert.equal(hasEpsilonEdge, true);

    // Start DFA state D0 must contain the full epsilon closure including the start of 'c'
    const startDfa = table.states.find((s) => s.id === table.startState);
    assert.ok(startDfa.nfaStates.length >= 3, 'Epsilon closure at start should span multiple NFA states');
    assert.equal(startDfa.isAccept, false);

    assert.equal(engine.simulate('c').accepted, true);
    assert.equal(engine.simulate('ababbac').accepted, true);
    assert.equal(engine.simulate('abab').accepted, false);

    // Empty regex matches empty string via epsilon transition
    engine.compileRegex('');
    const emptyTable = engine.getTransitionTable();
    assert.equal(emptyTable.nfa.epsilonTransitions.length, 1);
    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, false);
  });

  it('performs powerset subset construction for nondeterministic patterns like (0|1)*1(0|1)', () => {
    const engine = new CharityMicroloansAutomatonEngine('(0|1)*1(0|1)');
    const table = engine.getTransitionTable();

    assert.deepEqual(table.alphabet, ['0', '1']);
    assert.ok(table.states.length >= 4);
    assert.ok(table.acceptStates.length >= 1);

    assert.equal(engine.simulate('10').accepted, true);
    assert.equal(engine.simulate('11').accepted, true);
    assert.equal(engine.simulate('0010').accepted, true);
    assert.equal(engine.simulate('1111').accepted, true);

    assert.equal(engine.simulate('').accepted, false);
    assert.equal(engine.simulate('1').accepted, false);
    assert.equal(engine.simulate('00').accepted, false);
    assert.equal(engine.simulate('100').accepted, false);
  });

  it('steps character-by-character with stepChar(char) and transitions to dead state on invalid input', () => {
    const engine = new CharityMicroloansAutomatonEngine('a(b|c)*d');
    const initial = engine.getSimulationState();
    assert.equal(initial.currentDfaState, 'D0');
    assert.equal(initial.accepted, false);

    const s1 = engine.stepChar('a');
    assert.equal(s1.step, 1);
    assert.equal(s1.fromState, 'D0');
    assert.ok(s1.toState !== null);
    assert.equal(s1.accepted, false);
    assert.equal(s1.isDead, false);

    const s2 = engine.stepChar('b');
    assert.equal(s2.step, 2);
    assert.equal(s2.isDead, false);
    assert.equal(s2.accepted, false);

    const s3 = engine.stepChar('d');
    assert.equal(s3.step, 3);
    assert.equal(s3.accepted, true);
    assert.equal(s3.status, 'accepted');

    // Stepping with a character outside the alphabet (or invalid transition) enters dead state and stays dead
    const s4 = engine.stepChar('z');
    assert.equal(s4.toState, null);
    assert.equal(s4.isDead, true);
    assert.equal(s4.accepted, false);
    assert.equal(s4.status, 'dead');

    const s5 = engine.stepChar('d');
    assert.equal(s5.fromState, null);
    assert.equal(s5.toState, null);
    assert.equal(s5.isDead, true);
    assert.equal(s5.accepted, false);

    // Resetting restores start state
    const reset = engine.resetSimulation();
    assert.equal(reset.currentDfaState, 'D0');
    assert.equal(reset.step, 0);
    assert.equal(reset.consumed, '');
  });

  it('supports escaped metacharacters and returns complete transition tables', () => {
    const engine = new CharityMicroloansAutomatonEngine('\\(a\\+b\\)\\*');
    assert.equal(engine.simulate('(a+b)*').accepted, true);
    assert.equal(engine.simulate('aaab').accepted, false);

    const table = engine.getTransitionTable();
    assert.equal(table.pattern, '\\(a\\+b\\)\\*');
    assert.equal(table.startState, 'D0');
    assert.equal(table.acceptStates.length, 1);
    assert.ok(Array.isArray(table.states));
    for (const state of table.states) {
      assert.ok(Array.isArray(state.nfaStates));
      assert.equal(typeof state.transitions, 'object');
    }
  });

  it('throws clear errors on uncompiled usage and invalid regex or step inputs', () => {
    const uncompiled = new CharityMicroloansAutomatonEngine();
    assert.throws(() => uncompiled.stepChar('a'), /compileRegex/);
    assert.throws(() => uncompiled.simulate('a'), /compileRegex/);
    assert.throws(() => uncompiled.getTransitionTable(), /compileRegex/);

    assert.throws(() => new CharityMicroloansAutomatonEngine('(abc'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('abc)'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('*abc'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('a**'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('[z-a]'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('[]'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine('abc\\'), SyntaxError);
    assert.throws(() => new CharityMicroloansAutomatonEngine(123), TypeError);

    const engine = new CharityMicroloansAutomatonEngine('a');
    assert.throws(() => engine.stepChar(''), TypeError);
    assert.throws(() => engine.stepChar('ab'), TypeError);
    assert.throws(() => engine.simulate(null), TypeError);
  });
});

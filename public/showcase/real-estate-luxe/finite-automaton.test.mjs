import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RealEstateLuxeAutomatonEngine, EPSILON } from './finite-automaton.js';

describe('RealEstateLuxeAutomatonEngine', () => {
  it('compiles and validates exact concatenation patterns', () => {
    const engine = new RealEstateLuxeAutomatonEngine();
    engine.compileRegex('DEED-42');

    assert.equal(engine.simulate('DEED-42').accepted, true);

    // Exact string matching: reject prefixes, suffixes, and substrings
    assert.equal(engine.simulate('').accepted, false);
    assert.equal(engine.simulate('DEED-4').accepted, false);
    assert.equal(engine.simulate('DEED-420').accepted, false);
    assert.equal(engine.simulate('XDEED-42').accepted, false);
    assert.equal(engine.simulate('deed-42').accepted, false);
  });

  it('handles alternation (union) branches accurately', () => {
    const engine = new RealEstateLuxeAutomatonEngine('(NY|LA|MIA)-01');

    assert.equal(engine.simulate('NY-01').accepted, true);
    assert.equal(engine.simulate('LA-01').accepted, true);
    assert.equal(engine.simulate('MIA-01').accepted, true);

    assert.equal(engine.simulate('SF-01').accepted, false);
    assert.equal(engine.simulate('NYLA-01').accepted, false);
    assert.equal(engine.simulate('NY-011').accepted, false);
    assert.equal(engine.simulate('-01').accepted, false);
  });

  it('supports Kleene star closure including zero-repetition and nested closures', () => {
    const starOnly = new RealEstateLuxeAutomatonEngine('a*');
    assert.equal(starOnly.simulate('').accepted, true);
    assert.equal(starOnly.simulate('a').accepted, true);
    assert.equal(starOnly.simulate('aaaaa').accepted, true);
    assert.equal(starOnly.simulate('b').accepted, false);
    assert.equal(starOnly.simulate('aab').accepted, false);

    const classic = new RealEstateLuxeAutomatonEngine('(a|b)*abb');
    assert.equal(classic.simulate('abb').accepted, true);
    assert.equal(classic.simulate('aabb').accepted, true);
    assert.equal(classic.simulate('babb').accepted, true);
    assert.equal(classic.simulate('ababaabb').accepted, true);

    assert.equal(classic.simulate('').accepted, false);
    assert.equal(classic.simulate('ab').accepted, false);
    assert.equal(classic.simulate('abba').accepted, false);
    assert.equal(classic.simulate('abcabb').accepted, false);

    // Nested Kleene star must terminate without infinite epsilon loops
    const nested = new RealEstateLuxeAutomatonEngine('(a*b*)*');
    assert.equal(nested.simulate('').accepted, true);
    assert.equal(nested.simulate('aaabbba').accepted, true);
    assert.equal(nested.simulate('c').accepted, false);
  });

  it('constructs explicit Thompson epsilon transitions and supports ?, +, and empty regex', () => {
    const engine = new RealEstateLuxeAutomatonEngine();

    // Empty pattern accepts only the empty string via epsilon transition
    engine.compileRegex('');
    const emptyTable = engine.getTransitionTable();
    assert.ok(emptyTable.nfa.epsilonTransitions.length >= 1);
    assert.equal(
      emptyTable.nfa.transitions[emptyTable.nfa.startState].some((e) => e.symbol === EPSILON),
      true,
    );
    assert.equal(engine.simulate('').accepted, true);
    assert.equal(engine.simulate('a').accepted, false);

    // Optional (?) and Plus (+) closures via epsilon bypass/loop
    engine.compileRegex('ESC-[0-9]+(-[A-Z])?');
    const table = engine.getTransitionTable();
    assert.ok(table.nfa.epsilonTransitions.length > 0);
    assert.equal(engine.simulate('ESC-409').accepted, true);
    assert.equal(engine.simulate('ESC-409-A').accepted, true);
    assert.equal(engine.simulate('ESC-').accepted, false);
    assert.equal(engine.simulate('ESC-409-').accepted, false);
    assert.equal(engine.simulate('ESC-409-AB').accepted, false);
  });

  it('steps character-by-character with stepChar() and enters dead state on mismatch', () => {
    const engine = new RealEstateLuxeAutomatonEngine('(PH|VL)-(A|B)*');

    const step1 = engine.stepChar('P');
    assert.equal(step1.stepIndex, 1);
    assert.equal(step1.char, 'P');
    assert.equal(step1.accepted, false);
    assert.equal(step1.rejected, false);
    assert.ok(step1.toState !== null);

    const step2 = engine.stepChar('H');
    assert.equal(step2.accepted, false);
    assert.equal(step2.rejected, false);

    const step3 = engine.stepChar('-');
    assert.equal(step3.accepted, true); // zero repetitions of (A|B)* is valid
    assert.equal(step3.rejected, false);

    const step4 = engine.stepChar('B');
    assert.equal(step4.accepted, true);

    // Invalid character forces transition into dead/rejected state
    const badStep = engine.stepChar('Z');
    assert.equal(badStep.accepted, false);
    assert.equal(badStep.rejected, true);
    assert.equal(badStep.dead, true);
    assert.equal(badStep.toState, null);

    // Subsequent step remains rejected even if character is in alphabet
    const afterDead = engine.stepChar('A');
    assert.equal(afterDead.accepted, false);
    assert.equal(afterDead.rejected, true);
    assert.equal(afterDead.toState, null);

    // Reset restores start state
    const snap = engine.reset();
    assert.equal(snap.currentState, engine.getTransitionTable().startState);
    assert.equal(snap.dead, false);
    assert.equal(snap.stepIndex, 0);
  });

  it('exposes deterministic DFA and NFA metadata via getTransitionTable()', () => {
    const engine = new RealEstateLuxeAutomatonEngine('a(b|c)*');
    const table = engine.getTransitionTable();

    assert.equal(table.compiled, true);
    assert.equal(table.pattern, 'a(b|c)*');
    assert.deepEqual(table.alphabet, ['a', 'b', 'c']);
    assert.equal(table.startState, 'S0');
    assert.ok(table.acceptStates.length >= 1);

    // Every DFA state has deterministic entries for all alphabet symbols
    for (const state of table.states) {
      assert.ok(Array.isArray(state.nfaStates));
      assert.ok(state.nfaStates.length >= 1);
      for (const sym of table.alphabet) {
        const target = table.transitions[state.id][sym];
        assert.ok(target === null || typeof target === 'string');
      }
    }

    // Start state cannot accept before reading 'a'; after 'a' it accepts and stays accepting on 'b'/'c'
    assert.equal(table.acceptStates.includes(table.startState), false);
    const afterA = table.transitions[table.startState].a;
    assert.ok(afterA !== null);
    assert.equal(table.acceptStates.includes(afterA), true);

    const afterAB = table.transitions[afterA].b;
    const afterAC = table.transitions[afterA].c;
    assert.ok(afterAB !== null && afterAC !== null);
    assert.equal(table.acceptStates.includes(afterAB), true);
    assert.equal(table.acceptStates.includes(afterAC), true);
    assert.equal(table.transitions[afterAB].b, afterAB);
    assert.equal(table.transitions[afterAC].c, afterAC);
  });

  it('rejects malformed regular expressions and invalid inputs with clear errors', () => {
    const engine = new RealEstateLuxeAutomatonEngine();

    assert.throws(() => engine.compileRegex('(abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('abc)'), SyntaxError);
    assert.throws(() => engine.compileRegex('*abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('a**'), SyntaxError);
    assert.throws(() => engine.compileRegex('[z-a]'), SyntaxError);
    assert.throws(() => engine.compileRegex('[]'), SyntaxError);
    assert.throws(() => engine.compileRegex('abc\\'), SyntaxError);
    assert.throws(() => engine.compileRegex(123), TypeError);

    engine.compileRegex('ab');
    assert.throws(() => engine.stepChar('ab'), TypeError);
    assert.throws(() => engine.stepChar(''), TypeError);
    assert.throws(() => engine.simulate(null), TypeError);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusAutomatonEngine } from './finite-automaton.js';

describe('SmartIotNexusAutomatonEngine', () => {
  it('supports concatenation with exact string matching acceptance and rejection', () => {
    const engine = new SmartIotNexusAutomatonEngine();
    engine.compileRegex('IOT-42');

    assert.strictEqual(engine.simulate('IOT-42').accepted, true);
    assert.strictEqual(engine.simulate('IOT-4').accepted, false);
    assert.strictEqual(engine.simulate('IOT-420').accepted, false);
    assert.strictEqual(engine.simulate('XIOT-42').accepted, false);
    assert.strictEqual(engine.simulate('').accepted, false);
  });

  it('supports alternation (union) across branches', () => {
    const engine = new SmartIotNexusAutomatonEngine();
    engine.compileRegex('OK|WARN|ERR');

    assert.strictEqual(engine.simulate('OK').accepted, true);
    assert.strictEqual(engine.simulate('WARN').accepted, true);
    assert.strictEqual(engine.simulate('ERR').accepted, true);

    assert.strictEqual(engine.simulate('').accepted, false);
    assert.strictEqual(engine.simulate('OKWARN').accepted, false);
    assert.strictEqual(engine.simulate('INFO').accepted, false);
    assert.strictEqual(engine.simulate('WA').accepted, false);
  });

  it('supports Kleene star closure including empty, single, and repeated sequences', () => {
    const engine = new SmartIotNexusAutomatonEngine();
    engine.compileRegex('a(bc)*d');

    assert.strictEqual(engine.simulate('ad').accepted, true);
    assert.strictEqual(engine.simulate('abcd').accepted, true);
    assert.strictEqual(engine.simulate('abcbcbcd').accepted, true);

    assert.strictEqual(engine.simulate('abd').accepted, false);
    assert.strictEqual(engine.simulate('abcc').accepted, false);
    assert.strictEqual(engine.simulate('').accepted, false);

    engine.compileRegex('a*');
    assert.strictEqual(engine.simulate('').accepted, true);
    assert.strictEqual(engine.simulate('a').accepted, true);
    assert.strictEqual(engine.simulate('aaaa').accepted, true);
    assert.strictEqual(engine.simulate('aaab').accepted, false);
  });

  it('constructs Thompson NFA epsilon transitions and collapses them in subset DFA', () => {
    const engine = new SmartIotNexusAutomatonEngine();
    engine.compileRegex('(a|b)*abb');

    const table = engine.getTransitionTable();
    assert.ok(table.nfa, 'Expected NFA metadata in transition table');

    const hasEpsilonEdges = Object.values(table.nfa.epsilonTransitions).some(
      (targets) => targets.length > 0
    );
    assert.strictEqual(hasEpsilonEdges, true);

    assert.deepEqual(table.alphabet, ['a', 'b']);
    assert.strictEqual(table.startState, 'q0');
    assert.ok(table.acceptStates.length >= 1);

    // Classic (a|b)*abb acceptance & rejection checks
    assert.strictEqual(engine.simulate('abb').accepted, true);
    assert.strictEqual(engine.simulate('aabb').accepted, true);
    assert.strictEqual(engine.simulate('babb').accepted, true);
    assert.strictEqual(engine.simulate('abababb').accepted, true);

    assert.strictEqual(engine.simulate('').accepted, false);
    assert.strictEqual(engine.simulate('ab').accepted, false);
    assert.strictEqual(engine.simulate('abba').accepted, false);
    assert.strictEqual(engine.simulate('abc').accepted, false);
  });

  it('handles epsilon-only and optional/plus quantifiers accurately', () => {
    const engine = new SmartIotNexusAutomatonEngine();

    engine.compileRegex('');
    assert.strictEqual(engine.simulate('').accepted, true);
    assert.strictEqual(engine.simulate('a').accepted, false);

    engine.compileRegex('colou?r');
    assert.strictEqual(engine.simulate('color').accepted, true);
    assert.strictEqual(engine.simulate('colour').accepted, true);
    assert.strictEqual(engine.simulate('colouur').accepted, false);

    engine.compileRegex('TX-[0-9]+');
    assert.strictEqual(engine.simulate('TX-0').accepted, true);
    assert.strictEqual(engine.simulate('TX-907').accepted, true);
    assert.strictEqual(engine.simulate('TX-').accepted, false);
    assert.strictEqual(engine.simulate('TX-9A').accepted, false);
  });

  it('steps character-by-character via stepChar and enters dead state on invalid symbol', () => {
    const engine = new SmartIotNexusAutomatonEngine();
    engine.compileRegex('ab*c');

    const step1 = engine.stepChar('a');
    assert.strictEqual(step1.step, 1);
    assert.strictEqual(step1.isDead, false);
    assert.strictEqual(step1.isAccepting, false);
    assert.ok(step1.toState !== null);

    const step2 = engine.stepChar('b');
    assert.strictEqual(step2.step, 2);
    assert.strictEqual(step2.isDead, false);
    assert.strictEqual(step2.isAccepting, false);

    const step3 = engine.stepChar('c');
    assert.strictEqual(step3.step, 3);
    assert.strictEqual(step3.isDead, false);
    assert.strictEqual(step3.isAccepting, true);

    const step4 = engine.stepChar('z');
    assert.strictEqual(step4.step, 4);
    assert.strictEqual(step4.isDead, true);
    assert.strictEqual(step4.toState, null);
    assert.strictEqual(step4.isAccepting, false);
  });

  it('exposes complete DFA transition table via getTransitionTable()', () => {
    const engine = new SmartIotNexusAutomatonEngine();
    engine.compileRegex('a|b');

    const table = engine.getTransitionTable();
    assert.strictEqual(table.pattern, 'a|b');
    assert.deepEqual(table.alphabet, ['a', 'b']);
    assert.strictEqual(table.startState, 'q0');
    assert.strictEqual(table.rows.length, table.states.length);

    const startRow = table.rows.find((r) => r.state === 'q0');
    assert.ok(startRow);
    assert.strictEqual(startRow.isStart, true);
    assert.strictEqual(startRow.isAccept, false);

    const nextA = table.transitions.q0.a;
    const nextB = table.transitions.q0.b;
    assert.ok(table.acceptStates.includes(nextA));
    assert.ok(table.acceptStates.includes(nextB));
    assert.strictEqual(table.transitions[nextA].a, null);
  });

  it('throws descriptive errors on malformed regexes or invalid usage', () => {
    const engine = new SmartIotNexusAutomatonEngine();

    assert.throws(() => engine.stepChar('a'), /No regular expression compiled/);
    assert.throws(() => engine.simulate('a'), /No regular expression compiled/);
    assert.throws(() => engine.compileRegex('(abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('abc)'), SyntaxError);
    assert.throws(() => engine.compileRegex('*abc'), SyntaxError);
    assert.throws(() => engine.compileRegex('[9-0]'), SyntaxError);
    assert.throws(() => engine.compileRegex('abc\\'), SyntaxError);

    engine.compileRegex('a');
    assert.throws(() => engine.stepChar('ab'), TypeError);
    assert.throws(() => engine.stepChar(''), TypeError);
  });
});

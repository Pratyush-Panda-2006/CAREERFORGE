/**
 * Virtual Museum 3D — Finite Automaton Unit Tests
 * Tests regex parsing, Thompson's ε-NFA construction, powerset DFA construction,
 * concatenation, alternation (union), Kleene star closure, epsilon transitions,
 * step-by-step simulation, and exact string matching acceptance/rejection.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { VirtualMuseum3dAutomatonEngine, EPSILON } from './finite-automaton.js';

describe('VirtualMuseum3dAutomatonEngine', () => {
  let engine;

  beforeEach(() => {
    engine = new VirtualMuseum3dAutomatonEngine();
  });

  describe('Concatenation', () => {
    it('compiles and matches exact concatenated sequences', () => {
      engine.compileRegex('museum3d');

      assert.equal(engine.simulate('museum3d').accepted, true);
      assert.equal(engine.simulate('museum').accepted, false);
      assert.equal(engine.simulate('museum3d!').accepted, false);
      assert.equal(engine.simulate('3dmuseum').accepted, false);
      assert.equal(engine.simulate('').accepted, false);
    });

    it('handles multi-part concatenation with grouping', () => {
      engine.compileRegex('(ab)(cd)e');

      assert.equal(engine.simulate('abcde').accepted, true);
      assert.equal(engine.simulate('abcd').accepted, false);
      assert.equal(engine.simulate('abce').accepted, false);
    });
  });

  describe('Alternation (Union)', () => {
    it('matches any branch in union expressions', () => {
      engine.compileRegex('cat|dog|owl');

      assert.equal(engine.simulate('cat').accepted, true);
      assert.equal(engine.simulate('dog').accepted, true);
      assert.equal(engine.simulate('owl').accepted, true);
      assert.equal(engine.simulate('catdog').accepted, false);
      assert.equal(engine.simulate('ca').accepted, false);
      assert.equal(engine.simulate('bat').accepted, false);
    });

    it('respects operator precedence between concatenation and alternation', () => {
      engine.compileRegex('(GRE|ROM|EGY)-01');

      assert.equal(engine.simulate('GRE-01').accepted, true);
      assert.equal(engine.simulate('ROM-01').accepted, true);
      assert.equal(engine.simulate('EGY-01').accepted, true);
      assert.equal(engine.simulate('GRE').accepted, false);
      assert.equal(engine.simulate('MAY-01').accepted, false);
    });
  });

  describe('Kleene Star Closure & Quantifiers', () => {
    it('matches zero or more repetitions with Kleene star', () => {
      engine.compileRegex('a*');

      assert.equal(engine.simulate('').accepted, true);
      assert.equal(engine.simulate('a').accepted, true);
      assert.equal(engine.simulate('aaaa').accepted, true);
      assert.equal(engine.simulate('b').accepted, false);
      assert.equal(engine.simulate('aab').accepted, false);
    });

    it('compiles classic (a|b)*abb pattern via Thompson + Powerset DFA', () => {
      engine.compileRegex('(a|b)*abb');

      assert.equal(engine.simulate('abb').accepted, true);
      assert.equal(engine.simulate('aabb').accepted, true);
      assert.equal(engine.simulate('babb').accepted, true);
      assert.equal(engine.simulate('abababb').accepted, true);

      assert.equal(engine.simulate('').accepted, false);
      assert.equal(engine.simulate('ab').accepted, false);
      assert.equal(engine.simulate('abba').accepted, false);
      assert.equal(engine.simulate('abbc').accepted, false);
    });

    it('supports one-or-more (+) and optional (?) quantifiers', () => {
      engine.compileRegex('3D-(VR|AR)?-SCAN+');

      assert.equal(engine.simulate('3D-VR-SCAN').accepted, true);
      assert.equal(engine.simulate('3D-AR-SCANNN').accepted, true);
      assert.equal(engine.simulate('3D--SCAN').accepted, true);
      assert.equal(engine.simulate('3D-XR-SCAN').accepted, false);
      assert.equal(engine.simulate('3D-VR-SCA').accepted, false);
    });
  });

  describe('Epsilon Transitions & Closure', () => {
    it('constructs explicit epsilon transitions in Thompson NFA for star and union', () => {
      const compiled = engine.compileRegex('(a|b)*');
      const epsilonEdges = compiled.nfa.transitions.filter(
        (t) => t.isEpsilon && t.symbol === EPSILON
      );

      assert.ok(epsilonEdges.length >= 6);
      assert.equal(compiled.nfa.epsilonTransitionsCount, epsilonEdges.length);

      const initialClosure = engine.getNfaEpsilonClosure([compiled.nfa.startState]);
      assert.ok(initialClosure.includes(compiled.nfa.startState));
      assert.ok(initialClosure.includes(compiled.nfa.acceptState));
    });

    it('supports empty regex and empty union branches via epsilon transitions', () => {
      engine.compileRegex('');
      assert.equal(engine.simulate('').accepted, true);
      assert.equal(engine.simulate('a').accepted, false);

      engine.compileRegex('(a|)');
      assert.equal(engine.simulate('').accepted, true);
      assert.equal(engine.simulate('a').accepted, true);
      assert.equal(engine.simulate('aa').accepted, false);
    });
  });

  describe('Exact String Matching, Step-by-Step Execution & Transition Table', () => {
    it('steps character by character and tracks active states accurately', () => {
      engine.compileRegex('ab*c');

      const init = engine.getState();
      assert.equal(init.currentDfaState, 'D0');
      assert.equal(init.isAccepting, false);

      const s1 = engine.stepChar('a');
      assert.equal(s1.isDead, false);
      assert.equal(s1.isAccepting, false);
      assert.ok(s1.activeNfaStates.length > 0);

      const s2 = engine.stepChar('b');
      assert.equal(s2.isDead, false);
      assert.equal(s2.isAccepting, false);

      const s3 = engine.stepChar('c');
      assert.equal(s3.isDead, false);
      assert.equal(s3.isAccepting, true);
      assert.equal(s3.status, 'accepted');

      // Trailing character after accepting state must reject exact match
      const s4 = engine.stepChar('c');
      assert.equal(s4.isDead, true);
      assert.equal(s4.isAccepting, false);
      assert.equal(s4.status, 'rejected');

      // Reset returns to start state
      const resetState = engine.reset();
      assert.equal(resetState.currentDfaState, 'D0');
      assert.equal(resetState.stepIndex, 0);
      assert.equal(resetState.isDead, false);
    });

    it('returns deterministic DFA transition table and alphabet', () => {
      engine.compileRegex('ART-[0-9]+');
      const table = engine.getTransitionTable();

      assert.ok(table.alphabet.includes('A'));
      assert.ok(table.alphabet.includes('-'));
      assert.ok(table.alphabet.includes('0'));
      assert.ok(table.alphabet.includes('9'));
      assert.equal(table.startState, 'D0');
      assert.ok(table.acceptStates.length >= 1);
      assert.equal(table.states.length, table.rows.length);

      for (const row of table.states) {
        assert.ok(Array.isArray(row.nfaStates));
        for (const sym of table.alphabet) {
          assert.ok(Object.prototype.hasOwnProperty.call(row.transitions, sym));
        }
      }

      assert.equal(engine.simulate('ART-409').accepted, true);
      assert.equal(engine.simulate('ART-').accepted, false);
      assert.equal(engine.simulate('ART-40A').accepted, false);
    });

    it('supports escaped metacharacters and rejects invalid regex syntax', () => {
      engine.compileRegex('MUSEUM\\.3D\\*');
      assert.equal(engine.simulate('MUSEUM.3D*').accepted, true);
      assert.equal(engine.simulate('MUSEUMa3D').accepted, false);

      assert.throws(() => engine.compileRegex('(abc'), SyntaxError);
      assert.throws(() => engine.compileRegex('abc)'), SyntaxError);
      assert.throws(() => engine.compileRegex('*abc'), SyntaxError);
      assert.throws(() => engine.compileRegex('a**'), SyntaxError);
      assert.throws(() => engine.compileRegex('[]'), SyntaxError);
    });
  });
});

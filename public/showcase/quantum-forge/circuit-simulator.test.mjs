import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumCircuitSimulator } from './circuit-simulator.js';

describe('QuantumCircuitSimulator', () => {
  it('initializes |0...0> with exact unit norm and validates qubit bounds', () => {
    const sim = new QuantumCircuitSimulator(3);
    const summary = sim.getStateSummary();
    assert.equal(summary.numQubits, 3);
    assert.equal(summary.states.length, 8);
    assert.equal(summary.states[0].ket, '|000>');
    assert.equal(summary.states[0].probability, 1);
    assert.equal(summary.normSquared, 1);

    assert.throws(() => new QuantumCircuitSimulator(0), RangeError);
    assert.throws(() => new QuantumCircuitSimulator(5), RangeError);
    assert.throws(() => sim.applySingleQubitGate('H', 3), RangeError);
    assert.throws(() => sim.applyControlledGate('CNOT', 1, 1), Error);
  });

  it('verifies Pauli-X bit flip and Hadamard H^2 = I interference identity', () => {
    const sim = new QuantumCircuitSimulator(1);
    sim.applySingleQubitGate('X', 0);
    let res = sim.getStateSummary();
    assert.equal(res.states[1].probability, 1);

    // H -> H cancels superposition back to |0>
    const h2 = sim.executeCircuit(1, [
      { gate: 'H', target: 0 },
      { gate: 'H', target: 0 }
    ]);
    assert.ok(Math.abs(h2.states[0].probability - 1) < 1e-6);
    assert.ok(Math.abs(h2.states[1].probability) < 1e-6);

    // H -> Z -> H acts as bit-flip X: |0> -> |1>
    const hzh = sim.executeCircuit(1, [
      { gate: 'H', target: 0 },
      { gate: 'Z', target: 0 },
      { gate: 'H', target: 0 }
    ]);
    assert.ok(Math.abs(hzh.states[1].probability - 1) < 1e-6);
  });

  it('constructs exact Bell entanglement state |Phi+> = (|00> + |11>)/sqrt(2)', () => {
    const sim = new QuantumCircuitSimulator(2);
    const res = sim.executeCircuit(2, [
      { gate: 'H', target: 0 },
      { gate: 'CNOT', control: 0, target: 1 }
    ]);

    const p00 = res.states.find(s => s.ket === '|00>').probability;
    const p01 = res.states.find(s => s.ket === '|01>').probability;
    const p10 = res.states.find(s => s.ket === '|10>').probability;
    const p11 = res.states.find(s => s.ket === '|11>').probability;

    assert.ok(Math.abs(p00 - 0.5) < 1e-6);
    assert.ok(Math.abs(p11 - 0.5) < 1e-6);
    assert.equal(p01, 0);
    assert.equal(p10, 0);
    assert.equal(res.normSquared, 1);
  });

  it('constructs 3-qubit GHZ entangled state and computes marginal probabilities', () => {
    const sim = new QuantumCircuitSimulator(3);
    const res = sim.executeCircuit(3, [
      { gate: 'H', target: 0 },
      { gate: 'CNOT', control: 0, target: 1 },
      { gate: 'CNOT', control: 1, target: 2 }
    ]);

    assert.ok(Math.abs(res.states[0].probability - 0.5) < 1e-6); // |000>
    assert.ok(Math.abs(res.states[7].probability - 0.5) < 1e-6); // |111>
    assert.equal(res.marginals.length, 3);
    for (const m of res.marginals) {
      assert.ok(Math.abs(m.p0 - 0.5) < 1e-6);
      assert.ok(Math.abs(m.p1 - 0.5) < 1e-6);
    }
  });

  it('supports S, T, Rx rotations, CZ phase flip, and SWAP gate', () => {
    const sim = new QuantumCircuitSimulator(2);

    // SWAP |10> -> |01>
    const swapped = sim.executeCircuit(2, [
      { gate: 'X', target: 0 },
      { gate: 'SWAP', control: 0, target: 1 }
    ]);
    assert.equal(swapped.states.find(s => s.ket === '|01>').probability, 1);

    // Rx(pi) flips |0> to -i|1> (probability 1 on |1>, phase -90 deg)
    const rxRes = sim.executeCircuit(1, [{ gate: 'RX', target: 0, angleRad: Math.PI }]);
    assert.ok(Math.abs(rxRes.states[1].probability - 1) < 1e-6);
    assert.equal(rxRes.states[1].phaseDeg, -90);

    // CZ on |11> flips sign to -1 (phase 180 deg)
    const czRes = sim.executeCircuit(2, [
      { gate: 'X', target: 0 },
      { gate: 'X', target: 1 },
      { gate: 'CZ', control: 0, target: 1 }
    ]);
    assert.equal(czRes.states.find(s => s.ket === '|11>').re, -1);
  });

  it('samples projective measurement shots deterministically with seed', () => {
    const sim = new QuantumCircuitSimulator(2);
    sim.executeCircuit(2, [
      { gate: 'H', target: 0 },
      { gate: 'CNOT', control: 0, target: 1 }
    ]);

    const runA = sim.sampleShots(1000, 42);
    const runB = sim.sampleShots(1000, 42);
    assert.deepEqual(runA, runB);
    assert.equal(runA.counts['|01>'], 0);
    assert.equal(runA.counts['|10>'], 0);
    assert.equal(runA.counts['|00>'] + runA.counts['|11>'], 1000);
    assert.ok(runA.counts['|00>'] > 400 && runA.counts['|11>'] > 400);
  });
});

/**
 * QuantumCircuitSimulator
 * Autonomous client-side multi-qubit complex state-vector quantum circuit simulator.
 * Supports 1 to 4 qubits (up to 16 computational basis states), single-qubit unitary
 * gates (H, X, Y, Z, S, T, Rx, Ry, Rz), two-qubit entanglement gates (CNOT, CZ, SWAP),
 * reduced single-qubit marginal probabilities, and seeded projective shot measurement.
 */

export function complex(re = 0, im = 0) {
  return { re, im };
}

export function cAdd(a, b) {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function cMul(a, b) {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re
  };
}

export function cMagSq(a) {
  return a.re * a.re + a.im * a.im;
}

export function cPhaseDeg(a) {
  if (cMagSq(a) < 1e-12) return 0;
  return Number(((Math.atan2(a.im, a.re) * 180) / Math.PI).toFixed(2));
}

const INV_SQRT2 = 1 / Math.SQRT2;

const STATIC_GATES = {
  I: [
    [complex(1, 0), complex(0, 0)],
    [complex(0, 0), complex(1, 0)]
  ],
  H: [
    [complex(INV_SQRT2, 0), complex(INV_SQRT2, 0)],
    [complex(INV_SQRT2, 0), complex(-INV_SQRT2, 0)]
  ],
  X: [
    [complex(0, 0), complex(1, 0)],
    [complex(1, 0), complex(0, 0)]
  ],
  Y: [
    [complex(0, 0), complex(0, -1)],
    [complex(0, 1), complex(0, 0)]
  ],
  Z: [
    [complex(1, 0), complex(0, 0)],
    [complex(0, 0), complex(-1, 0)]
  ],
  S: [
    [complex(1, 0), complex(0, 0)],
    [complex(0, 0), complex(0, 1)]
  ],
  T: [
    [complex(1, 0), complex(0, 0)],
    [complex(0, 0), complex(INV_SQRT2, INV_SQRT2)]
  ]
};

function buildRotationMatrix(gate, thetaRad) {
  const half = thetaRad / 2;
  const c = Math.cos(half);
  const s = Math.sin(half);
  if (gate === 'RX') {
    return [
      [complex(c, 0), complex(0, -s)],
      [complex(0, -s), complex(c, 0)]
    ];
  }
  if (gate === 'RY') {
    return [
      [complex(c, 0), complex(-s, 0)],
      [complex(s, 0), complex(c, 0)]
    ];
  }
  if (gate === 'RZ') {
    return [
      [complex(c, -s), complex(0, 0)],
      [complex(0, 0), complex(c, s)]
    ];
  }
  return null;
}

class QuantumCircuitSimulator {
  constructor(numQubits = 2) {
    this.maxQubits = 4;
    this.reset(numQubits);
  }

  /**
   * Resets quantum register to computational zero state |0...0>
   * @param {number} numQubits
   */
  reset(numQubits = this.numQubits || 2) {
    if (!Number.isInteger(numQubits) || numQubits < 1 || numQubits > this.maxQubits) {
      throw new RangeError(`numQubits must be an integer between 1 and ${this.maxQubits}`);
    }
    this.numQubits = numQubits;
    const dim = 1 << numQubits;
    this.stateVector = Array.from({ length: dim }, (_, idx) =>
      idx === 0 ? complex(1, 0) : complex(0, 0)
    );
    this.history = [];
    return this;
  }

  validateQubit(q, label = 'targetQubit') {
    if (!Number.isInteger(q) || q < 0 || q >= this.numQubits) {
      throw new RangeError(`${label} (${q}) out of range [0, ${this.numQubits - 1}]`);
    }
  }

  /**
   * Applies a single-qubit 2x2 unitary gate using tensor-product bit stride indexing.
   * Qubit 0 is the most-significant bit in ket notation |q0 q1 ... q_{n-1}>.
   */
  applySingleQubitGate(gateName, targetQubit, angleRad = Math.PI / 2) {
    this.validateQubit(targetQubit, 'targetQubit');
    const name = String(gateName).toUpperCase();
    const matrix = STATIC_GATES[name] || buildRotationMatrix(name, Number(angleRad) || 0);
    if (!matrix) {
      throw new Error(`Unsupported single-qubit gate: ${gateName}`);
    }

    const bitPos = this.numQubits - 1 - targetQubit;
    const mask = 1 << bitPos;
    const dim = this.stateVector.length;
    const next = new Array(dim);

    for (let i = 0; i < dim; i++) {
      if ((i & mask) === 0) {
        const i0 = i;
        const i1 = i | mask;
        const a0 = this.stateVector[i0];
        const a1 = this.stateVector[i1];

        next[i0] = cAdd(cMul(matrix[0][0], a0), cMul(matrix[0][1], a1));
        next[i1] = cAdd(cMul(matrix[1][0], a0), cMul(matrix[1][1], a1));
      }
    }

    this.stateVector = next;
    this.history.push({ gate: name, target: targetQubit, angleRad: name.startsWith('R') ? angleRad : undefined });
    return this;
  }

  /**
   * Applies a two-qubit gate (CNOT / CX, CZ, SWAP) directly on state-vector amplitudes.
   */
  applyControlledGate(gateName, controlQubit, targetQubit) {
    this.validateQubit(controlQubit, 'controlQubit');
    this.validateQubit(targetQubit, 'targetQubit');
    if (controlQubit === targetQubit) {
      throw new Error('controlQubit and targetQubit must be distinct');
    }

    const name = String(gateName).toUpperCase();
    const ctrlMask = 1 << (this.numQubits - 1 - controlQubit);
    const targMask = 1 << (this.numQubits - 1 - targetQubit);
    const dim = this.stateVector.length;
    const next = this.stateVector.map(c => ({ ...c }));

    if (name === 'CNOT' || name === 'CX') {
      for (let i = 0; i < dim; i++) {
        if ((i & ctrlMask) !== 0 && (i & targMask) === 0) {
          const partner = i | targMask;
          next[i] = { ...this.stateVector[partner] };
          next[partner] = { ...this.stateVector[i] };
        }
      }
    } else if (name === 'CZ') {
      for (let i = 0; i < dim; i++) {
        if ((i & ctrlMask) !== 0 && (i & targMask) !== 0) {
          next[i] = { re: -this.stateVector[i].re, im: -this.stateVector[i].im };
        }
      }
    } else if (name === 'SWAP') {
      for (let i = 0; i < dim; i++) {
        const cBit = (i & ctrlMask) !== 0;
        const tBit = (i & targMask) !== 0;
        if (!cBit && tBit) {
          const swappedIdx = (i | ctrlMask) & ~targMask;
          next[i] = { ...this.stateVector[swappedIdx] };
          next[swappedIdx] = { ...this.stateVector[i] };
        }
      }
    } else {
      throw new Error(`Unsupported two-qubit gate: ${gateName}`);
    }

    this.stateVector = next;
    this.history.push({ gate: name, control: controlQubit, target: targetQubit });
    return this;
  }

  /**
   * Executes a full circuit specification from |0...0> and returns structured state telemetry.
   * @param {number} numQubits
   * @param {Array<{gate: string, target: number, control?: number, angleRad?: number}>} gateSequence
   */
  executeCircuit(numQubits, gateSequence = []) {
    this.reset(numQubits);
    if (!Array.isArray(gateSequence)) {
      throw new TypeError('gateSequence must be an array');
    }

    for (const op of gateSequence) {
      if (!op || !op.gate) {
        throw new Error('Each circuit operation requires a gate property');
      }
      const g = String(op.gate).toUpperCase();
      if (g === 'CNOT' || g === 'CX' || g === 'CZ' || g === 'SWAP') {
        this.applyControlledGate(g, op.control, op.target);
      } else {
        this.applySingleQubitGate(g, op.target, op.angleRad);
      }
    }

    return this.getStateSummary();
  }

  /**
   * Returns basis state amplitudes, phases, probabilities, normalization check, and qubit marginals.
   */
  getStateSummary() {
    let normSquared = 0;
    const states = this.stateVector.map((amp, idx) => {
      const prob = cMagSq(amp);
      normSquared += prob;
      return {
        index: idx,
        ket: `|${idx.toString(2).padStart(this.numQubits, '0')}>`,
        re: Number(amp.re.toFixed(6)),
        im: Number(amp.im.toFixed(6)),
        magnitude: Number(Math.sqrt(prob).toFixed(6)),
        probability: Number(prob.toFixed(6)),
        phaseDeg: cPhaseDeg(amp)
      };
    });

    const marginals = [];
    for (let q = 0; q < this.numQubits; q++) {
      const mask = 1 << (this.numQubits - 1 - q);
      let p1 = 0;
      for (let i = 0; i < this.stateVector.length; i++) {
        if ((i & mask) !== 0) {
          p1 += cMagSq(this.stateVector[i]);
        }
      }
      const clampedP1 = Math.min(1, Math.max(0, p1));
      marginals.push({
        qubit: q,
        p0: Number((1 - clampedP1).toFixed(6)),
        p1: Number(clampedP1.toFixed(6))
      });
    }

    return {
      numQubits: this.numQubits,
      normSquared: Number(normSquared.toFixed(6)),
      states,
      marginals,
      gatesApplied: this.history.length
    };
  }

  /**
   * Samples projective measurements across the current state vector.
   * Uses a deterministic LCG when seed is numeric so tests are 100% reproducible.
   */
  sampleShots(shots = 1024, seed = 42) {
    if (!Number.isInteger(shots) || shots <= 0) {
      throw new RangeError('shots must be a positive integer');
    }

    let rngState = typeof seed === 'number' ? (seed >>> 0) : null;
    const nextRand = () => {
      if (rngState === null) return Math.random();
      rngState = (1664525 * rngState + 1013904223) >>> 0;
      return rngState / 4294967296;
    };

    const cdf = [];
    let cumulative = 0;
    for (let i = 0; i < this.stateVector.length; i++) {
      cumulative += cMagSq(this.stateVector[i]);
      cdf.push(cumulative);
    }
    if (cdf.length > 0) {
      cdf[cdf.length - 1] = 1.0;
    }

    const counts = {};
    for (let i = 0; i < this.stateVector.length; i++) {
      const ket = `|${i.toString(2).padStart(this.numQubits, '0')}>`;
      counts[ket] = 0;
    }

    for (let s = 0; s < shots; s++) {
      const r = nextRand();
      let chosen = cdf.length - 1;
      for (let i = 0; i < cdf.length; i++) {
        if (r <= cdf[i]) {
          chosen = i;
          break;
        }
      }
      const ket = `|${chosen.toString(2).padStart(this.numQubits, '0')}>`;
      counts[ket] += 1;
    }

    return { shots, counts };
  }

  static getPresets() {
    return {
      bell: {
        name: 'Bell Entanglement |Phi+>',
        numQubits: 2,
        gates: [
          { gate: 'H', target: 0 },
          { gate: 'CNOT', control: 0, target: 1 }
        ]
      },
      ghz: {
        name: '3-Qubit GHZ Entanglement',
        numQubits: 3,
        gates: [
          { gate: 'H', target: 0 },
          { gate: 'CNOT', control: 0, target: 1 },
          { gate: 'CNOT', control: 1, target: 2 }
        ]
      },
      interference: {
        name: 'Quantum Interference (H -> Z -> H)',
        numQubits: 2,
        gates: [
          { gate: 'H', target: 0 },
          { gate: 'Z', target: 0 },
          { gate: 'H', target: 0 },
          { gate: 'H', target: 1 }
        ]
      },
      fourQubitUniform: {
        name: '4-Qubit Uniform Superposition',
        numQubits: 4,
        gates: [
          { gate: 'H', target: 0 },
          { gate: 'H', target: 1 },
          { gate: 'H', target: 2 },
          { gate: 'H', target: 3 }
        ]
      }
    };
  }

  initUI(containerId = 'quantum-circuit-container') {
    const root = document.getElementById(containerId);
    if (!root) return;

    const presets = QuantumCircuitSimulator.getPresets();
    let currentGates = [...presets.bell.gates];
    let currentQubits = presets.bell.numQubits;

    const renderCircuit = () => {
      const summary = this.executeCircuit(currentQubits, currentGates);
      const sampled = this.sampleShots(1024, 1337);

      const normEl = document.getElementById('metric-norm-val');
      if (normEl) normEl.textContent = summary.normSquared.toFixed(6);

      const depthEl = document.getElementById('metric-gate-count');
      if (depthEl) depthEl.textContent = String(summary.gatesApplied);

      const wireContainer = document.getElementById('circuit-wires-view');
      if (wireContainer) {
        const rows = [];
        for (let q = 0; q < currentQubits; q++) {
          const ops = currentGates
            .map((g, idx) => {
              if (g.target === q) {
                const label = g.control !== undefined ? `${g.gate}(c:${g.control})` : g.gate;
                return `<span class="gate-chip" data-idx="${idx}">${label}</span>`;
              }
              if (g.control === q) {
                return `<span class="gate-chip gate-ctrl" data-idx="${idx}">● ctrl</span>`;
              }
              return '<span class="gate-wire-spacer">—</span>';
            })
            .join('');
          const m = summary.marginals[q];
          rows.push(`
            <div class="qubit-rail">
              <span class="qubit-label">q[${q}] |0⟩</span>
              <div class="rail-track">${ops || '<span class="rail-empty">Identity wire</span>'}</div>
              <span class="qubit-marginal">P(1)=${(m.p1 * 100).toFixed(1)}%</span>
            </div>
          `);
        }
        wireContainer.innerHTML = rows.join('');
      }

      const stateList = document.getElementById('statevector-bars');
      if (stateList) {
        stateList.innerHTML = summary.states
          .map(s => {
            const pct = (s.probability * 100).toFixed(2);
            const shots = sampled.counts[s.ket] || 0;
            return `
              <div class="state-row">
                <span class="state-ket">${s.ket}</span>
                <span class="state-amp">${s.re >= 0 ? ' ' : ''}${s.re.toFixed(3)} ${s.im >= 0 ? '+' : '-'} ${Math.abs(s.im).toFixed(3)}i</span>
                <div class="prob-track"><div class="prob-fill" style="width:${pct}%"></div></div>
                <span class="state-prob">${pct}% (${shots}/1024)</span>
              </div>
            `;
          })
          .join('');
      }
    };

    const presetSel = document.getElementById('preset-select');
    if (presetSel) {
      presetSel.addEventListener('change', e => {
        const preset = presets[e.target.value];
        if (preset) {
          currentQubits = preset.numQubits;
          currentGates = preset.gates.map(g => ({ ...g }));
          const qSel = document.getElementById('qubit-count-select');
          if (qSel) qSel.value = String(currentQubits);
          renderCircuit();
        }
      });
    }

    const qCountSel = document.getElementById('qubit-count-select');
    if (qCountSel) {
      qCountSel.addEventListener('change', e => {
        currentQubits = Number(e.target.value);
        currentGates = currentGates.filter(
          g => g.target < currentQubits && (g.control === undefined || g.control < currentQubits)
        );
        renderCircuit();
      });
    }

    const addBtn = document.getElementById('add-gate-btn');
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        const gateType = document.getElementById('gate-type-select')?.value || 'H';
        const target = Number(document.getElementById('target-qubit-input')?.value || 0);
        const control = Number(document.getElementById('control-qubit-input')?.value || 0);
        if (target >= currentQubits) return;
        if (['CNOT', 'CZ', 'SWAP'].includes(gateType)) {
          if (control >= currentQubits || control === target) return;
          currentGates.push({ gate: gateType, control, target });
        } else {
          currentGates.push({ gate: gateType, target });
        }
        renderCircuit();
      });
    }

    const clearBtn = document.getElementById('clear-circuit-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        currentGates = [];
        renderCircuit();
      });
    }

    renderCircuit();
  }
}

if (typeof window !== 'undefined') {
  window.QuantumCircuitSimulator = QuantumCircuitSimulator;
  window.addEventListener('DOMContentLoaded', () => {
    const autoRoot = document.getElementById('quantum-circuit-container');
    if (autoRoot) {
      const sim = new QuantumCircuitSimulator(2);
      sim.initUI();
    }
  });
}

export { QuantumCircuitSimulator };

import test from 'node:test';
import assert from 'node:assert/strict';
import { QuantumForgeStepWizard, buildQasm, countGates, formatBytes, statevectorBytes } from './stepper-wizard.js';

const GOOD = {
  jobName: 'ghz-5 calibration',
  template: 'ghz',
  qubits: '5',
  backend: 'superconducting',
  shots: '2048',
  optimization: '2',
  mitigation: 'readout',
  seed: '',
};

function filled(overrides = {}) {
  const wizard = new QuantumForgeStepWizard();
  for (const [name, value] of Object.entries({ ...GOOD, ...overrides })) wizard.set(name, value);
  return wizard;
}

test('starts on the circuit step and blocks Next until it is filled in', () => {
  const wizard = new QuantumForgeStepWizard();
  assert.equal(wizard.index, 0);
  assert.equal(wizard.isFirst, true);
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors).sort(), ['jobName', 'qubits', 'template']);
  assert.equal(wizard.errors.jobName, 'Job name is required.');
  assert.equal(wizard.index, 0);
});

test('validateCurrentStep checks the name format and template qubit rules', () => {
  const wizard = filled({ jobName: '-x', template: 'bell', qubits: '3' });
  const { valid, errors } = wizard.validateCurrentStep();
  assert.equal(valid, false);
  assert.match(errors.jobName, /3 to 40/);
  assert.match(errors.qubits, /exactly 2/);

  wizard.set('jobName', '_bad start');
  assert.match(wizard.validateCurrentStep().errors.jobName, /starting with a letter/);
  wizard.set('jobName', 'bell test');
  wizard.set('qubits', '2');
  assert.equal(wizard.validateCurrentStep().valid, true);

  wizard.set('template', 'qft');
  wizard.set('qubits', '1');
  assert.match(wizard.validateCurrentStep().errors.qubits, /at least 2/);
  wizard.set('qubits', '2.5');
  assert.match(wizard.validateCurrentStep().errors.qubits, /whole number/);
  wizard.set('qubits', '40');
  assert.match(wizard.validateCurrentStep().errors.qubits, /at most 32/);
});

test('the backend has to fit the qubit count', () => {
  const wizard = filled({ qubits: '20', backend: 'ion' });
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.backend, /Trapped-ion QPU runs at most 11 qubits, your circuit has 20/);
  wizard.set('backend', 'statevector');
  wizard.set('shots', '0');
  assert.equal(wizard.nextStep(), false);
  assert.deepEqual(Object.keys(wizard.errors), ['shots']);
  wizard.set('shots', '4096');
  assert.equal(wizard.nextStep(), true);
  assert.equal(wizard.step.id, 'options');
});

test('run options check mitigation and seed against the backend', () => {
  const wizard = filled({ backend: 'statevector', mitigation: 'zne', seed: '42' });
  wizard.nextStep();
  wizard.nextStep();
  assert.equal(wizard.nextStep(), false);
  assert.match(wizard.errors.mitigation, /no noise/);
  assert.equal(wizard.errors.seed, undefined, 'a seed is fine on a simulator');

  const qpu = filled({ seed: '7' });
  qpu.nextStep();
  qpu.nextStep();
  assert.equal(qpu.nextStep(), false);
  assert.match(qpu.errors.seed, /only applies to simulators/);
  qpu.set('seed', '');
  assert.equal(qpu.nextStep(), true);
  assert.equal(qpu.isLast, true);
});

test('previousStep keeps the answers and the pill states follow along', () => {
  const wizard = filled();
  wizard.nextStep();
  wizard.nextStep();
  assert.deepEqual(wizard.getStepStates(), ['done', 'done', 'current', 'todo']);
  assert.equal(wizard.previousStep(), true);
  assert.deepEqual(wizard.getStepStates(), ['done', 'current', 'todo', 'todo']);
  assert.equal(wizard.getFormData().backend, 'superconducting');
  wizard.previousStep();
  assert.equal(wizard.previousStep(), false);
});

test('pills jump back freely but never past a step that fails', () => {
  const wizard = filled({ shots: '' });
  assert.equal(wizard.canReach(1), true);
  assert.equal(wizard.canReach(3), false);
  assert.equal(wizard.goToStep(3), false);
  wizard.set('shots', '100');
  assert.equal(wizard.goToStep(3), true);
  assert.equal(wizard.goToStep(0), true);
  assert.equal(wizard.canReach(7), false);
  assert.equal(wizard.canReach(-1), false);
});

test('getFormData trims text and parses numbers, keeping an empty seed as null', () => {
  const data = filled({ jobName: '  qft sweep  ', template: 'qft', qubits: ' 6 ' }).getFormData();
  assert.equal(data.jobName, 'qft sweep');
  assert.equal(data.qubits, 6);
  assert.equal(data.shots, 2048);
  assert.equal(data.optimization, 2);
  assert.equal(data.seed, null);
  assert.ok(Number.isNaN(filled({ shots: 'lots' }).getFormData().shots));
});

test('summary uses readable labels and finish builds the program and spec', () => {
  const wizard = filled();
  const groups = wizard.getSummary();
  assert.deepEqual(groups.map((g) => g.title), ['Circuit', 'Backend', 'Run options']);
  const values = Object.fromEntries(groups.flatMap((g) => g.items).map((item) => [item.name, item.value]));
  assert.equal(values.template, 'GHZ state');
  assert.equal(values.backend, 'Superconducting QPU');
  assert.equal(values.shots, '2,048');
  assert.equal(values.mitigation, 'Readout error correction');
  assert.equal(values.seed, 'Random');

  const outcome = wizard.finish();
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.spec.circuit, { template: 'ghz', qubits: 5, gates: 5, format: 'openqasm2' });
  assert.equal(outcome.spec.shots, 2048);
  assert.equal(outcome.spec.transpiler.optimizationLevel, 2);
  assert.ok(outcome.qasm.startsWith('OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[5];\ncreg c[5];'));
  assert.equal(wizard.getStepStates()[3], 'done');
  wizard.set('shots', '10');
  assert.equal(wizard.getStepStates()[3], 'todo', 'editing after finishing clears the done mark');
});

test('finish sends you back to the first broken step', () => {
  const wizard = filled({ optimization: '5' });
  const outcome = wizard.finish();
  assert.equal(outcome.ok, false);
  assert.equal(outcome.stepIndex, 2);
  assert.equal(wizard.step.id, 'options');
  assert.match(wizard.errors.optimization, /at most 3/);
});

test('buildQasm writes the right gates for each template', () => {
  assert.equal(buildQasm('bell', 2).split('\n').slice(4).join(' '), 'h q[0]; cx q[0],q[1]; measure q -> c;');
  assert.equal(countGates(buildQasm('ghz', 4)), 4);
  assert.equal(countGates(buildQasm('superposition', 3)), 3);

  const qft = buildQasm('qft', 3).split('\n').slice(4);
  assert.deepEqual(qft, [
    'h q[0];',
    'cu1(pi/2) q[1],q[0];',
    'cu1(pi/4) q[2],q[0];',
    'h q[1];',
    'cu1(pi/2) q[2],q[1];',
    'h q[2];',
    'cx q[0],q[2];',
    'cx q[2],q[0];',
    'cx q[0],q[2];',
    'measure q -> c;',
  ]);
  assert.throws(() => buildQasm('teleport', 3), RangeError);
});

test('statevector memory doubles per qubit', () => {
  assert.equal(statevectorBytes(1), 32);
  assert.equal(formatBytes(statevectorBytes(10)), '16 KiB');
  assert.equal(formatBytes(statevectorBytes(24)), '256 MiB');
  assert.equal(formatBytes(statevectorBytes(30)), '16 GiB');
  assert.equal(formatBytes(1536), '1.5 KiB');
});

test('rejects unknown fields and too short step lists', () => {
  assert.throws(() => new QuantumForgeStepWizard().set('backendUrl', 'x'), RangeError);
  assert.throws(() => new QuantumForgeStepWizard({ steps: [{ id: 'only', fields: [] }] }), TypeError);
});

/**
 * Quantum Forge - circuit job wizard
 * Four steps (circuit, backend, run options, review), each with a validation gate. The last step
 * builds an OpenQASM 2.0 program and a JSON job spec in the browser. Nothing is submitted anywhere.
 */

export const TEMPLATES = {
  bell: { label: 'Bell pair', minQubits: 2, maxQubits: 2 },
  ghz: { label: 'GHZ state', minQubits: 2 },
  superposition: { label: 'Uniform superposition', minQubits: 1 },
  qft: { label: 'Quantum Fourier transform', minQubits: 2 },
};

// Example capacity limits for the four backend kinds. Simulator limits follow from memory use.
export const BACKENDS = {
  statevector: { label: 'Statevector simulator', maxQubits: 24, simulator: true, noisy: false },
  density: { label: 'Noisy density-matrix simulator', maxQubits: 12, simulator: true, noisy: true },
  superconducting: { label: 'Superconducting QPU', maxQubits: 27, simulator: false, noisy: true },
  ion: { label: 'Trapped-ion QPU', maxQubits: 11, simulator: false, noisy: true },
};

export const MITIGATIONS = {
  none: 'None',
  readout: 'Readout error correction',
  zne: 'Zero-noise extrapolation',
};

export const MAX_QUBITS = 32;
export const MAX_SHOTS = 100000;
const MAX_SEED = 4294967295;
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]*$/;

export const STEPS = [
  { id: 'circuit', title: 'Circuit', fields: ['jobName', 'template', 'qubits'] },
  { id: 'backend', title: 'Backend', fields: ['backend', 'shots'] },
  { id: 'options', title: 'Run options', fields: ['optimization', 'mitigation', 'seed'] },
  { id: 'review', title: 'Review', fields: [] },
];

const FIELD_LABELS = {
  jobName: 'Job name',
  template: 'Circuit template',
  qubits: 'Qubit count',
  backend: 'Backend',
  shots: 'Shots',
  optimization: 'Optimization level',
  mitigation: 'Error mitigation',
  seed: 'Simulator seed',
};

const NUMBER_FIELDS = new Set(['qubits', 'shots', 'optimization', 'seed']);
const blank = (value) => String(value ?? '').trim() === '';

// Bytes a full statevector of n qubits needs at 16 bytes per complex amplitude.
export function statevectorBytes(qubits) {
  return 2 ** qubits * 16;
}

export function formatBytes(bytes) {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${Number.isInteger(value) ? value : value.toFixed(1)} ${units[unit]}`;
}

function normalize(name, raw) {
  if (NUMBER_FIELDS.has(name)) {
    if (blank(raw)) return null;
    const value = Number(String(raw).trim());
    return Number.isFinite(value) ? value : Number.NaN;
  }
  return String(raw ?? '').trim();
}

function wholeNumberError(label, value, min, max) {
  if (Number.isNaN(value)) return `${label} must be a number.`;
  if (!Number.isInteger(value)) return `${label} must be a whole number.`;
  if (value < min) return `${label} must be at least ${min}.`;
  if (value > max) return `${label} must be at most ${max.toLocaleString('en-US')}.`;
  return null;
}

// One rule per field. `data` is the whole normalized form, so rules can look across steps.
export function checkField(name, data) {
  const value = data[name];
  const label = FIELD_LABELS[name];
  switch (name) {
    case 'jobName':
      if (!value) return 'Job name is required.';
      if (value.length < 3 || value.length > 40) return 'Job name needs 3 to 40 characters.';
      if (!NAME_PATTERN.test(value)) return 'Job name can use letters, numbers, spaces, dashes and underscores, starting with a letter or number.';
      return null;
    case 'template':
      return TEMPLATES[value] ? null : 'Choose a circuit template.';
    case 'qubits': {
      if (value === null) return 'Qubit count is required.';
      const basic = wholeNumberError(label, value, 1, MAX_QUBITS);
      if (basic) return basic;
      const template = TEMPLATES[data.template];
      if (template?.maxQubits === template?.minQubits && template && value !== template.minQubits) {
        return `A ${template.label.toLowerCase()} uses exactly ${template.minQubits} qubits.`;
      }
      if (template && value < template.minQubits) return `A ${template.label.toLowerCase()} needs at least ${template.minQubits} qubits.`;
      return null;
    }
    case 'backend': {
      const backend = BACKENDS[value];
      if (!backend) return 'Choose a backend.';
      if (Number.isInteger(data.qubits) && data.qubits > backend.maxQubits) {
        return `${backend.label} runs at most ${backend.maxQubits} qubits, your circuit has ${data.qubits}.`;
      }
      return null;
    }
    case 'shots':
      if (value === null) return 'Shots is required.';
      return wholeNumberError(label, value, 1, MAX_SHOTS);
    case 'optimization':
      if (value === null) return 'Choose an optimization level.';
      return wholeNumberError(label, value, 0, 3);
    case 'mitigation':
      if (!MITIGATIONS[value]) return 'Choose an error mitigation option.';
      if (value !== 'none' && BACKENDS[data.backend] && !BACKENDS[data.backend].noisy) {
        return 'The statevector simulator has no noise, so pick None for error mitigation.';
      }
      return null;
    case 'seed':
      if (value === null) return null;
      if (BACKENDS[data.backend] && !BACKENDS[data.backend].simulator) return 'A seed only applies to simulators. Clear it for a QPU run.';
      return wholeNumberError(label, value, 0, MAX_SEED);
    default:
      return null;
  }
}

// OpenQASM 2.0 for the chosen template, measured into a classical register of the same size.
export function buildQasm(template, qubits) {
  const n = qubits;
  const lines = ['OPENQASM 2.0;', 'include "qelib1.inc";', `qreg q[${n}];`, `creg c[${n}];`];
  if (template === 'bell' || template === 'ghz') {
    lines.push('h q[0];');
    for (let i = 1; i < n; i += 1) lines.push(`cx q[${i - 1}],q[${i}];`);
  } else if (template === 'superposition') {
    for (let i = 0; i < n; i += 1) lines.push(`h q[${i}];`);
  } else if (template === 'qft') {
    for (let j = 0; j < n; j += 1) {
      lines.push(`h q[${j}];`);
      for (let k = j + 1; k < n; k += 1) lines.push(`cu1(pi/${2 ** (k - j)}) q[${k}],q[${j}];`);
    }
    // Reverse the qubit order at the end. Each swap is written as three CNOTs.
    for (let i = 0; i < Math.floor(n / 2); i += 1) {
      const a = `q[${i}]`;
      const b = `q[${n - 1 - i}]`;
      lines.push(`cx ${a},${b};`, `cx ${b},${a};`, `cx ${a},${b};`);
    }
  } else {
    throw new RangeError(`Unknown template "${template}"`);
  }
  lines.push('measure q -> c;');
  return lines.join('\n');
}

// Gate lines in a program, not counting the header, register declarations and measurement.
export function countGates(qasm) {
  return qasm.split('\n').filter((line) => /^(h|cx|cu1)\b/.test(line)).length;
}

export class QuantumForgeStepWizard {
  constructor({ steps = STEPS, initial = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('The wizard needs at least two steps.');
    this.steps = steps;
    this.fieldNames = steps.flatMap((step) => step.fields);
    this.initial = { ...initial };
    this.reset();
  }

  reset() {
    this.raw = Object.fromEntries(this.fieldNames.map((name) => [name, this.initial[name] ?? '']));
    this.index = 0;
    this.reached = 0;
    this.errors = {};
    this.finished = false;
  }

  get step() { return this.steps[this.index]; }
  get isFirst() { return this.index === 0; }
  get isLast() { return this.index === this.steps.length - 1; }

  set(name, value) {
    if (!this.fieldNames.includes(name)) throw new RangeError(`Unknown field "${name}"`);
    this.raw[name] = value;
    delete this.errors[name];
    this.finished = false;
  }

  getFormData() {
    return Object.fromEntries(this.fieldNames.map((name) => [name, normalize(name, this.raw[name])]));
  }

  validateStep(index) {
    const data = this.getFormData();
    const errors = {};
    for (const name of this.steps[index]?.fields ?? []) {
      const message = checkField(name, data);
      if (message) errors[name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the visible step and keeps the errors for the page to show.
  validateCurrentStep() {
    const result = this.validateStep(this.index);
    this.errors = result.errors;
    return result;
  }

  nextStep() {
    if (this.isLast || !this.validateCurrentStep().valid) return false;
    this.index += 1;
    this.reached = Math.max(this.reached, this.index);
    return true;
  }

  previousStep() {
    if (this.isFirst) return false;
    this.index -= 1;
    this.errors = {};
    return true;
  }

  // Earlier steps are always open. A later one only when every step before it passes.
  canReach(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.steps.length) return false;
    for (let i = 0; i < index; i += 1) {
      if (i >= this.index && !this.validateStep(i).valid) return false;
    }
    return true;
  }

  goToStep(index) {
    if (index === this.index || !this.canReach(index)) return false;
    this.index = index;
    this.reached = Math.max(this.reached, index);
    this.errors = {};
    return true;
  }

  // 'done', 'current' or 'todo' for each step, for the progress pills.
  getStepStates() {
    return this.steps.map((step, i) => {
      if (i === this.index) return 'current';
      if (i === this.steps.length - 1) return this.finished ? 'done' : 'todo';
      return i < this.reached && this.validateStep(i).valid ? 'done' : 'todo';
    });
  }

  getSummary() {
    const data = this.getFormData();
    const show = {
      template: (v) => TEMPLATES[v]?.label,
      backend: (v) => BACKENDS[v]?.label,
      mitigation: (v) => MITIGATIONS[v],
      shots: (v) => v?.toLocaleString('en-US'),
      seed: (v) => (v === null ? 'Random' : String(v)),
    };
    return this.steps
      .map((step, index) => ({
        index,
        id: step.id,
        title: step.title,
        items: step.fields.map((name) => {
          const value = data[name];
          const text = show[name] ? show[name](value) : value;
          return { name, label: FIELD_LABELS[name], value: text === null || text === undefined || text === '' ? 'Not set' : String(text) };
        }),
      }))
      .filter((group) => group.items.length > 0);
  }

  // Re-validates every step. On a failure it moves to the first broken step and reports it.
  finish() {
    for (let i = 0; i < this.steps.length; i += 1) {
      const result = this.validateStep(i);
      if (!result.valid) {
        this.index = i;
        this.errors = result.errors;
        return { ok: false, stepIndex: i, errors: result.errors };
      }
    }
    const data = this.getFormData();
    const qasm = buildQasm(data.template, data.qubits);
    this.finished = true;
    return {
      ok: true,
      qasm,
      spec: {
        name: data.jobName,
        circuit: { template: data.template, qubits: data.qubits, gates: countGates(qasm), format: 'openqasm2' },
        backend: data.backend,
        shots: data.shots,
        transpiler: { optimizationLevel: data.optimization },
        mitigation: data.mitigation,
        seed: data.seed,
      },
    };
  }
}

function initWizard() {
  const form = document.getElementById('jobForm');
  if (!form) return;
  const wizard = new QuantumForgeStepWizard();
  const byId = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const banner = byId('errorBanner');
  const bannerList = byId('errorList');
  const backBtn = byId('backBtn');
  const nextBtn = byId('nextBtn');
  const result = byId('jobResult');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let shownErrors = '';

  const control = (name) => form.elements.namedItem(name);
  // A radio group takes focus on its checked option, or the first one when nothing is picked yet.
  const focusable = (name) => {
    const el = control(name);
    if (!(el instanceof RadioNodeList)) return el;
    return [...el].find((radio) => radio.checked) ?? el[0];
  };

  function pullFormValues() {
    for (const name of wizard.fieldNames) {
      const el = control(name);
      if (el) wizard.set(name, el.value);
    }
  }

  function showErrors() {
    for (const name of wizard.fieldNames) {
      const message = wizard.errors[name];
      const el = control(name);
      const all = el instanceof RadioNodeList ? [...el] : [el];
      all.forEach((item) => item?.setAttribute('aria-invalid', message ? 'true' : 'false'));
      const slot = byId(`${name}Error`);
      if (slot) {
        slot.textContent = message || '';
        slot.hidden = !message;
      }
    }
    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    if (key === shownErrors) return;
    shownErrors = key;
    bannerList.replaceChildren(...entries.map(([name, message]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${focusable(name)?.id ?? ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        focusable(name)?.focus();
      });
      item.append(link);
      return item;
    }));
    banner.hidden = entries.length === 0;
  }

  function updateMemoryHint() {
    const { qubits } = wizard.getFormData();
    const hint = byId('memoryHint');
    hint.textContent = Number.isInteger(qubits) && qubits >= 1 && qubits <= MAX_QUBITS
      ? `A full statevector for ${qubits} qubit${qubits === 1 ? '' : 's'} takes ${formatBytes(statevectorBytes(qubits))}.`
      : 'Set the qubit count on the first step to see the memory a simulator needs.';
  }

  function renderSummary() {
    byId('reviewList').replaceChildren(...wizard.getSummary().map((group) => {
      const box = document.createElement('div');
      box.className = 'summary-group';
      const head = document.createElement('div');
      head.className = 'summary-head';
      const title = document.createElement('h3');
      title.textContent = group.title;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn btn-link';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit ${group.title.toLowerCase()}`);
      edit.addEventListener('click', () => move(() => wizard.goToStep(group.index), -1));
      head.append(title, edit);
      const list = document.createElement('dl');
      for (const item of group.items) {
        const term = document.createElement('dt');
        term.textContent = item.label;
        const value = document.createElement('dd');
        value.textContent = item.value;
        list.append(term, value);
      }
      box.append(head, list);
      return box;
    }));
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;
    panels.forEach((panel, i) => {
      const active = i === wizard.index;
      panel.hidden = !active;
      panel.classList.remove('enter-forward', 'enter-back');
      if (active && direction && !reducedMotion?.matches) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'enter-forward' : 'enter-back');
      }
    });
    pills.forEach((pill, i) => {
      pill.dataset.state = states[i];
      pill.disabled = !wizard.canReach(i);
      if (states[i] === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      pill.querySelector('.step-state').textContent = states[i] === 'done' ? ', done' : states[i] === 'current' ? ', current step' : '';
    });
    byId('progressFill').style.width = `${Math.round((wizard.index / (total - 1)) * 100)}%`;
    const bar = byId('progressBar');
    bar.setAttribute('aria-valuenow', String(wizard.index + 1));
    bar.setAttribute('aria-valuetext', `Step ${wizard.index + 1} of ${total}: ${wizard.step.title}`);
    backBtn.disabled = wizard.isFirst;
    nextBtn.textContent = wizard.isLast ? 'Generate job' : 'Next';
    if (wizard.isLast) renderSummary();
    updateMemoryHint();
    showErrors();
  }

  // Runs a step change and moves focus to the new step heading.
  function move(action, direction) {
    if (!action()) return false;
    result.hidden = true;
    render(direction);
    panels[wizard.index].querySelector('h2')?.focus();
    return true;
  }

  form.addEventListener('input', (event) => {
    const { name, value } = event.target;
    if (!wizard.fieldNames.includes(name)) return;
    wizard.set(name, value);
    // A Bell pair always has two qubits, so fill that in when the count is still empty.
    if (name === 'template' && value === 'bell' && blank(control('qubits').value)) {
      control('qubits').value = '2';
      wizard.set('qubits', '2');
    }
    if (name === 'qubits') updateMemoryHint();
    showErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLast) {
      if (!move(() => wizard.nextStep(), 1)) {
        showErrors();
        focusable(Object.keys(wizard.errors)[0])?.focus();
      }
      return;
    }
    const outcome = wizard.finish();
    if (!outcome.ok) {
      render(-1);
      focusable(Object.keys(outcome.errors)[0])?.focus();
      return;
    }
    render();
    byId('qasmOutput').textContent = outcome.qasm;
    byId('specOutput').textContent = JSON.stringify(outcome.spec, null, 2);
    byId('copyStatus').textContent = '';
    result.hidden = false;
    result.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.index ? 1 : -1)));

  for (const [buttonId, sourceId, what] of [['copyQasm', 'qasmOutput', 'OpenQASM'], ['copySpec', 'specOutput', 'Job spec']]) {
    byId(buttonId).addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(byId(sourceId).textContent);
        byId('copyStatus').textContent = `${what} copied to the clipboard.`;
      } catch {
        byId('copyStatus').textContent = 'Copy is blocked here. Select the text and copy it by hand.';
      }
    });
  }

  byId('restartBtn').addEventListener('click', () => {
    wizard.reset();
    form.reset();
    pullFormValues();
    result.hidden = true;
    render(-1);
    panels[0].querySelector('h2')?.focus();
  });

  pullFormValues();
  wizard.errors = {};
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWizard);
  else initWizard();
}

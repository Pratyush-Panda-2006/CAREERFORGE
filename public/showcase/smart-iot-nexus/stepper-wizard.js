/**
 * Smart IoT Nexus - Sensor provisioning wizard
 * Walks through device identity, connectivity and alert thresholds with a
 * validation gate on every step, then shows a review summary and builds a
 * JSON provisioning config in the browser. Nothing is sent anywhere.
 */

export const DEFAULT_PORTS = { mqtt: 1883, mqtts: 8883, coap: 5683, lorawan: 1700 };

export const SENSOR_UNITS = { temperature: '°C', vibration: 'mm/s', pressure: 'kPa', flow: 'L/min' };

const LABEL_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i;

// Accepts a hostname (gateway.local, broker.example.com) or a dotted IPv4 address.
export function isValidHost(value) {
  const host = String(value ?? '').trim();
  if (!host || host.length > 253) return false;
  const labels = host.split('.');
  if (labels.every((label) => /^\d+$/.test(label))) {
    return labels.length === 4 && labels.every((label) => Number(label) <= 255);
  }
  return labels.every((label) => LABEL_PATTERN.test(label));
}

export const PROVISIONING_STEPS = [
  {
    id: 'device',
    title: 'Device',
    fields: [
      { name: 'deviceName', label: 'Device name', type: 'text', required: true, minLength: 3, maxLength: 40 },
      {
        name: 'deviceType', label: 'Sensor type', type: 'select', required: true,
        options: [['temperature', 'Temperature probe'], ['vibration', 'Vibration sensor'], ['pressure', 'Pressure transducer'], ['flow', 'Flow meter']]
      },
      {
        name: 'serial', label: 'Serial number', type: 'text', required: true, uppercase: true,
        pattern: /^[A-Z0-9]{4}-[A-Z0-9]{4}$/, patternMessage: 'Serial number must look like AB12-CD34.'
      }
    ]
  },
  {
    id: 'connectivity',
    title: 'Connectivity',
    fields: [
      {
        name: 'protocol', label: 'Protocol', type: 'radio', required: true,
        options: [['mqtt', 'MQTT'], ['mqtts', 'MQTT over TLS'], ['coap', 'CoAP'], ['lorawan', 'LoRaWAN packet forwarder']]
      },
      {
        name: 'gatewayHost', label: 'Gateway host', type: 'text', required: true,
        validate: (value) => (isValidHost(value) ? null : 'Gateway host must be a hostname or an IPv4 address.')
      },
      { name: 'port', label: 'Port', type: 'number', required: true, integer: true, min: 1, max: 65535 }
    ]
  },
  {
    id: 'thresholds',
    title: 'Thresholds',
    fields: [
      { name: 'sampleInterval', label: 'Sample interval', type: 'number', required: true, integer: true, min: 1, max: 3600, suffix: 's' },
      { name: 'alertLow', label: 'Low alert threshold', type: 'number', required: true, unit: true },
      {
        name: 'alertHigh', label: 'High alert threshold', type: 'number', required: true, unit: true,
        validate: (value, data) => (data.alertLow === null || value > data.alertLow ? null : 'High alert threshold must be above the low one.')
      }
    ]
  },
  { id: 'review', title: 'Review', fields: [] }
];

function normalize(field, raw) {
  const text = String(raw ?? '').trim();
  if (field.type === 'number') {
    const parsed = text === '' ? NaN : Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return field.uppercase ? text.toUpperCase() : text;
}

function checkField(field, raw, data) {
  const text = String(raw ?? '').trim();
  if (!text) return field.required ? `${field.label} is required.` : null;
  const value = normalize(field, raw);
  if (field.type === 'number') {
    if (value === null) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
    if (field.min !== undefined && value < field.min) return `${field.label} must be at least ${field.min}.`;
    if (field.max !== undefined && value > field.max) return `${field.label} must be at most ${field.max}.`;
  }
  if (field.options && !field.options.some(([option]) => option === value)) return `Choose a valid ${field.label.toLowerCase()}.`;
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  if (field.pattern && !field.pattern.test(value)) return field.patternMessage || `${field.label} has the wrong format.`;
  return field.validate ? field.validate(value, data) || null : null;
}

export class SmartIotNexusStepWizard {
  constructor({ steps = PROVISIONING_STEPS, initialData = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('A wizard needs at least two steps');
    this.steps = steps;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.initialData = { ...initialData };
    this.reset();
  }

  reset() {
    this.values = {};
    for (const name of this.fields.keys()) this.values[name] = this.initialData[name] ?? '';
    this.currentIndex = 0;
    this.furthestIndex = 0;
    this.errors = {};
    this.submitted = false;
  }

  get currentStep() { return this.steps[this.currentIndex]; }
  get isFirstStep() { return this.currentIndex === 0; }
  get isLastStep() { return this.currentIndex === this.steps.length - 1; }

  setField(name, value) {
    if (!this.fields.has(name)) throw new RangeError(`Unknown field "${name}"`);
    this.values[name] = value;
    delete this.errors[name];
    this.submitted = false;
  }

  validateStep(index) {
    const errors = {};
    const data = this.getFormData();
    for (const field of this.steps[index]?.fields ?? []) {
      const message = checkField(field, this.values[field.name], data);
      if (message) errors[field.name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Validates the visible step and keeps its errors so the UI can show them.
  validateCurrentStep() {
    const result = this.validateStep(this.currentIndex);
    this.errors = result.errors;
    return result;
  }

  nextStep() {
    if (this.isLastStep || !this.validateCurrentStep().valid) return false;
    this.currentIndex += 1;
    this.furthestIndex = Math.max(this.furthestIndex, this.currentIndex);
    return true;
  }

  previousStep() {
    if (this.isFirstStep) return false;
    this.currentIndex -= 1;
    this.errors = {};
    return true;
  }

  // Going back is always allowed; going forward only when every step before the target passes.
  canVisit(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.steps.length) return false;
    if (index <= this.currentIndex) return true;
    for (let i = 0; i < index; i += 1) {
      if (!this.validateStep(i).valid) return false;
    }
    return true;
  }

  goToStep(index) {
    if (index === this.currentIndex || !this.canVisit(index)) return false;
    this.currentIndex = index;
    this.furthestIndex = Math.max(this.furthestIndex, index);
    this.errors = {};
    return true;
  }

  getStepStates() {
    return this.steps.map((step, i) => {
      if (i === this.currentIndex) return 'current';
      if (i === this.steps.length - 1) return this.submitted ? 'complete' : 'upcoming';
      return i < this.furthestIndex && this.validateStep(i).valid ? 'complete' : 'upcoming';
    });
  }

  getFormData() {
    const data = {};
    for (const [name, field] of this.fields) data[name] = normalize(field, this.values[name]);
    return data;
  }

  getSummary() {
    const data = this.getFormData();
    const unit = SENSOR_UNITS[data.deviceType] || '';
    return this.steps
      .map((step, index) => ({ index, id: step.id, title: step.title, items: step.fields.map((field) => {
        const value = data[field.name];
        let shown = value === null || value === '' ? 'Not set' : String(value);
        const option = field.options?.find(([key]) => key === value);
        if (option) shown = option[1];
        else if (value !== null && field.suffix) shown += ` ${field.suffix}`;
        else if (value !== null && field.unit && unit) shown += ` ${unit}`;
        return { name: field.name, label: field.label, value: shown };
      }) }))
      .filter((group) => group.items.length > 0);
  }

  buildConfig() {
    const data = this.getFormData();
    return {
      device: { name: data.deviceName, type: data.deviceType, serial: data.serial },
      connectivity: { protocol: data.protocol, host: data.gatewayHost, port: data.port },
      telemetry: {
        sampleIntervalSeconds: data.sampleInterval,
        alerts: { low: data.alertLow, high: data.alertHigh, unit: SENSOR_UNITS[data.deviceType] || null }
      }
    };
  }

  // Re-checks every step; on failure jumps to the first broken one.
  submit() {
    for (let i = 0; i < this.steps.length; i += 1) {
      const result = this.validateStep(i);
      if (!result.valid) {
        this.currentIndex = i;
        this.errors = result.errors;
        return { ok: false, stepIndex: i, errors: result.errors };
      }
    }
    this.submitted = true;
    return { ok: true, config: this.buildConfig() };
  }
}

function initWizardPage() {
  const form = document.getElementById('wizardForm');
  if (!form) return;
  const wizard = new SmartIotNexusStepWizard();
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const progress = document.getElementById('wizardProgress');
  const progressFill = document.getElementById('wizardProgressFill');
  const banner = document.getElementById('wizardBanner');
  const bannerList = document.getElementById('wizardBannerList');
  const backBtn = document.getElementById('wizardBack');
  const nextBtn = document.getElementById('wizardNext');
  const summary = document.getElementById('reviewSummary');
  const result = document.getElementById('wizardResult');
  const output = document.getElementById('configOutput');
  const copyStatus = document.getElementById('copyStatus');
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  let bannerKey = '';

  const inputFor = (name) => form.elements.namedItem(name);
  const focusTarget = (name) => {
    const control = inputFor(name);
    return control instanceof RadioNodeList ? control[0] : control;
  };

  // Picks up values the browser restored or prefilled in the form.
  function syncFromForm() {
    for (const name of wizard.fields.keys()) {
      const control = inputFor(name);
      if (control && control.value !== '') wizard.setField(name, control.value);
    }
  }

  function showFieldErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      const errorEl = document.getElementById(`${name}Error`);
      const control = inputFor(name);
      const controls = control instanceof RadioNodeList ? [...control] : [control];
      controls.forEach((el) => el?.setAttribute('aria-invalid', message ? 'true' : 'false'));
      if (errorEl) {
        errorEl.textContent = message || '';
        errorEl.hidden = !message;
      }
    }
    const messages = Object.entries(wizard.errors);
    const key = JSON.stringify(messages);
    if (key === bannerKey) return;
    bannerKey = key;
    bannerList.replaceChildren(...messages.map(([name, message]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${focusTarget(name)?.id || ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        focusTarget(name)?.focus();
      });
      item.append(link);
      return item;
    }));
    banner.hidden = messages.length === 0;
  }

  function updateUnits() {
    const unit = SENSOR_UNITS[wizard.getFormData().deviceType] || '';
    document.querySelectorAll('[data-unit]').forEach((el) => { el.textContent = unit ? `(${unit})` : ''; });
  }

  function renderSummary() {
    summary.replaceChildren(...wizard.getSummary().map((group) => {
      const section = document.createElement('div');
      section.className = 'summary-group';
      const head = document.createElement('div');
      head.className = 'summary-head';
      const title = document.createElement('h3');
      title.textContent = group.title;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn btn-link';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit ${group.title.toLowerCase()} step`);
      edit.addEventListener('click', () => move(() => wizard.goToStep(group.index), -1));
      head.append(title, edit);
      const list = document.createElement('dl');
      for (const item of group.items) {
        const term = document.createElement('dt');
        term.textContent = item.label;
        const detail = document.createElement('dd');
        detail.textContent = item.value;
        list.append(term, detail);
      }
      section.append(head, list);
      return section;
    }));
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;
    panels.forEach((panel, i) => {
      const active = i === wizard.currentIndex;
      panel.hidden = !active;
      panel.classList.remove('slide-forward', 'slide-back');
      if (active && direction && !reduceMotion) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'slide-forward' : 'slide-back');
      }
    });
    pills.forEach((pill, i) => {
      pill.dataset.state = states[i];
      pill.disabled = !wizard.canVisit(i);
      if (states[i] === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      const stateText = pill.querySelector('.step-state');
      if (stateText) stateText.textContent = states[i] === 'complete' ? ', completed' : states[i] === 'current' ? ', current step' : '';
    });
    const percent = Math.round((wizard.currentIndex / (total - 1)) * 100);
    progressFill.style.width = `${percent}%`;
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Generate config' : 'Next';
    if (wizard.isLastStep) renderSummary();
    updateUnits();
    showFieldErrors();
  }

  function move(action, direction) {
    if (!action()) return false;
    result.hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  form.addEventListener('input', (event) => {
    const { name, value } = event.target;
    if (!wizard.fields.has(name)) return;
    wizard.setField(name, value);
    if (name === 'protocol') {
      const port = inputFor('port');
      const current = Number(port.value);
      if (!port.value || Object.values(DEFAULT_PORTS).includes(current)) {
        port.value = String(DEFAULT_PORTS[value]);
        wizard.setField('port', port.value);
      }
    }
    if (name === 'deviceType') updateUnits();
    showFieldErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!move(() => wizard.nextStep(), 1)) {
        showFieldErrors();
        const first = Object.keys(wizard.errors)[0];
        if (first) focusTarget(first)?.focus();
      }
      return;
    }
    const outcome = wizard.submit();
    if (!outcome.ok) {
      render(-1);
      focusTarget(Object.keys(outcome.errors)[0])?.focus();
      return;
    }
    render();
    output.textContent = JSON.stringify(outcome.config, null, 2);
    copyStatus.textContent = '';
    result.hidden = false;
    result.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  document.getElementById('copyConfig')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      copyStatus.textContent = 'Config copied to the clipboard.';
    } catch {
      copyStatus.textContent = 'Copy is blocked here. Select the text above and copy it by hand.';
    }
  });

  document.getElementById('restartWizard')?.addEventListener('click', () => {
    wizard.reset();
    form.reset();
    syncFromForm();
    result.hidden = true;
    render(-1);
    panels[0].querySelector('h2')?.focus();
  });

  syncFromForm();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWizardPage);
  else initWizardPage();
}

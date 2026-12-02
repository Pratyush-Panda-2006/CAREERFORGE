// Apex Zero reservation request wizard. Four steps (driver, build, delivery, review), each one a
// validation gate. The class has no DOM code so the rules can be tested on their own; the page
// code at the bottom wires it to the form. The request is only built in the browser, never sent.

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const POSTAL_PATTERN = /^[A-Z0-9][A-Z0-9 -]{1,8}[A-Z0-9]$/;
const byTransport = (data) => data.deliveryMethod === 'transport';

export const RESERVATION_STEPS = [
  {
    id: 'driver',
    title: 'Driver',
    fields: [
      { name: 'fullName', label: 'Full name', type: 'text', required: true, minLength: 2, maxLength: 60 },
      { name: 'email', label: 'Email', type: 'text', required: true, pattern: EMAIL_PATTERN, patternMessage: 'Email must look like name@example.com.' },
      {
        name: 'region', label: 'Region', type: 'select', required: true,
        options: [['north-america', 'North America'], ['europe', 'Europe'], ['middle-east', 'Middle East'], ['asia-pacific', 'Asia Pacific']],
      },
    ],
  },
  {
    id: 'build',
    title: 'Build',
    fields: [
      {
        name: 'paint', label: 'Paint', type: 'radio', required: true,
        options: [['obsidian', 'Obsidian Black'], ['titanium', 'Liquid Titanium'], ['apex-red', 'Apex Red'], ['glacier', 'Glacier White']],
      },
      { name: 'wheels', label: 'Wheels', type: 'select', required: true, options: [['forged-20', '20 inch forged alloy'], ['carbon-21', '21 inch carbon aero']] },
      {
        name: 'interior', label: 'Interior', type: 'select', required: true,
        options: [['alcantara', 'Black Alcantara'], ['tan-leather', 'Tan leather'], ['track-shells', 'Carbon track shells']],
      },
    ],
  },
  {
    id: 'delivery',
    title: 'Delivery',
    fields: [
      { name: 'deliveryMethod', label: 'Delivery method', type: 'radio', required: true, options: [['collection', 'Factory collection'], ['transport', 'Enclosed transport']] },
      // City and postal code only count when the car is shipped.
      { name: 'city', label: 'Delivery city', type: 'text', required: true, when: byTransport, minLength: 2, maxLength: 60 },
      {
        name: 'postalCode', label: 'Postal code', type: 'text', required: true, when: byTransport, uppercase: true,
        pattern: POSTAL_PATTERN, patternMessage: 'Postal code should be 3 to 10 letters or digits.',
      },
      {
        name: 'deliveryWindow', label: 'Delivery window', type: 'select', required: true,
        options: [['earliest', 'First available slot'], ['six-months', 'Within 6 months'], ['twelve-months', '6 to 12 months']],
      },
    ],
  },
  { id: 'review', title: 'Review', fields: [] },
];

function normalize(field, raw) {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  return field.uppercase ? text.toUpperCase() : text;
}

const isActive = (field, data) => !field.when || field.when(data);

function checkField(field, raw, data) {
  if (!isActive(field, data)) return null;
  const value = normalize(field, raw);
  if (!value) return field.required ? `${field.label} is required.` : null;
  if (field.options && !field.options.some(([key]) => key === value)) return `Pick a ${field.label.toLowerCase()} from the list.`;
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  if (field.pattern && !field.pattern.test(value)) return field.patternMessage;
  return null;
}

export class AutomotiveHypercarStepWizard {
  constructor({ steps = RESERVATION_STEPS } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('The wizard needs at least two steps.');
    this.steps = steps;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.reset();
  }

  reset() {
    this.values = Object.fromEntries([...this.fields.keys()].map((name) => [name, '']));
    this.currentIndex = 0;
    this.furthestIndex = 0;
    this.errors = {};
    this.submitted = false;
  }

  get currentStep() { return this.steps[this.currentIndex]; }
  get isFirstStep() { return this.currentIndex === 0; }
  get isLastStep() { return this.currentIndex === this.steps.length - 1; }

  setField(name, value) {
    if (!this.fields.has(name)) throw new RangeError(`Unknown field "${name}".`);
    this.values[name] = value;
    delete this.errors[name];
    this.submitted = false;
  }

  // Raw form values cleaned up. Fields that do not apply (address on factory collection) come back as null.
  getFormData() {
    const data = {};
    for (const [name, field] of this.fields) data[name] = normalize(field, this.values[name]);
    for (const [name, field] of this.fields) if (!isActive(field, data)) data[name] = null;
    return data;
  }

  isFieldActive(name) {
    const field = this.fields.get(name);
    return Boolean(field) && isActive(field, this.getFormData());
  }

  validateStep(index) {
    const data = this.getFormData();
    const errors = {};
    for (const field of this.steps[index]?.fields ?? []) {
      const message = checkField(field, this.values[field.name], data);
      if (message) errors[field.name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the visible step and keeps the errors so the page can show them.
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

  // Going back is always fine. Going forward needs every step before the target to pass.
  canVisit(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.steps.length) return false;
    if (index <= this.currentIndex) return true;
    for (let i = 0; i < index; i += 1) if (!this.validateStep(i).valid) return false;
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
    const last = this.steps.length - 1;
    return this.steps.map((step, i) => {
      if (i === this.currentIndex) return 'current';
      if (i === last) return this.submitted ? 'complete' : 'upcoming';
      return i < this.furthestIndex && this.validateStep(i).valid ? 'complete' : 'upcoming';
    });
  }

  // Groups for the review card, with option keys turned back into their labels.
  getSummary() {
    const data = this.getFormData();
    return this.steps
      .filter((step) => step.fields.length)
      .map((step) => ({
        index: this.steps.indexOf(step),
        title: step.title,
        items: step.fields
          .filter((field) => isActive(field, data))
          .map((field) => {
            const value = data[field.name];
            const option = field.options?.find(([key]) => key === value);
            return { name: field.name, label: field.label, value: option ? option[1] : value || 'Not set' };
          }),
      }));
  }

  buildRequest() {
    const data = this.getFormData();
    const label = (name) => this.fields.get(name).options.find(([key]) => key === data[name])?.[1] ?? null;
    return {
      model: 'Apex Zero',
      driver: { name: data.fullName, email: data.email, region: label('region') },
      build: { paint: label('paint'), wheels: label('wheels'), interior: label('interior') },
      delivery: {
        method: label('deliveryMethod'),
        ...(data.deliveryMethod === 'transport' ? { city: data.city, postalCode: data.postalCode } : {}),
        window: label('deliveryWindow'),
      },
    };
  }

  // Re-checks every step. On a failure it moves to the first broken step and reports its errors.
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
    return { ok: true, request: this.buildRequest() };
  }
}

function initWizard() {
  const form = document.getElementById('wizard');
  if (!form) return;
  const $ = (id) => document.getElementById(id);
  const wizard = new AutomotiveHypercarStepWizard();
  const panels = [...form.querySelectorAll('.panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let bannerKey = '';

  const control = (name) => form.elements.namedItem(name);
  // Radio groups come back as a RadioNodeList; focus goes to the checked option or the first one.
  const focusable = (name) => {
    const el = control(name);
    if (typeof RadioNodeList !== 'undefined' && el instanceof RadioNodeList) return [...el].find((radio) => radio.checked) || el[0];
    return el;
  };

  function syncFromForm() {
    for (const name of wizard.fields.keys()) {
      const el = control(name);
      if (el && el.value !== '') wizard.setField(name, el.value);
    }
  }

  function showErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      const el = control(name);
      const list = typeof RadioNodeList !== 'undefined' && el instanceof RadioNodeList ? [...el] : [el];
      list.forEach((item) => item?.setAttribute('aria-invalid', message ? 'true' : 'false'));
      const errorEl = $(`${name}-error`);
      if (errorEl) {
        errorEl.textContent = message || '';
        errorEl.hidden = !message;
      }
    }
    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    if (key === bannerKey) return;
    bannerKey = key;
    $('banner-list').replaceChildren(...entries.map(([name, message]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${focusable(name)?.id || ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        focusable(name)?.focus();
      });
      item.append(link);
      return item;
    }));
    $('banner').hidden = entries.length === 0;
  }

  function toggleTransportFields() {
    $('transport-fields').hidden = !wizard.isFieldActive('city');
  }

  function renderSummary() {
    $('summary').replaceChildren(...wizard.getSummary().map((group) => {
      const box = document.createElement('section');
      box.className = 'summary-group';
      const head = document.createElement('div');
      head.className = 'summary-head';
      const title = document.createElement('h3');
      title.textContent = group.title;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'link-btn';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit the ${group.title.toLowerCase()} step`);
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
      box.append(head, list);
      return box;
    }));
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;
    panels.forEach((panel, i) => {
      const active = i === wizard.currentIndex;
      panel.hidden = !active;
      panel.classList.remove('slide-next', 'slide-prev');
      if (active && direction && !motion.matches) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'slide-next' : 'slide-prev');
      }
    });
    pills.forEach((pill, i) => {
      pill.dataset.state = states[i];
      pill.disabled = !wizard.canVisit(i);
      if (states[i] === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      pill.querySelector('.sr-only').textContent = states[i] === 'complete' ? ', done' : states[i] === 'current' ? ', current step' : '';
    });
    $('progress-fill').style.width = `${Math.round((wizard.currentIndex / (total - 1)) * 100)}%`;
    const progress = $('progress');
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    $('back').disabled = wizard.isFirstStep;
    $('next').textContent = wizard.isLastStep ? 'Build request' : 'Next';
    if (wizard.isLastStep) renderSummary();
    toggleTransportFields();
    showErrors();
  }

  function move(action, direction) {
    if (!action()) return false;
    $('result').hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2').focus();
    return true;
  }

  form.addEventListener('input', (event) => {
    const { name, value } = event.target;
    if (!wizard.fields.has(name)) return;
    wizard.setField(name, value);
    if (name === 'deliveryMethod') toggleTransportFields();
    showErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!move(() => wizard.nextStep(), 1)) {
        showErrors();
        focusable(Object.keys(wizard.errors)[0])?.focus();
      }
      return;
    }
    const outcome = wizard.submit();
    if (!outcome.ok) {
      render(-1);
      focusable(Object.keys(outcome.errors)[0])?.focus();
      return;
    }
    render();
    $('output').textContent = JSON.stringify(outcome.request, null, 2);
    $('copy-status').textContent = '';
    $('result').hidden = false;
    $('result-title').focus();
  });

  $('back').addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  $('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('output').textContent);
      $('copy-status').textContent = 'Request copied to the clipboard.';
    } catch {
      $('copy-status').textContent = 'Copying is blocked here. Select the text above and copy it by hand.';
    }
  });

  $('restart').addEventListener('click', () => {
    wizard.reset();
    form.reset();
    syncFromForm();
    $('result').hidden = true;
    render(-1);
    panels[0].querySelector('h2').focus();
  });

  syncFromForm();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWizard);
  else initWizard();
}

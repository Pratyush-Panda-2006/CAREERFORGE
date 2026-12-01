/**
 * Pulse Wave 2026 - Pass booking wizard
 * Four steps (pass, lead attendee, arrival, review) with a validation gate on each,
 * step pills that track progress, and a price summary that uses the same prices and
 * group discount / service fee rules as the "Get your pass" section on index.html.
 * Everything stays in the browser: nothing is sent and nothing is charged.
 */

export const TIERS = {
  ga: { name: 'General Admission', cents: 14900 },
  vip: { name: 'VIP Access', cents: 34900 },
  ultra: { name: 'Ultra Platinum', cents: 79900 }
};

export const ADDONS = {
  tent: { name: 'Tent Camping', cents: 6000 },
  locker: { name: 'Locker', cents: 2500 },
  fastpass: { name: 'Fast-Pass', cents: 4500 }
};

export const GROUP_MIN_TICKETS = 5;
const GROUP_DISCOUNT = 0.1;
const SERVICE_FEE = 0.08;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const optionsOf = (table) => Object.entries(table).map(([key, item]) => [key, item.name]);

export function formatMoney(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
}

// Same maths as calculateOrder() on the main page: add-ons are per ticket,
// 10% off from 5 tickets, then an 8% service fee on what is left.
export function calculateTotal({ tier, quantity, addons = [] }) {
  const lines = [];
  const count = Number.isInteger(quantity) && quantity > 0 ? quantity : 0;
  if (!TIERS[tier] || count === 0) return { lines, subtotal: 0, discount: 0, fee: 0, total: 0 };
  lines.push({ label: `${TIERS[tier].name} x ${count}`, cents: TIERS[tier].cents * count });
  for (const key of addons) {
    if (ADDONS[key]) lines.push({ label: `${ADDONS[key].name} x ${count}`, cents: ADDONS[key].cents * count });
  }
  const subtotal = lines.reduce((sum, line) => sum + line.cents, 0);
  const discount = count >= GROUP_MIN_TICKETS ? Math.round(subtotal * GROUP_DISCOUNT) : 0;
  const fee = Math.round((subtotal - discount) * SERVICE_FEE);
  return { lines, subtotal, discount, fee, total: subtotal - discount + fee };
}

export const BOOKING_STEPS = [
  {
    id: 'pass',
    title: 'Pass',
    fields: [
      { name: 'tier', label: 'Pass tier', type: 'radio', required: true, options: optionsOf(TIERS) },
      { name: 'quantity', label: 'Number of passes', type: 'number', required: true, integer: true, min: 1, max: 10 },
      { name: 'addons', label: 'Add-ons', type: 'checkbox', options: optionsOf(ADDONS) }
    ]
  },
  {
    id: 'attendee',
    title: 'Lead attendee',
    fields: [
      { name: 'fullName', label: 'Full name', type: 'text', required: true, minLength: 2, maxLength: 60 },
      {
        name: 'email', label: 'Email', type: 'text', required: true, lowercase: true,
        pattern: EMAIL_PATTERN, patternMessage: 'Email must look like name@example.com.'
      },
      {
        name: 'confirmEmail', label: 'Confirm email', type: 'text', required: true, lowercase: true, inSummary: false,
        validate: (value, data) => (value === data.email ? null : 'The two email addresses do not match.')
      }
    ]
  },
  {
    id: 'arrival',
    title: 'Arrival',
    fields: [
      { name: 'arrivalDay', label: 'Arrival day', type: 'select', required: true, options: [['oct24', 'Oct 24 (Day 1)'], ['oct25', 'Oct 25 (Day 2)'], ['oct26', 'Oct 26 (Day 3)']] },
      { name: 'travel', label: 'Getting there', type: 'radio', required: true, options: [['shuttle', 'Festival shuttle'], ['car', 'Car, with parking'], ['transit', 'Train or on foot']] },
      {
        name: 'carPlate', label: 'Car plate', type: 'text', uppercase: true, maxLength: 10,
        requiredWhen: (data) => data.travel === 'car',
        pattern: /^[A-Z0-9][A-Z0-9 -]{1,9}$/, patternMessage: 'Car plate can only use letters, numbers, spaces and dashes (2 to 10).'
      }
    ]
  },
  { id: 'review', title: 'Review', fields: [] }
];

function normalize(field, raw) {
  if (field.type === 'checkbox') {
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return field.options.map(([key]) => key).filter((key) => list.includes(key));
  }
  const text = String(raw ?? '').trim();
  if (field.type === 'number') {
    const parsed = text === '' ? NaN : Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (field.uppercase) return text.toUpperCase();
  if (field.lowercase) return text.toLowerCase();
  return text;
}

function checkField(field, raw, data) {
  const value = normalize(field, raw);
  if (field.type === 'checkbox') return null;
  const required = field.required || Boolean(field.requiredWhen?.(data));
  if (value === '' || (field.type === 'number' && String(raw ?? '').trim() === '')) {
    return required ? `${field.label} is required.` : null;
  }
  // An optional field that does not apply right now (car plate without a car) is not checked.
  if (field.requiredWhen && !required) return null;
  if (field.type === 'number') {
    if (value === null) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
    if (field.min !== undefined && value < field.min) return `${field.label} must be at least ${field.min}.`;
    if (field.max !== undefined && value > field.max) return `${field.label} can be at most ${field.max}.`;
  }
  if (field.options && !field.options.some(([key]) => key === value)) return `Choose a ${field.label.toLowerCase()}.`;
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  if (field.pattern && !field.pattern.test(value)) return field.patternMessage;
  return field.validate?.(value, data) ?? null;
}

export class FestivalHubStepWizard {
  constructor({ steps = BOOKING_STEPS, initialData = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('The wizard needs at least two steps.');
    this.steps = steps;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.initialData = { ...initialData };
    this.reset();
  }

  reset() {
    this.values = {};
    for (const [name, field] of this.fields) this.values[name] = this.initialData[name] ?? (field.type === 'checkbox' ? [] : '');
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

  validateStep(index) {
    const data = this.getFormData();
    const errors = {};
    for (const field of this.steps[index]?.fields ?? []) {
      const message = checkField(field, this.values[field.name], data);
      if (message) errors[field.name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the step on screen and keeps the errors for the UI.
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

  // Back is always fine; forward only if every step before the target passes.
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
    // The plate only belongs to the booking when arriving by car.
    if ('carPlate' in data && data.travel !== 'car') data.carPlate = '';
    return data;
  }

  getSummary() {
    const data = this.getFormData();
    return this.steps
      .map((step, index) => ({
        index,
        id: step.id,
        title: step.title,
        items: step.fields
          .filter((field) => field.inSummary !== false && !(field.requiredWhen && !field.requiredWhen(data)))
          .map((field) => {
            const value = data[field.name];
            let shown;
            if (Array.isArray(value)) shown = value.length ? value.map((key) => field.options.find(([k]) => k === key)[1]).join(', ') : 'None';
            else shown = field.options?.find(([key]) => key === value)?.[1] ?? (value === null || value === '' ? 'Not set' : String(value));
            return { name: field.name, label: field.label, value: shown };
          })
      }))
      .filter((group) => group.items.length > 0);
  }

  getPricing() {
    const { tier, quantity, addons } = this.getFormData();
    return calculateTotal({ tier, quantity, addons });
  }

  // Re-checks every step; on failure it jumps to the first broken one.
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
    return { ok: true, data: this.getFormData(), pricing: this.getPricing() };
  }
}

// Plain text version of the booking for the result card and the Copy button.
export function bookingText(summary, pricing) {
  const lines = ['PULSE WAVE 2026 - booking request'];
  for (const group of summary) {
    lines.push('', group.title.toUpperCase());
    for (const item of group.items) lines.push(`${item.label}: ${item.value}`);
  }
  lines.push('', 'PRICE');
  for (const line of pricing.lines) lines.push(`${line.label}: ${formatMoney(line.cents)}`);
  if (pricing.discount) lines.push(`Group discount (10%): ${formatMoney(-pricing.discount)}`);
  lines.push(`Service fee (8%): ${formatMoney(pricing.fee)}`, `Total: ${formatMoney(pricing.total)}`);
  return lines.join('\n');
}

function initWizardPage() {
  const form = document.getElementById('wizardForm');
  if (!form) return;
  const wizard = new FestivalHubStepWizard();
  const $ = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let bannerKey = '';

  const controlsFor = (name) => [...form.querySelectorAll(`[name="${name}"]`)];
  const focusTarget = (name) => controlsFor(name).find((el) => el.checked) || controlsFor(name)[0];

  const readControl = (name) => {
    const controls = controlsFor(name);
    if (!controls.length) return undefined;
    if (controls[0].type === 'checkbox') return controls.filter((el) => el.checked).map((el) => el.value);
    if (controls[0].type === 'radio') return controls.find((el) => el.checked)?.value ?? '';
    return controls[0].value;
  };

  function syncFromForm() {
    for (const name of wizard.fields.keys()) {
      const value = readControl(name);
      if (value !== undefined) wizard.setField(name, value);
    }
  }

  function showErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      controlsFor(name).forEach((el) => el.setAttribute('aria-invalid', message ? 'true' : 'false'));
      const errorEl = $(`${name}Error`);
      if (errorEl) {
        errorEl.textContent = message || '';
        errorEl.hidden = !message;
      }
    }
    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    if (key === bannerKey) return;
    bannerKey = key;
    $('wizardBannerList').replaceChildren(...entries.map(([name, message]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${focusTarget(name)?.id ?? ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        focusTarget(name)?.focus();
      });
      item.append(link);
      return item;
    }));
    $('wizardBanner').hidden = entries.length === 0;
  }

  function updatePlateField() {
    $('carPlateField').hidden = wizard.getFormData().travel !== 'car';
  }

  function updateLivePrice() {
    const pricing = wizard.getPricing();
    $('livePrice').textContent = pricing.total ? `Estimated total ${formatMoney(pricing.total)}${pricing.discount ? ', group discount applied' : ''}` : 'Pick a tier and the number of passes to see a total.';
  }

  function renderReview() {
    $('reviewSummary').replaceChildren(...wizard.getSummary().map((group) => {
      const card = document.createElement('div');
      card.className = 'summary-group';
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
      card.append(head, list);
      return card;
    }));
    const pricing = wizard.getPricing();
    const rows = pricing.lines.map((line) => [line.label, formatMoney(line.cents)]);
    if (pricing.discount) rows.push(['Group discount (10%)', formatMoney(-pricing.discount)]);
    rows.push(['Service fee (8%)', formatMoney(pricing.fee)], ['Total', formatMoney(pricing.total)]);
    $('priceTable').replaceChildren(...rows.map(([label, amount], i) => {
      const row = document.createElement('div');
      row.className = i === rows.length - 1 ? 'price-row is-total' : 'price-row';
      const term = document.createElement('dt');
      term.textContent = label;
      const detail = document.createElement('dd');
      detail.textContent = amount;
      row.append(term, detail);
      return row;
    }));
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;
    panels.forEach((panel, i) => {
      const active = i === wizard.currentIndex;
      panel.hidden = !active;
      panel.classList.remove('slide-next', 'slide-prev');
      if (active && direction && !reduceMotion) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'slide-next' : 'slide-prev');
      }
    });
    pills.forEach((pill, i) => {
      pill.dataset.state = states[i];
      pill.disabled = !wizard.canVisit(i);
      if (states[i] === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      pill.querySelector('.step-state').textContent = states[i] === 'complete' ? ', done' : states[i] === 'current' ? ', current step' : '';
    });
    $('wizardProgressFill').style.width = `${Math.round((wizard.currentIndex / (total - 1)) * 100)}%`;
    $('wizardProgress').setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    $('wizardProgress').setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    $('wizardBack').disabled = wizard.isFirstStep;
    $('wizardNext').textContent = wizard.isLastStep ? 'Confirm booking' : 'Next';
    if (wizard.isLastStep) renderReview();
    updatePlateField();
    updateLivePrice();
    showErrors();
  }

  function move(action, direction) {
    if (!action()) return false;
    $('wizardResult').hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  function onFieldChange(event) {
    const { name } = event.target;
    if (!wizard.fields.has(name)) return;
    wizard.setField(name, readControl(name));
    if (name === 'travel') updatePlateField();
    updateLivePrice();
    showErrors();
  }

  form.addEventListener('input', onFieldChange);
  form.addEventListener('change', onFieldChange);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!move(() => wizard.nextStep(), 1)) {
        showErrors();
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
    $('bookingOutput').textContent = bookingText(wizard.getSummary(), outcome.pricing);
    $('copyStatus').textContent = '';
    $('wizardResult').hidden = false;
    $('resultTitle').focus();
  });

  $('wizardBack').addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  $('copyBooking').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('bookingOutput').textContent);
      $('copyStatus').textContent = 'Booking summary copied.';
    } catch {
      $('copyStatus').textContent = 'Copy is blocked here. Select the text above and copy it by hand.';
    }
  });

  $('restartWizard').addEventListener('click', () => {
    form.reset();
    wizard.reset();
    syncFromForm();
    $('wizardResult').hidden = true;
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

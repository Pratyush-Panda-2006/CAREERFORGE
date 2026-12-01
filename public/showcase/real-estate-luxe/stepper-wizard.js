/**
 * Real Estate Luxe - Purchase offer wizard
 * Walks a buyer through the offer, financing and closing terms for one of the
 * Vanguard estates with a validation gate on every step, then shows a review
 * summary and drafts a letter of intent in the browser. Nothing is sent anywhere.
 */

// Same residences and asking prices as the listing grid on the main page.
export const ESTATES = [
  { id: 'glass-horizon', name: 'The Glass Horizon Villa', location: 'Malibu, California', price: 14500000 },
  { id: 'skyline-penthouse', name: 'Skyline Sky-Penthouse', location: 'Tribeca, New York', price: 22000000 },
  { id: 'aspen-ridge', name: 'Aspen Ridge Lodge', location: 'Aspen, Colorado', price: 35000000 },
  { id: 'azur-chateau', name: 'Château des Roches', location: "Côte d'Azur, France", price: 18500000 },
  { id: 'cay-island', name: 'Private Cay Island', location: 'Exuma, Bahamas', price: 12000000 },
  { id: 'wilshire-terrace', name: 'Wilshire Terrace Penthouse', location: 'Beverly Hills, California', price: 2800000 }
];

// Offers outside this band of the asking price are almost certainly a typo.
export const OFFER_BAND = { min: 0.5, max: 1.5 };
export const CLOSING_WINDOW = { minDays: 14, maxDays: 120 };

const DAY_MS = 24 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export const formatUsd = (value) => usd.format(value);
export const estateById = (id) => ESTATES.find((estate) => estate.id === id) || null;

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// Parses YYYY-MM-DD as a local calendar date. Returns null for anything that is not a real day.
export function parseDate(value) {
  const match = DATE_PATTERN.exec(String(value ?? '').trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

export function toIsoDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(date, days) {
  const next = startOfDay(date);
  next.setDate(next.getDate() + days);
  return next;
}

const borrowing = (data) => data.financing !== '' && data.financing !== 'cash';

export const OFFER_STEPS = [
  {
    id: 'offer',
    title: 'Offer',
    fields: [
      {
        name: 'estate', label: 'Residence', type: 'select', required: true,
        options: ESTATES.map((estate) => [estate.id, estate.name])
      },
      {
        name: 'offerPrice', label: 'Offer price', type: 'number', required: true, integer: true, min: 1, money: true,
        validate: (value, data) => {
          const estate = estateById(data.estate);
          if (!estate) return null;
          const low = estate.price * OFFER_BAND.min;
          const high = estate.price * OFFER_BAND.max;
          return value >= low && value <= high ? null : `Offer price must be between ${formatUsd(low)} and ${formatUsd(high)} for this residence.`;
        }
      },
      { name: 'deposit', label: 'Earnest money deposit', type: 'number', required: true, min: 1, max: 10, suffix: '%' }
    ]
  },
  {
    id: 'financing',
    title: 'Financing',
    fields: [
      {
        name: 'financing', label: 'Financing', type: 'radio', required: true,
        options: [['cash', 'All cash'], ['jumbo', 'Jumbo mortgage'], ['bridge', 'Bridge loan']]
      },
      { name: 'downPayment', label: 'Down payment', type: 'number', required: true, min: 20, max: 99, suffix: '%', when: borrowing },
      { name: 'lender', label: 'Lender', type: 'text', required: true, minLength: 2, maxLength: 60, when: borrowing }
    ]
  },
  {
    id: 'closing',
    title: 'Closing',
    fields: [
      { name: 'buyerName', label: 'Buyer name', type: 'text', required: true, minLength: 2, maxLength: 60 },
      {
        name: 'email', label: 'Email', type: 'text', required: true, maxLength: 120,
        pattern: EMAIL_PATTERN, patternMessage: 'Email must look like name@example.com.'
      },
      {
        name: 'closingDate', label: 'Target closing date', type: 'date', required: true,
        validate: (value, data, env) => {
          const date = parseDate(value);
          if (!date) return 'Target closing date must be a real date.';
          const days = Math.round((date - startOfDay(env.today())) / DAY_MS);
          if (days < CLOSING_WINDOW.minDays) return `Target closing date must be at least ${CLOSING_WINDOW.minDays} days from today.`;
          if (days > CLOSING_WINDOW.maxDays) return `Target closing date must be within ${CLOSING_WINDOW.maxDays} days from today.`;
          return null;
        }
      },
      {
        name: 'contingencies', label: 'Contingencies', type: 'checkbox',
        options: [['inspection', 'Home inspection'], ['appraisal', 'Appraisal'], ['financing', 'Loan approval']],
        validate: (value, data) => (value.includes('financing') && data.financing === 'cash'
          ? 'A loan approval contingency only applies when you borrow. Untick it or change the financing.'
          : null)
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
  return text;
}

function checkField(field, raw, data, env) {
  if (field.when && !field.when(data)) return null;
  const value = normalize(field, raw);
  const empty = field.type === 'checkbox' ? false : String(raw ?? '').trim() === '';
  if (empty) return field.required ? `${field.label} is required.` : null;
  if (field.type === 'number') {
    if (value === null) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
    if (field.min !== undefined && value < field.min) return `${field.label} must be at least ${field.min}${field.suffix || ''}.`;
    if (field.max !== undefined && value > field.max) return `${field.label} must be at most ${field.max}${field.suffix || ''}.`;
  }
  if (field.options && field.type !== 'checkbox' && !field.options.some(([option]) => option === value)) {
    return `Choose a valid ${field.label.toLowerCase()}.`;
  }
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  if (field.pattern && !field.pattern.test(value)) return field.patternMessage || `${field.label} has the wrong format.`;
  return field.validate ? field.validate(value, data, env) || null : null;
}

export class RealEstateLuxeStepWizard {
  constructor({ steps = OFFER_STEPS, initialData = {}, today = () => new Date() } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('A wizard needs at least two steps');
    this.steps = steps;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.initialData = { ...initialData };
    this.env = { today };
    this.reset();
  }

  reset() {
    this.values = {};
    for (const [name, field] of this.fields) {
      this.values[name] = this.initialData[name] ?? (field.type === 'checkbox' ? [] : '');
    }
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

  // Fields hidden by the current answers (e.g. lender for an all cash offer) are skipped.
  isFieldActive(name) {
    const field = this.fields.get(name);
    return Boolean(field) && (!field.when || field.when(this.getFormData({ raw: true })));
  }

  validateStep(index) {
    const errors = {};
    const data = this.getFormData({ raw: true });
    for (const field of this.steps[index]?.fields ?? []) {
      const message = checkField(field, this.values[field.name], data, this.env);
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

  // Trimmed, parsed answers. Fields that do not apply (lender on a cash offer) come back as null.
  getFormData({ raw = false } = {}) {
    const data = {};
    for (const [name, field] of this.fields) data[name] = normalize(field, this.values[name]);
    if (raw) return data;
    for (const [name, field] of this.fields) {
      if (field.when && !field.when(data)) data[name] = null;
    }
    return data;
  }

  getSummary() {
    const data = this.getFormData();
    const estate = estateById(data.estate);
    return this.steps
      .map((step, index) => ({
        index,
        id: step.id,
        title: step.title,
        items: step.fields.filter((field) => !field.when || field.when(data)).map((field) => {
          const value = data[field.name];
          let shown = value === null || value === '' ? 'Not set' : String(value);
          const option = field.options?.find(([key]) => key === value);
          if (field.type === 'checkbox') {
            shown = value.length ? value.map((key) => field.options.find(([k]) => k === key)[1]).join(', ') : 'None (as-is offer)';
          } else if (option) {
            shown = field.name === 'estate' && estate ? `${option[1]}, ${estate.location}` : option[1];
          } else if (value !== null && field.money) {
            shown = formatUsd(value);
          } else if (value !== null && field.suffix) {
            shown = `${value}${field.suffix}`;
            if (field.name === 'deposit' && Number.isFinite(data.offerPrice)) shown += ` (${formatUsd((data.offerPrice * value) / 100)})`;
            if (field.name === 'downPayment' && Number.isFinite(data.offerPrice)) shown += ` (${formatUsd((data.offerPrice * value) / 100)})`;
          } else if (field.type === 'date' && parseDate(value)) {
            shown = parseDate(value).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
          }
          return { name: field.name, label: field.label, value: shown };
        })
      }))
      .filter((group) => group.items.length > 0);
  }

  // Plain text letter of intent built only from the answers. The buyer copies it into their own email.
  buildOfferLetter() {
    const data = this.getFormData();
    const estate = estateById(data.estate);
    const groups = Object.fromEntries(this.getSummary().flatMap((g) => g.items).map((item) => [item.name, item.value]));
    const diff = estate ? ((data.offerPrice - estate.price) / estate.price) * 100 : 0;
    const diffText = `${diff > 0 ? '+' : ''}${diff.toFixed(1)}% vs asking ${estate ? formatUsd(estate.price) : ''}`;
    const financing = data.financing === 'cash'
      ? 'All cash, no loan'
      : `${groups.financing}, ${groups.downPayment} down, loan of ${formatUsd(data.offerPrice * (1 - data.downPayment / 100))} from ${data.lender}`;
    return [
      `Letter of intent: ${estate ? `${estate.name}, ${estate.location}` : 'Unknown residence'}`,
      '',
      `Buyer: ${data.buyerName} <${data.email}>`,
      `Offer price: ${formatUsd(data.offerPrice)} (${diffText})`,
      `Earnest money: ${groups.deposit}, due within 3 business days of acceptance`,
      `Financing: ${financing}`,
      `Target closing: ${groups.closingDate}`,
      `Contingencies: ${groups.contingencies}`,
      '',
      'This letter is non-binding and subject to a signed purchase agreement.'
    ].join('\n');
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
    return { ok: true, letter: this.buildOfferLetter(), data: this.getFormData() };
  }
}

function initWizardPage() {
  const form = document.getElementById('wizardForm');
  if (!form) return;
  const wizard = new RealEstateLuxeStepWizard();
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
  const output = document.getElementById('letterOutput');
  const copyStatus = document.getElementById('copyStatus');
  const loanFields = document.getElementById('loanFields');
  const askingHint = document.getElementById('offerPriceHint');
  const depositAmount = document.getElementById('depositAmount');
  const closingInput = form.elements.namedItem('closingDate');
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  let bannerKey = '';

  const inputFor = (name) => form.elements.namedItem(name);
  const focusTarget = (name) => {
    const control = inputFor(name);
    return control instanceof RadioNodeList ? control[0] : control;
  };
  const controlsFor = (name) => {
    const control = inputFor(name);
    return control instanceof RadioNodeList ? [...control] : control ? [control] : [];
  };
  const readControl = (name) => {
    const controls = controlsFor(name);
    if (controls[0]?.type === 'checkbox') return controls.filter((el) => el.checked).map((el) => el.value);
    return inputFor(name)?.value ?? '';
  };

  // Picks up values the browser restored or prefilled in the form.
  function syncFromForm() {
    for (const name of wizard.fields.keys()) wizard.setField(name, readControl(name));
  }

  function setClosingLimits() {
    const today = new Date();
    closingInput.min = toIsoDate(addDays(today, CLOSING_WINDOW.minDays));
    closingInput.max = toIsoDate(addDays(today, CLOSING_WINDOW.maxDays));
  }

  function updateHints() {
    const data = wizard.getFormData({ raw: true });
    const estate = estateById(data.estate);
    askingHint.textContent = estate
      ? `Asking ${formatUsd(estate.price)}. Offers from ${formatUsd(estate.price * OFFER_BAND.min)} to ${formatUsd(estate.price * OFFER_BAND.max)} are accepted here.`
      : 'Pick a residence first to see its asking price.';
    depositAmount.textContent = Number.isFinite(data.offerPrice) && Number.isFinite(data.deposit)
      ? `${formatUsd((data.offerPrice * data.deposit) / 100)} at this offer price.`
      : 'Usually 1% to 10% of the offer price.';
    const showLoan = wizard.isFieldActive('downPayment');
    loanFields.hidden = !showLoan;
    controlsFor('downPayment').concat(controlsFor('lender')).forEach((el) => { el.disabled = !showLoan; });
  }

  function showFieldErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      const errorEl = document.getElementById(`${name}Error`);
      controlsFor(name).forEach((el) => el.setAttribute('aria-invalid', message ? 'true' : 'false'));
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
    progressFill.style.width = `${Math.round((wizard.currentIndex / (total - 1)) * 100)}%`;
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Draft letter of intent' : 'Next';
    if (wizard.isLastStep) renderSummary();
    updateHints();
    showFieldErrors();
  }

  function move(action, direction) {
    if (!action()) return false;
    result.hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  function onFieldChange(event) {
    const { name } = event.target;
    if (!wizard.fields.has(name)) return;
    const before = estateById(wizard.getFormData({ raw: true }).estate);
    wizard.setField(name, readControl(name));
    if (name === 'estate') {
      // Prefill the asking price unless the buyer already typed their own number.
      const price = inputFor('offerPrice');
      const estate = estateById(readControl('estate'));
      if (estate && (!price.value || Number(price.value) === before?.price)) {
        price.value = String(estate.price);
        wizard.setField('offerPrice', price.value);
      }
    }
    updateHints();
    showFieldErrors();
  }

  form.addEventListener('input', onFieldChange);
  form.addEventListener('change', onFieldChange);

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
    output.textContent = outcome.letter;
    copyStatus.textContent = '';
    result.hidden = false;
    result.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  document.getElementById('copyLetter')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      copyStatus.textContent = 'Letter copied to the clipboard.';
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

  setClosingLimits();
  syncFromForm();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWizardPage);
  else initWizardPage();
}

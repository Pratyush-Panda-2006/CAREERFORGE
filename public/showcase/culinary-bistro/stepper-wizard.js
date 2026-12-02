/**
 * Lumière Bistro - Private dining enquiry wizard
 * Four steps (Event, Menu, Contact, Review) with a validation gate on each one.
 * The last step adds up an estimate and builds a plain text enquiry you can copy.
 * Nothing is sent anywhere.
 */

export const MENUS = {
  seasonal: { label: 'Seasonal 5-course menu', price: 95 },
  tasting: { label: "Chef's 7-course tasting", price: 140 },
  sharing: { label: 'Family-style sharing feast', price: 70 }
};

export const PAIRINGS = {
  none: { label: 'No wine pairing', price: 0 },
  classic: { label: 'Classic French pairing', price: 55 },
  grandcru: { label: 'Grand cru pairing', price: 95 }
};

export const OCCASIONS = [
  ['birthday', 'Birthday'],
  ['anniversary', 'Anniversary'],
  ['business', 'Business dinner'],
  ['rehearsal', 'Rehearsal dinner'],
  ['other', 'Something else']
];

export const SEATINGS = ['18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00'];

export const DIETARY = [
  ['vegetarian', 'Vegetarian'],
  ['gluten-free', 'Gluten-free'],
  ['dairy-free', 'Dairy-free'],
  ['nut-allergy', 'Nut allergy'],
  ['shellfish-allergy', 'Shellfish allergy']
];

export const BOOKING_RULES = { minGuests: 6, maxGuests: 24, minNoticeDays: 2, maxAheadDays: 180, closedWeekday: 1 };

const DAY_MS = 86400000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pairs = (table) => Object.entries(table).map(([key, item]) => [key, item.label]);

// "2026-12-24" -> UTC midnight timestamp, or null when the date does not exist.
export function parseIsoDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? '').trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const time = Date.UTC(year, month - 1, day);
  const check = new Date(time);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return time;
}

// Today's calendar date in the visitor's time zone, as "YYYY-MM-DD".
export function localIsoDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function checkEventDate(value, today) {
  const time = parseIsoDate(value);
  if (time === null) return 'Pick a real date.';
  const days = Math.round((time - parseIsoDate(today)) / DAY_MS);
  if (days < BOOKING_RULES.minNoticeDays) return `Private dining needs at least ${BOOKING_RULES.minNoticeDays} days notice.`;
  if (days > BOOKING_RULES.maxAheadDays) return `We take enquiries up to ${BOOKING_RULES.maxAheadDays} days ahead.`;
  if (new Date(time).getUTCDay() === BOOKING_RULES.closedWeekday) return 'The bistro is closed on Mondays. Pick another day.';
  return null;
}

export const ENQUIRY_STEPS = [
  {
    id: 'event',
    title: 'Event',
    fields: [
      { name: 'occasion', label: 'Occasion', type: 'select', required: true, options: OCCASIONS },
      {
        name: 'eventDate', label: 'Date', type: 'date', required: true,
        validate: (value, data, wizard) => checkEventDate(value, wizard.today)
      },
      { name: 'seating', label: 'Seating time', type: 'select', required: true, options: SEATINGS.map((time) => [time, time]) },
      { name: 'guests', label: 'Guests', type: 'number', required: true, integer: true, min: BOOKING_RULES.minGuests, max: BOOKING_RULES.maxGuests }
    ]
  },
  {
    id: 'menu',
    title: 'Menu',
    fields: [
      { name: 'menu', label: 'Menu', type: 'radio', required: true, options: pairs(MENUS) },
      {
        name: 'pairing', label: 'Wine pairing', type: 'radio', required: true, options: pairs(PAIRINGS),
        validate: (value, data) => (value === 'grandcru' && data.menu && data.menu !== 'tasting'
          ? "The grand cru pairing is only poured with the chef's 7-course tasting."
          : null)
      },
      { name: 'dietary', label: 'Dietary needs', type: 'checkbox', options: DIETARY },
      { name: 'notes', label: 'Notes for the kitchen', type: 'textarea', maxLength: 300 }
    ]
  },
  {
    id: 'contact',
    title: 'Contact',
    fields: [
      { name: 'fullName', label: 'Full name', type: 'text', required: true, minLength: 2, maxLength: 60 },
      { name: 'email', label: 'Email', type: 'email', required: true, pattern: EMAIL_PATTERN, patternMessage: 'Email should look like name@example.com.' },
      {
        name: 'phone', label: 'Phone', type: 'tel',
        validate: (value) => {
          const digits = value.replace(/\D/g, '');
          if (/[^\d\s()+.-]/.test(value) || digits.length < 7 || digits.length > 15) return 'Phone should have 7 to 15 digits.';
          return null;
        }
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
  return field.type === 'email' ? text.toLowerCase() : text;
}

function checkField(field, raw, data, wizard) {
  const value = normalize(field, raw);
  const empty = field.type === 'checkbox' ? value.length === 0 : String(raw ?? '').trim() === '';
  if (empty) return field.required ? `${field.label} is required.` : null;
  if (field.type === 'number') {
    if (value === null) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
    if (field.min !== undefined && value < field.min) return `${field.label} must be at least ${field.min}.`;
    if (field.max !== undefined && value > field.max) return `${field.label} can be at most ${field.max}.`;
  }
  if (field.options && field.type !== 'checkbox' && !field.options.some(([key]) => key === value)) {
    return `Choose a valid ${field.label.toLowerCase()}.`;
  }
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  if (field.pattern && !field.pattern.test(value)) return field.patternMessage || `${field.label} has the wrong format.`;
  return field.validate ? field.validate(value, data, wizard) || null : null;
}

export const formatEuro = (amount) => `€${amount.toLocaleString('en-GB')}`;

export function formatEventDate(iso) {
  const time = parseIsoDate(iso);
  if (time === null) return iso;
  const date = new Date(time);
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export class CulinaryBistroStepWizard {
  constructor({ steps = ENQUIRY_STEPS, today = localIsoDate(), initialData = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('A wizard needs at least two steps');
    this.steps = steps;
    this.today = today instanceof Date ? localIsoDate(today) : today;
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
    if (!this.fields.has(name)) throw new RangeError(`Unknown field "${name}"`);
    this.values[name] = value;
    delete this.errors[name];
    this.submitted = false;
  }

  validateStep(index) {
    const errors = {};
    const data = this.getFormData();
    for (const field of this.steps[index]?.fields ?? []) {
      const message = checkField(field, this.values[field.name], data, this);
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
    this.submitted = false;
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
    this.submitted = false;
    return true;
  }

  // Once the enquiry is prepared every step, the review included, counts as done.
  getStepStates() {
    return this.steps.map((step, i) => {
      if (this.submitted) return 'complete';
      if (i === this.currentIndex) return 'current';
      if (i === this.steps.length - 1) return 'upcoming';
      return i < this.furthestIndex && this.validateStep(i).valid ? 'complete' : 'upcoming';
    });
  }

  getFormData() {
    const data = {};
    for (const [name, field] of this.fields) data[name] = normalize(field, this.values[name]);
    return data;
  }

  // Per guest price of the menu and pairing, times the number of guests.
  getEstimate() {
    const data = this.getFormData();
    const menu = MENUS[data.menu];
    const pairing = PAIRINGS[data.pairing];
    if (!menu || !pairing || !Number.isInteger(data.guests) || data.guests < 1) return null;
    const perGuest = menu.price + pairing.price;
    return { guests: data.guests, menuPrice: menu.price, pairingPrice: pairing.price, perGuest, total: perGuest * data.guests };
  }

  getSummary() {
    const data = this.getFormData();
    return this.steps
      .map((step, index) => ({
        index,
        id: step.id,
        title: step.title,
        items: step.fields.map((field) => {
          const value = data[field.name];
          let shown;
          if (field.type === 'checkbox') shown = value.length ? value.map((key) => field.options.find(([k]) => k === key)[1]).join(', ') : 'None';
          else if (value === null || value === '') shown = 'Not given';
          else if (field.type === 'date') shown = formatEventDate(value);
          else shown = field.options?.find(([key]) => key === value)?.[1] ?? String(value);
          return { name: field.name, label: field.label, value: shown };
        })
      }))
      .filter((group) => group.items.length > 0);
  }

  buildEnquiryText() {
    const lines = ['Lumière Bistro - private dining enquiry', ''];
    for (const group of this.getSummary()) {
      lines.push(group.title.toUpperCase());
      for (const item of group.items) lines.push(`${item.label}: ${item.value}`);
      lines.push('');
    }
    const estimate = this.getEstimate();
    if (estimate) {
      lines.push(`Estimate: ${estimate.guests} guests x ${formatEuro(estimate.perGuest)} = ${formatEuro(estimate.total)} (before service)`);
    }
    return lines.join('\n');
  }

  // Re-checks every step and, on failure, lands on the first broken one.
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
    this.furthestIndex = this.steps.length - 1;
    return { ok: true, text: this.buildEnquiryText(), estimate: this.getEstimate() };
  }
}

function initWizardPage() {
  const form = document.getElementById('wizardForm');
  if (!form) return;
  const wizard = new CulinaryBistroStepWizard();
  const $ = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const banner = $('wizardBanner');
  const bannerList = $('wizardBannerList');
  const backBtn = $('wizardBack');
  const nextBtn = $('wizardNext');
  const result = $('wizardResult');
  const output = $('enquiryOutput');
  const copyStatus = $('copyStatus');
  const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let shownErrors = '';

  // The date picker cannot go below the notice period or above the booking window.
  const dateInput = form.elements.namedItem('eventDate');
  const todayTime = parseIsoDate(wizard.today);
  dateInput.min = new Date(todayTime + BOOKING_RULES.minNoticeDays * DAY_MS).toISOString().slice(0, 10);
  dateInput.max = new Date(todayTime + BOOKING_RULES.maxAheadDays * DAY_MS).toISOString().slice(0, 10);

  const controlsFor = (name) => [...form.querySelectorAll(`[name="${name}"]`)];
  const readControl = (name) => {
    const controls = controlsFor(name);
    const field = wizard.fields.get(name);
    if (field.type === 'checkbox') return controls.filter((el) => el.checked).map((el) => el.value);
    if (field.type === 'radio') return controls.find((el) => el.checked)?.value ?? '';
    return controls[0]?.value ?? '';
  };
  const focusField = (name) => controlsFor(name)[0]?.focus();

  function syncFromForm() {
    for (const name of wizard.fields.keys()) wizard.setField(name, readControl(name));
  }

  function showErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      controlsFor(name).forEach((el) => {
        if (message) el.setAttribute('aria-invalid', 'true');
        else el.removeAttribute('aria-invalid');
      });
      const errorEl = $(`${name}Error`);
      if (errorEl) {
        errorEl.textContent = message || '';
        errorEl.hidden = !message;
      }
    }
    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    if (key === shownErrors) return;
    shownErrors = key;
    bannerList.replaceChildren(...entries.map(([name, message]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${controlsFor(name)[0]?.id ?? ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        focusField(name);
      });
      item.append(link);
      return item;
    }));
    banner.hidden = entries.length === 0;
  }

  function renderEstimate() {
    const estimate = wizard.getEstimate();
    const target = $('menuEstimate');
    target.textContent = estimate
      ? `${estimate.guests} guests x ${formatEuro(estimate.perGuest)} = ${formatEuro(estimate.total)} before service.`
      : 'Pick a menu and a pairing to see an estimate.';
  }

  function renderSummary() {
    $('reviewSummary').replaceChildren(...wizard.getSummary().map((group) => {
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
      edit.setAttribute('aria-label', `Edit ${group.title.toLowerCase()} details`);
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
    const estimate = wizard.getEstimate();
    $('reviewTotal').textContent = estimate ? formatEuro(estimate.total) : '--';
    $('reviewTotalDetail').textContent = estimate
      ? `${estimate.guests} guests x (${formatEuro(estimate.menuPrice)} menu + ${formatEuro(estimate.pairingPrice)} wine)`
      : '';
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;
    const animate = direction !== 0 && !motionQuery?.matches;
    panels.forEach((panel, i) => {
      const active = i === wizard.currentIndex;
      panel.hidden = !active;
      panel.classList.remove('slide-next', 'slide-prev');
      if (active && animate) {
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
    const progress = $('wizardProgress');
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    $('stepCounter').textContent = `Step ${wizard.currentIndex + 1} of ${total}`;
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Prepare enquiry' : 'Continue';
    if (wizard.isLastStep) renderSummary();
    renderEstimate();
    showErrors();
  }

  // Runs a navigation action; on success the new step heading gets focus.
  function move(action, direction) {
    if (!action()) return false;
    result.hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  form.addEventListener('input', (event) => {
    const { name } = event.target;
    if (!wizard.fields.has(name)) return;
    wizard.setField(name, readControl(name));
    // A pairing error can depend on the menu choice, so re-check it when the menu changes.
    if (name === 'menu' && wizard.errors.pairing) wizard.validateCurrentStep();
    renderEstimate();
    showErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!move(() => wizard.nextStep(), 1)) {
        showErrors();
        const first = Object.keys(wizard.errors)[0];
        if (first) focusField(first);
      }
      return;
    }
    const outcome = wizard.submit();
    if (!outcome.ok) {
      render(-1);
      focusField(Object.keys(outcome.errors)[0]);
      return;
    }
    render();
    output.textContent = outcome.text;
    copyStatus.textContent = '';
    result.hidden = false;
    result.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  $('copyEnquiry').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      copyStatus.textContent = 'Enquiry copied. Paste it into an email to the bistro.';
    } catch {
      copyStatus.textContent = 'Copying is blocked here. Select the text above and copy it by hand.';
    }
  });

  $('restartWizard').addEventListener('click', () => {
    wizard.reset();
    form.reset();
    syncFromForm();
    result.hidden = true;
    render(-1);
    panels[0].querySelector('h2')?.focus();
  });

  syncFromForm();
  wizard.errors = {};
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWizardPage);
  else initWizardPage();
}

/**
 * Aetheria Studio - design sprint booking wizard.
 * Team, sprint scope and schedule each sit behind a validation gate. The last step shows a
 * review summary and builds a booking summary in the browser. Nothing is sent anywhere.
 * AgencyStudioStepWizard has no DOM code, so the whole flow is tested in Node.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Parses YYYY-MM-DD as a UTC day. Returns null for anything that is not a real calendar date.
export function parseDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

export const formatDay = (date) => date.toISOString().slice(0, 10);

export function localToday(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Last working day of a sprint that starts on `start` and runs `days` working days (Mon to Fri).
export function sprintEndDate(start, days) {
  const first = parseDay(start);
  if (!first || !(days >= 1)) return null;
  let current = first;
  let left = days - 1;
  while (left > 0) {
    current = new Date(current.getTime() + DAY_MS);
    const weekday = current.getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return formatDay(current);
}

export const SPRINT_STEPS = [
  {
    id: 'team',
    title: 'Team',
    fields: [
      { name: 'company', label: 'Company name', type: 'text', required: true, minLength: 2, maxLength: 60 },
      {
        name: 'contactEmail', label: 'Contact email', type: 'text', required: true, lowercase: true,
        validate: (value) => (EMAIL_PATTERN.test(value) ? null : 'Contact email must look like name@company.com.'),
      },
      { name: 'teamSize', label: 'Team size', type: 'number', required: true, integer: true, min: 1, max: 40, suffix: 'people' },
    ],
  },
  {
    id: 'sprint',
    title: 'Sprint',
    fields: [
      {
        name: 'sprintType', label: 'Sprint type', type: 'choice', required: true,
        options: [['brand', 'Brand sprint'], ['ux', 'Product UX sprint'], ['landing', 'Landing page sprint']],
      },
      {
        name: 'deliverables', label: 'Deliverables', type: 'multi', required: true,
        options: [['moodboard', 'Moodboard'], ['wireframes', 'Wireframes'], ['prototype', 'Clickable prototype'], ['styleguide', 'Mini style guide'], ['copy', 'Hero copy']],
      },
      {
        name: 'days', label: 'Sprint length', type: 'number', required: true, integer: true, min: 2, max: 10, suffix: 'working days',
        validate: (value, data) => (data.deliverables.includes('prototype') && value < 4 ? 'A clickable prototype needs a sprint of at least 4 working days.' : null),
      },
    ],
  },
  {
    id: 'schedule',
    title: 'Schedule',
    fields: [
      {
        name: 'startDate', label: 'Start date', type: 'date', required: true,
        validate: (value, data, today) => {
          const day = parseDay(value);
          if (!day) return 'Start date must be a real date.';
          if (value < today) return 'Start date cannot be in the past.';
          const weekday = day.getUTCDay();
          return weekday === 0 || weekday === 6 ? 'Sprints start on a weekday, pick Monday to Friday.' : null;
        },
      },
      { name: 'format', label: 'Workshop format', type: 'choice', required: true, options: [['remote', 'Remote'], ['onsite', 'On site']] },
      {
        name: 'city', label: 'City', type: 'text', minLength: 2, maxLength: 60,
        requiredWhen: (data) => data.format === 'onsite',
      },
      { name: 'notes', label: 'Notes for the studio', type: 'text', maxLength: 400 },
    ],
  },
  { id: 'review', title: 'Review', fields: [] },
];

function emptyValue(field) {
  return field.type === 'multi' ? [] : '';
}

function normalize(field, raw) {
  if (field.type === 'multi') {
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return field.options.map(([key]) => key).filter((key) => list.includes(key));
  }
  const text = String(raw ?? '').trim();
  if (field.type === 'number') {
    const number = text === '' ? Number.NaN : Number(text);
    return Number.isFinite(number) ? number : null;
  }
  return field.lowercase ? text.toLowerCase() : text;
}

function fieldError(field, raw, data, today) {
  const value = normalize(field, raw);
  const required = field.required || Boolean(field.requiredWhen?.(data));
  const empty = field.type === 'multi' ? value.length === 0 : String(raw ?? '').trim() === '';
  if (empty) {
    if (!required) return null;
    if (field.type === 'multi') return `Pick at least one of the ${field.label.toLowerCase()}.`;
    return field.type === 'choice' ? `Choose a ${field.label.toLowerCase()}.` : `${field.label} is required.`;
  }
  if (field.type === 'number') {
    if (value === null) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
    if (field.min !== undefined && value < field.min) return `${field.label} must be at least ${field.min}.`;
    if (field.max !== undefined && value > field.max) return `${field.label} must be at most ${field.max}.`;
  }
  if (field.type === 'choice' && !field.options.some(([key]) => key === value)) return `Choose a ${field.label.toLowerCase()}.`;
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  return field.validate?.(value, data, today) ?? null;
}

export class AgencyStudioStepWizard {
  constructor({ steps = SPRINT_STEPS, today = () => localToday() } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('The wizard needs at least two steps.');
    this.steps = steps;
    this.today = today;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.reset();
  }

  reset() {
    this.values = Object.fromEntries([...this.fields].map(([name, field]) => [name, emptyValue(field)]));
    this.currentIndex = 0;
    this.furthestIndex = 0;
    this.errors = {};
    this.completed = false;
  }

  get currentStep() {
    return this.steps[this.currentIndex];
  }

  get isFirstStep() {
    return this.currentIndex === 0;
  }

  get isLastStep() {
    return this.currentIndex === this.steps.length - 1;
  }

  setField(name, value) {
    if (!this.fields.has(name)) throw new RangeError(`Unknown field "${name}".`);
    this.values[name] = value;
    delete this.errors[name];
    this.completed = false;
  }

  checkStep(index) {
    const data = this.getFormData();
    const today = this.today();
    const errors = {};
    for (const field of this.steps[index]?.fields ?? []) {
      const message = fieldError(field, this.values[field.name], data, today);
      if (message) errors[field.name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the step on screen and keeps its errors for the page to show.
  validateCurrentStep() {
    const result = this.checkStep(this.currentIndex);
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

  // Earlier steps are always open. A later step opens only when every step before it passes.
  canVisit(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.steps.length) return false;
    if (index <= this.currentIndex) return true;
    for (let i = 0; i < index; i += 1) {
      if (!this.checkStep(i).valid) return false;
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
    const last = this.steps.length - 1;
    return this.steps.map((step, i) => {
      if (i === this.currentIndex) return 'current';
      if (i === last) return this.completed ? 'complete' : 'upcoming';
      return i < this.furthestIndex && this.checkStep(i).valid ? 'complete' : 'upcoming';
    });
  }

  getFormData() {
    const data = {};
    for (const [name, field] of this.fields) data[name] = normalize(field, this.values[name]);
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
          .filter((field) => !field.requiredWhen || field.requiredWhen(data) || data[field.name])
          .map((field) => ({ name: field.name, label: field.label, value: describe(field, data[field.name]) })),
      }))
      .filter((group) => group.items.length > 0);
  }

  buildBooking() {
    const data = this.getFormData();
    const label = (name) => this.fields.get(name).options.find(([key]) => key === data[name])?.[1] ?? data[name];
    return {
      company: data.company,
      contactEmail: data.contactEmail,
      teamSize: data.teamSize,
      sprint: label('sprintType'),
      deliverables: data.deliverables.map((key) => this.fields.get('deliverables').options.find(([k]) => k === key)[1]),
      workingDays: data.days,
      starts: data.startDate,
      ends: sprintEndDate(data.startDate, data.days),
      format: data.format === 'onsite' ? `On site in ${data.city}` : 'Remote',
      notes: data.notes || null,
    };
  }

  // Re-checks every step. On a failure it moves to the first broken step and returns its errors.
  submit() {
    for (let i = 0; i < this.steps.length; i += 1) {
      const result = this.checkStep(i);
      if (!result.valid) {
        this.currentIndex = i;
        this.errors = result.errors;
        return { ok: false, stepIndex: i, errors: result.errors };
      }
    }
    this.completed = true;
    return { ok: true, booking: this.buildBooking() };
  }
}

function describe(field, value) {
  if (field.type === 'multi') {
    return value.length ? value.map((key) => field.options.find(([k]) => k === key)[1]).join(', ') : 'None';
  }
  if (value === null || value === '') return 'Not set';
  if (field.options) return field.options.find(([key]) => key === value)?.[1] ?? String(value);
  if (field.type === 'date') {
    const day = parseDay(value);
    return day ? `${WEEKDAYS[day.getUTCDay()]} ${value}` : value;
  }
  return field.suffix ? `${value} ${field.suffix}` : String(value);
}

export function bookingToText(booking) {
  return [
    `Design sprint booking: ${booking.company}`,
    `Contact: ${booking.contactEmail}`,
    `Team: ${booking.teamSize} people`,
    `Sprint: ${booking.sprint}, ${booking.workingDays} working days`,
    `Dates: ${booking.starts} to ${booking.ends}`,
    `Format: ${booking.format}`,
    `Deliverables: ${booking.deliverables.join(', ')}`,
    ...(booking.notes ? [`Notes: ${booking.notes}`] : []),
  ].join('\n');
}

function initWizardPage() {
  const form = document.getElementById('sprintForm');
  if (!form) return;
  const wizard = new AgencyStudioStepWizard();
  const $ = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const banner = $('wizardBanner');
  const backBtn = $('wizardBack');
  const nextBtn = $('wizardNext');
  const result = $('bookingResult');
  const reduceMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

  const controlsFor = (name) => [...form.querySelectorAll(`[name="${name}"]`)];
  const focusTarget = (name) => controlsFor(name)[0];

  const readControl = (name) => {
    const controls = controlsFor(name);
    const field = wizard.fields.get(name);
    if (field.type === 'multi') return controls.filter((c) => c.checked).map((c) => c.value);
    if (controls[0]?.type === 'radio') return controls.find((c) => c.checked)?.value ?? '';
    return controls[0]?.value ?? '';
  };

  // Picks up anything the browser restored into the form after a reload.
  const syncFromForm = () => {
    for (const name of wizard.fields.keys()) wizard.setField(name, readControl(name));
  };

  let lastBanner = '';
  const showErrors = () => {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      controlsFor(name).forEach((control) => control.setAttribute('aria-invalid', message ? 'true' : 'false'));
      const slot = $(`${name}Error`);
      if (slot) {
        slot.textContent = message ?? '';
        slot.hidden = !message;
      }
    }
    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    if (key === lastBanner) return;
    lastBanner = key;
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
    banner.hidden = entries.length === 0;
  };

  const syncCity = () => {
    $('cityField').hidden = wizard.getFormData().format !== 'onsite';
  };

  const renderSummary = () => {
    $('reviewSummary').replaceChildren(...wizard.getSummary().map((group) => {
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
      edit.setAttribute('aria-label', `Edit ${group.title.toLowerCase()} step`);
      edit.addEventListener('click', () => move(() => wizard.goToStep(group.index), -1));
      head.append(title, edit);
      const list = document.createElement('dl');
      for (const item of group.items) {
        const dt = document.createElement('dt');
        dt.textContent = item.label;
        const dd = document.createElement('dd');
        dd.textContent = item.value;
        list.append(dt, dd);
      }
      box.append(head, list);
      return box;
    }));
  };

  const render = (direction = 0) => {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;
    panels.forEach((panel, i) => {
      const active = i === wizard.currentIndex;
      panel.hidden = !active;
      panel.classList.remove('slide-forward', 'slide-back');
      if (active && direction && !reduceMotion?.matches) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'slide-forward' : 'slide-back');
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
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Build booking summary' : 'Next';
    if (wizard.isLastStep) renderSummary();
    syncCity();
    showErrors();
  };

  // Runs a navigation action. On success the new step heading gets focus.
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
    if (name === 'format') syncCity();
    showErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!move(() => wizard.nextStep(), 1)) {
        showErrors();
        focusTarget(Object.keys(wizard.errors)[0])?.focus();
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
    $('bookingOutput').textContent = bookingToText(outcome.booking);
    $('copyStatus').textContent = '';
    result.hidden = false;
    result.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  $('copyBooking').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('bookingOutput').textContent);
      $('copyStatus').textContent = 'Booking summary copied.';
    } catch {
      $('copyStatus').textContent = 'Copy is blocked here. Select the text and copy it by hand.';
    }
  });

  $('restartWizard').addEventListener('click', () => {
    form.reset();
    wizard.reset();
    syncFromForm();
    wizard.errors = {};
    result.hidden = true;
    render(-1);
    panels[0].querySelector('h2')?.focus();
  });

  $('startDate').min = wizard.today();
  syncFromForm();
  wizard.errors = {};
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWizardPage);
  else initWizardPage();
}

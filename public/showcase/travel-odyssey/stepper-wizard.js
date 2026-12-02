/**
 * Travel Odyssey - Expedition request wizard
 * Four steps (travellers, voyage, stay, review) with a validation gate on each
 * one. The last step builds a booking request in the browser. Nothing is sent
 * or booked; the expedition list below is a demo catalog.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const MIN_NOTICE_DAYS = 14;
export const MAX_AHEAD_DAYS = 540;

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

// months are 1-12; a season that wraps the new year lists both ends.
export const EXPEDITIONS = {
  aurora: { name: 'Reykjavik Aurora Glaciers', minNights: 4, maxNights: 10, months: [9, 10, 11, 12, 1, 2, 3, 4], season: 'September to April' },
  patagonia: { name: 'Patagonia Ice Field Trek', minNights: 7, maxNights: 16, months: [11, 12, 1, 2, 3], season: 'November to March' },
  kyoto: { name: 'Kyoto Bamboo Sanctuary', minNights: 3, maxNights: 12, months: null, season: 'all year' }
};

export const LODGING = {
  lodge: { name: 'Shared lodge room', sleeps: 4 },
  cabin: { name: 'Private cabin', sleeps: 2 },
  suite: { name: 'Glass-roof suite', sleeps: 2 }
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Reads "YYYY-MM-DD" as a calendar day and returns its UTC midnight in ms, or null.
export function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const time = Date.UTC(year, month - 1, day);
  const check = new Date(time);
  return check.getUTCMonth() === month - 1 && check.getUTCDate() === day ? time : null;
}

// The local calendar day of a Date, as a UTC midnight timestamp.
function dayOf(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function toIsoDate(time) {
  return new Date(time).toISOString().slice(0, 10);
}

export function addDays(isoDate, days) {
  const time = parseIsoDate(isoDate);
  return time === null ? null : toIsoDate(time + days * DAY_MS);
}

function checkDeparture(value, data, today) {
  const time = parseIsoDate(value);
  if (time === null) return 'Departure date must be a real date.';
  const notice = Math.round((time - today) / DAY_MS);
  if (notice < MIN_NOTICE_DAYS) return `Departures need at least ${MIN_NOTICE_DAYS} days of notice.`;
  if (notice > MAX_AHEAD_DAYS) return `Departures can be booked up to ${MAX_AHEAD_DAYS} days ahead.`;
  const trip = EXPEDITIONS[data.expedition];
  const month = new Date(time).getUTCMonth() + 1;
  if (trip?.months && !trip.months.includes(month)) {
    return `${trip.name} only departs ${trip.season}, not in ${MONTH_NAMES[month - 1]}.`;
  }
  return null;
}

function checkNights(value, data) {
  const trip = EXPEDITIONS[data.expedition];
  if (!trip) return null;
  if (value < trip.minNights || value > trip.maxNights) {
    return `${trip.name} runs ${trip.minNights} to ${trip.maxNights} nights.`;
  }
  return null;
}

function checkRooms(value, data) {
  const room = LODGING[data.lodging];
  if (!room || !Number.isInteger(data.partySize)) return null;
  if (value * room.sleeps < data.partySize) {
    const needed = Math.ceil(data.partySize / room.sleeps);
    return `${data.partySize} travellers need at least ${needed} ${room.name.toLowerCase()}${needed > 1 ? 's' : ''}.`;
  }
  if (value > data.partySize) return 'You can not book more rooms than travellers.';
  return null;
}

export const BOOKING_STEPS = [
  {
    id: 'travellers',
    title: 'Travellers',
    fields: [
      { name: 'leadName', label: 'Lead traveller name', type: 'text', required: true, minLength: 2, maxLength: 60 },
      {
        name: 'email', label: 'Contact email', type: 'email', required: true, lowercase: true,
        validate: (value) => (EMAIL_PATTERN.test(value) ? null : 'Contact email must look like name@example.com.')
      },
      { name: 'partySize', label: 'Party size', type: 'number', required: true, integer: true, min: 1, max: 12 }
    ]
  },
  {
    id: 'voyage',
    title: 'Voyage',
    fields: [
      {
        name: 'expedition', label: 'Expedition', type: 'select', required: true,
        options: Object.entries(EXPEDITIONS).map(([id, trip]) => [id, trip.name])
      },
      { name: 'departureDate', label: 'Departure date', type: 'date', required: true, validate: checkDeparture },
      { name: 'nights', label: 'Nights', type: 'number', required: true, integer: true, min: 1, max: 30, suffix: 'nights', validate: checkNights }
    ]
  },
  {
    id: 'stay',
    title: 'Stay',
    fields: [
      {
        name: 'lodging', label: 'Lodging', type: 'radio', required: true,
        options: Object.entries(LODGING).map(([id, room]) => [id, room.name])
      },
      { name: 'rooms', label: 'Rooms', type: 'number', required: true, integer: true, min: 1, max: 12, validate: checkRooms },
      { name: 'notes', label: 'Notes for the trip team', type: 'textarea', required: false, maxLength: 280 }
    ]
  },
  { id: 'review', title: 'Review', fields: [] }
];

function readValue(field, raw) {
  const text = String(raw ?? '').trim();
  if (field.type === 'number') {
    const number = text === '' ? NaN : Number(text);
    return Number.isFinite(number) ? number : null;
  }
  return field.lowercase ? text.toLowerCase() : text;
}

export class TravelOdysseyStepWizard {
  constructor({ steps = BOOKING_STEPS, now = () => new Date() } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('The wizard needs at least two steps.');
    this.steps = steps;
    this.now = now;
    this.fields = new Map();
    for (const step of steps) for (const field of step.fields) this.fields.set(field.name, field);
    this.reset();
  }

  reset() {
    this.values = Object.fromEntries([...this.fields.keys()].map((name) => [name, '']));
    this.currentIndex = 0;
    this.visitedIndex = 0;
    this.errors = {};
    this.submitted = false;
  }

  get currentStep() { return this.steps[this.currentIndex]; }
  get isFirstStep() { return this.currentIndex === 0; }
  get isLastStep() { return this.currentIndex === this.steps.length - 1; }

  // Earliest departure the form accepts, handy for the date input's min attribute.
  earliestDeparture() {
    return toIsoDate(dayOf(this.now()) + MIN_NOTICE_DAYS * DAY_MS);
  }

  setField(name, value) {
    if (!this.fields.has(name)) throw new RangeError(`Unknown field "${name}".`);
    this.values[name] = value;
    delete this.errors[name];
    this.submitted = false;
  }

  fieldError(field, data, today) {
    const raw = String(this.values[field.name] ?? '').trim();
    if (raw === '') return field.required ? `${field.label} is required.` : null;
    const value = readValue(field, raw);
    if (field.type === 'number') {
      if (value === null) return `${field.label} must be a number.`;
      if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
      if (value < field.min) return `${field.label} must be at least ${field.min}.`;
      if (value > field.max) return `${field.label} must be ${field.max} or less.`;
    }
    if (field.options && !field.options.some(([key]) => key === value)) return `Pick one of the listed ${field.label.toLowerCase()} options.`;
    if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
    if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
    return field.validate ? field.validate(value, data, today) : null;
  }

  checkStep(index) {
    const data = this.getFormData();
    const today = dayOf(this.now());
    const errors = {};
    for (const field of this.steps[index]?.fields ?? []) {
      const message = this.fieldError(field, data, today);
      if (message) errors[field.name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the visible step and keeps its errors around for the page to show.
  validateCurrentStep() {
    const result = this.checkStep(this.currentIndex);
    this.errors = result.errors;
    return result;
  }

  nextStep() {
    if (this.isLastStep) return false;
    if (!this.validateCurrentStep().valid) return false;
    this.currentIndex += 1;
    this.visitedIndex = Math.max(this.visitedIndex, this.currentIndex);
    return true;
  }

  previousStep() {
    if (this.isFirstStep) return false;
    this.currentIndex -= 1;
    this.errors = {};
    return true;
  }

  // Earlier steps are always open. Later ones only if every step before them passes.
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
    this.visitedIndex = Math.max(this.visitedIndex, index);
    this.errors = {};
    return true;
  }

  getStepStates() {
    const last = this.steps.length - 1;
    return this.steps.map((step, i) => {
      if (i === this.currentIndex) return 'current';
      if (i === last) return this.submitted ? 'complete' : 'upcoming';
      return i < this.visitedIndex && this.checkStep(i).valid ? 'complete' : 'upcoming';
    });
  }

  getFormData() {
    const data = {};
    for (const [name, field] of this.fields) data[name] = readValue(field, this.values[name]);
    return data;
  }

  returnDate() {
    const { departureDate, nights } = this.getFormData();
    return Number.isInteger(nights) ? addDays(departureDate, nights) : null;
  }

  getSummary() {
    const data = this.getFormData();
    const groups = [];
    this.steps.forEach((step, index) => {
      if (!step.fields.length) return;
      const items = step.fields.map((field) => {
        const value = data[field.name];
        const option = field.options?.find(([key]) => key === value);
        let shown = value === null || value === '' ? 'Not set' : String(value);
        if (option) shown = option[1];
        else if (shown !== 'Not set' && field.suffix) shown = `${shown} ${field.suffix}`;
        return { name: field.name, label: field.label, value: shown };
      });
      if (step.id === 'voyage') items.push({ name: 'returnDate', label: 'Back home on', value: this.returnDate() || 'Not set' });
      groups.push({ index, id: step.id, title: step.title, items });
    });
    return groups;
  }

  buildRequest() {
    const data = this.getFormData();
    return {
      leadTraveller: { name: data.leadName, email: data.email },
      partySize: data.partySize,
      expedition: {
        id: data.expedition,
        name: EXPEDITIONS[data.expedition]?.name ?? null,
        departure: data.departureDate,
        nights: data.nights,
        returnDate: this.returnDate()
      },
      stay: { lodging: data.lodging, rooms: data.rooms, notes: data.notes || null }
    };
  }

  // Runs every gate again; if one fails the wizard moves to that step.
  submit() {
    for (let i = 0; i < this.steps.length; i += 1) {
      const { valid, errors } = this.checkStep(i);
      if (!valid) {
        this.currentIndex = i;
        this.errors = errors;
        return { ok: false, stepIndex: i, errors };
      }
    }
    this.submitted = true;
    return { ok: true, request: this.buildRequest() };
  }
}

function setupWizardPage() {
  const form = document.getElementById('tripWizard');
  if (!form) return;
  const wizard = new TravelOdysseyStepWizard();
  const $ = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.trip-panel')];
  const pills = [...document.querySelectorAll('.trip-pill')];
  const progress = $('tripProgress');
  const progressFill = $('tripProgressFill');
  const banner = $('tripBanner');
  const bannerList = $('tripBannerList');
  const backBtn = $('tripBack');
  const nextBtn = $('tripNext');
  const result = $('tripResult');
  const output = $('requestOutput');
  const copyStatus = $('copyStatus');
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let shownBanner = '';

  $('departureDate').min = wizard.earliestDeparture();

  const control = (name) => form.elements.namedItem(name);
  const focusable = (name) => {
    const el = control(name);
    return el instanceof RadioNodeList ? el[0] : el;
  };

  function readForm() {
    for (const name of wizard.fields.keys()) {
      const el = control(name);
      if (el && el.value !== '') wizard.setField(name, el.value);
    }
  }

  function showErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name] || '';
      const el = control(name);
      const list = el instanceof RadioNodeList ? [...el] : [el];
      list.forEach((input) => input?.setAttribute('aria-invalid', message ? 'true' : 'false'));
      const errorEl = $(`${name}Error`);
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = !message;
      }
    }
    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    if (key === shownBanner) return;
    shownBanner = key;
    bannerList.replaceChildren(...entries.map(([name, message]) => {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${focusable(name)?.id ?? ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        focusable(name)?.focus();
      });
      li.append(link);
      return li;
    }));
    banner.hidden = entries.length === 0;
  }

  // Live hints: nights range for the chosen trip, beds per room, return date.
  function updateHints() {
    const data = wizard.getFormData();
    const trip = EXPEDITIONS[data.expedition];
    $('nightsHint').textContent = trip
      ? `${trip.name}: ${trip.minNights} to ${trip.maxNights} nights, departs ${trip.season}.`
      : 'Pick an expedition to see its trip length.';
    const back = wizard.returnDate();
    $('returnHint').textContent = back ? `Back home on ${back}.` : '';
    const room = LODGING[data.lodging];
    $('roomsHint').textContent = room && Number.isInteger(data.partySize)
      ? `${room.name} sleeps ${room.sleeps}. ${data.partySize} traveller${data.partySize > 1 ? 's' : ''} need at least ${Math.ceil(data.partySize / room.sleeps)}.`
      : 'Pick a lodging type to see how many rooms you need.';
  }

  function renderSummary() {
    $('reviewSummary').replaceChildren(...wizard.getSummary().map((group) => {
      const box = document.createElement('div');
      box.className = 'summary-group';
      const head = document.createElement('div');
      head.className = 'summary-head';
      const title = document.createElement('h3');
      title.textContent = group.title;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'trip-btn trip-btn-link';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit ${group.title.toLowerCase()}`);
      edit.addEventListener('click', () => go(() => wizard.goToStep(group.index), -1));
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
  }

  // Also runs on every edit, so changing an earlier answer can lock later pills again.
  function renderPills() {
    const states = wizard.getStepStates();
    pills.forEach((pill, i) => {
      pill.dataset.state = states[i];
      pill.disabled = !wizard.canVisit(i);
      if (states[i] === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      pill.querySelector('.sr-only').textContent = states[i] === 'complete' ? ', done' : states[i] === 'current' ? ', current step' : '';
    });
  }

  function render(direction = 0) {
    const total = wizard.steps.length;
    panels.forEach((panel, i) => {
      const active = i === wizard.currentIndex;
      panel.hidden = !active;
      panel.classList.remove('enter-forward', 'enter-back');
      if (active && direction && !motion?.matches) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'enter-forward' : 'enter-back');
      }
    });
    renderPills();
    progressFill.style.width = `${Math.round((wizard.currentIndex / (total - 1)) * 100)}%`;
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Build request' : 'Next';
    if (wizard.isLastStep) renderSummary();
    updateHints();
    showErrors();
  }

  function go(action, direction) {
    if (!action()) return false;
    result.hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  function focusFirstError() {
    const first = Object.keys(wizard.errors)[0];
    if (first) focusable(first)?.focus();
  }

  form.addEventListener('input', (event) => {
    const { name, value } = event.target;
    if (!wizard.fields.has(name)) return;
    wizard.setField(name, value);
    updateHints();
    renderPills();
    showErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!go(() => wizard.nextStep(), 1)) {
        showErrors();
        focusFirstError();
      }
      return;
    }
    const outcome = wizard.submit();
    render(outcome.ok ? 0 : -1);
    if (!outcome.ok) {
      focusFirstError();
      return;
    }
    output.textContent = JSON.stringify(outcome.request, null, 2);
    copyStatus.textContent = '';
    result.hidden = false;
    $('resultTitle').focus();
  });

  backBtn.addEventListener('click', () => go(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => go(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  $('copyRequest').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      copyStatus.textContent = 'Request copied to the clipboard.';
    } catch {
      copyStatus.textContent = 'Copying is blocked here. Select the text above and copy it by hand.';
    }
  });

  $('restartTrip').addEventListener('click', () => {
    wizard.reset();
    form.reset();
    readForm();
    result.hidden = true;
    render(-1);
    panels[0].querySelector('h2')?.focus();
  });

  readForm();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupWizardPage);
  else setupWizardPage();
}

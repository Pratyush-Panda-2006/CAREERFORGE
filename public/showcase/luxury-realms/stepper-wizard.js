// Aura Realm private stay request wizard.
// Four steps (residence, guests, arrival, review), each gated by its own check, ending in a
// request brief built in the browser. LuxuryRealmsStepWizard has no DOM code, so it runs in
// Node tests; the page wiring at the bottom only runs in a browser. Nothing is sent anywhere.

// Same residences and illustrative nightly rates as the booking section on the main page.
export const RESIDENCES = {
  overwater: { name: 'Overwater Horizon Villa', sleeps: 8, nightlyUsd: 14500 },
  royal: { name: 'Royal Atoll Pavilion Estate', sleeps: 12, nightlyUsd: 28000 },
  coral: { name: 'Presidential Coral Sanctuary', sleeps: 12, nightlyUsd: 45000 }
};

export const TRANSFERS = {
  jet: 'Private jet, then a short boat ride',
  seaplane: 'Seaplane from Malé',
  helicopter: 'Helicopter to the island helipad',
  own: "I'll arrange my own arrival"
};

export const OCCASIONS = {
  '': 'No particular occasion',
  anniversary: 'Anniversary',
  birthday: 'Birthday',
  honeymoon: 'Honeymoon',
  retreat: 'Family or company retreat'
};

// Seaplanes only fly in daylight, so seaplane arrivals have to land inside this window.
export const SEAPLANE_WINDOW = ['06:00', '17:30'];
export const BOOKING_HORIZON_DAYS = 540;

const NUMBER_FIELDS = new Set(['nights', 'adults', 'children']);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ICAO = /^[A-Z]{4}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// Fields that only apply for some answers. Inactive fields are skipped and come back as null.
const APPLIES = {
  departureAirport: (data) => data.transfer === 'jet',
  arrivalTime: (data) => Boolean(data.transfer) && data.transfer !== 'own'
};

// Local calendar date as YYYY-MM-DD, so "today" matches what the date picker shows.
export function toISODate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return toISODate(new Date(y, m - 1, d + days));
}

const isRealDate = (value) => DATE.test(value) && toISODate(new Date(`${value}T12:00:00`)) === value;
const toInt = (value) => (/^-?\d+$/.test(value) ? Number(value) : null);

export const STEPS = [
  {
    id: 'residence',
    title: 'Residence',
    fields: ['residence', 'arrival', 'nights'],
    check(data, raw, ctx) {
      const errors = {};
      if (!RESIDENCES[data.residence]) errors.residence = 'Choose a residence.';
      const today = toISODate(ctx.today());
      if (!raw.arrival) errors.arrival = 'Arrival date is required.';
      else if (!isRealDate(data.arrival)) errors.arrival = 'Arrival date is not a real date.';
      else if (data.arrival < today) errors.arrival = 'Arrival date cannot be in the past.';
      else if (data.arrival > addDays(today, BOOKING_HORIZON_DAYS)) errors.arrival = 'We take requests up to 18 months ahead.';
      if (!raw.nights) errors.nights = 'Number of nights is required.';
      else if (data.nights === null) errors.nights = 'Nights must be a whole number.';
      else if (data.nights < 2 || data.nights > 28) errors.nights = 'Stays run from 2 to 28 nights.';
      return errors;
    }
  },
  {
    id: 'guests',
    title: 'Guests',
    fields: ['leadName', 'email', 'adults', 'children', 'occasion'],
    check(data, raw) {
      const errors = {};
      if (!data.leadName) errors.leadName = 'Lead guest name is required.';
      else if (data.leadName.length < 2 || data.leadName.length > 60) errors.leadName = 'Lead guest name should be 2 to 60 characters.';
      if (!data.email) errors.email = 'Email is required so the concierge can reply.';
      else if (!EMAIL.test(data.email)) errors.email = 'Email should look like name@example.com.';
      if (!raw.adults) errors.adults = 'Number of adults is required.';
      else if (data.adults === null) errors.adults = 'Adults must be a whole number.';
      else if (data.adults < 1) errors.adults = 'At least one adult has to travel.';
      if (raw.children && (data.children === null || data.children < 0)) errors.children = 'Children must be 0 or a whole number.';
      const residence = RESIDENCES[data.residence];
      const total = (data.adults ?? 0) + (data.children ?? 0);
      if (residence && !errors.adults && !errors.children && total > residence.sleeps) {
        errors.adults = `${residence.name} sleeps up to ${residence.sleeps}. You have ${total} guests.`;
      }
      if (data.occasion && !(data.occasion in OCCASIONS)) errors.occasion = 'Choose an occasion from the list.';
      return errors;
    }
  },
  {
    id: 'arrival',
    title: 'Arrival',
    fields: ['transfer', 'departureAirport', 'arrivalTime', 'notes'],
    check(data) {
      const errors = {};
      if (!TRANSFERS[data.transfer]) errors.transfer = 'Choose how you would like to arrive.';
      if (data.transfer === 'jet') {
        if (!data.departureAirport) errors.departureAirport = 'Departure airport is required for a jet transfer.';
        else if (!ICAO.test(data.departureAirport)) errors.departureAirport = 'Use the 4 letter ICAO code, like EGLF or TFFJ.';
      }
      if (APPLIES.arrivalTime(data)) {
        if (!data.arrivalTime) errors.arrivalTime = 'Arrival time is required.';
        else if (!TIME.test(data.arrivalTime)) errors.arrivalTime = 'Arrival time should be HH:MM.';
        else if (data.transfer === 'seaplane' && (data.arrivalTime < SEAPLANE_WINDOW[0] || data.arrivalTime > SEAPLANE_WINDOW[1])) {
          errors.arrivalTime = `Seaplanes only fly in daylight. Pick a time from ${SEAPLANE_WINDOW[0]} to ${SEAPLANE_WINDOW[1]}.`;
        }
      }
      if (data.notes && data.notes.length > 300) errors.notes = `Notes can be up to 300 characters (now ${data.notes.length}).`;
      return errors;
    }
  },
  { id: 'review', title: 'Review', fields: [], check: () => ({}) }
];

export class LuxuryRealmsStepWizard {
  constructor({ steps = STEPS, today = () => new Date() } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('The wizard needs at least two steps');
    this.steps = steps;
    this.today = today;
    this.fieldNames = steps.flatMap((step) => step.fields);
    this.reset();
  }

  reset() {
    this.raw = Object.fromEntries(this.fieldNames.map((name) => [name, '']));
    this.index = 0;
    this.reached = 0;
    this.errors = {};
    this.done = false;
  }

  get step() { return this.steps[this.index]; }
  get isFirst() { return this.index === 0; }
  get isLast() { return this.index === this.steps.length - 1; }

  setField(name, value) {
    if (!(name in this.raw)) throw new RangeError(`Unknown field "${name}"`);
    this.raw[name] = String(value ?? '');
    delete this.errors[name];
    this.done = false;
  }

  // Trimmed and typed values. Numbers become integers (or null), the airport code is upper
  // cased, and fields that don't apply to the chosen transfer come back as null.
  getFormData() {
    const data = {};
    for (const name of this.fieldNames) {
      const text = this.raw[name].trim();
      if (NUMBER_FIELDS.has(name)) data[name] = text === '' ? null : toInt(text);
      else data[name] = name === 'departureAirport' ? text.toUpperCase() : text;
    }
    if (data.children === null && this.raw.children.trim() === '') data.children = 0;
    for (const [name, applies] of Object.entries(APPLIES)) {
      if (name in data && !applies(data)) data[name] = null;
    }
    return data;
  }

  checkStep(index) {
    const step = this.steps[index];
    const errors = step ? step.check(this.getFormData(), this.raw, { today: this.today }) : {};
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the step on screen and keeps its errors for the page to show.
  validateCurrentStep() {
    const result = this.checkStep(this.index);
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

  // Back is always fine. Forward only if every step in between passes its check.
  canVisit(target) {
    if (!Number.isInteger(target) || target < 0 || target >= this.steps.length) return false;
    for (let i = 0; i < target; i += 1) {
      if (i >= this.index && !this.checkStep(i).valid) return false;
    }
    return true;
  }

  goToStep(target) {
    if (target === this.index || !this.canVisit(target)) return false;
    this.index = target;
    this.reached = Math.max(this.reached, target);
    this.errors = {};
    return true;
  }

  // 'done', 'current' or 'todo' for each pill. The review step counts as done once submitted.
  getStepStates() {
    const last = this.steps.length - 1;
    return this.steps.map((_, i) => {
      if (i === last && this.done) return 'done';
      if (i === this.index) return 'current';
      if (i === last) return 'todo';
      return i < this.reached && this.checkStep(i).valid ? 'done' : 'todo';
    });
  }

  getQuote() {
    const data = this.getFormData();
    const residence = RESIDENCES[data.residence];
    if (!residence || !data.arrival || !Number.isInteger(data.nights)) return null;
    return {
      departure: addDays(data.arrival, data.nights),
      nights: data.nights,
      nightlyUsd: residence.nightlyUsd,
      totalUsd: residence.nightlyUsd * data.nights
    };
  }

  // Label and value pairs per step, for the review card.
  getSummary() {
    const data = this.getFormData();
    const quote = this.getQuote();
    const usd = (n) => `$${n.toLocaleString('en-US')}`;
    const guests = `${data.adults ?? 0} adult${data.adults === 1 ? '' : 's'}${data.children ? `, ${data.children} child${data.children === 1 ? '' : 'ren'}` : ''}`;
    const rows = {
      residence: [
        ['Residence', RESIDENCES[data.residence]?.name ?? 'Not set'],
        ['Arrival', data.arrival || 'Not set'],
        ['Nights', quote ? `${data.nights} (leave ${quote.departure})` : String(data.nights ?? 'Not set')]
      ],
      guests: [
        ['Lead guest', data.leadName || 'Not set'],
        ['Email', data.email || 'Not set'],
        ['Guests', guests],
        ['Occasion', OCCASIONS[data.occasion] ?? 'Not set']
      ],
      arrival: [
        ['Transfer', TRANSFERS[data.transfer] ?? 'Not set'],
        ...(data.departureAirport ? [['Flying from', data.departureAirport]] : []),
        ...(data.arrivalTime ? [['Arrival time', data.arrivalTime]] : []),
        ['Notes', data.notes || 'None']
      ]
    };
    const groups = this.steps.map((step, index) => ({ index, id: step.id, title: step.title, rows: rows[step.id] ?? [] }));
    return {
      groups: groups.filter((group) => group.rows.length),
      estimate: quote ? `${usd(quote.totalUsd)} for ${quote.nights} nights at ${usd(quote.nightlyUsd)} a night` : null
    };
  }

  // Short reference from the answers, so the same request always gets the same code.
  getReference() {
    const data = this.getFormData();
    const seed = `${data.residence}|${data.arrival}|${data.nights}|${data.email}`.toLowerCase();
    let hash = 2166136261;
    for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    return `AR-${hash.toString(36).toUpperCase().padStart(7, '0').slice(-7)}`;
  }

  buildBrief() {
    const { groups, estimate } = this.getSummary();
    const lines = [`Aura Realm stay request ${this.getReference()}`, ''];
    for (const group of groups) {
      lines.push(group.title);
      for (const [label, value] of group.rows) lines.push(`  ${label}: ${value}`);
      lines.push('');
    }
    if (estimate) lines.push(`Illustrative estimate: ${estimate}`);
    return lines.join('\n').trimEnd();
  }

  // Re-checks everything. On a failure it moves to the first broken step.
  submit() {
    for (let i = 0; i < this.steps.length; i += 1) {
      const result = this.checkStep(i);
      if (!result.valid) {
        this.index = i;
        this.errors = result.errors;
        return { ok: false, stepIndex: i, errors: result.errors };
      }
    }
    this.done = true;
    return { ok: true, reference: this.getReference(), brief: this.buildBrief() };
  }
}

function initStayWizard() {
  const form = document.getElementById('stayForm');
  if (!form) return;
  const $ = (id) => document.getElementById(id);
  const wizard = new LuxuryRealmsStepWizard();
  const panels = [...form.querySelectorAll('.step-panel')];
  const pills = [...document.querySelectorAll('.pill')];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let shownErrors = '';

  const today = toISODate(new Date());
  $('arrival').min = today;
  $('arrival').max = addDays(today, BOOKING_HORIZON_DAYS);

  const control = (name) => {
    const found = form.elements.namedItem(name);
    return found instanceof RadioNodeList ? found[0] : found;
  };

  function readForm() {
    for (const name of wizard.fieldNames) {
      const found = form.elements.namedItem(name);
      if (found) wizard.setField(name, found.value);
    }
  }

  function showErrors() {
    for (const name of wizard.fieldNames) {
      const message = wizard.errors[name] || '';
      const found = form.elements.namedItem(name);
      const inputs = found instanceof RadioNodeList ? [...found] : [found];
      inputs.forEach((input) => input?.setAttribute('aria-invalid', String(Boolean(message))));
      const slot = $(`${name}-error`);
      if (slot) {
        slot.textContent = message;
        slot.hidden = !message;
      }
    }
    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    if (key === shownErrors) return;
    shownErrors = key;
    $('error-list').replaceChildren(...entries.map(([name, message]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${control(name)?.id ?? ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        control(name)?.focus();
      });
      item.append(link);
      return item;
    }));
    $('error-banner').hidden = entries.length === 0;
  }

  // Shows or hides the fields that depend on the transfer choice.
  function syncConditional() {
    const data = wizard.getFormData();
    $('airport-field').hidden = data.transfer !== 'jet';
    $('time-field').hidden = !APPLIES.arrivalTime(data);
    $('time-hint').textContent = data.transfer === 'seaplane'
      ? `Seaplanes fly in daylight only, ${SEAPLANE_WINDOW[0]} to ${SEAPLANE_WINDOW[1]} local time.`
      : 'Local island time, 24 hour clock.';
    const residence = RESIDENCES[data.residence];
    $('capacity-hint').textContent = residence ? `${residence.name} sleeps up to ${residence.sleeps}.` : 'Pick a residence first to see how many it sleeps.';
    $('notes-count').textContent = `${wizard.raw.notes.length} / 300`;
  }

  function renderReview() {
    const { groups, estimate } = wizard.getSummary();
    $('review-groups').replaceChildren(...groups.map((group) => {
      const box = document.createElement('section');
      box.className = 'review-group';
      const head = document.createElement('div');
      head.className = 'review-head';
      const title = document.createElement('h3');
      title.textContent = group.title;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'link-button';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit ${group.title.toLowerCase()}`);
      edit.addEventListener('click', () => go(() => wizard.goToStep(group.index), -1));
      head.append(title, edit);
      const list = document.createElement('dl');
      for (const [label, value] of group.rows) {
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = label;
        dd.textContent = value;
        list.append(dt, dd);
      }
      box.append(head, list);
      return box;
    }));
    $('estimate').textContent = estimate ?? 'Not available yet.';
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;
    panels.forEach((panel, i) => {
      const active = i === wizard.index;
      panel.hidden = !active;
      panel.classList.remove('enter-forward', 'enter-back');
      if (active && direction && !reduceMotion.matches) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'enter-forward' : 'enter-back');
      }
    });
    pills.forEach((pill, i) => {
      pill.dataset.state = states[i];
      pill.disabled = !wizard.canVisit(i);
      if (i === wizard.index) pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      pill.querySelector('.pill-state').textContent = states[i] === 'done' ? ' (done)' : '';
    });
    $('progress-fill').style.width = `${(wizard.index / (total - 1)) * 100}%`;
    $('progress').setAttribute('aria-valuenow', String(wizard.index + 1));
    $('progress').setAttribute('aria-valuetext', `Step ${wizard.index + 1} of ${total}, ${wizard.step.title}`);
    $('back').disabled = wizard.isFirst;
    $('next').textContent = wizard.isLast ? 'Prepare request' : 'Continue';
    if (wizard.isLast) renderReview();
    syncConditional();
    showErrors();
  }

  function go(move, direction) {
    if (!move()) return false;
    $('result').hidden = true;
    render(direction);
    panels[wizard.index].querySelector('h2').focus();
    return true;
  }

  form.addEventListener('input', (event) => {
    const { name, value } = event.target;
    if (!wizard.fieldNames.includes(name)) return;
    wizard.setField(name, value);
    syncConditional();
    showErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLast) {
      if (!go(() => wizard.nextStep(), 1)) {
        showErrors();
        control(Object.keys(wizard.errors)[0])?.focus();
      }
      return;
    }
    const outcome = wizard.submit();
    if (!outcome.ok) {
      render(-1);
      control(Object.keys(outcome.errors)[0])?.focus();
      return;
    }
    render();
    $('result-ref').textContent = outcome.reference;
    $('brief').textContent = outcome.brief;
    $('copy-status').textContent = '';
    $('result').hidden = false;
    $('result-title').focus();
  });

  $('back').addEventListener('click', () => go(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => go(() => wizard.goToStep(i), i > wizard.index ? 1 : -1)));

  $('copy-brief').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('brief').textContent);
      $('copy-status').textContent = 'Brief copied.';
    } catch {
      $('copy-status').textContent = 'Copying is blocked here. Select the brief and copy it by hand.';
    }
  });

  $('start-over').addEventListener('click', () => {
    form.reset();
    wizard.reset();
    $('result').hidden = true;
    render(-1);
    panels[0].querySelector('h2').focus();
  });

  readForm();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initStayWizard);
  else initStayWizard();
}

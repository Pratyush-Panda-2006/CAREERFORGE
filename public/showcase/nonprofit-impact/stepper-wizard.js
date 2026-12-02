/**
 * TerraInitia community planting day wizard.
 * Organizer, site and planting plan steps each have to pass their checks before the next one
 * opens. The review step lists everything and builds a plain text event brief in the browser.
 * Nothing is sent anywhere.
 */

// Planning rule used by our field partners for a one day event, not a hard limit of nature.
export const SAPLINGS_PER_VOLUNTEER = 60;
export const MAX_DAYS_AHEAD = 365;

const DAY_MS = 24 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Whole days from `today` to an ISO date (YYYY-MM-DD), or null for an invalid date.
export function daysUntil(isoDate, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate))) return null;
  const target = Date.parse(`${isoDate}T00:00:00Z`);
  const start = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(target) || Number.isNaN(start)) return null;
  // Date.parse rolls 2026-02-31 over to March, so check the round trip.
  if (new Date(target).toISOString().slice(0, 10) !== isoDate) return null;
  return Math.round((target - start) / DAY_MS);
}

export function localToday(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const EVENT_STEPS = [
  {
    id: 'organizer',
    title: 'Organizer',
    fields: [
      { name: 'organizerName', label: 'Your name', type: 'text', required: true, minLength: 2, maxLength: 60 },
      {
        name: 'email', label: 'Email', type: 'text', required: true, maxLength: 120,
        check: (value) => (EMAIL_PATTERN.test(value) ? null : 'Email should look like name@example.org.')
      },
      {
        name: 'groupType', label: 'Group type', type: 'radio', required: true,
        options: [['individual', 'Just me and friends'], ['school', 'School or university'], ['company', 'Company team'], ['community', 'Community group']]
      }
    ]
  },
  {
    id: 'site',
    title: 'Site',
    fields: [
      { name: 'siteName', label: 'Site name', type: 'text', required: true, minLength: 3, maxLength: 60 },
      {
        name: 'region', label: 'Region', type: 'select', required: true,
        options: [['africa', 'Africa'], ['americas', 'Americas'], ['asia', 'Asia'], ['europe', 'Europe'], ['oceania', 'Oceania']]
      },
      { name: 'areaHectares', label: 'Area', type: 'number', required: true, min: 0.1, max: 200, decimals: 2, suffix: 'ha' },
      {
        name: 'landPermission', label: 'Landowner permission', type: 'checkbox', required: true,
        requiredMessage: 'Confirm that the landowner has agreed to the planting.'
      }
    ]
  },
  {
    id: 'plan',
    title: 'Planting plan',
    fields: [
      {
        name: 'plantingDate', label: 'Planting date', type: 'date', required: true,
        check: (value, data, today) => {
          const days = daysUntil(value, today);
          if (days === null) return 'Planting date is not a real date.';
          if (days < 1) return 'Planting date has to be after today.';
          if (days > MAX_DAYS_AHEAD) return `Planting date has to be within ${MAX_DAYS_AHEAD} days.`;
          return null;
        }
      },
      { name: 'saplings', label: 'Saplings', type: 'number', required: true, integer: true, min: 10, max: 20000 },
      {
        name: 'volunteers', label: 'Volunteers', type: 'number', required: true, integer: true, min: 1, max: 1000,
        check: (value, data) => (data.saplings === null || data.saplings <= value * SAPLINGS_PER_VOLUNTEER
          ? null
          : `${data.saplings} saplings needs at least ${Math.ceil(data.saplings / SAPLINGS_PER_VOLUNTEER)} volunteers (about ${SAPLINGS_PER_VOLUNTEER} each).`)
      }
    ]
  },
  { id: 'review', title: 'Review', fields: [] }
];

function parseValue(field, raw) {
  if (field.type === 'checkbox') return raw === true || raw === 'true' || raw === 'on';
  const text = String(raw ?? '').trim();
  if (field.type === 'number') {
    const parsed = text === '' ? NaN : Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return text;
}

function fieldError(field, raw, data, today) {
  const value = parseValue(field, raw);
  if (field.type === 'checkbox') return field.required && !value ? field.requiredMessage : null;
  if (String(raw ?? '').trim() === '') return field.required ? `${field.label} is required.` : null;
  if (field.type === 'number') {
    if (value === null) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
    const scaled = field.decimals === undefined ? 0 : value * 10 ** field.decimals;
    if (Math.abs(Math.round(scaled) - scaled) > 1e-6) {
      return `${field.label} can have at most ${field.decimals} decimal places.`;
    }
    if (field.min !== undefined && value < field.min) return `${field.label} must be at least ${field.min}.`;
    if (field.max !== undefined && value > field.max) return `${field.label} must be at most ${field.max}.`;
  }
  if (field.options && !field.options.some(([key]) => key === value)) return `Pick a ${field.label.toLowerCase()} from the list.`;
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  return field.check ? field.check(value, data, today) || null : null;
}

export class NonprofitImpactStepWizard {
  constructor({ steps = EVENT_STEPS, today = localToday(), initialData = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('The wizard needs at least two steps.');
    this.steps = steps;
    this.today = today;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.initialData = { ...initialData };
    this.reset();
  }

  reset() {
    this.values = {};
    for (const [name, field] of this.fields) this.values[name] = this.initialData[name] ?? (field.type === 'checkbox' ? false : '');
    this.currentIndex = 0;
    this.visited = 0;
    this.errors = {};
    this.finished = false;
  }

  get currentStep() { return this.steps[this.currentIndex]; }
  get isFirstStep() { return this.currentIndex === 0; }
  get isLastStep() { return this.currentIndex === this.steps.length - 1; }

  setField(name, value) {
    if (!this.fields.has(name)) throw new RangeError(`Unknown field "${name}".`);
    this.values[name] = value;
    delete this.errors[name];
    this.finished = false;
  }

  checkStep(index) {
    const errors = {};
    const data = this.getFormData();
    for (const field of this.steps[index]?.fields ?? []) {
      const message = fieldError(field, this.values[field.name], data, this.today);
      if (message) errors[field.name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the visible step and keeps its errors for the page to show.
  validateCurrentStep() {
    const result = this.checkStep(this.currentIndex);
    this.errors = result.errors;
    return result;
  }

  nextStep() {
    if (this.isLastStep || !this.validateCurrentStep().valid) return false;
    this.currentIndex += 1;
    this.visited = Math.max(this.visited, this.currentIndex);
    return true;
  }

  previousStep() {
    if (this.isFirstStep) return false;
    this.currentIndex -= 1;
    this.errors = {};
    return true;
  }

  // Going back is always fine. Going forward needs every step before the target to pass.
  canOpen(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.steps.length) return false;
    if (index <= this.currentIndex) return true;
    for (let i = 0; i < index; i += 1) {
      if (!this.checkStep(i).valid) return false;
    }
    return true;
  }

  goToStep(index) {
    if (index === this.currentIndex || !this.canOpen(index)) return false;
    this.currentIndex = index;
    this.visited = Math.max(this.visited, index);
    this.errors = {};
    return true;
  }

  getStepStates() {
    return this.steps.map((step, index) => {
      if (index === this.currentIndex) return 'current';
      if (index === this.steps.length - 1) return this.finished ? 'complete' : 'upcoming';
      return index < this.visited && this.checkStep(index).valid ? 'complete' : 'upcoming';
    });
  }

  getFormData() {
    const data = {};
    for (const [name, field] of this.fields) data[name] = parseValue(field, this.values[name]);
    return data;
  }

  getSummary() {
    const data = this.getFormData();
    return this.steps
      .filter((step) => step.fields.length > 0)
      .map((step) => ({
        index: this.steps.indexOf(step),
        title: step.title,
        items: step.fields.map((field) => {
          const value = data[field.name];
          let shown;
          if (field.type === 'checkbox') shown = value ? 'Confirmed' : 'Not confirmed';
          else if (value === null || value === '') shown = 'Not set';
          else shown = field.options?.find(([key]) => key === value)?.[1] ?? `${value}${field.suffix ? ` ${field.suffix}` : ''}`;
          return { name: field.name, label: field.label, value: shown };
        })
      }));
  }

  getPlanFigures() {
    const data = this.getFormData();
    const perVolunteer = data.saplings && data.volunteers ? Math.round((data.saplings / data.volunteers) * 10) / 10 : null;
    const perHectare = data.saplings && data.areaHectares ? Math.round(data.saplings / data.areaHectares) : null;
    return { perVolunteer, perHectare, daysAway: daysUntil(data.plantingDate, this.today) };
  }

  buildBrief() {
    const data = this.getFormData();
    const label = (name) => this.fields.get(name).options.find(([key]) => key === data[name])?.[1] ?? data[name];
    const figures = this.getPlanFigures();
    return [
      `Community planting day: ${data.siteName} (${label('region')})`,
      `Date: ${data.plantingDate}, ${figures.daysAway} days from today`,
      `Organizer: ${data.organizerName} <${data.email}>, ${label('groupType').toLowerCase()}`,
      `Site area: ${data.areaHectares} ha, landowner permission confirmed`,
      `Saplings: ${data.saplings} (about ${figures.perHectare} per hectare)`,
      `Volunteers: ${data.volunteers} (about ${figures.perVolunteer} saplings each)`
    ].join('\n');
  }

  // Re-checks every step and jumps to the first one that fails.
  submit() {
    for (let i = 0; i < this.steps.length; i += 1) {
      const result = this.checkStep(i);
      if (!result.valid) {
        this.currentIndex = i;
        this.errors = result.errors;
        return { ok: false, stepIndex: i, errors: result.errors };
      }
    }
    this.finished = true;
    return { ok: true, brief: this.buildBrief() };
  }
}

function initWizardPage() {
  const form = document.getElementById('eventWizard');
  if (!form) return;
  const wizard = new NonprofitImpactStepWizard();
  const $ = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const banner = $('wizardBanner');
  const bannerList = $('wizardBannerList');
  const backBtn = $('wizardBack');
  const nextBtn = $('wizardNext');
  const result = $('wizardResult');
  const briefOutput = $('briefOutput');
  const copyStatus = $('copyStatus');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const dateInput = form.elements.namedItem('plantingDate');
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const lastDay = new Date();
  lastDay.setDate(lastDay.getDate() + MAX_DAYS_AHEAD);
  dateInput.min = localToday(tomorrow);
  dateInput.max = localToday(lastDay);

  const control = (name) => form.elements.namedItem(name);
  const focusable = (name) => {
    const el = control(name);
    return el instanceof RadioNodeList ? el[0] : el;
  };
  const readControl = (el) => (el.type === 'checkbox' ? el.checked : el.value);

  // Picks up values the browser restored after a reload.
  function syncFromForm() {
    for (const name of wizard.fields.keys()) {
      const el = control(name);
      if (el instanceof RadioNodeList) {
        if (el.value) wizard.setField(name, el.value);
      } else if (el) {
        wizard.setField(name, readControl(el));
      }
    }
  }

  let bannerKey = '';
  function showErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      const el = control(name);
      (el instanceof RadioNodeList ? [...el] : [el]).forEach((item) => item?.setAttribute('aria-invalid', message ? 'true' : 'false'));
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

  function renderReview() {
    $('reviewList').replaceChildren(...wizard.getSummary().map((group) => {
      const section = document.createElement('section');
      section.className = 'review-group';
      const head = document.createElement('div');
      head.className = 'review-head';
      const title = document.createElement('h3');
      title.textContent = group.title;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn btn-quiet';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit ${group.title.toLowerCase()}`);
      edit.addEventListener('click', () => go(() => wizard.goToStep(group.index), -1));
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
    const figures = wizard.getPlanFigures();
    $('figurePerVolunteer').textContent = figures.perVolunteer ?? '--';
    $('figurePerHectare').textContent = figures.perHectare ?? '--';
    $('figureDays').textContent = figures.daysAway ?? '--';
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;
    panels.forEach((panel, index) => {
      const active = index === wizard.currentIndex;
      panel.hidden = !active;
      panel.classList.remove('enter-forward', 'enter-back');
      if (active && direction && !motion.matches) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'enter-forward' : 'enter-back');
      }
    });
    pills.forEach((pill, index) => {
      pill.dataset.state = states[index];
      pill.disabled = !wizard.canOpen(index);
      if (states[index] === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      pill.querySelector('.sr-state').textContent = states[index] === 'complete' ? ', done' : states[index] === 'current' ? ', current step' : '';
    });
    $('wizardProgressFill').style.width = `${Math.round((wizard.currentIndex / (total - 1)) * 100)}%`;
    const progress = $('wizardProgress');
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}, ${wizard.currentStep.title}`);
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Create event brief' : 'Next step';
    if (wizard.isLastStep) renderReview();
    showErrors();
  }

  function go(action, direction) {
    if (!action()) return false;
    result.hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  form.addEventListener('input', (event) => {
    const { name } = event.target;
    if (!wizard.fields.has(name)) return;
    wizard.setField(name, readControl(event.target));
    showErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!go(() => wizard.nextStep(), 1)) {
        showErrors();
        const first = Object.keys(wizard.errors)[0];
        if (first) focusable(first)?.focus();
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
    briefOutput.textContent = outcome.brief;
    copyStatus.textContent = '';
    result.hidden = false;
    result.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => go(() => wizard.previousStep(), -1));
  pills.forEach((pill, index) => pill.addEventListener('click', () => go(() => wizard.goToStep(index), index > wizard.currentIndex ? 1 : -1)));

  $('copyBrief').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(briefOutput.textContent);
      copyStatus.textContent = 'Brief copied to the clipboard.';
    } catch {
      copyStatus.textContent = 'Copying is blocked here. Select the text above and copy it by hand.';
    }
  });

  $('startOver').addEventListener('click', () => {
    form.reset();
    wizard.reset();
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

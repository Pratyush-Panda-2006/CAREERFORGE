/**
 * VitalityAI - Habit plan wizard
 * Four steps (habit, schedule, daily target, review) with a validation gate on each
 * one, step pills that track progress, and a plan summary built in the browser.
 * Nothing is sent or saved anywhere, and the plan is not health advice.
 */

export const HABITS = {
  walking: { label: 'Walking', unit: 'minutes', min: 5, max: 180 },
  hydration: { label: 'Drinking water', unit: 'glasses', min: 1, max: 20 },
  breathing: { label: 'Mindful breathing', unit: 'minutes', min: 1, max: 120 },
  stretching: { label: 'Stretching', unit: 'minutes', min: 5, max: 90 }
};

export const WEEKDAYS = [
  ['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']
];

// Reminder windows for each part of the day, as minutes after midnight [start, end).
export const DAY_PARTS = {
  morning: { label: 'Morning', from: 5 * 60, to: 12 * 60, text: '05:00 to 11:59' },
  afternoon: { label: 'Afternoon', from: 12 * 60, to: 17 * 60, text: '12:00 to 16:59' },
  evening: { label: 'Evening', from: 17 * 60, to: 23 * 60, text: '17:00 to 22:59' }
};

export const MAX_START_DAYS = 60;

const pad = (value) => String(value).padStart(2, '0');

export function toIsoDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Strict YYYY-MM-DD check that also rejects dates like 2026-02-30.
export function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return toIsoDate(date) === match[0] ? date : null;
}

export function timeToMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? '').trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

const optionList = (object) => Object.entries(object).map(([key, item]) => [key, item.label]);

export const PLAN_STEPS = [
  {
    id: 'habit',
    title: 'Habit',
    fields: [
      { name: 'nickname', label: 'Plan name', type: 'text', required: true, minLength: 2, maxLength: 30 },
      { name: 'habit', label: 'Habit', type: 'select', required: true, options: optionList(HABITS) },
      {
        name: 'experience', label: 'How familiar is this habit', type: 'radio', required: true,
        options: [['new', 'Brand new to me'], ['returning', 'Picking it back up'], ['regular', 'Already do it sometimes']]
      }
    ]
  },
  {
    id: 'schedule',
    title: 'Schedule',
    fields: [
      { name: 'days', label: 'Days', type: 'checkbox', required: true, options: WEEKDAYS, requiredMessage: 'Pick at least one day.' },
      { name: 'dayPart', label: 'Time of day', type: 'radio', required: true, options: optionList(DAY_PARTS) },
      {
        name: 'reminder', label: 'Reminder time', type: 'time', required: true,
        validate: (value, data) => {
          const minutes = timeToMinutes(value);
          if (minutes === null) return 'Reminder time must look like 07:30.';
          const part = DAY_PARTS[data.dayPart];
          if (part && (minutes < part.from || minutes >= part.to)) {
            return `Reminder time should be in the ${part.label.toLowerCase()} (${part.text}).`;
          }
          return null;
        }
      }
    ]
  },
  {
    id: 'target',
    title: 'Target',
    fields: [
      {
        name: 'dailyTarget', label: 'Daily target', type: 'number', required: true, integer: true,
        validate: (value, data) => {
          const habit = HABITS[data.habit];
          if (!habit) return null;
          if (value < habit.min || value > habit.max) {
            return `Daily target for ${habit.label.toLowerCase()} must be between ${habit.min} and ${habit.max} ${habit.unit}.`;
          }
          return null;
        }
      },
      {
        name: 'startDate', label: 'Start date', type: 'date', required: true,
        validate: (value, data, wizard) => {
          const date = parseIsoDate(value);
          if (!date) return 'Start date must be a real date.';
          const today = wizard.todayIso();
          const last = new Date(parseIsoDate(today));
          last.setDate(last.getDate() + MAX_START_DAYS);
          if (value < today) return 'Start date cannot be in the past.';
          if (value > toIsoDate(last)) return `Start date must be within ${MAX_START_DAYS} days from today.`;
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
    // Keep the option order (Mon to Sun) whatever order they were ticked in.
    return field.options.map(([key]) => key).filter((key) => list.includes(key));
  }
  const text = String(raw ?? '').trim();
  if (field.type === 'number') {
    const parsed = text === '' ? NaN : Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return text;
}

function isEmpty(field, raw) {
  if (field.type === 'checkbox') return normalize(field, raw).length === 0;
  return String(raw ?? '').trim() === '';
}

function checkField(field, raw, data, wizard) {
  if (isEmpty(field, raw)) return field.required ? field.requiredMessage || `${field.label} is required.` : null;
  const value = normalize(field, raw);
  if (field.type === 'number') {
    if (value === null) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
  }
  if (field.type === 'checkbox') {
    const known = field.options.map(([key]) => key);
    const list = Array.isArray(raw) ? raw : [raw];
    if (list.some((item) => !known.includes(item))) return `Choose valid ${field.label.toLowerCase()}.`;
  } else if (field.options && !field.options.some(([key]) => key === value)) {
    return `Choose a valid ${field.label.toLowerCase()}.`;
  }
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  return field.validate ? field.validate(value, data, wizard) || null : null;
}

function listText(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export class HealthVitalityStepWizard {
  constructor({ steps = PLAN_STEPS, initialData = {}, today = null } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('A wizard needs at least two steps');
    this.steps = steps;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.initialData = { ...initialData };
    this.today = today;
    this.reset();
  }

  todayIso() {
    if (typeof this.today === 'string') return this.today;
    return toIsoDate(this.today instanceof Date ? this.today : new Date());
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
    this.values[name] = Array.isArray(value) ? [...value] : value;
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

  // Checks the step on screen and keeps its errors for the UI.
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

  // Going back is always fine; going forward only if every step before the target passes.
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
    const last = this.steps.length - 1;
    return this.steps.map((step, i) => {
      // Once the plan is built the review step counts as done, even while it is on screen.
      if (i === last && this.submitted) return 'complete';
      if (i === this.currentIndex) return 'current';
      if (i === last) return 'upcoming';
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
    const unit = HABITS[data.habit]?.unit;
    return this.steps
      .map((step, index) => ({
        index,
        id: step.id,
        title: step.title,
        items: step.fields.map((field) => {
          const value = data[field.name];
          let shown;
          if (Array.isArray(value)) {
            shown = value.length ? value.map((key) => field.options.find(([k]) => k === key)[1]).join(', ') : 'Not set';
          } else if (value === null || value === '') {
            shown = 'Not set';
          } else {
            shown = field.options?.find(([key]) => key === value)?.[1] ?? String(value);
            if (field.name === 'dailyTarget' && unit) shown += ` ${unit}`;
          }
          return { name: field.name, label: field.label, value: shown };
        })
      }))
      .filter((group) => group.items.length > 0);
  }

  buildPlan() {
    const data = this.getFormData();
    const habit = HABITS[data.habit];
    const dayNames = data.days.map((key) => WEEKDAYS.find(([k]) => k === key)[1]);
    const weeklyTotal = data.dailyTarget * data.days.length;
    return {
      name: data.nickname,
      habit: habit.label,
      days: dayNames,
      reminder: data.reminder,
      startDate: data.startDate,
      dailyTarget: `${data.dailyTarget} ${habit.unit}`,
      weeklyTotal: `${weeklyTotal} ${habit.unit}`,
      text: `${habit.label}, ${data.dailyTarget} ${habit.unit} on ${listText(dayNames)}, reminder at ${data.reminder}, starting ${data.startDate}. That adds up to ${weeklyTotal} ${habit.unit} a week.`
    };
  }

  // Re-checks every step. On failure it moves to the first step that does not pass.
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
    return { ok: true, plan: this.buildPlan() };
  }
}

function initWizardPage() {
  const form = document.getElementById('wizardForm');
  if (!form) return;
  const wizard = new HealthVitalityStepWizard();
  const $ = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const progress = $('wizardProgress');
  const banner = $('wizardBanner');
  const bannerList = $('wizardBannerList');
  const backBtn = $('wizardBack');
  const nextBtn = $('wizardNext');
  const result = $('wizardResult');
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let bannerKey = '';

  const controlsFor = (name) => {
    const control = form.elements.namedItem(name);
    if (!control) return [];
    return control instanceof RadioNodeList ? [...control] : [control];
  };
  const focusTarget = (name) => controlsFor(name)[0];
  const readField = (name) => {
    const field = wizard.fields.get(name);
    const controls = controlsFor(name);
    if (field.type === 'checkbox') return controls.filter((el) => el.checked).map((el) => el.value);
    if (field.type === 'radio') return controls.find((el) => el.checked)?.value ?? '';
    return controls[0]?.value ?? '';
  };

  const syncFromForm = () => {
    for (const name of wizard.fields.keys()) wizard.setField(name, readField(name));
  };

  // Today's date as the earliest pick in the date input, so the native picker matches the rule.
  const startInput = $('startDate');
  const lastDay = new Date();
  lastDay.setDate(lastDay.getDate() + MAX_START_DAYS);
  startInput.min = wizard.todayIso();
  startInput.max = toIsoDate(lastDay);

  function showErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      const errorEl = $(`${name}Error`);
      controlsFor(name).forEach((el) => el.setAttribute('aria-invalid', message ? 'true' : 'false'));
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
      link.href = `#${focusTarget(name)?.id || ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        focusTarget(name)?.focus();
      });
      item.append(link);
      return item;
    }));
    banner.hidden = entries.length === 0;
  }

  function updateHints() {
    const data = wizard.getFormData();
    const habit = HABITS[data.habit];
    $('targetUnit').textContent = habit ? `(${habit.unit})` : '';
    const targetInput = $('dailyTarget');
    if (habit) {
      targetInput.min = String(habit.min);
      targetInput.max = String(habit.max);
      $('dailyTargetHint').textContent = `Between ${habit.min} and ${habit.max} ${habit.unit}. Pick an amount you can keep up with.`;
    } else {
      $('dailyTargetHint').textContent = 'Pick a habit in step 1 first.';
    }
    const part = DAY_PARTS[data.dayPart];
    $('reminderHint').textContent = part ? `${part.label} window: ${part.text}.` : 'Choose a time of day first.';
    const total = Number.isFinite(data.dailyTarget) && habit ? data.dailyTarget * data.days.length : null;
    $('weeklyTotal').textContent = total === null ? '' : `That is ${total} ${habit.unit} a week over ${data.days.length} day${data.days.length === 1 ? '' : 's'}.`;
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
      const stateText = pill.querySelector('.step-state');
      if (stateText) stateText.textContent = states[i] === 'complete' ? ', done' : states[i] === 'current' ? ', current step' : '';
    });
    $('wizardProgressFill').style.width = `${Math.round((wizard.currentIndex / (total - 1)) * 100)}%`;
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    $('stepCounter').textContent = `Step ${wizard.currentIndex + 1} of ${total}`;
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Create plan' : 'Next';
    if (wizard.isLastStep) renderSummary();
    updateHints();
    showErrors();
  }

  function move(action, direction) {
    if (!action()) return false;
    result.hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  // Both events, since some browsers only send change for selects and checkboxes.
  const onEdit = (event) => {
    const { name } = event.target;
    if (!wizard.fields.has(name)) return;
    wizard.setField(name, readField(name));
    updateHints();
    showErrors();
  };
  form.addEventListener('input', onEdit);
  form.addEventListener('change', onEdit);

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
    const { plan } = outcome;
    $('planName').textContent = plan.name;
    $('planText').textContent = plan.text;
    $('planHabit').textContent = plan.habit;
    $('planDays').textContent = plan.days.join(', ');
    $('planReminder').textContent = plan.reminder;
    $('planStart').textContent = plan.startDate;
    $('planDaily').textContent = plan.dailyTarget;
    $('planWeekly').textContent = plan.weeklyTotal;
    $('copyStatus').textContent = '';
    result.hidden = false;
    result.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  $('copyPlan').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(`${$('planName').textContent}: ${$('planText').textContent}`);
      $('copyStatus').textContent = 'Plan copied to the clipboard.';
    } catch {
      $('copyStatus').textContent = 'Copy is blocked here. Select the plan text and copy it by hand.';
    }
  });

  $('restartWizard').addEventListener('click', () => {
    wizard.reset();
    form.reset();
    syncFromForm();
    bannerKey = '';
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

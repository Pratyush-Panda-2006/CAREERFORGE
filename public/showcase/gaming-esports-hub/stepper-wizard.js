// Vortex Arena team registration wizard. Four steps (team, roster, contact, review), each one a
// validation gate, then a roster sheet built in the browser. Nothing is sent anywhere.
// The wizard class has no DOM code, so the whole flow is testable in Node.

export const REGIONS = [['na', 'North America'], ['eu', 'Europe'], ['apac', 'Asia Pacific'], ['latam', 'Latin America'], ['mena', 'Middle East and North Africa']];
export const MATCH_SLOTS = [['weekday', 'Weekday evening'], ['saturday', 'Saturday afternoon'], ['sunday', 'Sunday afternoon']];
export const ROSTER_FIELDS = ['captain', 'player2', 'player3', 'player4', 'player5', 'substitute'];

const GAMER_TAG = /^[A-Za-z0-9_.-]{3,16}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// The same gamer tag can't fill two roster spots. Tags are compared without case.
function uniqueTag(name) {
  return (value, data, fields) => {
    if (!value) return null;
    const earlier = ROSTER_FIELDS.slice(0, ROSTER_FIELDS.indexOf(name)).find((other) => String(data[other] ?? '').toLowerCase() === value.toLowerCase());
    return earlier ? `${fields.get(name).label} is already on the roster as ${fields.get(earlier).label.toLowerCase()}.` : null;
  };
}

const tagField = (name, label, required = true) => ({
  name, label, type: 'text', required, pattern: GAMER_TAG,
  patternMessage: `${label} must be 3 to 16 letters, numbers, dots, dashes or underscores.`,
  validate: uniqueTag(name),
});

export const REGISTRATION_STEPS = [
  {
    id: 'team',
    title: 'Team',
    fields: [
      {
        name: 'teamName', label: 'Team name', type: 'text', required: true, minLength: 3, maxLength: 24,
        pattern: /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/, patternMessage: 'Team name can use letters, numbers, spaces, dots, dashes and underscores, and must start with a letter or number.',
      },
      {
        name: 'teamTag', label: 'Team tag', type: 'text', required: true, uppercase: true,
        pattern: /^[A-Z0-9]{2,5}$/, patternMessage: 'Team tag must be 2 to 5 letters or numbers, like CYB.',
      },
      { name: 'region', label: 'Region', type: 'select', required: true, options: REGIONS },
    ],
  },
  {
    id: 'roster',
    title: 'Roster',
    fields: [
      tagField('captain', 'Captain'),
      tagField('player2', 'Player 2'),
      tagField('player3', 'Player 3'),
      tagField('player4', 'Player 4'),
      tagField('player5', 'Player 5'),
      tagField('substitute', 'Substitute', false),
    ],
  },
  {
    id: 'contact',
    title: 'Contact',
    fields: [
      {
        name: 'email', label: 'Captain email', type: 'email', required: true, maxLength: 120,
        pattern: EMAIL, patternMessage: 'Captain email must look like name@example.com.',
      },
      {
        name: 'discord', label: 'Discord username', type: 'text', required: false, lowercase: true,
        pattern: /^[a-z0-9_.]{2,32}$/, patternMessage: 'Discord username must be 2 to 32 lowercase letters, numbers, dots or underscores.',
      },
      { name: 'matchSlot', label: 'Preferred match slot', type: 'radio', required: true, options: MATCH_SLOTS },
    ],
  },
  {
    id: 'review',
    title: 'Review',
    fields: [
      { name: 'rulesAccepted', label: 'Tournament rules', type: 'checkbox', required: true, requiredMessage: 'Accept the tournament rules to register.' },
    ],
  },
];

function normalize(field, raw) {
  if (field.type === 'checkbox') return raw === true || raw === 'true' || raw === 'on';
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (field.uppercase) return text.toUpperCase();
  if (field.lowercase) return text.toLowerCase();
  return text;
}

function checkField(field, raw, data, fields) {
  const value = normalize(field, raw);
  if (field.type === 'checkbox') return field.required && !value ? field.requiredMessage || `${field.label} must be checked.` : null;
  if (!value) return field.required ? `${field.label} is required.` : null;
  if (field.options && !field.options.some(([option]) => option === value)) return `Choose a ${field.label.toLowerCase()}.`;
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  if (field.pattern && !field.pattern.test(value)) return field.patternMessage || `${field.label} has the wrong format.`;
  return field.validate ? field.validate(value, data, fields) || null : null;
}

const optionLabel = (options, value) => options.find(([key]) => key === value)?.[1] ?? value;

export class GamingEsportsHubStepWizard {
  constructor({ steps = REGISTRATION_STEPS, initialData = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('A wizard needs at least two steps.');
    this.steps = steps;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.initialData = { ...initialData };
    this.reset();
  }

  reset() {
    this.values = {};
    for (const [name, field] of this.fields) this.values[name] = this.initialData[name] ?? (field.type === 'checkbox' ? false : '');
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
    const errors = {};
    const data = this.getFormData();
    for (const field of this.steps[index]?.fields ?? []) {
      const message = checkField(field, this.values[field.name], data, this.fields);
      if (message) errors[field.name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the step on screen and keeps its errors for the page to show.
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

  // After a successful submit every pill shows as done. Editing a field undoes that.
  getStepStates() {
    return this.steps.map((step, i) => {
      if (this.submitted) return 'complete';
      if (i === this.currentIndex) return 'current';
      if (i === this.steps.length - 1) return 'upcoming';
      return i < this.furthestIndex && this.validateStep(i).valid ? 'complete' : 'upcoming';
    });
  }

  // Cleaned up values: trimmed text, upper-case tag, lower-case Discord name, a real boolean for the checkbox.
  getFormData() {
    const data = {};
    for (const [name, field] of this.fields) data[name] = normalize(field, this.values[name]);
    return data;
  }

  // One group per step that has something to review. The review step itself is left out.
  getSummary() {
    const data = this.getFormData();
    return this.steps
      .map((step, index) => ({
        index,
        id: step.id,
        title: step.title,
        items: step.fields.filter((field) => field.type !== 'checkbox').map((field) => {
          const value = data[field.name];
          const shown = field.options ? optionLabel(field.options, value) : value;
          return { name: field.name, label: field.label, value: shown || 'Not set' };
        }),
      }))
      .filter((group) => group.items.length > 0);
  }

  buildRegistration() {
    const data = this.getFormData();
    return {
      team: { name: data.teamName, tag: data.teamTag, region: data.region },
      roster: {
        captain: data.captain,
        players: [data.player2, data.player3, data.player4, data.player5],
        substitute: data.substitute || null,
      },
      contact: { email: data.email, discord: data.discord || null, matchSlot: data.matchSlot },
    };
  }

  // Plain text sheet a captain can paste into an organiser's sign-up channel.
  toRosterSheet() {
    const { team, roster, contact } = this.buildRegistration();
    return [
      `[${team.tag}] ${team.name} - ${optionLabel(REGIONS, team.region)}`,
      `Captain: ${roster.captain}`,
      `Players: ${roster.players.join(', ')}`,
      `Substitute: ${roster.substitute ?? 'none'}`,
      `Contact: ${contact.email}${contact.discord ? ` / Discord ${contact.discord}` : ''}`,
      `Preferred slot: ${optionLabel(MATCH_SLOTS, contact.matchSlot)}`,
    ].join('\n');
  }

  // Re-checks every step. On failure it moves to the first broken step and keeps its errors.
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
    return { ok: true, registration: this.buildRegistration(), sheet: this.toRosterSheet() };
  }
}

function initWizardPage() {
  const form = document.getElementById('wizardForm');
  if (!form) return;
  const wizard = new GamingEsportsHubStepWizard();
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
  const output = document.getElementById('rosterSheet');
  const copyStatus = document.getElementById('copyStatus');
  const reduceMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

  const control = (name) => form.elements.namedItem(name);
  // Radio groups come back as a RadioNodeList; focus goes to the first radio in the group.
  const focusTarget = (name) => {
    const el = control(name);
    return el instanceof RadioNodeList ? el[0] : el;
  };
  const readValue = (el) => (el.type === 'checkbox' ? el.checked : el.value);

  // Picks up values the browser restored after a reload.
  function syncFromForm() {
    for (const name of wizard.fields.keys()) {
      const el = control(name);
      if (!el) continue;
      const value = el instanceof RadioNodeList ? el.value : readValue(el);
      if (value !== '' && value !== false) wizard.setField(name, value);
    }
  }

  let shownErrors = '';
  function showErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      const el = control(name);
      const targets = el instanceof RadioNodeList ? [...el] : [el];
      targets.forEach((target) => target?.setAttribute('aria-invalid', message ? 'true' : 'false'));
      const errorEl = document.getElementById(`${name}Error`);
      if (errorEl) {
        errorEl.textContent = message || '';
        errorEl.hidden = !message;
      }
    }
    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    // Rebuilding the same list would make screen readers read the alert again on every key press.
    if (key === shownErrors) return;
    shownErrors = key;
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
      if (active && direction && !reduceMotion?.matches) {
        void panel.offsetWidth; // restart the animation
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
    progressFill.style.width = `${Math.round((wizard.currentIndex / (total - 1)) * 100)}%`;
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Register team' : 'Next';
    if (wizard.isLastStep) renderSummary();
    showErrors();
  }

  // Runs a navigation action and, when it worked, moves focus to the new step heading.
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
    wizard.setField(name, readValue(event.target));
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
    output.textContent = outcome.sheet;
    copyStatus.textContent = '';
    result.hidden = false;
    result.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  document.getElementById('copySheet').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      copyStatus.textContent = 'Roster sheet copied.';
    } catch {
      copyStatus.textContent = 'Copy is blocked here. Select the text above and copy it by hand.';
    }
  });

  document.getElementById('restartWizard').addEventListener('click', () => {
    wizard.reset();
    form.reset();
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

/**
 * Docs Portal - API key request wizard
 * Four steps (project, access, webhook, review) with a validation gate on each one.
 * The last step builds a key request as JSON in the browser. Nothing is sent and no
 * key is created. DocsPortalStepWizard has no DOM code so it can be tested in Node.
 */

export const ENVIRONMENTS = [['development', 'Development'], ['staging', 'Staging'], ['production', 'Production']];
export const SCOPES = [
  ['agents:dispatch', 'Dispatch agent tasks'],
  ['agents:read', 'Read task status'],
  ['streams:read', 'Subscribe to SSE streams'],
  ['models:read', 'List models'],
  ['embeddings:write', 'Create embeddings']
];
export const WEBHOOK_EVENTS = [
  ['task.queued', 'task.queued'],
  ['task.completed', 'task.completed'],
  ['task.failed', 'task.failed'],
  ['quota.warning', 'quota.warning']
];
export const PRODUCTION_MAX_DAYS = 90;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

// Webhooks must use HTTPS. Plain HTTP is only fine for a local test receiver.
export function checkWebhookUrl(value) {
  let url;
  try {
    url = new URL(String(value ?? '').trim());
  } catch {
    return 'Webhook URL must be a full URL, e.g. https://example.com/hooks/prisma.';
  }
  if (url.username || url.password) return 'Webhook URL must not contain a username or password.';
  if (url.protocol === 'https:') return null;
  if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return null;
  return 'Webhook URL must use https (http is only allowed for localhost).';
}

export const KEY_REQUEST_STEPS = [
  {
    id: 'project',
    title: 'Project',
    fields: [
      { name: 'projectName', label: 'Project name', type: 'text', required: true, minLength: 3, maxLength: 40 },
      { name: 'environment', label: 'Environment', type: 'select', required: true, options: ENVIRONMENTS },
      {
        name: 'ownerEmail', label: 'Owner email', type: 'text', required: true, lowercase: true,
        pattern: EMAIL_PATTERN, patternMessage: 'Owner email must look like name@company.com.'
      }
    ]
  },
  {
    id: 'access',
    title: 'Access',
    fields: [
      { name: 'scopes', label: 'Scopes', type: 'checkbox', required: true, options: SCOPES, requiredMessage: 'Pick at least one scope.' },
      {
        name: 'expiresInDays', label: 'Key lifetime', type: 'number', required: true, integer: true, min: 1, max: 365, suffix: 'days', suffixOne: 'day',
        validate: (value, data) => (data.environment === 'production' && value > PRODUCTION_MAX_DAYS
          ? `Production keys can last at most ${PRODUCTION_MAX_DAYS} days.`
          : null)
      }
    ]
  },
  {
    id: 'webhook',
    title: 'Webhook',
    fields: [
      {
        name: 'webhookUrl', label: 'Webhook URL', type: 'text',
        requiredWhen: (data) => data.webhookEvents.length > 0,
        requiredMessage: 'Add a webhook URL, or untick the events.',
        validate: (value) => checkWebhookUrl(value)
      },
      {
        name: 'webhookEvents', label: 'Webhook events', type: 'checkbox', options: WEBHOOK_EVENTS,
        requiredWhen: (data) => Boolean(data.webhookUrl),
        requiredMessage: 'Pick at least one event for the webhook.'
      }
    ]
  },
  { id: 'review', title: 'Review', fields: [] }
];

function normalize(field, raw) {
  if (field.type === 'checkbox') {
    const picked = new Set(Array.isArray(raw) ? raw.map(String) : []);
    // Keep the option order and drop anything that is not a real option.
    return field.options.map(([value]) => value).filter((value) => picked.has(value));
  }
  const text = String(raw ?? '').trim();
  if (field.type === 'number') {
    const parsed = text === '' ? NaN : Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return field.lowercase ? text.toLowerCase() : text;
}

// "1 day" but "30 days".
const withUnit = (field, n) => (field.suffix ? `${n} ${n === 1 && field.suffixOne ? field.suffixOne : field.suffix}` : String(n));

function isBlank(field, raw) {
  if (field.type === 'checkbox') return normalize(field, raw).length === 0;
  return String(raw ?? '').trim() === '';
}

function checkField(field, raw, data) {
  if (isBlank(field, raw)) {
    const required = typeof field.requiredWhen === 'function' ? field.requiredWhen(data) : field.required;
    return required ? field.requiredMessage || `${field.label} is required.` : null;
  }
  const value = normalize(field, raw);
  if (field.type === 'number') {
    if (value === null) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
    if (field.min !== undefined && value < field.min) return `${field.label} must be at least ${withUnit(field, field.min)}.`;
    if (field.max !== undefined && value > field.max) return `${field.label} must be at most ${withUnit(field, field.max)}.`;
  }
  if (field.type === 'select' && !field.options.some(([option]) => option === value)) return `Choose a valid ${field.label.toLowerCase()}.`;
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  if (field.pattern && !field.pattern.test(value)) return field.patternMessage || `${field.label} has the wrong format.`;
  return field.validate ? field.validate(value, data) || null : null;
}

export class DocsPortalStepWizard {
  constructor({ steps = KEY_REQUEST_STEPS, initialData = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('A wizard needs at least two steps.');
    this.steps = steps;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.initialData = { ...initialData };
    this.reset();
  }

  reset() {
    this.values = {};
    for (const [name, field] of this.fields) {
      const start = this.initialData[name] ?? (field.type === 'checkbox' ? [] : '');
      this.values[name] = Array.isArray(start) ? [...start] : start;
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
    if (!this.fields.has(name)) throw new RangeError(`Unknown field "${name}".`);
    this.values[name] = Array.isArray(value) ? [...value] : value;
    delete this.errors[name];
    this.submitted = false;
  }

  validateStep(index) {
    const errors = {};
    const data = this.getFormData();
    for (const field of this.steps[index]?.fields ?? []) {
      const message = checkField(field, this.values[field.name], data);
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

  // Back is always open. Forward only when every step before the target passes.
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
    return data;
  }

  getSummary() {
    const data = this.getFormData();
    return this.steps
      .filter((step) => step.fields.length > 0)
      .map((step) => ({
        index: this.steps.indexOf(step),
        id: step.id,
        title: step.title,
        items: step.fields.map((field) => {
          const value = data[field.name];
          let shown;
          if (field.type === 'checkbox') {
            shown = value.length ? value.join(', ') : 'None';
          } else if (value === null || value === '') {
            shown = 'Not set';
          } else {
            const option = field.options?.find(([key]) => key === value);
            shown = option ? option[1] : withUnit(field, value);
          }
          return { name: field.name, label: field.label, value: shown };
        })
      }));
  }

  buildKeyRequest() {
    const data = this.getFormData();
    return {
      name: data.projectName,
      environment: data.environment,
      owner_email: data.ownerEmail,
      scopes: data.scopes,
      expires_in_days: data.expiresInDays,
      webhook: data.webhookUrl ? { url: data.webhookUrl, events: data.webhookEvents } : null
    };
  }

  // Re-checks every step. On a failure it moves to the first broken one.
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
    return { ok: true, request: this.buildKeyRequest() };
  }
}

function initWizardPage() {
  const form = document.getElementById('wizardForm');
  if (!form) return;
  const wizard = new DocsPortalStepWizard();
  const $ = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const banner = $('wizardBanner');
  const bannerList = $('wizardBannerList');
  const result = $('wizardResult');
  const output = $('requestOutput');
  const reduceMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let shownErrors = '';

  const controlsFor = (name) => [...form.querySelectorAll(`[name="${name}"]`)];
  const firstControl = (name) => controlsFor(name)[0] ?? null;

  const readControl = (name) => {
    const field = wizard.fields.get(name);
    const controls = controlsFor(name);
    if (field.type === 'checkbox') return controls.filter((el) => el.checked).map((el) => el.value);
    return controls[0]?.value ?? '';
  };

  // Picks up anything the browser restored into the form on reload.
  const syncFromForm = () => {
    for (const name of wizard.fields.keys()) wizard.setField(name, readControl(name));
  };

  const showErrors = () => {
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
    if (key === shownErrors) return;
    shownErrors = key;
    bannerList.replaceChildren(...entries.map(([name, message]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${firstControl(name)?.id ?? ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        firstControl(name)?.focus();
      });
      item.append(link);
      return item;
    }));
    banner.hidden = entries.length === 0;
  };

  const renderSummary = () => {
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
  };

  // The lifetime hint changes with the environment, since production has a lower cap.
  const updateLifetimeHint = () => {
    const production = wizard.getFormData().environment === 'production';
    $('expiresInDaysHint').textContent = production
      ? `Production keys: 1 to ${PRODUCTION_MAX_DAYS} days.`
      : '1 to 365 days. Production keys are capped at 90.';
    $('expiresInDays').max = production ? String(PRODUCTION_MAX_DAYS) : '365';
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
      pill.querySelector('.step-state').textContent = states[i] === 'complete' ? ', completed' : states[i] === 'current' ? ', current step' : '';
    });
    $('wizardProgressFill').style.width = `${Math.round((wizard.currentIndex / (total - 1)) * 100)}%`;
    $('wizardProgress').setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    $('wizardProgress').setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    $('wizardBack').disabled = wizard.isFirstStep;
    $('wizardNext').textContent = wizard.isLastStep ? 'Build key request' : 'Next';
    if (wizard.isLastStep) renderSummary();
    updateLifetimeHint();
    showErrors();
  };

  // Runs a navigation action; on success the new step heading gets focus.
  function move(action, direction) {
    if (!action()) return false;
    result.hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  const focusFirstError = () => {
    const first = Object.keys(wizard.errors)[0];
    if (first) firstControl(first)?.focus();
  };

  form.addEventListener('input', (event) => {
    const { name } = event.target;
    if (!wizard.fields.has(name)) return;
    wizard.setField(name, readControl(name));
    if (name === 'environment') updateLifetimeHint();
    showErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!move(() => wizard.nextStep(), 1)) {
        showErrors();
        focusFirstError();
      }
      return;
    }
    const outcome = wizard.submit();
    if (!outcome.ok) {
      render(-1);
      focusFirstError();
      return;
    }
    render();
    output.textContent = JSON.stringify(outcome.request, null, 2);
    $('copyStatus').textContent = '';
    result.hidden = false;
    $('resultTitle').focus();
  });

  $('wizardBack').addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  $('copyRequest').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      $('copyStatus').textContent = 'Key request copied to the clipboard.';
    } catch {
      $('copyStatus').textContent = 'Copy is blocked here. Select the JSON above and copy it by hand.';
    }
  });

  $('restartWizard').addEventListener('click', () => {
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

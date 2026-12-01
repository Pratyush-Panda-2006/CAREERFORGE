/**
 * CloudPulse - Workspace launch wizard
 * Issue #4589 - NSoC '26
 * Four gated steps (workspace, cluster, alerts, review) that set up a monitored LLM
 * workspace. Every step is validated before the next one opens, and the last step
 * builds a JSON workspace manifest in the browser. Nothing is sent anywhere.
 * The class has no DOM code, so it can be tested in Node.
 */

export const REGIONS = [
  ['us-east-1', 'US East (N. Virginia)'],
  ['eu-central-1', 'EU (Frankfurt)'],
  ['ap-south-1', 'Asia Pacific (Mumbai)']
];

export const PROVIDERS = [
  ['aws', 'AWS'],
  ['gcp', 'Google Cloud'],
  ['azure', 'Azure'],
  ['self-hosted', 'Self-hosted Kubernetes']
];

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// "Acme ML Platform!" -> "acme-ml-platform". Used to suggest the workspace URL.
export function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
    .replace(/-+$/, '');
}

// Only https endpoints with a real host are accepted for the inference gateway.
export function isHttpsUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    return url.protocol === 'https:' && url.hostname.length > 0 && !url.username && !url.password;
  } catch {
    return false;
  }
}

const usd = (value) => `$${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export const LAUNCH_STEPS = [
  {
    id: 'workspace',
    title: 'Workspace',
    fields: [
      { name: 'workspaceName', label: 'Workspace name', type: 'text', required: true, minLength: 3, maxLength: 40 },
      {
        name: 'workspaceSlug', label: 'Workspace URL', type: 'text', required: true, lowercase: true, minLength: 3, maxLength: 30,
        pattern: SLUG_PATTERN, patternMessage: 'Workspace URL can only use lowercase letters, numbers and single hyphens.'
      },
      { name: 'region', label: 'Data region', type: 'select', required: true, options: REGIONS }
    ]
  },
  {
    id: 'cluster',
    title: 'Cluster',
    fields: [
      { name: 'provider', label: 'Cloud provider', type: 'radio', required: true, options: PROVIDERS },
      {
        name: 'endpointUrl', label: 'Inference endpoint', type: 'text', required: true,
        validate: (value) => (isHttpsUrl(value) ? null : 'Inference endpoint must be a full https:// URL.')
      },
      { name: 'gpuNodes', label: 'GPU nodes', type: 'number', required: true, integer: true, min: 1, max: 64, suffix: 'nodes' }
    ]
  },
  {
    id: 'alerts',
    title: 'Alerts',
    fields: [
      { name: 'latencyWarn', label: 'p95 warning latency', type: 'number', required: true, integer: true, min: 50, max: 30000, suffix: 'ms' },
      {
        name: 'latencyCritical', label: 'p95 critical latency', type: 'number', required: true, integer: true, min: 50, max: 30000, suffix: 'ms',
        validate: (value, data) => (data.latencyWarn === null || value > data.latencyWarn ? null : 'Critical latency must be higher than the warning latency.')
      },
      { name: 'monthlyBudget', label: 'Monthly budget', type: 'number', required: true, min: 50, max: 1000000, format: usd },
      {
        name: 'alertEmail', label: 'Alert email', type: 'email', required: true, maxLength: 254,
        pattern: EMAIL_PATTERN, patternMessage: 'Alert email must look like name@company.com.'
      }
    ]
  },
  { id: 'review', title: 'Review', fields: [] }
];

function normalize(field, raw) {
  const text = String(raw ?? '').trim();
  if (field.type === 'number') {
    const parsed = text === '' ? NaN : Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return field.lowercase ? text.toLowerCase() : text;
}

function checkField(field, raw, data) {
  const text = String(raw ?? '').trim();
  if (!text) return field.required ? `${field.label} is required.` : null;
  const value = normalize(field, raw);
  if (field.type === 'number') {
    if (value === null) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
    if (field.min !== undefined && value < field.min) return `${field.label} must be at least ${field.min}.`;
    if (field.max !== undefined && value > field.max) return `${field.label} must be at most ${field.max}.`;
  }
  if (field.options && !field.options.some(([key]) => key === value)) return `Choose a ${field.label.toLowerCase()}.`;
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  if (field.pattern && !field.pattern.test(value)) return field.patternMessage;
  return field.validate ? field.validate(value, data) || null : null;
}

export class SaasLaunchpadStepWizard {
  constructor({ steps = LAUNCH_STEPS, initialData = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('A wizard needs at least two steps.');
    this.steps = steps;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.initialData = { ...initialData };
    this.reset();
  }

  reset() {
    this.values = {};
    for (const name of this.fields.keys()) this.values[name] = this.initialData[name] ?? '';
    this.currentIndex = 0;
    this.furthestIndex = 0;
    this.errors = {};
    this.launched = false;
  }

  get currentStep() { return this.steps[this.currentIndex]; }
  get isFirstStep() { return this.currentIndex === 0; }
  get isLastStep() { return this.currentIndex === this.steps.length - 1; }

  setField(name, value) {
    if (!this.fields.has(name)) throw new RangeError(`Unknown field "${name}".`);
    this.values[name] = value;
    delete this.errors[name];
    this.launched = false;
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

  // Checks the step on screen and keeps its errors so the page can show them.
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

  // Earlier steps are always open. A later step opens only when every step before it passes.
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
      if (i === this.steps.length - 1) return this.launched ? 'complete' : 'upcoming';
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
          let shown = 'Not set';
          if (value !== null && value !== '') {
            const option = field.options?.find(([key]) => key === value);
            if (option) shown = option[1];
            else if (field.format) shown = field.format(value);
            else shown = field.suffix ? `${value} ${field.suffix}` : String(value);
          }
          return { name: field.name, label: field.label, value: shown };
        })
      }));
  }

  buildManifest() {
    const data = this.getFormData();
    return {
      workspace: { name: data.workspaceName, slug: data.workspaceSlug, region: data.region },
      cluster: { provider: data.provider, inferenceEndpoint: data.endpointUrl, gpuNodes: data.gpuNodes },
      alerts: {
        p95LatencyMs: { warning: data.latencyWarn, critical: data.latencyCritical },
        notify: [data.alertEmail]
      },
      budget: { monthlyUsd: data.monthlyBudget, currency: 'USD' }
    };
  }

  // Re-checks every step before building the manifest. On a failure it jumps to the first broken step.
  launch() {
    for (let i = 0; i < this.steps.length; i += 1) {
      const result = this.validateStep(i);
      if (!result.valid) {
        this.currentIndex = i;
        this.errors = result.errors;
        return { ok: false, stepIndex: i, errors: result.errors };
      }
    }
    this.launched = true;
    return { ok: true, manifest: this.buildManifest() };
  }
}

function initLaunchWizard() {
  const form = document.getElementById('launchForm');
  if (!form) return;
  const wizard = new SaasLaunchpadStepWizard();
  const $ = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const banner = $('wizardBanner');
  const bannerList = $('wizardBannerList');
  const backBtn = $('wizardBack');
  const nextBtn = $('wizardNext');
  const result = $('wizardResult');
  const output = $('manifestOutput');
  const copyStatus = $('copyStatus');
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let slugEdited = false;
  let bannerKey = '';

  const control = (name) => form.elements.namedItem(name);
  const focusable = (name) => {
    const el = control(name);
    return el instanceof RadioNodeList ? el[0] : el;
  };

  // Picks up values the browser restored into the form after a reload.
  function syncFromForm() {
    for (const name of wizard.fields.keys()) {
      const el = control(name);
      if (el && el.value !== '') wizard.setField(name, el.value);
    }
  }

  function showErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      const el = control(name);
      const list = el instanceof RadioNodeList ? [...el] : [el];
      list.forEach((input) => input?.setAttribute('aria-invalid', message ? 'true' : 'false'));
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
      link.href = `#${focusable(name)?.id || ''}`;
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

  function renderSummary() {
    $('reviewSummary').replaceChildren(...wizard.getSummary().map((group) => {
      const section = document.createElement('section');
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
      panel.classList.remove('slide-next', 'slide-prev');
      if (active && direction && !motion?.matches) {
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
    const progress = $('wizardProgress');
    $('wizardProgressFill').style.width = `${Math.round((wizard.currentIndex / (total - 1)) * 100)}%`;
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    $('stepCounter').textContent = `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`;
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Create workspace' : 'Continue';
    if (wizard.isLastStep) renderSummary();
    showErrors();
  }

  function move(action, direction) {
    if (!action()) return false;
    result.hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  form.addEventListener('input', (event) => {
    const { name, value } = event.target;
    if (!wizard.fields.has(name)) return;
    wizard.setField(name, value);
    if (name === 'workspaceSlug') slugEdited = value.trim() !== '';
    // The URL follows the name until someone types their own.
    if (name === 'workspaceName' && !slugEdited) {
      const slug = control('workspaceSlug');
      slug.value = slugify(value);
      wizard.setField('workspaceSlug', slug.value);
      $('slugPreview').textContent = slug.value || 'your-team';
    }
    if (name === 'workspaceSlug') $('slugPreview').textContent = value.trim().toLowerCase() || 'your-team';
    showErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!move(() => wizard.nextStep(), 1)) {
        showErrors();
        const first = Object.keys(wizard.errors)[0];
        if (first) focusable(first)?.focus();
      }
      return;
    }
    const outcome = wizard.launch();
    if (!outcome.ok) {
      render(-1);
      focusable(Object.keys(outcome.errors)[0])?.focus();
      return;
    }
    render();
    output.textContent = JSON.stringify(outcome.manifest, null, 2);
    copyStatus.textContent = '';
    result.hidden = false;
    result.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  $('copyManifest').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      copyStatus.textContent = 'Manifest copied to the clipboard.';
    } catch {
      copyStatus.textContent = 'Copy is blocked in this browser. Select the JSON above and copy it by hand.';
    }
  });

  $('restartWizard').addEventListener('click', () => {
    wizard.reset();
    form.reset();
    slugEdited = false;
    $('slugPreview').textContent = 'your-team';
    syncFromForm();
    result.hidden = true;
    render(-1);
    panels[0].querySelector('h2')?.focus();
  });

  syncFromForm();
  const restoredSlug = control('workspaceSlug').value.trim().toLowerCase();
  slugEdited = restoredSlug !== '' && restoredSlug !== slugify(control('workspaceName').value);
  $('slugPreview').textContent = restoredSlug || 'your-team';
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initLaunchWizard);
  else initLaunchWizard();
}

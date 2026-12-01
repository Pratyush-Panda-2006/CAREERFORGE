/**
 * VortexDEX - Trading account setup wizard
 * Five steps (wallet, margin, risk controls, alerts, review). A step has to pass its
 * checks before the next one opens. The last step builds the account settings as JSON
 * in the browser. No wallet is connected and nothing is sent anywhere.
 */

export const NETWORKS = [['arbitrum', 'Arbitrum One'], ['base', 'Base'], ['optimism', 'OP Mainnet'], ['ethereum', 'Ethereum mainnet']];

export const EXPERIENCE_LEVELS = [
  ['new', 'New to futures'],
  ['beginner', 'Less than 1 year'],
  ['intermediate', '1 to 3 years'],
  ['advanced', 'More than 3 years']
];

// Highest default leverage the wizard accepts for each experience level.
export const LEVERAGE_CAPS = { new: 5, beginner: 10, intermediate: 25, advanced: 100 };

export const MAINTENANCE_MARGIN_PCT = 0.5;

export function isEvmAddress(value) {
  return /^0x[0-9a-f]{40}$/i.test(String(value ?? '').trim());
}

// How far price can move against a fresh isolated position before it is liquidated:
// the initial margin (100 / leverage) minus the maintenance margin, in percent.
export function liquidationDistance(leverage) {
  if (!Number.isFinite(leverage) || leverage < 1) return null;
  return Math.round((100 / leverage - MAINTENANCE_MARGIN_PCT) * 100) / 100;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const optionLabel = (options, value) => options.find(([key]) => key === value)?.[1];

export const ACCOUNT_STEPS = [
  {
    id: 'wallet',
    title: 'Wallet',
    fields: [
      {
        name: 'accountLabel', label: 'Account label', type: 'text', required: true, minLength: 3, maxLength: 24,
        pattern: /^[\w .-]+$/, patternMessage: 'Account label can only use letters, numbers, spaces, dots, dashes and underscores.'
      },
      {
        name: 'walletAddress', label: 'Wallet address', type: 'text', required: true,
        check: (value) => (isEvmAddress(value) ? null : 'Wallet address must be 0x followed by 40 hex characters.')
      },
      { name: 'network', label: 'Network', type: 'select', required: true, options: NETWORKS }
    ]
  },
  {
    id: 'margin',
    title: 'Margin',
    fields: [
      { name: 'settlementAsset', label: 'Settlement asset', type: 'radio', required: true, options: [['usdc', 'USDC'], ['usdt', 'USDT']] },
      { name: 'marginMode', label: 'Margin mode', type: 'radio', required: true, options: [['isolated', 'Isolated'], ['cross', 'Cross']] },
      { name: 'experience', label: 'Futures experience', type: 'select', required: true, options: EXPERIENCE_LEVELS },
      {
        name: 'defaultLeverage', label: 'Default leverage', type: 'number', required: true, integer: true, min: 1, max: 100, suffix: 'x',
        check: (value, data) => {
          const cap = LEVERAGE_CAPS[data.experience];
          if (!cap || value <= cap) return null;
          return `With "${optionLabel(EXPERIENCE_LEVELS, data.experience)}" experience the default leverage is capped at ${cap}x.`;
        }
      }
    ]
  },
  {
    id: 'risk',
    title: 'Risk controls',
    fields: [
      {
        name: 'stopLossPct', label: 'Default stop loss', type: 'number', required: true, min: 0.1, max: 50, suffix: '%',
        check: (value, data) => {
          const distance = liquidationDistance(data.defaultLeverage);
          if (distance === null || value < distance) return null;
          return `At ${data.defaultLeverage}x a position is liquidated after about a ${distance}% move, so the stop loss has to be below that.`;
        }
      },
      { name: 'takeProfitPct', label: 'Default take profit', type: 'number', required: false, min: 0.1, max: 1000, suffix: '%' },
      { name: 'dailyLossLimit', label: 'Daily loss limit', type: 'number', required: true, integer: true, min: 10, max: 1000000, suffix: 'USD' },
      {
        name: 'riskAck', label: 'Liquidation risk', type: 'checkbox', required: true,
        requiredMessage: 'Tick the box to confirm you understand liquidation risk.'
      }
    ]
  },
  {
    id: 'alerts',
    title: 'Alerts',
    fields: [
      { name: 'sessionDays', label: 'Trading session key', type: 'radio', required: true, options: [['1', '1 day'], ['7', '7 days'], ['30', '30 days']] },
      { name: 'marginAlerts', label: 'Margin alerts', type: 'checkbox', required: false },
      {
        name: 'alertEmail', label: 'Alert email', type: 'email', required: (data) => data.marginAlerts === true,
        requiredMessage: 'Alert email is required when margin alerts are on.',
        check: (value) => (EMAIL_PATTERN.test(value) ? null : 'Alert email does not look like an email address.')
      }
    ]
  },
  { id: 'review', title: 'Review', fields: [] }
];

function readValue(field, raw) {
  if (field.type === 'checkbox') return raw === true || raw === 'true' || raw === 'on';
  const text = String(raw ?? '').trim();
  if (field.type === 'number') {
    if (text === '') return null;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  }
  return text;
}

function isBlank(field, value) {
  if (field.type === 'checkbox') return value !== true;
  return value === null || value === '';
}

// Returns the first problem with one field, or null when it is fine.
function fieldError(field, value, data) {
  const required = typeof field.required === 'function' ? field.required(data) : field.required;
  if (isBlank(field, value)) {
    if (!required) return null;
    return field.requiredMessage || `${field.label} is required.`;
  }
  if (field.type === 'number') {
    if (Number.isNaN(value)) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
    if (field.min !== undefined && value < field.min) return `${field.label} must be at least ${field.min}.`;
    if (field.max !== undefined && value > field.max) return `${field.label} must be ${field.max} or less.`;
  }
  if (field.options && !field.options.some(([key]) => key === value)) return `Pick a ${field.label.toLowerCase()} from the list.`;
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can have at most ${field.maxLength} characters.`;
  if (field.pattern && !field.pattern.test(value)) return field.patternMessage;
  return field.check ? field.check(value, data) : null;
}

export class CryptoExchangeProStepWizard {
  constructor({ steps = ACCOUNT_STEPS, defaults = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('The wizard needs at least two steps.');
    this.steps = steps;
    this.fields = new Map();
    steps.forEach((step) => step.fields.forEach((field) => this.fields.set(field.name, field)));
    this.defaults = { ...defaults };
    this.reset();
  }

  reset() {
    this.values = {};
    for (const [name, field] of this.fields) {
      this.values[name] = name in this.defaults ? this.defaults[name] : field.type === 'checkbox' ? false : '';
    }
    this.currentIndex = 0;
    this.visitedIndex = 0;
    this.errors = {};
    this.finished = false;
  }

  get currentStep() { return this.steps[this.currentIndex]; }
  get isFirstStep() { return this.currentIndex === 0; }
  get isLastStep() { return this.currentIndex === this.steps.length - 1; }

  setField(name, value) {
    if (!this.fields.has(name)) throw new RangeError(`There is no field called "${name}".`);
    this.values[name] = value;
    delete this.errors[name];
    this.finished = false;
  }

  // Parsed values: numbers as numbers (null when empty), checkboxes as booleans.
  getFormData() {
    const data = {};
    for (const [name, field] of this.fields) data[name] = readValue(field, this.values[name]);
    return data;
  }

  checkStep(index) {
    const data = this.getFormData();
    const errors = {};
    for (const field of this.steps[index]?.fields ?? []) {
      const message = fieldError(field, data[field.name], data);
      if (message) errors[field.name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the step on screen and keeps its errors for the UI.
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

  // Earlier steps are always open. A later step opens only if every step before it passes.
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
    this.visitedIndex = Math.max(this.visitedIndex, index);
    this.errors = {};
    return true;
  }

  getStepStates() {
    const last = this.steps.length - 1;
    return this.steps.map((step, i) => {
      if (i === this.currentIndex) return 'current';
      if (i === last) return this.finished ? 'complete' : 'upcoming';
      return i < this.visitedIndex && this.checkStep(i).valid ? 'complete' : 'upcoming';
    });
  }

  displayValue(field, value) {
    if (field.type === 'checkbox') return value ? 'Yes' : 'No';
    if (value === null || value === '') return 'Not set';
    const option = field.options && optionLabel(field.options, value);
    if (option) return option;
    return field.suffix ? `${value}${field.suffix === 'x' || field.suffix === '%' ? '' : ' '}${field.suffix}` : String(value);
  }

  getSummary() {
    const data = this.getFormData();
    return this.steps
      .map((step, index) => ({
        index,
        id: step.id,
        title: step.title,
        items: step.fields.map((field) => ({ name: field.name, label: field.label, value: this.displayValue(field, data[field.name]) }))
      }))
      .filter((group) => group.items.length > 0);
  }

  buildSettings() {
    const data = this.getFormData();
    return {
      account: { label: data.accountLabel, wallet: data.walletAddress, network: data.network },
      margin: {
        settlementAsset: data.settlementAsset.toUpperCase(),
        mode: data.marginMode,
        defaultLeverage: data.defaultLeverage,
        leverageCap: LEVERAGE_CAPS[data.experience] ?? null
      },
      risk: {
        stopLossPct: data.stopLossPct,
        takeProfitPct: data.takeProfitPct,
        liquidationDistancePct: liquidationDistance(data.defaultLeverage),
        dailyLossLimitUsd: data.dailyLossLimit
      },
      alerts: {
        sessionKeyDays: Number(data.sessionDays),
        marginAlerts: data.marginAlerts,
        email: data.marginAlerts ? data.alertEmail : null
      }
    };
  }

  // Runs every check again (values may have changed through Edit) and stops at the first broken step.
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
    return { ok: true, settings: this.buildSettings() };
  }
}

function initWizardPage() {
  const form = document.getElementById('setupForm');
  if (!form) return;
  const wizard = new CryptoExchangeProStepWizard();
  const $ = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.step-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const progress = $('stepProgress');
  const banner = $('stepBanner');
  const bannerList = $('stepBannerList');
  const backBtn = $('backBtn');
  const nextBtn = $('nextBtn');
  const resultCard = $('resultCard');
  const output = $('settingsOutput');
  const copyStatus = $('copyStatus');
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let shownBanner = '';

  const control = (name) => form.elements.namedItem(name);
  const firstControl = (name) => {
    const el = control(name);
    return el instanceof RadioNodeList ? el[0] : el;
  };
  const readControl = (el) => (el.type === 'checkbox' ? el.checked : el.value);

  // Browsers can restore form values on reload, so the wizard starts from what is on screen.
  function pullFromForm() {
    for (const name of wizard.fields.keys()) {
      const el = control(name);
      if (!el) continue;
      if (el instanceof RadioNodeList) wizard.setField(name, el.value);
      else wizard.setField(name, readControl(el));
    }
  }

  function showErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name] || '';
      const el = control(name);
      (el instanceof RadioNodeList ? [...el] : [el]).forEach((item) => item?.setAttribute('aria-invalid', String(Boolean(message))));
      const slot = $(`${name}Error`);
      if (slot) {
        slot.textContent = message;
        slot.hidden = !message;
      }
    }
    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    if (key === shownBanner) return;
    shownBanner = key;
    bannerList.replaceChildren(...entries.map(([name, message]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${firstControl(name)?.id || ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        firstControl(name)?.focus();
      });
      item.append(link);
      return item;
    }));
    banner.hidden = entries.length === 0;
  }

  function updateHints() {
    const data = wizard.getFormData();
    const cap = LEVERAGE_CAPS[data.experience];
    $('leverageHint').textContent = cap
      ? `Whole number from 1 to ${cap} for your experience level.`
      : 'Whole number from 1 to 100. The cap depends on your experience.';
    const distance = Number.isInteger(data.defaultLeverage) && data.defaultLeverage >= 1 && data.defaultLeverage <= 100
      ? liquidationDistance(data.defaultLeverage)
      : null;
    $('stopLossHint').textContent = distance === null
      ? 'Percent move against the entry price. Set the default leverage first to see the liquidation distance.'
      : `At ${data.defaultLeverage}x a fresh isolated position is liquidated after about a ${distance}% move, so keep the stop loss below that.`;
    $('alertEmailField').classList.toggle('is-optional', !data.marginAlerts);
    $('alertEmailTag').textContent = data.marginAlerts ? '(required)' : '(optional)';
  }

  function renderReview() {
    $('reviewList').replaceChildren(...wizard.getSummary().map((group) => {
      const box = document.createElement('section');
      box.className = 'review-group';
      box.setAttribute('aria-label', group.title);
      const head = document.createElement('div');
      head.className = 'review-head';
      const title = document.createElement('h3');
      title.textContent = group.title;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'link-btn';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit ${group.title.toLowerCase()}`);
      edit.addEventListener('click', () => move(() => wizard.goToStep(group.index), -1));
      head.append(title, edit);
      const list = document.createElement('dl');
      group.items.forEach((item) => {
        const term = document.createElement('dt');
        term.textContent = item.label;
        const value = document.createElement('dd');
        value.textContent = item.value;
        list.append(term, value);
      });
      box.append(head, list);
      return box;
    }));
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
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
    pills.forEach((pill, i) => {
      pill.dataset.state = states[i];
      pill.disabled = !wizard.canOpen(i);
      if (states[i] === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      pill.querySelector('.pill-state').textContent = states[i] === 'complete' ? ' (done)' : states[i] === 'current' ? ' (current step)' : '';
    });
    progress.style.setProperty('--progress', `${(wizard.currentIndex / (total - 1)) * 100}%`);
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}, ${wizard.currentStep.title}`);
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Create settings' : 'Next';
    if (wizard.isLastStep) renderReview();
    updateHints();
    showErrors();
  }

  function move(action, direction) {
    if (!action()) return false;
    resultCard.hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  form.addEventListener('input', (event) => {
    const el = event.target;
    if (!wizard.fields.has(el.name)) return;
    wizard.setField(el.name, readControl(el));
    if (el.name === 'walletAddress') el.value = el.value.trim();
    updateHints();
    showErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!move(() => wizard.nextStep(), 1)) {
        showErrors();
        const first = Object.keys(wizard.errors)[0];
        if (first) firstControl(first)?.focus();
      }
      return;
    }
    const outcome = wizard.submit();
    if (!outcome.ok) {
      render(-1);
      firstControl(Object.keys(outcome.errors)[0])?.focus();
      return;
    }
    render();
    output.textContent = JSON.stringify(outcome.settings, null, 2);
    copyStatus.textContent = '';
    resultCard.hidden = false;
    resultCard.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  $('copyBtn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      copyStatus.textContent = 'Settings copied.';
    } catch {
      copyStatus.textContent = 'The clipboard is blocked here. Select the JSON and copy it by hand.';
    }
  });

  $('restartBtn').addEventListener('click', () => {
    form.reset();
    wizard.reset();
    pullFromForm();
    resultCard.hidden = true;
    render(-1);
    panels[0].querySelector('h2')?.focus();
  });

  pullFromForm();
  wizard.errors = {};
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWizardPage);
  else initWizardPage();
}

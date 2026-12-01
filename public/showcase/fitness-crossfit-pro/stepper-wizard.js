/**
 * PULSE-WOD // Fitness CrossFit Pro — Multi-Step WOD Builder Wizard
 * Four sequential steps (Athlete & WOD, Intervals & Load, Biometrics & Targets, Review)
 * with per-step validation gates, dynamic step indicator states, and aggregated summary generation.
 */

export const MODALITIES = {
  amrap: { label: 'AMRAP (As Many Rounds As Possible)', baseMet: 9.5 },
  emom: { label: 'EMOM (Every Minute on the Minute)', baseMet: 8.5 },
  tabata: { label: 'Tabata Sprint Intervals', baseMet: 11.0 },
  fortime: { label: 'For Time Chipper', baseMet: 10.0 },
};

export const DIVISIONS = {
  scaled: { label: 'Scaled', metFactor: 0.85, maxDurationMin: 45 },
  rx: { label: 'Rx (Standard)', metFactor: 1.0, maxDurationMin: 60 },
  rx_plus: { label: 'Rx+ (Competitive)', metFactor: 1.15, maxDurationMin: 60 },
};

export const HR_ZONES = {
  zone2: { label: 'Zone 2 — Aerobic Base (60–70% HRmax)', metFactor: 0.8 },
  zone3: { label: 'Zone 3 — Tempo Threshold (70–80% HRmax)', metFactor: 0.95 },
  zone4: { label: 'Zone 4 — Anaerobic Power (80–90% HRmax)', metFactor: 1.05 },
  zone5: { label: 'Zone 5 — Max Effort Redline (90–100% HRmax)', metFactor: 1.18 },
};

export const WOD_STEPS = [
  { id: 'wod', title: 'Athlete & WOD', fields: ['wodName', 'modality', 'division'] },
  { id: 'intervals', title: 'Intervals & Load', fields: ['durationMin', 'workSec', 'restSec'] },
  { id: 'targets', title: 'Biometrics & Targets', fields: ['bodyWeightKg', 'hrZone', 'coachNotes'] },
  { id: 'review', title: 'Review & Summary', fields: [] },
];

const FIELD_LABELS = {
  wodName: 'WOD Title',
  modality: 'Training Modality',
  division: 'Competition Division',
  durationMin: 'Time Cap / Duration (min)',
  workSec: 'Work Interval (sec)',
  restSec: 'Rest Interval (sec)',
  bodyWeightKg: 'Athlete Weight (kg)',
  hrZone: 'Target Heart-Rate Zone',
  coachNotes: 'Coaching Cues',
};

const NUMBER_FIELDS = new Set(['durationMin', 'workSec', 'restSec', 'bodyWeightKg']);
const WOD_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]*$/;

const isBlank = (value) => String(value ?? '').trim() === '';

function normalizeField(name, raw) {
  if (NUMBER_FIELDS.has(name)) {
    if (isBlank(raw)) return null;
    const num = Number(String(raw).trim());
    return Number.isFinite(num) ? num : Number.NaN;
  }
  return String(raw ?? '').trim();
}

function numberError(label, value, min, max, { integer = true } = {}) {
  if (Number.isNaN(value)) return `${label} must be a valid number.`;
  if (integer && !Number.isInteger(value)) return `${label} must be a whole number.`;
  if (value < min) return `${label} must be at least ${min}.`;
  if (value > max) return `${label} must be at most ${max}.`;
  return null;
}

export function checkField(name, data) {
  const value = data[name];
  const label = FIELD_LABELS[name] || name;

  switch (name) {
    case 'wodName':
      if (!value) return 'WOD Title is required.';
      if (value.length < 3 || value.length > 40) return 'WOD Title must be between 3 and 40 characters.';
      if (!WOD_NAME_PATTERN.test(value)) {
        return 'WOD Title must start with a letter or number and contain only letters, numbers, spaces, dashes, or underscores.';
      }
      return null;

    case 'modality':
      return MODALITIES[value] ? null : 'Select a training modality.';

    case 'division':
      return DIVISIONS[value] ? null : 'Select a competition division.';

    case 'durationMin': {
      if (value === null) return 'Time Cap / Duration is required.';
      const err = numberError(label, value, 4, 60);
      if (err) return err;
      const division = DIVISIONS[data.division];
      if (division && value > division.maxDurationMin) {
        return `${division.label} division workouts are capped at ${division.maxDurationMin} minutes.`;
      }
      if (data.modality === 'tabata' && value > 24) {
        return 'Tabata sprint blocks cannot exceed 24 minutes.';
      }
      return null;
    }

    case 'workSec': {
      if (value === null) return 'Work Interval is required.';
      const err = numberError(label, value, 15, 180);
      if (err) return err;
      if (data.modality === 'emom' && value > 55) {
        return 'EMOM work intervals must be 55 seconds or less to allow minute transitions.';
      }
      if (data.modality === 'tabata' && (value < 20 || value > 40)) {
        return 'Tabata work intervals must be between 20 and 40 seconds.';
      }
      return null;
    }

    case 'restSec': {
      if (value === null) return 'Rest Interval is required.';
      const err = numberError(label, value, 0, 120);
      if (err) return err;
      if (data.modality === 'tabata' && value < 10) {
        return 'Tabata intervals require at least 10 seconds of recovery.';
      }
      if (data.modality === 'emom' && Number.isInteger(data.workSec) && data.workSec + value > 60) {
        return 'In EMOM format, Work + Rest cannot exceed 60 seconds per minute.';
      }
      return null;
    }

    case 'bodyWeightKg': {
      if (value === null) return 'Athlete Weight is required.';
      return numberError(label, value, 35, 200, { integer: false });
    }

    case 'hrZone':
      if (!HR_ZONES[value]) return 'Select a target heart-rate zone.';
      if (data.modality === 'tabata' && value === 'zone2') {
        return 'Tabata sprint intervals require Zone 3 or higher intensity.';
      }
      return null;

    case 'coachNotes':
      if (value && value.length > 120) return 'Coaching Cues must be 120 characters or fewer.';
      return null;

    default:
      return null;
  }
}

export function estimateWorkoutMetrics(data) {
  const modality = MODALITIES[data.modality] ?? MODALITIES.amrap;
  const division = DIVISIONS[data.division] ?? DIVISIONS.rx;
  const zone = HR_ZONES[data.hrZone] ?? HR_ZONES.zone4;

  const effectiveMet = Number((modality.baseMet * division.metFactor * zone.metFactor).toFixed(2));
  const cycleSec = (data.workSec || 0) + (data.restSec || 0);
  const workRatio = cycleSec > 0 ? data.workSec / cycleSec : 1;
  const estimatedRounds = cycleSec > 0 ? Math.max(1, Math.floor((data.durationMin * 60) / cycleSec)) : data.durationMin;
  const activeMinutes = Number((data.durationMin * (0.45 + 0.55 * workRatio)).toFixed(1));
  const estimatedCalories = Math.round((effectiveMet * 3.5 * data.bodyWeightKg * activeMinutes) / 200);

  return {
    effectiveMet,
    estimatedRounds,
    activeMinutes,
    estimatedCalories,
    workToRestLabel: data.restSec > 0 ? `${data.workSec}s : ${data.restSec}s` : `${data.workSec}s continuous`,
  };
}

export class FitnessCrossfitProStepWizard {
  constructor({ steps = WOD_STEPS, initial = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) {
      throw new TypeError('FitnessCrossfitProStepWizard requires at least two steps.');
    }
    this.steps = steps;
    this.fieldNames = steps.flatMap((step) => step.fields);
    this.initial = { ...initial };
    this.reset();
  }

  reset() {
    this.raw = Object.fromEntries(this.fieldNames.map((name) => [name, this.initial[name] ?? '']));
    this.index = 0;
    this.reached = 0;
    this.errors = {};
    this.finished = false;
  }

  get step() {
    return this.steps[this.index];
  }

  get isFirst() {
    return this.index === 0;
  }

  get isLast() {
    return this.index === this.steps.length - 1;
  }

  set(name, value) {
    if (!this.fieldNames.includes(name)) {
      throw new RangeError(`Unknown field "${name}"`);
    }
    this.raw[name] = value;
    delete this.errors[name];
    this.finished = false;
  }

  getFormData() {
    return Object.fromEntries(
      this.fieldNames.map((name) => [name, normalizeField(name, this.raw[name])])
    );
  }

  validateStep(stepIndex) {
    const step = this.steps[stepIndex];
    if (!step) return { valid: false, errors: {} };
    const data = this.getFormData();
    const errors = {};
    for (const name of step.fields) {
      const message = checkField(name, data);
      if (message) errors[name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  validateCurrentStep() {
    const result = this.validateStep(this.index);
    this.errors = result.errors;
    return result;
  }

  nextStep() {
    if (this.isLast) return false;
    const { valid } = this.validateCurrentStep();
    if (!valid) return false;
    this.index += 1;
    this.reached = Math.max(this.reached, this.index);
    this.errors = {};
    return true;
  }

  previousStep() {
    if (this.isFirst) return false;
    this.index -= 1;
    this.errors = {};
    return true;
  }

  canReach(targetIndex) {
    if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= this.steps.length) {
      return false;
    }
    if (targetIndex < this.index) {
      return true;
    }
    for (let i = 0; i < targetIndex; i += 1) {
      if (!this.validateStep(i).valid) {
        return false;
      }
    }
    return true;
  }

  goToStep(targetIndex) {
    if (targetIndex === this.index || !this.canReach(targetIndex)) return false;
    this.index = targetIndex;
    this.reached = Math.max(this.reached, targetIndex);
    this.errors = {};
    return true;
  }

  getStepStates() {
    return this.steps.map((_, i) => {
      if (this.finished && i === this.steps.length - 1) return 'done';
      if (i === this.index) return 'current';
      if (i === this.steps.length - 1) return 'todo';
      return i < this.reached && this.validateStep(i).valid ? 'done' : 'todo';
    });
  }

  getSummary() {
    const data = this.getFormData();
    const formatters = {
      modality: (v) => MODALITIES[v]?.label,
      division: (v) => DIVISIONS[v]?.label,
      hrZone: (v) => HR_ZONES[v]?.label,
      durationMin: (v) => (Number.isFinite(v) ? `${v} min` : null),
      workSec: (v) => (Number.isFinite(v) ? `${v} sec` : null),
      restSec: (v) => (Number.isFinite(v) ? `${v} sec` : null),
      bodyWeightKg: (v) => (Number.isFinite(v) ? `${v} kg` : null),
      coachNotes: (v) => (v ? v : 'None specified'),
    };

    return this.steps
      .map((step, index) => ({
        index,
        id: step.id,
        title: step.title,
        items: step.fields.map((name) => {
          const val = data[name];
          const formatted = formatters[name] ? formatters[name](val) : val;
          return {
            name,
            label: FIELD_LABELS[name] || name,
            value: formatted === null || formatted === undefined || formatted === '' ? 'Not set' : String(formatted),
          };
        }),
      }))
      .filter((group) => group.items.length > 0);
  }

  finish() {
    for (let i = 0; i < this.steps.length; i += 1) {
      const result = this.validateStep(i);
      if (!result.valid) {
        this.index = i;
        this.errors = result.errors;
        return { ok: false, stepIndex: i, errors: result.errors };
      }
    }

    const data = this.getFormData();
    const metrics = estimateWorkoutMetrics(data);
    this.finished = true;

    const spec = {
      title: data.wodName,
      modality: data.modality,
      division: data.division,
      schedule: {
        durationMin: data.durationMin,
        workSec: data.workSec,
        restSec: data.restSec,
        estimatedRounds: metrics.estimatedRounds,
      },
      athlete: {
        bodyWeightKg: data.bodyWeightKg,
        targetHrZone: data.hrZone,
      },
      projections: {
        effectiveMet: metrics.effectiveMet,
        activeMinutes: metrics.activeMinutes,
        estimatedCalories: metrics.estimatedCalories,
      },
      coachNotes: data.coachNotes || null,
    };

    return { ok: true, metrics, spec };
  }
}

function initWizardUI() {
  const form = document.getElementById('wodWizardForm');
  if (!form) return;

  const wizard = new FitnessCrossfitProStepWizard();
  const byId = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const errorBanner = byId('validationBanner');
  const errorList = byId('validationList');
  const backBtn = byId('backBtn');
  const nextBtn = byId('nextBtn');
  const resultCard = byId('wodResultCard');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let lastErrorKey = '';

  const getControl = (name) => form.elements.namedItem(name);

  const getFocusable = (name) => {
    const el = getControl(name);
    if (typeof RadioNodeList !== 'undefined' && el instanceof RadioNodeList) {
      return [...el].find((radio) => radio.checked) ?? el[0];
    }
    return el;
  };

  function syncFromDom() {
    for (const name of wizard.fieldNames) {
      const el = getControl(name);
      if (el) wizard.set(name, el.value);
    }
  }

  function renderValidation() {
    for (const name of wizard.fieldNames) {
      const msg = wizard.errors[name];
      const el = getControl(name);
      const controls = typeof RadioNodeList !== 'undefined' && el instanceof RadioNodeList ? [...el] : [el];
      controls.forEach((ctrl) => ctrl?.setAttribute('aria-invalid', msg ? 'true' : 'false'));
      const slot = byId(`${name}Error`);
      if (slot) {
        slot.textContent = msg || '';
        slot.hidden = !msg;
      }
    }

    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    if (key === lastErrorKey) return;
    lastErrorKey = key;

    errorList.replaceChildren(
      ...entries.map(([name, message]) => {
        const li = document.createElement('li');
        const link = document.createElement('a');
        link.href = `#${getFocusable(name)?.id ?? ''}`;
        link.textContent = message;
        link.addEventListener('click', (event) => {
          event.preventDefault();
          getFocusable(name)?.focus();
        });
        li.append(link);
        return li;
      })
    );
    errorBanner.hidden = entries.length === 0;
  }

  function updateIntervalHint() {
    const { durationMin, workSec, restSec } = wizard.getFormData();
    const hint = byId('intervalPreviewHint');
    if (!hint) return;
    if (Number.isInteger(durationMin) && Number.isInteger(workSec) && Number.isInteger(restSec) && workSec + restSec > 0) {
      const rounds = Math.max(1, Math.floor((durationMin * 60) / (workSec + restSec)));
      hint.textContent = `Estimated structure: ${rounds} round${rounds === 1 ? '' : 's'} at ${workSec}s work / ${restSec}s rest.`;
    } else {
      hint.textContent = 'Enter duration, work, and rest intervals to preview total rounds.';
    }
  }

  function renderReviewSummary() {
    const reviewContainer = byId('reviewSummary');
    const metricsBar = byId('reviewProjection');
    const groups = wizard.getSummary();

    reviewContainer.replaceChildren(
      ...groups.map((group) => {
        const card = document.createElement('div');
        card.className = 'summary-group';

        const head = document.createElement('div');
        head.className = 'summary-head';
        const heading = document.createElement('h3');
        heading.textContent = group.title;

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-link';
        editBtn.textContent = 'Edit';
        editBtn.setAttribute('aria-label', `Edit ${group.title}`);
        editBtn.addEventListener('click', () => navigate(() => wizard.goToStep(group.index), -1));

        head.append(heading, editBtn);

        const dl = document.createElement('dl');
        for (const item of group.items) {
          const dt = document.createElement('dt');
          dt.textContent = item.label;
          const dd = document.createElement('dd');
          dd.textContent = item.value;
          dl.append(dt, dd);
        }

        card.append(head, dl);
        return card;
      })
    );

    if (metricsBar) {
      const data = wizard.getFormData();
      const allValid = wizard.steps.slice(0, -1).every((_, idx) => wizard.validateStep(idx).valid);
      if (allValid) {
        const m = estimateWorkoutMetrics(data);
        metricsBar.textContent = `Projected Burn: ~${m.estimatedCalories} kcal • Effective MET: ${m.effectiveMet} • ${m.estimatedRounds} Rounds (${m.workToRestLabel})`;
      } else {
        metricsBar.textContent = 'Complete previous steps to preview calorie projection.';
      }
    }
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;

    panels.forEach((panel, i) => {
      const isCurrent = i === wizard.index;
      panel.hidden = !isCurrent;
      panel.classList.remove('slide-in-forward', 'slide-in-back');
      if (isCurrent && direction !== 0 && !reducedMotion?.matches) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'slide-in-forward' : 'slide-in-back');
      }
    });

    pills.forEach((pill, i) => {
      const state = states[i];
      pill.dataset.state = state;
      pill.disabled = !wizard.canReach(i);
      if (state === 'current') {
        pill.setAttribute('aria-current', 'step');
      } else {
        pill.removeAttribute('aria-current');
      }
      const srState = pill.querySelector('.step-state');
      if (srState) {
        srState.textContent = state === 'done' ? ', completed' : state === 'current' ? ', current step' : '';
      }
    });

    const pct = Math.round((wizard.index / (total - 1)) * 100);
    byId('progressFill').style.width = `${pct}%`;

    const progressBar = byId('progressBar');
    progressBar.setAttribute('aria-valuenow', String(wizard.index + 1));
    progressBar.setAttribute('aria-valuetext', `Step ${wizard.index + 1} of ${total}: ${wizard.step.title}`);

    backBtn.disabled = wizard.isFirst;
    nextBtn.textContent = wizard.isLast ? 'Generate WOD Plan' : 'Next Step';

    if (wizard.isLast) {
      renderReviewSummary();
    }
    updateIntervalHint();
    renderValidation();
  }

  function navigate(action, direction) {
    if (!action()) return false;
    resultCard.hidden = true;
    render(direction);
    panels[wizard.index]?.querySelector('h2')?.focus();
    return true;
  }

  form.addEventListener('input', (event) => {
    const target = event.target;
    if (!target || !wizard.fieldNames.includes(target.name)) return;
    wizard.set(target.name, target.value);
    if (target.name === 'modality') {
      if (target.value === 'tabata') {
        if (isBlank(getControl('workSec').value)) {
          getControl('workSec').value = '20';
          wizard.set('workSec', '20');
        }
        if (isBlank(getControl('restSec').value)) {
          getControl('restSec').value = '10';
          wizard.set('restSec', '10');
        }
      }
    }
    updateIntervalHint();
    renderValidation();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLast) {
      if (!navigate(() => wizard.nextStep(), 1)) {
        renderValidation();
        const firstInvalid = Object.keys(wizard.errors)[0];
        getFocusable(firstInvalid)?.focus();
      }
      return;
    }

    const outcome = wizard.finish();
    if (!outcome.ok) {
      render(-1);
      const firstInvalid = Object.keys(outcome.errors)[0];
      getFocusable(firstInvalid)?.focus();
      return;
    }

    render();
    byId('resultCalories').textContent = `${outcome.metrics.estimatedCalories} kcal`;
    byId('resultMet').textContent = String(outcome.metrics.effectiveMet);
    byId('resultRounds').textContent = String(outcome.metrics.estimatedRounds);
    byId('specOutput').textContent = JSON.stringify(outcome.spec, null, 2);
    byId('copyStatus').textContent = '';
    resultCard.hidden = false;
    resultCard.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => navigate(() => wizard.previousStep(), -1));

  pills.forEach((pill, i) => {
    pill.addEventListener('click', () => {
      navigate(() => wizard.goToStep(i), i > wizard.index ? 1 : -1);
    });
  });

  byId('copySpecBtn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(byId('specOutput').textContent);
      byId('copyStatus').textContent = 'WOD JSON specification copied to clipboard.';
    } catch {
      byId('copyStatus').textContent = 'Clipboard access unavailable. Select and copy the JSON manually.';
    }
  });

  byId('restartBtn')?.addEventListener('click', () => {
    wizard.reset();
    form.reset();
    syncFromDom();
    wizard.errors = {};
    resultCard.hidden = true;
    render(-1);
    panels[0]?.querySelector('h2')?.focus();
  });

  syncFromDom();
  wizard.errors = {};
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWizardUI);
  } else {
    initWizardUI();
  }
}

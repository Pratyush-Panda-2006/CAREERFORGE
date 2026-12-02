/**
 * PAWS & HAVEN // Pet Adoption Haven — Multi-Step Form Wizard & Interactive Stepper
 * Self-contained modular state machine, per-step validation gates, and DOM controller.
 */

export const APPLICATION_TYPES = {
  adoption: { label: 'Direct Adoption', maxAloneHours: 10 },
  foster_to_adopt: { label: 'Foster-to-Adopt (14-Day Trial)', maxAloneHours: 9 },
  temporary_foster: { label: 'Temporary Foster', maxAloneHours: 6 },
};

export const HOUSING_TYPES = {
  fenced_house: { label: 'Single-Family House (Fenced Yard)', hasYard: true, maxExistingPets: 10 },
  house_no_yard: { label: 'House (No Fenced Yard)', hasYard: false, maxExistingPets: 10 },
  apartment: { label: 'Apartment or Condo', hasYard: false, maxExistingPets: 3 },
  rural_acreage: { label: 'Rural Property / Acreage', hasYard: true, maxExistingPets: 10 },
};

export const CHILD_PRESENCE = {
  none: { label: 'No children in household' },
  young: { label: 'Young children (under age 8)' },
  older: { label: 'Older children (ages 8+)' },
};

export const SPECIES_OPTIONS = {
  dog: { label: 'Dog / Puppy', baseCareDemand: 2 },
  cat: { label: 'Cat / Kitten', baseCareDemand: 1 },
  bonded_pair: { label: 'Bonded Pair (2 Pets)', baseCareDemand: 2 },
  small_mammal: { label: 'Small Mammal / Rabbit', baseCareDemand: 1 },
};

export const ACTIVITY_LEVELS = {
  relaxed: { label: 'Relaxed — Short strolls & indoor lounging', rank: 0 },
  moderate: { label: 'Moderate — Daily 45-min walks & play', rank: 1 },
  active: { label: 'Active — Trail runs, hikes & enrichment', rank: 2 },
};

export const ADOPTION_STEPS = [
  { id: 'applicant', title: 'Applicant & Intent', fields: ['applicantName', 'applicantEmail', 'applicationType'] },
  { id: 'household', title: 'Home & Household', fields: ['housingType', 'householdSize', 'hasChildren', 'existingPets'] },
  { id: 'petFit', title: 'Pet Care & Fit', fields: ['preferredSpecies', 'activityLevel', 'dailyAloneHours', 'vetReference'] },
  { id: 'review', title: 'Review & Submit', fields: [] },
];

export const FIELD_LABELS = {
  applicantName: 'Full Name',
  applicantEmail: 'Contact Email',
  applicationType: 'Application Pathway',
  housingType: 'Residence & Yard Access',
  householdSize: 'Household Residents',
  hasChildren: 'Children in Household',
  existingPets: 'Current Companion Pets',
  preferredSpecies: 'Preferred Companion',
  activityLevel: 'Household Activity Rhythm',
  dailyAloneHours: 'Expected Daily Hours Alone',
  vetReference: 'Veterinary or Personal Reference',
};

const NUMBER_FIELDS = new Set(['householdSize', 'existingPets', 'dailyAloneHours']);
const NAME_PATTERN = /^[A-Za-z][A-Za-z .'-]*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const isBlank = (value) => String(value ?? '').trim() === '';

function normalizeField(name, raw) {
  if (NUMBER_FIELDS.has(name)) {
    if (isBlank(raw)) return null;
    const num = Number(String(raw).trim());
    return Number.isFinite(num) ? num : Number.NaN;
  }
  return String(raw ?? '').trim();
}

function numberError(label, value, min, max) {
  if (Number.isNaN(value)) return `${label} must be a valid number.`;
  if (!Number.isInteger(value)) return `${label} must be a whole number.`;
  if (value < min) return `${label} must be at least ${min}.`;
  if (value > max) return `${label} must be at most ${max}.`;
  return null;
}

export function checkField(name, data) {
  const value = data[name];
  const label = FIELD_LABELS[name] || name;

  switch (name) {
    case 'applicantName':
      if (!value) return 'Full Name is required.';
      if (value.length < 2 || value.length > 60) return 'Full Name must be between 2 and 60 characters.';
      if (!NAME_PATTERN.test(value)) {
        return 'Full Name must start with a letter and contain only letters, spaces, periods, hyphens, or apostrophes.';
      }
      return null;

    case 'applicantEmail':
      if (!value) return 'Contact Email is required.';
      if (value.length > 100) return 'Contact Email must be 100 characters or fewer.';
      if (!EMAIL_PATTERN.test(value)) return 'Enter a valid email address (e.g. name@example.org).';
      return null;

    case 'applicationType':
      return APPLICATION_TYPES[value] ? null : 'Select an application pathway.';

    case 'housingType':
      return HOUSING_TYPES[value] ? null : 'Select a residence and yard type.';

    case 'householdSize':
      if (value === null) return 'Household Residents count is required.';
      return numberError(label, value, 1, 12);

    case 'hasChildren':
      return CHILD_PRESENCE[value] ? null : 'Select household child status.';

    case 'existingPets': {
      if (value === null) return 'Current Companion Pets count is required.';
      const err = numberError(label, value, 0, 10);
      if (err) return err;
      const housing = HOUSING_TYPES[data.housingType];
      if (housing && value > housing.maxExistingPets) {
        return `Apartment homes are limited to at most ${housing.maxExistingPets} existing pets in this intake workflow.`;
      }
      return null;
    }

    case 'preferredSpecies':
      return SPECIES_OPTIONS[value] ? null : 'Select a preferred companion species.';

    case 'activityLevel':
      return ACTIVITY_LEVELS[value] ? null : 'Select a household activity rhythm.';

    case 'dailyAloneHours': {
      if (value === null) return 'Expected Daily Hours Alone is required.';
      const err = numberError(label, value, 0, 14);
      if (err) return err;
      if (data.applicationType === 'temporary_foster' && value > 6) {
        return 'Temporary foster placements require 6 or fewer unsupervised hours per day.';
      }
      if (data.preferredSpecies === 'dog' && data.housingType === 'apartment' && value > 8) {
        return 'Apartment dog adoptions require 8 or fewer daily hours alone.';
      }
      return null;
    }

    case 'vetReference':
      if (value && value.length > 120) return 'Veterinary or Personal Reference must be 120 characters or fewer.';
      return null;

    default:
      return null;
  }
}

export function computeAdoptionReadiness(data) {
  const housing = HOUSING_TYPES[data.housingType] ?? HOUSING_TYPES.apartment;
  const activity = ACTIVITY_LEVELS[data.activityLevel] ?? ACTIVITY_LEVELS.moderate;
  const aloneHours = Number.isFinite(data.dailyAloneHours) ? data.dailyAloneHours : 6;
  const existingPets = Number.isFinite(data.existingPets) ? data.existingPets : 0;

  let score = 60;
  if (housing.hasYard) score += 12;
  if (aloneHours <= 4) score += 16;
  else if (aloneHours <= 6) score += 10;
  else if (aloneHours <= 8) score += 4;
  else score -= 6;

  if (activity.rank >= 1) score += 6;
  if (existingPets === 0) score += 4;
  else if (existingPets >= 3) score -= 4;
  if (data.vetReference) score += 2;

  const readinessScore = Math.max(0, Math.min(100, score));
  const placementTier =
    readinessScore >= 85 ? 'Priority Match' : readinessScore >= 70 ? 'Strong Fit' : 'Guided Review';

  const advisories = [];
  if (data.preferredSpecies === 'dog' && !housing.hasYard) {
    advisories.push('No fenced yard: plan structured leash walks and enrichment breaks.');
  }
  if (data.hasChildren === 'young') {
    advisories.push('Young children at home: prioritize gentle, kid-tested temperaments.');
  }
  if (data.preferredSpecies === 'bonded_pair') {
    advisories.push('Bonded pair placement: prepare dual feeding and resting zones.');
  }

  return {
    readinessScore,
    placementTier,
    careWindowLabel: `${aloneHours}h / day alone`,
    advisories,
  };
}

export class PetAdoptionHavenStepWizard {
  constructor({ steps = ADOPTION_STEPS, initial = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) {
      throw new TypeError('PetAdoptionHavenStepWizard requires at least two steps.');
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
      applicationType: (v) => APPLICATION_TYPES[v]?.label,
      housingType: (v) => HOUSING_TYPES[v]?.label,
      hasChildren: (v) => CHILD_PRESENCE[v]?.label,
      preferredSpecies: (v) => SPECIES_OPTIONS[v]?.label,
      activityLevel: (v) => ACTIVITY_LEVELS[v]?.label,
      householdSize: (v) => (Number.isFinite(v) ? `${v} resident${v === 1 ? '' : 's'}` : null),
      existingPets: (v) => (Number.isFinite(v) ? `${v} pet${v === 1 ? '' : 's'}` : null),
      dailyAloneHours: (v) => (Number.isFinite(v) ? `${v} hour${v === 1 ? '' : 's'} / day` : null),
      vetReference: (v) => (v ? v : 'None provided'),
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
    const readiness = computeAdoptionReadiness(data);
    this.finished = true;

    const packet = {
      applicant: {
        name: data.applicantName,
        email: data.applicantEmail,
        pathway: data.applicationType,
      },
      household: {
        housingType: data.housingType,
        householdSize: data.householdSize,
        hasChildren: data.hasChildren,
        existingPets: data.existingPets,
      },
      companionFit: {
        preferredSpecies: data.preferredSpecies,
        activityLevel: data.activityLevel,
        dailyAloneHours: data.dailyAloneHours,
        vetReference: data.vetReference || null,
      },
      readiness: {
        score: readiness.readinessScore,
        tier: readiness.placementTier,
        advisories: readiness.advisories,
      },
    };

    return { ok: true, readiness, packet };
  }
}

function initWizardUI() {
  const form = document.getElementById('adoptionWizardForm');
  if (!form) return;

  const wizard = new PetAdoptionHavenStepWizard();
  const byId = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const errorBanner = byId('validationBanner');
  const errorList = byId('validationList');
  const backBtn = byId('backBtn');
  const nextBtn = byId('nextBtn');
  const resultCard = byId('applicationResultCard');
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

  function updateCareHint() {
    const hint = byId('carePreviewHint');
    if (!hint) return;
    const data = wizard.getFormData();
    if (SPECIES_OPTIONS[data.preferredSpecies] && Number.isInteger(data.dailyAloneHours)) {
      const readiness = computeAdoptionReadiness(data);
      hint.textContent = `Preview: ${readiness.placementTier} (${readiness.readinessScore}/100) • Alone window ${readiness.careWindowLabel}`;
    } else {
      hint.textContent = 'Select species, activity rhythm, and daily alone hours to preview placement fit.';
    }
  }

  function renderReviewSummary() {
    const reviewContainer = byId('reviewSummary');
    const readinessBanner = byId('reviewReadiness');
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

    if (readinessBanner) {
      const data = wizard.getFormData();
      const allValid = wizard.steps.slice(0, -1).every((_, idx) => wizard.validateStep(idx).valid);
      if (allValid) {
        const r = computeAdoptionReadiness(data);
        const notes = r.advisories.length ? ` • Note: ${r.advisories[0]}` : '';
        readinessBanner.textContent = `Readiness Index: ${r.readinessScore}/100 (${r.placementTier}) • ${r.careWindowLabel}${notes}`;
      } else {
        readinessBanner.textContent = 'Complete previous steps to preview household readiness.';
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
    nextBtn.textContent = wizard.isLast ? 'Submit Application' : 'Next Step';

    if (wizard.isLast) {
      renderReviewSummary();
    }
    updateCareHint();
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
    updateCareHint();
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
    byId('resultScore').textContent = `${outcome.readiness.readinessScore} / 100`;
    byId('resultTier').textContent = outcome.readiness.placementTier;
    byId('resultCareWindow').textContent = outcome.readiness.careWindowLabel;
    byId('specOutput').textContent = JSON.stringify(outcome.packet, null, 2);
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
      byId('copyStatus').textContent = 'Application JSON packet copied to clipboard.';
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

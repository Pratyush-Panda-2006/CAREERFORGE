/**
 * TERRA-AGRI // Agritech Precision Farming — Multi-Step Form Wizard & Interactive Stepper
 * Self-contained modular state machine, per-step validation gates, and DOM controller.
 */

export const CROP_TYPES = {
  winter_wheat: {
    label: 'Winter Wheat (Triticum aestivum)',
    idealMoisture: [35, 55],
    targetNdvi: 0.65,
    maxNitrogenKgHa: 180,
  },
  maize_corn: {
    label: 'Hybrid Maize / Corn (Zea mays)',
    idealMoisture: [45, 65],
    targetNdvi: 0.72,
    maxNitrogenKgHa: 220,
  },
  soybean: {
    label: 'Nitrogen-Fixing Soybean (Glycine max)',
    idealMoisture: [40, 60],
    targetNdvi: 0.68,
    maxNitrogenKgHa: 60,
  },
  vineyard_grape: {
    label: 'Drip-Irrigated Vineyard (Vitis vinifera)',
    idealMoisture: [25, 42],
    targetNdvi: 0.58,
    maxNitrogenKgHa: 90,
  },
};

export const IRRIGATION_METHODS = {
  drip: {
    label: 'Subsurface Drip Line',
    efficiency: 0.92,
    maxDepthMm: 45,
  },
  pivot: {
    label: 'Center-Pivot Sprinkler',
    efficiency: 0.82,
    maxDepthMm: 60,
  },
  drone_spot: {
    label: 'Autonomous Drone Spot-Mist',
    efficiency: 0.95,
    maxDepthMm: 25,
  },
};

export const DISPATCH_WINDOWS = {
  pre_dawn: 'Pre-Dawn Low-Evaporation (04:00–06:30)',
  dusk_window: 'Evening Thermal Cooling (18:30–21:00)',
  immediate_override: 'Immediate Telemetry Override (Stress Trigger)',
};

export const AGRI_STEPS = [
  { id: 'field', title: 'Field & Crop', fields: ['fieldId', 'cropType', 'irrigationMethod'] },
  { id: 'telemetry', title: 'Sensor & NDVI', fields: ['acreageHa', 'soilMoisturePct', 'ndviScore'] },
  {
    id: 'prescription',
    title: 'Irrigation & Dose',
    fields: ['waterDepthMm', 'nitrogenKgHa', 'dispatchWindow', 'agronomistNotes'],
  },
  { id: 'review', title: 'Review & Dispatch', fields: [] },
];

export const FIELD_LABELS = {
  fieldId: 'Field / Plot Identifier',
  cropType: 'Crop Cultivar',
  irrigationMethod: 'Irrigation Delivery System',
  acreageHa: 'Plot Area (hectares)',
  soilMoisturePct: 'Soil Moisture (% VWC)',
  ndviScore: 'Mean Drone NDVI',
  waterDepthMm: 'Irrigation Depth (mm)',
  nitrogenKgHa: 'Variable-Rate Nitrogen (kg/ha)',
  dispatchWindow: 'Autonomous Execution Window',
  agronomistNotes: 'Field Agronomist Notes',
};

const NUMBER_FIELDS = new Set([
  'acreageHa',
  'soilMoisturePct',
  'ndviScore',
  'waterDepthMm',
  'nitrogenKgHa',
]);

const FIELD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]*$/;

const isBlank = (value) => String(value ?? '').trim() === '';

function normalizeField(name, raw) {
  if (NUMBER_FIELDS.has(name)) {
    if (isBlank(raw)) return null;
    const parsed = Number(String(raw).trim());
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  }
  return String(raw ?? '').trim();
}

function validateNumberRange(label, value, min, max, { integer = true } = {}) {
  if (Number.isNaN(value)) return `${label} must be a valid number.`;
  if (integer && !Number.isInteger(value)) return `${label} must be a whole number.`;
  if (value < min) return `${label} must be at least ${min}.`;
  if (value > max) return `${label} must be at most ${max}.`;
  return null;
}

export function classifyCropVigor(ndvi) {
  if (!Number.isFinite(ndvi)) return 'BARREN_OR_DAMAGED';
  if (ndvi > 0.6) return 'EXCELLENT_VIGOR';
  if (ndvi > 0.3) return 'MODERATE_HEALTH';
  if (ndvi > 0.1) return 'STRESSED_NEEDS_WATER';
  return 'BARREN_OR_DAMAGED';
}

export function estimateAgronomyTelemetry(data) {
  const areaHa = Number.isFinite(data.acreageHa) ? data.acreageHa : 0;
  const depthMm = Number.isFinite(data.waterDepthMm) ? data.waterDepthMm : 0;
  const nKgHa = Number.isFinite(data.nitrogenKgHa) ? data.nitrogenKgHa : 0;
  const method = IRRIGATION_METHODS[data.irrigationMethod] ?? IRRIGATION_METHODS.drip;

  // 1 mm over 1 hectare = 10 cubic meters (10,000 L)
  const grossWaterM3 = Math.round(areaHa * depthMm * 10);
  const effectiveRootWaterM3 = Math.round(grossWaterM3 * method.efficiency);
  const totalNitrogenKg = Math.round(areaHa * nKgHa);
  const vigorStatus = classifyCropVigor(data.ndviScore);

  return {
    grossWaterM3,
    effectiveRootWaterM3,
    totalNitrogenKg,
    vigorStatus,
    efficiencyPct: Math.round(method.efficiency * 100),
  };
}

export function checkField(name, data) {
  const value = data[name];
  const label = FIELD_LABELS[name] || name;

  switch (name) {
    case 'fieldId':
      if (!value) return 'Field / Plot Identifier is required.';
      if (value.length < 3 || value.length > 40) {
        return 'Field / Plot Identifier must be between 3 and 40 characters.';
      }
      if (!FIELD_ID_PATTERN.test(value)) {
        return 'Field / Plot Identifier must start with a letter or digit and use only letters, numbers, spaces, dashes, or underscores.';
      }
      return null;

    case 'cropType':
      return CROP_TYPES[value] ? null : 'Select a crop cultivar.';

    case 'irrigationMethod':
      return IRRIGATION_METHODS[value] ? null : 'Select an irrigation delivery system.';

    case 'acreageHa':
      if (value === null) return 'Plot Area (hectares) is required.';
      return validateNumberRange(label, value, 1, 2500, { integer: false });

    case 'soilMoisturePct':
      if (value === null) return 'Soil Moisture (% VWC) is required.';
      return validateNumberRange(label, value, 5, 80);

    case 'ndviScore':
      if (value === null) return 'Mean Drone NDVI is required.';
      return validateNumberRange(label, value, -0.2, 0.95, { integer: false });

    case 'waterDepthMm': {
      if (value === null) return 'Irrigation Depth (mm) is required.';
      const err = validateNumberRange(label, value, 5, 60);
      if (err) return err;
      const method = IRRIGATION_METHODS[data.irrigationMethod];
      if (method && value > method.maxDepthMm) {
        return `${method.label} supports a maximum irrigation depth of ${method.maxDepthMm} mm per cycle.`;
      }
      if (Number.isFinite(data.soilMoisturePct) && data.soilMoisturePct >= 65 && value > 15) {
        return 'Soil moisture is already >= 65% VWC; cap irrigation depth at 15 mm to prevent root waterlogging.';
      }
      return null;
    }

    case 'nitrogenKgHa': {
      if (value === null) return 'Variable-Rate Nitrogen (kg/ha) is required.';
      const err = validateNumberRange(label, value, 0, 220);
      if (err) return err;
      const crop = CROP_TYPES[data.cropType];
      if (crop && value > crop.maxNitrogenKgHa) {
        return `${crop.label} caps nitrogen application at ${crop.maxNitrogenKgHa} kg/ha.`;
      }
      return null;
    }

    case 'dispatchWindow': {
      if (!DISPATCH_WINDOWS[value]) return 'Select an autonomous execution window.';
      if (value === 'immediate_override') {
        const stressed =
          (Number.isFinite(data.ndviScore) && data.ndviScore < 0.35) ||
          (Number.isFinite(data.soilMoisturePct) && data.soilMoisturePct < 25);
        if (!stressed) {
          return 'Immediate Telemetry Override requires crop stress (NDVI < 0.35 or Soil Moisture < 25% VWC).';
        }
      }
      return null;
    }

    case 'agronomistNotes':
      if (value.length > 160) {
        return 'Field Agronomist Notes must be 160 characters or fewer.';
      }
      return null;

    default:
      return null;
  }
}

export function buildPrescriptionBrief(data, telemetry) {
  const cropLabel = CROP_TYPES[data.cropType]?.label ?? data.cropType;
  const methodLabel = IRRIGATION_METHODS[data.irrigationMethod]?.label ?? data.irrigationMethod;
  const windowLabel = DISPATCH_WINDOWS[data.dispatchWindow] ?? data.dispatchWindow;

  return [
    `TERRA-AGRI PRESCRIPTION // ${data.fieldId}`,
    `CULTIVAR   : ${cropLabel} (${data.acreageHa} ha)`,
    `TELEMETRY  : Soil ${data.soilMoisturePct}% VWC | NDVI ${data.ndviScore} [${telemetry.vigorStatus}]`,
    `IRRIGATION : ${methodLabel} @ ${data.waterDepthMm} mm (${telemetry.grossWaterM3.toLocaleString('en-US')} m³ gross / ${telemetry.effectiveRootWaterM3.toLocaleString('en-US')} m³ net)`,
    `NUTRIENTS  : ${data.nitrogenKgHa} kg/ha N (${telemetry.totalNitrogenKg.toLocaleString('en-US')} kg total)`,
    `DISPATCH   : ${windowLabel}`,
    `NOTES      : ${data.agronomistNotes || 'None'}`,
  ].join('\n');
}

export class AgritechPrecisionFarmingStepWizard {
  constructor({ steps = AGRI_STEPS, initial = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) {
      throw new TypeError('AgritechPrecisionFarmingStepWizard requires at least two steps.');
    }
    this.steps = steps;
    this.fieldNames = steps.flatMap((step) => step.fields);
    this.initial = {
      acreageHa: '42',
      soilMoisturePct: '32',
      ndviScore: '0.54',
      waterDepthMm: '22',
      nitrogenKgHa: '45',
      dispatchWindow: 'pre_dawn',
      ...initial,
    };
    this.reset();
  }

  reset() {
    this.raw = Object.fromEntries(
      this.fieldNames.map((name) => [name, this.initial[name] ?? ''])
    );
    this.index = 0;
    this.reached = 0;
    this.errors = {};
    this.finished = false;
  }

  get currentStep() {
    return this.index;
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
      throw new RangeError(`Unknown wizard field "${name}".`);
    }
    this.raw[name] = value;
    delete this.errors[name];
    this.finished = false;
    return true;
  }

  setFieldValue(name, value) {
    return this.set(name, value);
  }

  getFormData() {
    return Object.fromEntries(
      this.fieldNames.map((name) => [name, normalizeField(name, this.raw[name])])
    );
  }

  validateStep(stepIndex) {
    const targetStep = this.steps[stepIndex];
    if (!targetStep) {
      return { valid: false, errors: { _step: 'Invalid wizard step index.' } };
    }
    const data = this.getFormData();
    const errors = {};
    for (const name of targetStep.fields) {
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
    const validation = this.validateCurrentStep();
    if (!validation.valid) return false;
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
      if (!this.validateStep(i).valid) return false;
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
    return this.steps.map((_step, idx) => {
      if (idx === this.steps.length - 1) {
        if (this.finished) return 'done';
        return idx === this.index ? 'current' : 'todo';
      }
      if (idx === this.index) return 'current';
      return idx < this.reached && this.validateStep(idx).valid ? 'done' : 'todo';
    });
  }

  getProgress() {
    return {
      current: this.index + 1,
      total: this.steps.length,
      percentage: Math.round(((this.index + 1) / this.steps.length) * 100),
    };
  }

  getSummary() {
    const data = this.getFormData();
    const formatters = {
      cropType: (v) => CROP_TYPES[v]?.label,
      irrigationMethod: (v) => IRRIGATION_METHODS[v]?.label,
      acreageHa: (v) => (Number.isFinite(v) ? `${v} ha` : null),
      soilMoisturePct: (v) => (Number.isFinite(v) ? `${v}% VWC` : null),
      ndviScore: (v) => (Number.isFinite(v) ? `${v} (${classifyCropVigor(v)})` : null),
      waterDepthMm: (v) => (Number.isFinite(v) ? `${v} mm` : null),
      nitrogenKgHa: (v) => (Number.isFinite(v) ? `${v} kg/ha` : null),
      dispatchWindow: (v) => DISPATCH_WINDOWS[v],
      agronomistNotes: (v) => (v ? v : 'None'),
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
            value:
              formatted === null || formatted === undefined || formatted === ''
                ? 'Not set'
                : String(formatted),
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
    const telemetry = estimateAgronomyTelemetry(data);
    this.finished = true;

    return {
      ok: true,
      brief: buildPrescriptionBrief(data, telemetry),
      telemetry,
      spec: {
        fieldId: data.fieldId,
        cropType: data.cropType,
        irrigationMethod: data.irrigationMethod,
        telemetry: {
          acreageHa: data.acreageHa,
          soilMoisturePct: data.soilMoisturePct,
          ndviScore: data.ndviScore,
          vigorStatus: telemetry.vigorStatus,
        },
        prescription: {
          waterDepthMm: data.waterDepthMm,
          nitrogenKgHa: data.nitrogenKgHa,
          dispatchWindow: data.dispatchWindow,
          agronomistNotes: data.agronomistNotes || null,
        },
        projections: {
          grossWaterM3: telemetry.grossWaterM3,
          effectiveRootWaterM3: telemetry.effectiveRootWaterM3,
          totalNitrogenKg: telemetry.totalNitrogenKg,
          efficiencyPct: telemetry.efficiencyPct,
        },
      },
    };
  }
}

function initAgritechWizard() {
  const form = document.getElementById('agriWizardForm');
  if (!form) return;

  const wizard = new AgritechPrecisionFarmingStepWizard();
  const byId = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const errorBanner = byId('validationBanner');
  const errorList = byId('validationList');
  const backBtn = byId('backBtn');
  const nextBtn = byId('nextBtn');
  const resultCard = byId('dispatchResult');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let lastErrorKey = '';

  const getControl = (name) => form.elements.namedItem(name);
  const getFocusable = (name) => {
    const el = getControl(name);
    if (!el) return null;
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

  function updateContextualHints() {
    const data = wizard.getFormData();
    const preview = byId('telemetryPreviewHint');
    if (preview) {
      if (Number.isFinite(data.ndviScore) && Number.isFinite(data.soilMoisturePct)) {
        const vigor = classifyCropVigor(data.ndviScore);
        const crop = CROP_TYPES[data.cropType];
        const targetNote = crop ? ` · Target NDVI ≥ ${crop.targetNdvi}` : '';
        preview.textContent = `Vigor Class: ${vigor} · Soil ${data.soilMoisturePct}% VWC${targetNote}`;
      } else {
        preview.textContent = 'Enter soil moisture and drone NDVI to classify crop vigor.';
      }
    }

    const method = IRRIGATION_METHODS[data.irrigationMethod];
    const depthHint = byId('waterDepthMmHint');
    if (depthHint) {
      depthHint.textContent = method
        ? `5 to ${method.maxDepthMm} mm for ${method.label} (≤ 15 mm if soil ≥ 65% VWC).`
        : '5 to 60 mm, bounded by irrigation method & saturation.';
    }
  }

  function renderValidation() {
    for (const name of wizard.fieldNames) {
      const message = wizard.errors[name];
      const el = getControl(name);
      const controls =
        typeof RadioNodeList !== 'undefined' && el instanceof RadioNodeList ? [...el] : [el];
      controls.forEach((ctrl) => ctrl?.setAttribute('aria-invalid', message ? 'true' : 'false'));
      const slot = byId(`${name}Error`);
      if (slot) {
        slot.textContent = message || '';
        slot.hidden = !message;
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

  function renderReviewSummary() {
    const data = wizard.getFormData();
    const telemetry = estimateAgronomyTelemetry(data);
    const telemetryCard = byId('agronomyTelemetryCard');
    if (telemetryCard) {
      const stats = [
        { label: 'Crop Vigor', value: telemetry.vigorStatus },
        {
          label: 'Gross / Net Water',
          value: `${telemetry.grossWaterM3.toLocaleString('en-US')} / ${telemetry.effectiveRootWaterM3.toLocaleString('en-US')} m³`,
        },
        { label: 'Total Nitrogen', value: `${telemetry.totalNitrogenKg.toLocaleString('en-US')} kg` },
      ];
      telemetryCard.replaceChildren(
        ...stats.map((stat) => {
          const tile = document.createElement('div');
          tile.className = 'telemetry-stat';
          const lbl = document.createElement('span');
          lbl.className = 'stat-label';
          lbl.textContent = stat.label;
          const val = document.createElement('span');
          val.className = 'stat-value';
          val.textContent = stat.value;
          tile.append(lbl, val);
          return tile;
        })
      );
    }

    const reviewList = byId('reviewSummary');
    reviewList.replaceChildren(
      ...wizard.getSummary().map((group) => {
        const box = document.createElement('div');
        box.className = 'summary-group';

        const head = document.createElement('div');
        head.className = 'summary-head';
        const title = document.createElement('h3');
        title.textContent = group.title;

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-link';
        editBtn.textContent = 'Edit';
        editBtn.setAttribute('aria-label', `Edit ${group.title}`);
        editBtn.addEventListener('click', () => transition(() => wizard.goToStep(group.index), -1));
        head.append(title, editBtn);

        const dl = document.createElement('dl');
        for (const item of group.items) {
          const dt = document.createElement('dt');
          dt.textContent = item.label;
          const dd = document.createElement('dd');
          dd.textContent = item.value;
          dl.append(dt, dd);
        }

        box.append(head, dl);
        return box;
      })
    );
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;

    panels.forEach((panel, idx) => {
      const active = idx === wizard.index;
      panel.hidden = !active;
      panel.classList.remove('slide-in-forward', 'slide-in-back');
      if (active && direction !== 0 && !reducedMotion?.matches) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'slide-in-forward' : 'slide-in-back');
      }
    });

    pills.forEach((pill, idx) => {
      const state = states[idx];
      pill.dataset.state = state;
      pill.disabled = !wizard.canReach(idx);
      if (state === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');

      const srState = pill.querySelector('.step-state');
      if (srState) {
        srState.textContent =
          state === 'done' ? ', completed' : state === 'current' ? ', current step' : '';
      }
    });

    const fill = byId('progressFill');
    if (fill) {
      fill.style.width = `${Math.round((wizard.index / (total - 1)) * 100)}%`;
    }

    const bar = byId('progressBar');
    if (bar) {
      bar.setAttribute('aria-valuenow', String(wizard.index + 1));
      bar.setAttribute(
        'aria-valuetext',
        `Step ${wizard.index + 1} of ${total}: ${wizard.step.title}`
      );
    }

    backBtn.disabled = wizard.isFirst;
    nextBtn.textContent = wizard.isLast ? 'Dispatch Prescription' : 'Next Step \u2192';

    updateContextualHints();
    if (wizard.isLast) renderReviewSummary();
    renderValidation();
  }

  function transition(action, direction) {
    if (!action()) return false;
    resultCard.hidden = true;
    render(direction);
    panels[wizard.index]?.querySelector('h2')?.focus();
    return true;
  }

  form.addEventListener('input', (event) => {
    const { name, value } = event.target;
    if (!wizard.fieldNames.includes(name)) return;
    wizard.set(name, value);
    updateContextualHints();
    renderValidation();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLast) {
      if (!transition(() => wizard.nextStep(), 1)) {
        renderValidation();
        getFocusable(Object.keys(wizard.errors)[0])?.focus();
      }
      return;
    }

    const outcome = wizard.finish();
    if (!outcome.ok) {
      render(-1);
      getFocusable(Object.keys(outcome.errors)[0])?.focus();
      return;
    }

    render();
    byId('briefOutput').textContent = outcome.brief;
    byId('specOutput').textContent = JSON.stringify(outcome.spec, null, 2);
    byId('copyStatus').textContent = '';
    resultCard.hidden = false;
    resultCard.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => transition(() => wizard.previousStep(), -1));

  pills.forEach((pill, idx) => {
    pill.addEventListener('click', () => {
      transition(() => wizard.goToStep(idx), idx > wizard.index ? 1 : -1);
    });
  });

  for (const [btnId, outputId, label] of [
    ['copyBriefBtn', 'briefOutput', 'Mission brief'],
    ['copySpecBtn', 'specOutput', 'Prescription JSON'],
  ]) {
    byId(btnId)?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(byId(outputId).textContent);
        byId('copyStatus').textContent = `${label} copied to clipboard.`;
      } catch {
        byId('copyStatus').textContent = 'Clipboard access unavailable. Please select and copy manually.';
      }
    });
  }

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
    document.addEventListener('DOMContentLoaded', initAgritechWizard);
  } else {
    initAgritechWizard();
  }
}

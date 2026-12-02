/**
 * TERRA-AGRI // Precision Agriculture — Multi-Step Form Wizard & Interactive Stepper
 * Self-contained modular state machine and DOM controller.
 */

export const CROP_PROFILES = {
  corn: {
    label: 'Maize / Corn (Zea mays)',
    targetNdvi: 0.72,
    minMoisturePct: 35,
    maxDroneAltM: 90,
    baseWaterMm: 28,
  },
  wheat: {
    label: 'Winter Wheat (Triticum)',
    targetNdvi: 0.65,
    minMoisturePct: 28,
    maxDroneAltM: 110,
    baseWaterMm: 20,
  },
  soybean: {
    label: 'Soybean (Glycine max)',
    targetNdvi: 0.68,
    minMoisturePct: 32,
    maxDroneAltM: 95,
    baseWaterMm: 24,
  },
  orchard: {
    label: 'Vineyard / Orchard Canopy',
    targetNdvi: 0.58,
    minMoisturePct: 25,
    maxDroneAltM: 120,
    baseWaterMm: 18,
  },
};

export const IRRIGATION_MODES = {
  drip: { label: 'Precision Drip Matrix', efficiency: 0.94, maxRateMmHr: 12 },
  pivot: { label: 'Variable-Rate Center Pivot', efficiency: 0.84, maxRateMmHr: 32 },
};

export const ALERT_TIERS = {
  advisory: { label: 'Routine Agronomy Digest', requiresRealtime: false },
  moisture_warn: { label: 'Soil Moisture Deficit Alert', requiresRealtime: false },
  critical_stress: { label: 'Critical Crop Stress & Auto-Irrigate', requiresRealtime: true },
};

export const SENSOR_PROTOCOLS = {
  lorawan: { label: 'LoRaWAN Field Gateway (Real-time)', realtime: true },
  mqtt_edge: { label: 'Edge MQTT Telemetry Bus', realtime: true },
  manual: { label: 'Offline Batch Sync (SD / Manual)', realtime: false },
};

export const STEPS = [
  { id: 'field', title: 'Field & Crop', fields: ['plotId', 'cropType', 'irrigationMode'] },
  {
    id: 'telemetry',
    title: 'Drone & Soil',
    fields: ['acreageHa', 'droneAltitudeM', 'moistureThresholdPct', 'ndviTrigger'],
  },
  {
    id: 'dispatch',
    title: 'Irrigation & Alerts',
    fields: ['applicationRateMm', 'alertPriority', 'sensorProtocol', 'agronomistNotes'],
  },
  { id: 'review', title: 'Review & Deploy', fields: [] },
];

export const FIELD_LABELS = {
  plotId: 'Field Parcel / Mission ID',
  cropType: 'Cultivar / Crop Profile',
  irrigationMode: 'Irrigation Delivery Hardware',
  acreageHa: 'Survey Plot Area (ha)',
  droneAltitudeM: 'Drone Flight Altitude (m AGL)',
  moistureThresholdPct: 'Soil Moisture Trigger Floor (%)',
  ndviTrigger: 'NDVI Stress Alert Threshold',
  applicationRateMm: 'Target Application Rate (mm/hr)',
  alertPriority: 'Agronomy Escalation Tier',
  sensorProtocol: 'Field Sensor Telemetry Link',
  agronomistNotes: 'Agronomist Field Notes',
};

const NUMBER_FIELDS = new Set([
  'acreageHa',
  'droneAltitudeM',
  'moistureThresholdPct',
  'ndviTrigger',
  'applicationRateMm',
]);

const PLOT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]*$/;

const isBlank = (value) => String(value ?? '').trim() === '';

function normalizeValue(name, raw) {
  if (NUMBER_FIELDS.has(name)) {
    if (isBlank(raw)) return null;
    const parsed = Number(String(raw).trim());
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  }
  return String(raw ?? '').trim();
}

function validateRange(label, value, min, max, { integer = true } = {}) {
  if (Number.isNaN(value)) return `${label} must be a valid number.`;
  if (integer && !Number.isInteger(value)) return `${label} must be a whole number.`;
  if (value < min) return `${label} must be at least ${min}.`;
  if (value > max) return `${label} must be at most ${max}.`;
  return null;
}

export function classifyNdviThreshold(ndvi) {
  if (!Number.isFinite(ndvi)) return 'UNCALIBRATED';
  if (ndvi > 0.6) return 'EXCELLENT_VIGOR_GATE';
  if (ndvi > 0.3) return 'MODERATE_HEALTH_GATE';
  if (ndvi > 0.1) return 'STRESSED_WATER_GATE';
  return 'BARREN_RISK_GATE';
}

export function estimateAgronomyMetrics(data) {
  const crop = CROP_PROFILES[data.cropType] ?? CROP_PROFILES.corn;
  const mode = IRRIGATION_MODES[data.irrigationMode] ?? IRRIGATION_MODES.drip;

  const acreageHa = Number.isFinite(data.acreageHa) ? data.acreageHa : 45;
  const altM = Number.isFinite(data.droneAltitudeM) ? data.droneAltitudeM : 65;
  const rateMmHr = Number.isFinite(data.applicationRateMm) ? data.applicationRateMm : 10;

  // 1 mm over 1 ha = 10 m^3; adjust by irrigation delivery efficiency
  const grossWaterM3 = Math.round((acreageHa * crop.baseWaterMm * 10) / mode.efficiency);
  const runHours = Number((crop.baseWaterMm / Math.max(rateMmHr, 1)).toFixed(1));
  const groundSampleCmPx = Number((altM * 0.045).toFixed(2));
  const vigorClassification = classifyNdviThreshold(data.ndviTrigger);

  return {
    grossWaterM3,
    runHours,
    groundSampleCmPx,
    vigorClassification,
  };
}

export function checkField(name, data) {
  const value = data[name];
  const label = FIELD_LABELS[name] || name;

  switch (name) {
    case 'plotId':
      if (!value) return 'Field Parcel / Mission ID is required.';
      if (value.length < 3 || value.length > 40) {
        return 'Field Parcel / Mission ID must be between 3 and 40 characters.';
      }
      if (!PLOT_ID_PATTERN.test(value)) {
        return 'Field Parcel / Mission ID must start with a letter or digit and use only letters, numbers, spaces, dashes, or underscores.';
      }
      return null;

    case 'cropType':
      return CROP_PROFILES[value] ? null : 'Select a cultivar / crop profile.';

    case 'irrigationMode':
      return IRRIGATION_MODES[value] ? null : 'Select an irrigation delivery hardware mode.';

    case 'acreageHa': {
      if (value === null) return 'Survey Plot Area is required.';
      return validateRange(label, value, 1, 2500, { integer: false });
    }

    case 'droneAltitudeM': {
      if (value === null) return 'Drone Flight Altitude is required.';
      const err = validateRange(label, value, 20, 120);
      if (err) return err;
      const crop = CROP_PROFILES[data.cropType];
      if (crop && value > crop.maxDroneAltM) {
        return `${crop.label} surveys cap multispectral altitude at ${crop.maxDroneAltM} m AGL.`;
      }
      return null;
    }

    case 'moistureThresholdPct': {
      if (value === null) return 'Soil Moisture Trigger Floor is required.';
      const err = validateRange(label, value, 15, 80);
      if (err) return err;
      const crop = CROP_PROFILES[data.cropType];
      if (crop && value < crop.minMoisturePct) {
        return `${crop.label} requires a soil moisture floor of at least ${crop.minMoisturePct}% to prevent wilting.`;
      }
      return null;
    }

    case 'ndviTrigger': {
      if (value === null) return 'NDVI Stress Alert Threshold is required.';
      const err = validateRange(label, value, 0.15, 0.8, { integer: false });
      if (err) return err;
      const crop = CROP_PROFILES[data.cropType];
      if (crop && value >= crop.targetNdvi) {
        return `NDVI alert threshold must remain below the ${crop.label} target NDVI of ${crop.targetNdvi}.`;
      }
      return null;
    }

    case 'applicationRateMm': {
      if (value === null) return 'Target Application Rate is required.';
      const err = validateRange(label, value, 2, 32, { integer: false });
      if (err) return err;
      const mode = IRRIGATION_MODES[data.irrigationMode];
      if (mode && value > mode.maxRateMmHr) {
        return `${mode.label} supports a maximum application rate of ${mode.maxRateMmHr} mm/hr.`;
      }
      return null;
    }

    case 'alertPriority':
      return ALERT_TIERS[value] ? null : 'Select an agronomy escalation tier.';

    case 'sensorProtocol': {
      const protocol = SENSOR_PROTOCOLS[value];
      if (!protocol) return 'Select a field sensor telemetry link.';
      const tier = ALERT_TIERS[data.alertPriority];
      if (tier?.requiresRealtime && !protocol.realtime) {
        return `${tier.label} requires a real-time telemetry link (LoRaWAN or Edge MQTT) instead of Offline Batch Sync.`;
      }
      return null;
    }

    case 'agronomistNotes':
      if (value && value.length > 160) return 'Agronomist Field Notes must be 160 characters or fewer.';
      return null;

    default:
      return null;
  }
}

export function buildPrescriptionBrief(data, metrics) {
  const cropLabel = CROP_PROFILES[data.cropType]?.label ?? data.cropType;
  const modeLabel = IRRIGATION_MODES[data.irrigationMode]?.label ?? data.irrigationMode;
  const tierLabel = ALERT_TIERS[data.alertPriority]?.label ?? data.alertPriority;
  const protocolLabel = SENSOR_PROTOCOLS[data.sensorProtocol]?.label ?? data.sensorProtocol;

  return [
    `TERRA-AGRI PRESCRIPTION // ${data.plotId}`,
    `CULTIVAR   : ${cropLabel} (${data.acreageHa} ha)`,
    `HARDWARE   : ${modeLabel} @ ${data.applicationRateMm} mm/hr`,
    `DRONE SCAN : ${data.droneAltitudeM} m AGL (${metrics.groundSampleCmPx} cm/px GSD)`,
    `THRESHOLDS : Moisture >= ${data.moistureThresholdPct}% | NDVI Alert < ${data.ndviTrigger} (${metrics.vigorClassification})`,
    `VOLUME EST : ${metrics.grossWaterM3.toLocaleString('en-US')} m³ (~${metrics.runHours} hr cycle)`,
    `TELEMETRY  : ${tierLabel} via ${protocolLabel}`,
    `NOTES      : ${data.agronomistNotes || 'None'}`,
  ].join('\n');
}

export class AgritechPrecisionFarmingStepWizard {
  constructor({ steps = STEPS, initial = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) {
      throw new TypeError('AgritechPrecisionFarmingStepWizard requires at least two steps.');
    }
    this.steps = steps;
    this.fieldNames = steps.flatMap((step) => step.fields);
    this.initial = {
      acreageHa: '45',
      droneAltitudeM: '65',
      moistureThresholdPct: '38',
      ndviTrigger: '0.42',
      applicationRateMm: '10',
      alertPriority: 'moisture_warn',
      sensorProtocol: 'lorawan',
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
      this.fieldNames.map((name) => [name, normalizeValue(name, this.raw[name])])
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
      cropType: (v) => CROP_PROFILES[v]?.label,
      irrigationMode: (v) => IRRIGATION_MODES[v]?.label,
      acreageHa: (v) => (Number.isFinite(v) ? `${v} ha` : ''),
      droneAltitudeM: (v) => (Number.isFinite(v) ? `${v} m AGL` : ''),
      moistureThresholdPct: (v) => (Number.isFinite(v) ? `${v}%` : ''),
      ndviTrigger: (v) => (Number.isFinite(v) ? v.toFixed(2) : ''),
      applicationRateMm: (v) => (Number.isFinite(v) ? `${v} mm/hr` : ''),
      alertPriority: (v) => ALERT_TIERS[v]?.label,
      sensorProtocol: (v) => SENSOR_PROTOCOLS[v]?.label,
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
    const metrics = estimateAgronomyMetrics(data);
    this.finished = true;

    return {
      ok: true,
      brief: buildPrescriptionBrief(data, metrics),
      spec: {
        plotId: data.plotId,
        cropType: data.cropType,
        irrigationMode: data.irrigationMode,
        survey: {
          acreageHa: data.acreageHa,
          droneAltitudeM: data.droneAltitudeM,
          moistureThresholdPct: data.moistureThresholdPct,
          ndviTrigger: data.ndviTrigger,
        },
        dispatch: {
          applicationRateMm: data.applicationRateMm,
          alertPriority: data.alertPriority,
          sensorProtocol: data.sensorProtocol,
          agronomistNotes: data.agronomistNotes || null,
        },
        projections: metrics,
      },
    };
  }
}

function initAgriWizard() {
  const form = document.getElementById('agriWizardForm');
  if (!form) return;

  const wizard = new AgritechPrecisionFarmingStepWizard();
  const byId = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const errorBanner = byId('errorBanner');
  const errorList = byId('errorList');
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
    const { cropType, irrigationMode } = wizard.getFormData();
    const crop = CROP_PROFILES[cropType];
    const mode = IRRIGATION_MODES[irrigationMode];

    const altitudeCapHint = byId('altitudeCapHint');
    if (altitudeCapHint) {
      altitudeCapHint.textContent = crop
        ? `20 to ${crop.maxDroneAltM} m AGL for ${crop.label}.`
        : '20 to 120 m AGL, bounded by the selected crop canopy ceiling.';
    }

    const moistureFloorHint = byId('moistureFloorHint');
    if (moistureFloorHint) {
      moistureFloorHint.textContent = crop
        ? `Minimum ${crop.minMoisturePct}% up to 80% for ${crop.label}.`
        : '15% to 80% volumetric water content (bounded by crop wilting floor).';
    }

    const ndviCeilingHint = byId('ndviCeilingHint');
    if (ndviCeilingHint) {
      ndviCeilingHint.textContent = crop
        ? `0.15 to < ${crop.targetNdvi} (target NDVI for ${crop.label}).`
        : "0.15 to 0.80 (must remain below the selected cultivar's target NDVI).";
    }

    const rateCapHint = byId('rateCapHint');
    if (rateCapHint) {
      rateCapHint.textContent = mode
        ? `2 to ${mode.maxRateMmHr} mm/hr for ${mode.label}.`
        : '2 to 32 mm/hr (Precision Drip caps at 12 mm/hr).';
    }
  }

  function renderErrors() {
    for (const name of wizard.fieldNames) {
      const message = wizard.errors[name];
      const el = getControl(name);
      const controls = typeof RadioNodeList !== 'undefined' && el instanceof RadioNodeList ? [...el] : [el];
      controls.forEach((ctrl) => ctrl?.setAttribute('aria-invalid', message ? 'true' : 'false'));
      const slot = byId(`${name}Error`);
      if (slot) {
        slot.textContent = msgOrEmpty(message);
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

  function msgOrEmpty(message) {
    return message || '';
  }

  function renderReviewSummary() {
    const data = wizard.getFormData();
    const metrics = estimateAgronomyMetrics(data);
    const previewEl = byId('agronomyPreviewCard');
    if (previewEl) {
      const stats = [
        { label: 'Est. Water Volume', value: `${metrics.grossWaterM3.toLocaleString('en-US')} m³` },
        { label: 'Irrigation Cycle', value: `${metrics.runHours} hrs` },
        { label: 'Drone GSD', value: `${metrics.groundSampleCmPx} cm/px` },
      ];
      previewEl.replaceChildren(
        ...stats.map((stat) => {
          const card = document.createElement('div');
          card.className = 'telemetry-stat';
          const lbl = document.createElement('span');
          lbl.className = 'stat-label';
          lbl.textContent = stat.label;
          const val = document.createElement('span');
          val.className = 'stat-value';
          val.textContent = stat.value;
          card.append(lbl, val);
          return card;
        })
      );
    }

    const reviewList = byId('reviewList');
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
      panel.classList.remove('enter-forward', 'enter-back');
      if (active && direction !== 0 && !reducedMotion?.matches) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'enter-forward' : 'enter-back');
      }
    });

    pills.forEach((pill, idx) => {
      pill.dataset.state = states[idx];
      pill.disabled = !wizard.canReach(idx);
      if (states[idx] === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      const srState = pill.querySelector('.step-state');
      if (srState) {
        srState.textContent =
          states[idx] === 'done' ? ', completed' : states[idx] === 'current' ? ', current step' : '';
      }
    });

    const fill = byId('progressFill');
    if (fill) {
      fill.style.width = `${Math.round((wizard.index / (total - 1)) * 100)}%`;
    }
    const bar = byId('progressBar');
    if (bar) {
      bar.setAttribute('aria-valuenow', String(wizard.index + 1));
      bar.setAttribute('aria-valuetext', `Step ${wizard.index + 1} of ${total}: ${wizard.step.title}`);
    }

    backBtn.disabled = wizard.isFirst;
    nextBtn.textContent = wizard.isLast ? 'Generate Prescription' : 'Next Step \u2192';

    updateContextualHints();
    if (wizard.isLast) renderReviewSummary();
    renderErrors();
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
    if (name === 'alertPriority' || name === 'sensorProtocol') {
      delete wizard.errors.sensorProtocol;
    }
    updateContextualHints();
    renderErrors();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLast) {
      if (!transition(() => wizard.nextStep(), 1)) {
        renderErrors();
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
    ['copyBriefBtn', 'briefOutput', 'Prescription brief'],
    ['copySpecBtn', 'specOutput', 'Prescription JSON'],
  ]) {
    byId(btnId)?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(byId(outputId).textContent);
        byId('copyStatus').textContent = `${label} copied to clipboard.`;
      } catch {
        byId('copyStatus').textContent = 'Clipboard access blocked. Please select and copy manually.';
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
    document.addEventListener('DOMContentLoaded', initAgriWizard);
  } else {
    initAgriWizard();
  }
}

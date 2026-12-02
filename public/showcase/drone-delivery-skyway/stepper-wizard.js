/**
 * SKYWAY-EXPRESS // Autonomous Urban Drone Dispatch & Air Corridor — Multi-Step Wizard
 * Four sequential steps (Mission & Airframe, Payload & Corridor, Weather & Clearance, Review & Dispatch)
 * with per-step validation gates, dynamic step indicator states, and dispatch manifest generation.
 */

export const DRONE_CLASSES = {
  light_quad: {
    label: 'Light Quadcopter — Urban Courier',
    maxPayloadKg: 3,
    maxRangeKm: 12,
    maxWindKt: 18,
    cruiseSpeedKmh: 52,
    baseDrainPerKm: 4.4,
  },
  heavy_hexa: {
    label: 'Heavy Hexacopter — Cargo Lifter',
    maxPayloadKg: 12,
    maxRangeKm: 25,
    maxWindKt: 28,
    cruiseSpeedKmh: 46,
    baseDrainPerKm: 2.6,
  },
  vtol_wing: {
    label: 'Long-Range VTOL Wing — Metro Express',
    maxPayloadKg: 8,
    maxRangeKm: 55,
    maxWindKt: 28,
    cruiseSpeedKmh: 88,
    baseDrainPerKm: 1.25,
  },
  cold_chain: {
    label: 'Medical Cold-Chain Octo — Pharma Vault',
    maxPayloadKg: 6,
    maxRangeKm: 30,
    maxWindKt: 22,
    cruiseSpeedKmh: 60,
    baseDrainPerKm: 2.1,
  },
};

export const CORRIDOR_TIERS = {
  low_urban: { label: 'Low Urban (60–90 m AGL)', minAltM: 60, maxAltM: 90 },
  mid_transit: { label: 'Mid Transit (90–120 m AGL)', minAltM: 90, maxAltM: 120 },
  express_high: { label: 'Express High (120–150 m AGL)', minAltM: 120, maxAltM: 150 },
};

export const DISPATCH_PRIORITIES = {
  standard: { label: 'Standard Queue — Scheduled Slot', clearanceWindowMin: 12 },
  priority: { label: 'Priority Express — Urgent Parcel', clearanceWindowMin: 4 },
  emergency: { label: 'Emergency Override — Critical Response', clearanceWindowMin: 1 },
};

export const SKYWAY_STEPS = [
  { id: 'mission', title: 'Mission & Airframe', fields: ['missionCallsign', 'droneClass', 'corridorTier'] },
  { id: 'corridor', title: 'Payload & Corridor', fields: ['payloadKg', 'distanceKm', 'cruiseAltitudeM'] },
  { id: 'clearance', title: 'Weather & Clearance', fields: ['windSpeedKt', 'dispatchPriority', 'operatorNotes'] },
  { id: 'review', title: 'Review & Dispatch', fields: [] },
];

const FIELD_LABELS = {
  missionCallsign: 'Mission Callsign',
  droneClass: 'Airframe Class',
  corridorTier: 'Air Corridor Altitude Band',
  payloadKg: 'Payload Mass (kg)',
  distanceKm: 'Route Distance (km)',
  cruiseAltitudeM: 'Cruise Altitude (m AGL)',
  windSpeedKt: 'Surface Wind Speed (kt)',
  dispatchPriority: 'Dispatch Queue Priority',
  operatorNotes: 'Flight Controller Notes',
};

const NUMBER_FIELDS = new Set(['payloadKg', 'distanceKm', 'cruiseAltitudeM', 'windSpeedKt']);
const CALLSIGN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]*$/;

const isBlank = (value) => String(value ?? '').trim() === '';

function normalizeField(name, raw) {
  if (NUMBER_FIELDS.has(name)) {
    if (isBlank(raw)) return null;
    const num = Number(String(raw).trim());
    return Number.isFinite(num) ? num : Number.NaN;
  }
  return String(raw ?? '').trim();
}

function numberError(label, value, min, max, { integer = false } = {}) {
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
    case 'missionCallsign':
      if (!value) return 'Mission Callsign is required.';
      if (value.length < 3 || value.length > 36) {
        return 'Mission Callsign must be between 3 and 36 characters.';
      }
      if (!CALLSIGN_PATTERN.test(value)) {
        return 'Mission Callsign must start with a letter or number and contain only letters, numbers, spaces, dashes, or underscores.';
      }
      return null;

    case 'droneClass':
      return DRONE_CLASSES[value] ? null : 'Select an autonomous airframe class.';

    case 'corridorTier':
      return CORRIDOR_TIERS[value] ? null : 'Select an air corridor altitude band.';

    case 'payloadKg': {
      if (value === null) return 'Payload Mass is required.';
      const err = numberError(label, value, 0.2, 12);
      if (err) return err;
      const airframe = DRONE_CLASSES[data.droneClass];
      if (airframe && value > airframe.maxPayloadKg) {
        return `${airframe.label} is rated for at most ${airframe.maxPayloadKg} kg payload.`;
      }
      return null;
    }

    case 'distanceKm': {
      if (value === null) return 'Route Distance is required.';
      const err = numberError(label, value, 0.5, 55);
      if (err) return err;
      const airframe = DRONE_CLASSES[data.droneClass];
      if (airframe && value > airframe.maxRangeKm) {
        return `${airframe.label} corridor leg cannot exceed ${airframe.maxRangeKm} km.`;
      }
      return null;
    }

    case 'cruiseAltitudeM': {
      if (value === null) return 'Cruise Altitude is required.';
      const err = numberError(label, value, 60, 150, { integer: true });
      if (err) return err;
      const tier = CORRIDOR_TIERS[data.corridorTier];
      if (tier && (value < tier.minAltM || value > tier.maxAltM)) {
        return `${tier.label} requires cruise altitude between ${tier.minAltM} and ${tier.maxAltM} m AGL.`;
      }
      return null;
    }

    case 'windSpeedKt': {
      if (value === null) return 'Surface Wind Speed is required.';
      const err = numberError(label, value, 0, 35, { integer: true });
      if (err) return err;
      const airframe = DRONE_CLASSES[data.droneClass];
      if (airframe && value > airframe.maxWindKt) {
        return `${airframe.label} is grounded above ${airframe.maxWindKt} kt surface wind.`;
      }
      return null;
    }

    case 'dispatchPriority':
      if (!DISPATCH_PRIORITIES[value]) return 'Select a dispatch queue priority.';
      if (value === 'emergency' && data.corridorTier === 'low_urban') {
        return 'Emergency Override requires Mid Transit or Express High corridor clearance.';
      }
      return null;

    case 'operatorNotes':
      if (value && value.length > 120) return 'Flight Controller Notes must be 120 characters or fewer.';
      return null;

    default:
      return null;
  }
}

export function estimateSortieMetrics(data) {
  const airframe = DRONE_CLASSES[data.droneClass] ?? DRONE_CLASSES.light_quad;
  const distanceKm = Number.isFinite(data.distanceKm) ? data.distanceKm : 5;
  const payloadKg = Number.isFinite(data.payloadKg) ? data.payloadKg : 1;
  const windKt = Number.isFinite(data.windSpeedKt) ? data.windSpeedKt : 0;

  const windPenaltyFactor = 1 + windKt * 0.012;
  const effectiveSpeedKmh = Math.max(18, airframe.cruiseSpeedKmh - windKt * 0.65);
  const flightTimeMin = Math.max(2, Math.round((distanceKm / effectiveSpeedKmh) * 60 + 2));

  const payloadLoadRatio = payloadKg / airframe.maxPayloadKg;
  const drainPct = Math.min(
    95,
    Math.round(distanceKm * airframe.baseDrainPerKm * (1 + 0.25 * payloadLoadRatio) * windPenaltyFactor)
  );
  const reservePct = Math.max(5, 100 - drainPct);

  return {
    flightTimeMin,
    batteryUsedPct: drainPct,
    reservePct,
    effectiveSpeedKmh: Number(effectiveSpeedKmh.toFixed(1)),
  };
}

export class DroneDeliverySkywayStepWizard {
  constructor({ steps = SKYWAY_STEPS, initial = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) {
      throw new TypeError('DroneDeliverySkywayStepWizard requires at least two steps.');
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
      droneClass: (v) => DRONE_CLASSES[v]?.label,
      corridorTier: (v) => CORRIDOR_TIERS[v]?.label,
      dispatchPriority: (v) => DISPATCH_PRIORITIES[v]?.label,
      payloadKg: (v) => (Number.isFinite(v) ? `${v} kg` : null),
      distanceKm: (v) => (Number.isFinite(v) ? `${v} km` : null),
      cruiseAltitudeM: (v) => (Number.isFinite(v) ? `${v} m AGL` : null),
      windSpeedKt: (v) => (Number.isFinite(v) ? `${v} kt` : null),
      operatorNotes: (v) => (v ? v : 'None specified'),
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
    const metrics = estimateSortieMetrics(data);
    const priorityMeta = DISPATCH_PRIORITIES[data.dispatchPriority];
    this.finished = true;

    const spec = {
      callsign: data.missionCallsign,
      airframe: data.droneClass,
      corridor: {
        tier: data.corridorTier,
        altitudeM: data.cruiseAltitudeM,
        distanceKm: data.distanceKm,
      },
      cargo: {
        payloadKg: data.payloadKg,
      },
      clearance: {
        surfaceWindKt: data.windSpeedKt,
        priority: data.dispatchPriority,
        slotWindowMin: priorityMeta?.clearanceWindowMin ?? 12,
        status: metrics.reservePct >= 20 ? 'CLEARED' : 'CLEARED_LOW_RESERVE',
      },
      telemetry: metrics,
      operatorNotes: data.operatorNotes || null,
    };

    return { ok: true, metrics, spec };
  }
}

function initWizardUI() {
  const form = document.getElementById('skywayWizardForm');
  if (!form) return;

  const wizard = new DroneDeliverySkywayStepWizard();
  const byId = (id) => document.getElementById(id);
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const errorBanner = byId('validationBanner');
  const errorList = byId('validationList');
  const backBtn = byId('backBtn');
  const nextBtn = byId('nextBtn');
  const resultCard = byId('dispatchResultCard');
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

  function updateRouteHint() {
    const data = wizard.getFormData();
    const hint = byId('routePreviewHint');
    if (!hint) return;
    if (
      DRONE_CLASSES[data.droneClass] &&
      Number.isFinite(data.distanceKm) &&
      Number.isFinite(data.payloadKg) &&
      Number.isInteger(data.cruiseAltitudeM)
    ) {
      const m = estimateSortieMetrics(data);
      hint.textContent = `Projected sortie: ~${m.flightTimeMin} min flight • ${m.batteryUsedPct}% battery draw • ${m.reservePct}% reserve at ${data.cruiseAltitudeM} m AGL.`;
    } else {
      hint.textContent = 'Enter payload mass, distance, and cruise altitude to estimate sortie battery draw.';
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
        const m = estimateSortieMetrics(data);
        metricsBar.textContent = `Airspace Telemetry: ~${m.flightTimeMin} min ETA • ${m.effectiveSpeedKmh} km/h groundspeed • ${m.batteryUsedPct}% draw (${m.reservePct}% reserve)`;
      } else {
        metricsBar.textContent = 'Complete previous steps to preview sortie telemetry projection.';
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
    nextBtn.textContent = wizard.isLast ? 'Authorize & Dispatch' : 'Next Step';

    if (wizard.isLast) {
      renderReviewSummary();
    }
    updateRouteHint();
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
    updateRouteHint();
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
    byId('resultDuration').textContent = `${outcome.metrics.flightTimeMin} min`;
    byId('resultBattery').textContent = `${outcome.metrics.batteryUsedPct}%`;
    byId('resultReserve').textContent = `${outcome.metrics.reservePct}%`;
    byId('manifestOutput').textContent = JSON.stringify(outcome.spec, null, 2);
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

  byId('copyManifestBtn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(byId('manifestOutput').textContent);
      byId('copyStatus').textContent = 'Dispatch manifest JSON copied to clipboard.';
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

/**
 * ATLAS-METEO // Weather Radar Atlas — Multi-Step Form Wizard & Interactive Stepper
 * Self-contained modular state machine and DOM controller.
 */

export const SCAN_MODES = {
  vcp12: {
    label: 'VCP-12 — Rapid Severe Convection',
    volumeMin: 4.5,
    maxRangeKm: 230,
    maxTiltDeg: 19.5,
    convective: true,
  },
  vcp212: {
    label: 'VCP-212 — Mesocyclone & Precip',
    volumeMin: 5.0,
    maxRangeKm: 300,
    maxTiltDeg: 19.5,
    convective: true,
  },
  vcp35: {
    label: 'VCP-35 — Boundary Surveillance',
    volumeMin: 7.0,
    maxRangeKm: 350,
    maxTiltDeg: 14.0,
    convective: true,
  },
  vcp31: {
    label: 'VCP-31 — Long-Pulse Clear Air',
    volumeMin: 10.0,
    maxRangeKm: 460,
    maxTiltDeg: 4.5,
    convective: false,
  },
};

export const SECTOR_MODES = {
  full: { label: 'Full 360° Surveillance', minSpan: 360, maxSpan: 360 },
  sector: { label: 'Focused Storm Sector', minSpan: 30, maxSpan: 180 },
};

export const ADVISORY_TIERS = {
  monitor: { label: 'Routine Telemetry Monitor', minDbz: 10, requiresConvective: false },
  watch: { label: 'Severe Thunderstorm Watch', minDbz: 30, requiresConvective: true },
  warning: { label: 'Tornado / Mesocyclone Warning', minDbz: 40, requiresConvective: true },
  emergency: { label: 'Tornado Emergency Broadcast', minDbz: 50, requiresConvective: true },
};

export const DISPATCH_CHANNELS = {
  websocket: 'Live Atlas WebSocket Stream',
  webhook: 'NWS Common Alerting Protocol (CAP) Webhook',
  multicast: 'NOAA Weather Radio + Atlas CDN Multicast',
};

export const STEPS = [
  { id: 'station', title: 'Station & VCP', fields: ['stationId', 'scanMode', 'sectorMode'] },
  { id: 'radar', title: 'Beam & Sector', fields: ['rangeKm', 'azimuthSpanDeg', 'elevationTiltDeg'] },
  {
    id: 'alerts',
    title: 'Alerts & Telemetry',
    fields: ['reflectivityDbz', 'advisoryTier', 'dispatchChannel', 'forecasterNotes'],
  },
  { id: 'review', title: 'Review & Dispatch', fields: [] },
];

export const FIELD_LABELS = {
  stationId: 'Radar Station / Mission ID',
  scanMode: 'Volume Coverage Pattern (VCP)',
  sectorMode: 'Sweep Coverage Profile',
  rangeKm: 'Doppler Range Radius (km)',
  azimuthSpanDeg: 'Azimuth Sweep Span (°)',
  elevationTiltDeg: 'Base Elevation Tilt (°)',
  reflectivityDbz: 'Trigger Reflectivity (dBZ)',
  advisoryTier: 'Storm Advisory Tier',
  dispatchChannel: 'Telemetry Dispatch Route',
  forecasterNotes: 'Duty Meteorologist Notes',
};

const NUMBER_FIELDS = new Set(['rangeKm', 'azimuthSpanDeg', 'elevationTiltDeg', 'reflectivityDbz']);
const STATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]*$/;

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

export function estimateScanTelemetry(data) {
  const mode = SCAN_MODES[data.scanMode];
  const rangeKm = Number.isFinite(data.rangeKm) ? data.rangeKm : 200;
  const spanDeg = Number.isFinite(data.azimuthSpanDeg) ? data.azimuthSpanDeg : 360;
  const tiltDeg = Number.isFinite(data.elevationTiltDeg) ? data.elevationTiltDeg : 0.5;

  const baseCycleMin = mode ? mode.volumeMin : 5.0;
  const effectiveCycleMin = Number(((baseCycleMin * spanDeg) / 360).toFixed(2));
  const coverageAreaKm2 = Math.round(Math.PI * rangeKm * rangeKm * (spanDeg / 360));
  const beamHeightKm = Number((rangeKm * Math.sin((tiltDeg * Math.PI) / 180) + (rangeKm * rangeKm) / 17000).toFixed(2));

  return {
    effectiveCycleMin,
    coverageAreaKm2,
    beamHeightKm,
  };
}

export function checkField(name, data) {
  const value = data[name];
  const label = FIELD_LABELS[name] || name;

  switch (name) {
    case 'stationId':
      if (!value) return 'Radar Station / Mission ID is required.';
      if (value.length < 3 || value.length > 40) {
        return 'Radar Station / Mission ID must be between 3 and 40 characters.';
      }
      if (!STATION_ID_PATTERN.test(value)) {
        return 'Radar Station / Mission ID must start with a letter or digit and use only letters, numbers, spaces, dashes, or underscores.';
      }
      return null;

    case 'scanMode':
      return SCAN_MODES[value] ? null : 'Select a Volume Coverage Pattern (VCP) scan mode.';

    case 'sectorMode':
      return SECTOR_MODES[value] ? null : 'Select a sweep coverage profile.';

    case 'rangeKm': {
      if (value === null) return 'Doppler Range Radius is required.';
      const err = validateRange(label, value, 50, 460);
      if (err) return err;
      const mode = SCAN_MODES[data.scanMode];
      if (mode && value > mode.maxRangeKm) {
        return `${mode.label} supports a maximum Doppler range of ${mode.maxRangeKm} km.`;
      }
      return null;
    }

    case 'azimuthSpanDeg': {
      if (value === null) return 'Azimuth Sweep Span is required.';
      const err = validateRange(label, value, 30, 360);
      if (err) return err;
      const sector = SECTOR_MODES[data.sectorMode];
      if (sector && data.sectorMode === 'full' && value !== 360) {
        return 'Full 360° Surveillance requires an azimuth sweep span of exactly 360°.';
      }
      if (sector && data.sectorMode === 'sector' && (value < sector.minSpan || value > sector.maxSpan)) {
        return `Focused Storm Sector requires an azimuth span between ${sector.minSpan}° and ${sector.maxSpan}°.`;
      }
      return null;
    }

    case 'elevationTiltDeg': {
      if (value === null) return 'Base Elevation Tilt is required.';
      const err = validateRange(label, value, 0.5, 19.5, { integer: false });
      if (err) return err;
      const mode = SCAN_MODES[data.scanMode];
      if (mode && value > mode.maxTiltDeg) {
        return `${mode.label} restricts base elevation tilt to at most ${mode.maxTiltDeg}°.`;
      }
      return null;
    }

    case 'reflectivityDbz': {
      if (value === null) return 'Trigger Reflectivity (dBZ) is required.';
      const err = validateRange(label, value, 10, 75);
      if (err) return err;
      const tier = ADVISORY_TIERS[data.advisoryTier];
      if (tier && value < tier.minDbz) {
        return `${tier.label} requires a minimum trigger reflectivity of ${tier.minDbz} dBZ.`;
      }
      return null;
    }

    case 'advisoryTier': {
      const tier = ADVISORY_TIERS[value];
      if (!tier) return 'Select a storm advisory tier.';
      const mode = SCAN_MODES[data.scanMode];
      if (mode && tier.requiresConvective && !mode.convective) {
        return `${tier.label} requires a convective VCP mode (VCP-12, VCP-212, or VCP-35) instead of VCP-31 Clear Air.`;
      }
      return null;
    }

    case 'dispatchChannel':
      return DISPATCH_CHANNELS[value] ? null : 'Select a telemetry dispatch route.';

    case 'forecasterNotes':
      if (value.length > 160) return 'Duty Meteorologist Notes must be 160 characters or fewer.';
      return null;

    default:
      return null;
  }
}

export function buildTaskingBrief(data, telemetry) {
  const modeLabel = SCAN_MODES[data.scanMode]?.label ?? data.scanMode;
  const sectorLabel = SECTOR_MODES[data.sectorMode]?.label ?? data.sectorMode;
  const tierLabel = ADVISORY_TIERS[data.advisoryTier]?.label ?? data.advisoryTier;
  const channelLabel = DISPATCH_CHANNELS[data.dispatchChannel] ?? data.dispatchChannel;

  return [
    `ATLAS-METEO RADAR TASKING // ${data.stationId}`,
    `VCP MODE   : ${modeLabel}`,
    `COVERAGE   : ${sectorLabel} (${data.azimuthSpanDeg}° @ ${data.rangeKm} km, ${data.elevationTiltDeg}° tilt)`,
    `TELEMETRY  : ~${telemetry.effectiveCycleMin} min/cycle | ${telemetry.coverageAreaKm2.toLocaleString('en-US')} km² | ${telemetry.beamHeightKm} km beam alt`,
    `ADVISORY   : ${tierLabel} (>= ${data.reflectivityDbz} dBZ)`,
    `DISPATCH   : ${channelLabel}`,
    `NOTES      : ${data.forecasterNotes || 'None'}`,
  ].join('\n');
}

export class WeatherRadarAtlasStepWizard {
  constructor({ steps = STEPS, initial = {} } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) {
      throw new TypeError('WeatherRadarAtlasStepWizard requires at least two steps.');
    }
    this.steps = steps;
    this.fieldNames = steps.flatMap((step) => step.fields);
    this.initial = {
      rangeKm: '200',
      azimuthSpanDeg: '360',
      elevationTiltDeg: '0.5',
      reflectivityDbz: '45',
      advisoryTier: 'warning',
      dispatchChannel: 'websocket',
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
    for (let i = 0; i < targetIndex; i += 1) {
      if (i >= this.index && !this.validateStep(i).valid) return false;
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
      scanMode: (v) => SCAN_MODES[v]?.label,
      sectorMode: (v) => SECTOR_MODES[v]?.label,
      rangeKm: (v) => (v === null ? '' : `${v} km`),
      azimuthSpanDeg: (v) => (v === null ? '' : `${v}°`),
      elevationTiltDeg: (v) => (v === null ? '' : `${v}°`),
      reflectivityDbz: (v) => (v === null ? '' : `${v} dBZ`),
      advisoryTier: (v) => ADVISORY_TIERS[v]?.label,
      dispatchChannel: (v) => DISPATCH_CHANNELS[v],
      forecasterNotes: (v) => (v ? v : 'None'),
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
    const telemetry = estimateScanTelemetry(data);
    this.finished = true;

    return {
      ok: true,
      brief: buildTaskingBrief(data, telemetry),
      spec: {
        stationId: data.stationId,
        scanMode: data.scanMode,
        sectorMode: data.sectorMode,
        geometry: {
          rangeKm: data.rangeKm,
          azimuthSpanDeg: data.azimuthSpanDeg,
          elevationTiltDeg: data.elevationTiltDeg,
        },
        alerting: {
          reflectivityDbz: data.reflectivityDbz,
          advisoryTier: data.advisoryTier,
          dispatchChannel: data.dispatchChannel,
          forecasterNotes: data.forecasterNotes || null,
        },
        telemetry,
      },
    };
  }
}

function initRadarWizard() {
  const form = document.getElementById('radarWizardForm');
  if (!form) return;

  const wizard = new WeatherRadarAtlasStepWizard();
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
    const { scanMode } = wizard.getFormData();
    const mode = SCAN_MODES[scanMode];
    const rangeCapHint = byId('rangeCapHint');
    if (rangeCapHint) {
      rangeCapHint.textContent = mode
        ? `50 to ${mode.maxRangeKm} km for ${mode.label}.`
        : '50 to 460 km, bounded by the selected VCP ceiling.';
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
    const telemetry = estimateScanTelemetry(data);
    const previewEl = byId('beamTelemetryCard');
    if (previewEl) {
      const stats = [
        { label: 'Est. Scan Cycle', value: `${telemetry.effectiveCycleMin} min` },
        { label: 'Sweep Coverage', value: `${telemetry.coverageAreaKm2.toLocaleString('en-US')} km²` },
        { label: 'Beam Alt @ Edge', value: `${telemetry.beamHeightKm} km` },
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
    nextBtn.textContent = wizard.isLast ? 'Generate Tasking Spec' : 'Next Step \u2192';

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

    if (name === 'sectorMode') {
      const spanInput = getControl('azimuthSpanDeg');
      if (spanInput) {
        const nextSpan = value === 'full' ? '360' : '120';
        spanInput.value = nextSpan;
        wizard.set('azimuthSpanDeg', nextSpan);
      }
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
    ['copyBriefBtn', 'briefOutput', 'Tasking brief'],
    ['copySpecBtn', 'specOutput', 'Mission JSON'],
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
    document.addEventListener('DOMContentLoaded', initRadarWizard);
  } else {
    initRadarWizard();
  }
}

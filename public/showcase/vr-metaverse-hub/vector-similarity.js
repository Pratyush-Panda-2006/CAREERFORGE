/**
 * METASPACE // VR Metaverse Hub — In-Browser Vector Embedding & Similarity Engine
 * Zero-dependency ES module supporting both Node.js tests and browser DOM UI.
 */

export const VR_DIMENSION_LABELS = [
  'Spatial',
  'Audio',
  'Haptics',
  'Social',
  'Physics',
  'Shaders',
  'Latency',
  'Persistence'
];

export const DEFAULT_VR_EMBEDDINGS = [
  {
    id: 'XR-LOUNGE-ALPHA',
    vector: [0.94, 0.78, 0.42, 0.91, 0.35, 0.72, 0.88, 0.85],
    metadata: { zone: 'Social Lounge', protocol: 'WebXR-2.0', shard: 'US-EAST-1' }
  },
  {
    id: 'SPATIAL-AUDIO-BEACON',
    vector: [0.81, 0.98, 0.36, 0.64, 0.28, 0.45, 0.92, 0.70],
    metadata: { zone: 'Acoustic Dome', protocol: 'Ambisonics-3D', shard: 'EU-WEST-2' }
  },
  {
    id: 'HAPTIC-AVATAR-RIG',
    vector: [0.68, 0.44, 0.97, 0.76, 0.89, 0.61, 0.95, 0.62],
    metadata: { zone: 'Avatar Foundry', protocol: 'OpenXR-Haptics', shard: 'US-WEST-1' }
  },
  {
    id: 'VOLUMETRIC-PORTAL',
    vector: [0.96, 0.52, 0.38, 0.55, 0.63, 0.95, 0.84, 0.91],
    metadata: { zone: 'Portal Nexus', protocol: 'Gaussian-Splat', shard: 'AP-SOUTH-1' }
  },
  {
    id: 'PHYSICS-SANDBOX-CORE',
    vector: [0.74, 0.31, 0.82, 0.41, 0.98, 0.58, 0.93, 0.77],
    metadata: { zone: 'Simulation Lab', protocol: 'WASM-Rapier', shard: 'US-EAST-2' }
  },
  {
    id: 'NEURAL-SHADER-DOME',
    vector: [0.85, 0.60, 0.25, 0.48, 0.52, 0.99, 0.71, 0.83],
    metadata: { zone: 'Render Gallery', protocol: 'WebGPU-WGSL', shard: 'EU-CENTRAL-1' }
  },
  {
    id: 'AVATAR-SOCIAL-PLAZA',
    vector: [0.89, 0.82, 0.51, 0.97, 0.33, 0.66, 0.86, 0.79],
    metadata: { zone: 'Main Plaza', protocol: 'WebRTC-Mesh', shard: 'GLOBAL-ANY' }
  },
  {
    id: 'LOWLATENCY-ARENA',
    vector: [0.79, 0.65, 0.91, 0.72, 0.87, 0.74, 0.99, 0.54],
    metadata: { zone: 'Esports Arena', protocol: 'QUIC-StateSync', shard: 'US-CENTRAL-1' }
  },
  {
    id: 'PERSISTENT-WORLD-NODE',
    vector: [0.90, 0.56, 0.44, 0.69, 0.61, 0.78, 0.75, 0.99],
    metadata: { zone: 'Vault Anchor', protocol: 'CRDT-Ledger', shard: 'EU-NORTH-1' }
  },
  {
    id: 'AMBIENT-MEDITATION-POD',
    vector: [0.72, 0.93, 0.19, 0.28, 0.15, 0.84, 0.62, 0.88],
    metadata: { zone: 'Zen Sanctuary', protocol: 'Binaural-Spatial', shard: 'AP-NORTHEAST-1' }
  }
];

export const QUERY_PRESETS = {
  'social-lounge': {
    label: 'Social Spatial Lounge',
    vector: [0.92, 0.80, 0.45, 0.95, 0.32, 0.68, 0.87, 0.82]
  },
  'haptic-combat': {
    label: 'Haptic Arena Rig',
    vector: [0.75, 0.50, 0.95, 0.70, 0.90, 0.65, 0.98, 0.58]
  },
  'volumetric-render': {
    label: 'Volumetric Shader Scene',
    vector: [0.90, 0.55, 0.30, 0.50, 0.55, 0.98, 0.78, 0.88]
  },
  'acoustic-zen': {
    label: 'Spatial Audio Sanctuary',
    vector: [0.76, 0.96, 0.24, 0.42, 0.20, 0.70, 0.74, 0.82]
  }
};

/**
 * Parse a comma- or whitespace-separated vector string (with optional surrounding brackets)
 * into a finite number array.
 */
export function parseVectorInput(raw) {
  if (typeof raw !== 'string') {
    throw new TypeError('Vector input must be a string.');
  }

  const trimmed = raw.trim().replace(/^\[|\]$/g, '').trim();
  if (!trimmed) {
    throw new Error('Enter comma-separated numeric vector components.');
  }

  const tokens = trimmed.split(/[\s,]+/).filter(Boolean);
  if (tokens.length === 0) {
    throw new Error('Enter comma-separated numeric vector components.');
  }

  const values = new Array(tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    const num = Number(tokens[i]);
    if (!Number.isFinite(num)) {
      throw new Error(`Invalid numeric component at index ${i}: "${tokens[i]}"`);
    }
    values[i] = num;
  }

  return values;
}

/**
 * High-performance in-browser vector embedding store and similarity search index.
 */
export class VrMetaverseHubVectorIndex {
  /**
   * @param {object} [options]
   * @param {number|null} [options.dimensions=null] Optional fixed dimensionality constraint.
   */
  constructor(options = {}) {
    const { dimensions = null } = options;
    if (dimensions !== null && (!Number.isInteger(dimensions) || dimensions <= 0)) {
      throw new RangeError('Dimensions must be a positive integer or null.');
    }
    this._fixedDimensions = dimensions;
    this._dimensions = dimensions;
    /** @type {Map<string, {id: string, vector: number[], raw: Float64Array, unit: Float64Array, magnitude: number, metadata: Record<string, unknown>}>} */
    this._records = new Map();
  }

  /** @returns {number} Number of indexed vectors. */
  get size() {
    return this._records.size;
  }

  /** @returns {number|null} Dimensionality of indexed vectors, or null if empty and unconstrained. */
  get dimensions() {
    return this._dimensions;
  }

  /**
   * Validate an input vector and copy into a plain number array.
   * @param {ArrayLike<number>} vector
   * @param {string} [label='vector']
   * @returns {number[]}
   */
  _validateVector(vector, label = 'vector') {
    if (!vector || typeof vector.length !== 'number' || typeof vector === 'string') {
      throw new TypeError(`${label} must be a non-empty numeric array or typed array.`);
    }
    const len = vector.length;
    if (len === 0) {
      throw new Error(`${label} must be a non-empty numeric vector.`);
    }

    const out = new Array(len);
    for (let i = 0; i < len; i++) {
      const value = vector[i];
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new TypeError(`${label} contains a non-finite number at index ${i}.`);
      }
      out[i] = value;
    }
    return out;
  }

  /**
   * Ensure two validated vectors share identical dimensionality.
   */
  _assertMatchingLength(vA, vB) {
    if (vA.length !== vB.length) {
      throw new Error(`Dimension mismatch: expected ${vA.length}D, received ${vB.length}D.`);
    }
  }

  /**
   * Compute Euclidean L2 magnitude of a vector.
   * @param {ArrayLike<number>} vector
   * @returns {number}
   */
  magnitude(vector) {
    const v = this._validateVector(vector, 'vector');
    let sumSq = 0;
    for (let i = 0; i < v.length; i++) {
      sumSq += v[i] * v[i];
    }
    return Math.sqrt(sumSq);
  }

  /**
   * Return a unit-normalized copy of the input vector.
   * Zero vectors are safely returned as zero vectors without NaN.
   * @param {ArrayLike<number>} vector
   * @returns {number[]}
   */
  normalizeVector(vector) {
    const v = this._validateVector(vector, 'vector');
    let sumSq = 0;
    for (let i = 0; i < v.length; i++) {
      sumSq += v[i] * v[i];
    }
    const mag = Math.sqrt(sumSq);
    if (mag === 0) {
      return new Array(v.length).fill(0);
    }
    const inv = 1 / mag;
    const normalized = new Array(v.length);
    for (let i = 0; i < v.length; i++) {
      normalized[i] = v[i] * inv;
    }
    return normalized;
  }

  /**
   * Compute exact dot product between two equal-dimension vectors.
   * @param {ArrayLike<number>} vA
   * @param {ArrayLike<number>} vB
   * @returns {number}
   */
  dotProduct(vA, vB) {
    const a = this._validateVector(vA, 'vA');
    const b = this._validateVector(vB, 'vB');
    this._assertMatchingLength(a, b);
    let dot = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
    }
    return dot;
  }

  /**
   * Compute cosine similarity in [-1, 1] between two vectors.
   * Returns 0 if either vector has zero magnitude.
   * @param {ArrayLike<number>} vA
   * @param {ArrayLike<number>} vB
   * @returns {number}
   */
  cosineSimilarity(vA, vB) {
    const a = this._validateVector(vA, 'vA');
    const b = this._validateVector(vB, 'vB');
    this._assertMatchingLength(a, b);

    let dot = 0;
    let magSqA = 0;
    let magSqB = 0;
    for (let i = 0; i < a.length; i++) {
      const av = a[i];
      const bv = b[i];
      dot += av * bv;
      magSqA += av * av;
      magSqB += bv * bv;
    }

    if (magSqA === 0 || magSqB === 0) {
      return 0;
    }

    const raw = dot / (Math.sqrt(magSqA) * Math.sqrt(magSqB));
    if (raw > 1) return 1;
    if (raw < -1) return -1;
    return raw;
  }

  /**
   * Compute Euclidean (L2) distance between two equal-dimension vectors.
   * @param {ArrayLike<number>} vA
   * @param {ArrayLike<number>} vB
   * @returns {number}
   */
  euclideanDistance(vA, vB) {
    const a = this._validateVector(vA, 'vA');
    const b = this._validateVector(vB, 'vB');
    this._assertMatchingLength(a, b);

    let sumSq = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = a[i] - b[i];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq);
  }

  /**
   * Add or update an embedding record in the index.
   * @param {string} id
   * @param {ArrayLike<number>} vector
   * @param {Record<string, unknown>} [metadata={}]
   */
  addVector(id, vector, metadata = {}) {
    if (typeof id !== 'string' || !id.trim()) {
      throw new TypeError('Embedding id must be a non-empty string.');
    }
    const cleanId = id.trim();
    const values = this._validateVector(vector, 'vector');

    if (this._dimensions === null) {
      this._dimensions = values.length;
    } else if (values.length !== this._dimensions) {
      throw new Error(
        `Dimension mismatch for "${cleanId}": expected ${this._dimensions}D, received ${values.length}D.`
      );
    }

    const raw = Float64Array.from(values);
    let magSq = 0;
    for (let i = 0; i < raw.length; i++) {
      magSq += raw[i] * raw[i];
    }
    const mag = Math.sqrt(magSq);
    const unit = new Float64Array(raw.length);
    if (mag > 0) {
      const inv = 1 / mag;
      for (let i = 0; i < raw.length; i++) {
        unit[i] = raw[i] * inv;
      }
    }

    const metaCopy = metadata && typeof metadata === 'object' ? { ...metadata } : {};

    const entry = {
      id: cleanId,
      vector: values,
      raw,
      unit,
      magnitude: mag,
      metadata: metaCopy
    };

    this._records.set(cleanId, entry);

    return {
      id: entry.id,
      vector: [...entry.vector],
      normalized: Array.from(entry.unit),
      magnitude: entry.magnitude,
      metadata: { ...entry.metadata }
    };
  }

  /**
   * Remove an embedding by ID.
   * @param {string} id
   * @returns {boolean}
   */
  removeVector(id) {
    const deleted = this._records.delete(id);
    if (deleted && this._records.size === 0 && this._fixedDimensions === null) {
      this._dimensions = null;
    }
    return deleted;
  }

  /**
   * Clear all embeddings from the index.
   */
  clear() {
    this._records.clear();
    if (this._fixedDimensions === null) {
      this._dimensions = null;
    }
  }

  /**
   * Return defensive copies of all indexed embeddings.
   */
  getAllVectors() {
    const result = [];
    for (const entry of this._records.values()) {
      result.push({
        id: entry.id,
        vector: [...entry.vector],
        normalized: Array.from(entry.unit),
        magnitude: entry.magnitude,
        metadata: { ...entry.metadata }
      });
    }
    return result;
  }

  /**
   * Execute a Top-K nearest neighbor query across all stored embeddings.
   * Uses pre-normalized Float64Array buffers for sub-millisecond inner loops.
   *
   * @param {ArrayLike<number>} targetVector
   * @param {number} [k=5]
   * @param {object} [options]
   * @param {'cosine'|'euclidean'} [options.metric='cosine']
   * @param {number|null} [options.threshold=null]
   *   For cosine: minimum similarity (>= threshold).
   *   For euclidean: maximum distance (<= threshold).
   */
  queryTopK(targetVector, k = 5, options = {}) {
    const { metric = 'cosine', threshold = null } = options;

    if (metric !== 'cosine' && metric !== 'euclidean') {
      throw new Error(`Unsupported metric "${metric}". Expected "cosine" or "euclidean".`);
    }

    const queryValues = this._validateVector(targetVector, 'targetVector');

    if (this._records.size === 0) {
      return [];
    }

    if (typeof k !== 'number' || !Number.isFinite(k) || k <= 0) {
      return [];
    }

    if (queryValues.length !== this._dimensions) {
      throw new Error(
        `Dimension mismatch: index expects ${this._dimensions}D, query has ${queryValues.length}D.`
      );
    }

    const hasThreshold = typeof threshold === 'number' && Number.isFinite(threshold);
    const dim = queryValues.length;
    const queryRaw = Float64Array.from(queryValues);

    let qMagSq = 0;
    for (let i = 0; i < dim; i++) {
      qMagSq += queryRaw[i] * queryRaw[i];
    }
    const qMag = Math.sqrt(qMagSq);
    const queryUnit = new Float64Array(dim);
    if (qMag > 0) {
      const inv = 1 / qMag;
      for (let i = 0; i < dim; i++) {
        queryUnit[i] = queryRaw[i] * inv;
      }
    }

    const matches = [];
    for (const entry of this._records.values()) {
      const raw = entry.raw;
      const unit = entry.unit;

      let dotUnit = 0;
      let distSq = 0;
      for (let i = 0; i < dim; i++) {
        dotUnit += queryUnit[i] * unit[i];
        const diff = queryRaw[i] - raw[i];
        distSq += diff * diff;
      }

      let similarity = 0;
      if (qMag > 0 && entry.magnitude > 0) {
        similarity = dotUnit > 1 ? 1 : dotUnit < -1 ? -1 : dotUnit;
      }
      const distance = Math.sqrt(distSq);

      if (hasThreshold) {
        if (metric === 'cosine' && similarity < threshold) {
          continue;
        }
        if (metric === 'euclidean' && distance > threshold) {
          continue;
        }
      }

      const clampedSim = Math.max(-1, Math.min(1, similarity));
      const angleDegrees = (Math.acos(clampedSim) * 180) / Math.PI;
      const similarityPercent =
        metric === 'cosine'
          ? Math.max(0, Math.min(100, similarity * 100))
          : (1 / (1 + distance)) * 100;

      matches.push({
        id: entry.id,
        vector: [...entry.vector],
        metadata: { ...entry.metadata },
        similarity,
        similarityPercent,
        distance,
        angleDegrees
      });
    }

    matches.sort((a, b) => {
      if (metric === 'euclidean') {
        if (a.distance !== b.distance) return a.distance - b.distance;
        if (b.similarity !== a.similarity) return b.similarity - a.similarity;
      } else {
        if (b.similarity !== a.similarity) return b.similarity - a.similarity;
        if (a.distance !== b.distance) return a.distance - b.distance;
      }
      return a.id.localeCompare(b.id);
    });

    const limit = Math.min(Math.floor(k), matches.length);
    const ranked = new Array(limit);
    for (let i = 0; i < limit; i++) {
      ranked[i] = {
        rank: i + 1,
        ...matches[i]
      };
    }

    return ranked;
  }
}

/* -------------------------------------------------------------------------- */
/* Browser DOM Controller (inert in Node.js test environments)                */
/* -------------------------------------------------------------------------- */

function formatLatencyMs(ms) {
  if (ms < 0.001) return '< 0.001 ms';
  return `${ms.toFixed(3)} ms`;
}

function getLabelForDimension(index) {
  return VR_DIMENSION_LABELS[index] || `D${index}`;
}

function createChipElement(text, title, variant = 'default') {
  const chip = document.createElement('span');
  chip.className = `vs-chip vs-chip--${variant}`;
  chip.textContent = text;
  if (title) chip.title = title;
  return chip;
}

export function initVectorSimilarityApp() {
  if (typeof document === 'undefined') return null;

  const queryInput = document.getElementById('query-vector-input');
  const thresholdSlider = document.getElementById('threshold-slider');
  const thresholdValueEl = document.getElementById('threshold-value');
  const thresholdLabelEl = document.getElementById('threshold-label');
  const topKInput = document.getElementById('top-k-input');
  const metricButtons = document.querySelectorAll('[data-metric]');
  const presetButtons = document.querySelectorAll('[data-preset]');
  const normalizeBtn = document.getElementById('normalize-query-btn');
  const runQueryBtn = document.getElementById('run-query-btn');
  const resetIndexBtn = document.getElementById('reset-index-btn');
  const queryChipsEl = document.getElementById('query-vector-chips');
  const errorBannerEl = document.getElementById('query-error');

  const statCountEl = document.getElementById('stat-vector-count');
  const statDimsEl = document.getElementById('stat-dimensions');
  const statLatencyEl = document.getElementById('stat-latency');
  const statMetricEl = document.getElementById('stat-active-metric');

  const resultsBodyEl = document.getElementById('results-tbody');
  const resultsEmptyEl = document.getElementById('results-empty');
  const resultsSummaryEl = document.getElementById('results-summary');

  const addForm = document.getElementById('add-vector-form');
  const newIdInput = document.getElementById('new-vector-id');
  const newZoneInput = document.getElementById('new-vector-zone');
  const newComponentsInput = document.getElementById('new-vector-components');
  const addFeedbackEl = document.getElementById('add-vector-feedback');

  if (!queryInput || !thresholdSlider || !resultsBodyEl) {
    return null;
  }

  const index = new VrMetaverseHubVectorIndex();
  let activeMetric = 'cosine';

  function seedDefaultEmbeddings() {
    index.clear();
    for (const item of DEFAULT_VR_EMBEDDINGS) {
      index.addVector(item.id, item.vector, item.metadata);
    }
  }

  function showError(msg) {
    if (!errorBannerEl) return;
    if (msg) {
      errorBannerEl.textContent = msg;
      errorBannerEl.hidden = false;
    } else {
      errorBannerEl.textContent = '';
      errorBannerEl.hidden = true;
    }
  }

  function syncThresholdSliderForMetric(metric) {
    if (metric === 'cosine') {
      thresholdSlider.min = '-1';
      thresholdSlider.max = '1';
      thresholdSlider.step = '0.05';
      thresholdSlider.value = '0';
      if (thresholdLabelEl) thresholdLabelEl.textContent = 'Min Cosine Similarity Threshold';
    } else {
      thresholdSlider.min = '0';
      thresholdSlider.max = '3';
      thresholdSlider.step = '0.05';
      thresholdSlider.value = '2.5';
      if (thresholdLabelEl) thresholdLabelEl.textContent = 'Max Euclidean Distance Cutoff';
    }
    updateThresholdReadout();
  }

  function updateThresholdReadout() {
    if (!thresholdValueEl) return;
    const val = Number(thresholdSlider.value);
    thresholdValueEl.textContent =
      activeMetric === 'cosine' ? `≥ ${val.toFixed(2)}` : `≤ ${val.toFixed(2)}`;
  }

  function renderQueryChips(vector) {
    if (!queryChipsEl) return;
    queryChipsEl.replaceChildren();
    const normalized = index.normalizeVector(vector);
    vector.forEach((val, idx) => {
      const label = getLabelForDimension(idx);
      const chip = createChipElement(
        `${label}: ${val.toFixed(2)}`,
        `Raw: ${val} | Unit L2: ${normalized[idx].toFixed(4)}`,
        Math.abs(val) >= 0.8 ? 'accent' : 'default'
      );
      queryChipsEl.appendChild(chip);
    });
  }

  function renderResults(results, elapsedMs, queryVector) {
    resultsBodyEl.replaceChildren();

    if (statCountEl) statCountEl.textContent = String(index.size);
    if (statDimsEl) statDimsEl.textContent = index.dimensions ? `${index.dimensions}D` : '—';
    if (statLatencyEl) statLatencyEl.textContent = formatLatencyMs(elapsedMs);
    if (statMetricEl) statMetricEl.textContent = activeMetric === 'cosine' ? 'COSINE' : 'EUCLIDEAN';

    if (resultsSummaryEl) {
      const thresholdVal = Number(thresholdSlider.value).toFixed(2);
      const condition =
        activeMetric === 'cosine' ? `cos(θ) ≥ ${thresholdVal}` : `L2 ≤ ${thresholdVal}`;
      resultsSummaryEl.textContent = `Showing ${results.length} of ${index.size} embeddings (${condition}) in ${formatLatencyMs(elapsedMs)}`;
    }

    if (results.length === 0) {
      if (resultsEmptyEl) resultsEmptyEl.hidden = false;
      return;
    }

    if (resultsEmptyEl) resultsEmptyEl.hidden = true;

    for (const row of results) {
      const tr = document.createElement('tr');
      tr.className = row.rank === 1 ? 'vs-row vs-row--top' : 'vs-row';

      // Rank cell
      const tdRank = document.createElement('td');
      const rankBadge = document.createElement('span');
      rankBadge.className = row.rank <= 3 ? `vs-rank vs-rank--${row.rank}` : 'vs-rank';
      rankBadge.textContent = `#${row.rank}`;
      tdRank.appendChild(rankBadge);

      // Identity + metadata cell
      const tdId = document.createElement('td');
      const idTitle = document.createElement('div');
      idTitle.className = 'vs-node-id';
      idTitle.textContent = row.id;
      const metaLine = document.createElement('div');
      metaLine.className = 'vs-node-meta';
      const zone = row.metadata?.zone || 'Custom Anchor';
      const proto = row.metadata?.protocol || 'WebXR';
      metaLine.textContent = `${zone} · ${proto}`;
      tdId.append(idTitle, metaLine);

      // Dimensional chips cell
      const tdVec = document.createElement('td');
      const chipList = document.createElement('div');
      chipList.className = 'vs-chip-list';
      row.vector.forEach((component, idx) => {
        const delta = Math.abs(component - queryVector[idx]);
        const variant = delta <= 0.12 ? 'match' : 'default';
        chipList.appendChild(
          createChipElement(
            `${getLabelForDimension(idx)} ${component.toFixed(2)}`,
            `${getLabelForDimension(idx)}: ${component} (Δ=${delta.toFixed(2)})`,
            variant
          )
        );
      });
      tdVec.appendChild(chipList);

      // Metric scores cell
      const tdMetrics = document.createElement('td');
      tdMetrics.className = 'vs-score-cell';
      const primaryMetric = document.createElement('div');
      primaryMetric.className = 'vs-score-primary';
      primaryMetric.textContent =
        activeMetric === 'cosine'
          ? `${row.similarity.toFixed(4)} cos`
          : `${row.distance.toFixed(4)} L2`;
      const secondaryMetric = document.createElement('div');
      secondaryMetric.className = 'vs-score-secondary';
      secondaryMetric.textContent =
        activeMetric === 'cosine'
          ? `L2 ${row.distance.toFixed(3)} · ${row.angleDegrees.toFixed(1)}°`
          : `cos ${row.similarity.toFixed(3)} · ${row.angleDegrees.toFixed(1)}°`;
      tdMetrics.append(primaryMetric, secondaryMetric);

      // Similarity progress bar cell
      const tdBar = document.createElement('td');
      const barWrap = document.createElement('div');
      barWrap.className = 'vs-progress-wrap';

      const barTrack = document.createElement('div');
      barTrack.className = 'vs-progress-track';
      barTrack.setAttribute('role', 'progressbar');
      barTrack.setAttribute('aria-valuemin', '0');
      barTrack.setAttribute('aria-valuemax', '100');
      barTrack.setAttribute('aria-valuenow', row.similarityPercent.toFixed(1));

      const barFill = document.createElement('div');
      barFill.className = 'vs-progress-fill';
      barFill.style.width = `${row.similarityPercent.toFixed(1)}%`;

      const barPct = document.createElement('span');
      barPct.className = 'vs-progress-label';
      barPct.textContent = `${row.similarityPercent.toFixed(1)}%`;

      barTrack.appendChild(barFill);
      barWrap.append(barTrack, barPct);
      tdBar.appendChild(barWrap);

      tr.append(tdRank, tdId, tdVec, tdMetrics, tdBar);
      resultsBodyEl.appendChild(tr);
    }
  }

  function executeSearch() {
    try {
      const targetVector = parseVectorInput(queryInput.value);
      const k = Math.max(1, Number.parseInt(topKInput?.value || '5', 10) || 5);
      const threshold = Number(thresholdSlider.value);

      renderQueryChips(targetVector);

      const t0 = performance.now();
      const results = index.queryTopK(targetVector, k, {
        metric: activeMetric,
        threshold
      });
      const elapsed = performance.now() - t0;

      showError('');
      renderResults(results, elapsed, targetVector);
    } catch (err) {
      showError(err.message);
      resultsBodyEl.replaceChildren();
      if (resultsEmptyEl) resultsEmptyEl.hidden = false;
    }
  }

  metricButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMetric = btn.getAttribute('data-metric');
      if (nextMetric !== 'cosine' && nextMetric !== 'euclidean') return;
      activeMetric = nextMetric;
      metricButtons.forEach((b) => {
        const isActive = b.getAttribute('data-metric') === activeMetric;
        b.classList.toggle('is-active', isActive);
        b.setAttribute('aria-pressed', String(isActive));
      });
      syncThresholdSliderForMetric(activeMetric);
      executeSearch();
    });
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-preset');
      const preset = key ? QUERY_PRESETS[key] : null;
      if (!preset) return;
      queryInput.value = preset.vector.join(', ');
      executeSearch();
    });
  });

  if (normalizeBtn) {
    normalizeBtn.addEventListener('click', () => {
      try {
        const vec = parseVectorInput(queryInput.value);
        const unit = index.normalizeVector(vec);
        queryInput.value = unit.map((n) => Number(n.toFixed(4))).join(', ');
        executeSearch();
      } catch (err) {
        showError(err.message);
      }
    });
  }

  if (runQueryBtn) {
    runQueryBtn.addEventListener('click', executeSearch);
  }

  queryInput.addEventListener('input', executeSearch);
  thresholdSlider.addEventListener('input', () => {
    updateThresholdReadout();
    executeSearch();
  });
  if (topKInput) {
    topKInput.addEventListener('input', executeSearch);
  }

  if (resetIndexBtn) {
    resetIndexBtn.addEventListener('click', () => {
      seedDefaultEmbeddings();
      if (addFeedbackEl) addFeedbackEl.textContent = 'Index reset to 10 default VR Metaverse embeddings.';
      executeSearch();
    });
  }

  if (addForm) {
    addForm.addEventListener('submit', (event) => {
      event.preventDefault();
      try {
        const id = newIdInput.value.trim();
        const zone = newZoneInput.value.trim() || 'Custom XR Node';
        const vec = parseVectorInput(newComponentsInput.value);
        const added = index.addVector(id, vec, { zone, protocol: 'WebXR-Custom' });

        if (addFeedbackEl) {
          addFeedbackEl.textContent = `Indexed "${added.id}" (${added.vector.length}D, ||v||=${added.magnitude.toFixed(3)}).`;
          addFeedbackEl.className = 'vs-feedback vs-feedback--ok';
        }
        newIdInput.value = '';
        executeSearch();
      } catch (err) {
        if (addFeedbackEl) {
          addFeedbackEl.textContent = err.message;
          addFeedbackEl.className = 'vs-feedback vs-feedback--err';
        }
      }
    });
  }

  seedDefaultEmbeddings();
  syncThresholdSliderForMetric(activeMetric);
  executeSearch();

  return { index, executeSearch };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVectorSimilarityApp);
  } else {
    initVectorSimilarityApp();
  }
}

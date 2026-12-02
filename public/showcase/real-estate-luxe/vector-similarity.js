/**
 * Real Estate Luxe — In-Browser Vector Embedding & Cosine Similarity Matcher
 * High-dimensional vector similarity engine storing architectural estate embeddings,
 * computing L2 normalization, cosine similarity, and Euclidean distance, and
 * executing Top-K nearest neighbor ranking queries in sub-millisecond loops.
 */

const EPSILON = 1e-12;

export const LUXE_DIMENSION_LABELS = Object.freeze([
  'Architectural Modernity',
  'Waterfront & Vista',
  'Privacy & Security',
  'Estate Scale',
  'Wellness & Resort',
  'Smart Automation',
]);

export const DEFAULT_LUXE_ESTATES = Object.freeze([
  {
    id: 'villa-aurelia-beverly-hills',
    vector: [0.96, 0.72, 0.94, 0.91, 0.88, 0.92],
    metadata: {
      name: 'Villa Aurelia',
      location: 'Beverly Hills, CA',
      priceUsd: 24800000,
      architecturalStyle: 'Cantilevered Glass Modern',
      sqft: 14200,
      highlight: 'Infinity-edge skyline pool, biometric vault & private screening wing',
    },
  },
  {
    id: 'carbon-beach-pavilion-malibu',
    vector: [0.91, 0.99, 0.78, 0.76, 0.85, 0.86],
    metadata: {
      name: 'Carbon Beach Pavilion',
      location: 'Malibu, CA',
      priceUsd: 31500000,
      architecturalStyle: 'Coastal Brutalist Timber',
      sqft: 9800,
      highlight: '120ft private Pacific frontage with cantilevered teak ocean deck',
    },
  },
  {
    id: 'chateau-lumiere-cote-dazur',
    vector: [0.42, 0.95, 0.91, 0.97, 0.89, 0.58],
    metadata: {
      name: 'Château Lumière',
      location: "Cap-Ferrat, Côte d'Azur",
      priceUsd: 42000000,
      architecturalStyle: 'Belle Époque Limestone',
      sqft: 18500,
      highlight: 'Mediterranean cliffside helipad, terraced botanicals & private cove',
    },
  },
  {
    id: 'red-mountain-monolith-aspen',
    vector: [0.89, 0.84, 0.96, 0.88, 0.95, 0.9],
    metadata: {
      name: 'Red Mountain Monolith',
      location: 'Aspen, CO',
      priceUsd: 28900000,
      architecturalStyle: 'Alpine Steel & Basalt',
      sqft: 12600,
      highlight: 'Heated snowmelt plaza, thermal spa grotto & ski-in gondola access',
    },
  },
  {
    id: 'skyline-triplex-manhattan',
    vector: [0.95, 0.81, 0.87, 0.68, 0.74, 0.98],
    metadata: {
      name: 'Central Park Sky Triplex',
      location: 'Manhattan, NY',
      priceUsd: 36400000,
      architecturalStyle: 'Ultra-Tall Penthouse',
      sqft: 8400,
      highlight: '360° park panorama, private express elevator & acoustic isolation',
    },
  },
  {
    id: 'villa-serbelloni-como',
    vector: [0.36, 0.96, 0.89, 0.93, 0.84, 0.52],
    metadata: {
      name: 'Villa Serbelloni Vista',
      location: 'Lake Como, Italy',
      priceUsd: 22750000,
      architecturalStyle: 'Neoclassical Lakeside',
      sqft: 15100,
      highlight: 'Private Riva boathouse, frescoed loggia & cypress promenade',
    },
  },
  {
    id: 'desert-mirage-paradise-valley',
    vector: [0.97, 0.64, 0.93, 0.89, 0.96, 0.94],
    metadata: {
      name: 'Sonoran Mirage Compound',
      location: 'Paradise Valley, AZ',
      priceUsd: 17900000,
      architecturalStyle: 'Minimalist Desert Pavilion',
      sqft: 13400,
      highlight: 'Subterranean wine cellar, zero-edge lap pool & solar microgrid',
    },
  },
  {
    id: 'bayside-glass-sanctuary-miami',
    vector: [0.92, 0.97, 0.82, 0.85, 0.91, 0.93],
    metadata: {
      name: 'Star Island Glass Sanctuary',
      location: 'Miami Beach, FL',
      priceUsd: 34200000,
      architecturalStyle: 'Tropical Contemporary',
      sqft: 13900,
      highlight: '160ft deep-water mega-yacht dock & hurricane-rated glass atrium',
    },
  },
  {
    id: 'kensington-heritage-townhouse',
    vector: [0.34, 0.38, 0.92, 0.79, 0.71, 0.77],
    metadata: {
      name: 'Kensington Palace Mews',
      location: 'London, UK',
      priceUsd: 26500000,
      architecturalStyle: 'Georgian Grade-II Listed',
      sqft: 9100,
      highlight: 'Subterranean 20m marble lap pool, private garden square & concierge',
    },
  },
  {
    id: 'pacific-cliff-atelier-big-sur',
    vector: [0.87, 0.98, 0.99, 0.64, 0.88, 0.79],
    metadata: {
      name: 'Big Sur Ridge Atelier',
      location: 'Big Sur, CA',
      priceUsd: 19400000,
      architecturalStyle: 'Organic Redwood & Bronze',
      sqft: 6800,
      highlight: 'Off-grid geothermal reserve perched 800ft above Pacific surf',
    },
  },
]);

function cloneMetadata(metadata) {
  if (metadata === null || metadata === undefined) {
    return {};
  }
  if (typeof metadata !== 'object') {
    return { label: String(metadata) };
  }
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(metadata);
    } catch {
      // Fallback to JSON clone if non-cloneable fields exist
    }
  }
  return JSON.parse(JSON.stringify(metadata));
}

function toValidatedFloat64(vector, label = 'vector') {
  const isArrayLike = Array.isArray(vector) || ArrayBuffer.isView(vector);
  if (!isArrayLike || typeof vector === 'string') {
    throw new TypeError(`${label} must be an array or TypedArray of finite numbers.`);
  }
  const len = vector.length;
  if (!Number.isInteger(len) || len === 0) {
    throw new RangeError(`${label} must contain at least one dimension.`);
  }
  const out = new Float64Array(len);
  for (let i = 0; i < len; i += 1) {
    const val = Number(vector[i]);
    if (!Number.isFinite(val)) {
      throw new RangeError(`${label}[${i}] must be a finite number (received ${vector[i]}).`);
    }
    out[i] = val;
  }
  return out;
}

function computeNorm(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    const x = vec[i];
    sumSq += x * x;
  }
  return Math.sqrt(sumSq);
}

function buildUnitVector(vec, norm) {
  const unit = new Float64Array(vec.length);
  if (norm <= EPSILON) {
    return unit;
  }
  const invNorm = 1 / norm;
  for (let i = 0; i < vec.length; i += 1) {
    unit[i] = vec[i] * invNorm;
  }
  return unit;
}

function clampCosine(value) {
  if (value > 1) return 1;
  if (value < -1) return -1;
  return value;
}

/**
 * In-memory high-dimensional vector index for Real Estate Luxe property embeddings.
 */
export class RealEstateLuxeVectorIndex {
  /**
   * @param {object} [options={}]
   * @param {number|null} [options.dimensions=null] Optional fixed vector dimensionality
   */
  constructor(options = {}) {
    this._lockedDimensions = Number.isInteger(options.dimensions) && options.dimensions > 0
      ? options.dimensions
      : null;
    this.dimensions = this._lockedDimensions;
    this._entries = new Map();
    this._records = [];
  }

  /**
   * Total number of indexed property vectors.
   * @returns {number}
   */
  get size() {
    return this._records.length;
  }

  /**
   * Normalizes a vector to unit L2 length without mutating the input.
   * Zero-magnitude vectors return a zero-filled array of equal length.
   * @param {number[]|Float32Array|Float64Array} vector
   * @returns {number[]}
   */
  normalizeVector(vector) {
    const validated = toValidatedFloat64(vector, 'vector');
    const norm = computeNorm(validated);
    const unit = buildUnitVector(validated, norm);
    return Array.from(unit);
  }

  /**
   * Adds or updates an embedding vector in the index.
   * @param {string} id Unique listing or document identifier
   * @param {number[]|Float32Array|Float64Array} vector Feature embedding
   * @param {object} [metadata={}] Associated estate metadata
   * @returns {object} Stored record summary
   */
  addVector(id, vector, metadata = {}) {
    if (typeof id !== 'string' || id.trim() === '') {
      throw new TypeError('Vector id must be a non-empty string.');
    }
    const cleanId = id.trim();
    const raw = toValidatedFloat64(vector, 'vector');

    if (this.dimensions === null) {
      this.dimensions = raw.length;
    } else if (raw.length !== this.dimensions) {
      throw new RangeError(
        `Dimension mismatch for "${cleanId}": expected ${this.dimensions}, received ${raw.length}.`
      );
    }

    const norm = computeNorm(raw);
    const unit = buildUnitVector(raw, norm);
    const safeMeta = cloneMetadata(metadata);

    const existing = this._entries.get(cleanId);
    if (existing) {
      existing.raw = raw;
      existing.unit = unit;
      existing.norm = norm;
      existing.metadata = safeMeta;
      existing.updatedAt = Date.now();
      return {
        id: existing.id,
        dimensions: raw.length,
        norm,
        vector: Array.from(raw),
        unitVector: Array.from(unit),
        metadata: cloneMetadata(safeMeta),
      };
    }

    const record = {
      id: cleanId,
      raw,
      unit,
      norm,
      metadata: safeMeta,
      addedAt: Date.now(),
    };
    this._entries.set(cleanId, record);
    this._records.push(record);

    return {
      id: record.id,
      dimensions: raw.length,
      norm,
      vector: Array.from(raw),
      unitVector: Array.from(unit),
      metadata: cloneMetadata(safeMeta),
    };
  }

  /**
   * Removes a vector by id. Resets inferred dimensions if the index becomes empty
   * and no explicit constructor dimensionality was locked.
   * @param {string} id
   * @returns {boolean}
   */
  removeVector(id) {
    if (typeof id !== 'string') return false;
    const cleanId = id.trim();
    const existing = this._entries.get(cleanId);
    if (!existing) return false;
    this._entries.delete(cleanId);
    const idx = this._records.indexOf(existing);
    if (idx !== -1) {
      this._records.splice(idx, 1);
    }
    if (this._records.length === 0) {
      this.dimensions = this._lockedDimensions;
    }
    return true;
  }

  /**
   * Clears all vectors from the index.
   */
  clear() {
    this._entries.clear();
    this._records = [];
    this.dimensions = this._lockedDimensions;
  }

  /**
   * Checks whether an id is present in the index.
   * @param {string} id
   * @returns {boolean}
   */
  hasVector(id) {
    return typeof id === 'string' && this._entries.has(id.trim());
  }

  /**
   * Retrieves a cloned copy of an indexed vector record.
   * @param {string} id
   * @returns {object|null}
   */
  getVector(id) {
    if (typeof id !== 'string') return null;
    const record = this._entries.get(id.trim());
    if (!record) return null;
    return {
      id: record.id,
      norm: record.norm,
      vector: Array.from(record.raw),
      unitVector: Array.from(record.unit),
      metadata: cloneMetadata(record.metadata),
    };
  }

  /**
   * Lists all indexed vectors as cloned snapshots.
   * @returns {object[]}
   */
  listVectors() {
    return this._records.map((record) => ({
      id: record.id,
      norm: record.norm,
      vector: Array.from(record.raw),
      unitVector: Array.from(record.unit),
      metadata: cloneMetadata(record.metadata),
    }));
  }

  /**
   * Computes exact cosine similarity in [-1, 1] between two equal-length vectors.
   * Returns 0 if either vector has zero magnitude.
   * @param {number[]|Float32Array|Float64Array} vA
   * @param {number[]|Float32Array|Float64Array} vB
   * @returns {number}
   */
  cosineSimilarity(vA, vB) {
    const a = toValidatedFloat64(vA, 'vA');
    const b = toValidatedFloat64(vB, 'vB');
    if (a.length !== b.length) {
      throw new RangeError(
        `Vector dimension mismatch in cosineSimilarity: ${a.length} vs ${b.length}.`
      );
    }

    let dot = 0;
    let magSqA = 0;
    let magSqB = 0;
    for (let i = 0; i < a.length; i += 1) {
      const av = a[i];
      const bv = b[i];
      dot += av * bv;
      magSqA += av * av;
      magSqB += bv * bv;
    }

    if (magSqA <= EPSILON * EPSILON || magSqB <= EPSILON * EPSILON) {
      return 0;
    }
    const denom = Math.sqrt(magSqA) * Math.sqrt(magSqB);
    return clampCosine(dot / denom);
  }

  /**
   * Computes Euclidean (L2) distance between two equal-length vectors.
   * @param {number[]|Float32Array|Float64Array} vA
   * @param {number[]|Float32Array|Float64Array} vB
   * @returns {number}
   */
  euclideanDistance(vA, vB) {
    const a = toValidatedFloat64(vA, 'vA');
    const b = toValidatedFloat64(vB, 'vB');
    if (a.length !== b.length) {
      throw new RangeError(
        `Vector dimension mismatch in euclideanDistance: ${a.length} vs ${b.length}.`
      );
    }

    let sumSq = 0;
    for (let i = 0; i < a.length; i += 1) {
      const diff = a[i] - b[i];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq);
  }

  /**
   * Queries the Top-K nearest neighbors using cosine similarity (default) or Euclidean distance.
   * Uses pre-normalized unit vectors for sub-millisecond inner loops.
   * @param {number[]|Float32Array|Float64Array} targetVector
   * @param {number} [k=5]
   * @param {object} [options={}]
   * @param {'cosine'|'euclidean'} [options.metric='cosine']
   * @param {number|null} [options.threshold=null] Min cosine similarity or max Euclidean distance
   * @returns {object[]}
   */
  queryTopK(targetVector, k = 5, options = {}) {
    const queryRaw = toValidatedFloat64(targetVector, 'targetVector');

    if (this._records.length === 0) {
      return [];
    }

    if (queryRaw.length !== this.dimensions) {
      throw new RangeError(
        `Query vector dimension mismatch: expected ${this.dimensions}, received ${queryRaw.length}.`
      );
    }

    const numericK = Math.floor(Number(k));
    if (!Number.isFinite(numericK) || numericK <= 0) {
      return [];
    }

    const metric = options.metric === 'euclidean' ? 'euclidean' : 'cosine';
    const hasThreshold = typeof options.threshold === 'number' && Number.isFinite(options.threshold);
    const threshold = hasThreshold ? options.threshold : null;

    const queryNorm = computeNorm(queryRaw);
    const queryUnit = buildUnitVector(queryRaw, queryNorm);
    const queryIsZero = queryNorm <= EPSILON;
    const dims = this.dimensions;
    const records = this._records;
    const count = records.length;
    const limit = Math.min(numericK, count);

    const scored = [];
    for (let i = 0; i < count; i += 1) {
      const rec = records[i];
      const recRaw = rec.raw;
      const recUnit = rec.unit;

      let dotUnit = 0;
      let distSq = 0;
      for (let d = 0; d < dims; d += 1) {
        dotUnit += queryUnit[d] * recUnit[d];
        const diff = queryRaw[d] - recRaw[d];
        distSq += diff * diff;
      }

      const similarity = (queryIsZero || rec.norm <= EPSILON) ? 0 : clampCosine(dotUnit);
      const distance = Math.sqrt(distSq);

      if (hasThreshold) {
        if (metric === 'cosine' && similarity < threshold) {
          continue;
        }
        if (metric === 'euclidean' && distance > threshold) {
          continue;
        }
      }

      scored.push({
        rec,
        similarity,
        distance,
      });
    }

    scored.sort((a, b) => {
      if (metric === 'euclidean') {
        if (a.distance !== b.distance) return a.distance - b.distance;
        if (b.similarity !== a.similarity) return b.similarity - a.similarity;
      } else {
        if (b.similarity !== a.similarity) return b.similarity - a.similarity;
        if (a.distance !== b.distance) return a.distance - b.distance;
      }
      return a.rec.id.localeCompare(b.rec.id);
    });

    const top = scored.slice(0, limit);
    return top.map((item, idx) => ({
      rank: idx + 1,
      id: item.rec.id,
      similarity: item.similarity,
      similarityPercent: Number((Math.max(0, item.similarity) * 100).toFixed(2)),
      distance: item.distance,
      vector: Array.from(item.rec.raw),
      metadata: cloneMetadata(item.rec.metadata),
    }));
  }
}

/**
 * Creates a RealEstateLuxeVectorIndex pre-populated with curated luxury estates.
 * @returns {RealEstateLuxeVectorIndex}
 */
export function createDefaultLuxeIndex() {
  const index = new RealEstateLuxeVectorIndex({ dimensions: LUXE_DIMENSION_LABELS.length });
  for (const estate of DEFAULT_LUXE_ESTATES) {
    index.addVector(estate.id, estate.vector, estate.metadata);
  }
  return index;
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller (guarded so Node.js unit tests stay side-effect free) */
/* -------------------------------------------------------------------------- */

function parseVectorInput(rawText) {
  const parts = String(rawText)
    .replaceAll('[', '')
    .replaceAll(']', '')
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    throw new RangeError('Enter at least one numeric vector component.');
  }

  return parts.map((part, idx) => {
    const value = Number(part);
    if (!Number.isFinite(value)) {
      throw new RangeError(`Invalid number at component #${idx + 1}: "${part}".`);
    }
    return value;
  });
}

function formatUsd(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return 'Price on Request';
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

function initVectorSimilarityUI() {
  const root = document.querySelector('[data-luxe-vector-matcher]');
  if (!root) return;

  const index = createDefaultLuxeIndex();
  const state = {
    metric: 'cosine',
    threshold: 0.5,
    topK: 5,
    queryVector: [0.95, 0.88, 0.9, 0.82, 0.9, 0.92],
  };

  const el = {
    queryInput: document.getElementById('query-vector-input'),
    sliderGrid: document.getElementById('dimension-sliders'),
    presetSelect: document.getElementById('query-preset-select'),
    metricCosineBtn: document.getElementById('metric-cosine'),
    metricEuclideanBtn: document.getElementById('metric-euclidean'),
    thresholdInput: document.getElementById('similarity-threshold'),
    thresholdValue: document.getElementById('threshold-value'),
    thresholdLabel: document.getElementById('threshold-label'),
    topKSelect: document.getElementById('top-k-select'),
    runBtn: document.getElementById('btn-run-query'),
    normalizeBtn: document.getElementById('btn-normalize-query'),
    resetBtn: document.getElementById('btn-reset-index'),
    addForm: document.getElementById('add-estate-form'),
    addId: document.getElementById('add-estate-id'),
    addName: document.getElementById('add-estate-name'),
    addLocation: document.getElementById('add-estate-location'),
    addPrice: document.getElementById('add-estate-price'),
    addVector: document.getElementById('add-estate-vector'),
    resultsBody: document.getElementById('results-table-body'),
    emptyState: document.getElementById('results-empty-state'),
    telemetryCount: document.getElementById('telemetry-index-size'),
    telemetryDims: document.getElementById('telemetry-dimensions'),
    telemetryLatency: document.getElementById('telemetry-latency'),
    telemetryMatches: document.getElementById('telemetry-matches'),
    statusBanner: document.getElementById('query-status-banner'),
    queryVectorChips: document.getElementById('query-vector-chips'),
  };

  function setStatus(message, isError = false) {
    el.statusBanner.textContent = message;
    el.statusBanner.dataset.state = isError ? 'error' : 'ok';
  }

  function renderDimensionSliders() {
    const dims = index.dimensions || state.queryVector.length;
    el.sliderGrid.innerHTML = '';

    for (let i = 0; i < dims; i += 1) {
      const labelText = LUXE_DIMENSION_LABELS[i] || `Dim ${i + 1}`;
      const val = Number.isFinite(state.queryVector[i]) ? state.queryVector[i] : 0;

      const wrap = document.createElement('label');
      wrap.className = 'dim-slider-card';

      const head = document.createElement('div');
      head.className = 'dim-slider-head';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = labelText;

      const valCode = document.createElement('code');
      valCode.className = 'dim-slider-value';
      valCode.textContent = val.toFixed(2);

      head.append(nameSpan, valCode);

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '-1';
      slider.max = '1';
      slider.step = '0.01';
      slider.value = String(Math.max(-1, Math.min(1, val)));
      slider.dataset.dimIndex = String(i);
      slider.setAttribute('aria-label', `${labelText} weight`);

      slider.addEventListener('input', () => {
        const nextVal = Number(slider.value);
        state.queryVector[i] = nextVal;
        valCode.textContent = nextVal.toFixed(2);
        syncQueryInputFromState();
        executeSearch();
      });

      wrap.append(head, slider);
      el.sliderGrid.appendChild(wrap);
    }
  }

  function syncQueryInputFromState() {
    el.queryInput.value = state.queryVector.map((v) => Number(v.toFixed(4))).join(', ');
    renderQueryChips();
  }

  function renderQueryChips() {
    el.queryVectorChips.innerHTML = '';
    const unit = index.normalizeVector(state.queryVector);
    state.queryVector.forEach((val, idx) => {
      const chip = document.createElement('span');
      chip.className = 'vector-chip vector-chip-query';
      const dimName = LUXE_DIMENSION_LABELS[idx] ? LUXE_DIMENSION_LABELS[idx].split(' ')[0] : `D${idx + 1}`;
      chip.innerHTML = `<span class="chip-dim">${dimName}</span><span class="chip-val">${val.toFixed(2)}</span><span class="chip-unit">u:${unit[idx].toFixed(2)}</span>`;
      el.queryVectorChips.appendChild(chip);
    });
  }

  function updateMetricControls() {
    const isCosine = state.metric === 'cosine';
    el.metricCosineBtn.setAttribute('aria-pressed', String(isCosine));
    el.metricEuclideanBtn.setAttribute('aria-pressed', String(!isCosine));
    el.metricCosineBtn.classList.toggle('is-active', isCosine);
    el.metricEuclideanBtn.classList.toggle('is-active', !isCosine);

    if (isCosine) {
      el.thresholdLabel.textContent = 'Min Cosine Similarity Threshold';
      el.thresholdInput.min = '-1';
      el.thresholdInput.max = '1';
      el.thresholdInput.step = '0.01';
      if (state.threshold > 1 || state.threshold < -1) {
        state.threshold = 0.5;
      }
      el.thresholdInput.value = String(state.threshold);
      el.thresholdValue.textContent = `${(state.threshold * 100).toFixed(0)}% (${state.threshold.toFixed(2)})`;
    } else {
      el.thresholdLabel.textContent = 'Max Euclidean Distance Threshold';
      el.thresholdInput.min = '0';
      el.thresholdInput.max = '3';
      el.thresholdInput.step = '0.05';
      if (state.threshold < 0) {
        state.threshold = 1.5;
      }
      el.thresholdInput.value = String(state.threshold);
      el.thresholdValue.textContent = `<= ${state.threshold.toFixed(2)}`;
    }
  }

  function renderResults(results, elapsedMs) {
    el.telemetryCount.textContent = String(index.size);
    el.telemetryDims.textContent = `${index.dimensions || 0}D`;
    el.telemetryLatency.textContent = `${elapsedMs.toFixed(3)} ms`;
    el.telemetryMatches.textContent = `${results.length} / Top-${state.topK}`;

    el.resultsBody.innerHTML = '';
    if (results.length === 0) {
      el.emptyState.hidden = false;
      return;
    }
    el.emptyState.hidden = true;

    for (const row of results) {
      const tr = document.createElement('tr');
      tr.className = 'ranking-row';
      if (row.rank === 1) {
        tr.classList.add('is-top-match');
      }

      const rankTd = document.createElement('td');
      rankTd.className = 'col-rank';
      rankTd.innerHTML = `<span class="rank-pill">#${row.rank}</span>`;

      const estateTd = document.createElement('td');
      estateTd.className = 'col-estate';
      const meta = row.metadata || {};
      const title = document.createElement('div');
      title.className = 'estate-title';
      title.textContent = meta.name || row.id;

      const sub = document.createElement('div');
      sub.className = 'estate-meta';
      const parts = [meta.location, meta.architecturalStyle, meta.priceUsd ? formatUsd(meta.priceUsd) : null].filter(Boolean);
      sub.textContent = parts.join(' • ') || row.id;

      estateTd.append(title, sub);

      const chipsTd = document.createElement('td');
      chipsTd.className = 'col-vectors';
      const chipList = document.createElement('div');
      chipList.className = 'vector-chip-list';
      row.vector.forEach((val, idx) => {
        const chip = document.createElement('span');
        chip.className = 'vector-chip';
        const dimShort = LUXE_DIMENSION_LABELS[idx] ? LUXE_DIMENSION_LABELS[idx].slice(0, 4).toUpperCase() : `D${idx + 1}`;
        chip.title = `${LUXE_DIMENSION_LABELS[idx] || `Dimension ${idx + 1}`}: ${val}`;
        chip.innerHTML = `<span class="chip-dim">${dimShort}</span><span class="chip-val">${val.toFixed(2)}</span>`;
        chipList.appendChild(chip);
      });
      chipsTd.appendChild(chipList);

      const simTd = document.createElement('td');
      simTd.className = 'col-similarity';
      const pct = Math.max(0, Math.min(100, row.similarity * 100));
      const barWrap = document.createElement('div');
      barWrap.className = 'similarity-meter';
      barWrap.innerHTML = `
        <div class="similarity-meter-head">
          <span class="similarity-pct">${row.similarityPercent.toFixed(1)}%</span>
          <span class="similarity-raw">cos ${row.similarity.toFixed(4)}</span>
        </div>
        <div class="similarity-bar-track" role="progressbar" aria-valuenow="${pct.toFixed(1)}" aria-valuemin="0" aria-valuemax="100">
          <div class="similarity-bar-fill" style="width: ${pct.toFixed(2)}%"></div>
        </div>
      `;
      simTd.appendChild(barWrap);

      const distTd = document.createElement('td');
      distTd.className = 'col-distance';
      distTd.innerHTML = `<code class="distance-readout">${row.distance.toFixed(4)}</code>`;

      tr.append(rankTd, estateTd, chipsTd, simTd, distTd);
      el.resultsBody.appendChild(tr);
    }
  }

  function executeSearch() {
    try {
      const t0 = performance.now();
      const results = index.queryTopK(state.queryVector, state.topK, {
        metric: state.metric,
        threshold: state.threshold,
      });
      const elapsed = performance.now() - t0;
      renderResults(results, elapsed);
      setStatus(
        `Ranked ${results.length} matching estate(s) in ${elapsed.toFixed(3)} ms using ${state.metric === 'cosine' ? 'Cosine Similarity' : 'Euclidean L2 Distance'}.`
      );
    } catch (err) {
      setStatus(err.message, true);
    }
  }

  el.runBtn.addEventListener('click', () => {
    try {
      const parsed = parseVectorInput(el.queryInput.value);
      if (index.dimensions && parsed.length !== index.dimensions) {
        throw new RangeError(`Expected ${index.dimensions} dimensions, received ${parsed.length}.`);
      }
      state.queryVector = parsed;
      renderDimensionSliders();
      renderQueryChips();
      executeSearch();
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  el.normalizeBtn.addEventListener('click', () => {
    try {
      const parsed = parseVectorInput(el.queryInput.value);
      state.queryVector = index.normalizeVector(parsed);
      syncQueryInputFromState();
      renderDimensionSliders();
      executeSearch();
      setStatus('Applied L2 unit-vector normalization to query embedding.');
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  el.presetSelect.addEventListener('change', () => {
    const presets = {
      coastal: [0.92, 0.99, 0.85, 0.82, 0.9, 0.88],
      alpine: [0.88, 0.84, 0.97, 0.9, 0.96, 0.89],
      penthouse: [0.97, 0.82, 0.88, 0.7, 0.76, 0.98],
      heritage: [0.35, 0.94, 0.92, 0.96, 0.86, 0.55],
    };
    const picked = presets[el.presetSelect.value];
    if (!picked) return;
    state.queryVector = [...picked];
    syncQueryInputFromState();
    renderDimensionSliders();
    executeSearch();
  });

  el.metricCosineBtn.addEventListener('click', () => {
    state.metric = 'cosine';
    state.threshold = 0.5;
    updateMetricControls();
    executeSearch();
  });

  el.metricEuclideanBtn.addEventListener('click', () => {
    state.metric = 'euclidean';
    state.threshold = 1.25;
    updateMetricControls();
    executeSearch();
  });

  el.thresholdInput.addEventListener('input', () => {
    state.threshold = Number(el.thresholdInput.value);
    updateMetricControls();
    executeSearch();
  });

  el.topKSelect.addEventListener('change', () => {
    state.topK = Number(el.topKSelect.value);
    executeSearch();
  });

  el.resetBtn.addEventListener('click', () => {
    index.clear();
    for (const estate of DEFAULT_LUXE_ESTATES) {
      index.addVector(estate.id, estate.vector, estate.metadata);
    }
    state.queryVector = [0.95, 0.88, 0.9, 0.82, 0.9, 0.92];
    state.metric = 'cosine';
    state.threshold = 0.5;
    state.topK = 5;
    el.topKSelect.value = '5';
    el.presetSelect.value = 'coastal';
    syncQueryInputFromState();
    renderDimensionSliders();
    updateMetricControls();
    executeSearch();
    setStatus('Restored default Real Estate Luxe portfolio embeddings.');
  });

  el.addForm.addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      const id = el.addId.value.trim();
      const name = el.addName.value.trim();
      const location = el.addLocation.value.trim();
      const priceUsd = Number(el.addPrice.value);
      const vector = parseVectorInput(el.addVector.value);

      index.addVector(id, vector, {
        name: name || id,
        location: location || 'Private Portfolio',
        priceUsd: Number.isFinite(priceUsd) && priceUsd > 0 ? priceUsd : undefined,
        architecturalStyle: 'Custom Embedding',
      });

      el.addForm.reset();
      executeSearch();
      setStatus(`Indexed "${name || id}" (${vector.length}D) into RealEstateLuxeVectorIndex.`);
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  syncQueryInputFromState();
  renderDimensionSliders();
  updateMetricControls();
  executeSearch();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVectorSimilarityUI);
  } else {
    initVectorSimilarityUI();
  }
}

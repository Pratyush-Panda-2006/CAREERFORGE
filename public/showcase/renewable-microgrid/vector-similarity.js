/**
 * SOLIS-GRID // Renewable Microgrid High-Dimensional Vector Similarity Engine
 * Pure in-browser vector index supporting cosine similarity, Euclidean distance,
 * L2 normalization, and sub-millisecond Top-K nearest-neighbor ranking.
 */

export const DIMENSION_LABELS = [
  'Solar Gen',
  'Wind Gen',
  'Battery SoC',
  'City Load',
  'Grid Freq',
  'Carbon Offset'
];

export const DEFAULT_MICROGRID_VECTORS = [
  {
    id: 'node-solar-peak-01',
    vector: [0.96, 0.22, 0.88, 0.41, 0.95, 0.94],
    metadata: {
      title: 'Desert Array Solar Peak Surplus',
      zone: 'Sector A · Mojave PV',
      regime: 'Surplus Export'
    }
  },
  {
    id: 'node-wind-gale-02',
    vector: [0.14, 0.97, 0.72, 0.58, 0.91, 0.92],
    metadata: {
      title: 'Offshore Turbine Gale Dispatch',
      zone: 'Sector B · Coastal Wind',
      regime: 'Wind Dominant'
    }
  },
  {
    id: 'node-bess-discharge-03',
    vector: [0.08, 0.31, 0.94, 0.89, 0.98, 0.85],
    metadata: {
      title: 'Lithium BESS Evening Peak Shaving',
      zone: 'Sector C · Central Storage',
      regime: 'Peak Shaving'
    }
  },
  {
    id: 'node-hybrid-nominal-04',
    vector: [0.74, 0.68, 0.76, 0.62, 0.96, 0.88],
    metadata: {
      title: 'Balanced Solar-Wind Nominal Grid',
      zone: 'Sector D · Hybrid Bus',
      regime: 'Nominal Balance'
    }
  },
  {
    id: 'node-hydro-base-05',
    vector: [0.35, 0.42, 0.81, 0.55, 0.99, 0.95],
    metadata: {
      title: 'Run-of-River Hydro Baseload',
      zone: 'Sector E · Alpine Weir',
      regime: 'Baseload Steady'
    }
  },
  {
    id: 'node-evening-ramp-06',
    vector: [0.12, 0.28, 0.34, 0.93, 0.79, 0.48],
    metadata: {
      title: 'Sunset Demand Ramp Deficit',
      zone: 'Sector F · Metro Feeder',
      regime: 'High Demand'
    }
  },
  {
    id: 'node-storm-curtail-07',
    vector: [0.05, 0.91, 0.48, 0.37, 0.64, 0.76],
    metadata: {
      title: 'Storm Curtailment & Islanding Mode',
      zone: 'Sector B · Coastal Wind',
      regime: 'Islanded Protection'
    }
  },
  {
    id: 'node-ev-v2g-08',
    vector: [0.52, 0.49, 0.86, 0.74, 0.97, 0.83],
    metadata: {
      title: 'EV Fleet V2G Frequency Buffer',
      zone: 'Sector G · Transit Depot',
      regime: 'Grid Regulation'
    }
  },
  {
    id: 'node-cold-snap-09',
    vector: [0.18, 0.39, 0.27, 0.98, 0.72, 0.41],
    metadata: {
      title: 'Winter Heating Demand Spike',
      zone: 'Sector F · North District',
      regime: 'Load Stress'
    }
  },
  {
    id: 'node-curtail-excess-10',
    vector: [0.98, 0.79, 0.99, 0.29, 0.93, 0.97],
    metadata: {
      title: 'Midday Curtailment & H2 Electrolyzer',
      zone: 'Sector A · Green H2 Hub',
      regime: 'Electrolyzer Sink'
    }
  }
];

function isSupportedVector(value) {
  if (Array.isArray(value)) return true;
  return (
    ArrayBuffer.isView(value) &&
    !(value instanceof DataView) &&
    !(typeof BigInt64Array !== 'undefined' && value instanceof BigInt64Array) &&
    !(typeof BigUint64Array !== 'undefined' && value instanceof BigUint64Array)
  );
}

function toValidatedFloat64(vector, label = 'vector') {
  if (!isSupportedVector(vector)) {
    throw new TypeError(`${label} must be a numeric Array or TypedArray.`);
  }
  const len = vector.length;
  if (len === 0) {
    throw new RangeError(`${label} must contain at least one dimension.`);
  }
  const out = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    const num = Number(vector[i]);
    if (!Number.isFinite(num)) {
      throw new RangeError(`${label}[${i}] must be a finite number.`);
    }
    out[i] = num;
  }
  return out;
}

function computeMagnitude(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const val = vec[i];
    sumSq += val * val;
  }
  return Math.sqrt(sumSq);
}

function assertSameDimensions(vA, vB) {
  if (vA.length !== vB.length) {
    throw new RangeError(
      `Vector dimension mismatch: expected ${vA.length}, received ${vB.length}.`
    );
  }
}

export function parseVectorInput(text) {
  if (typeof text !== 'string') {
    throw new TypeError('Vector input must be a string of comma-separated numbers.');
  }
  const cleaned = text.replace(/[\[\]]/g, '').trim();
  if (!cleaned) {
    throw new RangeError('Enter at least one numeric dimension.');
  }
  const tokens = cleaned.split(/[\s,;]+/).filter(Boolean);
  const values = tokens.map((token, idx) => {
    const num = Number(token);
    if (!Number.isFinite(num)) {
      throw new RangeError(`Invalid numeric value "${token}" at dimension ${idx + 1}.`);
    }
    return num;
  });
  return values;
}

export class RenewableMicrogridVectorIndex {
  /**
   * @param {Object} [options]
   * @param {number|null} [options.dimensions=null] Optional fixed dimensionality constraint.
   */
  constructor(options = {}) {
    const { dimensions = null } = options;
    if (dimensions !== null && (!Number.isInteger(dimensions) || dimensions <= 0)) {
      throw new RangeError('dimensions must be a positive integer or null.');
    }
    this._fixedDimensions = dimensions;
    this._dimensions = dimensions;
    this._entries = new Map();
  }

  get size() {
    return this._entries.size;
  }

  get dimensions() {
    return this._dimensions;
  }

  static normalizeVector(vector) {
    const vec = toValidatedFloat64(vector, 'vector');
    const mag = computeMagnitude(vec);
    const normalized = new Float64Array(vec.length);
    if (mag === 0) {
      return normalized;
    }
    const invMag = 1 / mag;
    for (let i = 0; i < vec.length; i++) {
      normalized[i] = vec[i] * invMag;
    }
    return normalized;
  }

  normalizeVector(vector) {
    return RenewableMicrogridVectorIndex.normalizeVector(vector);
  }

  /**
   * Compute exact cosine similarity in [-1, 1] between two equal-length vectors.
   * Returns 0 when either vector has zero magnitude.
   */
  static cosineSimilarity(vA, vB) {
    const a = toValidatedFloat64(vA, 'vA');
    const b = toValidatedFloat64(vB, 'vB');
    assertSameDimensions(a, b);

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

    const similarity = dot / (Math.sqrt(magSqA) * Math.sqrt(magSqB));
    return Math.max(-1, Math.min(1, similarity));
  }

  cosineSimilarity(vA, vB) {
    return RenewableMicrogridVectorIndex.cosineSimilarity(vA, vB);
  }

  /**
   * Compute Euclidean (L2) distance between two equal-length vectors.
   */
  static euclideanDistance(vA, vB) {
    const a = toValidatedFloat64(vA, 'vA');
    const b = toValidatedFloat64(vB, 'vB');
    assertSameDimensions(a, b);

    let sumSq = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = a[i] - b[i];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq);
  }

  euclideanDistance(vA, vB) {
    return RenewableMicrogridVectorIndex.euclideanDistance(vA, vB);
  }

  /**
   * Insert or update an embedding vector and its metadata in the index.
   */
  addVector(id, vector, metadata = {}) {
    if (id === undefined || id === null || String(id).trim() === '') {
      throw new TypeError('Vector id must be a non-empty string or identifier.');
    }
    if (metadata !== null && typeof metadata !== 'object') {
      throw new TypeError('metadata must be an object.');
    }

    const key = String(id).trim();
    const raw = toValidatedFloat64(vector, 'vector');

    if (this._dimensions === null) {
      this._dimensions = raw.length;
    } else if (raw.length !== this._dimensions) {
      throw new RangeError(
        `Vector dimension mismatch for "${key}": index requires ${this._dimensions}D, got ${raw.length}D.`
      );
    }

    const magnitude = computeMagnitude(raw);
    const normalized = new Float64Array(raw.length);
    if (magnitude > 0) {
      const inv = 1 / magnitude;
      for (let i = 0; i < raw.length; i++) {
        normalized[i] = raw[i] * inv;
      }
    }

    const entry = {
      id: key,
      vector: raw,
      normalized,
      magnitude,
      metadata: metadata ? { ...metadata } : {}
    };

    this._entries.set(key, entry);
    return {
      id: entry.id,
      vector: Array.from(entry.vector),
      normalized: Array.from(entry.normalized),
      magnitude: entry.magnitude,
      metadata: { ...entry.metadata }
    };
  }

  hasVector(id) {
    return this._entries.has(String(id).trim());
  }

  getVector(id) {
    const entry = this._entries.get(String(id).trim());
    if (!entry) return null;
    return {
      id: entry.id,
      vector: Array.from(entry.vector),
      normalized: Array.from(entry.normalized),
      magnitude: entry.magnitude,
      metadata: { ...entry.metadata }
    };
  }

  removeVector(id) {
    const removed = this._entries.delete(String(id).trim());
    if (this._entries.size === 0 && this._fixedDimensions === null) {
      this._dimensions = null;
    }
    return removed;
  }

  clear() {
    this._entries.clear();
    if (this._fixedDimensions === null) {
      this._dimensions = null;
    }
  }

  listVectors() {
    return Array.from(this._entries.values(), (entry) => ({
      id: entry.id,
      vector: Array.from(entry.vector),
      magnitude: entry.magnitude,
      metadata: { ...entry.metadata }
    }));
  }

  /**
   * Execute Top-K nearest-neighbor search over the stored embeddings.
   * Uses pre-normalized vectors so cosine scoring reduces to a single tight dot product.
   *
   * @param {number[]|Float32Array|Float64Array} targetVector
   * @param {number} [k=5]
   * @param {Object} [options]
   * @param {'cosine'|'euclidean'} [options.metric='cosine']
   * @param {number} [options.threshold=-Infinity]
   *   In 'cosine' mode, minimum cosine similarity in [-1, 1].
   *   In 'euclidean' mode, minimum bounded proximity score 1 / (1 + distance) in (0, 1].
   * @param {number} [options.maxDistance=Infinity] Optional Euclidean max distance cutoff.
   */
  queryTopK(targetVector, k = 5, options = {}) {
    const query = toValidatedFloat64(targetVector, 'targetVector');
    const metric = options.metric === 'euclidean' ? 'euclidean' : 'cosine';
    const threshold = options.threshold !== undefined ? Number(options.threshold) : -Infinity;
    const maxDistance = options.maxDistance !== undefined ? Number(options.maxDistance) : Infinity;

    if (!Number.isFinite(k)) {
      throw new RangeError('k must be a finite number.');
    }

    const limit = Math.floor(k);
    if (this._entries.size === 0 || limit <= 0) {
      return [];
    }

    if (this._dimensions !== null && query.length !== this._dimensions) {
      throw new RangeError(
        `Query vector dimension mismatch: index requires ${this._dimensions}D, got ${query.length}D.`
      );
    }

    const queryMag = computeMagnitude(query);
    const queryNorm = new Float64Array(query.length);
    if (queryMag > 0) {
      const invMag = 1 / queryMag;
      for (let i = 0; i < query.length; i++) {
        queryNorm[i] = query[i] * invMag;
      }
    }

    const scored = [];
    const dim = query.length;

    for (const entry of this._entries.values()) {
      const raw = entry.vector;
      const norm = entry.normalized;

      let dotNorm = 0;
      let distSq = 0;
      for (let i = 0; i < dim; i++) {
        dotNorm += queryNorm[i] * norm[i];
        const diff = query[i] - raw[i];
        distSq += diff * diff;
      }

      const cos =
        queryMag === 0 || entry.magnitude === 0
          ? 0
          : Math.max(-1, Math.min(1, dotNorm));
      const dist = Math.sqrt(distSq);
      const proximity = 1 / (1 + dist);

      if (metric === 'cosine') {
        if (cos < threshold) continue;
      } else {
        if (dist > maxDistance || proximity < threshold) continue;
      }

      const similarityPercent =
        metric === 'cosine'
          ? Math.max(0, Math.min(100, cos * 100))
          : Math.max(0, Math.min(100, proximity * 100));

      scored.push({
        id: entry.id,
        score: metric === 'cosine' ? cos : proximity,
        similarity: cos,
        cosineSimilarity: cos,
        euclideanDistance: dist,
        similarityPercent,
        vector: Array.from(raw),
        metadata: { ...entry.metadata }
      });
    }

    if (metric === 'cosine') {
      scored.sort(
        (a, b) =>
          b.cosineSimilarity - a.cosineSimilarity ||
          a.euclideanDistance - b.euclideanDistance ||
          a.id.localeCompare(b.id)
      );
    } else {
      scored.sort(
        (a, b) =>
          a.euclideanDistance - b.euclideanDistance ||
          b.cosineSimilarity - a.cosineSimilarity ||
          a.id.localeCompare(b.id)
      );
    }

    return scored.slice(0, Math.min(limit, scored.length));
  }
}

// Browser UI Controller (guarded for Node unit-test isolation)
if (typeof document !== 'undefined') {
  const index = new RenewableMicrogridVectorIndex();
  for (const preset of DEFAULT_MICROGRID_VECTORS) {
    index.addVector(preset.id, preset.vector, preset.metadata);
  }

  const $ = (id) => document.getElementById(id);

  let activeMetric = 'cosine';

  const makeEl = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const renderCorpusStats = () => {
    $('corpus-count').textContent = `${index.size} vectors`;
    $('vector-dims').textContent = `${index.dimensions ?? 0}D`;
  };

  const renderQueryChips = (vector) => {
    const host = $('query-chips');
    host.replaceChildren(
      ...vector.map((val, i) => {
        const chip = makeEl('span', 'dim-chip');
        const label = DIMENSION_LABELS[i] ?? `D${i + 1}`;
        chip.append(
          makeEl('span', 'dim-label', label),
          makeEl('span', 'dim-value', Number(val).toFixed(2))
        );
        return chip;
      })
    );
  };

  const setStatus = (message, isError = false) => {
    const el = $('query-status');
    el.textContent = message;
    el.classList.toggle('is-error', isError);
  };

  const updateThresholdLabel = () => {
    const threshold = Number($('threshold-slider').value);
    $('threshold-value').textContent =
      activeMetric === 'cosine'
        ? `${threshold.toFixed(2)} cos (${Math.round(Math.max(0, threshold) * 100)}%)`
        : `${threshold.toFixed(2)} prox (${Math.round(threshold * 100)}%)`;
  };

  const renderResults = () => {
    const tbody = $('results-body');
    const rawInput = $('query-vector-input').value;
    let queryVector;

    try {
      queryVector = parseVectorInput(rawInput);
    } catch (err) {
      setStatus(err.message, true);
      tbody.replaceChildren();
      $('query-chips').replaceChildren();
      $('latency-badge').textContent = '-- ms';
      return;
    }

    if (index.dimensions !== null && queryVector.length !== index.dimensions) {
      setStatus(
        `Dimension mismatch: index expects ${index.dimensions}D, input has ${queryVector.length}D.`,
        true
      );
      tbody.replaceChildren();
      renderQueryChips(queryVector);
      $('latency-badge').textContent = '-- ms';
      return;
    }

    renderQueryChips(queryVector);

    const k = Math.max(1, Number($('topk-select').value) || 5);
    const threshold = Number($('threshold-slider').value);

    const t0 = performance.now();
    const results = index.queryTopK(queryVector, k, {
      metric: activeMetric,
      threshold
    });
    const elapsedMs = performance.now() - t0;

    $('latency-badge').textContent = `${elapsedMs.toFixed(3)} ms`;
    setStatus(
      `Matched ${results.length} of ${index.size} microgrid embeddings in ${elapsedMs.toFixed(3)} ms (${activeMetric === 'cosine' ? 'Cosine Similarity' : 'Euclidean Distance'}).`,
      false
    );

    if (results.length === 0) {
      const emptyRow = document.createElement('tr');
      emptyRow.className = 'empty-row';
      const td = makeEl(
        'td',
        '',
        'No vectors pass the current threshold. Lower the similarity threshold or adjust the query vector.'
      );
      td.colSpan = 6;
      emptyRow.append(td);
      tbody.replaceChildren(emptyRow);
      return;
    }

    const rows = results.map((item, idx) => {
      const tr = makeEl('tr', idx === 0 ? 'rank-row is-top' : 'rank-row');

      // Rank badge
      const rankTd = makeEl('td', 'col-rank');
      rankTd.append(makeEl('span', `rank-pill rank-${Math.min(idx + 1, 4)}`, `#${idx + 1}`));

      // Node & Metadata
      const nodeTd = makeEl('td', 'col-node');
      nodeTd.append(
        makeEl('div', 'node-title', item.metadata.title || item.id),
        makeEl(
          'div',
          'node-meta',
          `${item.id}${item.metadata.zone ? ` · ${item.metadata.zone}` : ''}${item.metadata.regime ? ` · ${item.metadata.regime}` : ''}`
        )
      );

      // Dimensional Vector Chips
      const vecTd = makeEl('td', 'col-vector');
      const chipsWrap = makeEl('div', 'row-chips');
      item.vector.forEach((v, dimIdx) => {
        const chip = makeEl('span', 'dim-chip compact');
        const shortLabel = DIMENSION_LABELS[dimIdx]
          ? DIMENSION_LABELS[dimIdx].split(' ')[0]
          : `D${dimIdx + 1}`;
        chip.append(
          makeEl('span', 'dim-label', shortLabel),
          makeEl('span', 'dim-value', v.toFixed(2))
        );
        chipsWrap.append(chip);
      });
      vecTd.append(chipsWrap);

      // Cosine & Euclidean metrics
      const cosTd = makeEl('td', 'col-metric mono', item.cosineSimilarity.toFixed(4));
      const distTd = makeEl('td', 'col-metric mono', item.euclideanDistance.toFixed(4));

      // Similarity Percentage Progress Bar
      const barTd = makeEl('td', 'col-progress');
      const pct = item.similarityPercent;
      const pctLabel = `${pct.toFixed(1)}%`;
      const progressWrap = makeEl('div', 'sim-progress-wrap');
      const track = makeEl('div', 'sim-progress-track');
      const fill = makeEl('div', 'sim-progress-fill');
      fill.style.width = `${pct.toFixed(1)}%`;
      if (pct >= 85) fill.classList.add('tier-high');
      else if (pct >= 60) fill.classList.add('tier-mid');
      else fill.classList.add('tier-low');
      track.append(fill);
      progressWrap.append(track, makeEl('span', 'sim-progress-label mono', pctLabel));
      barTd.append(progressWrap);

      tr.append(rankTd, nodeTd, vecTd, cosTd, distTd, barTd);
      return tr;
    });

    tbody.replaceChildren(...rows);
  };

  // Metric toggle buttons
  document.querySelectorAll('[data-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeMetric = btn.dataset.metric === 'euclidean' ? 'euclidean' : 'cosine';
      document.querySelectorAll('[data-metric]').forEach((other) => {
        other.setAttribute('aria-pressed', String(other === btn));
      });
      updateThresholdLabel();
      renderResults();
    });
  });

  // Preset query buttons
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('query-vector-input').value = btn.dataset.preset;
      renderResults();
    });
  });

  $('query-vector-input').addEventListener('input', renderResults);
  $('topk-select').addEventListener('change', renderResults);
  $('threshold-slider').addEventListener('input', () => {
    updateThresholdLabel();
    renderResults();
  });
  $('run-query-btn').addEventListener('click', renderResults);

  // Add custom vector embedding form
  $('add-vector-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const id = $('new-id-input').value.trim();
    const title = $('new-title-input').value.trim();
    const vecStr = $('new-vector-input').value;

    try {
      const vec = parseVectorInput(vecStr);
      index.addVector(id, vec, {
        title: title || id,
        zone: 'Custom Telemetry',
        regime: 'User Ingested'
      });
      renderCorpusStats();
      renderResults();
      $('new-id-input').value = '';
      $('new-title-input').value = '';
      $('new-vector-input').value = '';
      setStatus(`Added vector "${id}" (${vec.length}D) to index.`, false);
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  renderCorpusStats();
  updateThresholdLabel();
  renderResults();
}

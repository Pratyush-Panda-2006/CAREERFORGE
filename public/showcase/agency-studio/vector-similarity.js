/**
 * AETHERIA STUDIO // In-Browser Vector Embedding & Cosine Similarity Matcher
 * High-dimensional vector similarity engine for Agency Studio.
 * Stores creative brief and design system embeddings, computes L2 normalization,
 * cosine similarity, and Euclidean distance, and executes Top-K nearest
 * neighbor ranking queries in sub-millisecond execution loops.
 */

export const DIMENSION_LABELS = Object.freeze([
  'Motion',
  'Editorial',
  'Brutalism',
  'Spatial 3D',
  'Minimal',
  'Conversion',
]);

export const DEFAULT_STUDIO_VECTORS = Object.freeze([
  {
    id: 'case-liquid-fintech',
    vector: [0.92, 0.44, 0.25, 0.88, 0.56, 0.94],
    metadata: {
      name: 'Kinetix Liquid Vault',
      category: 'FINTECH',
      client: 'Kinetix Treasury',
      signature: 'Fluid WebGL treasury dashboard engineered for institutional conversion',
    },
  },
  {
    id: 'case-swiss-monograph',
    vector: [0.24, 0.96, 0.68, 0.18, 0.93, 0.42],
    metadata: {
      name: 'Vanguard Architecture Monograph',
      category: 'EDITORIAL',
      client: 'Vanguard Press',
      signature: 'Swiss typographic grid with deliberate negative space and longform rhythm',
    },
  },
  {
    id: 'case-spatial-ai-deck',
    vector: [0.95, 0.58, 0.32, 0.97, 0.61, 0.89],
    metadata: {
      name: 'Aether Neural OS Launchpad',
      category: 'AI_SYSTEMS',
      client: 'Aether Labs',
      signature: 'Volumetric shader hero paired with crisp developer funnel telemetry',
    },
  },
  {
    id: 'case-brutalist-fashion',
    vector: [0.76, 0.82, 0.98, 0.45, 0.31, 0.71],
    metadata: {
      name: 'Noir Atelier Drop 04',
      category: 'COMMERCE',
      client: 'Noir Atelier',
      signature: 'Raw neo-brutalist lookbook with kinetic marquee and high-contrast frames',
    },
  },
  {
    id: 'case-minimal-saas',
    vector: [0.48, 0.72, 0.21, 0.29, 0.96, 0.95],
    metadata: {
      name: 'Linearity Cloud Design System',
      category: 'SAAS',
      client: 'Linearity Cloud',
      signature: 'Precision token architecture optimized for frictionless product onboarding',
    },
  },
  {
    id: 'case-webgl-museum',
    vector: [0.89, 0.85, 0.19, 0.99, 0.74, 0.36],
    metadata: {
      name: 'Louvre Spatial Archive',
      category: 'EXPERIENCE',
      client: 'Fondation Lumiere',
      signature: 'Interactive 3D exhibition walkthrough with curated curatorial essays',
    },
  },
  {
    id: 'case-kinetic-audio',
    vector: [0.91, 0.51, 0.64, 0.86, 0.68, 0.79],
    metadata: {
      name: 'Sonance Spatial Hardware',
      category: 'HARDWARE',
      client: 'Sonance Acoustics',
      signature: 'Real-time acoustic wave shaders driving flagship hardware pre-orders',
    },
  },
  {
    id: 'case-editorial-vc',
    vector: [0.18, 0.94, 0.41, 0.14, 0.91, 0.63],
    metadata: {
      name: 'Meridian Venture Thesis',
      category: 'EDITORIAL',
      client: 'Meridian Partners',
      signature: 'Restrained serif narrative portal built for deep founder memos',
    },
  },
  {
    id: 'case-cyber-protocol',
    vector: [0.67, 0.55, 0.89, 0.62, 0.49, 0.88],
    metadata: {
      name: 'Zero-Trust Protocol Hub',
      category: 'SECURITY',
      client: 'Bastion Mesh',
      signature: 'Tactical mono interface combining brutalist contrast with enterprise trust',
    },
  },
  {
    id: 'case-commerce-flagship',
    vector: [0.81, 0.79, 0.52, 0.64, 0.72, 0.91],
    metadata: {
      name: 'Solstice Flagship Lookbook',
      category: 'COMMERCE',
      client: 'Solstice Objects',
      signature: 'Editorial commerce storytelling with sub-second tactile checkout flows',
    },
  },
]);

export const QUERY_PRESETS = Object.freeze([
  {
    id: 'preset-spatial-ai',
    label: 'Spatial AI Launch',
    vector: [0.94, 0.56, 0.30, 0.96, 0.60, 0.90],
  },
  {
    id: 'preset-swiss-minimal',
    label: 'Swiss Editorial Minimal',
    vector: [0.20, 0.95, 0.50, 0.15, 0.94, 0.52],
  },
  {
    id: 'preset-brutalist-avant',
    label: 'Brutalist Avant-Garde',
    vector: [0.75, 0.80, 0.97, 0.45, 0.30, 0.70],
  },
  {
    id: 'preset-saas-velocity',
    label: 'High-Converting SaaS',
    vector: [0.52, 0.70, 0.22, 0.32, 0.93, 0.96],
  },
]);

/**
 * Validates and converts a numeric sequence into a Float64Array.
 * @param {ArrayLike<number>} vector
 * @param {string} [label='Vector']
 * @returns {Float64Array}
 */
function toValidatedFloat64Array(vector, label = 'Vector') {
  if (
    vector == null ||
    typeof vector === 'string' ||
    typeof vector.length !== 'number'
  ) {
    throw new TypeError(`${label} must be a numeric array or TypedArray.`);
  }

  const len = vector.length;
  if (!Number.isInteger(len) || len <= 0) {
    throw new RangeError(`${label} must contain at least 1 dimension.`);
  }

  const out = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    const rawVal = vector[i];
    if (rawVal === '' || rawVal === null || typeof rawVal === 'boolean') {
      throw new RangeError(`${label} contains non-numeric value at index ${i}.`);
    }
    const val = Number(rawVal);
    if (!Number.isFinite(val)) {
      throw new RangeError(`${label} contains non-finite value at index ${i}.`);
    }
    out[i] = val;
  }
  return out;
}

/**
 * Parses comma, space, or semicolon separated numeric strings into a number[].
 * Supports optional surrounding brackets like "[0.94, 0.56, 0.30]".
 * @param {string} rawInput
 * @returns {number[]}
 */
export function parseVectorInput(rawInput) {
  if (typeof rawInput !== 'string') {
    throw new TypeError('Vector input must be a string.');
  }

  const cleaned = rawInput.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
  if (!cleaned) {
    throw new RangeError('Vector input cannot be empty.');
  }

  const tokens = cleaned.split(/[\s,;]+/).filter(Boolean);
  if (tokens.length === 0) {
    throw new RangeError('Vector input must contain numeric dimensions.');
  }

  const parsed = new Array(tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    const num = Number(tokens[i]);
    if (!Number.isFinite(num)) {
      throw new RangeError(`Invalid dimension "${tokens[i]}" at position ${i + 1}.`);
    }
    parsed[i] = num;
  }

  return parsed;
}

/**
 * In-memory high-dimensional vector index supporting L2 normalization,
 * cosine similarity, Euclidean distance, and Top-K nearest neighbor queries.
 */
export class AgencyStudioVectorIndex {
  #entries = new Map();
  #dimensions = null;
  #fixedDimensions = null;

  /**
   * @param {object} [options]
   * @param {number|null} [options.dimensions=null] Optional fixed dimensionality constraint.
   */
  constructor(options = {}) {
    if (options.dimensions !== undefined && options.dimensions !== null) {
      if (!Number.isInteger(options.dimensions) || options.dimensions <= 0) {
        throw new RangeError('Dimensions must be a positive integer.');
      }
      this.#dimensions = options.dimensions;
      this.#fixedDimensions = options.dimensions;
    }
  }

  /** @returns {number} Number of indexed vectors. */
  get size() {
    return this.#entries.size;
  }

  /** @returns {number|null} Configured or inferred vector dimensionality. */
  get dimensions() {
    return this.#dimensions;
  }

  /**
   * Computes L2 norm (magnitude) of a vector.
   * @param {Float64Array} typedVec
   * @returns {number}
   */
  #magnitude(typedVec) {
    let sumSq = 0;
    for (let i = 0; i < typedVec.length; i++) {
      const v = typedVec[i];
      sumSq += v * v;
    }
    return Math.sqrt(sumSq);
  }

  /**
   * Normalizes a vector to unit L2 length. Safely preserves zero-magnitude vectors.
   * @param {ArrayLike<number>} vector
   * @returns {Float64Array}
   */
  normalizeVector(vector) {
    const vec = toValidatedFloat64Array(vector, 'Vector');
    const mag = this.#magnitude(vec);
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

  /**
   * Inserts or updates a document embedding in the index.
   * @param {string} id Unique identifier for the studio brief or case study.
   * @param {ArrayLike<number>} vector Embedding vector.
   * @param {Record<string, unknown>} [metadata={}] Optional metadata payload.
   * @returns {{ id: string, vector: number[], normalized: number[], magnitude: number, metadata: Record<string, unknown> }}
   */
  addVector(id, vector, metadata = {}) {
    if (typeof id !== 'string' || !id.trim()) {
      throw new TypeError('Vector id must be a non-empty string.');
    }
    if (metadata !== null && (typeof metadata !== 'object' || Array.isArray(metadata))) {
      throw new TypeError('Metadata must be a plain object.');
    }

    const cleanId = id.trim();
    const raw = toValidatedFloat64Array(vector, `Vector "${cleanId}"`);

    if (this.#dimensions === null) {
      this.#dimensions = raw.length;
    } else if (raw.length !== this.#dimensions) {
      throw new RangeError(
        `Dimension mismatch for "${cleanId}": expected ${this.#dimensions}, received ${raw.length}.`
      );
    }

    const magnitude = this.#magnitude(raw);
    const unit = new Float64Array(raw.length);
    if (magnitude > 0) {
      const invMag = 1 / magnitude;
      for (let i = 0; i < raw.length; i++) {
        unit[i] = raw[i] * invMag;
      }
    }

    const stored = {
      id: cleanId,
      raw,
      unit,
      magnitude,
      metadata: metadata ? { ...metadata } : {},
    };
    this.#entries.set(cleanId, stored);

    return {
      id: stored.id,
      vector: Array.from(stored.raw),
      normalized: Array.from(stored.unit),
      magnitude: stored.magnitude,
      metadata: { ...stored.metadata },
    };
  }

  /**
   * Removes a vector by id. Resets inferred dimensions when the index becomes empty.
   * @param {string} id
   * @returns {boolean}
   */
  removeVector(id) {
    if (typeof id !== 'string') return false;
    const deleted = this.#entries.delete(id.trim());
    if (deleted && this.#entries.size === 0) {
      this.#dimensions = this.#fixedDimensions;
    }
    return deleted;
  }

  /**
   * Clears all indexed vectors and resets inferred dimensionality if unbounded.
   */
  clear() {
    this.#entries.clear();
    this.#dimensions = this.#fixedDimensions;
  }

  /**
   * Returns a defensive snapshot of all indexed entries.
   * @returns {Array<{ id: string, vector: number[], normalized: number[], magnitude: number, metadata: Record<string, unknown> }>}
   */
  listVectors() {
    const out = [];
    for (const entry of this.#entries.values()) {
      out.push({
        id: entry.id,
        vector: Array.from(entry.raw),
        normalized: Array.from(entry.unit),
        magnitude: entry.magnitude,
        metadata: { ...entry.metadata },
      });
    }
    return out;
  }

  /**
   * Computes exact cosine similarity between two vectors in [-1, 1].
   * Returns 0 cleanly when either vector has zero magnitude.
   * @param {ArrayLike<number>} vA
   * @param {ArrayLike<number>} vB
   * @returns {number}
   */
  cosineSimilarity(vA, vB) {
    const a = toValidatedFloat64Array(vA, 'Vector A');
    const b = toValidatedFloat64Array(vB, 'Vector B');

    if (a.length !== b.length) {
      throw new RangeError(`Vector dimension mismatch: ${a.length} !== ${b.length}.`);
    }

    let dot = 0;
    let magSqA = 0;
    let magSqB = 0;

    for (let i = 0; i < a.length; i++) {
      const va = a[i];
      const vb = b[i];
      dot += va * vb;
      magSqA += va * va;
      magSqB += vb * vb;
    }

    if (magSqA === 0 || magSqB === 0) {
      return 0;
    }

    const rawCos = dot / (Math.sqrt(magSqA) * Math.sqrt(magSqB));
    if (rawCos > 1) return 1;
    if (rawCos < -1) return -1;
    return rawCos;
  }

  /**
   * Computes Euclidean (L2) distance between two equal-dimension vectors.
   * @param {ArrayLike<number>} vA
   * @param {ArrayLike<number>} vB
   * @returns {number}
   */
  euclideanDistance(vA, vB) {
    const a = toValidatedFloat64Array(vA, 'Vector A');
    const b = toValidatedFloat64Array(vB, 'Vector B');

    if (a.length !== b.length) {
      throw new RangeError(`Vector dimension mismatch: ${a.length} !== ${b.length}.`);
    }

    let sumSq = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = a[i] - b[i];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq);
  }

  /**
   * Queries Top-K nearest neighbors using cosine similarity or Euclidean distance.
   * Uses pre-normalized Float64Array buffers for sub-millisecond inner loops.
   * @param {ArrayLike<number>} targetVector
   * @param {number} [k=5]
   * @param {object} [options]
   * @param {'cosine'|'euclidean'} [options.metric='cosine']
   * @param {number} [options.threshold=-1] Minimum cosine similarity filter in [-1, 1].
   * @returns {Array<{
   *   rank: number,
   *   id: string,
   *   score: number,
   *   cosineSimilarity: number,
   *   euclideanDistance: number,
   *   similarityPercent: number,
   *   vector: number[],
   *   metadata: Record<string, unknown>
   * }>}
   */
  queryTopK(targetVector, k = 5, options = {}) {
    const target = toValidatedFloat64Array(targetVector, 'Target vector');

    if (typeof k !== 'number' || Number.isNaN(k) || k <= 0) {
      return [];
    }

    const flooredK = k === Infinity ? Infinity : Math.floor(k);
    if (flooredK <= 0 || this.#entries.size === 0) {
      return [];
    }

    const metric = options.metric === 'euclidean' ? 'euclidean' : 'cosine';
    const threshold =
      typeof options.threshold === 'number' && Number.isFinite(options.threshold)
        ? options.threshold
        : -1;

    if (target.length !== this.#dimensions) {
      throw new RangeError(
        `Query vector dimension mismatch: expected ${this.#dimensions}, received ${target.length}.`
      );
    }

    const dim = target.length;
    const targetMag = this.#magnitude(target);
    const targetUnit = new Float64Array(dim);
    const targetHasMag = targetMag > 0;
    if (targetHasMag) {
      const inv = 1 / targetMag;
      for (let i = 0; i < dim; i++) {
        targetUnit[i] = target[i] * inv;
      }
    }

    const candidates = [];
    for (const entry of this.#entries.values()) {
      const entryRaw = entry.raw;
      const entryUnit = entry.unit;

      let dot = 0;
      let distSq = 0;

      if (targetHasMag && entry.magnitude > 0) {
        for (let i = 0; i < dim; i++) {
          dot += targetUnit[i] * entryUnit[i];
          const diff = target[i] - entryRaw[i];
          distSq += diff * diff;
        }
      } else {
        for (let i = 0; i < dim; i++) {
          const diff = target[i] - entryRaw[i];
          distSq += diff * diff;
        }
      }

      if (dot > 1) dot = 1;
      else if (dot < -1) dot = -1;

      const cosSim = targetHasMag && entry.magnitude > 0 ? dot : 0;
      if (cosSim < threshold) {
        continue;
      }

      const eucDist = Math.sqrt(distSq);
      candidates.push({
        entry,
        score: metric === 'cosine' ? cosSim : eucDist,
        cosineSimilarity: cosSim,
        euclideanDistance: eucDist,
      });
    }

    candidates.sort((a, b) => {
      if (metric === 'cosine') {
        const diff = b.cosineSimilarity - a.cosineSimilarity;
        return diff !== 0 ? diff : a.entry.id.localeCompare(b.entry.id);
      }
      const diff = a.euclideanDistance - b.euclideanDistance;
      return diff !== 0 ? diff : a.entry.id.localeCompare(b.entry.id);
    });

    const limit = Math.min(flooredK, candidates.length);
    const topK = new Array(limit);
    for (let i = 0; i < limit; i++) {
      const { entry, score, cosineSimilarity, euclideanDistance } = candidates[i];
      const similarityPercent =
        metric === 'cosine'
          ? Math.max(0, Math.min(100, ((cosineSimilarity + 1) / 2) * 100))
          : Math.max(0, Math.min(100, (1 / (1 + euclideanDistance)) * 100));

      topK[i] = {
        rank: i + 1,
        id: entry.id,
        score,
        cosineSimilarity,
        euclideanDistance,
        similarityPercent,
        vector: Array.from(entry.raw),
        metadata: { ...entry.metadata },
      };
    }
    return topK;
  }
}

/**
 * Escapes HTML special characters for safe DOM rendering.
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Mounts the interactive Agency Studio vector similarity workspace.
 * @param {HTMLElement} root
 */
export function mountVectorSimilarity(root) {
  if (!root) return null;

  const index = new AgencyStudioVectorIndex();
  const seedIndex = () => {
    index.clear();
    for (const item of DEFAULT_STUDIO_VECTORS) {
      index.addVector(item.id, item.vector, item.metadata);
    }
  };
  seedIndex();

  let currentMetric = 'cosine';
  let customCounter = 1;

  const el = (id) => root.querySelector(`#${id}`);
  const queryInput = el('query-vector-input');
  const thresholdSlider = el('threshold-slider');
  const thresholdValue = el('threshold-value');
  const topKInput = el('topk-input');
  const metricCosineBtn = el('metric-cosine');
  const metricEuclideanBtn = el('metric-euclidean');
  const queryChipsEl = el('query-vector-chips');
  const presetRowEl = el('query-preset-row');
  const resultsBody = el('results-table-body');
  const emptyStateEl = el('results-empty-state');
  const errorBanner = el('query-error-banner');
  const latencyBadge = el('telemetry-latency');
  const indexSizeBadge = el('telemetry-index-size');
  const dimensionsBadge = el('telemetry-dimensions');
  const matchCountBadge = el('telemetry-match-count');
  const addForm = el('add-vector-form');
  const addIdInput = el('add-vector-id');
  const addNameInput = el('add-vector-name');
  const addCategoryInput = el('add-vector-category');
  const addValuesInput = el('add-vector-values');
  const normalizeBtn = el('btn-normalize-query');
  const resetBtn = el('btn-reset-index');

  const getDimLabel = (idx) => DIMENSION_LABELS[idx] ?? `D${idx + 1}`;

  const renderVectorChips = (vector) =>
    vector
      .map((val, idx) => {
        const fillPct = Math.max(0, Math.min(100, Math.abs(val) * 100));
        return `
          <span class="vector-chip" title="${escapeHtml(getDimLabel(idx))}: ${val.toFixed(3)}">
            <span class="chip-dim">${escapeHtml(getDimLabel(idx))}</span>
            <span class="chip-val">${val.toFixed(2)}</span>
            <span class="chip-bar" aria-hidden="true"><span class="chip-bar-fill" style="width:${fillPct.toFixed(0)}%"></span></span>
          </span>`;
      })
      .join('');

  const showError = (message) => {
    if (!errorBanner) return;
    if (!message) {
      errorBanner.hidden = true;
      errorBanner.textContent = '';
      return;
    }
    errorBanner.hidden = false;
    errorBanner.textContent = message;
  };

  const updateThresholdReadout = (threshold) => {
    if (!thresholdValue) return;
    const pct = Math.round(((threshold + 1) / 2) * 100);
    thresholdValue.textContent = `${threshold.toFixed(2)} (${pct}%)`;
  };

  const renderPresets = () => {
    if (!presetRowEl) return;
    presetRowEl.innerHTML = QUERY_PRESETS.map(
      (preset) => `
        <button
          type="button"
          class="btn-preset"
          data-preset-id="${escapeHtml(preset.id)}"
        >
          ${escapeHtml(preset.label)}
        </button>`
    ).join('');

    presetRowEl.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-preset-id]');
      if (!btn || !queryInput) return;
      const preset = QUERY_PRESETS.find((item) => item.id === btn.dataset.presetId);
      if (!preset) return;
      queryInput.value = preset.vector.map((n) => n.toFixed(2)).join(', ');
      runQuery();
    });
  };

  const renderResults = (results) => {
    if (!resultsBody || !emptyStateEl) return;

    if (results.length === 0) {
      resultsBody.innerHTML = '';
      emptyStateEl.hidden = false;
      return;
    }

    emptyStateEl.hidden = true;
    resultsBody.innerHTML = results
      .map((row) => {
        const name = row.metadata?.name ?? row.id;
        const category = row.metadata?.category ?? 'BRIEF';
        const client = row.metadata?.client ?? 'Studio Archive';
        const signature = row.metadata?.signature ?? '';
        const pct = row.similarityPercent.toFixed(1);
        const primaryScoreLabel =
          currentMetric === 'cosine'
            ? `cos &theta; ${row.cosineSimilarity.toFixed(4)}`
            : `L2 ${row.euclideanDistance.toFixed(4)}`;
        const secondaryScoreLabel =
          currentMetric === 'cosine'
            ? `L2: ${row.euclideanDistance.toFixed(3)}`
            : `cos &theta;: ${row.cosineSimilarity.toFixed(3)}`;
        const isTop = row.rank === 1;

        return `
          <tr class="ranking-row${isTop ? ' is-top-match' : ''}">
            <td class="col-rank" data-label="Rank">
              <span class="rank-badge${isTop ? ' rank-gold' : ''}">#${row.rank}</span>
            </td>
            <td class="col-doc" data-label="Creative Brief">
              <div class="doc-title-row">
                <strong class="doc-name">${escapeHtml(name)}</strong>
                <span class="category-badge">${escapeHtml(category)}</span>
              </div>
              <div class="doc-meta-line">
                <span class="doc-id">${escapeHtml(row.id)}</span>
                <span class="doc-sep">&middot;</span>
                <span class="doc-client">${escapeHtml(client)}</span>
              </div>
              ${signature ? `<p class="doc-signature">${escapeHtml(signature)}</p>` : ''}
            </td>
            <td class="col-chips" data-label="Embedding Dimensions">
              <div class="vector-chip-list">
                ${renderVectorChips(row.vector)}
              </div>
            </td>
            <td class="col-score" data-label="Metric Score">
              <div class="score-primary">${primaryScoreLabel}</div>
              <div class="score-secondary">${secondaryScoreLabel}</div>
            </td>
            <td class="col-progress" data-label="Similarity Match">
              <div class="similarity-meter">
                <div class="meter-header">
                  <span class="meter-pct">${pct}%</span>
                  <span class="meter-tag">${currentMetric === 'cosine' ? 'Angular Match' : 'L2 Proximity'}</span>
                </div>
                <div
                  class="progress-track"
                  role="progressbar"
                  aria-valuenow="${Math.round(row.similarityPercent)}"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-label="Similarity match ${pct}%"
                >
                  <div class="progress-fill" style="width: ${pct}%"></div>
                </div>
              </div>
            </td>
          </tr>`;
      })
      .join('');
  };

  const runQuery = () => {
    const threshold = Number(thresholdSlider?.value ?? 0);
    updateThresholdReadout(threshold);

    if (indexSizeBadge) indexSizeBadge.textContent = String(index.size);
    if (dimensionsBadge) {
      dimensionsBadge.textContent = index.dimensions ? `${index.dimensions}D` : '—';
    }

    let parsedQuery;
    try {
      parsedQuery = parseVectorInput(queryInput?.value ?? '');
    } catch (err) {
      showError(err.message);
      if (queryChipsEl) queryChipsEl.innerHTML = '';
      if (matchCountBadge) matchCountBadge.textContent = '0';
      return;
    }

    if (queryChipsEl) {
      queryChipsEl.innerHTML = renderVectorChips(parsedQuery);
    }

    const rawK = Number(topKInput?.value ?? 5);
    const k = Number.isFinite(rawK) && rawK > 0 ? Math.floor(rawK) : 5;

    try {
      const start = performance.now();
      const results = index.queryTopK(parsedQuery, k, {
        metric: currentMetric,
        threshold,
      });
      const elapsed = performance.now() - start;

      showError('');
      if (latencyBadge) latencyBadge.textContent = `${elapsed.toFixed(3)} ms`;
      if (matchCountBadge) matchCountBadge.textContent = String(results.length);
      renderResults(results);
    } catch (err) {
      showError(err.message);
      if (matchCountBadge) matchCountBadge.textContent = '0';
      renderResults([]);
    }
  };

  const setMetric = (metric) => {
    currentMetric = metric === 'euclidean' ? 'euclidean' : 'cosine';
    const isCosine = currentMetric === 'cosine';
    if (metricCosineBtn) {
      metricCosineBtn.classList.toggle('is-active', isCosine);
      metricCosineBtn.setAttribute('aria-pressed', String(isCosine));
    }
    if (metricEuclideanBtn) {
      metricEuclideanBtn.classList.toggle('is-active', !isCosine);
      metricEuclideanBtn.setAttribute('aria-pressed', String(!isCosine));
    }
    runQuery();
  };

  metricCosineBtn?.addEventListener('click', () => setMetric('cosine'));
  metricEuclideanBtn?.addEventListener('click', () => setMetric('euclidean'));
  queryInput?.addEventListener('input', runQuery);
  thresholdSlider?.addEventListener('input', runQuery);
  topKInput?.addEventListener('input', runQuery);

  normalizeBtn?.addEventListener('click', () => {
    try {
      const parsed = parseVectorInput(queryInput?.value ?? '');
      const unit = index.normalizeVector(parsed);
      if (queryInput) {
        queryInput.value = Array.from(unit, (v) => v.toFixed(3)).join(', ');
      }
      runQuery();
    } catch (err) {
      showError(err.message);
    }
  });

  resetBtn?.addEventListener('click', () => {
    seedIndex();
    showError('');
    runQuery();
  });

  addForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      const rawId = addIdInput?.value.trim() || `case-custom-${customCounter++}`;
      const rawName = addNameInput?.value.trim() || `Custom Brief #${customCounter - 1}`;
      const category = addCategoryInput?.value || 'CUSTOM';
      const vector = parseVectorInput(addValuesInput?.value ?? '');

      index.addVector(rawId, vector, {
        name: rawName,
        category,
        client: 'Custom Studio Entry',
        signature: 'User-indexed creative embedding vector',
      });

      if (addIdInput) addIdInput.value = '';
      if (addNameInput) addNameInput.value = '';
      showError('');
      runQuery();
    } catch (err) {
      showError(err.message);
    }
  });

  renderPresets();
  runQuery();
  return index;
}

if (typeof document !== 'undefined') {
  const boot = () => {
    const root = document.querySelector('[data-agency-studio-vector]');
    if (root) mountVectorSimilarity(root);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}

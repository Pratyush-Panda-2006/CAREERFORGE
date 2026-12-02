/**
 * VORTEX ARENA // In-Browser Vector Embedding & Cosine Similarity Matcher
 * High-dimensional vector similarity engine for Gaming Esports Hub.
 * Stores tactical & player document embeddings, computes L2 normalization,
 * cosine similarity, and Euclidean distance, and executes Top-K nearest
 * neighbor ranking queries in sub-millisecond loops.
 */

export const DIMENSION_LABELS = Object.freeze([
  'Aggression',
  'Utility',
  'Clutch',
  'Econ IQ',
  'Map Ctrl',
  'Aim Acc',
]);

export const DEFAULT_ESPORTS_VECTORS = Object.freeze([
  {
    id: 'pro-zephyr-duelist',
    vector: [0.96, 0.42, 0.84, 0.55, 0.63, 0.95],
    metadata: {
      name: 'Zephyr // Entry Duelist',
      role: 'DUELIST',
      team: 'Vortex Prime',
      signature: 'First-contact site breach & crisp micro-flicks',
    },
  },
  {
    id: 'pro-nyx-sentinel',
    vector: [0.31, 0.88, 0.81, 0.86, 0.94, 0.72],
    metadata: {
      name: 'Nyx // Site Anchor',
      role: 'SENTINEL',
      team: 'Obsidian Five',
      signature: 'Lockdown flank denial & post-plant delay setups',
    },
  },
  {
    id: 'pro-kestrel-igl',
    vector: [0.54, 0.91, 0.77, 0.97, 0.95, 0.68],
    metadata: {
      name: 'Kestrel // Tactical IGL',
      role: 'IGL',
      team: 'Aegis Protocol',
      signature: 'Mid-round macro pivots & anti-eco discipline',
    },
  },
  {
    id: 'pro-solaris-initiator',
    vector: [0.74, 0.95, 0.69, 0.78, 0.82, 0.79],
    metadata: {
      name: 'Solaris // Flash Initiator',
      role: 'INITIATOR',
      team: 'Solar Flare',
      signature: 'Timed pop-flashes & info-gathering recon',
    },
  },
  {
    id: 'pro-mire-controller',
    vector: [0.38, 0.94, 0.74, 0.89, 0.92, 0.71],
    metadata: {
      name: 'Mire // Smoke Controller',
      role: 'CONTROLLER',
      team: 'Phantom Grid',
      signature: 'One-way smoke walls & choke-point denial',
    },
  },
  {
    id: 'pro-vandal-operator',
    vector: [0.68, 0.34, 0.91, 0.62, 0.58, 0.98],
    metadata: {
      name: 'Vandal // Precision Sniper',
      role: 'DUELIST',
      team: 'Apex Zero',
      signature: 'Long-angle pick specialist & 1vX clutch closer',
    },
  },
  {
    id: 'pro-echo-lurker',
    vector: [0.61, 0.57, 0.89, 0.81, 0.91, 0.84],
    metadata: {
      name: 'Echo // Shadow Lurker',
      role: 'SENTINEL',
      team: 'Nightfall EU',
      signature: 'Late-round rotation punisher & timing reads',
    },
  },
  {
    id: 'pro-blitz-flex',
    vector: [0.85, 0.78, 0.75, 0.71, 0.76, 0.86],
    metadata: {
      name: 'Blitz // Aggressive Flex',
      role: 'INITIATOR',
      team: 'Nova Strikers',
      signature: 'Second-entry trade fragger & utility chain',
    },
  },
  {
    id: 'pro-aegis-support',
    vector: [0.24, 0.96, 0.66, 0.93, 0.87, 0.64],
    metadata: {
      name: 'Aegis // Utility Support',
      role: 'CONTROLLER',
      team: 'Cobalt Core',
      signature: 'High-assist defensive setups & buy-round drop lead',
    },
  },
  {
    id: 'pro-nova-clutch',
    vector: [0.71, 0.65, 0.97, 0.79, 0.74, 0.91],
    metadata: {
      name: 'Nova // Clutch Specialist',
      role: 'IGL',
      team: 'Vortex Prime',
      signature: '1v3 ice-cold defuse conversions & retake caller',
    },
  },
]);

export const QUERY_PRESETS = Object.freeze([
  {
    id: 'preset-entry',
    label: 'Hyper-Aggressive Entry',
    vector: [0.95, 0.40, 0.82, 0.52, 0.60, 0.94],
  },
  {
    id: 'preset-igl',
    label: 'Mastermind IGL',
    vector: [0.50, 0.92, 0.76, 0.96, 0.95, 0.68],
  },
  {
    id: 'preset-anchor',
    label: 'Site Anchor / Controller',
    vector: [0.30, 0.92, 0.75, 0.88, 0.93, 0.70],
  },
  {
    id: 'preset-clutch',
    label: '1vX Clutch Closer',
    vector: [0.70, 0.58, 0.96, 0.76, 0.72, 0.93],
  },
]);

/**
 * Validates and converts a vector-like sequence into a Float64Array.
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
    const val = Number(vector[i]);
    if (!Number.isFinite(val)) {
      throw new RangeError(`${label} contains non-finite value at index ${i}.`);
    }
    out[i] = val;
  }
  return out;
}

/**
 * Parses comma, space, or semicolon separated numeric strings into a number[].
 * Supports optional surrounding brackets like "[0.9, 0.4, 0.8]".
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
 * cosine similarity, Euclidean distance, and Top-K nearest neighbor search.
 */
export class GamingEsportsHubVectorIndex {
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
   * @param {string} id Unique identifier for the document/player profile.
   * @param {ArrayLike<number>} vector Embedding vector.
   * @param {Record<string, unknown>} [metadata={}] Optional metadata payload.
   * @returns {{ id: string, vector: number[], normalized: number[], magnitude: number, metadata: Record<string, unknown> }}
   */
  addVector(id, vector, metadata = {}) {
    if (typeof id !== 'string' || !id.trim()) {
      throw new TypeError('Vector id must be a non-empty string.');
    }
    if (metadata !== null && (typeof metadata !== 'object' || Array.isArray(metadata))) {
      throw new TypeError('Metadata must be an object.');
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
   * Removes a vector by id.
   * @param {string} id
   * @returns {boolean}
   */
  removeVector(id) {
    if (typeof id !== 'string') return false;
    return this.#entries.delete(id.trim());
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
   * Returns 0 cleanly if either vector has zero magnitude.
   * @param {ArrayLike<number>} vA
   * @param {ArrayLike<number>} vB
   * @returns {number}
   */
  cosineSimilarity(vA, vB) {
    const a = toValidatedFloat64Array(vA, 'Vector A');
    const b = toValidatedFloat64Array(vB, 'Vector B');

    if (a.length !== b.length) {
      throw new RangeError(
        `Vector dimension mismatch: ${a.length} !== ${b.length}.`
      );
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
      throw new RangeError(
        `Vector dimension mismatch: ${a.length} !== ${b.length}.`
      );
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
   * @param {number} [options.threshold=-1] Minimum cosine similarity filter ([-1, 1]).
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
    if (flooredK <= 0) {
      return [];
    }

    if (this.#entries.size === 0) {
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
    if (targetMag > 0) {
      const inv = 1 / targetMag;
      for (let i = 0; i < dim; i++) {
        targetUnit[i] = target[i] * inv;
      }
    }

    const targetHasMag = targetMag > 0;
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
 * Mounts the interactive Gaming Esports Hub vector similarity workspace.
 * @param {HTMLElement} root
 */
export function mountVectorSimilarity(root) {
  if (!root) return null;

  const index = new GamingEsportsHubVectorIndex();
  const seedIndex = () => {
    index.clear();
    for (const item of DEFAULT_ESPORTS_VECTORS) {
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
  const addRoleInput = el('add-vector-role');
  const addValuesInput = el('add-vector-values');
  const normalizeBtn = el('btn-normalize-query');
  const resetBtn = el('btn-reset-index');

  const getDimLabel = (idx) => DIMENSION_LABELS[idx] ?? `D${idx + 1}`;

  const renderQueryChips = (vector) => {
    if (!queryChipsEl) return;
    queryChipsEl.innerHTML = vector
      .map((val, idx) => {
        const pct = Math.max(0, Math.min(100, Math.abs(val) * 100));
        return `
          <span class="vector-chip" title="${escapeHtml(getDimLabel(idx))}: ${val.toFixed(3)}">
            <span class="chip-dim">${escapeHtml(getDimLabel(idx))}</span>
            <span class="chip-val">${val.toFixed(2)}</span>
            <span class="chip-meter" style="--chip-fill: ${pct.toFixed(1)}%"></span>
          </span>
        `;
      })
      .join('');
  };

  const showError = (msg) => {
    if (!errorBanner) return;
    if (!msg) {
      errorBanner.hidden = true;
      errorBanner.textContent = '';
    } else {
      errorBanner.hidden = false;
      errorBanner.textContent = msg;
    }
  };

  const updateMetricButtons = () => {
    if (metricCosineBtn) {
      const active = currentMetric === 'cosine';
      metricCosineBtn.classList.toggle('is-active', active);
      metricCosineBtn.setAttribute('aria-pressed', String(active));
    }
    if (metricEuclideanBtn) {
      const active = currentMetric === 'euclidean';
      metricEuclideanBtn.classList.toggle('is-active', active);
      metricEuclideanBtn.setAttribute('aria-pressed', String(active));
    }
  };

  const runSearch = () => {
    showError('');
    if (indexSizeBadge) indexSizeBadge.textContent = String(index.size);
    if (dimensionsBadge) {
      dimensionsBadge.textContent = index.dimensions ? `${index.dimensions}D` : '0D';
    }

    const threshold = thresholdSlider ? Number(thresholdSlider.value) : -1;
    if (thresholdValue) {
      thresholdValue.textContent = `${threshold.toFixed(2)} (${Math.round(((threshold + 1) / 2) * 100)}%)`;
    }

    const k = topKInput ? Math.max(1, Math.min(50, Number(topKInput.value) || 5)) : 5;

    let parsedQuery;
    try {
      parsedQuery = parseVectorInput(queryInput?.value ?? '');
    } catch (err) {
      showError(err.message);
      if (resultsBody) resultsBody.innerHTML = '';
      if (emptyStateEl) emptyStateEl.hidden = false;
      if (matchCountBadge) matchCountBadge.textContent = '0';
      return;
    }

    renderQueryChips(parsedQuery);

    let results = [];
    let elapsedMs = 0;
    try {
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      results = index.queryTopK(parsedQuery, k, {
        metric: currentMetric,
        threshold,
      });
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      elapsedMs = t1 - t0;
    } catch (err) {
      showError(err.message);
      if (resultsBody) resultsBody.innerHTML = '';
      if (emptyStateEl) emptyStateEl.hidden = false;
      if (matchCountBadge) matchCountBadge.textContent = '0';
      return;
    }

    if (latencyBadge) {
      latencyBadge.textContent = `${elapsedMs.toFixed(3)} ms`;
    }
    if (matchCountBadge) {
      matchCountBadge.textContent = String(results.length);
    }

    if (!resultsBody) return;

    if (results.length === 0) {
      resultsBody.innerHTML = '';
      if (emptyStateEl) emptyStateEl.hidden = false;
      return;
    }

    if (emptyStateEl) emptyStateEl.hidden = true;

    resultsBody.innerHTML = results
      .map((item) => {
        const role = String(item.metadata?.role ?? 'FLEX').toUpperCase();
        const roleClass = `role-${role.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        const name = item.metadata?.name ?? item.id;
        const team = item.metadata?.team ?? 'Custom Roster';
        const signature = item.metadata?.signature ?? 'Custom tactical embedding';
        const pct = item.similarityPercent.toFixed(1);
        const primaryMetric =
          currentMetric === 'cosine'
            ? item.cosineSimilarity.toFixed(4)
            : item.euclideanDistance.toFixed(4);
        const secondaryMetric =
          currentMetric === 'cosine'
            ? `L2: ${item.euclideanDistance.toFixed(3)}`
            : `Cos: ${item.cosineSimilarity.toFixed(3)}`;

        const chips = item.vector
          .map(
            (v, i) => `
              <span class="vector-chip compact" title="${escapeHtml(getDimLabel(i))}: ${v.toFixed(3)}">
                <span class="chip-dim">${escapeHtml(getDimLabel(i).slice(0, 3))}</span>
                <span class="chip-val">${v.toFixed(2)}</span>
              </span>
            `
          )
          .join('');

        return `
          <tr class="ranking-row ${item.rank === 1 ? 'rank-top-1' : ''}">
            <td class="col-rank">
              <span class="rank-badge">#${item.rank}</span>
            </td>
            <td class="col-profile">
              <div class="profile-head">
                <strong class="profile-name">${escapeHtml(name)}</strong>
                <span class="role-badge ${escapeHtml(roleClass)}">${escapeHtml(role)}</span>
              </div>
              <div class="profile-meta">${escapeHtml(team)} · <code>${escapeHtml(item.id)}</code></div>
              <div class="profile-sig">${escapeHtml(signature)}</div>
            </td>
            <td class="col-vector">
              <div class="vector-chip-list">${chips}</div>
            </td>
            <td class="col-score">
              <div class="metric-primary">${primaryMetric}</div>
              <div class="metric-secondary">${secondaryMetric}</div>
            </td>
            <td class="col-bar">
              <div class="similarity-bar-wrap">
                <div class="similarity-bar-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
                  <div class="similarity-bar-fill" style="width: ${pct}%"></div>
                </div>
                <span class="similarity-pct">${pct}%</span>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  };

  if (presetRowEl) {
    presetRowEl.innerHTML = QUERY_PRESETS.map(
      (preset) => `
        <button type="button" class="btn-preset" data-preset-id="${escapeHtml(preset.id)}">
          ${escapeHtml(preset.label)}
        </button>
      `
    ).join('');

    presetRowEl.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-preset-id]');
      if (!btn || !queryInput) return;
      const preset = QUERY_PRESETS.find((p) => p.id === btn.dataset.presetId);
      if (!preset) return;
      queryInput.value = preset.vector.map((v) => v.toFixed(2)).join(', ');
      runSearch();
    });
  }

  queryInput?.addEventListener('input', runSearch);
  thresholdSlider?.addEventListener('input', runSearch);
  topKInput?.addEventListener('input', runSearch);

  metricCosineBtn?.addEventListener('click', () => {
    currentMetric = 'cosine';
    updateMetricButtons();
    runSearch();
  });

  metricEuclideanBtn?.addEventListener('click', () => {
    currentMetric = 'euclidean';
    updateMetricButtons();
    runSearch();
  });

  normalizeBtn?.addEventListener('click', () => {
    try {
      const vec = parseVectorInput(queryInput?.value ?? '');
      const unit = index.normalizeVector(vec);
      if (queryInput) {
        queryInput.value = Array.from(unit)
          .map((v) => v.toFixed(4))
          .join(', ');
      }
      runSearch();
    } catch (err) {
      showError(err.message);
    }
  });

  resetBtn?.addEventListener('click', () => {
    seedIndex();
    if (queryInput) {
      queryInput.value = QUERY_PRESETS[0].vector.map((v) => v.toFixed(2)).join(', ');
    }
    if (thresholdSlider) thresholdSlider.value = '0.00';
    if (topKInput) topKInput.value = '5';
    currentMetric = 'cosine';
    updateMetricButtons();
    runSearch();
  });

  addForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      const typedId = addIdInput?.value.trim();
      const typedName = addNameInput?.value.trim();
      const fallbackNum = !typedId || !typedName ? customCounter++ : null;
      const rawId = typedId || `custom-pro-${fallbackNum}`;
      const rawName = typedName || `Custom Agent #${fallbackNum}`;
      const rawRole = addRoleInput?.value || 'FLEX';
      const parsedVec = parseVectorInput(addValuesInput?.value ?? '');

      index.addVector(rawId, parsedVec, {
        name: rawName,
        role: rawRole,
        team: 'Custom Scrim',
        signature: 'User-indexed tactical embedding',
      });

      if (addIdInput) addIdInput.value = '';
      if (addNameInput) addNameInput.value = '';
      runSearch();
    } catch (err) {
      showError(err.message);
    }
  });

  if (queryInput && !queryInput.value.trim()) {
    queryInput.value = QUERY_PRESETS[0].vector.map((v) => v.toFixed(2)).join(', ');
  }
  updateMetricButtons();
  runSearch();

  return { index, runSearch };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-gaming-esports-hub-vector]');
  if (root) {
    mountVectorSimilarity(root);
  }
}

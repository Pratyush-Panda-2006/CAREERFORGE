/**
 * BEAT-FORGE // In-Browser Vector Embedding & Cosine Similarity Matcher
 * High-dimensional vector similarity engine for Music DAW Studio.
 * Stores audio stem, synth patch, and groove embeddings, computes L2 normalization,
 * cosine similarity, and Euclidean distance, and executes Top-K nearest
 * neighbor ranking queries in sub-millisecond execution loops.
 */

export const DIMENSION_LABELS = Object.freeze([
  'Sub Bass',
  'Transient',
  'Harmonic',
  'Stereo Width',
  'Reverb Tail',
  'Groove Sync',
]);

export const DEFAULT_DAW_VECTORS = Object.freeze([
  {
    id: 'stem-808-sub-kick',
    vector: [0.97, 0.88, 0.34, 0.22, 0.18, 0.94],
    metadata: {
      name: '808 Sub-Punch Kick',
      category: 'DRUMS',
      bpm: '124 BPM',
      signature: 'Mono chest-thump fundamental with saturated transient click',
    },
  },
  {
    id: 'stem-juno-analog-pad',
    vector: [0.42, 0.19, 0.94, 0.96, 0.91, 0.35],
    metadata: {
      name: 'Juno-106 Warm Chorus Pad',
      category: 'SYNTH',
      bpm: '118 BPM',
      signature: 'Lush BBD stereo chorus wash with slow attack envelope',
    },
  },
  {
    id: 'stem-fm-acid-bass',
    vector: [0.89, 0.84, 0.78, 0.38, 0.24, 0.92],
    metadata: {
      name: 'FM Resonant Acid Bassline',
      category: 'BASS',
      bpm: '132 BPM',
      signature: '303-inspired squelchy filter sweep locked to 16th-note groove',
    },
  },
  {
    id: 'stem-crisp-top-loop',
    vector: [0.12, 0.96, 0.45, 0.79, 0.31, 0.97],
    metadata: {
      name: 'Crisp Shaker & Hat Top Loop',
      category: 'PERC',
      bpm: '126 BPM',
      signature: 'Micro-swung hi-hat transient pocket with stereo air',
    },
  },
  {
    id: 'stem-rhodes-neo-chords',
    vector: [0.48, 0.44, 0.91, 0.84, 0.72, 0.68],
    metadata: {
      name: 'Mk1 Rhodes Tape Chords',
      category: 'KEYS',
      bpm: '96 BPM',
      signature: 'Tube-driven bell overtones with subtle tape flutter',
    },
  },
  {
    id: 'stem-vocal-chop-ethereal',
    vector: [0.21, 0.56, 0.86, 0.93, 0.96, 0.64],
    metadata: {
      name: 'Formant Shifted Vocal Chop',
      category: 'VOCAL',
      bpm: '120 BPM',
      signature: 'Granular shimmer tail & wide side-channel air',
    },
  },
  {
    id: 'stem-supersaw-lead',
    vector: [0.36, 0.79, 0.95, 0.94, 0.69, 0.81],
    metadata: {
      name: 'Detuned 7-Voice Supersaw Lead',
      category: 'SYNTH',
      bpm: '128 BPM',
      signature: 'Wide unison harmonic stack built for main-stage drops',
    },
  },
  {
    id: 'stem-acoustic-snare-crack',
    vector: [0.34, 0.98, 0.58, 0.52, 0.49, 0.90],
    metadata: {
      name: 'Layered Acoustic Snare Crack',
      category: 'DRUMS',
      bpm: '110 BPM',
      signature: 'Snappy 200Hz body layered with gated room ambience',
    },
  },
  {
    id: 'stem-dub-chord-stab',
    vector: [0.55, 0.72, 0.74, 0.82, 0.95, 0.76],
    metadata: {
      name: 'Tape-Delay Dub Chord Stab',
      category: 'FX',
      bpm: '122 BPM',
      signature: 'Filtered minor triad feeding dotted-eighth spring reverb',
    },
  },
  {
    id: 'stem-reese-neuro-bass',
    vector: [0.95, 0.63, 0.89, 0.77, 0.34, 0.85],
    metadata: {
      name: 'Phase-Modulated Reese Bass',
      category: 'BASS',
      bpm: '172 BPM',
      signature: 'Notch-filtered sub growl with stereo upper harmonics',
    },
  },
]);

export const QUERY_PRESETS = Object.freeze([
  {
    id: 'preset-club-lowend',
    label: 'Club Low-End Kick/Bass',
    vector: [0.95, 0.85, 0.50, 0.30, 0.20, 0.94],
  },
  {
    id: 'preset-ambient-pad',
    label: 'Lush Ambient Pad',
    vector: [0.35, 0.25, 0.92, 0.95, 0.93, 0.40],
  },
  {
    id: 'preset-perc-pocket',
    label: 'Tight Percussive Pocket',
    vector: [0.22, 0.96, 0.52, 0.68, 0.36, 0.95],
  },
  {
    id: 'preset-wide-lead',
    label: 'Wide Harmonic Lead',
    vector: [0.38, 0.76, 0.94, 0.92, 0.72, 0.78],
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
 * Supports optional surrounding brackets like "[0.95, 0.85, 0.50]".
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
export class MusicDawStudioVectorIndex {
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
   * @param {string} id Unique identifier for the audio stem/preset document.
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
 * Mounts the interactive Music DAW Studio vector similarity workspace.
 * @param {HTMLElement} root
 */
export function mountVectorSimilarity(root) {
  if (!root) return null;

  const index = new MusicDawStudioVectorIndex();
  const seedIndex = () => {
    index.clear();
    for (const item of DEFAULT_DAW_VECTORS) {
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
        const category = String(item.metadata?.category ?? 'PATCH').toUpperCase();
        const catClass = `cat-${category.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        const name = item.metadata?.name ?? item.id;
        const bpm = item.metadata?.bpm ?? '120 BPM';
        const signature = item.metadata?.signature ?? 'Custom DAW audio embedding';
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
                <span class="chip-dim">${escapeHtml(getDimLabel(i).slice(0, 4))}</span>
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
                <span class="cat-badge ${escapeHtml(catClass)}">${escapeHtml(category)}</span>
              </div>
              <div class="profile-meta">${escapeHtml(bpm)} &middot; <code>${escapeHtml(item.id)}</code></div>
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
      const rawId = typedId || `custom-stem-${fallbackNum}`;
      const rawName = typedName || `Custom Stem #${fallbackNum}`;
      const rawCategory = addCategoryInput?.value || 'SYNTH';
      const parsedVec = parseVectorInput(addValuesInput?.value ?? '');

      index.addVector(rawId, parsedVec, {
        name: rawName,
        category: rawCategory,
        bpm: '124 BPM',
        signature: 'User-indexed DAW timbre embedding',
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
  const root = document.querySelector('[data-music-daw-studio-vector]');
  if (root) {
    mountVectorSimilarity(root);
  }
}

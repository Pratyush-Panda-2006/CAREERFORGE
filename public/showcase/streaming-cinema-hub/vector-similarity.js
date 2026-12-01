/**
 * CINE-STREAM // Streaming Cinema Hub — In-Browser Vector Similarity Engine
 * Modular high-dimensional vector index storing film & watch-party embeddings,
 * computing L2-normalized cosine similarity & Euclidean distance, and
 * executing Top-K nearest-neighbor ranking queries in sub-millisecond loops.
 */

export const DIMENSION_LABELS = [
  'Surreal',
  'Pacing',
  'Noir',
  '4K Visuals',
  'Emotion',
  'Soundscape',
  'Auteur',
  'Watch Party',
];

export const SAMPLE_CINEMA_VECTORS = [
  {
    id: 'FILM-401',
    vector: [0.95, 0.72, 0.89, 0.96, 0.64, 0.91, 0.88, 0.74],
    metadata: {
      title: 'Neon Meridian: Director’s Cut',
      director: 'Sora Takahashi',
      genre: 'Cyber-Noir Sci-Fi',
      resolution: '4K HDR10+',
      year: 2026,
    },
  },
  {
    id: 'FILM-402',
    vector: [0.84, 0.28, 0.42, 0.98, 0.91, 0.87, 0.96, 0.35],
    metadata: {
      title: 'Glass Horizon Over Reykjavik',
      director: 'Freja Lindqvist',
      genre: 'Slow Cinema / Drama',
      resolution: '4K Dolby Vision',
      year: 2025,
    },
  },
  {
    id: 'FILM-403',
    vector: [0.46, 0.94, 0.95, 0.82, 0.58, 0.89, 0.69, 0.92],
    metadata: {
      title: 'Midnight Signal on Pier 9',
      director: 'Mateo Alvarez',
      genre: 'Neo-Noir Thriller',
      resolution: '4K Remaster',
      year: 2025,
    },
  },
  {
    id: 'FILM-404',
    vector: [0.97, 0.52, 0.34, 0.99, 0.83, 0.95, 0.92, 0.68],
    metadata: {
      title: 'Orbital Choir',
      director: 'Amina Diallo',
      genre: 'Speculative Odyssey',
      resolution: '4K IMAX Aspect',
      year: 2026,
    },
  },
  {
    id: 'FILM-405',
    vector: [0.22, 0.86, 0.31, 0.78, 0.76, 0.64, 0.54, 0.97],
    metadata: {
      title: 'Festival Rooftop Encore',
      director: 'Liam O’Connor',
      genre: 'Ensemble Comedy',
      resolution: '4K UHD',
      year: 2024,
    },
  },
  {
    id: 'FILM-406',
    vector: [0.68, 0.35, 0.79, 0.88, 0.94, 0.82, 0.95, 0.41],
    metadata: {
      title: 'Letters in 35mm Rain',
      director: 'Chloé Laurent',
      genre: 'Psychological Mystery',
      resolution: '4K Film Scan',
      year: 2025,
    },
  },
  {
    id: 'FILM-407',
    vector: [0.91, 0.88, 0.84, 0.93, 0.51, 0.96, 0.77, 0.89],
    metadata: {
      title: 'Sub-Zero Frequency',
      director: 'Kenji Watanabe',
      genre: 'Synth Action / Sci-Fi',
      resolution: '4K Atmos',
      year: 2026,
    },
  },
  {
    id: 'FILM-408',
    vector: [0.32, 0.24, 0.19, 0.91, 0.97, 0.74, 0.93, 0.52],
    metadata: {
      title: 'The Quiet Projectionist',
      director: 'Elena Rossi',
      genre: 'Indie Portrait',
      resolution: '4K Criterion',
      year: 2024,
    },
  },
  {
    id: 'FILM-409',
    vector: [0.58, 0.91, 0.87, 0.80, 0.49, 0.85, 0.62, 0.94],
    metadata: {
      title: 'Late Shift at Terminal 4',
      director: 'Devon Brooks',
      genre: 'Heist / Midnight Lounge',
      resolution: '4K HDR',
      year: 2025,
    },
  },
  {
    id: 'FILM-410',
    vector: [0.76, 0.44, 0.61, 0.94, 0.88, 0.93, 0.90, 0.60],
    metadata: {
      title: 'Echoes of the Analog Sea',
      director: 'Nadia Haddad',
      genre: 'Ambient Documentary',
      resolution: '4K Master',
      year: 2026,
    },
  },
];

export const PRESET_QUERIES = {
  'cyber-noir': {
    label: 'Cyber-Noir 4K',
    vector: [0.93, 0.78, 0.88, 0.95, 0.58, 0.93, 0.83, 0.82],
  },
  'slow-cinema': {
    label: 'Auteur Slow Cinema',
    vector: [0.62, 0.26, 0.42, 0.95, 0.94, 0.82, 0.96, 0.42],
  },
  'midnight-thriller': {
    label: 'Midnight Watch Party',
    vector: [0.50, 0.92, 0.90, 0.81, 0.54, 0.87, 0.65, 0.95],
  },
  'visual-odyssey': {
    label: '4K Visual Odyssey',
    vector: [0.92, 0.50, 0.40, 0.99, 0.84, 0.94, 0.91, 0.64],
  },
};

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
    throw new RangeError(`${label} must be non-empty and contain at least one dimension.`);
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
      `Dimension mismatch: expected ${vA.length}D vector, received ${vB.length}D.`
    );
  }
}

/**
 * Parse a comma-, semicolon-, or whitespace-separated vector string into finite numbers.
 * @param {string} text
 * @returns {number[]}
 */
export function parseVectorInput(text) {
  if (typeof text !== 'string') {
    throw new TypeError('Vector input must be a string of comma-separated numbers.');
  }
  const cleaned = text.replace(/[[\]]/g, '').trim();
  if (!cleaned) {
    throw new RangeError('Enter comma-separated numeric dimensions.');
  }
  const tokens = cleaned.split(/[\s,;]+/).filter(Boolean);
  return tokens.map((token, idx) => {
    const num = Number(token);
    if (!Number.isFinite(num)) {
      throw new RangeError(`Invalid numeric component "${token}" at dimension ${idx + 1}.`);
    }
    return num;
  });
}

export class StreamingCinemaHubVectorIndex {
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
    this._lastQueryDurationMs = 0;
  }

  get size() {
    return this._entries.size;
  }

  get dimensions() {
    return this._dimensions;
  }

  get lastQueryDurationMs() {
    return this._lastQueryDurationMs;
  }

  /**
   * Compute L2 magnitude (Euclidean norm) of a vector.
   */
  static magnitude(vector) {
    const vec = toValidatedFloat64(vector, 'vector');
    return computeMagnitude(vec);
  }

  magnitude(vector) {
    return StreamingCinemaHubVectorIndex.magnitude(vector);
  }

  /**
   * Compute the unit L2-normalized array for a vector (or zero vector if magnitude is 0).
   * @returns {number[]}
   */
  static normalizeVector(vector) {
    const vec = toValidatedFloat64(vector, 'vector');
    const mag = computeMagnitude(vec);
    const normalized = new Array(vec.length).fill(0);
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
    return StreamingCinemaHubVectorIndex.normalizeVector(vector);
  }

  /**
   * Compute exact cosine similarity in [-1, 1] between two equal-length vectors.
   * Returns 0 when either vector has zero magnitude (avoiding NaN).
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
    return StreamingCinemaHubVectorIndex.cosineSimilarity(vA, vB);
  }

  /**
   * Compute exact Euclidean (L2) distance between two equal-length vectors.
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
    return StreamingCinemaHubVectorIndex.euclideanDistance(vA, vB);
  }

  /**
   * Insert or update a film embedding vector and its metadata in the index.
   */
  addVector(id, vector, metadata = {}) {
    if (id === undefined || id === null || String(id).trim() === '') {
      throw new TypeError('Vector id must be a non-empty string.');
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
        `Dimension mismatch for "${key}": index expects ${this._dimensions}D, received ${raw.length}D.`
      );
    }

    const mag = computeMagnitude(raw);
    const normalized = new Float64Array(raw.length);
    if (mag > 0) {
      const inv = 1 / mag;
      for (let i = 0; i < raw.length; i++) {
        normalized[i] = raw[i] * inv;
      }
    }

    const entry = {
      id: key,
      vector: raw,
      normalized,
      magnitude: mag,
      metadata: metadata ? { ...metadata } : {},
    };

    this._entries.set(key, entry);
    return {
      id: entry.id,
      vector: Array.from(entry.vector),
      normalized: Array.from(entry.normalized),
      magnitude: entry.magnitude,
      metadata: { ...entry.metadata },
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
      metadata: { ...entry.metadata },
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
      metadata: { ...entry.metadata },
    }));
  }

  /**
   * Execute Top-K nearest-neighbor ranking over indexed cinema embeddings.
   * Pre-normalized Float64Arrays allow cosine scoring via a single dot-product loop.
   *
   * @param {number[]|Float32Array|Float64Array} targetVector
   * @param {number} [k=5]
   * @param {Object} [options]
   * @param {'cosine'|'euclidean'} [options.metric='cosine']
   * @param {number} [options.threshold=-Infinity]
   *   In 'cosine' mode: minimum cosine similarity in [-1, 1].
   *   In 'euclidean' mode: minimum bounded proximity 1 / (1 + distance) in (0, 1].
   * @param {number} [options.maxDistance=Infinity] Optional Euclidean max distance cutoff.
   */
  queryTopK(targetVector, k = 5, options = {}) {
    const startTime = performance.now();
    const query = toValidatedFloat64(targetVector, 'targetVector');
    const metric = options.metric === 'euclidean' ? 'euclidean' : 'cosine';
    const threshold = options.threshold !== undefined ? Number(options.threshold) : -Infinity;
    const maxDistance = options.maxDistance !== undefined ? Number(options.maxDistance) : Infinity;

    if (!Number.isFinite(k)) {
      throw new RangeError('k must be a finite number.');
    }

    const limit = Math.floor(k);
    if (this._entries.size === 0 || limit <= 0) {
      this._lastQueryDurationMs = performance.now() - startTime;
      return [];
    }

    if (this._dimensions !== null && query.length !== this._dimensions) {
      throw new RangeError(
        `Dimension mismatch: index requires ${this._dimensions}D query vector, got ${query.length}D.`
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
        distance: dist,
        similarityPercent,
        vector: Array.from(raw),
        metadata: { ...entry.metadata },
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

    const topResults = scored.slice(0, Math.min(limit, scored.length)).map((item, idx) => ({
      rank: idx + 1,
      ...item,
    }));

    this._lastQueryDurationMs = performance.now() - startTime;
    return topResults;
  }
}

// Browser UI Controller (guarded for Node.js unit-test isolation)
if (typeof document !== 'undefined') {
  const index = new StreamingCinemaHubVectorIndex();
  for (const film of SAMPLE_CINEMA_VECTORS) {
    index.addVector(film.id, film.vector, film.metadata);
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
    $('corpus-count').textContent = `${index.size} films`;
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
        ? `${threshold.toFixed(2)} cos (${Math.round(threshold * 100)}%)`
        : `${threshold.toFixed(2)} prox (${Math.round(threshold * 100)}%)`;
  };

  const renderResults = () => {
    const rawInput = $('query-vector-input').value;
    const threshold = Number($('threshold-slider').value);
    const k = Number($('topk-select').value);
    const tbody = $('results-body');

    let parsedQuery;
    try {
      parsedQuery = parseVectorInput(rawInput);
    } catch (err) {
      $('query-chips').replaceChildren();
      setStatus(err.message, true);
      tbody.replaceChildren();
      return;
    }

    renderQueryChips(parsedQuery);

    let results;
    try {
      results = index.queryTopK(parsedQuery, k, {
        metric: activeMetric,
        threshold,
      });
    } catch (err) {
      setStatus(err.message, true);
      tbody.replaceChildren();
      return;
    }

    const elapsedMs = index.lastQueryDurationMs;
    $('latency-badge').textContent = `${elapsedMs.toFixed(3)} ms`;
    setStatus(
      `Matched ${results.length} of ${index.size} film embeddings in ${elapsedMs.toFixed(3)} ms (${
        activeMetric === 'cosine' ? 'Cosine Similarity' : 'Euclidean Distance'
      }).`,
      false
    );

    if (results.length === 0) {
      const emptyRow = document.createElement('tr');
      emptyRow.className = 'empty-row';
      const td = makeEl(
        'td',
        '',
        'No film embeddings pass the current similarity threshold. Lower the threshold slider or adjust your query vector.'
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
      rankTd.append(makeEl('span', `rank-pill rank-${Math.min(item.rank, 4)}`, `#${item.rank}`));

      // Film & Metadata
      const filmTd = makeEl('td', 'col-film');
      const metaParts = [item.id];
      if (item.metadata.director) metaParts.push(item.metadata.director);
      if (item.metadata.genre) metaParts.push(item.metadata.genre);
      if (item.metadata.resolution) metaParts.push(item.metadata.resolution);
      filmTd.append(
        makeEl('div', 'film-title', item.metadata.title || item.id),
        makeEl('div', 'film-meta', metaParts.join(' · '))
      );

      // Dimensional Vector Chip Badges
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

      // Cosine & Euclidean readouts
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

      tr.append(rankTd, filmTd, vecTd, cosTd, distTd, barTd);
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
      const preset = PRESET_QUERIES[btn.dataset.preset];
      if (!preset) return;
      $('query-vector-input').value = preset.vector.join(', ');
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

  // Add custom film embedding form
  $('add-vector-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const id = $('new-id-input').value.trim();
    const title = $('new-title-input').value.trim();
    const vecStr = $('new-vector-input').value;

    try {
      const vec = parseVectorInput(vecStr);
      index.addVector(id, vec, {
        title: title || id,
        director: 'Guest Curator',
        genre: 'Custom Screening',
        resolution: '4K Live',
      });
      renderCorpusStats();
      renderResults();
      $('new-id-input').value = '';
      $('new-title-input').value = '';
      $('new-vector-input').value = '';
      setStatus(`Added film vector "${id}" (${vec.length}D) to index.`, false);
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  renderCorpusStats();
  updateThresholdLabel();
  renderResults();
}

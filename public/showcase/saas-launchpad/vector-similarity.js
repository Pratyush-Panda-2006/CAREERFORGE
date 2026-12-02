/**
 * CloudPulse // SaaS Launchpad In-Browser Vector Embedding & Similarity Engine
 * Stores high-dimensional document embeddings, precomputes L2 unit vectors,
 * and runs sub-millisecond Top-K nearest-neighbor ranking using Cosine Similarity
 * and Euclidean Distance.
 */

export const DIMENSION_LABELS = [
  'Latency Focus',
  'Token Budget',
  'RAG Grounding',
  'Security & SSO',
  'Webhook Events',
  'Eval Precision',
  'Edge Caching',
  'Multi-Region',
];

export const DEFAULT_SAAS_DOCUMENTS = [
  {
    id: 'doc-llm-tracing',
    vector: [0.96, 0.78, 0.64, 0.55, 0.82, 0.89, 0.74, 0.68],
    metadata: {
      title: 'Distributed LLM Span Tracing',
      category: 'Observability',
      tier: 'Enterprise Core',
    },
  },
  {
    id: 'doc-token-guard',
    vector: [0.62, 0.98, 0.45, 0.61, 0.73, 0.71, 0.58, 0.44],
    metadata: {
      title: 'Adaptive Token Budget & Cost Guards',
      category: 'FinOps',
      tier: 'Growth',
    },
  },
  {
    id: 'doc-rag-reranker',
    vector: [0.74, 0.52, 0.99, 0.48, 0.39, 0.94, 0.81, 0.51],
    metadata: {
      title: 'Hybrid RAG Vector Reranker Pipeline',
      category: 'Retrieval',
      tier: 'Scale',
    },
  },
  {
    id: 'doc-sso-saml',
    vector: [0.35, 0.31, 0.22, 0.99, 0.66, 0.52, 0.29, 0.84],
    metadata: {
      title: 'Zero-Trust SAML 2.0 & SCIM Provisioning',
      category: 'Security',
      tier: 'Enterprise Core',
    },
  },
  {
    id: 'doc-webhook-dlq',
    vector: [0.79, 0.44, 0.28, 0.74, 0.98, 0.61, 0.47, 0.77],
    metadata: {
      title: 'Idempotent Webhook Retries & Dead-Letter Queue',
      category: 'Integrations',
      tier: 'Growth',
    },
  },
  {
    id: 'doc-prompt-evals',
    vector: [0.58, 0.69, 0.87, 0.43, 0.52, 0.98, 0.46, 0.38],
    metadata: {
      title: 'Automated Prompt Regression & Hallucination Evals',
      category: 'Quality',
      tier: 'Scale',
    },
  },
  {
    id: 'doc-semantic-cache',
    vector: [0.95, 0.91, 0.82, 0.37, 0.41, 0.72, 0.99, 0.63],
    metadata: {
      title: 'Sub-Millisecond Semantic Prompt Cache',
      category: 'Performance',
      tier: 'Scale',
    },
  },
  {
    id: 'doc-multi-region',
    vector: [0.89, 0.49, 0.41, 0.82, 0.76, 0.65, 0.88, 0.99],
    metadata: {
      title: 'Active-Active Multi-Region Inference Failover',
      category: 'Reliability',
      tier: 'Enterprise Core',
    },
  },
  {
    id: 'doc-pii-redactor',
    vector: [0.54, 0.42, 0.59, 0.96, 0.58, 0.81, 0.43, 0.67],
    metadata: {
      title: 'Inline Streaming PII & Secret Redaction Proxy',
      category: 'Compliance',
      tier: 'Enterprise Core',
    },
  },
  {
    id: 'doc-quota-limiter',
    vector: [0.83, 0.92, 0.31, 0.69, 0.86, 0.54, 0.79, 0.71],
    metadata: {
      title: 'Per-Tenant Rate Limiting & Burst Quotas',
      category: 'Gateway',
      tier: 'Starter',
    },
  },
];

function isSupportedNumericArray(value) {
  if (Array.isArray(value)) return true;
  return (
    ArrayBuffer.isView(value) &&
    !(value instanceof DataView) &&
    !(typeof BigInt64Array !== 'undefined' && value instanceof BigInt64Array) &&
    !(typeof BigUint64Array !== 'undefined' && value instanceof BigUint64Array)
  );
}

function toFloat64Vector(vector, label = 'vector') {
  if (!isSupportedNumericArray(vector)) {
    throw new TypeError(`${label} must be a numeric Array or TypedArray.`);
  }
  const length = vector.length;
  if (length === 0) {
    throw new RangeError(`${label} must contain at least one dimension.`);
  }
  const result = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    const val = Number(vector[i]);
    if (!Number.isFinite(val)) {
      throw new RangeError(`${label}[${i}] must be a finite number.`);
    }
    result[i] = val;
  }
  return result;
}

function l2Magnitude(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq);
}

function assertEqualLength(vA, vB) {
  if (vA.length !== vB.length) {
    throw new RangeError(
      `Vector dimension mismatch: expected ${vA.length} dimensions, received ${vB.length}.`
    );
  }
}

/**
 * Parse a comma-, semicolon-, or whitespace-delimited vector string into finite numbers.
 * @param {string} raw
 * @returns {number[]}
 */
export function parseVectorInput(raw) {
  if (typeof raw !== 'string') {
    throw new TypeError('Query vector input must be a string of numbers.');
  }
  const cleaned = raw.replace(/[[\]]/g, '').trim();
  if (!cleaned) {
    throw new RangeError('Enter at least one numeric dimension for the query vector.');
  }
  const parts = cleaned.split(/[\s,;]+/).filter(Boolean);
  return parts.map((token, idx) => {
    const num = Number(token);
    if (!Number.isFinite(num)) {
      throw new RangeError(`Invalid numeric value "${token}" at dimension ${idx + 1}.`);
    }
    return num;
  });
}

/**
 * High-dimensional in-browser vector index for SaaS Launchpad.
 * Precomputes L2-normalized Float64Arrays on insert so cosine Top-K queries
 * run in a tight dot-product loop without repeated square-root overhead.
 */
export class SaasLaunchpadVectorIndex {
  /**
   * @param {Object} [options]
   * @param {number|null} [options.dimensions=null] Optional fixed dimensionality constraint.
   */
  constructor(options = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('Index options must be an object.');
    }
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

  /**
   * Return the unit L2-normalized Float64Array of a vector (zero vector stays zero).
   */
  static normalizeVector(vector) {
    const vec = toFloat64Vector(vector, 'vector');
    const mag = l2Magnitude(vec);
    const unit = new Float64Array(vec.length);
    if (mag === 0) {
      return unit;
    }
    const invMag = 1 / mag;
    for (let i = 0; i < vec.length; i++) {
      unit[i] = vec[i] * invMag;
    }
    return unit;
  }

  normalizeVector(vector) {
    return SaasLaunchpadVectorIndex.normalizeVector(vector);
  }

  /**
   * Compute exact cosine similarity in [-1, 1] between two equal-length vectors.
   * Returns 0 if either vector has zero magnitude.
   */
  static cosineSimilarity(vA, vB) {
    const a = toFloat64Vector(vA, 'vA');
    const b = toFloat64Vector(vB, 'vB');
    assertEqualLength(a, b);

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

    const sim = dot / (Math.sqrt(magSqA) * Math.sqrt(magSqB));
    return Math.max(-1, Math.min(1, sim));
  }

  cosineSimilarity(vA, vB) {
    return SaasLaunchpadVectorIndex.cosineSimilarity(vA, vB);
  }

  /**
   * Compute Euclidean (L2) distance between two equal-length vectors.
   */
  static euclideanDistance(vA, vB) {
    const a = toFloat64Vector(vA, 'vA');
    const b = toFloat64Vector(vB, 'vB');
    assertEqualLength(a, b);

    let sumSq = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = a[i] - b[i];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq);
  }

  euclideanDistance(vA, vB) {
    return SaasLaunchpadVectorIndex.euclideanDistance(vA, vB);
  }

  /**
   * Insert or update a document embedding vector and its metadata.
   */
  addVector(id, vector, metadata = {}) {
    if (typeof id !== 'string' && typeof id !== 'number') {
      throw new TypeError('Vector id must be a non-empty string or number.');
    }
    const key = String(id).trim();
    if (!key) {
      throw new TypeError('Vector id must be non-empty.');
    }
    if (metadata !== null && (typeof metadata !== 'object' || Array.isArray(metadata))) {
      throw new TypeError('metadata must be a plain object.');
    }

    const raw = toFloat64Vector(vector, 'vector');
    if (this._dimensions === null) {
      this._dimensions = raw.length;
    } else if (raw.length !== this._dimensions) {
      throw new RangeError(
        `Vector dimension mismatch for "${key}": index requires ${this._dimensions}D, got ${raw.length}D.`
      );
    }

    const magnitude = l2Magnitude(raw);
    const normalized = new Float64Array(raw.length);
    if (magnitude > 0) {
      const invMag = 1 / magnitude;
      for (let i = 0; i < raw.length; i++) {
        normalized[i] = raw[i] * invMag;
      }
    }

    const entry = {
      id: key,
      vector: raw,
      normalized,
      magnitude,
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
   * Execute Top-K nearest-neighbor ranking over all stored document embeddings.
   *
   * @param {number[]|Float32Array|Float64Array} targetVector
   * @param {number} [k=5]
   * @param {Object} [options]
   * @param {'cosine'|'euclidean'} [options.metric='cosine']
   * @param {number} [options.threshold=-Infinity]
   *   In 'cosine' mode: minimum cosine similarity in [-1, 1].
   *   In 'euclidean' mode: minimum bounded proximity 1 / (1 + distance) in (0, 1].
   * @param {number} [options.maxDistance=Infinity] Optional Euclidean max-distance cutoff.
   */
  queryTopK(targetVector, k = 5, options = {}) {
    const query = toFloat64Vector(targetVector, 'targetVector');
    if (options === null || typeof options !== 'object') {
      throw new TypeError('queryTopK options must be an object.');
    }

    const metric = options.metric ?? 'cosine';
    if (metric !== 'cosine' && metric !== 'euclidean') {
      throw new RangeError(`Unsupported distance metric "${metric}". Use "cosine" or "euclidean".`);
    }

    const threshold = options.threshold !== undefined ? Number(options.threshold) : -Infinity;
    const maxDistance = options.maxDistance !== undefined ? Number(options.maxDistance) : Infinity;
    if (Number.isNaN(threshold) || Number.isNaN(maxDistance)) {
      throw new RangeError('threshold and maxDistance must be valid numbers.');
    }

    if (typeof k !== 'number' || !Number.isFinite(k)) {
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

    const queryMag = l2Magnitude(query);
    const queryNorm = new Float64Array(query.length);
    if (queryMag > 0) {
      const invMag = 1 / queryMag;
      for (let i = 0; i < query.length; i++) {
        queryNorm[i] = query[i] * invMag;
      }
    }

    const dim = query.length;
    const scored = [];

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
        entry,
        score: metric === 'cosine' ? cos : proximity,
        similarity: cos,
        cosineSimilarity: cos,
        euclideanDistance: dist,
        similarityPercent,
      });
    }

    if (metric === 'cosine') {
      scored.sort(
        (a, b) =>
          b.cosineSimilarity - a.cosineSimilarity ||
          a.euclideanDistance - b.euclideanDistance ||
          a.entry.id.localeCompare(b.entry.id)
      );
    } else {
      scored.sort(
        (a, b) =>
          a.euclideanDistance - b.euclideanDistance ||
          b.cosineSimilarity - a.cosineSimilarity ||
          a.entry.id.localeCompare(b.entry.id)
      );
    }

    return scored.slice(0, Math.min(limit, scored.length)).map((item) => ({
      id: item.entry.id,
      score: item.score,
      similarity: item.similarity,
      cosineSimilarity: item.cosineSimilarity,
      euclideanDistance: item.euclideanDistance,
      similarityPercent: item.similarityPercent,
      vector: Array.from(item.entry.vector),
      metadata: { ...item.entry.metadata },
    }));
  }
}

// Browser UI Controller (strictly guarded for Node ESM unit-test isolation)
if (typeof document !== 'undefined') {
  const index = new SaasLaunchpadVectorIndex();
  for (const doc of DEFAULT_SAAS_DOCUMENTS) {
    index.addVector(doc.id, doc.vector, doc.metadata);
  }

  const $ = (id) => document.getElementById(id);
  let activeMetric = 'cosine';

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const renderIndexStats = () => {
    $('corpus-count').textContent = `${index.size} docs`;
    $('vector-dims').textContent = `${index.dimensions ?? 0}D`;
  };

  const renderQueryChips = (vector) => {
    const host = $('query-chips');
    host.replaceChildren(
      ...vector.map((val, idx) => {
        const chip = el('span', 'dim-chip');
        const label = DIMENSION_LABELS[idx] ?? `D${idx + 1}`;
        chip.append(
          el('span', 'dim-label', label),
          el('span', 'dim-value', Number(val).toFixed(2))
        );
        return chip;
      })
    );
  };

  const setStatus = (message, isError = false) => {
    const banner = $('query-status');
    banner.textContent = message;
    banner.classList.toggle('is-error', isError);
  };

  const updateThresholdDisplay = () => {
    const threshold = Number($('threshold-slider').value);
    $('threshold-value').textContent =
      activeMetric === 'cosine'
        ? `${threshold.toFixed(2)} cos (${Math.round(threshold * 100)}%)`
        : `${threshold.toFixed(2)} prox (${Math.round(threshold * 100)}%)`;
  };

  const renderResults = () => {
    const rawQuery = $('query-vector-input').value;
    const threshold = Number($('threshold-slider').value);
    const k = Number($('topk-select').value);
    const tbody = $('results-body');

    let parsedQuery;
    try {
      parsedQuery = parseVectorInput(rawQuery);
    } catch (err) {
      $('query-chips').replaceChildren();
      setStatus(err.message, true);
      tbody.replaceChildren();
      return;
    }

    renderQueryChips(parsedQuery);

    let matches;
    const t0 = performance.now();
    try {
      matches = index.queryTopK(parsedQuery, k, {
        metric: activeMetric,
        threshold,
      });
    } catch (err) {
      setStatus(err.message, true);
      tbody.replaceChildren();
      return;
    }
    const elapsedMs = performance.now() - t0;

    $('latency-badge').textContent = `${elapsedMs.toFixed(3)} ms`;
    setStatus(
      `Matched ${matches.length} of ${index.size} embeddings in ${elapsedMs.toFixed(3)} ms (${
        activeMetric === 'cosine' ? 'Cosine Similarity' : 'Euclidean Distance'
      }).`,
      false
    );

    if (matches.length === 0) {
      const row = el('tr', 'empty-row');
      const td = el(
        'td',
        '',
        'No document embeddings meet the active similarity threshold. Lower the threshold slider or adjust the query vector.'
      );
      td.colSpan = 6;
      row.append(td);
      tbody.replaceChildren(row);
      return;
    }

    const rows = matches.map((item, idx) => {
      const tr = el('tr', idx === 0 ? 'rank-row is-top' : 'rank-row');

      // Rank
      const rankTd = el('td', 'col-rank');
      rankTd.append(el('span', `rank-pill rank-${Math.min(idx + 1, 4)}`, `#${idx + 1}`));

      // Document & Metadata
      const docTd = el('td', 'col-doc');
      const metaParts = [item.id];
      if (item.metadata.category) metaParts.push(item.metadata.category);
      if (item.metadata.tier) metaParts.push(item.metadata.tier);
      docTd.append(
        el('div', 'doc-title', item.metadata.title || item.id),
        el('div', 'doc-meta', metaParts.join(' · '))
      );

      // Dimensional Vector Chips
      const vecTd = el('td', 'col-vector');
      const chipWrap = el('div', 'vector-chips');
      item.vector.forEach((val, dimIdx) => {
        const chip = el('span', 'dim-chip is-compact');
        const shortLabel = (DIMENSION_LABELS[dimIdx] ?? `D${dimIdx + 1}`).split(' ')[0];
        chip.title = `${DIMENSION_LABELS[dimIdx] ?? `Dim ${dimIdx + 1}`}: ${val.toFixed(4)}`;
        chip.append(
          el('span', 'dim-label', shortLabel),
          el('span', 'dim-value', val.toFixed(2))
        );
        chipWrap.append(chip);
      });
      vecTd.append(chipWrap);

      // Similarity Percentage Progress Bar
      const barTd = el('td', 'col-bar');
      const pct = item.similarityPercent;
      const barTrack = el('div', 'sim-bar-track');
      const barFill = el('div', 'sim-bar-fill');
      barFill.style.width = `${pct.toFixed(1)}%`;
      barTrack.append(barFill);

      const barGroup = el('div', 'sim-bar-group');
      barGroup.append(barTrack, el('span', 'sim-pct-label', `${pct.toFixed(1)}%`));
      barTd.append(barGroup);

      // Cosine Score
      const cosTd = el('td', 'col-num', item.cosineSimilarity.toFixed(4));

      // Euclidean Distance
      const eucTd = el('td', 'col-num', item.euclideanDistance.toFixed(4));

      tr.append(rankTd, docTd, vecTd, barTd, cosTd, eucTd);
      return tr;
    });

    tbody.replaceChildren(...rows);
  };

  const setMetric = (metric) => {
    activeMetric = metric === 'euclidean' ? 'euclidean' : 'cosine';
    $('metric-cosine').setAttribute('aria-pressed', String(activeMetric === 'cosine'));
    $('metric-euclidean').setAttribute('aria-pressed', String(activeMetric === 'euclidean'));
    $('metric-cosine').classList.toggle('is-active', activeMetric === 'cosine');
    $('metric-euclidean').classList.toggle('is-active', activeMetric === 'euclidean');
    updateThresholdDisplay();
    renderResults();
  };

  // Wire controls
  $('query-vector-input').addEventListener('input', renderResults);
  $('topk-select').addEventListener('change', renderResults);
  $('threshold-slider').addEventListener('input', () => {
    updateThresholdDisplay();
    renderResults();
  });

  $('metric-cosine').addEventListener('click', () => setMetric('cosine'));
  $('metric-euclidean').addEventListener('click', () => setMetric('euclidean'));

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('query-vector-input').value = btn.dataset.vector;
      renderResults();
    });
  });

  $('add-vector-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const docId = $('new-doc-id').value;
    const docTitle = $('new-doc-title').value.trim();
    const docCategory = $('new-doc-category').value.trim();
    const docVecRaw = $('new-doc-vector').value;

    try {
      const parsed = parseVectorInput(docVecRaw);
      index.addVector(docId, parsed, {
        title: docTitle || docId,
        category: docCategory || 'Custom',
        tier: 'Indexed',
      });
      renderIndexStats();
      $('add-vector-form').reset();
      $('add-status').textContent = `Indexed "${docId}" (${parsed.length}D).`;
      $('add-status').classList.remove('is-error');
      renderResults();
    } catch (err) {
      $('add-status').textContent = err.message;
      $('add-status').classList.add('is-error');
    }
  });

  renderIndexStats();
  updateThresholdDisplay();
  renderResults();
}

/**
 * PRISMA DOCS PORTAL // In-Browser Vector Embedding & Cosine Similarity Matcher
 * Pure in-browser high-dimensional vector index storing API documentation
 * embeddings, computing L2 normalization, cosine similarity, and Euclidean
 * distance in sub-millisecond Top-K nearest-neighbor ranking loops.
 */

export const DIMENSION_LABELS = Object.freeze([
  'Auth & Security',
  'API Endpoints',
  'Streaming / SSE',
  'SDKs & CLI',
  'Rate & Quotas',
  'Webhooks / Events',
]);

export const DEFAULT_DOC_VECTORS = [
  {
    id: 'doc-auth-oauth2',
    vector: [0.96, 0.58, 0.14, 0.42, 0.36, 0.22],
    metadata: {
      title: 'Authentication & OAuth2 Scopes',
      section: '#authentication',
      endpoint: 'POST /v2/oauth/token',
      category: 'SECURITY',
    },
  },
  {
    id: 'doc-agent-dispatch',
    vector: [0.48, 0.95, 0.64, 0.52, 0.34, 0.44],
    metadata: {
      title: 'Agent Dispatcher API Reference',
      section: '#agents',
      endpoint: 'POST /v2/agents/dispatch',
      category: 'CORE API',
    },
  },
  {
    id: 'doc-sse-streaming',
    vector: [0.28, 0.68, 0.98, 0.46, 0.31, 0.72],
    metadata: {
      title: 'SSE Event Stream & Token Deltas',
      section: '#streaming',
      endpoint: 'GET /v2/agents/{id}/stream',
      category: 'STREAMING',
    },
  },
  {
    id: 'doc-rate-limits',
    vector: [0.44, 0.54, 0.26, 0.28, 0.97, 0.33],
    metadata: {
      title: 'Token Bucket Rate Limits & Quotas',
      section: '#rate-limits',
      endpoint: 'X-RateLimit-Remaining',
      category: 'RELIABILITY',
    },
  },
  {
    id: 'doc-openapi-explorer',
    vector: [0.41, 0.92, 0.32, 0.68, 0.45, 0.38],
    metadata: {
      title: 'OpenAPI 3.0 Schema Explorer',
      section: '#openapi-explorer',
      endpoint: 'GET /v2/openapi.json',
      category: 'SCHEMA',
    },
  },
  {
    id: 'doc-graphql-playground',
    vector: [0.39, 0.89, 0.44, 0.57, 0.40, 0.35],
    metadata: {
      title: 'GraphQL Introspection Playground',
      section: '#graphql-playground',
      endpoint: 'POST /v2/graphql',
      category: 'CORE API',
    },
  },
  {
    id: 'doc-sdk-typescript',
    vector: [0.51, 0.62, 0.54, 0.96, 0.38, 0.41],
    metadata: {
      title: 'TypeScript & Python Client SDKs',
      section: '#sdk-quickstart',
      endpoint: '@prisma-api/sdk',
      category: 'SDK / CLI',
    },
  },
  {
    id: 'doc-webhook-hmac',
    vector: [0.76, 0.52, 0.49, 0.39, 0.29, 0.97],
    metadata: {
      title: 'Webhook Simulator & HMAC Verification',
      section: '#webhook-simulator',
      endpoint: 'X-Prisma-Signature-256',
      category: 'WEBHOOKS',
    },
  },
  {
    id: 'doc-error-handling',
    vector: [0.53, 0.64, 0.29, 0.48, 0.81, 0.56],
    metadata: {
      title: 'HTTP Status Codes & Retry Backoff',
      section: '#error-codes',
      endpoint: '429 / 503 Retry-After',
      category: 'RELIABILITY',
    },
  },
  {
    id: 'doc-overview-architecture',
    vector: [0.62, 0.74, 0.58, 0.64, 0.52, 0.51],
    metadata: {
      title: 'Prisma API Platform Overview',
      section: '#overview',
      endpoint: 'https://api.prisma.io/v2',
      category: 'GETTING STARTED',
    },
  },
];

export const QUERY_PRESETS = [
  {
    id: 'realtime-dispatch',
    label: 'Realtime SSE & Dispatch',
    vector: [0.34, 0.78, 0.92, 0.48, 0.32, 0.64],
  },
  {
    id: 'oauth-security',
    label: 'OAuth2 & Webhook Signing',
    vector: [0.92, 0.55, 0.22, 0.40, 0.33, 0.68],
  },
  {
    id: 'rate-limit-retry',
    label: 'Rate Limits & Retry Policy',
    vector: [0.46, 0.58, 0.25, 0.35, 0.94, 0.42],
  },
  {
    id: 'sdk-openapi',
    label: 'SDKs & OpenAPI Tooling',
    vector: [0.45, 0.80, 0.42, 0.90, 0.40, 0.36],
  },
];

function isNumericSequence(value) {
  if (Array.isArray(value)) return true;
  return (
    ArrayBuffer.isView(value) &&
    !(value instanceof DataView) &&
    !(typeof BigInt64Array !== 'undefined' && value instanceof BigInt64Array) &&
    !(typeof BigUint64Array !== 'undefined' && value instanceof BigUint64Array)
  );
}

function toFloat64Vector(vector, label = 'vector') {
  if (!isNumericSequence(vector)) {
    throw new TypeError(`${label} must be an Array or numeric TypedArray.`);
  }
  const len = vector.length;
  if (len === 0) {
    throw new RangeError(`${label} must contain at least one dimension.`);
  }
  const out = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    const val = Number(vector[i]);
    if (!Number.isFinite(val)) {
      throw new RangeError(`${label}[${i}] must be a finite number.`);
    }
    out[i] = val;
  }
  return out;
}

function computeMagnitude(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq);
}

function normalizeFloat64(vec, magnitude = computeMagnitude(vec)) {
  const unit = new Float64Array(vec.length);
  if (magnitude === 0) {
    return unit;
  }
  const inv = 1 / magnitude;
  for (let i = 0; i < vec.length; i++) {
    unit[i] = vec[i] * inv;
  }
  return unit;
}

function assertMatchingLength(a, b) {
  if (a.length !== b.length) {
    throw new RangeError(
      `Vector dimension mismatch: expected ${a.length}, received ${b.length}.`
    );
  }
}

function cloneEntry(entry) {
  return {
    id: entry.id,
    vector: Array.from(entry.vector),
    normalized: Array.from(entry.normalized),
    magnitude: entry.magnitude,
    metadata: { ...entry.metadata },
  };
}

/**
 * Parse a comma-, semicolon-, or whitespace-separated vector string into finite numbers.
 * @param {string} text
 * @returns {number[]}
 */
export function parseVectorInput(text) {
  if (typeof text !== 'string') {
    throw new TypeError('Vector input must be a string of numeric values.');
  }
  const cleaned = text.replace(/[\[\]]/g, '').trim();
  if (!cleaned) {
    throw new RangeError('Enter at least one numeric dimension.');
  }
  const tokens = cleaned.split(/[\s,;]+/).filter(Boolean);
  return tokens.map((token, idx) => {
    const num = Number(token);
    if (!Number.isFinite(num)) {
      throw new RangeError(`Invalid numeric value "${token}" at dimension ${idx + 1}.`);
    }
    return num;
  });
}

/**
 * High-dimensional in-browser vector index for Docs Portal embeddings.
 */
export class DocsPortalVectorIndex {
  /**
   * @param {Object} [options]
   * @param {number|null} [options.dimensions=null] Optional fixed vector dimensionality.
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

  /**
   * Compute unit L2-normalized Float64Array (returns zero vector when magnitude is 0).
   */
  static normalizeVector(vector) {
    const vec = toFloat64Vector(vector, 'vector');
    return normalizeFloat64(vec);
  }

  normalizeVector(vector) {
    return DocsPortalVectorIndex.normalizeVector(vector);
  }

  /**
   * Compute exact cosine similarity in [-1, 1] between two equal-length vectors.
   * Returns 0 when either vector has zero magnitude.
   */
  static cosineSimilarity(vA, vB) {
    const a = toFloat64Vector(vA, 'vA');
    const b = toFloat64Vector(vB, 'vB');
    assertMatchingLength(a, b);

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

    const rawCos = dot / (Math.sqrt(magSqA) * Math.sqrt(magSqB));
    return Math.max(-1, Math.min(1, rawCos));
  }

  cosineSimilarity(vA, vB) {
    return DocsPortalVectorIndex.cosineSimilarity(vA, vB);
  }

  /**
   * Compute Euclidean (L2) distance between two equal-length vectors.
   */
  static euclideanDistance(vA, vB) {
    const a = toFloat64Vector(vA, 'vA');
    const b = toFloat64Vector(vB, 'vB');
    assertMatchingLength(a, b);

    let sumSq = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = a[i] - b[i];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq);
  }

  euclideanDistance(vA, vB) {
    return DocsPortalVectorIndex.euclideanDistance(vA, vB);
  }

  /**
   * Store or update a document embedding with metadata.
   */
  addVector(id, vector, metadata = {}) {
    if (id === undefined || id === null || String(id).trim() === '') {
      throw new TypeError('Vector id must be a non-empty string.');
    }
    if (metadata !== null && typeof metadata !== 'object') {
      throw new TypeError('metadata must be an object.');
    }

    const key = String(id).trim();
    const raw = toFloat64Vector(vector, 'vector');

    if (this._dimensions === null) {
      this._dimensions = raw.length;
    } else if (raw.length !== this._dimensions) {
      throw new RangeError(
        `Vector dimension mismatch for "${key}": index requires ${this._dimensions}D, got ${raw.length}D.`
      );
    }

    const magnitude = computeMagnitude(raw);
    const normalized = normalizeFloat64(raw, magnitude);

    const entry = {
      id: key,
      vector: raw,
      normalized,
      magnitude,
      metadata: metadata ? { ...metadata } : {},
    };

    this._entries.set(key, entry);
    return cloneEntry(entry);
  }

  hasVector(id) {
    if (id === undefined || id === null) return false;
    return this._entries.has(String(id).trim());
  }

  getVector(id) {
    if (id === undefined || id === null) return null;
    const entry = this._entries.get(String(id).trim());
    return entry ? cloneEntry(entry) : null;
  }

  removeVector(id) {
    if (id === undefined || id === null) return false;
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
    return Array.from(this._entries.values(), cloneEntry);
  }

  /**
   * Execute Top-K nearest-neighbor ranking query over indexed documentation embeddings.
   * Pre-normalized Float64Arrays enable sub-millisecond inner loops.
   *
   * @param {number[]|Float32Array|Float64Array} targetVector
   * @param {number} [k=5]
   * @param {Object} [options]
   * @param {'cosine'|'euclidean'} [options.metric='cosine']
   * @param {number} [options.threshold=-Infinity]
   * @param {number} [options.maxDistance=Infinity]
   */
  queryTopK(targetVector, k = 5, options = {}) {
    const query = toFloat64Vector(targetVector, 'targetVector');
    const metric = options.metric === 'euclidean' ? 'euclidean' : 'cosine';
    const threshold = options.threshold !== undefined ? Number(options.threshold) : -Infinity;
    const maxDistance = options.maxDistance !== undefined ? Number(options.maxDistance) : Infinity;

    if (!Number.isFinite(k)) {
      throw new RangeError('k must be a finite number.');
    }
    if (!Number.isFinite(threshold) && threshold !== -Infinity) {
      throw new RangeError('threshold must be a finite number or -Infinity.');
    }
    if (!Number.isFinite(maxDistance) && maxDistance !== Infinity) {
      throw new RangeError('maxDistance must be a finite number or Infinity.');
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
    const queryNorm = normalizeFloat64(query, queryMag);
    const dim = query.length;
    const candidates = [];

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

      const cosSim =
        queryMag === 0 || entry.magnitude === 0
          ? 0
          : Math.max(-1, Math.min(1, dotNorm));
      const eucDist = Math.sqrt(distSq);
      const similarityPercent =
        metric === 'cosine'
          ? Math.max(0, Math.min(100, ((cosSim + 1) / 2) * 100))
          : (1 / (1 + eucDist)) * 100;

      const score = metric === 'cosine' ? cosSim : 1 / (1 + eucDist);

      if (metric === 'cosine') {
        if (cosSim < threshold) continue;
      } else {
        if (score < threshold || eucDist > maxDistance) continue;
      }

      candidates.push({
        id: entry.id,
        vector: Array.from(raw),
        metadata: { ...entry.metadata },
        cosineSimilarity: cosSim,
        euclideanDistance: eucDist,
        score,
        similarityPercent,
      });
    }

    candidates.sort((a, b) => {
      if (metric === 'cosine') {
        if (b.cosineSimilarity !== a.cosineSimilarity) {
          return b.cosineSimilarity - a.cosineSimilarity;
        }
        return a.euclideanDistance - b.euclideanDistance || a.id.localeCompare(b.id);
      }
      if (a.euclideanDistance !== b.euclideanDistance) {
        return a.euclideanDistance - b.euclideanDistance;
      }
      return b.cosineSimilarity - a.cosineSimilarity || a.id.localeCompare(b.id);
    });

    return candidates.slice(0, limit).map((item, idx) => ({
      rank: idx + 1,
      ...item,
    }));
  }
}

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function formatFloat(val, digits = 3) {
  return Number.isFinite(val) ? val.toFixed(digits) : '0.000';
}

function createChipElement(doc, label, value, index) {
  const chip = doc.createElement('span');
  chip.className = 'vector-chip';
  const clamped = Math.max(0, Math.min(1, Math.abs(value)));
  if (clamped >= 0.75) {
    chip.classList.add('chip-high');
  } else if (clamped >= 0.45) {
    chip.classList.add('chip-mid');
  } else {
    chip.classList.add('chip-low');
  }

  const dimLabel = doc.createElement('span');
  dimLabel.className = 'chip-dim';
  dimLabel.textContent = label || `d${index + 1}`;

  const dimVal = doc.createElement('span');
  dimVal.className = 'chip-val';
  dimVal.textContent = formatFloat(value, 2);

  chip.appendChild(dimLabel);
  chip.appendChild(dimVal);
  return chip;
}

const VALID_THEMES = ['dark', 'obsidian', 'light'];
const THEME_STORAGE_KEY = 'prisma-docs-theme';

function syncInitialTheme(doc) {
  let theme = 'dark';
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : null;
    if (saved && VALID_THEMES.includes(saved)) {
      theme = saved;
    }
  } catch {
    theme = 'dark';
  }
  if (doc.documentElement) {
    doc.documentElement.setAttribute('data-theme', theme);
  }
  return theme;
}

export function initializeVectorSimilarityUI(doc = document) {
  const queryInput = doc.getElementById('query-vector-input');
  const queryChipsEl = doc.getElementById('query-chips');
  const runBtn = doc.getElementById('run-query-btn');
  const thresholdSlider = doc.getElementById('threshold-slider');
  const thresholdLabelTextEl = doc.getElementById('threshold-label-text');
  const thresholdValueEl = doc.getElementById('threshold-value');
  const rangeMinEl = doc.getElementById('range-min-label');
  const rangeMidEl = doc.getElementById('range-mid-label');
  const rangeMaxEl = doc.getElementById('range-max-label');
  const topKInput = doc.getElementById('topk-input');
  const metricButtons = Array.from(doc.querySelectorAll('[data-metric]'));
  const presetContainer = doc.getElementById('preset-buttons');
  const resultsBody = doc.getElementById('results-body');
  const emptyStateEl = doc.getElementById('results-empty');
  const errorBanner = doc.getElementById('query-error');

  const corpusCountEl = doc.getElementById('corpus-count');
  const vectorDimsEl = doc.getElementById('vector-dims');
  const latencyBadgeEl = doc.getElementById('latency-badge');
  const matchCountEl = doc.getElementById('match-count');

  const addForm = doc.getElementById('add-vector-form');
  const newIdInput = doc.getElementById('new-vector-id');
  const newTitleInput = doc.getElementById('new-vector-title');
  const newEndpointInput = doc.getElementById('new-vector-endpoint');
  const newCategorySelect = doc.getElementById('new-vector-category');
  const newVecInput = doc.getElementById('new-vector-values');
  const addFeedbackEl = doc.getElementById('add-feedback');
  const resetCorpusBtn = doc.getElementById('reset-corpus-btn');
  const themeSelect = doc.getElementById('theme-select');

  if (!queryInput || !resultsBody) {
    return null;
  }

  const initialTheme = syncInitialTheme(doc);
  if (themeSelect) {
    themeSelect.value = initialTheme;
    themeSelect.addEventListener('change', () => {
      const nextTheme = VALID_THEMES.includes(themeSelect.value) ? themeSelect.value : 'dark';
      if (doc.documentElement) {
        doc.documentElement.setAttribute('data-theme', nextTheme);
      }
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
        }
      } catch {
        // Ignore storage restrictions in private browsing
      }
    });
  }

  const index = new DocsPortalVectorIndex();
  const loadDefaults = () => {
    index.clear();
    for (const item of DEFAULT_DOC_VECTORS) {
      index.addVector(item.id, item.vector, item.metadata);
    }
  };
  loadDefaults();

  let activeMetric = 'cosine';

  const syncCorpusStats = () => {
    if (corpusCountEl) corpusCountEl.textContent = `${index.size} docs indexed`;
    if (vectorDimsEl) vectorDimsEl.textContent = `${index.dimensions || 0}D`;
  };

  const renderQueryChips = (vec) => {
    if (!queryChipsEl) return;
    queryChipsEl.innerHTML = '';
    vec.forEach((val, idx) => {
      queryChipsEl.appendChild(createChipElement(doc, DIMENSION_LABELS[idx], val, idx));
    });
  };

  const setError = (msg) => {
    if (!errorBanner) return;
    if (msg) {
      errorBanner.textContent = msg;
      errorBanner.hidden = false;
    } else {
      errorBanner.textContent = '';
      errorBanner.hidden = true;
    }
  };

  const syncThresholdControls = () => {
    if (!thresholdSlider) return;
    if (activeMetric === 'euclidean') {
      thresholdSlider.min = '0';
      thresholdSlider.max = '1';
      thresholdSlider.step = '0.02';
      if (Number(thresholdSlider.value) < 0) {
        thresholdSlider.value = '0.20';
      }
      if (thresholdLabelTextEl) thresholdLabelTextEl.textContent = 'Proximity Threshold: ';
      if (rangeMinEl) rangeMinEl.textContent = '0.00';
      if (rangeMidEl) rangeMidEl.textContent = '0.50';
      if (rangeMaxEl) rangeMaxEl.textContent = '1.00';
    } else {
      thresholdSlider.min = '-1';
      thresholdSlider.max = '1';
      thresholdSlider.step = '0.05';
      if (thresholdLabelTextEl) thresholdLabelTextEl.textContent = 'Similarity Threshold: ';
      if (rangeMinEl) rangeMinEl.textContent = '-1.00';
      if (rangeMidEl) rangeMidEl.textContent = '0.00';
      if (rangeMaxEl) rangeMaxEl.textContent = '+1.00';
    }
    if (thresholdValueEl) {
      thresholdValueEl.textContent = Number(thresholdSlider.value).toFixed(2);
    }
  };

  const executeQuery = () => {
    try {
      setError('');
      const targetVector = parseVectorInput(queryInput.value);
      renderQueryChips(targetVector);

      const threshold = thresholdSlider ? Number(thresholdSlider.value) : -1;
      const k = topKInput ? Math.max(1, Math.min(50, Number(topKInput.value) || 5)) : 5;

      const t0 = nowMs();
      const results = index.queryTopK(targetVector, k, {
        metric: activeMetric,
        threshold,
      });
      const elapsedMs = nowMs() - t0;

      if (latencyBadgeEl) {
        latencyBadgeEl.textContent = `${elapsedMs.toFixed(3)} ms`;
      }
      if (matchCountEl) {
        matchCountEl.textContent = `${results.length} / ${index.size} matched`;
      }

      resultsBody.innerHTML = '';
      if (results.length === 0) {
        if (emptyStateEl) emptyStateEl.hidden = false;
        return;
      }
      if (emptyStateEl) emptyStateEl.hidden = true;

      for (const row of results) {
        const tr = doc.createElement('tr');
        tr.className = 'ranking-row';
        if (row.rank === 1) tr.classList.add('rank-top');

        const rankTd = doc.createElement('td');
        rankTd.className = 'col-rank';
        const rankBadge = doc.createElement('span');
        rankBadge.className = 'rank-pill';
        rankBadge.textContent = `#${row.rank}`;
        rankTd.appendChild(rankBadge);

        const docTd = doc.createElement('td');
        docTd.className = 'col-doc';
        const titleEl = doc.createElement('div');
        titleEl.className = 'doc-title';
        titleEl.textContent = row.metadata?.title || row.id;
        const metaEl = doc.createElement('div');
        metaEl.className = 'doc-meta';
        const categoryTag = row.metadata?.category || 'INDEXED';
        const endpointText = row.metadata?.endpoint || row.metadata?.section || 'Custom Doc Vector';
        metaEl.textContent = `${row.id} · ${endpointText} · ${categoryTag}`;
        docTd.appendChild(titleEl);
        docTd.appendChild(metaEl);

        const vecTd = doc.createElement('td');
        vecTd.className = 'col-vector';
        const chipsWrap = doc.createElement('div');
        chipsWrap.className = 'table-chips';
        row.vector.forEach((v, idx) => {
          chipsWrap.appendChild(createChipElement(doc, DIMENSION_LABELS[idx], v, idx));
        });
        vecTd.appendChild(chipsWrap);

        const scoreTd = doc.createElement('td');
        scoreTd.className = 'col-score';
        const primaryScore = doc.createElement('div');
        primaryScore.className = 'score-primary';
        primaryScore.textContent =
          activeMetric === 'cosine'
            ? formatFloat(row.cosineSimilarity, 4)
            : formatFloat(row.euclideanDistance, 4);
        const secondaryScore = doc.createElement('div');
        secondaryScore.className = 'score-secondary';
        secondaryScore.textContent =
          activeMetric === 'cosine'
            ? `L2: ${formatFloat(row.euclideanDistance, 3)}`
            : `cos: ${formatFloat(row.cosineSimilarity, 3)}`;
        scoreTd.appendChild(primaryScore);
        scoreTd.appendChild(secondaryScore);

        const barTd = doc.createElement('td');
        barTd.className = 'col-bar';
        const pct = Math.max(0, Math.min(100, row.similarityPercent));
        const barWrap = doc.createElement('div');
        barWrap.className = 'similarity-cell';

        const barLabel = doc.createElement('span');
        barLabel.className = 'similarity-pct';
        barLabel.textContent = `${pct.toFixed(1)}%`;

        const track = doc.createElement('div');
        track.className = 'similarity-bar-track';
        track.setAttribute('role', 'progressbar');
        track.setAttribute('aria-valuemin', '0');
        track.setAttribute('aria-valuemax', '100');
        track.setAttribute('aria-valuenow', pct.toFixed(1));
        const fill = doc.createElement('div');
        fill.className = 'similarity-bar-fill';
        fill.style.width = `${pct.toFixed(1)}%`;
        if (pct >= 85) {
          fill.classList.add('tier-high');
        } else if (pct >= 60) {
          fill.classList.add('tier-mid');
        } else {
          fill.classList.add('tier-low');
        }

        track.appendChild(fill);
        barWrap.appendChild(barLabel);
        barWrap.appendChild(track);
        barTd.appendChild(barWrap);

        tr.appendChild(rankTd);
        tr.appendChild(docTd);
        tr.appendChild(vecTd);
        tr.appendChild(scoreTd);
        tr.appendChild(barTd);
        resultsBody.appendChild(tr);
      }
    } catch (err) {
      setError(err.message);
      resultsBody.innerHTML = '';
      if (matchCountEl) {
        matchCountEl.textContent = `0 / ${index.size} matched`;
      }
      if (emptyStateEl) emptyStateEl.hidden = false;
    }
  };

  if (presetContainer) {
    presetContainer.innerHTML = '';
    for (const preset of QUERY_PRESETS) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn';
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        queryInput.value = preset.vector.join(', ');
        executeQuery();
      });
      presetContainer.appendChild(btn);
    }
  }

  for (const btn of metricButtons) {
    btn.addEventListener('click', () => {
      activeMetric = btn.dataset.metric === 'euclidean' ? 'euclidean' : 'cosine';
      for (const b of metricButtons) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      syncThresholdControls();
      executeQuery();
    });
  }

  if (thresholdSlider) {
    thresholdSlider.addEventListener('input', () => {
      if (thresholdValueEl) {
        thresholdValueEl.textContent = Number(thresholdSlider.value).toFixed(2);
      }
      executeQuery();
    });
  }

  if (topKInput) {
    topKInput.addEventListener('input', executeQuery);
  }

  if (runBtn) {
    runBtn.addEventListener('click', executeQuery);
  }

  queryInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      executeQuery();
    }
  });

  if (addForm) {
    addForm.addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        const id = newIdInput?.value.trim();
        const title = newTitleInput?.value.trim() || id;
        const endpoint = newEndpointInput?.value.trim() || 'Custom Documentation Section';
        const category = newCategorySelect?.value || 'CORE API';
        const vec = parseVectorInput(newVecInput?.value || '');
        index.addVector(id, vec, { title, endpoint, category });
        syncCorpusStats();
        if (addFeedbackEl) {
          addFeedbackEl.textContent = `Indexed "${id}" (${vec.length}D) into Prisma Docs vector store.`;
          addFeedbackEl.className = 'feedback-msg success';
        }
        addForm.reset();
        executeQuery();
      } catch (err) {
        if (addFeedbackEl) {
          addFeedbackEl.textContent = err.message;
          addFeedbackEl.className = 'feedback-msg error';
        }
      }
    });
  }

  if (resetCorpusBtn) {
    resetCorpusBtn.addEventListener('click', () => {
      loadDefaults();
      syncCorpusStats();
      if (addFeedbackEl) {
        addFeedbackEl.textContent = 'Restored default 10-document Prisma Docs embedding corpus.';
        addFeedbackEl.className = 'feedback-msg success';
      }
      executeQuery();
    });
  }

  syncCorpusStats();
  syncThresholdControls();
  executeQuery();

  return { index, executeQuery };
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    initializeVectorSimilarityUI(document);
  });
}

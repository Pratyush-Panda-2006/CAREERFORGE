/**
 * SaaS Launchpad — In-Browser Vector Embedding & Cosine Similarity Engine
 * Stores high-dimensional document embeddings in typed arrays, computes exact
 * cosine similarity and Euclidean distance, and runs sub-millisecond Top-K
 * nearest neighbor ranking queries in the browser.
 */

const DEFAULT_DIMENSIONS = 8;

const SAAS_AXIS_KEYWORDS = [
  ['telemetry', 'observability', 'metrics', 'logs', 'traces', 'monitoring', 'latency', 'dashboard'],
  ['llm', 'ai', 'prompt', 'token', 'model', 'inference', 'embedding', 'semantic', 'vector'],
  ['billing', 'cost', 'pricing', 'invoice', 'usage', 'quota', 'budget', 'stripe', 'roi'],
  ['auth', 'sso', 'saml', 'oauth', 'rbac', 'security', 'token', 'vault', 'compliance'],
  ['cluster', 'kubernetes', 'autoscale', 'node', 'cpu', 'gpu', 'compute', 'deploy', 'edge'],
  ['webhook', 'queue', 'event', 'retry', 'stream', 'kafka', 'async', 'pipeline', 'alert'],
  ['search', 'index', 'knn', 'cosine', 'similarity', 'retrieval', 'rag', 'cache', 'query'],
  ['sla', 'uptime', 'failover', 'incident', 'pager', 'health', 'circuit', 'reliability']
];

export const DIMENSION_LABELS = [
  'Observability',
  'AI / LLM',
  'Billing & ROI',
  'Security / Auth',
  'Compute / Scale',
  'Events / Hooks',
  'Search / RAG',
  'Reliability'
];

function isVectorLike(value) {
  return Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function cloneMetadata(metadata) {
  if (metadata === null || metadata === undefined) return {};
  if (typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new TypeError('Metadata must be a plain object.');
  }
  return structuredClone(metadata);
}

function hashToken(token) {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export class SaasLaunchpadVectorIndex {
  /**
   * @param {object} [options]
   * @param {number|null} [options.dimensions=null] Optional fixed vector dimensionality.
   */
  constructor(options = {}) {
    const { dimensions = null } = options;
    if (dimensions !== null && (!Number.isInteger(dimensions) || dimensions <= 0)) {
      throw new RangeError('Dimensions must be a positive integer when specified.');
    }
    this._fixedDimensions = dimensions;
    this._dimensions = dimensions;
    this._records = new Map();
  }

  get size() {
    return this._records.size;
  }

  get dimensions() {
    return this._dimensions;
  }

  /**
   * Validates that an input is a non-empty finite numeric vector.
   * @param {number[]|ArrayBufferView} vector
   * @param {number|null} [expectedDimensions=null]
   * @returns {Float64Array}
   */
  _toValidatedFloat64(vector, expectedDimensions = null) {
    if (!isVectorLike(vector)) {
      throw new TypeError('Vector must be an Array or TypedArray of finite numbers.');
    }
    if (vector.length === 0) {
      throw new RangeError('Vector must contain at least one dimension.');
    }
    if (expectedDimensions !== null && vector.length !== expectedDimensions) {
      throw new RangeError(
        `Vector dimension mismatch: expected ${expectedDimensions}, received ${vector.length}.`
      );
    }

    const out = new Float64Array(vector.length);
    for (let i = 0; i < vector.length; i++) {
      const val = vector[i];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        throw new TypeError(`Vector element at index ${i} must be a finite number.`);
      }
      out[i] = val;
    }
    return out;
  }

  /**
   * Computes L2 norm of a numeric vector.
   * @param {number[]|ArrayBufferView} vector
   * @returns {number}
   */
  _computeNorm(vector) {
    let sumSq = 0;
    for (let i = 0; i < vector.length; i++) {
      const v = vector[i];
      sumSq += v * v;
    }
    return Math.sqrt(sumSq);
  }

  /**
   * Normalizes a vector to unit L2 length. Returns a zero vector if magnitude is 0.
   * @param {number[]|ArrayBufferView} vector
   * @returns {number[]}
   */
  normalizeVector(vector) {
    const vec = this._toValidatedFloat64(vector);
    const norm = this._computeNorm(vec);
    const result = new Array(vec.length);
    if (norm === 0) {
      result.fill(0);
      return result;
    }
    const invNorm = 1 / norm;
    for (let i = 0; i < vec.length; i++) {
      result[i] = vec[i] * invNorm;
    }
    return result;
  }

  /**
   * Computes exact cosine similarity in [-1, 1] between two vectors.
   * Returns 0 if either vector has zero magnitude.
   * @param {number[]|ArrayBufferView} vA
   * @param {number[]|ArrayBufferView} vB
   * @returns {number}
   */
  cosineSimilarity(vA, vB) {
    const a = this._toValidatedFloat64(vA);
    const b = this._toValidatedFloat64(vB, a.length);

    let dot = 0;
    let magA = 0;
    let magB = 0;
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      const y = b[i];
      dot += x * y;
      magA += x * x;
      magB += y * y;
    }

    if (magA === 0 || magB === 0) {
      return 0;
    }

    const raw = dot / (Math.sqrt(magA) * Math.sqrt(magB));
    return Math.max(-1, Math.min(1, raw));
  }

  /**
   * Computes exact Euclidean (L2) distance between two vectors.
   * @param {number[]|ArrayBufferView} vA
   * @param {number[]|ArrayBufferView} vB
   * @returns {number}
   */
  euclideanDistance(vA, vB) {
    const a = this._toValidatedFloat64(vA);
    const b = this._toValidatedFloat64(vB, a.length);

    let sumSq = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = a[i] - b[i];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq);
  }

  /**
   * Adds or updates a document embedding in the index.
   * @param {string} id
   * @param {number[]|ArrayBufferView} vector
   * @param {object} [metadata={}]
   * @returns {{ id: string, dimensions: number, norm: number, metadata: object }}
   */
  addVector(id, vector, metadata = {}) {
    if (typeof id !== 'string' || !id.trim()) {
      throw new TypeError('Document id must be a non-empty string.');
    }
    const cleanId = id.trim();
    const expected = this._dimensions;
    const raw = this._toValidatedFloat64(vector, expected);
    const meta = cloneMetadata(metadata);

    if (this._dimensions === null) {
      this._dimensions = raw.length;
    }

    const norm = this._computeNorm(raw);
    const normalized = new Float64Array(raw.length);
    if (norm > 0) {
      const invNorm = 1 / norm;
      for (let i = 0; i < raw.length; i++) {
        normalized[i] = raw[i] * invNorm;
      }
    }

    this._records.set(cleanId, {
      id: cleanId,
      vector: raw,
      normalized,
      norm,
      metadata: meta
    });

    return {
      id: cleanId,
      dimensions: raw.length,
      norm,
      metadata: cloneMetadata(meta)
    };
  }

  /**
   * Removes a vector by document id.
   * @param {string} id
   * @returns {boolean}
   */
  removeVector(id) {
    if (typeof id !== 'string') return false;
    const deleted = this._records.delete(id.trim());
    if (deleted && this._records.size === 0 && this._fixedDimensions === null) {
      this._dimensions = null;
    }
    return deleted;
  }

  /**
   * Removes all indexed vectors.
   */
  clear() {
    this._records.clear();
    if (this._fixedDimensions === null) {
      this._dimensions = null;
    }
  }

  /**
   * Returns shallow-safe snapshots of all stored vectors.
   * @returns {Array<{ id: string, vector: number[], normalized: number[], norm: number, metadata: object }>}
   */
  listVectors() {
    const out = [];
    for (const rec of this._records.values()) {
      out.push({
        id: rec.id,
        vector: Array.from(rec.vector),
        normalized: Array.from(rec.normalized),
        norm: rec.norm,
        metadata: cloneMetadata(rec.metadata)
      });
    }
    return out;
  }

  /**
   * Executes a Top-K nearest neighbor query over all indexed vectors.
   * Uses pre-normalized Float64Arrays for sub-millisecond similarity evaluation.
   * @param {number[]|ArrayBufferView} targetVector
   * @param {number} [k=5]
   * @param {object} [options={}]
   * @param {'cosine'|'euclidean'} [options.metric='cosine']
   * @param {number} [options.threshold] Minimum similarity threshold (cosine or 1/(1+distance)).
   * @param {number} [options.maxDistance] Optional maximum Euclidean distance filter.
   * @returns {Array<object>}
   */
  queryTopK(targetVector, k = 5, options = {}) {
    const {
      metric = 'cosine',
      threshold = -Infinity,
      maxDistance = Infinity
    } = options;

    if (metric !== 'cosine' && metric !== 'euclidean') {
      throw new RangeError(`Unsupported distance metric "${metric}". Use "cosine" or "euclidean".`);
    }
    if (typeof k !== 'number' || Number.isNaN(k)) {
      throw new TypeError('Parameter k must be a number.');
    }

    const queryVec = this._toValidatedFloat64(
      targetVector,
      this._records.size > 0 ? this._dimensions : this._fixedDimensions
    );

    if (this._records.size === 0 || k <= 0) {
      return [];
    }

    const queryNorm = this._computeNorm(queryVec);
    const queryNormalized = new Float64Array(queryVec.length);
    if (queryNorm > 0) {
      const invNorm = 1 / queryNorm;
      for (let i = 0; i < queryVec.length; i++) {
        queryNormalized[i] = queryVec[i] * invNorm;
      }
    }

    const dims = queryVec.length;
    const candidates = [];

    for (const rec of this._records.values()) {
      const recNormVec = rec.normalized;
      const recRawVec = rec.vector;

      let dot = 0;
      let distSq = 0;
      for (let i = 0; i < dims; i++) {
        dot += queryNormalized[i] * recNormVec[i];
        const diff = queryVec[i] - recRawVec[i];
        distSq += diff * diff;
      }

      const cosSim = (queryNorm === 0 || rec.norm === 0)
        ? 0
        : Math.max(-1, Math.min(1, dot));
      const euclidDist = Math.sqrt(distSq);
      const euclidSimilarity = 1 / (1 + euclidDist);
      const score = metric === 'cosine' ? cosSim : euclidSimilarity;

      if (score < threshold || euclidDist > maxDistance) {
        continue;
      }

      candidates.push({
        id: rec.id,
        score,
        similarity: score,
        cosineSimilarity: cosSim,
        euclideanDistance: euclidDist,
        distance: euclidDist,
        vector: Array.from(recRawVec),
        metadata: cloneMetadata(rec.metadata)
      });
    }

    if (metric === 'cosine') {
      candidates.sort((a, b) =>
        b.cosineSimilarity - a.cosineSimilarity ||
        a.euclideanDistance - b.euclideanDistance ||
        a.id.localeCompare(b.id)
      );
    } else {
      candidates.sort((a, b) =>
        a.euclideanDistance - b.euclideanDistance ||
        b.cosineSimilarity - a.cosineSimilarity ||
        a.id.localeCompare(b.id)
      );
    }

    const limit = Number.isFinite(k) ? Math.floor(k) : candidates.length;
    return candidates.slice(0, limit);
  }

  /**
   * Deterministic in-browser text-to-embedding synthesizer.
   * Projects SaaS domain tokens and FNV-1a hashed n-grams into a unit vector.
   * @param {string} text
   * @param {number} [dimensions]
   * @returns {number[]}
   */
  embedText(text, dimensions = this._dimensions || DEFAULT_DIMENSIONS) {
    if (typeof text !== 'string') {
      throw new TypeError('Text input for embedding must be a string.');
    }
    if (!Number.isInteger(dimensions) || dimensions <= 0) {
      throw new RangeError('Embedding dimensions must be a positive integer.');
    }

    const raw = new Float64Array(dimensions);
    const tokens = text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);

    if (tokens.length === 0) {
      return Array.from(raw);
    }

    for (const token of tokens) {
      let matchedAxis = false;
      for (let axis = 0; axis < SAAS_AXIS_KEYWORDS.length && axis < dimensions; axis++) {
        if (SAAS_AXIS_KEYWORDS[axis].some((kw) => token.includes(kw) || kw.includes(token))) {
          raw[axis] += 1.25;
          matchedAxis = true;
        }
      }

      const h = hashToken(token);
      const bucket = h % dimensions;
      const sign = ((h >>> 8) & 1) === 0 ? 1 : -1;
      raw[bucket] += (matchedAxis ? 0.35 : 0.75) * sign;

      if (token.length >= 3) {
        for (let i = 0; i <= token.length - 3; i++) {
          const trigramHash = hashToken(token.slice(i, i + 3));
          const triBucket = trigramHash % dimensions;
          const triSign = ((trigramHash >>> 4) & 1) === 0 ? 1 : -1;
          raw[triBucket] += 0.2 * triSign;
        }
      }
    }

    return this.normalizeVector(raw);
  }
}

export const SAMPLE_SAAS_DOCUMENTS = [
  {
    id: 'doc-telemetry-pulse',
    vector: [0.94, 0.32, 0.14, 0.12, 0.45, 0.28, 0.18, 0.62],
    metadata: {
      title: 'Real-Time LLM Latency Telemetry',
      category: 'Observability',
      tier: 'Enterprise',
      summary: 'Sub-second p99 latency traces and streaming token throughput dashboards.'
    }
  },
  {
    id: 'doc-prompt-budget',
    vector: [0.35, 0.88, 0.82, 0.10, 0.18, 0.15, 0.24, 0.20],
    metadata: {
      title: 'Prompt Token Cost Guardrails',
      category: 'AI & Billing',
      tier: 'Growth',
      summary: 'Automated budget caps and token-per-tenant spend alerts across LLM providers.'
    }
  },
  {
    id: 'doc-rag-retriever',
    vector: [0.18, 0.85, 0.12, 0.16, 0.24, 0.20, 0.95, 0.30],
    metadata: {
      title: 'Semantic RAG Vector Pipeline',
      category: 'Search / RAG',
      tier: 'Enterprise',
      summary: 'High-dimensional cosine retrieval with hybrid metadata filtering.'
    }
  },
  {
    id: 'doc-sso-vault',
    vector: [0.22, 0.08, 0.14, 0.96, 0.15, 0.18, 0.10, 0.54],
    metadata: {
      title: 'Zero-Trust SSO & RBAC Vault',
      category: 'Security',
      tier: 'Enterprise',
      summary: 'SAML 2.0, OIDC federation, scoped API keys, and SOC2 audit trails.'
    }
  },
  {
    id: 'doc-k8s-autoscale',
    vector: [0.58, 0.26, 0.30, 0.20, 0.95, 0.34, 0.14, 0.72],
    metadata: {
      title: 'GPU Inference Cluster Autoscaler',
      category: 'Compute',
      tier: 'Scale',
      summary: 'Predictive horizontal pod scaling driven by queue depth and GPU memory.'
    }
  },
  {
    id: 'doc-webhook-dlq',
    vector: [0.42, 0.12, 0.25, 0.28, 0.30, 0.95, 0.16, 0.68],
    metadata: {
      title: 'Idempotent Webhook Retry Queue',
      category: 'Events',
      tier: 'Growth',
      summary: 'Exponential backoff delivery, dead-letter replay, and HMAC verification.'
    }
  },
  {
    id: 'doc-usage-billing',
    vector: [0.24, 0.18, 0.96, 0.30, 0.16, 0.44, 0.12, 0.26],
    metadata: {
      title: 'Metered Usage & Invoice Engine',
      category: 'Billing',
      tier: 'Starter',
      summary: 'Real-time event metering, tiered overage pricing, and Stripe invoice sync.'
    }
  },
  {
    id: 'doc-incident-sla',
    vector: [0.70, 0.14, 0.16, 0.40, 0.48, 0.58, 0.12, 0.96],
    metadata: {
      title: 'Autonomous Incident Failover',
      category: 'Reliability',
      tier: 'Enterprise',
      summary: 'Multi-region circuit breakers, SLA burn-rate paging, and automated rollback.'
    }
  }
];

function parseVectorInput(rawText) {
  const cleaned = rawText.trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!cleaned) {
    throw new RangeError('Query vector cannot be empty.');
  }
  const parts = cleaned.split(/[\s,]+/).filter(Boolean);
  const parsed = parts.map((part, index) => {
    const num = Number(part);
    if (!Number.isFinite(num)) {
      throw new TypeError(`Invalid numeric value "${part}" at dimension ${index}.`);
    }
    return num;
  });
  return parsed;
}

function formatVectorChips(vector, maxChips = 8) {
  const visible = vector.slice(0, maxChips);
  const chips = visible.map((val, idx) => {
    const label = DIMENSION_LABELS[idx] || `d${idx}`;
    let toneClass = 'is-neutral';
    if (val >= 0.6) toneClass = 'is-high';
    else if (val > 0.15) toneClass = 'is-mid';
    else if (val < 0) toneClass = 'is-neg';
    return `<span class="vector-chip ${toneClass}" title="${escapeHtml(label)}: ${val.toFixed(4)}"><span class="chip-dim">${escapeHtml(label)}</span><span class="chip-val">${val.toFixed(2)}</span></span>`;
  });
  if (vector.length > maxChips) {
    chips.push(`<span class="vector-chip is-more">+${vector.length - maxChips} dims</span>`);
  }
  return chips.join('');
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const index = new SaasLaunchpadVectorIndex();
    for (const doc of SAMPLE_SAAS_DOCUMENTS) {
      index.addVector(doc.id, doc.vector, doc.metadata);
    }

    const queryTextEl = document.getElementById('query-text-input');
    const embedBtnEl = document.getElementById('btn-embed-query');
    const queryVectorEl = document.getElementById('query-vector-input');
    const queryPreviewEl = document.getElementById('query-vector-chips');
    const metricButtons = Array.from(document.querySelectorAll('[data-metric]'));
    const thresholdSliderEl = document.getElementById('threshold-slider');
    const thresholdValueEl = document.getElementById('threshold-value');
    const topKSelectEl = document.getElementById('top-k-select');
    const presetButtons = Array.from(document.querySelectorAll('[data-preset-vector]'));
    const resultsBodyEl = document.getElementById('results-table-body');
    const emptyStateEl = document.getElementById('results-empty');
    const errorBannerEl = document.getElementById('query-error-banner');
    const statIndexedEl = document.getElementById('stat-indexed-count');
    const statDimsEl = document.getElementById('stat-dimensions');
    const statLatencyEl = document.getElementById('stat-latency-ms');
    const statMatchesEl = document.getElementById('stat-match-count');

    const addFormEl = document.getElementById('add-vector-form');
    const docIdEl = document.getElementById('new-doc-id');
    const docTitleEl = document.getElementById('new-doc-title');
    const docCategoryEl = document.getElementById('new-doc-category');
    const docVectorEl = document.getElementById('new-doc-vector');
    const docTextEl = document.getElementById('new-doc-text');
    const addFeedbackEl = document.getElementById('add-vector-feedback');

    if (!queryVectorEl || !resultsBodyEl) return;

    let activeMetric = 'cosine';

    function setMetric(metric) {
      activeMetric = metric;
      for (const btn of metricButtons) {
        const isActive = btn.getAttribute('data-metric') === metric;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
      }
      runQuery();
    }

    function runQuery() {
      if (statIndexedEl) statIndexedEl.textContent = String(index.size);
      if (statDimsEl) statDimsEl.textContent = `${index.dimensions ?? 0}D`;

      const threshold = Number(thresholdSliderEl?.value ?? 0);
      if (thresholdValueEl) {
        thresholdValueEl.textContent = threshold.toFixed(2);
      }

      let queryVec;
      try {
        queryVec = parseVectorInput(queryVectorEl.value);
        if (index.size > 0 && queryVec.length !== index.dimensions) {
          throw new RangeError(
            `Expected ${index.dimensions} dimensions, received ${queryVec.length}.`
          );
        }
        if (errorBannerEl) {
          errorBannerEl.hidden = true;
          errorBannerEl.textContent = '';
        }
      } catch (err) {
        if (errorBannerEl) {
          errorBannerEl.hidden = false;
          errorBannerEl.textContent = err.message;
        }
        if (queryPreviewEl) queryPreviewEl.innerHTML = '';
        resultsBodyEl.innerHTML = '';
        if (emptyStateEl) emptyStateEl.hidden = false;
        if (statMatchesEl) statMatchesEl.textContent = '0';
        return;
      }

      const normalizedQuery = index.normalizeVector(queryVec);
      if (queryPreviewEl) {
        queryPreviewEl.innerHTML = formatVectorChips(normalizedQuery);
      }

      const kValue = topKSelectEl?.value === 'all'
        ? index.size
        : Number(topKSelectEl?.value ?? 5);

      const start = performance.now();
      const results = index.queryTopK(queryVec, kValue, {
        metric: activeMetric,
        threshold
      });
      const elapsed = performance.now() - start;

      if (statLatencyEl) {
        statLatencyEl.textContent = elapsed < 1
          ? `${(elapsed * 1000).toFixed(0)} µs`
          : `${elapsed.toFixed(3)} ms`;
      }
      if (statMatchesEl) {
        statMatchesEl.textContent = String(results.length);
      }

      if (results.length === 0) {
        resultsBodyEl.innerHTML = '';
        if (emptyStateEl) emptyStateEl.hidden = false;
        return;
      }

      if (emptyStateEl) emptyStateEl.hidden = true;

      resultsBodyEl.innerHTML = results.map((item, idx) => {
        const pct = Math.max(0, Math.min(100, item.similarity * 100));
        let barTone = 'is-low';
        if (pct >= 75) barTone = 'is-high';
        else if (pct >= 45) barTone = 'is-mid';

        const title = item.metadata?.title || item.id;
        const category = item.metadata?.category || 'Custom';
        const tier = item.metadata?.tier || 'Index';
        const summary = item.metadata?.summary || 'Custom indexed vector embedding.';

        return `
          <tr class="ranking-row ${idx === 0 ? 'is-top-match' : ''}">
            <td class="col-rank">
              <span class="rank-badge rank-${idx < 3 ? idx + 1 : 'other'}">#${idx + 1}</span>
            </td>
            <td class="col-doc">
              <div class="doc-title-line">
                <strong class="doc-title">${escapeHtml(title)}</strong>
                <span class="doc-meta-pill">${escapeHtml(category)}</span>
                <span class="doc-tier-pill">${escapeHtml(tier)}</span>
              </div>
              <div class="doc-id-line"><code>${escapeHtml(item.id)}</code> — ${escapeHtml(summary)}</div>
              <div class="vector-chip-row">${formatVectorChips(item.vector)}</div>
            </td>
            <td class="col-similarity">
              <div class="sim-score-header">
                <span class="sim-pct">${pct.toFixed(1)}%</span>
                <span class="sim-raw">${item.cosineSimilarity.toFixed(4)} cos</span>
              </div>
              <div class="sim-progress-track" role="progressbar" aria-valuenow="${pct.toFixed(1)}" aria-valuemin="0" aria-valuemax="100">
                <div class="sim-progress-fill ${barTone}" style="width: ${pct.toFixed(1)}%"></div>
              </div>
            </td>
            <td class="col-distance">
              <span class="distance-pill">${item.euclideanDistance.toFixed(4)}</span>
            </td>
          </tr>
        `;
      }).join('');
    }

    for (const btn of metricButtons) {
      btn.addEventListener('click', () => {
        setMetric(btn.getAttribute('data-metric'));
      });
    }

    for (const btn of presetButtons) {
      btn.addEventListener('click', () => {
        const vec = btn.getAttribute('data-preset-vector');
        const label = btn.getAttribute('data-preset-text');
        if (vec) queryVectorEl.value = vec;
        if (label && queryTextEl) queryTextEl.value = label;
        runQuery();
      });
    }

    embedBtnEl?.addEventListener('click', () => {
      const text = queryTextEl?.value?.trim() || '';
      if (!text) return;
      const vec = index.embedText(text, index.dimensions || DEFAULT_DIMENSIONS);
      queryVectorEl.value = vec.map((n) => n.toFixed(3)).join(', ');
      runQuery();
    });

    queryVectorEl.addEventListener('input', runQuery);
    thresholdSliderEl?.addEventListener('input', runQuery);
    topKSelectEl?.addEventListener('change', runQuery);

    addFormEl?.addEventListener('submit', (event) => {
      event.preventDefault();
      try {
        const rawId = docIdEl?.value?.trim();
        const title = docTitleEl?.value?.trim() || rawId;
        const category = docCategoryEl?.value?.trim() || 'Custom';
        const rawVecText = docVectorEl?.value?.trim();
        const rawDocText = docTextEl?.value?.trim();

        let vec;
        if (rawVecText) {
          vec = parseVectorInput(rawVecText);
        } else if (rawDocText) {
          vec = index.embedText(rawDocText, index.dimensions || DEFAULT_DIMENSIONS);
        } else {
          throw new RangeError('Provide either a numeric vector or text to embed.');
        }

        index.addVector(rawId, vec, {
          title,
          category,
          tier: 'Custom',
          summary: rawDocText || 'User-indexed custom embedding vector.'
        });

        if (addFeedbackEl) {
          addFeedbackEl.className = 'add-feedback is-ok';
          addFeedbackEl.textContent = `Indexed "${rawId}" (${vec.length}D).`;
        }
        addFormEl.reset();
        runQuery();
      } catch (err) {
        if (addFeedbackEl) {
          addFeedbackEl.className = 'add-feedback is-err';
          addFeedbackEl.textContent = err.message;
        }
      }
    });

    runQuery();
  });
}

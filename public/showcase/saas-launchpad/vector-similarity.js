export const DIMENSION_LABELS = [
  'Latency',
  'TokenCost',
  'ErrorRate',
  'Throughput',
  'CacheHit',
  'Guardrail',
  'ContextLen',
  'RagScore'
];

export const SAMPLE_SAAS_DOCUMENTS = [
  {
    id: 'TRACE-101',
    vector: [0.94, 0.70, 0.62, 0.32, 0.12, 0.15, 0.92, 0.95],
    metadata: {
      title: 'Hybrid RAG Retrieval P99 Latency Degradation',
      category: 'RAG Telemetry',
      cluster: 'us-east-prod'
    }
  },
  {
    id: 'TRACE-204',
    vector: [0.42, 0.97, 0.18, 0.86, 0.09, 0.11, 0.95, 0.48],
    metadata: {
      title: 'Unbounded System Prompt Token Cost Anomaly',
      category: 'FinOps Guard',
      cluster: 'eu-west-llm'
    }
  },
  {
    id: 'TRACE-309',
    vector: [0.28, 0.31, 0.88, 0.24, 0.14, 0.96, 0.61, 0.19],
    metadata: {
      title: 'Jailbreak Injection & Policy Classifier Block',
      category: 'Security Shield',
      cluster: 'edge-gateway'
    }
  },
  {
    id: 'TRACE-412',
    vector: [0.12, 0.15, 0.04, 0.94, 0.97, 0.08, 0.34, 0.88],
    metadata: {
      title: 'Semantic Vector Cache Fast-Path Hit Profile',
      category: 'Cache Telemetry',
      cluster: 'global-cdn'
    }
  },
  {
    id: 'TRACE-518',
    vector: [0.89, 0.68, 0.54, 0.41, 0.18, 0.21, 0.87, 0.91],
    metadata: {
      title: 'Vector DB Re-Ranking Timeout Under Peak Load',
      category: 'RAG Telemetry',
      cluster: 'us-west-prod'
    }
  },
  {
    id: 'TRACE-625',
    vector: [0.36, 0.91, 0.22, 0.79, 0.06, 0.14, 0.93, 0.52],
    metadata: {
      title: 'Multi-Agent Tool Loop Output Token Burst',
      category: 'FinOps Guard',
      cluster: 'us-east-prod'
    }
  },
  {
    id: 'TRACE-731',
    vector: [0.19, 0.24, 0.76, 0.38, 0.22, 0.91, 0.49, 0.27],
    metadata: {
      title: 'PII Redaction & Schema Validation Fallback',
      category: 'Security Shield',
      cluster: 'eu-central-compliance'
    }
  },
  {
    id: 'TRACE-844',
    vector: [0.09, 0.11, 0.03, 0.98, 0.95, 0.05, 0.28, 0.83],
    metadata: {
      title: 'Streaming SSE Batch Inference Baseline',
      category: 'Throughput SLA',
      cluster: 'ap-south-edge'
    }
  },
  {
    id: 'TRACE-912',
    vector: [0.74, 0.55, 0.81, 0.29, 0.11, 0.46, 0.72, 0.64],
    metadata: {
      title: 'Upstream Model 429 Rate-Limit Retry Cascade',
      category: 'Gateway Error',
      cluster: 'us-east-prod'
    }
  },
  {
    id: 'TRACE-977',
    vector: [0.51, 0.44, 0.12, 0.71, 0.68, 0.16, 0.66, 0.85],
    metadata: {
      title: 'Grounded Citation Context Compression Run',
      category: 'Context Optimizer',
      cluster: 'eu-west-llm'
    }
  }
];

export const PRESET_QUERIES = {
  'rag-latency': {
    label: 'RAG Latency Spike',
    vector: [0.91, 0.72, 0.64, 0.35, 0.14, 0.18, 0.89, 0.94]
  },
  'token-burn': {
    label: 'Token Cost Surge',
    vector: [0.40, 0.95, 0.20, 0.82, 0.08, 0.12, 0.94, 0.50]
  },
  'guardrail-alert': {
    label: 'Prompt Guardrail Alert',
    vector: [0.25, 0.28, 0.85, 0.26, 0.16, 0.95, 0.58, 0.22]
  },
  'edge-cache': {
    label: 'Semantic Cache Hit',
    vector: [0.10, 0.14, 0.04, 0.96, 0.96, 0.06, 0.30, 0.86]
  }
};

function isVectorLike(value) {
  return Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView));
}

function assertValidVector(vector, label = 'vector') {
  if (!isVectorLike(vector) || vector.length === 0) {
    throw new TypeError(`${label} must be a non-empty array or typed array of finite numbers.`);
  }
  for (let i = 0; i < vector.length; i += 1) {
    const val = vector[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new TypeError(`${label}[${i}] must be a finite number.`);
    }
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * In-browser high-dimensional vector index supporting pre-normalized
 * cosine similarity and Euclidean distance Top-K nearest neighbor search.
 */
export class SaasLaunchpadVectorIndex {
  constructor(options = {}) {
    if (options.dimensions !== undefined && options.dimensions !== null) {
      if (!Number.isInteger(options.dimensions) || options.dimensions <= 0) {
        throw new TypeError('dimensions must be a positive integer.');
      }
      this.dimensions = options.dimensions;
      this.fixedDimensions = true;
    } else {
      this.dimensions = null;
      this.fixedDimensions = false;
    }
    this.entries = new Map();
    this.lastQueryDurationMs = 0;
  }

  get size() {
    return this.entries.size;
  }

  magnitude(vector) {
    assertValidVector(vector, 'vector');
    let sumSq = 0;
    for (let i = 0; i < vector.length; i += 1) {
      sumSq += vector[i] * vector[i];
    }
    return Math.sqrt(sumSq);
  }

  normalizeVector(vector) {
    assertValidVector(vector, 'vector');
    const len = vector.length;
    let sumSq = 0;
    for (let i = 0; i < len; i += 1) {
      sumSq += vector[i] * vector[i];
    }
    const norm = Math.sqrt(sumSq);
    const out = new Array(len);
    if (norm === 0) {
      out.fill(0);
      return out;
    }
    const invNorm = 1 / norm;
    for (let i = 0; i < len; i += 1) {
      out[i] = vector[i] * invNorm;
    }
    return out;
  }

  addVector(id, vector, metadata = {}) {
    if (id === undefined || id === null || String(id).trim() === '') {
      throw new TypeError('id must be a non-empty string or number.');
    }
    assertValidVector(vector, 'vector');

    if (this.dimensions === null) {
      this.dimensions = vector.length;
    } else if (vector.length !== this.dimensions) {
      throw new Error(`Dimension mismatch: expected ${this.dimensions}, received ${vector.length}.`);
    }

    const len = vector.length;
    const rawCopy = new Float64Array(len);
    const unitCopy = new Float64Array(len);
    let sumSq = 0;
    for (let i = 0; i < len; i += 1) {
      const val = vector[i];
      rawCopy[i] = val;
      sumSq += val * val;
    }

    const mag = Math.sqrt(sumSq);
    if (mag > 0) {
      const invMag = 1 / mag;
      for (let i = 0; i < len; i += 1) {
        unitCopy[i] = rawCopy[i] * invMag;
      }
    }

    const key = String(id).trim();
    const record = {
      id: key,
      vector: rawCopy,
      normalized: unitCopy,
      magnitude: mag,
      metadata: metadata && typeof metadata === 'object' ? { ...metadata } : {}
    };
    this.entries.set(key, record);

    return {
      id: record.id,
      vector: Array.from(record.vector),
      normalized: Array.from(record.normalized),
      magnitude: record.magnitude,
      metadata: { ...record.metadata }
    };
  }

  removeVector(id) {
    const removed = this.entries.delete(String(id).trim());
    if (this.entries.size === 0 && !this.fixedDimensions) {
      this.dimensions = null;
    }
    return removed;
  }

  clear() {
    this.entries.clear();
    if (!this.fixedDimensions) {
      this.dimensions = null;
    }
    this.lastQueryDurationMs = 0;
  }

  cosineSimilarity(vA, vB) {
    assertValidVector(vA, 'vA');
    assertValidVector(vB, 'vB');
    if (vA.length !== vB.length) {
      throw new Error(`Dimension mismatch: vA (${vA.length}) !== vB (${vB.length}).`);
    }

    let dot = 0;
    let normASq = 0;
    let normBSq = 0;
    for (let i = 0; i < vA.length; i += 1) {
      const a = vA[i];
      const b = vB[i];
      dot += a * b;
      normASq += a * a;
      normBSq += b * b;
    }

    if (normASq === 0 || normBSq === 0) {
      return 0;
    }
    return clamp(dot / (Math.sqrt(normASq) * Math.sqrt(normBSq)), -1, 1);
  }

  euclideanDistance(vA, vB) {
    assertValidVector(vA, 'vA');
    assertValidVector(vB, 'vB');
    if (vA.length !== vB.length) {
      throw new Error(`Dimension mismatch: vA (${vA.length}) !== vB (${vB.length}).`);
    }

    let sumSq = 0;
    for (let i = 0; i < vA.length; i += 1) {
      const diff = vA[i] - vB[i];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq);
  }

  queryTopK(targetVector, k = 5, options = {}) {
    const start = performance.now();
    assertValidVector(targetVector, 'targetVector');

    if (this.dimensions !== null && targetVector.length !== this.dimensions) {
      throw new Error(`Dimension mismatch: expected ${this.dimensions}, received ${targetVector.length}.`);
    }

    if (!Number.isFinite(k) || k <= 0 || this.entries.size === 0) {
      this.lastQueryDurationMs = performance.now() - start;
      return [];
    }

    const metric = options.metric === 'euclidean' ? 'euclidean' : 'cosine';
    const hasThreshold = typeof options.threshold === 'number' && Number.isFinite(options.threshold);
    const len = targetVector.length;

    let targetSumSq = 0;
    for (let i = 0; i < len; i += 1) {
      targetSumSq += targetVector[i] * targetVector[i];
    }
    const targetMag = Math.sqrt(targetSumSq);
    const targetUnit = new Float64Array(len);
    if (targetMag > 0) {
      const invTargetMag = 1 / targetMag;
      for (let i = 0; i < len; i += 1) {
        targetUnit[i] = targetVector[i] * invTargetMag;
      }
    }

    const matches = [];
    for (const entry of this.entries.values()) {
      const storedVec = entry.vector;
      const storedUnit = entry.normalized;

      let dot = 0;
      let distSq = 0;
      const canDot = targetMag > 0 && entry.magnitude > 0;
      for (let i = 0; i < len; i += 1) {
        if (canDot) {
          dot += targetUnit[i] * storedUnit[i];
        }
        const diff = targetVector[i] - storedVec[i];
        distSq += diff * diff;
      }

      const similarity = canDot ? clamp(dot, -1, 1) : 0;
      const distance = Math.sqrt(distSq);

      if (hasThreshold) {
        if (metric === 'cosine' && similarity < options.threshold) continue;
        if (metric === 'euclidean' && distance > options.threshold) continue;
      }

      matches.push({
        id: entry.id,
        similarity,
        similarityPercent: clamp(similarity, 0, 1) * 100,
        distance,
        score: metric === 'euclidean' ? distance : similarity,
        vector: Array.from(storedVec),
        metadata: { ...entry.metadata }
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
    const topResults = matches.slice(0, limit).map((item, idx) => ({
      rank: idx + 1,
      ...item
    }));

    this.lastQueryDurationMs = performance.now() - start;
    return topResults;
  }
}

export function parseVectorInput(input) {
  const parts = String(input)
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new Error('Enter comma-separated numeric vector components.');
  }
  return parts.map((token) => {
    const num = Number(token);
    if (!Number.isFinite(num)) {
      throw new Error(`Invalid numeric component "${token}".`);
    }
    return num;
  });
}

if (typeof document !== 'undefined') {
  const initUI = () => {
    const $ = (id) => document.getElementById(id);
    const queryInput = $('query-vector-input');
    const thresholdSlider = $('threshold-slider');
    const thresholdValue = $('threshold-value');
    const thresholdLabel = $('threshold-label');
    const topKInput = $('topk-input');
    const queryChipsEl = $('query-vector-chips');
    const resultsBodyEl = $('results-tbody');
    const errorBannerEl = $('error-banner');
    const metricCountEl = $('stat-doc-count');
    const metricDimEl = $('stat-dimensions');
    const metricLatencyEl = $('stat-latency');
    const metricMatchesEl = $('stat-matches');
    const runQueryBtn = $('run-query-btn');
    const addFormEl = $('add-vector-form');
    const addIdInput = $('new-doc-id');
    const addTitleInput = $('new-doc-title');
    const addCategoryInput = $('new-doc-category');
    const addVectorInput = $('new-doc-vector');
    const addStatusEl = $('add-status');

    if (!queryInput || !thresholdSlider || !topKInput || !resultsBodyEl) {
      return;
    }

    const index = new SaasLaunchpadVectorIndex();
    for (const doc of SAMPLE_SAAS_DOCUMENTS) {
      index.addVector(doc.id, doc.vector, doc.metadata);
    }

    const metricButtons = Array.from(document.querySelectorAll('[data-metric]'));
    const presetButtons = Array.from(document.querySelectorAll('[data-preset]'));
    let activeMetric = 'cosine';

    const createEl = (tag, className, text) => {
      const el = document.createElement(tag);
      if (className) el.className = className;
      if (text !== undefined) el.textContent = text;
      return el;
    };

    const renderVectorChips = (container, vector) => {
      container.replaceChildren(
        ...vector.map((val, idx) => {
          const label = DIMENSION_LABELS[idx] ?? `D${idx}`;
          const chip = createEl('span', 'vector-chip');
          chip.append(
            createEl('span', 'chip-dim', label),
            createEl('span', 'chip-val', val.toFixed(2))
          );
          return chip;
        })
      );
    };

    const syncThresholdUI = (resetToDefault = false) => {
      if (activeMetric === 'cosine') {
        thresholdSlider.min = '-1';
        thresholdSlider.max = '1';
        thresholdSlider.step = '0.05';
        if (resetToDefault || Number(thresholdSlider.value) > 1) {
          thresholdSlider.value = '0.20';
        }
        thresholdLabel.textContent = 'Min Cosine Similarity Threshold';
        const val = Number(thresholdSlider.value);
        thresholdValue.textContent = `${val.toFixed(2)} (${(Math.max(0, val) * 100).toFixed(0)}%)`;
      } else {
        thresholdSlider.min = '0';
        thresholdSlider.max = '3';
        thresholdSlider.step = '0.05';
        if (resetToDefault || Number(thresholdSlider.value) < 0) {
          thresholdSlider.value = '1.80';
        }
        thresholdLabel.textContent = 'Max Euclidean Distance Threshold';
        thresholdValue.textContent = `<= ${Number(thresholdSlider.value).toFixed(2)}`;
      }
    };

    const updateMetricButtons = () => {
      for (const btn of metricButtons) {
        const selected = btn.dataset.metric === activeMetric;
        btn.setAttribute('aria-pressed', String(selected));
        btn.classList.toggle('is-active', selected);
      }
    };

    const runQuery = () => {
      errorBannerEl.textContent = '';
      errorBannerEl.hidden = true;

      let targetVector;
      try {
        targetVector = parseVectorInput(queryInput.value);
        if (index.dimensions !== null && targetVector.length !== index.dimensions) {
          throw new Error(`Expected ${index.dimensions} dimensions, got ${targetVector.length}.`);
        }
      } catch (err) {
        errorBannerEl.textContent = err.message;
        errorBannerEl.hidden = false;
        queryChipsEl.replaceChildren();
        return;
      }

      renderVectorChips(queryChipsEl, targetVector);

      const k = Math.max(1, Math.min(50, Number.parseInt(topKInput.value, 10) || 5));
      const threshold = Number(thresholdSlider.value);
      const results = index.queryTopK(targetVector, k, {
        metric: activeMetric,
        threshold
      });

      metricCountEl.textContent = String(index.size);
      metricDimEl.textContent = index.dimensions ? `${index.dimensions}D` : '0D';
      metricLatencyEl.textContent = `${index.lastQueryDurationMs.toFixed(3)} ms`;
      metricMatchesEl.textContent = `${results.length} / ${k}`;

      if (results.length === 0) {
        const emptyRow = createEl('tr', 'empty-row');
        const cell = createEl(
          'td',
          'empty-cell',
          'No indexed embeddings matched the active threshold. Adjust the threshold slider to broaden nearest neighbors.'
        );
        cell.colSpan = 5;
        emptyRow.append(cell);
        resultsBodyEl.replaceChildren(emptyRow);
        return;
      }

      const rows = results.map((res) => {
        const tr = createEl('tr', res.rank === 1 ? 'ranking-row is-top-match' : 'ranking-row');

        const rankTd = createEl('td', 'rank-cell');
        rankTd.append(createEl('span', 'rank-badge', `#${res.rank}`));

        const docTd = createEl('td', 'doc-cell');
        const docTitle = createEl('div', 'doc-title', res.metadata.title || res.id);
        const docMeta = createEl('div', 'doc-meta');
        docMeta.append(
          createEl('span', 'doc-id', res.id),
          createEl('span', 'doc-category', res.metadata.category || 'Custom Vector')
        );
        if (res.metadata.cluster) {
          docMeta.append(createEl('span', 'doc-cluster', res.metadata.cluster));
        }
        docTd.append(docTitle, docMeta);

        const vecTd = createEl('td', 'vec-cell');
        const chipsWrap = createEl('div', 'vector-chips-grid');
        renderVectorChips(chipsWrap, res.vector);
        vecTd.append(chipsWrap);

        const simTd = createEl('td', 'sim-cell');
        const pct = Math.max(0, Math.min(100, res.similarityPercent));
        const barHeader = createEl('div', 'sim-bar-header');
        barHeader.append(
          createEl('span', 'sim-pct', `${pct.toFixed(1)}%`),
          createEl('span', 'sim-raw', `cos ${res.similarity.toFixed(4)}`)
        );
        const track = createEl('div', 'sim-progress-track');
        const fill = createEl('div', 'sim-progress-fill');
        fill.style.width = `${pct.toFixed(1)}%`;
        if (pct >= 80) fill.classList.add('tier-high');
        else if (pct >= 50) fill.classList.add('tier-mid');
        else fill.classList.add('tier-low');
        track.append(fill);
        simTd.append(barHeader, track);

        const distTd = createEl('td', 'dist-cell');
        distTd.append(createEl('span', 'dist-value', res.distance.toFixed(4)));

        tr.append(rankTd, docTd, vecTd, simTd, distTd);
        return tr;
      });

      resultsBodyEl.replaceChildren(...rows);
    };

    metricButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeMetric = btn.dataset.metric === 'euclidean' ? 'euclidean' : 'cosine';
        updateMetricButtons();
        syncThresholdUI(true);
        runQuery();
      });
    });

    presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = PRESET_QUERIES[btn.dataset.preset];
        if (!preset) return;
        queryInput.value = preset.vector.join(', ');
        presetButtons.forEach((other) => other.classList.toggle('is-selected', other === btn));
        runQuery();
      });
    });

    queryInput.addEventListener('input', () => {
      presetButtons.forEach((btn) => btn.classList.remove('is-selected'));
      runQuery();
    });

    thresholdSlider.addEventListener('input', () => {
      syncThresholdUI();
      runQuery();
    });

    topKInput.addEventListener('input', runQuery);
    runQueryBtn?.addEventListener('click', runQuery);

    addFormEl?.addEventListener('submit', (event) => {
      event.preventDefault();
      addStatusEl.textContent = '';
      addStatusEl.classList.remove('is-error');

      try {
        const vec = parseVectorInput(addVectorInput.value);
        const id = addIdInput.value.trim();
        const title = addTitleInput.value.trim() || id;
        const category = addCategoryInput.value.trim() || 'Custom Embedding';
        index.addVector(id, vec, { title, category, cluster: 'custom-index' });
        addStatusEl.textContent = `Indexed ${id} (${vec.length}D vector).`;
        addFormEl.reset();
        runQuery();
      } catch (err) {
        addStatusEl.textContent = err.message;
        addStatusEl.classList.add('is-error');
      }
    });

    updateMetricButtons();
    syncThresholdUI();
    runQuery();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUI);
  } else {
    initUI();
  }
}

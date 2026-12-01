/**
 * Cybersecurity Sentinel — In-Browser Vector Embedding & Cosine Similarity Matcher
 * High-dimensional threat signature index storing security telemetry embeddings,
 * computing L2 normalization, cosine similarity, and Euclidean distance, and
 * executing Top-K nearest-neighbor ranking queries in sub-millisecond loops.
 */

export const DIMENSION_LABELS = Object.freeze([
  'LateralMov',
  'ExfilRate',
  'PrivEsc',
  'C2Beacon',
  'PayloadEnt',
  'AuthAnom',
  'PersistIdx',
  'ZeroDaySig'
]);

export const SAMPLE_THREAT_VECTORS = [
  {
    id: 'SIG-APT-01',
    vector: [0.91, 0.87, 0.84, 0.96, 0.89, 0.72, 0.94, 0.88],
    metadata: {
      title: 'APT-29 Encrypted DNS C2 Beacon & Lateral Pivot',
      category: 'C2 & Exfiltration',
      severity: 'CRITICAL'
    }
  },
  {
    id: 'SIG-RNW-02',
    vector: [0.97, 0.79, 0.82, 0.64, 0.98, 0.68, 0.91, 0.76],
    metadata: {
      title: 'Ransomware SMB Worm Propagation & High-Entropy Ciphering',
      category: 'Ransomware',
      severity: 'CRITICAL'
    }
  },
  {
    id: 'SIG-KBR-03',
    vector: [0.83, 0.34, 0.98, 0.41, 0.46, 0.95, 0.77, 0.58],
    metadata: {
      title: 'Kerberoasting TGS Ticket Harvest & Domain Admin Escalation',
      category: 'Privilege Escalation',
      severity: 'HIGH'
    }
  },
  {
    id: 'SIG-IAM-04',
    vector: [0.44, 0.94, 0.79, 0.52, 0.61, 0.92, 0.49, 0.42],
    metadata: {
      title: 'Cloud IAM STS Token Replay & S3 Bulk Snapshot Exfil',
      category: 'Cloud Identity',
      severity: 'HIGH'
    }
  },
  {
    id: 'SIG-LOT-05',
    vector: [0.69, 0.51, 0.74, 0.88, 0.63, 0.59, 0.85, 0.79],
    metadata: {
      title: 'Living-off-the-Land WMI/PowerShell Fileless Beacon',
      category: 'Fileless Execution',
      severity: 'HIGH'
    }
  },
  {
    id: 'SIG-EBP-06',
    vector: [0.38, 0.46, 0.93, 0.72, 0.81, 0.54, 0.99, 0.95],
    metadata: {
      title: 'eBPF Kernel Hook Rootkit & Syscall Table Tampering',
      category: 'Kernel Persistence',
      severity: 'CRITICAL'
    }
  },
  {
    id: 'SIG-SUP-07',
    vector: [0.57, 0.68, 0.65, 0.77, 0.84, 0.43, 0.79, 0.92],
    metadata: {
      title: 'Unsigned CI/CD Artifact Injection & Zero-Day Loader',
      category: 'Supply Chain',
      severity: 'CRITICAL'
    }
  },
  {
    id: 'SIG-CRD-08',
    vector: [0.29, 0.22, 0.48, 0.19, 0.24, 0.97, 0.31, 0.18],
    metadata: {
      title: 'Distributed Credential Stuffing & MFA Fatigue Burst',
      category: 'Auth Anomaly',
      severity: 'MEDIUM'
    }
  },
  {
    id: 'SIG-API-09',
    vector: [0.21, 0.74, 0.36, 0.31, 0.58, 0.76, 0.22, 0.69],
    metadata: {
      title: 'Zero-Trust Gateway JWT Replay & Schema Fuzz Probe',
      category: 'API Abuse',
      severity: 'MEDIUM'
    }
  },
  {
    id: 'SIG-BAS-10',
    vector: [0.12, 0.14, 0.18, 0.05, 0.19, 0.08, 0.15, 0.04],
    metadata: {
      title: 'Verified Signed Patch Window & Bastion SSH Telemetry',
      category: 'Baseline Benign',
      severity: 'LOW'
    }
  }
];

export const PRESET_QUERIES = {
  'c2-lateral': {
    label: 'APT C2 & Lateral Spread',
    vector: [0.90, 0.85, 0.82, 0.95, 0.87, 0.70, 0.92, 0.86]
  },
  'priv-esc': {
    label: 'Identity & PrivEsc Burst',
    vector: [0.76, 0.42, 0.96, 0.40, 0.48, 0.94, 0.72, 0.55]
  },
  'kernel-zeroday': {
    label: 'Kernel Persistence / 0-Day',
    vector: [0.42, 0.50, 0.91, 0.74, 0.83, 0.52, 0.97, 0.94]
  },
  'benign-baseline': {
    label: 'Authorized Baseline Traffic',
    vector: [0.14, 0.15, 0.19, 0.06, 0.20, 0.09, 0.16, 0.05]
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
 * In-memory high-dimensional vector index for Cybersecurity Sentinel.
 * Pre-normalizes vectors upon insertion for sub-millisecond cosine Top-K queries.
 */
export class CybersecuritySentinelVectorIndex {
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

    if (this.entries.size === 0) {
      if (this.fixedDimensions && targetVector.length !== this.dimensions) {
        throw new Error(`Dimension mismatch: expected ${this.dimensions}, received ${targetVector.length}.`);
      }
      this.lastQueryDurationMs = performance.now() - start;
      return [];
    }

    if (this.dimensions !== null && targetVector.length !== this.dimensions) {
      throw new Error(`Dimension mismatch: expected ${this.dimensions}, received ${targetVector.length}.`);
    }

    if (!Number.isFinite(k) || k <= 0) {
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
      const computeDot = targetMag > 0 && entry.magnitude > 0;
      for (let i = 0; i < len; i += 1) {
        if (computeDot) {
          dot += targetUnit[i] * storedUnit[i];
        }
        const diff = targetVector[i] - storedVec[i];
        distSq += diff * diff;
      }

      const similarity = computeDot ? clamp(dot, -1, 1) : 0;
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
  const index = new CybersecuritySentinelVectorIndex();
  for (const doc of SAMPLE_THREAT_VECTORS) {
    index.addVector(doc.id, doc.vector, doc.metadata);
  }

  const $ = (id) => document.getElementById(id);
  const queryInput = $('query-vector-input');
  const thresholdSlider = $('threshold-slider');
  const thresholdValue = $('threshold-value');
  const thresholdLabel = $('threshold-label');
  const topKInput = $('topk-input');
  const metricButtons = Array.from(document.querySelectorAll('[data-metric]'));
  const presetButtons = Array.from(document.querySelectorAll('[data-preset]'));
  const queryChipsEl = $('query-vector-chips');
  const resultsBodyEl = $('results-tbody');
  const errorBannerEl = $('error-banner');
  const metricCountEl = $('stat-doc-count');
  const metricDimEl = $('stat-dimensions');
  const metricLatencyEl = $('stat-latency');
  const metricMatchesEl = $('stat-matches');

  const addFormEl = $('add-vector-form');
  const addIdInput = $('new-doc-id');
  const addTitleInput = $('new-doc-title');
  const addCategoryInput = $('new-doc-category');
  const addSeveritySelect = $('new-doc-severity');
  const addVectorInput = $('new-doc-vector');
  const addStatusEl = $('add-status');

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
        if (val >= 0.8) chip.classList.add('is-elevated');
        const keySpan = createEl('span', 'chip-dim', label);
        const valSpan = createEl('span', 'chip-val', val.toFixed(2));
        chip.append(keySpan, valSpan);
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
        thresholdSlider.value = '0.25';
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
        'No threat signature embeddings matched the active threshold. Relax the threshold slider to broaden nearest neighbors.'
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
        createEl('span', 'doc-category', res.metadata.category || 'Custom Signature')
      );
      if (res.metadata.severity) {
        const sev = String(res.metadata.severity).toUpperCase();
        const sevBadge = createEl('span', `doc-severity sev-${sev.toLowerCase()}`, sev);
        docMeta.append(sevBadge);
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
  $('run-query-btn').addEventListener('click', runQuery);

  addFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    addStatusEl.textContent = '';
    addStatusEl.classList.remove('is-error');

    try {
      const vec = parseVectorInput(addVectorInput.value);
      const id = addIdInput.value.trim();
      const title = addTitleInput.value.trim() || id;
      const category = addCategoryInput.value.trim() || 'Custom Signature';
      const severity = addSeveritySelect ? addSeveritySelect.value : 'HIGH';
      index.addVector(id, vec, { title, category, severity });
      addStatusEl.textContent = `Indexed ${id} (${vec.length}D threat embedding).`;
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
}

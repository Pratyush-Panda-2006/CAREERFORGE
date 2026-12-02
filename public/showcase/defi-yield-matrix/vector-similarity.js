/**
 * YIELD MATRIX // DeFi Liquidity & APY Vector Similarity Engine
 * Pure in-browser vector index supporting cosine similarity, Euclidean distance,
 * L2 normalization, and sub-millisecond Top-K nearest-neighbor ranking.
 */

export const DIMENSION_LABELS = [
  'APY Yield',
  'TVL Depth',
  'IL Safety',
  'Slippage Guard',
  'Utilization',
  'Audit Trust',
];

export const DEFAULT_DEFI_VECTORS = [
  {
    id: 'pool-eth-usdc-v3',
    vector: [0.78, 0.96, 0.72, 0.94, 0.84, 0.97],
    metadata: {
      title: 'ETH/USDC Concentrated LP',
      protocol: 'Uniswap V3 · Arbitrum',
      strategy: 'Blue-Chip Core',
    },
  },
  {
    id: 'pool-wsteth-eth-curve',
    vector: [0.62, 0.98, 0.97, 0.98, 0.79, 0.96],
    metadata: {
      title: 'wstETH/ETH Stableswap Vault',
      protocol: 'Curve Finance · Mainnet',
      strategy: 'LSD Pegged',
    },
  },
  {
    id: 'pool-usdc-usdt-aave',
    vector: [0.48, 0.99, 0.99, 0.99, 0.88, 0.98],
    metadata: {
      title: 'USDC/USDT Lending Reserve',
      protocol: 'Aave V3 · Optimism',
      strategy: 'Stablecoin Yield',
    },
  },
  {
    id: 'pool-arb-eth-camelot',
    vector: [0.92, 0.64, 0.48, 0.71, 0.91, 0.82],
    metadata: {
      title: 'ARB/ETH Incentivized Farm',
      protocol: 'Camelot DEX · Arbitrum',
      strategy: 'High APY',
    },
  },
  {
    id: 'pool-jitosol-sol-orca',
    vector: [0.81, 0.85, 0.94, 0.89, 0.86, 0.91],
    metadata: {
      title: 'JitoSOL/SOL Whirlpools',
      protocol: 'Orca · Solana',
      strategy: 'Liquid Staking',
    },
  },
  {
    id: 'pool-pendle-pt-ezeth',
    vector: [0.95, 0.74, 0.88, 0.78, 0.93, 0.85],
    metadata: {
      title: 'PT-ezETH Fixed Yield Maturity',
      protocol: 'Pendle · Mainnet',
      strategy: 'Yield Tokenization',
    },
  },
  {
    id: 'pool-gmx-glp-arb',
    vector: [0.87, 0.82, 0.66, 0.85, 0.90, 0.89],
    metadata: {
      title: 'GMX Perp Liquidity Basket',
      protocol: 'GMX V2 · Arbitrum',
      strategy: 'Delta-Neutral Fee',
    },
  },
  {
    id: 'pool-meme-degen-lp',
    vector: [0.99, 0.24, 0.14, 0.31, 0.96, 0.35],
    metadata: {
      title: 'Micro-Cap Volatile Emissions',
      protocol: 'DegenSwap · Base',
      strategy: 'High IL Risk',
    },
  },
  {
    id: 'pool-sdai-maker-dsr',
    vector: [0.54, 0.97, 0.99, 0.97, 0.72, 0.99],
    metadata: {
      title: 'sDAI Treasury Savings Rate',
      protocol: 'MakerDAO · Mainnet',
      strategy: 'RWA Yield',
    },
  },
  {
    id: 'pool-tbtc-wbtc-convex',
    vector: [0.69, 0.91, 0.95, 0.93, 0.76, 0.94],
    metadata: {
      title: 'tBTC/WBTC Boosted Pool',
      protocol: 'Convex · Mainnet',
      strategy: 'Bitcoin Pegged',
    },
  },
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

/**
 * Parse a comma-, semicolon-, or whitespace-separated vector string into finite numbers.
 * @param {string} text
 * @returns {number[]}
 */
export function parseVectorInput(text) {
  if (typeof text !== 'string') {
    throw new TypeError('Vector input must be a string of comma-separated numbers.');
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

export class DefiYieldMatrixVectorIndex {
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

  /**
   * Compute the unit L2-normalized Float64Array for a vector (or zero vector if norm is 0).
   */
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
    return DefiYieldMatrixVectorIndex.normalizeVector(vector);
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
    return DefiYieldMatrixVectorIndex.cosineSimilarity(vA, vB);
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
    return DefiYieldMatrixVectorIndex.euclideanDistance(vA, vB);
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

    return scored.slice(0, Math.min(limit, scored.length));
  }
}

// Browser UI Controller (guarded for Node unit-test isolation)
if (typeof document !== 'undefined') {
  const index = new DefiYieldMatrixVectorIndex();
  for (const preset of DEFAULT_DEFI_VECTORS) {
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
    const t0 = performance.now();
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
    const elapsedMs = performance.now() - t0;

    $('latency-badge').textContent = `${elapsedMs.toFixed(3)} ms`;
    setStatus(
      `Matched ${results.length} of ${index.size} pool embeddings in ${elapsedMs.toFixed(3)} ms (${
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
        'No pool vectors pass the current threshold. Lower the similarity threshold or adjust the query vector.'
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

      // Pool & Metadata
      const nodeTd = makeEl('td', 'col-pool');
      nodeTd.append(
        makeEl('div', 'pool-title', item.metadata.title || item.id),
        makeEl(
          'div',
          'pool-meta',
          `${item.id}${item.metadata.protocol ? ` · ${item.metadata.protocol}` : ''}${
            item.metadata.strategy ? ` · ${item.metadata.strategy}` : ''
          }`
        )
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
        protocol: 'Custom Pool',
        strategy: 'User Ingested',
      });
      renderCorpusStats();
      renderResults();
      $('new-id-input').value = '';
      $('new-title-input').value = '';
      $('new-vector-input').value = '';
      setStatus(`Added pool vector "${id}" (${vec.length}D) to index.`, false);
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  renderCorpusStats();
  updateThresholdLabel();
  renderResults();
}

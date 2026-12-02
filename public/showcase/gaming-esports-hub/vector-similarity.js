/**
 * Gaming Esports Hub — In-Browser High-Dimensional Vector Similarity Engine
 *
 * Isolated module providing `GamingEsportsHubVectorIndex` for storing
 * high-dimensional document embeddings, computing cosine similarity and
 * Euclidean distance, normalizing vectors, and running sub-millisecond Top-K
 * nearest-neighbor queries with optional UI binding.
 */

const EPSILON = 1e-12;

export const DIMENSION_LABELS = Object.freeze([
  'Aggression',
  'Entry Impact',
  'Utility IQ',
  'Clutch Factor',
  'Econ Control',
  'Map Control',
  'Aim Precision',
  'Comms Synergy'
]);

export const ESPORTS_EMBEDDING_PRESETS = Object.freeze([
  {
    id: 'pro-tenz-duelist',
    vector: [0.95, 0.92, 0.58, 0.84, 0.62, 0.74, 0.98, 0.76],
    metadata: {
      name: 'VTX.Kaelen — Hyper-Entry Duelist',
      role: 'Duelist',
      team: 'Vortex Prime',
      region: 'NA-EAST',
      acs: 274
    }
  },
  {
    id: 'pro-boaster-igl',
    vector: [0.42, 0.48, 0.96, 0.79, 0.94, 0.95, 0.72, 0.99],
    metadata: {
      name: 'FNC.Aldric — Tactical Macro IGL',
      role: 'IGL / Controller',
      team: 'Aegis Europe',
      region: 'EU-WEST',
      acs: 189
    }
  },
  {
    id: 'pro-less-sentinel',
    vector: [0.51, 0.44, 0.86, 0.93, 0.91, 0.92, 0.89, 0.82],
    metadata: {
      name: 'LOUD.Vero — Anchor Sentinel',
      role: 'Sentinel',
      team: 'Solaris BR',
      region: 'SA-SOUTH',
      acs: 218
    }
  },
  {
    id: 'pro-leo-initiator',
    vector: [0.59, 0.64, 0.95, 0.91, 0.87, 0.88, 0.86, 0.94],
    metadata: {
      name: 'NTH.Soren — Flash Initiator',
      role: 'Initiator',
      team: 'Nordic Five',
      region: 'EU-NORTH',
      acs: 224
    }
  },
  {
    id: 'pro-kang-operator',
    vector: [0.89, 0.88, 0.63, 0.87, 0.78, 0.81, 0.96, 0.71],
    metadata: {
      name: 'EDG.Ryu — Aggressive Operator',
      role: 'Duelist / AWP',
      team: 'Crimson Lotus',
      region: 'AP-EAST',
      acs: 263
    }
  },
  {
    id: 'pro-mako-controller',
    vector: [0.47, 0.52, 0.93, 0.88, 0.90, 0.94, 0.83, 0.91],
    metadata: {
      name: 'DRX.Han — Site Anchor Smoke',
      role: 'Controller',
      team: 'Seoul Titans',
      region: 'AP-NORTH',
      acs: 205
    }
  },
  {
    id: 'pro-aspas-space',
    vector: [0.93, 0.95, 0.61, 0.86, 0.72, 0.77, 0.97, 0.79],
    metadata: {
      name: 'LEV.Mateo — Space-Creator Entry',
      role: 'Duelist',
      team: 'Apex Latam',
      region: 'SA-WEST',
      acs: 279
    }
  },
  {
    id: 'pro-chronicle-flex',
    vector: [0.68, 0.71, 0.89, 0.89, 0.85, 0.86, 0.87, 0.93],
    metadata: {
      name: 'VTX.Nyx — Multi-Role Flex',
      role: 'Flex',
      team: 'Vortex Prime',
      region: 'EU-CENTRAL',
      acs: 231
    }
  },
  {
    id: 'strat-default-slow',
    vector: [0.25, 0.30, 0.95, 0.74, 0.96, 0.97, 0.68, 0.95],
    metadata: {
      name: 'Strat: Late-Round Map Squeeze',
      role: 'Playbook',
      team: 'Meta Lab',
      region: 'GLOBAL',
      acs: 210
    }
  },
  {
    id: 'strat-rush-execute',
    vector: [0.97, 0.96, 0.54, 0.65, 0.42, 0.51, 0.88, 0.84],
    metadata: {
      name: 'Strat: 5-Man Fast Site Crunch',
      role: 'Playbook',
      team: 'Meta Lab',
      region: 'GLOBAL',
      acs: 245
    }
  },
  {
    id: 'strat-anti-meta',
    vector: [-0.72, -0.68, 0.44, 0.61, 0.82, 0.79, 0.55, 0.64],
    metadata: {
      name: 'Strat: Counter-Aggression Trap',
      role: 'Counter-Strat',
      team: 'Meta Lab',
      region: 'GLOBAL',
      acs: 198
    }
  }
]);

export const QUERY_ARCHETYPES = Object.freeze({
  entry_fragger: {
    label: 'Hyper-Entry Duelist',
    vector: [0.94, 0.94, 0.58, 0.85, 0.66, 0.75, 0.97, 0.77]
  },
  macro_igl: {
    label: 'Macro IGL / Controller',
    vector: [0.44, 0.49, 0.95, 0.84, 0.93, 0.95, 0.76, 0.96]
  },
  clutch_anchor: {
    label: 'Late-Round Clutch Anchor',
    vector: [0.50, 0.46, 0.88, 0.94, 0.91, 0.92, 0.88, 0.85]
  },
  flex_support: {
    label: 'Utility Flex / Initiator',
    vector: [0.64, 0.68, 0.92, 0.90, 0.86, 0.87, 0.86, 0.93]
  },
  passive_trap: {
    label: 'Anti-Aggression Counter',
    vector: [-0.70, -0.65, 0.45, 0.60, 0.80, 0.78, 0.55, 0.65]
  }
});

/**
 * Validate and convert a numeric vector input into a Float64Array.
 * @param {number[] | Float32Array | Float64Array} vector
 * @param {string} [label='vector']
 * @returns {Float64Array}
 */
function toFloat64Vector(vector, label = 'vector') {
  if (
    !vector ||
    typeof vector === 'string' ||
    typeof vector.length !== 'number' ||
    vector instanceof DataView
  ) {
    throw new TypeError(`${label} must be a non-empty array or TypedArray of finite numbers.`);
  }
  const len = vector.length;
  if (!Number.isInteger(len) || len <= 0) {
    throw new RangeError(`${label} must have at least 1 dimension.`);
  }

  const out = new Float64Array(len);
  for (let i = 0; i < len; i += 1) {
    const val = vector[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new TypeError(`${label}[${i}] must be a finite number.`);
    }
    out[i] = val;
  }
  return out;
}

/**
 * Clamp a scalar within [min, max].
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * High-performance in-browser vector index supporting cosine similarity,
 * Euclidean distance, L2 normalization, and Top-K nearest neighbor search.
 */
export class GamingEsportsHubVectorIndex {
  #dimensions = null;
  #records = [];
  #idToSlot = new Map();
  #lastQueryMetrics = {
    durationMs: 0,
    scannedCount: 0,
    matchedCount: 0,
    metric: 'cosine',
    k: 0
  };

  /**
   * @param {Object} [options]
   * @param {number|null} [options.dimensions=null] Fixed dimensionality, or inferred on first insert.
   * @param {'cosine'|'euclidean'} [options.defaultMetric='cosine'] Default ranking metric.
   */
  constructor(options = {}) {
    if (options.dimensions !== undefined && options.dimensions !== null) {
      if (!Number.isInteger(options.dimensions) || options.dimensions <= 0) {
        throw new RangeError('dimensions must be a positive integer.');
      }
      this.#dimensions = options.dimensions;
    }

    const metric = options.defaultMetric ?? 'cosine';
    if (metric !== 'cosine' && metric !== 'euclidean') {
      throw new RangeError(`Unsupported defaultMetric "${metric}". Expected "cosine" or "euclidean".`);
    }
    this.defaultMetric = metric;
  }

  /**
   * Number of indexed vectors.
   * @returns {number}
   */
  get size() {
    return this.#records.length;
  }

  /**
   * Fixed embedding dimensionality, or null if not yet established.
   * @returns {number|null}
   */
  get dimensions() {
    return this.#dimensions;
  }

  /**
   * Normalize a vector to unit L2 length. Returns a zero vector when magnitude is 0.
   * @param {number[] | Float32Array | Float64Array} vector
   * @returns {number[]}
   */
  normalizeVector(vector) {
    const vec = toFloat64Vector(vector, 'vector');
    const len = vec.length;
    let sumSq = 0;
    for (let i = 0; i < len; i += 1) {
      const x = vec[i];
      sumSq += x * x;
    }
    const result = new Array(len);
    if (sumSq === 0) {
      result.fill(0);
      return result;
    }
    const invNorm = 1 / Math.sqrt(sumSq);
    for (let i = 0; i < len; i += 1) {
      result[i] = vec[i] * invNorm;
    }
    return result;
  }

  /**
   * Compute L2 norm (magnitude) of a vector.
   * @param {number[] | Float32Array | Float64Array} vector
   * @returns {number}
   */
  vectorNorm(vector) {
    const vec = toFloat64Vector(vector, 'vector');
    let sumSq = 0;
    for (let i = 0; i < vec.length; i += 1) {
      sumSq += vec[i] * vec[i];
    }
    return Math.sqrt(sumSq);
  }

  /**
   * Compute exact cosine similarity between two equal-length vectors in [-1, 1].
   * Returns 0 if either vector has zero magnitude.
   * @param {number[] | Float32Array | Float64Array} vA
   * @param {number[] | Float32Array | Float64Array} vB
   * @returns {number}
   */
  cosineSimilarity(vA, vB) {
    const a = toFloat64Vector(vA, 'vA');
    const b = toFloat64Vector(vB, 'vB');
    if (a.length !== b.length) {
      throw new RangeError(
        `Vector dimension mismatch: vA has ${a.length} dimensions, vB has ${b.length}.`
      );
    }

    let dot = 0;
    let normASq = 0;
    let normBSq = 0;
    const len = a.length;

    for (let i = 0; i < len; i += 1) {
      const x = a[i];
      const y = b[i];
      dot += x * y;
      normASq += x * x;
      normBSq += y * y;
    }

    if (normASq === 0 || normBSq === 0) {
      return 0;
    }

    return clamp(dot / (Math.sqrt(normASq) * Math.sqrt(normBSq)), -1, 1);
  }

  /**
   * Compute exact Euclidean (L2) distance between two equal-length vectors.
   * @param {number[] | Float32Array | Float64Array} vA
   * @param {number[] | Float32Array | Float64Array} vB
   * @returns {number}
   */
  euclideanDistance(vA, vB) {
    const a = toFloat64Vector(vA, 'vA');
    const b = toFloat64Vector(vB, 'vB');
    if (a.length !== b.length) {
      throw new RangeError(
        `Vector dimension mismatch: vA has ${a.length} dimensions, vB has ${b.length}.`
      );
    }

    let sumSq = 0;
    const len = a.length;
    for (let i = 0; i < len; i += 1) {
      const diff = a[i] - b[i];
      sumSq += diff * diff;
    }

    return Math.sqrt(sumSq);
  }

  /**
   * Add or update an embedding vector in the index.
   * @param {string} id Unique document or player embedding identifier.
   * @param {number[] | Float32Array | Float64Array} vector Embedding coordinates.
   * @param {Object} [metadata={}] Associated metadata payload.
   * @returns {{ id: string, dimensions: number, norm: number, metadata: Object }}
   */
  addVector(id, vector, metadata = {}) {
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new TypeError('Vector id must be a non-empty string.');
    }

    const normalizedId = id.trim();
    const vec = toFloat64Vector(vector, 'vector');

    if (this.#dimensions === null) {
      this.#dimensions = vec.length;
    } else if (vec.length !== this.#dimensions) {
      throw new RangeError(
        `Dimension mismatch for "${normalizedId}": expected ${this.#dimensions}, got ${vec.length}.`
      );
    }

    const len = vec.length;
    let sumSq = 0;
    for (let i = 0; i < len; i += 1) {
      sumSq += vec[i] * vec[i];
    }

    const norm = Math.sqrt(sumSq);
    const normalized = new Float64Array(len);
    if (norm > 0) {
      const invNorm = 1 / norm;
      for (let i = 0; i < len; i += 1) {
        normalized[i] = vec[i] * invNorm;
      }
    }

    const clonedMeta = metadata && typeof metadata === 'object' ? { ...metadata } : {};
    const record = {
      id: normalizedId,
      vector: vec,
      normalized,
      norm,
      metadata: clonedMeta
    };

    const existingSlot = this.#idToSlot.get(normalizedId);
    if (existingSlot !== undefined) {
      this.#records[existingSlot] = record;
    } else {
      const slot = this.#records.length;
      this.#records.push(record);
      this.#idToSlot.set(normalizedId, slot);
    }

    return {
      id: normalizedId,
      dimensions: len,
      norm,
      metadata: { ...clonedMeta }
    };
  }

  /**
   * Retrieve a stored entry by id.
   * @param {string} id
   * @returns {{ id: string, vector: number[], norm: number, metadata: Object } | null}
   */
  getVector(id) {
    const slot = this.#idToSlot.get(id);
    if (slot === undefined) return null;
    const rec = this.#records[slot];
    return {
      id: rec.id,
      vector: Array.from(rec.vector),
      norm: rec.norm,
      metadata: { ...rec.metadata }
    };
  }

  /**
   * Remove a stored vector by id in O(1) swap-remove.
   * @param {string} id
   * @returns {boolean}
   */
  removeVector(id) {
    const slot = this.#idToSlot.get(id);
    if (slot === undefined) return false;

    const lastIdx = this.#records.length - 1;
    if (slot !== lastIdx) {
      const moved = this.#records[lastIdx];
      this.#records[slot] = moved;
      this.#idToSlot.set(moved.id, slot);
    }
    this.#records.pop();
    this.#idToSlot.delete(id);
    return true;
  }

  /**
   * Clear all indexed vectors.
   * @param {boolean} [resetDimensions=false] If true, also clears inferred dimensionality.
   */
  clear(resetDimensions = false) {
    this.#records = [];
    this.#idToSlot.clear();
    if (resetDimensions) {
      this.#dimensions = null;
    }
  }

  /**
   * Return shallow copies of all indexed entries.
   * @returns {Array<{ id: string, vector: number[], norm: number, metadata: Object }>}
   */
  listVectors() {
    return this.#records.map((rec) => ({
      id: rec.id,
      vector: Array.from(rec.vector),
      norm: rec.norm,
      metadata: { ...rec.metadata }
    }));
  }

  /**
   * Return telemetry from the most recent queryTopK call.
   * @returns {{ durationMs: number, scannedCount: number, matchedCount: number, metric: string, k: number }}
   */
  getLastQueryMetrics() {
    return { ...this.#lastQueryMetrics };
  }

  /**
   * Execute a Top-K nearest-neighbor search against the index.
   * Uses pre-normalized Float64Arrays for sub-millisecond cosine dot-product loops
   * and bounded Top-K insertion to avoid full-corpus sorting overhead.
   *
   * @param {number[] | Float32Array | Float64Array} targetVector Query embedding vector.
   * @param {number} [k=5] Maximum number of nearest neighbors to return.
   * @param {Object} [options={}]
   * @param {'cosine'|'euclidean'} [options.metric] Ranking metric ('cosine' or 'euclidean').
   * @param {number} [options.threshold] Minimum similarity threshold (cosine in [-1, 1], or normalized 1/(1+d) in (0, 1] for euclidean).
   * @param {number} [options.maxDistance] Optional maximum Euclidean distance cap when metric is 'euclidean'.
   * @returns {Array<{
   *   rank: number,
   *   id: string,
   *   cosineSimilarity: number,
   *   euclideanDistance: number,
   *   similarityPercent: number,
   *   score: number,
   *   vector: number[],
   *   metadata: Object
   * }>}
   */
  queryTopK(targetVector, k = 5, options = {}) {
    const queryVec = toFloat64Vector(targetVector, 'targetVector');
    const metric = options.metric ?? this.defaultMetric;
    if (metric !== 'cosine' && metric !== 'euclidean') {
      throw new RangeError(`Unsupported metric "${metric}". Expected "cosine" or "euclidean".`);
    }

    if (typeof k !== 'number' || Number.isNaN(k)) {
      throw new TypeError('k must be a valid number.');
    }

    const total = this.#records.length;
    if (this.#dimensions !== null && queryVec.length !== this.#dimensions) {
      throw new RangeError(
        `Query dimension mismatch: index expects ${this.#dimensions}, got ${queryVec.length}.`
      );
    }

    const limit = Math.min(Math.max(0, Math.floor(k)), total);
    const startMs = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();

    if (total === 0 || limit === 0) {
      const endMs = typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
      this.#lastQueryMetrics = {
        durationMs: Math.max(0, endMs - startMs),
        scannedCount: 0,
        matchedCount: 0,
        metric,
        k: limit
      };
      return [];
    }

    const dim = queryVec.length;
    const hasThreshold = typeof options.threshold === 'number' && Number.isFinite(options.threshold);
    const threshold = hasThreshold ? options.threshold : -Infinity;
    const hasMaxDistance = typeof options.maxDistance === 'number' && Number.isFinite(options.maxDistance);
    const maxDistance = hasMaxDistance ? options.maxDistance : Infinity;

    // Pre-normalize query vector once outside the hot scan loop.
    let qSumSq = 0;
    for (let d = 0; d < dim; d += 1) {
      const v = queryVec[d];
      qSumSq += v * v;
    }
    const qNorm = Math.sqrt(qSumSq);
    const qNormalized = new Float64Array(dim);
    if (qNorm > 0) {
      const invQNorm = 1 / qNorm;
      for (let d = 0; d < dim; d += 1) {
        qNormalized[d] = queryVec[d] * invQNorm;
      }
    }

    // Maintain a bounded sorted candidate array of at most `limit` items.
    // Ranked descending by `rankScore` (for cosine: cosSim; for euclidean: -dist).
    const topCandidates = [];
    let matchedCount = 0;
    const records = this.#records;

    for (let idx = 0; idx < total; idx += 1) {
      const rec = records[idx];
      let primaryScore = 0;
      let rankScore = 0;

      if (metric === 'cosine') {
        if (qNorm > 0 && rec.norm > 0) {
          let dot = 0;
          const recNormed = rec.normalized;
          for (let d = 0; d < dim; d += 1) {
            dot += qNormalized[d] * recNormed[d];
          }
          primaryScore = clamp(dot, -1, 1);
        } else {
          primaryScore = 0;
        }
        if (hasThreshold && primaryScore < threshold - EPSILON) {
          continue;
        }
        rankScore = primaryScore;
      } else {
        let sumSq = 0;
        const recVec = rec.vector;
        for (let d = 0; d < dim; d += 1) {
          const diff = queryVec[d] - recVec[d];
          sumSq += diff * diff;
        }
        primaryScore = Math.sqrt(sumSq);
        if (hasMaxDistance && primaryScore > maxDistance + EPSILON) {
          continue;
        }
        if (hasThreshold) {
          const normalizedSim = 1 / (1 + primaryScore);
          if (normalizedSim < threshold - EPSILON) {
            continue;
          }
        }
        rankScore = -primaryScore;
      }

      matchedCount += 1;

      if (topCandidates.length === limit) {
        const worst = topCandidates[limit - 1];
        if (
          rankScore < worst.rankScore - EPSILON ||
          (Math.abs(rankScore - worst.rankScore) <= EPSILON && rec.id.localeCompare(worst.rec.id) >= 0)
        ) {
          continue;
        }
      }

      const candidate = { rec, primaryScore, rankScore };
      let insertPos = topCandidates.length;
      while (insertPos > 0) {
        const prev = topCandidates[insertPos - 1];
        const diff = candidate.rankScore - prev.rankScore;
        if (diff > EPSILON || (Math.abs(diff) <= EPSILON && candidate.rec.id.localeCompare(prev.rec.id) < 0)) {
          insertPos -= 1;
        } else {
          break;
        }
      }

      if (insertPos < limit) {
        topCandidates.splice(insertPos, 0, candidate);
        if (topCandidates.length > limit) {
          topCandidates.pop();
        }
      }
    }

    // Hydrate both metrics only for the final <= k winning neighbors.
    const results = new Array(topCandidates.length);
    for (let i = 0; i < topCandidates.length; i += 1) {
      const { rec, primaryScore } = topCandidates[i];
      let cosSim;
      let euclidDist;

      if (metric === 'cosine') {
        cosSim = primaryScore;
        let sumSq = 0;
        const recVec = rec.vector;
        for (let d = 0; d < dim; d += 1) {
          const diff = queryVec[d] - recVec[d];
          sumSq += diff * diff;
        }
        euclidDist = Math.sqrt(sumSq);
      } else {
        euclidDist = primaryScore;
        if (qNorm > 0 && rec.norm > 0) {
          let dot = 0;
          const recNormed = rec.normalized;
          for (let d = 0; d < dim; d += 1) {
            dot += qNormalized[d] * recNormed[d];
          }
          cosSim = clamp(dot, -1, 1);
        } else {
          cosSim = 0;
        }
      }

      const similarityPercent = metric === 'cosine'
        ? clamp(cosSim, 0, 1) * 100
        : (1 / (1 + euclidDist)) * 100;

      results[i] = {
        rank: i + 1,
        id: rec.id,
        cosineSimilarity: cosSim,
        euclideanDistance: euclidDist,
        similarityPercent,
        score: metric === 'cosine' ? cosSim : euclidDist,
        vector: Array.from(rec.vector),
        metadata: { ...rec.metadata }
      };
    }

    const endMs = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();

    this.#lastQueryMetrics = {
      durationMs: Math.max(0, endMs - startMs),
      scannedCount: total,
      matchedCount,
      metric,
      k: limit
    };

    return results;
  }
}

/* ============================================================================
 * Browser UI Controller (only active when mounted in vector-similarity.html)
 * ========================================================================== */

/**
 * Parse a comma-, space-, or JSON-array-formatted vector string.
 * @param {string} rawText
 * @param {number|null} expectedDim
 * @returns {number[]}
 */
export function parseVectorInput(rawText, expectedDim = null) {
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) {
    throw new Error('Query vector cannot be empty.');
  }

  let parts;
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) {
      throw new Error('JSON vector input must be a numeric array.');
    }
    parts = parsed;
  } else {
    parts = trimmed
      .split(/[\s,;]+/)
      .filter(Boolean)
      .map((token) => Number(token));
  }

  if (parts.length === 0 || parts.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
    throw new Error('All vector coordinates must be valid finite numbers.');
  }

  if (expectedDim !== null && parts.length !== expectedDim) {
    throw new Error(`Expected ${expectedDim} dimensions, received ${parts.length}.`);
  }

  return parts;
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createSampledHighDimDataset(index, count = 250) {
  const dim = index.dimensions ?? 8;
  for (let i = 1; i <= count; i += 1) {
    const seed = i * 1.6180339;
    const vec = Array.from({ length: dim }, (_, d) => {
      const wave = Math.sin(seed * (d + 1)) * 0.45 + 0.52;
      return Number(clamp(wave, -1, 1).toFixed(2));
    });
    index.addVector(`sim-bot-${String(i).padStart(3, '0')}`, vec, {
      name: `Scrim Bot #${String(i).padStart(3, '0')}`,
      role: ['Duelist', 'Initiator', 'Controller', 'Sentinel', 'IGL'][i % 5],
      team: `Tier-2 Squad ${(i % 12) + 1}`,
      region: ['NA-EAST', 'EU-WEST', 'AP-NORTH', 'SA-SOUTH'][i % 4],
      acs: 170 + ((i * 19) % 120)
    });
  }
}

export function mountVectorSimilarity(root) {
  if (!root) return;

  const index = new GamingEsportsHubVectorIndex({ dimensions: 8, defaultMetric: 'cosine' });
  for (const preset of ESPORTS_EMBEDDING_PRESETS) {
    index.addVector(preset.id, preset.vector, preset.metadata);
  }

  const state = {
    metric: 'cosine',
    threshold: 0,
    topK: 5,
    queryVector: [...QUERY_ARCHETYPES.entry_fragger.vector]
  };

  const el = {
    queryInput: root.querySelector('#query-vector-input'),
    queryChips: root.querySelector('#query-dimension-chips'),
    queryError: root.querySelector('#query-error-msg'),
    archetypeSelect: root.querySelector('#archetype-select'),
    metricCosineBtn: root.querySelector('#btn-metric-cosine'),
    metricEuclideanBtn: root.querySelector('#btn-metric-euclidean'),
    thresholdSlider: root.querySelector('#threshold-slider'),
    thresholdValue: root.querySelector('#threshold-value'),
    thresholdHint: root.querySelector('#threshold-hint'),
    topKInput: root.querySelector('#topk-input'),
    topKValue: root.querySelector('#topk-value'),
    runQueryBtn: root.querySelector('#btn-run-query'),
    normalizeQueryBtn: root.querySelector('#btn-normalize-query'),
    benchmarkBtn: root.querySelector('#btn-seed-corpus'),
    resetBtn: root.querySelector('#btn-reset-corpus'),
    addForm: root.querySelector('#add-vector-form'),
    addIdInput: root.querySelector('#add-vector-id'),
    addNameInput: root.querySelector('#add-vector-name'),
    addRoleInput: root.querySelector('#add-vector-role'),
    addVectorInput: root.querySelector('#add-vector-coords'),
    addStatus: root.querySelector('#add-vector-status'),
    resultsBody: root.querySelector('#results-table-body'),
    emptyState: root.querySelector('#results-empty-state'),
    telemetryCount: root.querySelector('#telemetry-vector-count'),
    telemetryDim: root.querySelector('#telemetry-dimensions'),
    telemetryLatency: root.querySelector('#telemetry-latency'),
    telemetryMetric: root.querySelector('#telemetry-metric'),
    telemetryMatched: root.querySelector('#telemetry-matched')
  };

  function syncQueryChips(vec) {
    if (!el.queryChips) return;
    el.queryChips.innerHTML = vec
      .map((val, idx) => {
        const label = DIMENSION_LABELS[idx] ?? `D${idx + 1}`;
        const tone = val >= 0.75 ? 'chip-high' : val <= 0 ? 'chip-neg' : 'chip-mid';
        return `<span class="vec-chip ${tone}" title="${escapeHtml(label)}: ${val.toFixed(3)}"><strong>${escapeHtml(label.split(' ')[0])}</strong> ${val.toFixed(2)}</span>`;
      })
      .join('');
  }

  function renderResults() {
    const results = index.queryTopK(state.queryVector, state.topK, {
      metric: state.metric,
      threshold: state.threshold
    });
    const metrics = index.getLastQueryMetrics();

    if (el.telemetryCount) el.telemetryCount.textContent = String(index.size);
    if (el.telemetryDim) el.telemetryDim.textContent = `${index.dimensions ?? 0}D`;
    if (el.telemetryLatency) el.telemetryLatency.textContent = `${metrics.durationMs.toFixed(3)} ms`;
    if (el.telemetryMetric) el.telemetryMetric.textContent = state.metric.toUpperCase();
    if (el.telemetryMatched) el.telemetryMatched.textContent = `${results.length} / ${metrics.matchedCount}`;

    if (!el.resultsBody) return;

    if (results.length === 0) {
      el.resultsBody.innerHTML = '';
      if (el.emptyState) el.emptyState.hidden = false;
      return;
    }

    if (el.emptyState) el.emptyState.hidden = true;

    el.resultsBody.innerHTML = results
      .map((item) => {
        const rankClass =
          item.rank === 1 ? 'rank-row rank-gold' :
            item.rank === 2 ? 'rank-row rank-cyan' :
              item.rank === 3 ? 'rank-row rank-purple' : 'rank-row';
        const pct = item.similarityPercent.toFixed(1);
        const barTier =
          item.similarityPercent >= 80 ? 'sim-high' :
            item.similarityPercent >= 50 ? 'sim-mid' : 'sim-low';

        const chipsHtml = item.vector
          .map((coord, dimIdx) => {
            const dimName = DIMENSION_LABELS[dimIdx] ?? `D${dimIdx + 1}`;
            const tone = coord >= 0.75 ? 'chip-high' : coord <= 0 ? 'chip-neg' : 'chip-mid';
            return `<span class="vec-chip ${tone}" title="${escapeHtml(dimName)}: ${coord.toFixed(3)}">${escapeHtml(dimName.slice(0, 3).toUpperCase())} ${coord.toFixed(2)}</span>`;
          })
          .join('');

        const metaTitle = item.metadata.name || item.id;
        const metaSub = [item.metadata.role, item.metadata.team, item.metadata.region]
          .filter(Boolean)
          .join(' · ');

        return `
          <tr class="${rankClass}">
            <td class="col-rank"><span class="rank-pill">#${item.rank}</span></td>
            <td class="col-doc">
              <div class="doc-title">${escapeHtml(metaTitle)}</div>
              <div class="doc-meta"><code>${escapeHtml(item.id)}</code>${metaSub ? ` · ${escapeHtml(metaSub)}` : ''}</div>
            </td>
            <td class="col-chips">
              <div class="chip-strip">${chipsHtml}</div>
            </td>
            <td class="col-similarity">
              <div class="sim-cell">
                <div class="sim-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
                  <div class="sim-fill ${barTier}" style="width: ${pct}%"></div>
                </div>
                <span class="sim-pct">${pct}%</span>
              </div>
            </td>
            <td class="col-num">${item.cosineSimilarity.toFixed(4)}</td>
            <td class="col-num">${item.euclideanDistance.toFixed(4)}</td>
          </tr>
        `;
      })
      .join('');
  }

  function applyQueryFromInput() {
    if (!el.queryInput) return;
    try {
      const parsed = parseVectorInput(el.queryInput.value, index.dimensions);
      state.queryVector = parsed;
      if (el.queryError) el.queryError.textContent = '';
      syncQueryChips(parsed);
      renderResults();
    } catch (err) {
      if (el.queryError) el.queryError.textContent = err.message;
    }
  }

  function updateMetricButtons() {
    if (el.metricCosineBtn) {
      const active = state.metric === 'cosine';
      el.metricCosineBtn.classList.toggle('active', active);
      el.metricCosineBtn.setAttribute('aria-pressed', String(active));
    }
    if (el.metricEuclideanBtn) {
      const active = state.metric === 'euclidean';
      el.metricEuclideanBtn.classList.toggle('active', active);
      el.metricEuclideanBtn.setAttribute('aria-pressed', String(active));
    }
    if (el.thresholdSlider && el.thresholdHint && el.thresholdValue) {
      if (state.metric === 'cosine') {
        el.thresholdSlider.min = '-1';
        el.thresholdSlider.max = '1';
        el.thresholdSlider.step = '0.05';
        el.thresholdHint.textContent = 'Min Cosine Similarity [-1.00 to 1.00]';
      } else {
        el.thresholdSlider.min = '0';
        el.thresholdSlider.max = '1';
        el.thresholdSlider.step = '0.05';
        if (state.threshold < 0) state.threshold = 0;
        el.thresholdSlider.value = String(state.threshold);
        el.thresholdHint.textContent = 'Min Proximity Score 1/(1+d) [0.00 to 1.00]';
      }
      el.thresholdValue.textContent = state.threshold.toFixed(2);
    }
  }

  if (el.queryInput) {
    el.queryInput.value = state.queryVector.map((n) => n.toFixed(2)).join(', ');
  }
  syncQueryChips(state.queryVector);
  updateMetricButtons();

  el.archetypeSelect?.addEventListener('change', (e) => {
    const preset = QUERY_ARCHETYPES[e.target.value];
    if (!preset) return;
    state.queryVector = [...preset.vector];
    if (el.queryInput) {
      el.queryInput.value = state.queryVector.map((n) => n.toFixed(2)).join(', ');
    }
    if (el.queryError) el.queryError.textContent = '';
    syncQueryChips(state.queryVector);
    renderResults();
  });

  el.metricCosineBtn?.addEventListener('click', () => {
    state.metric = 'cosine';
    updateMetricButtons();
    renderResults();
  });

  el.metricEuclideanBtn?.addEventListener('click', () => {
    state.metric = 'euclidean';
    updateMetricButtons();
    renderResults();
  });

  el.thresholdSlider?.addEventListener('input', (e) => {
    state.threshold = Number(e.target.value);
    if (el.thresholdValue) el.thresholdValue.textContent = state.threshold.toFixed(2);
    renderResults();
  });

  el.topKInput?.addEventListener('input', (e) => {
    state.topK = Math.max(1, Number(e.target.value) || 1);
    if (el.topKValue) el.topKValue.textContent = String(state.topK);
    renderResults();
  });

  el.runQueryBtn?.addEventListener('click', applyQueryFromInput);
  el.queryInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyQueryFromInput();
    }
  });

  el.normalizeQueryBtn?.addEventListener('click', () => {
    try {
      const parsed = parseVectorInput(el.queryInput?.value ?? '', index.dimensions);
      const unit = index.normalizeVector(parsed);
      state.queryVector = unit;
      if (el.queryInput) {
        el.queryInput.value = unit.map((n) => n.toFixed(4)).join(', ');
      }
      if (el.queryError) el.queryError.textContent = '';
      syncQueryChips(unit);
      renderResults();
    } catch (err) {
      if (el.queryError) el.queryError.textContent = err.message;
    }
  });

  el.benchmarkBtn?.addEventListener('click', () => {
    createSampledHighDimDataset(index, 250);
    renderResults();
  });

  el.resetBtn?.addEventListener('click', () => {
    index.clear(false);
    for (const preset of ESPORTS_EMBEDDING_PRESETS) {
      index.addVector(preset.id, preset.vector, preset.metadata);
    }
    renderResults();
  });

  el.addForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    try {
      const id = el.addIdInput?.value.trim() || `custom-${index.size + 1}`;
      const name = el.addNameInput?.value.trim() || id;
      const role = el.addRoleInput?.value.trim() || 'Custom Prospect';
      const coords = parseVectorInput(el.addVectorInput?.value ?? '', index.dimensions);
      index.addVector(id, coords, {
        name,
        role,
        team: 'Custom Scout',
        region: 'OPEN'
      });
      if (el.addStatus) {
        el.addStatus.textContent = `Indexed "${id}" (${coords.length}D).`;
        el.addStatus.className = 'status-note status-ok';
      }
      if (el.addIdInput) el.addIdInput.value = '';
      if (el.addNameInput) el.addNameInput.value = '';
      renderResults();
    } catch (err) {
      if (el.addStatus) {
        el.addStatus.textContent = err.message;
        el.addStatus.className = 'status-note status-err';
      }
    }
  });

  renderResults();
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-gaming-esports-hub-vector]');
  if (root) {
    mountVectorSimilarity(root);
  }
}

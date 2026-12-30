const finiteVector = (vector, name = 'vector') => {
  if (!Array.isArray(vector) || vector.length === 0 || vector.some((value) => !Number.isFinite(value))) {
    throw new TypeError(`${name} must be a non-empty array of finite numbers.`);
  }
  return vector;
};

const normOf = (vector) => Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));

const normalized = (vector) => {
  const norm = normOf(vector);
  return norm === 0 ? vector.map(() => 0) : vector.map((value) => value / norm);
};

/** In-memory vector index with normalized embeddings and cosine / Euclidean ranking. */
export class SaasLaunchpadVectorIndex {
  #vectors = new Map();

  constructor({ dimensions = null } = {}) {
    if (dimensions !== null && (!Number.isInteger(dimensions) || dimensions < 1)) {
      throw new RangeError('dimensions must be a positive integer or null.');
    }
    this.dimensions = dimensions;
  }

  get size() {
    return this.#vectors.size;
  }

  get dimension() {
    return this.dimensions ?? this.#vectors.values().next().value?.vector.length ?? 0;
  }

  addVector(id, vector, metadata = {}) {
    if (id === undefined || id === null || String(id).trim() === '') throw new TypeError('id is required.');
    finiteVector(vector);
    const key = String(id);
    if (this.#vectors.has(key)) throw new Error(`A vector with id "${key}" already exists.`);
    if (this.dimensions !== null && vector.length !== this.dimensions) {
      throw new RangeError(`Expected ${this.dimensions} dimensions, received ${vector.length}.`);
    }
    if (this.#vectors.size > 0 && vector.length !== this.dimension) {
      throw new RangeError(`All indexed vectors must have ${this.dimension} dimensions.`);
    }
    if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) {
      throw new TypeError('metadata must be an object.');
    }
    const values = [...vector];
    this.#vectors.set(key, Object.freeze({
      id: key,
      vector: Object.freeze(values),
      normalized: Object.freeze(normalized(values)),
      norm: normOf(values),
      metadata: Object.freeze({ ...metadata }),
    }));
    if (this.dimensions === null) this.dimensions = vector.length;
    return this.#vectors.get(key);
  }

  cosineSimilarity(vA, vB) {
    finiteVector(vA, 'vA');
    finiteVector(vB, 'vB');
    if (vA.length !== vB.length) throw new RangeError('Vectors must have equal dimensions.');
    const normA = normOf(vA);
    const normB = normOf(vB);
    if (normA === 0 || normB === 0) return 0;
    const dot = vA.reduce((sum, value, index) => sum + value * vB[index], 0);
    return Math.max(-1, Math.min(1, dot / (normA * normB)));
  }

  euclideanDistance(vA, vB) {
    finiteVector(vA, 'vA');
    finiteVector(vB, 'vB');
    if (vA.length !== vB.length) throw new RangeError('Vectors must have equal dimensions.');
    return Math.sqrt(vA.reduce((sum, value, index) => sum + (value - vB[index]) ** 2, 0));
  }

  queryTopK(targetVector, k, { metric = 'cosine', threshold = null } = {}) {
    finiteVector(targetVector, 'targetVector');
    if (!Number.isInteger(k) || k < 0) throw new RangeError('k must be a non-negative integer.');
    if (!['cosine', 'euclidean'].includes(metric)) throw new TypeError('metric must be "cosine" or "euclidean".');
    if (this.#vectors.size > 0 && targetVector.length !== this.dimension) {
      throw new RangeError(`Expected ${this.dimension} query dimensions, received ${targetVector.length}.`);
    }
    if (threshold !== null && !Number.isFinite(threshold)) throw new TypeError('threshold must be finite or null.');
    if (k === 0 || this.#vectors.size === 0) return [];

    const results = [...this.#vectors.values()].map((entry) => {
      const similarity = this.cosineSimilarity(targetVector, entry.vector);
      const distance = this.euclideanDistance(targetVector, entry.vector);
      return {
        id: entry.id,
        vector: [...entry.vector],
        normalizedVector: [...entry.normalized],
        metadata: { ...entry.metadata },
        similarity,
        distance,
        score: metric === 'cosine' ? similarity : distance,
      };
    }).filter((result) => {
      if (threshold === null) return true;
      return metric === 'cosine' ? result.similarity >= threshold : result.distance <= threshold;
    });

    results.sort((left, right) => metric === 'cosine'
      ? right.similarity - left.similarity || left.id.localeCompare(right.id)
      : left.distance - right.distance || left.id.localeCompare(right.id));
    return results.slice(0, k);
  }

  getVector(id) {
    const entry = this.#vectors.get(String(id));
    return entry ? { id: entry.id, vector: [...entry.vector], normalizedVector: [...entry.normalized], metadata: { ...entry.metadata } } : null;
  }

  clear() {
    this.#vectors.clear();
    if (this.dimensions === null) this.dimensions = null;
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const EMBEDDING_DIMENSIONS = 128;
  const embedText = (text) => {
    const vector = Array(EMBEDDING_DIMENSIONS).fill(0);
    for (const token of String(text).toLowerCase().match(/[a-z0-9]+/g) ?? []) {
      let hash = 2166136261;
      for (let position = 0; position < token.length; position += 1) {
        hash ^= token.charCodeAt(position);
        hash = Math.imul(hash, 16777619);
      }
      const slot = (hash >>> 0) % EMBEDDING_DIMENSIONS;
      vector[slot] += 1 + Math.min(token.length, 10) / 20;
    }
    return vector;
  };
  const index = new SaasLaunchpadVectorIndex({ dimensions: EMBEDDING_DIMENSIONS });
  const documents = [
    ['doc-auth', 'OAuth token rotation guide', 'Security'],
    ['doc-quick', 'Quickstart first API request', 'Getting started'],
    ['doc-webhook', 'Webhook retry and delivery policy', 'Integrations'],
    ['doc-search', 'Search index tuning reference', 'Operations'],
    ['doc-paging', 'Cursor pagination patterns API reference', 'API reference'],
    ['doc-sdk', 'SDK installation and setup', 'SDKs'],
    ['doc-errors', 'Troubleshoot API error responses', 'Troubleshooting'],
    ['doc-release', 'Release checklist for production', 'Release'],
  ];
  documents.forEach(([id, title, category]) => index.addVector(id, embedText(title), { title, category }));
  const defaultQuery = embedText('cursor pagination patterns API reference');
  let queryVector = [...defaultQuery];
  let metric = 'cosine';

  const render = () => {
    const started = performance.now();
    let results;
    try {
      const parsed = $('query-vector').value.trim();
      queryVector = parsed ? JSON.parse(parsed) : defaultQuery;
      const threshold = Number($('threshold').value);
      results = index.queryTopK(queryVector, Number($('top-k').value), { metric, threshold });
      $('query-error').textContent = '';
    } catch (error) {
      $('query-error').textContent = error.message;
      results = [];
    }
    const elapsed = performance.now() - started;
    $('query-time').textContent = `${elapsed.toFixed(2)} ms`;
    $('query-count').textContent = `${results.length} match${results.length === 1 ? '' : 'es'}`;
    $('result-body').replaceChildren();
    if (!results.length) {
      const row = document.createElement('tr');
      row.className = 'empty-row';
      const cell = document.createElement('td');
      cell.colSpan = 5;
      cell.textContent = 'No vectors match these query settings.';
      row.append(cell);
      $('result-body').append(row);
      return;
    }
    results.forEach((result, rank) => {
      const row = document.createElement('tr');
      const similarityPercent = Math.max(0, Math.min(100, result.similarity * 100));
      const title = result.metadata.title ?? result.id;
      row.innerHTML = `<td><span class="rank-badge">${String(rank + 1).padStart(2, '0')}</span></td><td><div class="result-title"></div><div class="result-subtitle"></div></td><td><div class="score-cell"><strong></strong><div class="score-track"><i></i></div></div></td><td class="distance-value"></td><td><span class="dimension-chip">${result.vector.length}D</span></td>`;
      row.querySelector('.result-title').textContent = title;
      row.querySelector('.result-subtitle').textContent = `${result.metadata.category ?? 'Document'} · ${result.id}`;
      row.querySelector('.score-cell strong').textContent = metric === 'cosine'
        ? `${(result.similarity * 100).toFixed(1)}%` : result.distance.toFixed(3);
      row.querySelector('.score-track i').style.width = `${similarityPercent}%`;
      row.querySelector('.distance-value').textContent = metric === 'cosine'
        ? result.distance.toFixed(3) : `${(result.similarity * 100).toFixed(1)}%`;
      $('result-body').append(row);
    });
  };

  $('query-form').addEventListener('submit', (event) => { event.preventDefault(); render(); });
  $('query-vector').addEventListener('input', render);
  $('threshold').addEventListener('input', () => {
    $('threshold-value').textContent = metric === 'cosine'
      ? `${Math.round(Number($('threshold').value) * 100)}%` : Number($('threshold').value).toFixed(1);
    render();
  });
  $('top-k').addEventListener('change', render);
  document.querySelectorAll('[data-metric]').forEach((button) => button.addEventListener('click', () => {
    metric = button.dataset.metric;
    document.querySelectorAll('[data-metric]').forEach((option) => {
      const selected = option === button;
      option.classList.toggle('selected', selected);
      option.setAttribute('aria-pressed', String(selected));
    });
    $('threshold').min = metric === 'cosine' ? '-1' : '0';
    $('threshold').max = metric === 'cosine' ? '1' : '3';
    $('threshold').step = metric === 'cosine' ? '0.05' : '0.1';
    $('threshold').value = metric === 'cosine' ? '0.45' : '1.7';
    $('threshold-label').textContent = metric === 'cosine' ? 'Minimum similarity' : 'Maximum distance';
    $('threshold-value').textContent = metric === 'cosine' ? '45%' : '1.7';
    render();
  }));
  $('reset-query').addEventListener('click', () => {
    queryVector = [...defaultQuery];
    $('query-vector').value = JSON.stringify(defaultQuery);
    $('threshold').value = metric === 'cosine' ? '0.45' : '1.7';
    $('threshold-value').textContent = metric === 'cosine' ? '45%' : '1.7';
    render();
  });
  $('query-vector').value = JSON.stringify(defaultQuery);
  render();
}

function validateVector(vector, expectedDimensions, allowZero = false) {
  if (!Array.isArray(vector) && !ArrayBuffer.isView(vector)) {
    throw new TypeError('A vector must be an array of finite numbers.');
  }
  if (vector.length === 0 || (expectedDimensions && vector.length !== expectedDimensions)) {
    throw new RangeError(expectedDimensions
      ? 'Every vector must have ' + expectedDimensions + ' dimensions.'
      : 'Vectors cannot be empty.');
  }
  let normSquared = 0;
  for (const value of vector) {
    if (!Number.isFinite(value)) throw new TypeError('Vector dimensions must be finite numbers.');
    normSquared += value * value;
  }
  if (!allowZero && normSquared === 0) throw new RangeError('A zero vector has no direction.');
  return Float64Array.from(vector);
}

function norm(vector) {
  let squared = 0;
  for (const value of vector) squared += value * value;
  return Math.sqrt(squared);
}

export class AgencyStudioVectorIndex {
  #items = new Map();
  #dimensions = null;

  get size() {
    return this.#items.size;
  }

  get dimensions() {
    return this.#dimensions;
  }

  addVector(id, vector, metadata = {}) {
    if (typeof id !== 'string' || !id.trim()) throw new TypeError('Enter a document ID.');
    if (this.#items.has(id)) throw new RangeError('Document IDs must be unique.');
    if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) {
      throw new TypeError('Metadata must be an object.');
    }
    const values = validateVector(vector, this.#dimensions ?? undefined);
    this.#dimensions ??= values.length;
    const length = norm(values);
    const normalized = Float64Array.from(values, value => value / length);
    this.#items.set(id, { id, vector: normalized, metadata: structuredClone(metadata) });
    return this.#items.size;
  }

  cosineSimilarity(vA, vB) {
    const a = validateVector(vA);
    const b = validateVector(vB, a.length);
    const denominator = norm(a) * norm(b);
    let dot = 0;
    for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
    return Math.max(-1, Math.min(1, dot / denominator));
  }

  euclideanDistance(vA, vB) {
    const a = validateVector(vA, undefined, true);
    const b = validateVector(vB, a.length, true);
    let squared = 0;
    for (let i = 0; i < a.length; i++) squared += (a[i] - b[i]) ** 2;
    return Math.sqrt(squared);
  }

  queryTopK(targetVector, k, metric = 'cosine') {
    const target = validateVector(targetVector, this.#dimensions ?? undefined);
    if (!Number.isInteger(k) || k < 0) throw new RangeError('Top-K must be a nonnegative integer.');
    if (!['cosine', 'euclidean'].includes(metric)) throw new TypeError('Choose cosine or euclidean.');
    const queryNorm = norm(target);
    const normalized = Float64Array.from(target, value => value / queryNorm);
    return [...this.#items.values()].map(item => {
      let score = 0;
      if (metric === 'cosine') {
        for (let i = 0; i < target.length; i++) score += normalized[i] * item.vector[i];
      } else {
        for (let i = 0; i < target.length; i++) score += (normalized[i] - item.vector[i]) ** 2;
        score = Math.sqrt(score);
      }
      return { id: item.id, metadata: structuredClone(item.metadata), score };
    }).sort((a, b) => metric === 'cosine' ? b.score - a.score || a.id.localeCompare(b.id) :
      a.score - b.score || a.id.localeCompare(b.id)).slice(0, k);
  }

  getVectors() {
    return [...this.#items.values()].map(({ id, vector, metadata }) => ({
      id, vector: Array.from(vector), metadata: structuredClone(metadata)
    }));
  }
}

function mount() {
  const get = id => document.getElementById(id);
  const index = new AgencyStudioVectorIndex();
  const docs = [
    ['doc-01', 'Voice onboarding guide', 'voice onboarding speech studio', [1, 0, 0, 1]],
    ['doc-02', 'Transcript editing workflow', 'transcript editing captions text', [0.9, 0.1, 0, 0.8]],
    ['doc-03', 'Studio microphone setup', 'studio microphone recording audio', [0.1, 0.9, 0.2, 0.1]],
    ['doc-04', 'Voice generation models', 'voice generation speech synthesis', [0.8, 0, 0.7, 0.3]],
    ['doc-05', 'Project export formats', 'project export audio file format', [0.1, 0.8, 0.6, 0]]
  ];
  docs.forEach(([id, title, tags, vector]) => index.addVector(id, vector, { title, tags }));
  get('dimension').textContent = index.dimensions + 'D';
  get('doc-count').textContent = index.size + ' documents';

  function run() {
    get('error').textContent = '';
    try {
      const target = get('query').value.split(',').map(part => Number(part.trim()));
      const k = Number(get('k').value);
      const metric = get('metric').value;
      const threshold = Number(get('threshold').value) / 100;
      const start = performance.now();
      const results = index.queryTopK(target, k, metric)
        .filter(result => metric === 'cosine' ? result.score >= threshold : result.score <= 2 * (1 - threshold));
      const elapsed = performance.now() - start;
      const body = get('results');
      body.replaceChildren();
      for (const [rank, result] of results.entries()) {
        const row = document.createElement('tr');
        const score = metric === 'cosine' ? (result.score + 1) / 2 : 1 - result.score / 2;
        const tags = result.metadata.tags.split(' ');
        row.innerHTML = '';
        const rankCell = row.insertCell();
        rankCell.textContent = String(rank + 1);
        const documentCell = row.insertCell();
        const title = document.createElement('strong');
        title.textContent = result.metadata.title;
        const id = document.createElement('small');
        id.textContent = result.id;
        documentCell.append(title, id);
        const chips = row.insertCell();
        for (const tag of tags) {
          const chip = document.createElement('span');
          chip.className = 'chip';
          chip.textContent = tag;
          chips.append(chip);
        }
        const scoreCell = row.insertCell();
        scoreCell.textContent = metric === 'cosine' ? result.score.toFixed(4) : result.score.toFixed(4) + ' dist';
        const barCell = row.insertCell();
        const bar = document.createElement('progress');
        bar.max = 1;
        bar.value = score;
        barCell.append(bar);
        body.append(row);
      }
      get('result-count').textContent = results.length + ' of top ' + k;
      get('empty').hidden = results.length > 0;
      get('elapsed').textContent = 'Query ' + elapsed.toFixed(3) + ' ms';
    } catch (error) {
      get('error').textContent = error.message;
      get('results').replaceChildren();
      get('empty').hidden = false;
    }
  }

  get('form').onsubmit = event => { event.preventDefault(); run(); };
  get('threshold').oninput = () => {
    get('threshold-value').textContent = get('threshold').value + '%';
    run();
  };
  get('metric').onchange = run;
  run();
}

if (typeof document !== 'undefined' && document.getElementById('form')) mount();

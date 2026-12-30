const MASK_64 = (1n << 64n) - 1n;
const TWO_64 = 2 ** 64;

function hash64(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (text === undefined) throw new TypeError('Items must be strings or JSON-serializable values.');
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= BigInt(byte);
    hash = (hash * 0x100000001b3n) & MASK_64;
  }
  // 64-bit avalanche finalizer improves the low-bit bucket distribution.
  hash ^= hash >> 30n;
  hash = (hash * 0xbf58476d1ce4e5b9n) & MASK_64;
  hash ^= hash >> 27n;
  hash = (hash * 0x94d049bb133111ebn) & MASK_64;
  return (hash ^ (hash >> 31n)) & MASK_64;
}

export class EcommerceStoreHyperLogLog {
  constructor(precision = 6) {
    if (!Number.isInteger(precision) || precision < 4 || precision > 16) {
      throw new RangeError('Precision must be an integer from 4 through 16.');
    }
    this.precision = precision;
    this.registers = new Uint8Array(1 << precision);
  }

  add(item) {
    const hash = hash64(item);
    const index = Number(hash >> BigInt(64 - this.precision));
    const remainderBits = 64 - this.precision;
    const remainder = hash & ((1n << BigInt(remainderBits)) - 1n);
    const rank = this.countLeadingZeros(remainder) - this.precision + 1;
    if (rank > this.registers[index]) this.registers[index] = rank;
    return this.registers[index];
  }

  countLeadingZeros(hash) {
    if (typeof hash !== 'bigint' || hash < 0n || hash > MASK_64) {
      throw new TypeError('Hash must be an unsigned 64-bit BigInt.');
    }
    if (hash === 0n) return 64;
    return 64 - hash.toString(2).length;
  }

  estimateCardinality() {
    const m = this.registers.length;
    const alpha = m === 16 ? 0.673 : m === 32 ? 0.697 : m === 64 ? 0.709 :
      0.7213 / (1 + 1.079 / m);
    let harmonic = 0;
    let zeros = 0;
    for (const register of this.registers) {
      harmonic += 2 ** -register;
      if (register === 0) zeros++;
    }
    let estimate = alpha * m * m / harmonic;
    if (estimate <= 2.5 * m && zeros > 0) estimate = m * Math.log(m / zeros);
    if (estimate > TWO_64 / 30) estimate = -TWO_64 * Math.log1p(-estimate / TWO_64);
    return Math.round(estimate);
  }

  mergeRegisters(other) {
    if (!(other instanceof EcommerceStoreHyperLogLog) || other.precision !== this.precision) {
      throw new TypeError('Only HyperLogLog sketches with matching precision can merge.');
    }
    for (let i = 0; i < this.registers.length; i++) {
      if (other.registers[i] > this.registers[i]) this.registers[i] = other.registers[i];
    }
    return this;
  }
}

function mount() {
  const get = id => document.getElementById(id);
  const sketch = new EcommerceStoreHyperLogLog(6);
  const exact = new Set();

  function draw() {
    const grid = get('registers');
    grid.replaceChildren(...sketch.registers.map((value, index) => {
      const cell = document.createElement('div');
      cell.className = 'register level-' + Math.min(value, 8);
      cell.title = 'Bucket ' + index + ', leading-zero rank ' + value;
      cell.innerHTML = '<small>' + String(index).padStart(2, '0') + '</small><strong>' + value + '</strong>';
      cell.setAttribute('aria-label', cell.title);
      return cell;
    }));
    const estimate = sketch.estimateCardinality();
    const actual = exact.size;
    const error = actual ? (estimate - actual) / actual * 100 : 0;
    get('estimate').textContent = estimate.toLocaleString();
    get('exact').textContent = actual.toLocaleString();
    get('error-rate').textContent = (error > 0 ? '+' : '') + error.toFixed(2) + '%';
    get('seen').textContent = exact.size.toLocaleString() + ' exact unique items';
  }

  get('form').onsubmit = event => {
    event.preventDefault();
    get('error').textContent = '';
    const values = get('stream').value.split('\n').map(value => value.trim()).filter(Boolean);
    if (!values.length) {
      get('error').textContent = 'Enter one item per line.';
      return;
    }
    for (const item of values) {
      sketch.add(item);
      exact.add(item);
    }
    get('stream').value = '';
    draw();
  };
  get('reset').onclick = () => {
    sketch.registers.fill(0);
    exact.clear();
    draw();
  };
  draw();
}

if (typeof document !== 'undefined' && document.getElementById('form')) mount();

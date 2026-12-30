/**
 * Cybersecurity Sentinel — Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler
 *
 * Performs exact decimal string-digit arithmetic (addition, subtraction, and recursive
 * Karatsuba multiplication) for 1,000+ digit signed integers without using native BigInt.
 * Tracks sub-call counts, recursion depth distribution, and schoolbook O(n^2) vs
 * Karatsuba O(n^log2(3)) work metrics.
 */

const INTEGER_PATTERN = /^[+-]?\d+$/;
const LOG2_3 = Math.log2(3);

function nowMs() {
  if (typeof globalThis.performance !== 'undefined' && typeof globalThis.performance.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

/**
 * Strip leading zeros from an unsigned decimal digit string while keeping '0'.
 * @param {string} digits
 * @returns {string}
 */
function stripLeadingZeros(digits) {
  let i = 0;
  const end = digits.length - 1;
  while (i < end && digits.charCodeAt(i) === 48) {
    i += 1;
  }
  return i === 0 ? digits : digits.slice(i);
}

/**
 * Parse and validate a signed decimal integer string into { sign, digits }.
 * Normalizes '-0' and '+0' to { sign: 1, digits: '0' }.
 * @param {string} raw
 * @param {string} label
 * @returns {{ sign: 1 | -1, digits: string }}
 */
function parseSignedInteger(raw, label = 'value') {
  if (typeof raw !== 'string') {
    throw new TypeError(`${label} must be a decimal integer string`);
  }
  const trimmed = raw.trim();
  if (!trimmed || !INTEGER_PATTERN.test(trimmed)) {
    throw new TypeError(`${label} must be a valid base-10 integer string`);
  }
  let sign = 1;
  let body = trimmed;
  const first = trimmed.charCodeAt(0);
  if (first === 45) {
    sign = -1;
    body = trimmed.slice(1);
  } else if (first === 43) {
    body = trimmed.slice(1);
  }
  const digits = stripLeadingZeros(body);
  if (digits === '0') {
    return { sign: 1, digits: '0' };
  }
  return { sign, digits };
}

/**
 * Compare two normalized unsigned decimal digit strings.
 * @returns {-1 | 0 | 1}
 */
function compareUnsigned(a, b) {
  if (a.length !== b.length) {
    return a.length < b.length ? -1 : 1;
  }
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Add two normalized unsigned decimal digit strings.
 * @param {string} a
 * @param {string} b
 * @returns {string}
 */
function addUnsigned(a, b) {
  if (a === '0') return b;
  if (b === '0') return a;

  let i = a.length - 1;
  let j = b.length - 1;
  let carry = 0;
  const chunks = [];

  while (i >= 0 || j >= 0 || carry > 0) {
    const da = i >= 0 ? a.charCodeAt(i) - 48 : 0;
    const db = j >= 0 ? b.charCodeAt(j) - 48 : 0;
    const sum = da + db + carry;
    chunks.push(sum >= 10 ? sum - 10 : sum);
    carry = sum >= 10 ? 1 : 0;
    i -= 1;
    j -= 1;
  }

  chunks.reverse();
  return chunks.join('');
}

/**
 * Subtract normalized unsigned decimal digit string b from a, assuming a >= b.
 * @param {string} a
 * @param {string} b
 * @returns {string}
 */
function subUnsignedAssumingGte(a, b) {
  if (b === '0') return a;
  if (a === b) return '0';

  let i = a.length - 1;
  let j = b.length - 1;
  let borrow = 0;
  const chunks = [];

  while (i >= 0) {
    const da = a.charCodeAt(i) - 48;
    const db = j >= 0 ? b.charCodeAt(j) - 48 : 0;
    let diff = da - db - borrow;
    if (diff < 0) {
      diff += 10;
      borrow = 1;
    } else {
      borrow = 0;
    }
    chunks.push(diff);
    i -= 1;
    j -= 1;
  }

  chunks.reverse();
  return stripLeadingZeros(chunks.join(''));
}

/**
 * Format an arbitrary-precision decimal integer string into grouped digit chunks.
 * @param {string} value
 * @param {number} chunkSize
 * @returns {string[]}
 */
export function chunkDigits(value, chunkSize = 8) {
  const { sign, digits } = parseSignedInteger(value, 'value');
  const size = Math.max(1, Math.floor(chunkSize));
  const groups = [];
  for (let end = digits.length; end > 0; end -= size) {
    const start = Math.max(0, end - size);
    groups.push(digits.slice(start, end));
  }
  groups.reverse();
  if (sign === -1) {
    groups[0] = `-${groups[0]}`;
  }
  return groups;
}

/**
 * Generate a random unsigned decimal integer string of exact length.
 * Uses crypto.getRandomValues when available, with Math.random fallback.
 * @param {number} length
 * @returns {string}
 */
export function generateRandomInteger(length = 128) {
  const n = Math.floor(Number(length));
  if (!Number.isFinite(n) || n < 1 || n > 10000) {
    throw new RangeError('length must be an integer between 1 and 10000');
  }
  const cryptoObj = globalThis.crypto;
  const out = new Array(n);

  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(n);
    cryptoObj.getRandomValues(bytes);
    for (let i = 0; i < n; i += 1) {
      out[i] = i === 0 ? String((bytes[i] % 9) + 1) : String(bytes[i] % 10);
    }
    return out.join('');
  }

  for (let i = 0; i < n; i += 1) {
    out[i] = i === 0 ? String(Math.floor(Math.random() * 9) + 1) : String(Math.floor(Math.random() * 10));
  }
  return out.join('');
}

export class CybersecuritySentinelKaratsubaEngine {
  /**
   * @param {{ cutoff?: number }} [options]
   */
  constructor(options = {}) {
    const cutoff = options.cutoff === undefined ? 16 : Number(options.cutoff);
    if (!Number.isInteger(cutoff) || cutoff < 1) {
      throw new RangeError('cutoff must be a positive integer');
    }
    this.cutoff = cutoff;
    this.resetMetrics();
  }

  /**
   * Reset all profiling counters to initial state.
   */
  resetMetrics() {
    this._metrics = {
      algorithm: 'karatsuba',
      cutoff: this.cutoff,
      digitsA: 0,
      digitsB: 0,
      maxDigits: 0,
      productDigits: 0,
      karatsubaCalls: 0,
      recursiveCalls: 0,
      baseCaseCalls: 0,
      baseCaseDigitMuls: 0,
      schoolbookOps: 0,
      schoolbookTheoreticalCalls: 0,
      karatsubaTheoreticalOps: 0,
      addOps: 0,
      subOps: 0,
      maxDepth: 0,
      elapsedMs: 0,
      speedupFactor: 1,
      callReductionPct: 0,
      depthHistogram: [],
    };
  }

  /**
   * Update the Karatsuba base-case cutoff threshold.
   * @param {number} cutoff
   */
  setCutoff(cutoff) {
    const next = Number(cutoff);
    if (!Number.isInteger(next) || next < 1) {
      throw new RangeError('cutoff must be a positive integer');
    }
    this.cutoff = next;
    this._metrics.cutoff = next;
  }

  /**
   * Arbitrary-precision signed decimal string addition without native BigInt.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const left = parseSignedInteger(a, 'a');
    const right = parseSignedInteger(b, 'b');
    this._metrics.addOps += 1;

    if (left.digits === '0') {
      return right.sign === -1 ? `-${right.digits}` : right.digits;
    }
    if (right.digits === '0') {
      return left.sign === -1 ? `-${left.digits}` : left.digits;
    }

    if (left.sign === right.sign) {
      const sum = addUnsigned(left.digits, right.digits);
      return left.sign === -1 && sum !== '0' ? `-${sum}` : sum;
    }

    const cmp = compareUnsigned(left.digits, right.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const diff = subUnsignedAssumingGte(left.digits, right.digits);
      return left.sign === -1 && diff !== '0' ? `-${diff}` : diff;
    }
    const diff = subUnsignedAssumingGte(right.digits, left.digits);
    return right.sign === -1 && diff !== '0' ? `-${diff}` : diff;
  }

  /**
   * Arbitrary-precision signed decimal string subtraction (a - b) without native BigInt.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const left = parseSignedInteger(a, 'a');
    const right = parseSignedInteger(b, 'b');
    this._metrics.subOps += 1;

    if (right.digits === '0') {
      return left.sign === -1 ? `-${left.digits}` : left.digits;
    }
    const negatedRight = right.sign === -1 ? right.digits : `-${right.digits}`;
    if (left.digits === '0') {
      return negatedRight;
    }

    if (left.sign !== right.sign) {
      const sum = addUnsigned(left.digits, right.digits);
      return left.sign === -1 && sum !== '0' ? `-${sum}` : sum;
    }

    const cmp = compareUnsigned(left.digits, right.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const diff = subUnsignedAssumingGte(left.digits, right.digits);
      return left.sign === -1 && diff !== '0' ? `-${diff}` : diff;
    }
    const diff = subUnsignedAssumingGte(right.digits, left.digits);
    return right.sign === 1 && diff !== '0' ? `-${diff}` : diff;
  }

  /**
   * Schoolbook O(n*m) multiplication on normalized unsigned decimal digit strings.
   * Counts exact single-digit multiplications in `this._metrics.baseCaseDigitMuls`.
   * @param {string} x
   * @param {string} y
   * @returns {string}
   */
  _schoolbookUnsigned(x, y) {
    if (x === '0' || y === '0') return '0';

    const lx = x.length;
    const ly = y.length;
    const acc = new Uint32Array(lx + ly);

    for (let i = lx - 1; i >= 0; i -= 1) {
      const dx = x.charCodeAt(i) - 48;
      for (let j = ly - 1; j >= 0; j -= 1) {
        const dy = y.charCodeAt(j) - 48;
        const pos = i + j + 1;
        acc[pos] += dx * dy;
      }
    }

    this._metrics.baseCaseDigitMuls += lx * ly;

    let carry = 0;
    for (let k = acc.length - 1; k >= 0; k -= 1) {
      const total = acc[k] + carry;
      acc[k] = total % 10;
      carry = Math.floor(total / 10);
    }

    return stripLeadingZeros(acc.join(''));
  }

  /**
   * Shift an unsigned normalized digit string left by `zeros` decimal places.
   * @param {string} digits
   * @param {number} zeros
   * @returns {string}
   */
  _shiftLeft(digits, zeros) {
    if (digits === '0' || zeros <= 0) return digits;
    return digits + '0'.repeat(zeros);
  }

  /**
   * Internal recursive Karatsuba kernel for normalized unsigned digit strings.
   * Because splitting uses m = floor(n / 2) and guards n <= max(cutoff, 3),
   * every sub-operand length strictly decreases: ceil(n / 2) + 1 <= n - 1 for n >= 4.
   * @param {string} x
   * @param {string} y
   * @param {number} depth
   * @returns {string}
   */
  _karatsubaRecursive(x, y, depth) {
    this._metrics.karatsubaCalls += 1;
    if (depth > this._metrics.maxDepth) {
      this._metrics.maxDepth = depth;
    }
    const hist = this._metrics.depthHistogram;
    hist[depth] = (hist[depth] || 0) + 1;

    if (x === '0' || y === '0') {
      this._metrics.baseCaseCalls += 1;
      return '0';
    }

    const n = Math.max(x.length, y.length);
    const minLen = Math.min(x.length, y.length);
    const effectiveCutoff = Math.max(this.cutoff, 3);

    if (n <= effectiveCutoff || minLen <= Math.min(this.cutoff, 1)) {
      this._metrics.baseCaseCalls += 1;
      return this._schoolbookUnsigned(x, y);
    }

    // If one operand is tiny relative to cutoff, schoolbook avoids wasted zero-padding splits.
    if (minLen <= this.cutoff && minLen < n / 2) {
      this._metrics.baseCaseCalls += 1;
      return this._schoolbookUnsigned(x, y);
    }

    this._metrics.recursiveCalls += 1;

    const m = Math.floor(n / 2);
    const xSplit = x.length > m ? x.length - m : 0;
    const ySplit = y.length > m ? y.length - m : 0;

    const xHigh = xSplit > 0 ? stripLeadingZeros(x.slice(0, xSplit)) : '0';
    const xLow = stripLeadingZeros(x.slice(xSplit));
    const yHigh = ySplit > 0 ? stripLeadingZeros(y.slice(0, ySplit)) : '0';
    const yLow = stripLeadingZeros(y.slice(ySplit));

    const z0 = this._karatsubaRecursive(xLow, yLow, depth + 1);
    const z2 = this._karatsubaRecursive(xHigh, yHigh, depth + 1);

    const xSum = addUnsigned(xLow, xHigh);
    const ySum = addUnsigned(yLow, yHigh);
    this._metrics.addOps += 2;

    const z1Raw = this._karatsubaRecursive(xSum, ySum, depth + 1);
    const z1MinusZ2 = subUnsignedAssumingGte(z1Raw, z2);
    const z1 = subUnsignedAssumingGte(z1MinusZ2, z0);
    this._metrics.subOps += 2;

    const highTerm = this._shiftLeft(z2, 2 * m);
    const midTerm = this._shiftLeft(z1, m);
    const partial = addUnsigned(highTerm, midTerm);
    const result = addUnsigned(partial, z0);
    this._metrics.addOps += 2;

    return stripLeadingZeros(result);
  }

  /**
   * Multiply two arbitrary-precision signed decimal integer strings using recursive
   * Karatsuba multiplication and record full profiling metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplyKaratsuba(a, b) {
    const left = parseSignedInteger(a, 'a');
    const right = parseSignedInteger(b, 'b');

    this.resetMetrics();

    const digitsA = left.digits.length;
    const digitsB = right.digits.length;
    const maxDigits = Math.max(digitsA, digitsB);
    const schoolbookOps = digitsA * digitsB;
    const karatsubaTheoreticalOps = Math.max(1, Math.round(Math.pow(maxDigits, LOG2_3)));

    this._metrics.digitsA = digitsA;
    this._metrics.digitsB = digitsB;
    this._metrics.maxDigits = maxDigits;
    this._metrics.schoolbookOps = schoolbookOps;
    this._metrics.schoolbookTheoreticalCalls = maxDigits * maxDigits;
    this._metrics.karatsubaTheoreticalOps = karatsubaTheoreticalOps;

    const start = nowMs();
    let unsignedProduct = '0';

    if (left.digits !== '0' && right.digits !== '0') {
      unsignedProduct = this._karatsubaRecursive(left.digits, right.digits, 0);
    } else {
      this._metrics.karatsubaCalls = 1;
      this._metrics.baseCaseCalls = 1;
      this._metrics.depthHistogram = [1];
    }

    const elapsedMs = Math.max(0, nowMs() - start);
    const negative = left.sign !== right.sign && unsignedProduct !== '0';
    const result = negative ? `-${unsignedProduct}` : unsignedProduct;

    const actualWork = this._metrics.baseCaseDigitMuls > 0 ? this._metrics.baseCaseDigitMuls : 1;
    const speedupFactor = schoolbookOps > 0 ? schoolbookOps / actualWork : 1;
    const callReductionPct = schoolbookOps > 0
      ? ((schoolbookOps - this._metrics.baseCaseDigitMuls) / schoolbookOps) * 100
      : 0;

    this._metrics.productDigits = unsignedProduct.length;
    this._metrics.elapsedMs = Number(elapsedMs.toFixed(3));
    this._metrics.speedupFactor = Number(speedupFactor.toFixed(3));
    this._metrics.callReductionPct = Number(callReductionPct.toFixed(2));

    return result;
  }

  /**
   * Direct schoolbook multiplication utility for cross-checking small/medium operands.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplySchoolbook(a, b) {
    const left = parseSignedInteger(a, 'a');
    const right = parseSignedInteger(b, 'b');
    if (left.digits === '0' || right.digits === '0') return '0';
    const prevBase = this._metrics.baseCaseDigitMuls;
    const product = this._schoolbookUnsigned(left.digits, right.digits);
    this._metrics.baseCaseDigitMuls = prevBase;
    return left.sign !== right.sign ? `-${product}` : product;
  }

  /**
   * Return a snapshot copy of the most recent profiler metrics.
   */
  getMetrics() {
    return {
      ...this._metrics,
      depthHistogram: this._metrics.depthHistogram.slice(),
    };
  }
}

function initBrowserUI() {
  const inputA = document.getElementById('input-a');
  const inputB = document.getElementById('input-b');
  const cutoffSelect = document.getElementById('cutoff-select');
  const chunkSelect = document.getElementById('chunk-select');
  const multiplyBtn = document.getElementById('multiply-btn');
  const addBtn = document.getElementById('add-btn');
  const subBtn = document.getElementById('sub-btn');
  const rand128Btn = document.getElementById('rand-128-btn');
  const rand512Btn = document.getElementById('rand-512-btn');
  const rand1024Btn = document.getElementById('rand-1024-btn');
  const swapBtn = document.getElementById('swap-btn');
  const copyBtn = document.getElementById('copy-btn');
  const clearBtn = document.getElementById('clear-btn');

  const lenAEl = document.getElementById('len-a');
  const lenBEl = document.getElementById('len-b');
  const statusEl = document.getElementById('status-message');
  const opBadgeEl = document.getElementById('result-op-badge');
  const resultMetaEl = document.getElementById('result-meta');
  const chunkGridEl = document.getElementById('product-chunks');

  const metricSchoolbookEl = document.getElementById('metric-schoolbook');
  const metricKaratsubaWorkEl = document.getElementById('metric-karatsuba-work');
  const metricKaratsubaCallsEl = document.getElementById('metric-karatsuba-calls');
  const metricBaseCallsEl = document.getElementById('metric-base-calls');
  const metricMaxDepthEl = document.getElementById('metric-max-depth');
  const metricAddSubEl = document.getElementById('metric-add-sub');
  const metricSpeedupEl = document.getElementById('metric-speedup');
  const metricElapsedEl = document.getElementById('metric-elapsed');
  const metricTheoreticalEl = document.getElementById('metric-theoretical');
  const barSchoolbookEl = document.getElementById('bar-schoolbook');
  const barKaratsubaEl = document.getElementById('bar-karatsuba');
  const barSchoolbookLabelEl = document.getElementById('bar-schoolbook-label');
  const barKaratsubaLabelEl = document.getElementById('bar-karatsuba-label');
  const depthBadgesEl = document.getElementById('depth-badges');

  if (!inputA || !inputB || !multiplyBtn || !chunkGridEl) {
    return;
  }

  const engine = new CybersecuritySentinelKaratsubaEngine({
    cutoff: cutoffSelect ? Number(cutoffSelect.value) : 16,
  });

  let lastResult = '0';

  const formatInt = (num) => Number(num).toLocaleString('en-US');

  const updateLengthBadges = () => {
    const cleanA = inputA.value.trim().replace(/^[+-]/, '');
    const cleanB = inputB.value.trim().replace(/^[+-]/, '');
    if (lenAEl) lenAEl.textContent = `${formatInt(/^\d+$/.test(cleanA) ? cleanA.length : 0)} digits`;
    if (lenBEl) lenBEl.textContent = `${formatInt(/^\d+$/.test(cleanB) ? cleanB.length : 0)} digits`;
  };

  const setStatus = (msg, isError = false) => {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.classList.toggle('is-error', isError);
  };

  const renderChunks = (value) => {
    const size = chunkSelect ? Number(chunkSelect.value) : 8;
    const chunks = chunkDigits(value, size);
    const fragment = document.createDocumentFragment();
    chunks.forEach((chunk, index) => {
      const span = document.createElement('span');
      span.className = 'digit-chunk';
      span.dataset.index = String(index + 1);
      span.textContent = chunk;
      fragment.appendChild(span);
    });
    chunkGridEl.replaceChildren(fragment);
  };

  const renderMetrics = (metrics) => {
    if (metricSchoolbookEl) metricSchoolbookEl.textContent = formatInt(metrics.schoolbookOps);
    if (metricKaratsubaWorkEl) metricKaratsubaWorkEl.textContent = formatInt(metrics.baseCaseDigitMuls);
    if (metricKaratsubaCallsEl) metricKaratsubaCallsEl.textContent = `${formatInt(metrics.karatsubaCalls)} (${formatInt(metrics.recursiveCalls)} split)`;
    if (metricBaseCallsEl) metricBaseCallsEl.textContent = formatInt(metrics.baseCaseCalls);
    if (metricMaxDepthEl) metricMaxDepthEl.textContent = `Depth ${metrics.maxDepth}`;
    if (metricAddSubEl) metricAddSubEl.textContent = `${formatInt(metrics.addOps)} / ${formatInt(metrics.subOps)}`;
    if (metricSpeedupEl) {
      metricSpeedupEl.textContent = `${metrics.speedupFactor.toFixed(2)}× (${metrics.callReductionPct.toFixed(1)}% fewer muls)`;
    }
    if (metricElapsedEl) metricElapsedEl.textContent = `${metrics.elapsedMs.toFixed(3)} ms`;
    if (metricTheoreticalEl) {
      metricTheoreticalEl.textContent = `n^2 ≈ ${formatInt(metrics.schoolbookTheoreticalCalls)} vs n^1.585 ≈ ${formatInt(metrics.karatsubaTheoreticalOps)}`;
    }

    const maxBar = Math.max(metrics.schoolbookOps, metrics.baseCaseDigitMuls, 1);
    const schoolbookPct = Math.min(100, (metrics.schoolbookOps / maxBar) * 100);
    const karatsubaPct = Math.min(100, (metrics.baseCaseDigitMuls / maxBar) * 100);

    if (barSchoolbookEl) barSchoolbookEl.style.width = `${schoolbookPct.toFixed(2)}%`;
    if (barKaratsubaEl) barKaratsubaEl.style.width = `${karatsubaPct.toFixed(2)}%`;
    if (barSchoolbookLabelEl) barSchoolbookLabelEl.textContent = `${formatInt(metrics.schoolbookOps)} digit muls`;
    if (barKaratsubaLabelEl) barKaratsubaLabelEl.textContent = `${formatInt(metrics.baseCaseDigitMuls)} digit muls`;

    if (depthBadgesEl) {
      const fragment = document.createDocumentFragment();
      metrics.depthHistogram.forEach((count, depth) => {
        if (!count) return;
        const badge = document.createElement('span');
        badge.className = 'depth-badge';
        badge.dataset.depth = String(depth);

        const label = document.createElement('strong');
        label.textContent = `D${depth}`;

        const meta = document.createElement('span');
        meta.textContent = `${formatInt(count)} call${count === 1 ? '' : 's'}`;

        badge.append(label, meta);
        fragment.appendChild(badge);
      });
      depthBadgesEl.replaceChildren(fragment);
    }
  };

  const runMultiply = () => {
    try {
      if (cutoffSelect) engine.setCutoff(Number(cutoffSelect.value));
      const product = engine.multiplyKaratsuba(inputA.value, inputB.value);
      const metrics = engine.getMetrics();
      lastResult = product;

      if (opBadgeEl) opBadgeEl.textContent = 'A × B (Karatsuba)';
      if (resultMetaEl) {
        resultMetaEl.textContent = `${formatInt(metrics.productDigits)} digits · ${metrics.elapsedMs.toFixed(3)} ms · cutoff ${metrics.cutoff}`;
      }
      renderChunks(product);
      renderMetrics(metrics);
      setStatus(`Exact product computed without BigInt in ${metrics.elapsedMs.toFixed(3)} ms (${metrics.speedupFactor.toFixed(2)}× fewer digit multiplications than schoolbook).`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Invalid integer input.', true);
    }
  };

  const runLinearOp = (mode) => {
    try {
      engine.resetMetrics();
      const start = nowMs();
      const value = mode === 'add'
        ? engine.addStrings(inputA.value, inputB.value)
        : engine.subStrings(inputA.value, inputB.value);
      const elapsed = Math.max(0, nowMs() - start);
      const parsed = parseSignedInteger(value, 'result');
      lastResult = value;

      if (opBadgeEl) opBadgeEl.textContent = mode === 'add' ? 'A + B' : 'A − B';
      if (resultMetaEl) resultMetaEl.textContent = `${formatInt(parsed.digits.length)} digits · ${elapsed.toFixed(3)} ms`;
      renderChunks(value);
      setStatus(`Computed exact ${mode === 'add' ? 'sum' : 'difference'} (${formatInt(parsed.digits.length)} digits) in ${elapsed.toFixed(3)} ms.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Invalid integer input.', true);
    }
  };

  const fillRandom = (digits) => {
    inputA.value = generateRandomInteger(digits);
    inputB.value = generateRandomInteger(digits);
    updateLengthBadges();
    runMultiply();
  };

  inputA.addEventListener('input', updateLengthBadges);
  inputB.addEventListener('input', updateLengthBadges);
  multiplyBtn.addEventListener('click', runMultiply);
  if (addBtn) addBtn.addEventListener('click', () => runLinearOp('add'));
  if (subBtn) subBtn.addEventListener('click', () => runLinearOp('sub'));
  if (cutoffSelect) cutoffSelect.addEventListener('change', runMultiply);
  if (chunkSelect) chunkSelect.addEventListener('change', () => renderChunks(lastResult));
  if (rand128Btn) rand128Btn.addEventListener('click', () => fillRandom(128));
  if (rand512Btn) rand512Btn.addEventListener('click', () => fillRandom(512));
  if (rand1024Btn) rand1024Btn.addEventListener('click', () => fillRandom(1024));
  if (swapBtn) {
    swapBtn.addEventListener('click', () => {
      const tmp = inputA.value;
      inputA.value = inputB.value;
      inputB.value = tmp;
      updateLengthBadges();
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      inputA.value = '0';
      inputB.value = '0';
      updateLengthBadges();
      runMultiply();
    });
  }
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(lastResult);
          setStatus(`Copied ${formatInt(lastResult.replace(/^-/, '').length)}-digit result to clipboard.`);
        } else {
          setStatus('Clipboard API unavailable in this browser context.', true);
        }
      } catch {
        setStatus('Unable to copy result to clipboard.', true);
      }
    });
  }

  // Seed default 128-digit operands on first load for immediate benchmark display.
  inputA.value = generateRandomInteger(128);
  inputB.value = generateRandomInteger(128);
  updateLengthBadges();
  runMultiply();
}

if (typeof document !== 'undefined') {
  initBrowserUI();
}

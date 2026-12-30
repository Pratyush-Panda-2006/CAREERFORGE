/**
 * Crypto Exchange Pro — Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler
 *
 * Implements base-10 string arithmetic and recursive Karatsuba multiplication O(n^1.585)
 * with zero native arbitrary-precision integer API usage. Designed for high-precision
 * cryptographic settlement math, wei/satoshi scaling, and recursion-cost benchmarking.
 */

const LOG2_3 = Math.log2(3);
const MAX_TRACE_ENTRIES = 24;
const SCHOOLBOOK_CROSSCHECK_MAX_DIGITS = 2000;
const DEFAULT_CHUNK_SIZE = 8;

function nowMs() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function randomDigit(min, max) {
  const span = max - min + 1;
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buffer = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / span) * span;
    let value;
    do {
      globalThis.crypto.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);
    return min + (value % span);
  }
  return min + Math.floor(Math.random() * span);
}

/**
 * Generates a positive random base-10 integer string with exact digit length.
 * Uses Web Crypto CSPRNG when available.
 *
 * @param {number} [length=128]
 * @returns {string}
 */
export function generateRandomDigits(length = 128) {
  if (!Number.isInteger(length) || length < 1) {
    throw new RangeError('Digit length must be a positive integer.');
  }
  const digits = new Array(length);
  digits[0] = String(randomDigit(1, 9));
  for (let i = 1; i < length; i += 1) {
    digits[i] = String(randomDigit(0, 9));
  }
  return digits.join('');
}

/**
 * Formats an integer string into fixed-width right-aligned digit chunks.
 *
 * @param {string} value
 * @param {number} [chunkSize=8]
 * @returns {string[]}
 */
export function formatDigitChunks(value, chunkSize = DEFAULT_CHUNK_SIZE) {
  if (typeof value !== 'string' || !value.trim()) {
    return ['0'];
  }
  const trimmed = value.trim();
  const isNeg = trimmed.startsWith('-');
  const rawDigits = trimmed.replace(/^[+-]/, '').replace(/^0+/, '') || '0';
  const size = Number.isInteger(chunkSize) && chunkSize > 0 ? chunkSize : DEFAULT_CHUNK_SIZE;

  const chunks = [];
  for (let end = rawDigits.length; end > 0; end -= size) {
    const start = Math.max(0, end - size);
    chunks.push(rawDigits.slice(start, end));
  }
  chunks.reverse();

  if (isNeg && rawDigits !== '0') {
    chunks[0] = `-${chunks[0]}`;
  }
  return chunks;
}

/**
 * Arbitrary-precision decimal string arithmetic & Karatsuba multiplier engine.
 */
export class CryptoExchangeProKaratsubaEngine {
  /**
   * @param {{ threshold?: number }} [options]
   */
  constructor(options = {}) {
    const threshold = options.threshold ?? 16;
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError('Karatsuba threshold must be a positive integer.');
    }
    this.threshold = threshold;
    // Termination invariant: for n >= 4, m = floor(n / 2) >= 2 so
    // max(hi + lo) < 2 * 10^ceil(n / 2) <= 10^(n - 1), strictly shrinking length.
    this._effectiveThreshold = Math.max(threshold, 3);
    this._fourWayMemo = new Map();
    this._metrics = this._createEmptyMetrics(0, 0);
  }

  _createEmptyMetrics(lenA, lenB) {
    return {
      karatsubaCalls: 0,
      recursiveSplits: 0,
      baseCaseCalls: 0,
      addSubCalls: 0,
      maxDepth: 0,
      depthHistogram: {},
      karatsubaOps: 0,
      schoolbookOps: lenA * lenB,
      schoolbookOpsEstimate: lenA * lenB,
      fourWaySubCalls: 0,
      fourWayLeafCalls: 0,
      fourWayMaxDepth: 0,
      digitMulSpeedup: 1,
      digitOpsSavingsPercent: 0,
      subCallReductionRatio: 1,
      subCallSavingsPercent: 0,
      theoreticalOpsRatio: 1,
      elapsedMs: 0,
      operandALength: lenA,
      operandBLength: lenB,
      productLength: 0,
      threshold: this.threshold,
      effectiveThreshold: this._effectiveThreshold,
      zeroShortCircuit: false,
      callTrace: [],
    };
  }

  _stripLeadingZeros(digits) {
    let idx = 0;
    const len = digits.length;
    while (idx < len && digits.charCodeAt(idx) === 48) {
      idx += 1;
    }
    return idx === len ? '0' : digits.slice(idx);
  }

  _parseSigned(raw, label = 'operand') {
    if (typeof raw !== 'string') {
      throw new TypeError(`${label} must be a decimal integer string.`);
    }
    const trimmed = raw.trim();
    const match = /^([+-]?)(\d+)$/.exec(trimmed);
    if (!match) {
      throw new RangeError(`${label} must be a valid base-10 integer string.`);
    }
    const digits = this._stripLeadingZeros(match[2]);
    return {
      negative: digits !== '0' && match[1] === '-',
      digits,
    };
  }

  _compareUnsigned(a, b) {
    const x = this._stripLeadingZeros(a);
    const y = this._stripLeadingZeros(b);
    if (x.length !== y.length) {
      return x.length < y.length ? -1 : 1;
    }
    if (x === y) return 0;
    return x < y ? -1 : 1;
  }

  _addUnsigned(a, b) {
    let i = a.length - 1;
    let j = b.length - 1;
    let carry = 0;
    const out = new Array(Math.max(a.length, b.length) + 1);
    let pos = out.length - 1;

    while (i >= 0 || j >= 0 || carry > 0) {
      const da = i >= 0 ? a.charCodeAt(i) - 48 : 0;
      const db = j >= 0 ? b.charCodeAt(j) - 48 : 0;
      const sum = da + db + carry;
      if (sum >= 10) {
        out[pos] = sum - 10;
        carry = 1;
      } else {
        out[pos] = sum;
        carry = 0;
      }
      pos -= 1;
      i -= 1;
      j -= 1;
    }

    const start = pos + 1;
    return this._stripLeadingZeros(out.slice(start).join(''));
  }

  /**
   * Computes |a| - |b| assuming a >= b.
   */
  _subUnsigned(a, b) {
    let i = a.length - 1;
    let j = b.length - 1;
    let borrow = 0;
    const out = new Array(a.length);

    while (i >= 0) {
      let diff = (a.charCodeAt(i) - 48) - (j >= 0 ? b.charCodeAt(j) - 48 : 0) - borrow;
      if (diff < 0) {
        diff += 10;
        borrow = 1;
      } else {
        borrow = 0;
      }
      out[i] = diff;
      i -= 1;
      j -= 1;
    }

    return this._stripLeadingZeros(out.join(''));
  }

  _shiftLeft(digits, zeros) {
    if (digits === '0' || zeros <= 0) {
      return digits;
    }
    return digits + '0'.repeat(zeros);
  }

  _splitAt(digits, m) {
    if (digits.length <= m) {
      return { high: '0', low: digits };
    }
    const splitIdx = digits.length - m;
    const high = this._stripLeadingZeros(digits.slice(0, splitIdx));
    const low = this._stripLeadingZeros(digits.slice(splitIdx));
    return { high, low };
  }

  _schoolbookUnsigned(a, b) {
    if (a === '0' || b === '0') {
      return '0';
    }
    const n = a.length;
    const m = b.length;
    const prod = new Array(n + m).fill(0);

    for (let i = n - 1; i >= 0; i -= 1) {
      const da = a.charCodeAt(i) - 48;
      if (da === 0) continue;
      let carry = 0;
      for (let j = m - 1; j >= 0; j -= 1) {
        const idx = i + j + 1;
        const val = prod[idx] + da * (b.charCodeAt(j) - 48) + carry;
        const rem = val % 10;
        prod[idx] = rem;
        carry = (val - rem) / 10;
      }
      let k = i;
      while (carry > 0) {
        const val = prod[k] + carry;
        const rem = val % 10;
        prod[k] = rem;
        carry = (val - rem) / 10;
        k -= 1;
      }
    }

    return this._stripLeadingZeros(prod.join(''));
  }

  /**
   * Computes exact call-tree size of a naive 4-way divide-and-conquer split
   * at the same cutoff threshold so sub-call counts compare apples to apples.
   */
  _estimateFourWayTree(lenA, lenB) {
    const a = Math.max(lenA, lenB);
    const b = Math.min(lenA, lenB);
    const key = `${this._effectiveThreshold}:${a}:${b}`;
    const cached = this._fourWayMemo.get(key);
    if (cached) return cached;

    if (a <= this._effectiveThreshold || b <= 1) {
      const leaf = { calls: 1, leaves: 1, maxDepth: 0 };
      this._fourWayMemo.set(key, leaf);
      return leaf;
    }

    const m = Math.floor(a / 2);
    const hiA = a - m;
    const loA = m;
    const hiB = b > m ? b - m : 0;
    const loB = b > m ? m : b;

    const c0 = this._estimateFourWayTree(loA, loB);
    const c1 = hiB > 0 ? this._estimateFourWayTree(loA, hiB) : { calls: 1, leaves: 1, maxDepth: 0 };
    const c2 = hiB > 0 ? this._estimateFourWayTree(hiA, loB) : { calls: 1, leaves: 1, maxDepth: 0 };
    const c3 = hiB > 0 ? this._estimateFourWayTree(hiA, hiB) : { calls: 1, leaves: 1, maxDepth: 0 };

    const result = {
      calls: 1 + c0.calls + c1.calls + c2.calls + c3.calls,
      leaves: c0.leaves + c1.leaves + c2.leaves + c3.leaves,
      maxDepth: 1 + Math.max(c0.maxDepth, c1.maxDepth, c2.maxDepth, c3.maxDepth),
    };
    this._fourWayMemo.set(key, result);
    return result;
  }

  _recordFrame(depth, lenA, lenB, kind, splitAt = 0) {
    const metrics = this._metrics;
    metrics.karatsubaCalls += 1;
    if (depth > metrics.maxDepth) {
      metrics.maxDepth = depth;
    }
    metrics.depthHistogram[depth] = (metrics.depthHistogram[depth] ?? 0) + 1;

    if (metrics.callTrace.length < MAX_TRACE_ENTRIES) {
      metrics.callTrace.push({
        index: metrics.karatsubaCalls,
        depth,
        lenA,
        lenB,
        splitAt,
        kind,
      });
    }
  }

  _karatsubaUnsigned(a, b, depth) {
    if (a === '0' || b === '0') {
      this._recordFrame(depth, a.length, b.length, 'zero');
      this._metrics.baseCaseCalls += 1;
      return '0';
    }

    const n = Math.max(a.length, b.length);
    if (n <= this._effectiveThreshold || Math.min(a.length, b.length) === 1) {
      this._recordFrame(depth, a.length, b.length, 'base');
      this._metrics.baseCaseCalls += 1;
      this._metrics.karatsubaOps += a.length * b.length;
      return this._schoolbookUnsigned(a, b);
    }

    const m = Math.floor(n / 2);
    this._recordFrame(depth, a.length, b.length, 'split', m);
    this._metrics.recursiveSplits += 1;

    const { high: aHigh, low: aLow } = this._splitAt(a, m);
    const { high: bHigh, low: bLow } = this._splitAt(b, m);

    const z0 = this._karatsubaUnsigned(aLow, bLow, depth + 1);
    const z2 = this._karatsubaUnsigned(aHigh, bHigh, depth + 1);

    const sumA = this._addUnsigned(aHigh, aLow);
    const sumB = this._addUnsigned(bHigh, bLow);
    this._metrics.addSubCalls += 2;

    const z1 = this._karatsubaUnsigned(sumA, sumB, depth + 1);
    const middle = this._subUnsigned(this._subUnsigned(z1, z2), z0);
    this._metrics.addSubCalls += 2;

    const highTerm = this._shiftLeft(z2, m * 2);
    const midTerm = this._shiftLeft(middle, m);
    const combined = this._addUnsigned(this._addUnsigned(highTerm, midTerm), z0);
    this._metrics.addSubCalls += 2;

    return combined;
  }

  /**
   * Adds two arbitrary-precision base-10 integer strings (supports +/- signs).
   *
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const left = this._parseSigned(a, 'a');
    const right = this._parseSigned(b, 'b');

    if (left.negative === right.negative) {
      const mag = this._addUnsigned(left.digits, right.digits);
      return left.negative && mag !== '0' ? `-${mag}` : mag;
    }

    const cmp = this._compareUnsigned(left.digits, right.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const mag = this._subUnsigned(left.digits, right.digits);
      return left.negative && mag !== '0' ? `-${mag}` : mag;
    }
    const mag = this._subUnsigned(right.digits, left.digits);
    return right.negative && mag !== '0' ? `-${mag}` : mag;
  }

  /**
   * Subtracts two arbitrary-precision base-10 integer strings (a - b).
   *
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const left = this._parseSigned(a, 'a');
    const right = this._parseSigned(b, 'b');
    const negatedRight = right.digits === '0' ? '0' : `${right.negative ? '' : '-'}${right.digits}`;
    const normalizedLeft = left.digits === '0' ? '0' : `${left.negative ? '-' : ''}${left.digits}`;
    return this.addStrings(normalizedLeft, negatedRight);
  }

  /**
   * Multiplies two integer strings using the classical O(n^2) schoolbook method.
   * Useful for direct correctness cross-checking and elapsed-time comparison.
   *
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplySchoolbook(a, b) {
    const left = this._parseSigned(a, 'a');
    const right = this._parseSigned(b, 'b');
    if (left.digits === '0' || right.digits === '0') {
      return '0';
    }
    const mag = this._schoolbookUnsigned(left.digits, right.digits);
    const negative = left.negative !== right.negative;
    return negative && mag !== '0' ? `-${mag}` : mag;
  }

  /**
   * Multiplies two arbitrary-precision decimal integer strings via recursive
   * Karatsuba divide-and-conquer and records complete step-profiling metrics.
   *
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplyKaratsuba(a, b) {
    const left = this._parseSigned(a, 'a');
    const right = this._parseSigned(b, 'b');

    if (left.digits === '0' || right.digits === '0') {
      const start = nowMs();
      this._metrics = this._createEmptyMetrics(0, 0);
      this._metrics.zeroShortCircuit = true;
      this._metrics.productLength = 1;
      this._metrics.elapsedMs = Math.max(0, nowMs() - start);
      return '0';
    }

    const lenA = left.digits.length;
    const lenB = right.digits.length;
    const maxLen = Math.max(lenA, lenB);

    this._metrics = this._createEmptyMetrics(lenA, lenB);
    const start = nowMs();
    const mag = this._karatsubaUnsigned(left.digits, right.digits, 0);
    const elapsedMs = Math.max(0, nowMs() - start);

    const fourWay = this._estimateFourWayTree(lenA, lenB);
    const metrics = this._metrics;

    metrics.elapsedMs = elapsedMs;
    metrics.productLength = mag.length;
    metrics.fourWaySubCalls = fourWay.calls;
    metrics.fourWayLeafCalls = fourWay.leaves;
    metrics.fourWayMaxDepth = fourWay.maxDepth;

    metrics.digitMulSpeedup =
      metrics.karatsubaOps > 0 ? metrics.schoolbookOps / metrics.karatsubaOps : 1;
    metrics.digitOpsSavingsPercent =
      metrics.schoolbookOps > 0
        ? Math.max(-999, ((metrics.schoolbookOps - metrics.karatsubaOps) / metrics.schoolbookOps) * 100)
        : 0;
    metrics.subCallReductionRatio =
      metrics.karatsubaCalls > 0 ? fourWay.calls / metrics.karatsubaCalls : 1;
    metrics.subCallSavingsPercent =
      fourWay.calls > 0
        ? Math.max(-999, ((fourWay.calls - metrics.karatsubaCalls) / fourWay.calls) * 100)
        : 0;
    metrics.theoreticalOpsRatio = Math.pow(maxLen, 2 - LOG2_3);

    const negative = left.negative !== right.negative;
    return negative && mag !== '0' ? `-${mag}` : mag;
  }

  /**
   * Returns a safe snapshot of the profiler metrics from the latest multiplication.
   *
   * @returns {object}
   */
  getMetrics() {
    const m = this._metrics;
    return {
      ...m,
      depthHistogram: { ...m.depthHistogram },
      callTrace: m.callTrace.map((entry) => ({ ...entry })),
    };
  }

  /**
   * Generates a random integer string of the specified length.
   *
   * @param {number} [length=128]
   * @returns {string}
   */
  generateRandomDigits(length = 128) {
    return generateRandomDigits(length);
  }
}

/* -------------------------------------------------------------------------
 * Browser UI Controller (only activates when mounted in karatsuba-bigint.html)
 * ------------------------------------------------------------------------- */

const PRESETS = {
  crypto128: {
    label: '128-Digit Settlement Pair',
    a: '84920194837261524398019283746556473829102938475610293847561928374650192837465819203948576123456789012345678901234567890123456789',
    b: '73910293847561029384756102938475619283746501928374659182736455647382910293847561928374650192837465019283746509876543210987654321',
  },
  asymmetric: {
    label: 'Asymmetric Wei Scaling (200 × 24)',
    a: '9'.repeat(190) + '3141592653',
    b: '100000000000000000000007',
  },
  signed: {
    label: 'Signed Delta Netting',
    a: '-34028236692093846346337460743176821145698765432109876543210123456789',
    b: '11579208923731619542357098500868790785326998466564056403945758400791',
  },
  large1024: {
    label: '1,024-Digit Stress Benchmark',
    a: generateSeededPreset(1024, 79841),
    b: generateSeededPreset(1024, 79842),
  },
};

function generateSeededPreset(length, seed) {
  let state = seed >>> 0;
  const out = new Array(length);
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = String(i === 0 ? 1 + (state % 9) : state % 10);
  }
  return out.join('');
}

function formatInt(num) {
  return Number.isFinite(num) ? Math.round(num).toLocaleString('en-US') : '0';
}

function mountUI() {
  if (typeof document === 'undefined') return;
  const inputA = document.getElementById('operand-a');
  const inputB = document.getElementById('operand-b');
  if (!inputA || !inputB) return;

  const thresholdSelect = document.getElementById('threshold-select');
  const lenABadge = document.getElementById('len-a-badge');
  const lenBBadge = document.getElementById('len-b-badge');
  const statusBanner = document.getElementById('engine-status');
  const opLabel = document.getElementById('result-op-label');
  const productDigitsBadge = document.getElementById('product-digits-badge');
  const chunkGrid = document.getElementById('product-chunks');
  const rawOutput = document.getElementById('product-raw');
  const verifyBadge = document.getElementById('verify-badge');
  const elapsedBadge = document.getElementById('elapsed-badge');

  // Benchmark elements
  const karatsubaCallsEl = document.getElementById('metric-karatsuba-calls');
  const fourWayCallsEl = document.getElementById('metric-fourway-calls');
  const karatsubaOpsEl = document.getElementById('metric-karatsuba-ops');
  const schoolbookOpsEl = document.getElementById('metric-schoolbook-ops');
  const subCallRatioEl = document.getElementById('metric-subcall-ratio');
  const digitSpeedupEl = document.getElementById('metric-digit-speedup');
  const maxDepthEl = document.getElementById('metric-max-depth');
  const addSubEl = document.getElementById('metric-addsub-calls');
  const theoreticalEl = document.getElementById('metric-theoretical-ratio');
  const schoolbookBar = document.getElementById('bar-schoolbook');
  const karatsubaBar = document.getElementById('bar-karatsuba');
  const fourWayBar = document.getElementById('bar-fourway');
  const karatsubaCallBar = document.getElementById('bar-karatsuba-calls');
  const schoolbookBarVal = document.getElementById('bar-schoolbook-val');
  const karatsubaBarVal = document.getElementById('bar-karatsuba-val');
  const fourWayBarVal = document.getElementById('bar-fourway-val');
  const karatsubaCallBarVal = document.getElementById('bar-karatsuba-calls-val');
  const depthBadgesEl = document.getElementById('depth-badges');
  const traceBody = document.getElementById('trace-body');

  function getEngine() {
    const threshold = Number.parseInt(thresholdSelect?.value ?? '16', 10) || 16;
    return new CryptoExchangeProKaratsubaEngine({ threshold });
  }

  function updateOperandBadges() {
    const cleanA = inputA.value.trim().replace(/^[+-]/, '');
    const cleanB = inputB.value.trim().replace(/^[+-]/, '');
    if (lenABadge) lenABadge.textContent = `${/^\d+$/.test(cleanA) ? cleanA.length : 0} digits`;
    if (lenBBadge) lenBBadge.textContent = `${/^\d+$/.test(cleanB) ? cleanB.length : 0} digits`;
  }

  function setStatus(message, isError = false) {
    if (!statusBanner) return;
    statusBanner.textContent = message;
    statusBanner.classList.toggle('is-error', isError);
  }

  function renderChunks(value) {
    if (rawOutput) rawOutput.value = value;
    const chunks = formatDigitChunks(value, DEFAULT_CHUNK_SIZE);
    const digitCount = value.replace(/^-/, '').length;
    if (productDigitsBadge) {
      productDigitsBadge.textContent = `${formatInt(digitCount)} ${digitCount === 1 ? 'digit' : 'digits'}`;
    }
    if (!chunkGrid) return;

    chunkGrid.textContent = '';
    const fragment = document.createDocumentFragment();
    chunks.forEach((chunk, idx) => {
      const cell = document.createElement('span');
      cell.className = 'digit-chunk';
      cell.dataset.chunkIndex = String(idx + 1);
      cell.textContent = chunk;
      fragment.appendChild(cell);
    });
    chunkGrid.appendChild(fragment);
  }

  function renderMetrics(metrics, verifyText, verifyOk) {
    if (elapsedBadge) elapsedBadge.textContent = `${metrics.elapsedMs.toFixed(3)} ms`;
    if (verifyBadge) {
      verifyBadge.textContent = verifyText;
      verifyBadge.classList.toggle('is-ok', verifyOk === true);
      verifyBadge.classList.toggle('is-warn', verifyOk === false);
    }

    if (karatsubaCallsEl) karatsubaCallsEl.textContent = formatInt(metrics.karatsubaCalls);
    if (fourWayCallsEl) fourWayCallsEl.textContent = formatInt(metrics.fourWaySubCalls);
    if (karatsubaOpsEl) karatsubaOpsEl.textContent = formatInt(metrics.karatsubaOps);
    if (schoolbookOpsEl) schoolbookOpsEl.textContent = formatInt(metrics.schoolbookOps);
    if (subCallRatioEl) {
      subCallRatioEl.textContent = `${metrics.subCallReductionRatio.toFixed(2)}× (${metrics.subCallSavingsPercent.toFixed(1)}% saved)`;
    }
    if (digitSpeedupEl) {
      digitSpeedupEl.textContent = `${metrics.digitMulSpeedup.toFixed(2)}× (${metrics.digitOpsSavingsPercent.toFixed(1)}% saved)`;
    }
    if (maxDepthEl) maxDepthEl.textContent = `Depth ${metrics.maxDepth}`;
    if (addSubEl) addSubEl.textContent = formatInt(metrics.addSubCalls);
    if (theoreticalEl) theoreticalEl.textContent = `${metrics.theoreticalOpsRatio.toFixed(2)}×`;

    // Speedup meter bars: scale relative to max of each pair
    const opsMax = Math.max(metrics.schoolbookOps, metrics.karatsubaOps, 1);
    const schoolbookPct = metrics.schoolbookOps > 0 ? (metrics.schoolbookOps / opsMax) * 100 : 0;
    const karatsubaOpsPct = metrics.karatsubaOps > 0 ? (metrics.karatsubaOps / opsMax) * 100 : 0;
    if (schoolbookBar) schoolbookBar.style.width = `${schoolbookPct.toFixed(2)}%`;
    if (karatsubaBar) karatsubaBar.style.width = `${karatsubaOpsPct.toFixed(2)}%`;
    if (schoolbookBarVal) schoolbookBarVal.textContent = `${formatInt(metrics.schoolbookOps)} ops`;
    if (karatsubaBarVal) karatsubaBarVal.textContent = `${formatInt(metrics.karatsubaOps)} ops`;

    const callMax = Math.max(metrics.fourWaySubCalls, metrics.karatsubaCalls, 1);
    const fourWayPct = metrics.fourWaySubCalls > 0 ? (metrics.fourWaySubCalls / callMax) * 100 : 0;
    const kCallPct = metrics.karatsubaCalls > 0 ? (metrics.karatsubaCalls / callMax) * 100 : 0;
    if (fourWayBar) fourWayBar.style.width = `${fourWayPct.toFixed(2)}%`;
    if (karatsubaCallBar) karatsubaCallBar.style.width = `${kCallPct.toFixed(2)}%`;
    if (fourWayBarVal) fourWayBarVal.textContent = `${formatInt(metrics.fourWaySubCalls)} calls`;
    if (karatsubaCallBarVal) karatsubaCallBarVal.textContent = `${formatInt(metrics.karatsubaCalls)} calls`;

    // Depth histogram badges
    if (depthBadgesEl) {
      depthBadgesEl.textContent = '';
      const depths = Object.keys(metrics.depthHistogram)
        .map(Number)
        .sort((a, b) => a - b);
      if (depths.length === 0) {
        const badge = document.createElement('span');
        badge.className = 'depth-badge is-zero';
        badge.textContent = 'Short-circuit (0 calls)';
        depthBadgesEl.appendChild(badge);
      } else {
        const maxCount = Math.max(...depths.map((d) => metrics.depthHistogram[d]));
        const fragment = document.createDocumentFragment();
        for (const depth of depths) {
          const count = metrics.depthHistogram[depth];
          const badge = document.createElement('div');
          badge.className = 'depth-badge';
          if (depth === metrics.maxDepth) badge.classList.add('is-leaf');
          if (depth === 0) badge.classList.add('is-root');

          const levelSpan = document.createElement('span');
          levelSpan.className = 'depth-level';
          levelSpan.textContent = `D${depth}`;

          const countSpan = document.createElement('span');
          countSpan.className = 'depth-count';
          countSpan.textContent = formatInt(count);

          const intensity = Math.max(0.18, count / maxCount);
          badge.style.setProperty('--depth-fill', String(intensity.toFixed(2)));
          badge.append(levelSpan, countSpan);
          fragment.appendChild(badge);
        }
        depthBadgesEl.appendChild(fragment);
      }
    }

    // Call trace table
    if (traceBody) {
      traceBody.textContent = '';
      const fragment = document.createDocumentFragment();
      if (metrics.callTrace.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 5;
        td.className = 'trace-empty';
        td.textContent = 'Zero operand short-circuit — no recursive frames executed.';
        tr.appendChild(td);
        fragment.appendChild(tr);
      } else {
        for (const entry of metrics.callTrace) {
          const tr = document.createElement('tr');

          const tdIdx = document.createElement('td');
          tdIdx.textContent = `#${entry.index}`;

          const tdDepth = document.createElement('td');
          const dPill = document.createElement('span');
          dPill.className = `trace-depth-pill depth-${Math.min(entry.depth, 6)}`;
          dPill.textContent = `D${entry.depth}`;
          tdDepth.appendChild(dPill);

          const tdDims = document.createElement('td');
          tdDims.textContent = `${entry.lenA} × ${entry.lenB}`;

          const tdSplit = document.createElement('td');
          tdSplit.textContent = entry.kind === 'split' ? `m = ${entry.splitAt}` : '—';

          const tdKind = document.createElement('td');
          const kPill = document.createElement('span');
          kPill.className = `kind-pill kind-${entry.kind}`;
          kPill.textContent = entry.kind;
          tdKind.appendChild(kPill);

          tr.append(tdIdx, tdDepth, tdDims, tdSplit, tdKind);
          fragment.appendChild(tr);
        }
      }
      traceBody.appendChild(fragment);
    }
  }

  function runMultiply() {
    try {
      const engine = getEngine();
      const a = inputA.value;
      const b = inputB.value;
      const product = engine.multiplyKaratsuba(a, b);
      const metrics = engine.getMetrics();

      let verifyText = 'Cross-check skipped (>2,000 digits)';
      let verifyOk = true;
      if (Math.max(metrics.operandALength, metrics.operandBLength) <= SCHOOLBOOK_CROSSCHECK_MAX_DIGITS) {
        const expected = engine.multiplySchoolbook(a, b);
        const match = product === expected;
        verifyOk = match;
        verifyText = match ? '✓ Exact Match vs O(n²) Schoolbook' : '✕ Mismatch Detected';
      }

      if (opLabel) opLabel.textContent = 'A × B (Karatsuba Product)';
      renderChunks(product);
      renderMetrics(metrics, verifyText, verifyOk);
      setStatus(
        `Multiplied ${formatInt(metrics.operandALength)}-digit × ${formatInt(metrics.operandBLength)}-digit integers ` +
          `in ${metrics.elapsedMs.toFixed(3)} ms using ${formatInt(metrics.karatsubaCalls)} Karatsuba calls ` +
          `(${metrics.subCallSavingsPercent.toFixed(1)}% fewer calls than 4-way split).`
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Invalid integer input.', true);
    }
  }

  function runLinearOp(kind) {
    try {
      const engine = getEngine();
      const result = kind === 'add'
        ? engine.addStrings(inputA.value, inputB.value)
        : engine.subStrings(inputA.value, inputB.value);
      if (opLabel) opLabel.textContent = kind === 'add' ? 'A + B (Exact Sum)' : 'A − B (Exact Difference)';
      renderChunks(result);
      setStatus(`Computed ${kind === 'add' ? 'A + B' : 'A − B'} with O(n) string-digit arithmetic.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Invalid integer input.', true);
    }
  }

  function applyRandom(digits) {
    const a = generateRandomDigits(digits);
    const b = generateRandomDigits(digits);
    inputA.value = a;
    inputB.value = b;
    updateOperandBadges();
    runMultiply();
  }

  // Bind controls
  inputA.addEventListener('input', updateOperandBadges);
  inputB.addEventListener('input', updateOperandBadges);
  thresholdSelect?.addEventListener('change', runMultiply);

  document.getElementById('btn-multiply')?.addEventListener('click', runMultiply);
  document.getElementById('btn-add')?.addEventListener('click', () => runLinearOp('add'));
  document.getElementById('btn-sub')?.addEventListener('click', () => runLinearOp('sub'));
  document.getElementById('btn-gen-128')?.addEventListener('click', () => applyRandom(128));
  document.getElementById('btn-gen-1024')?.addEventListener('click', () => applyRandom(1024));
  document.getElementById('btn-swap')?.addEventListener('click', () => {
    const tmp = inputA.value;
    inputA.value = inputB.value;
    inputB.value = tmp;
    updateOperandBadges();
    runMultiply();
  });
  document.getElementById('btn-clear')?.addEventListener('click', () => {
    inputA.value = '0';
    inputB.value = '0';
    updateOperandBadges();
    runMultiply();
  });
  document.getElementById('btn-copy')?.addEventListener('click', async () => {
    const text = rawOutput?.value ?? '';
    if (!text) return;
    try {
      await globalThis.navigator?.clipboard?.writeText(text);
      setStatus('Copied full exact integer output to clipboard.');
    } catch {
      rawOutput?.select();
      setStatus('Selected raw output — copy with Ctrl/Cmd + C.');
    }
  });

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = PRESETS[btn.getAttribute('data-preset')];
      if (!preset) return;
      inputA.value = preset.a;
      inputB.value = preset.b;
      updateOperandBadges();
      runMultiply();
    });
  });

  // Initial load with default 128-digit settlement pair
  if (!inputA.value.trim()) inputA.value = PRESETS.crypto128.a;
  if (!inputB.value.trim()) inputB.value = PRESETS.crypto128.b;
  updateOperandBadges();
  runMultiply();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountUI, { once: true });
  } else {
    mountUI();
  }
}

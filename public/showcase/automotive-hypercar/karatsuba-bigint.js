/**
 * Apex Zero // Automotive Hypercar
 * Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler
 *
 * Implements exact signed base-10 string-digit addition, subtraction, and
 * recursive Karatsuba multiplication for 1,000+ digit integers without using
 * native arbitrary-precision integer primitives.
 */

const INTEGER_PATTERN = /^[+-]?\d+$/;

export const DEFAULT_BASE_CASE_THRESHOLD = 16;
export const MIN_BASE_CASE_THRESHOLD = 4;
export const KARATSUBA_EXPONENT = Math.log(3) / Math.log(2);

/**
 * Returns a monotonic millisecond timestamp with fallback for non-browser runtimes.
 * @returns {number}
 */
function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * Strips leading zeros from an unsigned base-10 digit string while preserving '0'.
 * @param {string} digits
 * @returns {string}
 */
function stripLeadingZeros(digits) {
  let i = 0;
  const limit = digits.length - 1;
  while (i < limit && digits.charCodeAt(i) === 48) {
    i += 1;
  }
  return i === 0 ? digits : digits.slice(i);
}

/**
 * Validates and normalizes a signed base-10 integer string.
 * @param {string} raw
 * @param {string} label
 * @returns {{ negative: boolean, digits: string }}
 */
function parseSignedInteger(raw, label) {
  if (typeof raw !== 'string') {
    throw new TypeError(`${label} must be a base-10 integer string.`);
  }
  const trimmed = raw.trim();
  if (!INTEGER_PATTERN.test(trimmed)) {
    throw new RangeError(
      `${label} must contain only an optional leading +/- sign and ASCII digits 0-9.`
    );
  }

  let negative = false;
  let unsigned = trimmed;
  const firstCode = trimmed.charCodeAt(0);
  if (firstCode === 45) {
    negative = true;
    unsigned = trimmed.slice(1);
  } else if (firstCode === 43) {
    unsigned = trimmed.slice(1);
  }

  const digits = stripLeadingZeros(unsigned);
  if (digits === '0') {
    negative = false;
  }
  return { negative, digits };
}

/**
 * Compares two normalized unsigned base-10 digit strings.
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareUnsigned(a, b) {
  if (a.length !== b.length) {
    return a.length > b.length ? 1 : -1;
  }
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

/**
 * Multiplies a normalized unsigned digit string by 10^zeros.
 * @param {string} digits
 * @param {number} zeros
 * @returns {string}
 */
function shiftLeft10(digits, zeros) {
  if (digits === '0' || zeros <= 0) {
    return digits;
  }
  return digits + '0'.repeat(zeros);
}

/**
 * Builds a clean baseline profiler metrics snapshot.
 * @param {number} baseCaseThreshold
 */
function createEmptyMetrics(baseCaseThreshold) {
  return {
    karatsubaCalls: 0,
    internalCalls: 0,
    baseCaseCalls: 0,
    maxDepth: 0,
    baseCaseThreshold,
    exponent: KARATSUBA_EXPONENT,
    digitCountA: 0,
    digitCountB: 0,
    maxDigits: 0,
    productDigits: 0,
    schoolbookOpsEstimate: 0,
    karatsubaDigitMuls: 0,
    schoolbookCallsEstimate: 0,
    theoreticalKaratsubaOps: 0,
    digitMulSpeedup: 0,
    callReductionRatio: 0,
    digitMulSavingsPct: 0,
    callSavingsPct: 0,
    addSubCalls: 0,
    digitAddSubOps: 0,
    elapsedMs: 0,
    callsByDepth: [],
    shortCircuited: false,
    sign: '0',
    lastOperation: 'idle',
  };
}

/**
 * Generates a random base-10 integer string with exact digit width.
 * Uses non-cryptographic randomness for interactive benchmarks and presets.
 * @param {number} digits
 * @param {boolean} [allowNegative=false]
 * @returns {string}
 */
export function generateRandomIntegerString(digits, allowNegative = false) {
  if (!Number.isInteger(digits) || digits < 1) {
    throw new RangeError(`digits must be a positive integer (received ${digits}).`);
  }
  const chars = new Array(digits);
  chars[0] = String(1 + Math.floor(Math.random() * 9));
  for (let i = 1; i < digits; i += 1) {
    chars[i] = String(Math.floor(Math.random() * 10));
  }
  const sign = allowNegative && Math.random() < 0.5 ? '-' : '';
  return sign + chars.join('');
}

/**
 * Splits a canonical signed integer string into right-aligned base-10^chunkSize blocks.
 * @param {string} numStr
 * @param {number} [chunkSize=8]
 * @returns {{ sign: string, digits: string, digitCount: number, chunks: Array<{ index: number, offset: number, value: string }> }}
 */
export function formatDigitChunks(numStr, chunkSize = 8) {
  const parsed = parseSignedInteger(numStr, 'numStr');
  if (!Number.isInteger(chunkSize) || chunkSize < 1) {
    throw new RangeError(`chunkSize must be a positive integer (received ${chunkSize}).`);
  }

  const { negative, digits } = parsed;
  const totalLen = digits.length;
  const chunks = [];
  let cursor = totalLen;
  while (cursor > 0) {
    const start = Math.max(0, cursor - chunkSize);
    chunks.push({
      index: 0,
      offset: totalLen - cursor,
      value: digits.slice(start, cursor),
    });
    cursor = start;
  }
  chunks.reverse();
  for (let i = 0; i < chunks.length; i += 1) {
    chunks[i].index = i;
  }

  return {
    sign: digits === '0' ? '0' : negative ? '-' : '+',
    digits,
    digitCount: totalLen,
    chunks,
  };
}

/**
 * Arbitrary-precision base-10 string arithmetic & Karatsuba multiplier engine
 * tailored for the Apex Zero Automotive Hypercar telemetry showcase.
 */
export class AutomotiveHypercarKaratsubaEngine {
  /**
   * @param {{ baseCaseThreshold?: number }} [options]
   */
  constructor(options = {}) {
    const requestedThreshold = options.baseCaseThreshold ?? DEFAULT_BASE_CASE_THRESHOLD;
    if (
      !Number.isInteger(requestedThreshold) ||
      requestedThreshold < MIN_BASE_CASE_THRESHOLD
    ) {
      throw new RangeError(
        `baseCaseThreshold must be an integer >= ${MIN_BASE_CASE_THRESHOLD} (received ${requestedThreshold}).`
      );
    }
    this.baseCaseThreshold = requestedThreshold;
    this._metrics = createEmptyMetrics(requestedThreshold);
    this._lastTopSplit = null;
  }

  /**
   * Adds two normalized unsigned base-10 digit strings.
   * @param {string} a
   * @param {string} b
   * @param {boolean} track
   * @returns {string}
   */
  _addUnsigned(a, b, track) {
    let i = a.length - 1;
    let j = b.length - 1;
    let carry = 0;
    const maxLen = i > j ? i + 1 : j + 1;
    const result = new Array(maxLen + 1);
    let write = maxLen;
    let ops = 0;

    while (i >= 0 || j >= 0 || carry !== 0) {
      const da = i >= 0 ? a.charCodeAt(i) - 48 : 0;
      const db = j >= 0 ? b.charCodeAt(j) - 48 : 0;
      const sum = da + db + carry;
      result[write] = sum >= 10 ? sum - 10 : sum;
      carry = sum >= 10 ? 1 : 0;
      write -= 1;
      i -= 1;
      j -= 1;
      ops += 1;
    }

    if (track) {
      this._metrics.addSubCalls += 1;
      this._metrics.digitAddSubOps += ops;
    }

    return stripLeadingZeros(result.slice(write + 1).join(''));
  }

  /**
   * Subtracts normalized unsigned digit string `b` from `a`, assuming `a >= b`.
   * @param {string} a
   * @param {string} b
   * @param {boolean} track
   * @returns {string}
   */
  _subUnsigned(a, b, track) {
    let i = a.length - 1;
    let j = b.length - 1;
    let borrow = 0;
    const result = new Array(a.length);
    let ops = 0;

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
      result[i] = diff;
      i -= 1;
      j -= 1;
      ops += 1;
    }

    if (track) {
      this._metrics.addSubCalls += 1;
      this._metrics.digitAddSubOps += ops;
    }

    return stripLeadingZeros(result.join(''));
  }

  /**
   * Base-case schoolbook multiplication using an Int32Array column accumulator.
   * Each column accumulates at most min(lenA, lenB) * 81 before carry propagation.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  _multiplySchoolbook(a, b) {
    const lenA = a.length;
    const lenB = b.length;
    const prod = new Int32Array(lenA + lenB);

    for (let i = lenA - 1; i >= 0; i -= 1) {
      const da = a.charCodeAt(i) - 48;
      if (da === 0) continue;
      for (let j = lenB - 1; j >= 0; j -= 1) {
        const db = b.charCodeAt(j) - 48;
        prod[i + j + 1] += da * db;
      }
    }

    this._metrics.karatsubaDigitMuls += lenA * lenB;

    let carry = 0;
    for (let k = prod.length - 1; k >= 0; k -= 1) {
      const total = prod[k] + carry;
      prod[k] = total % 10;
      carry = Math.floor(total / 10);
    }

    let start = 0;
    const last = prod.length - 1;
    while (start < last && prod[start] === 0) {
      start += 1;
    }

    let out = '';
    for (let k = start; k < prod.length; k += 1) {
      out += String(prod[k]);
    }
    return out;
  }

  /**
   * Records a recursive split or leaf call into the profiler histogram.
   * @param {number} depth
   * @param {boolean} isBaseCase
   */
  _recordCall(depth, isBaseCase) {
    this._metrics.karatsubaCalls += 1;
    if (isBaseCase) {
      this._metrics.baseCaseCalls += 1;
    } else {
      this._metrics.internalCalls += 1;
    }
    if (depth > this._metrics.maxDepth) {
      this._metrics.maxDepth = depth;
    }
    while (this._metrics.callsByDepth.length <= depth) {
      this._metrics.callsByDepth.push(0);
    }
    this._metrics.callsByDepth[depth] += 1;
  }

  /**
   * Recursive unsigned Karatsuba multiplication using 3 sub-calls per split.
   * @param {string} x
   * @param {string} y
   * @param {number} depth
   * @returns {string}
   */
  _karatsuba(x, y, depth) {
    if (x === '0' || y === '0') {
      this._recordCall(depth, true);
      return '0';
    }

    const lenX = x.length;
    const lenY = y.length;
    if (lenX <= this.baseCaseThreshold || lenY <= this.baseCaseThreshold) {
      this._recordCall(depth, true);
      return this._multiplySchoolbook(x, y);
    }

    this._recordCall(depth, false);

    const n = lenX > lenY ? lenX : lenY;
    const m = Math.floor(n / 2);

    const xSplit = lenX - m;
    const ySplit = lenY - m;
    const xHigh = xSplit > 0 ? stripLeadingZeros(x.slice(0, xSplit)) : '0';
    const xLow = stripLeadingZeros(x.slice(xSplit > 0 ? xSplit : 0));
    const yHigh = ySplit > 0 ? stripLeadingZeros(y.slice(0, ySplit)) : '0';
    const yLow = stripLeadingZeros(y.slice(ySplit > 0 ? ySplit : 0));

    // Three recursive sub-products instead of four: O(n^(log2 3)) ≈ O(n^1.585)
    const z0 = this._karatsuba(xLow, yLow, depth + 1);
    const z2 = this._karatsuba(xHigh, yHigh, depth + 1);
    const sumX = this._addUnsigned(xLow, xHigh, true);
    const sumY = this._addUnsigned(yLow, yHigh, true);
    const z1 = this._karatsuba(sumX, sumY, depth + 1);

    const z0PlusZ2 = this._addUnsigned(z0, z2, true);
    const cross = this._subUnsigned(z1, z0PlusZ2, true);

    if (depth === 0) {
      this._lastTopSplit = {
        splitIndex: m,
        xHigh,
        xLow,
        yHigh,
        yLow,
        sumX,
        sumY,
        z0,
        z1,
        z2,
        cross,
      };
    }

    const term2 = shiftLeft10(z2, 2 * m);
    const term1 = shiftLeft10(cross, m);
    const combined = this._addUnsigned(term2, term1, true);
    return this._addUnsigned(combined, z0, true);
  }

  /**
   * Adds two signed arbitrary-precision base-10 integer strings.
   * Preserves the previous multiplication benchmark snapshot.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');

    if (pa.digits === '0') {
      return pb.digits === '0' ? '0' : pb.negative ? '-' + pb.digits : pb.digits;
    }
    if (pb.digits === '0') {
      return pa.negative ? '-' + pa.digits : pa.digits;
    }

    if (pa.negative === pb.negative) {
      const mag = this._addUnsigned(pa.digits, pb.digits, false);
      return pa.negative ? '-' + mag : mag;
    }

    const cmp = compareUnsigned(pa.digits, pb.digits);
    if (cmp === 0) {
      return '0';
    }
    if (cmp > 0) {
      const mag = this._subUnsigned(pa.digits, pb.digits, false);
      return pa.negative ? '-' + mag : mag;
    }
    const mag = this._subUnsigned(pb.digits, pa.digits, false);
    return pb.negative ? '-' + mag : mag;
  }

  /**
   * Subtracts signed base-10 integer string `b` from `a`.
   * Preserves the previous multiplication benchmark snapshot.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');
    const normalizedA = pa.digits === '0' ? '0' : pa.negative ? '-' + pa.digits : pa.digits;
    const negatedB = pb.digits === '0' ? '0' : pb.negative ? pb.digits : '-' + pb.digits;
    return this.addStrings(normalizedA, negatedB);
  }

  /**
   * Multiplies two signed arbitrary-precision base-10 integer strings via
   * recursive Karatsuba decomposition and records step-profiling metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplyKaratsuba(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');

    this._metrics = createEmptyMetrics(this.baseCaseThreshold);
    this._metrics.digitCountA = pa.digits.length;
    this._metrics.digitCountB = pb.digits.length;
    this._metrics.maxDigits = Math.max(pa.digits.length, pb.digits.length);
    this._metrics.schoolbookOpsEstimate = pa.digits.length * pb.digits.length;
    this._metrics.theoreticalKaratsubaOps =
      this._metrics.maxDigits > 0
        ? Math.round(Math.pow(this._metrics.maxDigits, KARATSUBA_EXPONENT))
        : 0;
    this._metrics.lastOperation = 'multiply';
    this._lastTopSplit = null;

    const startTime = nowMs();
    const resultNegative = pa.negative !== pb.negative;

    let magnitude;
    if (pa.digits === '0' || pb.digits === '0') {
      this._metrics.shortCircuited = true;
      this._recordCall(0, true);
      magnitude = '0';
    } else {
      magnitude = this._karatsuba(pa.digits, pb.digits, 0);
    }

    const elapsedMs = Math.max(0, nowMs() - startTime);
    const product = magnitude === '0' ? '0' : resultNegative ? '-' + magnitude : magnitude;

    this._metrics.productDigits = magnitude.length;
    this._metrics.sign = magnitude === '0' ? '0' : resultNegative ? '-' : '+';
    this._metrics.elapsedMs = elapsedMs;

    // Balanced 4-way divide-and-conquer recursion tree call count at ceil(log2(maxDigits / threshold))
    const effectiveDepth =
      this._metrics.shortCircuited ||
      this._metrics.maxDepth === 0 ||
      this._metrics.maxDigits <= this.baseCaseThreshold
        ? 0
        : Math.ceil(Math.log2(this._metrics.maxDigits / this.baseCaseThreshold));
    this._metrics.schoolbookCallsEstimate =
      effectiveDepth === 0 ? 1 : Math.round((Math.pow(4, effectiveDepth + 1) - 1) / 3);

    this._metrics.digitMulSpeedup =
      this._metrics.karatsubaDigitMuls > 0
        ? this._metrics.schoolbookOpsEstimate / this._metrics.karatsubaDigitMuls
        : this._metrics.shortCircuited
          ? 0
          : 1;
    this._metrics.callReductionRatio =
      this._metrics.karatsubaCalls > 0
        ? this._metrics.schoolbookCallsEstimate / this._metrics.karatsubaCalls
        : 1;

    const rawMulSavings =
      this._metrics.schoolbookOpsEstimate > 0 && !this._metrics.shortCircuited
        ? (1 - this._metrics.karatsubaDigitMuls / this._metrics.schoolbookOpsEstimate) * 100
        : 0;
    this._metrics.digitMulSavingsPct = rawMulSavings === 0 ? 0 : rawMulSavings;

    const rawCallSavings =
      this._metrics.schoolbookCallsEstimate > 0
        ? (1 - this._metrics.karatsubaCalls / this._metrics.schoolbookCallsEstimate) * 100
        : 0;
    this._metrics.callSavingsPct = rawCallSavings === 0 ? 0 : rawCallSavings;

    return product;
  }

  /**
   * Returns a defensive snapshot of the latest multiplication profiling metrics.
   */
  getMetrics() {
    return {
      ...this._metrics,
      callsByDepth: [...this._metrics.callsByDepth],
    };
  }

  /**
   * Returns a defensive snapshot of the root (depth 0) Karatsuba split values, or null.
   */
  getLastSplit() {
    if (!this._lastTopSplit) {
      return null;
    }
    return { ...this._lastTopSplit };
  }
}

/**
 * Truncates long digit strings for compact UI inspection tiles.
 * @param {string} str
 * @param {number} [edge=14]
 * @returns {string}
 */
function previewDigits(str, edge = 14) {
  if (str.length <= edge * 2 + 3) {
    return str;
  }
  return `${str.slice(0, edge)}...${str.slice(-edge)} (${str.length} digits)`;
}

/**
 * Formats integer metrics with US locale grouping.
 * @param {number} n
 * @returns {string}
 */
function formatInt(n) {
  return Math.round(n).toLocaleString('en-US');
}

/**
 * Formats a savings percentage honestly, calling out overhead near threshold.
 * @param {number} pct
 * @param {string} unitLabel
 * @returns {string}
 */
function formatSavingsLabel(pct, unitLabel) {
  if (pct < 0) {
    return `${Math.abs(pct).toFixed(1)}% ${unitLabel} overhead`;
  }
  return `${pct.toFixed(1)}% ${unitLabel} saved`;
}

/**
 * Boots the interactive browser UI when loaded from karatsuba-bigint.html.
 */
function initBrowserApp() {
  const operandAEl = document.getElementById('operand-a');
  const operandBEl = document.getElementById('operand-b');
  if (!operandAEl || !operandBEl) {
    return;
  }

  const digitsABadge = document.getElementById('digits-a-badge');
  const digitsBBadge = document.getElementById('digits-b-badge');
  const thresholdSelect = document.getElementById('threshold-select');
  const inputErrorEl = document.getElementById('input-error');

  const btnMultiply = document.getElementById('btn-multiply');
  const btnAdd = document.getElementById('btn-add');
  const btnSub = document.getElementById('btn-sub');
  const btnRandom128 = document.getElementById('btn-random-128');
  const btnRandom512 = document.getElementById('btn-random-512');
  const btnRandom1024 = document.getElementById('btn-random-1024');
  const btnPresetAsym = document.getElementById('btn-preset-asym');
  const btnPresetNeg = document.getElementById('btn-preset-neg');
  const btnPresetZero = document.getElementById('btn-preset-zero');
  const btnSwap = document.getElementById('btn-swap');
  const btnClear = document.getElementById('btn-clear');

  const resultOpLabel = document.getElementById('result-op-label');
  const resultSignBadge = document.getElementById('result-sign-badge');
  const resultDigitsBadge = document.getElementById('result-digits-badge');
  const btnToggleView = document.getElementById('btn-toggle-view');
  const btnCopyResult = document.getElementById('btn-copy-result');
  const resultChunksEl = document.getElementById('result-chunks');
  const resultRawEl = document.getElementById('result-raw');
  const resultStatusEl = document.getElementById('result-status');

  const metricKCalls = document.getElementById('metric-karatsuba-calls');
  const metricSCalls = document.getElementById('metric-schoolbook-calls');
  const metricLeafMuls = document.getElementById('metric-leaf-muls');
  const metricSOps = document.getElementById('metric-schoolbook-ops');
  const metricMaxDepth = document.getElementById('metric-max-depth');
  const metricElapsedMs = document.getElementById('metric-elapsed-ms');
  const metricAddSub = document.getElementById('metric-addsub-calls');
  const metricTheoretical = document.getElementById('metric-theoretical-ops');

  const speedupMulsPill = document.getElementById('speedup-muls-pill');
  const speedupCallsPill = document.getElementById('speedup-calls-pill');
  const meterSMuls = document.getElementById('meter-schoolbook-muls');
  const meterKMuls = document.getElementById('meter-karatsuba-muls');
  const meterSMulsVal = document.getElementById('meter-schoolbook-muls-val');
  const meterKMulsVal = document.getElementById('meter-karatsuba-muls-val');
  const meterSCalls = document.getElementById('meter-schoolbook-calls');
  const meterKCalls = document.getElementById('meter-karatsuba-calls');
  const meterSCallsVal = document.getElementById('meter-schoolbook-calls-val');
  const meterKCallsVal = document.getElementById('meter-karatsuba-calls-val');

  const depthHistogramEl = document.getElementById('depth-histogram');
  const splitInspectorEl = document.getElementById('split-inspector');
  const btnRunSweep = document.getElementById('btn-run-sweep');
  const sweepTbody = document.getElementById('sweep-tbody');

  let currentThreshold = Number(thresholdSelect?.value ?? DEFAULT_BASE_CASE_THRESHOLD);
  let engine = new AutomotiveHypercarKaratsubaEngine({ baseCaseThreshold: currentThreshold });
  let lastResult = '0';
  let chunkedView = true;

  function countValidDigits(val) {
    const trimmed = val.trim();
    if (!INTEGER_PATTERN.test(trimmed)) {
      return null;
    }
    const unsigned = trimmed.replace(/^[+-]/, '');
    return stripLeadingZeros(unsigned).length;
  }

  function updateDigitBadges() {
    const countA = countValidDigits(operandAEl.value);
    const countB = countValidDigits(operandBEl.value);
    if (digitsABadge) {
      digitsABadge.textContent =
        countA === null ? 'Invalid integer' : `${formatInt(countA)} digits`;
      digitsABadge.classList.toggle('is-invalid', countA === null);
    }
    if (digitsBBadge) {
      digitsBBadge.textContent =
        countB === null ? 'Invalid integer' : `${formatInt(countB)} digits`;
      digitsBBadge.classList.toggle('is-invalid', countB === null);
    }
  }

  function showError(message) {
    if (!inputErrorEl) return;
    inputErrorEl.textContent = message;
    inputErrorEl.hidden = !message;
  }

  function renderResult(value, opLabel) {
    lastResult = value;
    const chunked = formatDigitChunks(value, 8);

    if (resultOpLabel) resultOpLabel.textContent = opLabel;
    if (resultDigitsBadge) {
      resultDigitsBadge.textContent = `${formatInt(chunked.digitCount)} digits`;
    }
    if (resultSignBadge) {
      resultSignBadge.textContent =
        chunked.sign === '-' ? 'Negative (−)' : chunked.sign === '+' ? 'Positive (+)' : 'Zero (0)';
      resultSignBadge.className = 'pill';
      if (chunked.sign === '-') resultSignBadge.classList.add('pill--negative');
      else if (chunked.sign === '+') resultSignBadge.classList.add('pill--positive');
      else resultSignBadge.classList.add('pill--neutral');
    }

    if (resultRawEl) {
      resultRawEl.textContent = value;
    }

    if (resultChunksEl) {
      resultChunksEl.textContent = '';
      const frag = document.createDocumentFragment();
      if (chunked.sign === '-') {
        const signChip = document.createElement('div');
        signChip.className = 'chunk-block chunk-block--sign';
        const offsetSpan = document.createElement('span');
        offsetSpan.className = 'chunk-offset';
        offsetSpan.textContent = 'SIGN';
        const digitSpan = document.createElement('span');
        digitSpan.className = 'chunk-digits';
        digitSpan.textContent = '−';
        signChip.append(offsetSpan, digitSpan);
        frag.appendChild(signChip);
      }

      const maxDisplayChunks = 256;
      const shown = chunked.chunks.slice(0, maxDisplayChunks);
      for (const chunk of shown) {
        const block = document.createElement('div');
        block.className = 'chunk-block';
        if (chunk.index % 2 === 1) block.classList.add('chunk-block--alt');

        const offsetSpan = document.createElement('span');
        offsetSpan.className = 'chunk-offset';
        offsetSpan.textContent = `10^${chunk.offset}`;

        const digitSpan = document.createElement('span');
        digitSpan.className = 'chunk-digits';
        digitSpan.textContent = chunk.value;

        block.append(offsetSpan, digitSpan);
        frag.appendChild(block);
      }

      if (chunked.chunks.length > maxDisplayChunks) {
        const notice = document.createElement('div');
        notice.className = 'chunk-block chunk-block--more';
        notice.textContent = `+${formatInt(chunked.chunks.length - maxDisplayChunks)} more chunks (switch to Raw View or Copy for full string)`;
        frag.appendChild(notice);
      }

      resultChunksEl.appendChild(frag);
    }

    syncResultViewMode();
  }

  function syncResultViewMode() {
    if (resultChunksEl) resultChunksEl.hidden = !chunkedView;
    if (resultRawEl) resultRawEl.hidden = chunkedView;
    if (btnToggleView) {
      btnToggleView.textContent = chunkedView ? 'Switch to Raw View' : 'Switch to Chunk View';
    }
  }

  function renderMetrics(metrics, split) {
    if (metricKCalls) metricKCalls.textContent = formatInt(metrics.karatsubaCalls);
    if (metricSCalls) metricSCalls.textContent = formatInt(metrics.schoolbookCallsEstimate);
    if (metricLeafMuls) metricLeafMuls.textContent = formatInt(metrics.karatsubaDigitMuls);
    if (metricSOps) metricSOps.textContent = formatInt(metrics.schoolbookOpsEstimate);
    if (metricMaxDepth) metricMaxDepth.textContent = `D${metrics.maxDepth}`;
    if (metricElapsedMs) metricElapsedMs.textContent = `${metrics.elapsedMs.toFixed(2)} ms`;
    if (metricAddSub) metricAddSub.textContent = formatInt(metrics.addSubCalls);
    if (metricTheoretical) metricTheoretical.textContent = formatInt(metrics.theoreticalKaratsubaOps);

    if (speedupMulsPill) {
      speedupMulsPill.className = 'pill';
      if (metrics.shortCircuited) {
        speedupMulsPill.classList.add('pill--win');
        speedupMulsPill.textContent = 'Zero short-circuit (0 ops)';
      } else if (metrics.digitMulSavingsPct < 0) {
        speedupMulsPill.classList.add('pill--overhead');
        speedupMulsPill.textContent = `${metrics.digitMulSpeedup.toFixed(2)}× (${formatSavingsLabel(metrics.digitMulSavingsPct, 'ops')})`;
      } else {
        speedupMulsPill.classList.add('pill--win');
        speedupMulsPill.textContent = `${metrics.digitMulSpeedup.toFixed(2)}× (${formatSavingsLabel(metrics.digitMulSavingsPct, 'ops')})`;
      }
    }

    if (speedupCallsPill) {
      speedupCallsPill.className = 'pill';
      if (metrics.callSavingsPct < 0) {
        speedupCallsPill.classList.add('pill--overhead');
      } else {
        speedupCallsPill.classList.add('pill--cyan');
      }
      speedupCallsPill.textContent = `${metrics.callReductionRatio.toFixed(2)}× (${formatSavingsLabel(metrics.callSavingsPct, 'calls')})`;
    }

    const maxMuls = Math.max(metrics.schoolbookOpsEstimate, metrics.karatsubaDigitMuls, 1);
    const sMulPct = (metrics.schoolbookOpsEstimate / maxMuls) * 100;
    const kMulPct = (metrics.karatsubaDigitMuls / maxMuls) * 100;
    if (meterSMuls) {
      meterSMuls.style.width = `${Math.max(metrics.schoolbookOpsEstimate > 0 ? 2 : 0, sMulPct)}%`;
    }
    if (meterKMuls) {
      meterKMuls.style.width = `${Math.max(metrics.karatsubaDigitMuls > 0 ? 2 : 0, kMulPct)}%`;
    }
    if (meterSMulsVal) {
      meterSMulsVal.textContent = `${formatInt(metrics.schoolbookOpsEstimate)} digit muls`;
    }
    if (meterKMulsVal) {
      meterKMulsVal.textContent = `${formatInt(metrics.karatsubaDigitMuls)} digit muls`;
    }

    const maxCalls = Math.max(metrics.schoolbookCallsEstimate, metrics.karatsubaCalls, 1);
    const sCallPct = (metrics.schoolbookCallsEstimate / maxCalls) * 100;
    const kCallPct = (metrics.karatsubaCalls / maxCalls) * 100;
    if (meterSCalls) meterSCalls.style.width = `${Math.max(2, sCallPct)}%`;
    if (meterKCalls) meterKCalls.style.width = `${Math.max(2, kCallPct)}%`;
    if (meterSCallsVal) {
      meterSCallsVal.textContent = `${formatInt(metrics.schoolbookCallsEstimate)} calls`;
    }
    if (meterKCallsVal) {
      meterKCallsVal.textContent = `${formatInt(metrics.karatsubaCalls)} calls`;
    }

    if (depthHistogramEl) {
      depthHistogramEl.textContent = '';
      const frag = document.createDocumentFragment();
      metrics.callsByDepth.forEach((actualCount, depth) => {
        const schoolbookAtDepth = Math.pow(4, depth);
        const rowMax = Math.max(actualCount, schoolbookAtDepth, 1);

        const row = document.createElement('div');
        row.className = 'depth-row';

        const badge = document.createElement('span');
        badge.className = `depth-badge depth-badge--level-${depth % 5}`;
        badge.textContent = `D${depth}`;

        const bars = document.createElement('div');
        bars.className = 'depth-bars';

        const kBar = document.createElement('div');
        kBar.className = 'depth-bar depth-bar--karatsuba';
        kBar.style.width = `${Math.max(2, (actualCount / rowMax) * 100)}%`;

        const sBar = document.createElement('div');
        sBar.className = 'depth-bar depth-bar--schoolbook';
        sBar.style.width = `${Math.max(2, (schoolbookAtDepth / rowMax) * 100)}%`;

        bars.append(kBar, sBar);

        const counts = document.createElement('span');
        counts.className = 'depth-counts';
        counts.textContent = `${formatInt(actualCount)} vs ${formatInt(schoolbookAtDepth)}`;

        row.append(badge, bars, counts);
        frag.appendChild(row);
      });
      depthHistogramEl.appendChild(frag);
    }

    if (splitInspectorEl) {
      splitInspectorEl.textContent = '';
      if (!split) {
        const note = document.createElement('p');
        note.className = 'muted-note';
        note.textContent = metrics.shortCircuited
          ? 'Zero-torque operand short-circuit triggered: returned 0 in O(1) without recursive splitting.'
          : `Input fit within base-case threshold (${metrics.baseCaseThreshold} digits): solved directly with schoolbook base case.`;
        splitInspectorEl.appendChild(note);
      } else {
        const items = [
          ['Split m', `${split.splitIndex} digits (B = 10^${split.splitIndex})`],
          ['A_high / A_low', `${previewDigits(split.xHigh)}  |  ${previewDigits(split.xLow)}`],
          ['B_high / B_low', `${previewDigits(split.yHigh)}  |  ${previewDigits(split.yLow)}`],
          ['z0 = A_low · B_low', previewDigits(split.z0)],
          ['z2 = A_high · B_high', previewDigits(split.z2)],
          ['z1 = (A_low+A_high)(B_low+B_high)', previewDigits(split.z1)],
          ['cross = z1 − z0 − z2', previewDigits(split.cross)],
        ];
        const grid = document.createElement('div');
        grid.className = 'split-grid';
        for (const [label, value] of items) {
          const card = document.createElement('div');
          card.className = 'split-node';
          const lbl = document.createElement('div');
          lbl.className = 'split-label';
          lbl.textContent = label;
          const val = document.createElement('div');
          val.className = 'split-value';
          val.textContent = value;
          card.append(lbl, val);
          grid.appendChild(card);
        }
        splitInspectorEl.appendChild(grid);
      }
    }
  }

  function rebuildEngine() {
    currentThreshold = Number(thresholdSelect?.value ?? DEFAULT_BASE_CASE_THRESHOLD);
    engine = new AutomotiveHypercarKaratsubaEngine({ baseCaseThreshold: currentThreshold });
  }

  function runOperation(kind) {
    showError('');
    try {
      const a = operandAEl.value;
      const b = operandBEl.value;
      if (kind === 'multiply') {
        const product = engine.multiplyKaratsuba(a, b);
        const metrics = engine.getMetrics();
        renderResult(product, 'A × B (Karatsuba)');
        renderMetrics(metrics, engine.getLastSplit());
        if (resultStatusEl) {
          resultStatusEl.textContent = `Multiplied ${formatInt(metrics.digitCountA)}-digit × ${formatInt(metrics.digitCountB)}-digit integers in ${metrics.elapsedMs.toFixed(2)} ms (${formatInt(metrics.karatsubaCalls)} Karatsuba calls, depth D${metrics.maxDepth}).`;
        }
      } else if (kind === 'add') {
        const sum = engine.addStrings(a, b);
        renderResult(sum, 'A + B (String Adder)');
        if (resultStatusEl) {
          resultStatusEl.textContent = `Computed A + B (${formatInt(sum.replace(/^-/, '').length)} digits). Last multiply benchmark preserved.`;
        }
      } else if (kind === 'sub') {
        const diff = engine.subStrings(a, b);
        renderResult(diff, 'A − B (String Subtractor)');
        if (resultStatusEl) {
          resultStatusEl.textContent = `Computed A − B (${formatInt(diff.replace(/^-/, '').length)} digits). Last multiply benchmark preserved.`;
        }
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
    }
  }

  function applyPairAndMultiply(a, b) {
    operandAEl.value = a;
    operandBEl.value = b;
    updateDigitBadges();
    runOperation('multiply');
  }

  function runScalingSweep() {
    if (!sweepTbody) return;
    const sizes = [64, 128, 256, 512, 1024];
    const sweepEngine = new AutomotiveHypercarKaratsubaEngine({
      baseCaseThreshold: currentThreshold,
    });
    sweepTbody.textContent = '';
    const frag = document.createDocumentFragment();
    for (const size of sizes) {
      const a = generateRandomIntegerString(size, false);
      const b = generateRandomIntegerString(size, false);
      sweepEngine.multiplyKaratsuba(a, b);
      const m = sweepEngine.getMetrics();

      const tr = document.createElement('tr');
      const cells = [
        `${formatInt(size)} × ${formatInt(size)}`,
        `D${m.maxDepth}`,
        `${formatInt(m.karatsubaCalls)} vs ${formatInt(m.schoolbookCallsEstimate)}`,
        `${formatInt(m.karatsubaDigitMuls)} vs ${formatInt(m.schoolbookOpsEstimate)}`,
        `${m.digitMulSpeedup.toFixed(2)}×`,
        `${m.elapsedMs.toFixed(2)} ms`,
      ];
      cells.forEach((text, idx) => {
        const td = document.createElement('td');
        td.textContent = text;
        if (idx === 4) {
          td.className = m.digitMulSpeedup >= 1 ? 'speedup-win' : 'speedup-overhead';
        }
        tr.appendChild(td);
      });
      frag.appendChild(tr);
    }
    sweepTbody.appendChild(frag);
    if (resultStatusEl) {
      resultStatusEl.textContent = `Completed live scaling sweep (64–1,024 digits, threshold = ${currentThreshold}).`;
    }
  }

  function handleShortcut(event) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      runOperation('multiply');
    }
  }

  operandAEl.addEventListener('input', updateDigitBadges);
  operandBEl.addEventListener('input', updateDigitBadges);
  operandAEl.addEventListener('keydown', handleShortcut);
  operandBEl.addEventListener('keydown', handleShortcut);
  thresholdSelect?.addEventListener('change', () => {
    rebuildEngine();
    runOperation('multiply');
  });

  btnMultiply?.addEventListener('click', () => runOperation('multiply'));
  btnAdd?.addEventListener('click', () => runOperation('add'));
  btnSub?.addEventListener('click', () => runOperation('sub'));

  btnRandom128?.addEventListener('click', () =>
    applyPairAndMultiply(
      generateRandomIntegerString(128, false),
      generateRandomIntegerString(128, false)
    )
  );
  btnRandom512?.addEventListener('click', () =>
    applyPairAndMultiply(
      generateRandomIntegerString(512, false),
      generateRandomIntegerString(512, false)
    )
  );
  btnRandom1024?.addEventListener('click', () =>
    applyPairAndMultiply(
      generateRandomIntegerString(1024, false),
      generateRandomIntegerString(1024, false)
    )
  );
  btnPresetAsym?.addEventListener('click', () =>
    applyPairAndMultiply(
      generateRandomIntegerString(1024, false),
      generateRandomIntegerString(37, false)
    )
  );
  btnPresetNeg?.addEventListener('click', () =>
    applyPairAndMultiply(
      '-' + generateRandomIntegerString(160, false),
      generateRandomIntegerString(160, false)
    )
  );
  btnPresetZero?.addEventListener('click', () =>
    applyPairAndMultiply('0', generateRandomIntegerString(200, false))
  );
  btnSwap?.addEventListener('click', () => {
    const tmp = operandAEl.value;
    operandAEl.value = operandBEl.value;
    operandBEl.value = tmp;
    updateDigitBadges();
  });
  btnClear?.addEventListener('click', () => {
    operandAEl.value = '';
    operandBEl.value = '';
    updateDigitBadges();
    showError('');
  });

  btnToggleView?.addEventListener('click', () => {
    chunkedView = !chunkedView;
    syncResultViewMode();
  });

  btnCopyResult?.addEventListener('click', async () => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(lastResult);
        if (resultStatusEl) {
          resultStatusEl.textContent = `Copied ${formatInt(lastResult.replace(/^-/, '').length)}-digit result to clipboard.`;
        }
      } else if (resultStatusEl) {
        resultStatusEl.textContent = 'Clipboard API unavailable; switch to Raw View to copy manually.';
      }
    } catch {
      if (resultStatusEl) {
        resultStatusEl.textContent = 'Clipboard permission denied; switch to Raw View to copy manually.';
      }
    }
  });

  btnRunSweep?.addEventListener('click', runScalingSweep);

  // Seed with a live 128-digit benchmark pair on first load.
  applyPairAndMultiply(
    generateRandomIntegerString(128, false),
    generateRandomIntegerString(128, false)
  );
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrowserApp, { once: true });
  } else {
    initBrowserApp();
  }
}

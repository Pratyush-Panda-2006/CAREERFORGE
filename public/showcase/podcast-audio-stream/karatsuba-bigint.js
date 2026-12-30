/**
 * Waveform // Podcast Audio Stream
 * Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler
 *
 * Implements exact signed base-10 string-digit addition, subtraction, and
 * recursive Karatsuba multiplication for 1,000+ digit integers without native
 * arbitrary-precision integer primitives, while profiling schoolbook O(n^2) vs
 * Karatsuba O(n^log2(3)) recursive sub-call counts and digit multiplications.
 */

const INTEGER_PATTERN = /^[+-]?\d+$/;

export const DEFAULT_BASE_CASE_THRESHOLD = 16;
export const MIN_BASE_CASE_THRESHOLD = 4;
export const KARATSUBA_EXPONENT = Math.log(3) / Math.log(2);

/**
 * Returns a monotonic millisecond timestamp with fallback for minimal runtimes.
 * @returns {number}
 */
function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * Removes redundant leading zeros from an unsigned base-10 digit string.
 * Always preserves a single '0' for zero.
 * @param {string} digits
 * @returns {string}
 */
function stripLeadingZeros(digits) {
  let idx = 0;
  const limit = digits.length - 1;
  while (idx < limit && digits.charCodeAt(idx) === 48) {
    idx += 1;
  }
  return idx === 0 ? digits : digits.slice(idx);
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
 * Formats a normalized sign + unsigned digit magnitude back to a canonical string.
 * @param {boolean} negative
 * @param {string} digits
 * @returns {string}
 */
function formatSigned(negative, digits) {
  if (digits === '0') return '0';
  return negative ? '-' + digits : digits;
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
 * Shifts an unsigned base-10 digit string left by `zeros` decimal places.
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
 * Creates a clean baseline profiler snapshot.
 * @param {number} baseCaseThreshold
 */
function createEmptyMetrics(baseCaseThreshold) {
  return {
    karatsubaCalls: 0,
    internalCalls: 0,
    baseCaseCalls: 0,
    schoolbookCallsEstimate: 0,
    maxDepth: 0,
    baseCaseThreshold,
    exponent: KARATSUBA_EXPONENT,
    digitCountA: 0,
    digitCountB: 0,
    maxDigits: 0,
    productDigits: 0,
    schoolbookOpsEstimate: 0,
    karatsubaDigitMuls: 0,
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
 * Generates a random base-10 integer string with exactly `digits` digits.
 * First digit is always non-zero when `digits >= 1`.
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
  const prefix = allowNegative && Math.random() < 0.5 ? '-' : '';
  return prefix + chars.join('');
}

/**
 * Splits a signed integer string into right-aligned monospace digit chunks
 * (base 10^chunkSize) so each chunk exposes its exact place-value offset.
 * @param {string} numStr
 * @param {number} [chunkSize=8]
 * @returns {{
 *   sign: string,
 *   digits: string,
 *   digitCount: number,
 *   chunks: Array<{ index: number, offset: number, value: string }>
 * }}
 */
export function chunkIntegerString(numStr, chunkSize = 8) {
  const { negative, digits } = parseSignedInteger(numStr, 'numStr');
  if (!Number.isInteger(chunkSize) || chunkSize < 1) {
    throw new RangeError(`chunkSize must be a positive integer (received ${chunkSize}).`);
  }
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
 * Arbitrary-precision base-10 string arithmetic & recursive Karatsuba engine.
 */
export class PodcastAudioStreamKaratsubaEngine {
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
    this._lastSplit = null;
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
    const buffer = new Array(maxLen + 1);
    let write = maxLen;
    let ops = 0;

    while (i >= 0 || j >= 0 || carry !== 0) {
      const da = i >= 0 ? a.charCodeAt(i) - 48 : 0;
      const db = j >= 0 ? b.charCodeAt(j) - 48 : 0;
      const sum = da + db + carry;
      buffer[write] = sum >= 10 ? sum - 10 : sum;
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

    return stripLeadingZeros(buffer.slice(write + 1).join(''));
  }

  /**
   * Subtracts normalized unsigned digit string `b` from `a` assuming `a >= b`.
   * @param {string} a
   * @param {string} b
   * @param {boolean} track
   * @returns {string}
   */
  _subUnsigned(a, b, track) {
    let i = a.length - 1;
    let j = b.length - 1;
    let borrow = 0;
    const buffer = new Array(a.length);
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
      buffer[i] = diff;
      i -= 1;
      j -= 1;
      ops += 1;
    }

    if (track) {
      this._metrics.addSubCalls += 1;
      this._metrics.digitAddSubOps += ops;
    }

    return stripLeadingZeros(buffer.join(''));
  }

  /**
   * Schoolbook base-case multiplication on two unsigned digit strings.
   * Column sums use Int32Array to avoid intermediate rounding or overflow.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  _multiplySchoolbook(a, b) {
    const lenA = a.length;
    const lenB = b.length;
    const cols = new Int32Array(lenA + lenB);

    for (let i = lenA - 1; i >= 0; i -= 1) {
      const da = a.charCodeAt(i) - 48;
      if (da === 0) continue;
      for (let j = lenB - 1; j >= 0; j -= 1) {
        const db = b.charCodeAt(j) - 48;
        cols[i + j + 1] += da * db;
      }
    }

    this._metrics.karatsubaDigitMuls += lenA * lenB;

    let carry = 0;
    for (let k = cols.length - 1; k >= 0; k -= 1) {
      const total = cols[k] + carry;
      cols[k] = total % 10;
      carry = Math.floor(total / 10);
    }

    let start = 0;
    const last = cols.length - 1;
    while (start < last && cols[start] === 0) {
      start += 1;
    }

    let out = '';
    for (let k = start; k < cols.length; k += 1) {
      out += String(cols[k]);
    }
    return out;
  }

  /**
   * Records a recursive or base-case call inside the depth profiler histogram.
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
   * Recursive unsigned Karatsuba multiplication using 3 sub-calls per split node:
   *   z0 = xLow * yLow
   *   z2 = xHigh * yHigh
   *   z1 = (xLow + xHigh) * (yLow + yHigh)
   *   product = z2 * 10^(2m) + (z1 - z0 - z2) * 10^m + z0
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

    const z0 = this._karatsuba(xLow, yLow, depth + 1);
    const z2 = this._karatsuba(xHigh, yHigh, depth + 1);
    const sumX = this._addUnsigned(xLow, xHigh, true);
    const sumY = this._addUnsigned(yLow, yHigh, true);
    const z1 = this._karatsuba(sumX, sumY, depth + 1);

    const z0PlusZ2 = this._addUnsigned(z0, z2, true);
    const cross = this._subUnsigned(z1, z0PlusZ2, true);

    if (depth === 0) {
      this._lastSplit = {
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

    const highTerm = shiftLeft10(z2, 2 * m);
    const midTerm = shiftLeft10(cross, m);
    const upper = this._addUnsigned(highTerm, midTerm, true);
    return this._addUnsigned(upper, z0, true);
  }

  /**
   * Adds two signed arbitrary-precision base-10 integer strings.
   * Preserves the latest multiplication benchmark metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');

    if (pa.digits === '0') {
      return formatSigned(pb.negative, pb.digits);
    }
    if (pb.digits === '0') {
      return formatSigned(pa.negative, pa.digits);
    }

    if (pa.negative === pb.negative) {
      const mag = this._addUnsigned(pa.digits, pb.digits, false);
      return formatSigned(pa.negative, mag);
    }

    const cmp = compareUnsigned(pa.digits, pb.digits);
    if (cmp === 0) {
      return '0';
    }
    if (cmp > 0) {
      const mag = this._subUnsigned(pa.digits, pb.digits, false);
      return formatSigned(pa.negative, mag);
    }
    const mag = this._subUnsigned(pb.digits, pa.digits, false);
    return formatSigned(pb.negative, mag);
  }

  /**
   * Subtracts signed base-10 integer string `b` from `a`.
   * Preserves the latest multiplication benchmark metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');
    const normA = formatSigned(pa.negative, pa.digits);
    const negatedB = pb.digits === '0' ? '0' : formatSigned(!pb.negative, pb.digits);
    return this.addStrings(normA, negatedB);
  }

  /**
   * Multiplies two signed arbitrary-precision base-10 integer strings using
   * recursive Karatsuba multiplication and records full step-profiling metrics.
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
    this._lastSplit = null;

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
    const product = formatSigned(resultNegative, magnitude);

    this._metrics.productDigits = magnitude.length;
    this._metrics.sign = magnitude === '0' ? '0' : resultNegative ? '-' : '+';
    this._metrics.elapsedMs = elapsedMs;

    // Theoretical balanced 4-way divide-and-conquer tree call count at the same
    // effective recursion depth, avoiding inflation from +1 carry digits in z1.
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

    this._metrics.digitMulSavingsPct =
      this._metrics.schoolbookOpsEstimate > 0 && !this._metrics.shortCircuited
        ? Math.max(
            0,
            (1 - this._metrics.karatsubaDigitMuls / this._metrics.schoolbookOpsEstimate) * 100
          )
        : 0;

    this._metrics.callSavingsPct =
      this._metrics.schoolbookCallsEstimate > 0
        ? Math.max(
            0,
            (1 - this._metrics.karatsubaCalls / this._metrics.schoolbookCallsEstimate) * 100
          )
        : 0;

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
   * Returns a defensive snapshot of the root (depth 0) Karatsuba split, or null.
   */
  getLastSplit() {
    if (!this._lastSplit) {
      return null;
    }
    return { ...this._lastSplit };
  }
}

/**
 * Formats a compact digit preview for split-inspector cards.
 * @param {string} str
 * @param {number} [edge=14]
 * @returns {string}
 */
function compactPreview(str, edge = 14) {
  if (str.length <= edge * 2 + 3) {
    return str;
  }
  return `${str.slice(0, edge)}...${str.slice(-edge)} (${str.length}d)`;
}

/**
 * Formats a number with locale grouping safely across runtimes.
 * @param {number} value
 * @returns {string}
 */
function fmtInt(value) {
  return Math.round(value).toLocaleString('en-US');
}

/**
 * Counts base-10 digits inside a raw text field without throwing on invalid input.
 * @param {string} raw
 * @returns {string}
 */
function describeInputDigits(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return 'empty';
  if (!INTEGER_PATTERN.test(trimmed)) return 'invalid';
  const unsigned =
    trimmed.startsWith('-') || trimmed.startsWith('+') ? trimmed.slice(1) : trimmed;
  const normalized = stripLeadingZeros(unsigned);
  const signNote = normalized === '0' ? 'zero' : trimmed.startsWith('-') ? 'neg' : 'pos';
  return `${normalized.length.toLocaleString('en-US')} digit${normalized.length === 1 ? '' : 's'} · ${signNote}`;
}

/**
 * Copies text to the clipboard with a safe DOM fallback when permissions deny API access.
 * @param {string} text
 * @returns {Promise<boolean>}
 */
async function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy selection copy.
    }
  }
  if (typeof document !== 'undefined') {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(helper);
    return ok;
  }
  return false;
}

if (typeof document !== 'undefined') {
  const operandAEl = document.getElementById('operand-a');
  const operandBEl = document.getElementById('operand-b');
  const countAEl = document.getElementById('count-a');
  const countBEl = document.getElementById('count-b');
  const thresholdEl = document.getElementById('threshold-select');
  const chunkSizeEl = document.getElementById('chunk-size-select');
  const allowNegativeEl = document.getElementById('allow-negative-toggle');

  const multiplyBtn = document.getElementById('multiply-btn');
  const addBtn = document.getElementById('add-btn');
  const subBtn = document.getElementById('sub-btn');
  const random128Btn = document.getElementById('random-128-btn');
  const swapBtn = document.getElementById('swap-btn');
  const clearBtn = document.getElementById('clear-btn');
  const copyResultBtn = document.getElementById('copy-result-btn');
  const runSweepBtn = document.getElementById('run-sweep-btn');
  const presetButtons = Array.from(document.querySelectorAll('[data-preset]'));

  const statusEl = document.getElementById('engine-status');
  const opBadgeEl = document.getElementById('active-op-badge');
  const signBadgeEl = document.getElementById('result-sign-badge');
  const resultDigitsEl = document.getElementById('result-digit-count');
  const resultChunksEl = document.getElementById('result-chunks');

  const kCallsEl = document.getElementById('metric-karatsuba-calls');
  const sCallsEl = document.getElementById('metric-schoolbook-calls');
  const callSpeedupEl = document.getElementById('metric-call-speedup');
  const kOpsEl = document.getElementById('metric-karatsuba-ops');
  const sOpsEl = document.getElementById('metric-schoolbook-ops');
  const opsSpeedupEl = document.getElementById('metric-ops-speedup');
  const maxDepthEl = document.getElementById('metric-max-depth');
  const elapsedEl = document.getElementById('metric-elapsed');
  const addSubOpsEl = document.getElementById('metric-addsub-ops');
  const leafSplitEl = document.getElementById('metric-leaf-split');

  const meterCallsSchoolbookEl = document.getElementById('meter-calls-schoolbook');
  const meterCallsKaratsubaEl = document.getElementById('meter-calls-karatsuba');
  const meterCallsSchoolbookValEl = document.getElementById('meter-calls-schoolbook-val');
  const meterCallsKaratsubaValEl = document.getElementById('meter-calls-karatsuba-val');
  const meterCallsSavingsEl = document.getElementById('meter-calls-savings');

  const meterOpsSchoolbookEl = document.getElementById('meter-ops-schoolbook');
  const meterOpsKaratsubaEl = document.getElementById('meter-ops-karatsuba');
  const meterOpsSchoolbookValEl = document.getElementById('meter-ops-schoolbook-val');
  const meterOpsKaratsubaValEl = document.getElementById('meter-ops-karatsuba-val');
  const meterOpsSavingsEl = document.getElementById('meter-ops-savings');

  const depthBadgesEl = document.getElementById('depth-badges');
  const splitGridEl = document.getElementById('split-grid');
  const sweepBodyEl = document.getElementById('sweep-body');

  let lastOutputValue = '0';
  let lastOpLabel = 'A × B (Karatsuba)';

  const createEngine = () => {
    const threshold = Number.parseInt(thresholdEl.value, 10) || DEFAULT_BASE_CASE_THRESHOLD;
    return new PodcastAudioStreamKaratsubaEngine({ baseCaseThreshold: threshold });
  };

  const setStatus = (message, tone = 'info') => {
    statusEl.textContent = message;
    statusEl.dataset.tone = tone;
  };

  const refreshCounts = () => {
    countAEl.textContent = describeInputDigits(operandAEl.value);
    countBEl.textContent = describeInputDigits(operandBEl.value);
  };

  const renderChunks = (valueStr) => {
    const chunkSize = Number.parseInt(chunkSizeEl.value, 10) || 8;
    const { sign, digitCount, chunks } = chunkIntegerString(valueStr, chunkSize);

    signBadgeEl.textContent = sign === '-' ? 'SIGN: −' : sign === '+' ? 'SIGN: +' : 'ZERO';
    signBadgeEl.dataset.sign = sign;
    resultDigitsEl.textContent = `${fmtInt(digitCount)} digit${digitCount === 1 ? '' : 's'} · ${chunks.length} chunk${chunks.length === 1 ? '' : 's'}`;
    opBadgeEl.textContent = lastOpLabel;

    const fragment = document.createDocumentFragment();
    if (sign === '-') {
      const signBlock = document.createElement('span');
      signBlock.className = 'chunk-sign-block';
      signBlock.textContent = '−';
      signBlock.setAttribute('aria-label', 'Negative sign');
      fragment.appendChild(signBlock);
    }

    chunks.forEach((chunk, i) => {
      const card = document.createElement('span');
      card.className = i === 0 ? 'digit-chunk chunk-head' : 'digit-chunk';
      card.title = `Chunk #${chunk.index + 1} · place value 10^${chunk.offset}`;

      const digitsSpan = document.createElement('span');
      digitsSpan.className = 'chunk-digits';
      digitsSpan.textContent = chunk.value;

      const offsetSpan = document.createElement('span');
      offsetSpan.className = 'chunk-offset';
      offsetSpan.textContent = `10^${chunk.offset}`;

      card.appendChild(digitsSpan);
      card.appendChild(offsetSpan);
      fragment.appendChild(card);
    });

    resultChunksEl.replaceChildren(fragment);
  };

  const renderMetrics = (engine) => {
    const m = engine.getMetrics();

    kCallsEl.textContent = fmtInt(m.karatsubaCalls);
    sCallsEl.textContent = fmtInt(m.schoolbookCallsEstimate);
    callSpeedupEl.textContent = `${m.callReductionRatio.toFixed(2)}×`;

    kOpsEl.textContent = fmtInt(m.karatsubaDigitMuls);
    sOpsEl.textContent = fmtInt(m.schoolbookOpsEstimate);
    opsSpeedupEl.textContent = m.shortCircuited ? 'short-circuit' : `${m.digitMulSpeedup.toFixed(2)}×`;

    maxDepthEl.textContent = `D${m.maxDepth}`;
    elapsedEl.textContent = `${m.elapsedMs.toFixed(2)} ms`;
    addSubOpsEl.textContent = `${fmtInt(m.addSubCalls)} calls (${fmtInt(m.digitAddSubOps)} digit ops)`;
    leafSplitEl.textContent = `${fmtInt(m.internalCalls)} split / ${fmtInt(m.baseCaseCalls)} leaf`;

    const maxCalls = Math.max(m.schoolbookCallsEstimate, m.karatsubaCalls, 1);
    const sCallPct = Math.max(2, (m.schoolbookCallsEstimate / maxCalls) * 100);
    const kCallPct = Math.max(2, (m.karatsubaCalls / maxCalls) * 100);
    meterCallsSchoolbookEl.style.width = `${sCallPct.toFixed(1)}%`;
    meterCallsKaratsubaEl.style.width = `${kCallPct.toFixed(1)}%`;
    meterCallsSchoolbookValEl.textContent = `${fmtInt(m.schoolbookCallsEstimate)} calls`;
    meterCallsKaratsubaValEl.textContent = `${fmtInt(m.karatsubaCalls)} calls`;
    meterCallsSavingsEl.textContent =
      m.callSavingsPct > 0
        ? `${m.callSavingsPct.toFixed(1)}% fewer sub-calls (${m.callReductionRatio.toFixed(2)}×)`
        : 'Base case / equal call count (1.00×)';

    const maxOps = Math.max(m.schoolbookOpsEstimate, m.karatsubaDigitMuls, 1);
    const sOpsPct = m.schoolbookOpsEstimate > 0 ? Math.max(2, (m.schoolbookOpsEstimate / maxOps) * 100) : 0;
    const kOpsPct = m.karatsubaDigitMuls > 0 ? Math.max(2, (m.karatsubaDigitMuls / maxOps) * 100) : 0;
    meterOpsSchoolbookEl.style.width = `${sOpsPct.toFixed(1)}%`;
    meterOpsKaratsubaEl.style.width = `${kOpsPct.toFixed(1)}%`;
    meterOpsSchoolbookValEl.textContent = `${fmtInt(m.schoolbookOpsEstimate)} muls`;
    meterOpsKaratsubaValEl.textContent = `${fmtInt(m.karatsubaDigitMuls)} muls`;
    meterOpsSavingsEl.textContent = m.shortCircuited
      ? 'Zero operand short-circuited at depth 0'
      : m.digitMulSavingsPct > 0
        ? `${m.digitMulSavingsPct.toFixed(1)}% fewer digit muls (${m.digitMulSpeedup.toFixed(2)}×)`
        : 'Below crossover threshold (schoolbook base case)';

    const peakDepthCalls = Math.max(1, ...m.callsByDepth);
    const depthNodes = m.callsByDepth.map((count, depth) => {
      const badge = document.createElement('div');
      badge.className = 'depth-badge';
      badge.dataset.tier = String(depth % 5);

      const header = document.createElement('div');
      header.className = 'depth-badge-top';

      const label = document.createElement('span');
      label.className = 'depth-label';
      label.textContent = `D${depth}`;

      const countSpan = document.createElement('span');
      countSpan.className = 'depth-count';
      countSpan.textContent = `${fmtInt(count)} call${count === 1 ? '' : 's'}`;

      header.appendChild(label);
      header.appendChild(countSpan);

      const barTrack = document.createElement('div');
      barTrack.className = 'depth-mini-track';
      const barFill = document.createElement('div');
      barFill.className = 'depth-mini-fill';
      barFill.style.width = `${Math.max(4, (count / peakDepthCalls) * 100).toFixed(1)}%`;
      barTrack.appendChild(barFill);

      badge.appendChild(header);
      badge.appendChild(barTrack);
      return badge;
    });
    depthBadgesEl.replaceChildren(...depthNodes);

    const split = engine.getLastSplit();
    if (!split) {
      const note = document.createElement('div');
      note.className = 'split-empty';
      note.textContent = m.shortCircuited
        ? 'Short-circuited on zero operand — no recursive split required.'
        : `Solved directly in the schoolbook base case (threshold = ${m.baseCaseThreshold} digits). Increase operand length above ${m.baseCaseThreshold} digits to inspect Karatsuba z0 / z1 / z2 splits.`;
      splitGridEl.replaceChildren(note);
      return;
    }

    const items = [
      { key: 'splitIndex (m)', val: `${split.splitIndex} digits`, role: 'pivot' },
      { key: 'xHigh', val: compactPreview(split.xHigh), role: 'input' },
      { key: 'xLow', val: compactPreview(split.xLow), role: 'input' },
      { key: 'yHigh', val: compactPreview(split.yHigh), role: 'input' },
      { key: 'yLow', val: compactPreview(split.yLow), role: 'input' },
      { key: 'z0 = xLow · yLow', val: compactPreview(split.z0), role: 'term' },
      { key: 'z2 = xHigh · yHigh', val: compactPreview(split.z2), role: 'term' },
      { key: 'z1 = (xL+xH)·(yL+yH)', val: compactPreview(split.z1), role: 'term' },
      { key: 'cross = z1 − z0 − z2', val: compactPreview(split.cross), role: 'cross' },
    ];

    const splitNodes = items.map((item) => {
      const card = document.createElement('div');
      card.className = `split-card role-${item.role}`;

      const k = document.createElement('span');
      k.className = 'split-key';
      k.textContent = item.key;

      const v = document.createElement('code');
      v.className = 'split-val';
      v.textContent = item.val;

      card.appendChild(k);
      card.appendChild(v);
      return card;
    });
    splitGridEl.replaceChildren(...splitNodes);
  };

  const runMultiply = () => {
    refreshCounts();
    try {
      const engine = createEngine();
      const product = engine.multiplyKaratsuba(operandAEl.value, operandBEl.value);
      lastOutputValue = product;
      lastOpLabel = 'A × B · Karatsuba';
      renderChunks(product);
      renderMetrics(engine);
      const m = engine.getMetrics();
      setStatus(
        `Multiplied ${fmtInt(m.digitCountA)}-digit × ${fmtInt(m.digitCountB)}-digit → ${fmtInt(m.productDigits)}-digit product in ${m.elapsedMs.toFixed(2)} ms (${fmtInt(m.karatsubaCalls)} calls vs ${fmtInt(m.schoolbookCallsEstimate)} schoolbook estimate).`,
        'ok'
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const runAddOrSub = (mode) => {
    refreshCounts();
    try {
      const engine = createEngine();
      const result =
        mode === 'add'
          ? engine.addStrings(operandAEl.value, operandBEl.value)
          : engine.subStrings(operandAEl.value, operandBEl.value);
      lastOutputValue = result;
      lastOpLabel = mode === 'add' ? 'A + B · addStrings' : 'A − B · subStrings';
      renderChunks(result);
      setStatus(
        `Computed ${mode === 'add' ? 'A + B' : 'A − B'} exactly (${fmtInt(result.replace(/^-/, '').length)} digits). Click "Multiply A × B" to refresh recursion metrics.`,
        'ok'
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const applyPreset = (preset) => {
    const allowNeg = allowNegativeEl.checked;
    switch (preset) {
      case '64':
        operandAEl.value = generateRandomIntegerString(64, allowNeg);
        operandBEl.value = generateRandomIntegerString(64, allowNeg);
        break;
      case '128':
        operandAEl.value = generateRandomIntegerString(128, allowNeg);
        operandBEl.value = generateRandomIntegerString(128, allowNeg);
        break;
      case '256':
        operandAEl.value = generateRandomIntegerString(256, allowNeg);
        operandBEl.value = generateRandomIntegerString(256, allowNeg);
        break;
      case '512':
        operandAEl.value = generateRandomIntegerString(512, allowNeg);
        operandBEl.value = generateRandomIntegerString(512, allowNeg);
        break;
      case '1024':
        operandAEl.value = generateRandomIntegerString(1024, allowNeg);
        operandBEl.value = generateRandomIntegerString(1024, allowNeg);
        break;
      case 'asymmetric':
        operandAEl.value = generateRandomIntegerString(200, false);
        operandBEl.value = generateRandomIntegerString(32, false);
        break;
      case 'negative':
        operandAEl.value = '-' + generateRandomIntegerString(128, false);
        operandBEl.value = generateRandomIntegerString(128, false);
        break;
      case 'zero':
        operandAEl.value = '0';
        operandBEl.value = generateRandomIntegerString(128, allowNeg);
        break;
      default:
        return;
    }
    runMultiply();
  };

  const runScalingSweep = () => {
    const sizes = [64, 128, 256, 512, 1024];
    const engine = createEngine();
    const rows = sizes.map((digits) => {
      const a = generateRandomIntegerString(digits, false);
      const b = generateRandomIntegerString(digits, false);
      engine.multiplyKaratsuba(a, b);
      const m = engine.getMetrics();
      const tr = document.createElement('tr');
      const cells = [
        `${digits} × ${digits}`,
        `D${m.maxDepth}`,
        fmtInt(m.schoolbookCallsEstimate),
        fmtInt(m.karatsubaCalls),
        `${m.callReductionRatio.toFixed(2)}×`,
        fmtInt(m.schoolbookOpsEstimate),
        fmtInt(m.karatsubaDigitMuls),
        `${m.digitMulSpeedup.toFixed(2)}×`,
        `${m.elapsedMs.toFixed(2)} ms`,
      ];
      cells.forEach((text, colIdx) => {
        const td = document.createElement('td');
        td.textContent = text;
        if (colIdx === 4 || colIdx === 7) {
          td.className = 'sweep-speedup';
        }
        tr.appendChild(td);
      });
      return tr;
    });
    sweepBodyEl.replaceChildren(...rows);
    setStatus(
      `Scaling sweep finished across ${sizes.join(', ')}-digit pairs (threshold = ${engine.baseCaseThreshold}).`,
      'ok'
    );
  };

  operandAEl.addEventListener('input', refreshCounts);
  operandBEl.addEventListener('input', refreshCounts);
  chunkSizeEl.addEventListener('change', () => renderChunks(lastOutputValue));
  thresholdEl.addEventListener('change', runMultiply);

  multiplyBtn.addEventListener('click', runMultiply);
  addBtn.addEventListener('click', () => runAddOrSub('add'));
  subBtn.addEventListener('click', () => runAddOrSub('sub'));
  random128Btn.addEventListener('click', () => applyPreset('128'));
  swapBtn.addEventListener('click', () => {
    const tmp = operandAEl.value;
    operandAEl.value = operandBEl.value;
    operandBEl.value = tmp;
    runMultiply();
  });
  clearBtn.addEventListener('click', () => {
    operandAEl.value = '0';
    operandBEl.value = '0';
    runMultiply();
  });
  copyResultBtn.addEventListener('click', async () => {
    const copied = await copyText(lastOutputValue);
    setStatus(
      copied
        ? `Copied ${fmtInt(lastOutputValue.replace(/^-/, '').length)}-digit output to clipboard.`
        : 'Clipboard access unavailable; select chunks directly to copy.',
      copied ? 'ok' : 'error'
    );
  });
  runSweepBtn.addEventListener('click', runScalingSweep);

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });

  // Seed initial 128-digit operands so the profiler dashboard renders rich telemetry immediately.
  operandAEl.value = generateRandomIntegerString(128, false);
  operandBEl.value = generateRandomIntegerString(128, false);
  runMultiply();
  runScalingSweep();
}

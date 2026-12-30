/**
 * TerraInitia // Nonprofit Impact
 * Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler
 *
 * Implements exact base-10 string-digit addition, subtraction, and recursive
 * Karatsuba multiplication for 1,000+ digit signed integers without relying
 * on native arbitrary-precision integer primitives.
 */

const INTEGER_PATTERN = /^[+-]?\d+$/;

export const DEFAULT_BASE_CASE_THRESHOLD = 16;
export const MIN_BASE_CASE_THRESHOLD = 4;
export const KARATSUBA_EXPONENT = Math.log(3) / Math.log(2);
export const DEFAULT_BENCHMARK_SIZES = Object.freeze([32, 64, 128, 256, 512, 1024]);

/**
 * Returns a monotonic millisecond timestamp with a safe non-browser fallback.
 * @returns {number}
 */
function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * Strips leading zeros from an unsigned ASCII digit string, keeping '0' for zero.
 * @param {string} digits
 * @returns {string}
 */
function stripLeadingZeros(digits) {
  let index = 0;
  const limit = digits.length - 1;
  while (index < limit && digits.charCodeAt(index) === 48) {
    index += 1;
  }
  return index === 0 ? digits : digits.slice(index);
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
 * Computes the exact node count of a 4-way divide-and-conquer schoolbook
 * recursion tree on operands of width `maxDigits` using the same split and
 * `baseCaseThreshold` stopping rule as Karatsuba.
 * @param {number} maxDigits
 * @param {number} threshold
 * @returns {number}
 */
function estimateSchoolbookCalls(maxDigits, threshold) {
  if (maxDigits <= threshold) return 1;
  const memo = new Map();
  const count = (size) => {
    if (size <= threshold) return 1;
    const cached = memo.get(size);
    if (cached !== undefined) return cached;
    const low = Math.floor(size / 2);
    const high = size - low;
    const total = 1 + 2 * count(high) + 2 * count(low);
    memo.set(size, total);
    return total;
  };
  return count(maxDigits);
}

/**
 * Builds a fresh baseline metrics snapshot.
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
    internalByDepth: [],
    baseByDepth: [],
    shortCircuited: false,
    sign: '0',
    lastOperation: 'idle',
  };
}

/**
 * Formats a normalized signed pair into canonical base-10 string form.
 * @param {boolean} negative
 * @param {string} digits
 * @returns {string}
 */
function formatSigned(negative, digits) {
  if (digits === '0') return '0';
  return negative ? '-' + digits : digits;
}

/**
 * Generates a random base-10 integer string with exactly `digits` digits.
 * Uses Math.random for fast deterministic-free UI presets and benchmark runs.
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
 * Splits a canonical signed integer string into right-aligned monospace chunks
 * (base 10^chunkSize) so every chunk carries an exact decimal place offset.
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
 * Arbitrary-precision base-10 string arithmetic & recursive Karatsuba engine.
 */
export class NonprofitImpactKaratsubaEngine {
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
      if (sum >= 10) {
        result[write] = sum - 10;
        carry = 1;
      } else {
        result[write] = sum;
        carry = 0;
      }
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
   * Subtracts unsigned digit string `b` from `a`, assuming `a >= b`.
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
    let write = a.length - 1;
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
      result[write] = diff;
      write -= 1;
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
   * Adds two signed base-10 integer strings without disturbing multiply metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const left = parseSignedInteger(a, 'a');
    const right = parseSignedInteger(b, 'b');

    if (left.negative === right.negative) {
      const sum = this._addUnsigned(left.digits, right.digits, false);
      return formatSigned(left.negative, sum);
    }

    const cmp = compareUnsigned(left.digits, right.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      return formatSigned(left.negative, this._subUnsigned(left.digits, right.digits, false));
    }
    return formatSigned(right.negative, this._subUnsigned(right.digits, left.digits, false));
  }

  /**
   * Subtracts signed base-10 integer string `b` from `a` without disturbing multiply metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const left = parseSignedInteger(a, 'a');
    const right = parseSignedInteger(b, 'b');
    const flippedNegative = right.digits === '0' ? false : !right.negative;

    if (left.negative === flippedNegative) {
      const sum = this._addUnsigned(left.digits, right.digits, false);
      return formatSigned(left.negative, sum);
    }

    const cmp = compareUnsigned(left.digits, right.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      return formatSigned(left.negative, this._subUnsigned(left.digits, right.digits, false));
    }
    return formatSigned(flippedNegative, this._subUnsigned(right.digits, left.digits, false));
  }

  /**
   * Records a recursive call at `depth` in the profiler arrays.
   * @param {number} depth
   * @param {boolean} isBaseCase
   */
  _recordCall(depth, isBaseCase) {
    const m = this._metrics;
    m.karatsubaCalls += 1;
    if (depth > m.maxDepth) {
      m.maxDepth = depth;
    }
    while (m.callsByDepth.length <= depth) {
      m.callsByDepth.push(0);
      m.internalByDepth.push(0);
      m.baseByDepth.push(0);
    }
    m.callsByDepth[depth] += 1;
    if (isBaseCase) {
      m.baseCaseCalls += 1;
      m.baseByDepth[depth] += 1;
    } else {
      m.internalCalls += 1;
      m.internalByDepth[depth] += 1;
    }
  }

  /**
   * Exact schoolbook multiplication for base-case unsigned digit strings.
   * Propagates carries on every row so accumulator slots never exceed 91.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  _schoolbookMultiplyUnsigned(a, b) {
    if (a === '0' || b === '0') {
      return '0';
    }
    const lenA = a.length;
    const lenB = b.length;
    const acc = new Uint8Array(lenA + lenB);

    for (let i = lenA - 1; i >= 0; i -= 1) {
      const da = a.charCodeAt(i) - 48;
      let carry = 0;
      for (let j = lenB - 1; j >= 0; j -= 1) {
        const db = b.charCodeAt(j) - 48;
        const pos = i + j + 1;
        const total = acc[pos] + da * db + carry;
        acc[pos] = total % 10;
        carry = (total / 10) | 0;
      }
      let carryPos = i;
      while (carry > 0) {
        const total = acc[carryPos] + carry;
        acc[carryPos] = total % 10;
        carry = (total / 10) | 0;
        carryPos -= 1;
      }
    }

    this._metrics.karatsubaDigitMuls += lenA * lenB;

    let start = 0;
    const last = acc.length - 1;
    while (start < last && acc[start] === 0) {
      start += 1;
    }
    const chars = new Array(acc.length - start);
    for (let i = start; i < acc.length; i += 1) {
      chars[i - start] = String(acc[i]);
    }
    return chars.join('');
  }

  /**
   * Recursively multiplies two normalized unsigned base-10 digit strings using
   * Karatsuba's three-subproblem identity:
   *   z2 = xH * yH
   *   z0 = xL * yL
   *   z1 = (xH + xL) * (yH + yL)
   *   product = z2 * 10^(2m) + (z1 - z2 - z0) * 10^m + z0
   * @param {string} x
   * @param {string} y
   * @param {number} depth
   * @returns {string}
   */
  _karatsubaUnsigned(x, y, depth) {
    if (x === '0' || y === '0') {
      this._recordCall(depth, true);
      return '0';
    }

    const lenX = x.length;
    const lenY = y.length;
    const maxLen = lenX > lenY ? lenX : lenY;
    if (lenX <= this.baseCaseThreshold || lenY <= this.baseCaseThreshold || maxLen <= 1) {
      this._recordCall(depth, true);
      return this._schoolbookMultiplyUnsigned(x, y);
    }

    this._recordCall(depth, false);

    const m = Math.floor(maxLen / 2);
    const splitX = lenX - m;
    const splitY = lenY - m;

    const xHigh = splitX > 0 ? stripLeadingZeros(x.slice(0, splitX)) : '0';
    const xLow = splitX > 0 ? stripLeadingZeros(x.slice(splitX)) : x;
    const yHigh = splitY > 0 ? stripLeadingZeros(y.slice(0, splitY)) : '0';
    const yLow = splitY > 0 ? stripLeadingZeros(y.slice(splitY)) : y;

    const z0 = this._karatsubaUnsigned(xLow, yLow, depth + 1);
    const z2 = this._karatsubaUnsigned(xHigh, yHigh, depth + 1);
    const sumX = this._addUnsigned(xHigh, xLow, true);
    const sumY = this._addUnsigned(yHigh, yLow, true);
    const z1 = this._karatsubaUnsigned(sumX, sumY, depth + 1);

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

    const highTerm = shiftLeft10(z2, 2 * m);
    const midTerm = shiftLeft10(cross, m);
    return this._addUnsigned(this._addUnsigned(highTerm, midTerm, true), z0, true);
  }

  /**
   * Multiplies two signed base-10 integer strings using recursive Karatsuba
   * multiplication and records detailed recursion & complexity telemetry.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplyKaratsuba(a, b) {
    const startMs = nowMs();
    const left = parseSignedInteger(a, 'a');
    const right = parseSignedInteger(b, 'b');

    const metrics = createEmptyMetrics(this.baseCaseThreshold);
    this._metrics = metrics;
    this._lastTopSplit = null;

    const lenA = left.digits.length;
    const lenB = right.digits.length;
    const maxDigits = lenA > lenB ? lenA : lenB;

    metrics.digitCountA = lenA;
    metrics.digitCountB = lenB;
    metrics.maxDigits = maxDigits;
    metrics.schoolbookOpsEstimate = lenA * lenB;
    metrics.schoolbookCallsEstimate = estimateSchoolbookCalls(maxDigits, this.baseCaseThreshold);
    metrics.theoreticalKaratsubaOps = Math.pow(maxDigits, KARATSUBA_EXPONENT);
    metrics.lastOperation = 'multiply';

    if (left.digits === '0' || right.digits === '0') {
      metrics.shortCircuited = true;
      metrics.productDigits = 1;
      metrics.sign = '0';
      metrics.elapsedMs = Math.max(0, nowMs() - startMs);
      return '0';
    }

    const negative = left.negative !== right.negative;
    const productDigits = this._karatsubaUnsigned(left.digits, right.digits, 0);
    const elapsedMs = Math.max(0, nowMs() - startMs);

    metrics.productDigits = productDigits.length;
    metrics.sign = negative ? '-' : '+';
    metrics.elapsedMs = elapsedMs;

    if (metrics.karatsubaDigitMuls > 0) {
      metrics.digitMulSpeedup = metrics.schoolbookOpsEstimate / metrics.karatsubaDigitMuls;
      metrics.digitMulSavingsPct =
        ((metrics.schoolbookOpsEstimate - metrics.karatsubaDigitMuls) /
          metrics.schoolbookOpsEstimate) *
        100;
    }
    if (metrics.karatsubaCalls > 0) {
      metrics.callReductionRatio = metrics.schoolbookCallsEstimate / metrics.karatsubaCalls;
      metrics.callSavingsPct =
        ((metrics.schoolbookCallsEstimate - metrics.karatsubaCalls) /
          metrics.schoolbookCallsEstimate) *
        100;
    }

    return formatSigned(negative, productDigits);
  }

  /**
   * Returns a defensive clone of the latest multiplication profiler metrics.
   */
  getMetrics() {
    const m = this._metrics;
    return {
      ...m,
      callsByDepth: m.callsByDepth.slice(),
      internalByDepth: m.internalByDepth.slice(),
      baseByDepth: m.baseByDepth.slice(),
    };
  }

  /**
   * Returns a defensive snapshot of the top-level Karatsuba split, or null
   * if no non-trivial recursive multiplication has occurred.
   */
  getLastSplit() {
    if (!this._lastTopSplit) return null;
    return { ...this._lastTopSplit };
  }
}

/**
 * Runs a fresh scaling sweep across operand widths without disturbing the
 * caller's active engine metrics.
 * @param {number[]} [sizes]
 * @param {number} [baseCaseThreshold]
 */
export function runScalingBenchmark(
  sizes = DEFAULT_BENCHMARK_SIZES,
  baseCaseThreshold = DEFAULT_BASE_CASE_THRESHOLD
) {
  const runner = new NonprofitImpactKaratsubaEngine({ baseCaseThreshold });
  return sizes.map((size) => {
    if (!Number.isInteger(size) || size < 1) {
      throw new RangeError(`Benchmark size must be a positive integer (received ${size}).`);
    }
    const a = generateRandomIntegerString(size, false);
    const b = generateRandomIntegerString(size, false);
    runner.multiplyKaratsuba(a, b);
    const m = runner.getMetrics();
    return {
      digits: size,
      karatsubaCalls: m.karatsubaCalls,
      schoolbookCallsEstimate: m.schoolbookCallsEstimate,
      karatsubaDigitMuls: m.karatsubaDigitMuls,
      schoolbookOpsEstimate: m.schoolbookOpsEstimate,
      digitMulSpeedup: m.digitMulSpeedup,
      callReductionRatio: m.callReductionRatio,
      maxDepth: m.maxDepth,
      elapsedMs: m.elapsedMs,
    };
  });
}

// ---------------------------------------------------------------------------
// Browser UI Controller
// ---------------------------------------------------------------------------

const PRESET_LABELS = new Map([
  ['64', 'Loaded 64-digit balanced grant ledger pair.'],
  ['256', 'Loaded 256-digit climate verification pair.'],
  ['512', 'Loaded 512-digit satellite checksum pair.'],
  ['1024', 'Loaded 1,024-digit arbitrary-precision benchmark pair.'],
  ['asymmetric', 'Loaded asymmetric 1,000-digit × 24-digit pair.'],
  ['negative', 'Loaded mixed-sign 160-digit × −144-digit pair.'],
  ['zero', 'Loaded zero short-circuit edge case.'],
]);

function formatInt(value) {
  return Math.round(value).toLocaleString('en-US');
}

function formatRatio(value) {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return `${value.toFixed(2)}×`;
}

function formatPct(value) {
  if (!Number.isFinite(value)) return '0.0%';
  const sign = value >= 0 ? '−' : '+';
  return `${sign}${Math.abs(value).toFixed(1)}%`;
}

function formatPreview(digits, head = 18, tail = 14) {
  if (digits.length <= head + tail + 3) return digits;
  return `${digits.slice(0, head)}…${digits.slice(-tail)} (${formatInt(digits.length)}d)`;
}

function countInputDigits(value) {
  const trimmed = value.trim();
  if (!INTEGER_PATTERN.test(trimmed)) return null;
  const unsigned =
    trimmed.charCodeAt(0) === 45 || trimmed.charCodeAt(0) === 43
      ? trimmed.slice(1)
      : trimmed;
  return stripLeadingZeros(unsigned).length;
}

function buildPresetPair(preset) {
  switch (preset) {
    case '64':
      return [generateRandomIntegerString(64), generateRandomIntegerString(64)];
    case '256':
      return [generateRandomIntegerString(256), generateRandomIntegerString(256)];
    case '512':
      return [generateRandomIntegerString(512), generateRandomIntegerString(512)];
    case '1024':
      return [generateRandomIntegerString(1024), generateRandomIntegerString(1024)];
    case 'asymmetric':
      return [generateRandomIntegerString(1000), generateRandomIntegerString(24)];
    case 'negative':
      return [generateRandomIntegerString(160), '-' + generateRandomIntegerString(144)];
    case 'zero':
      return ['0', generateRandomIntegerString(200)];
    default:
      return [generateRandomIntegerString(128), generateRandomIntegerString(128)];
  }
}

function initBrowserApp() {
  const operandA = document.getElementById('operand-a');
  const operandB = document.getElementById('operand-b');
  if (!operandA || !operandB) return;

  const digitsABadge = document.getElementById('digits-a-badge');
  const digitsBBadge = document.getElementById('digits-b-badge');
  const inputError = document.getElementById('input-error');
  const operationStatus = document.getElementById('operation-status');

  const generate128Btn = document.getElementById('generate-128-btn');
  const generateA128Btn = document.getElementById('generate-a-128-btn');
  const generateB128Btn = document.getElementById('generate-b-128-btn');
  const swapBtn = document.getElementById('swap-operands-btn');
  const clearBtn = document.getElementById('clear-operands-btn');
  const thresholdSelect = document.getElementById('threshold-select');
  const presetButtons = Array.from(document.querySelectorAll('[data-preset]'));

  const multiplyBtn = document.getElementById('multiply-btn');
  const addBtn = document.getElementById('add-btn');
  const subBtn = document.getElementById('sub-btn');

  const chunkSizeSelect = document.getElementById('chunk-size-select');
  const toggleViewBtn = document.getElementById('toggle-view-btn');
  const copyResultBtn = document.getElementById('copy-result-btn');

  const resultOpBadge = document.getElementById('result-op-badge');
  const resultSignBadge = document.getElementById('result-sign-badge');
  const resultDigitsBadge = document.getElementById('result-digits-badge');
  const resultChunks = document.getElementById('result-chunks');
  const resultRaw = document.getElementById('result-raw');

  const heroThresholdPill = document.getElementById('hero-threshold-pill');
  const heroExponentPill = document.getElementById('hero-exponent-pill');
  const heroSpeedupPill = document.getElementById('hero-speedup-pill');
  const heroDepthPill = document.getElementById('hero-depth-pill');

  const metricKaratsubaCalls = document.getElementById('metric-karatsuba-calls');
  const metricSchoolbookCalls = document.getElementById('metric-schoolbook-calls');
  const metricCallRatio = document.getElementById('metric-call-ratio');
  const metricCallSavings = document.getElementById('metric-call-savings');
  const metricKaratsubaMuls = document.getElementById('metric-karatsuba-muls');
  const metricSchoolbookMuls = document.getElementById('metric-schoolbook-muls');
  const metricMulSpeedup = document.getElementById('metric-mul-speedup');
  const metricMulSavings = document.getElementById('metric-mul-savings');
  const metricMaxDepth = document.getElementById('metric-max-depth');
  const metricInternalCalls = document.getElementById('metric-internal-calls');
  const metricBaseCases = document.getElementById('metric-base-cases');
  const metricAddSubOps = document.getElementById('metric-addsub-ops');
  const metricElapsed = document.getElementById('metric-elapsed');
  const metricExponent = document.getElementById('metric-exponent');
  const metricTheoreticalOps = document.getElementById('metric-theoretical-ops');
  const metricProductDigits = document.getElementById('metric-product-digits');

  const meterSchoolbookMuls = document.getElementById('meter-schoolbook-muls');
  const meterKaratsubaMuls = document.getElementById('meter-karatsuba-muls');
  const meterMulsCaption = document.getElementById('meter-muls-caption');
  const meterSchoolbookCalls = document.getElementById('meter-schoolbook-calls');
  const meterKaratsubaCalls = document.getElementById('meter-karatsuba-calls');
  const meterCallsCaption = document.getElementById('meter-calls-caption');

  const depthBadgesList = document.getElementById('depth-badges-list');
  const splitPanelBody = document.getElementById('split-panel-body');

  const sweepBtn = document.getElementById('sweep-btn');
  const sweepTbody = document.getElementById('sweep-tbody');
  const sweepStatus = document.getElementById('sweep-status');

  let engine = new NonprofitImpactKaratsubaEngine({
    baseCaseThreshold: Number(thresholdSelect?.value) || DEFAULT_BASE_CASE_THRESHOLD,
  });
  let lastResult = '0';
  let lastOpLabel = 'A × B';
  let showRaw = false;

  const setError = (message) => {
    if (inputError) {
      inputError.textContent = message;
    }
  };

  const setStatus = (message) => {
    if (operationStatus) {
      operationStatus.textContent = message;
    }
  };

  const updateDigitBadges = () => {
    const countA = countInputDigits(operandA.value);
    const countB = countInputDigits(operandB.value);
    if (digitsABadge) {
      digitsABadge.textContent = countA === null ? 'Invalid' : `${formatInt(countA)} digits`;
      digitsABadge.classList.toggle('is-invalid', countA === null);
    }
    if (digitsBBadge) {
      digitsBBadge.textContent = countB === null ? 'Invalid' : `${formatInt(countB)} digits`;
      digitsBBadge.classList.toggle('is-invalid', countB === null);
    }
  };

  const renderOutput = () => {
    const chunkSize = Number(chunkSizeSelect?.value) || 8;
    const chunked = formatDigitChunks(lastResult, chunkSize);

    if (resultOpBadge) resultOpBadge.textContent = lastOpLabel;
    if (resultSignBadge) {
      resultSignBadge.textContent =
        chunked.sign === '-' ? 'Negative (−)' : chunked.sign === '+' ? 'Positive (+)' : 'Zero (0)';
      resultSignBadge.classList.remove('is-negative', 'is-positive', 'is-zero');
      resultSignBadge.classList.add(
        chunked.sign === '-' ? 'is-negative' : chunked.sign === '+' ? 'is-positive' : 'is-zero'
      );
    }
    if (resultDigitsBadge) {
      resultDigitsBadge.textContent = `${formatInt(chunked.digitCount)} digits`;
    }

    if (resultRaw) {
      resultRaw.value = lastResult;
      resultRaw.hidden = !showRaw;
    }
    if (resultChunks) {
      resultChunks.hidden = showRaw;
      const nodes = [];
      if (chunked.sign === '-') {
        const signTile = document.createElement('div');
        signTile.className = 'chunk-tile is-sign';
        const signVal = document.createElement('span');
        signVal.className = 'chunk-value';
        signVal.textContent = '−';
        const signMeta = document.createElement('span');
        signMeta.className = 'chunk-offset';
        signMeta.textContent = 'SIGN';
        signTile.append(signVal, signMeta);
        nodes.push(signTile);
      }

      for (const chunk of chunked.chunks) {
        const tile = document.createElement('div');
        tile.className = 'chunk-tile';
        tile.title = `Chunk #${chunk.index + 1} · place value ×10^${chunk.offset}`;
        const valueEl = document.createElement('span');
        valueEl.className = 'chunk-value';
        valueEl.textContent = chunk.value;
        const offsetEl = document.createElement('span');
        offsetEl.className = 'chunk-offset';
        offsetEl.textContent = chunk.offset === 0 ? '×10⁰' : `×10^${chunk.offset}`;
        tile.append(valueEl, offsetEl);
        nodes.push(tile);
      }
      resultChunks.replaceChildren(...nodes);
    }

    if (toggleViewBtn) {
      toggleViewBtn.textContent = showRaw ? 'Chunked View' : 'Raw View';
      toggleViewBtn.setAttribute('aria-pressed', String(showRaw));
    }
  };

  const renderDepthBadges = (metrics) => {
    if (!depthBadgesList) return;
    if (metrics.callsByDepth.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-note';
      empty.textContent = metrics.shortCircuited
        ? 'Short-circuited on zero operand — 0 recursive calls needed.'
        : 'Run a multiplication to inspect recursion call distribution by depth.';
      depthBadgesList.replaceChildren(empty);
      return;
    }

    const peak = Math.max(1, ...metrics.callsByDepth);
    const items = metrics.callsByDepth.map((count, depth) => {
      const internal = metrics.internalByDepth[depth] ?? 0;
      const base = metrics.baseByDepth[depth] ?? 0;
      const pct = Math.max(2, (count / peak) * 100);
      const row = document.createElement('div');
      row.className = 'depth-row';

      const badge = document.createElement('span');
      badge.className = `depth-badge depth-tier-${Math.min(4, depth % 5)}`;
      badge.textContent = `D${depth}`;

      const track = document.createElement('div');
      track.className = 'depth-track';
      const bar = document.createElement('div');
      bar.className = `depth-bar depth-tier-${Math.min(4, depth % 5)}`;
      bar.style.width = `${pct.toFixed(1)}%`;
      track.append(bar);

      const meta = document.createElement('span');
      meta.className = 'depth-meta';
      meta.textContent = `${formatInt(count)} (${formatInt(internal)} int · ${formatInt(base)} base)`;

      row.append(badge, track, meta);
      return row;
    });

    depthBadgesList.replaceChildren(...items);
  };

  const renderSplit = (split) => {
    if (!splitPanelBody) return;
    if (!split) {
      const note = document.createElement('p');
      note.className = 'empty-note';
      note.textContent =
        'Top-level decomposition appears whenever both operands exceed the base-case threshold.';
      splitPanelBody.replaceChildren(note);
      return;
    }

    const entries = [
      ['Split point m', `10^${formatInt(split.splitIndex)}`],
      ['xHigh / xLow', `${formatPreview(split.xHigh)}  |  ${formatPreview(split.xLow)}`],
      ['yHigh / yLow', `${formatPreview(split.yHigh)}  |  ${formatPreview(split.yLow)}`],
      ['z₂ = xH × yH', formatPreview(split.z2)],
      ['z₀ = xL × yL', formatPreview(split.z0)],
      ['z₁ = (xH+xL)(yH+yL)', formatPreview(split.z1)],
      ['cross = z₁ − z₂ − z₀', formatPreview(split.cross)],
    ];

    const grid = document.createElement('div');
    grid.className = 'split-grid';
    for (const [label, value] of entries) {
      const card = document.createElement('div');
      card.className = 'split-item';
      const dt = document.createElement('span');
      dt.className = 'split-label';
      dt.textContent = label;
      const dd = document.createElement('code');
      dd.className = 'split-value';
      dd.textContent = value;
      card.append(dt, dd);
      grid.append(card);
    }
    splitPanelBody.replaceChildren(grid);
  };

  const renderMetrics = (metrics, split) => {
    if (heroThresholdPill) {
      heroThresholdPill.textContent = `Base ≤ ${metrics.baseCaseThreshold} digits`;
    }
    if (heroExponentPill) {
      heroExponentPill.textContent = `log₂3 ≈ ${metrics.exponent.toFixed(4)}`;
    }
    if (heroSpeedupPill) {
      heroSpeedupPill.textContent = metrics.shortCircuited
        ? 'Short-circuit (0 muls)'
        : `${formatRatio(metrics.digitMulSpeedup)} mul speedup`;
    }
    if (heroDepthPill) {
      heroDepthPill.textContent = `Depth ${metrics.maxDepth}`;
    }

    if (metricKaratsubaCalls) metricKaratsubaCalls.textContent = formatInt(metrics.karatsubaCalls);
    if (metricSchoolbookCalls) {
      metricSchoolbookCalls.textContent = formatInt(metrics.schoolbookCallsEstimate);
    }
    if (metricCallRatio) metricCallRatio.textContent = formatRatio(metrics.callReductionRatio);
    if (metricCallSavings) {
      metricCallSavings.textContent = metrics.shortCircuited
        ? 'Short-circuited'
        : `${formatPct(metrics.callSavingsPct)} calls`;
    }

    if (metricKaratsubaMuls) metricKaratsubaMuls.textContent = formatInt(metrics.karatsubaDigitMuls);
    if (metricSchoolbookMuls) {
      metricSchoolbookMuls.textContent = formatInt(metrics.schoolbookOpsEstimate);
    }
    if (metricMulSpeedup) metricMulSpeedup.textContent = formatRatio(metrics.digitMulSpeedup);
    if (metricMulSavings) {
      metricMulSavings.textContent = metrics.shortCircuited
        ? 'Short-circuited'
        : `${formatPct(metrics.digitMulSavingsPct)} digit muls`;
    }

    if (metricMaxDepth) metricMaxDepth.textContent = `D${metrics.maxDepth}`;
    if (metricInternalCalls) metricInternalCalls.textContent = formatInt(metrics.internalCalls);
    if (metricBaseCases) metricBaseCases.textContent = formatInt(metrics.baseCaseCalls);
    if (metricAddSubOps) metricAddSubOps.textContent = formatInt(metrics.digitAddSubOps);
    if (metricElapsed) metricElapsed.textContent = `${metrics.elapsedMs.toFixed(2)} ms`;
    if (metricExponent) metricExponent.textContent = metrics.exponent.toFixed(4);
    if (metricTheoreticalOps) {
      metricTheoreticalOps.textContent = formatInt(metrics.theoreticalKaratsubaOps);
    }
    if (metricProductDigits) metricProductDigits.textContent = formatInt(metrics.productDigits);

    const mulMax = Math.max(1, metrics.schoolbookOpsEstimate, metrics.karatsubaDigitMuls);
    const schoolMulPct = (metrics.schoolbookOpsEstimate / mulMax) * 100;
    const karaMulPct = (metrics.karatsubaDigitMuls / mulMax) * 100;
    if (meterSchoolbookMuls) meterSchoolbookMuls.style.width = `${schoolMulPct.toFixed(1)}%`;
    if (meterKaratsubaMuls) {
      meterKaratsubaMuls.style.width = `${(metrics.karatsubaDigitMuls > 0 ? Math.max(2, karaMulPct) : 0).toFixed(1)}%`;
    }
    if (meterMulsCaption) {
      meterMulsCaption.textContent = metrics.shortCircuited
        ? 'Zero operand skipped all base-case multiplications.'
        : `${formatInt(metrics.karatsubaDigitMuls)} Karatsuba vs ${formatInt(metrics.schoolbookOpsEstimate)} Schoolbook digit products`;
    }

    const callMax = Math.max(1, metrics.schoolbookCallsEstimate, metrics.karatsubaCalls);
    const schoolCallPct = (metrics.schoolbookCallsEstimate / callMax) * 100;
    const karaCallPct = (metrics.karatsubaCalls / callMax) * 100;
    if (meterSchoolbookCalls) meterSchoolbookCalls.style.width = `${schoolCallPct.toFixed(1)}%`;
    if (meterKaratsubaCalls) {
      meterKaratsubaCalls.style.width = `${(metrics.karatsubaCalls > 0 ? Math.max(2, karaCallPct) : 0).toFixed(1)}%`;
    }
    if (meterCallsCaption) {
      meterCallsCaption.textContent = metrics.shortCircuited
        ? 'Zero operand exited before recursive splitting.'
        : `${formatInt(metrics.karatsubaCalls)} Karatsuba vs ${formatInt(metrics.schoolbookCallsEstimate)} 4-way recursive sub-calls`;
    }

    renderDepthBadges(metrics);
    renderSplit(split);
  };

  const syncThreshold = () => {
    const threshold = Number(thresholdSelect?.value) || DEFAULT_BASE_CASE_THRESHOLD;
    if (engine.baseCaseThreshold !== threshold) {
      engine = new NonprofitImpactKaratsubaEngine({ baseCaseThreshold: threshold });
    }
  };

  const runMultiply = () => {
    setError('');
    syncThreshold();
    try {
      lastResult = engine.multiplyKaratsuba(operandA.value, operandB.value);
      lastOpLabel = 'A × B';
      const metrics = engine.getMetrics();
      renderOutput();
      renderMetrics(metrics, engine.getLastSplit());
      setStatus(
        `Multiplied ${formatInt(metrics.digitCountA)}d × ${formatInt(metrics.digitCountB)}d → ${formatInt(metrics.productDigits)}d in ${metrics.elapsedMs.toFixed(2)} ms.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid integer input.');
    }
  };

  const runAddOrSub = (mode) => {
    setError('');
    syncThreshold();
    try {
      lastResult =
        mode === 'add'
          ? engine.addStrings(operandA.value, operandB.value)
          : engine.subStrings(operandA.value, operandB.value);
      lastOpLabel = mode === 'add' ? 'A + B' : 'A − B';
      renderOutput();
      setStatus(
        `Computed exact ${lastOpLabel} (${formatInt(countInputDigits(lastResult) ?? 0)} digits). Previous multiply benchmark preserved.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid integer input.');
    }
  };

  const executeSweep = () => {
    if (!sweepTbody) return;
    const threshold = Number(thresholdSelect?.value) || DEFAULT_BASE_CASE_THRESHOLD;
    if (sweepStatus) {
      sweepStatus.textContent = `Running scaling sweep (base ≤ ${threshold})…`;
    }
    const rows = runScalingBenchmark(DEFAULT_BENCHMARK_SIZES, threshold);
    const trNodes = rows.map((entry) => {
      const tr = document.createElement('tr');
      const cells = [
        `${formatInt(entry.digits)}d`,
        formatInt(entry.schoolbookCallsEstimate),
        formatInt(entry.karatsubaCalls),
        formatRatio(entry.callReductionRatio),
        formatInt(entry.schoolbookOpsEstimate),
        formatInt(entry.karatsubaDigitMuls),
        formatRatio(entry.digitMulSpeedup),
        `D${entry.maxDepth}`,
        `${entry.elapsedMs.toFixed(2)} ms`,
      ];
      cells.forEach((text, index) => {
        const td = document.createElement('td');
        td.textContent = text;
        if (index === 3 || index === 6) {
          td.className = 'is-accent';
        }
        tr.append(td);
      });
      return tr;
    });
    sweepTbody.replaceChildren(...trNodes);
    if (sweepStatus) {
      const peak = rows[rows.length - 1];
      sweepStatus.textContent = `Completed 32d–${formatInt(peak.digits)}d sweep · ${formatRatio(peak.digitMulSpeedup)} digit-mul speedup at ${formatInt(peak.digits)} digits.`;
    }
  };

  operandA.addEventListener('input', updateDigitBadges);
  operandB.addEventListener('input', updateDigitBadges);

  generate128Btn?.addEventListener('click', () => {
    operandA.value = generateRandomIntegerString(128, false);
    operandB.value = generateRandomIntegerString(128, false);
    updateDigitBadges();
    setStatus('Generated random 128-digit operand pair.');
    runMultiply();
  });

  generateA128Btn?.addEventListener('click', () => {
    operandA.value = generateRandomIntegerString(128, false);
    updateDigitBadges();
    setStatus('Generated random 128-digit Operand A.');
  });

  generateB128Btn?.addEventListener('click', () => {
    operandB.value = generateRandomIntegerString(128, false);
    updateDigitBadges();
    setStatus('Generated random 128-digit Operand B.');
  });

  swapBtn?.addEventListener('click', () => {
    const tmp = operandA.value;
    operandA.value = operandB.value;
    operandB.value = tmp;
    updateDigitBadges();
    setStatus('Swapped Operand A and Operand B.');
  });

  clearBtn?.addEventListener('click', () => {
    operandA.value = '0';
    operandB.value = '0';
    updateDigitBadges();
    setError('');
    setStatus('Reset operands to 0.');
  });

  for (const button of presetButtons) {
    button.addEventListener('click', () => {
      const preset = button.getAttribute('data-preset') || '128';
      const [nextA, nextB] = buildPresetPair(preset);
      operandA.value = nextA;
      operandB.value = nextB;
      updateDigitBadges();
      setStatus(PRESET_LABELS.get(preset) || 'Loaded preset pair.');
      runMultiply();
    });
  }

  thresholdSelect?.addEventListener('change', () => {
    runMultiply();
  });

  multiplyBtn?.addEventListener('click', runMultiply);
  addBtn?.addEventListener('click', () => runAddOrSub('add'));
  subBtn?.addEventListener('click', () => runAddOrSub('sub'));

  chunkSizeSelect?.addEventListener('change', renderOutput);

  toggleViewBtn?.addEventListener('click', () => {
    showRaw = !showRaw;
    renderOutput();
  });

  copyResultBtn?.addEventListener('click', async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(lastResult);
        setStatus(`Copied ${formatInt(lastResult.length)}-character canonical result to clipboard.`);
      } else {
        setStatus('Clipboard API unavailable — switch to Raw View to copy manually.');
      }
    } catch {
      setStatus('Clipboard permission denied — switch to Raw View to copy manually.');
    }
  });

  sweepBtn?.addEventListener('click', executeSweep);

  // Initial seed: 128-digit pair so the engine and profiler render live on first paint.
  operandA.value = generateRandomIntegerString(128, false);
  operandB.value = generateRandomIntegerString(128, false);
  updateDigitBadges();
  runMultiply();
  executeSweep();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrowserApp, { once: true });
  } else {
    initBrowserApp();
  }
}

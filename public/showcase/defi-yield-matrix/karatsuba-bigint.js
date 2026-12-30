/**
 * YIELD MATRIX // Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler
 * Isolated Showcase Module for CAREERFORGE (Issue #8009)
 *
 * Implements signed decimal string arithmetic and recursive Karatsuba multiplication
 * with zero native arbitrary-precision language primitives, plus schoolbook O(n^2)
 * vs Karatsuba O(n^1.585) sub-call and elementary operation profiling.
 */

const LOG2_3 = Math.log2(3);
const MAX_TRACE_ENTRIES = 28;
const SCHOOLBOOK_CROSSCHECK_MAX_OPS = 4_000_000;
const INITIAL_RENDER_CHUNKS = 96;
const DEFAULT_CHUNK_SIZE = 8;
const DEFAULT_RANDOM_DIGITS = 128;

const PRESET_SCENARIOS = {
  balanced200: {
    label: '200-Digit Liquidity Product',
    a: buildDeterministicPreset(200, 1337),
    b: buildDeterministicPreset(200, 8009),
  },
  stress1024: {
    label: '1,024-Digit Ray Stress Test',
    a: buildDeterministicPreset(1024, 2026),
    b: buildDeterministicPreset(1024, 9001),
  },
  asymmetric: {
    label: 'Asymmetric Wei x Fee Multiplier',
    a: buildDeterministicPreset(180, 4242),
    b: '314159265359',
  },
  negativeDelta: {
    label: 'Negative Delta Rebalance',
    a: `-${buildDeterministicPreset(144, 7717)}`,
    b: buildDeterministicPreset(128, 5501),
  },
  zeroGuard: {
    label: 'Zero Short-Circuit Guard',
    a: '0',
    b: buildDeterministicPreset(160, 1009),
  },
};

function buildDeterministicPreset(length, seed) {
  let state = seed >>> 0;
  const digits = new Array(length);
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const digit = i === 0 ? 1 + (state % 9) : state % 10;
    digits[i] = String(digit);
  }
  return digits.join('');
}

function getNowMs() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function getRandomDigit(min, max) {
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

function previewDigits(value, edge = 6) {
  if (value.length <= edge * 2 + 2) return value;
  return `${value.slice(0, edge)}..${value.slice(-edge)}`;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatInt(n) {
  return Math.round(n).toLocaleString('en-US');
}

function formatRatio(n) {
  if (!Number.isFinite(n)) return '0.00x';
  return `${n.toFixed(n >= 10 ? 1 : 2)}x`;
}

export class DefiYieldMatrixKaratsubaEngine {
  /**
   * @param {{ threshold?: number }} [options]
   */
  constructor(options = {}) {
    const threshold = options.threshold ?? 16;
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError('Karatsuba threshold must be a positive integer.');
    }
    this.threshold = threshold;
    // Strict termination proof: for maxLen n >= 4 with m = floor(n / 2) >= 2,
    // hi + lo <= (10^(n-m) - 1) + (10^m - 1) < 2 * 10^(n-m) <= 10^(n-1),
    // so every recursive branch strictly shrinks digit length.
    this._effectiveThreshold = Math.max(threshold, 3);
    this._fourWayMemo = new Map();
    this._metrics = this._createEmptyMetrics(0, 0);
  }

  /**
   * Updates the schoolbook base-case recursion threshold.
   * @param {number} threshold
   */
  setThreshold(threshold) {
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError('Karatsuba threshold must be a positive integer.');
    }
    this.threshold = threshold;
    this._effectiveThreshold = Math.max(threshold, 3);
  }

  _createEmptyMetrics(lenA, lenB) {
    return {
      karatsubaCalls: 0,
      recursiveSplits: 0,
      baseCaseCalls: 0,
      shortCircuitCalls: 0,
      addSubCalls: 0,
      maxDepth: 0,
      depthHistogram: {},
      karatsubaOps: 0,
      schoolbookOps: lenA * lenB,
      fourWayCalls: 0,
      fourWayLeafCalls: 0,
      fourWayMaxDepth: 0,
      speedupFactor: 1,
      subCallReductionFactor: 1,
      theoreticalExponent: LOG2_3,
      theoreticalSpeedup: 1,
      elapsedMs: 0,
      schoolbookElapsedMs: null,
      operandALength: lenA,
      operandBLength: lenB,
      productLength: 0,
      sign: '0',
      threshold: this.threshold,
      effectiveThreshold: this._effectiveThreshold,
      zeroShortCircuit: false,
      asymmetricOperands: false,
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

  _parseSigned(raw, label = 'value') {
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
    const out = [];

    while (i >= 0 || j >= 0 || carry > 0) {
      const da = i >= 0 ? a.charCodeAt(i) - 48 : 0;
      const db = j >= 0 ? b.charCodeAt(j) - 48 : 0;
      const sum = da + db + carry;
      if (sum >= 10) {
        out.push(String(sum - 10));
        carry = 1;
      } else {
        out.push(String(sum));
        carry = 0;
      }
      i -= 1;
      j -= 1;
    }

    return this._stripLeadingZeros(out.reverse().join(''));
  }

  /**
   * Subtracts unsigned decimal strings assuming a >= b.
   */
  _subUnsigned(a, b) {
    let i = a.length - 1;
    let j = b.length - 1;
    let borrow = 0;
    const out = [];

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
      out.push(String(diff));
      i -= 1;
      j -= 1;
    }

    if (borrow !== 0) {
      throw new Error('Internal invariant violation: unsigned subtraction underflow.');
    }

    return this._stripLeadingZeros(out.reverse().join(''));
  }

  _shiftLeftDigits(digits, zeros) {
    if (digits === '0' || zeros <= 0) return digits;
    return `${digits}${'0'.repeat(zeros)}`;
  }

  _splitAt(digits, m) {
    if (digits.length <= m) {
      return { hi: '0', lo: this._stripLeadingZeros(digits) };
    }
    const splitIndex = digits.length - m;
    return {
      hi: this._stripLeadingZeros(digits.slice(0, splitIndex)),
      lo: this._stripLeadingZeros(digits.slice(splitIndex)),
    };
  }

  _schoolbookUnsigned(a, b) {
    if (a === '0' || b === '0') return '0';
    const n = a.length;
    const m = b.length;
    const result = new Uint32Array(n + m);

    for (let i = n - 1; i >= 0; i -= 1) {
      const da = a.charCodeAt(i) - 48;
      if (da === 0) continue;
      for (let j = m - 1; j >= 0; j -= 1) {
        const db = b.charCodeAt(j) - 48;
        result[i + j + 1] += da * db;
      }
    }

    let carry = 0;
    for (let k = result.length - 1; k >= 0; k -= 1) {
      const total = result[k] + carry;
      result[k] = total % 10;
      carry = Math.floor(total / 10);
    }

    let start = 0;
    while (start < result.length - 1 && result[start] === 0) {
      start += 1;
    }

    const chars = new Array(result.length - start);
    for (let idx = start; idx < result.length; idx += 1) {
      chars[idx - start] = String(result[idx]);
    }
    return chars.join('');
  }

  _estimateFourWay(lenA, lenB) {
    if (lenA === 0 || lenB === 0) {
      return { calls: 0, leaves: 0, maxDepth: 0 };
    }
    const maxLen = Math.max(lenA, lenB);
    if (maxLen <= this._effectiveThreshold) {
      return { calls: 1, leaves: 1, maxDepth: 0 };
    }

    const memoKey = `${lenA}:${lenB}:${this._effectiveThreshold}`;
    const cached = this._fourWayMemo.get(memoKey);
    if (cached) return cached;

    const m = Math.floor(maxLen / 2);
    const aLo = Math.min(lenA, m);
    const aHi = Math.max(0, lenA - m);
    const bLo = Math.min(lenB, m);
    const bHi = Math.max(0, lenB - m);

    const children = [
      this._estimateFourWay(aHi, bHi),
      this._estimateFourWay(aHi, bLo),
      this._estimateFourWay(aLo, bHi),
      this._estimateFourWay(aLo, bLo),
    ];

    let calls = 1;
    let leaves = 0;
    let maxDepth = 0;
    for (const child of children) {
      calls += child.calls;
      leaves += child.leaves;
      if (child.calls > 0 && child.maxDepth + 1 > maxDepth) {
        maxDepth = child.maxDepth + 1;
      }
    }

    const summary = { calls, leaves, maxDepth };
    this._fourWayMemo.set(memoKey, summary);
    return summary;
  }

  _recordVisit(depth, kind, branch, a, b, splitAt = 0) {
    this._metrics.karatsubaCalls += 1;
    if (depth > this._metrics.maxDepth) {
      this._metrics.maxDepth = depth;
    }
    const depthKey = String(depth);
    this._metrics.depthHistogram[depthKey] = (this._metrics.depthHistogram[depthKey] ?? 0) + 1;

    if (this._metrics.callTrace.length < MAX_TRACE_ENTRIES) {
      this._metrics.callTrace.push({
        depth,
        branch,
        kind,
        lenA: a.length,
        lenB: b.length,
        splitAt,
        previewA: previewDigits(a),
        previewB: previewDigits(b),
      });
    }
  }

  _karatsubaRecursive(a, b, depth, branch) {
    const cleanA = this._stripLeadingZeros(a);
    const cleanB = this._stripLeadingZeros(b);

    if (cleanA === '0' || cleanB === '0') {
      this._metrics.shortCircuitCalls += 1;
      this._recordVisit(depth, 'zero', branch, cleanA, cleanB, 0);
      return '0';
    }

    const maxLen = Math.max(cleanA.length, cleanB.length);
    if (maxLen <= this._effectiveThreshold) {
      this._metrics.baseCaseCalls += 1;
      this._metrics.karatsubaOps += cleanA.length * cleanB.length;
      this._recordVisit(depth, 'base', branch, cleanA, cleanB, 0);
      return this._schoolbookUnsigned(cleanA, cleanB);
    }

    const m = Math.floor(maxLen / 2);
    this._metrics.recursiveSplits += 1;
    this._recordVisit(depth, 'split', branch, cleanA, cleanB, m);

    const { hi: aHi, lo: aLo } = this._splitAt(cleanA, m);
    const { hi: bHi, lo: bLo } = this._splitAt(cleanB, m);

    const z0 = this._karatsubaRecursive(aLo, bLo, depth + 1, 'z0');
    const z2 = this._karatsubaRecursive(aHi, bHi, depth + 1, 'z2');

    const sumA = this._addUnsigned(aHi, aLo);
    const sumB = this._addUnsigned(bHi, bLo);
    this._metrics.addSubCalls += 2;

    const z1Raw = this._karatsubaRecursive(sumA, sumB, depth + 1, 'z1');
    const z2PlusZ0 = this._addUnsigned(z2, z0);
    const z1 = this._subUnsigned(z1Raw, z2PlusZ0);
    this._metrics.addSubCalls += 2;

    const highTerm = this._shiftLeftDigits(z2, m * 2);
    const midTerm = this._shiftLeftDigits(z1, m);
    const combined = this._addUnsigned(highTerm, midTerm);
    const total = this._addUnsigned(combined, z0);
    this._metrics.addSubCalls += 2;

    return total;
  }

  /**
   * Adds two signed arbitrary-precision decimal integer strings.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const x = this._parseSigned(a, 'Operand A');
    const y = this._parseSigned(b, 'Operand B');

    if (x.negative === y.negative) {
      const magnitude = this._addUnsigned(x.digits, y.digits);
      if (magnitude === '0') return '0';
      return x.negative ? `-${magnitude}` : magnitude;
    }

    const cmp = this._compareUnsigned(x.digits, y.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const magnitude = this._subUnsigned(x.digits, y.digits);
      return x.negative ? `-${magnitude}` : magnitude;
    }
    const magnitude = this._subUnsigned(y.digits, x.digits);
    return y.negative ? `-${magnitude}` : magnitude;
  }

  /**
   * Subtracts signed decimal integer string b from a (a - b).
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const x = this._parseSigned(a, 'Operand A');
    const y = this._parseSigned(b, 'Operand B');
    const negatedB = y.digits === '0' ? '0' : (y.negative ? y.digits : `-${y.digits}`);
    const formattedA = x.digits === '0' ? '0' : (x.negative ? `-${x.digits}` : x.digits);
    return this.addStrings(formattedA, negatedB);
  }

  /**
   * Multiplies two signed arbitrary-precision integer strings using schoolbook O(n*m).
   * Does not overwrite the latest Karatsuba profiling metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplySchoolbook(a, b) {
    const x = this._parseSigned(a, 'Operand A');
    const y = this._parseSigned(b, 'Operand B');
    if (x.digits === '0' || y.digits === '0') return '0';
    const magnitude = this._schoolbookUnsigned(x.digits, y.digits);
    return x.negative !== y.negative ? `-${magnitude}` : magnitude;
  }

  /**
   * Multiplies two signed arbitrary-precision integer strings using recursive Karatsuba
   * and captures step-profiler telemetry retrievable via getMetrics().
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplyKaratsuba(a, b) {
    const x = this._parseSigned(a, 'Operand A');
    const y = this._parseSigned(b, 'Operand B');

    const lenA = x.digits === '0' ? 1 : x.digits.length;
    const lenB = y.digits === '0' ? 1 : y.digits.length;
    const maxLen = Math.max(lenA, lenB);
    const minLen = Math.min(lenA, lenB);

    this._metrics = this._createEmptyMetrics(lenA, lenB);
    this._metrics.asymmetricOperands = maxLen >= 32 && maxLen >= minLen * 4;

    if (x.digits === '0' || y.digits === '0') {
      this._metrics.schoolbookOps = 0;
      this._metrics.productLength = 1;
      this._metrics.sign = '0';
      this._metrics.zeroShortCircuit = true;
      return '0';
    }

    const startMs = getNowMs();
    const unsignedProduct = this._karatsubaRecursive(x.digits, y.digits, 0, 'root');
    const elapsedMs = Math.max(0, getNowMs() - startMs);

    const negative = x.negative !== y.negative && unsignedProduct !== '0';
    const signedProduct = negative ? `-${unsignedProduct}` : unsignedProduct;

    const fourWay = this._estimateFourWay(lenA, lenB);
    this._metrics.elapsedMs = elapsedMs;
    this._metrics.fourWayCalls = fourWay.calls;
    this._metrics.fourWayLeafCalls = fourWay.leaves;
    this._metrics.fourWayMaxDepth = fourWay.maxDepth;
    this._metrics.productLength = unsignedProduct.length;
    this._metrics.sign = unsignedProduct === '0' ? '0' : (negative ? '-' : '+');

    this._metrics.speedupFactor = this._metrics.karatsubaOps > 0
      ? this._metrics.schoolbookOps / this._metrics.karatsubaOps
      : 1;
    this._metrics.subCallReductionFactor = this._metrics.karatsubaCalls > 0
      ? this._metrics.fourWayCalls / this._metrics.karatsubaCalls
      : 1;
    this._metrics.theoreticalSpeedup = Math.pow(maxLen, 2 - LOG2_3);

    return signedProduct;
  }

  /**
   * Returns a defensive copy of the most recent Karatsuba profiling metrics.
   */
  getMetrics() {
    return {
      ...this._metrics,
      depthHistogram: { ...this._metrics.depthHistogram },
      callTrace: this._metrics.callTrace.map((entry) => ({ ...entry })),
    };
  }

  /**
   * Generates a uniformly distributed random decimal integer string with exact digit count.
   * @param {number} [digitCount=128]
   * @param {{ allowNegative?: boolean }} [options]
   * @returns {string}
   */
  generateRandomInteger(digitCount = DEFAULT_RANDOM_DIGITS, options = {}) {
    if (!Number.isInteger(digitCount) || digitCount < 1) {
      throw new RangeError('digitCount must be a positive integer.');
    }
    const digits = new Array(digitCount);
    digits[0] = String(getRandomDigit(1, 9));
    for (let i = 1; i < digitCount; i += 1) {
      digits[i] = String(getRandomDigit(0, 9));
    }
    const body = digits.join('');
    if (options.allowNegative && getRandomDigit(0, 1) === 1) {
      return `-${body}`;
    }
    return body;
  }

  /**
   * Splits a signed decimal integer string into fixed-width display chunks.
   * @param {string} raw
   * @param {number} [chunkSize=8]
   * @returns {{ sign: string, chunks: string[], digitCount: number }}
   */
  chunkDigits(raw, chunkSize = DEFAULT_CHUNK_SIZE) {
    if (!Number.isInteger(chunkSize) || chunkSize < 1) {
      throw new RangeError('chunkSize must be a positive integer.');
    }
    const parsed = this._parseSigned(raw, 'Value');
    const digits = parsed.digits;
    const chunks = [];
    for (let end = digits.length; end > 0; end -= chunkSize) {
      const start = Math.max(0, end - chunkSize);
      chunks.push(digits.slice(start, end));
    }
    chunks.reverse();
    return {
      sign: parsed.digits === '0' ? '' : (parsed.negative ? '-' : ''),
      chunks,
      digitCount: digits.length,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser Workbench Initialization (Skipped in Node / Test Environments)     */
/* -------------------------------------------------------------------------- */

function initKaratsubaWorkbench() {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('karatsuba-workbench');
  if (!root) return;

  const engine = new DefiYieldMatrixKaratsubaEngine({ threshold: 16 });

  const inputA = document.getElementById('input-a');
  const inputB = document.getElementById('input-b');
  const lenAEl = document.getElementById('len-a');
  const lenBEl = document.getElementById('len-b');
  const signAEl = document.getElementById('sign-a');
  const signBEl = document.getElementById('sign-b');
  const randLenEl = document.getElementById('rand-length');
  const randAllowNegEl = document.getElementById('rand-allow-neg');
  const thresholdEl = document.getElementById('threshold-select');

  const btnRandA = document.getElementById('btn-rand-a');
  const btnRandB = document.getElementById('btn-rand-b');
  const btnRandBoth = document.getElementById('btn-rand-both');
  const btnMultiply = document.getElementById('btn-multiply');
  const btnAdd = document.getElementById('btn-add');
  const btnSub = document.getElementById('btn-sub');
  const btnSwap = document.getElementById('btn-swap');
  const btnClear = document.getElementById('btn-clear');

  const statusBanner = document.getElementById('status-banner');
  const opBadge = document.getElementById('op-badge');
  const resultDigitsEl = document.getElementById('result-digits');
  const resultSignEl = document.getElementById('result-sign');
  const btnCopy = document.getElementById('btn-copy');
  const btnViewChunks = document.getElementById('btn-view-chunks');
  const btnViewRaw = document.getElementById('btn-view-raw');
  const btnToggleAllChunks = document.getElementById('btn-toggle-all-chunks');
  const chunkGrid = document.getElementById('chunk-grid');
  const rawOutput = document.getElementById('raw-output');

  const metricKCalls = document.getElementById('metric-k-calls');
  const metricKSplits = document.getElementById('metric-k-splits');
  const metricKBase = document.getElementById('metric-k-base');
  const metric4WayCalls = document.getElementById('metric-4way-calls');
  const metric4WayLeaves = document.getElementById('metric-4way-leaves');
  const metricSubCallRatio = document.getElementById('metric-subcall-ratio');
  const metricMaxDepth = document.getElementById('metric-max-depth');
  const metricDepthBadge = document.getElementById('metric-depth-badge');
  const metricRuntime = document.getElementById('metric-runtime');
  const metricSchoolbookRuntime = document.getElementById('metric-schoolbook-runtime');
  const metricKOps = document.getElementById('metric-k-ops');
  const metricSOps = document.getElementById('metric-s-ops');
  const metricOpsSpeedup = document.getElementById('metric-ops-speedup');
  const metricTheoreticalSpeedup = document.getElementById('metric-theoretical-speedup');
  const metricAddSubCalls = document.getElementById('metric-add-sub-calls');
  const metricShortCircuits = document.getElementById('metric-short-circuits');
  const metricCrosscheckBadge = document.getElementById('metric-crosscheck-badge');
  const asymmetryNote = document.getElementById('asymmetry-note');

  const meterOpsSchoolbook = document.getElementById('meter-ops-schoolbook');
  const meterOpsKaratsuba = document.getElementById('meter-ops-karatsuba');
  const meterOpsSchoolbookVal = document.getElementById('meter-ops-schoolbook-val');
  const meterOpsKaratsubaVal = document.getElementById('meter-ops-karatsuba-val');
  const meterOpsBadge = document.getElementById('meter-ops-badge');

  const meterCallsFourway = document.getElementById('meter-calls-fourway');
  const meterCallsKaratsuba = document.getElementById('meter-calls-karatsuba');
  const meterCallsFourwayVal = document.getElementById('meter-calls-fourway-val');
  const meterCallsKaratsubaVal = document.getElementById('meter-calls-karatsuba-val');
  const meterCallsBadge = document.getElementById('meter-calls-badge');

  const meterTheoryN2 = document.getElementById('meter-theory-n2');
  const meterTheoryKaratsuba = document.getElementById('meter-theory-karatsuba');
  const meterTheoryN2Val = document.getElementById('meter-theory-n2-val');
  const meterTheoryKaratsubaVal = document.getElementById('meter-theory-karatsuba-val');
  const meterTheoryBadge = document.getElementById('meter-theory-badge');

  const depthHistogramEl = document.getElementById('depth-histogram');
  const callTraceEl = document.getElementById('call-trace');

  let currentResult = '0';
  let viewMode = 'chunks';
  let showAllChunks = false;

  function setStatus(message, tone = 'info') {
    if (!statusBanner) return;
    statusBanner.textContent = message;
    statusBanner.dataset.tone = tone;
  }

  function updateOperandMeta(inputEl, lenEl, signEl) {
    if (!inputEl || !lenEl || !signEl) return;
    const raw = inputEl.value.trim();
    if (!raw) {
      lenEl.textContent = '0 digits';
      signEl.textContent = 'EMPTY';
      signEl.dataset.sign = 'empty';
      return;
    }
    const match = /^([+-]?)(\d+)$/.exec(raw);
    if (!match) {
      lenEl.textContent = 'invalid';
      signEl.textContent = 'ERR';
      signEl.dataset.sign = 'error';
      return;
    }
    const digits = engine._stripLeadingZeros(match[2]);
    lenEl.textContent = `${formatInt(digits.length)} digit${digits.length === 1 ? '' : 's'}`;
    if (digits === '0') {
      signEl.textContent = 'ZERO';
      signEl.dataset.sign = 'zero';
    } else if (match[1] === '-') {
      signEl.textContent = 'NEG (-)';
      signEl.dataset.sign = 'neg';
    } else {
      signEl.textContent = 'POS (+)';
      signEl.dataset.sign = 'pos';
    }
  }

  function updateAllOperandMeta() {
    updateOperandMeta(inputA, lenAEl, signAEl);
    updateOperandMeta(inputB, lenBEl, signBEl);
  }

  function syncRandomButtonLabels() {
    const count = Number(randLenEl?.value ?? DEFAULT_RANDOM_DIGITS);
    if (btnRandA) btnRandA.textContent = `Random ${count}-Digit A`;
    if (btnRandB) btnRandB.textContent = `Random ${count}-Digit B`;
    if (btnRandBoth) btnRandBoth.textContent = `Generate ${count}-Digit Pair`;
  }

  function renderResult(value, operationLabel) {
    currentResult = value;
    if (opBadge) opBadge.textContent = operationLabel;

    let parsed;
    try {
      parsed = engine.chunkDigits(value, DEFAULT_CHUNK_SIZE);
    } catch {
      parsed = { sign: '', chunks: ['0'], digitCount: 1 };
    }

    if (resultDigitsEl) {
      resultDigitsEl.textContent = `${formatInt(parsed.digitCount)} digit${parsed.digitCount === 1 ? '' : 's'}`;
    }
    if (resultSignEl) {
      if (parsed.chunks.length === 1 && parsed.chunks[0] === '0') {
        resultSignEl.textContent = 'ZERO';
        resultSignEl.dataset.sign = 'zero';
      } else if (parsed.sign === '-') {
        resultSignEl.textContent = 'NEGATIVE (-)';
        resultSignEl.dataset.sign = 'neg';
      } else {
        resultSignEl.textContent = 'POSITIVE (+)';
        resultSignEl.dataset.sign = 'pos';
      }
    }

    if (rawOutput) {
      rawOutput.textContent = value;
    }

    if (chunkGrid) {
      const totalChunks = parsed.chunks.length;
      const limit = showAllChunks ? totalChunks : Math.min(totalChunks, INITIAL_RENDER_CHUNKS);
      const htmlParts = [];

      if (parsed.sign === '-') {
        htmlParts.push(
          '<div class="chunk-block chunk-sign" aria-label="negative sign"><span class="chunk-index">sgn</span><span class="chunk-digits">−</span></div>',
        );
      }

      for (let i = 0; i < limit; i += 1) {
        const chunkIndex = totalChunks - 1 - i;
        htmlParts.push(
          `<div class="chunk-block"><span class="chunk-index">10^${chunkIndex * DEFAULT_CHUNK_SIZE}</span><span class="chunk-digits">${escapeHtml(parsed.chunks[i])}</span></div>`,
        );
      }

      if (totalChunks > limit) {
        const hiddenCount = totalChunks - limit;
        htmlParts.push(
          `<div class="chunk-block chunk-ellipsis"><span class="chunk-index">+${hiddenCount}</span><span class="chunk-digits">… more chunks</span></div>`,
        );
      }

      chunkGrid.innerHTML = htmlParts.join('');

      if (btnToggleAllChunks) {
        if (totalChunks > INITIAL_RENDER_CHUNKS) {
          btnToggleAllChunks.hidden = false;
          btnToggleAllChunks.textContent = showAllChunks
            ? `Collapse to ${INITIAL_RENDER_CHUNKS} Chunks`
            : `Show All ${totalChunks} Chunks`;
        } else {
          btnToggleAllChunks.hidden = true;
        }
      }
    }

    syncViewMode();
  }

  function syncViewMode() {
    const isChunks = viewMode === 'chunks';
    if (chunkGrid) chunkGrid.hidden = !isChunks;
    if (rawOutput) rawOutput.hidden = isChunks;
    if (btnViewChunks) {
      btnViewChunks.classList.toggle('is-active', isChunks);
      btnViewChunks.setAttribute('aria-pressed', String(isChunks));
    }
    if (btnViewRaw) {
      btnViewRaw.classList.toggle('is-active', !isChunks);
      btnViewRaw.setAttribute('aria-pressed', String(!isChunks));
    }
  }

  function setBarWidth(el, ratio) {
    if (!el) return;
    const clamped = Math.max(0, Math.min(100, ratio * 100));
    el.style.width = `${clamped.toFixed(2)}%`;
  }

  function depthTierClass(depth) {
    return `d-${Math.min(depth, 5)}`;
  }

  function renderMetrics(metrics, schoolbookElapsedMs, verifiedStatus) {
    if (metricKCalls) metricKCalls.textContent = formatInt(metrics.karatsubaCalls);
    if (metricKSplits) metricKSplits.textContent = formatInt(metrics.recursiveSplits);
    if (metricKBase) metricKBase.textContent = formatInt(metrics.baseCaseCalls);

    if (metric4WayCalls) metric4WayCalls.textContent = formatInt(metrics.fourWayCalls);
    if (metric4WayLeaves) metric4WayLeaves.textContent = formatInt(metrics.fourWayLeafCalls);
    if (metricSubCallRatio) {
      metricSubCallRatio.textContent = `${formatRatio(metrics.subCallReductionFactor)} fewer calls`;
    }

    if (metricMaxDepth) metricMaxDepth.textContent = String(metrics.maxDepth);
    if (metricDepthBadge) {
      metricDepthBadge.textContent = `D0–D${metrics.maxDepth}`;
      metricDepthBadge.className = `depth-badge ${depthTierClass(metrics.maxDepth)}`;
    }

    if (metricRuntime) metricRuntime.textContent = `${metrics.elapsedMs.toFixed(2)} ms`;
    if (metricSchoolbookRuntime) {
      metricSchoolbookRuntime.textContent = schoolbookElapsedMs === null
        ? 'Cross-check skipped (>4M ops)'
        : `Schoolbook: ${schoolbookElapsedMs.toFixed(2)} ms`;
    }

    if (metricKOps) metricKOps.textContent = formatInt(metrics.karatsubaOps);
    if (metricSOps) metricSOps.textContent = formatInt(metrics.schoolbookOps);
    if (metricOpsSpeedup) metricOpsSpeedup.textContent = formatRatio(metrics.speedupFactor);
    if (metricTheoreticalSpeedup) {
      metricTheoreticalSpeedup.textContent = `Theory: ${formatRatio(metrics.theoreticalSpeedup)}`;
    }

    if (metricAddSubCalls) metricAddSubCalls.textContent = formatInt(metrics.addSubCalls);
    if (metricShortCircuits) metricShortCircuits.textContent = formatInt(metrics.shortCircuitCalls);

    if (metricCrosscheckBadge) {
      metricCrosscheckBadge.textContent = verifiedStatus.label;
      metricCrosscheckBadge.dataset.status = verifiedStatus.tone;
    }

    if (asymmetryNote) {
      asymmetryNote.hidden = !metrics.asymmetricOperands;
    }

    // Meter 1: Elementary digit multiplications (Schoolbook vs Karatsuba)
    const maxOps = Math.max(metrics.schoolbookOps, metrics.karatsubaOps, 1);
    setBarWidth(meterOpsSchoolbook, metrics.schoolbookOps === 0 ? 0 : metrics.schoolbookOps / maxOps);
    setBarWidth(meterOpsKaratsuba, metrics.karatsubaOps === 0 ? 0 : metrics.karatsubaOps / maxOps);
    if (meterOpsSchoolbookVal) meterOpsSchoolbookVal.textContent = `${formatInt(metrics.schoolbookOps)} ops`;
    if (meterOpsKaratsubaVal) meterOpsKaratsubaVal.textContent = `${formatInt(metrics.karatsubaOps)} ops`;
    if (meterOpsBadge) {
      meterOpsBadge.textContent = metrics.zeroShortCircuit
        ? 'Short-circuited'
        : `${formatRatio(metrics.speedupFactor)} speedup`;
    }

    // Meter 2: Recursive sub-calls (4-way D&C vs 3-way Karatsuba)
    const maxCalls = Math.max(metrics.fourWayCalls, metrics.karatsubaCalls, 1);
    setBarWidth(meterCallsFourway, metrics.fourWayCalls === 0 ? 0 : metrics.fourWayCalls / maxCalls);
    setBarWidth(meterCallsKaratsuba, metrics.karatsubaCalls === 0 ? 0 : metrics.karatsubaCalls / maxCalls);
    if (meterCallsFourwayVal) meterCallsFourwayVal.textContent = `${formatInt(metrics.fourWayCalls)} calls`;
    if (meterCallsKaratsubaVal) meterCallsKaratsubaVal.textContent = `${formatInt(metrics.karatsubaCalls)} calls`;
    if (meterCallsBadge) {
      meterCallsBadge.textContent = metrics.zeroShortCircuit
        ? '0 calls'
        : `${formatRatio(metrics.subCallReductionFactor)} fewer`;
    }

    // Meter 3: Asymptotic complexity curve n^2 vs n^1.585 for max(lenA, lenB)
    const maxLen = Math.max(metrics.operandALength, metrics.operandBLength, 1);
    const n2Theory = maxLen * maxLen;
    const kTheory = Math.pow(maxLen, LOG2_3);
    setBarWidth(meterTheoryN2, metrics.zeroShortCircuit ? 0 : 1);
    setBarWidth(meterTheoryKaratsuba, metrics.zeroShortCircuit ? 0 : kTheory / n2Theory);
    if (meterTheoryN2Val) meterTheoryN2Val.textContent = `${formatInt(n2Theory)} units`;
    if (meterTheoryKaratsubaVal) meterTheoryKaratsubaVal.textContent = `${formatInt(kTheory)} units`;
    if (meterTheoryBadge) {
      meterTheoryBadge.textContent = `n^${LOG2_3.toFixed(3)} · ${formatRatio(metrics.theoreticalSpeedup)}`;
    }

    // Depth histogram
    if (depthHistogramEl) {
      const entries = Object.entries(metrics.depthHistogram)
        .map(([d, count]) => ({ depth: Number(d), count }))
        .sort((x, y) => x.depth - y.depth);

      if (entries.length === 0) {
        depthHistogramEl.innerHTML =
          '<div class="empty-state">No recursive frames executed (zero operand short-circuit).</div>';
      } else {
        const peak = Math.max(...entries.map((e) => e.count), 1);
        depthHistogramEl.innerHTML = entries
          .map(({ depth, count }) => {
            const pct = Math.max(4, (count / peak) * 100);
            return `
              <div class="hist-row">
                <span class="depth-badge ${depthTierClass(depth)}">D${depth}</span>
                <div class="hist-track">
                  <div class="hist-fill ${depthTierClass(depth)}" style="width: ${pct.toFixed(1)}%"></div>
                </div>
                <span class="hist-count">${formatInt(count)}</span>
              </div>
            `;
          })
          .join('');
      }
    }

    // Call trace preview
    if (callTraceEl) {
      if (metrics.callTrace.length === 0) {
        callTraceEl.innerHTML =
          '<div class="empty-state">No recursion trace recorded for zero short-circuit.</div>';
      } else {
        callTraceEl.innerHTML = metrics.callTrace
          .map((frame) => {
            const splitText = frame.splitAt > 0 ? `m=${frame.splitAt}` : 'leaf';
            return `
              <div class="trace-row">
                <span class="depth-badge ${depthTierClass(frame.depth)}">D${frame.depth}</span>
                <span class="trace-branch-badge">${escapeHtml(frame.branch)}</span>
                <span class="trace-dims">${frame.lenA}d × ${frame.lenB}d (${splitText})</span>
                <span class="trace-kind-badge kind-${escapeHtml(frame.kind)}">${escapeHtml(frame.kind)}</span>
                <span class="trace-preview">${escapeHtml(frame.previewA)} · ${escapeHtml(frame.previewB)}</span>
              </div>
            `;
          })
          .join('');
      }
    }
  }

  function runMultiply() {
    const a = inputA?.value ?? '';
    const b = inputB?.value ?? '';
    showAllChunks = false;

    try {
      const product = engine.multiplyKaratsuba(a, b);
      const metrics = engine.getMetrics();
      let schoolbookMs = null;
      let verifiedStatus = { label: 'Skipped (>4M ops)', tone: 'neutral' };

      if (metrics.schoolbookOps <= SCHOOLBOOK_CROSSCHECK_MAX_OPS) {
        const sbStart = getNowMs();
        const schoolbookProduct = engine.multiplySchoolbook(a, b);
        schoolbookMs = Math.max(0, getNowMs() - sbStart);

        if (schoolbookProduct === product) {
          verifiedStatus = { label: 'Exact match vs O(n²)', tone: 'pass' };
        } else {
          verifiedStatus = { label: 'Mismatch detected', tone: 'fail' };
        }
      }

      renderResult(product, 'A × B (Karatsuba)');
      renderMetrics(metrics, schoolbookMs, verifiedStatus);

      if (verifiedStatus.tone === 'fail') {
        setStatus('Mismatch detected between Karatsuba and schoolbook cross-check!', 'error');
      } else if (metrics.zeroShortCircuit) {
        setStatus('Zero operand detected — short-circuited in O(1) without recursive splits.', 'info');
      } else {
        const verifyNote = verifiedStatus.tone === 'pass'
          ? ' Verified exact against schoolbook O(n²).'
          : ' Schoolbook cross-check skipped above 4M digit ops.';
        setStatus(
          `Computed ${formatInt(metrics.productLength)}-digit product in ${metrics.elapsedMs.toFixed(2)} ms using ${formatInt(metrics.karatsubaCalls)} calls (${formatRatio(metrics.speedupFactor)} digit-mul speedup).${verifyNote}`,
          'success',
        );
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Invalid integer input.', 'error');
    }
  }

  function runAddOrSub(mode) {
    const a = inputA?.value ?? '';
    const b = inputB?.value ?? '';
    showAllChunks = false;

    try {
      const value = mode === 'add' ? engine.addStrings(a, b) : engine.subStrings(a, b);
      const label = mode === 'add' ? 'A + B (String Add)' : 'A − B (String Sub)';
      renderResult(value, label);
      setStatus(
        `${mode === 'add' ? 'Added' : 'Subtracted'} arbitrary-precision operands using string-digit arithmetic. Result has ${formatInt(value.replace('-', '').length)} digits.`,
        'info',
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Invalid integer input.', 'error');
    }
  }

  btnMultiply?.addEventListener('click', runMultiply);
  btnAdd?.addEventListener('click', () => runAddOrSub('add'));
  btnSub?.addEventListener('click', () => runAddOrSub('sub'));

  btnRandA?.addEventListener('click', () => {
    const count = Number(randLenEl?.value ?? DEFAULT_RANDOM_DIGITS);
    if (inputA) {
      inputA.value = engine.generateRandomInteger(count, { allowNegative: Boolean(randAllowNegEl?.checked) });
    }
    updateAllOperandMeta();
    setStatus(`Generated random ${count}-digit integer for Operand A.`, 'info');
  });

  btnRandB?.addEventListener('click', () => {
    const count = Number(randLenEl?.value ?? DEFAULT_RANDOM_DIGITS);
    if (inputB) {
      inputB.value = engine.generateRandomInteger(count, { allowNegative: Boolean(randAllowNegEl?.checked) });
    }
    updateAllOperandMeta();
    setStatus(`Generated random ${count}-digit integer for Operand B.`, 'info');
  });

  btnRandBoth?.addEventListener('click', () => {
    const count = Number(randLenEl?.value ?? DEFAULT_RANDOM_DIGITS);
    const allowNegative = Boolean(randAllowNegEl?.checked);
    if (inputA) inputA.value = engine.generateRandomInteger(count, { allowNegative });
    if (inputB) inputB.value = engine.generateRandomInteger(count, { allowNegative });
    updateAllOperandMeta();
    runMultiply();
  });

  btnSwap?.addEventListener('click', () => {
    if (!inputA || !inputB) return;
    const prevA = inputA.value;
    inputA.value = inputB.value;
    inputB.value = prevA;
    updateAllOperandMeta();
    setStatus('Swapped Operand A and Operand B.', 'info');
  });

  btnClear?.addEventListener('click', () => {
    if (inputA) inputA.value = '0';
    if (inputB) inputB.value = '0';
    updateAllOperandMeta();
    runMultiply();
  });

  randLenEl?.addEventListener('change', syncRandomButtonLabels);

  thresholdEl?.addEventListener('change', () => {
    const next = Number(thresholdEl.value);
    engine.setThreshold(next);
    runMultiply();
  });

  inputA?.addEventListener('input', updateAllOperandMeta);
  inputB?.addEventListener('input', updateAllOperandMeta);

  btnViewChunks?.addEventListener('click', () => {
    viewMode = 'chunks';
    syncViewMode();
  });

  btnViewRaw?.addEventListener('click', () => {
    viewMode = 'raw';
    syncViewMode();
  });

  btnToggleAllChunks?.addEventListener('click', () => {
    showAllChunks = !showAllChunks;
    renderResult(currentResult, opBadge?.textContent ?? 'Product');
  });

  btnCopy?.addEventListener('click', async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentResult);
        setStatus(`Copied ${formatInt(currentResult.replace('-', '').length)}-digit result to clipboard.`, 'success');
      } else {
        setStatus('Clipboard API unavailable in this browser context. Switch to Raw view to copy.', 'warn');
      }
    } catch {
      setStatus('Unable to access clipboard. Switch to Raw view to copy manually.', 'warn');
    }
  });

  root.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-preset');
      const preset = key ? PRESET_SCENARIOS[key] : null;
      if (!preset) return;
      if (inputA) inputA.value = preset.a;
      if (inputB) inputB.value = preset.b;
      updateAllOperandMeta();
      runMultiply();
    });
  });

  // Boot with a 128-digit pair so the workbench is immediately populated and live.
  syncRandomButtonLabels();
  if (inputA && !inputA.value.trim()) {
    inputA.value = engine.generateRandomInteger(DEFAULT_RANDOM_DIGITS);
  }
  if (inputB && !inputB.value.trim()) {
    inputB.value = engine.generateRandomInteger(DEFAULT_RANDOM_DIGITS);
  }
  updateAllOperandMeta();
  runMultiply();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initKaratsubaWorkbench);
  } else {
    initKaratsubaWorkbench();
  }
}

/**
 * Edtech Academy — Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler
 *
 * Pure string/digit-array arithmetic engine with zero native arbitrary-integer
 * runtime primitives. Supports signed integers of arbitrary length (1,000+ digits),
 * recursive Karatsuba multiplication O(n^log2(3)) ≈ O(n^1.585), exact schoolbook
 * O(n^2) digit-op comparison, and recursion-tree profiling metrics.
 */

const LOG2_3 = Math.log2(3);
const DEFAULT_CUTOFF = 16;
const DEFAULT_TRACE_LIMIT = 64;
const MAX_LIVE_SCHOOLBOOK_OPS = 16_000_000;
const INTEGER_PATTERN = /^[+-]?\d+$/;

function nowMs() {
  if (typeof globalThis.performance !== 'undefined' && typeof globalThis.performance.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function stripLeadingZeros(digits) {
  let i = 0;
  const end = digits.length - 1;
  while (i < end && digits.charCodeAt(i) === 48) {
    i += 1;
  }
  return i === 0 ? digits : digits.slice(i);
}

function shiftLeft(digits, zeros) {
  if (digits === '0' || zeros <= 0) return digits;
  return digits + '0'.repeat(zeros);
}

function formatNumber(n) {
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('en-US');
}

function formatCompact(n) {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function createEmptyMetrics(cutoff = DEFAULT_CUTOFF) {
  return {
    operation: 'multiply',
    cutoff,
    inputDigitsA: 0,
    inputDigitsB: 0,
    outputDigits: 0,
    karatsubaCalls: 0,
    recursiveCalls: 0,
    baseCaseCalls: 0,
    zeroBranchesPruned: 0,
    schoolbookSubCalls: 0,
    schoolbookOps: 0,
    karatsubaOps: 0,
    addSubOps: 0,
    shiftOps: 0,
    maxDepth: 0,
    depthHistogram: [],
    speedupRatio: 1,
    subCallSavingsRatio: 1,
    theoreticalSchoolbook: 0,
    theoreticalKaratsuba: 0,
    theoreticalRatio: 1,
    durationMs: 0,
    zeroShortCircuit: false,
    rootSplit: null,
    trace: [],
  };
}

export class EdtechAcademyKaratsubaEngine {
  /**
   * @param {Object} [options]
   * @param {number} [options.cutoff=16] Base-case digit threshold where schoolbook multiplication runs.
   * @param {number} [options.traceLimit=64] Maximum recursion trace entries retained for step profiling.
   */
  constructor(options = {}) {
    const cutoff = options.cutoff ?? options.baseCaseThreshold ?? DEFAULT_CUTOFF;
    const traceLimit = options.traceLimit ?? DEFAULT_TRACE_LIMIT;
    this.setCutoff(cutoff);
    this.traceLimit = Math.max(0, Math.min(512, Math.floor(Number(traceLimit) || 0)));
    this._metrics = createEmptyMetrics(this.cutoff);
  }

  setCutoff(cutoff) {
    const parsed = Number(cutoff);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new RangeError(`Base-case cutoff must be a positive integer, received: ${cutoff}`);
    }
    this.cutoff = parsed;
    return this.cutoff;
  }

  /**
   * Removes visual separators (whitespace, commas, underscores) from pasted UI inputs.
   * Does not strip invalid characters so validation still catches typos.
   */
  static sanitizeInput(raw) {
    if (typeof raw !== 'string') return String(raw ?? '');
    return raw.replace(/[\s,_]+/g, '');
  }

  /**
   * Validates and normalizes a signed base-10 integer string.
   * Returns `{ sign: 1 | -1, digits: string }`, guaranteeing zero is always positive.
   */
  static normalizeInteger(input) {
    if (typeof input === 'number') {
      if (!Number.isFinite(input) || !Number.isInteger(input)) {
        throw new TypeError(`Expected integer value, received: ${input}`);
      }
      if (!Number.isSafeInteger(input)) {
        throw new RangeError('Pass integers larger than Number.MAX_SAFE_INTEGER as decimal strings.');
      }
      input = String(input);
    }

    if (typeof input !== 'string') {
      throw new TypeError(`Expected integer string, received type: ${typeof input}`);
    }

    const trimmed = input.trim();
    if (!INTEGER_PATTERN.test(trimmed)) {
      throw new SyntaxError(`Invalid integer format: "${trimmed.slice(0, 32)}${trimmed.length > 32 ? '…' : ''}"`);
    }

    let sign = 1;
    let rawDigits = trimmed;
    if (trimmed[0] === '-') {
      sign = -1;
      rawDigits = trimmed.slice(1);
    } else if (trimmed[0] === '+') {
      rawDigits = trimmed.slice(1);
    }

    const digits = stripLeadingZeros(rawDigits);
    if (digits === '0') {
      sign = 1;
    }

    return { sign, digits };
  }

  /**
   * Compares two normalized unsigned decimal strings: -1 if a < b, 0 if equal, 1 if a > b.
   */
  static compareUnsigned(a, b) {
    const na = stripLeadingZeros(a);
    const nb = stripLeadingZeros(b);
    if (na.length !== nb.length) {
      return na.length < nb.length ? -1 : 1;
    }
    if (na === nb) return 0;
    return na < nb ? -1 : 1;
  }

  /**
   * Generates a decimal integer string with exact requested digit count.
   */
  static generateRandomDigits(length = 128, options = {}) {
    const len = Number(length);
    if (!Number.isInteger(len) || len < 1 || len > 10000) {
      throw new RangeError(`Digit length must be an integer between 1 and 10000, received: ${length}`);
    }
    const rng = typeof options.rng === 'function' ? options.rng : Math.random;
    const signed = Boolean(options.signed);

    const out = new Array(len);
    out[0] = len === 1 ? String(Math.floor(rng() * 10)) : String(1 + Math.floor(rng() * 9));
    for (let i = 1; i < len; i += 1) {
      out[i] = String(Math.floor(rng() * 10));
    }
    const magnitude = out.join('');
    if (signed && magnitude !== '0' && rng() < 0.5) {
      return `-${magnitude}`;
    }
    return magnitude;
  }

  /**
   * Splits a normalized integer string into right-aligned base-10 digit chunks.
   */
  static chunkDigits(value, chunkSize = 8) {
    const size = Math.max(1, Math.floor(Number(chunkSize) || 8));
    const { sign, digits } = EdtechAcademyKaratsubaEngine.normalizeInteger(value);
    const groups = [];
    for (let end = digits.length; end > 0; end -= size) {
      const start = Math.max(0, end - size);
      groups.push(digits.slice(start, end));
    }
    groups.reverse();
    return {
      sign: digits === '0' ? 0 : sign,
      digits,
      groups,
      totalDigits: digits.length,
      chunkSize: size,
    };
  }

  /**
   * Formats a decimal integer string in scientific notation without float overflow.
   */
  static formatScientificApprox(value, sigDigits = 6) {
    const { sign, digits } = EdtechAcademyKaratsubaEngine.normalizeInteger(value);
    if (digits === '0') return '0';
    const prefix = sign < 0 ? '-' : '';
    const exponent = digits.length - 1;
    if (exponent === 0) return `${prefix}${digits}`;
    const frac = digits.slice(1, Math.max(2, sigDigits));
    return `${prefix}${digits[0]}.${frac} × 10^${exponent}`;
  }

  static _addUnsigned(a, b) {
    let i = a.length - 1;
    let j = b.length - 1;
    let carry = 0;
    const out = [];

    while (i >= 0 || j >= 0 || carry > 0) {
      const da = i >= 0 ? a.charCodeAt(i) - 48 : 0;
      const db = j >= 0 ? b.charCodeAt(j) - 48 : 0;
      const sum = da + db + carry;
      if (sum >= 10) {
        out.push(sum - 10);
        carry = 1;
      } else {
        out.push(sum);
        carry = 0;
      }
      i -= 1;
      j -= 1;
    }

    out.reverse();
    return stripLeadingZeros(out.join(''));
  }

  static _subUnsigned(a, b) {
    // Requires compareUnsigned(a, b) >= 0.
    let i = a.length - 1;
    let j = b.length - 1;
    let borrow = 0;
    const out = [];

    while (i >= 0) {
      let diff = (a.charCodeAt(i) - 48) - borrow - (j >= 0 ? b.charCodeAt(j) - 48 : 0);
      if (diff < 0) {
        diff += 10;
        borrow = 1;
      } else {
        borrow = 0;
      }
      out.push(diff);
      i -= 1;
      j -= 1;
    }

    out.reverse();
    return stripLeadingZeros(out.join(''));
  }

  static _schoolbookUnsigned(a, b) {
    if (a === '0' || b === '0') return '0';
    const lenA = a.length;
    const lenB = b.length;
    const acc = new Uint32Array(lenA + lenB);

    for (let i = lenA - 1; i >= 0; i -= 1) {
      const da = a.charCodeAt(i) - 48;
      if (da === 0) continue;
      for (let j = lenB - 1; j >= 0; j -= 1) {
        acc[i + j + 1] += da * (b.charCodeAt(j) - 48);
      }
    }

    let carry = 0;
    for (let k = acc.length - 1; k >= 0; k -= 1) {
      const total = acc[k] + carry;
      acc[k] = total % 10;
      carry = (total - acc[k]) / 10;
    }

    let start = 0;
    while (start < acc.length - 1 && acc[start] === 0) {
      start += 1;
    }

    const chars = new Array(acc.length - start);
    for (let k = start; k < acc.length; k += 1) {
      chars[k - start] = acc[k];
    }
    return chars.join('');
  }

  static _signedAdd(na, nb) {
    if (na.sign === nb.sign) {
      const digits = EdtechAcademyKaratsubaEngine._addUnsigned(na.digits, nb.digits);
      if (digits === '0') return '0';
      return na.sign < 0 ? `-${digits}` : digits;
    }

    const cmp = EdtechAcademyKaratsubaEngine.compareUnsigned(na.digits, nb.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const digits = EdtechAcademyKaratsubaEngine._subUnsigned(na.digits, nb.digits);
      return na.sign < 0 ? `-${digits}` : digits;
    }
    const digits = EdtechAcademyKaratsubaEngine._subUnsigned(nb.digits, na.digits);
    return nb.sign < 0 ? `-${digits}` : digits;
  }

  static _countFourWayCalls(lenA, lenB, cutoff, memo = new Map()) {
    if (lenA === 0 || lenB === 0) return 1;
    const maxLen = lenA > lenB ? lenA : lenB;
    if (lenA <= cutoff || lenB <= cutoff || maxLen <= 3) return 1;

    const key = `${lenA}:${lenB}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    const m = Math.floor(maxLen / 2);
    const highA = lenA > m ? lenA - m : 0;
    const lowA = lenA > m ? m : lenA;
    const highB = lenB > m ? lenB - m : 0;
    const lowB = lenB > m ? m : lenB;

    const count =
      1 +
      EdtechAcademyKaratsubaEngine._countFourWayCalls(highA, highB, cutoff, memo) +
      EdtechAcademyKaratsubaEngine._countFourWayCalls(lowA, lowB, cutoff, memo) +
      EdtechAcademyKaratsubaEngine._countFourWayCalls(highA, lowB, cutoff, memo) +
      EdtechAcademyKaratsubaEngine._countFourWayCalls(lowA, highB, cutoff, memo);

    memo.set(key, count);
    return count;
  }

  /**
   * Signed arbitrary-precision string addition: returns a + b.
   */
  addStrings(a, b) {
    const na = EdtechAcademyKaratsubaEngine.normalizeInteger(a);
    const nb = EdtechAcademyKaratsubaEngine.normalizeInteger(b);
    return EdtechAcademyKaratsubaEngine._signedAdd(na, nb);
  }

  /**
   * Signed arbitrary-precision string subtraction: returns a - b.
   */
  subStrings(a, b) {
    const na = EdtechAcademyKaratsubaEngine.normalizeInteger(a);
    const nb = EdtechAcademyKaratsubaEngine.normalizeInteger(b);
    const negatedB = nb.digits === '0' ? nb : { sign: -nb.sign, digits: nb.digits };
    return EdtechAcademyKaratsubaEngine._signedAdd(na, negatedB);
  }

  /**
   * Reference O(n^2) schoolbook multiplication without native arbitrary integers.
   */
  multiplySchoolbook(a, b) {
    const na = EdtechAcademyKaratsubaEngine.normalizeInteger(a);
    const nb = EdtechAcademyKaratsubaEngine.normalizeInteger(b);
    if (na.digits === '0' || nb.digits === '0') return '0';
    const mag = EdtechAcademyKaratsubaEngine._schoolbookUnsigned(na.digits, nb.digits);
    return na.sign * nb.sign < 0 ? `-${mag}` : mag;
  }

  _recordDepth(metrics, depth) {
    if (depth > metrics.maxDepth) {
      metrics.maxDepth = depth;
    }
    while (metrics.depthHistogram.length <= depth) {
      metrics.depthHistogram.push(0);
    }
    metrics.depthHistogram[depth] += 1;
  }

  _recordTrace(metrics, entry) {
    if (metrics.trace.length < this.traceLimit) {
      metrics.trace.push(entry);
    }
  }

  _karatsubaUnsigned(x, y, depth, role, metrics) {
    const ax = stripLeadingZeros(x);
    const ay = stripLeadingZeros(y);
    metrics.karatsubaCalls += 1;
    this._recordDepth(metrics, depth);

    if (ax === '0' || ay === '0') {
      metrics.baseCaseCalls += 1;
      metrics.zeroBranchesPruned += 1;
      this._recordTrace(metrics, {
        index: metrics.karatsubaCalls,
        depth,
        role,
        lenX: ax.length,
        lenY: ay.length,
        splitM: 0,
        kind: 'zero-pruned',
      });
      return '0';
    }

    const maxLen = ax.length > ay.length ? ax.length : ay.length;
    // maxLen <= 3 guard prevents infinite recursion when cutoff is 1 or 2
    // because (99 + 9) can stay 3 digits when m = 1.
    if (ax.length <= this.cutoff || ay.length <= this.cutoff || maxLen <= 3) {
      metrics.baseCaseCalls += 1;
      metrics.karatsubaOps += ax.length * ay.length;
      this._recordTrace(metrics, {
        index: metrics.karatsubaCalls,
        depth,
        role,
        lenX: ax.length,
        lenY: ay.length,
        splitM: 0,
        kind: 'base-case',
      });
      return EdtechAcademyKaratsubaEngine._schoolbookUnsigned(ax, ay);
    }

    metrics.recursiveCalls += 1;
    const m = Math.floor(maxLen / 2);

    const highX = ax.length > m ? ax.slice(0, ax.length - m) : '0';
    const lowX = stripLeadingZeros(ax.length > m ? ax.slice(ax.length - m) : ax);
    const highY = ay.length > m ? ay.slice(0, ay.length - m) : '0';
    const lowY = stripLeadingZeros(ay.length > m ? ay.slice(ay.length - m) : ay);

    if (depth === 0) {
      metrics.rootSplit = {
        m,
        highXDigits: highX === '0' ? 0 : highX.length,
        lowXDigits: lowX === '0' ? 0 : lowX.length,
        highYDigits: highY === '0' ? 0 : highY.length,
        lowYDigits: lowY === '0' ? 0 : lowY.length,
        highXPreview: highX.length > 18 ? `${highX.slice(0, 12)}…${highX.slice(-4)}` : highX,
        lowXPreview: lowX.length > 18 ? `${lowX.slice(0, 12)}…${lowX.slice(-4)}` : lowX,
        highYPreview: highY.length > 18 ? `${highY.slice(0, 12)}…${highY.slice(-4)}` : highY,
        lowYPreview: lowY.length > 18 ? `${lowY.slice(0, 12)}…${lowY.slice(-4)}` : lowY,
      };
    }

    this._recordTrace(metrics, {
      index: metrics.karatsubaCalls,
      depth,
      role,
      lenX: ax.length,
      lenY: ay.length,
      splitM: m,
      kind: 'split',
    });

    const z2 = this._karatsubaUnsigned(highX, highY, depth + 1, 'z2', metrics);
    const z0 = this._karatsubaUnsigned(lowX, lowY, depth + 1, 'z0', metrics);

    const sumX = EdtechAcademyKaratsubaEngine._addUnsigned(highX, lowX);
    const sumY = EdtechAcademyKaratsubaEngine._addUnsigned(highY, lowY);
    metrics.addSubOps += 2;

    const z1Raw = this._karatsubaUnsigned(sumX, sumY, depth + 1, 'z1', metrics);
    const z1MinusZ2 = EdtechAcademyKaratsubaEngine._subUnsigned(z1Raw, z2);
    const z1 = EdtechAcademyKaratsubaEngine._subUnsigned(z1MinusZ2, z0);
    metrics.addSubOps += 2;

    const term2 = shiftLeft(z2, 2 * m);
    const term1 = shiftLeft(z1, m);
    if (z2 !== '0') metrics.shiftOps += 1;
    if (z1 !== '0') metrics.shiftOps += 1;

    const combined = EdtechAcademyKaratsubaEngine._addUnsigned(
      EdtechAcademyKaratsubaEngine._addUnsigned(term2, term1),
      z0,
    );
    metrics.addSubOps += 2;

    return combined;
  }

  /**
   * Multiplies two signed arbitrary-precision decimal strings using recursive Karatsuba.
   * Updates internal profiler metrics retrievable via `getMetrics()`.
   */
  multiplyKaratsuba(a, b) {
    const na = EdtechAcademyKaratsubaEngine.normalizeInteger(a);
    const nb = EdtechAcademyKaratsubaEngine.normalizeInteger(b);

    const maxLen = Math.max(na.digits.length, nb.digits.length);
    const schoolbookOps = na.digits.length * nb.digits.length;
    const theoreticalSchoolbook = maxLen * maxLen;
    const theoreticalKaratsuba = Number((maxLen ** LOG2_3).toFixed(2));
    const theoreticalRatio = theoreticalKaratsuba > 0 ? theoreticalSchoolbook / theoreticalKaratsuba : 1;

    const metrics = createEmptyMetrics(this.cutoff);
    metrics.inputDigitsA = na.digits.length;
    metrics.inputDigitsB = nb.digits.length;
    metrics.schoolbookOps = schoolbookOps;
    metrics.theoreticalSchoolbook = theoreticalSchoolbook;
    metrics.theoreticalKaratsuba = theoreticalKaratsuba;
    metrics.theoreticalRatio = Number(theoreticalRatio.toFixed(3));
    metrics.schoolbookSubCalls = EdtechAcademyKaratsubaEngine._countFourWayCalls(
      na.digits.length,
      nb.digits.length,
      this.cutoff,
    );

    const started = nowMs();

    if (na.digits === '0' || nb.digits === '0') {
      metrics.zeroShortCircuit = true;
      metrics.karatsubaCalls = 1;
      metrics.baseCaseCalls = 1;
      metrics.zeroBranchesPruned = 1;
      metrics.depthHistogram = [1];
      metrics.outputDigits = 1;
      metrics.karatsubaOps = 0;
      metrics.speedupRatio = schoolbookOps > 0 ? schoolbookOps : 1;
      metrics.subCallSavingsRatio = metrics.schoolbookSubCalls;
      metrics.trace.push({
        index: 1,
        depth: 0,
        role: 'root',
        lenX: na.digits.length,
        lenY: nb.digits.length,
        splitM: 0,
        kind: 'zero-pruned',
      });
      metrics.durationMs = Number((nowMs() - started).toFixed(3));
      this._metrics = metrics;
      return '0';
    }

    const magnitude = this._karatsubaUnsigned(na.digits, nb.digits, 0, 'root', metrics);
    metrics.durationMs = Number((nowMs() - started).toFixed(3));
    metrics.outputDigits = magnitude.length;
    metrics.speedupRatio = Number((metrics.schoolbookOps / Math.max(1, metrics.karatsubaOps)).toFixed(3));
    metrics.subCallSavingsRatio = Number(
      (metrics.schoolbookSubCalls / Math.max(1, metrics.karatsubaCalls)).toFixed(3),
    );
    this._metrics = metrics;

    return na.sign * nb.sign < 0 ? `-${magnitude}` : magnitude;
  }

  /**
   * Runs Karatsuba multiplication and optionally compares live wall-clock output
   * against reference O(n^2) schoolbook multiplication.
   */
  benchmark(a, b, options = {}) {
    const runSchoolbook = options.runSchoolbook !== false;
    const karatsubaProduct = this.multiplyKaratsuba(a, b);
    const metrics = this.getMetrics();
    const canRunSchoolbook = runSchoolbook && metrics.schoolbookOps <= MAX_LIVE_SCHOOLBOOK_OPS;

    let schoolbookProduct = null;
    let schoolbookDurationMs = null;
    let matches = null;

    if (canRunSchoolbook) {
      const start = nowMs();
      schoolbookProduct = this.multiplySchoolbook(a, b);
      schoolbookDurationMs = Number((nowMs() - start).toFixed(3));
      matches = karatsubaProduct === schoolbookProduct;
    }

    return {
      product: karatsubaProduct,
      schoolbookProduct,
      schoolbookDurationMs,
      matches,
      metrics,
    };
  }

  /**
   * Returns a defensive snapshot of the most recent Karatsuba run metrics.
   */
  getMetrics() {
    const m = this._metrics;
    return {
      ...m,
      depthHistogram: [...m.depthHistogram],
      rootSplit: m.rootSplit ? { ...m.rootSplit } : null,
      trace: m.trace.map((entry) => ({ ...entry })),
    };
  }
}

/* -------------------------------------------------------------------------- */
/*                               Browser Wiring                               */
/* -------------------------------------------------------------------------- */

function buildPreset(kind) {
  switch (kind) {
    case '64':
      return {
        a: EdtechAcademyKaratsubaEngine.generateRandomDigits(64),
        b: EdtechAcademyKaratsubaEngine.generateRandomDigits(64),
      };
    case '128':
      return {
        a: EdtechAcademyKaratsubaEngine.generateRandomDigits(128),
        b: EdtechAcademyKaratsubaEngine.generateRandomDigits(128),
      };
    case '200':
      return {
        a: EdtechAcademyKaratsubaEngine.generateRandomDigits(200),
        b: EdtechAcademyKaratsubaEngine.generateRandomDigits(200),
      };
    case '512':
      return {
        a: EdtechAcademyKaratsubaEngine.generateRandomDigits(512),
        b: EdtechAcademyKaratsubaEngine.generateRandomDigits(512),
      };
    case '1024':
      return {
        a: EdtechAcademyKaratsubaEngine.generateRandomDigits(1024),
        b: EdtechAcademyKaratsubaEngine.generateRandomDigits(1024),
      };
    case 'asymmetric':
      return {
        a: EdtechAcademyKaratsubaEngine.generateRandomDigits(256),
        b: EdtechAcademyKaratsubaEngine.generateRandomDigits(37),
      };
    case 'negative':
      return {
        a: `-${EdtechAcademyKaratsubaEngine.generateRandomDigits(128)}`,
        b: EdtechAcademyKaratsubaEngine.generateRandomDigits(128),
      };
    case 'zero':
      return {
        a: EdtechAcademyKaratsubaEngine.generateRandomDigits(128),
        b: '0',
      };
    default:
      return {
        a: EdtechAcademyKaratsubaEngine.generateRandomDigits(128),
        b: EdtechAcademyKaratsubaEngine.generateRandomDigits(128),
      };
  }
}

function initUI() {
  const inputA = document.getElementById('input-a');
  const inputB = document.getElementById('input-b');
  if (!inputA || !inputB) return;

  const engine = new EdtechAcademyKaratsubaEngine({ cutoff: DEFAULT_CUTOFF, traceLimit: 64 });

  const metaA = document.getElementById('meta-a');
  const metaB = document.getElementById('meta-b');
  const errorBanner = document.getElementById('error-banner');
  const cutoffSelect = document.getElementById('cutoff-select');
  const verifyToggle = document.getElementById('verify-schoolbook-toggle');
  const chunkSizeSelect = document.getElementById('chunk-size-select');

  const outputHeading = document.getElementById('output-heading');
  const resultSignBadge = document.getElementById('result-sign-badge');
  const resultDigitCount = document.getElementById('result-digit-count');
  const resultSciApprox = document.getElementById('result-sci-approx');
  const parityBadge = document.getElementById('parity-badge');
  const productChunks = document.getElementById('product-chunks');
  const productRaw = document.getElementById('product-raw');
  const btnViewChunked = document.getElementById('btn-view-chunked');
  const btnViewRaw = document.getElementById('btn-view-raw');
  const copyFeedback = document.getElementById('copy-feedback');

  const kpiKarCalls = document.getElementById('kpi-karatsuba-calls');
  const kpiKarSub = document.getElementById('kpi-karatsuba-sub');
  const kpiSchCalls = document.getElementById('kpi-schoolbook-calls');
  const kpiSchSub = document.getElementById('kpi-schoolbook-sub');
  const kpiDigitSpeedup = document.getElementById('kpi-digit-speedup');
  const kpiDigitSpeedupSub = document.getElementById('kpi-digit-speedup-sub');
  const kpiMaxDepth = document.getElementById('kpi-max-depth');
  const kpiMaxDepthSub = document.getElementById('kpi-max-depth-sub');
  const kpiAddSubOps = document.getElementById('kpi-addsub-ops');
  const kpiDuration = document.getElementById('kpi-duration');
  const kpiSchoolbookMs = document.getElementById('kpi-schoolbook-ms');

  const meterSchOpsLabel = document.getElementById('meter-schoolbook-ops-label');
  const meterSchOpsBar = document.getElementById('meter-schoolbook-ops-bar');
  const meterKarOpsLabel = document.getElementById('meter-karatsuba-ops-label');
  const meterKarOpsBar = document.getElementById('meter-karatsuba-ops-bar');
  const meterSchCallsLabel = document.getElementById('meter-schoolbook-calls-label');
  const meterSchCallsBar = document.getElementById('meter-schoolbook-calls-bar');
  const meterKarCallsLabel = document.getElementById('meter-karatsuba-calls-label');
  const meterKarCallsBar = document.getElementById('meter-karatsuba-calls-bar');
  const meterAsymN2Label = document.getElementById('meter-asym-n2-label');
  const meterAsymN2Bar = document.getElementById('meter-asym-n2-bar');
  const meterAsymKarLabel = document.getElementById('meter-asym-kar-label');
  const meterAsymKarBar = document.getElementById('meter-asym-kar-bar');
  const speedupSummary = document.getElementById('speedup-summary');

  const depthBadges = document.getElementById('depth-badges');
  const depthDistribution = document.getElementById('depth-distribution');
  const rootSplitSummary = document.getElementById('root-split-summary');
  const traceCountLabel = document.getElementById('trace-count-label');
  const traceBody = document.getElementById('trace-body');

  let lastOutput = '0';
  let viewMode = 'chunked';
  let copyTimer = null;

  function showError(message) {
    errorBanner.textContent = message;
    errorBanner.hidden = false;
  }

  function clearError() {
    errorBanner.textContent = '';
    errorBanner.hidden = true;
  }

  function updateInputMeta(textarea, metaEl, label) {
    const cleaned = EdtechAcademyKaratsubaEngine.sanitizeInput(textarea.value);
    if (!cleaned) {
      metaEl.textContent = `${label}: empty`;
      metaEl.classList.remove('is-invalid');
      return;
    }
    try {
      const norm = EdtechAcademyKaratsubaEngine.normalizeInteger(cleaned);
      const signText = norm.digits === '0' ? 'zero' : norm.sign < 0 ? 'negative (−)' : 'positive (+)';
      metaEl.textContent = `${formatNumber(norm.digits.length)} digits · ${signText}`;
      metaEl.classList.remove('is-invalid');
    } catch {
      metaEl.textContent = 'Invalid integer input (digits and optional leading +/- only)';
      metaEl.classList.add('is-invalid');
    }
  }

  function renderOutput(value, headingText, parityState) {
    lastOutput = value;
    outputHeading.textContent = headingText;
    const chunkSize = Number(chunkSizeSelect.value) || 8;
    const chunked = EdtechAcademyKaratsubaEngine.chunkDigits(value, chunkSize);

    resultSignBadge.className = 'sign-badge';
    if (chunked.sign === 0) {
      resultSignBadge.textContent = '0 ZERO';
      resultSignBadge.classList.add('is-zero');
    } else if (chunked.sign < 0) {
      resultSignBadge.textContent = '− NEGATIVE';
      resultSignBadge.classList.add('is-negative');
    } else {
      resultSignBadge.textContent = '+ POSITIVE';
      resultSignBadge.classList.add('is-positive');
    }

    resultDigitCount.textContent = `${formatNumber(chunked.totalDigits)} digit${chunked.totalDigits === 1 ? '' : 's'}`;
    resultSciApprox.textContent = EdtechAcademyKaratsubaEngine.formatScientificApprox(value, 6);

    parityBadge.className = 'parity-badge';
    if (parityState === true) {
      parityBadge.textContent = '✓ Verified vs Schoolbook O(n²)';
      parityBadge.classList.add('is-verified');
      parityBadge.hidden = false;
    } else if (parityState === false) {
      parityBadge.textContent = '✕ Parity mismatch!';
      parityBadge.classList.add('is-mismatch');
      parityBadge.hidden = false;
    } else {
      parityBadge.hidden = true;
    }

    const totalGroups = chunked.groups.length;
    const fragments = chunked.groups.map((grp, idx) => {
      const powerOffset = (totalGroups - 1 - idx) * chunked.chunkSize;
      const block = document.createElement('div');
      block.className = 'chunk-block';
      block.title = `Chunk #${idx + 1} · place value 10^${powerOffset}`;

      const idxEl = document.createElement('span');
      idxEl.className = 'chunk-index';
      idxEl.textContent = `10^${powerOffset}`;

      const valEl = document.createElement('span');
      valEl.className = 'chunk-digits';
      valEl.textContent = grp;

      block.append(idxEl, valEl);
      return block;
    });
    productChunks.replaceChildren(...fragments);
    productRaw.textContent = value;

    const isChunked = viewMode === 'chunked';
    productChunks.hidden = !isChunked;
    productRaw.hidden = isChunked;
    btnViewChunked.classList.toggle('is-active', isChunked);
    btnViewRaw.classList.toggle('is-active', !isChunked);
  }

  function renderMetrics(metrics, schoolbookDurationMs) {
    kpiKarCalls.textContent = formatNumber(metrics.karatsubaCalls);
    kpiKarSub.textContent = `${formatNumber(metrics.recursiveCalls)} splits · ${formatNumber(metrics.baseCaseCalls)} leaves`;

    kpiSchCalls.textContent = formatNumber(metrics.schoolbookSubCalls);
    kpiSchSub.textContent = 'Equivalent 4-way D&C calls';

    kpiDigitSpeedup.textContent = `${metrics.speedupRatio.toFixed(2)}×`;
    kpiDigitSpeedupSub.textContent = `${formatCompact(metrics.karatsubaOps)} vs ${formatCompact(metrics.schoolbookOps)} digit ops`;

    kpiMaxDepth.textContent = `Depth ${metrics.maxDepth}`;
    kpiMaxDepthSub.textContent = `Cutoff ${metrics.cutoff} digits · ${metrics.zeroBranchesPruned} zero-pruned`;

    kpiAddSubOps.textContent = formatNumber(metrics.addSubOps);
    kpiDuration.textContent = `${metrics.durationMs.toFixed(2)} ms`;
    kpiSchoolbookMs.textContent =
      schoolbookDurationMs === null ? '— (skipped)' : `${schoolbookDurationMs.toFixed(2)} ms`;

    // Speedup meters
    const maxOps = Math.max(1, metrics.schoolbookOps, metrics.karatsubaOps);
    const schOpsPct = Math.min(100, (metrics.schoolbookOps / maxOps) * 100);
    const karOpsPct = metrics.karatsubaOps === 0 ? 0 : Math.max(2, Math.min(100, (metrics.karatsubaOps / maxOps) * 100));
    meterSchOpsLabel.textContent = `${formatNumber(metrics.schoolbookOps)} ops (100%)`;
    meterKarOpsLabel.textContent = `${formatNumber(metrics.karatsubaOps)} ops (${((metrics.karatsubaOps / maxOps) * 100).toFixed(1)}%)`;
    meterSchOpsBar.style.width = `${schOpsPct}%`;
    meterKarOpsBar.style.width = `${karOpsPct}%`;

    const maxCalls = Math.max(1, metrics.schoolbookSubCalls, metrics.karatsubaCalls);
    const schCallsPct = (metrics.schoolbookSubCalls / maxCalls) * 100;
    const karCallsPct = Math.max(2, (metrics.karatsubaCalls / maxCalls) * 100);
    meterSchCallsLabel.textContent = `${formatNumber(metrics.schoolbookSubCalls)} calls`;
    meterKarCallsLabel.textContent = `${formatNumber(metrics.karatsubaCalls)} calls (${metrics.subCallSavingsRatio.toFixed(2)}× fewer)`;
    meterSchCallsBar.style.width = `${schCallsPct}%`;
    meterKarCallsBar.style.width = `${karCallsPct}%`;

    const maxTheo = Math.max(1, metrics.theoreticalSchoolbook, metrics.theoreticalKaratsuba);
    const theoKarPct = Math.max(2, (metrics.theoreticalKaratsuba / maxTheo) * 100);
    meterAsymN2Label.textContent = `${formatCompact(metrics.theoreticalSchoolbook)} (n²)`;
    meterAsymKarLabel.textContent = `${formatCompact(metrics.theoreticalKaratsuba)} (n^1.585 · ${metrics.theoreticalRatio.toFixed(2)}× smaller)`;
    meterAsymN2Bar.style.width = '100%';
    meterAsymKarBar.style.width = `${theoKarPct}%`;

    if (metrics.zeroShortCircuit) {
      speedupSummary.textContent = 'Zero operand detected — short-circuited in O(1) without recursion.';
    } else if (metrics.recursiveCalls === 0) {
      speedupSummary.textContent = `Operands hit base-case cutoff (${metrics.cutoff} digits) immediately; schoolbook kernel ran directly with 1.00× ratio.`;
    } else {
      const savedPct = Math.max(0, (1 - metrics.karatsubaOps / Math.max(1, metrics.schoolbookOps)) * 100);
      speedupSummary.textContent = `Karatsuba eliminated ${savedPct.toFixed(1)}% of single-digit multiplications and ran ${metrics.subCallSavingsRatio.toFixed(2)}× fewer recursive calls than 4-way divide-and-conquer.`;
    }

    // Depth badges & distribution bars
    const badgeNodes = [];
    const barNodes = [];
    const maxDepthCalls = Math.max(1, ...metrics.depthHistogram);

    metrics.depthHistogram.forEach((count, depth) => {
      const colorClass = `depth-${depth % 6}`;
      const share = (count / Math.max(1, metrics.karatsubaCalls)) * 100;

      const badge = document.createElement('span');
      badge.className = `depth-badge ${colorClass}`;
      badge.textContent = `D${depth} · ${formatNumber(count)}`;
      badgeNodes.push(badge);

      const row = document.createElement('div');
      row.className = 'depth-row';

      const pill = document.createElement('span');
      pill.className = `depth-pill ${colorClass}`;
      pill.textContent = `D${depth}`;

      const track = document.createElement('div');
      track.className = 'depth-track';
      const fill = document.createElement('div');
      fill.className = `depth-fill ${colorClass}`;
      fill.style.width = `${Math.max(2, (count / maxDepthCalls) * 100)}%`;
      track.appendChild(fill);

      const stat = document.createElement('span');
      stat.className = 'depth-stat';
      stat.textContent = `${formatNumber(count)} calls (${share.toFixed(1)}%)`;

      row.append(pill, track, stat);
      barNodes.push(row);
    });

    depthBadges.replaceChildren(...badgeNodes);
    depthDistribution.replaceChildren(...barNodes);

    // Root split summary
    if (metrics.rootSplit) {
      const s = metrics.rootSplit;
      rootSplitSummary.replaceChildren();
      const items = [
        ['Split m', `10^${s.m}`],
        ['x₁ (high)', `${s.highXDigits}d (${s.highXPreview})`],
        ['x₀ (low)', `${s.lowXDigits}d (${s.lowXPreview})`],
        ['y₁ (high)', `${s.highYDigits}d (${s.highYPreview})`],
        ['y₀ (low)', `${s.lowYDigits}d (${s.lowYPreview})`],
      ];
      items.forEach(([k, v]) => {
        const chip = document.createElement('div');
        chip.className = 'split-chip';
        const keyEl = document.createElement('span');
        keyEl.className = 'split-chip-label';
        keyEl.textContent = k;
        const valEl = document.createElement('code');
        valEl.className = 'split-chip-value';
        valEl.textContent = v;
        chip.append(keyEl, valEl);
        rootSplitSummary.appendChild(chip);
      });
    } else {
      const empty = document.createElement('span');
      empty.className = 'muted-note';
      empty.textContent = metrics.zeroShortCircuit
        ? 'No split needed — zero short-circuit.'
        : `No recursive split needed — operand length ≤ cutoff (${metrics.cutoff} digits).`;
      rootSplitSummary.replaceChildren(empty);
    }

    // Step profiler table
    traceCountLabel.textContent =
      metrics.karatsubaCalls > metrics.trace.length
        ? `Showing first ${metrics.trace.length} of ${formatNumber(metrics.karatsubaCalls)} calls`
        : `Showing all ${metrics.trace.length} calls`;

    const rows = metrics.trace.map((entry) => {
      const tr = document.createElement('tr');

      const tdIdx = document.createElement('td');
      tdIdx.className = 'mono-cell';
      tdIdx.textContent = `#${entry.index}`;

      const tdDepth = document.createElement('td');
      const dBadge = document.createElement('span');
      dBadge.className = `depth-pill depth-${entry.depth % 6}`;
      dBadge.textContent = `D${entry.depth}`;
      tdDepth.appendChild(dBadge);

      const tdRole = document.createElement('td');
      const roleSpan = document.createElement('span');
      roleSpan.className = `role-badge role-${entry.role}`;
      roleSpan.textContent = entry.role;
      tdRole.appendChild(roleSpan);

      const tdDims = document.createElement('td');
      tdDims.className = 'mono-cell';
      tdDims.textContent = `${entry.lenX}d × ${entry.lenY}d`;

      const tdSplit = document.createElement('td');
      tdSplit.className = 'mono-cell';
      tdSplit.textContent = entry.splitM > 0 ? `m=${entry.splitM}` : '—';

      const tdKind = document.createElement('td');
      const kindSpan = document.createElement('span');
      kindSpan.className = `kind-pill kind-${entry.kind}`;
      kindSpan.textContent =
        entry.kind === 'split'
          ? '3-way Split'
          : entry.kind === 'zero-pruned'
            ? 'Zero-Pruned'
            : 'Schoolbook Leaf';
      tdKind.appendChild(kindSpan);

      tr.append(tdIdx, tdDepth, tdRole, tdDims, tdSplit, tdKind);
      return tr;
    });
    traceBody.replaceChildren(...rows);
  }

  function readSanitizedInputs() {
    const cleanA = EdtechAcademyKaratsubaEngine.sanitizeInput(inputA.value);
    const cleanB = EdtechAcademyKaratsubaEngine.sanitizeInput(inputB.value);
    updateInputMeta(inputA, metaA, 'A');
    updateInputMeta(inputB, metaB, 'B');
    return { cleanA, cleanB };
  }

  function runMultiply() {
    const { cleanA, cleanB } = readSanitizedInputs();
    try {
      engine.setCutoff(Number(cutoffSelect.value));
      const res = engine.benchmark(cleanA, cleanB, { runSchoolbook: verifyToggle.checked });
      clearError();
      renderOutput(res.product, 'Product Output (A × B)', res.matches);
      renderMetrics(res.metrics, res.schoolbookDurationMs);
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
    }
  }

  function runLinearOp(mode) {
    const { cleanA, cleanB } = readSanitizedInputs();
    try {
      const value = mode === 'add' ? engine.addStrings(cleanA, cleanB) : engine.subStrings(cleanA, cleanB);
      clearError();
      const label = mode === 'add' ? 'Sum Output (A + B)' : 'Difference Output (A − B)';
      renderOutput(value, label, null);
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
    }
  }

  function flashCopy(msg) {
    copyFeedback.textContent = msg;
    copyFeedback.hidden = false;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copyFeedback.hidden = true;
    }, 1800);
  }

  async function copyText(text, label) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        flashCopy(`Copied ${label}`);
      } else {
        flashCopy('Clipboard API unavailable');
      }
    } catch {
      flashCopy('Copy blocked by browser');
    }
  }

  function applyPreset(kind) {
    const pair = buildPreset(kind);
    inputA.value = pair.a;
    inputB.value = pair.b;
    runMultiply();
  }

  document.getElementById('btn-multiply')?.addEventListener('click', runMultiply);
  document.getElementById('btn-random-128')?.addEventListener('click', () => applyPreset('128'));
  document.getElementById('btn-add')?.addEventListener('click', () => runLinearOp('add'));
  document.getElementById('btn-sub')?.addEventListener('click', () => runLinearOp('sub'));
  document.getElementById('btn-swap')?.addEventListener('click', () => {
    const tmp = inputA.value;
    inputA.value = inputB.value;
    inputB.value = tmp;
    runMultiply();
  });
  document.getElementById('btn-clear')?.addEventListener('click', () => {
    inputA.value = '0';
    inputB.value = '0';
    runMultiply();
  });

  document.getElementById('preset-buttons')?.addEventListener('click', (event) => {
    const target = event.target.closest('button[data-preset]');
    if (!target) return;
    applyPreset(target.dataset.preset);
  });

  cutoffSelect?.addEventListener('change', runMultiply);
  verifyToggle?.addEventListener('change', runMultiply);
  chunkSizeSelect?.addEventListener('change', () => {
    renderOutput(lastOutput, outputHeading.textContent, parityBadge.hidden ? null : parityBadge.classList.contains('is-verified'));
  });

  btnViewChunked?.addEventListener('click', () => {
    viewMode = 'chunked';
    productChunks.hidden = false;
    productRaw.hidden = true;
    btnViewChunked.classList.add('is-active');
    btnViewRaw.classList.remove('is-active');
  });

  btnViewRaw?.addEventListener('click', () => {
    viewMode = 'raw';
    productChunks.hidden = true;
    productRaw.hidden = false;
    btnViewChunked.classList.remove('is-active');
    btnViewRaw.classList.add('is-active');
  });

  document.getElementById('btn-copy-raw')?.addEventListener('click', () => copyText(lastOutput, 'raw integer'));
  document.getElementById('btn-copy-chunked')?.addEventListener('click', () => {
    const size = Number(chunkSizeSelect.value) || 8;
    const chunked = EdtechAcademyKaratsubaEngine.chunkDigits(lastOutput, size);
    const formatted = `${chunked.sign < 0 ? '-' : ''}${chunked.groups.join(' ')}`;
    copyText(formatted, 'chunked digits');
  });

  inputA.addEventListener('input', () => updateInputMeta(inputA, metaA, 'A'));
  inputB.addEventListener('input', () => updateInputMeta(inputB, metaB, 'B'));

  // Seed initial 128-digit operands and execute immediately.
  applyPreset('128');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUI, { once: true });
  } else {
    initUI();
  }
}

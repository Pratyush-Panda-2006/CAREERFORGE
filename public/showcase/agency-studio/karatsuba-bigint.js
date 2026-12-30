/**
 * Aetheria Studio — Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler
 *
 * Pure ES module implementing signed arbitrary-precision decimal string arithmetic:
 *   - addStrings(a, b)          : O(n) right-to-left digit addition with carry propagation
 *   - subStrings(a, b)          : O(n) right-to-left digit subtraction with borrow propagation
 *   - multiplyKaratsuba(a, b)   : O(n^1.585) divide-and-conquer multiplication (3 sub-calls)
 *   - multiplySchoolbook(a, b)  : O(n^2) baseline multiplication for direct cross-verification
 *   - getMetrics()              : Defensive snapshot of call counts, digit ops, depth & speedup
 *
 * Zero native arbitrary-precision integer types are used inside this engine.
 * All DOM rendering uses safe node-creation APIs (no HTML string injection sinks).
 */

const LOG2_3 = Math.log2(3); // ≈ 1.5849625007211563
const INTEGER_PATTERN = /^[+-]?\d+$/;
const FORMATTING_CHARS = /[\s_,]+/g;

/**
 * Strip redundant leading zeros from an unsigned decimal digit string.
 * @param {string} digits
 * @returns {string}
 */
export function stripLeadingZeros(digits) {
  let i = 0;
  const len = digits.length;
  while (i < len - 1 && digits.charCodeAt(i) === 48) {
    i += 1;
  }
  return i === 0 ? digits : digits.slice(i);
}

/**
 * Strip visual grouping characters (spaces, underscores, commas) from UI text inputs.
 * @param {string} raw
 * @returns {string}
 */
export function sanitizeIntegerInput(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(FORMATTING_CHARS, '');
}

/**
 * Strictly parse and canonicalize a signed decimal integer string.
 * Rejects non-strings, empty strings, decimals, scientific notation, and invalid characters.
 * Canonical zero is always { negative: false, digits: '0', value: '0' }.
 *
 * @param {string} raw
 * @param {string} [label='operand']
 * @returns {{ negative: boolean, digits: string, value: string }}
 */
export function normalizeIntegerString(raw, label = 'operand') {
  if (typeof raw !== 'string') {
    throw new TypeError(`Invalid ${label}: expected a decimal integer string.`);
  }
  const trimmed = raw.trim();
  if (!INTEGER_PATTERN.test(trimmed)) {
    throw new RangeError(
      `Invalid ${label}: "${trimmed.slice(0, 32)}" is not a valid base-10 integer string.`
    );
  }

  let negative = false;
  let body = trimmed;
  const firstCode = trimmed.charCodeAt(0);
  if (firstCode === 45) {
    negative = true;
    body = trimmed.slice(1);
  } else if (firstCode === 43) {
    body = trimmed.slice(1);
  }

  const digits = stripLeadingZeros(body);
  if (digits === '0') {
    return { negative: false, digits: '0', value: '0' };
  }
  return {
    negative,
    digits,
    value: negative ? `-${digits}` : digits,
  };
}

/**
 * Compare two canonical unsigned decimal digit strings.
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
export function compareMagnitudes(a, b) {
  if (a.length !== b.length) {
    return a.length < b.length ? -1 : 1;
  }
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Multiply a canonical unsigned digit string by 10^zeros.
 * @param {string} digits
 * @param {number} zeros
 * @returns {string}
 */
function shiftLeft10(digits, zeros) {
  if (digits === '0' || zeros <= 0) return digits;
  return digits + '0'.repeat(zeros);
}

/**
 * Return monotonic timestamp in milliseconds when available.
 * @returns {number}
 */
function nowMs() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

/**
 * Ensure a recursion depth bucket exists in stats.depthMap.
 * @param {object} stats
 * @param {number} depth
 */
function ensureDepthBucket(stats, depth) {
  let bucket = stats.depthMap.get(depth);
  if (!bucket) {
    bucket = {
      depth,
      calls: 0,
      splits: 0,
      baseCases: 0,
      zeroShortCircuits: 0,
    };
    stats.depthMap.set(depth, bucket);
  }
  return bucket;
}

/**
 * Add two canonical unsigned decimal digit strings.
 * @param {string} a
 * @param {string} b
 * @param {object | null} [stats=null]
 * @returns {string}
 */
function addUnsigned(a, b, stats = null) {
  const lenA = a.length;
  const lenB = b.length;
  const maxLen = lenA > lenB ? lenA : lenB;
  const out = new Array(maxLen + 1);

  let i = lenA - 1;
  let j = lenB - 1;
  let k = maxLen;
  let carry = 0;

  while (i >= 0 || j >= 0 || carry > 0) {
    const da = i >= 0 ? a.charCodeAt(i) - 48 : 0;
    const db = j >= 0 ? b.charCodeAt(j) - 48 : 0;
    const sum = da + db + carry;
    if (sum >= 10) {
      out[k] = sum - 10;
      carry = 1;
    } else {
      out[k] = sum;
      carry = 0;
    }
    i -= 1;
    j -= 1;
    k -= 1;
  }

  if (stats) {
    stats.addCalls += 1;
    stats.digitAdditions += maxLen;
  }

  const start = k + 1;
  return stripLeadingZeros(out.slice(start).join(''));
}

/**
 * Subtract canonical unsigned string b from a (requires a >= b).
 * @param {string} a
 * @param {string} b
 * @param {object | null} [stats=null]
 * @returns {string}
 */
function subUnsigned(a, b, stats = null) {
  const lenA = a.length;
  const lenB = b.length;
  const out = new Array(lenA);

  let i = lenA - 1;
  let j = lenB - 1;
  let borrow = 0;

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
    out[i] = diff;
    i -= 1;
    j -= 1;
  }

  if (stats) {
    stats.subCalls += 1;
    stats.digitSubtractions += lenA;
  }

  return stripLeadingZeros(out.join(''));
}

/**
 * Schoolbook O(lenA * lenB) unsigned digit multiplication using carry propagation per row.
 * Using Uint8Array/Int32Array avoids intermediate overflow even on 100,000+ digit operands.
 *
 * @param {string} a
 * @param {string} b
 * @param {object | null} [stats=null]
 * @returns {string}
 */
function schoolbookUnsigned(a, b, stats = null) {
  if (a === '0' || b === '0') {
    return '0';
  }
  const lenA = a.length;
  const lenB = b.length;
  const result = new Int32Array(lenA + lenB);

  for (let i = lenA - 1; i >= 0; i -= 1) {
    const da = a.charCodeAt(i) - 48;
    if (da === 0) continue;
    let carry = 0;
    for (let j = lenB - 1; j >= 0; j -= 1) {
      const db = b.charCodeAt(j) - 48;
      const idx = i + j + 1;
      const sum = result[idx] + da * db + carry;
      result[idx] = sum % 10;
      carry = (sum - result[idx]) / 10;
    }
    let idx = i;
    while (carry > 0) {
      const sum = result[idx] + carry;
      result[idx] = sum % 10;
      carry = (sum - result[idx]) / 10;
      idx -= 1;
    }
  }

  if (stats) {
    stats.karatsubaOps += lenA * lenB;
  }

  let first = 0;
  while (first < result.length - 1 && result[first] === 0) {
    first += 1;
  }
  const chars = new Array(result.length - first);
  for (let i = first; i < result.length; i += 1) {
    chars[i - first] = result[i];
  }
  return chars.join('');
}

/**
 * Signed addition over pre-normalized operands.
 * @param {{ negative: boolean, digits: string }} normA
 * @param {{ negative: boolean, digits: string }} normB
 * @param {object | null} [stats=null]
 * @returns {string}
 */
function addNormalized(normA, normB, stats = null) {
  if (normA.negative === normB.negative) {
    const mag = addUnsigned(normA.digits, normB.digits, stats);
    if (mag === '0') return '0';
    return normA.negative ? `-${mag}` : mag;
  }

  const cmp = compareMagnitudes(normA.digits, normB.digits);
  if (cmp === 0) return '0';
  if (cmp > 0) {
    const mag = subUnsigned(normA.digits, normB.digits, stats);
    return normA.negative ? `-${mag}` : mag;
  }
  const mag = subUnsigned(normB.digits, normA.digits, stats);
  return normB.negative ? `-${mag}` : mag;
}

/**
 * Truncate long digit strings into a readable preview object for UI telemetry.
 * @param {string} digits
 * @param {number} [maxChars=48]
 * @returns {{ text: string, truncated: boolean, digits: number }}
 */
export function previewDigits(digits, maxChars = 48) {
  const safe = typeof digits === 'string' ? digits : '0';
  const rawDigits = safe.startsWith('-') ? safe.length - 1 : safe.length;
  if (safe.length <= maxChars) {
    return { text: safe, truncated: false, digits: rawDigits };
  }
  const edge = Math.max(8, Math.floor((maxChars - 5) / 2));
  return {
    text: `${safe.slice(0, edge)} … ${safe.slice(-edge)}`,
    truncated: true,
    digits: rawDigits,
  };
}

/**
 * Group an integer string into right-aligned monospace chunks.
 * @param {string} value
 * @param {number} [chunkSize=8]
 * @param {string} [separator=' ']
 * @returns {{ sign: '' | '-', chunks: string[], formatted: string, digits: number }}
 */
export function formatDigitChunks(value, chunkSize = 8, separator = ' ') {
  const norm = normalizeIntegerString(value, 'value');
  const size = Math.max(1, Math.min(32, Math.floor(Number(chunkSize) || 8)));
  const digits = norm.digits;
  const chunks = [];
  for (let end = digits.length; end > 0; end -= size) {
    const start = Math.max(0, end - size);
    chunks.push(digits.slice(start, end));
  }
  chunks.reverse();
  const sign = norm.negative ? '-' : '';
  return {
    sign,
    chunks,
    formatted: `${sign}${chunks.join(separator)}`,
    digits: digits.length,
  };
}

/**
 * Generate a deterministic decimal string of exact length using a linear congruential sequence.
 * Used for reproducible presets and scaling benchmarks.
 * @param {number} length
 * @param {number} seed
 * @returns {string}
 */
export function generateDeterministicDigits(length, seed = 1337) {
  const len = Math.max(1, Math.floor(Number(length) || 1));
  let state = (Math.floor(Number(seed)) >>> 0) || 1;
  const out = new Array(len);
  for (let i = 0; i < len; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const digit = state % 10;
    out[i] = i === 0 && digit === 0 && len > 1 ? 1 + ((state >>> 4) % 9) : digit;
  }
  return out.join('');
}

/**
 * Generate a random decimal integer string of exact length using Web Crypto when available.
 * @param {number} [length=128]
 * @param {{ allowNegative?: boolean }} [options={}]
 * @returns {string}
 */
export function generateRandomDigits(length = 128, options = {}) {
  const len = Math.max(1, Math.floor(Number(length) || 128));
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Secure random source (crypto.getRandomValues) is unavailable.');
  }

  const out = new Array(len);
  const buffer = new Uint8Array(Math.max(32, Math.min(2048, len * 2)));
  let cursor = buffer.length;
  let produced = 0;

  while (produced < len) {
    if (cursor >= buffer.length) {
      cryptoObj.getRandomValues(buffer);
      cursor = 0;
    }
    const byte = buffer[cursor];
    cursor += 1;
    // Rejection-sample bytes >= 250 to eliminate modulo bias across 0..9
    if (byte >= 250) continue;
    let digit = byte % 10;
    if (produced === 0 && len > 1 && digit === 0) {
      digit = 1 + (byte % 9);
    }
    out[produced] = digit;
    produced += 1;
  }

  let sign = '';
  if (options.allowNegative) {
    const signByte = new Uint8Array(1);
    cryptoObj.getRandomValues(signByte);
    if ((signByte[0] & 1) === 1 && !(len === 1 && out[0] === 0)) {
      sign = '-';
    }
  }
  return sign + out.join('');
}

/**
 * Curated Agency Studio showcase presets.
 */
export const AGENCY_STUDIO_BIGINT_PRESETS = Object.freeze({
  showcase128: Object.freeze({
    id: 'showcase128',
    label: '128-Digit Pair',
    description: 'Balanced 128-digit operands highlighting Karatsuba split savings.',
    a: generateDeterministicDigits(128, 202607894),
    b: generateDeterministicDigits(128, 991234567),
  }),
  scale1024: Object.freeze({
    id: 'scale1024',
    label: '1,024-Digit Stress',
    description: 'Full 1,024 × 1,024 digit multiplication without native arbitrary-precision types.',
    a: generateDeterministicDigits(1024, 314159265),
    b: generateDeterministicDigits(1024, 271828182),
  }),
  asymmetric: Object.freeze({
    id: 'asymmetric',
    label: 'Asymmetric (37 × 256)',
    description: 'Uneven operand lengths exercising zero-padded high splits and early cutoffs.',
    a: generateDeterministicDigits(37, 42424242),
    b: generateDeterministicDigits(256, 86753091),
  }),
  signed: Object.freeze({
    id: 'signed',
    label: 'Signed (−160 × +160)',
    description: 'Negative × positive 160-digit integers verifying sign propagation.',
    a: `-${generateDeterministicDigits(160, 11235813)}`,
    b: generateDeterministicDigits(160, 21345589),
  }),
  carryCascade: Object.freeze({
    id: 'carryCascade',
    label: 'All-9s Carry Cascade',
    description: '(10^140 − 1)² maximizing carry chains across every digit column.',
    a: '9'.repeat(140),
    b: '9'.repeat(140),
  }),
  zeroGuard: Object.freeze({
    id: 'zeroGuard',
    label: 'Zero Short-Circuit',
    description: 'Verifies instant zero return without redundant recursion.',
    a: '0',
    b: generateDeterministicDigits(128, 7777777),
  }),
});

/**
 * Arbitrary-precision decimal string Karatsuba multiplication engine & profiler.
 */
export class AgencyStudioKaratsubaEngine {
  /**
   * @param {{ threshold?: number, maxTraceSamples?: number }} [options={}]
   */
  constructor(options = {}) {
    const threshold = options.threshold === undefined ? 16 : options.threshold;
    this.setThreshold(threshold);

    const maxTraceSamples = options.maxTraceSamples === undefined ? 24 : options.maxTraceSamples;
    this.maxTraceSamples = Math.max(0, Math.min(128, Math.floor(Number(maxTraceSamples) || 0)));

    this._metrics = this._createEmptyMetrics();
  }

  /**
   * Get the current base-case digit threshold where Karatsuba switches to schoolbook.
   * @returns {number}
   */
  getThreshold() {
    return this.threshold;
  }

  /**
   * Set the base-case digit threshold (positive integer >= 1).
   * @param {number} threshold
   */
  setThreshold(threshold) {
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError(`Invalid threshold: expected an integer >= 1, received ${threshold}.`);
    }
    this.threshold = threshold;
  }

  /**
   * Create an empty metrics record.
   * @returns {object}
   */
  _createEmptyMetrics() {
    return {
      algorithm: 'karatsuba',
      threshold: this.threshold,
      digitsA: 0,
      digitsB: 0,
      maxDigits: 0,
      productDigits: 0,
      karatsubaCalls: 0,
      karatsubaSubCalls: 0,
      recursiveSplits: 0,
      baseCaseCalls: 0,
      zeroShortCircuits: 0,
      schoolbookCalls: 0,
      schoolbookOps: 0,
      karatsubaOps: 0,
      addCalls: 0,
      subCalls: 0,
      digitAdditions: 0,
      digitSubtractions: 0,
      stepCount: 0,
      maxDepth: 0,
      speedupFactor: 1,
      reductionPercent: 0,
      theoreticalSchoolbookOps: 0,
      theoreticalKaratsubaOps: 0,
      theoreticalRatio: 1,
      durationMs: 0,
      depthBreakdown: [],
      topLevelSplit: null,
      traceSamples: [],
    };
  }

  /**
   * Add two signed arbitrary-precision decimal integer strings.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const normA = normalizeIntegerString(a, 'operand A');
    const normB = normalizeIntegerString(b, 'operand B');
    return addNormalized(normA, normB, null);
  }

  /**
   * Subtract signed arbitrary-precision decimal integer string b from a (a - b).
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const normA = normalizeIntegerString(a, 'operand A');
    const normB = normalizeIntegerString(b, 'operand B');
    const negatedB =
      normB.digits === '0'
        ? normB
        : { negative: !normB.negative, digits: normB.digits, value: normB.negative ? normB.digits : `-${normB.digits}` };
    return addNormalized(normA, negatedB, null);
  }

  /**
   * Multiply two signed arbitrary-precision decimal integer strings using schoolbook O(n^2).
   * Does not overwrite the last Karatsuba profiler metrics snapshot.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplySchoolbook(a, b) {
    const normA = normalizeIntegerString(a, 'operand A');
    const normB = normalizeIntegerString(b, 'operand B');
    if (normA.digits === '0' || normB.digits === '0') {
      return '0';
    }
    const mag = schoolbookUnsigned(normA.digits, normB.digits, null);
    if (mag === '0') return '0';
    return normA.negative !== normB.negative ? `-${mag}` : mag;
  }

  /**
   * Multiply two signed arbitrary-precision decimal integer strings using recursive Karatsuba.
   * Records detailed step, call-count, depth-level, and theoretical speedup metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplyKaratsuba(a, b) {
    const normA = normalizeIntegerString(a, 'operand A');
    const normB = normalizeIntegerString(b, 'operand B');

    const digitsA = normA.digits.length;
    const digitsB = normB.digits.length;
    const maxDigits = Math.max(digitsA, digitsB);
    const schoolbookOps = digitsA * digitsB;
    const theoreticalSchoolbookOps = maxDigits * maxDigits;
    const theoreticalKaratsubaOps = Math.pow(maxDigits, LOG2_3);
    const theoreticalRatio =
      theoreticalKaratsubaOps > 0 ? theoreticalSchoolbookOps / theoreticalKaratsubaOps : 1;

    const stats = {
      karatsubaCalls: 0,
      recursiveSplits: 0,
      baseCaseCalls: 0,
      zeroShortCircuits: 0,
      karatsubaOps: 0,
      addCalls: 0,
      subCalls: 0,
      digitAdditions: 0,
      digitSubtractions: 0,
      maxDepth: 0,
      depthMap: new Map(),
      topLevelSplit: null,
      traceSamples: [],
    };

    const start = nowMs();
    let magnitude;

    if (normA.digits === '0' || normB.digits === '0') {
      stats.karatsubaCalls = 1;
      stats.zeroShortCircuits = 1;
      const bucket = ensureDepthBucket(stats, 0);
      bucket.calls = 1;
      bucket.zeroShortCircuits = 1;
      stats.traceSamples.push({
        depth: 0,
        role: 'root',
        kind: 'zero-short-circuit',
        digitsX: digitsA,
        digitsY: digitsB,
        splitPoint: 0,
      });
      magnitude = '0';
    } else {
      magnitude = this._karatsubaRecurse(normA.digits, normB.digits, 0, 'root', stats);
    }

    const durationMs = Math.max(0, nowMs() - start);
    const product =
      magnitude === '0' ? '0' : normA.negative !== normB.negative ? `-${magnitude}` : magnitude;

    const depthBreakdown = Array.from(stats.depthMap.values()).sort((l, r) => l.depth - r.depth);
    const effectiveKaratsubaOps = stats.karatsubaOps;
    const speedupFactor =
      effectiveKaratsubaOps > 0 ? schoolbookOps / effectiveKaratsubaOps : schoolbookOps > 0 ? schoolbookOps : 1;
    const reductionPercent =
      schoolbookOps > 0 ? ((schoolbookOps - effectiveKaratsubaOps) / schoolbookOps) * 100 : 0;

    this._metrics = {
      algorithm: 'karatsuba',
      threshold: this.threshold,
      digitsA,
      digitsB,
      maxDigits,
      productDigits: magnitude.length,
      karatsubaCalls: stats.karatsubaCalls,
      karatsubaSubCalls: stats.recursiveSplits * 3,
      recursiveSplits: stats.recursiveSplits,
      baseCaseCalls: stats.baseCaseCalls,
      zeroShortCircuits: stats.zeroShortCircuits,
      schoolbookCalls: schoolbookOps,
      schoolbookOps,
      karatsubaOps: effectiveKaratsubaOps,
      addCalls: stats.addCalls,
      subCalls: stats.subCalls,
      digitAdditions: stats.digitAdditions,
      digitSubtractions: stats.digitSubtractions,
      stepCount: effectiveKaratsubaOps + stats.digitAdditions + stats.digitSubtractions,
      maxDepth: stats.maxDepth,
      speedupFactor,
      reductionPercent,
      theoreticalSchoolbookOps,
      theoreticalKaratsubaOps,
      theoreticalRatio,
      durationMs,
      depthBreakdown,
      topLevelSplit: stats.topLevelSplit,
      traceSamples: stats.traceSamples,
    };

    return product;
  }

  /**
   * Recursive unsigned Karatsuba multiplication kernel.
   * @param {string} x
   * @param {string} y
   * @param {number} depth
   * @param {string} role
   * @param {object} stats
   * @returns {string}
   */
  _karatsubaRecurse(x, y, depth, role, stats) {
    stats.karatsubaCalls += 1;
    if (depth > stats.maxDepth) {
      stats.maxDepth = depth;
    }
    const bucket = ensureDepthBucket(stats, depth);
    bucket.calls += 1;

    if (x === '0' || y === '0') {
      stats.zeroShortCircuits += 1;
      bucket.zeroShortCircuits += 1;
      if (stats.traceSamples.length < this.maxTraceSamples) {
        stats.traceSamples.push({
          depth,
          role,
          kind: 'zero-short-circuit',
          digitsX: x.length,
          digitsY: y.length,
          splitPoint: 0,
        });
      }
      return '0';
    }

    if (x.length <= this.threshold || y.length <= this.threshold) {
      stats.baseCaseCalls += 1;
      bucket.baseCases += 1;
      if (stats.traceSamples.length < this.maxTraceSamples) {
        stats.traceSamples.push({
          depth,
          role,
          kind: 'base-schoolbook',
          digitsX: x.length,
          digitsY: y.length,
          splitPoint: 0,
        });
      }
      return schoolbookUnsigned(x, y, stats);
    }

    stats.recursiveSplits += 1;
    bucket.splits += 1;

    const n = x.length > y.length ? x.length : y.length;
    const m = Math.floor(n / 2);

    const splitX = x.length > m ? x.length - m : 0;
    const splitY = y.length > m ? y.length - m : 0;

    const xHigh = splitX > 0 ? stripLeadingZeros(x.slice(0, splitX)) : '0';
    const xLow = stripLeadingZeros(x.slice(splitX));
    const yHigh = splitY > 0 ? stripLeadingZeros(y.slice(0, splitY)) : '0';
    const yLow = stripLeadingZeros(y.slice(splitY));

    if (stats.traceSamples.length < this.maxTraceSamples) {
      stats.traceSamples.push({
        depth,
        role,
        kind: 'split',
        digitsX: x.length,
        digitsY: y.length,
        splitPoint: m,
      });
    }

    const z0 = this._karatsubaRecurse(xLow, yLow, depth + 1, 'z0 (low×low)', stats);
    const z2 = this._karatsubaRecurse(xHigh, yHigh, depth + 1, 'z2 (high×high)', stats);

    const sumX = addUnsigned(xLow, xHigh, stats);
    const sumY = addUnsigned(yLow, yHigh, stats);
    const z1 = this._karatsubaRecurse(sumX, sumY, depth + 1, 'z1 (sum×sum)', stats);

    const z2PlusZ0 = addUnsigned(z2, z0, stats);
    const middle = subUnsigned(z1, z2PlusZ0, stats);

    const termHigh = shiftLeft10(z2, m * 2);
    const termMid = shiftLeft10(middle, m);
    const partial = addUnsigned(termHigh, termMid, stats);
    const combined = addUnsigned(partial, z0, stats);

    if (depth === 0) {
      stats.topLevelSplit = {
        splitPoint: m,
        maxDigits: n,
        xHigh: previewDigits(xHigh),
        xLow: previewDigits(xLow),
        yHigh: previewDigits(yHigh),
        yLow: previewDigits(yLow),
        z0: previewDigits(z0),
        z1: previewDigits(z1),
        z2: previewDigits(z2),
        middle: previewDigits(middle),
      };
    }

    return combined;
  }

  /**
   * Return a defensive clone of the latest multiplication metrics snapshot.
   * Mutating the returned object will not corrupt internal engine state.
   * @returns {object}
   */
  getMetrics() {
    const m = this._metrics;
    return {
      ...m,
      depthBreakdown: m.depthBreakdown.map((row) => ({ ...row })),
      traceSamples: m.traceSamples.map((node) => ({ ...node })),
      topLevelSplit: m.topLevelSplit
        ? {
            splitPoint: m.topLevelSplit.splitPoint,
            maxDigits: m.topLevelSplit.maxDigits,
            xHigh: { ...m.topLevelSplit.xHigh },
            xLow: { ...m.topLevelSplit.xLow },
            yHigh: { ...m.topLevelSplit.yHigh },
            yLow: { ...m.topLevelSplit.yLow },
            z0: { ...m.topLevelSplit.z0 },
            z1: { ...m.topLevelSplit.z1 },
            z2: { ...m.topLevelSplit.z2 },
            middle: { ...m.topLevelSplit.middle },
          }
        : null,
    };
  }
}

/**
 * Run deterministic scaling benchmarks across multiple operand digit sizes.
 * @param {number[]} [sizes=[16, 32, 64, 128, 256, 512, 1024]]
 * @param {number} [threshold=16]
 * @returns {Array<object>}
 */
export function runScaleBenchmarkMatrix(sizes = [16, 32, 64, 128, 256, 512, 1024], threshold = 16) {
  const benchEngine = new AgencyStudioKaratsubaEngine({ threshold, maxTraceSamples: 0 });
  const rows = [];
  for (const size of sizes) {
    const a = generateDeterministicDigits(size, 100000 + size * 31);
    const b = generateDeterministicDigits(size, 500000 + size * 73);
    benchEngine.multiplyKaratsuba(a, b);
    const metrics = benchEngine.getMetrics();
    rows.push({
      digits: size,
      productDigits: metrics.productDigits,
      schoolbookOps: metrics.schoolbookOps,
      karatsubaOps: metrics.karatsubaOps,
      karatsubaCalls: metrics.karatsubaCalls,
      maxDepth: metrics.maxDepth,
      speedupFactor: metrics.speedupFactor,
      reductionPercent: metrics.reductionPercent,
      theoreticalRatio: metrics.theoreticalRatio,
      durationMs: metrics.durationMs,
    });
  }
  return rows;
}

/**
 * Format large integer counts concisely for compact UI badges.
 * @param {number} n
 * @returns {string}
 */
function formatCount(n) {
  return Math.round(n).toLocaleString('en-US');
}

/**
 * Create a styled HTML element safely via DOM APIs.
 * @param {string} tag
 * @param {string} [className='']
 * @param {string} [text='']
 * @returns {HTMLElement}
 */
function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Mount interactive Agency Studio Karatsuba UI when loaded in a browser document.
 */
export function initKaratsubaStudio() {
  if (typeof document === 'undefined') return;
  const root = document.querySelector('[data-karatsuba-studio]');
  if (!root || root.dataset.initialized === 'true') return;
  root.dataset.initialized = 'true';

  const inputA = document.getElementById('kb-input-a');
  const inputB = document.getElementById('kb-input-b');
  const digitsBadgeA = document.getElementById('kb-digits-a');
  const digitsBadgeB = document.getElementById('kb-digits-b');
  const thresholdSelect = document.getElementById('kb-threshold');
  const chunkSizeSelect = document.getElementById('kb-chunk-size');
  const crossCheckToggle = document.getElementById('kb-crosscheck');

  const btnMultiply = document.getElementById('kb-multiply-btn');
  const btnRandom128 = document.getElementById('kb-random-128-btn');
  const btnSwap = document.getElementById('kb-swap-btn');
  const btnClear = document.getElementById('kb-clear-btn');
  const btnCopy = document.getElementById('kb-copy-btn');
  const btnRunAdd = document.getElementById('kb-add-btn');
  const btnRunSub = document.getElementById('kb-sub-btn');
  const btnBenchmarkMatrix = document.getElementById('kb-benchmark-btn');
  const genButtons = document.querySelectorAll('[data-generate-digits]');
  const presetButtons = document.querySelectorAll('[data-preset]');

  const statusBanner = document.getElementById('kb-status-banner');
  const statusMsg = document.getElementById('kb-status-msg');

  const metricCalls = document.getElementById('kb-metric-calls');
  const metricCallsSub = document.getElementById('kb-metric-calls-sub');
  const metricOps = document.getElementById('kb-metric-ops');
  const metricOpsSub = document.getElementById('kb-metric-ops-sub');
  const metricSpeedup = document.getElementById('kb-metric-speedup');
  const metricSpeedupSub = document.getElementById('kb-metric-speedup-sub');
  const metricDepth = document.getElementById('kb-metric-depth');
  const metricDepthSub = document.getElementById('kb-metric-depth-sub');

  const meterSchoolbook = document.getElementById('kb-meter-schoolbook');
  const meterSchoolbookLabel = document.getElementById('kb-meter-schoolbook-label');
  const meterKaratsuba = document.getElementById('kb-meter-karatsuba');
  const meterKaratsubaLabel = document.getElementById('kb-meter-karatsuba-label');
  const meterTheo = document.getElementById('kb-meter-theo');
  const meterTheoLabel = document.getElementById('kb-meter-theo-label');

  const outputSignBadge = document.getElementById('kb-output-sign');
  const outputDigitsBadge = document.getElementById('kb-output-digits');
  const outputVerifyBadge = document.getElementById('kb-output-verify');
  const chunkContainer = document.getElementById('kb-product-chunks');
  const rawOutput = document.getElementById('kb-product-raw');

  const auxResultPanel = document.getElementById('kb-aux-panel');
  const auxResultTitle = document.getElementById('kb-aux-title');
  const auxResultChunks = document.getElementById('kb-aux-chunks');

  const depthBadgesContainer = document.getElementById('kb-depth-badges');
  const splitInspector = document.getElementById('kb-split-inspector');
  const benchTableBody = document.getElementById('kb-bench-tbody');

  const engine = new AgencyStudioKaratsubaEngine({
    threshold: Number(thresholdSelect?.value) || 16,
  });

  let lastProduct = '0';

  function setStatus(message, tone = 'info') {
    if (!statusBanner || !statusMsg) return;
    statusBanner.dataset.tone = tone;
    statusMsg.textContent = message;
  }

  function updateInputBadges() {
    const cleanA = sanitizeIntegerInput(inputA?.value || '');
    const cleanB = sanitizeIntegerInput(inputB?.value || '');
    const countDigits = (s) => {
      if (!INTEGER_PATTERN.test(s)) return null;
      const body = s.startsWith('-') || s.startsWith('+') ? s.slice(1) : s;
      return stripLeadingZeros(body).length;
    };
    const lenA = countDigits(cleanA);
    const lenB = countDigits(cleanB);
    if (digitsBadgeA) {
      digitsBadgeA.textContent = lenA === null ? 'Invalid' : `${formatCount(lenA)} digit${lenA === 1 ? '' : 's'}`;
      digitsBadgeA.dataset.valid = lenA === null ? 'false' : 'true';
    }
    if (digitsBadgeB) {
      digitsBadgeB.textContent = lenB === null ? 'Invalid' : `${formatCount(lenB)} digit${lenB === 1 ? '' : 's'}`;
      digitsBadgeB.dataset.valid = lenB === null ? 'false' : 'true';
    }
  }

  function renderChunkBlocks(container, value, chunkSize) {
    if (!container) return;
    const grouped = formatDigitChunks(value, chunkSize, ' ');
    const frag = document.createDocumentFragment();
    if (grouped.sign === '-') {
      frag.appendChild(el('span', 'digit-chunk digit-sign', '−'));
    }
    grouped.chunks.forEach((chunk, index) => {
      const chip = el('span', index % 2 === 0 ? 'digit-chunk' : 'digit-chunk is-alt', chunk);
      chip.setAttribute('data-chunk-index', String(index));
      frag.appendChild(chip);
    });
    container.replaceChildren(frag);
  }

  function renderProduct(value) {
    lastProduct = value;
    const chunkSize = Number(chunkSizeSelect?.value) || 8;
    const isNeg = value.startsWith('-');
    const isZero = value === '0';
    const digitLen = isNeg ? value.length - 1 : value.length;

    if (outputSignBadge) {
      outputSignBadge.textContent = isZero ? 'ZERO' : isNeg ? 'NEGATIVE (−)' : 'POSITIVE (+)';
      outputSignBadge.dataset.sign = isZero ? 'zero' : isNeg ? 'neg' : 'pos';
    }
    if (outputDigitsBadge) {
      outputDigitsBadge.textContent = `${formatCount(digitLen)} digits`;
    }
    renderChunkBlocks(chunkContainer, value, chunkSize);
    if (rawOutput) {
      rawOutput.value = value;
    }
  }

  function renderMetrics(metrics) {
    if (metricCalls) {
      metricCalls.textContent = `${formatCount(metrics.karatsubaCalls)} calls`;
    }
    if (metricCallsSub) {
      metricCallsSub.textContent =
        `${formatCount(metrics.recursiveSplits)} splits · ${formatCount(metrics.baseCaseCalls)} leaves · ${formatCount(metrics.zeroShortCircuits)} zero-cuts`;
    }
    if (metricOps) {
      metricOps.textContent = `${formatCount(metrics.karatsubaOps)} ops`;
    }
    if (metricOpsSub) {
      metricOpsSub.textContent =
        `vs ${formatCount(metrics.schoolbookOps)} schoolbook · ${formatCount(metrics.digitAdditions)} add / ${formatCount(metrics.digitSubtractions)} sub`;
    }
    if (metricSpeedup) {
      metricSpeedup.textContent = `${metrics.speedupFactor.toFixed(2)}×`;
    }
    if (metricSpeedupSub) {
      const sign = metrics.reductionPercent >= 0 ? '−' : '+';
      metricSpeedupSub.textContent =
        `${sign}${Math.abs(metrics.reductionPercent).toFixed(1)}% digit ops · ${metrics.durationMs.toFixed(2)} ms`;
    }
    if (metricDepth) {
      metricDepth.textContent = `Depth ${metrics.maxDepth}`;
    }
    if (metricDepthSub) {
      metricDepthSub.textContent =
        `cutoff ≤ ${metrics.threshold} digits · ${formatCount(metrics.karatsubaSubCalls)} child spawns`;
    }

    // Update Schoolbook vs Karatsuba speedup meters
    const peak = Math.max(metrics.schoolbookOps, metrics.karatsubaOps, 1);
    const schoolbookPct = (metrics.schoolbookOps / peak) * 100;
    const karatsubaPct = (metrics.karatsubaOps / peak) * 100;
    const theoPeak = Math.max(metrics.theoreticalSchoolbookOps, metrics.theoreticalKaratsubaOps, 1);
    const theoPct = (metrics.theoreticalKaratsubaOps / theoPeak) * 100;

    if (meterSchoolbook) meterSchoolbook.style.width = `${Math.max(2, schoolbookPct).toFixed(1)}%`;
    if (meterSchoolbookLabel) {
      meterSchoolbookLabel.textContent = `${formatCount(metrics.schoolbookOps)} digit ops (100% baseline)`;
    }
    if (meterKaratsuba) meterKaratsuba.style.width = `${Math.max(metrics.karatsubaOps === 0 ? 0 : 2, karatsubaPct).toFixed(1)}%`;
    if (meterKaratsubaLabel) {
      const pctOfSchoolbook = metrics.schoolbookOps > 0 ? (metrics.karatsubaOps / metrics.schoolbookOps) * 100 : 0;
      meterKaratsubaLabel.textContent =
        `${formatCount(metrics.karatsubaOps)} digit ops (${pctOfSchoolbook.toFixed(1)}% of O(n²))`;
    }
    if (meterTheo) meterTheo.style.width = `${Math.max(2, theoPct).toFixed(1)}%`;
    if (meterTheoLabel) {
      meterTheoLabel.textContent =
        `n^1.585 ≈ ${formatCount(metrics.theoreticalKaratsubaOps)} (${metrics.theoreticalRatio.toFixed(2)}× asymptotic ratio)`;
    }

    renderDepthBadges(metrics.depthBreakdown, metrics.maxDepth);
    renderTopLevelSplit(metrics.topLevelSplit);
  }

  function renderDepthBadges(depthRows, maxDepth) {
    if (!depthBadgesContainer) return;
    if (!depthRows.length) {
      depthBadgesContainer.replaceChildren(el('p', 'empty-note', 'Run a multiplication to inspect recursion depth levels.'));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const row of depthRows) {
      const badge = el('div', row.depth === maxDepth ? 'depth-badge is-max' : 'depth-badge');
      badge.appendChild(el('span', 'depth-pill', `d=${row.depth}`));
      badge.appendChild(el('strong', 'depth-calls', `${formatCount(row.calls)} call${row.calls === 1 ? '' : 's'}`));
      const parts = [];
      if (row.splits > 0) parts.push(`${formatCount(row.splits)} split`);
      if (row.baseCases > 0) parts.push(`${formatCount(row.baseCases)} leaf`);
      if (row.zeroShortCircuits > 0) parts.push(`${formatCount(row.zeroShortCircuits)} zero`);
      badge.appendChild(el('span', 'depth-meta', parts.join(' · ') || 'terminal'));
      frag.appendChild(badge);
    }
    depthBadgesContainer.replaceChildren(frag);
  }

  function renderTopLevelSplit(split) {
    if (!splitInspector) return;
    if (!split) {
      splitInspector.replaceChildren(
        el(
          'p',
          'empty-note',
          'Solved directly via base-case schoolbook multiplication or zero short-circuit (no top-level divide step needed).'
        )
      );
      return;
    }
    const items = [
      ['xHigh', split.xHigh, 'High half of A'],
      ['xLow', split.xLow, 'Low half of A'],
      ['yHigh', split.yHigh, 'High half of B'],
      ['yLow', split.yLow, 'Low half of B'],
      ['z0 = xLow × yLow', split.z0, 'Sub-call 1'],
      ['z2 = xHigh × yHigh', split.z2, 'Sub-call 2'],
      ['z1 = (xL+xH)(yL+yH)', split.z1, 'Sub-call 3'],
      ['mid = z1 − z2 − z0', split.middle, 'Cross term × 10^m'],
    ];

    const header = el(
      'p',
      'split-meta-line',
      `Root split at m = ${formatCount(split.splitPoint)} digits (max operand n = ${formatCount(split.maxDigits)} digits)`
    );
    const grid = el('div', 'split-grid');
    for (const [label, preview, tag] of items) {
      const card = el('div', 'split-card');
      const head = el('div', 'split-card-head');
      head.appendChild(el('span', 'split-label', label));
      head.appendChild(el('span', 'split-tag', `${tag} · ${formatCount(preview.digits)}d`));
      card.appendChild(head);
      card.appendChild(el('code', 'split-value', preview.text));
      grid.appendChild(card);
    }
    splitInspector.replaceChildren(header, grid);
  }

  function renderBenchmarkMatrix(rows) {
    if (!benchTableBody) return;
    const frag = document.createDocumentFragment();
    for (const row of rows) {
      const tr = document.createElement('tr');
      tr.appendChild(el('td', 'mono-cell', `${formatCount(row.digits)}d`));
      tr.appendChild(el('td', 'mono-cell', formatCount(row.schoolbookOps)));
      tr.appendChild(el('td', 'mono-cell', formatCount(row.karatsubaOps)));
      tr.appendChild(el('td', 'mono-cell', `${formatCount(row.karatsubaCalls)} (d≤${row.maxDepth})`));
      const speedTd = el('td', 'mono-cell');
      const speedBadge = el(
        'span',
        row.speedupFactor >= 1 ? 'speed-pill is-gain' : 'speed-pill',
        `${row.speedupFactor.toFixed(2)}×`
      );
      speedTd.appendChild(speedBadge);
      tr.appendChild(speedTd);
      tr.appendChild(el('td', 'mono-cell', `${row.theoreticalRatio.toFixed(2)}×`));
      tr.appendChild(el('td', 'mono-cell', `${row.durationMs.toFixed(2)} ms`));
      frag.appendChild(tr);
    }
    benchTableBody.replaceChildren(frag);
  }

  function runMultiply() {
    const cleanA = sanitizeIntegerInput(inputA?.value || '');
    const cleanB = sanitizeIntegerInput(inputB?.value || '');
    updateInputBadges();

    if (!cleanA || !cleanB) {
      setStatus('Please enter both integer A and integer B (digits with optional leading + or −).', 'warn');
      return;
    }

    try {
      engine.setThreshold(Number(thresholdSelect?.value) || 16);
      const product = engine.multiplyKaratsuba(cleanA, cleanB);
      const metrics = engine.getMetrics();
      renderProduct(product);
      renderMetrics(metrics);

      let verifyText = 'Cross-check off';
      let verifyState = 'idle';
      if (crossCheckToggle?.checked) {
        if (metrics.maxDigits <= 1024) {
          const sbProduct = engine.multiplySchoolbook(cleanA, cleanB);
          if (sbProduct === product) {
            verifyText = 'Schoolbook ✓ Exact Match';
            verifyState = 'ok';
          } else {
            verifyText = 'Mismatch Detected';
            verifyState = 'error';
          }
        } else {
          verifyText = 'Skipped (>1,024d)';
          verifyState = 'idle';
        }
      }

      if (outputVerifyBadge) {
        outputVerifyBadge.textContent = verifyText;
        outputVerifyBadge.dataset.state = verifyState;
      }

      const statusTone = verifyState === 'error' ? 'error' : 'ok';
      setStatus(
        `Multiplied ${formatCount(metrics.digitsA)}d × ${formatCount(metrics.digitsB)}d → ` +
          `${formatCount(metrics.productDigits)}d in ${metrics.durationMs.toFixed(2)} ms ` +
          `(${formatCount(metrics.karatsubaCalls)} calls, ${metrics.speedupFactor.toFixed(2)}× vs schoolbook).`,
        statusTone
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Unable to multiply operands.', 'error');
    }
  }

  function runAuxOperation(op) {
    const cleanA = sanitizeIntegerInput(inputA?.value || '');
    const cleanB = sanitizeIntegerInput(inputB?.value || '');
    updateInputBadges();
    try {
      const value = op === 'add' ? engine.addStrings(cleanA, cleanB) : engine.subStrings(cleanA, cleanB);
      if (auxResultPanel) auxResultPanel.hidden = false;
      if (auxResultTitle) {
        const len = value.startsWith('-') ? value.length - 1 : value.length;
        auxResultTitle.textContent = `${op === 'add' ? 'Sum (A + B)' : 'Difference (A − B)'} · ${formatCount(len)} digits`;
      }
      renderChunkBlocks(auxResultChunks, value, Number(chunkSizeSelect?.value) || 8);
      setStatus(`Computed ${op === 'add' ? 'A + B' : 'A − B'} using string-digit arithmetic.`, 'ok');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Unable to compute operation.', 'error');
    }
  }

  function populateRandomPair(length) {
    const a = generateRandomDigits(length);
    const b = generateRandomDigits(length);
    if (inputA) inputA.value = a;
    if (inputB) inputB.value = b;
    updateInputBadges();
    runMultiply();
  }

  function applyPreset(presetKey) {
    const preset = AGENCY_STUDIO_BIGINT_PRESETS[presetKey];
    if (!preset) return;
    if (inputA) inputA.value = preset.a;
    if (inputB) inputB.value = preset.b;
    updateInputBadges();
    runMultiply();
  }

  btnMultiply?.addEventListener('click', runMultiply);
  btnRandom128?.addEventListener('click', () => populateRandomPair(128));
  btnSwap?.addEventListener('click', () => {
    if (!inputA || !inputB) return;
    const prevA = inputA.value;
    inputA.value = inputB.value;
    inputB.value = prevA;
    updateInputBadges();
    runMultiply();
  });
  btnClear?.addEventListener('click', () => {
    if (inputA) inputA.value = '';
    if (inputB) inputB.value = '';
    if (auxResultPanel) auxResultPanel.hidden = true;
    updateInputBadges();
    setStatus('Inputs cleared. Enter integers or generate a 128-digit pair.', 'info');
  });
  btnCopy?.addEventListener('click', async () => {
    try {
      if (globalThis.navigator?.clipboard?.writeText) {
        await globalThis.navigator.clipboard.writeText(lastProduct);
      } else if (rawOutput) {
        rawOutput.select();
      }
      setStatus(`Copied ${formatCount(lastProduct.startsWith('-') ? lastProduct.length - 1 : lastProduct.length)}-digit product to clipboard.`, 'ok');
    } catch {
      if (rawOutput) rawOutput.select();
      setStatus('Clipboard access unavailable — product selected in raw output box.', 'warn');
    }
  });
  btnRunAdd?.addEventListener('click', () => runAuxOperation('add'));
  btnRunSub?.addEventListener('click', () => runAuxOperation('sub'));
  btnBenchmarkMatrix?.addEventListener('click', () => {
    const threshold = Number(thresholdSelect?.value) || 16;
    const rows = runScaleBenchmarkMatrix([16, 32, 64, 128, 256, 512, 1024], threshold);
    renderBenchmarkMatrix(rows);
    setStatus(`Completed live scaling benchmark across 16 → 1,024 digits (cutoff ≤ ${threshold}).`, 'ok');
  });

  genButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const len = Number(btn.getAttribute('data-generate-digits')) || 128;
      populateRandomPair(len);
    });
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-preset');
      if (key) applyPreset(key);
    });
  });

  thresholdSelect?.addEventListener('change', runMultiply);
  chunkSizeSelect?.addEventListener('change', () => renderProduct(lastProduct));
  crossCheckToggle?.addEventListener('change', runMultiply);

  [inputA, inputB].forEach((field) => {
    field?.addEventListener('input', updateInputBadges);
    field?.addEventListener('keydown', (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        runMultiply();
      }
    });
  });

  // Boot with 128-digit Agency Studio showcase preset and initial benchmark matrix
  applyPreset('showcase128');
  renderBenchmarkMatrix(runScaleBenchmarkMatrix([16, 32, 64, 128, 256, 512, 1024], Number(thresholdSelect?.value) || 16));
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initKaratsubaStudio, { once: true });
  } else {
    initKaratsubaStudio();
  }
}

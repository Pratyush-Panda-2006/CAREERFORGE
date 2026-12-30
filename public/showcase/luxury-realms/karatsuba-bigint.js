/**
 * Luxury Realms — Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler
 *
 * Implements signed decimal string arithmetic and recursive Karatsuba multiplication
 * capable of multiplying 1,000+ digit integers without native large-integer primitives.
 */

const LOG2_OF_3 = Math.log2(3); // ≈ 1.584962500721156
const DECIMAL_INT_RE = /^([+-]?)(\d+)$/;

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function stripLeadingZeros(digits) {
  let idx = 0;
  const last = digits.length - 1;
  while (idx < last && digits.charCodeAt(idx) === 48) {
    idx++;
  }
  return idx === 0 ? digits : digits.slice(idx);
}

function parseSignedInteger(value, label = 'value') {
  if (typeof value !== 'string') {
    throw new TypeError(`Expected ${label} to be a decimal integer string, received ${typeof value}.`);
  }
  const trimmed = value.trim();
  const match = DECIMAL_INT_RE.exec(trimmed);
  if (!match) {
    throw new RangeError(`Invalid decimal integer string for ${label}: "${trimmed.slice(0, 32)}".`);
  }
  const sign = match[1] === '-' ? -1 : 1;
  const digits = stripLeadingZeros(match[2]);
  return {
    negative: digits !== '0' && sign === -1,
    digits,
  };
}

function compareUnsigned(a, b) {
  const cleanA = stripLeadingZeros(a);
  const cleanB = stripLeadingZeros(b);
  if (cleanA.length !== cleanB.length) {
    return cleanA.length < cleanB.length ? -1 : 1;
  }
  if (cleanA === cleanB) return 0;
  return cleanA < cleanB ? -1 : 1;
}

function addUnsigned(a, b) {
  let i = a.length - 1;
  let j = b.length - 1;
  let carry = 0;
  const chunks = [];

  while (i >= 0 || j >= 0 || carry > 0) {
    const digitA = i >= 0 ? a.charCodeAt(i) - 48 : 0;
    const digitB = j >= 0 ? b.charCodeAt(j) - 48 : 0;
    const sum = digitA + digitB + carry;
    carry = sum >= 10 ? 1 : 0;
    chunks.push(sum >= 10 ? sum - 10 : sum);
    i--;
    j--;
  }

  let out = '';
  for (let k = chunks.length - 1; k >= 0; k--) {
    out += String(chunks[k]);
  }
  return stripLeadingZeros(out);
}

/**
 * Computes a - b for unsigned decimal strings assuming a >= b.
 */
function subUnsigned(a, b) {
  let i = a.length - 1;
  let j = b.length - 1;
  let borrow = 0;
  const digits = [];

  while (i >= 0) {
    const digitA = a.charCodeAt(i) - 48;
    const digitB = j >= 0 ? b.charCodeAt(j) - 48 : 0;
    let diff = digitA - digitB - borrow;
    if (diff < 0) {
      diff += 10;
      borrow = 1;
    } else {
      borrow = 0;
    }
    digits.push(diff);
    i--;
    j--;
  }

  let out = '';
  for (let k = digits.length - 1; k >= 0; k--) {
    out += String(digits[k]);
  }
  return stripLeadingZeros(out);
}

function shiftLeft(digits, zeros) {
  if (zeros <= 0 || digits === '0') return digits;
  return digits + '0'.repeat(zeros);
}

function createEmptyMetrics(baseThreshold) {
  return {
    karatsubaCalls: 0,
    internalCalls: 0,
    leafCalls: 0,
    zeroShortCircuits: 0,
    leafDigitOps: 0,
    schoolbookOps: 0,
    theoreticalKaratsubaOps: 0,
    addSubOps: 0,
    shiftOps: 0,
    maxDepth: 0,
    depthCounts: [],
    baseThreshold,
    digitsA: 0,
    digitsB: 0,
    maxDigits: 0,
    productDigits: 0,
    isNegative: false,
    speedupRatio: 0,
    callSavingsPercent: 0,
    elapsedMs: 0,
    sampleTree: [],
  };
}

export function formatDigitChunks(value, chunkSize = 4) {
  const parsed = parseSignedInteger(value, 'chunk input');
  const size = Math.max(1, Math.floor(chunkSize));
  const digits = parsed.digits;
  const chunks = [];
  for (let end = digits.length; end > 0; end -= size) {
    const start = Math.max(0, end - size);
    chunks.push(digits.slice(start, end));
  }
  chunks.reverse();
  return {
    negative: parsed.negative,
    chunks,
    totalDigits: digits.length,
  };
}

export function formatCompactNumber(value) {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return value.toLocaleString('en-US');
  return String(Math.round(value));
}

export class LuxuryRealmsKaratsubaEngine {
  /**
   * @param {{ baseThreshold?: number }} [options]
   */
  constructor(options = {}) {
    const threshold = options.baseThreshold ?? 8;
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError(`baseThreshold must be a positive integer, received ${threshold}.`);
    }
    this.baseThreshold = threshold;
    this._metrics = createEmptyMetrics(this.baseThreshold);
  }

  /**
   * Updates the schoolbook base-case cutoff length.
   * @param {number} threshold
   */
  setBaseThreshold(threshold) {
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError(`baseThreshold must be a positive integer, received ${threshold}.`);
    }
    this.baseThreshold = threshold;
  }

  /**
   * Normalizes a signed decimal integer string (strips whitespace, leading zeros, and -0).
   * @param {string} value
   * @returns {string}
   */
  normalize(value) {
    const parsed = parseSignedInteger(value);
    return parsed.negative ? `-${parsed.digits}` : parsed.digits;
  }

  /**
   * Compares absolute magnitudes of two signed decimal integer strings.
   * Returns -1 if |a| < |b|, 0 if equal, 1 if |a| > |b|.
   * @param {string} a
   * @param {string} b
   * @returns {number}
   */
  absCompare(a, b) {
    const parsedA = parseSignedInteger(a, 'a');
    const parsedB = parseSignedInteger(b, 'b');
    return compareUnsigned(parsedA.digits, parsedB.digits);
  }

  /**
   * Signed arbitrary-precision decimal string addition: a + b.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');

    if (pa.negative === pb.negative) {
      const mag = addUnsigned(pa.digits, pb.digits);
      return pa.negative && mag !== '0' ? `-${mag}` : mag;
    }

    const cmp = compareUnsigned(pa.digits, pb.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const mag = subUnsigned(pa.digits, pb.digits);
      return pa.negative && mag !== '0' ? `-${mag}` : mag;
    }
    const mag = subUnsigned(pb.digits, pa.digits);
    return pb.negative && mag !== '0' ? `-${mag}` : mag;
  }

  /**
   * Signed arbitrary-precision decimal string subtraction: a - b.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const pb = parseSignedInteger(b, 'b');
    const negatedB = pb.digits === '0' ? '0' : pb.negative ? pb.digits : `-${pb.digits}`;
    return this.addStrings(a, negatedB);
  }

  /**
   * Standard O(n * m) schoolbook multiplication on signed decimal strings.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplySchoolbook(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');
    if (pa.digits === '0' || pb.digits === '0') return '0';
    const mag = this._schoolbookUnsigned(pa.digits, pb.digits, false);
    return pa.negative !== pb.negative ? `-${mag}` : mag;
  }

  /**
   * Arbitrary-precision recursive Karatsuba multiplication: a * b.
   * Resets and populates profiler metrics retrievable via getMetrics().
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplyKaratsuba(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');

    const metrics = createEmptyMetrics(this.baseThreshold);
    metrics.digitsA = pa.digits.length;
    metrics.digitsB = pb.digits.length;
    metrics.maxDigits = Math.max(pa.digits.length, pb.digits.length);
    metrics.schoolbookOps = pa.digits.length * pb.digits.length;
    metrics.theoreticalKaratsubaOps = Math.max(
      1,
      Math.round(Math.pow(metrics.maxDigits, LOG2_OF_3))
    );
    this._metrics = metrics;

    const startTime = nowMs();
    let mag;
    if (pa.digits === '0' || pb.digits === '0') {
      metrics.karatsubaCalls = 1;
      metrics.leafCalls = 1;
      metrics.zeroShortCircuits = 1;
      metrics.depthCounts = [1];
      metrics.sampleTree.push({
        depth: 0,
        role: 'root',
        lenA: pa.digits.length,
        lenB: pb.digits.length,
        leaf: true,
        zero: true,
      });
      mag = '0';
    } else {
      mag = this._karatsubaUnsigned(pa.digits, pb.digits, 0, 'root');
    }
    const elapsedMs = Math.max(0, nowMs() - startTime);

    const isNegative = mag !== '0' && pa.negative !== pb.negative;
    metrics.isNegative = isNegative;
    metrics.productDigits = mag.length;
    metrics.elapsedMs = Number(elapsedMs.toFixed(3));

    const effectiveWork = Math.max(1, metrics.leafDigitOps);
    metrics.speedupRatio =
      metrics.zeroShortCircuits === 1 && metrics.karatsubaCalls === 1
        ? 1
        : Number((metrics.schoolbookOps / effectiveWork).toFixed(2));
    metrics.callSavingsPercent =
      metrics.schoolbookOps > 0
        ? Number((((metrics.schoolbookOps - metrics.leafDigitOps) / metrics.schoolbookOps) * 100).toFixed(1))
        : 0;

    return isNegative ? `-${mag}` : mag;
  }

  /**
   * Returns an immutable-safe snapshot of metrics from the most recent multiplyKaratsuba call.
   */
  getMetrics() {
    return {
      ...this._metrics,
      depthCounts: this._metrics.depthCounts.slice(),
      sampleTree: this._metrics.sampleTree.map((node) => ({ ...node })),
    };
  }

  /**
   * Generates a random exact-length decimal integer string.
   * @param {number} digits
   * @param {{ negative?: boolean, allowNegative?: boolean }} [options]
   * @returns {string}
   */
  static generateRandomInteger(digits, options = {}) {
    if (!Number.isInteger(digits) || digits < 1) {
      throw new RangeError(`digits must be a positive integer, received ${digits}.`);
    }
    const chars = new Array(digits);
    if (digits === 1) {
      chars[0] = String(Math.floor(Math.random() * 10));
    } else {
      chars[0] = String(1 + Math.floor(Math.random() * 9));
      for (let i = 1; i < digits; i++) {
        chars[i] = String(Math.floor(Math.random() * 10));
      }
    }
    const value = chars.join('');
    if (value === '0') return '0';
    if (options.negative || (options.allowNegative && Math.random() < 0.5)) {
      return `-${value}`;
    }
    return value;
  }

  /**
   * Runs a scaling sweep comparing schoolbook O(n^2) vs Karatsuba O(n^1.585) work across sizes.
   * @param {number[]} [sizes]
   */
  benchmarkSweep(sizes = [16, 32, 64, 128, 256, 512, 1024]) {
    const results = [];
    for (const size of sizes) {
      const a = LuxuryRealmsKaratsubaEngine.generateRandomInteger(size);
      const b = LuxuryRealmsKaratsubaEngine.generateRandomInteger(size);
      const product = this.multiplyKaratsuba(a, b);
      const metrics = this.getMetrics();
      results.push({
        size,
        productDigits: product.length,
        karatsubaCalls: metrics.karatsubaCalls,
        leafDigitOps: metrics.leafDigitOps,
        schoolbookOps: metrics.schoolbookOps,
        theoreticalKaratsubaOps: metrics.theoreticalKaratsubaOps,
        maxDepth: metrics.maxDepth,
        speedupRatio: metrics.speedupRatio,
        callSavingsPercent: metrics.callSavingsPercent,
        elapsedMs: metrics.elapsedMs,
      });
    }
    return results;
  }

  /**
   * @param {string} a
   * @param {string} b
   * @param {number} depth
   * @param {string} role
   * @returns {string}
   */
  _karatsubaUnsigned(a, b, depth, role) {
    const m = this._metrics;
    m.karatsubaCalls++;
    if (depth > m.maxDepth) m.maxDepth = depth;
    m.depthCounts[depth] = (m.depthCounts[depth] || 0) + 1;

    const recordNode = depth <= 3 && m.sampleTree.length < 40;

    if (a === '0' || b === '0') {
      m.leafCalls++;
      m.zeroShortCircuits++;
      if (recordNode) {
        m.sampleTree.push({ depth, role, lenA: a.length, lenB: b.length, leaf: true, zero: true });
      }
      return '0';
    }

    const maxLen = Math.max(a.length, b.length);
    // Splitting at ceil(maxLen / 2) for maxLen >= 4 mathematically guarantees
    // high, low, and (high + low) are all strictly shorter than maxLen.
    if (a.length <= this.baseThreshold || b.length <= this.baseThreshold || maxLen < 4) {
      m.leafCalls++;
      if (recordNode) {
        m.sampleTree.push({ depth, role, lenA: a.length, lenB: b.length, leaf: true, zero: false });
      }
      return this._schoolbookUnsigned(a, b, true);
    }

    m.internalCalls++;
    if (recordNode) {
      m.sampleTree.push({ depth, role, lenA: a.length, lenB: b.length, leaf: false, zero: false });
    }

    const split = Math.ceil(maxLen / 2);

    const cutA = a.length - split;
    const highA = cutA > 0 ? stripLeadingZeros(a.slice(0, cutA)) : '0';
    const lowA = cutA > 0 ? stripLeadingZeros(a.slice(cutA)) : a;

    const cutB = b.length - split;
    const highB = cutB > 0 ? stripLeadingZeros(b.slice(0, cutB)) : '0';
    const lowB = cutB > 0 ? stripLeadingZeros(b.slice(cutB)) : b;

    const z0 = this._karatsubaUnsigned(lowA, lowB, depth + 1, 'z0');
    const z2 = this._karatsubaUnsigned(highA, highB, depth + 1, 'z2');

    const sumA = addUnsigned(lowA, highA);
    const sumB = addUnsigned(lowB, highB);
    m.addSubOps += 2;

    const z1Raw = this._karatsubaUnsigned(sumA, sumB, depth + 1, 'z1');
    const z0PlusZ2 = addUnsigned(z0, z2);
    const z1 = subUnsigned(z1Raw, z0PlusZ2);
    m.addSubOps += 2;

    const highShifted = shiftLeft(z2, split * 2);
    const midShifted = shiftLeft(z1, split);
    m.shiftOps += 2;

    const combined = addUnsigned(addUnsigned(highShifted, midShifted), z0);
    m.addSubOps += 2;

    return combined;
  }

  /**
   * Base-case unsigned schoolbook multiplication.
   * @param {string} a
   * @param {string} b
   * @param {boolean} trackOps
   * @returns {string}
   */
  _schoolbookUnsigned(a, b, trackOps) {
    const lenA = a.length;
    const lenB = b.length;
    const acc = new Uint32Array(lenA + lenB);

    for (let i = lenA - 1; i >= 0; i--) {
      const digitA = a.charCodeAt(i) - 48;
      if (digitA === 0) {
        if (trackOps) this._metrics.leafDigitOps += lenB;
        continue;
      }
      let carry = 0;
      for (let j = lenB - 1; j >= 0; j--) {
        const digitB = b.charCodeAt(j) - 48;
        const pos = i + j + 1;
        const total = acc[pos] + digitA * digitB + carry;
        acc[pos] = total % 10;
        carry = (total - acc[pos]) / 10;
      }
      acc[i] += carry;
      if (trackOps) this._metrics.leafDigitOps += lenB;
    }

    let start = 0;
    while (start < acc.length - 1 && acc[start] === 0) {
      start++;
    }

    const parts = new Array(acc.length - start);
    for (let k = start; k < acc.length; k++) {
      parts[k - start] = acc[k];
    }
    return parts.join('');
  }
}

/* ──────────────────────────────────────────────────────────────────────────
 * Interactive Showcase UI (runs only in browser context)
 * ────────────────────────────────────────────────────────────────────────── */

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function initKaratsubaUI() {
  const inputA = document.getElementById('operand-a');
  const inputB = document.getElementById('operand-b');
  const countA = document.getElementById('digits-count-a');
  const countB = document.getElementById('digits-count-b');
  const thresholdSelect = document.getElementById('base-threshold');
  const negativeToggle = document.getElementById('allow-negative');
  const chunkSizeSelect = document.getElementById('chunk-size');
  const form = document.getElementById('karatsuba-form');
  const btnGen128 = document.getElementById('gen-128-btn');
  const btnGenAsym = document.getElementById('gen-asym-btn');
  const btnClear = document.getElementById('clear-btn');
  const btnCopy = document.getElementById('copy-product-btn');
  const btnToggleRaw = document.getElementById('toggle-raw-btn');
  const btnSweep = document.getElementById('run-sweep-btn');
  const errorBanner = document.getElementById('error-banner');
  const verificationBanner = document.getElementById('verification-banner');

  const productMeta = document.getElementById('product-meta');
  const productChunks = document.getElementById('product-chunks');
  const productRaw = document.getElementById('product-raw');

  const metricCalls = document.getElementById('metric-calls');
  const metricLeafOps = document.getElementById('metric-leaf-ops');
  const metricSchoolbookOps = document.getElementById('metric-schoolbook-ops');
  const metricTheoreticalOps = document.getElementById('metric-theoretical-ops');
  const metricAddSub = document.getElementById('metric-add-sub');
  const metricDepth = document.getElementById('metric-depth');
  const metricElapsed = document.getElementById('metric-elapsed');
  const metricSpeedup = document.getElementById('metric-speedup');
  const metricSavings = document.getElementById('metric-savings');
  const speedupHeadline = document.getElementById('speedup-headline');

  const meterSchoolbook = document.getElementById('meter-schoolbook');
  const meterTheoretical = document.getElementById('meter-theoretical');
  const meterKaratsuba = document.getElementById('meter-karatsuba');
  const meterSchoolbookLabel = document.getElementById('meter-schoolbook-label');
  const meterTheoreticalLabel = document.getElementById('meter-theoretical-label');
  const meterKaratsubaLabel = document.getElementById('meter-karatsuba-label');

  const depthBadges = document.getElementById('depth-badges');
  const depthHistogram = document.getElementById('depth-histogram');
  const sweepBody = document.getElementById('sweep-table-body');
  const sweepChart = document.getElementById('sweep-chart');

  const engine = new LuxuryRealmsKaratsubaEngine({
    baseThreshold: Number(thresholdSelect.value) || 8,
  });

  let lastProduct = '0';
  let rawView = false;

  const updateInputCounts = () => {
    const cleanA = inputA.value.replace(/\s+/g, '').replace(/^[+-]/, '');
    const cleanB = inputB.value.replace(/\s+/g, '').replace(/^[+-]/, '');
    countA.textContent = `${cleanA.length} digits`;
    countB.textContent = `${cleanB.length} digits`;
  };

  const renderProduct = (product) => {
    lastProduct = product;
    const size = Number(chunkSizeSelect.value) || 4;
    const formatted = formatDigitChunks(product, size);
    const signLabel = formatted.negative ? 'Negative (−)' : product === '0' ? 'Zero' : 'Positive (+)';
    productMeta.textContent = `${formatted.totalDigits.toLocaleString('en-US')} digits · ${signLabel} · ${formatted.chunks.length} chunk${formatted.chunks.length === 1 ? '' : 's'}`;

    productRaw.value = product;
    const fragment = document.createDocumentFragment();

    if (formatted.negative) {
      const signBlock = document.createElement('span');
      signBlock.className = 'digit-chunk digit-chunk--sign';
      signBlock.textContent = '−';
      signBlock.title = 'Negative sign';
      fragment.appendChild(signBlock);
    }

    const total = formatted.chunks.length;
    const renderLimit = 400;
    const visibleChunks = formatted.chunks.slice(0, renderLimit);
    visibleChunks.forEach((chunk, idx) => {
      const span = document.createElement('span');
      span.className = 'digit-chunk';
      if (idx === 0) span.classList.add('digit-chunk--lead');
      span.textContent = chunk;
      span.title = `Chunk #${idx + 1} of ${total}`;
      fragment.appendChild(span);
    });

    if (total > renderLimit) {
      const more = document.createElement('span');
      more.className = 'digit-chunk digit-chunk--ellipsis';
      more.textContent = `+${total - renderLimit} more chunks (switch to Raw view or Copy for full product)`;
      fragment.appendChild(more);
    }

    productChunks.replaceChildren(fragment);
  };

  const renderMetrics = (metrics) => {
    metricCalls.textContent = formatCompactNumber(metrics.karatsubaCalls);
    metricLeafOps.textContent = formatCompactNumber(metrics.leafDigitOps);
    metricSchoolbookOps.textContent = formatCompactNumber(metrics.schoolbookOps);
    metricTheoreticalOps.textContent = formatCompactNumber(metrics.theoreticalKaratsubaOps);
    metricAddSub.textContent = formatCompactNumber(metrics.addSubOps);
    metricDepth.textContent = String(metrics.maxDepth);
    metricElapsed.textContent = `${metrics.elapsedMs.toFixed(2)} ms`;
    metricSpeedup.textContent = `${metrics.speedupRatio.toFixed(2)}×`;
    const sign = metrics.callSavingsPercent > 0 ? '−' : '+';
    metricSavings.textContent = `${sign}${Math.abs(metrics.callSavingsPercent).toFixed(1)}%`;

    if (metrics.leafDigitOps < metrics.schoolbookOps && metrics.schoolbookOps > 0) {
      speedupHeadline.textContent = `Karatsuba cut digit multiplies by ${metrics.callSavingsPercent.toFixed(1)}% (${metrics.speedupRatio.toFixed(2)}× fewer ops)`;
    } else if (metrics.zeroShortCircuits === 1 && metrics.karatsubaCalls === 1) {
      speedupHeadline.textContent = 'Zero short-circuit completed in O(1)';
    } else {
      speedupHeadline.textContent = 'Base-case threshold reached — schoolbook executes with zero split overhead';
    }

    const baseline = Math.max(
      1,
      metrics.schoolbookOps,
      metrics.theoreticalKaratsubaOps,
      metrics.leafDigitOps
    );
    const schoolPct = (metrics.schoolbookOps / baseline) * 100;
    const theoPct = (metrics.theoreticalKaratsubaOps / baseline) * 100;
    const karaPct = (metrics.leafDigitOps / baseline) * 100;

    meterSchoolbook.style.width = `${Math.max(2, schoolPct).toFixed(1)}%`;
    meterTheoretical.style.width = `${Math.max(2, theoPct).toFixed(1)}%`;
    meterKaratsuba.style.width = `${Math.max(2, karaPct).toFixed(1)}%`;

    meterSchoolbookLabel.textContent = `${metrics.schoolbookOps.toLocaleString('en-US')} ops`;
    meterTheoreticalLabel.textContent = `${metrics.theoreticalKaratsubaOps.toLocaleString('en-US')} ops`;
    meterKaratsubaLabel.textContent = `${metrics.leafDigitOps.toLocaleString('en-US')} ops`;

    // Depth badges
    const badgesFrag = document.createDocumentFragment();
    const maxCount = Math.max(1, ...metrics.depthCounts.map((c) => c || 0));
    const histFrag = document.createDocumentFragment();

    metrics.depthCounts.forEach((count, depth) => {
      if (!count) return;
      const tone = depth % 5;
      const badge = document.createElement('span');
      badge.className = `depth-badge depth-badge--t${tone}`;
      badge.textContent = `d=${depth}: ${count.toLocaleString('en-US')} ${count === 1 ? 'call' : 'calls'}`;
      badgesFrag.appendChild(badge);

      const row = document.createElement('div');
      row.className = 'hist-row';

      const label = document.createElement('span');
      label.className = 'hist-label';
      label.textContent = `Depth ${depth}`;

      const track = document.createElement('div');
      track.className = 'hist-track';
      const bar = document.createElement('div');
      bar.className = `hist-bar depth-bar--t${tone}`;
      bar.style.width = `${Math.max(3, (count / maxCount) * 100).toFixed(1)}%`;
      track.appendChild(bar);

      const value = document.createElement('span');
      value.className = 'hist-value';
      value.textContent = count.toLocaleString('en-US');

      row.append(label, track, value);
      histFrag.appendChild(row);
    });

    depthBadges.replaceChildren(badgesFrag);
    depthHistogram.replaceChildren(histFrag);
  };

  const renderSweepChart = (rows) => {
    const width = 640;
    const height = 220;
    const padLeft = 64;
    const padRight = 22;
    const padTop = 20;
    const padBottom = 38;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxOps = Math.max(
      1,
      ...rows.map((r) => Math.max(r.schoolbookOps, r.leafDigitOps, r.theoreticalKaratsubaOps))
    );

    const xFor = (idx) =>
      rows.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (rows.length - 1)) * plotW;
    const yFor = (val) => padTop + plotH - (val / maxOps) * plotH;

    sweepChart.replaceChildren();

    // Horizontal grid lines
    for (let step = 0; step <= 4; step++) {
      const y = padTop + (step / 4) * plotH;
      const val = maxOps * (1 - step / 4);
      sweepChart.appendChild(
        createSvgElement('line', {
          x1: padLeft,
          y1: y,
          x2: width - padRight,
          y2: y,
          class: 'chart-grid',
        })
      );
      const tickLabel = createSvgElement('text', {
        x: padLeft - 8,
        y: y + 4,
        'text-anchor': 'end',
        class: 'chart-axis-text',
      });
      tickLabel.textContent = formatCompactNumber(val);
      sweepChart.appendChild(tickLabel);
    }

    // X-axis labels
    rows.forEach((row, idx) => {
      const label = createSvgElement('text', {
        x: xFor(idx),
        y: height - 12,
        'text-anchor': 'middle',
        class: 'chart-axis-text',
      });
      label.textContent = `${row.size}d`;
      sweepChart.appendChild(label);
    });

    const drawSeries = (getter, className) => {
      const pts = rows.map((row, idx) => `${xFor(idx).toFixed(1)},${yFor(getter(row)).toFixed(1)}`).join(' ');
      sweepChart.appendChild(
        createSvgElement('polyline', {
          points: pts,
          fill: 'none',
          class: className,
        })
      );
      rows.forEach((row, idx) => {
        sweepChart.appendChild(
          createSvgElement('circle', {
            cx: xFor(idx).toFixed(1),
            cy: yFor(getter(row)).toFixed(1),
            r: 3.5,
            class: `${className}-dot`,
          })
        );
      });
    };

    drawSeries((r) => r.schoolbookOps, 'chart-series-schoolbook');
    drawSeries((r) => r.theoreticalKaratsubaOps, 'chart-series-theoretical');
    drawSeries((r) => r.leafDigitOps, 'chart-series-karatsuba');
  };

  const runSweep = () => {
    engine.setBaseThreshold(Number(thresholdSelect.value) || 8);
    const rows = engine.benchmarkSweep([16, 32, 64, 128, 256, 512, 1024]);
    const frag = document.createDocumentFragment();

    rows.forEach((row) => {
      const tr = document.createElement('tr');
      const cells = [
        `${row.size} × ${row.size}`,
        row.karatsubaCalls.toLocaleString('en-US'),
        String(row.maxDepth),
        row.leafDigitOps.toLocaleString('en-US'),
        row.schoolbookOps.toLocaleString('en-US'),
        `${row.speedupRatio.toFixed(2)}×`,
        `${row.elapsedMs.toFixed(2)} ms`,
      ];
      cells.forEach((text, i) => {
        const td = document.createElement('td');
        td.textContent = text;
        if (i === 5 && row.speedupRatio > 1) td.className = 'cell-highlight';
        tr.appendChild(td);
      });
      frag.appendChild(tr);
    });

    sweepBody.replaceChildren(frag);
    renderSweepChart(rows);
  };

  const executeMultiply = () => {
    errorBanner.hidden = true;
    verificationBanner.hidden = true;

    try {
      const rawA = inputA.value.replace(/\s+/g, '');
      const rawB = inputB.value.replace(/\s+/g, '');
      engine.setBaseThreshold(Number(thresholdSelect.value) || 8);

      const product = engine.multiplyKaratsuba(rawA, rawB);
      const metrics = engine.getMetrics();
      updateInputCounts();
      renderProduct(product);
      renderMetrics(metrics);

      // Cross-verify against schoolbook for moderate sizes (stays instant and avoids native large-int)
      if (metrics.digitsA <= 320 && metrics.digitsB <= 320) {
        const check = engine.multiplySchoolbook(rawA, rawB);
        if (check === product) {
          verificationBanner.hidden = false;
          verificationBanner.className = 'verification-banner verification-banner--pass';
          verificationBanner.textContent = `Exact Match Verified · Karatsuba output matches O(n²) schoolbook reference across all ${metrics.productDigits.toLocaleString('en-US')} digits.`;
        } else {
          verificationBanner.hidden = false;
          verificationBanner.className = 'verification-banner verification-banner--fail';
          verificationBanner.textContent = 'Mismatch detected between Karatsuba and schoolbook reference.';
        }
      } else {
        verificationBanner.hidden = false;
        verificationBanner.className = 'verification-banner verification-banner--info';
        verificationBanner.textContent = `Computed ${metrics.productDigits.toLocaleString('en-US')}-digit product using pure string Karatsuba recursion (${metrics.karatsubaCalls.toLocaleString('en-US')} calls in ${metrics.elapsedMs.toFixed(2)} ms).`;
      }
    } catch (err) {
      errorBanner.hidden = false;
      errorBanner.textContent = err instanceof Error ? err.message : String(err);
    }
  };

  const populateRandom = (digitsA, digitsB) => {
    const allowNeg = negativeToggle.checked;
    inputA.value = LuxuryRealmsKaratsubaEngine.generateRandomInteger(digitsA, { allowNegative: allowNeg });
    inputB.value = LuxuryRealmsKaratsubaEngine.generateRandomInteger(digitsB, { allowNegative: allowNeg });
    executeMultiply();
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    executeMultiply();
  });

  btnGen128.addEventListener('click', () => populateRandom(128, 128));
  btnGenAsym.addEventListener('click', () => populateRandom(200, 17));

  document.querySelectorAll('[data-preset-digits]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const size = Number(btn.getAttribute('data-preset-digits'));
      if (size > 0) populateRandom(size, size);
    });
  });

  btnClear.addEventListener('click', () => {
    inputA.value = '0';
    inputB.value = '0';
    executeMultiply();
  });

  chunkSizeSelect.addEventListener('change', () => renderProduct(lastProduct));
  thresholdSelect.addEventListener('change', executeMultiply);

  btnToggleRaw.addEventListener('click', () => {
    rawView = !rawView;
    productChunks.hidden = rawView;
    productRaw.hidden = !rawView;
    btnToggleRaw.textContent = rawView ? 'Chunked View' : 'Raw View';
  });

  btnCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lastProduct);
      const prev = btnCopy.textContent;
      btnCopy.textContent = 'Copied!';
      setTimeout(() => {
        btnCopy.textContent = prev;
      }, 1500);
    } catch {
      productRaw.hidden = false;
      productRaw.select();
    }
  });

  btnSweep.addEventListener('click', runSweep);
  inputA.addEventListener('input', updateInputCounts);
  inputB.addEventListener('input', updateInputCounts);

  // Seed with crisp 128-digit integers on first load
  populateRandom(128, 128);
  runSweep();
}

if (typeof document !== 'undefined' && document.getElementById('karatsuba-form')) {
  initKaratsubaUI();
}

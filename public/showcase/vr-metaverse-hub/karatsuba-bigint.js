const LOG2_3 = Math.log2(3);
const MAX_TRACE_ENTRIES = 24;
const SCHOOLBOOK_CROSSCHECK_MAX_DIGITS = 2000;
const CHUNK_SIZE = 8;

function getNowMs() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function getRandomDigit(min, max) {
  const span = max - min + 1;
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / span) * span;
    let value;
    do {
      globalThis.crypto.getRandomValues(buf);
      value = buf[0];
    } while (value >= limit);
    return min + (value % span);
  }
  return min + Math.floor(Math.random() * span);
}

/**
 * Arbitrary-precision decimal string arithmetic and recursive Karatsuba
 * multiplication engine with step profiling. Uses zero native BigInt APIs.
 */
export class VrMetaverseHubKaratsubaEngine {
  /**
   * @param {{ threshold?: number }} [options]
   */
  constructor(options = {}) {
    const threshold = options.threshold ?? 16;
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError('Karatsuba threshold must be a positive integer.');
    }
    this.threshold = threshold;
    // Formal termination guarantee: for n >= 4, floor(n/2) >= 2 so
    // max(hi + lo) < 2 * 10^ceil(n/2) <= 10^(n-1), strictly shrinking length.
    this._effectiveThreshold = Math.max(threshold, 3);
    this._metrics = this._createEmptyMetrics(0, 0);
    this._fourWayMemo = new Map();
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
      subCallReductionRatio: 1,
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
      out.push(sum >= 10 ? sum - 10 : sum);
      carry = sum >= 10 ? 1 : 0;
      i -= 1;
      j -= 1;
    }

    out.reverse();
    return this._stripLeadingZeros(out.join(''));
  }

  _subUnsigned(a, b) {
    let i = a.length - 1;
    let j = b.length - 1;
    let borrow = 0;
    const out = [];

    while (i >= 0) {
      let diff = (a.charCodeAt(i) - 48) - (j >= 0 ? b.charCodeAt(j) - 48 : 0) - borrow;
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
    return this._stripLeadingZeros(out.join(''));
  }

  _shift10(digits, power) {
    const clean = this._stripLeadingZeros(digits);
    if (clean === '0' || power <= 0) return clean;
    return clean + '0'.repeat(power);
  }

  _schoolbookUnsigned(a, b, trackMetrics = false) {
    const x = this._stripLeadingZeros(a);
    const y = this._stripLeadingZeros(b);
    if (x === '0' || y === '0') return '0';

    const lenX = x.length;
    const lenY = y.length;
    if (trackMetrics) {
      this._metrics.karatsubaOps += lenX * lenY;
    }

    const result = new Int32Array(lenX + lenY);
    for (let i = lenX - 1; i >= 0; i -= 1) {
      const dx = x.charCodeAt(i) - 48;
      if (dx === 0) continue;
      let carry = 0;
      for (let j = lenY - 1; j >= 0; j -= 1) {
        const pos = i + j + 1;
        const sum = dx * (y.charCodeAt(j) - 48) + result[pos] + carry;
        result[pos] = sum % 10;
        carry = (sum - result[pos]) / 10;
      }
      let carryPos = i;
      while (carry > 0) {
        const sum = result[carryPos] + carry;
        result[carryPos] = sum % 10;
        carry = (sum - result[carryPos]) / 10;
        carryPos -= 1;
      }
    }

    let firstNonZero = 0;
    while (firstNonZero < result.length && result[firstNonZero] === 0) {
      firstNonZero += 1;
    }
    if (firstNonZero === result.length) return '0';

    const chars = new Array(result.length - firstNonZero);
    for (let k = firstNonZero; k < result.length; k += 1) {
      chars[k - firstNonZero] = result[k];
    }
    return chars.join('');
  }

  _simulateFourWay(lenA, lenB) {
    const thr = this._effectiveThreshold;
    if (lenA <= thr || lenB <= thr) {
      return { calls: 1, leaves: 1, maxDepth: 1 };
    }
    const key = `${lenA}:${lenB}`;
    const cached = this._fourWayMemo.get(key);
    if (cached) return cached;

    const n = Math.max(lenA, lenB);
    const m = Math.floor(n / 2);
    const hiLen = n - m;
    const loLen = m;

    const cHH = this._simulateFourWay(hiLen, hiLen);
    const cHL = this._simulateFourWay(hiLen, loLen);
    const cLL = this._simulateFourWay(loLen, loLen);

    const summary = {
      calls: 1 + cHH.calls + 2 * cHL.calls + cLL.calls,
      leaves: cHH.leaves + 2 * cHL.leaves + cLL.leaves,
      maxDepth: 1 + Math.max(cHH.maxDepth, cHL.maxDepth, cLL.maxDepth),
    };
    this._fourWayMemo.set(key, summary);
    return summary;
  }

  _recordTrace(depth, lenA, lenB, branch, kind) {
    if (this._metrics.callTrace.length >= MAX_TRACE_ENTRIES) return;
    this._metrics.callTrace.push({
      seq: this._metrics.karatsubaCalls,
      depth,
      lenA,
      lenB,
      branch,
      kind,
    });
  }

  _karatsubaRecursive(a, b, depth, branch) {
    this._metrics.karatsubaCalls += 1;
    if (depth > this._metrics.maxDepth) {
      this._metrics.maxDepth = depth;
    }
    this._metrics.depthHistogram[depth] = (this._metrics.depthHistogram[depth] ?? 0) + 1;

    const x = this._stripLeadingZeros(a);
    const y = this._stripLeadingZeros(b);
    if (x === '0' || y === '0') {
      this._metrics.baseCaseCalls += 1;
      this._recordTrace(depth, x.length, y.length, branch, 'zero-leaf');
      return '0';
    }

    if (x.length <= this._effectiveThreshold || y.length <= this._effectiveThreshold) {
      this._metrics.baseCaseCalls += 1;
      this._recordTrace(depth, x.length, y.length, branch, 'schoolbook-leaf');
      return this._schoolbookUnsigned(x, y, true);
    }

    this._metrics.recursiveSplits += 1;
    const n = Math.max(x.length, y.length);
    const m = Math.floor(n / 2);
    this._recordTrace(depth, x.length, y.length, branch, `split(m=${m})`);

    const px = x.padStart(n, '0');
    const py = y.padStart(n, '0');
    const splitIdx = n - m;

    const hi1 = px.slice(0, splitIdx);
    const lo1 = px.slice(splitIdx);
    const hi2 = py.slice(0, splitIdx);
    const lo2 = py.slice(splitIdx);

    const z0 = this._karatsubaRecursive(lo1, lo2, depth + 1, 'z0');
    const z2 = this._karatsubaRecursive(hi1, hi2, depth + 1, 'z2');

    const s1 = this._addUnsigned(lo1, hi1);
    const s2 = this._addUnsigned(lo2, hi2);
    this._metrics.addSubCalls += 2;

    const z1Raw = this._karatsubaRecursive(s1, s2, depth + 1, 'z1');
    const z2PlusZ0 = this._addUnsigned(z2, z0);
    const z1 = this._subUnsigned(z1Raw, z2PlusZ0);
    this._metrics.addSubCalls += 2;

    const shiftedZ2 = this._shift10(z2, 2 * m);
    const shiftedZ1 = this._shift10(z1, m);
    this._metrics.addSubCalls += 2;

    return this._addUnsigned(this._addUnsigned(shiftedZ2, shiftedZ1), z0);
  }

  /**
   * Add two arbitrary-precision signed base-10 integer strings.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const pa = this._parseSigned(a, 'Operand A');
    const pb = this._parseSigned(b, 'Operand B');

    if (pa.negative === pb.negative) {
      const sum = this._addUnsigned(pa.digits, pb.digits);
      if (sum === '0') return '0';
      return pa.negative ? `-${sum}` : sum;
    }

    const cmp = this._compareUnsigned(pa.digits, pb.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const diff = this._subUnsigned(pa.digits, pb.digits);
      return pa.negative ? `-${diff}` : diff;
    }
    const diff = this._subUnsigned(pb.digits, pa.digits);
    return pb.negative ? `-${diff}` : diff;
  }

  /**
   * Subtract arbitrary-precision signed base-10 integer string b from a.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const pa = this._parseSigned(a, 'Operand A');
    const pb = this._parseSigned(b, 'Operand B');
    const negB = pb.digits === '0' ? '0' : (pb.negative ? pb.digits : `-${pb.digits}`);
    const normA = pa.digits === '0' ? '0' : (pa.negative ? `-${pa.digits}` : pa.digits);
    return this.addStrings(normA, negB);
  }

  /**
   * Multiply two arbitrary-precision integer strings using grade-school O(n^2)
   * arithmetic without updating Karatsuba profiler metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplySchoolbook(a, b) {
    const pa = this._parseSigned(a, 'Operand A');
    const pb = this._parseSigned(b, 'Operand B');
    if (pa.digits === '0' || pb.digits === '0') return '0';
    const prod = this._schoolbookUnsigned(pa.digits, pb.digits, false);
    const negative = pa.negative !== pb.negative;
    return negative ? `-${prod}` : prod;
  }

  /**
   * Multiply two arbitrary-precision integer strings using recursive Karatsuba
   * multiplication and collect exact step-profiling metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplyKaratsuba(a, b) {
    const pa = this._parseSigned(a, 'Operand A');
    const pb = this._parseSigned(b, 'Operand B');
    const lenA = pa.digits.length;
    const lenB = pb.digits.length;

    this._metrics = this._createEmptyMetrics(lenA, lenB);

    if (pa.digits === '0' || pb.digits === '0') {
      this._metrics.schoolbookOps = 0;
      this._metrics.schoolbookOpsEstimate = 0;
      this._metrics.productLength = 1;
      this._metrics.zeroShortCircuit = true;
      return '0';
    }

    const startMs = getNowMs();
    const unsignedProduct = this._karatsubaRecursive(pa.digits, pb.digits, 1, 'root');
    const elapsedMs = getNowMs() - startMs;

    const fourWay = this._simulateFourWay(lenA, lenB);
    const maxLen = Math.max(lenA, lenB);
    const theoreticalRatio = (maxLen * maxLen) / Math.pow(maxLen, LOG2_3);

    this._metrics.fourWaySubCalls = fourWay.calls;
    this._metrics.fourWayLeafCalls = fourWay.leaves;
    this._metrics.fourWayMaxDepth = fourWay.maxDepth;
    this._metrics.digitMulSpeedup = this._metrics.karatsubaOps > 0
      ? this._metrics.schoolbookOps / this._metrics.karatsubaOps
      : 1;
    this._metrics.subCallReductionRatio = this._metrics.karatsubaCalls > 0
      ? fourWay.calls / this._metrics.karatsubaCalls
      : 1;
    this._metrics.theoreticalOpsRatio = theoreticalRatio;
    this._metrics.elapsedMs = Number(elapsedMs.toFixed(3));
    this._metrics.productLength = unsignedProduct.length;

    const negative = pa.negative !== pb.negative;
    return negative ? `-${unsignedProduct}` : unsignedProduct;
  }

  /**
   * Return a defensive snapshot of the profiler metrics from the last
   * multiplyKaratsuba() invocation.
   */
  getMetrics() {
    return {
      ...this._metrics,
      depthHistogram: { ...this._metrics.depthHistogram },
      callTrace: this._metrics.callTrace.map((entry) => ({ ...entry })),
    };
  }

  /**
   * Validate and normalize a signed integer string.
   * @param {string} raw
   * @returns {string}
   */
  static normalizeIntegerString(raw) {
    const helper = new VrMetaverseHubKaratsubaEngine();
    const parsed = helper._parseSigned(raw, 'Input');
    return parsed.negative ? `-${parsed.digits}` : parsed.digits;
  }

  /**
   * Generate a random positive integer string of exact digit length.
   * @param {number} [digits=128]
   * @returns {string}
   */
  static generateRandomDigits(digits = 128) {
    if (!Number.isInteger(digits) || digits < 1) {
      throw new RangeError('Digit count must be a positive integer.');
    }
    const out = new Array(digits);
    out[0] = String(getRandomDigit(1, 9));
    for (let i = 1; i < digits; i += 1) {
      out[i] = String(getRandomDigit(0, 9));
    }
    return out.join('');
  }

  /**
   * Split an integer string into fixed-width digit groups from the right.
   * @param {string} value
   * @param {number} [chunkSize=8]
   * @returns {{ sign: string, chunks: string[] }}
   */
  static formatChunks(value, chunkSize = CHUNK_SIZE) {
    if (!Number.isInteger(chunkSize) || chunkSize < 1) {
      throw new RangeError('chunkSize must be a positive integer.');
    }
    const normalized = VrMetaverseHubKaratsubaEngine.normalizeIntegerString(value);
    const sign = normalized.startsWith('-') ? '-' : '';
    const digits = sign ? normalized.slice(1) : normalized;
    const chunks = [];
    for (let end = digits.length; end > 0; end -= chunkSize) {
      const start = Math.max(0, end - chunkSize);
      chunks.push(digits.slice(start, end));
    }
    chunks.reverse();
    return { sign, chunks };
  }
}

const DEFAULT_A =
  '98765432109876543210987654321098765432109876543210987654321098765432109876543210987654321098765432109876543210987654321098765432';
const DEFAULT_B =
  '12345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345679';

function formatNumber(n) {
  return Math.round(n).toLocaleString('en-US');
}

function getDepthTier(depth, maxDepth) {
  if (depth === 1) return 'tier-root';
  if (depth === maxDepth) return 'tier-leaf';
  if (depth <= 3) return 'tier-mid';
  return 'tier-deep';
}

function initUI() {
  const numAEl = document.getElementById('num-a');
  const numBEl = document.getElementById('num-b');
  if (!numAEl || !numBEl) return;

  const lenAEl = document.getElementById('len-a');
  const lenBEl = document.getElementById('len-b');
  const thresholdEl = document.getElementById('threshold-select');
  const randomDigitsEl = document.getElementById('random-digits-select');
  const errorEl = document.getElementById('error-banner');
  const opBadgeEl = document.getElementById('op-badge');
  const productMetaEl = document.getElementById('product-meta');
  const productOutEl = document.getElementById('product-out');
  const chunkToggleBtn = document.getElementById('btn-toggle-chunks');
  const copyBtn = document.getElementById('btn-copy');
  const verifyEl = document.getElementById('verify-status');

  const mKaraCallsEl = document.getElementById('m-karatsuba-calls');
  const mFourWayCallsEl = document.getElementById('m-fourway-calls');
  const mMaxDepthEl = document.getElementById('m-depth');
  const mSchoolOpsEl = document.getElementById('m-schoolbook-ops');
  const mKaraOpsEl = document.getElementById('m-karatsuba-ops');
  const mSplitsEl = document.getElementById('m-splits');
  const mLeavesEl = document.getElementById('m-leaves');
  const mAddSubEl = document.getElementById('m-addsub');
  const mElapsedEl = document.getElementById('m-elapsed');
  const mOpsSpeedupEl = document.getElementById('m-ops-speedup');
  const mCallSpeedupEl = document.getElementById('m-call-speedup');
  const mTheoryRatioEl = document.getElementById('m-theory-ratio');

  const meterOpsSchoolEl = document.getElementById('meter-ops-school');
  const meterOpsKaraEl = document.getElementById('meter-ops-kara');
  const meterCallsFourEl = document.getElementById('meter-calls-four');
  const meterCallsKaraEl = document.getElementById('meter-calls-kara');
  const meterCallsFourNumEl = document.getElementById('meter-calls-four-num');
  const meterCallsKaraNumEl = document.getElementById('meter-calls-kara-num');
  const meterOpsNoteEl = document.getElementById('meter-ops-note');
  const meterCallsNoteEl = document.getElementById('meter-calls-note');
  const depthBadgesEl = document.getElementById('depth-badges');
  const traceBodyEl = document.getElementById('trace-body');

  let chunkedView = true;
  let lastResult = '0';

  function updateInputLengths() {
    const cleanA = numAEl.value.trim().replace(/^[+-]/, '');
    const cleanB = numBEl.value.trim().replace(/^[+-]/, '');
    if (lenAEl) lenAEl.textContent = `${cleanA.length} digits`;
    if (lenBEl) lenBEl.textContent = `${cleanB.length} digits`;
  }

  function showError(message) {
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  function clearError() {
    if (!errorEl) return;
    errorEl.textContent = '';
    errorEl.hidden = true;
  }

  function renderResult(value) {
    if (!productOutEl) return;
    productOutEl.replaceChildren();
    if (!chunkedView) {
      const raw = document.createElement('span');
      raw.className = 'raw-output';
      raw.textContent = value;
      productOutEl.appendChild(raw);
      return;
    }

    const { sign, chunks } = VrMetaverseHubKaratsubaEngine.formatChunks(value, CHUNK_SIZE);
    if (sign) {
      const signEl = document.createElement('span');
      signEl.className = 'digit-sign';
      signEl.textContent = sign;
      productOutEl.appendChild(signEl);
    }

    const fragment = document.createDocumentFragment();
    chunks.forEach((chunk, index) => {
      const block = document.createElement('span');
      block.className = index % 2 === 0 ? 'digit-chunk' : 'digit-chunk alt';
      block.textContent = chunk;
      block.title = `Chunk ${index + 1} of ${chunks.length}`;
      fragment.appendChild(block);
    });
    productOutEl.appendChild(fragment);
  }

  function setMeterBar(el, percent) {
    if (!el) return;
    const clamped = Math.max(2, Math.min(100, percent));
    el.style.width = `${clamped.toFixed(1)}%`;
  }

  function renderMetrics(metrics, operationLabel) {
    if (mKaraCallsEl) mKaraCallsEl.textContent = formatNumber(metrics.karatsubaCalls);
    if (mFourWayCallsEl) mFourWayCallsEl.textContent = formatNumber(metrics.fourWaySubCalls);
    if (mMaxDepthEl) mMaxDepthEl.textContent = `${metrics.maxDepth} / ${metrics.fourWayMaxDepth}`;
    if (mSchoolOpsEl) mSchoolOpsEl.textContent = formatNumber(metrics.schoolbookOps);
    if (mKaraOpsEl) mKaraOpsEl.textContent = formatNumber(metrics.karatsubaOps);
    if (mSplitsEl) mSplitsEl.textContent = formatNumber(metrics.recursiveSplits);
    if (mLeavesEl) mLeavesEl.textContent = formatNumber(metrics.baseCaseCalls);
    if (mAddSubEl) mAddSubEl.textContent = formatNumber(metrics.addSubCalls);
    if (mElapsedEl) mElapsedEl.textContent = `${metrics.elapsedMs.toFixed(3)} ms`;
    if (mOpsSpeedupEl) mOpsSpeedupEl.textContent = `${metrics.digitMulSpeedup.toFixed(2)}×`;
    if (mCallSpeedupEl) mCallSpeedupEl.textContent = `${metrics.subCallReductionRatio.toFixed(2)}×`;
    if (mTheoryRatioEl) mTheoryRatioEl.textContent = `${metrics.theoreticalOpsRatio.toFixed(2)}×`;

    const maxOps = Math.max(metrics.schoolbookOps, metrics.karatsubaOps, 1);
    setMeterBar(meterOpsSchoolEl, (metrics.schoolbookOps / maxOps) * 100);
    setMeterBar(meterOpsKaraEl, (metrics.karatsubaOps / maxOps) * 100);

    const maxCalls = Math.max(metrics.fourWaySubCalls, metrics.karatsubaCalls, 1);
    setMeterBar(meterCallsFourEl, (metrics.fourWaySubCalls / maxCalls) * 100);
    setMeterBar(meterCallsKaraEl, (metrics.karatsubaCalls / maxCalls) * 100);
    if (meterCallsFourNumEl) meterCallsFourNumEl.textContent = formatNumber(metrics.fourWaySubCalls);
    if (meterCallsKaraNumEl) meterCallsKaraNumEl.textContent = formatNumber(metrics.karatsubaCalls);

    if (meterOpsNoteEl) {
      meterOpsNoteEl.textContent = operationLabel === 'MUL'
        ? `${formatNumber(metrics.karatsubaOps)} leaf muls vs ${formatNumber(metrics.schoolbookOps)} schoolbook muls`
        : 'Run Multiply (A × B) to profile digit multiplications.';
    }
    if (meterCallsNoteEl) {
      meterCallsNoteEl.textContent = operationLabel === 'MUL'
        ? `${formatNumber(metrics.karatsubaCalls)} Karatsuba calls vs ${formatNumber(metrics.fourWaySubCalls)} 4-way D&C calls`
        : 'Run Multiply (A × B) to profile recursive sub-calls.';
    }

    if (depthBadgesEl) {
      depthBadgesEl.replaceChildren();
      const depths = Object.keys(metrics.depthHistogram)
        .map(Number)
        .sort((x, y) => x - y);
      if (depths.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'depth-badge tier-root';
        empty.textContent = 'No recursion triggered';
        depthBadgesEl.appendChild(empty);
      } else {
        const fragment = document.createDocumentFragment();
        depths.forEach((depth) => {
          const badge = document.createElement('span');
          badge.className = `depth-badge ${getDepthTier(depth, metrics.maxDepth)}`;
          const count = metrics.depthHistogram[depth];
          const label = depth === 1 ? 'Root' : (depth === metrics.maxDepth ? 'Max' : 'Level');
          badge.textContent = `D${depth} (${label}): ${formatNumber(count)} call${count === 1 ? '' : 's'}`;
          fragment.appendChild(badge);
        });
        depthBadgesEl.appendChild(fragment);
      }
    }

    if (traceBodyEl) {
      traceBodyEl.replaceChildren();
      if (metrics.callTrace.length === 0) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 5;
        cell.className = 'trace-empty';
        cell.textContent = 'No recursive calls recorded for this operation.';
        row.appendChild(cell);
        traceBodyEl.appendChild(row);
      } else {
        const fragment = document.createDocumentFragment();
        metrics.callTrace.forEach((entry) => {
          const row = document.createElement('tr');
          const values = [
            `#${entry.seq}`,
            `D${entry.depth}`,
            entry.branch,
            `${entry.lenA} × ${entry.lenB}`,
            entry.kind,
          ];
          values.forEach((val, idx) => {
            const td = document.createElement('td');
            td.textContent = val;
            if (idx === 1) td.className = 'mono';
            row.appendChild(td);
          });
          fragment.appendChild(row);
        });
        traceBodyEl.appendChild(fragment);
      }
    }
  }

  function runOperation(mode) {
    clearError();
    updateInputLengths();
    const threshold = Number(thresholdEl?.value ?? 16);
    const engine = new VrMetaverseHubKaratsubaEngine({ threshold });

    try {
      let result;
      if (mode === 'ADD') {
        result = engine.addStrings(numAEl.value, numBEl.value);
        if (opBadgeEl) opBadgeEl.textContent = 'A + B (String Add)';
        if (verifyEl) {
          verifyEl.textContent = 'Exact string addition completed.';
          verifyEl.dataset.state = 'ok';
        }
      } else if (mode === 'SUB') {
        result = engine.subStrings(numAEl.value, numBEl.value);
        if (opBadgeEl) opBadgeEl.textContent = 'A − B (String Sub)';
        if (verifyEl) {
          verifyEl.textContent = 'Exact string subtraction completed.';
          verifyEl.dataset.state = 'ok';
        }
      } else {
        result = engine.multiplyKaratsuba(numAEl.value, numBEl.value);
        if (opBadgeEl) opBadgeEl.textContent = 'A × B (Karatsuba)';
        if (verifyEl) {
          const m = engine.getMetrics();
          const maxLen = Math.max(m.operandALength, m.operandBLength);
          if (maxLen <= SCHOOLBOOK_CROSSCHECK_MAX_DIGITS) {
            const schoolResult = engine.multiplySchoolbook(numAEl.value, numBEl.value);
            const matched = schoolResult === result;
            verifyEl.textContent = matched
              ? 'Parity verified against schoolbook O(n²) multiplier.'
              : 'Mismatch detected against schoolbook multiplier.';
            verifyEl.dataset.state = matched ? 'ok' : 'err';
          } else {
            verifyEl.textContent = `Schoolbook cross-check skipped above ${SCHOOLBOOK_CROSSCHECK_MAX_DIGITS} digits for responsiveness.`;
            verifyEl.dataset.state = 'neutral';
          }
        }
      }

      lastResult = result;
      const digitCount = result.startsWith('-') ? result.length - 1 : result.length;
      if (productMetaEl) {
        productMetaEl.textContent = `${formatNumber(digitCount)} digit${digitCount === 1 ? '' : 's'}${result.startsWith('-') ? ' (negative)' : ''}`;
      }
      renderResult(result);
      renderMetrics(engine.getMetrics(), mode);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to process integer inputs.');
    }
  }

  function applyRandom(digits) {
    numAEl.value = VrMetaverseHubKaratsubaEngine.generateRandomDigits(digits);
    numBEl.value = VrMetaverseHubKaratsubaEngine.generateRandomDigits(digits);
    runOperation('MUL');
  }

  numAEl.value = DEFAULT_A;
  numBEl.value = DEFAULT_B;

  numAEl.addEventListener('input', updateInputLengths);
  numBEl.addEventListener('input', updateInputLengths);
  thresholdEl?.addEventListener('change', () => runOperation('MUL'));

  document.getElementById('btn-mul')?.addEventListener('click', () => runOperation('MUL'));
  document.getElementById('btn-add')?.addEventListener('click', () => runOperation('ADD'));
  document.getElementById('btn-sub')?.addEventListener('click', () => runOperation('SUB'));
  document.getElementById('btn-rand')?.addEventListener('click', () => {
    const digits = Number(randomDigitsEl?.value ?? 128);
    applyRandom(digits);
  });
  document.getElementById('btn-preset-128')?.addEventListener('click', () => applyRandom(128));
  document.getElementById('btn-preset-1024')?.addEventListener('click', () => applyRandom(1024));
  document.getElementById('btn-preset-asym')?.addEventListener('click', () => {
    numAEl.value = `-${VrMetaverseHubKaratsubaEngine.generateRandomDigits(256)}`;
    numBEl.value = VrMetaverseHubKaratsubaEngine.generateRandomDigits(19);
    runOperation('MUL');
  });

  chunkToggleBtn?.addEventListener('click', () => {
    chunkedView = !chunkedView;
    chunkToggleBtn.textContent = chunkedView ? 'Show Raw Digits' : 'Show 8-Digit Chunks';
    renderResult(lastResult);
  });

  copyBtn?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lastResult);
      const prev = copyBtn.textContent;
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = prev;
      }, 1400);
    } catch {
      showError('Clipboard access unavailable in this browser context.');
    }
  });

  runOperation('MUL');
}

if (typeof document !== 'undefined') {
  initUI();
}

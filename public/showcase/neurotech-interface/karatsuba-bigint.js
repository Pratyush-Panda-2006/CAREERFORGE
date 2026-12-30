/**
 * Neurotech Interface — Arbitrary-Precision Karatsuba Integer Multiplier & Step Profiler
 *
 * Performs exact base-10 string-digit addition, subtraction, and recursive
 * Karatsuba multiplication for 1,000+ digit signed integers without using
 * native arbitrary-precision integer primitives.
 */

const INTEGER_PATTERN = /^[+-]?\d+$/;
const LOG2_OF_3 = Math.log(3) / Math.log(2);
const DEFAULT_BASE_CASE_THRESHOLD = 16;
const MIN_BASE_CASE_THRESHOLD = 4;

/**
 * Create a clean baseline metrics snapshot.
 * @param {number} baseCaseThreshold
 */
function createEmptyMetrics(baseCaseThreshold) {
  return {
    karatsubaCalls: 0,
    internalCalls: 0,
    baseCaseCalls: 0,
    maxDepth: 0,
    baseCaseThreshold,
    digitCountA: 0,
    digitCountB: 0,
    maxDigits: 0,
    productDigits: 0,
    schoolbookOpsEstimate: 0,
    baseCaseDigitMuls: 0,
    addSubCalls: 0,
    theoreticalKaratsubaOps: 0,
    callReductionRatio: 0,
    digitMulSpeedup: 0,
    elapsedMs: 0,
    callsByDepth: [],
    operation: 'idle',
  };
}

/**
 * Monotonic timer with fallback when `performance` is unavailable.
 * @returns {number}
 */
function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export class NeurotechInterfaceKaratsubaEngine {
  /**
   * @param {{ baseCaseThreshold?: number }} [options]
   */
  constructor(options = {}) {
    const requestedThreshold = options.baseCaseThreshold ?? DEFAULT_BASE_CASE_THRESHOLD;
    if (!Number.isInteger(requestedThreshold) || requestedThreshold < MIN_BASE_CASE_THRESHOLD) {
      throw new RangeError(
        `baseCaseThreshold must be an integer >= ${MIN_BASE_CASE_THRESHOLD} (received ${requestedThreshold}).`,
      );
    }
    this.baseCaseThreshold = requestedThreshold;
    this.metrics = createEmptyMetrics(this.baseCaseThreshold);
  }

  /**
   * Strip leading zeros from an unsigned digit string.
   * @param {string} digits
   * @returns {string}
   */
  _strip(digits) {
    let i = 0;
    while (i < digits.length - 1 && digits.charCodeAt(i) === 48) {
      i += 1;
    }
    return i === 0 ? digits : digits.slice(i);
  }

  /**
   * Parse and normalize a signed base-10 integer string.
   * Rejects non-strings and malformed numeric literals.
   * @param {string} value
   * @param {string} label
   * @returns {{ negative: boolean, magnitude: string }}
   */
  _parseInteger(value, label = 'operand') {
    if (typeof value !== 'string') {
      throw new TypeError(`${label} must be a base-10 integer string.`);
    }
    const trimmed = value.trim();
    if (!INTEGER_PATTERN.test(trimmed)) {
      throw new TypeError(`${label} must contain only an optional sign (+/-) and decimal digits.`);
    }
    const negative = trimmed.startsWith('-');
    const unsigned = trimmed.startsWith('-') || trimmed.startsWith('+')
      ? trimmed.slice(1)
      : trimmed;
    const magnitude = this._strip(unsigned);
    return {
      negative: magnitude === '0' ? false : negative,
      magnitude,
    };
  }

  /**
   * Compare magnitudes of two unsigned decimal digit strings.
   * @param {string} a
   * @param {string} b
   * @returns {-1 | 0 | 1}
   */
  _cmpAbs(a, b) {
    const x = this._strip(a);
    const y = this._strip(b);
    if (x.length !== y.length) return x.length < y.length ? -1 : 1;
    if (x === y) return 0;
    return x < y ? -1 : 1;
  }

  /**
   * Add two unsigned decimal digit strings.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  _addUnsigned(a, b) {
    let i = a.length - 1;
    let j = b.length - 1;
    let carry = 0;
    const maxLen = Math.max(a.length, b.length);
    const out = new Array(maxLen + 1);
    let k = maxLen;

    while (i >= 0 || j >= 0 || carry > 0) {
      const da = i >= 0 ? a.charCodeAt(i) - 48 : 0;
      const db = j >= 0 ? b.charCodeAt(j) - 48 : 0;
      const sum = da + db + carry;
      out[k] = sum >= 10 ? sum - 10 : sum;
      carry = sum >= 10 ? 1 : 0;
      i -= 1;
      j -= 1;
      k -= 1;
    }

    return this._strip(out.slice(k + 1).join(''));
  }

  /**
   * Subtract unsigned decimal string `b` from `a` (requires a >= b).
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  _subUnsigned(a, b) {
    let i = a.length - 1;
    let j = b.length - 1;
    let borrow = 0;
    const out = new Array(a.length);
    let k = a.length - 1;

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
      out[k] = diff;
      i -= 1;
      j -= 1;
      k -= 1;
    }

    return this._strip(out.join(''));
  }

  /**
   * Multiply an unsigned decimal digit string by 10^k.
   * @param {string} digits
   * @param {number} k
   * @returns {string}
   */
  _shift10(digits, k) {
    const clean = this._strip(digits);
    if (clean === '0' || k <= 0) return clean;
    return clean + '0'.repeat(k);
  }

  /**
   * Schoolbook O(n*m) multiplication for base-case unsigned operands.
   * Counts exact single-digit multiplications executed.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  _schoolbook(a, b) {
    const x = this._strip(a);
    const y = this._strip(b);
    if (x === '0' || y === '0') return '0';

    const n = x.length;
    const m = y.length;
    const res = new Array(n + m).fill(0);
    this.metrics.baseCaseDigitMuls += n * m;

    for (let i = n - 1; i >= 0; i -= 1) {
      const dx = x.charCodeAt(i) - 48;
      if (dx === 0) continue;
      for (let j = m - 1; j >= 0; j -= 1) {
        const dy = y.charCodeAt(j) - 48;
        const pos = i + j + 1;
        const sum = dx * dy + res[pos];
        res[pos] = sum % 10;
        res[pos - 1] += Math.floor(sum / 10);
      }
    }

    return this._strip(res.join(''));
  }

  /**
   * Recursive Karatsuba kernel for unsigned stripped decimal strings.
   * Computes x * y = z2 * 10^(2m) + z1 * 10^m + z0 using 3 sub-multiplications.
   * @param {string} a
   * @param {string} b
   * @param {number} depth
   * @returns {string}
   */
  _karatsubaRec(a, b, depth) {
    this.metrics.karatsubaCalls += 1;
    if (depth > this.metrics.maxDepth) {
      this.metrics.maxDepth = depth;
    }
    const depthIndex = depth - 1;
    this.metrics.callsByDepth[depthIndex] = (this.metrics.callsByDepth[depthIndex] ?? 0) + 1;

    const x = this._strip(a);
    const y = this._strip(b);

    if (x === '0' || y === '0') {
      this.metrics.baseCaseCalls += 1;
      return '0';
    }

    if (x.length <= this.baseCaseThreshold || y.length <= this.baseCaseThreshold) {
      this.metrics.baseCaseCalls += 1;
      return this._schoolbook(x, y);
    }

    this.metrics.internalCalls += 1;

    const n = Math.max(x.length, y.length);
    const m = Math.floor(n / 2);
    const px = x.length < n ? x.padStart(n, '0') : x;
    const py = y.length < n ? y.padStart(n, '0') : y;

    const splitIdx = n - m;
    const hi1 = px.slice(0, splitIdx);
    const lo1 = px.slice(splitIdx);
    const hi2 = py.slice(0, splitIdx);
    const lo2 = py.slice(splitIdx);

    const z0 = this._karatsubaRec(lo1, lo2, depth + 1);
    const z2 = this._karatsubaRec(hi1, hi2, depth + 1);

    this.metrics.addSubCalls += 2;
    const s1 = this._addUnsigned(lo1, hi1);
    const s2 = this._addUnsigned(lo2, hi2);

    const z1Raw = this._karatsubaRec(s1, s2, depth + 1);

    this.metrics.addSubCalls += 4;
    const z2PlusZ0 = this._addUnsigned(z2, z0);
    const z1 = this._subUnsigned(z1Raw, z2PlusZ0);

    const highTerm = this._shift10(z2, 2 * m);
    const midTerm = this._shift10(z1, m);
    return this._addUnsigned(this._addUnsigned(highTerm, midTerm), z0);
  }

  /**
   * Add two arbitrary-precision signed base-10 integer strings.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const pa = this._parseInteger(a, 'a');
    const pb = this._parseInteger(b, 'b');

    if (pa.negative === pb.negative) {
      const sum = this._addUnsigned(pa.magnitude, pb.magnitude);
      return sum === '0' ? '0' : (pa.negative ? `-${sum}` : sum);
    }

    const cmp = this._cmpAbs(pa.magnitude, pb.magnitude);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const diff = this._subUnsigned(pa.magnitude, pb.magnitude);
      return pa.negative ? `-${diff}` : diff;
    }
    const diff = this._subUnsigned(pb.magnitude, pa.magnitude);
    return pb.negative ? `-${diff}` : diff;
  }

  /**
   * Subtract arbitrary-precision signed base-10 integer string `b` from `a`.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const pa = this._parseInteger(a, 'a');
    const pb = this._parseInteger(b, 'b');
    const negatedB = pb.magnitude === '0'
      ? '0'
      : (pb.negative ? pb.magnitude : `-${pb.magnitude}`);
    const normalizedA = pa.negative ? `-${pa.magnitude}` : pa.magnitude;
    return this.addStrings(normalizedA, negatedB);
  }

  /**
   * Multiply two arbitrary-precision signed base-10 integer strings via Karatsuba.
   * Updates profiling telemetry accessible through `getMetrics()`.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplyKaratsuba(a, b) {
    const start = nowMs();
    const pa = this._parseInteger(a, 'a');
    const pb = this._parseInteger(b, 'b');

    const maxDigits = Math.max(pa.magnitude.length, pb.magnitude.length);
    const isZero = pa.magnitude === '0' || pb.magnitude === '0';
    const schoolbookOps = isZero ? 0 : pa.magnitude.length * pb.magnitude.length;
    const theoreticalOps = isZero ? 0 : Math.round(Math.pow(maxDigits, LOG2_OF_3));

    this.metrics = createEmptyMetrics(this.baseCaseThreshold);
    this.metrics.digitCountA = pa.magnitude.length;
    this.metrics.digitCountB = pb.magnitude.length;
    this.metrics.maxDigits = maxDigits;
    this.metrics.schoolbookOpsEstimate = schoolbookOps;
    this.metrics.theoreticalKaratsubaOps = theoreticalOps;
    this.metrics.operation = 'multiply';

    if (isZero) {
      this.metrics.productDigits = 1;
      this.metrics.elapsedMs = Number((nowMs() - start).toFixed(3));
      return '0';
    }

    const productAbs = this._karatsubaRec(pa.magnitude, pb.magnitude, 1);
    const negative = pa.negative !== pb.negative;
    const result = negative ? `-${productAbs}` : productAbs;

    this.metrics.productDigits = productAbs.length;
    this.metrics.callReductionRatio = this.metrics.karatsubaCalls > 0
      ? Number((schoolbookOps / this.metrics.karatsubaCalls).toFixed(2))
      : 0;
    this.metrics.digitMulSpeedup = this.metrics.baseCaseDigitMuls > 0
      ? Number((schoolbookOps / this.metrics.baseCaseDigitMuls).toFixed(2))
      : 0;
    this.metrics.elapsedMs = Number((nowMs() - start).toFixed(3));

    return result;
  }

  /**
   * Return an immutable snapshot of the most recent multiplication profiler metrics.
   */
  getMetrics() {
    return {
      ...this.metrics,
      callsByDepth: [...this.metrics.callsByDepth],
    };
  }

  /**
   * Generate a random base-10 integer string with an exact digit count.
   * @param {number} [digits=128]
   * @returns {string}
   */
  static generateRandomDigits(digits = 128) {
    if (!Number.isInteger(digits) || digits < 1) {
      throw new RangeError('digits must be a positive integer.');
    }

    const hasCrypto = typeof globalThis.crypto !== 'undefined'
      && typeof globalThis.crypto.getRandomValues === 'function';
    const bytes = hasCrypto ? new Uint8Array(digits) : null;
    if (bytes) {
      globalThis.crypto.getRandomValues(bytes);
    }

    const chars = new Array(digits);
    for (let i = 0; i < digits; i += 1) {
      const raw = bytes ? bytes[i] : Math.floor(Math.random() * 256);
      if (i === 0 && digits > 1) {
        chars[i] = String(1 + (raw % 9));
      } else {
        chars[i] = String(raw % 10);
      }
    }
    return chars.join('');
  }

  /**
   * Split an integer string into fixed-size monospace digit chunks.
   * Preserves leading zeros only inside non-leading chunks so numerical grouping stays aligned.
   * @param {string} value
   * @param {number} [chunkSize=8]
   * @returns {{ negative: boolean, chunks: string[], digits: number }}
   */
  static chunkDigits(value, chunkSize = 8) {
    const trimmed = String(value).trim();
    const negative = trimmed.startsWith('-');
    const unsigned = negative || trimmed.startsWith('+') ? trimmed.slice(1) : trimmed;
    const chunks = [];

    for (let end = unsigned.length; end > 0; end -= chunkSize) {
      const start = Math.max(0, end - chunkSize);
      chunks.push(unsigned.slice(start, end));
    }
    chunks.reverse();

    return {
      negative: unsigned === '0' ? false : negative,
      chunks,
      digits: unsigned.length,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller (guarded so Node tests can import safely)            */
/* -------------------------------------------------------------------------- */

function formatInt(n) {
  return Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '0';
}

function initNeurotechKaratsubaUI() {
  const root = document.getElementById('karatsuba-app');
  if (!root) return;

  const engine = new NeurotechInterfaceKaratsubaEngine({ baseCaseThreshold: 16 });

  const numAEl = document.getElementById('num-a');
  const numBEl = document.getElementById('num-b');
  const lenAEl = document.getElementById('len-a');
  const lenBEl = document.getElementById('len-b');
  const errorEl = document.getElementById('error-banner');
  const resultLabelEl = document.getElementById('result-label');
  const resultSignEl = document.getElementById('result-sign-badge');
  const outDigitsEl = document.getElementById('m-out-digits');
  const outputEl = document.getElementById('product-out');
  const copyStatusEl = document.getElementById('copy-status');
  const toggleViewBtn = document.getElementById('btn-toggle-view');

  const callsEl = document.getElementById('m-calls');
  const internalEl = document.getElementById('m-internal');
  const baseCallsEl = document.getElementById('m-base-calls');
  const depthEl = document.getElementById('m-depth');
  const thresholdEl = document.getElementById('m-threshold');
  const schoolEl = document.getElementById('m-school');
  const baseMulsEl = document.getElementById('m-base-muls');
  const theoryEl = document.getElementById('m-theory');
  const timeEl = document.getElementById('m-time');

  const speedupBadgeEl = document.getElementById('speedup-badge');
  const callReductionBadgeEl = document.getElementById('call-reduction-badge');
  const meterSchoolValEl = document.getElementById('meter-school-val');
  const meterTheoryValEl = document.getElementById('meter-theory-val');
  const meterActualValEl = document.getElementById('meter-actual-val');
  const meterCallsValEl = document.getElementById('meter-calls-val');
  const meterSchoolBarEl = document.getElementById('meter-school-bar');
  const meterTheoryBarEl = document.getElementById('meter-theory-bar');
  const meterActualBarEl = document.getElementById('meter-actual-bar');
  const meterCallsBarEl = document.getElementById('meter-calls-bar');
  const depthInsightEl = document.getElementById('depth-insight');
  const depthDistEl = document.getElementById('depth-distribution');
  const benchmarkNoteEl = document.getElementById('benchmark-note');

  if (!numAEl || !numBEl || !outputEl) return;

  let viewMode = 'chunked';
  let lastResult = '0';

  function updateLengthBadge(inputEl, badgeEl) {
    if (!badgeEl) return;
    const raw = inputEl.value.trim();
    if (!INTEGER_PATTERN.test(raw)) {
      badgeEl.textContent = 'invalid';
      badgeEl.dataset.state = 'error';
      return;
    }
    const stripped = raw.replace(/^[+-]/, '').replace(/^0+(?=\d)/, '');
    badgeEl.textContent = `${formatInt(stripped.length)} digits`;
    badgeEl.dataset.state = 'valid';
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

  function renderResultOutput(value) {
    lastResult = value;
    const isNegative = value.startsWith('-');
    const unsigned = isNegative ? value.slice(1) : value;
    const isZero = unsigned === '0';

    if (resultSignEl) {
      resultSignEl.textContent = isZero ? 'ZERO' : (isNegative ? 'NEGATIVE (−)' : 'POSITIVE (+)');
      resultSignEl.dataset.sign = isZero ? 'zero' : (isNegative ? 'neg' : 'pos');
    }
    if (outDigitsEl) {
      outDigitsEl.textContent = `${formatInt(unsigned.length)} digits`;
    }

    outputEl.textContent = '';
    if (viewMode === 'raw') {
      const pre = document.createElement('div');
      pre.className = 'digit-raw';
      pre.textContent = value;
      outputEl.appendChild(pre);
      return;
    }

    const { negative, chunks } = NeurotechInterfaceKaratsubaEngine.chunkDigits(value, 8);
    const grid = document.createElement('div');
    grid.className = 'digit-chunks';

    if (negative) {
      const signEl = document.createElement('span');
      signEl.className = 'digit-sign-chip';
      signEl.textContent = '−';
      grid.appendChild(signEl);
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < chunks.length; i += 1) {
      const block = document.createElement('div');
      block.className = 'digit-chunk';

      const idx = document.createElement('span');
      idx.className = 'digit-chunk-idx';
      idx.textContent = String(i + 1).padStart(2, '0');

      const val = document.createElement('span');
      val.className = 'digit-chunk-val';
      val.textContent = chunks[i];

      block.appendChild(idx);
      block.appendChild(val);
      frag.appendChild(block);
    }
    grid.appendChild(frag);
    outputEl.appendChild(grid);
  }

  function setBar(el, ratio) {
    if (!el) return;
    const clamped = Math.max(0, Math.min(100, ratio * 100));
    el.style.width = clamped > 0 ? `${Math.max(clamped, 1.5).toFixed(2)}%` : '0%';
  }

  function renderMetrics(metrics, noteOverride = '') {
    if (callsEl) callsEl.textContent = formatInt(metrics.karatsubaCalls);
    if (internalEl) internalEl.textContent = formatInt(metrics.internalCalls);
    if (baseCallsEl) baseCallsEl.textContent = formatInt(metrics.baseCaseCalls);
    if (depthEl) depthEl.textContent = `Depth ${metrics.maxDepth}`;
    if (thresholdEl) thresholdEl.textContent = `Cutoff ≤ ${metrics.baseCaseThreshold} digits`;
    if (schoolEl) schoolEl.textContent = formatInt(metrics.schoolbookOpsEstimate);
    if (baseMulsEl) baseMulsEl.textContent = formatInt(metrics.baseCaseDigitMuls);
    if (theoryEl) theoryEl.textContent = formatInt(metrics.theoreticalKaratsubaOps);
    if (timeEl) timeEl.textContent = `${metrics.elapsedMs.toFixed(2)} ms`;

    const baseline = Math.max(
      metrics.schoolbookOpsEstimate,
      metrics.theoreticalKaratsubaOps,
      metrics.baseCaseDigitMuls,
      metrics.karatsubaCalls,
      1,
    );

    if (meterSchoolValEl) meterSchoolValEl.textContent = `${formatInt(metrics.schoolbookOpsEstimate)} ops`;
    if (meterTheoryValEl) meterTheoryValEl.textContent = `${formatInt(metrics.theoreticalKaratsubaOps)} est.`;
    if (meterActualValEl) meterActualValEl.textContent = `${formatInt(metrics.baseCaseDigitMuls)} muls`;
    if (meterCallsValEl) meterCallsValEl.textContent = `${formatInt(metrics.karatsubaCalls)} calls`;

    if (metrics.schoolbookOpsEstimate === 0) {
      setBar(meterSchoolBarEl, 0);
      setBar(meterTheoryBarEl, 0);
      setBar(meterActualBarEl, 0);
      setBar(meterCallsBarEl, 0);
    } else {
      setBar(meterSchoolBarEl, metrics.schoolbookOpsEstimate / baseline);
      setBar(meterTheoryBarEl, metrics.theoreticalKaratsubaOps / baseline);
      setBar(meterActualBarEl, metrics.baseCaseDigitMuls / baseline);
      setBar(meterCallsBarEl, metrics.karatsubaCalls / baseline);
    }

    if (speedupBadgeEl) {
      speedupBadgeEl.textContent = metrics.digitMulSpeedup > 0
        ? `${metrics.digitMulSpeedup.toFixed(2)}× fewer digit muls`
        : '—';
    }
    if (callReductionBadgeEl) {
      callReductionBadgeEl.textContent = metrics.callReductionRatio > 0
        ? `${metrics.callReductionRatio.toFixed(2)}× ops / call`
        : '—';
    }

    if (depthInsightEl) {
      depthInsightEl.textContent = metrics.maxDepth === 0
        ? 'Short-circuit: zero operand skipped recursion.'
        : `${formatInt(metrics.internalCalls)} split nodes · ${formatInt(metrics.baseCaseCalls)} leaf schoolbook calls`;
    }

    if (depthDistEl) {
      depthDistEl.textContent = '';
      if (metrics.callsByDepth.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'depth-empty';
        empty.textContent = 'No recursive frames executed.';
        depthDistEl.appendChild(empty);
      } else {
        const peak = Math.max(...metrics.callsByDepth, 1);
        const frag = document.createDocumentFragment();
        for (let i = 0; i < metrics.callsByDepth.length; i += 1) {
          const count = metrics.callsByDepth[i];
          const pill = document.createElement('div');
          pill.className = i === metrics.callsByDepth.length - 1
            ? 'depth-pill depth-pill--leaf'
            : 'depth-pill';

          const head = document.createElement('div');
          head.className = 'depth-pill-head';

          const label = document.createElement('span');
          label.className = 'depth-pill-label';
          label.textContent = `D${i + 1}`;

          const val = document.createElement('span');
          val.className = 'depth-pill-val';
          val.textContent = formatInt(count);

          head.appendChild(label);
          head.appendChild(val);

          const bar = document.createElement('div');
          bar.className = 'depth-pill-bar';
          const fill = document.createElement('div');
          fill.className = 'depth-pill-fill';
          fill.style.width = `${Math.max((count / peak) * 100, 6).toFixed(1)}%`;
          bar.appendChild(fill);

          pill.appendChild(head);
          pill.appendChild(bar);
          frag.appendChild(pill);
        }
        depthDistEl.appendChild(frag);
      }
    }

    if (benchmarkNoteEl) {
      if (noteOverride) {
        benchmarkNoteEl.textContent = noteOverride;
      } else if (metrics.schoolbookOpsEstimate === 0) {
        benchmarkNoteEl.textContent = 'Zero operand detected — returned 0 in O(1) without recursing.';
      } else if (metrics.maxDepth === 1) {
        benchmarkNoteEl.textContent = `Operand length fits within the base-case cutoff (≤ ${metrics.baseCaseThreshold} digits), so direct schoolbook multiplication avoided split overhead.`;
      } else {
        const saved = metrics.schoolbookOpsEstimate - metrics.baseCaseDigitMuls;
        const pct = ((saved / metrics.schoolbookOpsEstimate) * 100).toFixed(1);
        benchmarkNoteEl.textContent = `Karatsuba eliminated ${formatInt(Math.max(0, saved))} single-digit multiplications (${pct}% reduction vs full schoolbook O(n²)) across ${metrics.maxDepth} recursion levels.`;
      }
    }
  }

  function runOperation(mode) {
    clearError();
    updateLengthBadge(numAEl, lenAEl);
    updateLengthBadge(numBEl, lenBEl);

    try {
      const a = numAEl.value;
      const b = numBEl.value;

      if (mode === 'multiply') {
        if (resultLabelEl) resultLabelEl.textContent = 'Product (A × B)';
        const prod = engine.multiplyKaratsuba(a, b);
        renderResultOutput(prod);
        renderMetrics(engine.getMetrics());
        return;
      }

      const start = nowMs();
      const res = mode === 'add' ? engine.addStrings(a, b) : engine.subStrings(a, b);
      const elapsed = (nowMs() - start).toFixed(2);
      if (resultLabelEl) {
        resultLabelEl.textContent = mode === 'add' ? 'Sum (A + B)' : 'Difference (A − B)';
      }
      renderResultOutput(res);
      if (benchmarkNoteEl) {
        benchmarkNoteEl.textContent = `Linear O(n) string ${mode === 'add' ? 'addition' : 'subtraction'} completed in ${elapsed} ms. Benchmark meters retain the last Karatsuba multiplication run.`;
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
    }
  }

  function negateInput(inputEl) {
    const raw = inputEl.value.trim();
    if (!INTEGER_PATTERN.test(raw)) {
      showError('Cannot toggle sign: input is not a valid base-10 integer.');
      return false;
    }
    clearError();
    if (raw.startsWith('-')) {
      inputEl.value = raw.slice(1);
    } else if (raw.startsWith('+')) {
      inputEl.value = `-${raw.slice(1)}`;
    } else {
      inputEl.value = `-${raw}`;
    }
    updateLengthBadge(numAEl, lenAEl);
    updateLengthBadge(numBEl, lenBEl);
    return true;
  }

  numAEl.addEventListener('input', () => updateLengthBadge(numAEl, lenAEl));
  numBEl.addEventListener('input', () => updateLengthBadge(numBEl, lenBEl));

  const onShortcut = (evt) => {
    if ((evt.metaKey || evt.ctrlKey) && evt.key === 'Enter') {
      evt.preventDefault();
      runOperation('multiply');
    }
  };
  numAEl.addEventListener('keydown', onShortcut);
  numBEl.addEventListener('keydown', onShortcut);

  document.getElementById('btn-mul')?.addEventListener('click', () => runOperation('multiply'));
  document.getElementById('btn-add')?.addEventListener('click', () => runOperation('add'));
  document.getElementById('btn-sub')?.addEventListener('click', () => runOperation('sub'));

  document.getElementById('btn-rand')?.addEventListener('click', () => {
    numAEl.value = NeurotechInterfaceKaratsubaEngine.generateRandomDigits(128);
    numBEl.value = NeurotechInterfaceKaratsubaEngine.generateRandomDigits(128);
    runOperation('multiply');
  });

  document.getElementById('btn-1024')?.addEventListener('click', () => {
    numAEl.value = NeurotechInterfaceKaratsubaEngine.generateRandomDigits(1024);
    numBEl.value = NeurotechInterfaceKaratsubaEngine.generateRandomDigits(1024);
    runOperation('multiply');
  });

  document.getElementById('btn-asym')?.addEventListener('click', () => {
    numAEl.value = `-${NeurotechInterfaceKaratsubaEngine.generateRandomDigits(240)}`;
    numBEl.value = NeurotechInterfaceKaratsubaEngine.generateRandomDigits(48);
    runOperation('multiply');
  });

  document.getElementById('btn-swap')?.addEventListener('click', () => {
    const tmp = numAEl.value;
    numAEl.value = numBEl.value;
    numBEl.value = tmp;
    runOperation('multiply');
  });

  document.getElementById('btn-neg-a')?.addEventListener('click', () => {
    if (negateInput(numAEl)) runOperation('multiply');
  });

  document.getElementById('btn-neg-b')?.addEventListener('click', () => {
    if (negateInput(numBEl)) runOperation('multiply');
  });

  document.getElementById('btn-clear')?.addEventListener('click', () => {
    numAEl.value = '0';
    numBEl.value = '0';
    runOperation('multiply');
  });

  toggleViewBtn?.addEventListener('click', () => {
    viewMode = viewMode === 'chunked' ? 'raw' : 'chunked';
    toggleViewBtn.textContent = viewMode === 'chunked' ? 'Show Raw' : 'Show Chunks';
    toggleViewBtn.setAttribute('aria-pressed', String(viewMode === 'raw'));
    renderResultOutput(lastResult);
  });

  document.getElementById('btn-copy')?.addEventListener('click', async () => {
    if (!copyStatusEl) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(lastResult);
      } else {
        throw new Error('Clipboard unavailable');
      }
      copyStatusEl.textContent = 'Copied exact integer';
    } catch {
      copyStatusEl.textContent = 'Select raw view to copy';
    }
    window.setTimeout(() => {
      if (copyStatusEl) copyStatusEl.textContent = '';
    }, 2200);
  });

  // Initial computation on load
  runOperation('multiply');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNeurotechKaratsubaUI);
  } else {
    initNeurotechKaratsubaUI();
  }
}

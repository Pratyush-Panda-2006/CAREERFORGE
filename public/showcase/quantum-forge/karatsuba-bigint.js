const LOG2_3 = Math.log2(3);
const UNSIGNED_DIGITS_RE = /^\d+$/;

function createEmptyMetrics(threshold) {
  return {
    karatsubaCalls: 0,
    internalCalls: 0,
    leafCalls: 0,
    maxDepth: 0,
    depthCounts: [],
    schoolbookOpsEstimate: 0,
    karatsubaDigitMuls: 0,
    karatsubaTheoreticalOps: 0,
    addSubOps: 0,
    speedupRatio: 1,
    digitCountA: 0,
    digitCountB: 0,
    productDigits: 0,
    threshold,
    elapsedMs: 0,
  };
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export class QuantumForgeKaratsubaEngine {
  constructor(options = {}) {
    const threshold = options.threshold === undefined ? 16 : options.threshold;
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError('Karatsuba base-case threshold must be an integer >= 1');
    }
    this.threshold = threshold;
    this.metrics = createEmptyMetrics(this.threshold);
  }

  _strip(digits) {
    let idx = 0;
    while (idx < digits.length - 1 && digits.charCodeAt(idx) === 48) {
      idx += 1;
    }
    return idx === 0 ? digits : digits.slice(idx);
  }

  _normalizeSigned(value, label = 'operand') {
    if (typeof value !== 'string') {
      throw new TypeError(`${label} must be a decimal integer string`);
    }
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw new RangeError(`${label} must not be empty`);
    }
    let neg = false;
    let body = trimmed;
    const first = trimmed.charCodeAt(0);
    if (first === 45) {
      neg = true;
      body = trimmed.slice(1);
    } else if (first === 43) {
      body = trimmed.slice(1);
    }
    if (body.length === 0 || !UNSIGNED_DIGITS_RE.test(body)) {
      throw new RangeError(`${label} must contain only optional sign and ASCII digits`);
    }
    const mag = this._strip(body);
    return {
      neg: mag === '0' ? false : neg,
      mag,
    };
  }

  _cmpAbs(a, b) {
    const x = this._strip(a);
    const y = this._strip(b);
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
    return this._strip(out.reverse().join(''));
  }

  _subUnsigned(a, b) {
    // Caller guarantees |a| >= |b| for unsigned operands.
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
      out.push(diff);
      i -= 1;
      j -= 1;
    }
    return this._strip(out.reverse().join(''));
  }

  _shift10(digits, power) {
    const clean = this._strip(digits);
    if (clean === '0' || power <= 0) return clean;
    return clean + '0'.repeat(power);
  }

  _addNormalized(na, nb) {
    if (na.neg === nb.neg) {
      const sum = this._addUnsigned(na.mag, nb.mag);
      return sum === '0' ? '0' : (na.neg ? `-${sum}` : sum);
    }
    const cmp = this._cmpAbs(na.mag, nb.mag);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const diff = this._subUnsigned(na.mag, nb.mag);
      return na.neg ? `-${diff}` : diff;
    }
    const diff = this._subUnsigned(nb.mag, na.mag);
    return nb.neg ? `-${diff}` : diff;
  }

  addStrings(a, b) {
    const na = this._normalizeSigned(a, 'a');
    const nb = this._normalizeSigned(b, 'b');
    return this._addNormalized(na, nb);
  }

  subStrings(a, b) {
    const na = this._normalizeSigned(a, 'a');
    const nb = this._normalizeSigned(b, 'b');
    const negB = nb.mag === '0' ? nb : { neg: !nb.neg, mag: nb.mag };
    return this._addNormalized(na, negB);
  }

  _schoolbook(a, b) {
    const x = this._strip(a);
    const y = this._strip(b);
    if (x === '0' || y === '0') return '0';
    const res = new Uint16Array(x.length + y.length);
    for (let i = x.length - 1; i >= 0; i -= 1) {
      const dx = x.charCodeAt(i) - 48;
      if (dx === 0) {
        this.metrics.karatsubaDigitMuls += y.length;
        continue;
      }
      for (let j = y.length - 1; j >= 0; j -= 1) {
        const dy = y.charCodeAt(j) - 48;
        const pos = i + j + 1;
        const sum = dx * dy + res[pos];
        res[pos] = sum % 10;
        res[pos - 1] += Math.floor(sum / 10);
      }
      this.metrics.karatsubaDigitMuls += y.length;
    }
    // Normalize any accumulated carries >= 10 just in case.
    for (let k = res.length - 1; k > 0; k -= 1) {
      if (res[k] >= 10) {
        res[k - 1] += Math.floor(res[k] / 10);
        res[k] %= 10;
      }
    }
    return this._strip(Array.from(res).join(''));
  }

  _recordDepth(depth) {
    this.metrics.karatsubaCalls += 1;
    if (depth > this.metrics.maxDepth) {
      this.metrics.maxDepth = depth;
    }
    const idx = depth - 1;
    this.metrics.depthCounts[idx] = (this.metrics.depthCounts[idx] || 0) + 1;
  }

  _karatsubaRec(a, b, depth) {
    this._recordDepth(depth);
    const x = this._strip(a);
    const y = this._strip(b);
    if (x === '0' || y === '0') {
      this.metrics.leafCalls += 1;
      return '0';
    }
    if (x.length <= this.threshold || y.length <= this.threshold) {
      this.metrics.leafCalls += 1;
      return this._schoolbook(x, y);
    }

    this.metrics.internalCalls += 1;
    const n = Math.max(x.length, y.length);
    const m = Math.floor(n / 2);
    const px = x.padStart(n, '0');
    const py = y.padStart(n, '0');

    const hi1 = px.slice(0, n - m);
    const lo1 = px.slice(n - m);
    const hi2 = py.slice(0, n - m);
    const lo2 = py.slice(n - m);

    const z0 = this._karatsubaRec(lo1, lo2, depth + 1);
    const z2 = this._karatsubaRec(hi1, hi2, depth + 1);

    const s1 = this._addUnsigned(lo1, hi1);
    const s2 = this._addUnsigned(lo2, hi2);
    const z1Prod = this._karatsubaRec(s1, s2, depth + 1);
    const z2PlusZ0 = this._addUnsigned(z2, z0);
    const z1 = this._subUnsigned(z1Prod, z2PlusZ0);

    const shiftedZ2 = this._shift10(z2, 2 * m);
    const shiftedZ1 = this._shift10(z1, m);
    const partial = this._addUnsigned(shiftedZ2, shiftedZ1);
    const combined = this._addUnsigned(partial, z0);

    this.metrics.addSubOps +=
      Math.max(lo1.length, hi1.length) +
      Math.max(lo2.length, hi2.length) +
      Math.max(z2.length, z0.length) +
      Math.max(z1Prod.length, z2PlusZ0.length) +
      Math.max(shiftedZ2.length, shiftedZ1.length) +
      Math.max(partial.length, z0.length);

    return combined;
  }

  multiplyKaratsuba(a, b) {
    const start = nowMs();
    const na = this._normalizeSigned(a, 'a');
    const nb = this._normalizeSigned(b, 'b');
    const isZero = na.mag === '0' || nb.mag === '0';
    const maxLen = Math.max(na.mag.length, nb.mag.length);

    this.metrics = createEmptyMetrics(this.threshold);
    this.metrics.digitCountA = na.mag.length;
    this.metrics.digitCountB = nb.mag.length;

    if (isZero) {
      this.metrics.productDigits = 1;
      this.metrics.elapsedMs = Number((nowMs() - start).toFixed(3));
      return '0';
    }

    const schoolbookOps = na.mag.length * nb.mag.length;
    const theoreticalOps =
      na.mag.length <= this.threshold || nb.mag.length <= this.threshold
        ? schoolbookOps
        : Math.max(1, Math.round(Math.pow(maxLen, LOG2_3)));

    this.metrics.schoolbookOpsEstimate = schoolbookOps;
    this.metrics.karatsubaTheoreticalOps = theoreticalOps;

    const prodMag = this._karatsubaRec(na.mag, nb.mag, 1);
    this.metrics.productDigits = prodMag.length;
    this.metrics.speedupRatio =
      this.metrics.karatsubaDigitMuls > 0
        ? Number((schoolbookOps / this.metrics.karatsubaDigitMuls).toFixed(3))
        : 1;
    this.metrics.elapsedMs = Number((nowMs() - start).toFixed(3));

    const neg = na.neg !== nb.neg;
    return neg ? `-${prodMag}` : prodMag;
  }

  getMetrics() {
    return {
      ...this.metrics,
      depthCounts: [...this.metrics.depthCounts],
    };
  }
}

function generateRandomDigits(length) {
  const digits = new Array(length);
  for (let i = 0; i < length; i += 1) {
    digits[i] = i === 0 ? String(1 + Math.floor(Math.random() * 9)) : String(Math.floor(Math.random() * 10));
  }
  return digits.join('');
}

function chunkDigits(value, chunkSize) {
  const neg = value.startsWith('-');
  const mag = neg ? value.slice(1) : value;
  const chunks = [];
  const firstLen = mag.length % chunkSize || chunkSize;
  chunks.push(mag.slice(0, firstLen));
  for (let i = firstLen; i < mag.length; i += chunkSize) {
    chunks.push(mag.slice(i, i + chunkSize));
  }
  return { neg, chunks };
}

function formatNumber(n) {
  return n.toLocaleString('en-US');
}

function initUI() {
  const numAEl = document.getElementById('num-a');
  const numBEl = document.getElementById('num-b');
  const digitsAEl = document.getElementById('digits-a');
  const digitsBEl = document.getElementById('digits-b');
  const thresholdEl = document.getElementById('threshold-select');
  const chunkSizeEl = document.getElementById('chunk-size-select');
  const errorEl = document.getElementById('error-banner');
  const productMetaEl = document.getElementById('product-meta');
  const productOutEl = document.getElementById('product-out');
  const copyStatusEl = document.getElementById('copy-status');

  const metricCallsEl = document.getElementById('m-calls');
  const metricInternalEl = document.getElementById('m-internal');
  const metricLeafEl = document.getElementById('m-leaf');
  const metricDepthEl = document.getElementById('m-depth');
  const metricSchoolEl = document.getElementById('m-school');
  const metricKaraOpsEl = document.getElementById('m-kara-ops');
  const metricTheoEl = document.getElementById('m-theoretical');
  const metricAddSubEl = document.getElementById('m-addsub');
  const metricSpeedupEl = document.getElementById('m-speedup');
  const metricTimeEl = document.getElementById('m-time');

  const meterSchoolEl = document.getElementById('meter-school');
  const meterSchoolLabelEl = document.getElementById('meter-school-label');
  const meterKaraEl = document.getElementById('meter-kara');
  const meterKaraLabelEl = document.getElementById('meter-kara-label');
  const meterTheoEl = document.getElementById('meter-theo');
  const meterTheoLabelEl = document.getElementById('meter-theo-label');
  const depthBadgesEl = document.getElementById('depth-badges');

  let lastProduct = '';

  function updateInputDigitCounts() {
    const cleanCount = (val) => val.replace(/[\s+-]/g, '').length;
    if (digitsAEl) digitsAEl.textContent = `${formatNumber(cleanCount(numAEl.value))} digits`;
    if (digitsBEl) digitsBEl.textContent = `${formatNumber(cleanCount(numBEl.value))} digits`;
  }

  function showError(message) {
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  function clearError() {
    errorEl.textContent = '';
    errorEl.hidden = true;
  }

  function renderChunks(product) {
    const chunkSize = Number(chunkSizeEl?.value || 8);
    const { neg, chunks } = chunkDigits(product, chunkSize);
    const fragment = document.createDocumentFragment();

    if (neg) {
      const signEl = document.createElement('span');
      signEl.className = 'digit-sign';
      signEl.textContent = '−';
      signEl.setAttribute('aria-label', 'negative sign');
      fragment.appendChild(signEl);
    }

    const totalDigits = product.startsWith('-') ? product.length - 1 : product.length;
    let remaining = totalDigits;
    chunks.forEach((chunk, index) => {
      const span = document.createElement('span');
      span.className = index % 2 === 0 ? 'digit-chunk' : 'digit-chunk digit-chunk--alt';
      span.textContent = chunk;
      const highPos = remaining;
      const lowPos = remaining - chunk.length + 1;
      span.title = highPos === lowPos ? `10^${lowPos - 1}` : `10^${highPos - 1} .. 10^${lowPos - 1}`;
      fragment.appendChild(span);
      remaining -= chunk.length;
    });

    productOutEl.replaceChildren(fragment);
  }

  function renderDepthBadges(depthCounts) {
    if (depthCounts.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'depth-badge depth-badge--idle';
      empty.textContent = 'Depth 0 · 0 calls (zero short-circuit)';
      depthBadgesEl.replaceChildren(empty);
      return;
    }

    const peak = Math.max(...depthCounts);
    const fragment = document.createDocumentFragment();
    depthCounts.forEach((count, idx) => {
      const depth = idx + 1;
      const badge = document.createElement('span');
      const intensity = peak > 0 ? Math.max(0.2, count / peak) : 0.2;
      badge.className = depth === depthCounts.length ? 'depth-badge depth-badge--leaf' : 'depth-badge';
      badge.style.setProperty('--depth-intensity', intensity.toFixed(2));
      badge.textContent = `D${depth} · ${formatNumber(count)} ${count === 1 ? 'call' : 'calls'}`;
      fragment.appendChild(badge);
    });
    depthBadgesEl.replaceChildren(fragment);
  }

  function renderMeters(m) {
    const maxOps = Math.max(m.schoolbookOpsEstimate, m.karatsubaDigitMuls, m.karatsubaTheoreticalOps, 1);
    const pct = (v) => `${Math.max(v > 0 ? 2 : 0, Math.min(100, (v / maxOps) * 100)).toFixed(1)}%`;

    meterSchoolEl.style.width = pct(m.schoolbookOpsEstimate);
    meterSchoolLabelEl.textContent = `${formatNumber(m.schoolbookOpsEstimate)} digit muls`;

    meterKaraEl.style.width = pct(m.karatsubaDigitMuls);
    meterKaraLabelEl.textContent = `${formatNumber(m.karatsubaDigitMuls)} digit muls (${m.speedupRatio.toFixed(2)}× vs schoolbook)`;

    meterTheoEl.style.width = pct(m.karatsubaTheoreticalOps);
    meterTheoLabelEl.textContent = `${formatNumber(m.karatsubaTheoreticalOps)} est. ops`;
  }

  function runMultiply() {
    updateInputDigitCounts();
    copyStatusEl.textContent = '';
    const threshold = Number(thresholdEl?.value || 16);
    const engine = new QuantumForgeKaratsubaEngine({ threshold });

    let result;
    try {
      result = engine.multiplyKaratsuba(numAEl.value, numBEl.value);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Invalid integer input');
      return;
    }

    clearError();
    lastProduct = result;
    const m = engine.getMetrics();
    renderChunks(result);

    const signLabel = result.startsWith('-') ? 'Negative' : result === '0' ? 'Zero' : 'Positive';
    productMetaEl.textContent = `${formatNumber(m.productDigits)} digits · ${signLabel} · Base-case threshold ≤ ${m.threshold}`;

    metricCallsEl.textContent = formatNumber(m.karatsubaCalls);
    metricInternalEl.textContent = formatNumber(m.internalCalls);
    metricLeafEl.textContent = formatNumber(m.leafCalls);
    metricDepthEl.textContent = String(m.maxDepth);
    metricSchoolEl.textContent = formatNumber(m.schoolbookOpsEstimate);
    metricKaraOpsEl.textContent = formatNumber(m.karatsubaDigitMuls);
    metricTheoEl.textContent = formatNumber(m.karatsubaTheoreticalOps);
    metricAddSubEl.textContent = formatNumber(m.addSubOps);
    metricSpeedupEl.textContent = `${m.speedupRatio.toFixed(2)}×`;
    metricTimeEl.textContent = `${m.elapsedMs.toFixed(2)} ms`;

    renderMeters(m);
    renderDepthBadges(m.depthCounts);
  }

  document.getElementById('btn-multiply')?.addEventListener('click', runMultiply);

  document.getElementById('btn-random-128')?.addEventListener('click', () => {
    numAEl.value = generateRandomDigits(128);
    numBEl.value = generateRandomDigits(128);
    runMultiply();
  });

  document.getElementById('btn-random-1024')?.addEventListener('click', () => {
    numAEl.value = generateRandomDigits(1024);
    numBEl.value = generateRandomDigits(1024);
    runMultiply();
  });

  document.getElementById('btn-swap')?.addEventListener('click', () => {
    const tmp = numAEl.value;
    numAEl.value = numBEl.value;
    numBEl.value = tmp;
    runMultiply();
  });

  document.getElementById('btn-clear')?.addEventListener('click', () => {
    numAEl.value = '0';
    numBEl.value = '0';
    runMultiply();
  });

  document.getElementById('preset-asymmetric')?.addEventListener('click', () => {
    numAEl.value = '9'.repeat(200);
    numBEl.value = '7418529630147';
    runMultiply();
  });

  document.getElementById('preset-negative')?.addEventListener('click', () => {
    numAEl.value = `-${'31415926535897932384'.repeat(6)}`;
    numBEl.value = '27182818284590452353'.repeat(6);
    runMultiply();
  });

  document.getElementById('btn-copy')?.addEventListener('click', async () => {
    if (!lastProduct) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(lastProduct);
        copyStatusEl.textContent = 'Copied raw product!';
      } else {
        copyStatusEl.textContent = 'Clipboard API unavailable in this context.';
      }
    } catch {
      copyStatusEl.textContent = 'Could not copy to clipboard.';
    }
  });

  numAEl?.addEventListener('input', updateInputDigitCounts);
  numBEl?.addEventListener('input', updateInputDigitCounts);
  thresholdEl?.addEventListener('change', runMultiply);
  chunkSizeEl?.addEventListener('change', () => {
    if (lastProduct) renderChunks(lastProduct);
  });

  runMultiply();
}

if (typeof document !== 'undefined') {
  initUI();
}

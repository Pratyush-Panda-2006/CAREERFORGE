const LOG2_OF_3 = Math.log2(3);
const SIGNED_INTEGER_RE = /^[+-]?\d+$/;
const MAX_TRACE_NODES = 24;
const SCHOOLBOOK_VERIFY_MAX_OPS = 2_500_000;

function stripLeadingZeros(digits) {
  let start = 0;
  const limit = digits.length - 1;
  while (start < limit && digits.charCodeAt(start) === 48) {
    start++;
  }
  return start === 0 ? digits : digits.slice(start);
}

function normalizeInteger(value, label = 'operand') {
  if (typeof value !== 'string') {
    throw new TypeError(`${label} must be a base-10 integer string`);
  }
  const trimmed = value.trim();
  if (!SIGNED_INTEGER_RE.test(trimmed)) {
    throw new RangeError(`${label} must be a valid signed base-10 integer string`);
  }

  let negative = false;
  let body = trimmed;
  const first = trimmed.charCodeAt(0);
  if (first === 45) {
    negative = true;
    body = trimmed.slice(1);
  } else if (first === 43) {
    body = trimmed.slice(1);
  }

  const digits = stripLeadingZeros(body);
  if (digits === '0') {
    negative = false;
  }
  return { negative, digits };
}

function compareAbs(a, b) {
  if (a.length !== b.length) {
    return a.length < b.length ? -1 : 1;
  }
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function addAbs(a, b) {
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
    i--;
    j--;
  }

  out.reverse();
  return stripLeadingZeros(out.join(''));
}

function subAbs(a, b) {
  // Assumes a >= b (non-negative unsigned decimal strings)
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
    i--;
    j--;
  }

  out.reverse();
  return stripLeadingZeros(out.join(''));
}

function shiftLeft(digits, power) {
  if (power <= 0 || digits === '0') return digits;
  return digits + '0'.repeat(power);
}

function splitAt(digits, m) {
  if (digits.length <= m) {
    return ['0', digits];
  }
  const pivot = digits.length - m;
  return [
    stripLeadingZeros(digits.slice(0, pivot)),
    stripLeadingZeros(digits.slice(pivot))
  ];
}

function schoolbookAbs(a, b) {
  if (a === '0' || b === '0') return '0';
  const lenA = a.length;
  const lenB = b.length;
  const acc = new Uint32Array(lenA + lenB);

  for (let i = lenA - 1; i >= 0; i--) {
    const da = a.charCodeAt(i) - 48;
    if (da === 0) continue;
    let carry = 0;
    for (let j = lenB - 1; j >= 0; j--) {
      const idx = i + j + 1;
      const prod = da * (b.charCodeAt(j) - 48) + acc[idx] + carry;
      acc[idx] = prod % 10;
      carry = (prod - acc[idx]) / 10;
    }
    let k = i;
    while (carry > 0) {
      const sum = acc[k] + carry;
      acc[k] = sum % 10;
      carry = (sum - acc[k]) / 10;
      k--;
    }
  }

  let start = 0;
  const limit = acc.length - 1;
  while (start < limit && acc[start] === 0) {
    start++;
  }
  const chars = new Array(acc.length - start);
  for (let i = start; i < acc.length; i++) {
    chars[i - start] = String(acc[i]);
  }
  return chars.join('');
}

function previewDigits(digits, head = 6, tail = 4) {
  if (digits.length <= head + tail + 3) {
    return digits;
  }
  return `${digits.slice(0, head)}…${digits.slice(-tail)}`;
}

function nowMs() {
  if (typeof globalThis.performance !== 'undefined' && typeof globalThis.performance.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

export function generateRandomDigits(length) {
  if (!Number.isInteger(length) || length < 1) {
    throw new RangeError('length must be a positive integer');
  }
  const digits = new Array(length);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    cryptoObj.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      digits[i] = i === 0 && length > 1 ? String((bytes[i] % 9) + 1) : String(bytes[i] % 10);
    }
    return digits.join('');
  }
  for (let i = 0; i < length; i++) {
    digits[i] = i === 0 && length > 1
      ? String(Math.floor(Math.random() * 9) + 1)
      : String(Math.floor(Math.random() * 10));
  }
  return digits.join('');
}

export function formatChunks(value, chunkSize = 8) {
  if (typeof value !== 'string' || !value.length) return [];
  const negative = value.startsWith('-');
  const digits = negative ? value.slice(1) : value;
  const chunks = [];
  for (let end = digits.length; end > 0; end -= chunkSize) {
    const start = Math.max(0, end - chunkSize);
    chunks.push({
      text: digits.slice(start, end),
      highOrderIndex: digits.length - end,
      lowOrderIndex: digits.length - start - 1
    });
  }
  chunks.reverse();
  if (negative && chunks.length > 0) {
    chunks[0] = { ...chunks[0], text: `-${chunks[0].text}` };
  }
  return chunks;
}

export class FintechVaultKaratsubaEngine {
  constructor(options = {}) {
    const threshold = options.baseCaseThreshold ?? 1;
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError('baseCaseThreshold must be a positive integer');
    }
    this.baseCaseThreshold = threshold;
    this._metrics = this._createEmptyMetrics();
  }

  _createEmptyMetrics() {
    return {
      digitsA: 0,
      digitsB: 0,
      maxDigits: 0,
      resultDigits: 0,
      baseCaseThreshold: this.baseCaseThreshold,
      karatsubaCalls: 0,
      karatsubaLeafCalls: 0,
      karatsubaDigitOps: 0,
      karatsubaAdditions: 0,
      karatsubaSubtractions: 0,
      schoolbookSubCalls: 0,
      theoreticalKaratsuba: 0,
      subCallReductionRatio: 0,
      callRatioVsSchoolbook: 0,
      digitOpSpeedup: 0,
      maxDepth: 0,
      depthCounts: [],
      durationMs: 0,
      shortCircuitedZero: false,
      trace: []
    };
  }

  setBaseCaseThreshold(threshold) {
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError('baseCaseThreshold must be a positive integer');
    }
    this.baseCaseThreshold = threshold;
  }

  addStrings(a, b) {
    const na = normalizeInteger(a, 'a');
    const nb = normalizeInteger(b, 'b');

    if (na.negative === nb.negative) {
      const sum = addAbs(na.digits, nb.digits);
      if (sum === '0') return '0';
      return na.negative ? `-${sum}` : sum;
    }

    const cmp = compareAbs(na.digits, nb.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const diff = subAbs(na.digits, nb.digits);
      return na.negative ? `-${diff}` : diff;
    }
    const diff = subAbs(nb.digits, na.digits);
    return nb.negative ? `-${diff}` : diff;
  }

  subStrings(a, b) {
    const na = normalizeInteger(a, 'a');
    const nb = normalizeInteger(b, 'b');
    const flippedB = nb.digits === '0' ? '0' : nb.negative ? nb.digits : `-${nb.digits}`;
    const canonicalA = na.digits === '0' ? '0' : na.negative ? `-${na.digits}` : na.digits;
    return this.addStrings(canonicalA, flippedB);
  }

  multiplySchoolbook(a, b) {
    const na = normalizeInteger(a, 'a');
    const nb = normalizeInteger(b, 'b');
    const mag = schoolbookAbs(na.digits, nb.digits);
    if (mag === '0') return '0';
    return na.negative !== nb.negative ? `-${mag}` : mag;
  }

  multiplyKaratsuba(a, b) {
    const na = normalizeInteger(a, 'a');
    const nb = normalizeInteger(b, 'b');

    const metrics = this._createEmptyMetrics();
    metrics.digitsA = na.digits.length;
    metrics.digitsB = nb.digits.length;
    metrics.maxDigits = Math.max(metrics.digitsA, metrics.digitsB);
    metrics.theoreticalKaratsuba = metrics.maxDigits <= 1
      ? metrics.maxDigits
      : Math.round(Math.pow(metrics.maxDigits, LOG2_OF_3));

    const start = nowMs();

    if (na.digits === '0' || nb.digits === '0') {
      metrics.resultDigits = 1;
      metrics.schoolbookSubCalls = 0;
      metrics.shortCircuitedZero = true;
      metrics.karatsubaCalls = 1;
      metrics.karatsubaLeafCalls = 1;
      metrics.depthCounts = [1];
      metrics.durationMs = Number((nowMs() - start).toFixed(4));
      metrics.trace.push({
        depth: 0,
        label: 'root',
        aDigits: metrics.digitsA,
        bDigits: metrics.digitsB,
        splitAt: 0,
        aPreview: previewDigits(na.digits),
        bPreview: previewDigits(nb.digits),
        resultPreview: '0'
      });
      this._metrics = metrics;
      return '0';
    }

    metrics.schoolbookSubCalls = metrics.digitsA * metrics.digitsB;
    const mag = this._karatsubaAbs(na.digits, nb.digits, 0, 'root', metrics);
    const result = na.negative !== nb.negative ? `-${mag}` : mag;

    metrics.resultDigits = mag.length;
    metrics.durationMs = Number((nowMs() - start).toFixed(4));
    metrics.digitOpSpeedup = metrics.karatsubaDigitOps > 0
      ? Number((metrics.schoolbookSubCalls / metrics.karatsubaDigitOps).toFixed(3))
      : 0;
    metrics.callRatioVsSchoolbook = metrics.karatsubaCalls > 0
      ? Number((metrics.schoolbookSubCalls / metrics.karatsubaCalls).toFixed(3))
      : 0;
    metrics.subCallReductionRatio = metrics.digitOpSpeedup;

    this._metrics = metrics;
    return result;
  }

  _karatsubaAbs(x, y, depth, label, metrics) {
    metrics.karatsubaCalls++;
    if (depth > metrics.maxDepth) {
      metrics.maxDepth = depth;
    }
    metrics.depthCounts[depth] = (metrics.depthCounts[depth] || 0) + 1;

    let traceEntry = null;
    if (metrics.trace.length < MAX_TRACE_NODES) {
      traceEntry = {
        depth,
        label,
        aDigits: x.length,
        bDigits: y.length,
        splitAt: 0,
        aPreview: previewDigits(x),
        bPreview: previewDigits(y),
        resultPreview: ''
      };
      metrics.trace.push(traceEntry);
    }

    if (x === '0' || y === '0') {
      metrics.karatsubaLeafCalls++;
      if (traceEntry) traceEntry.resultPreview = '0';
      return '0';
    }

    if (x.length <= this.baseCaseThreshold || y.length <= this.baseCaseThreshold) {
      metrics.karatsubaLeafCalls++;
      metrics.karatsubaDigitOps += x.length * y.length;
      const baseProd = schoolbookAbs(x, y);
      if (traceEntry) traceEntry.resultPreview = previewDigits(baseProd);
      return baseProd;
    }

    const n = Math.max(x.length, y.length);
    const m = Math.floor(n / 2);
    if (traceEntry) traceEntry.splitAt = m;

    const [xHigh, xLow] = splitAt(x, m);
    const [yHigh, yLow] = splitAt(y, m);

    const z0 = this._karatsubaAbs(xLow, yLow, depth + 1, `${label}.z0`, metrics);
    const z2 = this._karatsubaAbs(xHigh, yHigh, depth + 1, `${label}.z2`, metrics);

    const sumX = addAbs(xHigh, xLow);
    const sumY = addAbs(yHigh, yLow);
    metrics.karatsubaAdditions += 2;

    const z1 = this._karatsubaAbs(sumX, sumY, depth + 1, `${label}.z1`, metrics);

    const z2PlusZ0 = addAbs(z2, z0);
    metrics.karatsubaAdditions += 1;

    const middle = subAbs(z1, z2PlusZ0);
    metrics.karatsubaSubtractions += 1;

    const highTerm = shiftLeft(z2, m * 2);
    const midTerm = shiftLeft(middle, m);
    const merged = addAbs(addAbs(highTerm, midTerm), z0);
    metrics.karatsubaAdditions += 2;

    if (traceEntry) traceEntry.resultPreview = previewDigits(merged);
    return merged;
  }

  getMetrics() {
    return {
      ...this._metrics,
      depthCounts: this._metrics.depthCounts.slice(),
      trace: this._metrics.trace.map((entry) => ({ ...entry }))
    };
  }
}

function sanitizeUiInput(raw) {
  return raw.replace(/[\s,_]/g, '');
}

function formatNumber(n) {
  return Number.isFinite(n) ? n.toLocaleString('en-US') : '0';
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

if (typeof document !== 'undefined') {
  const engine = new FintechVaultKaratsubaEngine({ baseCaseThreshold: 1 });

  const inputA = document.getElementById('input-a');
  const inputB = document.getElementById('input-b');
  const digitsABadge = document.getElementById('digits-a');
  const digitsBBadge = document.getElementById('digits-b');
  const thresholdSelect = document.getElementById('threshold-select');
  const errorBanner = document.getElementById('error-banner');
  const statusLine = document.getElementById('status-line');

  const btnMultiply = document.getElementById('btn-multiply');
  const btnAdd = document.getElementById('btn-add');
  const btnSub = document.getElementById('btn-sub');
  const btnGen128 = document.getElementById('btn-gen-128');
  const btnSwap = document.getElementById('btn-swap');
  const btnClear = document.getElementById('btn-clear');
  const btnCopy = document.getElementById('btn-copy');
  const btnToggleChunks = document.getElementById('btn-toggle-chunks');
  const btnRunBench = document.getElementById('btn-run-bench');
  const presetButtons = document.querySelectorAll('[data-preset]');

  const outputRaw = document.getElementById('output-raw');
  const outputOpLabel = document.getElementById('output-op-label');
  const outputDigitsBadge = document.getElementById('output-digits');
  const verifyPill = document.getElementById('verify-pill');
  const chunkGrid = document.getElementById('chunk-grid');
  const chunkNote = document.getElementById('chunk-note');

  const metricSchoolbook = document.getElementById('metric-schoolbook');
  const metricKaratsubaCalls = document.getElementById('metric-karatsuba-calls');
  const metricLeafOps = document.getElementById('metric-leaf-ops');
  const metricDepthBadge = document.getElementById('metric-depth-badge');
  const metricTime = document.getElementById('metric-time');
  const metricAddSub = document.getElementById('metric-add-sub');
  const speedupPill = document.getElementById('speedup-pill');
  const callRatioNote = document.getElementById('call-ratio-note');

  const meterSchoolbook = document.getElementById('meter-schoolbook');
  const meterKaratsuba = document.getElementById('meter-karatsuba');
  const meterTheory = document.getElementById('meter-theory');
  const meterSchoolbookVal = document.getElementById('meter-schoolbook-val');
  const meterKaratsubaVal = document.getElementById('meter-karatsuba-val');
  const meterTheoryVal = document.getElementById('meter-theory-val');

  const depthList = document.getElementById('depth-list');
  const traceBody = document.getElementById('trace-body');
  const benchBody = document.getElementById('bench-body');

  let lastResult = '';
  let showAllChunks = false;

  const updateInputBadges = () => {
    const cleanA = sanitizeUiInput(inputA.value).replace(/^[+-]/, '');
    const cleanB = sanitizeUiInput(inputB.value).replace(/^[+-]/, '');
    const countA = /^\d+$/.test(cleanA) ? stripLeadingZeros(cleanA).length : 0;
    const countB = /^\d+$/.test(cleanB) ? stripLeadingZeros(cleanB).length : 0;
    digitsABadge.textContent = `${formatNumber(countA)} digits`;
    digitsBBadge.textContent = `${formatNumber(countB)} digits`;
  };

  const setError = (msg) => {
    if (!msg) {
      errorBanner.hidden = true;
      errorBanner.textContent = '';
      return;
    }
    errorBanner.hidden = false;
    errorBanner.textContent = msg;
  };

  const renderChunks = (value) => {
    chunkGrid.replaceChildren();
    if (!value) {
      chunkNote.textContent = '';
      btnToggleChunks.hidden = true;
      return;
    }

    const chunks = formatChunks(value, 8);
    const limit = showAllChunks ? chunks.length : Math.min(chunks.length, 64);
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < limit; i++) {
      const ch = chunks[i];
      const block = makeEl('div', 'digit-chunk');
      if (i === 0 && ch.text.startsWith('-')) {
        block.classList.add('digit-chunk-negative');
      } else if (i % 2 === 1) {
        block.classList.add('digit-chunk-alt');
      }
      block.appendChild(makeEl('span', 'digit-chunk-value', ch.text));
      block.appendChild(makeEl('span', 'digit-chunk-index', `10^${ch.highOrderIndex}`));
      fragment.appendChild(block);
    }

    chunkGrid.appendChild(fragment);

    if (chunks.length > 64) {
      btnToggleChunks.hidden = false;
      btnToggleChunks.textContent = showAllChunks
        ? 'Collapse to 64 Chunks'
        : `Show All ${formatNumber(chunks.length)} Chunks`;
      chunkNote.textContent = showAllChunks
        ? `Showing all ${formatNumber(chunks.length)} 8-digit monospace blocks.`
        : `Showing top ${limit} of ${formatNumber(chunks.length)} 8-digit blocks for responsiveness.`;
    } else {
      btnToggleChunks.hidden = true;
      chunkNote.textContent = `${formatNumber(chunks.length)} block${chunks.length === 1 ? '' : 's'} (8 digits per chunk).`;
    }
  };

  const renderMetrics = (metrics, verifyState) => {
    metricSchoolbook.textContent = formatNumber(metrics.schoolbookSubCalls);
    metricKaratsubaCalls.textContent = formatNumber(metrics.karatsubaCalls);
    metricLeafOps.textContent = formatNumber(metrics.karatsubaDigitOps);
    metricDepthBadge.textContent = `Depth ${metrics.maxDepth}`;
    metricTime.textContent = `${metrics.durationMs.toFixed(3)} ms`;
    metricAddSub.textContent = `${formatNumber(metrics.karatsubaAdditions)} / ${formatNumber(metrics.karatsubaSubtractions)}`;

    if (metrics.shortCircuitedZero) {
      speedupPill.textContent = 'Short-Circuited (0)';
      callRatioNote.textContent = 'Zero operand exited immediately without recursive splitting.';
    } else if (metrics.digitOpSpeedup >= 1) {
      speedupPill.textContent = `${metrics.digitOpSpeedup.toFixed(2)}× fewer digit ops`;
      callRatioNote.textContent = `Total call ratio vs schoolbook: ${metrics.callRatioVsSchoolbook.toFixed(2)}× · Theoretical n^1.585: ${formatNumber(metrics.theoreticalKaratsuba)}`;
    } else {
      speedupPill.textContent = `${metrics.digitOpSpeedup.toFixed(2)}× (below crossover)`;
      callRatioNote.textContent = `Small inputs incur recursion overhead before O(n^1.585) dominates O(n^2).`;
    }

    const maxBar = Math.max(
      metrics.schoolbookSubCalls,
      metrics.karatsubaDigitOps,
      metrics.karatsubaCalls,
      metrics.theoreticalKaratsuba,
      1
    );

    const schoolbookPct = metrics.schoolbookSubCalls > 0 ? Math.max(2, (metrics.schoolbookSubCalls / maxBar) * 100) : 0;
    const karatsubaPct = metrics.karatsubaDigitOps > 0 ? Math.max(2, (metrics.karatsubaDigitOps / maxBar) * 100) : 0;
    const theoryPct = metrics.theoreticalKaratsuba > 0 ? Math.max(2, (metrics.theoreticalKaratsuba / maxBar) * 100) : 0;

    meterSchoolbook.style.width = `${schoolbookPct}%`;
    meterKaratsuba.style.width = `${karatsubaPct}%`;
    meterTheory.style.width = `${theoryPct}%`;
    meterSchoolbookVal.textContent = `${formatNumber(metrics.schoolbookSubCalls)} ops`;
    meterKaratsubaVal.textContent = `${formatNumber(metrics.karatsubaDigitOps)} leaf ops · ${formatNumber(metrics.karatsubaCalls)} calls`;
    meterTheoryVal.textContent = `${formatNumber(metrics.theoreticalKaratsuba)} ops`;

    verifyPill.className = 'verify-pill';
    if (verifyState.status === 'match') {
      verifyPill.classList.add('verify-match');
      verifyPill.textContent = `✓ Verified vs Schoolbook (${verifyState.ms.toFixed(2)} ms)`;
    } else if (verifyState.status === 'mismatch') {
      verifyPill.classList.add('verify-mismatch');
      verifyPill.textContent = '✕ Mismatch Detected';
    } else if (verifyState.status === 'skipped') {
      verifyPill.classList.add('verify-muted');
      verifyPill.textContent = 'Schoolbook Verify Skipped (>2.5M ops)';
    } else {
      verifyPill.classList.add('verify-muted');
      verifyPill.textContent = verifyState.label;
    }

    depthList.replaceChildren();
    const maxCount = Math.max(...metrics.depthCounts, 1);
    metrics.depthCounts.forEach((count, depth) => {
      const row = makeEl('div', 'depth-row');
      const badge = makeEl('span', `depth-badge depth-tier-${depth % 5}`, `d${depth}`);
      const track = makeEl('div', 'depth-bar-track');
      const fill = makeEl('div', 'depth-bar-fill');
      fill.style.width = `${Math.max(3, (count / maxCount) * 100)}%`;
      track.appendChild(fill);
      const countEl = makeEl('span', 'depth-count', `${formatNumber(count)} call${count === 1 ? '' : 's'}`);
      row.append(badge, track, countEl);
      depthList.appendChild(row);
    });

    traceBody.replaceChildren();
    metrics.trace.forEach((entry) => {
      const tr = document.createElement('tr');
      const tdDepth = document.createElement('td');
      tdDepth.appendChild(makeEl('span', `depth-badge depth-tier-${entry.depth % 5}`, `d${entry.depth}`));
      const tdLabel = makeEl('td', 'mono-cell', entry.label);
      const tdDims = makeEl('td', 'mono-cell', `${entry.aDigits} × ${entry.bDigits}`);
      const tdSplit = makeEl('td', 'mono-cell', entry.splitAt > 0 ? `m=${entry.splitAt}` : 'base');
      const tdA = makeEl('td', 'mono-cell', entry.aPreview);
      const tdB = makeEl('td', 'mono-cell', entry.bPreview);
      const tdRes = makeEl('td', 'mono-cell', entry.resultPreview);
      tr.append(tdDepth, tdLabel, tdDims, tdSplit, tdA, tdB, tdRes);
      traceBody.appendChild(tr);
    });
  };

  const runMultiply = () => {
    setError('');
    try {
      const rawA = sanitizeUiInput(inputA.value);
      const rawB = sanitizeUiInput(inputB.value);
      const threshold = Number.parseInt(thresholdSelect.value, 10);
      engine.setBaseCaseThreshold(threshold);

      const product = engine.multiplyKaratsuba(rawA, rawB);
      const metrics = engine.getMetrics();
      lastResult = product;
      showAllChunks = false;

      outputOpLabel.textContent = 'Exact Product (A × B)';
      outputRaw.value = product;
      outputDigitsBadge.textContent = `${formatNumber(metrics.resultDigits)} digits`;
      renderChunks(product);

      let verifyState = { status: 'skipped' };
      if (metrics.schoolbookSubCalls <= SCHOOLBOOK_VERIFY_MAX_OPS) {
        const t0 = nowMs();
        const schoolbookProduct = engine.multiplySchoolbook(rawA, rawB);
        const dt = nowMs() - t0;
        verifyState = product === schoolbookProduct
          ? { status: 'match', ms: dt }
          : { status: 'mismatch', ms: dt };
      }

      renderMetrics(metrics, verifyState);
      statusLine.textContent = `Computed ${formatNumber(metrics.digitsA)} × ${formatNumber(metrics.digitsB)} digit product using Karatsuba (cutoff=${threshold}) in ${metrics.durationMs.toFixed(3)} ms.`;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      statusLine.textContent = 'Input validation failed.';
    }
  };

  const runLinearOp = (mode) => {
    setError('');
    try {
      const rawA = sanitizeUiInput(inputA.value);
      const rawB = sanitizeUiInput(inputB.value);
      const t0 = nowMs();
      const result = mode === 'add' ? engine.addStrings(rawA, rawB) : engine.subStrings(rawA, rawB);
      const dt = nowMs() - t0;
      const resultLen = result.startsWith('-') ? result.length - 1 : result.length;

      lastResult = result;
      showAllChunks = false;
      outputOpLabel.textContent = mode === 'add' ? 'Exact Sum (A + B)' : 'Exact Difference (A − B)';
      outputRaw.value = result;
      outputDigitsBadge.textContent = `${formatNumber(resultLen)} digits`;
      verifyPill.className = 'verify-pill verify-muted';
      verifyPill.textContent = `O(n) String Arithmetic (${dt.toFixed(3)} ms)`;
      renderChunks(result);
      statusLine.textContent = `Computed exact ${mode === 'add' ? 'sum' : 'difference'} (${formatNumber(resultLen)} digits) in ${dt.toFixed(3)} ms.`;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const applyPreset = (name) => {
    setError('');
    if (name === '64' || name === '128' || name === '256' || name === '512' || name === '1024') {
      const len = Number.parseInt(name, 10);
      inputA.value = generateRandomDigits(len);
      inputB.value = generateRandomDigits(len);
    } else if (name === 'asymmetric') {
      inputA.value = generateRandomDigits(256);
      inputB.value = generateRandomDigits(29);
    } else if (name === 'negative') {
      inputA.value = `-${generateRandomDigits(128)}`;
      inputB.value = generateRandomDigits(128);
    } else if (name === 'zero') {
      inputA.value = '0';
      inputB.value = generateRandomDigits(128);
    }
    updateInputBadges();
    runMultiply();
  };

  const runScalingBenchmark = () => {
    const sizes = [32, 64, 128, 256, 512, 1024];
    const threshold = Number.parseInt(thresholdSelect.value, 10);
    const benchEngine = new FintechVaultKaratsubaEngine({ baseCaseThreshold: threshold });
    benchBody.replaceChildren();

    sizes.forEach((size) => {
      const a = generateRandomDigits(size);
      const b = generateRandomDigits(size);
      benchEngine.multiplyKaratsuba(a, b);
      const m = benchEngine.getMetrics();
      const tr = document.createElement('tr');
      tr.append(
        makeEl('td', 'mono-cell', `${size}d`),
        makeEl('td', 'mono-cell', formatNumber(m.schoolbookSubCalls)),
        makeEl('td', 'mono-cell', formatNumber(m.karatsubaCalls)),
        makeEl('td', 'mono-cell', formatNumber(m.karatsubaDigitOps)),
        makeEl('td', 'mono-cell highlight-emerald', `${m.digitOpSpeedup.toFixed(2)}×`),
        makeEl('td', 'mono-cell', `d${m.maxDepth}`),
        makeEl('td', 'mono-cell', `${m.durationMs.toFixed(2)} ms`)
      );
      benchBody.appendChild(tr);
    });

    statusLine.textContent = `Completed live scaling benchmark (32d → 1,024d, cutoff=${threshold}).`;
  };

  inputA.addEventListener('input', updateInputBadges);
  inputB.addEventListener('input', updateInputBadges);
  btnMultiply.addEventListener('click', runMultiply);
  btnAdd.addEventListener('click', () => runLinearOp('add'));
  btnSub.addEventListener('click', () => runLinearOp('sub'));
  btnGen128.addEventListener('click', () => applyPreset('128'));
  btnSwap.addEventListener('click', () => {
    const temp = inputA.value;
    inputA.value = inputB.value;
    inputB.value = temp;
    updateInputBadges();
  });
  btnClear.addEventListener('click', () => {
    inputA.value = '';
    inputB.value = '';
    lastResult = '';
    outputRaw.value = '';
    outputDigitsBadge.textContent = '0 digits';
    verifyPill.className = 'verify-pill verify-muted';
    verifyPill.textContent = 'Ready';
    chunkGrid.replaceChildren();
    chunkNote.textContent = '';
    btnToggleChunks.hidden = true;
    setError('');
    updateInputBadges();
  });
  btnCopy.addEventListener('click', async () => {
    if (!lastResult) return;
    try {
      await navigator.clipboard.writeText(lastResult);
      const prev = btnCopy.textContent;
      btnCopy.textContent = 'Copied!';
      setTimeout(() => { btnCopy.textContent = prev; }, 1200);
    } catch {
      outputRaw.select();
      statusLine.textContent = 'Clipboard unavailable — output selected for manual copy.';
    }
  });
  btnToggleChunks.addEventListener('click', () => {
    showAllChunks = !showAllChunks;
    renderChunks(lastResult);
  });
  btnRunBench.addEventListener('click', runScalingBenchmark);
  thresholdSelect.addEventListener('change', runMultiply);
  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });

  [inputA, inputB].forEach((el) => {
    el.addEventListener('keydown', (evt) => {
      if ((evt.metaKey || evt.ctrlKey) && evt.key === 'Enter') {
        evt.preventDefault();
        runMultiply();
      }
    });
  });

  inputA.value = generateRandomDigits(128);
  inputB.value = generateRandomDigits(128);
  updateInputBadges();
  runMultiply();
  runScalingBenchmark();
}

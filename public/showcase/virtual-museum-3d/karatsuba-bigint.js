/**
 * Virtual Museum 3D — Arbitrary-Precision Karatsuba Multiplier & Step Profiler
 *
 * Pure base-10 string-digit arithmetic engine implementing:
 *  - addStrings(a, b)
 *  - subStrings(a, b)
 *  - multiplyKaratsuba(a, b)
 *  - multiplySchoolbook(a, b)
 *  - getMetrics()
 *
 * Zero native arbitrary-precision integer primitives are used anywhere in this module.
 */

const VALID_INTEGER_RE = /^[+-]?\d+$/;
const BASE_EXPONENT = Math.log2(3); // ~1.584962500721156

function stripLeadingZeros(digits) {
  let i = 0;
  const last = digits.length - 1;
  while (i < last && digits.charCodeAt(i) === 48) {
    i += 1;
  }
  return i === 0 ? digits : digits.slice(i);
}

function parseSignedInteger(value, label = 'value') {
  if (typeof value !== 'string') {
    throw new TypeError(`Expected ${label} to be a base-10 integer string.`);
  }
  const trimmed = value.trim();
  if (!VALID_INTEGER_RE.test(trimmed)) {
    throw new RangeError(`Invalid base-10 integer for ${label}.`);
  }
  let negative = false;
  let body = trimmed;
  const firstChar = trimmed.charCodeAt(0);
  if (firstChar === 45) {
    negative = true;
    body = trimmed.slice(1);
  } else if (firstChar === 43) {
    body = trimmed.slice(1);
  }
  const digits = stripLeadingZeros(body);
  if (digits === '0') {
    return { negative: false, digits: '0' };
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
  const out = new Array(Math.max(a.length, b.length) + 1);
  let k = out.length - 1;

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

  return stripLeadingZeros(out.slice(k + 1).join(''));
}

// Precondition: compareAbs(a, b) >= 0
function subAbs(a, b) {
  let i = a.length - 1;
  let j = b.length - 1;
  let borrow = 0;
  const out = new Array(a.length);
  let k = out.length - 1;

  while (i >= 0) {
    let diff = a.charCodeAt(i) - 48 - borrow - (j >= 0 ? b.charCodeAt(j) - 48 : 0);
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

  return stripLeadingZeros(out.join(''));
}

function formatSigned(negative, digits) {
  if (digits === '0') return '0';
  return negative ? `-${digits}` : digits;
}

function shiftPow10(digits, power) {
  if (power <= 0 || digits === '0') return digits;
  return digits + '0'.repeat(power);
}

function truncatePreview(digits, head = 20, tail = 10) {
  if (digits.length <= head + tail + 3) return digits;
  return `${digits.slice(0, head)}…${digits.slice(-tail)}`;
}

function schoolbookAbs(a, b) {
  if (a === '0' || b === '0') return '0';
  if (a === '1') return b;
  if (b === '1') return a;

  const lenA = a.length;
  const lenB = b.length;
  const acc = new Uint32Array(lenA + lenB);

  for (let i = lenA - 1; i >= 0; i -= 1) {
    const da = a.charCodeAt(i) - 48;
    if (da === 0) continue;
    let carry = 0;
    for (let j = lenB - 1; j >= 0; j -= 1) {
      const idx = i + j + 1;
      const sum = acc[idx] + da * (b.charCodeAt(j) - 48) + carry;
      acc[idx] = sum % 10;
      carry = Math.floor(sum / 10);
    }
    let pos = i;
    while (carry > 0) {
      const sum = acc[pos] + carry;
      acc[pos] = sum % 10;
      carry = Math.floor(sum / 10);
      pos -= 1;
    }
  }

  let start = 0;
  while (start < acc.length - 1 && acc[start] === 0) {
    start += 1;
  }

  const chars = new Array(acc.length - start);
  for (let idx = start; idx < acc.length; idx += 1) {
    chars[idx - start] = acc[idx];
  }
  return chars.join('');
}

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function createEmptyMetrics(threshold = 1) {
  return {
    digitsA: 0,
    digitsB: 0,
    maxDigits: 0,
    productDigits: 0,
    threshold,
    karatsubaCalls: 0,
    recursiveCalls: 0,
    baseCaseCalls: 0,
    trivialCalls: 0,
    addSubOps: 0,
    schoolbookMultiplications: 0,
    schoolbookSymmetricOps: 0,
    karatsubaOps: 0,
    karatsubaTheoreticalOps: 0,
    callReductionRatio: 0,
    opSpeedupRatio: 0,
    savingsPercent: 0,
    maxDepth: 0,
    elapsedMs: 0,
    depthHistogram: [],
    sampleSplits: [],
    signResult: 0,
    usedNativeBigInt: false,
  };
}

export class VirtualMuseum3dKaratsubaEngine {
  /**
   * @param {{ threshold?: number }} [options]
   *   threshold: base-case digit cutoff (default 1 for pure digit-level Karatsuba).
   */
  constructor(options = {}) {
    const threshold = options.threshold ?? 1;
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError('threshold must be a positive integer >= 1.');
    }
    this.threshold = threshold;
    this._metrics = createEmptyMetrics(this.threshold);
  }

  /**
   * Sets the base-case digit cutoff threshold for Karatsuba recursion.
   * @param {number} threshold
   */
  setThreshold(threshold) {
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new RangeError('threshold must be a positive integer >= 1.');
    }
    this.threshold = threshold;
  }

  /**
   * Adds two arbitrary-precision base-10 integer strings (supports +/- signs).
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  addStrings(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');

    if (pa.negative === pb.negative) {
      return formatSigned(pa.negative, addAbs(pa.digits, pb.digits));
    }

    const cmp = compareAbs(pa.digits, pb.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      return formatSigned(pa.negative, subAbs(pa.digits, pb.digits));
    }
    return formatSigned(pb.negative, subAbs(pb.digits, pa.digits));
  }

  /**
   * Subtracts arbitrary-precision base-10 integer string b from a (a - b).
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  subStrings(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');
    const negB = pb.digits === '0' ? false : !pb.negative;

    if (pa.negative === negB) {
      return formatSigned(pa.negative, addAbs(pa.digits, pb.digits));
    }

    const cmp = compareAbs(pa.digits, pb.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      return formatSigned(pa.negative, subAbs(pa.digits, pb.digits));
    }
    return formatSigned(negB, subAbs(pb.digits, pa.digits));
  }

  /**
   * Multiplies two signed base-10 integer strings via recursive Karatsuba
   * divide-and-conquer and records step-profiling metrics.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplyKaratsuba(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');
    const metrics = createEmptyMetrics(this.threshold);
    metrics.digitsA = pa.digits.length;
    metrics.digitsB = pb.digits.length;
    metrics.maxDigits = Math.max(metrics.digitsA, metrics.digitsB);
    metrics.schoolbookMultiplications = metrics.digitsA * metrics.digitsB;
    metrics.schoolbookSymmetricOps = metrics.maxDigits * metrics.maxDigits;
    metrics.karatsubaTheoreticalOps = Math.max(
      1,
      Math.round(Math.pow(metrics.maxDigits, BASE_EXPONENT)),
    );

    const startedAt = nowMs();
    const threshold = this.threshold;
    const depthHistogram = [];
    const sampleSplits = [];

    const recordDepth = (depth) => {
      if (depth > metrics.maxDepth) {
        metrics.maxDepth = depth;
      }
      depthHistogram[depth] = (depthHistogram[depth] ?? 0) + 1;
    };

    const recurse = (x, y, depth) => {
      metrics.karatsubaCalls += 1;
      recordDepth(depth);

      // O(1) identity and zero short-circuits prevent wasted branches on asymmetric inputs.
      if (x === '0' || y === '0') {
        metrics.trivialCalls += 1;
        return '0';
      }
      if (x === '1' || y === '1') {
        metrics.trivialCalls += 1;
        return x === '1' ? y : x;
      }

      const lenX = x.length;
      const lenY = y.length;
      if (lenX <= threshold && lenY <= threshold) {
        metrics.baseCaseCalls += 1;
        metrics.karatsubaOps += lenX * lenY;
        if (lenX === 1 && lenY === 1) {
          return String((x.charCodeAt(0) - 48) * (y.charCodeAt(0) - 48));
        }
        return schoolbookAbs(x, y);
      }

      metrics.recursiveCalls += 1;
      const maxLen = Math.max(lenX, lenY);
      const half = Math.floor(maxLen / 2);

      const highX = lenX > half ? stripLeadingZeros(x.slice(0, lenX - half)) : '0';
      const lowX = lenX > half ? stripLeadingZeros(x.slice(lenX - half)) : x;
      const highY = lenY > half ? stripLeadingZeros(y.slice(0, lenY - half)) : '0';
      const lowY = lenY > half ? stripLeadingZeros(y.slice(lenY - half)) : y;

      if (depth <= 1 && sampleSplits.length < 10) {
        sampleSplits.push({
          depth,
          pivot: half,
          lenX,
          lenY,
          highX: truncatePreview(highX),
          lowX: truncatePreview(lowX),
          highY: truncatePreview(highY),
          lowY: truncatePreview(lowY),
        });
      }

      const z0 = recurse(lowX, lowY, depth + 1);
      const z2 = recurse(highX, highY, depth + 1);

      const sumX = addAbs(lowX, highX);
      const sumY = addAbs(lowY, highY);
      metrics.addSubOps += 2;

      const z1 = recurse(sumX, sumY, depth + 1);

      // mid = z1 - z2 - z0 >= 0 because lowX, highX, lowY, highY >= 0.
      const z1MinusZ2 = subAbs(z1, z2);
      const mid = subAbs(z1MinusZ2, z0);
      metrics.addSubOps += 2;

      const partHigh = shiftPow10(z2, half * 2);
      const partMid = shiftPow10(mid, half);
      const combined = addAbs(addAbs(partHigh, partMid), z0);
      metrics.addSubOps += 2;

      return combined;
    };

    const absProduct = recurse(pa.digits, pb.digits, 0);
    const elapsedMs = Math.max(0, nowMs() - startedAt);
    const resultNegative = absProduct !== '0' && pa.negative !== pb.negative;
    const result = formatSigned(resultNegative, absProduct);

    metrics.productDigits = absProduct.length;
    metrics.elapsedMs = Number(elapsedMs.toFixed(3));
    metrics.depthHistogram = depthHistogram.map((count) => count ?? 0);
    metrics.sampleSplits = sampleSplits;
    metrics.signResult = absProduct === '0' ? 0 : resultNegative ? -1 : 1;
    metrics.callReductionRatio = Number(
      (metrics.schoolbookMultiplications / Math.max(1, metrics.karatsubaCalls)).toFixed(3),
    );
    metrics.opSpeedupRatio = Number(
      (metrics.schoolbookMultiplications / Math.max(1, metrics.karatsubaOps)).toFixed(3),
    );
    const rawSavings =
      (1 - metrics.karatsubaOps / Math.max(1, metrics.schoolbookMultiplications)) * 100;
    metrics.savingsPercent = Number(Math.max(0, rawSavings).toFixed(2));

    this._metrics = metrics;
    return result;
  }

  /**
   * Reference O(n^2) schoolbook multiplication using base-10 string digits
   * (no native arbitrary-precision primitives) for exactness cross-checking.
   * @param {string} a
   * @param {string} b
   * @returns {string}
   */
  multiplySchoolbook(a, b) {
    const pa = parseSignedInteger(a, 'a');
    const pb = parseSignedInteger(b, 'b');
    const absProduct = schoolbookAbs(pa.digits, pb.digits);
    return formatSigned(absProduct !== '0' && pa.negative !== pb.negative, absProduct);
  }

  /**
   * Returns a defensive snapshot of profiling metrics from the latest multiplication.
   */
  getMetrics() {
    return {
      ...this._metrics,
      depthHistogram: [...this._metrics.depthHistogram],
      sampleSplits: this._metrics.sampleSplits.map((item) => ({ ...item })),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller (skipped in Node unit tests)                         */
/* -------------------------------------------------------------------------- */

function randomDigitString(length) {
  const digits = new Array(length);
  const hasCrypto =
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function';

  const nextUniform = (max) => {
    if (!hasCrypto) {
      return Math.floor(Math.random() * max);
    }
    const buf = new Uint8Array(1);
    const limit = Math.floor(256 / max) * max;
    let value = 0;
    do {
      globalThis.crypto.getRandomValues(buf);
      value = buf[0];
    } while (value >= limit);
    return value % max;
  };

  digits[0] = 1 + nextUniform(9);
  for (let i = 1; i < length; i += 1) {
    digits[i] = nextUniform(10);
  }
  return digits.join('');
}

function sanitizeInputText(raw) {
  return raw.replace(/[\s,_]+/g, '');
}

function formatCompactCount(n) {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return n.toLocaleString('en-US');
  return String(n);
}

function chunkDigits(digits, chunkSize = 8) {
  const chunks = [];
  const total = digits.length;
  let end = total;
  while (end > 0) {
    const start = Math.max(0, end - chunkSize);
    chunks.unshift({
      value: digits.slice(start, end),
      startOffset: total - end,
      endOffset: total - start - 1,
    });
    end = start;
  }
  return chunks;
}

const DEFAULT_MUSEUM_A =
  '4891203746519082736451902837465192038475619203847561029384756192' +
  '8374651920384756192837465019283746519203847561928374650192837461';
const DEFAULT_MUSEUM_B =
  '9182736450192837465192837465019283746519283746501928374651928374' +
  '6501928374651928374650192837465192837465019283746519283746501927';

if (typeof document !== 'undefined') {
  const engine = new VirtualMuseum3dKaratsubaEngine({ threshold: 1 });

  const el = {
    intA: document.getElementById('int-a'),
    intB: document.getElementById('int-b'),
    threshold: document.getElementById('threshold-select'),
    multiplyBtn: document.getElementById('multiply-btn'),
    random128Btn: document.getElementById('random-128-btn'),
    presetMuseumBtn: document.getElementById('preset-museum-btn'),
    preset1024Btn: document.getElementById('preset-1024-btn'),
    presetAsymBtn: document.getElementById('preset-asym-btn'),
    presetNegBtn: document.getElementById('preset-neg-btn'),
    swapBtn: document.getElementById('swap-btn'),
    clearBtn: document.getElementById('clear-btn'),
    copyProductBtn: document.getElementById('copy-product-btn'),
    verifyBtn: document.getElementById('verify-btn'),
    inputError: document.getElementById('input-error'),
    digitsABadge: document.getElementById('digits-a-badge'),
    digitsBBadge: document.getElementById('digits-b-badge'),
    headerDepthBadge: document.getElementById('header-depth-badge'),
    headerDigitsBadge: document.getElementById('header-digits-badge'),
    headerSpeedupBadge: document.getElementById('header-speedup-badge'),
    productSignBadge: document.getElementById('product-sign-badge'),
    productDigitsCount: document.getElementById('product-digits-count'),
    productChunkCount: document.getElementById('product-chunk-count'),
    viewChunksBtn: document.getElementById('view-chunks-btn'),
    viewRawBtn: document.getElementById('view-raw-btn'),
    productChunks: document.getElementById('product-chunks'),
    productRaw: document.getElementById('product-raw'),
    verifyStatus: document.getElementById('verify-status'),
    metricSchoolbookOps: document.getElementById('metric-schoolbook-ops'),
    metricKaratsubaCalls: document.getElementById('metric-karatsuba-calls'),
    metricKaratsubaOps: document.getElementById('metric-karatsuba-ops'),
    metricRecursiveCalls: document.getElementById('metric-recursive-calls'),
    metricBaseCalls: document.getElementById('metric-base-calls'),
    metricAddSubOps: document.getElementById('metric-add-sub-ops'),
    metricSpeedup: document.getElementById('metric-speedup'),
    metricElapsed: document.getElementById('metric-elapsed'),
    metricMaxDepth: document.getElementById('metric-max-depth'),
    metricSavings: document.getElementById('metric-savings'),
    meterSchoolbookFill: document.getElementById('meter-schoolbook-fill'),
    meterSchoolbookLabel: document.getElementById('meter-schoolbook-label'),
    meterKaratsubaFill: document.getElementById('meter-karatsuba-fill'),
    meterKaratsubaLabel: document.getElementById('meter-karatsuba-label'),
    meterTheoreticalFill: document.getElementById('meter-theoretical-fill'),
    meterTheoreticalLabel: document.getElementById('meter-theoretical-label'),
    depthStrip: document.getElementById('depth-strip'),
    splitPreview: document.getElementById('split-preview'),
  };

  let lastProduct = '0';
  let lastA = DEFAULT_MUSEUM_A;
  let lastB = DEFAULT_MUSEUM_B;

  const updateInputDigitBadges = () => {
    const cleanA = sanitizeInputText(el.intA.value);
    const cleanB = sanitizeInputText(el.intB.value);
    const countDigits = (s) => s.replace(/^[+-]/, '').length;
    el.digitsABadge.textContent = `${countDigits(cleanA)} digits`;
    el.digitsBBadge.textContent = `${countDigits(cleanB)} digits`;
  };

  const showError = (message) => {
    el.inputError.textContent = message;
    el.inputError.hidden = !message;
  };

  const setViewMode = (mode) => {
    const isChunks = mode === 'chunks';
    el.productChunks.hidden = !isChunks;
    el.productRaw.hidden = isChunks;
    el.viewChunksBtn.classList.toggle('is-active', isChunks);
    el.viewRawBtn.classList.toggle('is-active', !isChunks);
    el.viewChunksBtn.setAttribute('aria-pressed', String(isChunks));
    el.viewRawBtn.setAttribute('aria-pressed', String(!isChunks));
  };

  const renderProduct = (product) => {
    const isNegative = product.startsWith('-');
    const absDigits = isNegative ? product.slice(1) : product;
    const chunks = chunkDigits(absDigits, 8);

    el.productSignBadge.textContent =
      product === '0' ? 'ZERO' : isNegative ? 'NEGATIVE (-)' : 'POSITIVE (+)';
    el.productSignBadge.dataset.sign = product === '0' ? 'zero' : isNegative ? 'neg' : 'pos';
    el.productDigitsCount.textContent = `${absDigits.length.toLocaleString('en-US')} digits`;
    el.productChunkCount.textContent = `${chunks.length.toLocaleString('en-US')} × 8-digit blocks`;

    const MAX_RENDERED_CHUNKS = 320;
    const frag = document.createDocumentFragment();
    const visibleChunks = chunks.slice(0, MAX_RENDERED_CHUNKS);
    for (const chunk of visibleChunks) {
      const box = document.createElement('div');
      box.className = 'digit-chunk';

      const valEl = document.createElement('span');
      valEl.className = 'digit-chunk-value';
      valEl.textContent = chunk.value;

      const offsetEl = document.createElement('span');
      offsetEl.className = 'digit-chunk-offset';
      offsetEl.textContent = `10^${chunk.startOffset}`;

      box.append(valEl, offsetEl);
      frag.appendChild(box);
    }

    if (chunks.length > MAX_RENDERED_CHUNKS) {
      const note = document.createElement('div');
      note.className = 'digit-chunk digit-chunk--note';
      note.textContent = `… ${chunks.length - MAX_RENDERED_CHUNKS} more blocks (switch to Raw view or Copy for full output)`;
      frag.appendChild(note);
    }

    el.productChunks.replaceChildren(frag);
    el.productRaw.textContent = product;
  };

  const renderDepthHistogram = (histogram) => {
    if (!histogram.length) {
      el.depthStrip.replaceChildren();
      return;
    }
    const maxCount = Math.max(...histogram, 1);
    const frag = document.createDocumentFragment();

    histogram.forEach((count, depth) => {
      const chip = document.createElement('div');
      chip.className = 'depth-chip';

      const badge = document.createElement('span');
      badge.className = 'depth-badge';
      badge.textContent = `d=${depth}`;

      const barTrack = document.createElement('div');
      barTrack.className = 'depth-bar-track';

      const barFill = document.createElement('div');
      barFill.className = 'depth-bar-fill';
      barFill.style.width = `${Math.max(4, Math.round((count / maxCount) * 100))}%`;
      barTrack.appendChild(barFill);

      const countEl = document.createElement('span');
      countEl.className = 'depth-count';
      countEl.textContent = `${formatCompactCount(count)} calls`;

      chip.append(badge, barTrack, countEl);
      frag.appendChild(chip);
    });

    el.depthStrip.replaceChildren(frag);
  };

  const renderSplitPreview = (splits) => {
    if (!splits.length) {
      const empty = document.createElement('p');
      empty.className = 'muted-note';
      empty.textContent = 'Input resolved directly in base case (no divide-and-conquer split required).';
      el.splitPreview.replaceChildren(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    splits.slice(0, 4).forEach((split) => {
      const card = document.createElement('article');
      card.className = 'split-card';

      const head = document.createElement('header');
      head.className = 'split-card-head';

      const badge = document.createElement('span');
      badge.className = 'depth-badge';
      badge.textContent = `d=${split.depth}`;

      const meta = document.createElement('span');
      meta.className = 'split-meta';
      meta.textContent = `pivot 10^${split.pivot} · (${split.lenX}d × ${split.lenY}d)`;
      head.append(badge, meta);

      const body = document.createElement('div');
      body.className = 'split-grid';

      const entries = [
        ['A high', split.highX],
        ['A low', split.lowX],
        ['B high', split.highY],
        ['B low', split.lowY],
      ];
      entries.forEach(([label, value]) => {
        const cell = document.createElement('div');
        cell.className = 'split-cell';
        const l = document.createElement('span');
        l.className = 'split-cell-label';
        l.textContent = label;
        const v = document.createElement('code');
        v.className = 'split-cell-val';
        v.textContent = value;
        cell.append(l, v);
        body.appendChild(cell);
      });

      card.append(head, body);
      frag.appendChild(card);
    });

    el.splitPreview.replaceChildren(frag);
  };

  const renderMetrics = (metrics) => {
    el.headerDepthBadge.textContent = `Depth ${metrics.maxDepth}`;
    el.headerDigitsBadge.textContent = `${metrics.productDigits.toLocaleString('en-US')} product digits`;
    el.headerSpeedupBadge.textContent = `${metrics.opSpeedupRatio.toFixed(2)}× vs schoolbook`;

    el.metricSchoolbookOps.textContent = formatCompactCount(metrics.schoolbookMultiplications);
    el.metricKaratsubaCalls.textContent = formatCompactCount(metrics.karatsubaCalls);
    el.metricKaratsubaOps.textContent = formatCompactCount(metrics.karatsubaOps);
    el.metricRecursiveCalls.textContent = formatCompactCount(metrics.recursiveCalls);
    el.metricBaseCalls.textContent = `${formatCompactCount(metrics.baseCaseCalls)} leaf · ${formatCompactCount(metrics.trivialCalls)} id`;
    el.metricAddSubOps.textContent = formatCompactCount(metrics.addSubOps);
    el.metricSpeedup.textContent = `${metrics.opSpeedupRatio.toFixed(2)}×`;
    el.metricElapsed.textContent = `${metrics.elapsedMs.toFixed(2)} ms`;
    el.metricMaxDepth.textContent = `d = ${metrics.maxDepth}`;
    el.metricSavings.textContent = `${metrics.savingsPercent.toFixed(1)}% fewer digit muls`;

    const meterMax = Math.max(
      1,
      metrics.schoolbookMultiplications,
      metrics.karatsubaOps,
      metrics.karatsubaTheoreticalOps,
    );
    const pct = (val) => `${Math.max(2, Math.min(100, (val / meterMax) * 100)).toFixed(2)}%`;

    el.meterSchoolbookFill.style.width = pct(metrics.schoolbookMultiplications);
    el.meterSchoolbookLabel.textContent = `${metrics.schoolbookMultiplications.toLocaleString('en-US')} ops (100%)`;

    el.meterKaratsubaFill.style.width = pct(metrics.karatsubaOps);
    el.meterKaratsubaLabel.textContent = `${metrics.karatsubaOps.toLocaleString('en-US')} leaf ops · ${metrics.karatsubaCalls.toLocaleString('en-US')} calls`;

    el.meterTheoreticalFill.style.width = pct(metrics.karatsubaTheoreticalOps);
    el.meterTheoreticalLabel.textContent = `~${metrics.karatsubaTheoreticalOps.toLocaleString('en-US')} ops (n^1.585)`;

    renderDepthHistogram(metrics.depthHistogram);
    renderSplitPreview(metrics.sampleSplits);
  };

  const setVerifyBadge = (text, state) => {
    el.verifyStatus.textContent = text;
    el.verifyStatus.dataset.state = state;
  };

  const runMultiply = ({ autoVerify = true } = {}) => {
    updateInputDigitBadges();
    const cleanA = sanitizeInputText(el.intA.value);
    const cleanB = sanitizeInputText(el.intB.value);
    const cutoff = Number(el.threshold.value) || 1;
    engine.setThreshold(cutoff);

    try {
      const product = engine.multiplyKaratsuba(cleanA, cleanB);
      const metrics = engine.getMetrics();
      showError('');
      lastA = cleanA;
      lastB = cleanB;
      lastProduct = product;
      renderProduct(product);
      renderMetrics(metrics);

      if (autoVerify && Math.max(metrics.digitsA, metrics.digitsB) <= 256) {
        const ref = engine.multiplySchoolbook(cleanA, cleanB);
        if (ref === product) {
          setVerifyBadge(
            `Exact match verified against string-digit schoolbook O(n²) (${metrics.productDigits} digits).`,
            'ok',
          );
        } else {
          setVerifyBadge('Mismatch detected against schoolbook reference!', 'error');
        }
      } else {
        setVerifyBadge(
          `Skipped auto schoolbook check for ${Math.max(metrics.digitsA, metrics.digitsB)} digits — click "Verify vs Schoolbook" to cross-check.`,
          'idle',
        );
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to parse integer input.');
    }
  };

  el.multiplyBtn.addEventListener('click', () => runMultiply());
  el.threshold.addEventListener('change', () => runMultiply());
  el.intA.addEventListener('input', updateInputDigitBadges);
  el.intB.addEventListener('input', updateInputDigitBadges);

  el.random128Btn.addEventListener('click', () => {
    el.intA.value = randomDigitString(128);
    el.intB.value = randomDigitString(128);
    runMultiply();
  });

  el.presetMuseumBtn.addEventListener('click', () => {
    el.intA.value = DEFAULT_MUSEUM_A;
    el.intB.value = DEFAULT_MUSEUM_B;
    runMultiply();
  });

  el.preset1024Btn.addEventListener('click', () => {
    el.intA.value = randomDigitString(1024);
    el.intB.value = randomDigitString(1024);
    runMultiply({ autoVerify: false });
  });

  el.presetAsymBtn.addEventListener('click', () => {
    el.intA.value = randomDigitString(200);
    el.intB.value = '9876543';
    runMultiply();
  });

  el.presetNegBtn.addEventListener('click', () => {
    el.intA.value = `-${randomDigitString(64)}`;
    el.intB.value = randomDigitString(64);
    runMultiply();
  });

  el.swapBtn.addEventListener('click', () => {
    const tmp = el.intA.value;
    el.intA.value = el.intB.value;
    el.intB.value = tmp;
    runMultiply();
  });

  el.clearBtn.addEventListener('click', () => {
    el.intA.value = '0';
    el.intB.value = '0';
    runMultiply();
  });

  el.viewChunksBtn.addEventListener('click', () => setViewMode('chunks'));
  el.viewRawBtn.addEventListener('click', () => setViewMode('raw'));

  el.copyProductBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lastProduct);
      const prev = el.copyProductBtn.textContent;
      el.copyProductBtn.textContent = 'Copied!';
      setTimeout(() => {
        el.copyProductBtn.textContent = prev;
      }, 1400);
    } catch {
      el.copyProductBtn.textContent = 'Select Raw';
    }
  });

  el.verifyBtn.addEventListener('click', () => {
    try {
      const started = nowMs();
      const ref = engine.multiplySchoolbook(lastA, lastB);
      const elapsed = (nowMs() - started).toFixed(2);
      if (ref === lastProduct) {
        setVerifyBadge(
          `Exact match verified vs O(n²) schoolbook in ${elapsed} ms (zero native arbitrary-precision APIs).`,
          'ok',
        );
      } else {
        setVerifyBadge('Mismatch detected against schoolbook reference!', 'error');
      }
    } catch (err) {
      setVerifyBadge(err instanceof Error ? err.message : 'Verification failed.', 'error');
    }
  });

  // Boot with curated 128-digit gallery coordinates.
  el.intA.value = DEFAULT_MUSEUM_A;
  el.intB.value = DEFAULT_MUSEUM_B;
  setViewMode('chunks');
  runMultiply();
}

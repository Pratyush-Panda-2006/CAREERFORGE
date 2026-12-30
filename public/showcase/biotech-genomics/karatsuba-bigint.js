export class BiotechGenomicsKaratsubaEngine {
  constructor(options = {}) {
    const threshold = options.baseThreshold ?? 16;
    if (!Number.isInteger(threshold) || threshold < 3) {
      throw new RangeError('baseThreshold must be an integer >= 3 to guarantee recursion termination.');
    }
    this.baseThreshold = threshold;
    this.metrics = this._createEmptyMetrics();
  }

  _createEmptyMetrics() {
    return {
      karatsubaCalls: 0,
      baseCaseCalls: 0,
      recursiveCalls: 0,
      maxDepth: 0,
      schoolbookOpsEstimate: 0,
      schoolbookSubcallEstimate: 0,
      karatsubaLeafOps: 0,
      opsSpeedupRatio: 0,
      callReductionPct: 0,
      digitsA: 0,
      digitsB: 0,
      productDigits: 0,
      baseThreshold: this.baseThreshold,
      elapsedMs: 0,
      depthHistogram: [],
      shortCircuited: false,
    };
  }

  _now() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  _strip(s) {
    if (s.length === 0) return '0';
    let idx = 0;
    const last = s.length - 1;
    while (idx < last && s.charCodeAt(idx) === 48) {
      idx += 1;
    }
    return idx === 0 ? s : s.slice(idx);
  }

  _normalize(value) {
    if (typeof value !== 'string') {
      throw new TypeError('Operand must be a decimal integer string.');
    }
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw new TypeError('Operand must be a non-empty decimal integer string.');
    }
    let negative = false;
    let start = 0;
    const first = trimmed.charCodeAt(0);
    if (first === 45 || first === 43) {
      negative = first === 45;
      start = 1;
    }
    if (start >= trimmed.length) {
      throw new TypeError(`Invalid decimal integer string: "${trimmed}".`);
    }
    for (let i = start; i < trimmed.length; i += 1) {
      const code = trimmed.charCodeAt(i);
      if (code < 48 || code > 57) {
        throw new TypeError(`Invalid decimal integer string: "${trimmed}".`);
      }
    }
    const digits = this._strip(start === 0 ? trimmed : trimmed.slice(start));
    if (digits === '0') {
      return { negative: false, digits: '0' };
    }
    return { negative, digits };
  }

  _cmpAbs(a, b) {
    const x = this._strip(a);
    const y = this._strip(b);
    if (x.length !== y.length) return x.length < y.length ? -1 : 1;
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

  _shift10(s, k) {
    const clean = this._strip(s);
    if (clean === '0' || k <= 0) return clean;
    return clean + '0'.repeat(k);
  }

  _schoolbook(a, b) {
    const x = this._strip(a);
    const y = this._strip(b);
    if (x === '0' || y === '0') return '0';
    const xLen = x.length;
    const yLen = y.length;
    const res = new Int32Array(xLen + yLen);
    for (let i = xLen - 1; i >= 0; i -= 1) {
      const dx = x.charCodeAt(i) - 48;
      if (dx === 0) continue;
      for (let j = yLen - 1; j >= 0; j -= 1) {
        const mul = dx * (y.charCodeAt(j) - 48);
        const pos = i + j + 1;
        const sum = mul + res[pos];
        const rem = sum % 10;
        res[pos] = rem;
        res[pos - 1] += (sum - rem) / 10;
      }
    }
    return this._strip(Array.from(res).join(''));
  }

  addStrings(a, b) {
    const na = this._normalize(a);
    const nb = this._normalize(b);
    if (na.negative === nb.negative) {
      const sum = this._addUnsigned(na.digits, nb.digits);
      return sum === '0' ? '0' : (na.negative ? `-${sum}` : sum);
    }
    const cmp = this._cmpAbs(na.digits, nb.digits);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const diff = this._subUnsigned(na.digits, nb.digits);
      return na.negative ? `-${diff}` : diff;
    }
    const diff = this._subUnsigned(nb.digits, na.digits);
    return nb.negative ? `-${diff}` : diff;
  }

  subStrings(a, b) {
    const nb = this._normalize(b);
    const negatedB = nb.digits === '0' ? '0' : (nb.negative ? nb.digits : `-${nb.digits}`);
    return this.addStrings(a, negatedB);
  }

  _karatsubaRec(a, b, depth, depthCounts) {
    this.metrics.karatsubaCalls += 1;
    if (depth > this.metrics.maxDepth) {
      this.metrics.maxDepth = depth;
    }
    depthCounts.set(depth, (depthCounts.get(depth) || 0) + 1);

    const x = this._strip(a);
    const y = this._strip(b);
    if (x === '0' || y === '0') {
      this.metrics.baseCaseCalls += 1;
      return '0';
    }
    if (x.length <= this.baseThreshold || y.length <= this.baseThreshold) {
      this.metrics.baseCaseCalls += 1;
      this.metrics.karatsubaLeafOps += x.length * y.length;
      return this._schoolbook(x, y);
    }

    this.metrics.recursiveCalls += 1;
    const n = Math.max(x.length, y.length);
    const m = Math.floor(n / 2);
    const px = x.padStart(n, '0');
    const py = y.padStart(n, '0');
    const splitAt = n - m;

    const hi1 = px.slice(0, splitAt);
    const lo1 = px.slice(splitAt);
    const hi2 = py.slice(0, splitAt);
    const lo2 = py.slice(splitAt);

    const z0 = this._karatsubaRec(lo1, lo2, depth + 1, depthCounts);
    const z2 = this._karatsubaRec(hi1, hi2, depth + 1, depthCounts);
    const s1 = this._addUnsigned(lo1, hi1);
    const s2 = this._addUnsigned(lo2, hi2);
    const z3 = this._karatsubaRec(s1, s2, depth + 1, depthCounts);
    const z1 = this._subUnsigned(z3, this._addUnsigned(z2, z0));

    const highTerm = this._shift10(z2, 2 * m);
    const midTerm = this._shift10(z1, m);
    return this._addUnsigned(this._addUnsigned(highTerm, midTerm), z0);
  }

  multiplyKaratsuba(a, b) {
    const na = this._normalize(a);
    const nb = this._normalize(b);
    const isNegative = na.negative !== nb.negative;
    const schoolbookOps = na.digits.length * nb.digits.length;

    const metrics = this._createEmptyMetrics();
    metrics.schoolbookOpsEstimate = schoolbookOps;
    metrics.digitsA = na.digits.length;
    metrics.digitsB = nb.digits.length;
    this.metrics = metrics;

    const t0 = this._now();
    if (na.digits === '0' || nb.digits === '0') {
      metrics.productDigits = 1;
      metrics.shortCircuited = true;
      metrics.elapsedMs = Number((this._now() - t0).toFixed(3));
      return '0';
    }

    const depthCounts = new Map();
    const product = this._karatsubaRec(na.digits, nb.digits, 1, depthCounts);
    const elapsedMs = Number((this._now() - t0).toFixed(3));

    const schoolbookSubcalls = Math.round((Math.pow(4, metrics.maxDepth) - 1) / 3);
    const opsSpeedup = metrics.karatsubaLeafOps > 0
      ? Number((schoolbookOps / metrics.karatsubaLeafOps).toFixed(2))
      : 1;
    const callReductionPct = schoolbookSubcalls > 0
      ? Number((((schoolbookSubcalls - metrics.karatsubaCalls) / schoolbookSubcalls) * 100).toFixed(1))
      : 0;

    metrics.schoolbookSubcallEstimate = schoolbookSubcalls;
    metrics.opsSpeedupRatio = opsSpeedup;
    metrics.callReductionPct = callReductionPct;
    metrics.productDigits = product.length;
    metrics.elapsedMs = elapsedMs;
    metrics.depthHistogram = Array.from(depthCounts.entries())
      .sort((p, q) => p[0] - q[0])
      .map(([depth, calls]) => ({ depth, calls }));

    return isNegative ? `-${product}` : product;
  }

  getMetrics() {
    return {
      ...this.metrics,
      depthHistogram: this.metrics.depthHistogram.map((entry) => ({ ...entry })),
    };
  }
}

function generateRandomDigits(length) {
  const digits = new Array(length);
  for (let i = 0; i < length; i += 1) {
    const val = i === 0
      ? Math.floor(Math.random() * 9) + 1
      : Math.floor(Math.random() * 10);
    digits[i] = String(val);
  }
  return digits.join('');
}

function chunkDecimalString(raw, groupSize = 8, maxChunks = 64) {
  const trimmed = raw.trim();
  if (!trimmed) return { sign: '', chunks: [], truncated: false, totalChunks: 0 };
  const sign = trimmed.startsWith('-') ? '-' : '';
  const abs = sign ? trimmed.slice(1) : trimmed;
  const allChunks = [];
  for (let i = 0; i < abs.length; i += groupSize) {
    allChunks.push(abs.slice(i, i + groupSize));
  }
  if (allChunks.length <= maxChunks) {
    return { sign, chunks: allChunks, truncated: false, totalChunks: allChunks.length };
  }
  return {
    sign,
    chunks: allChunks.slice(0, maxChunks),
    truncated: true,
    totalChunks: allChunks.length,
  };
}

function formatNumber(val) {
  return Number(val).toLocaleString('en-US');
}

function initBrowserUi() {
  const aEl = document.getElementById('num-a');
  const bEl = document.getElementById('num-b');
  const outEl = document.getElementById('product-out');
  const opLabelEl = document.getElementById('op-label');
  const errorEl = document.getElementById('error-banner');
  const rawSummaryEl = document.getElementById('product-summary');
  const showAllBtn = document.getElementById('btn-toggle-chunks');
  const copyBtn = document.getElementById('btn-copy');

  if (!aEl || !bEl || !outEl) return;

  const engine = new BiotechGenomicsKaratsubaEngine({ baseThreshold: 16 });
  let lastResult = '';
  let showAllChunks = false;

  const callsEl = document.getElementById('m-calls');
  const baseCallsEl = document.getElementById('m-base-calls');
  const recCallsEl = document.getElementById('m-rec-calls');
  const schoolCallsEl = document.getElementById('m-school-calls');
  const schoolOpsEl = document.getElementById('m-school-ops');
  const karaOpsEl = document.getElementById('m-kara-ops');
  const depthEl = document.getElementById('m-depth');
  const elapsedEl = document.getElementById('m-elapsed');
  const speedupEl = document.getElementById('m-speedup');
  const callReductionEl = document.getElementById('m-call-reduction');
  const opsSchoolBar = document.getElementById('bar-ops-school');
  const opsKaraBar = document.getElementById('bar-ops-kara');
  const callsSchoolBar = document.getElementById('bar-calls-school');
  const callsKaraBar = document.getElementById('bar-calls-kara');
  const depthBadgesEl = document.getElementById('depth-badges');
  const metaAEl = document.getElementById('meta-a');
  const metaBEl = document.getElementById('meta-b');

  function clearError() {
    if (!errorEl) return;
    errorEl.textContent = '';
    errorEl.hidden = true;
  }

  function showError(message) {
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  function renderChunks(value) {
    const maxChunks = showAllChunks ? Number.POSITIVE_INFINITY : 64;
    const { sign, chunks, truncated, totalChunks } = chunkDecimalString(value, 8, maxChunks);
    const nodes = [];

    if (sign) {
      const signEl = document.createElement('span');
      signEl.className = 'digit-chunk digit-sign';
      signEl.textContent = sign;
      nodes.push(signEl);
    }

    for (const chunk of chunks) {
      const span = document.createElement('span');
      span.className = 'digit-chunk';
      span.textContent = chunk;
      nodes.push(span);
    }

    if (truncated) {
      const more = document.createElement('span');
      more.className = 'digit-chunk digit-ellipsis';
      more.textContent = `... +${totalChunks - chunks.length} more chunks`;
      nodes.push(more);
    }

    outEl.replaceChildren(...nodes);

    if (showAllBtn) {
      showAllBtn.hidden = totalChunks <= 64;
      showAllBtn.textContent = showAllChunks
        ? 'Collapse Chunks'
        : `Show All ${totalChunks} Chunks`;
    }
  }

  function updateInputMeta() {
    const countDigits = (s) => s.trim().replace(/^[+-]/, '').replace(/\D/g, '').length;
    if (metaAEl) metaAEl.textContent = `${formatNumber(countDigits(aEl.value))} digits`;
    if (metaBEl) metaBEl.textContent = `${formatNumber(countDigits(bEl.value))} digits`;
  }

  function renderMetrics(m) {
    if (callsEl) callsEl.textContent = formatNumber(m.karatsubaCalls);
    if (baseCallsEl) baseCallsEl.textContent = formatNumber(m.baseCaseCalls);
    if (recCallsEl) recCallsEl.textContent = formatNumber(m.recursiveCalls);
    if (schoolCallsEl) schoolCallsEl.textContent = formatNumber(m.schoolbookSubcallEstimate);
    if (schoolOpsEl) schoolOpsEl.textContent = formatNumber(m.schoolbookOpsEstimate);
    if (karaOpsEl) karaOpsEl.textContent = formatNumber(m.karatsubaLeafOps);
    if (depthEl) depthEl.textContent = String(m.maxDepth);
    if (elapsedEl) elapsedEl.textContent = `${m.elapsedMs.toFixed(3)} ms`;
    if (speedupEl) speedupEl.textContent = `${m.opsSpeedupRatio.toFixed(2)}×`;
    if (callReductionEl) callReductionEl.textContent = `${m.callReductionPct.toFixed(1)}%`;

    const maxOps = Math.max(m.schoolbookOpsEstimate, m.karatsubaLeafOps, 1);
    const schoolOpsPct = m.schoolbookOpsEstimate === 0
      ? 0
      : Math.max(4, Math.min(100, (m.schoolbookOpsEstimate / maxOps) * 100));
    const karaOpsPct = m.karatsubaLeafOps === 0
      ? 0
      : Math.max(4, Math.min(100, (m.karatsubaLeafOps / maxOps) * 100));
    if (opsSchoolBar) opsSchoolBar.style.width = `${schoolOpsPct}%`;
    if (opsKaraBar) opsKaraBar.style.width = `${karaOpsPct}%`;

    const maxCalls = Math.max(m.schoolbookSubcallEstimate, m.karatsubaCalls, 1);
    const schoolCallsPct = m.schoolbookSubcallEstimate === 0
      ? 0
      : Math.max(4, Math.min(100, (m.schoolbookSubcallEstimate / maxCalls) * 100));
    const karaCallsPct = m.karatsubaCalls === 0
      ? 0
      : Math.max(4, Math.min(100, (m.karatsubaCalls / maxCalls) * 100));
    if (callsSchoolBar) callsSchoolBar.style.width = `${schoolCallsPct}%`;
    if (callsKaraBar) callsKaraBar.style.width = `${karaCallsPct}%`;

    if (depthBadgesEl) {
      if (m.depthHistogram.length === 0) {
        const badge = document.createElement('span');
        badge.className = 'depth-badge depth-badge-muted';
        badge.textContent = 'Short-circuited (zero operand)';
        depthBadgesEl.replaceChildren(badge);
      } else {
        const badges = m.depthHistogram.map(({ depth, calls }) => {
          const badge = document.createElement('span');
          const isLeafMax = depth === m.maxDepth;
          badge.className = isLeafMax ? 'depth-badge depth-badge-peak' : 'depth-badge';
          const levelEl = document.createElement('strong');
          levelEl.textContent = `D${depth}`;
          const countEl = document.createElement('span');
          countEl.textContent = `${formatNumber(calls)} ${calls === 1 ? 'call' : 'calls'}`;
          badge.replaceChildren(levelEl, countEl);
          return badge;
        });
        depthBadgesEl.replaceChildren(...badges);
      }
    }
  }

  function runMultiply() {
    clearError();
    updateInputMeta();
    try {
      const product = engine.multiplyKaratsuba(aEl.value, bEl.value);
      const metrics = engine.getMetrics();
      lastResult = product;
      showAllChunks = false;
      if (opLabelEl) opLabelEl.textContent = 'Product (A × B)';
      if (rawSummaryEl) {
        const absLen = product.startsWith('-') ? product.length - 1 : product.length;
        rawSummaryEl.textContent =
          `${formatNumber(metrics.digitsA)} digits × ${formatNumber(metrics.digitsB)} digits → ${formatNumber(absLen)} digits`;
      }
      renderChunks(product);
      renderMetrics(metrics);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to multiply operands.');
    }
  }

  function runLinearOp(mode) {
    clearError();
    updateInputMeta();
    try {
      const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      const result = mode === 'add'
        ? engine.addStrings(aEl.value, bEl.value)
        : engine.subStrings(aEl.value, bEl.value);
      const elapsed = (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - t0;
      lastResult = result;
      showAllChunks = false;
      const absLen = result.startsWith('-') ? result.length - 1 : result.length;
      if (opLabelEl) opLabelEl.textContent = mode === 'add' ? 'Sum (A + B)' : 'Difference (A - B)';
      if (rawSummaryEl) {
        rawSummaryEl.textContent = `Exact string-digit ${mode === 'add' ? 'addition' : 'subtraction'} → ${formatNumber(absLen)} digits (${elapsed.toFixed(3)} ms)`;
      }
      renderChunks(result);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to compute operation.');
    }
  }

  document.getElementById('btn-mul')?.addEventListener('click', runMultiply);
  document.getElementById('btn-add')?.addEventListener('click', () => runLinearOp('add'));
  document.getElementById('btn-sub')?.addEventListener('click', () => runLinearOp('sub'));

  document.getElementById('btn-rand')?.addEventListener('click', () => {
    aEl.value = generateRandomDigits(128);
    bEl.value = generateRandomDigits(128);
    runMultiply();
  });

  document.getElementById('btn-rand-1024')?.addEventListener('click', () => {
    aEl.value = generateRandomDigits(1024);
    bEl.value = generateRandomDigits(1024);
    runMultiply();
  });

  document.getElementById('btn-asymmetric')?.addEventListener('click', () => {
    aEl.value = generateRandomDigits(256);
    bEl.value = `-${generateRandomDigits(37)}`;
    runMultiply();
  });

  document.getElementById('btn-zero')?.addEventListener('click', () => {
    aEl.value = '0';
    bEl.value = generateRandomDigits(64);
    runMultiply();
  });

  showAllBtn?.addEventListener('click', () => {
    showAllChunks = !showAllChunks;
    renderChunks(lastResult);
  });

  copyBtn?.addEventListener('click', async () => {
    if (!lastResult) return;
    try {
      await navigator.clipboard.writeText(lastResult);
      const original = copyBtn.textContent;
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = original;
      }, 1500);
    } catch {
      showError('Clipboard permission unavailable. Select output text manually.');
    }
  });

  aEl.addEventListener('input', updateInputMeta);
  bEl.addEventListener('input', updateInputMeta);

  runMultiply();
}

if (typeof document !== 'undefined') {
  initBrowserUi();
}

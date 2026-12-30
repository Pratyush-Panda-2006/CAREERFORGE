export class FitnessCrossfitProKaratsubaEngine {
  constructor() {
    this.metrics = { karatsubaCalls: 0, maxDepth: 0, schoolbookOpsEstimate: 0 };
  }

  _strip(s) {
    const clean = s.replace(/^0+/, '');
    return clean.length === 0 ? '0' : clean;
  }

  _cmpAbs(a, b) {
    const x = this._strip(a);
    const y = this._strip(b);
    if (x.length !== y.length) return x.length < y.length ? -1 : 1;
    if (x === y) return 0;
    return x < y ? -1 : 1;
  }

  addStrings(a, b) {
    const sa = a.startsWith('-');
    const sb = b.startsWith('-');
    const ua = sa ? a.slice(1) : a;
    const ub = sb ? b.slice(1) : b;
    if (sa === sb) {
      const sum = this._addUnsigned(ua, ub);
      return sum === '0' ? '0' : (sa ? `-${sum}` : sum);
    }
    const cmp = this._cmpAbs(ua, ub);
    if (cmp === 0) return '0';
    if (cmp > 0) {
      const diff = this._subUnsigned(ua, ub);
      return sa ? `-${diff}` : diff;
    }
    const diff = this._subUnsigned(ub, ua);
    return sb ? `-${diff}` : diff;
  }

  subStrings(a, b) {
    const negB = b.startsWith('-') ? b.slice(1) : `-${b}`;
    return this.addStrings(a, negB);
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
      out.push(sum % 10);
      carry = Math.floor(sum / 10);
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
    return this._strip(out.reverse().join(''));
  }

  _shift10(s, k) {
    const clean = this._strip(s);
    return clean === '0' ? '0' : clean + '0'.repeat(k);
  }

  _schoolbook(a, b) {
    const x = this._strip(a);
    const y = this._strip(b);
    if (x === '0' || y === '0') return '0';
    const res = new Array(x.length + y.length).fill(0);
    for (let i = x.length - 1; i >= 0; i -= 1) {
      for (let j = y.length - 1; j >= 0; j -= 1) {
        const mul = (x.charCodeAt(i) - 48) * (y.charCodeAt(j) - 48);
        const sum = mul + res[i + j + 1];
        res[i + j + 1] = sum % 10;
        res[i + j] += Math.floor(sum / 10);
      }
    }
    return this._strip(res.join(''));
  }

  _karatsubaRec(a, b, depth) {
    this.metrics.karatsubaCalls += 1;
    if (depth > this.metrics.maxDepth) this.metrics.maxDepth = depth;
    const x = this._strip(a);
    const y = this._strip(b);
    if (x === '0' || y === '0') return '0';
    if (x.length <= 16 || y.length <= 16) {
      return this._schoolbook(x, y);
    }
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
    const z1 = this._subUnsigned(this._karatsubaRec(s1, s2, depth + 1), this._addUnsigned(z2, z0));

    return this._addUnsigned(this._addUnsigned(this._shift10(z2, 2 * m), this._shift10(z1, m)), z0);
  }

  multiplyKaratsuba(a, b) {
    const neg = a.startsWith('-') !== b.startsWith('-');
    const ua = this._strip(a.startsWith('-') ? a.slice(1) : a);
    const ub = this._strip(b.startsWith('-') ? b.slice(1) : b);
    this.metrics = {
      karatsubaCalls: 0,
      maxDepth: 0,
      schoolbookOpsEstimate: ua.length * ub.length,
    };
    if (ua === '0' || ub === '0') return '0';
    const prod = this._karatsubaRec(ua, ub, 1);
    return neg ? `-${prod}` : prod;
  }

  getMetrics() {
    return { ...this.metrics };
  }
}

if (typeof document !== 'undefined') {
  const engine = new FitnessCrossfitProKaratsubaEngine();
  const aEl = document.getElementById('num-a');
  const bEl = document.getElementById('num-b');
  const outEl = document.getElementById('product-out');
  const callsEl = document.getElementById('m-calls');
  const depthEl = document.getElementById('m-depth');
  const schoolEl = document.getElementById('m-school');

  function runMul() {
    const res = engine.multiplyKaratsuba(aEl.value.trim(), bEl.value.trim());
    const m = engine.getMetrics();
    outEl.textContent = res;
    callsEl.textContent = String(m.karatsubaCalls);
    depthEl.textContent = String(m.maxDepth);
    schoolEl.textContent = String(m.schoolbookOpsEstimate);
  }

  document.getElementById('btn-mul')?.addEventListener('click', runMul);
  document.getElementById('btn-rand')?.addEventListener('click', () => {
    const gen = () => Array.from({ length: 128 }, (_, i) => Math.floor(Math.random() * (i === 0 ? 9 : 10)) + (i === 0 ? 1 : 0)).join('');
    aEl.value = gen();
    bEl.value = gen();
    runMul();
  });
  runMul();
}

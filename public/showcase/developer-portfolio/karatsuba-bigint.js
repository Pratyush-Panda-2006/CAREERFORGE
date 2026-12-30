const trimZeros = digits => digits.replace(/^0+/, '') || '0';

function parse(value) {
  if (typeof value !== 'string' || !/^[+-]?\d+$/.test(value.trim())) {
    throw new TypeError('Enter a decimal integer in each field, with an optional sign.');
  }
  const text = value.trim();
  const digits = trimZeros(text.replace(/^[+-]/, ''));
  return { digits, negative: digits !== '0' && text.startsWith('-') };
}

// For subtraction the caller supplies the larger magnitude first.
function combine(a, b, sign = 1) {
  const digits = [];
  let carry = 0;
  for (let i = a.length - 1, j = b.length - 1; i >= 0 || j >= 0; i--, j--) {
    const sum = Number(a[i] || 0) + sign * Number(b[j] || 0) + carry;
    digits.push((sum + 10) % 10);
    carry = Math.floor(sum / 10);
  }
  if (carry) digits.push(carry);
  return trimZeros(digits.reverse().join(''));
}

function signedSum(a, b) {
  if (a.digits.length < b.digits.length ||
      (a.digits.length === b.digits.length && a.digits < b.digits)) {
    [a, b] = [b, a];
  }
  const result = combine(a.digits, b.digits, a.negative === b.negative ? 1 : -1);
  return a.negative && result !== '0' ? '-' + result : result;
}

function schoolbook(a, b) {
  const result = Array(a.length + b.length).fill(0);
  for (let i = a.length - 1; i >= 0; i--) {
    let carry = 0;
    for (let j = b.length - 1; j >= 0; j--) {
      const value = Number(a[i]) * Number(b[j]) + carry + result[i + j + 1];
      result[i + j + 1] = value % 10;
      carry = Math.floor(value / 10);
    }
    result[i] = carry;
  }
  return trimZeros(result.join(''));
}

function multiply(a, b, metrics, depth) {
  metrics.calls++;
  metrics.callsByDepth[depth] = (metrics.callsByDepth[depth] ?? 0) + 1;
  metrics.maxDepth = Math.max(depth, metrics.maxDepth);
  if (a === '0' || b === '0') return '0';
  if (Math.min(a.length, b.length) <= 16) {
    metrics.digitProducts += a.length * b.length;
    return schoolbook(a, b);
  }

  const half = Math.ceil(Math.max(a.length, b.length) / 2);
  const highA = a.slice(0, -half) || '0';
  const highB = b.slice(0, -half) || '0';
  const lowA = trimZeros(a.slice(-half));
  const lowB = trimZeros(b.slice(-half));
  const high = multiply(highA, highB, metrics, depth + 1);
  const low = multiply(lowA, lowB, metrics, depth + 1);
  const sum = multiply(combine(highA, lowA), combine(highB, lowB), metrics, depth + 1);
  // The third product contains both cross terms plus the high and low products.
  const cross = combine(combine(sum, high, -1), low, -1);
  return combine(combine(high + '0'.repeat(2 * half), cross + '0'.repeat(half)), low);
}

function emptyMetrics() {
  return { schoolbookProducts: 0, digitProducts: 0, calls: 0, maxDepth: 0, callsByDepth: [] };
}

export class DeveloperPortfolioKaratsubaEngine {
  #metrics = emptyMetrics();

  addStrings(a, b) {
    return signedSum(parse(a), parse(b));
  }

  subStrings(a, b) {
    const right = parse(b);
    right.negative = !right.negative;
    return signedSum(parse(a), right);
  }

  multiplyKaratsuba(a, b) {
    const x = parse(a);
    const y = parse(b);
    this.#metrics = emptyMetrics();
    this.#metrics.schoolbookProducts = x.digits.length * y.digits.length;
    const result = multiply(x.digits, y.digits, this.#metrics, 0);
    return x.negative !== y.negative && result !== '0' ? '-' + result : result;
  }

  getMetrics() {
    return { ...this.#metrics, callsByDepth: [...this.#metrics.callsByDepth] };
  }
}

function mount(form) {
  const engine = new DeveloperPortfolioKaratsubaEngine();
  const get = id => document.getElementById(id);
  const format = n => n.toLocaleString('en-US');

  function calculate() {
    get('results').hidden = true;
    get('error').textContent = '';
    try {
      const product = engine.multiplyKaratsuba(get('a').value, get('b').value);
      const { calls, callsByDepth, maxDepth, schoolbookProducts, digitProducts } = engine.getMetrics();
      const length = product.replace('-', '').length;
      // Group from the units end without adding separators to the copied integer.
      const chunks = document.createDocumentFragment();
      const first = (length % 10 || 10) + (product.startsWith('-') ? 1 : 0);
      for (let i = 0; i < product.length;) {
        const end = i === 0 ? first : i + 10;
        const chunk = document.createElement('span');
        chunk.textContent = product.slice(i, end);
        chunks.append(chunk);
        i = end;
      }
      get('product').replaceChildren(chunks);
      get('product').scrollTop = 0;
      get('length').textContent = format(length) + (length === 1 ? ' digit' : ' digits');
      get('calls').textContent = format(calls) + (calls === 1 ? ' call' : ' calls');
      get('subcalls').textContent = format(calls - 1);
      get('depth').textContent = 'Max depth ' + maxDepth;
      get('levels').replaceChildren(...callsByDepth.map((count, depth) => {
        const item = document.createElement('li');
        item.textContent = 'Depth ' + depth + ' · ' + format(count) + (count === 1 ? ' call' : ' calls');
        return item;
      }));
      for (const [id, count] of [['school', schoolbookProducts], ['kara', digitProducts]]) {
        get(id).max = Math.max(schoolbookProducts, digitProducts);
        get(id).value = count;
        get(id + '-count').textContent = format(count);
      }
      const change = 100 * (1 - digitProducts / schoolbookProducts);
      get('saving').textContent = change === 0 ? 'Same number of digit products' :
        Math.abs(change).toFixed(1) + '% ' + (change > 0 ? 'fewer' : 'more') + ' digit products';
      get('results').hidden = false;
    } catch (error) {
      get('error').textContent = error.message;
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    calculate();
  };
  get('random').onclick = () => {
    for (const id of ['a', 'b']) {
      let digits = String(1 + Math.floor(Math.random() * 9));
      while (digits.length < 128) digits += Math.floor(Math.random() * 10);
      get(id).value = digits;
    }
    calculate();
  };
  calculate();
}

if (typeof document !== 'undefined') {
  const form = document.getElementById('karatsuba');
  if (form) mount(form);
}

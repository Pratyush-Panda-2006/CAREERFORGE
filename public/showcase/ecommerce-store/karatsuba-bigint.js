const LEAF_DIGITS = 16;
const INTEGER = /^[+-]?[0-9]+$/;

function trimZeros(digits) {
  return digits.replace(/^0+/, '') || '0';
}

function parseInteger(value) {
  if (typeof value !== 'string' || !INTEGER.test(value.trim())) {
    throw new TypeError('Use decimal digits with an optional leading + or - sign.');
  }
  const text = value.trim();
  const digits = trimZeros(text.replace(/^[+-]/, ''));
  return { digits, negative: text.startsWith('-') && digits !== '0' };
}

// For subtraction, callers put the larger magnitude on the left.
function combineDigits(a, b, subtract = false) {
  const result = [];
  let carry = 0;
  for (let i = a.length - 1, j = b.length - 1; i >= 0 || j >= 0; i--, j--) {
    const left = i >= 0 ? a.charCodeAt(i) - 48 : 0;
    const right = j >= 0 ? b.charCodeAt(j) - 48 : 0;
    const sum = left + (subtract ? -right : right) + carry;
    result.push((sum + 10) % 10);
    carry = Math.floor(sum / 10);
  }
  if (carry) result.push(carry);
  return trimZeros(result.reverse().join(''));
}

function signedSum(a, b) {
  if (a.digits.length < b.digits.length || (a.digits.length === b.digits.length && a.digits < b.digits)) {
    [a, b] = [b, a];
  }
  const magnitude = combineDigits(a.digits, b.digits, a.negative !== b.negative);
  return a.negative && magnitude !== '0' ? '-' + magnitude : magnitude;
}

function schoolbook(a, b) {
  const result = new Array(a.length + b.length).fill(0);
  for (let i = a.length - 1; i >= 0; i--) {
    const digit = a.charCodeAt(i) - 48;
    let carry = 0;
    for (let j = b.length - 1; j >= 0; j--) {
      const sum = digit * (b.charCodeAt(j) - 48) + carry + result[i + j + 1];
      result[i + j + 1] = sum % 10;
      carry = Math.floor(sum / 10);
    }
    result[i] = carry;
  }
  return trimZeros(result.join(''));
}

function shift(digits, places) {
  return digits === '0' ? '0' : digits + '0'.repeat(places);
}

function multiply(a, b, depth, metrics) {
  metrics.karatsubaCalls++;
  metrics.callsByDepth[depth] = (metrics.callsByDepth[depth] ?? 0) + 1;
  if (a === '0' || b === '0') return '0';
  if (Math.min(a.length, b.length) <= LEAF_DIGITS) {
    metrics.karatsubaDigitProducts += a.length * b.length;
    return schoolbook(a, b);
  }

  const half = Math.ceil(Math.max(a.length, b.length) / 2);
  const highA = a.slice(0, -half) || '0';
  const highB = b.slice(0, -half) || '0';
  const lowA = trimZeros(a.slice(-half));
  const lowB = trimZeros(b.slice(-half));
  const high = multiply(highA, highB, depth + 1, metrics);
  const low = multiply(lowA, lowB, depth + 1, metrics);
  const sum = multiply(combineDigits(highA, lowA), combineDigits(highB, lowB), depth + 1, metrics);
  // (highA + lowA)(highB + lowB) - high - low contains both cross terms.
  const cross = combineDigits(combineDigits(sum, high, true), low, true);
  return combineDigits(combineDigits(shift(high, 2 * half), shift(cross, half)), low);
}

function emptyMetrics() {
  return { schoolbookDigitProducts: 0, karatsubaDigitProducts: 0, karatsubaCalls: 0, callsByDepth: [] };
}

export class EcommerceStoreKaratsubaEngine {
  #metrics = emptyMetrics();

  addStrings(a, b) {
    return signedSum(parseInteger(a), parseInteger(b));
  }

  subStrings(a, b) {
    const right = parseInteger(b);
    right.negative = !right.negative;
    return signedSum(parseInteger(a), right);
  }

  multiplyKaratsuba(a, b) {
    const left = parseInteger(a);
    const right = parseInteger(b);
    const metrics = emptyMetrics();
    // Both algorithms short-circuit zero. Otherwise schoolbook visits every digit pair.
    if (left.digits !== '0' && right.digits !== '0') {
      metrics.schoolbookDigitProducts = left.digits.length * right.digits.length;
    }
    const magnitude = multiply(left.digits, right.digits, 0, metrics);
    this.#metrics = metrics;
    return left.negative !== right.negative && magnitude !== '0' ? '-' + magnitude : magnitude;
  }

  getMetrics() {
    const { callsByDepth } = this.#metrics;
    return { ...this.#metrics, callsByDepth: [...callsByDepth], maxDepth: Math.max(0, callsByDepth.length - 1) };
  }
}

function randomOperand() {
  let digits = String(1 + Math.floor(Math.random() * 9));
  while (digits.length < 128) digits += Math.floor(Math.random() * 10);
  return digits;
}

function renderProduct(container, value) {
  const digits = value.replace(/^-/, '');
  const fragment = document.createDocumentFragment();
  // Group from the units end without inserting spaces into the copied integer.
  let start = 0;
  let end = digits.length % 8 || 8;
  while (start < digits.length) {
    const chunk = document.createElement('span');
    chunk.className = 'chunk';
    const sign = start === 0 && value.startsWith('-') ? '-' : '';
    chunk.textContent = sign + digits.slice(start, end);
    fragment.append(chunk);
    start = end;
    end += 8;
  }
  container.replaceChildren(fragment);
  return digits.length;
}

function mount(form) {
  const engine = new EcommerceStoreKaratsubaEngine();
  const byId = id => document.getElementById(id);
  const inputs = [byId('operand-a'), byId('operand-b')];
  const status = byId('status');
  const results = byId('results');
  const format = n => n.toLocaleString('en-US');

  function calculate() {
    status.classList.remove('error');
    for (const field of inputs) {
      if (!INTEGER.test(field.value.trim())) {
        results.hidden = true;
        field.setAttribute('aria-invalid', 'true');
        status.classList.add('error');
        status.textContent = field.labels[0].firstChild.textContent + ' needs decimal digits with an optional leading + or - sign.';
        field.focus();
        return;
      }
      field.removeAttribute('aria-invalid');
    }
    const product = engine.multiplyKaratsuba(inputs[0].value, inputs[1].value);
    const digits = renderProduct(byId('product'), product);
    byId('digit-count').textContent = format(digits) + (digits === 1 ? ' digit' : ' digits');
    const { schoolbookDigitProducts: baseline, karatsubaDigitProducts: actual, karatsubaCalls, callsByDepth, maxDepth } = engine.getMetrics();
    for (const [id, count] of [['school', baseline], ['kara', actual]]) {
      byId(id + '-count').textContent = format(count);
      const meter = byId(id + '-meter');
      meter.max = Math.max(baseline, actual, 1);
      meter.value = count;
    }
    byId('ratio').textContent = actual === 0 ? 'Zero operand. Both methods skip digit multiplication.' :
      `Schoolbook / Karatsuba = ${(baseline / actual).toFixed(2)}× by digit-product count.`;
    byId('calls').textContent = format(karatsubaCalls);
    byId('max-depth').textContent = 'Max depth ' + maxDepth;
    byId('levels').replaceChildren(...callsByDepth.map((count, depth) => {
      const badge = document.createElement('li');
      badge.textContent = `Depth ${depth} · ${format(count)} ${count === 1 ? 'call' : 'calls'}`;
      return badge;
    }));
    status.textContent = 'Product and profile updated.';
    results.hidden = false;
  }

  form.addEventListener('input', event => {
    event.target.removeAttribute('aria-invalid');
    status.classList.remove('error');
    status.textContent = 'Multiply to update the product and profile.';
    results.hidden = true;
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    calculate();
  });
  byId('generate').addEventListener('click', () => {
    for (const field of inputs) field.value = randomOperand();
    calculate();
  });
  calculate();
}

if (typeof document !== 'undefined') {
  const form = document.getElementById('karatsuba-form');
  if (form) mount(form);
}

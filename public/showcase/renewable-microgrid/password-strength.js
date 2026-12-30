const COMMON = ['password', 'passw0rd', 'qwerty', 'letmein', 'admin', 'welcome', 'iloveyou', '123456', 'abc123'];
const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', '0123456789', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const GUESSES_PER_SECOND = 1e10;

export class RenewableMicrogridPasswordMeter {
  getCharacterPool(pwd) {
    const classes = [
      [/[a-z]/, 26], [/[A-Z]/, 26], [/[0-9]/, 10],
      [/[\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/, 33], [/[^\x20-\x7e]/u, 100],
    ];
    return classes.reduce((pool, [pattern, size]) => pool + (pattern.test(pwd) ? size : 0), 0);
  }

  // Uniform random selection from the observed character classes.
  computeEntropyBits(pwd) {
    const length = Array.from(pwd).length;
    const pool = this.getCharacterPool(pwd);
    return length && pool ? length * Math.log2(pool) : 0;
  }

  computeShannonBits(pwd) {
    const chars = Array.from(pwd);
    if (!chars.length) return 0;
    const counts = new Map();
    for (const char of chars) counts.set(char, (counts.get(char) ?? 0) + 1);
    let bits = 0;
    for (const count of counts.values()) {
      const probability = count / chars.length;
      bits -= count * Math.log2(probability);
    }
    return bits;
  }

  detectWeakPatterns(pwd) {
    const lower = pwd.toLowerCase();
    const findings = [];
    if (COMMON.some(word => lower.includes(word))) findings.push('Common password or word');
    if (/(.)\1{2,}/u.test(pwd)) findings.push('Repeated character');
    let sequence = false;
    for (const row of SEQUENCES) {
      const reversed = [...row].reverse().join('');
      for (const direction of [row, reversed]) {
        for (let i = 0; i <= direction.length - 4; i++) {
          if (lower.includes(direction.slice(i, i + 4))) sequence = true;
        }
      }
    }
    if (sequence) findings.push('Sequential or keyboard run');
    if (/(.{2,4})\1{2,}/u.test(pwd)) findings.push('Repeated character group');
    return findings;
  }

  // Average guesses for a uniformly random secret, at a fixed offline rate.
  estimateCrackTime(bits) {
    if (!Number.isFinite(bits) || bits < 0) throw new RangeError('Entropy must be a finite nonnegative number.');
    const logSeconds = bits - 1 - Math.log2(GUESSES_PER_SECOND);
    if (logSeconds < 0) return '< 1 second';
    const units = [
      [31557600, 'year'], [86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second'],
    ];
    if (logSeconds - Math.log2(31557600) > 100) {
      const exponent = Math.floor((logSeconds - Math.log2(31557600)) * Math.LOG10E * Math.LN2);
      return '≈ 10^' + exponent + ' years';
    }
    const seconds = 2 ** logSeconds;
    for (const [size, unit] of units) {
      if (seconds >= size) {
        const count = Math.floor(seconds / size);
        return '≈ ' + count.toLocaleString('en-US') + ' ' + unit + (count === 1 ? '' : 's');
      }
    }
    return '< 1 second';
  }
}

function mountMeter() {
  const meter = new RenewableMicrogridPasswordMeter();
  const get = id => document.getElementById(id);
  const input = get('password');
  const toggle = get('visibility');
  const labels = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'];
  const criteria = [
    'At least 12 characters', 'At least 16 characters',
    'Contains lowercase and uppercase letters', 'Contains a digit or symbol',
    'No common or repeated patterns detected',
  ];
  const items = criteria.map(label => {
    const item = document.createElement('li');
    item.textContent = label;
    get('checks').append(item);
    return item;
  });
  const bar = get('strength-bar');

  function update() {
    const pwd = input.value;
    const length = Array.from(pwd).length;
    const bits = meter.computeEntropyBits(pwd);
    const findings = meter.detectWeakPatterns(pwd);
    const checks = [
      length >= 12, length >= 16,
      /[a-z]/.test(pwd) && /[A-Z]/.test(pwd),
      /[0-9]|[^a-zA-Z0-9]/u.test(pwd), length > 0 && findings.length === 0,
    ];
    items.forEach((item, i) => {
      item.classList.toggle('met', checks[i]);
      item.setAttribute('aria-label', criteria[i] + (checks[i] ? ', met' : ', unmet'));
    });
    let level = !length ? 0 : bits < 28 ? 1 : bits < 40 ? 2 : bits < 60 ? 3 : bits < 80 ? 4 : 5;
    if (findings.length) level = Math.min(level, 2);
    const label = level ? labels[level - 1] : 'No password';
    get('strength-label').textContent = label;
    get('entropy').textContent = bits.toFixed(1) + ' bits';
    bar.dataset.level = level;
    bar.setAttribute('aria-valuenow', String(level));
    bar.setAttribute('aria-valuetext', label);
    [...bar.children].forEach((segment, i) => segment.classList.toggle('active', i < level));
    get('pool-bits').textContent = bits.toFixed(1) + ' bits';
    get('shannon-bits').textContent = meter.computeShannonBits(pwd).toFixed(1) + ' bits';
    get('crack-time').textContent = length ? meter.estimateCrackTime(bits) : '—';
    get('strength-status').textContent = length ? label + ' · ' + length + ' characters' : 'Enter a password to analyze it.';
    get('findings').textContent = findings.length ? 'Detected · ' + findings.join('; ') : '';
  }

  input.addEventListener('input', update);
  toggle.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Hide' : 'Show';
    toggle.setAttribute('aria-pressed', String(show));
  });
  update();
}

if (typeof document !== 'undefined' && document.getElementById('password-meter')) mountMeter();

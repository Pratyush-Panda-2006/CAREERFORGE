const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  'passw0rd',
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty',
  'qwerty123',
  'admin',
  'administrator',
  'letmein',
  'welcome',
  'iloveyou',
  'abc123',
  'monkey',
  'dragon',
  'trustno1',
  'master',
  'baseball',
  'football',
  'shadow',
  'sunshine',
  'princess',
  'superman',
  'metaverse',
  'vrhub',
]);

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

const STRENGTH_LABELS = ['Empty', 'Very Weak', 'Weak', 'Fair', 'Strong', 'Very Strong'];

const CRACK_RATES = {
  online: 1e2,
  slowHash: 1e4,
  fastGpu: 1e10,
};

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;
const SECONDS_PER_YEAR = 31536000;

function hasSequentialRun(str, minLen = 4) {
  const chars = Array.from(str.toLowerCase());
  if (chars.length < minLen) return false;
  let asc = 1;
  let desc = 1;

  for (let i = 1; i < chars.length; i++) {
    const prev = chars[i - 1].codePointAt(0);
    const curr = chars[i].codePointAt(0);
    const isAlnumPair =
      /[a-z0-9]/.test(chars[i - 1]) && /[a-z0-9]/.test(chars[i]);

    if (isAlnumPair && curr - prev === 1) {
      asc += 1;
      desc = 1;
    } else if (isAlnumPair && prev - curr === 1) {
      desc += 1;
      asc = 1;
    } else {
      asc = 1;
      desc = 1;
    }

    if (asc >= minLen || desc >= minLen) return true;
  }

  return false;
}

function hasKeyboardWalk(str, minLen = 4) {
  const lower = str.toLowerCase();
  if (lower.length < minLen) return false;

  for (const row of KEYBOARD_ROWS) {
    const reversed = Array.from(row).reverse().join('');
    for (const seq of [row, reversed]) {
      for (let i = 0; i <= seq.length - minLen; i++) {
        if (lower.includes(seq.slice(i, i + minLen))) return true;
      }
    }
  }

  return false;
}

function hasRepeatedChunk(str) {
  const chars = Array.from(str);
  const n = chars.length;
  for (let size = 2; size <= 4; size++) {
    // Whole string is a repeated 2-4 char chunk (e.g., "abab", "abcabc")
    if (n >= size * 2 && n % size === 0) {
      const unit = chars.slice(0, size).join('');
      if (new Set(chars.slice(0, size)).size > 1) {
        let allMatch = true;
        for (let i = size; i < n; i += size) {
          if (chars.slice(i, i + size).join('') !== unit) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) return true;
      }
    }
    // Same 2-4 char chunk repeated 3+ times consecutively anywhere (e.g., "ababab!@")
    for (let i = 0; i <= n - size * 3; i++) {
      if (new Set(chars.slice(i, i + size)).size <= 1) continue;
      const unit = chars.slice(i, i + size).join('');
      if (
        chars.slice(i + size, i + size * 2).join('') === unit &&
        chars.slice(i + size * 2, i + size * 3).join('') === unit
      ) {
        return true;
      }
    }
  }
  return false;
}

function detectCharsets(str) {
  return {
    lower: /[a-z]/.test(str),
    upper: /[A-Z]/.test(str),
    digit: /\d/.test(str),
    symbol: /[\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(str),
    unicode: Array.from(str).some((ch) => (ch.codePointAt(0) ?? 0) > 0x7f),
  };
}

function getPoolSize(charsets) {
  let pool = 0;
  if (charsets.lower) pool += 26;
  if (charsets.upper) pool += 26;
  if (charsets.digit) pool += 10;
  if (charsets.symbol) pool += 32;
  if (charsets.unicode) pool += 64;
  return pool;
}

function formatUnit(value, singular) {
  const rounded = Math.round(value);
  return `${rounded} ${rounded === 1 ? singular : `${singular}s`}`;
}

export class VrMetaverseHubPasswordMeter {
  computeEntropyBits(pwd = '') {
    const s = String(pwd ?? '');
    if (!s) return 0;
    const charsets = detectCharsets(s);
    const pool = getPoolSize(charsets);
    if (pool === 0) return 0;
    const length = Array.from(s).length;
    return Number((length * Math.log2(pool)).toFixed(2));
  }

  computeShannonEntropyBits(pwd = '') {
    const s = String(pwd ?? '');
    if (!s) return 0;
    const chars = Array.from(s);
    const length = chars.length;
    const freq = new Map();
    for (const ch of chars) {
      freq.set(ch, (freq.get(ch) ?? 0) + 1);
    }
    let entropyPerChar = 0;
    for (const count of freq.values()) {
      const p = count / length;
      entropyPerChar -= p * Math.log2(p);
    }
    return Number((length * entropyPerChar).toFixed(2));
  }

  detectWeakPatterns(pwd = '') {
    const s = String(pwd ?? '');
    const warnings = [];
    if (!s) return warnings;

    const length = Array.from(s).length;
    if (COMMON_PASSWORDS.has(s.toLowerCase())) {
      warnings.push('Matches a commonly breached password');
    }
    if (/(.)\1{2,}/u.test(s)) {
      warnings.push('Contains 3 or more repeated consecutive characters');
    }
    if (hasRepeatedChunk(s)) {
      warnings.push('Contains a repeated character chunk pattern');
    }
    if (hasSequentialRun(s, 4)) {
      warnings.push('Contains a sequential character or number pattern');
    }
    if (hasKeyboardWalk(s, 4)) {
      warnings.push('Contains a predictable keyboard walk pattern');
    }
    if (/(?:19|20)\d{2}/.test(s)) {
      warnings.push('Contains a likely calendar or birth year');
    }
    if (length < 8) {
      warnings.push('Password is shorter than 8 characters');
    }

    return warnings;
  }

  estimateCrackTime(bits, guessesPerSecond = CRACK_RATES.fastGpu) {
    const rawBits = Number(bits);
    if (rawBits === Infinity) return 'Centuries+';
    const b = Math.max(0, Number.isFinite(rawBits) ? rawBits : 0);
    if (b === 0) return 'Instant';

    const rate = Math.max(1, Number(guessesPerSecond) || CRACK_RATES.fastGpu);
    const seconds = b > 1023 ? Infinity : Math.pow(2, b) / rate;
    if (!Number.isFinite(seconds)) return 'Centuries+';
    if (seconds < 1) return 'Less than 1 second';
    if (Math.round(seconds) < SECONDS_PER_MINUTE) {
      return formatUnit(seconds, 'second');
    }
    if (Math.round(seconds / SECONDS_PER_MINUTE) < 60) {
      return formatUnit(seconds / SECONDS_PER_MINUTE, 'minute');
    }
    if (Math.round(seconds / SECONDS_PER_HOUR) < 24) {
      return formatUnit(seconds / SECONDS_PER_HOUR, 'hour');
    }
    if (Math.round(seconds / SECONDS_PER_DAY) < 365) {
      return formatUnit(seconds / SECONDS_PER_DAY, 'day');
    }

    const years = seconds / SECONDS_PER_YEAR;
    if (years > 1e9) return 'Centuries+';
    if (years >= 100) {
      return `${Math.round(years).toLocaleString('en-US')} years`;
    }
    const fixedYears = years.toFixed(1);
    return `${fixedYears} ${fixedYears === '1.0' ? 'year' : 'years'}`;
  }

  evaluate(pwd = '') {
    const s = String(pwd ?? '');
    const length = Array.from(s).length;
    const charsets = detectCharsets(s);
    const poolSize = getPoolSize(charsets);
    const bits = this.computeEntropyBits(s);
    const shannonBits = this.computeShannonEntropyBits(s);
    const shannonPerChar = length > 0 ? Number((shannonBits / length).toFixed(2)) : 0;
    const warnings = this.detectWeakPatterns(s);
    const isCommon = s.length > 0 && COMMON_PASSWORDS.has(s.toLowerCase());

    let tier = 0;
    if (length > 0) {
      if (isCommon || bits < 28) tier = 1;
      else if (bits < 45) tier = 2;
      else if (bits < 60) tier = 3;
      else if (bits < 80) tier = 4;
      else tier = 5;

      if (!isCommon && warnings.length > 0 && tier > 2) {
        tier -= 1;
      }
    }

    const criteria = [
      { label: 'At least 12 characters', met: length >= 12 },
      { label: 'Contains lowercase letter (a–z)', met: charsets.lower },
      { label: 'Contains uppercase letter (A–Z)', met: charsets.upper },
      { label: 'Contains number (0–9)', met: charsets.digit },
      { label: 'Contains symbol or special character', met: charsets.symbol || charsets.unicode },
      { label: 'No common or sequential weak patterns', met: length > 0 && warnings.length === 0 },
    ];

    const crackTimes = {
      online: this.estimateCrackTime(bits, CRACK_RATES.online),
      slowHash: this.estimateCrackTime(bits, CRACK_RATES.slowHash),
      fastGpu: this.estimateCrackTime(bits, CRACK_RATES.fastGpu),
    };

    return {
      length,
      poolSize,
      charsets,
      bits,
      shannonBits,
      shannonPerChar,
      tier,
      label: STRENGTH_LABELS[tier],
      crackTime: crackTimes.fastGpu,
      crackTimes,
      warnings,
      criteria,
    };
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgIcon(paths, size = 12, strokeWidth = 2.6, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(strokeWidth));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);

  for (const spec of paths) {
    const el = document.createElementNS(SVG_NS, spec.tag);
    for (const [k, v] of Object.entries(spec.attrs)) {
      el.setAttribute(k, v);
    }
    svg.appendChild(el);
  }
  return svg;
}

const CHECK_SVG_PATHS = [{ tag: 'path', attrs: { d: 'M20 6 9 17l-5-5' } }];
const WARNING_SVG_PATHS = [
  { tag: 'path', attrs: { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z' } },
  { tag: 'path', attrs: { d: 'M12 9v4' } },
  { tag: 'path', attrs: { d: 'M12 17h.01' } },
];
const SHIELD_OK_PATHS = [
  { tag: 'path', attrs: { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z' } },
  { tag: 'path', attrs: { d: 'm9 12 2 2 4-4' } },
];
const EYE_OPEN_PATHS = [
  { tag: 'path', attrs: { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z' } },
  { tag: 'circle', attrs: { cx: '12', cy: '12', r: '3' } },
];
const EYE_OFF_PATHS = [
  { tag: 'path', attrs: { d: 'M9.88 9.88a3 3 0 1 0 4.24 4.24' } },
  { tag: 'path', attrs: { d: 'M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68' } },
  { tag: 'path', attrs: { d: 'M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61' } },
  { tag: 'path', attrs: { d: 'M2 2l20 20' } },
];

if (typeof document !== 'undefined') {
  const meter = new VrMetaverseHubPasswordMeter();
  const pwdInput = document.getElementById('pwdInput');
  const toggleVisBtn = document.getElementById('toggleVisBtn');
  const toggleVisLabel = document.getElementById('toggleVisLabel');
  const eyeIcon = document.getElementById('eyeIcon');
  const meterBar = document.getElementById('meterBar');
  const segs = Array.from(document.querySelectorAll('#meterBar .seg'));
  const strengthLabel = document.getElementById('strengthLabel');
  const entropyBadge = document.getElementById('entropyBadge');
  const shannonBadge = document.getElementById('shannonBadge');
  const metaStats = document.getElementById('metaStats');
  const crackTimeVal = document.getElementById('crackTimeVal');
  const crackOnline = document.getElementById('crackOnline');
  const crackSlow = document.getElementById('crackSlow');
  const crackGpu = document.getElementById('crackGpu');
  const criteriaList = document.getElementById('criteriaList');
  const criteriaScore = document.getElementById('criteriaScore');
  const warningList = document.getElementById('warningList');
  const warningCount = document.getElementById('warningCount');
  const charsetChips = Array.from(document.querySelectorAll('.charset-chip'));

  const setToggleIcon = (isVisible) => {
    if (!eyeIcon) return;
    const paths = isVisible ? EYE_OFF_PATHS : EYE_OPEN_PATHS;
    const nodes = paths.map((spec) => {
      const el = document.createElementNS(SVG_NS, spec.tag);
      for (const [k, v] of Object.entries(spec.attrs)) {
        el.setAttribute(k, v);
      }
      return el;
    });
    eyeIcon.replaceChildren(...nodes);
  };

  const render = () => {
    if (!pwdInput) return;
    const res = meter.evaluate(pwdInput.value);

    if (meterBar) {
      meterBar.setAttribute('aria-valuenow', String(res.tier));
      meterBar.setAttribute(
        'aria-valuetext',
        `${res.label} (${res.bits.toFixed(1)} bits)`,
      );
    }

    segs.forEach((seg, idx) => {
      seg.className = 'seg';
      if (idx < res.tier) {
        seg.classList.add(`t${res.tier}`);
      }
    });

    if (strengthLabel) {
      strengthLabel.textContent = res.label;
      strengthLabel.className = `tier-badge tier-${res.tier}`;
    }

    if (entropyBadge) {
      entropyBadge.textContent = `${res.bits.toFixed(1)} bits`;
    }
    if (shannonBadge) {
      shannonBadge.textContent = `Shannon: ${res.shannonBits.toFixed(1)} bits`;
    }
    if (metaStats) {
      const charWord = res.length === 1 ? 'char' : 'chars';
      metaStats.textContent = `${res.length} ${charWord} · pool ${res.poolSize}`;
    }
    if (crackTimeVal) {
      crackTimeVal.textContent = `Est. crack time: ${res.crackTime}`;
    }
    if (crackOnline) crackOnline.textContent = res.crackTimes.online;
    if (crackSlow) crackSlow.textContent = res.crackTimes.slowHash;
    if (crackGpu) crackGpu.textContent = res.crackTimes.fastGpu;

    charsetChips.forEach((chip) => {
      const key = chip.getAttribute('data-charset');
      const active = Boolean(key && res.charsets[key]);
      chip.classList.toggle('active', active);
      if (key === 'unicode') {
        chip.classList.toggle('hidden', !active);
      }
    });

    if (criteriaList) {
      const cFrag = document.createDocumentFragment();
      let metCount = 0;
      for (const criterion of res.criteria) {
        if (criterion.met) metCount += 1;
        const li = document.createElement('li');
        li.className = `criteria-item ${criterion.met ? 'met' : 'unmet'}`;

        const iconWrap = document.createElement('span');
        iconWrap.className = 'criteria-icon';
        if (criterion.met) {
          iconWrap.appendChild(createSvgIcon(CHECK_SVG_PATHS, 12, 3));
        }

        const textSpan = document.createElement('span');
        textSpan.textContent = criterion.label;

        li.append(iconWrap, textSpan);
        cFrag.appendChild(li);
      }
      criteriaList.replaceChildren(cFrag);
      if (criteriaScore) {
        criteriaScore.textContent = `${metCount} / ${res.criteria.length} met`;
      }
    }

    if (warningList) {
      const wFrag = document.createDocumentFragment();
      if (res.warnings.length === 0) {
        const li = document.createElement('li');
        const isIdle = res.length === 0;
        li.className = `warning-item ${isIdle ? 'idle' : 'ok'}`;
        if (!isIdle) {
          li.appendChild(createSvgIcon(SHIELD_OK_PATHS, 15, 2.2, 'warning-icon'));
        }
        const span = document.createElement('span');
        span.textContent = isIdle
          ? 'Start typing to scan for weak patterns.'
          : 'No common, repeated, or sequential patterns detected.';
        li.appendChild(span);
        wFrag.appendChild(li);
      } else {
        for (const warning of res.warnings) {
          const li = document.createElement('li');
          li.className = 'warning-item';
          li.appendChild(createSvgIcon(WARNING_SVG_PATHS, 15, 2.2, 'warning-icon'));
          const span = document.createElement('span');
          span.textContent = warning;
          li.appendChild(span);
          wFrag.appendChild(li);
        }
      }
      warningList.replaceChildren(wFrag);
      if (warningCount) {
        warningCount.textContent = `${res.warnings.length} found`;
      }
    }
  };

  toggleVisBtn?.addEventListener('click', () => {
    if (!pwdInput) return;
    const willShow = pwdInput.type === 'password';
    pwdInput.type = willShow ? 'text' : 'password';
    toggleVisBtn.setAttribute('aria-pressed', String(willShow));
    toggleVisBtn.setAttribute('aria-label', willShow ? 'Hide password' : 'Show password');
    if (toggleVisLabel) {
      toggleVisLabel.textContent = willShow ? 'Hide' : 'Show';
    }
    setToggleIcon(willShow);
  });

  pwdInput?.addEventListener('input', render);
  render();
}

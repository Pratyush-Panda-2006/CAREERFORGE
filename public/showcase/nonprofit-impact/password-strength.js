/**
 * TerraInitia (Nonprofit Impact) - donor-portal password entropy analyzer
 *
 * Pure engine (no DOM) plus a small browser binding at the bottom. It estimates
 * entropy in bits from the character pool and from Shannon statistics, finds
 * guessable structure, and converts the result into an offline brute-force
 * crack time for a leaked credential table.
 */

export const TIER_LABELS = ['Barren', 'Seedling', 'Sapling', 'Rooted', 'Old-growth'];

// Exclusive upper bounds of effective entropy (bits) for tiers 0..3; anything above is tier 4.
export const TIER_LIMITS = [30, 40, 64, 90];

// Offline guessing speed against a leaked credential table.
export const ATTACK_SCENARIOS = {
  argon2: { id: 'argon2', label: 'Argon2id, 64 MiB memory cost', guessesPerSecond: 2e3 },
  bcrypt: { id: 'bcrypt', label: 'bcrypt, cost factor 10', guessesPerSecond: 1e5 },
  md5: { id: 'md5', label: 'Unsalted MD5 on a rented GPU cluster', guessesPerSecond: 2e11 }
};
export const DEFAULT_SCENARIO = 'bcrypt';

export const MIN_LENGTH = 12;

const COMMON_WORDS = [
  'password', 'passw0rd', 'letmein', 'welcome', 'admin', 'administrator', 'login', 'changeme',
  'secret', 'master', 'dragon', 'monkey', 'qwerty', 'abc123', 'terrainitia', 'nonprofit',
  'donate', 'donor', 'charity', 'volunteer', 'grant', 'forest', 'reforest', 'climate'
];

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890', 'qazwsxedc', '1qaz2wsx'];

const LOOKALIKES = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'l' };

// Bits removed from the raw estimate for each kind of guessable structure.
const PATTERN_PENALTY = { common: 20, keyboard: 14, sequence: 10, repeat: 9, block: 9, year: 5 };

/** Split into code points so emoji and accented letters count once. */
function codePoints(pwd) {
  return Array.from(typeof pwd === 'string' ? pwd : '');
}

function roundTenth(n) {
  return Math.round(n * 10) / 10;
}

function count(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export class NonprofitImpactPasswordMeter {
  /** @param {{scenario?: string}} [options] */
  constructor(options = {}) {
    this.scenario = ATTACK_SCENARIOS[options.scenario] ? options.scenario : DEFAULT_SCENARIO;
  }

  setScenario(id) {
    if (!ATTACK_SCENARIOS[id]) return false;
    this.scenario = id;
    return true;
  }

  /** Number of symbols an attacker must cover to brute-force this password. */
  poolSize(pwd) {
    const chars = codePoints(pwd);
    let pool = 0;
    if (chars.some((c) => c >= 'a' && c <= 'z')) pool += 26;
    if (chars.some((c) => c >= 'A' && c <= 'Z')) pool += 26;
    if (chars.some((c) => c >= '0' && c <= '9')) pool += 10;
    if (chars.some((c) => c.codePointAt(0) < 128 && !/[a-zA-Z0-9]/.test(c))) pool += 33;
    if (chars.some((c) => c.codePointAt(0) >= 128)) pool += 100;
    return pool;
  }

  /** length x log2(pool). */
  poolEntropyBits(pwd) {
    const len = codePoints(pwd).length;
    const pool = this.poolSize(pwd);
    if (len === 0 || pool === 0) return 0;
    return len * Math.log2(pool);
  }

  /** Empirical Shannon entropy per symbol times length; repeating a symbol earns nothing. */
  shannonBits(pwd) {
    const chars = codePoints(pwd);
    if (chars.length === 0) return 0;
    const freq = new Map();
    for (const c of chars) freq.set(c, (freq.get(c) || 0) + 1);
    let perChar = 0;
    for (const n of freq.values()) {
      const p = n / chars.length;
      perChar -= p * Math.log2(p);
    }
    return perChar * chars.length;
  }

  /** Raw entropy in bits: the lower of the pool and Shannon figures. */
  computeEntropyBits(pwd) {
    if (typeof pwd !== 'string' || pwd.length === 0) return 0;
    return roundTenth(Math.min(this.poolEntropyBits(pwd), this.shannonBits(pwd)));
  }

  /**
   * Guessable structure as {id, kind, label, match}; empty array when clean.
   */
  detectWeakPatterns(pwd) {
    if (typeof pwd !== 'string' || pwd.length === 0) return [];
    const hits = [];
    const seen = new Set();
    const push = (kind, label, match) => {
      const id = `${kind}:${match.toLowerCase()}`;
      if (seen.has(id)) return;
      seen.add(id);
      hits.push({ id, kind, label, match });
    };
    const chars = codePoints(pwd);
    const lower = pwd.toLowerCase();

    // Same character three or more times: zzz, 000
    const run = /(.)\1{2,}/gsu;
    let m;
    while ((m = run.exec(pwd)) !== null) {
      push('repeat', `"${m[1]}" typed ${m[0].length} times in a row`, m[0]);
    }

    // A short unit repeated: abab, 4545, xyzxyz
    const unitRepeat = /(.{2,4}?)\1+/gsu;
    while ((m = unitRepeat.exec(pwd)) !== null) {
      const unit = m[1];
      if (new Set(Array.from(unit)).size > 1) push('block', `Block "${unit}" repeats`, m[0]);
    }

    // Consecutive letters or digits, up or down, three or more: abc, 4567, fed
    const stepAt = (i) => {
      const a = chars[i].toLowerCase();
      const b = chars[i + 1].toLowerCase();
      const sameClass = (/[a-z]/.test(a) && /[a-z]/.test(b)) || (/[0-9]/.test(a) && /[0-9]/.test(b));
      if (!sameClass) return 0;
      const d = b.charCodeAt(0) - a.charCodeAt(0);
      return d === 1 || d === -1 ? d : 0;
    };
    let i = 0;
    while (i < chars.length - 1) {
      const step = stepAt(i);
      if (step === 0) { i += 1; continue; }
      let j = i + 1;
      while (j < chars.length - 1 && stepAt(j) === step) j += 1;
      if (j - i + 1 >= 3) {
        const text = chars.slice(i, j + 1).join('');
        push('sequence', `${step > 0 ? 'Ascending' : 'Descending'} run "${text}"`, text);
      }
      i = j;
    }

    // Four or more neighbouring keys on a keyboard row, either direction
    for (const row of KEYBOARD_ROWS) {
      const backwards = row.split('').reverse().join('');
      for (const src of [row, backwards]) {
        for (let size = Math.min(src.length, 8); size >= 4; size -= 1) {
          let found = false;
          for (let start = 0; start + size <= src.length; start += 1) {
            const slice = src.slice(start, start + size);
            if (lower.includes(slice)) {
              push('keyboard', `Keyboard row "${slice}"`, slice);
              found = true;
              break;
            }
          }
          if (found) break;
        }
      }
    }

    // Dictionary words, also with look-alike swaps undone (p@ssw0rd)
    const decoded = Array.from(lower).map((c) => LOOKALIKES[c] || c).join('');
    for (const word of COMMON_WORDS) {
      if (lower.includes(word) || decoded.includes(word)) {
        push('common', `Well-known word "${word}"`, word);
      }
    }

    // Year-like numbers 1960-2039
    const yearRe = /(?:19[6-9]\d|20[0-3]\d)/g;
    while ((m = yearRe.exec(pwd)) !== null) {
      push('year', `Year "${m[0]}"`, m[0]);
    }

    return hits;
  }

  /** Bits that remain once guessable structure is accounted for. */
  effectiveEntropyBits(pwd) {
    const raw = this.computeEntropyBits(pwd);
    if (raw === 0) return 0;
    let penalty = 0;
    let hasWord = false;
    for (const p of this.detectWeakPatterns(pwd)) {
      penalty += PATTERN_PENALTY[p.kind] || 0;
      if (p.kind === 'common') hasWord = true;
    }
    let bits = Math.max(0, raw - penalty);
    if (hasWord) bits = Math.min(bits, 28);
    return roundTenth(bits);
  }

  /** 0 (exposed) to 4 (vault-grade), or -1 for an empty password. */
  tierForBits(bits, empty = false) {
    if (empty) return -1;
    for (let t = 0; t < TIER_LIMITS.length; t += 1) {
      if (bits < TIER_LIMITS[t]) return t;
    }
    return TIER_LIMITS.length;
  }

  /**
   * Average-case offline crack time: half the keyspace at the attacker's rate.
   * @param {number} bits
   * @param {string|number} [scenarioOrRate] scenario id or guesses per second
   */
  estimateCrackTime(bits, scenarioOrRate) {
    const safe = Number.isFinite(bits) && bits > 0 ? bits : 0;
    let rate;
    if (typeof scenarioOrRate === 'number' && scenarioOrRate > 0) rate = scenarioOrRate;
    else rate = (ATTACK_SCENARIOS[scenarioOrRate || this.scenario] || ATTACK_SCENARIOS[DEFAULT_SCENARIO]).guessesPerSecond;
    const seconds = safe === 0 ? 0 : Math.pow(2, safe - 1) / rate;
    return { bits: safe, seconds, label: formatDuration(seconds), guessesPerSecond: rate };
  }

  /** Requirements list shown under the field. */
  checklist(pwd) {
    const s = typeof pwd === 'string' ? pwd : '';
    const len = codePoints(s).length;
    const patterns = this.detectWeakPatterns(s);
    return [
      { id: 'length', label: `${MIN_LENGTH}+ characters`, met: len >= MIN_LENGTH },
      { id: 'lower', label: 'Lowercase letter', met: /\p{Ll}/u.test(s) },
      { id: 'upper', label: 'Uppercase letter', met: /\p{Lu}/u.test(s) },
      { id: 'digit', label: 'Digit', met: /[0-9]/.test(s) },
      { id: 'symbol', label: 'Symbol (for example % or _)', met: /[^\p{L}\p{N}]/u.test(s) },
      { id: 'pattern', label: 'Free of guessable patterns', met: len > 0 && patterns.length === 0 }
    ];
  }

  /** All numbers the UI needs for one password. */
  analyze(pwd, scenario) {
    const s = typeof pwd === 'string' ? pwd : '';
    const empty = s.length === 0;
    const patterns = this.detectWeakPatterns(s);
    const bits = this.effectiveEntropyBits(s);
    const tier = this.tierForBits(bits, empty);
    return {
      empty,
      length: codePoints(s).length,
      rawBits: this.computeEntropyBits(s),
      bits,
      tier,
      tierLabel: empty ? 'Awaiting input' : TIER_LABELS[tier],
      segments: tier + 1,
      patterns,
      checklist: this.checklist(s),
      crack: this.estimateCrackTime(bits, scenario)
    };
  }
}

const UNITS = [
  { name: 'second', size: 1 },
  { name: 'minute', size: 60 },
  { name: 'hour', size: 3600 },
  { name: 'day', size: 86400 },
  { name: 'month', size: 2629800 },
  { name: 'year', size: 31557600 }
];

/** Readable duration for a number of seconds. */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds >= 31557600 * 1e12) return 'over a trillion years';
  if (seconds <= 0) return 'instantly';
  if (seconds < 1) return 'under a second';
  const years = seconds / 31557600;
  if (years >= 1e9) return count(Math.floor(years / 1e9), 'billion year');
  if (years >= 1e6) return count(Math.floor(years / 1e6), 'million year');
  if (years >= 1e3) return count(Math.floor(years / 1e3), 'thousand year');
  let unit = UNITS[0];
  for (const u of UNITS) {
    if (seconds >= u.size) unit = u;
  }
  return count(Math.floor(seconds / unit.size), unit.name);
}

/** Sentence for the polite live region. */
export function describeResult(result) {
  if (result.empty) return 'Enter a password to measure its entropy.';
  const warn = result.patterns.length ? ` ${count(result.patterns.length, 'guessable pattern')} detected.` : '';
  return `${result.tierLabel}. Roughly ${Math.round(result.bits)} bits of entropy. Offline crack time: ${result.crack.label}.${warn}`;
}

function describeRate(rate) {
  if (rate >= 1e12) return `${rate / 1e12} trillion guesses per second`;
  if (rate >= 1e9) return `${rate / 1e9} billion guesses per second`;
  if (rate >= 1e6) return `${rate / 1e6} million guesses per second`;
  if (rate >= 1e3) return `${rate / 1e3} thousand guesses per second`;
  return `${rate} guesses per second`;
}

/* ------------------------------------------------------------------ */
/* Browser binding                                                      */
/* ------------------------------------------------------------------ */

export function mountPasswordMeter(root, doc = document) {
  const meter = new NonprofitImpactPasswordMeter();
  const ref = (name) => root.querySelector(`[data-ref="${name}"]`);
  const input = ref('input');
  const toggle = ref('toggle');
  const bar = ref('bar');
  const segs = Array.from(root.querySelectorAll('[data-seg]'));
  const badge = ref('bits');
  const tierEl = ref('tier');
  const crackEl = ref('crack');
  const crackNote = ref('crack-note');
  const list = ref('checklist');
  const warnBox = ref('warnings');
  const warnList = ref('warning-list');
  const status = ref('status');
  const radios = Array.from(root.querySelectorAll('input[name="hash"]'));
  const samples = Array.from(root.querySelectorAll('[data-sample]'));

  let lastSpoken = '';
  let speakTimer = null;

  function speak(text) {
    if (text === lastSpoken) return;
    lastSpoken = text;
    if (speakTimer) clearTimeout(speakTimer);
    speakTimer = setTimeout(() => { status.textContent = text; speakTimer = null; }, 400);
  }

  function render() {
    const r = meter.analyze(input.value);
    root.dataset.tier = String(r.tier);
    segs.forEach((seg, i) => seg.classList.toggle('is-on', i < r.segments));
    bar.setAttribute('aria-valuenow', String(r.segments));
    bar.setAttribute('aria-valuetext', r.empty ? 'No password entered' : `${r.tierLabel}, level ${r.segments} of 5`);
    badge.textContent = r.empty ? '0 bits' : `${Math.round(r.bits)} bits`;
    badge.title = r.empty ? '' : `${r.rawBits} bits raw, before pattern penalties`;
    tierEl.textContent = r.tierLabel;
    crackEl.textContent = r.empty ? 'Nothing to crack yet' : r.crack.label;
    crackNote.textContent = r.empty
      ? 'Average time to recover it from a stolen donor database.'
      : `Average time to recover it from a stolen database hashed with ${ATTACK_SCENARIOS[meter.scenario].label}, ${describeRate(r.crack.guessesPerSecond)}.`;

    Array.from(list.children).forEach((li, i) => {
      const item = r.checklist[i];
      li.classList.toggle('is-met', item.met);
      li.setAttribute('data-met', item.met ? 'true' : 'false');
      li.querySelector('.sr-state').textContent = item.met ? 'Done: ' : 'Missing: ';
    });

    warnList.textContent = '';
    for (const p of r.patterns) {
      const li = doc.createElement('li');
      li.textContent = p.label;
      warnList.appendChild(li);
    }
    warnBox.hidden = r.patterns.length === 0;

    speak(describeResult(r));
  }

  toggle.addEventListener('click', () => {
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', reveal ? 'true' : 'false');
    toggle.setAttribute('aria-label', reveal ? 'Hide password' : 'Reveal password');
    toggle.textContent = reveal ? 'Hide' : 'Reveal';
  });
  input.addEventListener('input', render);
  radios.forEach((radio) => radio.addEventListener('change', () => {
    if (radio.checked) { meter.setScenario(radio.value); render(); }
  }));
  samples.forEach((btn) => btn.addEventListener('click', () => {
    input.value = btn.getAttribute('data-sample');
    input.focus();
    render();
  }));

  render();
  return { meter, render };
}

if (typeof document !== 'undefined') {
  const boot = () => {
    const root = document.querySelector('[data-password-meter]');
    if (root) mountPasswordMeter(root, document);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}

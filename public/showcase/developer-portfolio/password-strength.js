/**
 * Developer Portfolio - admin and SSH passphrase strength meter
 *
 * Pure engine (no DOM) plus a small browser binding at the bottom. The engine
 * estimates entropy in bits, spots predictable patterns and turns the result
 * into an offline brute-force crack time for a leaked credential dump (CMS admin hashes or a stolen SSH key file).
 */

export const TIER_LABELS = ['Very weak', 'Weak', 'Fair', 'Strong', 'Excellent'];

// Upper bounds (exclusive) of effective entropy in bits for tiers 0..3; anything above is tier 4.
export const TIER_LIMITS = [28, 36, 60, 80];

// Offline guessing speed of an attacker who holds the leaked password hashes.
export const ATTACK_SCENARIOS = {
  argon2id: { id: 'argon2id', label: 'Argon2id, 64 MiB memory cost', guessesPerSecond: 1e3 },
  sha256: { id: 'sha256', label: 'Salted SHA-256 on one GPU rig', guessesPerSecond: 1e10 },
  sha1: { id: 'sha1', label: 'Unsalted SHA-1 on a GPU cluster', guessesPerSecond: 1e11 }
};
export const DEFAULT_SCENARIO = 'sha256';

export const MIN_LENGTH = 14;

const COMMON_WORDS = [
  'password', 'passw0rd', 'letmein', 'welcome', 'admin', 'login', 'iloveyou', 'monkey',
  'dragon', 'football', 'baseball', 'master', 'sunshine', 'princess', 'shadow', 'trustno1',
  'qwerty', 'abc123', 'github', 'gitlab', 'localhost', 'sudo', 'root', 'docker', 'kubernetes',
  'devops', 'portfolio', 'developer', 'coder', 'hacker', 'javascript', 'opensource'
];

const KEYBOARD_RUNS = [
  'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890', 'qazwsx', '1qaz2wsx', '!@#$%^&*()'
];

const LEET_MAP = { '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '|': 'l' };

// How many bits each kind of predictable pattern takes off the raw estimate.
const PATTERN_PENALTY = { common: 18, keyboard: 12, sequence: 10, repeat: 8, block: 8, year: 4 };

/** Split into code points so emoji and accented letters count once. */
function toChars(pwd) {
  return Array.from(typeof pwd === 'string' ? pwd : '');
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export class DeveloperPortfolioPasswordMeter {
  /**
   * @param {{scenario?: string}} [options]
   */
  constructor(options = {}) {
    this.scenario = ATTACK_SCENARIOS[options.scenario] ? options.scenario : DEFAULT_SCENARIO;
  }

  setScenario(id) {
    if (!ATTACK_SCENARIOS[id]) return false;
    this.scenario = id;
    return true;
  }

  /** Size of the alphabet an attacker would need to cover for this password. */
  charsetSize(pwd) {
    const chars = toChars(pwd);
    let pool = 0;
    if (chars.some((c) => c >= 'a' && c <= 'z')) pool += 26;
    if (chars.some((c) => c >= 'A' && c <= 'Z')) pool += 26;
    if (chars.some((c) => c >= '0' && c <= '9')) pool += 10;
    if (chars.some((c) => c.codePointAt(0) < 128 && !/[a-zA-Z0-9]/.test(c))) pool += 33;
    if (chars.some((c) => c.codePointAt(0) >= 128)) pool += 100;
    return pool;
  }

  /** length * log2(alphabet size): what a brute force over the alphabet costs. */
  charsetEntropyBits(pwd) {
    const len = toChars(pwd).length;
    const pool = this.charsetSize(pwd);
    if (len === 0 || pool === 0) return 0;
    return len * Math.log2(pool);
  }

  /** Empirical Shannon entropy per character, times the length. Repeats cost nothing. */
  shannonEntropyBits(pwd) {
    const chars = toChars(pwd);
    if (chars.length === 0) return 0;
    const counts = new Map();
    for (const c of chars) counts.set(c, (counts.get(c) || 0) + 1);
    let h = 0;
    for (const n of counts.values()) {
      const p = n / chars.length;
      h -= p * Math.log2(p);
    }
    return h * chars.length;
  }

  /**
   * Raw entropy estimate in bits: the smaller of the charset and Shannon figures,
   * so neither a long run of one character nor a tiny alphabet is over-rewarded.
   */
  computeEntropyBits(pwd) {
    if (typeof pwd !== 'string' || pwd.length === 0) return 0;
    const bits = Math.min(this.charsetEntropyBits(pwd), this.shannonEntropyBits(pwd));
    return round1(bits);
  }

  /**
   * Predictable structure, each as {id, kind, label, match}. Empty array for a clean password.
   */
  detectWeakPatterns(pwd) {
    if (typeof pwd !== 'string' || pwd.length === 0) return [];
    const found = [];
    const seen = new Set();
    const add = (kind, label, match) => {
      const key = `${kind}:${match.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ id: key, kind, label, match });
    };
    const chars = toChars(pwd);
    const lower = pwd.toLowerCase();

    // Repeated characters: aaa, 111
    const repeat = /(.)\1{2,}/gsu;
    let m;
    while ((m = repeat.exec(pwd)) !== null) {
      add('repeat', `Repeated character "${m[1]}" ${m[0].length} times`, m[0]);
    }

    // Repeated block: abab, abcabc, 1212
    const block = /(.{2,4}?)\1+/gsu;
    while ((m = block.exec(pwd)) !== null) {
      const unit = m[1];
      if (new Set(Array.from(unit)).size > 1) add('block', `Repeated block "${unit}"`, m[0]);
    }

    // Ascending or descending runs of three or more letters/digits: abc, 789, cba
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
        add('sequence', `${step > 0 ? 'Ascending' : 'Descending'} sequence "${text}"`, text);
      }
      i = j;
    }

    // Keyboard rows, forwards or backwards, three or more keys
    for (const row of KEYBOARD_RUNS) {
      const rev = row.split('').reverse().join('');
      for (const src of [row, rev]) {
        for (let size = Math.min(src.length, 8); size >= 4; size -= 1) {
          let hit = false;
          for (let start = 0; start + size <= src.length; start += 1) {
            const slice = src.slice(start, start + size);
            if (lower.includes(slice)) {
              add('keyboard', `Keyboard run "${slice}"`, slice);
              hit = true;
              break;
            }
          }
          if (hit) break;
        }
      }
    }

    // Common words, also after undoing look-alike substitutions (p@ssw0rd)
    const plain = lower;
    const leet = Array.from(lower).map((c) => LEET_MAP[c] || c).join('');
    for (const word of COMMON_WORDS) {
      if (plain.includes(word) || leet.includes(word)) {
        add('common', `Common word or password "${word}"`, word);
      }
    }

    // Birth-year style numbers: 1960-2039
    const year = /(?:19[6-9]\d|20[0-3]\d)/g;
    while ((m = year.exec(pwd)) !== null) {
      add('year', `Year-like number "${m[0]}"`, m[0]);
    }

    return found;
  }

  /** Bits left after predictable patterns are taken into account. */
  effectiveEntropyBits(pwd) {
    const raw = this.computeEntropyBits(pwd);
    if (raw === 0) return 0;
    const patterns = this.detectWeakPatterns(pwd);
    let penalty = 0;
    let common = false;
    for (const p of patterns) {
      penalty += PATTERN_PENALTY[p.kind] || 0;
      if (p.kind === 'common') common = true;
    }
    let bits = Math.max(0, raw - penalty);
    if (common) bits = Math.min(bits, 25);
    return round1(bits);
  }

  /** 0 (very weak) to 4 (excellent), or -1 for an empty password. */
  tierForBits(bits, empty = false) {
    if (empty) return -1;
    for (let i = 0; i < TIER_LIMITS.length; i += 1) {
      if (bits < TIER_LIMITS[i]) return i;
    }
    return TIER_LIMITS.length;
  }

  /**
   * Average-case offline crack time (half the keyspace) for the chosen attacker.
   * @param {number} bits entropy in bits
   * @param {string|number} [scenarioOrRate] scenario id or guesses per second
   * @returns {{bits:number, seconds:number, label:string, guessesPerSecond:number}}
   */
  estimateCrackTime(bits, scenarioOrRate) {
    const safeBits = Number.isFinite(bits) && bits > 0 ? bits : 0;
    let rate;
    if (typeof scenarioOrRate === 'number' && scenarioOrRate > 0) rate = scenarioOrRate;
    else rate = ATTACK_SCENARIOS[scenarioOrRate || this.scenario]?.guessesPerSecond ?? ATTACK_SCENARIOS[DEFAULT_SCENARIO].guessesPerSecond;
    const seconds = safeBits === 0 ? 0 : Math.pow(2, safeBits - 1) / rate;
    return { bits: safeBits, seconds, label: formatDuration(seconds), guessesPerSecond: rate };
  }

  /** Checklist shown under the input. */
  checklist(pwd) {
    const s = typeof pwd === 'string' ? pwd : '';
    const chars = toChars(s);
    const patterns = this.detectWeakPatterns(s);
    return [
      { id: 'length', label: `At least ${MIN_LENGTH} characters`, met: chars.length >= MIN_LENGTH },
      { id: 'lower', label: 'A lowercase letter', met: /\p{Ll}/u.test(s) },
      { id: 'upper', label: 'An uppercase letter', met: /\p{Lu}/u.test(s) },
      { id: 'digit', label: 'A number', met: /[0-9]/.test(s) },
      { id: 'symbol', label: 'A symbol such as ! or #', met: /[^\p{L}\p{N}]/u.test(s) },
      { id: 'pattern', label: 'No predictable patterns', met: chars.length > 0 && patterns.length === 0 }
    ];
  }

  /** Everything the UI needs for one passphrase. */
  analyze(pwd, scenario) {
    const s = typeof pwd === 'string' ? pwd : '';
    const empty = s.length === 0;
    const rawBits = this.computeEntropyBits(s);
    const patterns = this.detectWeakPatterns(s);
    const bits = this.effectiveEntropyBits(s);
    const tier = this.tierForBits(bits, empty);
    const crack = this.estimateCrackTime(bits, scenario);
    return {
      empty,
      length: toChars(s).length,
      rawBits,
      bits,
      tier,
      tierLabel: empty ? 'Nothing typed yet' : TIER_LABELS[tier],
      segments: tier + 1,
      patterns,
      checklist: this.checklist(s),
      crack
    };
  }
}

const DURATION_UNITS = [
  { name: 'second', size: 1 },
  { name: 'minute', size: 60 },
  { name: 'hour', size: 3600 },
  { name: 'day', size: 86400 },
  { name: 'month', size: 2629800 },
  { name: 'year', size: 31557600 }
];

/** Human readable duration. */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds >= 31557600 * 1e12) return 'more than a trillion years';
  if (seconds <= 0) return 'instantly';
  if (seconds < 1) return 'less than a second';
  const years = seconds / 31557600;
  if (years >= 1e9) return `${plural(Math.floor(years / 1e9), 'billion year')}`;
  if (years >= 1e6) return `${plural(Math.floor(years / 1e6), 'million year')}`;
  if (years >= 1e3) return `${plural(Math.floor(years / 1e3), 'thousand year')}`;
  let unit = DURATION_UNITS[0];
  for (const u of DURATION_UNITS) {
    if (seconds >= u.size) unit = u;
  }
  return plural(Math.floor(seconds / unit.size), unit.name);
}

/** Text for the polite live region; only changes when the tier or the verdict changes. */
export function describeResult(result) {
  if (result.empty) return 'Type a passphrase to see how long it would hold out.';
  const warn = result.patterns.length
    ? ` ${plural(result.patterns.length, 'predictable pattern')} found.`
    : '';
  return `${result.tierLabel}. About ${Math.round(result.bits)} bits. Cracked in ${result.crack.label}.${warn}`;
}

/* ------------------------------------------------------------------ */
/* Browser binding                                                      */
/* ------------------------------------------------------------------ */

export function mountPasswordMeter(root, doc = document) {
  const meter = new DeveloperPortfolioPasswordMeter();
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
  const scenarios = Array.from(root.querySelectorAll('input[name="attack"]'));
  const samples = Array.from(root.querySelectorAll('[data-sample]'));

  let lastAnnounced = '';
  let announceTimer = null;

  function announce(text) {
    if (text === lastAnnounced) return;
    lastAnnounced = text;
    if (announceTimer) clearTimeout(announceTimer);
    announceTimer = setTimeout(() => { status.textContent = text; announceTimer = null; }, 350);
  }

  function render() {
    const r = meter.analyze(input.value);
    root.dataset.tier = String(r.tier);
    segs.forEach((seg, i) => seg.classList.toggle('is-on', i < r.segments));
    bar.setAttribute('aria-valuenow', String(r.segments));
    bar.setAttribute('aria-valuetext', r.empty ? 'No password yet' : `${r.tierLabel}, ${r.segments} of 5`);
    badge.textContent = r.empty ? '0 bits' : `${Math.round(r.bits)} bits`;
    badge.title = r.empty ? '' : `Raw estimate ${r.rawBits} bits before pattern penalties`;
    tierEl.textContent = r.tierLabel;
    crackEl.textContent = r.empty ? 'Nothing to crack yet' : r.crack.label;
    crackNote.textContent = r.empty
      ? 'Average time to guess it from a leaked hash.'
      : `Average time to guess it from a leaked hash, ${ATTACK_SCENARIOS[meter.scenario].label} at ${formatRate(r.crack.guessesPerSecond)}.`;

    Array.from(list.children).forEach((li, i) => {
      const item = r.checklist[i];
      li.classList.toggle('is-met', item.met);
      li.setAttribute('data-met', item.met ? 'true' : 'false');
      li.querySelector('.sr-state').textContent = item.met ? 'Met: ' : 'Not met: ';
    });

    warnList.textContent = '';
    for (const p of r.patterns) {
      const li = doc.createElement('li');
      li.textContent = p.label;
      warnList.appendChild(li);
    }
    warnBox.hidden = r.patterns.length === 0;

    announce(describeResult(r));
  }

  toggle.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', show ? 'true' : 'false');
    toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    toggle.textContent = show ? 'Hide' : 'Show';
  });
  input.addEventListener('input', render);
  scenarios.forEach((radio) => radio.addEventListener('change', () => {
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

function formatRate(rate) {
  if (rate >= 1e12) return `${rate / 1e12} trillion guesses per second`;
  if (rate >= 1e9) return `${rate / 1e9} billion guesses per second`;
  if (rate >= 1e6) return `${rate / 1e6} million guesses per second`;
  if (rate >= 1e3) return `${rate / 1e3} thousand guesses per second`;
  return `${rate} guesses per second`;
}

if (typeof document !== 'undefined') {
  const boot = () => {
    const root = document.querySelector('[data-password-meter]');
    if (root) mountPasswordMeter(root, document);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}

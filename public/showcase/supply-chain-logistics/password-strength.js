const TIER_LABELS = ['Empty', 'Critical', 'Weak', 'Fair', 'Strong', 'Very Strong'];

export class SupplyChainLogisticsPasswordMeter {
  computeEntropyBits(pwd = '') {
    if (!pwd) return 0;
    let pool = 0;
    if (/[a-z]/.test(pwd)) pool += 26;
    if (/[A-Z]/.test(pwd)) pool += 26;
    if (/[0-9]/.test(pwd)) pool += 10;
    if (/[^a-zA-Z0-9]/.test(pwd)) pool += 32;
    return pool === 0 ? 0 : Math.round(pwd.length * Math.log2(pool) * 10) / 10;
  }

  detectWeakPatterns(pwd = '') {
    const warnings = [];
    if (/(.)\1{2,}/.test(pwd)) warnings.push('Repeated characters detected');
    if (/1234|2345|3456|abcd|qwerty|password|admin/i.test(pwd)) {
      warnings.push('Common keyboard or dictionary sequence');
    }
    if (pwd.length > 0 && pwd.length < 10) {
      warnings.push('Shorter than recommended 10+ characters');
    }
    return warnings;
  }

  estimateCrackTime(bits) {
    if (bits <= 0) return 'Instant';
    const guessesPerSec = 1e10;
    const seconds = Math.pow(2, bits) / guessesPerSec;
    if (seconds < 1) return 'Instant';
    if (seconds < 60) return `${seconds.toFixed(1)}s`;
    if (seconds < 3600) return `${(seconds / 60).toFixed(1)}m`;
    if (seconds < 86400) return `${(seconds / 3600).toFixed(1)}h`;
    if (seconds < 31536000) return `${(seconds / 86400).toFixed(1)}d`;
    const years = seconds / 31536000;
    if (years > 1e6) return `${(years / 1e6).toFixed(1)}M years`;
    return `${years.toFixed(1)} years`;
  }

  evaluateCriteria(pwd = '') {
    return [
      { label: 'At least 12 characters', met: pwd.length >= 12 },
      { label: 'Lowercase letter (a–z)', met: /[a-z]/.test(pwd) },
      { label: 'Uppercase letter (A–Z)', met: /[A-Z]/.test(pwd) },
      { label: 'Numeric digit (0–9)', met: /[0-9]/.test(pwd) },
      { label: 'Special symbol (!@#...)', met: /[^a-zA-Z0-9]/.test(pwd) },
    ];
  }
}

if (typeof document !== 'undefined') {
  const meter = new SupplyChainLogisticsPasswordMeter();
  const inEl = document.getElementById('pwd-in');
  const toggleBtn = document.getElementById('toggle-pwd');
  const barEl = document.getElementById('str-bar');
  const badgeEl = document.getElementById('entropy-badge');
  const tierEl = document.getElementById('tier-out');
  const bitsEl = document.getElementById('bits-out');
  const crackEl = document.getElementById('crack-out');
  const criteriaEl = document.getElementById('criteria-list');
  const warningsEl = document.getElementById('warnings-box');

  const render = () => {
    const pwd = inEl.value;
    const bits = meter.computeEntropyBits(pwd);
    const tier = pwd ? Math.min(5, Math.max(1, Math.ceil(bits / 20))) : 0;

    barEl.dataset.tier = String(tier);
    barEl.setAttribute('aria-valuenow', String(tier));
    barEl.replaceChildren(
      ...Array.from({ length: 5 }, (_, idx) => {
        const seg = document.createElement('div');
        seg.className = idx < tier ? 'strength-seg on' : 'strength-seg';
        return seg;
      })
    );

    badgeEl.textContent = `${bits} bits`;
    tierEl.textContent = TIER_LABELS[tier];
    bitsEl.textContent = `${bits} bits`;
    crackEl.textContent = meter.estimateCrackTime(bits);

    criteriaEl.replaceChildren(
      ...meter.evaluateCriteria(pwd).map((item) => {
        const li = document.createElement('li');
        li.className = item.met ? 'criteria-item met' : 'criteria-item';
        li.textContent = `${item.met ? '✓' : '○'} ${item.label}`;
        return li;
      })
    );

    const warnings = meter.detectWeakPatterns(pwd);
    if (warnings.length > 0) {
      warningsEl.hidden = false;
      warningsEl.textContent = `Warnings: ${warnings.join(' · ')}`;
    } else {
      warningsEl.hidden = true;
      warningsEl.textContent = '';
    }
  };

  toggleBtn.addEventListener('click', () => {
    const show = inEl.type === 'password';
    inEl.type = show ? 'text' : 'password';
    toggleBtn.textContent = show ? 'Hide' : 'Show';
    toggleBtn.setAttribute('aria-pressed', String(show));
  });

  inEl.addEventListener('input', render);
  render();
}

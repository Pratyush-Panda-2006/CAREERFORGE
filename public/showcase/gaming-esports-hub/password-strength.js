const COMMON_PASSWORDS = new Set([
  'password', '123456', '12345678', 'qwerty', 'admin', 'letmein', 'welcome', 'iloveyou', 'abc123',
]);

export class GamingEsportsHubPasswordMeter {
  computeEntropyBits(pwd) {
    const s = String(pwd ?? '');
    if (!s) return 0;
    let pool = 0;
    if (/[a-z]/.test(s)) pool += 26;
    if (/[A-Z]/.test(s)) pool += 26;
    if (/\d/.test(s)) pool += 10;
    if (/[^a-zA-Z0-9]/.test(s)) pool += 32;
    if (pool === 0) return 0;
    return Number((s.length * Math.log2(pool)).toFixed(2));
  }

  detectWeakPatterns(pwd) {
    const s = String(pwd ?? '');
    const warnings = [];
    if (!s) return warnings;
    if (COMMON_PASSWORDS.has(s.toLowerCase())) {
      warnings.push('Matches a commonly breached password');
    }
    if (/(.)\1{2,}/.test(s)) {
      warnings.push('Contains 3 or more repeated consecutive characters');
    }
    if (/(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|qwer|asdf|zxcv)/i.test(s)) {
      warnings.push('Contains a predictable keyboard or sequential pattern');
    }
    if (s.length < 8) {
      warnings.push('Password is shorter than 8 characters');
    }
    return warnings;
  }

  estimateCrackTime(bits) {
    const b = Math.max(0, Number(bits) || 0);
    if (b === 0) return 'Instant';
    // Assume 1e10 guesses/sec offline GPU attack
    const seconds = Math.pow(2, b) / 1e10;
    if (seconds < 1) return 'Less than 1 second';
    if (seconds < 60) return `${Math.round(seconds)} seconds`;
    if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
    if (seconds < 86400) return `${Math.round(seconds / 3600)} hours`;
    if (seconds < 31536000) return `${Math.round(seconds / 86400)} days`;
    const years = seconds / 31536000;
    if (years > 1e9) return 'Centuries+';
    return `${years >= 100 ? Math.round(years).toLocaleString() : years.toFixed(1)} years`;
  }

  evaluate(pwd) {
    const s = String(pwd ?? '');
    const bits = this.computeEntropyBits(s);
    const warnings = this.detectWeakPatterns(s);
    let tier = 0;
    if (s.length > 0) {
      if (bits < 28) tier = 1;
      else if (bits < 45) tier = 2;
      else if (bits < 60) tier = 3;
      else if (bits < 80) tier = 4;
      else tier = 5;
      if (warnings.length > 0 && tier > 2) tier -= 1;
    }
    const labels = ['Empty', 'Very Weak', 'Weak', 'Fair', 'Strong', 'Very Strong'];
    const criteria = [
      { label: 'At least 12 characters', met: s.length >= 12 },
      { label: 'Contains lowercase letter', met: /[a-z]/.test(s) },
      { label: 'Contains uppercase letter', met: /[A-Z]/.test(s) },
      { label: 'Contains number', met: /\d/.test(s) },
      { label: 'Contains symbol', met: /[^a-zA-Z0-9]/.test(s) },
    ];
    return {
      bits,
      tier,
      label: labels[tier],
      crackTime: this.estimateCrackTime(bits),
      warnings,
      criteria,
    };
  }
}

if (typeof document !== 'undefined') {
  const meter = new GamingEsportsHubPasswordMeter();
  const pwdInput = document.getElementById('pwdInput');
  const toggleVisBtn = document.getElementById('toggleVisBtn');
  const segs = Array.from(document.querySelectorAll('.meter-bar .seg'));
  const meterBar = document.querySelector('.meter-bar');
  const strengthLabel = document.getElementById('strengthLabel');
  const entropyBadge = document.getElementById('entropyBadge');
  const crackTimeVal = document.getElementById('crackTimeVal');
  const criteriaList = document.getElementById('criteriaList');
  const warningList = document.getElementById('warningList');

  const render = () => {
    const res = meter.evaluate(pwdInput.value);
    meterBar?.setAttribute('aria-valuenow', String(res.tier));
    segs.forEach((seg, idx) => {
      seg.className = 'seg';
      if (idx < res.tier) seg.classList.add(`t${res.tier}`);
    });
    strengthLabel.textContent = res.label;
    entropyBadge.textContent = `${res.bits.toFixed(1)} bits`;
    crackTimeVal.textContent = `Est. crack time: ${res.crackTime}`;

    const cFrag = document.createDocumentFragment();
    res.criteria.forEach((c) => {
      const li = document.createElement('li');
      li.className = c.met ? 'met' : 'unmet';
      li.textContent = `${c.met ? '✓' : '○'} ${c.label}`;
      cFrag.appendChild(li);
    });
    criteriaList.replaceChildren(cFrag);

    const wFrag = document.createDocumentFragment();
    if (res.warnings.length === 0) {
      const li = document.createElement('li');
      li.className = 'ok';
      li.textContent = pwdInput.value ? 'No common weak patterns detected.' : 'Start typing to inspect patterns.';
      wFrag.appendChild(li);
    } else {
      res.warnings.forEach((w) => {
        const li = document.createElement('li');
        li.textContent = w;
        wFrag.appendChild(li);
      });
    }
    warningList.replaceChildren(wFrag);
  };

  toggleVisBtn?.addEventListener('click', () => {
    const isHidden = pwdInput.type === 'password';
    pwdInput.type = isHidden ? 'text' : 'password';
    toggleVisBtn.textContent = isHidden ? 'Hide' : 'Show';
  });

  pwdInput?.addEventListener('input', render);
  render();
}

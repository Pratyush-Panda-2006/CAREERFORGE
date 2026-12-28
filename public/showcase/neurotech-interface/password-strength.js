export class NeurotechInterfacePasswordMeter {
  computeEntropyBits(pwd = '') {
    if (!pwd) return 0; let pool = 0;
    if (/[a-z]/.test(pwd)) pool += 26;
    if (/[A-Z]/.test(pwd)) pool += 26;
    if (/[0-9]/.test(pwd)) pool += 10;
    if (/[^a-zA-Z0-9]/.test(pwd)) pool += 32;
    return pool === 0 ? 0 : Math.round(pwd.length * Math.log2(pool) * 10) / 10;
  }
  detectWeakPatterns(pwd = '') {
    const warnings = [];
    if (/(.)\1{2,}/.test(pwd)) warnings.push('Repeated characters');
    if (/1234|abcd|qwerty|password/i.test(pwd)) warnings.push('Common sequence');
    return warnings;
  }
  estimateCrackTime(bits) {
    const guessesPerSec = 1e10; const seconds = Math.pow(2, bits) / guessesPerSec;
    if (seconds < 60) return `${seconds.toFixed(1)}s`;
    if (seconds < 3600) return `${(seconds / 60).toFixed(1)}m`;
    if (seconds < 86400) return `${(seconds / 3600).toFixed(1)}h`;
    return `${(seconds / 31536000).toFixed(1)}y`;
  }
}
if (typeof document !== 'undefined') {
  const meter = new NeurotechInterfacePasswordMeter(); const inEl = document.getElementById('pwd-in'); const bar = document.getElementById('str-bar'); const stats = document.getElementById('pwd-stats');
  const render = () => {
    const bits = meter.computeEntropyBits(inEl.value); const tier = Math.min(5, Math.max(1, Math.ceil(bits / 20)));
    bar.replaceChildren(...Array.from({ length: 5 }, (_, i) => {
      const seg = document.createElement('div');
      seg.className = `strength-seg ${i < tier ? 'on' : ''}`.trim();
      return seg;
    }));
    const warn = meter.detectWeakPatterns(inEl.value);
    stats.textContent = `Entropy: ${bits} bits · Est. Crack: ${meter.estimateCrackTime(bits)}${warn.length ? ` · Warnings: ${warn.join(', ')}` : ''}`;
  };
  document.getElementById('toggle-pwd').addEventListener('click', () => { inEl.type = inEl.type === 'password' ? 'text' : 'password'; });
  inEl.addEventListener('input', render); render();
}
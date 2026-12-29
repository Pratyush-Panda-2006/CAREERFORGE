export class AgritechPrecisionFarmingBadgeCounter {
  constructor(initialCount = 0, cap = 99) {
    this.count = Math.max(0, Math.floor(Number(initialCount) || 0));
    this.cap = Math.max(1, Math.floor(Number(cap) || 99));
  }
  setCount(n) {
    this.count = Math.max(0, Math.floor(Number(n) || 0));
    return this.count;
  }
  increment(step = 1) {
    return this.setCount(this.count + (Number(step) || 0));
  }
  formatBadge(count = this.count, cap = this.cap) {
    const safeCount = Math.max(0, Math.floor(Number(count) || 0));
    const safeCap = Math.max(1, Math.floor(Number(cap) || 99));
    if (safeCount === 0) return '';
    return safeCount > safeCap ? `${safeCap}+` : String(safeCount);
  }
  clear() {
    this.count = 0;
    return this.count;
  }
}

if (typeof document !== 'undefined') {
  const counter = new AgritechPrecisionFarmingBadgeCounter(3, 99);
  const pillEl = document.getElementById('unread-pill');
  const rawEl = document.getElementById('raw-count');
  const fmtEl = document.getElementById('formatted-count');
  const capEl = document.getElementById('cap-select');

  const render = (animate = false) => {
    const cap = Number(capEl.value) || 99;
    counter.cap = cap;
    const text = counter.formatBadge(counter.count, cap);
    rawEl.textContent = `Raw unread: ${counter.count}`;
    if (!text) {
      pillEl.hidden = true;
      pillEl.textContent = '0';
      fmtEl.textContent = 'Badge display: hidden';
      return;
    }
    pillEl.hidden = false;
    pillEl.textContent = text;
    fmtEl.textContent = `Badge display: ${text}`;
    if (animate) {
      pillEl.classList.remove('pulse');
      void pillEl.offsetWidth;
      pillEl.classList.add('pulse');
    }
  };

  document.getElementById('btn-inc-1').addEventListener('click', () => { counter.increment(1); render(true); });
  document.getElementById('btn-inc-10').addEventListener('click', () => { counter.increment(10); render(true); });
  document.getElementById('btn-dec-1').addEventListener('click', () => { counter.increment(-1); render(true); });
  document.getElementById('btn-clear').addEventListener('click', () => { counter.clear(); render(false); });
  capEl.addEventListener('change', () => render(true));
  render(false);
}

export class AgritechPrecisionFarmingBadgeCounter {
  constructor(initialCount = 0, cap = 99) {
    this.count = Math.max(0, Number(initialCount) || 0);
    this.cap = Math.max(1, Number(cap) || 99);
    this.listeners = new Set();
  }

  setCount(n) {
    this.count = Math.max(0, Math.floor(Number(n) || 0));
    this._notify();
    return this.count;
  }

  increment(step = 1) {
    return this.setCount(this.count + Number(step || 0));
  }

  formatBadge(count = this.count, cap = this.cap) {
    if (count <= 0) return '';
    return count > cap ? `${cap}+` : String(count);
  }

  clear() {
    return this.setCount(0);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _notify() {
    for (const fn of this.listeners) fn(this.count, this.formatBadge());
  }
}

if (typeof document !== 'undefined') {
  const counter = new AgritechPrecisionFarmingBadgeCounter(3, 99);
  const pill = document.getElementById('badge-pill');
  const capSel = document.getElementById('cap-select');

  function render() {
    const text = counter.formatBadge();
    if (!text) {
      pill.classList.add('is-hidden');
      pill.textContent = '0';
    } else {
      pill.classList.remove('is-hidden');
      pill.textContent = text;
    }
  }

  counter.onChange(render);
  document.getElementById('btn-inc')?.addEventListener('click', () => counter.increment(1));
  document.getElementById('btn-inc10')?.addEventListener('click', () => counter.increment(10));
  document.getElementById('btn-dec')?.addEventListener('click', () => counter.increment(-1));
  document.getElementById('btn-clear')?.addEventListener('click', () => counter.clear());
  capSel?.addEventListener('change', () => {
    counter.cap = Number(capSel.value);
    render();
  });
  render();
}

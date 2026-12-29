export class AgritechPrecisionFarmingBackGuard {
  constructor(stack = ['/showcase/agritech-precision-farming/index.html']) {
    this.stack = [...stack];
  }
  getHistoryDepth() {
    if (this.stack.length > 0) return this.stack.length;
    return typeof window !== 'undefined' && window.history ? window.history.length : 0;
  }
  canGoBack() {
    return this.stack.length > 1;
  }
  pushRoute(route) {
    this.stack.push(String(route));
    return this.getHistoryDepth();
  }
  navigateBack(fallbackUrl = '/showcase/agritech-precision-farming/index.html') {
    if (this.canGoBack()) {
      const from = this.stack.pop();
      const target = this.stack[this.stack.length - 1];
      return { usedFallback: false, from, target };
    }
    return { usedFallback: true, from: this.stack[0] || null, target: fallbackUrl };
  }
}

if (typeof document !== 'undefined') {
  const guard = new AgritechPrecisionFarmingBackGuard(['/showcase/agritech-precision-farming/index.html']);
  const stackEl = document.getElementById('stack-list');
  const statusEl = document.getElementById('nav-status');
  const badgeEl = document.getElementById('mode-badge');
  let step = 1;

  const render = () => {
    const canBack = guard.canGoBack();
    badgeEl.textContent = canBack ? `History Back (${guard.getHistoryDepth()})` : 'Fallback Ready';
    badgeEl.classList.toggle('active', canBack);
    stackEl.replaceChildren(...guard.stack.map((route, idx) => {
      const li = document.createElement('li');
      li.textContent = `#${idx + 1}  ${route}`;
      return li;
    }));
  };

  document.getElementById('push-route').addEventListener('click', () => {
    const next = `/showcase/agritech-precision-farming/index.html/view-${step++}`;
    guard.pushRoute(next);
    statusEl.textContent = `Pushed route: ${next}`;
    render();
  });

  document.getElementById('clear-stack').addEventListener('click', () => {
    guard.stack = [];
    statusEl.textContent = 'History stack cleared. Back button will use fallback route.';
    render();
  });

  document.getElementById('back-pill').addEventListener('click', () => {
    const res = guard.navigateBack('/showcase/agritech-precision-farming/index.html');
    statusEl.textContent = res.usedFallback
      ? `No prior history — navigated to fallback: ${res.target}`
      : `Navigated back from ${res.from} to ${res.target}`;
    render();
  });

  render();
}

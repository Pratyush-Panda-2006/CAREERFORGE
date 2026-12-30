export class AgritechPrecisionFarmingBackGuard {
  constructor(options = {}) {
    this.fallbackUrl = options.fallbackUrl || './index.html';
    this.simulatedStack = options.initialStack || [];
  }

  getHistoryDepth() {
    if (this.simulatedStack.length > 0) return this.simulatedStack.length;
    if (typeof window !== 'undefined' && window.history) return window.history.length;
    return 1;
  }

  canGoBack() {
    if (this.simulatedStack.length > 1) return true;
    if (typeof document !== 'undefined' && document.referrer) {
      try {
        return new URL(document.referrer).origin === window.location.origin;
      } catch {
        return false;
      }
    }
    return this.getHistoryDepth() > 1;
  }

  navigateBack(fallbackUrl = this.fallbackUrl) {
    if (this.simulatedStack.length > 1) {
      this.simulatedStack.pop();
      return { mode: 'history', destination: this.simulatedStack[this.simulatedStack.length - 1] };
    }
    if (this.canGoBack() && typeof window !== 'undefined' && window.history?.length > 1) {
      window.history.back();
      return { mode: 'history', destination: 'browser-back' };
    }
    return { mode: 'fallback', destination: fallbackUrl };
  }
}

if (typeof document !== 'undefined') {
  const guard = new AgritechPrecisionFarmingBackGuard({ initialStack: ['/home'], fallbackUrl: './index.html' });
  const badge = document.getElementById('status-badge');
  const log = document.getElementById('route-log');

  function render(lastResult) {
    badge.textContent = guard.canGoBack()
      ? `History Ready (depth: ${guard.getHistoryDepth()})`
      : 'Fallback Mode';
    if (lastResult) {
      log.textContent = `Navigated via ${lastResult.mode} → ${lastResult.destination}`;
    }
  }

  document.getElementById('btn-push')?.addEventListener('click', () => {
    guard.simulatedStack.push(`/view-${guard.simulatedStack.length + 1}`);
    render();
  });
  document.getElementById('btn-back')?.addEventListener('click', () => {
    render(guard.navigateBack('./index.html'));
  });
  render();
}

export class SupplyChainLogisticsSplitPane {
  constructor(storageKey = 'supply-chain-logistics-split-ratio') {
    this.ratio = 50;
    this.orientation = 'horizontal';
    this.storageKey = storageKey;
    this.loadLayoutState();
  }

  setRatio(percentage) {
    if (typeof percentage !== 'number' || Number.isNaN(percentage)) {
      return this.ratio;
    }
    this.ratio = Math.min(85, Math.max(15, Math.round(percentage)));
    this.saveLayoutState();
    return this.ratio;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.saveLayoutState();
    return this.orientation;
  }

  getRatio() {
    return this.ratio;
  }

  getOrientation() {
    return this.orientation;
  }

  saveLayoutState() {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify({
          ratio: this.ratio,
          orientation: this.orientation
        }));
      } catch {
        // quota
      }
    }
  }

  loadLayoutState() {
    if (typeof localStorage !== 'undefined') {
      try {
        const stored = localStorage.getItem(this.storageKey);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (typeof parsed.ratio === 'number') this.ratio = parsed.ratio;
          if (parsed.orientation) this.orientation = parsed.orientation;
        }
      } catch {
        // fallback
      }
    }
  }

  initDrag(handle, container, onUpdate) {
    if (!handle || !container) return;

    let dragging = false;

    const onPointerMove = (e) => {
      if (!dragging) return;
      const rect = container.getBoundingClientRect();
      let newRatio = 50;

      if (this.orientation === 'horizontal') {
        const x = e.clientX - rect.left;
        newRatio = (x / rect.width) * 100;
      } else {
        const y = e.clientY - rect.top;
        newRatio = (y / rect.height) * 100;
      }

      this.setRatio(newRatio);
      if (onUpdate) onUpdate(this.ratio, this.orientation);
    };

    const onPointerUp = () => {
      dragging = false;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = true;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
    });
  }
}

function mount() {
  const root = document.querySelector('[data-split-lab]');
  if (!root) return;

  const pane = new SupplyChainLogisticsSplitPane();
  const container = root.querySelector('#split-container');
  const handle = root.querySelector('#split-handle');
  const paneA = root.querySelector('#pane-a');
  const paneB = root.querySelector('#pane-b');
  const toggleBtn = root.querySelector('#btn-toggle-orient');
  const resetBtn = root.querySelector('#btn-reset-ratio');
  const ratioLabel = root.querySelector('#ratio-indicator');

  function updateDOM() {
    const ratio = pane.getRatio();
    const orient = pane.getOrientation();

    if (container) {
      container.className = `split-wrapper ${orient}`;
    }

    if (orient === 'horizontal') {
      if (paneA) paneA.style.width = `${ratio}%`;
      if (paneA) paneA.style.height = '100%';
      if (paneB) paneB.style.width = `${100 - ratio}%`;
      if (paneB) paneB.style.height = '100%';
    } else {
      if (paneA) paneA.style.height = `${ratio}%`;
      if (paneA) paneA.style.width = '100%';
      if (paneB) paneB.style.height = `${100 - ratio}%`;
      if (paneB) paneB.style.width = '100%';
    }

    if (ratioLabel) ratioLabel.textContent = `${ratio}% / ${100 - ratio}%`;
  }

  pane.initDrag(handle, container, updateDOM);

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      pane.toggleOrientation();
      updateDOM();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      pane.setRatio(50);
      updateDOM();
    });
  }

  updateDOM();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
}

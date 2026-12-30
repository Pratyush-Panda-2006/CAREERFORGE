export class AgritechPrecisionFarmingTooltip {
  constructor(tooltipEl) {
    this.tooltipEl = tooltipEl;
    this.activeTrigger = null;
  }

  computePlacement(triggerRect, tooltipRect, viewport) {
    const gap = 8;
    let placement = 'top';
    let top = triggerRect.top - tooltipRect.height - gap;
    if (top < 0) {
      placement = 'bottom';
      top = triggerRect.bottom + gap;
    }
    let left = triggerRect.left + (triggerRect.width - tooltipRect.width) / 2;
    left = Math.max(8, Math.min(left, viewport.width - tooltipRect.width - 8));
    return { placement, top, left };
  }

  show(trigger) {
    if (!this.tooltipEl || !trigger) return;
    this.activeTrigger = trigger;
    this.tooltipEl.textContent = trigger.getAttribute('data-tip') || '';
    this.tooltipEl.hidden = false;
    const pos = this.computePlacement(
      trigger.getBoundingClientRect(),
      this.tooltipEl.getBoundingClientRect(),
      { width: window.innerWidth, height: window.innerHeight }
    );
    this.tooltipEl.style.top = `${pos.top}px`;
    this.tooltipEl.style.left = `${pos.left}px`;
    this.tooltipEl.dataset.placement = pos.placement;
  }

  hide() {
    if (!this.tooltipEl) return;
    this.tooltipEl.hidden = true;
    this.activeTrigger = null;
  }
}

if (typeof document !== 'undefined') {
  const tipEl = document.getElementById('aria-tooltip');
  const tip = new AgritechPrecisionFarmingTooltip(tipEl);
  for (const btn of document.querySelectorAll('.tip-trigger')) {
    btn.addEventListener('mouseenter', () => tip.show(btn));
    btn.addEventListener('focus', () => tip.show(btn));
    btn.addEventListener('mouseleave', () => tip.hide());
    btn.addEventListener('blur', () => tip.hide());
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') tip.hide();
  });
}

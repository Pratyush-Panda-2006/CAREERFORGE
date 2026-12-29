export class AgritechPrecisionFarmingTooltip {
  constructor(tooltipEl = null) {
    this.tooltipEl = tooltipEl;
    this.activeTrigger = null;
  }
  computePlacement(triggerRect, tooltipRect, viewport) {
    const gap = 10;
    const pad = 8;
    const placeTop = triggerRect.top >= tooltipRect.height + gap + pad;
    const placement = placeTop ? 'top' : 'bottom';
    const top = placeTop
      ? triggerRect.top - tooltipRect.height - gap
      : Math.min(viewport.height - tooltipRect.height - pad, triggerRect.bottom + gap);
    const centeredLeft = triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2;
    const left = Math.max(pad, Math.min(viewport.width - tooltipRect.width - pad, centeredLeft));
    return { placement, top, left };
  }
  show(trigger) {
    if (!this.tooltipEl || !trigger) return;
    const text = trigger.getAttribute('data-tip') || trigger.getAttribute('title') || '';
    if (!text) return;
    this.activeTrigger = trigger;
    this.tooltipEl.textContent = text;
    this.tooltipEl.hidden = false;
    const tRect = trigger.getBoundingClientRect();
    const popRect = this.tooltipEl.getBoundingClientRect();
    const vp = { width: window.innerWidth, height: window.innerHeight };
    const pos = this.computePlacement(tRect, popRect, vp);
    this.tooltipEl.dataset.placement = pos.placement;
    this.tooltipEl.style.top = `${pos.top}px`;
    this.tooltipEl.style.left = `${pos.left}px`;
    trigger.setAttribute('aria-describedby', this.tooltipEl.id || 'tooltip-pop');
  }
  hide() {
    if (this.activeTrigger) {
      this.activeTrigger.removeAttribute('aria-describedby');
      this.activeTrigger = null;
    }
    if (this.tooltipEl) {
      this.tooltipEl.hidden = true;
    }
  }
}

if (typeof document !== 'undefined') {
  const tipEl = document.getElementById('tooltip-pop');
  const controller = new AgritechPrecisionFarmingTooltip(tipEl);
  document.querySelectorAll('.tip-trigger').forEach((btn) => {
    btn.addEventListener('mouseenter', () => controller.show(btn));
    btn.addEventListener('focus', () => controller.show(btn));
    btn.addEventListener('mouseleave', () => controller.hide());
    btn.addEventListener('blur', () => controller.hide());
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') controller.hide();
  });
}

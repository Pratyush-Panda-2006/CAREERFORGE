/**
 * SKYWAY-EXPRESS - toast notification stack with a queue and countdown bars.
 *
 * At most MAX_VISIBLE toasts show at once; the rest wait in a queue and
 * slide in as earlier ones close. Hovering or focusing a toast pauses its
 * timer (WCAG 2.2.1). Helpers are pure and exported for `node --test`.
 */

export const VARIANTS = Object.freeze(['info', 'success', 'warning', 'error']);
export const DEFAULT_DURATION_MS = 5000;
export const MIN_DURATION_MS = 1500;
export const MAX_DURATION_MS = 20000;
export const MAX_VISIBLE = 3;
export const EXIT_MS = 250;

export const VARIANT_LABELS = Object.freeze({
  info: 'Info', success: 'Success', warning: 'Warning', error: 'Error'
});

export function normalizeVariant(variant) {
  const v = String(variant ?? '').toLowerCase();
  return VARIANTS.includes(v) ? v : 'info';
}

/** 0 means "stay until closed". Other values are clamped to a readable range. */
export function normalizeDuration(durationMs) {
  if (durationMs === 0) return 0;
  const n = Number(durationMs);
  if (durationMs === undefined || durationMs === null || !Number.isFinite(n)) return DEFAULT_DURATION_MS;
  return Math.min(MAX_DURATION_MS, Math.max(MIN_DURATION_MS, Math.round(n)));
}

const defaultTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
  now: () => Date.now()
};

export class DroneDeliverySkywayToastManager {
  constructor(root = null, options = {}) {
    this.root = root;
    this.doc = options.document ?? root?.ownerDocument ?? null;
    this.timers = { ...defaultTimers, ...(options.timers ?? {}) };
    this.maxVisible = options.maxVisible ?? MAX_VISIBLE;
    this.prefersReducedMotion = Boolean(options.prefersReducedMotion);
    this.visible = [];
    this.queue = [];
    this.seq = 0;
    this.handlers = [];
    if (root) {
      this.stack = root.querySelector('[data-toast-stack]');
      this.queueEl = root.querySelector('[data-toast-queue]');
    }
  }

  /** Shows a toast, or queues it when the stack is full. Returns its id. */
  showToast(message, variant = 'info', durationMs = DEFAULT_DURATION_MS) {
    const text = String(message ?? '').trim() || 'Notification';
    const toast = {
      id: `toast-${++this.seq}`,
      message: text,
      variant: normalizeVariant(variant),
      durationMs: normalizeDuration(durationMs),
      remaining: 0,
      startedAt: 0,
      timer: null,
      el: null
    };
    toast.remaining = toast.durationMs;
    if (this.visible.length < this.maxVisible) this.mount(toast);
    else this.queue.push(toast);
    this.renderQueueCount();
    return toast.id;
  }

  /** Closes a visible toast or drops a queued one. Returns false for unknown ids. */
  dismissToast(id) {
    const queued = this.queue.findIndex((t) => t.id === id);
    if (queued !== -1) {
      this.queue.splice(queued, 1);
      this.renderQueueCount();
      return true;
    }
    const index = this.visible.findIndex((t) => t.id === id);
    if (index === -1) return false;
    const [toast] = this.visible.splice(index, 1);
    this.stopTimer(toast);
    this.unmount(toast);
    this.promote();
    return true;
  }

  /** Closes everything, queued toasts included. Returns how many were removed. */
  clearAll() {
    const total = this.visible.length + this.queue.length;
    this.queue = [];
    this.visible.splice(0).forEach((toast) => {
      this.stopTimer(toast);
      this.unmount(toast);
    });
    this.renderQueueCount();
    return total;
  }

  pauseToast(id) {
    const toast = this.visible.find((t) => t.id === id);
    if (!toast || toast.timer === null) return false;
    this.stopTimer(toast);
    toast.remaining = Math.max(0, toast.remaining - (this.timers.now() - toast.startedAt));
    toast.el?.setAttribute('data-paused', 'true');
    return true;
  }

  resumeToast(id) {
    const toast = this.visible.find((t) => t.id === id);
    if (!toast || toast.durationMs === 0 || toast.timer !== null) return false;
    toast.el?.setAttribute('data-paused', 'false');
    this.startTimer(toast);
    return true;
  }

  getState() {
    return {
      visible: this.visible.map(({ id, variant, message }) => ({ id, variant, message })),
      queued: this.queue.map(({ id, variant, message }) => ({ id, variant, message }))
    };
  }

  mount(toast) {
    this.visible.push(toast);
    if (this.stack && this.doc) {
      toast.el = this.buildToast(toast);
      this.stack.append(toast.el);
    }
    if (toast.durationMs > 0) this.startTimer(toast);
  }

  promote() {
    while (this.visible.length < this.maxVisible && this.queue.length) this.mount(this.queue.shift());
    this.renderQueueCount();
  }

  startTimer(toast) {
    toast.startedAt = this.timers.now();
    toast.timer = this.timers.setTimeout(() => {
      toast.timer = null;
      this.dismissToast(toast.id);
    }, toast.remaining);
  }

  stopTimer(toast) {
    if (toast.timer === null) return;
    this.timers.clearTimeout(toast.timer);
    toast.timer = null;
  }

  unmount(toast) {
    const el = toast.el;
    if (!el) return;
    toast.el = null;
    el.setAttribute('data-leaving', 'true');
    if (this.prefersReducedMotion) el.remove();
    else this.timers.setTimeout(() => el.remove(), EXIT_MS);
  }

  buildToast(toast) {
    const d = this.doc;
    const el = d.createElement('div');
    el.className = `tst-toast tst-toast--${toast.variant}`;
    el.id = toast.id;
    // Errors and warnings interrupt; info and success wait their turn.
    el.setAttribute('role', toast.variant === 'error' || toast.variant === 'warning' ? 'alert' : 'status');
    el.setAttribute('data-paused', 'false');
    el.style.setProperty('--tst-duration', `${toast.durationMs}ms`);

    const label = d.createElement('strong');
    label.className = 'tst-label';
    label.textContent = VARIANT_LABELS[toast.variant];
    const text = d.createElement('p');
    text.className = 'tst-message';
    text.textContent = toast.message;
    const close = d.createElement('button');
    close.type = 'button';
    close.className = 'tst-close';
    close.setAttribute('aria-label', `Dismiss ${VARIANT_LABELS[toast.variant].toLowerCase()} notification`);
    close.textContent = '×';
    close.addEventListener('click', () => this.dismissToast(toast.id));
    el.append(label, text, close);

    if (toast.durationMs > 0) {
      const bar = d.createElement('span');
      bar.className = 'tst-timer';
      bar.setAttribute('aria-hidden', 'true');
      el.append(bar);
      const pause = () => this.pauseToast(toast.id);
      const resume = () => this.resumeToast(toast.id);
      el.addEventListener('mouseenter', pause);
      el.addEventListener('mouseleave', resume);
      el.addEventListener('focusin', pause);
      el.addEventListener('focusout', resume);
    }
    return el;
  }

  renderQueueCount() {
    if (!this.queueEl) return;
    const n = this.queue.length;
    this.queueEl.textContent = n ? `${n} more waiting` : '';
  }

  on(el, type, handler) {
    if (!el) return;
    el.addEventListener(type, handler);
    this.handlers.push(() => el.removeEventListener(type, handler));
  }

  bindControls() {
    if (!this.root) return this;
    const durationEl = this.root.querySelector('[data-toast-duration]');
    this.root.querySelectorAll('[data-toast-variant]').forEach((button) => {
      this.on(button, 'click', () => {
        const ms = durationEl ? Number(durationEl.value) : DEFAULT_DURATION_MS;
        this.showToast(button.getAttribute('data-toast-message'), button.getAttribute('data-toast-variant'), ms);
      });
    });
    this.on(this.root.querySelector('[data-toast-action="clear"]'), 'click', () => this.clearAll());
    // Escape closes the newest toast while focus is inside the stack.
    this.on(this.stack, 'keydown', (event) => {
      if (event.key === 'Escape' && this.visible.length) this.dismissToast(this.visible[this.visible.length - 1].id);
    });
    return this;
  }

  destroy() {
    this.clearAll();
    this.handlers.splice(0).forEach((off) => off());
  }
}

export function initToastManagers(doc = typeof document === 'undefined' ? null : document) {
  if (!doc) return [];
  const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return Array.from(doc.querySelectorAll('[data-toast-demo]'))
    .map((root) => new DroneDeliverySkywayToastManager(root, { document: doc, prefersReducedMotion: reduced }).bindControls());
}

if (typeof document !== 'undefined') {
  const boot = () => { window.__TOAST_INSTANCES__ = initToastManagers(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}

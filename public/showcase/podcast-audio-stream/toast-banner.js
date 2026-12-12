export class PodcastAudioStreamToastManager {
  constructor(stackEl = null) {
    this.stackEl = stackEl;
    this.nextId = 1;
    this.toasts = new Map();
  }

  showToast(message, variant = 'info', durationMs = 3500) {
    const id = this.nextId++;
    const item = { id, message, variant, durationMs };
    this.toasts.set(id, item);
    if (this.stackEl && typeof document !== 'undefined') {
      const el = document.createElement('div');
      el.className = `toast ${variant}`;
      el.dataset.toastId = String(id);
      el.innerHTML = `<span>${message}</span><button type="button" aria-label="Close">✕</button>`;
      el.querySelector('button')?.addEventListener('click', () => this.dismissToast(id));
      this.stackEl.appendChild(el);
    }
    if (durationMs > 0) {
      setTimeout(() => this.dismissToast(id), durationMs);
    }
    return id;
  }

  dismissToast(id) {
    if (!this.toasts.has(id)) return false;
    this.toasts.delete(id);
    if (this.stackEl) {
      const el = this.stackEl.querySelector(`[data-toast-id="${id}"]`);
      el?.remove();
    }
    return true;
  }

  clearAll() {
    this.toasts.clear();
    if (this.stackEl) {
      this.stackEl.innerHTML = '';
    }
  }
}

if (typeof document !== 'undefined') {
  const mgr = new PodcastAudioStreamToastManager(document.getElementById('tb-stack'));
  document.getElementById('tb-info')?.addEventListener('click', () => mgr.showToast('Podcast Audio Stream: Synced telemetry.', 'info'));
  document.getElementById('tb-success')?.addEventListener('click', () => mgr.showToast('Podcast Audio Stream: Action completed.', 'success'));
  document.getElementById('tb-warn')?.addEventListener('click', () => mgr.showToast('Podcast Audio Stream: Rate limit approaching.', 'warning'));
  document.getElementById('tb-error')?.addEventListener('click', () => mgr.showToast('Podcast Audio Stream: Connection interrupted.', 'error'));
  document.getElementById('tb-clear')?.addEventListener('click', () => mgr.clearAll());
}

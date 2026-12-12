export class PodcastAudioStreamScrollTop {
  constructor({ viewport = null, button = null, ring = null, threshold = 120 } = {}) {
    this.viewport = viewport;
    this.button = button;
    this.ring = ring;
    this.threshold = threshold;
    this.circumference = 2 * Math.PI * 18;
    this.progress = 0;
  }

  updateProgress(scrollY, maxScroll) {
    const safeMax = Math.max(1, maxScroll);
    const ratio = Math.min(1, Math.max(0, scrollY / safeMax));
    this.progress = ratio;
    if (this.ring) {
      this.ring.style.strokeDasharray = String(this.circumference.toFixed(2));
      this.ring.style.strokeDashoffset = String((this.circumference * (1 - ratio)).toFixed(2));
    }
    if (this.button) {
      this.button.classList.toggle('visible', scrollY >= this.threshold);
    }
    return ratio;
  }

  scrollToTop() {
    if (this.viewport && typeof this.viewport.scrollTo === 'function') {
      this.viewport.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  bindEvents() {
    if (this.viewport) {
      this.viewport.addEventListener('scroll', () => {
        const max = this.viewport.scrollHeight - this.viewport.clientHeight;
        this.updateProgress(this.viewport.scrollTop, max);
      });
    }
    if (this.button) {
      this.button.addEventListener('click', () => this.scrollToTop());
    }
  }
}

if (typeof document !== 'undefined') {
  const widget = new PodcastAudioStreamScrollTop({
    viewport: document.getElementById('stt-viewport'),
    button: document.getElementById('stt-fab'),
    ring: document.getElementById('stt-ring')
  });
  widget.bindEvents();
}

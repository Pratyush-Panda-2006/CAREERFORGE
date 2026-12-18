export class AerospaceOrbiterReadingTracker {
  constructor() {
    this.progress = 0;
  }

  /** Computes word count and estimated reading time in minutes. */
  computeReadTime(text, wordsPerMinute = 200) {
    const words = String(text ?? '').trim().split(/\s+/).filter(Boolean).length;
    const rate = Number(wordsPerMinute) > 0 ? Number(wordsPerMinute) : 200;
    const minutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / rate));
    return { words, minutes };
  }

  /** Calculates clamped scroll completion percentage (0-100). */
  updateScrollProgress(scrollTop, maxScroll) {
    if (Number(maxScroll) <= 0) {
      this.progress = Number(scrollTop) > 0 ? 100 : 0;
      return this.progress;
    }
    const raw = (Number(scrollTop) / Number(maxScroll)) * 100;
    this.progress = Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
    return this.progress;
  }

  /** Estimates remaining read time in minutes based on current scroll progress. */
  getRemainingMinutes(totalMinutes, progressPercent = this.progress) {
    const clamped = Math.max(0, Math.min(100, Number(progressPercent) || 0));
    return Math.max(0, Math.ceil(totalMinutes * (1 - clamped / 100)));
  }

  /** Binds window scroll events to update the reading progress bar and badge. */
  bindScrollListener() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return null;
    const bar = document.getElementById('reading-bar');
    const pct = document.getElementById('reading-percent');
    const rem = document.getElementById('reading-remaining');
    const article = document.getElementById('article-content');
    const { minutes } = this.computeReadTime(article?.textContent ?? '');

    const onScroll = () => {
      const doc = document.documentElement;
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
      const progress = this.updateScrollProgress(window.scrollY, maxScroll);
      if (bar) bar.style.width = `${progress}%`;
      if (pct) pct.textContent = `${Math.round(progress)}%`;
      if (rem) rem.textContent = `${this.getRemainingMinutes(minutes, progress)} min left`;
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return onScroll;
  }
}

if (typeof document !== 'undefined') {
  const tracker = new AerospaceOrbiterReadingTracker();
  const article = document.getElementById('article-content');
  const estimate = document.getElementById('reading-estimate');
  if (article && estimate) {
    const { words, minutes } = tracker.computeReadTime(article.textContent);
    estimate.textContent = `${minutes} min read (${words} words)`;
  }
  tracker.bindScrollListener();
}

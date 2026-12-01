// DevCraft reading progress: a sticky progress bar plus a read-time badge for long articles.
// The class has no DOM code of its own (scroll source and frame scheduler are injectable),
// so it runs in Node for the tests.

export const DEFAULT_WPM = 200;

export function countWords(text) {
  const words = String(text ?? '').match(/\S+/g);
  return words ? words.length : 0;
}

function pageMetrics() {
  const root = document.documentElement;
  return {
    scrollTop: window.scrollY ?? root.scrollTop,
    maxScroll: root.scrollHeight - window.innerHeight,
  };
}

export class DeveloperPortfolioReadingTracker {
  constructor({
    wordsPerMinute = DEFAULT_WPM,
    onUpdate = null,
    scrollTarget = globalThis.window,
    getMetrics = pageMetrics,
    requestFrame = (callback) => globalThis.requestAnimationFrame(callback),
  } = {}) {
    this.wordsPerMinute = wordsPerMinute;
    this.onUpdate = onUpdate;
    this.scrollTarget = scrollTarget;
    this.getMetrics = getMetrics;
    this.requestFrame = requestFrame;
    this.words = 0;
    this.totalMinutes = 0;
    this.progress = 0;
    this.unbind = null;
  }

  // Whole minutes needed to read the text. Empty text is 0 minutes, anything else is at least 1.
  // A missing, zero, negative or non-numeric speed falls back to DEFAULT_WPM.
  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const speed = Number(wordsPerMinute);
    const wpm = Number.isFinite(speed) && speed > 0 ? speed : DEFAULT_WPM;
    this.words = countWords(text);
    this.totalMinutes = this.words === 0 ? 0 : Math.max(1, Math.ceil(this.words / wpm));
    return this.totalMinutes;
  }

  // Minutes still to read at the given progress (0-100). Only reaches 0 at the very end.
  remainingMinutes(progress = this.progress) {
    if (!this.totalMinutes || progress >= 100) return 0;
    return Math.ceil(this.totalMinutes * (1 - Math.max(0, progress) / 100));
  }

  // Percent read (0-100, whole number). Negative scroll (overscroll bounce) counts as 0,
  // scrolling past the end counts as 100, and a page that cannot scroll (maxScroll <= 0) stays at 0.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number(scrollTop);
    const max = Number(maxScroll);
    let percent = 0;
    if (Number.isFinite(top) && Number.isFinite(max) && max > 0) {
      percent = Math.min(100, Math.max(0, (top / max) * 100));
    }
    this.progress = Math.round(percent);
    this.onUpdate?.({
      progress: this.progress,
      remaining: this.remainingMinutes(),
      total: this.totalMinutes,
    });
    return this.progress;
  }

  // Listens for scroll and resize, but reads the scroll position at most once per animation
  // frame. Also runs once straight away. Returns a function that removes the listeners.
  bindScrollListener(target = this.scrollTarget) {
    this.unbind?.();
    if (typeof target?.addEventListener !== 'function') return () => {};

    let queued = false;
    const schedule = () => {
      if (queued) return;
      queued = true;
      this.requestFrame(() => {
        queued = false;
        const { scrollTop, maxScroll } = this.getMetrics();
        this.updateScrollProgress(scrollTop, maxScroll);
      });
    };

    target.addEventListener('scroll', schedule, { passive: true });
    target.addEventListener('resize', schedule, { passive: true });
    schedule();

    this.unbind = () => {
      target.removeEventListener('scroll', schedule);
      target.removeEventListener('resize', schedule);
      this.unbind = null;
    };
    return this.unbind;
  }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

if (typeof document !== 'undefined') {
  const article = document.getElementById('rp-article');
  const bar = document.getElementById('rp-bar');
  const fill = document.getElementById('rp-fill');
  const total = document.getElementById('rp-total');
  const left = document.getElementById('rp-left');
  const words = document.getElementById('rp-words');
  const speed = document.getElementById('rp-speed');

  const render = ({ progress, remaining, total: minutes }) => {
    fill.style.transform = `scaleX(${progress / 100})`;
    bar.setAttribute('aria-valuenow', String(progress));
    const rest = progress >= 100 ? 'finished' : `about ${plural(remaining, 'minute')} left`;
    bar.setAttribute('aria-valuetext', `${progress}% read, ${rest}`);
    total.textContent = `${minutes} min read`;
    left.textContent = progress >= 100 ? 'Finished' : `${remaining} min left`;
    left.dataset.done = String(progress >= 100);
  };

  const tracker = new DeveloperPortfolioReadingTracker({
    wordsPerMinute: Number(speed.value),
    onUpdate: render,
  });

  const recount = () => {
    tracker.wordsPerMinute = Number(speed.value);
    tracker.computeReadTime(article.textContent);
    words.textContent = `${tracker.words.toLocaleString('en-US')} words`;
    const { scrollTop, maxScroll } = tracker.getMetrics();
    tracker.updateScrollProgress(scrollTop, maxScroll);
  };

  speed.addEventListener('change', recount);
  recount();
  tracker.bindScrollListener(window);
}

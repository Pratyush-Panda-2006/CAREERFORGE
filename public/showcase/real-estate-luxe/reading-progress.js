// Reading progress bar and read-time estimate for Vanguard Estates guides.
// The class only does the maths and the scroll wiring, so it can be tested without a browser.

export const DEFAULT_WPM = 230;

export class RealEstateLuxeReadingTracker {
  constructor({ onProgress = () => {} } = {}) {
    this.onProgress = onProgress;
    this.words = 0;
    this.minutes = 0;
    this.percent = 0;
  }

  // Words are runs of non-space characters. Any text with words takes at least one minute.
  computeReadTime(text, wordsPerMinute = DEFAULT_WPM) {
    const speed = Number.isFinite(wordsPerMinute) && wordsPerMinute > 0 ? wordsPerMinute : DEFAULT_WPM;
    const words = String(text ?? '').split(/\s+/).filter(Boolean).length;
    this.words = words;
    this.minutes = words ? Math.max(1, Math.ceil(words / speed)) : 0;
    return { words, minutes: this.minutes };
  }

  // scrollTop can be negative (the article is still below the fold, or an overscroll bounce)
  // and is clamped to 0. When there is nothing to scroll (maxScroll 0 or less) the whole
  // article is already on screen, so it counts as read.
  updateScrollProgress(scrollTop, maxScroll) {
    let ratio = 1;
    if (Number.isFinite(maxScroll) && maxScroll > 0) {
      const top = Number.isFinite(scrollTop) ? scrollTop : 0;
      ratio = Math.min(1, Math.max(0, top / maxScroll));
    }
    this.percent = Math.round(ratio * 100);
    const state = {
      percent: this.percent,
      minutesLeft: this.percent === 100 ? 0 : Math.ceil(this.minutes * (1 - ratio)),
    };
    this.onProgress(state);
    return state;
  }

  // Measures once straight away, then at most once per animation frame while scrolling or
  // resizing. With a target element, progress runs from the target's top reaching the sticky
  // header (offset, a number or a function for a header that changes height) to its bottom
  // reaching the bottom of the window. Returns an unbind function.
  bindScrollListener({ view = globalThis.window, target = null, offset = 0 } = {}) {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const docMax = view.document.documentElement.scrollHeight - view.innerHeight;
      if (!target) {
        this.updateScrollProgress(view.scrollY, docMax);
        return;
      }
      const rect = target.getBoundingClientRect();
      const start = rect.top + view.scrollY - (typeof offset === 'function' ? offset() : offset);
      const end = Math.min(rect.bottom + view.scrollY - view.innerHeight, docMax);
      this.updateScrollProgress(view.scrollY - start, end - start);
    };
    const schedule = () => {
      if (!frame) frame = view.requestAnimationFrame(measure);
    };
    view.addEventListener('scroll', schedule, { passive: true });
    view.addEventListener('resize', schedule);
    measure();
    return () => {
      view.removeEventListener('scroll', schedule);
      view.removeEventListener('resize', schedule);
      if (frame) view.cancelAnimationFrame(frame);
      frame = 0;
    };
  }
}

export function describeProgress(percent, minutes, minutesLeft) {
  if (!minutes) return 'Nothing to read yet';
  if (percent >= 100) return `${minutes} min read, finished`;
  if (percent === 0) return `${minutes} min read`;
  return `${minutes} min read, about ${minutesLeft} min left`;
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const bar = $('read-bar');
  const fill = $('read-fill');
  const badge = $('read-badge');
  const article = $('guide');
  const header = $('reader-header');
  const speed = $('read-speed');

  const tracker = new RealEstateLuxeReadingTracker({
    onProgress: ({ percent, minutesLeft }) => {
      const text = describeProgress(percent, tracker.minutes, minutesLeft);
      fill.style.transform = `scaleX(${percent / 100})`;
      bar.setAttribute('aria-valuenow', String(percent));
      bar.setAttribute('aria-valuetext', `${percent}% read. ${text}.`);
      badge.textContent = text;
    },
  });

  const articleText = article.textContent;
  tracker.computeReadTime(articleText, Number(speed.value));
  // The header can wrap to two lines on a narrow screen, so its height is read on every measure.
  tracker.bindScrollListener({ view: window, target: article, offset: () => header.offsetHeight });
  speed.addEventListener('change', () => {
    tracker.computeReadTime(articleText, Number(speed.value));
    tracker.updateScrollProgress(tracker.percent, 100);
  });
}

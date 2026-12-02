// Reading progress bar and read-time estimate for Nexus Store buying guides.
// computeReadTime and updateScrollProgress are plain maths. bindScrollListener wires
// them to scrolling, with one update per animation frame at most. The window, the
// frame scheduler and the measuring function can all be swapped out for tests.

export const DEFAULT_WPM = 225;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Counts words that hold at least one letter or digit, so stray punctuation and
// separators don't inflate the estimate.
export function countWords(text) {
  return String(text ?? '').split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

export class EcommerceStoreReadingTracker {
  constructor({
    wordsPerMinute = DEFAULT_WPM,
    target = globalThis.window,
    measure = () => ({ scrollTop: 0, maxScroll: 0 }),
    onProgress = () => {},
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((fn) => setTimeout(fn, 16)),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis) ?? ((id) => clearTimeout(id)),
  } = {}) {
    this.wordsPerMinute = wordsPerMinute > 0 ? wordsPerMinute : DEFAULT_WPM;
    this.target = target;
    this.measure = measure;
    this.onProgress = onProgress;
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.totalMinutes = 0;
    this.words = 0;
    this.percent = 0;
    this.frame = null;
    this.unbind = null;
  }

  // Minutes to read `text`, rounded up. Any text with words takes at least one minute;
  // empty text takes zero. A missing, zero or negative speed falls back to the default.
  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const wpm = Number(wordsPerMinute) > 0 ? Number(wordsPerMinute) : DEFAULT_WPM;
    const words = countWords(text);
    const minutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / wpm));
    this.words = words;
    this.totalMinutes = minutes;
    return { words, minutes, wordsPerMinute: wpm };
  }

  // Turns a scroll position into a 0 to 100 percentage. Negative positions (overscroll
  // bounce) count as 0 and anything past the end as 100. When there is nothing to
  // scroll (maxScroll 0 or less) the whole text is on screen, so it counts as 100.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number(scrollTop);
    const max = Number(maxScroll);
    let percent;
    if (!Number.isFinite(max) || max <= 0) percent = 100;
    else if (!Number.isFinite(top)) percent = 0;
    else percent = clamp((top / max) * 100, 0, 100);
    // Rounding must not show 100% (or "0 min left") before the very end.
    this.percent = percent === 100 ? 100 : Math.min(99.9, Math.round(percent * 10) / 10);
    const remainingMinutes = Math.ceil(this.totalMinutes * (1 - percent / 100));
    const state = { percent: this.percent, remainingMinutes, totalMinutes: this.totalMinutes };
    this.onProgress(state);
    return state;
  }

  // Listens to scroll and resize, measures once per frame and returns a function that
  // removes the listeners again. Calling it twice does not add a second set.
  bindScrollListener() {
    if (this.unbind) return this.unbind;
    const schedule = () => {
      if (this.frame !== null) return;
      this.frame = this.requestFrame(() => {
        this.frame = null;
        const { scrollTop, maxScroll } = this.measure();
        this.updateScrollProgress(scrollTop, maxScroll);
      });
    };
    this.target.addEventListener('scroll', schedule, { passive: true });
    this.target.addEventListener('resize', schedule, { passive: true });
    schedule();
    this.unbind = () => {
      this.target.removeEventListener('scroll', schedule);
      this.target.removeEventListener('resize', schedule);
      if (this.frame !== null) this.cancelFrame(this.frame);
      this.frame = null;
      this.unbind = null;
    };
    return this.unbind;
  }
}

// Progress runs from the moment the article's top meets the sticky header to the
// moment its last line reaches the bottom of the window.
export function measureArticle(win, article, header) {
  const headerHeight = header ? header.getBoundingClientRect().height : 0;
  const rect = article.getBoundingClientRect();
  return {
    scrollTop: headerHeight - rect.top,
    maxScroll: rect.height - (win.innerHeight - headerHeight),
  };
}

export function mountReadingTracker(doc, win) {
  const article = doc.getElementById('guide');
  const header = doc.getElementById('reader-bar');
  const bar = doc.getElementById('progress');
  const fill = doc.getElementById('progress-fill');
  const badge = doc.getElementById('read-time');
  const left = doc.getElementById('time-left');
  const speed = doc.getElementById('speed');
  const wordCount = doc.getElementById('word-count');

  const tracker = new EcommerceStoreReadingTracker({
    target: win,
    measure: () => measureArticle(win, article, header),
    onProgress({ percent, remainingMinutes }) {
      const whole = Math.round(percent);
      fill.style.transform = `scaleX(${percent / 100})`;
      bar.setAttribute('aria-valuenow', String(whole));
      const rest = percent >= 100 ? 'finished' : `about ${remainingMinutes} min left`;
      bar.setAttribute('aria-valuetext', `${whole}% read, ${rest}`);
      left.textContent = percent >= 100 ? 'Finished' : `${remainingMinutes} min left`;
    },
  });

  function estimate() {
    const { words, minutes } = tracker.computeReadTime(article.textContent, Number(speed.value));
    badge.textContent = `${minutes} min read`;
    wordCount.textContent = `${words.toLocaleString('en-US')} words`;
    const { scrollTop, maxScroll } = measureArticle(win, article, header);
    tracker.updateScrollProgress(scrollTop, maxScroll);
  }

  speed.addEventListener('change', estimate);
  estimate();
  tracker.bindScrollListener();
  return tracker;
}

if (typeof document !== 'undefined') {
  mountReadingTracker(document, window);
}

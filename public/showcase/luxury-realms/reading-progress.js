/**
 * Aura Realms - reading progress bar and read-time estimate for the concierge journal.
 * The bar fills from the top of the page until the last line of the article is on screen.
 * Scroll and resize events are batched so the page is measured at most once per animation frame.
 */

export const DEFAULT_WPM = 230;

// A "word" needs at least one letter or digit, so stray dashes and bullets are not counted.
const countWords = (text) => String(text ?? '').split(/\s+/).filter((part) => /[\p{L}\p{N}]/u.test(part)).length;

export class LuxuryRealmsReadingTracker {
  constructor({ onUpdate = () => {} } = {}) {
    this.onUpdate = onUpdate;
    this.words = 0;
    this.minutes = 0;
    this.rawMinutes = 0;
    this.percent = 0;
  }

  // Rounds up to whole minutes. Any real text is at least 1 minute; empty text is 0.
  // A missing, zero, negative or non-numeric speed falls back to DEFAULT_WPM.
  computeReadTime(text, wordsPerMinute = DEFAULT_WPM) {
    const wpm = typeof wordsPerMinute === 'number' && Number.isFinite(wordsPerMinute) && wordsPerMinute > 0 ? wordsPerMinute : DEFAULT_WPM;
    const words = countWords(text);
    this.words = words;
    this.rawMinutes = words / wpm;
    this.minutes = words ? Math.max(1, Math.ceil(this.rawMinutes)) : 0;
    return { words, minutes: this.minutes, wordsPerMinute: wpm };
  }

  // Turns a scroll position into 0-100. With nothing to scroll (maxScroll 0 or less) the whole
  // article is already on screen, so it counts as read. Bad input is clamped, never NaN.
  updateScrollProgress(scrollTop, maxScroll) {
    const max = Number(maxScroll);
    let ratio = 1;
    if (max > 0) {
      const top = Number(scrollTop);
      ratio = Number.isFinite(top) ? Math.min(1, Math.max(0, top / max)) : 0;
    }
    this.percent = Math.round(ratio * 100);
    const done = this.percent === 100;
    const update = {
      percent: this.percent,
      minutesLeft: done ? 0 : Math.ceil(this.rawMinutes * (1 - ratio)),
      done,
    };
    this.onUpdate(update);
    return update;
  }

  // Listens for scroll and resize on `view`, measures once straight away, then at most once per
  // frame. `measure` returns { scrollTop, maxScroll }. Returns a function that stops listening.
  bindScrollListener(view = globalThis.window, measure = () => ({
    scrollTop: view.scrollY,
    maxScroll: view.document.documentElement.scrollHeight - view.innerHeight,
  })) {
    let pending = 0;
    const tick = () => {
      pending = 0;
      const { scrollTop, maxScroll } = measure();
      this.updateScrollProgress(scrollTop, maxScroll);
    };
    const queue = () => {
      if (!pending) pending = view.requestAnimationFrame(tick);
    };
    view.addEventListener('scroll', queue, { passive: true });
    view.addEventListener('resize', queue);
    tick();
    return () => {
      view.removeEventListener('scroll', queue);
      view.removeEventListener('resize', queue);
      if (pending) view.cancelAnimationFrame(pending);
      pending = 0;
    };
  }
}

function initReadingPage() {
  const $ = (id) => document.getElementById(id);
  const article = $('lrArticle');
  const bar = $('lrBar');
  const fill = $('lrFill');
  const badge = $('lrBadge');
  const speed = $('lrSpeed');
  const live = $('lrLive');
  let wasDone = false;

  const tracker = new LuxuryRealmsReadingTracker({
    onUpdate: ({ percent, minutesLeft, done }) => {
      fill.style.transform = `scaleX(${percent / 100})`;
      bar.setAttribute('aria-valuenow', String(percent));
      bar.setAttribute('aria-valuetext', done ? 'Finished reading' : `${percent}% read, about ${minutesLeft} min left`);
      if (done) badge.textContent = `Finished | ${tracker.minutes} min read`;
      else if (percent === 0) badge.textContent = `${tracker.minutes} min read`;
      else badge.textContent = `${minutesLeft} of ${tracker.minutes} min left`;
      document.body.classList.toggle('is-finished', done);
      // Announce the end once each time the reader gets there, not on every scroll event.
      if (done && !wasDone) live.textContent = 'You have reached the end of the article.';
      if (!done && wasDone) live.textContent = '';
      wasDone = done;
    },
  });

  // The article is finished once its last line reaches the bottom of the window.
  const measure = () => {
    const articleEnd = article.getBoundingClientRect().bottom + window.scrollY;
    return { scrollTop: window.scrollY, maxScroll: articleEnd - window.innerHeight };
  };

  const estimate = () => {
    const { words, minutes, wordsPerMinute } = tracker.computeReadTime(article.textContent, Number(speed.value));
    $('lrWords').textContent = `${words.toLocaleString('en')} words, about ${minutes} min at ${wordsPerMinute} words a minute`;
    const { scrollTop, maxScroll } = measure();
    tracker.updateScrollProgress(scrollTop, maxScroll);
  };

  speed.addEventListener('change', estimate);
  estimate();
  tracker.bindScrollListener(window, measure);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initReadingPage);
  else initReadingPage();
}

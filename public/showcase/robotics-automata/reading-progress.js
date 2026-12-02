/**
 * AUTOMATA - reading progress bar and read-time estimate
 * Progress runs from the top of the page to the moment the end of the article
 * reaches the bottom of the screen. Scroll and resize work is batched to one
 * measurement per animation frame.
 */

export const DEFAULT_WPM = 200;

export class RoboticsAutomataReadingTracker {
  constructor(options = {}) {
    this.onProgress = options.onProgress || (() => {});
    this.words = 0;
    this.minutes = 0;
    this.exactMinutes = 0;
    this.percent = 0;
  }

  // Whole minutes, rounded up. Any text at all counts as at least 1 minute.
  computeReadTime(text, wordsPerMinute = DEFAULT_WPM) {
    const wpm = Number.isFinite(wordsPerMinute) && wordsPerMinute > 0 ? wordsPerMinute : DEFAULT_WPM;
    const words = String(text ?? '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
    this.words = words;
    this.exactMinutes = words / wpm;
    this.minutes = words ? Math.max(1, Math.ceil(this.exactMinutes)) : 0;
    return { words, minutes: this.minutes, wordsPerMinute: wpm };
  }

  // scrollTop / maxScroll clamped to 0-100. Nothing to scroll means everything is on screen.
  updateScrollProgress(scrollTop, maxScroll) {
    let ratio;
    if (!(maxScroll > 0)) ratio = 1;
    else ratio = Math.min(1, Math.max(0, Number(scrollTop) / maxScroll || 0));
    this.percent = Math.round(ratio * 100);
    const done = this.percent >= 100;
    const state = {
      percent: this.percent,
      minutesLeft: done ? 0 : Math.ceil(this.exactMinutes * (1 - ratio)),
      done,
    };
    this.onProgress(state);
    return state;
  }

  // measure() returns { scrollTop, maxScroll }. Runs once now, then at most once per frame.
  // Returns a function that removes the listeners.
  bindScrollListener(view = globalThis.window, measure = () => ({
    scrollTop: view.scrollY,
    maxScroll: view.document.documentElement.scrollHeight - view.innerHeight,
  })) {
    let frame = 0;
    const run = () => {
      frame = 0;
      const { scrollTop, maxScroll } = measure();
      this.updateScrollProgress(scrollTop, maxScroll);
    };
    const schedule = () => {
      if (!frame) frame = view.requestAnimationFrame(run);
    };
    view.addEventListener('scroll', schedule, { passive: true });
    view.addEventListener('resize', schedule);
    run();
    return () => {
      view.removeEventListener('scroll', schedule);
      view.removeEventListener('resize', schedule);
      if (frame) view.cancelAnimationFrame?.(frame);
      frame = 0;
    };
  }
}

function mount(root) {
  const $ = (sel) => root.querySelector(sel);
  const article = $('#rp-article');
  const bar = $('#rp-bar');
  const fill = $('#rp-fill');
  const badge = $('#rp-badge');
  const speed = $('#rp-speed');
  const live = $('#rp-live');
  let announcedDone = false;

  const tracker = new RoboticsAutomataReadingTracker({
    onProgress: ({ percent, minutesLeft, done }) => {
      fill.style.transform = `scaleX(${percent / 100})`;
      bar.setAttribute('aria-valuenow', String(percent));
      bar.setAttribute('aria-valuetext', done ? 'Finished' : `${percent}% read, about ${minutesLeft} min left`);
      badge.textContent = done
        ? `Finished | ${tracker.minutes} min read`
        : percent === 0 ? `${tracker.minutes} min read` : `${minutesLeft} min left of ${tracker.minutes}`;
      root.classList.toggle('is-done', done);
      // Say it once per arrival at the end, not on every scroll.
      if (done && !announcedDone) live.textContent = 'You reached the end of the article.';
      if (!done && announcedDone) live.textContent = '';
      announcedDone = done;
    },
  });

  // The article counts as read when its last line is on screen.
  const measure = () => {
    const end = article.getBoundingClientRect().bottom + window.scrollY;
    return { scrollTop: window.scrollY, maxScroll: end - window.innerHeight };
  };

  const estimate = () => {
    const { words, minutes } = tracker.computeReadTime(article.textContent, Number(speed.value));
    $('#rp-words').textContent = `${words.toLocaleString()} words, about ${minutes} min at ${speed.value} words per minute`;
    const { scrollTop, maxScroll } = measure();
    tracker.updateScrollProgress(scrollTop, maxScroll);
  };

  speed.addEventListener('change', estimate);
  estimate();
  tracker.bindScrollListener(window, measure);
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-reading-progress]');
  if (root) mount(root);
}

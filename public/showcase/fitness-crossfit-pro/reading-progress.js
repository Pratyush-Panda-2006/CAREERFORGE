// PULSE-WOD coaching guide: reading progress bar, read-time estimate and "now reading" section label.
// Progress goes from the top of the page to the point where the end of the guide is on screen.
// Scroll and resize are batched into one measurement per animation frame.

export const DEFAULT_WPM = 200;

const isWord = (token) => /[\p{L}\p{N}]/u.test(token);

export class FitnessCrossfitProReadingTracker {
  constructor({ onProgress = () => {} } = {}) {
    this.onProgress = onProgress;
    this.words = 0;
    this.minutes = 0;
    this.exactMinutes = 0;
    this.percent = 0;
  }

  // Minutes are rounded up, so any text at all is at least a 1 minute read.
  // A missing, zero, negative or non-number speed falls back to DEFAULT_WPM.
  computeReadTime(text, wordsPerMinute = DEFAULT_WPM) {
    const wpm = typeof wordsPerMinute === 'number' && Number.isFinite(wordsPerMinute) && wordsPerMinute > 0
      ? wordsPerMinute
      : DEFAULT_WPM;
    const words = String(text ?? '').split(/\s+/).filter(isWord).length;
    this.words = words;
    this.exactMinutes = words / wpm;
    this.minutes = words === 0 ? 0 : Math.max(1, Math.ceil(this.exactMinutes));
    return { words, minutes: this.minutes, wordsPerMinute: wpm };
  }

  // Percent read, clamped to 0-100. If there is nothing to scroll (maxScroll 0 or less)
  // the whole guide is already on screen, so it counts as read.
  updateScrollProgress(scrollTop, maxScroll) {
    let ratio = 1;
    if (maxScroll > 0) {
      const raw = Number(scrollTop) / maxScroll;
      ratio = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
    }
    this.percent = Math.round(ratio * 100);
    const done = this.percent === 100;
    const state = {
      percent: this.percent,
      minutesLeft: done ? 0 : Math.ceil(this.exactMinutes * (1 - ratio)),
      done,
    };
    this.onProgress(state);
    return state;
  }

  // Listens to scroll and resize, but measures at most once per frame. Also measures once
  // straight away. measure() returns { scrollTop, maxScroll }. Returns an unbind function.
  bindScrollListener(view = globalThis.window, measure = () => ({
    scrollTop: view.scrollY,
    maxScroll: view.document.documentElement.scrollHeight - view.innerHeight,
  })) {
    let frame = 0;
    const tick = () => {
      frame = 0;
      const { scrollTop, maxScroll } = measure();
      this.updateScrollProgress(scrollTop, maxScroll);
    };
    const queue = () => {
      if (frame === 0) frame = view.requestAnimationFrame(tick);
    };
    view.addEventListener('scroll', queue, { passive: true });
    view.addEventListener('resize', queue);
    tick();
    return () => {
      view.removeEventListener('scroll', queue);
      view.removeEventListener('resize', queue);
      if (frame !== 0) view.cancelAnimationFrame?.(frame);
      frame = 0;
    };
  }

  // Index of the section being read: the last heading at or above the reading line.
  // headingTops are viewport positions in page order. -1 means still in the intro.
  static currentSection(headingTops, readingLine) {
    let index = -1;
    headingTops.forEach((top, i) => {
      if (top <= readingLine) index = i;
    });
    return index;
  }
}

function mount(root) {
  const $ = (id) => root.querySelector(`#${id}`);
  const article = $('rp-article');
  const header = root.querySelector('.rp-top');
  const bar = $('rp-bar');
  const fill = $('rp-fill');
  const badge = $('rp-badge');
  const section = $('rp-section');
  const speed = $('rp-speed');
  const live = $('rp-live');
  const headings = [...article.querySelectorAll('h2')];
  let wasDone = false;

  // At the very end the last heading may still sit below the reading line, so count it as reached.
  const showSection = (done) => {
    const line = header.getBoundingClientRect().bottom + 24;
    const index = done
      ? headings.length - 1
      : FitnessCrossfitProReadingTracker.currentSection(headings.map((h) => h.getBoundingClientRect().top), line);
    section.textContent = index < 0 ? 'Intro' : headings[index].textContent;
  };

  const tracker = new FitnessCrossfitProReadingTracker({
    onProgress: ({ percent, minutesLeft, done }) => {
      fill.style.transform = `scaleX(${percent / 100})`;
      bar.setAttribute('aria-valuenow', String(percent));
      bar.setAttribute('aria-valuetext', done ? 'Guide finished' : `${percent}% read, about ${minutesLeft} min left`);
      if (done) badge.textContent = 'Done';
      else if (percent === 0) badge.textContent = `${tracker.minutes} min read`;
      else badge.textContent = `${minutesLeft} min left`;
      root.classList.toggle('is-done', done);
      // Announce the finish once each time the reader gets there, not on every scroll event.
      if (done && !wasDone) live.textContent = 'You reached the end of the guide. Time to train.';
      if (!done && wasDone) live.textContent = '';
      wasDone = done;
      showSection(done);
    },
  });

  // The guide is read once its last line is on screen, not when the footer is.
  const measure = () => {
    const end = article.getBoundingClientRect().bottom + window.scrollY;
    return { scrollTop: window.scrollY, maxScroll: end - window.innerHeight };
  };

  const estimate = () => {
    const { words, minutes } = tracker.computeReadTime(article.textContent, Number(speed.value));
    $('rp-words').textContent = `${words.toLocaleString('en-US')} words, about ${minutes} min at ${speed.value} words per minute`;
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

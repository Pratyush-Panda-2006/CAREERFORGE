// Odyssey field guide reader: a pinned progress bar, a read-time badge and the section you are in.
// TravelOdysseyReadingTracker does the maths and the scroll wiring; the page code below only paints.
// Window, measuring and requestAnimationFrame can all be passed in, so Node can test it.

export const DEFAULT_WPM = 220;

// Words are runs of letters or digits, so "Grey's" or "W-shaped" count once and a lone "-" not at all.
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

const validWpm = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);

export class TravelOdysseyReadingTracker {
  constructor({ wordsPerMinute = DEFAULT_WPM, onUpdate = () => {}, view = globalThis.window, measure = null } = {}) {
    this.wordsPerMinute = validWpm(wordsPerMinute) || DEFAULT_WPM;
    this.onUpdate = onUpdate;
    this.view = view;
    this.measure = measure || (() => ({
      scrollTop: this.view.scrollY,
      maxScroll: this.view.document.documentElement.scrollHeight - this.view.innerHeight,
    }));
    this.words = 0;
    this.totalMinutes = 0;
    this.exactMinutes = 0;
    this.progress = { percent: 0, minutesLeft: 0, finished: false };
  }

  // Returns { words, minutes, wordsPerMinute }. Minutes round up, so any text is at least 1 minute
  // and an empty article is 0. A missing, zero, negative or non-number speed uses the default.
  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const wpm = validWpm(wordsPerMinute) || DEFAULT_WPM;
    const words = (String(text ?? '').match(WORD) || []).length;
    this.words = words;
    this.wordsPerMinute = wpm;
    this.exactMinutes = words / wpm;
    this.totalMinutes = words ? Math.ceil(this.exactMinutes) : 0;
    return { words, minutes: this.totalMinutes, wordsPerMinute: wpm };
  }

  // Turns a scroll position into { percent, minutesLeft, finished }.
  // Negative values (rubber-band overscroll) count as 0, anything past the end as 100,
  // and when there is nothing to scroll (maxScroll 0 or less) the whole article is already on screen.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number(scrollTop);
    const max = Number(maxScroll);
    let ratio;
    if (!Number.isFinite(max) || max <= 0) ratio = 1;
    else if (!Number.isFinite(top)) ratio = 0;
    else ratio = Math.min(1, Math.max(0, top / max));
    const percent = Math.round(ratio * 100);
    const finished = percent === 100;
    const minutesLeft = finished ? 0 : Math.ceil(this.exactMinutes * (1 - ratio));
    this.progress = { percent, minutesLeft, finished };
    this.onUpdate(this.progress, this);
    return this.progress;
  }

  // Listens to scroll and resize, but measures at most once per animation frame.
  // Runs once straight away. Returns a function that removes the listeners again.
  bindScrollListener() {
    const view = this.view;
    if (!view || typeof view.addEventListener !== 'function') return () => {};
    const frame = typeof view.requestAnimationFrame === 'function' ? (fn) => view.requestAnimationFrame(fn) : (fn) => setTimeout(fn, 16);
    const cancel = typeof view.cancelAnimationFrame === 'function' ? (id) => view.cancelAnimationFrame(id) : (id) => clearTimeout(id);
    let pending = null;
    const tick = () => {
      pending = null;
      const { scrollTop, maxScroll } = this.measure();
      this.updateScrollProgress(scrollTop, maxScroll);
    };
    const queue = () => {
      if (pending === null) pending = frame(tick);
    };
    view.addEventListener('scroll', queue, { passive: true });
    view.addEventListener('resize', queue);
    tick();
    return () => {
      view.removeEventListener('scroll', queue);
      view.removeEventListener('resize', queue);
      if (pending !== null) cancel(pending);
      pending = null;
    };
  }
}

// Badge text for a given state, kept out of mount() so it can be tested.
export function badgeText({ percent, minutesLeft, finished }, totalMinutes) {
  if (!totalMinutes) return 'Nothing to read';
  if (finished) return `Finished | ${totalMinutes} min read`;
  if (percent === 0) return `${totalMinutes} min read`;
  return `${Math.max(1, minutesLeft)} min left`;
}

function mount(root) {
  const article = root.querySelector('#to-article');
  const bar = root.querySelector('#to-bar');
  const badge = root.querySelector('#to-badge');
  const section = root.querySelector('#to-section');
  const summary = root.querySelector('#to-summary');
  const live = root.querySelector('#to-live');
  const header = root.querySelector('.to-pin');
  const headings = [...article.querySelectorAll('h2, h3')];
  let wasFinished = false;

  const tracker = new TravelOdysseyReadingTracker({
    // The article is read once its last line is on screen, so the page footer does not hold the bar back.
    measure: () => ({
      scrollTop: window.scrollY,
      maxScroll: article.getBoundingClientRect().bottom + window.scrollY - window.innerHeight,
    }),
    onUpdate: (state) => {
      const { percent, minutesLeft, finished } = state;
      bar.style.setProperty('--to-progress', String(percent / 100));
      bar.setAttribute('aria-valuenow', String(percent));
      bar.setAttribute('aria-valuetext', finished ? 'Finished reading' : `${percent}% read, about ${minutesLeft} min left`);
      badge.textContent = badgeText(state, tracker.totalMinutes);
      root.classList.toggle('to-finished', finished);

      // The last heading that has passed under the pinned header is the section being read.
      // Once you scroll to the end, the last section counts even if its heading never got that high.
      const line = header.getBoundingClientRect().bottom + 8;
      const current = finished && window.scrollY > 0
        ? headings[headings.length - 1]
        : headings.filter((h) => h.getBoundingClientRect().top <= line).pop();
      section.textContent = current ? current.textContent : 'Introduction';

      // Announce the finish once per arrival, not on every scroll event.
      if (finished && !wasFinished) live.textContent = 'You reached the end of the guide.';
      if (!finished && wasFinished) live.textContent = '';
      wasFinished = finished;
    },
  });

  const estimate = () => {
    const pace = root.querySelector('input[name="to-pace"]:checked');
    const { words, minutes, wordsPerMinute } = tracker.computeReadTime(article.textContent, Number(pace?.value));
    summary.textContent = `${words.toLocaleString('en')} words, about ${minutes} min at ${wordsPerMinute} words a minute.`;
    const { scrollTop, maxScroll } = tracker.measure();
    tracker.updateScrollProgress(scrollTop, maxScroll);
  };

  root.querySelectorAll('input[name="to-pace"]').forEach((input) => input.addEventListener('change', estimate));
  estimate();
  tracker.bindScrollListener();
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-reading-tracker]');
  if (root) mount(root);
}

// Vortex Arena reading progress: a top progress bar plus a read-time estimate that counts down while you scroll.
// GamingEsportsHubReadingTracker takes the window as an option, so tests can hand it a fake one.

export const DEFAULT_WPM = 230;
const HAS_WORD_CHAR = /[\p{L}\p{N}]/u;

export class GamingEsportsHubReadingTracker {
  constructor({ view = globalThis.window, onProgress = () => {} } = {}) {
    this.view = view;
    this.onProgress = onProgress;
    this.words = 0;
    this.minutes = 0;
    this.exactMinutes = 0;
    this.progress = 0;
    this.measure = null;
    this.unbind = null;
  }

  // Counts words (a lone "-" or "·" is not a word) and rounds up to whole minutes, with 1 minute as the floor.
  computeReadTime(text, wordsPerMinute = DEFAULT_WPM) {
    const speed = Number.isFinite(wordsPerMinute) && wordsPerMinute > 0 ? wordsPerMinute : DEFAULT_WPM;
    const words = String(text ?? '').split(/\s+/).filter((part) => HAS_WORD_CHAR.test(part)).length;
    this.words = words;
    this.exactMinutes = words / speed;
    this.minutes = words ? Math.max(1, Math.ceil(this.exactMinutes)) : 0;
    return { words, minutes: this.minutes, wordsPerMinute: speed };
  }

  // maxScroll of 0 or less means the whole page fits on screen, so it counts as read.
  // Overscroll (negative or past the end, as on iOS) is clamped. Junk input reads as 0%.
  // Within 1px of the end counts as done, because zoomed pages can stop half a pixel short.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number(scrollTop);
    const max = Number(maxScroll);
    let ratio = 0;
    if (Number.isFinite(max) && max <= 0) ratio = 1;
    else if (Number.isFinite(max) && Number.isFinite(top)) ratio = Math.min(1, Math.max(0, top / max));
    this.progress = ratio;
    const done = ratio === 1 || (max > 0 && max - top <= 1);
    const percent = done ? 100 : Math.min(99, Math.round(ratio * 100));
    const minutesLeft = done ? 0 : Math.min(this.minutes, Math.ceil(this.exactMinutes * (1 - ratio)));
    const state = { ratio, percent, minutesLeft, done };
    this.onProgress(state);
    return state;
  }

  // Scroll and resize only queue one measurement per animation frame. Returns a function that unbinds.
  bindScrollListener() {
    const view = this.view;
    if (!view?.document) return () => {};
    this.unbind?.();
    const root = view.document.documentElement;
    let queued = false;
    const measure = () => {
      queued = false;
      return this.updateScrollProgress(view.scrollY, root.scrollHeight - root.clientHeight);
    };
    const schedule = () => {
      if (queued) return;
      queued = true;
      if (typeof view.requestAnimationFrame === 'function') view.requestAnimationFrame(measure);
      else measure();
    };
    view.addEventListener('scroll', schedule, { passive: true });
    view.addEventListener('resize', schedule);
    this.measure = measure;
    measure();
    this.unbind = () => {
      view.removeEventListener('scroll', schedule);
      view.removeEventListener('resize', schedule);
      this.measure = null;
      this.unbind = null;
    };
    return this.unbind;
  }
}

function mount() {
  const $ = (id) => document.getElementById(id);
  const body = $('article-body');
  const bar = $('read-progress');
  const fill = $('read-fill');
  const total = $('read-total');
  const left = $('read-left');
  const words = $('read-words');
  const speed = $('read-speed');
  const status = $('read-status');
  if (!body || !bar || !fill) return;

  let announced = false;
  const tracker = new GamingEsportsHubReadingTracker({
    onProgress: ({ percent, minutesLeft, done }) => {
      fill.style.transform = `scaleX(${percent / 100})`;
      bar.setAttribute('aria-valuenow', String(percent));
      bar.setAttribute('aria-valuetext', done ? `${percent}% read, finished` : `${percent}% read, about ${minutesLeft} min left`);
      left.textContent = done ? 'Finished' : `${minutesLeft} min left`;
      document.body.dataset.readDone = String(done);
      // Announce the end once per visit to it, not on every scroll frame.
      if (done && !announced) status.textContent = 'You reached the end of the article.';
      if (!done && announced) status.textContent = '';
      announced = done;
    },
  });

  const estimate = () => {
    const result = tracker.computeReadTime(body.textContent, Number(speed.value));
    total.textContent = `${result.minutes} min read`;
    words.textContent = `${result.words} words at ${result.wordsPerMinute} wpm`;
  };

  estimate();
  tracker.bindScrollListener();
  speed.addEventListener('change', () => {
    estimate();
    tracker.measure?.();
  });
}

if (typeof document !== 'undefined') mount();

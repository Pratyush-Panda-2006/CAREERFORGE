// ATLAS-METEO reading progress: a top bar that fills as you scroll the radar field guide, a read-time
// estimate that counts down, and the section you are in. WeatherRadarAtlasReadingTracker has no DOM code
// of its own: it gets the window as an option, so the tests can hand it a stand-in.

export const DEFAULT_WPM = 225;

// A word is a run of letters or digits. Joiners like 0.5, 1,500, m/s or towards-the-radar stay one word,
// and stray symbols ("|", "-", "->") are not counted.
const WORD = /[\p{L}\p{N}]+(?:['\u2019.,/-][\p{L}\p{N}]+)*/gu;

export function countWords(text) {
  return (String(text ?? '').match(WORD) ?? []).length;
}

// Index of the last section whose top is at or above y, or -1 when y is above the first one.
export function sectionIndexAt(tops, y) {
  let index = -1;
  for (let i = 0; i < tops.length; i += 1) {
    if (tops[i] <= y) index = i;
    else break;
  }
  return index;
}

export class WeatherRadarAtlasReadingTracker {
  constructor({ win = globalThis.window, onUpdate = () => {} } = {}) {
    this.win = win;
    this.onUpdate = onUpdate;
    this.words = 0;
    this.wordsPerMinute = DEFAULT_WPM;
    this.totalMinutes = 0;
    this.last = null;
    this.refresh = null;
    this.detach = null;
  }

  // Rounds up to whole minutes, so any text with words in it takes at least 1 minute. Empty text is 0.
  // A missing, zero, negative or non-numeric speed falls back to DEFAULT_WPM.
  computeReadTime(text, wordsPerMinute = DEFAULT_WPM) {
    const pace = Number(wordsPerMinute);
    this.wordsPerMinute = Number.isFinite(pace) && pace > 0 ? pace : DEFAULT_WPM;
    this.words = countWords(text);
    this.totalMinutes = this.words === 0 ? 0 : Math.max(1, Math.ceil(this.words / this.wordsPerMinute));
    return { words: this.words, minutes: this.totalMinutes, wordsPerMinute: this.wordsPerMinute };
  }

  // scrollTop: how far the page is scrolled. maxScroll: scrollHeight minus the viewport height.
  // maxScroll <= 0 means the whole guide fits on screen, so it counts as read. Negative scrollTop
  // (rubber-band overscroll) and values past the end are clamped. Non-numbers read as 0%.
  // The last pixel counts as the end, because zoomed pages can stop a fraction short.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number(scrollTop);
    const max = Number(maxScroll);
    let ratio = 0;
    if (Number.isFinite(max) && max <= 0) ratio = 1;
    else if (Number.isFinite(max) && Number.isFinite(top)) ratio = Math.min(1, Math.max(0, top / max));

    const finished = ratio === 1 || (max > 0 && max - top < 1);
    const percent = finished ? 100 : Math.min(99, Math.floor(ratio * 100));
    const wordsLeft = finished ? 0 : Math.ceil(this.words * (1 - ratio));
    const minutesLeft = wordsLeft === 0 ? 0 : Math.ceil(wordsLeft / this.wordsPerMinute);

    this.last = { ratio, percent, minutesLeft, finished };
    this.onUpdate(this.last);
    return this.last;
  }

  // Scroll and resize events only queue a measurement; at most one runs per animation frame.
  // Measures once straight away. Returns a function that removes the listeners again.
  bindScrollListener() {
    const win = this.win;
    if (!win || !win.document) return () => {};
    this.detach?.();

    const root = win.document.scrollingElement ?? win.document.documentElement;
    let pending = false;
    const measure = () => {
      pending = false;
      return this.updateScrollProgress(win.scrollY, root.scrollHeight - root.clientHeight);
    };
    const queue = () => {
      if (pending) return;
      pending = true;
      if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(measure);
      else measure();
    };

    win.addEventListener('scroll', queue, { passive: true });
    win.addEventListener('resize', queue);
    this.refresh = measure;
    measure();

    this.detach = () => {
      win.removeEventListener('scroll', queue);
      win.removeEventListener('resize', queue);
      this.refresh = null;
      this.detach = null;
    };
    return this.detach;
  }
}

function mount() {
  const $ = (id) => document.getElementById(id);
  const body = $('guide-body');
  const track = $('rp-track');
  const fill = $('rp-fill');
  const status = $('rp-status');
  const speed = $('rp-speed');
  if (!body || !track || !fill) return;

  const header = document.querySelector('.rp-header');
  const headings = [...body.querySelectorAll('h2[id]')];
  const tocLinks = new Map([...document.querySelectorAll('.guide-toc a')].map((a) => [a.hash.slice(1), a]));
  let current = null;
  let reachedEnd = false;

  const showSection = (finished) => {
    // A heading counts as "current" once it has moved up under the sticky header. The last sections
    // are too short to ever scroll that far, so at the end of the page the last one wins.
    const line = window.scrollY + header.offsetHeight + 24;
    const tops = headings.map((h) => h.getBoundingClientRect().top + window.scrollY);
    const index = finished ? headings.length - 1 : sectionIndexAt(tops, line);
    const heading = headings[index] ?? null;
    if (heading === current) return;
    tocLinks.get(current?.id)?.removeAttribute('aria-current');
    current = heading;
    $('rp-section').textContent = heading ? heading.textContent : 'Introduction';
    tocLinks.get(heading?.id)?.setAttribute('aria-current', 'location');
  };

  const tracker = new WeatherRadarAtlasReadingTracker({
    onUpdate: ({ percent, minutesLeft, finished }) => {
      fill.style.transform = `scaleX(${percent / 100})`;
      track.setAttribute('aria-valuenow', String(percent));
      track.setAttribute('aria-valuetext', finished ? '100% read, finished' : `${percent}% read, about ${minutesLeft} min left`);
      $('rp-left').textContent = finished ? 'Finished' : `${minutesLeft} min left`;
      document.body.dataset.finished = String(finished);
      // Say it once when the end is reached, not on every frame spent there.
      if (finished !== reachedEnd) status.textContent = finished ? 'You reached the end of the guide.' : '';
      reachedEnd = finished;
      showSection(finished);
    },
  });

  const estimate = () => {
    const { words, minutes, wordsPerMinute } = tracker.computeReadTime(body.textContent, Number(speed.value));
    $('rp-total').textContent = `${minutes} min read`;
    $('rp-words').textContent = `${words.toLocaleString()} words at ${wordsPerMinute} wpm`;
  };

  const syncHeaderHeight = () => {
    document.documentElement.style.setProperty('--rp-head', `${header.offsetHeight}px`);
  };

  estimate();
  syncHeaderHeight();
  tracker.bindScrollListener();
  window.addEventListener('resize', syncHeaderHeight);
  speed.addEventListener('change', () => {
    estimate();
    tracker.refresh?.();
  });
}

if (typeof document !== 'undefined') mount();

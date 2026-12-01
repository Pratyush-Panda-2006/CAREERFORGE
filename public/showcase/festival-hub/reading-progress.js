// Reading progress bar and read-time estimate for the Pulse Wave survival guide.
// The class only works with numbers and an injectable window, so it runs under node --test.

const DEFAULT_WPM = 230;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

export class FestivalHubReadingTracker {
  constructor({ wordsPerMinute = DEFAULT_WPM, onProgress = () => {} } = {}) {
    this.wordsPerMinute = wordsPerMinute > 0 && Number.isFinite(wordsPerMinute) ? wordsPerMinute : DEFAULT_WPM;
    this.onProgress = onProgress;
    this.exactMinutes = 0;
    this.ratio = 0;
  }

  // Any text with at least one word takes at least a minute; an empty page takes none.
  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const speed = wordsPerMinute > 0 && Number.isFinite(wordsPerMinute) ? wordsPerMinute : DEFAULT_WPM;
    const words = (String(text ?? '').match(/\S+/g) || []).length;
    this.exactMinutes = words / speed;
    return { words, minutes: words ? Math.max(1, Math.ceil(this.exactMinutes)) : 0 };
  }

  // maxScroll is how far the page can scroll. When it is 0 or less the whole text
  // already fits on screen, so it counts as read.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number.isFinite(scrollTop) ? scrollTop : 0;
    this.ratio = Number.isFinite(maxScroll) && maxScroll > 0 ? clamp01(top / maxScroll) : 1;
    const percent = Math.round(this.ratio * 100);
    const state = {
      percent,
      done: percent === 100,
      minutesLeft: Math.ceil(this.exactMinutes * (1 - this.ratio)),
    };
    this.onProgress(state);
    return state;
  }

  // Measures once right away, then at most once per animation frame however many
  // scroll events arrive. Returns a function that removes the listeners again.
  bindScrollListener(view = globalThis.window) {
    const root = view.document.documentElement;
    let queued = false;
    const measure = () => {
      queued = false;
      this.updateScrollProgress(view.scrollY, root.scrollHeight - view.innerHeight);
    };
    const schedule = () => {
      if (queued) return;
      queued = true;
      view.requestAnimationFrame(measure);
    };
    view.addEventListener('scroll', schedule, { passive: true });
    view.addEventListener('resize', schedule);
    measure();
    return () => {
      view.removeEventListener('scroll', schedule);
      view.removeEventListener('resize', schedule);
    };
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const bar = $('rp-bar');
  const fill = $('rp-fill');
  const left = $('rp-left');
  const articleText = $('rp-article').textContent;
  let lastPercent = -1;

  const tracker = new FestivalHubReadingTracker({
    onProgress: ({ percent, done, minutesLeft }) => {
      fill.style.transform = `scaleX(${percent / 100})`;
      if (percent === lastPercent) return;
      lastPercent = percent;
      const remaining = done ? 'Finished' : `${minutesLeft < 1 ? 'Under 1' : minutesLeft} min left`;
      bar.setAttribute('aria-valuenow', String(percent));
      bar.setAttribute('aria-valuetext', `${percent}% read, ${remaining.toLowerCase()}`);
      left.textContent = remaining;
    },
  });

  const estimate = () => {
    const { words, minutes } = tracker.computeReadTime(articleText, Number($('rp-speed').value));
    $('rp-badge').textContent = `${minutes} min read`;
    $('rp-badge').title = `${words} words`;
    lastPercent = -1;
    tracker.updateScrollProgress(window.scrollY, document.documentElement.scrollHeight - window.innerHeight);
  };

  $('rp-speed').addEventListener('change', estimate);
  estimate();
  tracker.bindScrollListener(window);
}

const DEFAULT_WPM = 220;

export class VirtualMuseum3dReadingTracker {
  constructor({ wordsPerMinute = DEFAULT_WPM, onProgress = () => {} } = {}) {
    this.wordsPerMinute = wordsPerMinute > 0 ? wordsPerMinute : DEFAULT_WPM;
    this.onProgress = onProgress;
    this.totalMinutes = 0;
    this.percent = 0;
  }

  // Whole minutes, rounded up, so a 30 second text still says "1 min". An empty text is 0.
  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const speed = Number.isFinite(wordsPerMinute) && wordsPerMinute > 0 ? wordsPerMinute : DEFAULT_WPM;
    const words = String(text ?? '').split(/\s+/).filter(Boolean).length;
    const minutes = Math.ceil(words / speed);
    this.totalMinutes = minutes;
    return { words, minutes };
  }

  // A page that cannot scroll is fully in view, so it counts as read.
  updateScrollProgress(scrollTop, maxScroll) {
    let ratio = 1;
    if (Number.isFinite(maxScroll) && maxScroll > 0) {
      ratio = Number.isFinite(scrollTop) ? scrollTop / maxScroll : 0;
    }
    ratio = Math.min(1, Math.max(0, ratio));
    this.percent = Math.round(ratio * 100);
    const state = {
      percent: this.percent,
      minutesLeft: this.percent === 100 ? 0 : Math.ceil(this.totalMinutes * (1 - ratio)),
    };
    this.onProgress(state);
    return state;
  }

  // Measures once right away, then at most once per animation frame while scrolling or resizing.
  // Returns a function that removes the listeners again.
  bindScrollListener(view = globalThis.window) {
    const root = view.document.documentElement;
    let pending = false;
    const measure = () => {
      pending = false;
      this.updateScrollProgress(root.scrollTop, root.scrollHeight - root.clientHeight);
    };
    const onScroll = () => {
      if (pending) return;
      pending = true;
      view.requestAnimationFrame(measure);
    };
    view.addEventListener('scroll', onScroll, { passive: true });
    view.addEventListener('resize', onScroll);
    measure();
    return () => {
      view.removeEventListener('scroll', onScroll);
      view.removeEventListener('resize', onScroll);
    };
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const bar = $('progress');
  const tracker = new VirtualMuseum3dReadingTracker({
    onProgress: ({ percent, minutesLeft }) => {
      const left = percent === 100 ? 'finished' : `about ${minutesLeft} min left`;
      $('progress-fill').style.transform = `scaleX(${percent / 100})`;
      bar.setAttribute('aria-valuenow', String(percent));
      bar.setAttribute('aria-valuetext', `${percent}% read, ${left}`);
      $('time-left').textContent = percent === 100 ? 'Finished' : `${minutesLeft} min left`;
    },
  });
  const { words, minutes } = tracker.computeReadTime($('article').innerText);
  $('read-time').textContent = `${minutes} min read`;
  $('read-time').title = `${words} words at ${tracker.wordsPerMinute} words per minute`;
  tracker.bindScrollListener(window);
}

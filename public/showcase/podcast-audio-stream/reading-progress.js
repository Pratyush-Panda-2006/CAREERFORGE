// Reading progress bar and read-time estimate for Waveform show notes (Podcast Audio Stream).
// PodcastAudioStreamReadingTracker does the maths in computeReadTime and updateScrollProgress.
// bindScrollListener hooks it to scroll and resize with at most one update per frame. The
// event target, the frame scheduler and the measuring function are injectable for tests.

export const DEFAULT_WORDS_PER_MINUTE = 230;

// A "word" needs at least one letter or digit, so lone separators like "-" or "/" do not count.
export function countWords(text) {
  const parts = String(text ?? '').split(/\s+/);
  return parts.reduce((total, part) => total + (/[\p{L}\p{N}]/u.test(part) ? 1 : 0), 0);
}

const validSpeed = (wpm) => (Number.isFinite(Number(wpm)) && Number(wpm) > 0 ? Number(wpm) : DEFAULT_WORDS_PER_MINUTE);

export class PodcastAudioStreamReadingTracker {
  constructor({
    wordsPerMinute = DEFAULT_WORDS_PER_MINUTE,
    eventTarget = globalThis.window,
    measure = () => ({ scrollTop: 0, maxScroll: 0 }),
    onUpdate = () => {},
    requestFrame = (fn) => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(fn) : setTimeout(fn, 16)),
    cancelFrame = (id) => (globalThis.cancelAnimationFrame ? globalThis.cancelAnimationFrame(id) : clearTimeout(id)),
  } = {}) {
    this.wordsPerMinute = validSpeed(wordsPerMinute);
    this.eventTarget = eventTarget;
    this.measure = measure;
    this.onUpdate = onUpdate;
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.totalMinutes = 0;
    this.progress = 0;
    this.pendingFrame = null;
    this.detach = null;
  }

  // Estimated minutes to read `text`, rounded up so a 1.2 minute read shows as 2 min.
  // Empty text is 0 minutes. A zero, negative or missing speed uses the default 230 wpm.
  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const wpm = validSpeed(wordsPerMinute);
    const words = countWords(text);
    const minutes = words === 0 ? 0 : Math.ceil(words / wpm);
    this.wordsPerMinute = wpm;
    this.totalMinutes = minutes;
    return { words, minutes, wordsPerMinute: wpm };
  }

  // Turns a scroll offset into progress from 0 to 100 plus the minutes still left.
  // Overscroll above the top (negative) is 0 and anything past the end is 100. With nothing
  // to scroll (maxScroll 0 or less) the whole text already fits on screen, so it is 100.
  // The percent is floored to one decimal, so it never shows 100 before the real end.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number(scrollTop);
    const max = Number(maxScroll);
    let ratio;
    if (!Number.isFinite(max) || max <= 0) ratio = 1;
    else if (!Number.isFinite(top) || top <= 0) ratio = 0;
    else ratio = Math.min(1, top / max);

    this.progress = ratio === 1 ? 100 : Math.floor(ratio * 1000) / 10;
    const state = {
      percent: this.progress,
      remainingMinutes: ratio === 1 ? 0 : Math.ceil(this.totalMinutes * (1 - ratio)),
      totalMinutes: this.totalMinutes,
      finished: ratio === 1,
    };
    this.onUpdate(state);
    return state;
  }

  // Starts listening to scroll and resize. Bursts of events share one animation frame.
  // Returns a function that stops listening; calling bind again while bound reuses it.
  bindScrollListener() {
    if (this.detach) return this.detach;
    const queue = () => {
      if (this.pendingFrame !== null) return;
      this.pendingFrame = this.requestFrame(() => {
        this.pendingFrame = null;
        const { scrollTop, maxScroll } = this.measure();
        this.updateScrollProgress(scrollTop, maxScroll);
      });
    };
    const options = { passive: true };
    this.eventTarget.addEventListener('scroll', queue, options);
    this.eventTarget.addEventListener('resize', queue, options);
    queue();
    this.detach = () => {
      this.eventTarget.removeEventListener('scroll', queue, options);
      this.eventTarget.removeEventListener('resize', queue, options);
      if (this.pendingFrame !== null) this.cancelFrame(this.pendingFrame);
      this.pendingFrame = null;
      this.detach = null;
    };
    return this.detach;
  }
}

// Progress starts when the article's top slides under the sticky bar and ends when its
// last line reaches the bottom of the window.
export function articleScrollRange(win, article, barHeight) {
  const box = article.getBoundingClientRect();
  return {
    scrollTop: barHeight - box.top,
    maxScroll: box.height - (win.innerHeight - barHeight),
  };
}

export function mountReadingTracker(doc, win) {
  const article = doc.getElementById('wf-article');
  const bar = doc.getElementById('wf-reader-bar');
  const track = doc.getElementById('wf-progress');
  const fill = doc.getElementById('wf-fill');
  const readTime = doc.getElementById('wf-read-time');
  const timeLeft = doc.getElementById('wf-time-left');
  const now = doc.getElementById('wf-now');
  const speed = doc.getElementById('wf-speed');
  const headings = [...article.querySelectorAll('h2')];

  const barHeight = () => bar.getBoundingClientRect().height;
  const measure = () => articleScrollRange(win, article, barHeight());

  // The chapter whose heading most recently passed under the sticky bar. At the very end
  // the last chapter counts even if its heading never reached the top.
  const currentChapter = (finished) => {
    const line = barHeight() + 12;
    let current = null;
    for (const heading of headings) {
      if (heading.getBoundingClientRect().top <= line) current = heading;
    }
    if (finished && current) current = headings[headings.length - 1];
    return current ? current.textContent.replace(/^\s*\d{2}:\d{2}\s*/, '').trim() : '';
  };

  let lastText = '';

  const tracker = new PodcastAudioStreamReadingTracker({
    eventTarget: win,
    measure,
    onUpdate({ percent, remainingMinutes, finished }) {
      fill.style.transform = `scaleX(${percent / 100})`;
      const chapter = currentChapter(finished);
      now.textContent = chapter ? `Now reading: ${chapter}` : '';
      // The bar moves every frame, but the ARIA values and badge only change per whole percent.
      const whole = Math.floor(percent);
      const text = finished ? '100% read, finished' : `${whole}% read, about ${remainingMinutes} min left`;
      if (text === lastText) return;
      lastText = text;
      track.setAttribute('aria-valuenow', String(whole));
      track.setAttribute('aria-valuetext', text);
      timeLeft.textContent = finished ? 'Finished' : `${remainingMinutes} min left`;
      timeLeft.classList.toggle('wf-badge-done', finished);
    },
  });

  const estimate = () => {
    const { words, minutes } = tracker.computeReadTime(article.textContent, Number(speed.value));
    readTime.textContent = `${minutes} min read`;
    doc.getElementById('wf-words').textContent = `${words.toLocaleString('en-US')} words`;
    const { scrollTop, maxScroll } = measure();
    tracker.updateScrollProgress(scrollTop, maxScroll);
  };

  speed.addEventListener('change', estimate);
  estimate();
  tracker.bindScrollListener();
  return tracker;
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  mountReadingTracker(document, window);
}

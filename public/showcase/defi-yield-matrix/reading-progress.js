// Reading progress bar and read-time estimate for YIELD MATRIX guides.
// The tracker gets its scroll target, scroller and frame scheduler from the caller,
// so the maths and the throttling can be tested in Node without a browser.

export const DEFAULT_WPM = 200;

export function countWords(text) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  return words.length;
}

// Index of the section being read: the last heading whose top has passed the line just under
// the sticky bar. Returns -1 while the reader is still above the first heading.
export function findCurrentSection(headingTops, scrollTop, offset = 0) {
  let current = -1;
  headingTops.forEach((top, index) => {
    if (Number.isFinite(top) && top <= scrollTop + offset) current = index;
  });
  return current;
}

export class DefiYieldMatrixReadingTracker {
  constructor({
    target = globalThis.window,
    scroller = globalThis.document?.documentElement,
    text = '',
    wordsPerMinute = DEFAULT_WPM,
    onUpdate = () => {},
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
  } = {}) {
    this.target = target;
    this.scroller = scroller;
    this.wordsPerMinute = wordsPerMinute;
    this.onUpdate = onUpdate;
    this.requestFrame = requestFrame ?? ((callback) => callback());
    this.pending = false;
    this.state = { percent: 0, totalMinutes: 0, remainingMinutes: 0 };
    this.setText(text);
  }

  // Whole minutes needed to read `text`. Any text with words takes at least 1 minute,
  // empty text takes 0, and a missing or broken speed falls back to 200 words per minute.
  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const words = countWords(text);
    if (!words) return 0;
    const speed = Number(wordsPerMinute) > 0 ? Number(wordsPerMinute) : DEFAULT_WPM;
    return Math.max(1, Math.ceil(words / speed));
  }

  setText(text) {
    this.text = String(text ?? '');
    this.state.totalMinutes = this.computeReadTime(this.text);
    return this.state.totalMinutes;
  }

  setSpeed(wordsPerMinute) {
    this.wordsPerMinute = Number(wordsPerMinute) > 0 ? Number(wordsPerMinute) : DEFAULT_WPM;
    this.setText(this.text);
    return this.updateScrollProgress(this.state.scrollTop ?? 0, this.state.maxScroll ?? 0);
  }

  // Turns a scroll position into a 0 to 100 percentage and the minutes still left.
  // When the page cannot scroll (maxScroll 0 or less) everything is already on screen, so it reads 100.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number.isFinite(Number(scrollTop)) ? Math.max(0, Number(scrollTop)) : 0;
    const max = Number.isFinite(Number(maxScroll)) ? Number(maxScroll) : 0;
    const fraction = max > 0 ? Math.min(1, top / max) : 1;
    const percent = Math.round(fraction * 1000) / 10;
    const remainingMinutes = Math.ceil(this.state.totalMinutes * (1 - fraction) - 1e-9);
    this.state = { ...this.state, scrollTop: top, maxScroll: max, percent, remainingMinutes: Math.max(0, remainingMinutes) };
    this.onUpdate(this.state);
    return this.state;
  }

  measure() {
    const { scrollTop = 0, scrollHeight = 0, clientHeight = 0 } = this.scroller ?? {};
    return this.updateScrollProgress(scrollTop, scrollHeight - clientHeight);
  }

  // Scroll events fire many times per frame, so they only queue one measure per animation frame.
  // Returns a function that removes the listeners again.
  bindScrollListener() {
    const schedule = () => {
      if (this.pending) return;
      this.pending = true;
      this.requestFrame(() => {
        this.pending = false;
        this.measure();
      });
    };
    this.target?.addEventListener('scroll', schedule, { passive: true });
    this.target?.addEventListener('resize', schedule);
    this.measure();
    return () => {
      this.target?.removeEventListener('scroll', schedule);
      this.target?.removeEventListener('resize', schedule);
    };
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const bar = $('progress');
  const fill = $('progress-fill');
  let lastMilestone = 0;

  const render = (state) => {
    fill.style.transform = `scaleX(${state.percent / 100})`;
    bar.setAttribute('aria-valuenow', String(Math.round(state.percent)));
    bar.setAttribute('aria-valuetext', `${Math.round(state.percent)}% read`);
    $('total').textContent = `${state.totalMinutes} min read`;
    $('left').textContent = state.percent >= 100 ? 'Finished' : `${state.remainingMinutes} min left`;

    // Screen readers hear a short note at each quarter instead of every scroll tick.
    const milestone = Math.floor(state.percent / 25) * 25;
    if (milestone !== lastMilestone) {
      lastMilestone = milestone;
      const message = milestone ? `${milestone}% of the article read.` : 'Back at the start of the article.';
      $('status').textContent = milestone >= 100 ? 'You reached the end of the article.' : message;
    }
  };

  // The sticky bar also names the section in view, so readers know where they are in the guide.
  const headings = [...document.querySelectorAll('#article h2')];
  const header = document.querySelector('.reader-bar');
  let lastSection = null;
  // The reading line sits a third of the way down the window. The last sections can never
  // scroll up to the bar, so the bottom of the page always counts as the last section.
  const renderSection = ({ scrollTop = 0, maxScroll = 0, percent = 0 }) => {
    const tops = headings.map((h) => h.getBoundingClientRect().top + scrollTop);
    const line = header.offsetHeight + window.innerHeight / 3;
    const atBottom = maxScroll > 0 && percent >= 100;
    const index = atBottom ? headings.length - 1 : findCurrentSection(tops, scrollTop, line);
    const name = index < 0 ? 'Introduction' : headings[index].textContent;
    if (name !== lastSection) {
      lastSection = name;
      $('section').textContent = name;
    }
  };

  const tracker = new DefiYieldMatrixReadingTracker({
    text: $('article').textContent,
    wordsPerMinute: Number($('speed').value),
    onUpdate: (state) => {
      render(state);
      renderSection(state);
    },
  });

  $('words').textContent = `${countWords($('article').textContent)} words`;
  $('speed').addEventListener('change', () => tracker.setSpeed($('speed').value));
  tracker.bindScrollListener();
}

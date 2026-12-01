// Prisma Docs reading progress: a sticky bar that tracks how far you are through the guide
// (not the whole page), a read-time badge and a "now reading" section label.
// The class takes its scroll source and frame scheduler as options, so it runs in Node too.

export const DEFAULT_WPM = 200;

export function countWords(text) {
  const words = String(text ?? '').match(/\S+/g);
  return words ? words.length : 0;
}

// Index of the section being read: the last heading whose top has passed `line` (pixels from
// the top of the viewport). Before the first heading it is -1.
export function currentSectionIndex(headingTops, line = 0) {
  let index = -1;
  (headingTops ?? []).forEach((top, i) => {
    if (Number.isFinite(top) && top <= line) index = i;
  });
  return index;
}

// Scroll position measured over the article only: 0 when its top meets the sticky header,
// maxScroll when its bottom reaches the bottom of the window.
export function articleMetrics(article, headerHeight = 0) {
  const top = article.getBoundingClientRect().top + window.scrollY - headerHeight;
  const bottom = article.getBoundingClientRect().bottom + window.scrollY - window.innerHeight;
  return { scrollTop: window.scrollY - top, maxScroll: bottom - top };
}

export class DocsPortalReadingTracker {
  constructor({
    wordsPerMinute = DEFAULT_WPM,
    onUpdate = null,
    scrollTarget = globalThis.window,
    getMetrics = () => ({ scrollTop: 0, maxScroll: 0 }),
    requestFrame = (callback) => globalThis.requestAnimationFrame(callback),
  } = {}) {
    this.wordsPerMinute = wordsPerMinute;
    this.onUpdate = onUpdate;
    this.scrollTarget = scrollTarget;
    this.getMetrics = getMetrics;
    this.requestFrame = requestFrame;
    this.words = 0;
    this.totalMinutes = 0;
    this.progress = 0;
    this.unbind = null;
  }

  // Whole minutes to read `text`: 0 for no words, otherwise at least 1. Speeds that are not a
  // positive finite number fall back to DEFAULT_WPM.
  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const speed = Number(wordsPerMinute);
    const wpm = Number.isFinite(speed) && speed > 0 ? speed : DEFAULT_WPM;
    this.words = countWords(text);
    this.totalMinutes = this.words ? Math.max(1, Math.ceil(this.words / wpm)) : 0;
    return this.totalMinutes;
  }

  remainingMinutes(progress = this.progress) {
    if (!this.totalMinutes || progress >= 100) return 0;
    return Math.ceil(this.totalMinutes * (1 - Math.max(0, progress) / 100));
  }

  // Whole percent read, clamped to 0-100. Before the article starts (negative scrollTop) it is 0,
  // past its end it is 100, and if there is nothing to scroll (maxScroll <= 0) it is 0.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number(scrollTop);
    const max = Number(maxScroll);
    const ratio = Number.isFinite(top) && Number.isFinite(max) && max > 0 ? top / max : 0;
    this.progress = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
    this.onUpdate?.({ progress: this.progress, remaining: this.remainingMinutes(), total: this.totalMinutes });
    return this.progress;
  }

  // Passive scroll and resize listeners that measure at most once per animation frame, plus one
  // run straight away. Binding again replaces the old listeners. Returns an unbind function.
  bindScrollListener(target = this.scrollTarget) {
    this.unbind?.();
    if (typeof target?.addEventListener !== 'function') return () => {};

    let pending = false;
    const onScroll = () => {
      if (pending) return;
      pending = true;
      this.requestFrame(() => {
        pending = false;
        const { scrollTop, maxScroll } = this.getMetrics();
        this.updateScrollProgress(scrollTop, maxScroll);
      });
    };

    target.addEventListener('scroll', onScroll, { passive: true });
    target.addEventListener('resize', onScroll, { passive: true });
    onScroll();
    this.unbind = () => {
      target.removeEventListener('scroll', onScroll);
      target.removeEventListener('resize', onScroll);
      this.unbind = null;
    };
    return this.unbind;
  }
}

// ---- Page wiring (browser only) ----

if (typeof document !== 'undefined') {
  const header = document.querySelector('.rp-top');
  const article = document.getElementById('rp-article');
  const bar = document.getElementById('rp-bar');
  const fill = document.getElementById('rp-fill');
  const badge = document.getElementById('rp-time');
  const left = document.getElementById('rp-left');
  const words = document.getElementById('rp-words');
  const section = document.getElementById('rp-section');
  const headings = [...article.querySelectorAll('h2')];

  const tracker = new DocsPortalReadingTracker({
    getMetrics: () => articleMetrics(article, header.offsetHeight),
    onUpdate: ({ progress, remaining, total }) => {
      fill.style.transform = `scaleX(${progress / 100})`;
      bar.setAttribute('aria-valuenow', String(progress));
      bar.setAttribute('aria-valuetext', progress >= 100
        ? 'Guide finished'
        : `${progress}% of the guide read, about ${remaining} minute${remaining === 1 ? '' : 's'} left`);
      badge.textContent = `${total} min read`;
      left.textContent = progress >= 100 ? 'Done' : `${remaining} min left`;
      left.dataset.done = String(progress >= 100);

      // A heading counts as "being read" once it passes the reading line. The line starts just
      // under the header and slides down the window near the end (squared, so it barely moves
      // early on). That way the last sections, which can never scroll up to the header, still
      // get their turn.
      const start = header.offsetHeight + 24;
      const line = start + (window.innerHeight - start) * (progress / 100) ** 2;
      const index = currentSectionIndex(headings.map((h) => h.getBoundingClientRect().top), line);
      section.textContent = index === -1 ? 'Introduction' : headings[index].textContent;
    },
  });

  tracker.computeReadTime(article.textContent);
  words.textContent = `${tracker.words.toLocaleString('en-US')} words at ${tracker.wordsPerMinute} words per minute`;
  tracker.bindScrollListener(window);
}

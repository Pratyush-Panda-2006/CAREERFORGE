/**
 * ORBITER-X - reading progress bar and read-time estimate for a mission briefing.
 * AerospaceOrbiterReadingTracker does the maths without touching the DOM, and
 * bindScrollListener() only needs something with addEventListener and scroll sizes,
 * so the whole class runs in Node tests with a fake window.
 */

export const DEFAULT_WPM = 200;

const validSpeed = (wpm) => (Number.isFinite(wpm) && wpm > 0 ? wpm : DEFAULT_WPM);

export function countWords(text) {
  const words = String(text ?? '').trim().split(/\s+/);
  return words[0] === '' ? 0 : words.length;
}

export class AerospaceOrbiterReadingTracker {
  constructor({ onProgress = null, wordsPerMinute = DEFAULT_WPM } = {}) {
    this.onProgress = onProgress;
    this.wordsPerMinute = validSpeed(wordsPerMinute);
    this.words = 0;
    this.exactMinutes = 0;
    this.progress = 0;
  }

  // Whole minutes, rounded up, and never "0 min" for text that has words in it.
  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const speed = validSpeed(wordsPerMinute);
    this.wordsPerMinute = speed;
    this.words = countWords(text);
    this.exactMinutes = this.words / speed;
    return { words: this.words, wordsPerMinute: speed, minutes: Math.ceil(this.exactMinutes) };
  }

  // A page too short to scroll counts as fully read. Overscroll and bad numbers are clamped,
  // and the last pixel counts as the end because zoomed pages can stop half a pixel short.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number(scrollTop);
    const max = Number(maxScroll);
    let ratio = 1;
    if (Number.isFinite(max) && max > 0) {
      ratio = Number.isFinite(top) ? Math.min(1, Math.max(0, top / max)) : 0;
      if (max - top <= 1) ratio = 1;
    }
    const done = ratio === 1;
    this.progress = ratio;
    const state = {
      ratio,
      percent: done ? 100 : Math.floor(ratio * 100),
      minutesLeft: done ? 0 : Math.ceil(this.exactMinutes * (1 - ratio)),
      done,
    };
    this.onProgress?.(state);
    return state;
  }

  // Works with window or a scrolling element. Scroll and resize events are batched to one
  // update per animation frame. Reports once straight away and returns an unbind function.
  bindScrollListener(target = globalThis.window, { raf } = {}) {
    if (!target?.addEventListener) return () => {};
    const isWindow = 'innerHeight' in target && 'document' in target;
    const frame = raf ?? target.requestAnimationFrame?.bind(target) ?? globalThis.requestAnimationFrame ?? ((fn) => setTimeout(fn, 16));
    const measure = () => {
      if (isWindow) {
        const root = target.document.documentElement;
        return this.updateScrollProgress(target.scrollY, root.scrollHeight - target.innerHeight);
      }
      return this.updateScrollProgress(target.scrollTop, target.scrollHeight - target.clientHeight);
    };
    let queued = false;
    const schedule = () => {
      if (queued) return;
      queued = true;
      frame(() => {
        queued = false;
        measure();
      });
    };
    const resizeTarget = isWindow ? target : globalThis.window;
    target.addEventListener('scroll', schedule, { passive: true });
    resizeTarget?.addEventListener?.('resize', schedule);
    measure();
    return () => {
      target.removeEventListener('scroll', schedule);
      resizeTarget?.removeEventListener?.('resize', schedule);
    };
  }
}

function initReadingPage() {
  const $ = (id) => document.getElementById(id);
  const article = $('briefing');
  if (!article) return;
  const bar = $('readBar');
  const fill = $('readFill');
  const badge = $('readBadge');
  const left = $('readLeft');

  const tracker = new AerospaceOrbiterReadingTracker({
    onProgress: ({ percent, minutesLeft, done }) => {
      fill.style.transform = `scaleX(${percent / 100})`;
      bar.setAttribute('aria-valuenow', String(percent));
      const remaining = done ? 'finished' : `about ${minutesLeft} min left`;
      bar.setAttribute('aria-valuetext', `${percent}% read, ${remaining}`);
      left.textContent = done ? 'Finished' : `${minutesLeft} min left`;
      bar.classList.toggle('is-done', done);
    },
  });

  const estimate = () => {
    const { minutes, words } = tracker.computeReadTime(article.textContent, Number($('readSpeed').value));
    badge.textContent = `${minutes} min read`;
    badge.title = `${words} words at ${tracker.wordsPerMinute} words per minute`;
  };

  estimate();
  tracker.bindScrollListener(window);
  $('readSpeed').addEventListener('change', () => {
    estimate();
    tracker.updateScrollProgress(window.scrollY, document.documentElement.scrollHeight - window.innerHeight);
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initReadingPage);
  else initReadingPage();
}

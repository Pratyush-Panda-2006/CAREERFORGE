const FALLBACK_WPM = 200;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

// Index of the last section whose heading has scrolled past the line `offset` px below the top.
// tops are heading positions relative to the viewport. Returns -1 before the first heading.
export function activeSectionIndex(tops, offset = 0) {
  let active = -1;
  tops.forEach((top, index) => {
    if (top - offset <= 0) active = index;
  });
  return active;
}

export class VrMetaverseHubReadingTracker {
  constructor({ wordsPerMinute = FALLBACK_WPM, onProgress = () => {} } = {}) {
    this.wordsPerMinute = Number.isFinite(wordsPerMinute) && wordsPerMinute > 0 ? wordsPerMinute : FALLBACK_WPM;
    this.onProgress = onProgress;
    this.readTime = { words: 0, minutes: 0 };
    this.progress = 0;
  }

  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const wpm = Number.isFinite(wordsPerMinute) && wordsPerMinute > 0 ? wordsPerMinute : FALLBACK_WPM;
    const words = (String(text ?? '').match(/\S+/g) ?? []).length;
    this.readTime = { words, minutes: words === 0 ? 0 : Math.max(1, Math.ceil(words / wpm)) };
    return { ...this.readTime };
  }

  // Short pages (maxScroll <= 0) are already fully visible, so they report 100%.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number.isFinite(scrollTop) ? scrollTop : 0;
    const ratio = Number.isFinite(maxScroll) && maxScroll > 0 ? clamp01(top / maxScroll) : 1;
    const percent = Math.round(ratio * 100);
    this.progress = percent;
    const remaining = percent >= 100 ? 0 : Math.ceil(this.readTime.minutes * (1 - ratio));
    const result = { percent, remainingMinutes: remaining };
    this.onProgress(result);
    return result;
  }

  // One measurement per animation frame at most, however fast the scroll events arrive.
  bindScrollListener(win = globalThis.window) {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const doc = win.document.documentElement;
      this.updateScrollProgress(win.scrollY, doc.scrollHeight - win.innerHeight);
    };
    const request = () => {
      if (!frame) frame = win.requestAnimationFrame(measure) || 1;
    };
    win.addEventListener('scroll', request, { passive: true });
    win.addEventListener('resize', request);
    measure();
    return () => {
      if (frame && win.cancelAnimationFrame) win.cancelAnimationFrame(frame);
      frame = 0;
      win.removeEventListener('scroll', request);
      win.removeEventListener('resize', request);
    };
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const meter = $('meter');
  const headings = [...document.querySelectorAll('#guide h2')];
  const header = document.querySelector('.topbar');

  const tracker = new VrMetaverseHubReadingTracker({
    onProgress: ({ percent, remainingMinutes }) => {
      $('meter-fill').style.width = `${percent}%`;
      meter.setAttribute('aria-valuenow', String(percent));
      meter.setAttribute('aria-valuetext', percent >= 100 ? 'Guide finished' : `${percent}% read, ${remainingMinutes} min to go`);
      $('remaining').textContent = percent >= 100 ? 'Done' : `${remainingMinutes} min to go`;
      // At the very bottom the last headings may never reach the header line, so the end counts as the last section.
      const index = percent >= 100
        ? headings.length - 1
        : activeSectionIndex(headings.map((h) => h.getBoundingClientRect().top), header.offsetHeight + 8);
      $('section-now').textContent = index < 0 ? 'Intro' : headings[index].textContent;
    },
  });

  const { minutes } = tracker.computeReadTime($('guide').innerText);
  $('read-time').textContent = `${minutes} min read`;
  tracker.bindScrollListener(window);
}

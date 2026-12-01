// Sonora reading progress: a slim bar pinned to the top of the studio guide, plus a read-time badge
// that counts down as you scroll. AiVoiceStudioReadingTracker never looks up DOM nodes itself;
// the window comes in as an option, so the Node tests can hand it a small stub.

// Words per minute for each pace. "narrate" is roughly how fast a Sonora voice speaks at 1.0x.
export const PACES = Object.freeze({ skim: 300, read: 238, narrate: 150 });

// A word is a run of letters or digits, and may hold an apostrophe, dot or hyphen inside it
// ("don't", "0.90", "en-US"). Lone symbols such as "|" or "->" are not words.
const WORD = /[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu;

// Treat the last 2px as the end: zoomed pages often stop a fraction of a pixel short.
const END_SLACK_PX = 2;

const validPace = (value) => (Number.isFinite(value) && value > 0 ? value : PACES.read);

export class AiVoiceStudioReadingTracker {
  constructor({ win = globalThis.window, wordsPerMinute = PACES.read, onUpdate = () => {} } = {}) {
    this.win = win ?? null;
    this.wordsPerMinute = validPace(wordsPerMinute);
    this.onUpdate = onUpdate;
    this.words = 0;
    this.seconds = 0;
    this.last = null;
    this.remeasure = null;
    this.unbind = null;
  }

  countWords(text) {
    return (String(text ?? '').match(WORD) || []).length;
  }

  // Returns the estimate in whole seconds and whole minutes, both rounded up (any text is at
  // least 1 minute). The seconds let the "left" figure shrink smoothly while scrolling.
  computeReadTime(text, wordsPerMinute = this.wordsPerMinute) {
    const pace = validPace(Number(wordsPerMinute));
    const words = this.countWords(text);
    this.wordsPerMinute = pace;
    this.words = words;
    this.seconds = Math.ceil((words / pace) * 60);
    const minutes = words === 0 ? 0 : Math.max(1, Math.ceil(this.seconds / 60));
    return { words, wordsPerMinute: pace, seconds: this.seconds, minutes };
  }

  // scrollTop: how far the page is scrolled. maxScroll: scrollHeight - clientHeight.
  // maxScroll of 0 or below means the guide fits on screen, so it counts as read.
  // Negative or past-the-end values (rubber-band overscroll) are clamped; junk input reads as 0%.
  updateScrollProgress(scrollTop, maxScroll) {
    const top = Number(scrollTop);
    const max = Number(maxScroll);
    let fraction = 0;
    if (Number.isFinite(max) && max <= 0) fraction = 1;
    else if (Number.isFinite(max) && Number.isFinite(top)) fraction = Math.min(1, Math.max(0, top / max));

    const finished = fraction === 1 || (max > 0 && Number.isFinite(top) && max - top <= END_SLACK_PX);
    // 100% is only shown at the very end, so the bar never claims "done" one line early.
    const percent = finished ? 100 : Math.min(99, Math.floor(fraction * 100));
    const secondsLeft = finished ? 0 : Math.ceil(this.seconds * (1 - fraction));
    const minutesLeft = Math.ceil(secondsLeft / 60);
    this.last = { fraction, percent, secondsLeft, minutesLeft, finished };
    this.onUpdate(this.last);
    return this.last;
  }

  // Scroll and resize events only queue one measurement per animation frame.
  // Measures once straight away and returns a function that removes the listeners.
  bindScrollListener() {
    const win = this.win;
    if (!win?.document?.documentElement) return () => {};
    this.unbind?.();

    const root = win.document.documentElement;
    let pending = false;
    const measure = () => {
      pending = false;
      return this.updateScrollProgress(win.scrollY ?? root.scrollTop, root.scrollHeight - root.clientHeight);
    };
    const queue = () => {
      if (pending) return;
      pending = true;
      if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(measure);
      else measure();
    };

    win.addEventListener('scroll', queue, { passive: true });
    win.addEventListener('resize', queue);
    this.remeasure = measure;
    measure();
    this.unbind = () => {
      win.removeEventListener('scroll', queue);
      win.removeEventListener('resize', queue);
      this.remeasure = null;
      this.unbind = null;
    };
    return this.unbind;
  }
}

// Short text for the badge: "3 min left", "under a minute left" or "Finished".
export function describeRemaining({ secondsLeft, finished }) {
  if (finished) return 'Finished';
  if (secondsLeft < 60) return 'Under a minute left';
  return `${Math.ceil(secondsLeft / 60)} min left`;
}

function mount() {
  const $ = (id) => document.getElementById(id);
  const body = $('guide-body');
  const bar = $('rp-bar');
  const fill = $('rp-fill');
  if (!body || !bar || !fill) return;

  const total = $('rp-total');
  const left = $('rp-left');
  const detail = $('rp-detail');
  const live = $('rp-live');
  const paces = document.querySelectorAll('input[name="rp-pace"]');
  let mode = 'read';
  let announced = false;

  const tracker = new AiVoiceStudioReadingTracker({
    onUpdate: (state) => {
      fill.style.transform = `scaleX(${state.percent / 100})`;
      bar.setAttribute('aria-valuenow', String(state.percent));
      bar.setAttribute('aria-valuetext', `${state.percent}% of the guide, ${describeRemaining(state).toLowerCase()}`);
      left.textContent = describeRemaining(state);
      document.body.classList.toggle('rp-finished', state.finished);
      // Say it once per arrival at the end, not on every frame spent there.
      if (state.finished && !announced) live.textContent = 'You reached the end of the guide.';
      if (!state.finished && announced) live.textContent = '';
      announced = state.finished;
    },
  });

  const estimate = () => {
    const result = tracker.computeReadTime(body.textContent, PACES[mode]);
    total.textContent = mode === 'narrate' ? `${result.minutes} min narrated` : `${result.minutes} min read`;
    detail.textContent = `${result.words.toLocaleString('en-US')} words at ${result.wordsPerMinute} words per minute`;
  };

  paces.forEach((input) => {
    if (input.checked) mode = input.value;
    input.addEventListener('change', () => {
      mode = input.value;
      estimate();
      tracker.remeasure?.();
    });
  });

  estimate();
  tracker.bindScrollListener();
}

if (typeof document !== 'undefined') mount();

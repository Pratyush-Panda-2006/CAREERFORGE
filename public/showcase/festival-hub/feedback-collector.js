// Micro-feedback widget for Pulse Wave. Ratings are kept in this browser only and are
// never sent anywhere. The class has no DOM code, so it can be tested on its own.

export const MOOD_LABELS = ['Rough', 'Meh', 'Solid', 'Great', 'Unreal'];

const isScore = (score) => Number.isInteger(score) && score >= 1 && score <= MOOD_LABELS.length;

// Counts characters the way people see them, so an emoji counts as one.
export const commentLength = (text) => [...String(text ?? '').trim()].length;

export class FestivalHubFeedbackWidget {
  constructor({ storage = null, storageKey = 'pulse-wave-feedback', maxComment = 280, maxEntries = 50, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.storageKey = storageKey;
    this.maxComment = maxComment;
    this.maxEntries = maxEntries;
    this.now = now;
    this.entries = this.load();
  }

  // Saved data can be missing, blocked or edited by hand, so only clean entries are kept.
  load() {
    let saved;
    try {
      saved = JSON.parse(this.storage?.getItem(this.storageKey) ?? '[]');
    } catch {
      return [];
    }
    if (!Array.isArray(saved)) return [];
    return saved
      .filter((entry) => isScore(entry?.score))
      .map((entry) => ({
        score: entry.score,
        comment: typeof entry.comment === 'string' ? [...entry.comment].slice(0, this.maxComment).join('') : '',
        at: Number.isFinite(entry.at) ? entry.at : 0,
      }))
      .slice(-this.maxEntries);
  }

  save() {
    try {
      if (this.entries.length) this.storage?.setItem(this.storageKey, JSON.stringify(this.entries));
      else this.storage?.removeItem(this.storageKey);
    } catch {
      // Storage is full or blocked. The rating still counts until the tab is closed.
    }
  }

  // Returns { ok: true, entry } or { ok: false, field, error } so the form can point at the problem.
  submitRating(score, comment = '') {
    if (!isScore(score)) {
      return { ok: false, field: 'score', error: 'Pick how your night felt before sending.' };
    }
    const text = String(comment ?? '').trim();
    const length = commentLength(text);
    if (length > this.maxComment) {
      return { ok: false, field: 'comment', error: `Your note is over the ${this.maxComment} character limit by ${length - this.maxComment}.` };
    }
    const entry = { score, comment: text, at: this.now() };
    this.entries = [...this.entries, entry].slice(-this.maxEntries);
    this.save();
    return { ok: true, entry };
  }

  getAverageRating() {
    if (!this.entries.length) return 0;
    const total = this.entries.reduce((sum, entry) => sum + entry.score, 0);
    return Math.round((total / this.entries.length) * 10) / 10;
  }

  hasUserVoted() {
    return this.entries.length > 0;
  }

  clear() {
    this.entries = [];
    this.save();
  }
}

if (typeof document !== 'undefined') {
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    // Some privacy modes throw as soon as localStorage is touched.
  }
  const widget = new FestivalHubFeedbackWidget({ storage });
  const $ = (id) => document.getElementById(id);
  const form = $('fb-form');
  const comment = $('fb-comment');
  const count = $('fb-count');
  const limitNote = $('fb-limit-note');
  const error = $('fb-error');
  const firstMood = form.querySelector('input[name="mood"]');
  let wasOver = false;

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const historyText = () => `You have rated ${plural(widget.entries.length, 'night')} on this device, average ${widget.getAverageRating()} out of 5.`;

  const showHistory = () => {
    $('fb-history').hidden = !widget.hasUserVoted();
    $('fb-history').textContent = widget.hasUserVoted() ? historyText() : '';
  };

  const updateCount = () => {
    const length = commentLength(comment.value);
    const over = length > widget.maxComment;
    count.textContent = `${length} / ${widget.maxComment}`;
    count.classList.toggle('over', over);
    comment.setAttribute('aria-invalid', String(over));
    // Only speak when the note crosses the limit, not on every key press.
    if (over !== wasOver) {
      limitNote.textContent = over ? `Your note is over the ${widget.maxComment} character limit.` : 'Your note fits again.';
      wasOver = over;
    }
  };

  const showError = (message, target) => {
    error.textContent = message;
    error.hidden = false;
    target.focus();
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const picked = form.querySelector('input[name="mood"]:checked');
    const result = widget.submitRating(picked ? Number(picked.value) : null, comment.value);
    if (!result.ok) {
      showError(result.error, result.field === 'score' ? firstMood : comment);
      return;
    }
    error.hidden = true;
    const { score } = result.entry;
    $('fb-summary').textContent = `You rated tonight ${MOOD_LABELS[score - 1]} (${score} out of 5). ${historyText()}`;
    form.hidden = true;
    $('fb-thanks').hidden = false;
    $('fb-thanks-title').focus();
  });

  form.addEventListener('change', (event) => {
    if (event.target.name === 'mood') error.hidden = true;
  });
  comment.addEventListener('input', updateCount);

  const backToForm = (message) => {
    form.reset();
    updateCount();
    showHistory();
    $('fb-status').textContent = message;
    $('fb-thanks').hidden = true;
    form.hidden = false;
    firstMood.focus();
  };

  $('fb-again').addEventListener('click', () => backToForm(''));
  $('fb-clear').addEventListener('click', () => {
    widget.clear();
    backToForm('Your ratings were removed from this browser.');
  });

  updateCount();
  showHistory();
}

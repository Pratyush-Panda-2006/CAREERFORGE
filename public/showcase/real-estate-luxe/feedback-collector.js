// Private viewing feedback widget for Vanguard Estates.
// Ratings are kept in this browser only (localStorage when it is allowed). Nothing is sent anywhere.

export const SCALE = [
  { score: 1, emoji: '😞', label: 'Poor' },
  { score: 2, emoji: '😕', label: 'Below par' },
  { score: 3, emoji: '😐', label: 'Fine' },
  { score: 4, emoji: '🙂', label: 'Good' },
  { score: 5, emoji: '🤩', label: 'Superb' },
];
export const MAX_COMMENT = 300;
const STORAGE_KEY = 'vanguard-estates-viewing-feedback';

const isScore = (value) => Number.isInteger(value) && value >= 1 && value <= SCALE.length;

export function labelFor(score) {
  return SCALE.find((step) => step.score === score)?.label ?? '';
}

export class RealEstateLuxeFeedbackWidget {
  constructor({ storage = null, key = STORAGE_KEY, maxComment = MAX_COMMENT, maxEntries = 50, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.key = key;
    this.maxComment = maxComment;
    this.maxEntries = maxEntries;
    this.now = now;
    this.ratings = this.load();
  }

  // Saved data can be missing, blocked or edited by hand, so only well formed entries are kept.
  load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(this.key) ?? '[]');
      if (!Array.isArray(saved)) return [];
      return saved
        .filter((entry) => isScore(entry?.score))
        .map((entry) => ({
          score: entry.score,
          comment: typeof entry.comment === 'string' ? entry.comment.slice(0, this.maxComment) : '',
          at: Number(entry.at) || 0,
        }))
        .slice(-this.maxEntries);
    } catch {
      return [];
    }
  }

  persist() {
    try {
      if (!this.storage) return false;
      this.storage.setItem(this.key, JSON.stringify(this.ratings));
      return true;
    } catch {
      // Storage is full or blocked. The rating still counts until the tab is closed.
      return false;
    }
  }

  // One message per broken field. An empty object means the input is fine.
  validate(score, comment = '') {
    const errors = {};
    if (!isScore(score)) errors.score = 'Choose how the viewing went, from Poor to Superb.';
    const text = String(comment ?? '').trim();
    if (text.length > this.maxComment) {
      errors.comment = `Please keep it to ${this.maxComment} characters. You are at ${text.length}.`;
    }
    return errors;
  }

  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    if (Object.keys(errors).length) return { ok: false, errors };
    const entry = { score, comment: String(comment ?? '').trim(), at: this.now() };
    this.ratings = [...this.ratings, entry].slice(-this.maxEntries);
    return { ok: true, entry, saved: this.persist() };
  }

  // Average of every rating saved in this browser, to one decimal. null when there is none yet.
  getAverageRating() {
    if (!this.ratings.length) return null;
    const total = this.ratings.reduce((sum, entry) => sum + entry.score, 0);
    return Math.round((total / this.ratings.length) * 10) / 10;
  }

  hasUserVoted() {
    return this.ratings.length > 0;
  }

  clear() {
    this.ratings = [];
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // Nothing to remove when storage is blocked.
    }
  }
}

export function summaryText(widget) {
  const count = widget.ratings.length;
  if (!count) return '';
  const noun = count === 1 ? 'rating' : 'ratings';
  return `${count} ${noun} saved in this browser, averaging ${widget.getAverageRating().toFixed(1)} out of 5.`;
}

function mount(doc, widget) {
  const $ = (id) => doc.getElementById(id);
  const form = $('feedback-form');
  const radios = [...form.querySelectorAll('input[name="score"]')];
  const scoreError = $('score-error');
  const comment = $('comment');
  const counter = $('comment-count');
  const commentError = $('comment-error');
  const thanks = $('thanks');
  const thanksTitle = $('thanks-title');
  const thanksText = $('thanks-text');
  const thanksSummary = $('thanks-summary');
  const history = $('history');
  const historyText = $('history-text');
  const status = $('status');

  function showHistory() {
    historyText.textContent = widget.hasUserVoted() ? `You have rated before. ${summaryText(widget)}` : '';
    history.hidden = !widget.hasUserVoted();
  }

  // The error text is tied to its field with aria-describedby in the markup.
  function showError(field, input, message) {
    field.textContent = message ?? '';
    field.hidden = !message;
    if (!input) return;
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function updateCounter() {
    const length = comment.value.trim().length;
    counter.textContent = `${length} / ${widget.maxComment}`;
    counter.classList.toggle('over', length > widget.maxComment);
    if (!commentError.hidden && length <= widget.maxComment) showError(commentError, comment, '');
  }

  function selectedScore() {
    const checked = radios.find((radio) => radio.checked);
    return checked ? Number(checked.value) : null;
  }

  radios.forEach((radio) => radio.addEventListener('change', () => showError(scoreError, null, '')));
  comment.addEventListener('input', updateCounter);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const result = widget.submitRating(selectedScore(), comment.value);
    if (!result.ok) {
      showError(scoreError, null, result.errors.score);
      showError(commentError, comment, result.errors.comment);
      if (result.errors.score) radios[0].focus();
      else comment.focus();
      return;
    }
    const { score } = result.entry;
    thanksText.textContent = `You rated your viewing ${score} out of 5 (${labelFor(score)}).`
      + (result.saved ? '' : ' This browser would not let us save it, so it will be gone when you close the tab.');
    thanksSummary.textContent = summaryText(widget);
    form.hidden = true;
    history.hidden = true;
    thanks.hidden = false;
    thanksTitle.focus();
  });

  function resetForm() {
    form.reset();
    showError(scoreError, null, '');
    showError(commentError, comment, '');
    updateCounter();
    thanks.hidden = true;
    form.hidden = false;
    showHistory();
  }

  $('rate-again').addEventListener('click', () => {
    resetForm();
    radios[0].focus();
  });

  function clearSaved() {
    widget.clear();
    resetForm();
    status.textContent = 'Saved ratings removed from this browser.';
    radios[0].focus();
  }
  $('clear-ratings').addEventListener('click', clearSaved);
  $('clear-history').addEventListener('click', clearSaved);

  updateCounter();
  showHistory();
}

if (typeof document !== 'undefined') {
  let storage = null;
  try {
    storage = globalThis.localStorage;
  } catch {
    // Some privacy modes throw on access. The widget then works for this tab only.
  }
  mount(document, new RealEstateLuxeFeedbackWidget({ storage }));
}

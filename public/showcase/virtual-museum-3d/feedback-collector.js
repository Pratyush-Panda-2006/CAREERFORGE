export const SCALE = [
  { score: 1, emoji: '\u{1F61E}', label: 'Poor' },
  { score: 2, emoji: '\u{1F615}', label: 'Meh' },
  { score: 3, emoji: '\u{1F610}', label: 'Okay' },
  { score: 4, emoji: '\u{1F642}', label: 'Good' },
  { score: 5, emoji: '\u{1F929}', label: 'Loved it' },
];

const isScore = (value) => Number.isInteger(value) && value >= 1 && value <= SCALE.length;

export class VirtualMuseum3dFeedbackWidget {
  constructor({ storage = null, key = 'louvre-virtual-feedback', maxComment = 280, limit = 50, now = () => new Date() } = {}) {
    this.storage = storage;
    this.key = key;
    this.maxComment = maxComment;
    this.limit = limit;
    this.now = now;
    this.entries = this.load();
  }

  // Saved data can be missing, blocked or edited by hand, so only well formed entries are kept.
  load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(this.key) ?? '[]');
      if (!Array.isArray(saved)) return [];
      return saved
        .filter((entry) => isScore(entry?.score))
        .map((entry) => ({ score: entry.score, comment: String(entry.comment ?? '').slice(0, this.maxComment), at: String(entry.at ?? '') }))
        .slice(-this.limit);
    } catch {
      return [];
    }
  }

  // Returns { ok: true, entry } or { ok: false, error } with a message the page can show as is.
  submitRating(score, comment = '') {
    if (!isScore(score)) return { ok: false, field: 'score', error: 'Pick how the visit felt before sending.' };
    const text = String(comment ?? '').trim();
    if (text.length > this.maxComment) {
      return { ok: false, field: 'comment', error: `Keep the comment to ${this.maxComment} characters (it has ${text.length}).` };
    }
    const entry = { score, comment: text, at: this.now().toISOString() };
    this.entries = [...this.entries, entry].slice(-this.limit);
    this.save();
    return { ok: true, entry };
  }

  // Average of the ratings saved in this browser, to one decimal, or null when there are none.
  getAverageRating() {
    if (!this.entries.length) return null;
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

  save() {
    try {
      if (this.entries.length) this.storage?.setItem(this.key, JSON.stringify(this.entries));
      else this.storage?.removeItem(this.key);
    } catch {
      // Storage is full or blocked. Ratings still count until the tab is closed.
    }
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    // Some privacy modes throw as soon as localStorage is touched.
  }

  const widget = new VirtualMuseum3dFeedbackWidget({ storage });
  const form = $('feedback-form');
  const comment = $('comment');
  const error = $('form-error');
  const WARN_AT = 20;
  let warned = false;

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

  const showHistory = () => {
    const average = widget.getAverageRating();
    $('history-note').hidden = average === null;
    $('history-note').textContent = average === null
      ? ''
      : `Saved in this browser: ${plural(widget.entries.length, 'rating')}, average ${average} out of 5.`;
    $('clear').hidden = average === null;
  };

  const updateCount = () => {
    const left = widget.maxComment - comment.value.length;
    $('count').textContent = `${comment.value.length} / ${widget.maxComment}`;
    $('count').classList.toggle('near-limit', left <= WARN_AT);
    // Announce once when getting close and once at the limit, not on every key press.
    if (left <= WARN_AT && !warned) {
      warned = true;
      $('count-live').textContent = left === 0 ? 'Character limit reached.' : `${plural(left, 'character')} left.`;
    } else if (left > WARN_AT) {
      warned = false;
    }
  };

  const showError = (result) => {
    error.textContent = result.error;
    error.hidden = false;
    if (result.field === 'comment') {
      comment.setAttribute('aria-invalid', 'true');
      comment.focus();
    } else {
      (form.querySelector('input[name="score"]:checked') ?? form.querySelector('input[name="score"]')).focus();
    }
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const picked = form.querySelector('input[name="score"]:checked');
    const result = widget.submitRating(picked ? Number(picked.value) : NaN, comment.value);
    if (!result.ok) {
      showError(result);
      return;
    }
    const choice = SCALE[result.entry.score - 1];
    $('thanks-summary').textContent = `You picked "${choice.label}" (${choice.score} out of 5)${result.entry.comment ? ' and left a comment' : ''}.`;
    showHistory();
    form.hidden = true;
    $('thanks').hidden = false;
    $('thanks-title').focus();
  });

  form.addEventListener('change', () => {
    error.hidden = true;
  });
  comment.addEventListener('input', () => {
    comment.removeAttribute('aria-invalid');
    updateCount();
  });

  $('again').addEventListener('click', () => {
    form.reset();
    updateCount();
    error.hidden = true;
    $('thanks').hidden = true;
    form.hidden = false;
    form.querySelector('input[name="score"]').focus();
  });

  $('clear').addEventListener('click', () => {
    widget.clear();
    showHistory();
    $('clear-live').textContent = 'Saved ratings cleared from this browser.';
  });

  updateCount();
  showHistory();
}

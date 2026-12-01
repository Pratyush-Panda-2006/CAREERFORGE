// Micro-feedback widget for GENOME-LAB report pages. Ratings are kept in this browser only
// (localStorage when it is available), nothing is sent to a server.

export const RATINGS = [
  { score: 1, emoji: '😞', label: 'Very unclear' },
  { score: 2, emoji: '🙁', label: 'Unclear' },
  { score: 3, emoji: '😐', label: 'Okay' },
  { score: 4, emoji: '🙂', label: 'Clear' },
  { score: 5, emoji: '😄', label: 'Very clear' },
];
export const MAX_COMMENT = 280;
const STORAGE_KEY = 'genome-lab-report-feedback';

const isScore = (score) => Number.isInteger(score) && score >= 1 && score <= RATINGS.length;

export class BiotechGenomicsFeedbackWidget {
  constructor({ storage = null, key = STORAGE_KEY, maxComment = MAX_COMMENT, limit = 100, now = () => new Date().toISOString() } = {}) {
    this.storage = storage;
    this.key = key;
    this.maxComment = maxComment;
    this.limit = limit;
    this.now = now;
    this.entries = this.load();
  }

  // Saved data can be missing, blocked or edited by hand, so only well formed entries survive.
  load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(this.key) ?? '[]');
      if (!Array.isArray(saved)) return [];
      return saved
        .filter((entry) => isScore(entry?.score))
        .map((entry) => ({ score: entry.score, comment: typeof entry.comment === 'string' ? entry.comment : '', at: String(entry.at ?? '') }))
        .slice(-this.limit);
    } catch {
      return [];
    }
  }

  save() {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.entries));
      return true;
    } catch {
      // Storage is full or blocked. The rating still counts until the tab is closed.
      return false;
    }
  }

  // Returns an object with one message per broken field. Empty object means the input is fine.
  validate(score, comment = '') {
    const errors = {};
    if (!isScore(score)) errors.score = 'Pick a rating from 1 to 5 first.';
    const text = String(comment ?? '').trim();
    if (text.length > this.maxComment) errors.comment = `Keep the comment to ${this.maxComment} characters or fewer (now ${text.length}).`;
    return errors;
  }

  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    if (Object.keys(errors).length) return { ok: false, errors };
    const entry = { score, comment: String(comment ?? '').trim(), at: this.now() };
    this.entries = [...this.entries, entry].slice(-this.limit);
    const saved = this.save();
    return { ok: true, entry, saved };
  }

  // Average of every rating saved in this browser, to one decimal. 0 when there are none.
  getAverageRating() {
    if (!this.entries.length) return 0;
    const total = this.entries.reduce((sum, entry) => sum + entry.score, 0);
    return Math.round((total / this.entries.length) * 10) / 10;
  }

  // How many times each score was picked, index 0 is score 1.
  getDistribution() {
    const counts = RATINGS.map(() => 0);
    this.entries.forEach((entry) => {
      counts[entry.score - 1] += 1;
    });
    return counts;
  }

  hasUserVoted() {
    return this.entries.length > 0;
  }

  clear() {
    this.entries = [];
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // Nothing to clean up if storage is blocked.
    }
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  let storage = null;
  try {
    storage = globalThis.localStorage;
  } catch {
    // Some privacy modes throw on access. The widget then works for this tab only.
  }

  const widget = new BiotechGenomicsFeedbackWidget({ storage });
  const form = $('feedback-form');
  const comment = $('comment');
  const thanks = $('thanks');

  const showError = (id, message) => {
    $(id).textContent = message ?? '';
    $(id).hidden = !message;
  };

  const updateCount = () => {
    const length = comment.value.trim().length;
    $('comment-count').textContent = `${length} / ${MAX_COMMENT}`;
    $('comment-count').classList.toggle('over', length > MAX_COMMENT);
  };

  const renderSummary = () => {
    const count = widget.entries.length;
    const average = widget.getAverageRating();
    $('average').textContent = count ? `${average.toFixed(1)} / 5` : 'No ratings yet';
    $('count').textContent = `${count} ${count === 1 ? 'rating' : 'ratings'}`;
    const distribution = widget.getDistribution();
    const most = Math.max(1, ...distribution);
    document.querySelectorAll('[data-bar]').forEach((row) => {
      const value = distribution[Number(row.dataset.bar) - 1];
      row.querySelector('.fill').style.width = `${(value / most) * 100}%`;
      row.querySelector('.n').textContent = value;
    });
  };

  const showThanks = (entry) => {
    renderSummary();
    const rating = RATINGS[entry.score - 1];
    $('thanks-detail').textContent = `You rated this report "${rating.label}" (${entry.score} of 5)${entry.comment ? ' and left a comment' : ''}.`;
    form.hidden = true;
    $('returning').hidden = true;
    thanks.hidden = false;
    thanks.focus();
  };

  comment.addEventListener('input', () => {
    updateCount();
    if (!$('comment-error').hidden) showError('comment-error', widget.validate(1, comment.value).comment);
  });

  form.addEventListener('change', (event) => {
    if (event.target.name === 'score') showError('score-error', null);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const picked = form.querySelector('input[name="score"]:checked');
    const result = widget.submitRating(picked ? Number(picked.value) : null, comment.value);
    if (!result.ok) {
      showError('score-error', result.errors.score);
      showError('comment-error', result.errors.comment);
      (result.errors.score ? form.querySelector('input[name="score"]') : comment).focus();
      return;
    }
    $('status').textContent = result.saved ? 'Feedback saved in this browser.' : 'Feedback kept for this tab only, browser storage is blocked.';
    showThanks(result.entry);
  });

  const showForm = () => {
    form.reset();
    updateCount();
    showError('score-error', null);
    showError('comment-error', null);
    $('status').textContent = '';
    thanks.hidden = true;
    form.hidden = false;
    $('returning').hidden = !widget.hasUserVoted();
    form.querySelector('input[name="score"]').focus();
  };

  $('again').addEventListener('click', showForm);

  $('clear').addEventListener('click', () => {
    widget.clear();
    renderSummary();
    showForm();
    $('status').textContent = 'All saved ratings were removed from this browser.';
  });

  updateCount();
  renderSummary();
  $('returning').hidden = !widget.hasUserVoted();
}

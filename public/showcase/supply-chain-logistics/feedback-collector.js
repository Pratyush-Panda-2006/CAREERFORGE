/**
 * Freight Flow - ETA accuracy feedback widget.
 * Ratings are kept in this browser only (localStorage when it is available). Nothing is sent anywhere.
 */

export const SCORE_LABELS = { 1: 'Way off', 2: 'Off', 3: 'Close enough', 4: 'Accurate', 5: 'Spot on' };

const isScore = (score) => Number.isInteger(score) && score >= 1 && score <= 5;

export class SupplyChainLogisticsFeedbackWidget {
  constructor({ storage = null, key = 'freight-flow-eta-feedback', keep = 50, maxComment = 280, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.key = key;
    this.keep = keep;
    this.maxComment = maxComment;
    this.now = now;
    this.entries = this.load();
  }

  // Saved data can be missing, blocked or edited by hand, so only valid entries survive.
  load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(this.key) ?? '[]');
      if (!Array.isArray(saved)) return [];
      return saved
        .filter((entry) => isScore(entry?.score))
        .map((entry) => ({ score: entry.score, comment: typeof entry.comment === 'string' ? entry.comment.slice(0, this.maxComment) : '', at: Number(entry.at) || 0 }))
        .slice(-this.keep);
    } catch {
      return [];
    }
  }

  validate(score, comment = '') {
    const errors = {};
    if (!isScore(score)) errors.score = 'Pick a rating from 1 to 5.';
    const text = typeof comment === 'string' ? comment.trim() : '';
    if (text.length > this.maxComment) errors.comment = `Keep the comment to ${this.maxComment} characters (now ${text.length}).`;
    return errors;
  }

  // Returns { ok, entry } on success or { ok: false, errors } with a message per field.
  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    if (Object.keys(errors).length) return { ok: false, errors };
    const entry = { score, comment: typeof comment === 'string' ? comment.trim() : '', at: this.now() };
    this.entries = [...this.entries, entry].slice(-this.keep);
    this.save();
    return { ok: true, entry };
  }

  save() {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.entries));
      return true;
    } catch {
      // Storage is full or blocked: the rating still counts until the tab is closed.
      return false;
    }
  }

  // Average of the saved ratings to one decimal, or 0 when there are none.
  getAverageRating() {
    if (!this.entries.length) return 0;
    const total = this.entries.reduce((sum, entry) => sum + entry.score, 0);
    return Math.round((total / this.entries.length) * 10) / 10;
  }

  hasUserVoted() {
    return this.entries.length > 0;
  }

  // How many ratings each score got, e.g. { 1: 0, 2: 1, 3: 0, 4: 2, 5: 1 }.
  getDistribution() {
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const entry of this.entries) counts[entry.score] += 1;
    return counts;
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

function initFeedbackPage() {
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    // Some privacy modes throw on access; ratings then last for this tab only.
  }
  const widget = new SupplyChainLogisticsFeedbackWidget({ storage });
  const $ = (id) => document.getElementById(id);
  const form = $('fbForm');
  const comment = $('fbComment');
  const counter = $('fbCount');
  const scoreError = $('fbScoreError');
  const commentError = $('fbCommentError');
  const thanks = $('fbThanks');

  const updateCounter = () => {
    const length = comment.value.trim().length;
    counter.textContent = `${length} / ${widget.maxComment}`;
    counter.classList.toggle('is-over', length > widget.maxComment);
  };

  const showErrors = (errors) => {
    scoreError.textContent = errors.score ?? '';
    scoreError.hidden = !errors.score;
    commentError.textContent = errors.comment ?? '';
    commentError.hidden = !errors.comment;
    comment.setAttribute('aria-invalid', errors.comment ? 'true' : 'false');
    form.querySelector('fieldset').classList.toggle('has-error', Boolean(errors.score));
  };

  const showThanks = (entry, moveFocus = true) => {
    const count = widget.entries.length;
    $('fbThanksText').textContent = entry
      ? `You rated the ETA ${entry.score} out of 5 (${SCORE_LABELS[entry.score]}).`
      : 'You already rated the ETA tracker in this browser.';
    $('fbAverage').textContent = `${widget.getAverageRating().toFixed(1)} / 5`;
    $('fbTotal').textContent = `${count} ${count === 1 ? 'rating' : 'ratings'} saved here`;
    const dist = widget.getDistribution();
    $('fbBars').replaceChildren(...[5, 4, 3, 2, 1].map((score) => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'bar-name';
      name.textContent = SCORE_LABELS[score];
      const track = document.createElement('span');
      track.className = 'bar-track';
      track.setAttribute('aria-hidden', 'true');
      const fill = document.createElement('span');
      fill.className = 'bar-fill';
      fill.style.width = `${count ? Math.round((dist[score] / count) * 100) : 0}%`;
      track.append(fill);
      const value = document.createElement('span');
      value.className = 'bar-value';
      value.textContent = String(dist[score]);
      row.append(name, track, value);
      return row;
    }));
    form.hidden = true;
    thanks.hidden = false;
    if (moveFocus) thanks.focus();
  };

  comment.addEventListener('input', () => {
    updateCounter();
    if (!commentError.hidden && comment.value.trim().length <= widget.maxComment) {
      commentError.hidden = true;
      comment.setAttribute('aria-invalid', 'false');
    }
  });
  form.addEventListener('change', (event) => {
    if (event.target.name === 'score') {
      scoreError.hidden = true;
      form.querySelector('fieldset').classList.remove('has-error');
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    $('fbStatus').textContent = '';
    const picked = form.querySelector('input[name="score"]:checked');
    const result = widget.submitRating(picked ? Number(picked.value) : NaN, comment.value);
    if (!result.ok) {
      showErrors(result.errors);
      (result.errors.score ? form.querySelector('input[name="score"]') : comment).focus();
      return;
    }
    showErrors({});
    showThanks(result.entry);
  });

  $('fbAgain').addEventListener('click', () => {
    form.reset();
    updateCounter();
    showErrors({});
    thanks.hidden = true;
    form.hidden = false;
    form.querySelector('input[name="score"]').focus();
  });

  $('fbClear').addEventListener('click', () => {
    widget.clear();
    $('fbAgain').click();
    $('fbStatus').textContent = 'Saved ratings cleared from this browser.';
  });

  updateCounter();
  // A returning visitor sees their saved results, without the page stealing focus on load.
  if (widget.hasUserVoted()) showThanks(null, false);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initFeedbackPage);
  else initFeedbackPage();
}

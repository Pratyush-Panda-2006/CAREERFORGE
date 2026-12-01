/**
 * SYNAPSE-EEG - neurofeedback session rating widget.
 * Ratings live in this browser only (localStorage when available). Nothing is uploaded or sent anywhere.
 */

export const SCORE_LABELS = { 1: 'Frustrated', 2: 'Distracted', 3: 'Neutral', 4: 'Calm', 5: 'In the zone' };
export const SCORES = [1, 2, 3, 4, 5];

const isScore = (score) => Number.isInteger(score) && score >= 1 && score <= 5;
const tidy = (text) => (typeof text === 'string' ? text.trim() : '');

export class NeurotechInterfaceFeedbackWidget {
  constructor({ storage = null, key = 'synapse-eeg-session-feedback', keep = 50, maxComment = 200, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.key = key;
    this.keep = keep;
    this.maxComment = maxComment;
    this.now = now;
    this.entries = this.load();
  }

  // Stored data may be missing, blocked or hand-edited, so anything malformed is dropped.
  load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(this.key) ?? '[]');
      if (!Array.isArray(saved)) return [];
      return saved
        .filter((entry) => isScore(entry?.score))
        .map((entry) => ({
          score: entry.score,
          comment: tidy(entry.comment).slice(0, this.maxComment),
          at: Number.isFinite(entry.at) ? entry.at : 0,
        }))
        .slice(-this.keep);
    } catch {
      return [];
    }
  }

  validate(score, comment = '') {
    const errors = {};
    if (!isScore(score)) errors.score = 'Pick how the session felt, from 1 (Frustrated) to 5 (In the zone).';
    const length = tidy(comment).length;
    if (length > this.maxComment) errors.comment = `Comment is ${length} characters. The limit is ${this.maxComment}.`;
    return errors;
  }

  // { ok: true, entry } when saved, otherwise { ok: false, errors } with a message per field.
  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    if (Object.keys(errors).length) return { ok: false, errors };
    const entry = { score, comment: tidy(comment), at: this.now() };
    this.entries = [...this.entries, entry].slice(-this.keep);
    this.save();
    return { ok: true, entry };
  }

  save() {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.entries));
      return true;
    } catch {
      // Quota or privacy mode: keep the rating in memory for this tab.
      return false;
    }
  }

  // One decimal place, or 0 before the first rating.
  getAverageRating() {
    if (!this.entries.length) return 0;
    const sum = this.entries.reduce((total, entry) => total + entry.score, 0);
    return Math.round((sum / this.entries.length) * 10) / 10;
  }

  hasUserVoted() {
    return this.entries.length > 0;
  }

  // Count per score, e.g. { 1: 0, 2: 0, 3: 1, 4: 2, 5: 0 }.
  getDistribution() {
    const counts = Object.fromEntries(SCORES.map((score) => [score, 0]));
    for (const entry of this.entries) counts[entry.score] += 1;
    return counts;
  }

  // The most recent rating, or null.
  getLatest() {
    return this.entries[this.entries.length - 1] ?? null;
  }

  clear() {
    this.entries = [];
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // Nothing stored if storage is blocked.
    }
  }
}

function initFeedbackPage() {
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    // Accessing localStorage can throw in some privacy modes; ratings then last for this tab.
  }
  const widget = new NeurotechInterfaceFeedbackWidget({ storage });
  const $ = (id) => document.getElementById(id);
  const form = $('fbForm');
  const scale = form.querySelector('fieldset');
  const comment = $('fbComment');
  const counter = $('fbCount');
  const scoreError = $('fbScoreError');
  const commentError = $('fbCommentError');
  const thanks = $('fbThanks');
  const firstOption = () => form.querySelector('input[name="score"]');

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
    scale.classList.toggle('has-error', Boolean(errors.score));
  };

  const drawBars = () => {
    const counts = widget.getDistribution();
    const total = widget.entries.length;
    const latest = widget.getLatest();
    $('fbBars').replaceChildren(...SCORES.slice().reverse().map((score) => {
      const row = document.createElement('li');
      if (latest?.score === score) row.className = 'is-latest';
      const name = document.createElement('span');
      name.className = 'bar-name';
      name.textContent = `${score} ${SCORE_LABELS[score]}`;
      const track = document.createElement('span');
      track.className = 'bar-track';
      track.setAttribute('aria-hidden', 'true');
      const fill = document.createElement('span');
      fill.className = 'bar-fill';
      fill.style.width = `${total ? Math.round((counts[score] / total) * 100) : 0}%`;
      track.append(fill);
      const value = document.createElement('span');
      value.className = 'bar-value';
      value.textContent = `${counts[score]}`;
      row.append(name, track, value);
      return row;
    }));
  };

  const showThanks = (entry, moveFocus = true) => {
    const count = widget.entries.length;
    const shown = entry ?? widget.getLatest();
    const summary = `${shown.score} out of 5 (${SCORE_LABELS[shown.score]})`;
    $('fbThanksText').textContent = entry ? `Logged: ${summary}.` : `Your last rating in this browser: ${summary}.`;
    $('fbAverage').textContent = widget.getAverageRating().toFixed(1);
    $('fbTotal').textContent = `${count} ${count === 1 ? 'session' : 'sessions'} rated here`;
    drawBars();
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
      scale.classList.remove('has-error');
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    $('fbStatus').textContent = '';
    const picked = form.querySelector('input[name="score"]:checked');
    const result = widget.submitRating(picked ? Number(picked.value) : NaN, comment.value);
    if (!result.ok) {
      showErrors(result.errors);
      (result.errors.score ? firstOption() : comment).focus();
      return;
    }
    showErrors({});
    showThanks(result.entry);
  });

  const backToForm = () => {
    form.reset();
    updateCounter();
    showErrors({});
    thanks.hidden = true;
    form.hidden = false;
    firstOption().focus();
  };

  $('fbAgain').addEventListener('click', backToForm);
  $('fbClear').addEventListener('click', () => {
    widget.clear();
    backToForm();
    $('fbStatus').textContent = 'All saved session ratings were cleared from this browser.';
  });

  updateCounter();
  // Returning users see the summary straight away, without the page moving focus on load.
  if (widget.hasUserVoted()) showThanks(null, false);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initFeedbackPage);
  else initFeedbackPage();
}

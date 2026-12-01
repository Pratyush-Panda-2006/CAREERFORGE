/**
 * Aura Realms - concierge experience feedback widget.
 * Ratings stay in this browser (localStorage when it is available). Nothing is sent to the concierge desk or anywhere else.
 */

export const SCORE_LABELS = {
  1: 'Below our standard',
  2: 'Fell short',
  3: 'As promised',
  4: 'Excellent',
  5: 'Beyond expectations',
};

const isScore = (score) => Number.isInteger(score) && score >= 1 && score <= 5;
const cleanText = (text) => (typeof text === 'string' ? text.trim() : '');

export class LuxuryRealmsFeedbackWidget {
  constructor({ storage = null, key = 'aura-realms-concierge-feedback', keep = 40, maxComment = 240, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.key = key;
    this.keep = keep;
    this.maxComment = maxComment;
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
        .map((entry) => ({
          score: entry.score,
          comment: cleanText(entry.comment).slice(0, this.maxComment),
          at: Number.isFinite(entry.at) ? entry.at : 0,
        }))
        .slice(-this.keep);
    } catch {
      return [];
    }
  }

  validate(score, comment = '') {
    const errors = {};
    if (!isScore(score)) errors.score = 'Choose how the experience felt, from 1 to 5.';
    const length = cleanText(comment).length;
    if (length > this.maxComment) errors.comment = `Please keep the note to ${this.maxComment} characters (it is ${length} now).`;
    return errors;
  }

  // Returns { ok: true, entry } when saved, or { ok: false, errors } with one message per field.
  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    if (Object.keys(errors).length) return { ok: false, errors };
    const entry = { score, comment: cleanText(comment), at: this.now() };
    this.entries = [...this.entries, entry].slice(-this.keep);
    this.save();
    return { ok: true, entry };
  }

  save() {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.entries));
      return true;
    } catch {
      // Storage full or blocked: the rating still counts until the tab closes.
      return false;
    }
  }

  // Mean of the saved scores to one decimal place, 0 when nothing is saved yet.
  getAverageRating() {
    if (!this.entries.length) return 0;
    const total = this.entries.reduce((sum, entry) => sum + entry.score, 0);
    return Math.round((total / this.entries.length) * 10) / 10;
  }

  hasUserVoted() {
    return this.entries.length > 0;
  }

  // The newest entries that came with a written note, newest first.
  getRecentNotes(limit = 3) {
    return this.entries.filter((entry) => entry.comment).slice(-limit).reverse();
  }

  clear() {
    this.entries = [];
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // Nothing to remove when storage is blocked.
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
  const widget = new LuxuryRealmsFeedbackWidget({ storage });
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

  const showThanks = (entry, moveFocus = true) => {
    const count = widget.entries.length;
    const average = widget.getAverageRating();
    $('fbThanksText').textContent = entry
      ? `You rated your Aura Realms experience ${entry.score} out of 5: ${SCORE_LABELS[entry.score]}.`
      : 'Welcome back. You have already shared feedback from this browser.';
    $('fbAverage').textContent = average.toFixed(1);
    $('fbStars').style.setProperty('--fill', `${(average / 5) * 100}%`);
    $('fbTotal').textContent = `from ${count} ${count === 1 ? 'rating' : 'ratings'} saved here`;

    const notes = widget.getRecentNotes();
    $('fbNotesBlock').hidden = notes.length === 0;
    $('fbNotes').replaceChildren(...notes.map((note) => {
      const item = document.createElement('li');
      const score = document.createElement('span');
      score.className = 'note-score';
      score.textContent = `${note.score}/5`;
      const text = document.createElement('span');
      text.className = 'note-text';
      text.textContent = note.comment;
      item.append(score, text);
      return item;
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

  const reopenForm = () => {
    form.reset();
    updateCounter();
    showErrors({});
    thanks.hidden = true;
    form.hidden = false;
    firstOption().focus();
  };

  $('fbAgain').addEventListener('click', reopenForm);
  $('fbClear').addEventListener('click', () => {
    widget.clear();
    reopenForm();
    $('fbStatus').textContent = 'Saved ratings were removed from this browser.';
  });

  updateCounter();
  // A returning guest sees their saved summary, but the page does not grab focus on load.
  if (widget.hasUserVoted()) showThanks(null, false);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initFeedbackPage);
  else initFeedbackPage();
}

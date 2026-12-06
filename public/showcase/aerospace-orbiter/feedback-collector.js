/**
 * ORBITER-X - micro feedback widget for a console session.
 * AerospaceOrbiterFeedbackWidget keeps ratings in the storage it is given (localStorage in the
 * page, a fake in tests) and has no DOM code, so the logic runs in Node tests too.
 * Nothing is sent over the network.
 */

export const SENTIMENTS = [
  { score: 1, emoji: '\u{1F61E}', label: 'Scrubbed' },
  { score: 2, emoji: '\u{1F615}', label: 'Bumpy' },
  { score: 3, emoji: '\u{1F610}', label: 'Nominal' },
  { score: 4, emoji: '\u{1F642}', label: 'Smooth' },
  { score: 5, emoji: '\u{1F929}', label: 'Stellar' },
];

const isScore = (score) => Number.isInteger(score) && score >= 1 && score <= 5;

// Trims the comment and drops control characters, but keeps line breaks.
export function cleanComment(comment) {
  return String(comment ?? '').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').trim();
}

export class AerospaceOrbiterFeedbackWidget {
  constructor({ storage = null, key = 'orbiter-x-feedback', maxLength = 280, maxEntries = 50, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.key = key;
    this.maxLength = maxLength;
    this.maxEntries = maxEntries;
    this.now = now;
    this.entries = this.load();
  }

  // Saved data can be missing, blocked or edited by hand, so only valid entries are kept.
  load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(this.key) ?? '[]');
      if (!Array.isArray(saved)) return [];
      return saved
        .filter((entry) => isScore(entry?.score))
        .map((entry) => ({ score: entry.score, comment: cleanComment(entry.comment).slice(0, this.maxLength), at: Number(entry.at) || 0 }))
        .slice(-this.maxEntries);
    } catch {
      return [];
    }
  }

  validate(score, comment = '') {
    const errors = {};
    const text = cleanComment(comment);
    if (!isScore(score)) errors.score = 'Pick a rating from 1 to 5 first.';
    if (text.length > this.maxLength) errors.comment = `Keep the comment to ${this.maxLength} characters (${text.length - this.maxLength} over).`;
    return { ok: Object.keys(errors).length === 0, errors, comment: text };
  }

  // Returns { ok, errors, entry }. Invalid input is not saved.
  submitRating(score, comment = '') {
    const check = this.validate(score, comment);
    if (!check.ok) return { ok: false, errors: check.errors, entry: null };
    const entry = { score, comment: check.comment, at: this.now() };
    this.entries = [...this.entries, entry].slice(-this.maxEntries);
    this.#save();
    return { ok: true, errors: {}, entry };
  }

  // Mean of every saved rating, rounded to one decimal. 0 when there are none.
  getAverageRating() {
    if (!this.entries.length) return 0;
    const total = this.entries.reduce((sum, entry) => sum + entry.score, 0);
    return Math.round((total / this.entries.length) * 10) / 10;
  }

  hasUserVoted() {
    return this.entries.length > 0;
  }

  getSummary() {
    return { count: this.entries.length, average: this.getAverageRating(), latest: this.entries.at(-1) ?? null };
  }

  clearRatings() {
    this.entries = [];
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // Storage is blocked; the in-memory list is already empty.
    }
  }

  #save() {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.entries));
    } catch {
      // Storage is full or blocked; the rating still counts until the page is closed.
    }
  }

  /** Returns a breakdown map of submitted counts for ratings 1 through 5. */
  getSentimentBreakdown() {
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const item of this.entries ?? this.ratings ?? []) {
      const score = Number(item?.score ?? item?.rating);
      if (score >= 1 && score <= 5) counts[score] += 1;
    }
    return counts;
  }
}

function initFeedbackPage() {
  const $ = (id) => document.getElementById(id);
  const form = $('fbForm');
  if (!form) return;

  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    // Some privacy modes throw on access.
  }
  const widget = new AerospaceOrbiterFeedbackWidget({ storage });
  const comment = $('fbComment');
  const count = $('fbCount');
  let selected = null;

  const buttons = SENTIMENTS.map(({ score, emoji, label }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fb-option';
    button.dataset.score = String(score);
    button.setAttribute('aria-pressed', 'false');
    const face = document.createElement('span');
    face.className = 'fb-emoji';
    face.setAttribute('aria-hidden', 'true');
    face.textContent = emoji;
    const text = document.createElement('span');
    text.className = 'fb-option-label';
    text.textContent = label;
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = `, ${score} of 5`;
    button.append(face, text, sr);
    button.addEventListener('click', () => select(selected === score ? null : score));
    return button;
  });
  $('fbOptions').append(...buttons);

  const showError = (id, message) => {
    $(id).textContent = message ?? '';
    $(id).hidden = !message;
  };

  function select(score) {
    selected = score;
    for (const button of buttons) button.setAttribute('aria-pressed', String(Number(button.dataset.score) === score));
    if (score) showError('scaleError', null);
  }

  const updateCount = () => {
    const length = cleanComment(comment.value).length;
    const over = length > widget.maxLength;
    count.textContent = over ? `${length} / ${widget.maxLength} characters (${length - widget.maxLength} over)` : `${length} / ${widget.maxLength} characters`;
    count.classList.toggle('is-over', over);
    if (!over && comment.getAttribute('aria-invalid') === 'true') {
      comment.removeAttribute('aria-invalid');
      showError('commentError', null);
    }
  };

  const showThanks = ({ focus, returning = false }) => {
    const { count: total, average, latest } = widget.getSummary();
    const mood = SENTIMENTS.find((item) => item.score === latest?.score);
    $('thanksTitle').textContent = returning ? 'You already logged feedback here' : 'Feedback logged';
    $('thanksText').textContent = returning
      ? 'Your earlier ratings are still saved in this browser.'
      : `You rated this session ${latest.score} of 5 (${mood.label})${latest.comment ? ' and left a comment' : ''}. It stays on this device.`;
    $('fbAverage').textContent = `Average ${average.toFixed(1)} / 5 from ${total} ${total === 1 ? 'rating' : 'ratings'}`;
    form.hidden = true;
    $('fbThanks').hidden = false;
    if (focus) $('thanksTitle').focus();
  };

  const showForm = () => {
    form.reset();
    select(null);
    updateCount();
    showError('scaleError', null);
    showError('commentError', null);
    comment.removeAttribute('aria-invalid');
    $('fbThanks').hidden = true;
    form.hidden = false;
    buttons[0].focus();
  };

  comment.addEventListener('input', updateCount);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const result = widget.submitRating(selected, comment.value);
    if (!result.ok) {
      showError('scaleError', result.errors.score);
      showError('commentError', result.errors.comment);
      if (result.errors.comment) comment.setAttribute('aria-invalid', 'true');
      $('fbStatus').textContent = `Not logged yet. ${Object.values(result.errors).join(' ')}`;
      if (result.errors.score) buttons[0].focus();
      else comment.focus();
      return;
    }
    showThanks({ focus: true });
  });

  $('rateAgain').addEventListener('click', showForm);
  $('clearRatings').addEventListener('click', () => {
    widget.clearRatings();
    showForm();
    $('fbStatus').textContent = 'Your saved ratings were cleared.';
  });

  updateCount();
  if (widget.hasUserVoted()) showThanks({ focus: false, returning: true });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initFeedbackPage);
  else initFeedbackPage();
}

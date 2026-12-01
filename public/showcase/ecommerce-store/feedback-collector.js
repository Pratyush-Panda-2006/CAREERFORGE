// Checkout feedback widget for Nexus Store. Ratings are kept in this browser only
// (localStorage when it is available, memory otherwise). Nothing is sent anywhere.
// The widget class has no page code so it can be tested with a fake storage.

export const FACES = [
  { score: 1, emoji: '\u{1F61E}', label: 'Very unhappy' },
  { score: 2, emoji: '\u{1F641}', label: 'Unhappy' },
  { score: 3, emoji: '\u{1F610}', label: 'Okay' },
  { score: 4, emoji: '\u{1F642}', label: 'Happy' },
  { score: 5, emoji: '\u{1F60D}', label: 'Love it' },
];

export const MAX_COMMENT = 280;

const chars = (n) => `${n} ${n === 1 ? 'character' : 'characters'}`;

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}

// localStorage can throw (private mode, blocked cookies), so fall back to memory.
export function pickStorage() {
  try {
    const store = globalThis.localStorage;
    const probe = '__nexus_feedback_probe__';
    store.setItem(probe, '1');
    store.removeItem(probe);
    return store;
  } catch {
    return memoryStorage();
  }
}

const isEntry = (entry) => entry && typeof entry.voter === 'string'
  && Number.isInteger(entry.score) && entry.score >= 1 && entry.score <= 5;

export class EcommerceStoreFeedbackWidget {
  constructor({ storage = pickStorage(), storageKey = 'nexus-store-checkout-feedback', maxComment = MAX_COMMENT, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.storageKey = storageKey;
    this.maxComment = maxComment;
    this.now = now;
    this.voter = 'shopper-1';
    this.entries = [];
    this.saved = true;
    this.load();
  }

  load() {
    let data = null;
    try {
      data = JSON.parse(this.storage.getItem(this.storageKey) || 'null');
    } catch {
      data = null;
    }
    // Anything that doesn't look like a rating is skipped rather than trusted.
    this.entries = Array.isArray(data?.entries) ? data.entries.filter(isEntry).map((e) => ({
      voter: e.voter, score: e.score, comment: typeof e.comment === 'string' ? e.comment.slice(0, this.maxComment) : '', at: Number(e.at) || 0,
    })) : [];
    if (typeof data?.voter === 'string' && data.voter) this.voter = data.voter;
  }

  save() {
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ voter: this.voter, entries: this.entries }));
      this.saved = true;
    } catch {
      // Storage full or blocked. The rating still counts for this visit.
      this.saved = false;
    }
    return this.saved;
  }

  // Returns form errors without throwing, for showing next to the fields.
  validate(score, comment = '') {
    const errors = {};
    const value = Number(score);
    if (score === null || score === undefined || score === '' || !Number.isInteger(value) || value < 1 || value > 5) {
      errors.score = 'Pick one of the five faces to rate your checkout.';
    }
    const text = typeof comment === 'string' ? comment.trim() : '';
    if (text.length > this.maxComment) {
      errors.comment = `Your comment is ${chars(text.length - this.maxComment)} over the ${this.maxComment} character limit.`;
    }
    return errors;
  }

  // Saves the current shopper's rating. A second submit from the same shopper replaces
  // the first one, so nobody counts twice.
  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    if (errors.score) throw new RangeError(errors.score);
    if (errors.comment) throw new RangeError(errors.comment);
    const entry = { voter: this.voter, score: Number(score), comment: typeof comment === 'string' ? comment.trim() : '', at: this.now() };
    this.entries = [...this.entries.filter((e) => e.voter !== this.voter), entry];
    this.save();
    return { ...entry };
  }

  // Average of all ratings saved in this browser, to one decimal. Null when there are none.
  getAverageRating() {
    if (!this.entries.length) return null;
    const total = this.entries.reduce((sum, entry) => sum + entry.score, 0);
    return Math.round((total / this.entries.length) * 10) / 10;
  }

  hasUserVoted(voter = this.voter) {
    return this.entries.some((entry) => entry.voter === voter);
  }

  getUserRating(voter = this.voter) {
    const entry = this.entries.find((e) => e.voter === voter);
    return entry ? { ...entry } : null;
  }

  getBreakdown() {
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    this.entries.forEach((entry) => { counts[entry.score] += 1; });
    return { counts, total: this.entries.length, average: this.getAverageRating() };
  }

  // Demo helper: hands the widget to a new shopper so the average has more than one vote.
  nextShopper() {
    const numbers = this.entries.map((e) => Number(e.voter.replace('shopper-', '')) || 0);
    this.voter = `shopper-${Math.max(0, Number(this.voter.replace('shopper-', '')) || 0, ...numbers) + 1}`;
    this.save();
    return this.voter;
  }

  clearAll() {
    this.entries = [];
    this.voter = 'shopper-1';
    try {
      this.storage.removeItem(this.storageKey);
    } catch {
      // Nothing to clean up if storage is blocked.
    }
  }
}

export function mountFeedback(doc, widget) {
  const $ = (id) => doc.getElementById(id);
  const form = $('fb-form');
  const radios = [...form.querySelectorAll('input[name="score"]')];
  const comment = $('comment');
  const count = $('comment-count');
  const scoreError = $('score-error');
  const commentError = $('comment-error');
  const limitNote = $('limit-note');
  const thanks = $('thanks');
  const thanksDetail = $('thanks-detail');
  const thanksAverage = $('thanks-average');
  const voterName = $('voter-name');
  const summaryAvg = $('summary-average');
  const summaryRows = $('summary-rows');
  const storageNote = $('storage-note');
  let limitState = 'ok';

  const faceFor = (score) => FACES.find((face) => face.score === score);
  const shopperLabel = () => `Shopper ${widget.voter.replace('shopper-', '')}`;

  // The radio group's error is tied to the fieldset with aria-describedby in the HTML.
  // aria-invalid goes on the textarea only, where it is supported.
  function setError(el, field, message) {
    el.textContent = message || '';
    el.hidden = !message;
    if (field.tagName === 'TEXTAREA') field.setAttribute('aria-invalid', String(Boolean(message)));
  }

  function updateCount() {
    const length = comment.value.trim().length;
    const left = widget.maxComment - length;
    count.textContent = `${length} / ${widget.maxComment}`;
    count.classList.toggle('over', left < 0);
    // Only speak up when crossing into "nearly full" or "over", not on every key press.
    const state = left < 0 ? 'over' : left <= 20 ? 'near' : 'ok';
    if (state !== limitState) {
      limitNote.textContent = state === 'over' ? `${chars(-left)} over the limit.`
        : state === 'near' ? `${chars(left)} left.` : '';
      limitState = state;
    }
  }

  function drawSummary() {
    const { counts, total, average } = widget.getBreakdown();
    summaryAvg.textContent = average === null ? 'No ratings saved yet.' : `${average.toFixed(1)} out of 5 from ${total} ${total === 1 ? 'rating' : 'ratings'}`;
    summaryRows.replaceChildren(...[...FACES].reverse().map((face) => {
      const row = doc.createElement('li');
      const name = doc.createElement('span');
      name.className = 'row-name';
      name.textContent = `${face.emoji} ${face.label}`;
      const track = doc.createElement('span');
      track.className = 'row-track';
      track.setAttribute('aria-hidden', 'true');
      const fill = doc.createElement('span');
      fill.className = 'row-fill';
      fill.style.width = `${total ? (counts[face.score] / total) * 100 : 0}%`;
      track.append(fill);
      const num = doc.createElement('span');
      num.className = 'row-count';
      num.textContent = String(counts[face.score]);
      row.append(name, ' ', track, ' ', num);
      return row;
    }));
    storageNote.hidden = widget.saved;
  }

  function showThanks({ focus }) {
    const mine = widget.getUserRating();
    const avg = widget.getAverageRating();
    const face = faceFor(mine.score);
    thanksDetail.textContent = `${shopperLabel()} rated checkout ${mine.score} out of 5 (${face.label})${mine.comment ? ' and left a comment' : ''}.`;
    thanksAverage.textContent = `Average saved in this browser: ${avg.toFixed(1)} out of 5.`;
    form.hidden = true;
    thanks.hidden = false;
    if (focus) thanks.focus();
  }

  function showForm({ prefill }) {
    const mine = prefill ? widget.getUserRating() : null;
    radios.forEach((radio) => { radio.checked = mine ? Number(radio.value) === mine.score : false; });
    comment.value = mine ? mine.comment : '';
    setError(scoreError, radios[0].closest('fieldset'), '');
    setError(commentError, comment, '');
    updateCount();
    voterName.textContent = shopperLabel();
    thanks.hidden = true;
    form.hidden = false;
    (radios.find((r) => r.checked) || radios[0]).focus();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const picked = radios.find((radio) => radio.checked);
    const errors = widget.validate(picked?.value, comment.value);
    setError(scoreError, radios[0].closest('fieldset'), errors.score);
    setError(commentError, comment, errors.comment);
    if (errors.score) {
      radios[0].focus();
      return;
    }
    if (errors.comment) {
      comment.focus();
      return;
    }
    widget.submitRating(Number(picked.value), comment.value);
    drawSummary();
    showThanks({ focus: true });
  });

  radios.forEach((radio) => radio.addEventListener('change', () => setError(scoreError, radios[0].closest('fieldset'), '')));
  comment.addEventListener('input', () => {
    updateCount();
    if (!commentError.hidden && comment.value.trim().length <= widget.maxComment) setError(commentError, comment, '');
  });
  $('edit-vote').addEventListener('click', () => showForm({ prefill: true }));
  $('new-shopper').addEventListener('click', () => {
    widget.nextShopper();
    showForm({ prefill: false });
  });
  $('clear-all').addEventListener('click', () => {
    widget.clearAll();
    drawSummary();
    showForm({ prefill: false });
  });

  voterName.textContent = shopperLabel();
  updateCount();
  drawSummary();
  if (widget.hasUserVoted()) showThanks({ focus: false });
  return { showForm, showThanks, drawSummary };
}

if (typeof document !== 'undefined') {
  mountFeedback(document, new EcommerceStoreFeedbackWidget());
}

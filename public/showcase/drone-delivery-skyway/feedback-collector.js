// Skyway Express drop-off feedback. One DroneDeliverySkywayFeedbackWidget per delivery; ratings
// are saved in this browser (localStorage, or memory when storage is blocked) and never sent
// anywhere. The class itself has no DOM code, so the tests run it in Node.

export const STORAGE_KEY = 'skyway-dropoff-feedback';
export const MAX_COMMENT = 280;
export const FACES = [
  { score: 1, emoji: '😣', label: 'Bad drop' },
  { score: 2, emoji: '🙁', label: 'Not great' },
  { score: 3, emoji: '😐', label: 'Okay' },
  { score: 4, emoji: '🙂', label: 'Smooth' },
  { score: 5, emoji: '🤩', label: 'Spot on' },
];

export function memoryStorage() {
  const items = new Map();
  return {
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => { items.set(key, String(value)); },
    removeItem: (key) => { items.delete(key); },
  };
}

function pickStorage() {
  try {
    const store = globalThis.localStorage;
    store.setItem(`${STORAGE_KEY}:test`, '1');
    store.removeItem(`${STORAGE_KEY}:test`);
    return store;
  } catch {
    return memoryStorage();
  }
}

const toScore = (value) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : Number.NaN);
const isScore = (value) => Number.isInteger(value) && value >= 1 && value <= FACES.length;
const isRating = (rating) => Boolean(rating) && typeof rating === 'object' && isScore(rating.score);

export class DroneDeliverySkywayFeedbackWidget {
  constructor({
    deliveryId = 'drop',
    storage = pickStorage(),
    storageKey = STORAGE_KEY,
    maxComment = MAX_COMMENT,
    clock = () => new Date().toISOString(),
  } = {}) {
    this.deliveryId = String(deliveryId);
    this.storage = storage;
    this.storageKey = storageKey;
    this.maxComment = maxComment;
    this.clock = clock;
  }

  // Every saved rating, keyed by delivery id. Unreadable or foreign data counts as none.
  load() {
    try {
      const parsed = JSON.parse(this.storage.getItem(this.storageKey) ?? '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  save(all) {
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(all));
      return true;
    } catch {
      return false;
    }
  }

  // Returns { score?, comment? } messages; an empty object means the input is fine.
  validate(score, comment = '') {
    const errors = {};
    if (!isScore(toScore(score))) errors.score = 'Pick a face from 1 to 5 first.';
    const length = String(comment ?? '').trim().length;
    if (length > this.maxComment) errors.comment = `Keep the note to ${this.maxComment} characters (it has ${length}).`;
    return errors;
  }

  // Saves a 1 to 5 score and an optional note for this delivery. Each delivery takes one vote;
  // clearRating() makes room for a new one. `saved` is false when storage refused the write.
  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    if (!Object.keys(errors).length && this.hasUserVoted()) errors.vote = 'You already rated this drop-off.';
    if (Object.keys(errors).length) return { ok: false, errors };

    const rating = { score: toScore(score), comment: String(comment ?? '').trim(), at: this.clock() };
    const all = this.load();
    all[this.deliveryId] = rating;
    return { ok: true, rating, saved: this.save(all) };
  }

  getRating() {
    const rating = this.load()[this.deliveryId];
    return isRating(rating) ? { ...rating } : null;
  }

  hasUserVoted() {
    return this.getRating() !== null;
  }

  clearRating() {
    const all = this.load();
    if (!Object.hasOwn(all, this.deliveryId)) return false;
    delete all[this.deliveryId];
    return this.save(all);
  }

  // Valid ratings for every delivery sharing this storage key.
  getAllRatings() {
    return Object.values(this.load()).filter(isRating);
  }

  // Mean score across those ratings, rounded to one decimal, or null before the first one.
  getAverageRating() {
    const ratings = this.getAllRatings();
    if (!ratings.length) return null;
    const sum = ratings.reduce((total, rating) => total + rating.score, 0);
    return Math.round((sum / ratings.length) * 10) / 10;
  }
}

// ---- Page wiring (browser only) ----

if (typeof document !== 'undefined') {
  const template = document.getElementById('dfb-template');
  const average = document.getElementById('dfb-average');
  const clearButton = document.getElementById('dfb-clear');
  const cards = [];

  const refreshSummary = () => {
    const probe = cards[0].widget;
    const mean = probe.getAverageRating();
    const count = probe.getAllRatings().length;
    average.textContent = mean === null
      ? 'No ratings yet.'
      : `${mean} out of 5 from ${count} drop-off${count === 1 ? '' : 's'} rated in this browser.`;
    clearButton.hidden = count === 0;
  };

  document.querySelectorAll('[data-drop-id]').forEach((drop) => {
    const deliveryId = drop.dataset.dropId;
    const widget = new DroneDeliverySkywayFeedbackWidget({ deliveryId });
    const root = template.content.firstElementChild.cloneNode(true);
    const q = (selector) => root.querySelector(selector);
    const form = q('.dfb-form');
    const scale = q('.dfb-scale');
    const textarea = q('.dfb-comment');
    const counter = q('.dfb-count');
    const scoreError = q('.dfb-score-error');
    const commentError = q('.dfb-comment-error');
    const ack = q('.dfb-ack');
    const id = (name) => `dfb-${deliveryId}-${name}`;
    let picked = null;
    let changing = false;

    // Wire up ids so labels, errors and the group name all point at the right elements.
    q('.dfb-question').id = id('question');
    scoreError.id = id('score-error');
    commentError.id = id('comment-error');
    counter.id = id('count');
    textarea.id = id('comment');
    q('.dfb-label').htmlFor = textarea.id;
    scale.setAttribute('aria-labelledby', `${id('question')} ${drop.querySelector('h2').id}`);
    scale.setAttribute('aria-describedby', scoreError.id);
    textarea.setAttribute('aria-describedby', `${counter.id} ${commentError.id}`);
    q('.dfb-ack-text').id = id('ack-text');
    q('.dfb-ack-score').id = id('ack-score');
    ack.setAttribute('aria-labelledby', `${id('ack-text')} ${id('ack-score')}`);

    const faceButtons = FACES.map((face) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'dfb-face';
      button.dataset.score = String(face.score);
      button.setAttribute('aria-pressed', 'false');
      const emoji = document.createElement('span');
      emoji.className = 'dfb-face-emoji';
      emoji.setAttribute('aria-hidden', 'true');
      emoji.textContent = face.emoji;
      const text = document.createElement('span');
      text.className = 'dfb-face-label';
      text.textContent = face.label;
      button.append(emoji, text);
      button.addEventListener('click', () => pick(face.score));
      scale.append(button);
      return button;
    });

    const setError = (el, message) => {
      el.textContent = message ?? '';
      el.hidden = !message;
    };

    function pick(score) {
      picked = score;
      faceButtons.forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.score) === score)));
      setError(scoreError, '');
    }

    const updateCounter = () => {
      const length = textarea.value.trim().length;
      counter.textContent = `${length} / ${widget.maxComment}`;
      counter.dataset.level = length > widget.maxComment ? 'over' : length > widget.maxComment * 0.9 ? 'near' : 'ok';
    };

    const showAck = (moveFocus) => {
      const rating = widget.getRating();
      const face = FACES[rating.score - 1];
      q('.dfb-ack-emoji').textContent = face.emoji;
      q('.dfb-ack-score').textContent = `You rated this drop-off "${face.label}" (${rating.score} of 5).`;
      q('.dfb-ack-comment').textContent = rating.comment ? `Your note: "${rating.comment}"` : '';
      form.hidden = true;
      ack.hidden = false;
      if (moveFocus) ack.focus();
    };

    const showForm = (previous) => {
      changing = Boolean(previous);
      q('.dfb-cancel').hidden = !changing;
      pick(previous ? previous.score : null);
      textarea.value = previous ? previous.comment : '';
      textarea.removeAttribute('aria-invalid');
      setError(scoreError, '');
      setError(commentError, '');
      updateCounter();
      ack.hidden = true;
      form.hidden = false;
    };

    textarea.addEventListener('input', updateCounter);

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      // When changing a rating, the old one is only dropped once the new input is valid.
      if (changing && !Object.keys(widget.validate(picked, textarea.value)).length) widget.clearRating();
      const result = widget.submitRating(picked, textarea.value);
      setError(scoreError, result.errors?.score ?? result.errors?.vote);
      setError(commentError, result.errors?.comment);
      if (result.errors?.comment) textarea.setAttribute('aria-invalid', 'true');
      else textarea.removeAttribute('aria-invalid');
      if (!result.ok) {
        if (result.errors.score) faceButtons[0].focus();
        else if (result.errors.comment) textarea.focus();
        return;
      }
      changing = false;
      q('.dfb-ack-storage').hidden = result.saved;
      showAck(true);
      refreshSummary();
    });

    q('.dfb-change').addEventListener('click', () => {
      const previous = widget.getRating();
      showForm(previous);
      faceButtons[previous.score - 1].focus();
    });
    q('.dfb-cancel').addEventListener('click', () => {
      changing = false;
      showAck(true);
    });

    drop.append(root);
    cards.push({ widget, showForm });
    if (widget.hasUserVoted()) showAck(false);
    else showForm(null);
  });

  clearButton.addEventListener('click', () => {
    cards.forEach(({ widget, showForm }) => {
      widget.clearRating();
      showForm(null);
    });
    refreshSummary();
    average.focus();
  });

  refreshSummary();
}

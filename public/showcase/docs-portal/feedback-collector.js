// Prisma Docs "Was this section helpful?" widget. Ratings are saved in this browser only
// (localStorage, with an in-memory fallback); nothing is sent anywhere. The class has no DOM
// code, so it runs in Node for the tests.

export const STORAGE_KEY = 'prisma-docs-feedback';
export const MAX_COMMENT = 500;
export const SCALE = [
  { score: 1, emoji: '😞', label: 'Not at all' },
  { score: 2, emoji: '😕', label: 'Not really' },
  { score: 3, emoji: '😐', label: 'Partly' },
  { score: 4, emoji: '🙂', label: 'Mostly' },
  { score: 5, emoji: '😍', label: 'Very helpful' },
];

export function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}

function browserStorage() {
  try {
    const store = globalThis.localStorage;
    const probe = `${STORAGE_KEY}:probe`;
    store.setItem(probe, '1');
    store.removeItem(probe);
    return store;
  } catch {
    return memoryStorage();
  }
}

const isScore = (value) => Number.isInteger(value) && value >= 1 && value <= SCALE.length;
const isEntry = (entry) => Boolean(entry) && typeof entry === 'object' && isScore(entry.score);

export class DocsPortalFeedbackWidget {
  constructor({
    sectionId = 'page',
    storage = browserStorage(),
    storageKey = STORAGE_KEY,
    maxComment = MAX_COMMENT,
    now = () => new Date().toISOString(),
  } = {}) {
    this.sectionId = sectionId;
    this.storage = storage;
    this.storageKey = storageKey;
    this.maxComment = maxComment;
    this.now = now;
  }

  // All saved ratings keyed by section id. Broken or foreign data reads as empty.
  readAll() {
    try {
      const data = JSON.parse(this.storage.getItem(this.storageKey) ?? '{}');
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  }

  writeAll(data) {
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  // Field errors as { score, comment } messages. Empty object means the input is fine.
  validate(score, comment = '') {
    const errors = {};
    const value = typeof score === 'number' || typeof score === 'string' ? Number(score) : Number.NaN;
    if (!isScore(value)) {
      errors.score = 'Pick how helpful this section was first.';
    }
    const text = String(comment ?? '').trim();
    if (text.length > this.maxComment) {
      errors.comment = `Keep the comment to ${this.maxComment} characters or fewer (it has ${text.length}).`;
    }
    return errors;
  }

  // Saves one rating (1-5) and an optional comment for this section. One vote per section:
  // a second call is refused until withdrawVote(). `saved` is false if storage was full or blocked.
  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    if (!errors.score && !errors.comment && this.hasUserVoted()) {
      errors.vote = 'You already rated this section.';
    }
    if (Object.keys(errors).length) return { ok: false, errors };

    const entry = { score: Number(score), comment: String(comment ?? '').trim(), at: this.now() };
    const all = this.readAll();
    all[this.sectionId] = entry;
    return { ok: true, entry, saved: this.writeAll(all) };
  }

  getRating() {
    const entry = this.readAll()[this.sectionId];
    return isEntry(entry) ? { ...entry } : null;
  }

  hasUserVoted() {
    return this.getRating() !== null;
  }

  withdrawVote() {
    const all = this.readAll();
    if (!Object.hasOwn(all, this.sectionId)) return false;
    delete all[this.sectionId];
    return this.writeAll(all);
  }

  // Valid ratings saved in this browser, across every section that uses the same storage key.
  getRatings() {
    return Object.values(this.readAll()).filter(isEntry);
  }

  // Mean of those ratings to one decimal, or null when there are none yet.
  getAverageRating() {
    const ratings = this.getRatings();
    if (!ratings.length) return null;
    const total = ratings.reduce((sum, entry) => sum + entry.score, 0);
    return Math.round((total / ratings.length) * 10) / 10;
  }
}

// ---- Page wiring (browser only) ----

if (typeof document !== 'undefined') {
  const template = document.getElementById('fb-template');
  const summary = document.getElementById('fb-summary');
  const clearAll = document.getElementById('fb-clear');
  const widgets = [];

  const updateSummary = () => {
    const probe = widgets[0].widget;
    const average = probe.getAverageRating();
    const count = probe.getRatings().length;
    summary.textContent = average === null
      ? 'No ratings saved in this browser yet.'
      : `Your average across ${count} rated section${count === 1 ? '' : 's'}: ${average} out of 5.`;
    clearAll.hidden = count === 0;
  };

  document.querySelectorAll('[data-feedback-section]').forEach((section) => {
    const sectionId = section.dataset.feedbackSection;
    const title = section.querySelector('h2').textContent;
    const root = template.content.firstElementChild.cloneNode(true);
    const q = (selector) => root.querySelector(selector);
    const form = q('form');
    const options = q('.fb-options');
    const commentBox = q('.fb-comment');
    const textarea = q('textarea');
    const counter = q('.fb-count');
    const scoreError = q('.fb-score-error');
    const commentError = q('.fb-comment-error');
    const thanks = q('.fb-thanks');
    const widget = new DocsPortalFeedbackWidget({ sectionId });
    let editing = false;
    const id = (name) => `fb-${sectionId}-${name}`;

    q('legend').textContent = `Was "${title}" helpful?`;
    for (const step of SCALE) {
      const label = document.createElement('label');
      label.className = 'fb-option';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = id('score');
      input.value = String(step.score);
      const emoji = document.createElement('span');
      emoji.className = 'fb-emoji';
      emoji.setAttribute('aria-hidden', 'true');
      emoji.textContent = step.emoji;
      const text = document.createElement('span');
      text.className = 'fb-text';
      text.textContent = step.label;
      label.append(input, emoji, text);
      options.append(label);
    }
    textarea.id = id('comment');
    q('.fb-comment label').htmlFor = textarea.id;
    counter.id = id('count');
    scoreError.id = id('score-error');
    commentError.id = id('comment-error');
    textarea.setAttribute('aria-describedby', `${counter.id} ${commentError.id}`);
    q('fieldset').setAttribute('aria-describedby', scoreError.id);
    // The thank-you box takes focus, so give it a name that includes the rating.
    q('.fb-thanks-title').id = id('thanks-title');
    q('.fb-thanks-score').id = id('thanks-score');
    thanks.setAttribute('aria-labelledby', `${id('thanks-title')} ${id('thanks-score')}`);

    const showError = (el, message) => {
      el.textContent = message ?? '';
      el.hidden = !message;
    };

    const updateCounter = () => {
      const length = textarea.value.trim().length;
      counter.textContent = `${length} / ${widget.maxComment}`;
      counter.dataset.level = length > widget.maxComment ? 'over' : length > widget.maxComment * 0.9 ? 'near' : 'ok';
    };

    const showThanks = (moveFocus) => {
      const rating = widget.getRating();
      const step = SCALE[rating.score - 1];
      q('.fb-thanks-score').textContent = `You rated this section "${step.label}" (${rating.score} of 5).`;
      q('.fb-thanks-comment').textContent = rating.comment ? `Your note: "${rating.comment}"` : '';
      form.hidden = true;
      thanks.hidden = false;
      if (moveFocus) thanks.focus();
    };

    const showForm = (previous) => {
      editing = Boolean(previous);
      q('.fb-cancel').hidden = !editing;
      form.reset();
      if (previous) {
        form.querySelector(`input[value="${previous.score}"]`).checked = true;
        textarea.value = previous.comment;
      }
      commentBox.hidden = !previous;
      showError(scoreError, '');
      showError(commentError, '');
      textarea.removeAttribute('aria-invalid');
      updateCounter();
      thanks.hidden = true;
      form.hidden = false;
    };

    options.addEventListener('change', () => {
      commentBox.hidden = false;
      showError(scoreError, '');
    });
    textarea.addEventListener('input', updateCounter);

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const picked = form.querySelector('input[type="radio"]:checked');
      const score = picked ? picked.value : null;
      // When changing an answer, the old vote only goes once the new one is valid.
      if (editing && !Object.keys(widget.validate(score, textarea.value)).length) widget.withdrawVote();
      const result = widget.submitRating(score, textarea.value);
      showError(scoreError, result.errors?.score ?? result.errors?.vote);
      showError(commentError, result.errors?.comment);
      if (result.errors?.comment) textarea.setAttribute('aria-invalid', 'true');
      else textarea.removeAttribute('aria-invalid');
      if (!result.ok) {
        if (result.errors.score) form.querySelector('input[type="radio"]').focus();
        else if (result.errors.comment) textarea.focus();
        return;
      }
      editing = false;
      q('.fb-thanks-storage').hidden = result.saved;
      showThanks(true);
      updateSummary();
    });

    q('.fb-change').addEventListener('click', () => {
      showForm(widget.getRating());
      form.querySelector('input[type="radio"]:checked')?.focus();
    });
    q('.fb-cancel').addEventListener('click', () => {
      editing = false;
      showThanks(true);
    });

    widgets.push({ widget, showForm, showThanks });
    section.append(root);
    if (widget.hasUserVoted()) showThanks(false);
    else showForm(null);
  });

  clearAll.addEventListener('click', () => {
    widgets.forEach(({ widget, showForm }) => {
      widget.withdrawVote();
      showForm(null);
    });
    updateSummary();
    summary.focus();
  });

  updateSummary();
}

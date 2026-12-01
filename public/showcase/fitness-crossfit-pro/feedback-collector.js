// Post-WOD check-in widget for PULSE-WOD.
// One rating per calendar day, kept in this browser only (localStorage when it is allowed).
// Nothing is sent to a server or a coach.

export const SCALE = [
  { score: 1, emoji: '😫', label: 'Rough' },
  { score: 2, emoji: '😕', label: 'Meh' },
  { score: 3, emoji: '😐', label: 'Okay' },
  { score: 4, emoji: '💪', label: 'Strong' },
  { score: 5, emoji: '🔥', label: 'On fire' },
];
export const MAX_COMMENT = 280;
const STORAGE_KEY = 'pulse-wod-checkins';
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isScore = (value) => Number.isInteger(value) && value >= 1 && value <= SCALE.length;
const pad = (n) => String(n).padStart(2, '0');
const byDay = (a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0);

// Local calendar day, so a 9 pm session still counts as today.
export function dayKey(time) {
  const date = new Date(time);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatDay(key) {
  const [year, month, day] = key.split('-').map(Number);
  const weekday = new Date(year, month - 1, day).getDay();
  return `${WEEKDAYS[weekday]} ${day} ${MONTHS[month - 1]}`;
}

export function scaleStep(score) {
  return SCALE.find((step) => step.score === score) ?? null;
}

export class FitnessCrossfitProFeedbackWidget {
  constructor({ storage = null, key = STORAGE_KEY, maxComment = MAX_COMMENT, maxEntries = 30, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.key = key;
    this.maxComment = maxComment;
    this.maxEntries = maxEntries;
    this.now = now;
    this.ratings = this.load();
  }

  today() {
    return dayKey(this.now());
  }

  // Saved data can be missing, blocked or edited by hand. Keep well formed entries only,
  // one per day (the last one wins), oldest first.
  load() {
    let saved;
    try {
      saved = JSON.parse(this.storage?.getItem(this.key) ?? '[]');
    } catch {
      return [];
    }
    if (!Array.isArray(saved)) return [];
    const perDay = new Map();
    for (const entry of saved) {
      if (!isScore(entry?.score) || !DAY_PATTERN.test(entry?.day ?? '')) continue;
      const comment = typeof entry.comment === 'string' ? entry.comment.slice(0, this.maxComment) : '';
      perDay.set(entry.day, { day: entry.day, score: entry.score, comment });
    }
    return [...perDay.values()].sort(byDay).slice(-this.maxEntries);
  }

  persist() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.key, JSON.stringify(this.ratings));
      return true;
    } catch {
      // Storage is full or blocked. The check-in still counts until the tab is closed.
      return false;
    }
  }

  // One message per broken field. An empty object means the input is fine.
  validate(score, comment = '') {
    const errors = {};
    if (!isScore(score)) errors.score = 'Pick how the WOD felt, from Rough to On fire.';
    const length = String(comment ?? '').trim().length;
    if (length > this.maxComment) {
      errors.comment = `Keep the note to ${this.maxComment} characters. It is ${length} right now.`;
    }
    return errors;
  }

  // Saves today's check-in. A second check-in on the same day replaces the first one.
  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    if (Object.keys(errors).length) return { ok: false, errors };
    const entry = { day: this.today(), score, comment: String(comment ?? '').trim() };
    const replaced = this.hasUserVoted(entry.day);
    this.ratings = [...this.ratings.filter((saved) => saved.day !== entry.day), entry]
      .sort(byDay)
      .slice(-this.maxEntries);
    return { ok: true, entry, replaced, saved: this.persist() };
  }

  // Average over every saved day, to one decimal. null before the first check-in.
  getAverageRating() {
    if (!this.ratings.length) return null;
    const total = this.ratings.reduce((sum, entry) => sum + entry.score, 0);
    return Math.round((total / this.ratings.length) * 10) / 10;
  }

  // Check-ins are daily, so this answers "has the athlete rated today's WOD yet?".
  hasUserVoted(day = this.today()) {
    return this.ratings.some((entry) => entry.day === day);
  }

  entryFor(day = this.today()) {
    return this.ratings.find((entry) => entry.day === day) ?? null;
  }

  // Newest first, for the "last check-ins" list.
  recent(limit = 7) {
    return this.ratings.slice(-limit).reverse();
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
  const noun = count === 1 ? 'check-in' : 'check-ins';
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
  const submit = $('submit');
  const todayNote = $('today-note');
  const thanks = $('thanks');
  const thanksTitle = $('thanks-title');
  const thanksText = $('thanks-text');
  const thanksSummary = $('thanks-summary');
  const recentBox = $('recent');
  const recentList = $('recent-list');
  const status = $('status');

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

  function focusScale() {
    (radios.find((radio) => radio.checked) ?? radios[0]).focus();
  }

  function renderRecent() {
    const items = widget.recent();
    recentList.replaceChildren(...items.map((entry) => {
      const step = scaleStep(entry.score);
      const li = doc.createElement('li');
      const day = doc.createElement('span');
      day.className = 'recent-day';
      day.textContent = entry.day === widget.today() ? 'Today' : formatDay(entry.day);
      const face = doc.createElement('span');
      face.className = 'recent-face';
      face.setAttribute('aria-hidden', 'true');
      face.textContent = step.emoji;
      const label = doc.createElement('span');
      label.className = 'recent-label';
      label.textContent = `${step.label} (${entry.score}/5)`;
      li.append(day, face, label);
      if (entry.comment) {
        const note = doc.createElement('span');
        note.className = 'recent-note';
        note.textContent = entry.comment;
        li.append(note);
      }
      return li;
    }));
    recentBox.hidden = items.length === 0;
  }

  // Fills the form with today's check-in when there is one, so saving again edits it.
  function showForm() {
    const todays = widget.entryFor();
    form.reset();
    if (todays) {
      radios.find((radio) => Number(radio.value) === todays.score).checked = true;
      comment.value = todays.comment;
    }
    todayNote.textContent = todays
      ? `You already checked in today (${scaleStep(todays.score).label}). Saving again replaces it.`
      : '';
    todayNote.hidden = !todays;
    submit.textContent = todays ? 'Update check-in' : 'Save check-in';
    showError(scoreError, null, '');
    showError(commentError, comment, '');
    updateCounter();
    thanks.hidden = true;
    form.hidden = false;
    renderRecent();
  }

  radios.forEach((radio) => radio.addEventListener('change', () => showError(scoreError, null, '')));
  comment.addEventListener('input', updateCounter);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const result = widget.submitRating(selectedScore(), comment.value);
    if (!result.ok) {
      showError(scoreError, null, result.errors.score);
      showError(commentError, comment, result.errors.comment);
      if (result.errors.score) focusScale();
      else comment.focus();
      return;
    }
    const { score } = result.entry;
    thanksTitle.textContent = result.replaced ? 'Check-in updated' : 'Check-in saved';
    thanksText.textContent = `Today's WOD: ${score} out of 5 (${scaleStep(score).label}).`
      + (result.saved ? '' : ' This browser blocked saving, so it will be gone when you close the tab.');
    thanksSummary.textContent = summaryText(widget);
    form.hidden = true;
    todayNote.hidden = true;
    thanks.hidden = false;
    renderRecent();
    thanksTitle.focus();
  });

  $('edit-today').addEventListener('click', () => {
    showForm();
    focusScale();
  });

  $('clear-ratings').addEventListener('click', () => {
    widget.clear();
    showForm();
    status.textContent = 'Saved check-ins removed from this browser.';
    focusScale();
  });

  showForm();
}

if (typeof document !== 'undefined') {
  let storage = null;
  try {
    storage = globalThis.localStorage;
  } catch {
    // Some privacy modes throw on access. The widget then works for this tab only.
  }
  mount(document, new FitnessCrossfitProFeedbackWidget({ storage }));
}

export const MOODS = [
  { score: 1, label: 'Rough' },
  { score: 2, label: 'Meh' },
  { score: 3, label: 'Okay' },
  { score: 4, label: 'Smooth' },
  { score: 5, label: 'Amazing' },
];

const STORAGE_KEY = 'metaspace-session-feedback';

export class VrMetaverseHubFeedbackWidget {
  constructor({ storage = null, maxComment = 240, keep = 40, clock = () => Date.now() } = {}) {
    this.storage = storage;
    this.maxComment = maxComment;
    this.keep = keep;
    this.clock = clock;
    this.ratings = this.read();
  }

  // Anything that is not a list of { score: 1..5 } is treated as no saved ratings.
  read() {
    let raw = null;
    try {
      raw = JSON.parse(this.storage?.getItem(STORAGE_KEY) ?? 'null');
    } catch {
      return [];
    }
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item) => VrMetaverseHubFeedbackWidget.isScore(item?.score))
      .map((item) => ({ score: item.score, comment: typeof item.comment === 'string' ? item.comment.slice(0, this.maxComment) : '', time: Number(item.time) || 0 }))
      .slice(-this.keep);
  }

  write() {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.ratings));
    } catch {
      // Private mode or a full quota: the rating still counts for this visit.
    }
  }

  static isScore(value) {
    return Number.isInteger(value) && value >= 1 && value <= MOODS.length;
  }

  // Validates, saves, and returns { ok, rating } or { ok: false, field, message }.
  submitRating(score, comment = '') {
    if (!VrMetaverseHubFeedbackWidget.isScore(score)) {
      return { ok: false, field: 'score', message: 'Choose how the session felt first.' };
    }
    const note = typeof comment === 'string' ? comment.trim() : '';
    if (note.length > this.maxComment) {
      return { ok: false, field: 'comment', message: `The note is ${note.length - this.maxComment} characters over the ${this.maxComment} limit.` };
    }
    const rating = { score, comment: note, time: this.clock() };
    this.ratings = [...this.ratings, rating].slice(-this.keep);
    this.write();
    return { ok: true, rating };
  }

  // Mean of the ratings stored in this browser, one decimal place. null when nothing is stored.
  getAverageRating() {
    const count = this.ratings.length;
    if (count === 0) return null;
    return Math.round((this.ratings.reduce((sum, rating) => sum + rating.score, 0) / count) * 10) / 10;
  }

  hasUserVoted() {
    return this.ratings.length > 0;
  }

  forget() {
    this.ratings = [];
    try {
      this.storage?.removeItem(STORAGE_KEY);
    } catch {
      // Nothing more to do if storage is blocked.
    }
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    // Storage can throw on access in some privacy modes.
  }
  const widget = new VrMetaverseHubFeedbackWidget({ storage });

  const toggle = $('fb-toggle');
  const panel = $('fb-panel');
  const form = $('fb-form');
  const note = $('fb-note');
  const counter = $('fb-counter');
  const problem = $('fb-problem');
  const done = $('fb-done');
  const firstRadio = () => form.querySelector('input[name="mood"]:checked') ?? form.querySelector('input[name="mood"]');

  const renderSaved = () => {
    const average = widget.getAverageRating();
    const count = widget.ratings.length;
    $('fb-saved').textContent = average === null
      ? 'No ratings saved in this browser yet.'
      : `This browser has ${count} saved ${count === 1 ? 'rating' : 'ratings'}, averaging ${average} / 5.`;
    $('fb-forget').hidden = average === null;
    toggle.querySelector('.fab-hint').textContent = widget.hasUserVoted() ? 'Rate again' : 'Rate this session';
  };

  const renderCounter = () => {
    const left = widget.maxComment - note.value.length;
    counter.textContent = `${left} characters left`;
    counter.classList.toggle('low', left <= 20);
  };

  const open = () => {
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    (done.hidden ? firstRadio() : $('fb-done-title')).focus();
  };
  const close = () => {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.focus();
  };

  toggle.addEventListener('click', () => (panel.hidden ? open() : close()));
  $('fb-close').addEventListener('click', close);
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const picked = form.querySelector('input[name="mood"]:checked');
    const result = widget.submitRating(picked ? Number(picked.value) : null, note.value);
    if (!result.ok) {
      problem.textContent = result.message;
      problem.hidden = false;
      if (result.field === 'comment') {
        note.setAttribute('aria-invalid', 'true');
        note.focus();
      } else {
        firstRadio().focus();
      }
      return;
    }
    const mood = MOODS[result.rating.score - 1];
    $('fb-done-text').textContent = `Logged "${mood.label}" (${mood.score}/5)${result.rating.comment ? ' with your note' : ''}. It stays on this device.`;
    renderSaved();
    form.hidden = true;
    done.hidden = false;
    $('fb-done-title').focus();
  });

  form.addEventListener('change', () => { problem.hidden = true; });
  note.addEventListener('input', () => {
    note.removeAttribute('aria-invalid');
    renderCounter();
  });

  $('fb-again').addEventListener('click', () => {
    form.reset();
    renderCounter();
    problem.hidden = true;
    done.hidden = true;
    form.hidden = false;
    firstRadio().focus();
  });

  $('fb-forget').addEventListener('click', () => {
    widget.forget();
    renderSaved();
    $('fb-saved').focus();
  });

  renderCounter();
  renderSaved();
}

// VitalityAI weekly report feedback: emoji rating, optional "what would help" tags and a note.
// Everything stays in this browser (localStorage when it is allowed). Nothing is sent anywhere.

export const SCALE = [
  { score: 1, emoji: '😞', label: 'Not helpful' },
  { score: 2, emoji: '😕', label: 'A little' },
  { score: 3, emoji: '😐', label: 'Okay' },
  { score: 4, emoji: '🙂', label: 'Helpful' },
  { score: 5, emoji: '😄', label: 'Very helpful' },
];
export const TAGS = [
  { id: 'charts', label: 'Clearer charts' },
  { id: 'sleep', label: 'More sleep tips' },
  { id: 'labs', label: 'Explain my lab results' },
  { id: 'reminders', label: 'Fewer reminders' },
];
export const MAX_COMMENT = 240;
const STORAGE_KEY = 'vitalityai-report-feedback';
const TAG_IDS = new Set(TAGS.map((tag) => tag.id));

const isScore = (value) => Number.isInteger(value) && value >= 1 && value <= SCALE.length;
// Known tag ids only, each once, in the order of TAGS.
const cleanTags = (tags) => {
  const picked = new Set(Array.isArray(tags) ? tags : []);
  return TAGS.map((tag) => tag.id).filter((id) => picked.has(id));
};

export function labelFor(score) {
  return SCALE.find((step) => step.score === score)?.label ?? '';
}

export class HealthVitalityFeedbackWidget {
  constructor({ storage = null, key = STORAGE_KEY, maxComment = MAX_COMMENT, maxEntries = 100, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.key = key;
    this.maxComment = maxComment;
    this.maxEntries = maxEntries;
    this.now = now;
    this.ratings = this.load();
  }

  // Saved data may be missing, blocked or hand edited, so only well formed entries survive.
  load() {
    let saved;
    try {
      saved = JSON.parse(this.storage?.getItem(this.key) ?? '[]');
    } catch {
      return [];
    }
    if (!Array.isArray(saved)) return [];
    return saved
      .filter((entry) => isScore(entry?.score))
      .map((entry) => ({
        score: entry.score,
        comment: typeof entry.comment === 'string' ? entry.comment.slice(0, this.maxComment) : '',
        tags: cleanTags(entry.tags),
        at: Number.isFinite(entry.at) ? entry.at : 0,
      }))
      .slice(-this.maxEntries);
  }

  persist() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.key, JSON.stringify(this.ratings));
      return true;
    } catch {
      // Full or blocked storage: the rating still counts for this tab.
      return false;
    }
  }

  // Returns one message per field that needs fixing. An empty object means all good.
  validate(score, comment = '') {
    const errors = {};
    if (!isScore(score)) errors.score = 'Choose how helpful the report was, from Not helpful to Very helpful.';
    const length = String(comment ?? '').trim().length;
    if (length > this.maxComment) {
      errors.comment = `Please shorten the note to ${this.maxComment} characters (now ${length}).`;
    }
    return errors;
  }

  // tags is optional: ids from TAGS. Unknown ids and repeats are dropped.
  submitRating(score, comment = '', tags = []) {
    const errors = this.validate(score, comment);
    if (Object.keys(errors).length) return { ok: false, errors };
    const entry = { score, comment: String(comment ?? '').trim(), tags: cleanTags(tags), at: this.now() };
    this.ratings = [...this.ratings, entry].slice(-this.maxEntries);
    return { ok: true, entry, saved: this.persist() };
  }

  // Mean of all saved ratings to one decimal, or null when there are none.
  getAverageRating() {
    if (this.ratings.length === 0) return null;
    const sum = this.ratings.reduce((total, entry) => total + entry.score, 0);
    return Math.round((sum / this.ratings.length) * 10) / 10;
  }

  hasUserVoted() {
    return this.ratings.length > 0;
  }

  // How many ratings landed on each step of the scale, highest first, with whole percents.
  getDistribution() {
    const total = this.ratings.length;
    return [...SCALE].reverse().map(({ score, label }) => {
      const count = this.ratings.filter((entry) => entry.score === score).length;
      return { score, label, count, percent: total ? Math.round((count / total) * 100) : 0 };
    });
  }

  clear() {
    this.ratings = [];
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // Blocked storage has nothing to remove.
    }
  }
}

export function summaryText(widget) {
  const count = widget.ratings.length;
  if (count === 0) return '';
  return `${count} ${count === 1 ? 'rating' : 'ratings'} saved on this device, average ${widget.getAverageRating().toFixed(1)} out of 5.`;
}

function mount(doc, widget) {
  const $ = (id) => doc.getElementById(id);
  const form = $('feedback-form');
  const radios = [...form.querySelectorAll('input[name="score"]')];
  const tagButtons = [...form.querySelectorAll('[data-tag]')];
  const scoreError = $('score-error');
  const comment = $('comment');
  const counter = $('comment-count');
  const commentError = $('comment-error');
  const thanks = $('thanks');
  const thanksTitle = $('thanks-title');
  const thanksText = $('thanks-text');
  const summary = $('summary');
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

  function renderSummary() {
    summary.hidden = !widget.hasUserVoted();
    $('summary-text').textContent = summaryText(widget);
    $('distribution').replaceChildren(...widget.getDistribution().map((row) => {
      const li = doc.createElement('li');
      const label = doc.createElement('span');
      label.className = 'dist-label';
      label.textContent = row.label;
      const track = doc.createElement('span');
      track.className = 'dist-track';
      track.setAttribute('aria-hidden', 'true');
      const fill = doc.createElement('span');
      fill.className = 'dist-fill';
      fill.style.width = `${row.percent}%`;
      track.append(fill);
      const count = doc.createElement('span');
      count.className = 'dist-count';
      // Leading space so the label and the count are not read out as one word.
      count.textContent = ` ${row.count} (${row.percent}%)`;
      li.append(label, track, count);
      return li;
    }));
  }

  const selectedScore = () => {
    const checked = radios.find((radio) => radio.checked);
    return checked ? Number(checked.value) : null;
  };
  const selectedTags = () => tagButtons
    .filter((buttonEl) => buttonEl.getAttribute('aria-pressed') === 'true')
    .map((buttonEl) => buttonEl.dataset.tag);

  radios.forEach((radio) => radio.addEventListener('change', () => showError(scoreError, null, '')));
  tagButtons.forEach((buttonEl) => buttonEl.addEventListener('click', () => {
    const pressed = buttonEl.getAttribute('aria-pressed') === 'true';
    buttonEl.setAttribute('aria-pressed', String(!pressed));
  }));
  comment.addEventListener('input', updateCounter);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const result = widget.submitRating(selectedScore(), comment.value, selectedTags());
    if (!result.ok) {
      showError(scoreError, null, result.errors.score);
      showError(commentError, comment, result.errors.comment);
      if (result.errors.score) radios[0].focus();
      else comment.focus();
      return;
    }
    const { score, tags } = result.entry;
    const tagText = tags.length
      ? ` You asked for: ${tags.map((id) => TAGS.find((tag) => tag.id === id).label.toLowerCase()).join(', ')}.`
      : '';
    thanksText.textContent = `You rated this week's report ${score} out of 5 (${labelFor(score)}).${tagText}`
      + (result.saved ? '' : ' This browser blocked saving, so it is only kept until you close the tab.');
    form.hidden = true;
    thanks.hidden = false;
    renderSummary();
    thanksTitle.focus();
  });

  function resetForm() {
    form.reset();
    tagButtons.forEach((buttonEl) => buttonEl.setAttribute('aria-pressed', 'false'));
    showError(scoreError, null, '');
    showError(commentError, comment, '');
    updateCounter();
    thanks.hidden = true;
    form.hidden = false;
    renderSummary();
  }

  $('rate-again').addEventListener('click', () => {
    resetForm();
    radios[0].focus();
  });

  $('clear-ratings').addEventListener('click', () => {
    widget.clear();
    resetForm();
    status.textContent = 'Saved feedback removed from this device.';
    radios[0].focus();
  });

  updateCounter();
  renderSummary();
}

if (typeof document !== 'undefined') {
  let storage = null;
  try {
    storage = globalThis.localStorage;
  } catch {
    // Some privacy modes throw on access. The widget then only lasts for this tab.
  }
  mount(document, new HealthVitalityFeedbackWidget({ storage }));
}

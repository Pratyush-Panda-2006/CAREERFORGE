// "Was this dashboard useful?" feedback widget for CloudPulse.
// Ratings are stored in this browser only (localStorage when allowed). Nothing is sent anywhere.

export const SCALE = [
  { score: 1, emoji: '😫', label: 'Frustrating' },
  { score: 2, emoji: '🙁', label: 'Not great' },
  { score: 3, emoji: '😐', label: 'Okay' },
  { score: 4, emoji: '🙂', label: 'Helpful' },
  { score: 5, emoji: '😍', label: 'Love it' },
];
export const MAX_COMMENT = 280;
const STORAGE_KEY = 'cloudpulse-dashboard-feedback';

const isScore = (value) => Number.isInteger(value) && value >= 1 && value <= SCALE.length;

export class SaasLaunchpadFeedbackWidget {
  constructor({ storage = null, key = STORAGE_KEY, maxComment = MAX_COMMENT, maxEntries = 100, now = () => Date.now() } = {}) {
    Object.assign(this, { storage, key, maxComment, maxEntries, now });
    this.entries = this.load();
  }

  // Only well formed entries survive, since saved data can be edited or broken by hand.
  load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(this.key) ?? '[]');
      if (!Array.isArray(saved)) return [];
      return saved
        .filter((entry) => isScore(entry?.score))
        .map((entry) => ({
          score: entry.score,
          comment: typeof entry.comment === 'string' ? entry.comment.slice(0, this.maxComment) : '',
          at: Number(entry.at) || 0,
        }))
        .slice(-this.maxEntries);
    } catch {
      return [];
    }
  }

  save() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.key, JSON.stringify(this.entries));
      return true;
    } catch {
      return false;
    }
  }

  validate(score, comment = '') {
    const errors = {};
    if (!isScore(score)) errors.score = 'Pick one of the five faces first.';
    const length = String(comment ?? '').trim().length;
    if (length > this.maxComment) errors.comment = `That is ${length} characters. The limit is ${this.maxComment}.`;
    return errors;
  }

  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    if (Object.keys(errors).length) return { ok: false, errors };
    const entry = { score, comment: String(comment ?? '').trim(), at: this.now() };
    this.entries = [...this.entries, entry].slice(-this.maxEntries);
    return { ok: true, entry, saved: this.save() };
  }

  // Mean of the saved ratings, one decimal. null until there is at least one.
  getAverageRating() {
    if (!this.entries.length) return null;
    const sum = this.entries.reduce((total, entry) => total + entry.score, 0);
    return Math.round((sum / this.entries.length) * 10) / 10;
  }

  hasUserVoted() {
    return this.entries.length > 0;
  }

  // Count per score, index 0 is score 1.
  getDistribution() {
    const counts = SCALE.map(() => 0);
    this.entries.forEach((entry) => { counts[entry.score - 1] += 1; });
    return counts;
  }

  clear() {
    this.entries = [];
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // Blocked storage has nothing to remove.
    }
  }
}

function mount(doc, widget) {
  const $ = (id) => doc.getElementById(id);
  const form = $('feedback-form');
  const faces = [...doc.querySelectorAll('.face-btn')];
  const scoreError = $('score-error');
  const comment = $('comment');
  const count = $('comment-count');
  const commentError = $('comment-error');
  const thanks = $('thanks');
  const thanksTitle = $('thanks-title');
  const status = $('status');
  let picked = null;

  function setError(node, field, message) {
    node.textContent = message ?? '';
    node.hidden = !message;
    if (!field) return;
    if (message) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  }

  function pick(score) {
    picked = score;
    faces.forEach((face) => face.setAttribute('aria-pressed', String(Number(face.dataset.score) === score)));
    setError(scoreError, null, '');
  }

  function updateCount() {
    const length = comment.value.trim().length;
    count.textContent = `${length} / ${widget.maxComment}`;
    count.classList.toggle('over', length > widget.maxComment);
    if (length <= widget.maxComment) setError(commentError, comment, '');
  }

  function renderSummary() {
    const average = widget.getAverageRating();
    const total = widget.entries.length;
    $('summary-text').textContent = average === null
      ? 'No ratings saved in this browser.'
      : `${total} ${total === 1 ? 'rating' : 'ratings'} saved in this browser, average ${average.toFixed(1)} out of 5.`;
    const counts = widget.getDistribution();
    const most = Math.max(1, ...counts);
    $('distribution').replaceChildren(...[...SCALE].reverse().map(({ score, label }) => {
      const row = doc.createElement('li');
      const name = doc.createElement('span');
      name.className = 'dist-label';
      name.textContent = label;
      const track = doc.createElement('span');
      track.className = 'dist-track';
      track.setAttribute('aria-hidden', 'true');
      const fill = doc.createElement('span');
      fill.className = 'dist-fill';
      fill.style.width = `${(counts[score - 1] / most) * 100}%`;
      track.append(fill);
      const value = doc.createElement('span');
      value.className = 'dist-count';
      value.textContent = String(counts[score - 1]);
      row.append(name, track, value);
      return row;
    }));
    $('summary').hidden = !widget.hasUserVoted();
  }

  faces.forEach((face) => face.addEventListener('click', () => pick(Number(face.dataset.score))));
  comment.addEventListener('input', updateCount);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const result = widget.submitRating(picked, comment.value);
    if (!result.ok) {
      setError(scoreError, null, result.errors.score);
      setError(commentError, comment, result.errors.comment);
      (result.errors.score ? faces[0] : comment).focus();
      return;
    }
    const chosen = SCALE[result.entry.score - 1];
    $('thanks-text').textContent = `You picked "${chosen.label}".`
      + (result.saved ? '' : ' Your browser blocked storage, so this rating lasts until you close the tab.');
    renderSummary();
    form.hidden = true;
    thanks.hidden = false;
    thanksTitle.focus();
  });

  function reset() {
    form.reset();
    pick(null);
    updateCount();
    thanks.hidden = true;
    form.hidden = false;
    renderSummary();
    faces[0].focus();
  }

  $('again').addEventListener('click', reset);
  $('clear').addEventListener('click', () => {
    widget.clear();
    reset();
    status.textContent = 'Saved ratings cleared from this browser.';
  });

  updateCount();
  renderSummary();
}

if (typeof document !== 'undefined') {
  let storage = null;
  try {
    storage = globalThis.localStorage;
  } catch {
    // Private modes can throw on access. Ratings then last for this tab only.
  }
  mount(document, new SaasLaunchpadFeedbackWidget({ storage }));
}

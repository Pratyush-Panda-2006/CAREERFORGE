// Apex Zero drive report: rate each interactive part of the hypercar page on a five-step
// emoji scale, with an optional comment. AutomotiveHypercarFeedbackWidget keeps one rating per
// part in the storage it is given (localStorage on the page, a stub in tests) and has no DOM code.
// Nothing is sent over the network.

export const SENTIMENTS = Object.freeze([
  { score: 1, emoji: '\u{1F616}', label: 'Stalled' },
  { score: 2, emoji: '\u{1F615}', label: 'Sluggish' },
  { score: 3, emoji: '\u{1F610}', label: 'Cruising' },
  { score: 4, emoji: '\u{1F603}', label: 'Quick' },
  { score: 5, emoji: '\u{1F929}', label: 'Full throttle' },
]);

export const TOPICS = Object.freeze({
  launch: 'Launch control simulator',
  configurator: 'Colorway and wheel configurator',
  'wind-tunnel': 'Virtual wind tunnel',
  lap: 'Circuit lap simulator',
});

const isScore = (value) => Number.isInteger(value) && value >= 1 && value <= 5;
// Counts code points, so an emoji is one character, the same way people count them.
export const charCount = (text) => [...String(text ?? '')].length;

// Trims and drops control characters, but keeps line breaks and tabs.
export function cleanComment(comment) {
  return String(comment ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export class AutomotiveHypercarFeedbackWidget {
  #topic = 'launch';

  constructor({ storage = null, key = 'apex-zero-drive-report', topic = 'launch', maxLength = 280, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.key = key;
    this.maxLength = maxLength;
    this.now = now;
    this.topic = topic;
    this.ratings = this.#load();
  }

  get topic() {
    return this.#topic;
  }

  // Unknown topics are ignored, so the widget always points at a real part of the page.
  set topic(value) {
    if (Object.hasOwn(TOPICS, value)) this.#topic = value;
  }

  validate(score, comment = '') {
    const errors = {};
    const text = cleanComment(comment);
    if (!isScore(score)) errors.score = 'Pick a rating from Stalled to Full throttle first.';
    const over = charCount(text) - this.maxLength;
    if (over > 0) errors.comment = `Keep the comment to ${this.maxLength} characters (${over} over).`;
    return { ok: Object.keys(errors).length === 0, errors, comment: text };
  }

  // Saves the rating for the current topic. Rating the same part again replaces the old one.
  // Returns { ok, errors, entry, replaced }; nothing is saved when the input is invalid.
  submitRating(score, comment = '') {
    const check = this.validate(score, comment);
    if (!check.ok) return { ok: false, errors: check.errors, entry: null, replaced: false };
    const replaced = this.hasUserVoted(this.#topic);
    const entry = { score, comment: check.comment, at: this.now() };
    this.ratings = { ...this.ratings, [this.#topic]: entry };
    this.#save();
    return { ok: true, errors: {}, entry, replaced };
  }

  // Mean of every part you rated, to one decimal. null when nothing is rated yet.
  getAverageRating() {
    const scores = Object.values(this.ratings).map((entry) => entry.score);
    if (!scores.length) return null;
    return Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10;
  }

  // Has this browser rated the given part (the current one by default)?
  hasUserVoted(topic = this.#topic) {
    return Object.hasOwn(this.ratings, topic);
  }

  getRating(topic = this.#topic) {
    return this.ratings[topic] ?? null;
  }

  getScorecard() {
    return Object.entries(TOPICS).map(([topic, label]) => ({ topic, label, entry: this.ratings[topic] ?? null }));
  }

  clearRatings() {
    this.ratings = {};
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // Storage is blocked; the in-memory copy is already empty.
    }
  }

  // Saved data can be missing, blocked or edited by hand, so only valid entries for known parts survive.
  #load() {
    let saved;
    try {
      saved = JSON.parse(this.storage?.getItem(this.key) ?? '{}');
    } catch {
      return {};
    }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    const ratings = {};
    for (const topic of Object.keys(TOPICS)) {
      const entry = saved[topic];
      if (!isScore(entry?.score)) continue;
      const comment = [...cleanComment(entry.comment)].slice(0, this.maxLength).join('');
      ratings[topic] = { score: entry.score, comment, at: Number(entry.at) || 0 };
    }
    return ratings;
  }

  #save() {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.ratings));
    } catch {
      // Private mode or a full quota: keep the rating for this visit only.
    }
  }
}

export const sentimentFor = (score) => SENTIMENTS.find((item) => item.score === score) ?? null;

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function mount() {
  const form = document.getElementById('fb-form');
  if (!form) return;
  const $ = (id) => document.getElementById(id);
  const widget = new AutomotiveHypercarFeedbackWidget({ storage: safeStorage() });
  const topicSelect = $('fb-topic');
  const scale = $('fb-scale');
  const comment = $('fb-comment');
  const counter = $('fb-count');
  const scoreError = $('fb-score-error');
  const commentError = $('fb-comment-error');
  const thanks = $('fb-thanks');
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  topicSelect.replaceChildren(...Object.entries(TOPICS).map(([value, label]) => new Option(label, value)));

  // Build the emoji scale as a native radio group, so arrow keys work out of the box.
  scale.replaceChildren(...SENTIMENTS.map(({ score, emoji, label }) => {
    const option = document.createElement('label');
    option.className = 'fb-option';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'fb-score';
    input.value = String(score);
    const face = document.createElement('span');
    face.className = 'fb-emoji';
    face.setAttribute('aria-hidden', 'true');
    face.textContent = emoji;
    const text = document.createElement('span');
    text.className = 'fb-label';
    text.textContent = label;
    const hidden = document.createElement('span');
    hidden.className = 'visually-hidden';
    hidden.textContent = `, ${score} of 5`;
    option.append(input, face, text, hidden);
    return option;
  }));
  const radios = [...scale.querySelectorAll('input')];
  const chosen = () => {
    const picked = radios.find((radio) => radio.checked);
    return picked ? Number(picked.value) : null;
  };

  const updateCount = () => {
    const over = charCount(cleanComment(comment.value)) - widget.maxLength;
    counter.textContent = over > 0 ? `${over} characters over the limit` : `${charCount(cleanComment(comment.value))} / ${widget.maxLength}`;
    counter.classList.toggle('is-over', over > 0);
  };

  const showError = (node, field, message) => {
    node.textContent = message || '';
    node.hidden = !message;
    if (field) field.setAttribute('aria-invalid', String(Boolean(message)));
  };

  const renderScorecard = () => {
    const average = widget.getAverageRating();
    $('fb-average').textContent = average === null ? 'No ratings yet' : `${average.toFixed(1)} / 5 across ${Object.keys(widget.ratings).length} of ${Object.keys(TOPICS).length} parts`;
    $('fb-scorecard').replaceChildren(...widget.getScorecard().map(({ label, entry }) => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = label;
      const value = document.createElement('span');
      value.className = 'fb-score';
      const mood = entry && sentimentFor(entry.score);
      value.textContent = entry ? `${mood.emoji} ${mood.label} (${entry.score}/5)` : 'Not rated';
      row.dataset.rated = String(Boolean(entry));
      row.append(name, value);
      return row;
    }));
    $('fb-clear').disabled = average === null;
  };

  // Shows what you said last time for the chosen part, so a second submit is a clear replace.
  const loadTopic = () => {
    widget.topic = topicSelect.value;
    const previous = widget.getRating();
    radios.forEach((radio) => { radio.checked = previous ? Number(radio.value) === previous.score : false; });
    comment.value = previous ? previous.comment : '';
    $('fb-previous').hidden = !previous;
    if (previous) $('fb-previous').textContent = `You rated this ${previous.score}/5 on ${date.format(previous.at)}. Sending again replaces it.`;
    $('fb-submit').textContent = previous ? 'Update rating' : 'Send rating';
    showError(scoreError, scale, '');
    showError(commentError, comment, '');
    updateCount();
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const result = widget.submitRating(chosen(), comment.value);
    showError(scoreError, scale, result.errors.score);
    showError(commentError, comment, result.errors.comment);
    if (!result.ok) {
      (result.errors.score ? radios[0] : comment).focus();
      return;
    }
    const mood = sentimentFor(result.entry.score);
    $('fb-thanks-text').textContent = `${TOPICS[widget.topic]}: ${mood.label} (${result.entry.score}/5)${result.entry.comment ? ', with your note' : ''}. ${result.replaced ? 'It replaced your earlier rating.' : ''} Saved in this browser only.`.replace(/\s+/g, ' ').trim();
    form.hidden = true;
    thanks.hidden = false;
    renderScorecard();
    thanks.focus();
  });

  $('fb-again').addEventListener('click', () => {
    thanks.hidden = true;
    form.hidden = false;
    const next = Object.keys(TOPICS).find((topic) => !widget.hasUserVoted(topic));
    if (next) topicSelect.value = next;
    loadTopic();
    topicSelect.focus();
  });

  $('fb-clear').addEventListener('click', () => {
    widget.clearRatings();
    renderScorecard();
    $('fb-status').textContent = 'Your saved ratings were cleared.';
    if (!thanks.hidden) {
      thanks.hidden = true;
      form.hidden = false;
    }
    loadTopic();
    topicSelect.focus();
  });

  topicSelect.addEventListener('change', loadTopic);
  comment.addEventListener('input', updateCount);
  radios.forEach((radio) => radio.addEventListener('change', () => showError(scoreError, scale, '')));

  loadTopic();
  renderScorecard();
}

if (typeof document !== 'undefined') mount();

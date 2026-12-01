// Episode rating widget for Waveform (Podcast Audio Stream).
// PodcastAudioStreamFeedbackWidget keeps one rating per episode for the listener in this
// browser, in localStorage when it works and in memory when it doesn't. Nothing is sent
// anywhere. The class has no page code, so it is tested with a fake storage.

export const SENTIMENTS = Object.freeze([
  { score: 1, emoji: '\u{1F634}', label: 'Snoozed' },
  { score: 2, emoji: '\u{1F615}', label: 'Meh' },
  { score: 3, emoji: '\u{1F610}', label: 'Okay' },
  { score: 4, emoji: '\u{1F642}', label: 'Good' },
  { score: 5, emoji: '\u{1F929}', label: 'Loved it' },
]);

export const EPISODES = Object.freeze({
  'ep-142': { number: 142, title: 'The Future of Agentic AI & Spatial Compute', guest: 'Dr. Aris Thorne', minutes: 48 },
  'ep-141': { number: 141, title: 'Scaling Vector Databases to 10 Billion Chunks', guest: 'Marcus Vance', minutes: 54 },
});

export const COMMENT_LIMIT = 300;
const EPISODE_ID = /^ep-\d{1,5}$/;

export const sentimentFor = (score) => SENTIMENTS.find((s) => s.score === score) || null;

function inMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

// Private windows and blocked site data make localStorage throw (even just reading
// window.localStorage can throw), so look it up and test it inside the try.
export function chooseStorage(candidate) {
  try {
    if (candidate === undefined) candidate = globalThis.localStorage;
    const probe = '__waveform_probe__';
    candidate.setItem(probe, probe);
    candidate.removeItem(probe);
    return { storage: candidate, persistent: true };
  } catch {
    return { storage: inMemoryStorage(), persistent: false };
  }
}

const isScore = (value) => Number.isInteger(value) && value >= 1 && value <= 5;

export class PodcastAudioStreamFeedbackWidget {
  constructor({
    storage = chooseStorage().storage,
    storageKey = 'waveform-episode-ratings',
    episodeId = 'ep-142',
    commentLimit = COMMENT_LIMIT,
    now = () => Date.now(),
  } = {}) {
    this.storage = storage;
    this.storageKey = storageKey;
    this.commentLimit = commentLimit;
    this.now = now;
    this.ratings = {};
    this.lastSaveOk = true;
    this.selectEpisode(episodeId);
    this.load();
  }

  selectEpisode(episodeId) {
    if (!EPISODE_ID.test(String(episodeId))) throw new RangeError(`Unknown episode id "${episodeId}"`);
    this.episodeId = episodeId;
    return this.episodeId;
  }

  // Reads saved ratings. Anything that doesn't look like a rating is dropped, not trusted.
  load() {
    let saved = null;
    try {
      saved = JSON.parse(this.storage.getItem(this.storageKey) ?? 'null');
    } catch {
      saved = null;
    }
    this.ratings = {};
    const raw = saved && typeof saved.ratings === 'object' && !Array.isArray(saved.ratings) ? saved.ratings : {};
    for (const [id, entry] of Object.entries(raw)) {
      if (!EPISODE_ID.test(id) || !entry || !isScore(entry.score)) continue;
      this.ratings[id] = {
        score: entry.score,
        comment: typeof entry.comment === 'string' ? entry.comment.slice(0, this.commentLimit) : '',
        at: Number.isFinite(entry.at) ? entry.at : 0,
      };
    }
    return this.ratings;
  }

  persist() {
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ version: 1, ratings: this.ratings }));
      this.lastSaveOk = true;
    } catch {
      // Storage full or blocked: the rating still counts until the tab closes.
      this.lastSaveOk = false;
    }
    return this.lastSaveOk;
  }

  // Field errors as messages, without throwing, so the form can show them inline.
  validate(score, comment = '') {
    const errors = {};
    if (!isScore(score)) errors.score = 'Choose one of the five faces first.';
    const text = typeof comment === 'string' ? comment.trim() : '';
    if (text.length > this.commentLimit) {
      const over = text.length - this.commentLimit;
      errors.comment = `Your note is ${over} character${over === 1 ? '' : 's'} too long (limit ${this.commentLimit}).`;
    }
    return errors;
  }

  // Saves the rating for the selected episode. Rating the same episode again replaces the
  // earlier rating, so one listener never counts twice. Throws RangeError on bad input.
  submitRating(score, comment = '') {
    const errors = this.validate(score, comment);
    const firstError = errors.score || errors.comment;
    if (firstError) throw new RangeError(firstError);
    const entry = { score, comment: typeof comment === 'string' ? comment.trim() : '', at: this.now() };
    this.ratings = { ...this.ratings, [this.episodeId]: entry };
    this.persist();
    return { episodeId: this.episodeId, ...entry };
  }

  // Average of every episode rated in this browser, rounded to one decimal. Null when empty.
  getAverageRating() {
    const scores = Object.values(this.ratings).map((r) => r.score);
    if (scores.length === 0) return null;
    return Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;
  }

  hasUserVoted(episodeId = this.episodeId) {
    return Object.hasOwn(this.ratings, episodeId);
  }

  getRating(episodeId = this.episodeId) {
    return this.hasUserVoted(episodeId) ? { episodeId, ...this.ratings[episodeId] } : null;
  }

  // Newest first, for the summary list.
  listRatings() {
    return Object.entries(this.ratings)
      .map(([episodeId, r]) => ({ episodeId, ...r }))
      .sort((a, b) => b.at - a.at);
  }

  clearAll() {
    this.ratings = {};
    try {
      this.storage.removeItem(this.storageKey);
    } catch {
      // Nothing stored if storage is blocked.
    }
  }
}

const episodeName = (id) => (EPISODES[id] ? `EP ${EPISODES[id].number}` : id.toUpperCase());

export function mountFeedback(doc, widget, { persistent = true } = {}) {
  const $ = (id) => doc.getElementById(id);
  const form = $('wf-form');
  const faces = $('wf-faces');
  const comment = $('wf-comment');
  const count = $('wf-count');
  const scoreError = $('wf-score-error');
  const commentError = $('wf-comment-error');
  const thanks = $('wf-thanks');
  const live = $('wf-live');

  const radios = SENTIMENTS.map(({ score, emoji, label }) => {
    const option = doc.createElement('label');
    option.className = 'wf-face';
    const input = doc.createElement('input');
    input.type = 'radio';
    input.name = 'wf-score';
    input.value = String(score);
    const icon = doc.createElement('span');
    icon.className = 'wf-face-emoji';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = emoji;
    const text = doc.createElement('span');
    text.className = 'wf-face-label';
    text.textContent = label;
    option.append(input, icon, text);
    faces.append(option);
    return input;
  });

  const checkedScore = () => {
    const picked = radios.find((r) => r.checked);
    return picked ? Number(picked.value) : null;
  };

  const showError = (el, message, field) => {
    el.textContent = message || '';
    el.hidden = !message;
    if (field) field.setAttribute('aria-invalid', message ? 'true' : 'false');
  };

  const updateCount = () => {
    const length = comment.value.trim().length;
    count.textContent = `${length} / ${widget.commentLimit}`;
    count.classList.toggle('wf-count-over', length > widget.commentLimit);
  };

  const renderSummary = () => {
    const list = widget.listRatings();
    const average = widget.getAverageRating();
    $('wf-average').textContent = average === null
      ? 'No ratings yet.'
      : `Average ${average} out of 5 across ${list.length} episode${list.length === 1 ? '' : 's'}.`;
    $('wf-list').replaceChildren(...list.map((r) => {
      const item = doc.createElement('li');
      const s = sentimentFor(r.score);
      const face = doc.createElement('span');
      face.setAttribute('aria-hidden', 'true');
      face.textContent = s.emoji;
      const text = doc.createElement('span');
      text.textContent = `${episodeName(r.episodeId)}: ${s.label} (${r.score}/5)${r.comment ? `, "${r.comment}"` : ''}`;
      item.append(face, text);
      return item;
    }));
    $('wf-clear').hidden = list.length === 0;
  };

  const fillForm = (rating) => {
    radios.forEach((r) => { r.checked = rating ? Number(r.value) === rating.score : false; });
    comment.value = rating ? rating.comment : '';
    showError(scoreError, '', $('wf-scale'));
    showError(commentError, '', comment);
    updateCount();
  };

  const showEpisode = ({ focusThanks = false } = {}) => {
    const episode = EPISODES[widget.episodeId];
    $('wf-episode-title').textContent = episode.title;
    $('wf-episode-guest').textContent = `Guest: ${episode.guest} · ${episode.minutes} min`;
    const rating = widget.getRating();
    form.hidden = Boolean(rating);
    thanks.hidden = !rating;
    fillForm(rating);
    if (rating) {
      const s = sentimentFor(rating.score);
      $('wf-thanks-face').textContent = s.emoji;
      $('wf-thanks-text').textContent = `You rated ${episodeName(widget.episodeId)} "${s.label}" (${rating.score} out of 5)${rating.comment ? ' and left a note' : ''}.`;
      $('wf-thanks-storage').textContent = persistent && widget.lastSaveOk
        ? 'Saved in this browser only. Nothing was sent.'
        : 'Your browser is blocking storage, so this rating lasts until you close the tab. Nothing was sent.';
      if (focusThanks) thanks.focus();
    }
    $('wf-submit').textContent = 'Save my rating';
    renderSummary();
  };

  $('wf-episode').value = widget.episodeId;
  $('wf-episode').addEventListener('change', (event) => {
    widget.selectEpisode(event.target.value);
    showEpisode();
  });

  comment.addEventListener('input', () => {
    updateCount();
    if (!commentError.hidden) showError(commentError, widget.validate(checkedScore(), comment.value).comment, comment);
  });
  radios.forEach((r) => r.addEventListener('change', () => showError(scoreError, '', $('wf-scale'))));

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const score = checkedScore();
    const errors = widget.validate(score, comment.value);
    showError(scoreError, errors.score, $('wf-scale'));
    showError(commentError, errors.comment, comment);
    if (errors.score) { (radios.find((r) => r.checked) || radios[0]).focus(); return; }
    if (errors.comment) { comment.focus(); return; }
    widget.submitRating(score, comment.value);
    showEpisode({ focusThanks: true });
  });

  $('wf-edit').addEventListener('click', () => {
    const rating = widget.getRating();
    thanks.hidden = true;
    form.hidden = false;
    fillForm(rating);
    $('wf-submit').textContent = 'Update my rating';
    (radios.find((r) => r.checked) || radios[0]).focus();
  });

  $('wf-clear').addEventListener('click', () => {
    widget.clearAll();
    showEpisode();
    live.textContent = 'All your ratings were removed from this browser.';
    $('wf-episode').focus();
  });

  showEpisode();
  return widget;
}

if (typeof document !== 'undefined') {
  const { storage, persistent } = chooseStorage();
  mountFeedback(document, new PodcastAudioStreamFeedbackWidget({ storage }), { persistent });
}

// Per-tool satisfaction ratings for ApexVault. One rating per tool per browser;
// rating a tool again replaces the old one. Everything stays in localStorage and
// nothing is sent. The class has no DOM code, so it can be tested on its own.

export const SENTIMENTS = ['Frustrating', 'Confusing', 'Okay', 'Helpful', 'Excellent'];

const isScore = (score) => Number.isInteger(score) && score >= 1 && score <= SENTIMENTS.length;

// 12 to 19 digits in a row, optionally split by spaces or dashes, looks like a card or account number.
const ACCOUNT_NUMBER = /(?:\d[ -]?){11,18}\d/;

export const commentLength = (text) => [...String(text ?? '').trim()].length;

export class FintechVaultFeedbackWidget {
  constructor({ storage = null, storageKey = 'apexvault-tool-feedback', maxComment = 300, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.storageKey = storageKey;
    this.maxComment = maxComment;
    this.now = now;
    this.ratings = this.load();
  }

  // Only well formed entries survive, so hand-edited or old data can't break the page.
  load() {
    let saved;
    try {
      saved = JSON.parse(this.storage?.getItem(this.storageKey) ?? '{}');
    } catch {
      return {};
    }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    const clean = {};
    for (const [tool, entry] of Object.entries(saved)) {
      if (!isScore(entry?.score)) continue;
      clean[tool] = {
        score: entry.score,
        comment: typeof entry.comment === 'string' ? [...entry.comment].slice(0, this.maxComment).join('') : '',
        at: Number.isFinite(entry.at) ? entry.at : 0,
      };
    }
    return clean;
  }

  save() {
    try {
      if (Object.keys(this.ratings).length) this.storage?.setItem(this.storageKey, JSON.stringify(this.ratings));
      else this.storage?.removeItem(this.storageKey);
    } catch {
      // Storage is blocked or full; ratings still work until the tab closes.
    }
  }

  // Returns { ok: true, entry, updated } or { ok: false, field, error }.
  submitRating(score, comment = '', tool = 'general') {
    const key = String(tool ?? '').trim();
    if (!key) return { ok: false, field: 'tool', error: 'Choose which tool you are rating.' };
    if (!isScore(score)) return { ok: false, field: 'score', error: 'Pick how the tool felt to use before sending.' };
    const text = String(comment ?? '').trim();
    const length = commentLength(text);
    if (length > this.maxComment) {
      return { ok: false, field: 'comment', error: `Your comment is over the ${this.maxComment} character limit by ${length - this.maxComment}.` };
    }
    if (ACCOUNT_NUMBER.test(text)) {
      return { ok: false, field: 'comment', error: 'That looks like a card or account number. Please remove it; feedback never needs it.' };
    }
    const updated = key in this.ratings;
    const entry = { score, comment: text, at: this.now() };
    this.ratings = { ...this.ratings, [key]: entry };
    this.save();
    return { ok: true, entry, updated };
  }

  // With a tool, that tool's score (0 if unrated). Without, the average over every rated tool.
  getAverageRating(tool) {
    if (tool !== undefined) return this.ratings[tool]?.score ?? 0;
    const scores = Object.values(this.ratings).map((entry) => entry.score);
    if (!scores.length) return 0;
    return Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10;
  }

  hasUserVoted(tool) {
    return tool === undefined ? Object.keys(this.ratings).length > 0 : tool in this.ratings;
  }

  getRating(tool) {
    return this.ratings[tool] ?? null;
  }

  clear() {
    this.ratings = {};
    this.save();
  }
}

if (typeof document !== 'undefined') {
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    // Some privacy modes throw on access.
  }
  const widget = new FintechVaultFeedbackWidget({ storage });
  const $ = (id) => document.getElementById(id);
  const form = $('fv-form');
  const toolSelect = $('fv-tool');
  const comment = $('fv-comment');
  const error = $('fv-error');
  const firstScore = form.querySelector('input[name="score"]');
  const toolName = () => toolSelect.options[toolSelect.selectedIndex].text;
  let wasOver = false;

  const updateCount = () => {
    const length = commentLength(comment.value);
    const over = length > widget.maxComment;
    $('fv-count').textContent = `${length} / ${widget.maxComment}`;
    $('fv-count').classList.toggle('over', over);
    comment.setAttribute('aria-invalid', String(over));
    if (over !== wasOver) {
      $('fv-limit-note').textContent = over ? `Over the ${widget.maxComment} character limit.` : 'Back under the limit.';
      wasOver = over;
    }
  };

  // Loads the saved rating for the chosen tool, so re-rating edits it instead of starting blank.
  const loadTool = () => {
    const saved = widget.getRating(toolSelect.value);
    form.querySelectorAll('input[name="score"]').forEach((input) => { input.checked = saved?.score === Number(input.value); });
    comment.value = saved?.comment ?? '';
    $('fv-existing').textContent = saved
      ? `You rated ${toolName()} ${SENTIMENTS[saved.score - 1]} (${saved.score}/5) on ${new Date(saved.at).toLocaleDateString()}. Sending again replaces it.`
      : '';
    $('fv-submit').textContent = saved ? 'Update rating' : 'Send rating';
    error.hidden = true;
    updateCount();
  };

  const renderMine = () => {
    const rated = [...toolSelect.options].filter((option) => widget.hasUserVoted(option.value));
    $('fv-mine-block').hidden = !rated.length;
    $('fv-average').textContent = rated.length
      ? `Average across ${rated.length} ${rated.length === 1 ? 'tool' : 'tools'}: ${widget.getAverageRating()} out of 5.`
      : '';
    $('fv-mine').replaceChildren(...rated.map((option) => {
      const item = document.createElement('li');
      const score = widget.getAverageRating(option.value);
      item.textContent = `${option.text}: ${SENTIMENTS[score - 1]} (${score}/5)`;
      return item;
    }));
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    $('fv-status').textContent = '';
    const picked = form.querySelector('input[name="score"]:checked');
    const result = widget.submitRating(picked ? Number(picked.value) : null, comment.value, toolSelect.value);
    if (!result.ok) {
      error.textContent = result.error;
      error.hidden = false;
      ({ score: firstScore, comment, tool: toolSelect })[result.field].focus();
      return;
    }
    error.hidden = true;
    $('fv-thanks-title').textContent = result.updated
      ? `Updated, thanks. ${toolName()} is now rated ${SENTIMENTS[result.entry.score - 1]}.`
      : `Thanks, your rating for ${toolName()} is saved.`;
    renderMine();
    form.hidden = true;
    $('fv-thanks').hidden = false;
    $('fv-thanks-title').focus();
  });

  form.addEventListener('change', (event) => {
    if (event.target.name === 'score') error.hidden = true;
  });
  toolSelect.addEventListener('change', loadTool);
  comment.addEventListener('input', updateCount);

  const backToForm = (focusTarget) => {
    $('fv-thanks').hidden = true;
    form.hidden = false;
    loadTool();
    focusTarget.focus();
  };
  $('fv-another').addEventListener('click', () => {
    const next = [...toolSelect.options].find((option) => !widget.hasUserVoted(option.value));
    if (next) toolSelect.value = next.value;
    backToForm(toolSelect);
  });
  $('fv-edit').addEventListener('click', () => {
    backToForm(form.querySelector('input[name="score"]:checked') ?? firstScore);
  });
  $('fv-clear').addEventListener('click', () => {
    widget.clear();
    renderMine();
    $('fv-status').textContent = 'All your ratings were removed from this browser.';
    backToForm(toolSelect);
  });

  loadTool();
  renderMine();
}

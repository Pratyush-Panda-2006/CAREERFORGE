// Episode publishing wizard for Waveform. Four steps (episode, audio, release, review), each one a
// validation gate, ending in an RSS <item> built in the browser. Nothing is uploaded or sent.
// The wizard class has no DOM code, so the whole flow is tested in Node.

export const AUDIO_TYPES = { mp3: 'audio/mpeg', m4a: 'audio/x-m4a', aac: 'audio/aac', ogg: 'audio/ogg' };
export const BYTES_PER_MB = 1024 * 1024;
const MAX_DURATION = 24 * 3600;

// "48:00", "1:02:30" or plain seconds ("2880") to seconds. Returns null for anything else.
export function parseDuration(text) {
  const value = String(text ?? '').trim();
  if (/^\d+$/.test(value)) return Number(value);
  const match = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, hours, minutes, seconds] = match;
  if (Number(seconds) > 59 || (hours !== undefined && Number(minutes) > 59)) return null;
  return Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds);
}

export function formatDuration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

// The audio file must be served over https and end in a format podcast apps play.
export function audioTypeFor(url) {
  let parsed;
  try {
    parsed = new URL(String(url ?? '').trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname.includes('.')) return null;
  const extension = parsed.pathname.split('.').pop().toLowerCase();
  return parsed.pathname.includes('.') ? AUDIO_TYPES[extension] ?? null : null;
}

const pad = (n) => String(n).padStart(2, '0');
const localDay = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// Local date ("2026-12-08") and time ("06:00") to a Date, or null when either is not real.
export function releaseDate(day, time) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day ?? ''));
  const t = /^(\d{2}):(\d{2})$/.exec(String(time ?? ''));
  if (!d || !t) return null;
  const [year, month, date, hours, minutes] = [d[1], d[2], d[3], t[1], t[2]].map(Number);
  if (hours > 23 || minutes > 59) return null;
  const result = new Date(year, month - 1, date, hours, minutes);
  return result.getFullYear() === year && result.getMonth() === month - 1 && result.getDate() === date ? result : null;
}

export const escapeXml = (text) => String(text)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

export const EPISODE_STEPS = [
  {
    id: 'episode',
    title: 'Episode',
    fields: [
      { name: 'title', label: 'Episode title', type: 'text', required: true, minLength: 5, maxLength: 120 },
      { name: 'episodeNumber', label: 'Episode number', type: 'number', required: true, integer: true, min: 1, max: 9999 },
      { name: 'episodeType', label: 'Episode type', type: 'radio', required: true, options: [['full', 'Full episode'], ['trailer', 'Trailer'], ['bonus', 'Bonus']] },
      { name: 'description', label: 'Description', type: 'text', required: true, minLength: 20, maxLength: 4000 },
    ],
  },
  {
    id: 'audio',
    title: 'Audio',
    fields: [
      {
        name: 'audioUrl', label: 'Audio file URL', type: 'text', required: true,
        validate: (value) => (audioTypeFor(value) ? null : 'Audio file URL must start with https:// and end in .mp3, .m4a, .aac or .ogg.'),
      },
      {
        name: 'duration', label: 'Duration', type: 'text', required: true,
        validate: (value) => {
          const seconds = parseDuration(value);
          if (seconds === null) return 'Duration must look like 48:00 or 1:02:30.';
          return seconds > 0 && seconds <= MAX_DURATION ? null : 'Duration must be between 1 second and 24 hours.';
        },
      },
      { name: 'fileSize', label: 'File size', type: 'number', required: true, min: 0.1, max: 500, suffix: 'MB' },
    ],
  },
  {
    id: 'release',
    title: 'Release',
    fields: [
      {
        name: 'publishDate', label: 'Release date', type: 'text', required: true,
        validate: (value, data, { now }) => {
          if (!releaseDate(value, '00:00')) return 'Release date must be a real date.';
          return value < localDay(now) ? 'Release date cannot be in the past.' : null;
        },
      },
      {
        name: 'publishTime', label: 'Release time', type: 'text', required: true,
        validate: (value, data, { now }) => {
          if (!/^\d{2}:\d{2}$/.test(value) || !releaseDate('2000-01-01', value)) return 'Release time must look like 06:00.';
          const at = releaseDate(data.publishDate, value);
          return at && data.publishDate === localDay(now) && at < now ? 'Release time has already passed today.' : null;
        },
      },
      { name: 'explicit', label: 'Content rating', type: 'select', required: true, options: [['false', 'Clean'], ['true', 'Explicit']] },
      { name: 'rightsConfirmed', label: 'Music and clip rights', type: 'checkbox', required: true, message: 'Confirm you have the rights to all music and clips.' },
    ],
  },
  { id: 'review', title: 'Review', fields: [] },
];

function normalize(field, raw) {
  if (field.type === 'checkbox') return raw === true || raw === 'true' || raw === 'on';
  const text = String(raw ?? '').trim();
  if (field.type === 'number') {
    const parsed = text === '' ? NaN : Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return text;
}

function checkField(field, raw, data, context) {
  const value = normalize(field, raw);
  if (field.type === 'checkbox') return field.required && !value ? field.message : null;
  if (String(raw ?? '').trim() === '') return field.required ? `${field.label} is required.` : null;
  if (field.type === 'number') {
    if (value === null) return `${field.label} must be a number.`;
    if (field.integer && !Number.isInteger(value)) return `${field.label} must be a whole number.`;
    if (field.min !== undefined && value < field.min) return `${field.label} must be at least ${field.min}.`;
    if (field.max !== undefined && value > field.max) return `${field.label} must be at most ${field.max}.`;
  }
  if (field.options && !field.options.some(([key]) => key === value)) return `Choose a valid ${field.label.toLowerCase()}.`;
  if (field.minLength && value.length < field.minLength) return `${field.label} needs at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > field.maxLength) return `${field.label} can be at most ${field.maxLength} characters.`;
  return field.validate ? field.validate(value, data, context) || null : null;
}

export class PodcastAudioStreamStepWizard {
  constructor({ steps = EPISODE_STEPS, initialData = {}, now = () => new Date() } = {}) {
    if (!Array.isArray(steps) || steps.length < 2) throw new TypeError('A wizard needs at least two steps.');
    this.steps = steps;
    this.fields = new Map(steps.flatMap((step) => step.fields.map((field) => [field.name, field])));
    this.initialData = { ...initialData };
    this.now = now;
    this.reset();
  }

  reset() {
    this.values = {};
    for (const [name, field] of this.fields) this.values[name] = this.initialData[name] ?? (field.type === 'checkbox' ? false : '');
    this.currentIndex = 0;
    this.furthestIndex = 0;
    this.errors = {};
    this.submitted = false;
  }

  get currentStep() { return this.steps[this.currentIndex]; }
  get isFirstStep() { return this.currentIndex === 0; }
  get isLastStep() { return this.currentIndex === this.steps.length - 1; }

  setField(name, value) {
    if (!this.fields.has(name)) throw new RangeError(`Unknown field "${name}".`);
    this.values[name] = value;
    delete this.errors[name];
    this.submitted = false;
  }

  validateStep(index) {
    const errors = {};
    const data = this.getFormData();
    const context = { now: this.now() };
    for (const field of this.steps[index]?.fields ?? []) {
      const message = checkField(field, this.values[field.name], data, context);
      if (message) errors[field.name] = message;
    }
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the step on screen and keeps its errors for the page to show.
  validateCurrentStep() {
    const result = this.validateStep(this.currentIndex);
    this.errors = result.errors;
    return result;
  }

  nextStep() {
    if (this.isLastStep || !this.validateCurrentStep().valid) return false;
    this.currentIndex += 1;
    this.furthestIndex = Math.max(this.furthestIndex, this.currentIndex);
    return true;
  }

  previousStep() {
    if (this.isFirstStep) return false;
    this.currentIndex -= 1;
    this.errors = {};
    return true;
  }

  // Going back is always fine. Going forward needs every step before the target to pass.
  canVisit(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.steps.length) return false;
    if (index <= this.currentIndex) return true;
    for (let i = 0; i < index; i += 1) {
      if (!this.validateStep(i).valid) return false;
    }
    return true;
  }

  goToStep(index) {
    if (index === this.currentIndex || !this.canVisit(index)) return false;
    this.currentIndex = index;
    this.furthestIndex = Math.max(this.furthestIndex, index);
    this.errors = {};
    return true;
  }

  getStepStates() {
    return this.steps.map((step, i) => {
      if (i === this.currentIndex) return 'current';
      if (i === this.steps.length - 1) return this.submitted ? 'complete' : 'upcoming';
      return i < this.furthestIndex && this.validateStep(i).valid ? 'complete' : 'upcoming';
    });
  }

  getFormData() {
    const data = {};
    for (const [name, field] of this.fields) data[name] = normalize(field, this.values[name]);
    return data;
  }

  getSummary() {
    const data = this.getFormData();
    return this.steps
      .map((step, index) => ({
        index,
        id: step.id,
        title: step.title,
        items: step.fields.map((field) => {
          const value = data[field.name];
          let shown = value === null || value === '' ? 'Not set' : String(value);
          const option = field.options?.find(([key]) => key === value);
          if (option) shown = option[1];
          else if (field.type === 'checkbox') shown = value ? 'Confirmed' : 'Not confirmed';
          else if (field.name === 'duration' && parseDuration(value) !== null) shown = formatDuration(parseDuration(value));
          else if (value !== null && field.suffix) shown += ` ${field.suffix}`;
          return { name: field.name, label: field.label, value: shown };
        }),
      }))
      .filter((group) => group.items.length > 0);
  }

  // RSS 2.0 <item> with the Apple Podcasts tags most hosts read.
  buildRssItem() {
    const data = this.getFormData();
    const at = releaseDate(data.publishDate, data.publishTime);
    const lines = [
      '<item>',
      `  <title>${escapeXml(data.title)}</title>`,
      `  <description>${escapeXml(data.description)}</description>`,
      `  <enclosure url="${escapeXml(data.audioUrl)}" length="${Math.round((data.fileSize ?? 0) * BYTES_PER_MB)}" type="${audioTypeFor(data.audioUrl)}"/>`,
      `  <guid isPermaLink="false">waveform-episode-${data.episodeNumber}</guid>`,
      `  <pubDate>${at ? at.toUTCString() : ''}</pubDate>`,
      `  <itunes:episode>${data.episodeNumber}</itunes:episode>`,
      `  <itunes:episodeType>${data.episodeType}</itunes:episodeType>`,
      `  <itunes:duration>${parseDuration(data.duration) ?? 0}</itunes:duration>`,
      `  <itunes:explicit>${data.explicit}</itunes:explicit>`,
      '</item>',
    ];
    return lines.join('\n');
  }

  // Re-checks every step. On failure it moves to the first broken one.
  submit() {
    for (let i = 0; i < this.steps.length; i += 1) {
      const result = this.validateStep(i);
      if (!result.valid) {
        this.currentIndex = i;
        this.errors = result.errors;
        return { ok: false, stepIndex: i, errors: result.errors };
      }
    }
    this.submitted = true;
    return { ok: true, xml: this.buildRssItem() };
  }
}

function initWizardPage() {
  const form = document.getElementById('wizardForm');
  if (!form) return;
  const wizard = new PodcastAudioStreamStepWizard();
  const panels = [...form.querySelectorAll('.wizard-panel')];
  const pills = [...document.querySelectorAll('.step-pill')];
  const progress = document.getElementById('wizardProgress');
  const progressFill = document.getElementById('wizardProgressFill');
  const banner = document.getElementById('wizardBanner');
  const bannerList = document.getElementById('wizardBannerList');
  const backBtn = document.getElementById('wizardBack');
  const nextBtn = document.getElementById('wizardNext');
  const summary = document.getElementById('reviewSummary');
  const result = document.getElementById('wizardResult');
  const output = document.getElementById('rssOutput');
  const copyStatus = document.getElementById('copyStatus');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const control = (name) => form.elements.namedItem(name);
  // For a radio group, focus the checked option, or the first one when nothing is picked.
  const focusTarget = (name) => {
    const el = control(name);
    if (el instanceof RadioNodeList) return [...el].find((radio) => radio.checked) ?? el[0];
    return el;
  };
  const valueOf = (el) => (el.type === 'checkbox' ? el.checked : el.value);

  // Picks up values the browser restored after a reload.
  function syncFromForm() {
    for (const name of wizard.fields.keys()) {
      const el = control(name);
      if (el) wizard.setField(name, el instanceof RadioNodeList ? el.value : valueOf(el));
    }
  }

  let bannerKey = '';
  function showErrors() {
    for (const name of wizard.fields.keys()) {
      const message = wizard.errors[name];
      const el = control(name);
      const all = el instanceof RadioNodeList ? [...el] : [el];
      all.forEach((input) => input?.setAttribute('aria-invalid', message ? 'true' : 'false'));
      const errorEl = document.getElementById(`${name}Error`);
      if (errorEl) {
        errorEl.textContent = message || '';
        errorEl.hidden = !message;
      }
    }
    const entries = Object.entries(wizard.errors);
    const key = JSON.stringify(entries);
    if (key === bannerKey) return;
    bannerKey = key;
    bannerList.replaceChildren(...entries.map(([name, message]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${focusTarget(name)?.id ?? ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        focusTarget(name)?.focus();
      });
      item.append(link);
      return item;
    }));
    banner.hidden = entries.length === 0;
  }

  function renderSummary() {
    summary.replaceChildren(...wizard.getSummary().map((group) => {
      const section = document.createElement('div');
      section.className = 'summary-group';
      const head = document.createElement('div');
      head.className = 'summary-head';
      const title = document.createElement('h3');
      title.textContent = group.title;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn btn-link';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit the ${group.title.toLowerCase()} step`);
      edit.addEventListener('click', () => move(() => wizard.goToStep(group.index), -1));
      head.append(title, edit);
      const list = document.createElement('dl');
      for (const item of group.items) {
        const term = document.createElement('dt');
        term.textContent = item.label;
        const detail = document.createElement('dd');
        detail.textContent = item.value;
        list.append(term, detail);
      }
      section.append(head, list);
      return section;
    }));
  }

  function render(direction = 0) {
    const states = wizard.getStepStates();
    const total = wizard.steps.length;
    panels.forEach((panel, i) => {
      const active = i === wizard.currentIndex;
      panel.hidden = !active;
      panel.classList.remove('slide-forward', 'slide-back');
      if (active && direction && !motion.matches) {
        void panel.offsetWidth;
        panel.classList.add(direction > 0 ? 'slide-forward' : 'slide-back');
      }
    });
    pills.forEach((pill, i) => {
      pill.dataset.state = states[i];
      pill.disabled = !wizard.canVisit(i);
      if (states[i] === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      pill.querySelector('.step-state').textContent = states[i] === 'complete' ? ', done' : states[i] === 'current' ? ', current step' : '';
    });
    progressFill.style.width = `${Math.round((wizard.currentIndex / (total - 1)) * 100)}%`;
    progress.setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    progress.setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}: ${wizard.currentStep.title}`);
    backBtn.disabled = wizard.isFirstStep;
    nextBtn.textContent = wizard.isLastStep ? 'Build RSS item' : 'Next';
    if (wizard.isLastStep) renderSummary();
    showErrors();
  }

  // Runs a navigation action and, when it worked, moves focus to the new step heading.
  function move(action, direction) {
    if (!action()) return false;
    result.hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2')?.focus();
    return true;
  }

  const onEdit = (event) => {
    const { name } = event.target;
    if (!wizard.fields.has(name)) return;
    wizard.setField(name, valueOf(event.target));
    if (name === 'description') document.getElementById('descriptionCount').textContent = `${event.target.value.trim().length} / 4000`;
    showErrors();
  };
  form.addEventListener('input', onEdit);
  form.addEventListener('change', onEdit);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLastStep) {
      if (!move(() => wizard.nextStep(), 1)) {
        showErrors();
        const first = Object.keys(wizard.errors)[0];
        if (first) focusTarget(first)?.focus();
      }
      return;
    }
    const outcome = wizard.submit();
    if (!outcome.ok) {
      render(-1);
      focusTarget(Object.keys(outcome.errors)[0])?.focus();
      return;
    }
    render();
    output.textContent = outcome.xml;
    copyStatus.textContent = '';
    result.hidden = false;
    result.querySelector('h2')?.focus();
  });

  backBtn.addEventListener('click', () => move(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => move(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  document.getElementById('copyRss').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      copyStatus.textContent = 'RSS item copied to the clipboard.';
    } catch {
      copyStatus.textContent = 'Copy is blocked here. Select the text above and copy it by hand.';
    }
  });

  document.getElementById('restartWizard').addEventListener('click', () => {
    wizard.reset();
    form.reset();
    syncFromForm();
    document.getElementById('descriptionCount').textContent = '0 / 4000';
    result.hidden = true;
    render(-1);
    panels[0].querySelector('h2')?.focus();
  });

  const dateInput = control('publishDate');
  dateInput.min = localDay(new Date());
  syncFromForm();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWizardPage);
  else initWizardPage();
}

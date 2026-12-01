// Incident report wizard for Sentinel. Four steps (incident, scope, response, review), each one a
// validation gate, then a report is built in the browser. The wizard class has no DOM code so the
// rules can be tested in Node; the page wiring at the bottom only runs in a browser.

export const CATEGORIES = [
  ['phishing', 'Phishing'],
  ['malware', 'Malware or ransomware'],
  ['unauthorized-access', 'Unauthorized access'],
  ['data-exfiltration', 'Data exfiltration'],
  ['denial-of-service', 'Denial of service'],
];
export const SEVERITIES = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['critical', 'Critical']];
export const CONTAINMENT = [['not-started', 'Not started'], ['in-progress', 'In progress'], ['contained', 'Contained']];

// Minutes until a first response is due, per severity.
export const RESPONSE_TARGET = { low: 1440, medium: 240, high: 60, critical: 15 };

export const HASH_TYPES = { 32: 'MD5', 40: 'SHA-1', 64: 'SHA-256' };
const MAX_HOSTS = 25;

const label = (options, value) => options.find(([key]) => key === value)?.[1] ?? null;

export function isIPv4(value) {
  const parts = String(value).split('.');
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

export function isHostname(value) {
  const text = String(value);
  if (!text || text.length > 253 || /^[\d.]+$/.test(text)) return false;
  return text.split('.').every((part) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(part));
}

// One host per line (commas work too). Blank lines go, repeats are kept once.
export function parseHostList(text) {
  const seen = new Set();
  const hosts = [];
  for (const piece of String(text ?? '').split(/[\n,]/)) {
    const host = piece.trim().toLowerCase();
    if (host && !seen.has(host)) {
      seen.add(host);
      hosts.push(host);
    }
  }
  return hosts;
}

// Reads a datetime-local value ("2026-11-30T22:14") as local time. Returns null when malformed.
export function parseLocalDateTime(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  // new Date rolls 31 Feb over into March, so check nothing moved.
  const same = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day && date.getHours() === hour;
  return same ? date : null;
}

const pad = (n) => String(n).padStart(2, '0');
export const formatLocal = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export const STEPS = [
  {
    id: 'incident',
    title: 'Incident',
    fields: ['title', 'category', 'severity', 'detectedAt'],
    check(data, now) {
      const errors = {};
      if (!data.title) errors.title = 'Give the incident a short title.';
      else if (data.title.length < 5 || data.title.length > 80) errors.title = 'The title needs 5 to 80 characters.';
      if (!label(CATEGORIES, data.category)) errors.category = 'Choose a category.';
      if (!label(SEVERITIES, data.severity)) errors.severity = 'Choose a severity.';
      const detected = parseLocalDateTime(data.detectedAt);
      if (!data.detectedAt) errors.detectedAt = 'Enter when the incident was detected.';
      else if (!detected) errors.detectedAt = 'Enter a real date and time.';
      else if (detected.getTime() > now.getTime() + 60000) errors.detectedAt = 'The detection time cannot be in the future.';
      return errors;
    },
  },
  {
    id: 'scope',
    title: 'Scope',
    fields: ['affectedHosts', 'attackerIp', 'fileHash'],
    check(data) {
      const errors = {};
      const bad = data.affectedHosts.find((host) => !isHostname(host) && !isIPv4(host));
      if (!data.affectedHosts.length) errors.affectedHosts = 'List at least one affected host.';
      else if (bad) errors.affectedHosts = `"${bad}" is not a hostname or an IPv4 address.`;
      else if (data.affectedHosts.length > MAX_HOSTS) errors.affectedHosts = `List at most ${MAX_HOSTS} hosts here and attach the rest to the ticket.`;
      if (data.attackerIp && !isIPv4(data.attackerIp)) errors.attackerIp = 'The source address must be an IPv4 address, like 203.0.113.42.';
      if (data.fileHash && !(/^[0-9a-f]+$/.test(data.fileHash) && HASH_TYPES[data.fileHash.length])) {
        errors.fileHash = 'The hash must be an MD5, SHA-1 or SHA-256 value in hex (32, 40 or 64 characters).';
      }
      return errors;
    },
  },
  {
    id: 'response',
    title: 'Response',
    fields: ['containment', 'actionsTaken', 'reporterEmail', 'escalate'],
    check(data) {
      const errors = {};
      if (!label(CONTAINMENT, data.containment)) errors.containment = 'Choose the containment status.';
      if (data.actionsTaken.length < 10) errors.actionsTaken = 'Describe what has been done so far (at least 10 characters).';
      else if (data.actionsTaken.length > 1000) errors.actionsTaken = 'Keep the actions under 1000 characters.';
      if (!data.reporterEmail) errors.reporterEmail = 'Enter your email so the responder can reach you.';
      else if (!EMAIL.test(data.reporterEmail)) errors.reporterEmail = 'Enter a valid email address.';
      if (data.severity === 'critical' && !data.escalate) errors.escalate = 'Critical incidents have to be escalated to the on-call lead.';
      return errors;
    },
  },
  { id: 'review', title: 'Review', fields: [], check: () => ({}) },
];

const FIELD_NAMES = STEPS.flatMap((step) => step.fields);

export class CybersecuritySentinelStepWizard {
  constructor({ steps = STEPS, now = () => new Date() } = {}) {
    this.steps = steps;
    this.now = now;
    this.reset();
  }

  reset() {
    this.values = Object.fromEntries(FIELD_NAMES.map((name) => [name, name === 'escalate' ? false : '']));
    this.currentIndex = 0;
    this.reached = 0;
    this.errors = {};
    this.report = null;
  }

  get currentStep() { return this.steps[this.currentIndex]; }
  get isFirst() { return this.currentIndex === 0; }
  get isLast() { return this.currentIndex === this.steps.length - 1; }

  setField(name, value) {
    if (!FIELD_NAMES.includes(name)) throw new RangeError(`Unknown field "${name}"`);
    this.values[name] = name === 'escalate' ? Boolean(value) : String(value ?? '');
    delete this.errors[name];
    this.report = null;
  }

  // Cleaned up values: trimmed text, the host list as an array, a lower case hash, optional fields as null.
  getFormData() {
    const v = this.values;
    const text = (name) => String(v[name] ?? '').trim();
    return {
      title: text('title'),
      category: text('category'),
      severity: text('severity'),
      detectedAt: text('detectedAt'),
      affectedHosts: parseHostList(v.affectedHosts),
      attackerIp: text('attackerIp') || null,
      fileHash: text('fileHash').toLowerCase() || null,
      containment: text('containment'),
      actionsTaken: text('actionsTaken'),
      reporterEmail: text('reporterEmail'),
      escalate: Boolean(v.escalate),
    };
  }

  validateStep(index) {
    const step = this.steps[index];
    const errors = step ? step.check(this.getFormData(), this.now()) : {};
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Checks the step on screen and keeps its errors for the page to show.
  validateCurrentStep() {
    const result = this.validateStep(this.currentIndex);
    this.errors = result.errors;
    return result;
  }

  nextStep() {
    if (this.isLast || !this.validateCurrentStep().valid) return false;
    this.currentIndex += 1;
    this.reached = Math.max(this.reached, this.currentIndex);
    return true;
  }

  previousStep() {
    if (this.isFirst) return false;
    this.currentIndex -= 1;
    this.errors = {};
    return true;
  }

  // Earlier steps are always open. A later one opens only when every step before it passes.
  canVisit(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.steps.length) return false;
    if (index <= this.currentIndex) return true;
    for (let i = 0; i < index; i += 1) if (!this.validateStep(i).valid) return false;
    return true;
  }

  goToStep(index) {
    if (index === this.currentIndex || !this.canVisit(index)) return false;
    this.currentIndex = index;
    this.reached = Math.max(this.reached, index);
    this.errors = {};
    return true;
  }

  // 'current', 'complete' (visited and passing), 'error' (visited but broken now) or 'upcoming'.
  getStepStates() {
    return this.steps.map((step, i) => {
      if (i === this.currentIndex) return 'current';
      if (i === this.steps.length - 1) return this.report ? 'complete' : 'upcoming';
      if (i > this.reached) return 'upcoming';
      return this.validateStep(i).valid ? 'complete' : 'error';
    });
  }

  getSummary() {
    const data = this.getFormData();
    const hashType = data.fileHash ? HASH_TYPES[data.fileHash.length] : null;
    const rows = {
      incident: [
        ['Title', data.title],
        ['Category', label(CATEGORIES, data.category)],
        ['Severity', label(SEVERITIES, data.severity)],
        ['Detected', data.detectedAt.replace('T', ' ')],
      ],
      scope: [
        ['Affected hosts', data.affectedHosts.join(', ')],
        ['Source address', data.attackerIp],
        ['File hash', data.fileHash && `${data.fileHash} (${hashType ?? 'unknown type'})`],
      ],
      response: [
        ['Containment', label(CONTAINMENT, data.containment)],
        ['Actions taken', data.actionsTaken],
        ['Reporter', data.reporterEmail],
        ['Escalated to on-call', data.escalate ? 'Yes' : 'No'],
      ],
    };
    return this.steps
      .map((step, index) => ({ index, id: step.id, title: step.title, items: (rows[step.id] ?? []).map(([name, value]) => ({ label: name, value: value || 'Not given' })) }))
      .filter((group) => group.items.length);
  }

  // Report object built from the answers. The ID and the response deadline come from the detection time.
  buildReport() {
    const data = this.getFormData();
    const detected = parseLocalDateTime(data.detectedAt);
    const respondBy = new Date(detected.getTime() + RESPONSE_TARGET[data.severity] * 60000);
    const stamp = formatLocal(detected).replace(/[-:]/g, '').replace('T', '-');
    return {
      id: `INC-${stamp}`,
      title: data.title,
      category: data.category,
      severity: data.severity,
      detectedAt: data.detectedAt,
      firstResponseDue: formatLocal(respondBy),
      scope: {
        hosts: data.affectedHosts,
        sourceIp: data.attackerIp,
        fileHash: data.fileHash ? { type: HASH_TYPES[data.fileHash.length], value: data.fileHash } : null,
      },
      response: {
        containment: data.containment,
        actionsTaken: data.actionsTaken,
        escalatedToOnCall: data.escalate,
        reporter: data.reporterEmail,
      },
    };
  }

  // Re-checks every step; if one fails, the wizard jumps back to it.
  submit() {
    for (let i = 0; i < this.steps.length; i += 1) {
      const result = this.validateStep(i);
      if (!result.valid) {
        this.currentIndex = i;
        this.errors = result.errors;
        return { ok: false, stepIndex: i, errors: result.errors };
      }
    }
    this.report = this.buildReport();
    return { ok: true, report: this.report };
  }
}

// ---------- Page wiring ----------

function setUpPage() {
  const form = document.getElementById('incident-form');
  const $ = (id) => document.getElementById(id);
  const wizard = new CybersecuritySentinelStepWizard();
  const panels = [...form.querySelectorAll('[data-panel]')];
  const pills = [...document.querySelectorAll('[data-pill]')];
  const reducedMotion = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
  const control = (name) => {
    const item = form.elements.namedItem(name);
    return item instanceof RadioNodeList ? item[0] : item;
  };

  const readForm = () => {
    for (const name of FIELD_NAMES) {
      const item = form.elements.namedItem(name);
      if (!item) continue;
      wizard.setField(name, item.type === 'checkbox' ? item.checked : item.value);
    }
  };

  const updateTarget = () => {
    const severity = wizard.getFormData().severity;
    const minutes = RESPONSE_TARGET[severity];
    $('response-target').textContent = minutes
      ? `First response due within ${minutes >= 60 ? `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}` : `${minutes} minutes`} of detection.`
      : 'Pick a severity to see the response target.';
  };

  const showErrors = () => {
    for (const name of FIELD_NAMES) {
      const message = wizard.errors[name];
      const holder = $(`${name}-error`);
      if (holder) {
        holder.textContent = message ?? '';
        holder.hidden = !message;
      }
      const item = form.elements.namedItem(name);
      const items = item instanceof RadioNodeList ? [...item] : [item];
      items.forEach((el) => el?.setAttribute('aria-invalid', String(Boolean(message))));
    }
    const entries = Object.entries(wizard.errors);
    $('error-banner').hidden = entries.length === 0;
    $('error-list').replaceChildren(...entries.map(([name, message]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${control(name)?.id ?? ''}`;
      link.textContent = message;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        control(name)?.focus();
      });
      item.append(link);
      return item;
    }));
  };

  const renderSummary = () => {
    $('summary').replaceChildren(...wizard.getSummary().map((group) => {
      const card = document.createElement('section');
      card.className = 'summary-group';
      card.setAttribute('aria-labelledby', `summary-${group.id}`);
      const head = document.createElement('div');
      head.className = 'summary-head';
      const title = document.createElement('h3');
      title.id = `summary-${group.id}`;
      title.textContent = group.title;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'link-button';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit ${group.title.toLowerCase()}`);
      edit.addEventListener('click', () => go(() => wizard.goToStep(group.index), -1));
      head.append(title, edit);
      const list = document.createElement('dl');
      for (const row of group.items) {
        const term = document.createElement('dt');
        term.textContent = row.label;
        const value = document.createElement('dd');
        value.textContent = row.value;
        list.append(term, value);
      }
      card.append(head, list);
      return card;
    }));
  };

  // Pills are refreshed on every edit too, so changing an earlier answer can flag or lock later steps.
  const renderPills = () => {
    const states = wizard.getStepStates();
    pills.forEach((pill, i) => {
      pill.dataset.state = states[i];
      pill.disabled = !wizard.canVisit(i);
      if (states[i] === 'current') pill.setAttribute('aria-current', 'step');
      else pill.removeAttribute('aria-current');
      const spoken = { complete: 'done', error: 'needs fixing', current: 'current step', upcoming: 'not started' }[states[i]];
      pill.querySelector('.pill-state').textContent = `, ${spoken}`;
    });
  };

  const render = (direction = 0) => {
    const total = wizard.steps.length;
    panels.forEach((panel, i) => {
      panel.hidden = i !== wizard.currentIndex;
      panel.classList.remove('enter-forward', 'enter-back');
      if (i === wizard.currentIndex && direction && !reducedMotion.matches) {
        void panel.offsetWidth; // restart the animation
        panel.classList.add(direction > 0 ? 'enter-forward' : 'enter-back');
      }
    });
    renderPills();
    const percent = (wizard.currentIndex / (total - 1)) * 100;
    $('progress-fill').style.width = `${percent}%`;
    $('progress').setAttribute('aria-valuenow', String(wizard.currentIndex + 1));
    $('progress').setAttribute('aria-valuetext', `Step ${wizard.currentIndex + 1} of ${total}, ${wizard.currentStep.title}`);
    $('back').disabled = wizard.isFirst;
    $('next').textContent = wizard.isLast ? 'Submit report' : 'Next';
    if (wizard.isLast) renderSummary();
    updateTarget();
    showErrors();
  };

  function go(action, direction) {
    if (!action()) return false;
    $('result').hidden = true;
    render(direction);
    panels[wizard.currentIndex].querySelector('h2').focus();
    return true;
  }

  const focusFirstError = () => control(Object.keys(wizard.errors)[0])?.focus();

  form.addEventListener('input', (event) => {
    const { name, type, checked, value } = event.target;
    if (!FIELD_NAMES.includes(name)) return;
    wizard.setField(name, type === 'checkbox' ? checked : value);
    if (name === 'severity') updateTarget();
    // Only clear messages here; new ones show up when the person tries to move on.
    showErrors();
    renderPills();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wizard.isLast) {
      if (!go(() => wizard.nextStep(), 1)) {
        showErrors();
        focusFirstError();
      }
      return;
    }
    const outcome = wizard.submit();
    if (!outcome.ok) {
      render(-1);
      focusFirstError();
      return;
    }
    render();
    $('report-id').textContent = outcome.report.id;
    $('report-due').textContent = outcome.report.firstResponseDue.replace('T', ' ');
    $('report-json').textContent = JSON.stringify(outcome.report, null, 2);
    $('copy-status').textContent = '';
    $('result').hidden = false;
    $('result-title').focus();
  });

  $('back').addEventListener('click', () => go(() => wizard.previousStep(), -1));
  pills.forEach((pill, i) => pill.addEventListener('click', () => go(() => wizard.goToStep(i), i > wizard.currentIndex ? 1 : -1)));

  $('copy-report').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('report-json').textContent);
      $('copy-status').textContent = 'Report copied.';
    } catch {
      $('copy-status').textContent = 'Copying is blocked here. Select the text and copy it by hand.';
    }
  });

  $('start-over').addEventListener('click', () => {
    form.reset();
    wizard.reset();
    readForm();
    $('result').hidden = true;
    render(-1);
    panels[0].querySelector('h2').focus();
  });

  // The detection time cannot be later than now.
  control('detectedAt').max = formatLocal(new Date());
  readForm();
  render();
}

if (typeof document !== 'undefined') setUpPage();

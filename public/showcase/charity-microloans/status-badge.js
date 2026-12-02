// MICRO-IMPACT repayment gateway health: a status pill for the top bar with an uptime tooltip,
// a plain-language note for lenders and borrowers, and a table of recent health checks.
// Uptime is check based, and checks made during planned maintenance are left out of it, the way
// most service level reports treat scheduled work. CharityMicroloansStatusIndicator has no DOM code.

export const GATEWAY_STATES = {
  operational: {
    label: 'Operational',
    lenders: 'Top-ups and new loan funding go through straight away.',
    borrowers: 'Repayments are recorded as soon as the field partner sends them.',
  },
  degraded: {
    label: 'Degraded',
    lenders: 'Payments still go through, but confirmation can take a few minutes.',
    borrowers: 'Repayments are queued and recorded a little late. Nothing is lost.',
  },
  maintenance: {
    label: 'Maintenance',
    lenders: 'Funding is paused for planned work. Balances are safe and nothing is charged twice.',
    borrowers: 'Repayments made now are held by the field partner and recorded when the gateway is back.',
  },
};

export const SLOW_MS = 1000;

export class CharityMicroloansStatusIndicator {
  constructor({ state = 'operational', maxChecks = 40, clock = () => Date.now(), onStatusChange = () => {} } = {}) {
    if (!Object.hasOwn(GATEWAY_STATES, state)) throw new RangeError(`Unknown gateway state "${state}"`);
    this.state = state;
    this.maxChecks = Math.max(1, Math.floor(maxChecks));
    this.clock = clock;
    this.onStatusChange = onStatusChange;
    this.since = clock();
    this.closedMaintenanceMs = 0;
    this.checks = [];
    this.nextId = 1;
  }

  // Case-insensitive. Returns true when the state changed, false when it was already set.
  setStatus(state) {
    const next = typeof state === 'string' ? state.trim().toLowerCase() : '';
    if (!Object.hasOwn(GATEWAY_STATES, next)) {
      throw new RangeError(`Unknown gateway state "${state}". Use operational, degraded or maintenance.`);
    }
    if (next === this.state) return false;
    const at = this.clock();
    if (this.state === 'maintenance') this.closedMaintenanceMs += Math.max(0, at - this.since);
    const previous = this.state;
    this.state = next;
    this.since = at;
    this.onStatusChange({ state: next, previous, label: GATEWAY_STATES[next].label });
    return true;
  }

  // latencyMs is the response time of one health check, or null when it failed.
  // Result: 'ok', 'slow' (answered after SLOW_MS), 'failed', or 'planned' for any check made
  // while the gateway is in maintenance. Keeps the newest maxChecks.
  recordPing(latencyMs) {
    if (latencyMs !== null && !(typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0)) {
      throw new TypeError('latencyMs must be a finite number of 0 or more, or null for a failed check');
    }
    let result = 'ok';
    if (this.state === 'maintenance') result = 'planned';
    else if (latencyMs === null) result = 'failed';
    else if (latencyMs > SLOW_MS) result = 'slow';

    const check = { id: this.nextId, at: this.clock(), state: this.state, latencyMs: latencyMs === null ? null : Math.round(latencyMs), result };
    this.nextId += 1;
    this.checks.push(check);
    if (this.checks.length > this.maxChecks) this.checks.shift();
    return check;
  }

  // uptimePercent = answered checks / checks outside planned maintenance. Null until there is at
  // least one counted check. maintenanceMs is time spent in planned maintenance so far.
  getUptimeStats() {
    const count = (result) => this.checks.filter((check) => check.result === result).length;
    const ok = count('ok');
    const slow = count('slow');
    const failed = count('failed');
    const planned = count('planned');
    const counted = ok + slow + failed;
    const answered = this.checks.filter((check) => check.result === 'ok' || check.result === 'slow');
    const total = answered.reduce((sum, check) => sum + check.latencyMs, 0);
    const openMaintenance = this.state === 'maintenance' ? Math.max(0, this.clock() - this.since) : 0;
    const last = this.checks[this.checks.length - 1];

    return {
      state: this.state,
      label: GATEWAY_STATES[this.state].label,
      since: this.since,
      checks: this.checks.length,
      counted,
      ok,
      slow,
      failed,
      planned,
      uptimePercent: counted ? Math.round(((ok + slow) / counted) * 1000) / 10 : null,
      averageMs: answered.length ? Math.round(total / answered.length) : null,
      lastMs: last ? last.latencyMs : null,
      lastResult: last ? last.result : null,
      maintenanceMs: this.closedMaintenanceMs + openMaintenance,
    };
  }
}

// Demo health checks, labelled as simulated on the page. Operational answers in 70-160 ms.
// Degraded fails 1 in 5 checks and answers the rest in 600-1600 ms. Maintenance never answers.
export function simulateCheck(state, random = Math.random) {
  if (state === 'maintenance') return null;
  if (state === 'degraded') return random() < 0.2 ? null : Math.round(600 + random() * 1000);
  return Math.round(70 + random() * 90);
}

export function formatSpan(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${String(seconds % 60).padStart(2, '0')}s` : `${seconds}s`;
}

const RESULT_TEXT = { ok: 'OK', slow: 'Slow', failed: 'Failed', planned: 'Planned pause' };
const AUTO_MS = 3000;

function mount() {
  const $ = (id) => document.getElementById(id);
  const pill = $('gw-pill');
  const tip = $('gw-tip');
  const card = $('impact-card');
  const live = $('gw-live');
  const auto = $('auto-check');
  if (!pill || !tip || !card) return;

  const timeText = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const msText = (value) => (value === null ? '--' : `${value} ms`);

  const gateway = new CharityMicroloansStatusIndicator({
    onStatusChange: ({ label }) => {
      live.textContent = '';
      setTimeout(() => { live.textContent = `Repayment gateway is now ${label}.`; }, 50);
    },
  });

  function render() {
    const stats = gateway.getUptimeStats();
    const copy = GATEWAY_STATES[stats.state];
    pill.dataset.state = stats.state;
    card.dataset.state = stats.state;
    $('gw-pill-state').textContent = stats.label;
    $('impact-state').textContent = stats.label;
    $('impact-lenders').textContent = copy.lenders;
    $('impact-borrowers').textContent = copy.borrowers;
    $('impact-since').textContent = `${stats.label} since ${timeText(stats.since)}.`;

    $('t-uptime').textContent = stats.uptimePercent === null ? '--' : `${stats.uptimePercent.toFixed(1)}%`;
    $('t-checks').textContent = stats.planned ? `${stats.counted} (+${stats.planned} planned)` : String(stats.counted);
    $('t-failed').textContent = String(stats.failed);
    $('t-slow').textContent = String(stats.slow);
    $('t-avg').textContent = msText(stats.averageMs);
    $('t-last').textContent = stats.lastResult === null ? '--' : `${RESULT_TEXT[stats.lastResult]}${stats.lastMs === null ? '' : `, ${stats.lastMs} ms`}`;
    $('t-planned').textContent = formatSpan(stats.maintenanceMs);

    $('checks-body').replaceChildren(...gateway.checks.slice(-6).reverse().map((check) => {
      const row = document.createElement('tr');
      row.className = `row-${check.result}`;
      const when = document.createElement('td');
      const time = document.createElement('time');
      time.dateTime = new Date(check.at).toISOString();
      time.textContent = timeText(check.at);
      when.append(time);
      const result = document.createElement('td');
      const tag = document.createElement('span');
      tag.className = `tag tag-${check.result}`;
      tag.textContent = RESULT_TEXT[check.result];
      result.append(tag);
      const response = document.createElement('td');
      response.textContent = check.latencyMs === null ? 'No answer' : `${check.latencyMs} ms`;
      row.append(when, result, response);
      return row;
    }));
  }

  const runCheck = () => {
    gateway.recordPing(simulateCheck(gateway.state));
    render();
  };

  const setOpen = (open) => {
    pill.setAttribute('aria-expanded', String(open));
    tip.hidden = !open;
    if (open) render();
  };
  pill.addEventListener('click', () => setOpen(pill.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || tip.hidden) return;
    setOpen(false);
    pill.focus();
  });
  // Clicking or tabbing anywhere outside the pill and tooltip closes it.
  document.addEventListener('pointerdown', (event) => {
    if (!tip.hidden && !event.target.closest('.pill-anchor')) setOpen(false);
  });
  document.addEventListener('focusin', (event) => {
    if (!tip.hidden && !event.target.closest('.pill-anchor')) setOpen(false);
  });

  document.querySelectorAll('input[name="gw-state"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      gateway.setStatus(radio.value);
      runCheck();
    });
  });
  $('run-check').addEventListener('click', runCheck);

  let timer = null;
  const syncAuto = () => {
    clearInterval(timer);
    timer = auto.checked && !document.hidden ? setInterval(runCheck, AUTO_MS) : null;
  };
  auto.addEventListener('change', syncAuto);
  document.addEventListener('visibilitychange', syncAuto);

  for (let i = 0; i < 5; i += 1) gateway.recordPing(simulateCheck(gateway.state));
  render();
  syncAuto();
}

if (typeof document !== 'undefined') mount();

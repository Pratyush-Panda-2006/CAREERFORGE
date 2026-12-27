const FIELD_BOUNDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'dayOfMonth', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'dayOfWeek', min: 0, max: 6 },
];

const MONTH_NAMES = [
  '', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parseField(token, min, max, name) {
  const clean = String(token).trim();
  if (!clean) throw new Error(`Empty ${name} field.`);

  const values = new Set();
  const parts = clean.split(',');

  for (const part of parts) {
    const [rangePart, stepPart] = part.split('/');
    const step = stepPart !== undefined ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step < 1) {
      throw new Error(`Invalid step "${stepPart}" in ${name}.`);
    }

    let start = min;
    let end = max;

    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart.includes('-')) {
      const [rawStart, rawEnd] = rangePart.split('-');
      start = Number(rawStart);
      end = Number(rawEnd);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start > end || start < min || end > max) {
        throw new Error(`Invalid range "${rangePart}" in ${name} (${min}-${max}).`);
      }
    } else {
      const val = Number(rangePart);
      if (!Number.isInteger(val) || val < min || val > max) {
        throw new Error(`Value "${rangePart}" out of bounds in ${name} (${min}-${max}).`);
      }
      start = val;
      end = stepPart !== undefined ? max : val;
    }

    for (let v = start; v <= end; v += step) {
      values.add(v);
    }
  }

  return Array.from(values).sort((a, b) => a - b);
}

export class CharityMicroloansCronParser {
  parseExpression(cronStr = '') {
    const parts = String(cronStr).trim().split(/\s+/);
    if (parts.length !== 5) {
      throw new Error('Cron expression must have exactly 5 parts: minute hour day month weekday.');
    }

    const parsed = {};
    parts.forEach((token, idx) => {
      const { name, min, max } = FIELD_BOUNDS[idx];
      parsed[name] = parseField(token, min, max, name);
    });

    return {
      raw: parts.join(' '),
      tokens: parts,
      ...parsed,
    };
  }

  getNextExecutionDates(cronStr, count = 5, fromDate = new Date()) {
    const parsed = this.parseExpression(cronStr);
    const limit = Math.max(1, Math.min(50, Number(count) || 5));
    const minuteSet = new Set(parsed.minute);
    const hourSet = new Set(parsed.hour);
    const domSet = new Set(parsed.dayOfMonth);
    const monthSet = new Set(parsed.month);
    const dowSet = new Set(parsed.dayOfWeek);

    const results = [];
    const cursor = new Date(fromDate.getTime());
    cursor.setSeconds(0, 0);
    cursor.setMinutes(cursor.getMinutes() + 1);

    const maxIterations = 525600;
    for (let i = 0; i < maxIterations && results.length < limit; i++) {
      const month = cursor.getMonth() + 1;
      const dom = cursor.getDate();
      const dow = cursor.getDay();
      const hour = cursor.getHours();
      const minute = cursor.getMinutes();

      if (
        monthSet.has(month) &&
        domSet.has(dom) &&
        dowSet.has(dow) &&
        hourSet.has(hour) &&
        minuteSet.has(minute)
      ) {
        results.push(new Date(cursor.getTime()));
      }
      cursor.setMinutes(cursor.getMinutes() + 1);
    }

    return results;
  }

  toHumanReadable(cronStr) {
    const { tokens } = this.parseExpression(cronStr);
    const [min, hour, dom, month, dow] = tokens;

    const timePart = (() => {
      if (min === '*' && hour === '*') return 'Every minute';
      if (min.startsWith('*/') && hour === '*') return `Every ${min.slice(2)} minutes`;
      if (min !== '*' && hour === '*') return `At minute ${min} past every hour`;
      if (min === '*' && hour !== '*') return `Every minute during hour ${hour}`;
      if (min.startsWith('*/') && hour !== '*') return `Every ${min.slice(2)} minutes during hour ${hour}`;
      const hh = hour.includes(',') || hour.includes('-') || hour.includes('/') ? `hour ${hour}` : hour.padStart(2, '0');
      const mm = min.includes(',') || min.includes('-') || min.includes('/') ? `minute ${min}` : min.padStart(2, '0');
      if (!hh.startsWith('hour') && !mm.startsWith('minute')) return `At ${hh}:${mm}`;
      return `At ${mm} of ${hh}`;
    })();

    const domPart = dom === '*' ? '' : ` on day ${dom} of the month`;
    const monthPart = month === '*'
      ? ''
      : ` in ${month.split(',').map((m) => MONTH_NAMES[Number(m)] || m).join(', ')}`;
    const dowPart = dow === '*'
      ? ''
      : ` on ${dow.split(',').map((d) => WEEKDAY_NAMES[Number(d)] || d).join(', ')}`;

    return `${timePart}${domPart}${monthPart}${dowPart}.`;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const fieldIds = ['cron-minute', 'cron-hour', 'cron-day', 'cron-month', 'cron-weekday'];
    const inputs = fieldIds.map((id) => document.getElementById(id));
    const pillsEl = document.getElementById('cron-token-pills');
    const summaryEl = document.getElementById('human-explanation');
    const runsEl = document.getElementById('next-runs-list');
    const statusEl = document.getElementById('cron-status');
    const countEl = document.getElementById('runs-count');
    const presetRow = document.getElementById('preset-buttons');

    if (inputs.some((el) => !el) || !summaryEl || !runsEl) return;

    const parser = new CharityMicroloansCronParser();

    function render() {
      const tokens = inputs.map((input) => input.value.trim() || '*');
      const expr = tokens.join(' ');

      if (pillsEl) {
        const labels = ['MIN', 'HR', 'DOM', 'MON', 'DOW'];
        pillsEl.innerHTML = tokens
          .map((tok, idx) => `<span class="token-pill"><strong>${labels[idx]}</strong> ${tok}</span>`)
          .join('');
      }

      try {
        const count = Number(countEl?.value || 5);
        const human = parser.toHumanReadable(expr);
        const dates = parser.getNextExecutionDates(expr, count);

        summaryEl.textContent = human;
        summaryEl.classList.remove('is-error');
        if (statusEl) {
          statusEl.textContent = 'Valid 5-part schedule';
          statusEl.className = 'status-badge is-valid';
        }

        runsEl.innerHTML = dates.length
          ? dates
            .map(
              (dt, idx) => `
              <li class="run-item">
                <span class="run-index">#${idx + 1}</span>
                <span class="run-date">${dt.toLocaleString(undefined, {
                weekday: 'short',
                year: 'numeric',
                month: 'short',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}</span>
              </li>`
            )
            .join('')
          : '<li class="run-empty">No matching runs found within the next 365 days.</li>';
      } catch (err) {
        summaryEl.textContent = err.message;
        summaryEl.classList.add('is-error');
        if (statusEl) {
          statusEl.textContent = 'Invalid Expression';
          statusEl.className = 'status-badge is-invalid';
        }
        runsEl.innerHTML = '';
      }
    }

    inputs.forEach((input) => {
      input.addEventListener('input', render);
      input.addEventListener('focus', () => input.closest('.field-box')?.classList.add('is-focused'));
      input.addEventListener('blur', () => input.closest('.field-box')?.classList.remove('is-focused'));
    });

    countEl?.addEventListener('change', render);

    presetRow?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cron]');
      if (!btn) return;
      const parts = btn.dataset.cron.split(' ');
      parts.forEach((part, idx) => {
        if (inputs[idx]) inputs[idx].value = part;
      });
      render();
    });

    render();
  });
}
const FIELD_META = [
  { key: 'minute', label: 'Minute', min: 0, max: 59, names: null },
  { key: 'hour', label: 'Hour', min: 0, max: 23, names: null },
  { key: 'day', label: 'Day of Month', min: 1, max: 31, names: null },
  {
    key: 'month',
    label: 'Month',
    min: 1,
    max: 12,
    names: {
      JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
      JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12
    }
  },
  {
    key: 'weekday',
    label: 'Weekday',
    min: 0,
    max: 6,
    names: {
      SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6
    }
  }
];

const MONTH_LABELS = [
  '', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const PRESETS = [
  { label: 'Premiere Night (Fri 20:00)', expr: '0 20 * * 5' },
  { label: 'Trailer Drop (Daily 12:30)', expr: '30 12 * * *' },
  { label: 'CDN Cache Sync (Every 15m)', expr: '*/15 * * * *' },
  { label: 'Catalog Rotation (1st 03:00)', expr: '0 3 1 * *' },
  { label: 'Weekend Marathon (Sat-Sun 18:00)', expr: '0 18 * * 6,0' }
];

export class StreamingCinemaHubCronParser {
  parseFieldToken(token, meta) {
    const raw = token.trim().toUpperCase();
    if (!raw) {
      throw new Error(`${meta.label} cannot be empty.`);
    }

    const resolveValue = (value) => {
      if (meta.names && Object.prototype.hasOwnProperty.call(meta.names, value)) {
        return meta.names[value];
      }
      if (!/^\d+$/.test(value)) {
        throw new Error(`Invalid token "${value}" in ${meta.label}.`);
      }
      const num = Number(value);
      if (meta.key === 'weekday' && num === 7) {
        return 0;
      }
      if (num < meta.min || num > meta.max) {
        throw new Error(`${meta.label} value ${num} out of range (${meta.min}-${meta.max}).`);
      }
      return num;
    };

    const values = new Set();
    const parts = raw.split(',');

    for (const part of parts) {
      if (!part) {
        throw new Error(`Empty segment in ${meta.label}: "${token}".`);
      }

      const [rangePart, stepPart] = part.split('/');
      if (part.split('/').length > 2) {
        throw new Error(`Invalid step syntax "${part}" in ${meta.label}.`);
      }

      let step = 1;
      if (stepPart !== undefined) {
        if (!/^\d+$/.test(stepPart) || Number(stepPart) < 1) {
          throw new Error(`Invalid step "${stepPart}" in ${meta.label}.`);
        }
        step = Number(stepPart);
      }

      let start;
      let end;
      if (rangePart === '*') {
        start = meta.min;
        end = meta.max;
      } else if (rangePart.includes('-')) {
        const bounds = rangePart.split('-');
        if (bounds.length !== 2) {
          throw new Error(`Invalid range "${rangePart}" in ${meta.label}.`);
        }
        start = resolveValue(bounds[0]);
        end = resolveValue(bounds[1]);
        if (meta.key === 'weekday' && start > end) {
          for (let i = start; i <= meta.max; i += step) values.add(i);
          for (let i = meta.min; i <= end; i += step) values.add(i);
          continue;
        }
        if (start > end) {
          throw new Error(`Range start exceeds end in ${meta.label}: "${rangePart}".`);
        }
      } else {
        const single = resolveValue(rangePart);
        start = single;
        end = stepPart !== undefined ? meta.max : single;
      }

      for (let i = start; i <= end; i += step) {
        values.add(i);
      }
    }

    const sorted = Array.from(values).sort((a, b) => a - b);
    return {
      raw: token.trim(),
      isWildcard: raw === '*',
      values: sorted
    };
  }

  parseExpression(cronStr) {
    if (typeof cronStr !== 'string') {
      throw new Error('Cron expression must be a string.');
    }
    const tokens = cronStr.trim().split(/\s+/).filter(Boolean);
    if (tokens.length !== 5) {
      throw new Error(`Expected 5 cron fields (minute hour day month weekday), received ${tokens.length}.`);
    }

    const parsed = {};
    FIELD_META.forEach((meta, idx) => {
      parsed[meta.key] = this.parseFieldToken(tokens[idx], meta);
    });

    return {
      expression: tokens.join(' '),
      tokens,
      fields: parsed
    };
  }

  getNextExecutionDates(cronStr, count = 5, startDate = new Date()) {
    const parsed = typeof cronStr === 'string' ? this.parseExpression(cronStr) : cronStr;
    const { minute, hour, day, month, weekday } = parsed.fields;

    const minuteSet = new Set(minute.values);
    const hourSet = new Set(hour.values);
    const daySet = new Set(day.values);
    const monthSet = new Set(month.values);
    const weekdaySet = new Set(weekday.values);

    const results = [];
    const cursor = new Date(startDate.getTime());
    cursor.setSeconds(0, 0);
    cursor.setMinutes(cursor.getMinutes() + 1);

    const maxYears = 5;
    const limit = new Date(cursor.getTime());
    limit.setFullYear(limit.getFullYear() + maxYears);

    while (results.length < count && cursor <= limit) {
      if (!monthSet.has(cursor.getMonth() + 1)) {
        cursor.setMonth(cursor.getMonth() + 1, 1);
        cursor.setHours(0, 0, 0, 0);
        continue;
      }

      const dayMatch = daySet.has(cursor.getDate());
      const weekdayMatch = weekdaySet.has(cursor.getDay());
      const dateValid = (!day.isWildcard && !weekday.isWildcard)
        ? (dayMatch || weekdayMatch)
        : (dayMatch && weekdayMatch);

      if (!dateValid) {
        cursor.setDate(cursor.getDate() + 1);
        cursor.setHours(0, 0, 0, 0);
        continue;
      }

      if (!hourSet.has(cursor.getHours())) {
        cursor.setHours(cursor.getHours() + 1, 0, 0, 0);
        continue;
      }

      if (!minuteSet.has(cursor.getMinutes())) {
        cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
        continue;
      }

      results.push(new Date(cursor.getTime()));
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
    }

    return results;
  }

  describeList(values, labelFn) {
    return values.map((v) => (labelFn ? labelFn(v) : String(v))).join(', ');
  }

  toHumanReadable(cronStr) {
    const parsed = typeof cronStr === 'string' ? this.parseExpression(cronStr) : cronStr;
    const { minute, hour, day, month, weekday } = parsed.fields;

    let timePhrase;
    if (minute.isWildcard && hour.isWildcard) {
      timePhrase = 'Every minute';
    } else if (minute.raw.startsWith('*/') && hour.isWildcard) {
      timePhrase = `Every ${minute.raw.slice(2)} minutes`;
    } else if (minute.raw.startsWith('*/') && !hour.isWildcard) {
      timePhrase = `Every ${minute.raw.slice(2)} minutes past hour ${this.describeList(hour.values)}`;
    } else if (!minute.isWildcard && hour.isWildcard) {
      timePhrase = `At minute ${this.describeList(minute.values)} of every hour`;
    } else if (minute.values.length === 1 && hour.values.length === 1) {
      const hh = String(hour.values[0]).padStart(2, '0');
      const mm = String(minute.values[0]).padStart(2, '0');
      timePhrase = `At ${hh}:${mm}`;
    } else {
      const mins = minute.values.map((m) => String(m).padStart(2, '0')).join(', ');
      const hrs = hour.values.map((h) => String(h).padStart(2, '0')).join(', ');
      timePhrase = `At minute(s) ${mins} past hour(s) ${hrs}`;
    }

    const parts = [timePhrase];

    if (!day.isWildcard) {
      parts.push(`on day ${this.describeList(day.values)} of the month`);
    }

    if (!weekday.isWildcard) {
      const prefix = !day.isWildcard ? 'and on' : 'on';
      parts.push(`${prefix} ${this.describeList(weekday.values, (v) => WEEKDAY_LABELS[v])}`);
    }

    if (!month.isWildcard) {
      parts.push(`in ${this.describeList(month.values, (v) => MONTH_LABELS[v])}`);
    }

    return `${parts.join(' ')}.`;
  }
}

if (typeof document !== 'undefined') {
  const parser = new StreamingCinemaHubCronParser();

  const inputs = {
    minute: document.getElementById('cron-minute'),
    hour: document.getElementById('cron-hour'),
    day: document.getElementById('cron-day'),
    month: document.getElementById('cron-month'),
    weekday: document.getElementById('cron-weekday')
  };

  const statusBadge = document.getElementById('status-badge');
  const humanOutput = document.getElementById('human-output');
  const rawExpression = document.getElementById('raw-expression');
  const tokenPills = document.getElementById('token-pills');
  const nextRunsList = document.getElementById('next-runs-list');
  const errorBox = document.getElementById('error-box');
  const presetBar = document.getElementById('preset-bar');
  const runCountSelect = document.getElementById('run-count');
  const copyBtn = document.getElementById('copy-expr-btn');

  const formatDateRow = (date) => {
    const weekday = date.toLocaleDateString('en-US', { weekday: 'short' });
    const fullDate = date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: '2-digit' });
    const time = date.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
    return { weekday, fullDate, time };
  };

  const formatRelativeDelta = (target, now) => {
    const diffMs = Math.max(0, target.getTime() - now.getTime());
    const totalMins = Math.round(diffMs / 60000);
    if (totalMins < 60) return `in ${totalMins}m`;
    const totalHours = Math.floor(totalMins / 60);
    const remMins = totalMins % 60;
    if (totalHours < 24) return `in ${totalHours}h ${remMins}m`;
    const days = Math.floor(totalHours / 24);
    const remHours = totalHours % 24;
    return `in ${days}d ${remHours}h`;
  };

  const getExpressionFromInputs = () => (
    [inputs.minute, inputs.hour, inputs.day, inputs.month, inputs.weekday]
      .map((el) => el.value.trim())
      .join(' ')
  );

  const renderPills = (parsed) => {
    tokenPills.innerHTML = '';
    FIELD_META.forEach((meta) => {
      const info = parsed.fields[meta.key];
      const pill = document.createElement('div');
      pill.className = 'token-pill';

      const keyEl = document.createElement('span');
      keyEl.className = 'token-pill-key';
      keyEl.textContent = meta.label;

      const valEl = document.createElement('code');
      valEl.className = 'token-pill-value';
      valEl.textContent = info.raw;

      const countEl = document.createElement('span');
      countEl.className = 'token-pill-meta';
      countEl.textContent = info.isWildcard ? 'all' : `${info.values.length} val`;

      pill.append(keyEl, valEl, countEl);
      tokenPills.appendChild(pill);
    });
  };

  const renderSchedule = (dates) => {
    nextRunsList.innerHTML = '';
    if (!dates.length) {
      const empty = document.createElement('li');
      empty.className = 'schedule-empty';
      empty.textContent = 'No upcoming executions found within the next 5 years.';
      nextRunsList.appendChild(empty);
      return;
    }

    const now = new Date();
    dates.forEach((date, index) => {
      const { weekday, fullDate, time } = formatDateRow(date);
      const li = document.createElement('li');
      li.className = 'schedule-item';

      const idx = document.createElement('span');
      idx.className = 'schedule-index';
      idx.textContent = String(index + 1).padStart(2, '0');

      const main = document.createElement('div');
      main.className = 'schedule-main';

      const dateText = document.createElement('span');
      dateText.className = 'schedule-date';
      dateText.textContent = `${weekday}, ${fullDate}`;

      const timeText = document.createElement('code');
      timeText.className = 'schedule-time';
      timeText.textContent = time;

      main.append(dateText, timeText);

      const delta = document.createElement('span');
      delta.className = 'schedule-delta';
      delta.textContent = formatRelativeDelta(date, now);

      li.append(idx, main, delta);
      nextRunsList.appendChild(li);
    });
  };

  const setActiveField = (activeKey) => {
    document.querySelectorAll('.field-box').forEach((box) => {
      box.classList.toggle('is-active', box.dataset.field === activeKey);
    });
  };

  const update = () => {
    const expr = getExpressionFromInputs();
    rawExpression.textContent = expr || '—';

    try {
      const parsed = parser.parseExpression(expr);
      const count = Number(runCountSelect.value) || 5;
      const dates = parser.getNextExecutionDates(parsed, count);

      statusBadge.textContent = 'Valid Schedule';
      statusBadge.className = 'status-badge is-valid';
      errorBox.hidden = true;
      errorBox.textContent = '';

      humanOutput.textContent = parser.toHumanReadable(parsed);
      renderPills(parsed);
      renderSchedule(dates);
    } catch (err) {
      statusBadge.textContent = 'Invalid Expression';
      statusBadge.className = 'status-badge is-invalid';
      errorBox.hidden = false;
      errorBox.textContent = err.message;
      humanOutput.textContent = 'Adjust the highlighted cron fields to generate a valid broadcast schedule.';
      tokenPills.innerHTML = '';
      nextRunsList.innerHTML = '';
    }
  };

  PRESETS.forEach((preset) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.textContent = preset.label;
    btn.addEventListener('click', () => {
      const [m, h, d, mo, w] = preset.expr.split(' ');
      inputs.minute.value = m;
      inputs.hour.value = h;
      inputs.day.value = d;
      inputs.month.value = mo;
      inputs.weekday.value = w;
      update();
    });
    presetBar.appendChild(btn);
  });

  Object.entries(inputs).forEach(([key, el]) => {
    el.addEventListener('input', update);
    el.addEventListener('focus', () => setActiveField(key));
    el.addEventListener('blur', () => setActiveField(''));
  });

  runCountSelect.addEventListener('change', update);

  copyBtn.addEventListener('click', async () => {
    const expr = getExpressionFromInputs();
    if (!expr) return;
    try {
      await navigator.clipboard.writeText(expr);
      const original = copyBtn.textContent;
      copyBtn.textContent = 'Copied!';
      setTimeout(() => { copyBtn.textContent = original; }, 1400);
    } catch {
      copyBtn.textContent = 'Press Ctrl+C';
      setTimeout(() => { copyBtn.textContent = 'Copy Cron'; }, 1400);
    }
  });

  update();
}
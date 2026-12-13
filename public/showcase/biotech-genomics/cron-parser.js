const FIELD_SPECS = [
    { name: 'minute', min: 0, max: 59 },
    { name: 'hour', min: 0, max: 23 },
    { name: 'dayOfMonth', min: 1, max: 31 },
    {
        name: 'month',
        min: 1,
        max: 12,
        aliases: {
            jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
            jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
        },
    },
    {
        name: 'dayOfWeek',
        min: 0,
        max: 6,
        aliases: {
            sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
        },
    },
];

const MONTH_NAMES = [
    '', 'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

const WEEKDAY_NAMES = [
    'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
];

export function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function parseTokenValue(raw, spec) {
    const lower = raw.trim().toLowerCase();
    if (spec.aliases && Object.prototype.hasOwnProperty.call(spec.aliases, lower)) {
        return spec.aliases[lower];
    }
    if (!/^\d+$/.test(lower)) {
        throw new Error(`Invalid ${spec.name} token "${raw}".`);
    }
    let num = Number(lower);
    if (spec.name === 'dayOfWeek' && num === 7) num = 0;
    if (num < spec.min || num > spec.max) {
        throw new RangeError(`${spec.name} value ${num} is out of range (${spec.min}-${spec.max}).`);
    }
    return num;
}

export function parseField(fieldStr, spec) {
    const trimmed = String(fieldStr || '').trim();
    if (!trimmed) {
        throw new Error(`Missing ${spec.name} field.`);
    }

    const values = new Set();
    const segments = trimmed.split(',');

    for (const segment of segments) {
        const split = segment.split('/');
        if (split.length > 2) {
            throw new Error(`Invalid step syntax "${segment}" in ${spec.name}.`);
        }
        const [rangePart, stepPart] = split;

        const step = stepPart !== undefined ? Number(stepPart) : 1;
        if (!Number.isInteger(step) || step <= 0) {
            throw new Error(`Invalid step "${stepPart}" in ${spec.name}.`);
        }

        let start = spec.min;
        let end = spec.max;

        if (rangePart !== '*') {
            if (rangePart.includes('-')) {
                const parts = rangePart.split('-');
                if (parts.length !== 2) {
                    throw new Error(`Invalid range "${rangePart}" in ${spec.name}.`);
                }
                start = parseTokenValue(parts[0], spec);
                end = parseTokenValue(parts[1], spec);
                if (start > end) {
                    throw new Error(`Range start > end in "${rangePart}" for ${spec.name}.`);
                }
            } else {
                start = parseTokenValue(rangePart, spec);
                end = stepPart !== undefined ? spec.max : start;
            }
        }

        for (let val = start; val <= end; val += step) {
            values.add(val);
        }
    }

    return {
        raw: trimmed,
        wildcard: trimmed === '*',
        values: Array.from(values).sort((a, b) => a - b),
        valueSet: values,
    };
}

export class BiotechGenomicsCronParser {
    parseExpression(cronStr) {
        const parts = String(cronStr || '').trim().split(/\s+/);
        if (parts.length !== 5) {
            throw new Error(`Expected 5 cron fields (Minute Hour Day Month Weekday), got ${parts.length}.`);
        }

        return {
            raw: parts.join(' '),
            minute: parseField(parts[0], FIELD_SPECS[0]),
            hour: parseField(parts[1], FIELD_SPECS[1]),
            dayOfMonth: parseField(parts[2], FIELD_SPECS[2]),
            month: parseField(parts[3], FIELD_SPECS[3]),
            dayOfWeek: parseField(parts[4], FIELD_SPECS[4]),
        };
    }

    matchesDate(parsed, date) {
        const minOk = parsed.minute.valueSet.has(date.getMinutes());
        const hourOk = parsed.hour.valueSet.has(date.getHours());
        const monthOk = parsed.month.valueSet.has(date.getMonth() + 1);
        if (!minOk || !hourOk || !monthOk) return false;

        const domMatch = parsed.dayOfMonth.valueSet.has(date.getDate());
        const dowMatch = parsed.dayOfWeek.valueSet.has(date.getDay());

        if (parsed.dayOfMonth.wildcard && parsed.dayOfWeek.wildcard) return true;
        if (parsed.dayOfMonth.wildcard) return dowMatch;
        if (parsed.dayOfWeek.wildcard) return domMatch;
        return domMatch || dowMatch;
    }

    getNextExecutionDates(cronStr, count = 5, fromDate = new Date()) {
        const parsed = this.parseExpression(cronStr);
        const targetCount = Math.max(1, Math.min(50, Number(count) || 5));
        const results = [];

        const cursor = new Date(fromDate.getTime());
        cursor.setSeconds(0, 0);
        cursor.setMinutes(cursor.getMinutes() + 1);

        const maxIterations = 525600 * 2;
        for (let i = 0; i < maxIterations && results.length < targetCount; i++) {
            if (this.matchesDate(parsed, cursor)) {
                results.push(new Date(cursor.getTime()));
            }
            cursor.setMinutes(cursor.getMinutes() + 1);
        }

        return results;
    }

    toHumanReadable(cronStr) {
        const parsed = this.parseExpression(cronStr);

        let timeText = '';
        if (parsed.minute.wildcard && parsed.hour.wildcard) {
            timeText = 'Every minute';
        } else if (parsed.minute.raw.startsWith('*/') && parsed.hour.wildcard) {
            timeText = `Every ${parsed.minute.raw.slice(2)} minutes`;
        } else if (parsed.hour.wildcard) {
            timeText = `At minute ${parsed.minute.values.join(', ')} past every hour`;
        } else if (parsed.minute.values.length === 1 && parsed.hour.values.length === 1) {
            const hh = String(parsed.hour.values[0]).padStart(2, '0');
            const mm = String(parsed.minute.values[0]).padStart(2, '0');
            timeText = `At ${hh}:${mm}`;
        } else {
            timeText = `At minute(s) ${parsed.minute.values.join(', ')} of hour(s) ${parsed.hour.values.join(', ')}`;
        }

        const domText = parsed.dayOfMonth.wildcard
            ? ''
            : `on day ${parsed.dayOfMonth.values.join(', ')} of the month`;

        const monthText = parsed.month.wildcard
            ? ''
            : `in ${parsed.month.values.map((m) => MONTH_NAMES[m]).join(', ')}`;

        const dowText = parsed.dayOfWeek.wildcard
            ? ''
            : `on ${parsed.dayOfWeek.values.map((d) => WEEKDAY_NAMES[d]).join(', ')}`;

        const clauses = [timeText, domText, dowText, monthText].filter(Boolean);
        return `${clauses.join(' ')}.`;
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const inputs = {
            minute: document.getElementById('cron-minute'),
            hour: document.getElementById('cron-hour'),
            day: document.getElementById('cron-day'),
            month: document.getElementById('cron-month'),
            weekday: document.getElementById('cron-weekday'),
        };
        const fieldKeys = ['minute', 'hour', 'day', 'month', 'weekday'];
        const presetSelectEl = document.getElementById('cron-preset');
        const tokenPillsEl = document.getElementById('cron-token-pills');
        const summaryEl = document.getElementById('human-explanation');
        const errorEl = document.getElementById('cron-error');
        const nextRunsEl = document.getElementById('next-runs-list');
        const copyBtn = document.getElementById('copy-cron-btn');

        if (!inputs.minute || !summaryEl || !nextRunsEl) return;

        const parser = new BiotechGenomicsCronParser();
        let copyTimer = null;

        function getCronString() {
            return fieldKeys
                .map((key) => inputs[key]?.value.trim() || '*')
                .join(' ');
        }

        function renderTokenPills(parts) {
            if (!tokenPillsEl) return;
            const labels = ['Minute', 'Hour', 'Day', 'Month', 'Weekday'];
            tokenPillsEl.replaceChildren(
                ...parts.map((token, idx) => {
                    const pill = document.createElement('span');
                    pill.className = 'token-pill';
                    const em = document.createElement('em');
                    em.textContent = labels[idx];
                    const code = document.createElement('code');
                    code.textContent = token;
                    pill.append(em, code);
                    return pill;
                })
            );
        }

        function highlightInvalidFields(parts) {
            fieldKeys.forEach((key, idx) => {
                const inputEl = inputs[key];
                if (!inputEl) return;
                try {
                    parseField(parts[idx], FIELD_SPECS[idx]);
                    inputEl.classList.remove('is-invalid');
                    inputEl.removeAttribute('aria-invalid');
                } catch {
                    inputEl.classList.add('is-invalid');
                    inputEl.setAttribute('aria-invalid', 'true');
                }
            });
        }

        function render() {
            const cronStr = getCronString();
            const parts = cronStr.split(' ');
            renderTokenPills(parts);
            highlightInvalidFields(parts);

            try {
                const explanation = parser.toHumanReadable(cronStr);
                const nextDates = parser.getNextExecutionDates(cronStr, 6);

                if (errorEl) errorEl.textContent = '';
                summaryEl.textContent = explanation;
                summaryEl.classList.remove('is-error');

                if (nextDates.length === 0) {
                    const emptyLi = document.createElement('li');
                    emptyLi.className = 'empty-runs';
                    emptyLi.textContent = 'No matching runs found within the next 2 years.';
                    nextRunsEl.replaceChildren(emptyLi);
                } else {
                    nextRunsEl.replaceChildren(
                        ...nextDates.map((date, idx) => {
                            const li = document.createElement('li');
                            li.className = 'run-item';

                            const indexSpan = document.createElement('span');
                            indexSpan.className = 'run-index';
                            indexSpan.textContent = `#${idx + 1}`;

                            const timeEl = document.createElement('time');
                            timeEl.dateTime = date.toISOString();
                            timeEl.textContent = date.toLocaleString([], {
                                weekday: 'short',
                                year: 'numeric',
                                month: 'short',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                            });

                            li.append(indexSpan, timeEl);
                            return li;
                        })
                    );
                }
            } catch (err) {
                if (errorEl) errorEl.textContent = err.message;
                summaryEl.textContent = 'Invalid cron expression — check highlighted field syntax.';
                summaryEl.classList.add('is-error');
                nextRunsEl.replaceChildren();
            }
        }

        Object.values(inputs).forEach((input) => {
            input?.addEventListener('input', render);
        });

        presetSelectEl?.addEventListener('change', () => {
            if (!presetSelectEl.value) return;
            const [m, h, d, mo, w] = presetSelectEl.value.split(' ');
            inputs.minute.value = m;
            inputs.hour.value = h;
            inputs.day.value = d;
            inputs.month.value = mo;
            inputs.weekday.value = w;
            render();
        });

        copyBtn?.addEventListener('click', async () => {
            const cronStr = getCronString();
            try {
                await navigator.clipboard?.writeText(cronStr);
                copyBtn.textContent = 'Copied!';
                if (copyTimer) clearTimeout(copyTimer);
                copyTimer = setTimeout(() => {
                    copyBtn.textContent = 'Copy Expression';
                    copyTimer = null;
                }, 1800);
            } catch {
                // Ignore clipboard denial in restricted environments.
            }
        });

        render();
    });
}

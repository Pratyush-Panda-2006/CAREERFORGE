const SNIPPETS = {
  micropython: {
    language: 'Python / MicroPython',
    syntax: 'python',
    code: `# Agritech IoT Microcontroller Firmware (Python MicroPython)
from machine import Pin, ADC
import time, network, urequests

sensor_adc = ADC(Pin(34))
sensor_adc.atten(ADC.ATTN_11DB) # 0 - 3.6V range

def read_soil_moisture():
    raw_val = sensor_adc.read()
    moisture_pct = (4095 - raw_val) / 40.95
    return max(0.0, min(100.0, moisture_pct))

while True:
    pct = read_soil_moisture()
    if pct < 35.0:
        print("[IRRIGATE] Soil critically dry ({:.1f}%), triggering valve".format(pct))
    time.sleep(15)`
  },
  json: {
    language: 'JSON Telemetry',
    syntax: 'json',
    code: `{
  "stationId": "TERRA-ZONE-04",
  "timestamp": "2026-12-04T15:30:00Z",
  "sensors": {
    "soilMoisturePct": 31.4,
    "ndviIndex": 0.78,
    "ambientTempC": 24.6
  },
  "irrigationActive": true
}`
  },
  sql: {
    language: 'PostgreSQL / Timescale',
    syntax: 'sql',
    code: `-- Identify dry irrigation zones over the last 6 hours
SELECT zone_id,
       ROUND(AVG(moisture_pct), 2) AS avg_moisture,
       MIN(ndvi_score) AS min_ndvi
FROM sensor_telemetry
WHERE recorded_at >= NOW() - INTERVAL '6 hours'
GROUP BY zone_id
HAVING AVG(moisture_pct) < 35.0
ORDER BY avg_moisture ASC;`
  }
};

const KEYWORDS = {
  python: new Set([
    'from', 'import', 'def', 'return', 'while', 'True', 'False', 'None',
    'if', 'else', 'elif', 'for', 'in', 'and', 'or', 'not'
  ]),
  json: new Set(['true', 'false', 'null']),
  sql: new Set([
    'SELECT', 'AS', 'FROM', 'WHERE', 'INTERVAL', 'GROUP', 'BY', 'HAVING', 'ORDER', 'ASC', 'DESC', 'AND', 'OR'
  ])
};

const BUILTINS = {
  python: new Set(['ADC', 'Pin', 'print', 'max', 'min', 'format', 'sleep']),
  json: new Set(),
  sql: new Set(['ROUND', 'AVG', 'MIN', 'MAX', 'NOW'])
};

export class AgritechPrecisionFarmingCodeBlockWidget {
  #feedbackTimer = null;

  constructor(clipboard = null) {
    this.clipboard = clipboard ?? (typeof navigator !== 'undefined' ? navigator.clipboard : null);
  }

  formatLineNumbers(text) {
    if (typeof text !== 'string') {
      throw new TypeError('Code text must be a string');
    }
    const lines = text.split('\n');
    return lines.map((line, idx) => ({
      lineNumber: idx + 1,
      lineContent: line
    }));
  }

  tokenizeLine(line, syntax = 'python') {
    if (typeof line !== 'string') {
      throw new TypeError('Code line must be a string');
    }

    const commentPrefix = syntax === 'sql' ? '--' : syntax === 'python' ? '#' : null;
    const tokenPattern = commentPrefix === '--'
      ? /(--.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g
      : /(#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

    const kwSet = KEYWORDS[syntax] ?? KEYWORDS.python;
    const builtinSet = BUILTINS[syntax] ?? BUILTINS.python;
    const tokens = [];
    let cursor = 0;

    for (const match of line.matchAll(tokenPattern)) {
      const idx = match.index ?? 0;
      if (idx > cursor) {
        tokens.push({ type: 'plain', value: line.slice(cursor, idx) });
      }
      const value = match[0];
      let type = 'plain';
      if (commentPrefix && value.startsWith(commentPrefix)) {
        type = 'comment';
      } else if (value.startsWith('"') || value.startsWith("'")) {
        type = 'string';
      } else if (/^\d/.test(value)) {
        type = 'number';
      } else if (kwSet.has(value)) {
        type = 'keyword';
      } else if (builtinSet.has(value)) {
        type = 'builtin';
      }
      tokens.push({ type, value });
      cursor = idx + value.length;
    }

    if (cursor < line.length) {
      tokens.push({ type: 'plain', value: line.slice(cursor) });
    }
    return tokens;
  }

  async copySnippet(codeText) {
    if (typeof codeText !== 'string') {
      throw new TypeError('Code snippet must be a string');
    }
    if (!this.clipboard || typeof this.clipboard.writeText !== 'function') {
      return false;
    }
    try {
      await this.clipboard.writeText(codeText);
      return true;
    } catch {
      return false;
    }
  }

  triggerCopyFeedback(buttonElement = null) {
    const feedback = { copied: true, message: 'Copied to clipboard!' };
    if (buttonElement) {
      const labelEl = buttonElement.querySelector?.('[data-copy-label]') ?? buttonElement;
      if (!buttonElement.dataset.defaultLabel) {
        buttonElement.dataset.defaultLabel = labelEl.textContent || 'Copy Snippet';
      }
      labelEl.textContent = 'Copied!';
      buttonElement.classList.add('btn-copied');

      if (this.#feedbackTimer) {
        clearTimeout(this.#feedbackTimer);
      }
      this.#feedbackTimer = setTimeout(() => {
        labelEl.textContent = buttonElement.dataset.defaultLabel;
        buttonElement.classList.remove('btn-copied');
        this.#feedbackTimer = null;
      }, 2000);
    }
    return feedback;
  }
}

function mount() {
  const root = document.querySelector('[data-copy-code-lab]');
  if (!root) return;

  const widget = new AgritechPrecisionFarmingCodeBlockWidget();
  const get = (id) => root.querySelector(`#${id}`);
  let activeKey = 'micropython';
  let tooltipTimer = null;

  function renderSnippet() {
    const active = SNIPPETS[activeKey] ?? SNIPPETS.micropython;
    const lines = widget.formatLineNumbers(active.code);
    const gutter = get('line-numbers');
    const codeArea = get('code-lines');
    const langBadge = get('lang-badge');

    if (langBadge) langBadge.textContent = active.language;

    if (gutter) {
      gutter.replaceChildren(
        ...lines.map((l) => {
          const num = document.createElement('span');
          num.className = 'gutter-num';
          num.textContent = String(l.lineNumber);
          return num;
        })
      );
    }

    if (codeArea) {
      codeArea.replaceChildren(
        ...lines.map((l) => {
          const lineElem = document.createElement('div');
          lineElem.className = 'code-line';
          if (!l.lineContent) {
            lineElem.textContent = ' ';
            return lineElem;
          }
          for (const tok of widget.tokenizeLine(l.lineContent, active.syntax)) {
            if (tok.type === 'plain') {
              lineElem.append(document.createTextNode(tok.value));
            } else {
              const span = document.createElement('span');
              span.className = `tok-${tok.type}`;
              span.textContent = tok.value;
              lineElem.append(span);
            }
          }
          return lineElem;
        })
      );
    }
  }

  root.querySelectorAll('[data-snippet]').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeKey = tab.dataset.snippet;
      root.querySelectorAll('[data-snippet]').forEach((btn) => {
        const selected = btn === tab;
        btn.classList.toggle('is-active', selected);
        btn.setAttribute('aria-selected', String(selected));
      });
      renderSnippet();
    });
  });

  get('copy-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const active = SNIPPETS[activeKey] ?? SNIPPETS.micropython;
    await widget.copySnippet(active.code);
    widget.triggerCopyFeedback(btn);

    const tooltip = get('copy-tooltip');
    if (tooltip) {
      tooltip.classList.add('visible');
      if (tooltipTimer) clearTimeout(tooltipTimer);
      tooltipTimer = setTimeout(() => {
        tooltip.classList.remove('visible');
        tooltipTimer = null;
      }, 2000);
    }
  });

  renderSnippet();
}

if (typeof document !== 'undefined') mount();

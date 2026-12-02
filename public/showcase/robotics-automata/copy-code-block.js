/**
 * AUTOMATA - code snippet box with one-click copy
 * Shows arm control snippets (Python IK solver, Arduino servo sweep) with line numbers
 * and light highlighting. Copy sends the raw snippet to the clipboard, never the numbers.
 */

const PY_KEYWORDS = 'def|return|if|elif|else|raise|import|from|for|in|while|and|or|not|True|False|None|lambda|with|as|class|pass';
const CPP_KEYWORDS = 'void|int|float|bool|const|for|if|else|return|while|true|false|unsigned|long';

const GRAMMARS = {
  python: new RegExp([
    '(?<comment>#.*$)',
    '(?<string>[rRfFbB]?(?:"""(?:\\\\.|[^\\\\])*?"""|\'(?:\\\\.|[^\'\\\\])*\'|"(?:\\\\.|[^"\\\\])*"))',
    `(?<keyword>\\b(?:${PY_KEYWORDS})\\b)`,
    '(?<number>\\b\\d+(?:\\.\\d+)?\\b)',
  ].join('|'), 'g'),
  cpp: new RegExp([
    '(?<comment>\\/\\/.*$)',
    '(?<meta>^\\s*#\\w+.*$)',
    '(?<string>"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\')',
    `(?<keyword>\\b(?:${CPP_KEYWORDS})\\b)`,
    '(?<number>\\b\\d+(?:\\.\\d+)?\\b)',
  ].join('|'), 'g'),
};

// Hidden textarea + execCommand('copy') for pages where navigator.clipboard is missing or blocked.
export function textareaCopy(text, doc = globalThis.document) {
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const area = doc.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
  const before = doc.activeElement;
  doc.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = doc.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  before?.focus?.();
  return ok;
}

export class RoboticsAutomataCodeBlockWidget {
  constructor(options = {}) {
    this.clipboard = 'clipboard' in options ? options.clipboard : globalThis.navigator?.clipboard;
    this.fallbackCopy = 'fallbackCopy' in options ? options.fallbackCopy : textareaCopy;
    this.onFeedback = options.onFeedback || (() => {});
    this.resetMs = options.resetMs ?? 2000;
    this.status = 'idle';
    this.resetTimer = null;
  }

  // Returns 'clipboard', 'fallback' or null (nothing copied).
  async copySnippet(codeText) {
    const text = typeof codeText === 'string' ? codeText : '';
    if (!text.trim()) {
      this.triggerCopyFeedback(false, 'There is no code to copy.');
      return null;
    }
    let method = null;
    try {
      if (typeof this.clipboard?.writeText !== 'function') throw new Error('no clipboard api');
      await this.clipboard.writeText(text);
      method = 'clipboard';
    } catch {
      try {
        if (typeof this.fallbackCopy === 'function' && this.fallbackCopy(text)) method = 'fallback';
      } catch {
        method = null;
      }
    }
    this.triggerCopyFeedback(Boolean(method));
    return method;
  }

  // Tabs become two spaces so the columns line up; a trailing newline adds no extra line.
  formatLineNumbers(text) {
    const source = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ');
    if (!source) return [];
    const lines = source.replace(/\n$/, '').split('\n');
    const width = String(lines.length).length;
    return lines.map((line, i) => ({ number: i + 1, label: String(i + 1).padStart(width, ' '), text: line }));
  }

  // Plain/coloured parts for one line. Joining the parts gives back the line.
  highlight(line, language) {
    const text = String(line ?? '');
    const grammar = GRAMMARS[language];
    if (!text) return [];
    if (!grammar) return [{ text, kind: null }];
    const parts = [];
    let at = 0;
    for (const m of text.matchAll(grammar)) {
      if (m.index > at) parts.push({ text: text.slice(at, m.index), kind: null });
      parts.push({ text: m[0], kind: Object.keys(m.groups).find((k) => m.groups[k] !== undefined) });
      at = m.index + m[0].length;
    }
    if (at < text.length) parts.push({ text: text.slice(at), kind: null });
    return parts;
  }

  triggerCopyFeedback(ok = true, reason = '') {
    clearTimeout(this.resetTimer);
    this.status = ok ? 'copied' : 'error';
    const message = ok ? 'Code copied to the clipboard' : reason || 'Could not copy. Select the code and press Ctrl+C.';
    this.onFeedback(this.status, message);
    this.resetTimer = setTimeout(() => {
      this.status = 'idle';
      this.onFeedback('idle', '');
    }, this.resetMs);
    return message;
  }
}

export const SNIPPETS = [
  {
    id: 'ik',
    title: 'Two-link inverse kinematics',
    file: 'two_link_ik.py',
    language: 'python',
    languageLabel: 'Python',
    code: `import math


def two_link_ik(x, y, l1=0.30, l2=0.25, elbow_sign=1):
    """Shoulder and elbow angles (radians) that put the tool tip at (x, y) metres."""
    reach = math.hypot(x, y)
    if reach > l1 + l2 or reach < abs(l1 - l2):
        raise ValueError(f"({x}, {y}) is outside the reach envelope")

    # Law of cosines gives the elbow angle; elbow_sign picks one of the two mirror poses.
    cos_elbow = (x * x + y * y - l1 * l1 - l2 * l2) / (2 * l1 * l2)
    elbow = elbow_sign * math.acos(max(-1.0, min(1.0, cos_elbow)))

    # Shoulder = direction to the target minus the offset the forearm adds.
    shoulder = math.atan2(y, x) - math.atan2(l2 * math.sin(elbow), l1 + l2 * math.cos(elbow))
    return shoulder, elbow


print([round(math.degrees(a), 1) for a in two_link_ik(0.35, 0.20)])  # [-8.5, 86.2]
`,
  },
  {
    id: 'servo',
    title: 'Slow servo sweep',
    file: 'servo_sweep.ino',
    language: 'cpp',
    languageLabel: 'Arduino C++',
    code: `#include <Servo.h>

Servo shoulder;
Servo elbow;

// Target joint angles in degrees (hobby servos take 0 to 180).
const int SHOULDER_DEG = 52;
const int ELBOW_DEG = 104;

void moveSlowly(Servo &joint, int from, int to) {
  int step = (to > from) ? 1 : -1;
  for (int deg = from; deg != to; deg += step) {
    joint.write(deg);
    delay(15);  // about 2.7 s for a full 180 degree sweep
  }
  joint.write(to);
}

void setup() {
  shoulder.attach(9);
  elbow.attach(10);
  moveSlowly(shoulder, 90, SHOULDER_DEG);
  moveSlowly(elbow, 90, ELBOW_DEG);
}

void loop() {}
`,
  },
];

function mount(root) {
  const $ = (sel) => root.querySelector(sel);
  const picker = $('#cc-picker');
  const code = $('#cc-code');
  const copyBtn = $('#cc-copy');
  const copyText = $('#cc-copy-text');
  const wrapBtn = $('#cc-wrap');
  const live = $('#cc-live');
  let snippet = SNIPPETS[0];

  const widget = new RoboticsAutomataCodeBlockWidget({
    onFeedback: (status, message) => {
      root.dataset.copy = status;
      copyText.textContent = status === 'copied' ? 'Copied' : status === 'error' ? 'Copy failed' : 'Copy code';
      if (message) {
        $('#cc-tip').textContent = status === 'copied' ? 'Copied to clipboard' : 'Copy failed';
        // Empty first so copying the same snippet twice is still read out.
        live.textContent = '';
        setTimeout(() => { live.textContent = message; }, 60);
      }
    },
  });

  function show(id) {
    snippet = SNIPPETS.find((s) => s.id === id) || SNIPPETS[0];
    const lines = widget.formatLineNumbers(snippet.code);
    $('#cc-lang').textContent = snippet.languageLabel;
    $('#cc-file').textContent = snippet.file;
    code.setAttribute('aria-label', `${snippet.file}, ${snippet.languageLabel} code, ${lines.length} lines`);
    code.style.setProperty('--cc-digits', String(String(lines.length).length));
    code.replaceChildren(...lines.map(({ number, text }) => {
      const row = document.createElement('span');
      row.className = 'cc-row';
      const num = document.createElement('span');
      num.className = 'cc-num';
      num.setAttribute('aria-hidden', 'true');
      num.textContent = String(number);
      const src = document.createElement('span');
      src.className = 'cc-src';
      widget.highlight(text, snippet.language).forEach((part) => {
        const piece = document.createElement('span');
        piece.textContent = part.text;
        if (part.kind) piece.className = `cc-${part.kind}`;
        src.append(piece);
      });
      // The newline sits inside the cell so a manual select + copy keeps line breaks.
      src.append('\n');
      row.append(num, src);
      return row;
    }));
  }

  picker.replaceChildren(...SNIPPETS.map((s) => new Option(`${s.title} (${s.languageLabel})`, s.id)));
  picker.addEventListener('change', () => show(picker.value));
  copyBtn.addEventListener('click', () => widget.copySnippet(snippet.code));
  wrapBtn.addEventListener('click', () => {
    const on = wrapBtn.getAttribute('aria-pressed') !== 'true';
    wrapBtn.setAttribute('aria-pressed', String(on));
    root.classList.toggle('is-wrapped', on);
  });
  show(SNIPPETS[0].id);
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-copy-code]');
  if (root) mount(root);
}

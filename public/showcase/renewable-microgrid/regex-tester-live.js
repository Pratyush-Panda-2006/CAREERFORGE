const MATCH_LIMIT = 1000;

function advanceIndex(text, index, unicode) {
  if (!unicode || index >= text.length) return index + 1;
  const point = text.codePointAt(index);
  return index + (point > 0xffff ? 2 : 1);
}

export class RenewableMicrogridRegexTester {
  #regex = null;

  compilePattern(pattern, flags = '') {
    this.#regex = null;
    if (typeof pattern !== 'string' || typeof flags !== 'string') {
      throw new TypeError('Pattern and flags must be strings.');
    }
    if (/[^gimsu]/.test(flags)) throw new SyntaxError('Supported flags are g, i, m, s and u.');
    this.#regex = new RegExp(pattern, flags);
    return new RegExp(this.#regex.source, this.#regex.flags);
  }

  findMatches(text) {
    if (!this.#regex) throw new Error('Compile a pattern first.');
    if (typeof text !== 'string') throw new TypeError('Test text must be a string.');
    const runner = new RegExp(this.#regex.source, this.#regex.flags);
    const matches = [];
    let result;
    while (matches.length < MATCH_LIMIT && (result = runner.exec(text)) !== null) {
      matches.push({
        index: result.index, end: result.index + result[0].length,
        match: result[0], groups: result.slice(1),
      });
      if (!runner.global) break;
      if (result[0].length === 0) {
        runner.lastIndex = advanceIndex(text, runner.lastIndex, runner.unicode);
      }
    }
    return matches;
  }

  // Return text segments for DOM rendering, including markers for empty matches.
  highlightMatches(text, matches) {
    const segments = [];
    let cursor = 0;
    matches.forEach((match, index) => {
      if (match.index > cursor) segments.push({ text: text.slice(cursor, match.index), matchIndex: null });
      segments.push({ text: text.slice(match.index, match.end), matchIndex: index });
      cursor = match.end;
    });
    if (cursor < text.length) segments.push({ text: text.slice(cursor), matchIndex: null });
    return segments;
  }
}

// A fresh worker per run keeps expensive expressions off the UI thread.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => {
    const tester = new RenewableMicrogridRegexTester();
    try {
      tester.compilePattern(data.pattern, data.flags);
      const matches = tester.findMatches(data.text);
      self.postMessage({ matches, segments: tester.highlightMatches(data.text, matches) });
    } catch (error) {
      self.postMessage({ error: error.message });
    }
  };
}

function mountTester() {
  const get = id => document.getElementById(id);
  const pattern = get('pattern');
  const input = get('test-text');
  const flags = [...document.querySelectorAll('.flags input')];
  const status = get('status');
  let worker;
  let timer;
  let debounce;

  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }

  function clearResults() {
    get('highlight').replaceChildren();
    get('groups').replaceChildren();
    get('count').textContent = '';
  }

  function showError(message) {
    clearResults();
    status.classList.add('error');
    status.textContent = message;
    pattern.setAttribute('aria-invalid', 'true');
  }

  function render({ matches, segments }) {
    const output = document.createDocumentFragment();
    for (const segment of segments) {
      if (segment.matchIndex === null) {
        output.append(segment.text);
        continue;
      }
      const mark = document.createElement('mark');
      mark.classList.toggle('alternate', segment.matchIndex % 2 === 1);
      mark.classList.toggle('zero', segment.text.length === 0);
      mark.textContent = segment.text;
      mark.title = 'Match ' + (segment.matchIndex + 1);
      output.append(mark);
    }
    get('highlight').replaceChildren(output);
    const rows = document.createDocumentFragment();
    matches.forEach((match, index) => {
      const row = document.createElement('tr');
      for (const value of [index + 1, match.index, match.match || '(empty)']) {
        row.insertCell().textContent = value;
      }
      const cell = row.insertCell();
      if (!match.groups.length) cell.textContent = 'No capture groups';
      match.groups.forEach((group, groupIndex) => {
        const pill = document.createElement('span');
        pill.className = 'group-pill';
        pill.textContent = `$${groupIndex + 1}: ${group === undefined ? '(unmatched)' : group || '(empty)'}`;
        cell.append(pill);
      });
      rows.append(row);
    });
    get('groups').replaceChildren(rows);
    const count = matches.length;
    get('count').textContent = count + (count === 1 ? ' match' : ' matches');
    status.textContent = count === MATCH_LIMIT ? 'Showing up to ' + MATCH_LIMIT + ' matches.' : count ? 'Pattern matched successfully.' : 'No matches.';
  }

  function run() {
    const selected = flags.filter(flag => flag.checked).map(flag => flag.value).join('');
    get('active-flags').textContent = selected;
    status.classList.remove('error');
    pattern.removeAttribute('aria-invalid');
    stop();
    try {
      // Report syntax errors immediately, before starting the worker.
      new RegExp(pattern.value, selected);
    } catch (error) {
      showError('Invalid pattern: ' + error.message);
      return;
    }
    worker = new Worker(import.meta.url, { type: 'module' });
    worker.onmessage = ({ data }) => {
      stop();
      if (data.error) showError(data.error);
      else render(data);
    };
    worker.onerror = () => {
      stop();
      showError('The regex worker could not run.');
    };
    timer = setTimeout(() => {
      stop();
      showError('Matching exceeded the time limit. Refine the pattern or shorten the test string.');
      pattern.removeAttribute('aria-invalid');
    }, 1000);
    worker.postMessage({ pattern: pattern.value, flags: selected, text: input.value });
  }

  function schedule() {
    stop();
    clearTimeout(debounce);
    clearResults();
    status.classList.remove('error');
    status.textContent = 'Testing pattern…';
    debounce = setTimeout(run, 120);
  }
  for (const field of [pattern, input, ...flags]) field.addEventListener('input', schedule);
  run();
}

if (typeof document !== 'undefined' && document.getElementById('regex-tester')) mountTester();

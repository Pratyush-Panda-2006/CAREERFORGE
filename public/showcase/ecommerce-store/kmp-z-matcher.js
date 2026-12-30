// Indices use JavaScript string offsets (UTF-16 code units). A Symbol cannot
// collide with any input character, including NUL or a literal separator.
const SEPARATOR = Symbol('pattern boundary');

function zValues(sequence, onCompare) {
  const z = new Array(sequence.length).fill(0);
  let boxStart = 0;
  let boxEnd = 0; // Exclusive, so an empty box is [0, 0).
  for (let i = 1; i < sequence.length; i++) {
    if (i < boxEnd) {
      const known = z[i - boxStart];
      const remaining = boxEnd - i;
      if (known < remaining) {
        z[i] = known;
        continue; // The first mismatch is also inside the known box.
      }
      z[i] = remaining;
    }
    while (i + z[i] < sequence.length) {
      const left = z[i];
      const right = i + left;
      const equal = sequence[left] === sequence[right];
      if (equal) {
        z[i]++;
        if (right + 1 > boxEnd) {
          boxStart = i;
          boxEnd = right + 1;
        }
      }
      onCompare?.({ phase: 'Z', i, left, right, equal, value: z[i], boxStart, boxEnd });
      if (!equal) break;
    }
  }
  return z;
}

export class EcommerceStoreLinearMatcher {
  computeLps(pattern, onCompare) {
    const lps = new Array(pattern.length).fill(0);
    let prefix = 0;
    let i = 1;
    while (i < pattern.length) {
      const left = prefix;
      const right = i;
      const equal = pattern[left] === pattern[right];
      if (equal) {
        lps[i++] = ++prefix;
      } else if (prefix > 0) {
        prefix = lps[prefix - 1];
      } else {
        i++;
      }
      onCompare?.({ phase: 'LPS', left, right, equal, next: prefix });
    }
    return lps;
  }

  computeZArray(str) {
    return zValues(str);
  }

  // Both search totals include preprocessing. An empty query has no matches.
  searchKmp(text, pattern, onCompare) {
    let comparisons = 0;
    const lps = this.computeLps(pattern, step => {
      comparisons++;
      onCompare?.(step);
    });
    const matches = [];
    if (!pattern.length) return { matches, lps, comparisons };
    let i = 0;
    let prefix = 0;
    while (i < text.length) {
      const left = prefix;
      const right = i;
      const equal = pattern[left] === text[right];
      comparisons++;
      let match = null;
      if (equal) {
        i++;
        prefix++;
        if (prefix === pattern.length) {
          match = i - prefix;
          matches.push(match);
          prefix = lps[prefix - 1]; // Retain the border for overlapping matches.
        }
      } else if (prefix > 0) {
        prefix = lps[prefix - 1];
      } else {
        i++;
      }
      onCompare?.({ phase: 'Scan', left, right, equal, next: prefix, match });
    }
    return { matches, lps, comparisons };
  }

  searchZ(text, pattern, onCompare) {
    const matches = [];
    let comparisons = 0;
    if (!pattern.length) return { matches, zArray: [], comparisons };
    const offset = pattern.length + 1;
    const sequence = pattern.split('').concat(SEPARATOR, text.split(''));
    const zArray = zValues(sequence, step => {
      comparisons++;
      onCompare?.(step);
    });
    for (let i = offset; i < zArray.length; i++) {
      if (zArray[i] === pattern.length) matches.push(i - offset);
    }
    return { matches, zArray, comparisons };
  }
}

function renderMatches(container, positions, text, pattern, matches) {
  container.replaceChildren();
  positions.replaceChildren();
  // A difference array marks all covered ranges in one pass, including overlaps.
  const changes = new Int32Array(text.length + 1);
  if (matches.length) positions.append('Starts at');
  for (const start of matches) {
    changes[start]++;
    changes[start + pattern.length]--;
    const badge = document.createElement('span');
    badge.className = 'offset';
    badge.textContent = String(start);
    positions.append(badge);
  }
  let from = 0;
  let depth = 0;
  for (let i = 0; i <= text.length; i++) {
    if (!changes[i] && i < text.length) continue;
    const segment = text.slice(from, i);
    if (depth > 0) {
      const mark = document.createElement('mark');
      mark.textContent = segment;
      mark.classList.toggle('overlap', depth > 1);
      container.append(mark);
    } else {
      container.append(segment);
    }
    from = i;
    depth += changes[i];
  }
}

function displayChar(char) {
  if (char === SEPARATOR) return 'SEP';
  if (char === ' ') return '␠';
  if (char === '\n') return '↵';
  if (char === '\t') return '⇥';
  const code = char.charCodeAt(0);
  if (code < 32 || (code >= 0xd800 && code <= 0xdfff)) return 'U+' + code.toString(16).toUpperCase().padStart(4, '0');
  return char;
}

function renderTable(table, sequence, values, name) {
  const body = document.createElement('tbody');
  for (const title of ['Index', 'Char', name]) {
    const row = body.insertRow();
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = title;
    row.append(heading);
    for (let i = 0; i < values.length; i++) {
      const cell = document.createElement(title === 'Index' ? 'th' : 'td');
      if (title === 'Index') cell.scope = 'col';
      cell.textContent = title === 'Index' ? i : title === 'Char' ? displayChar(sequence[i]) : values[i];
      row.append(cell);
    }
  }
  table.replaceChildren(body);
}

function operand(source, index, sequence) {
  const item = document.createElement('span');
  item.className = 'operand';
  const label = document.createElement('small');
  label.textContent = `${source}[${index}]`;
  const value = document.createElement('b');
  value.textContent = displayChar(sequence[index]);
  item.append(label, value);
  return item;
}

function renderStep(card, step, total, text, pattern, combined) {
  const z = step?.phase === 'Z';
  const scan = step?.phase === 'Scan';
  const operands = card.querySelector('.operands');
  const action = card.querySelector('.action');
  if (step) {
    const sign = document.createElement('span');
    sign.className = 'operator';
    sign.textContent = step.equal ? '=' : '≠';
    operands.replaceChildren(
      operand(z ? 'joined' : 'pattern', step.left, z ? combined : pattern),
      sign,
      operand(z ? 'joined' : scan ? 'text' : 'pattern', step.right, z ? combined : scan ? text : pattern),
    );
    if (z) {
      const box = step.boxEnd > 0 ? `Z-box [${step.boxStart}, ${step.boxEnd}).` : 'Z-box empty.';
      action.textContent = `Z[${step.i}] ${step.equal ? 'extends to' : 'stops at'} ${step.value}. ${box}`;
    } else if (scan && step.match !== null) {
      action.textContent = `Match at ${step.match}. Keep a prefix of length ${step.next}.`;
    } else if (step.equal) {
      action.textContent = `${scan ? 'Scan' : 'Build LPS'} · Extend the matching prefix to ${step.next}.`;
    } else if (step.left > 0) {
      action.textContent = `Fall back to LPS[${step.left - 1}] = ${step.next} and retry this character.`;
    } else {
      action.textContent = scan ? 'No common prefix. Advance in the text.' : `Set LPS[${step.right}] to 0 and advance.`;
    }
  } else {
    operands.textContent = total ? 'Complete' : 'No comparisons';
    action.textContent = total ? 'Every comparison for this algorithm has been shown.' : 'This input requires no character comparisons.';
  }

  const table = card.querySelector('table');
  const focus = step && (z ? step.i : scan ? step.left : step.right);
  for (let i = 1; i < table.rows[0].cells.length; i++) {
    const index = i - 1;
    for (const row of table.rows) row.cells[i].classList.toggle('active-cell', index === focus);
    const cell = table.rows[2].cells[i];
    const inBox = z && index >= step.boxStart && index < step.boxEnd;
    cell.classList.toggle('box', Boolean(inBox));
    cell.classList.toggle('box-start', inBox && index === step.boxStart);
    cell.classList.toggle('box-end', inBox && index + 1 === step.boxEnd);
  }
  if (step) {
    const cell = table.rows[0].cells[focus + 1];
    const viewport = table.parentElement;
    const visible = viewport.getBoundingClientRect();
    const rect = cell.getBoundingClientRect();
    const leftEdge = visible.left + table.rows[0].cells[0].offsetWidth;
    if (rect.left < leftEdge) viewport.scrollLeft += rect.left - leftEdge;
    else if (rect.right > visible.right) viewport.scrollLeft += rect.right - visible.right;
  }
}

function mountMatcher(root) {
  const matcher = new EcommerceStoreLinearMatcher();
  const get = id => root.querySelector('#' + id);
  const slider = get('step');
  let traces;
  let combined;
  function navigate(value) {
    const length = Math.max(traces.kmp.length, traces.z.length);
    const current = Math.min(length, Math.max(1, value));
    slider.max = Math.max(1, length);
    slider.value = Math.max(1, current);
    slider.disabled = length <= 1;
    get('previous').disabled = current <= 1;
    get('next').disabled = current >= length;
    get('step-count').textContent = `${current} / ${length}`;
    for (const [id, steps] of Object.entries(traces)) {
      renderStep(get(id), steps[current - 1], steps.length, get('text').value, get('pattern').value, combined);
    }
  }

  function run() {
    const text = get('text').value;
    const pattern = get('pattern').value;
    traces = { kmp: [], z: [] };
    const kmp = matcher.searchKmp(text, pattern, step => traces.kmp.push(step));
    const z = matcher.searchZ(text, pattern, step => traces.z.push(step));
    combined = pattern.split('').concat(SEPARATOR, text.split(''));
    renderMatches(get('highlight'), get('positions'), text, pattern, kmp.matches);
    const count = kmp.matches.length;
    get('count').textContent = pattern ? count + (count === 1 ? ' match' : ' matches') : 'Enter a pattern';
    for (const [id, result] of [['kmp', kmp], ['z', z]]) {
      get(id).querySelector('.total').textContent = result.comparisons + (result.comparisons === 1 ? ' comparison' : ' comparisons');
    }
    renderTable(get('kmp').querySelector('table'), pattern, kmp.lps, 'LPS');
    renderTable(get('z').querySelector('table'), combined, z.zArray, 'Z');
    navigate(1);
  }

  get('text').addEventListener('input', run);
  get('pattern').addEventListener('input', run);
  slider.addEventListener('input', () => navigate(slider.valueAsNumber));
  get('previous').addEventListener('click', () => navigate(slider.valueAsNumber - 1));
  get('next').addEventListener('click', () => navigate(slider.valueAsNumber + 1));
  run();
}

if (typeof document !== 'undefined') {
  const root = document.getElementById('matcher');
  if (root) mountMatcher(root);
}

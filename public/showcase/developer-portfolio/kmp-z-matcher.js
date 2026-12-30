export class DeveloperPortfolioLinearMatcher {
  computeLps(pattern, compare) {
    const lps = Array(pattern.length).fill(0);
    for (let i = 1, prefix = 0; i < pattern.length;) {
      compare?.('LPS', i, prefix);
      if (pattern[i] === pattern[prefix]) {
        lps[i++] = ++prefix;
      } else if (prefix) {
        prefix = lps[prefix - 1];
      } else {
        i++;
      }
    }
    return lps;
  }

  searchKmp(text, pattern, compare, onTable) {
    const matches = [];
    if (!pattern.length) return matches;
    const lps = this.computeLps(pattern, compare);
    for (let i = 0, j = 0; i < text.length;) {
      compare?.('Scan', i, j);
      if (text[i] === pattern[j]) {
        i++;
        if (++j === pattern.length) {
          matches.push(i - j);
          j = lps[j - 1];
        }
      } else if (j) {
        j = lps[j - 1];
      } else {
        i++;
      }
    }
    onTable?.(pattern, lps);
    return matches;
  }

  computeZArray(str, compare) {
    const z = Array(str.length).fill(0);
    // [left, right) is the furthest-reaching prefix match seen so far.
    for (let i = 1, left = 0, right = 0; i < str.length; i++) {
      if (i < right) z[i] = Math.min(right - i, z[i - left]);
      while (i + z[i] < str.length) {
        compare?.('Z', i + z[i], z[i], left, right);
        if (str[i + z[i]] !== str[z[i]]) break;
        z[i]++;
      }
      if (i + z[i] > right) {
        left = i;
        right = i + z[i];
      }
    }
    return z;
  }

  searchZ(text, pattern, compare, onTable) {
    if (!pattern.length) return [];
    const combined = joinInputs(text, pattern);
    const z = this.computeZArray(combined, compare);
    const matches = [];
    for (let i = 0; i < text.length; i++) {
      if (z[pattern.length + 1 + i] === pattern.length) matches.push(i);
    }
    onTable?.(combined, z);
    return matches;
  }
}

// A symbol cannot collide with any UTF-16 code unit in either input.
function joinInputs(text, pattern) {
  return pattern.split('').concat(Symbol(), text.split(''));
}

function mountMatcher() {
  const get = id => document.getElementById(id);
  const matcher = new DeveloperPortfolioLinearMatcher();
  const slider = get('step');
  const show = value => typeof value === 'symbol' ? '◇' :
    value === ' ' ? '␣' : value === '\n' ? '↵' : value;
  let update = () => {};

  function panel(id, symbols, values, steps, matches, text) {
    const root = get(id);
    const find = selector => root.querySelector(selector);
    const table = find('.cells');
    table.replaceChildren();
    const cells = values.map((value, i) => {
      const cell = document.createElement('div');
      for (const label of [i, show(symbols[i]), value]) {
        const span = document.createElement('span');
        span.textContent = label;
        cell.append(span);
      }
      table.append(cell);
      return cell;
    });
    const total = find('.total');
    const positions = find('.positions');
    positions.replaceChildren(matches.length ? 'Starts ' : 'No matches');
    for (const index of matches) {
      const badge = document.createElement('b');
      badge.textContent = index;
      positions.append(badge);
    }

    return step => {
      total.textContent = Math.min(step, steps.length) + ' / ' + steps.length + ' comparisons';
      if (step > steps.length) {
        find('.comparison').textContent = 'Complete';
        for (const cell of cells) cell.className = '';
        return;
      }
      const [phase, i, j, left, right] = steps[step - 1];
      const scanning = phase === 'Scan';
      const a = scanning ? text[i] : symbols[i];
      const b = symbols[j];
      const box = right > left ? ' · box [' + left + ', ' + right + ')' : '';
      find('.comparison').textContent =
        phase + ' · ' + (scanning ? 'text ' : '') + i + ' [' + show(a) + '] ' +
        (a === b ? '=' : '≠') + ' [' + show(b) + '] ' + j + box;
      cells.forEach((cell, k) => {
        cell.className = [
          k === j || (!scanning && k === i) ? 'active' : '',
          k >= left && k < right ? 'box' : '',
          k === left && right > left ? 'start' : '',
          k === right - 1 && right > left ? 'end' : ''
        ].join(' ');
      });
      const focus = cells[scanning ? j : i];
      table.scrollLeft = focus.offsetLeft - table.clientWidth / 2;
    };
  }

  function run() {
    const text = get('text').value;
    const pattern = get('pattern').value;
    // Render the tables produced by the search so preprocessing runs only once.
    function trace(id, search) {
      const steps = [];
      let symbols, values;
      const matches = search.call(matcher, text, pattern, (...args) => steps.push(args),
        (sequence, table) => {
          symbols = sequence;
          values = table;
        });
      return { matches, length: steps.length, draw: panel(id, symbols, values, steps, matches, text) };
    }
    const k = trace('kmp', matcher.searchKmp);
    const z = trace('z', matcher.searchZ);
    const km = k.matches;
    get('summary').textContent = 'Total comparisons · KMP ' + k.length + ' · Z ' + z.length;
    const result = get('result');
    get('match-count').textContent = km.length + (km.length === 1 ? ' match' : ' matches');
    result.replaceChildren();
    let cursor = 0;
    for (let i = 0; i < km.length; i++) {
      const start = km[i];
      if (start > cursor) result.append(text.slice(cursor, start));
      cursor = Math.min(start + pattern.length, km[i + 1] ?? text.length);
      const mark = document.createElement('mark');
      mark.title = 'Match at index ' + start;
      mark.textContent = text.slice(start, cursor);
      result.append(mark);
    }
    result.append(text.slice(cursor));
    slider.max = Math.max(k.length, z.length);
    slider.value = 1;
    update = () => {
      const step = Number(slider.value);
      get('progress').textContent = step + ' / ' + slider.max;
      get('prev').disabled = step === 1;
      get('next').disabled = step === Number(slider.max);
      k.draw(step);
      z.draw(step);
    };
    update();
  }

  get('inputs').onsubmit = event => {
    event.preventDefault();
    run();
  };
  slider.oninput = () => update();
  get('prev').onclick = () => { slider.stepDown(); update(); };
  get('next').onclick = () => { slider.stepUp(); update(); };
  run();
}

if (typeof document !== 'undefined' && document.getElementById('kmp')) mountMatcher();

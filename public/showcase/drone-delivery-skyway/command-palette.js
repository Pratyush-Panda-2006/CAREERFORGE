const isWordStart = (text, index) => index === 0 || /[\s\-_/]/.test(text[index - 1]);

// Higher is better, null means no match. Every query character must appear in order.
function score(query, text) {
  const haystack = text.toLowerCase();
  const exact = haystack.indexOf(query);
  if (exact !== -1) return 1000 - exact + (isWordStart(haystack, exact) ? 100 : 0);
  let total = 0;
  let previous = -1;
  for (const char of query) {
    const index = haystack.indexOf(char, previous + 1);
    if (index === -1) return null;
    total += 10;
    if (index === previous + 1) total += 5;
    if (isWordStart(haystack, index)) total += 8;
    total -= Math.min(index - previous - 1, 5);
    previous = index;
  }
  return total;
}

export class DroneDeliverySkywayCommandPalette {
  constructor() {
    this.actions = new Map();
    this.results = [];
    this.selected = 0;
  }

  registerAction(id, label, category, handler) {
    if (!id || !label || typeof handler !== 'function') {
      throw new TypeError('An action needs an id, a label and a handler function');
    }
    this.actions.set(id, { id, label, category: category || 'General', handler });
  }

  // Returns matches grouped by category, best category first, in display order.
  fuzzySearch(query = '') {
    const needle = String(query).toLowerCase().replace(/\s+/g, ' ').trim();
    const matches = [];
    for (const action of this.actions.values()) {
      const points = needle ? score(needle, action.label) ?? score(needle, `${action.category} ${action.label}`) : 0;
      if (points !== null) matches.push({ action, points });
    }
    matches.sort((a, b) => b.points - a.points);
    const groups = new Map();
    for (const { action } of matches) {
      if (!groups.has(action.category)) groups.set(action.category, []);
      groups.get(action.category).push(action);
    }
    this.results = [...groups.values()].flat();
    this.selected = 0;
    return this.results;
  }

  moveSelection(step) {
    const size = this.results.length;
    if (size) this.selected = (this.selected + step + size) % size;
    return this.selected;
  }

  executeSelected() {
    const action = this.results[this.selected];
    if (!action) return null;
    action.handler(action);
    return action.id;
  }
}

if (typeof document !== 'undefined') {
  const palette = new DroneDeliverySkywayCommandPalette();
  const dialog = document.getElementById('palette');
  const input = document.getElementById('query');
  const results = document.getElementById('results');
  const status = document.getElementById('status');
  const openBtn = document.getElementById('open');

  const say = (message) => () => { if (status) status.textContent = message; };
  palette.registerAction('home', 'Open main showcase overview', 'Navigation', say('Navigating to overview...'));
  palette.registerAction('refresh', 'Reload current telemetry feed', 'Operations', say('Telemetry feed refreshed.'));
  palette.registerAction('export', 'Export system audit log', 'Operations', say('Exporting audit log...'));
  palette.registerAction('settings', 'Configure layout preferences', 'Preferences', say('Preferences updated.'));
  palette.registerAction('help', 'View keyboard shortcuts guide', 'Help', say('Press Ctrl+K to toggle palette.'));

  const highlight = () => {
    if (!results || !input) return;
    results.querySelectorAll('[role="option"]').forEach((option, index) => {
      const active = index === palette.selected;
      option.setAttribute('aria-selected', String(active));
      if (active) {
        input.setAttribute('aria-activedescendant', option.id);
        option.scrollIntoView({ block: 'nearest' });
      }
    });
    if (!palette.results.length) input.removeAttribute('aria-activedescendant');
  };

  const render = () => {
    if (!results || !input) return;
    const actions = palette.fuzzySearch(input.value);
    results.innerHTML = '';
    let lastCategory = null;
    actions.forEach((action, index) => {
      if (action.category !== lastCategory) {
        const cat = document.createElement('li');
        cat.className = 'category';
        cat.textContent = action.category;
        results.appendChild(cat);
        lastCategory = action.category;
      }
      const opt = document.createElement('li');
      opt.id = `action-${action.id}`;
      opt.setAttribute('role', 'option');
      opt.textContent = action.label;
      opt.addEventListener('click', () => {
        palette.selected = index;
        palette.executeSelected();
        if (dialog) dialog.close();
      });
      results.appendChild(opt);
    });
    highlight();
  };

  if (openBtn && dialog && input) {
    openBtn.addEventListener('click', () => {
      dialog.showModal();
      input.value = '';
      render();
      input.focus();
    });

    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (dialog.open) {
          dialog.close();
        } else {
          dialog.showModal();
          input.value = '';
          render();
          input.focus();
        }
      }
    });

    input.addEventListener('input', render);
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        palette.moveSelection(1);
        highlight();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        palette.moveSelection(-1);
        highlight();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        palette.executeSelected();
        dialog.close();
      }
    });
  }
}

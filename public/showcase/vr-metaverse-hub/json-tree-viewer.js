function childPath(parent, key, array) {
  if (array) return parent + '[' + key + ']';
  if (/^[A-Za-z_$][\w$]*$/.test(key)) return parent + '.' + key;
  return parent + '[' + JSON.stringify(key) + ']';
}

/**
 * JSON explorer model with an optional DOM output container.
 * Paths start at $, use numeric array indexes and quote non-identifier keys.
 */
export class VrMetaverseHubJsonTree {
  #nodes = new Map();
  #expanded = new Set();
  #elements = new Map();
  #container;
  #query = '';
  #matches = new Set();

  constructor(container = null) {
    this.#container = container;
  }

  parseAndRender(jsonStr) {
    this.#nodes.clear();
    this.#expanded.clear();
    this.#matches.clear();
    this.#elements.clear();
    this.#query = '';
    this.#container?.replaceChildren();
    let data;
    try {
      if (typeof jsonStr !== 'string') throw new TypeError('Enter JSON text.');
      data = JSON.parse(jsonStr);
    } catch (error) {
      return { valid: false, error: error.message, nodeCount: 0 };
    }
    // Iterative traversal also handles deeply nested JSON without recursive calls.
    const pending = [{ key: '$', path: '$', parent: null, value: data, depth: 0 }];
    while (pending.length) {
      const node = pending.pop();
      node.type = node.value === null ? 'null' : Array.isArray(node.value) ? 'array' : typeof node.value;
      const entries = node.type === 'object' || node.type === 'array' ? Object.entries(node.value) : [];
      node.childCount = entries.length;
      this.#nodes.set(node.path, node);
      if (node.childCount && node.depth < 2) this.#expanded.add(node.path);
      for (let i = entries.length - 1; i >= 0; i--) {
        const [key, value] = entries[i];
        pending.push({
          key, value, parent: node.path, depth: node.depth + 1,
          path: childPath(node.path, key, node.type === 'array'),
        });
      }
    }
    this.#render();
    return { valid: true, error: null, nodeCount: this.#nodes.size };
  }

  toggleNode(path) {
    const node = this.#nodes.get(path);
    if (!node?.childCount) return false;
    if (this.#expanded.has(path)) this.#expanded.delete(path);
    else this.#expanded.add(path);
    this.#updateDisclosure(path);
    return this.#expanded.has(path);
  }

  expandAll() {
    for (const [path, node] of this.#nodes) {
      if (node.childCount) this.#expanded.add(path);
      this.#updateDisclosure(path);
    }
  }

  collapseAll() {
    this.#expanded.clear();
    for (const path of this.#nodes.keys()) this.#updateDisclosure(path);
  }

  filterKeys(query) {
    this.#query = String(query).toLowerCase();
    this.#matches.clear();
    const revealed = new Set();
    for (const node of this.#nodes.values()) {
      if (node.parent !== null && this.#query && node.key.toLowerCase().includes(this.#query)) {
        this.#matches.add(node.path);
        let parent = node.parent;
        while (parent !== null && !revealed.has(parent)) {
          this.#expanded.add(parent);
          revealed.add(parent);
          parent = this.#nodes.get(parent).parent;
        }
      }
    }
    for (const path of this.#nodes.keys()) {
      this.#updateKey(path);
      this.#updateDisclosure(path);
    }
    return [...this.#matches];
  }

  getJsonPath(node) {
    const path = typeof node === 'string' ? node : node?.path ?? node?.closest?.('[data-path]')?.dataset.path;
    if (!this.#nodes.has(path)) throw new TypeError('Choose a node in the current JSON tree.');
    return path;
  }

  #updateDisclosure(path) {
    const elements = this.#elements.get(path);
    if (!elements?.toggle) return;
    const expanded = this.#expanded.has(path);
    elements.toggle.setAttribute('aria-expanded', String(expanded));
    elements.toggle.setAttribute('aria-label', (expanded ? 'Collapse ' : 'Expand ') + path);
    elements.toggle.textContent = expanded ? '▾' : '▸';
    elements.group.hidden = !expanded;
  }

  #updateKey(path) {
    const elements = this.#elements.get(path);
    if (!elements) return;
    const node = this.#nodes.get(path);
    const matched = this.#matches.has(path);
    const arrayIndex = this.#nodes.get(node.parent)?.type === 'array';
    let label = JSON.stringify(node.key);
    if (arrayIndex) label = '[' + node.key + ']';
    if (node.parent === null) label = '$';
    elements.row.classList.toggle('matching', matched);
    elements.key.replaceChildren();
    if (matched) {
      // Keep the key literal visible, including its punctuation and escaping.
      const mark = document.createElement('mark');
      mark.textContent = label;
      elements.key.append(mark);
    } else {
      elements.key.textContent = label;
    }
  }

  #render() {
    if (!this.#container) return;
    const root = document.createElement('ul');
    root.className = 'tree-root';
    for (const [path, node] of this.#nodes) {
      const item = document.createElement('li');
      item.dataset.path = path;
      const row = document.createElement('div');
      row.className = 'tree-row';
      const key = document.createElement('span');
      key.className = 'node-key';
      const value = document.createElement('span');
      value.className = 'node-value type-' + node.type;
      if (node.type === 'array' || node.type === 'object') {
        const unit = node.type === 'array' ? 'item' : 'key';
        const count = node.childCount + ' ' + unit + (node.childCount === 1 ? '' : 's');
        value.textContent = node.type === 'array' ? '[' + count + ']' : '{' + count + '}';
      } else {
        value.textContent = JSON.stringify(node.value);
      }
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'copy-path';
      copy.dataset.action = 'copy';
      copy.textContent = 'Copy path';
      copy.setAttribute('aria-label', 'Copy path ' + path);
      copy.title = path;
      const elements = { row, key, toggle: null, group: null };
      if (node.childCount) {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'disclosure';
        toggle.dataset.action = 'toggle';
        const group = document.createElement('ul');
        group.className = 'tree-children';
        group.id = 'json-children-' + this.#elements.size;
        toggle.setAttribute('aria-controls', group.id);
        elements.toggle = toggle;
        elements.group = group;
        row.append(toggle);
        item.append(row, group);
      } else {
        const spacer = document.createElement('span');
        spacer.className = 'leaf';
        spacer.textContent = '·';
        spacer.setAttribute('aria-hidden', 'true');
        row.append(spacer);
        item.append(row);
      }
      row.append(key, value, copy);
      this.#elements.set(path, elements);
      this.#updateKey(path);
      this.#updateDisclosure(path);
      const parent = node.parent === null ? root : this.#elements.get(node.parent).group;
      parent.append(item);
    }
    this.#container.replaceChildren(root);
  }
}

function mountExplorer() {
  const get = id => document.getElementById(id);
  const output = get('tree-output');
  const tree = new VrMetaverseHubJsonTree(output);
  const input = get('json-input');
  const search = get('key-search');
  const status = get('status');
  const pathField = get('selected-path');
  const controls = [search, get('expand-all'), get('collapse-all')];

  function parse() {
    const result = tree.parseAndRender(input.value);
    for (const control of controls) control.disabled = !result.valid;
    search.value = '';
    get('search-count').textContent = '';
    pathField.value = '';
    status.classList.toggle('error', !result.valid);
    input.setAttribute('aria-invalid', String(!result.valid));
    get('node-count').textContent = result.nodeCount + (result.nodeCount === 1 ? ' node' : ' nodes');
    if (result.valid) {
      status.textContent = 'JSON loaded. Select a copy pill to inspect its path.';
    } else {
      status.textContent = 'Invalid JSON. ' + result.error;
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = 'Fix the input and select Explore JSON.';
      output.append(empty);
    }
  }

  get('json-form').addEventListener('submit', event => {
    event.preventDefault();
    parse();
  });
  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
    status.classList.remove('error');
    status.textContent = 'Input edited. Select Explore JSON to update the tree.';
  });
  search.addEventListener('input', () => {
    const matches = tree.filterKeys(search.value);
    get('search-count').textContent = search.value ? matches.length + (matches.length === 1 ? ' match' : ' matches') : '';
  });
  get('expand-all').addEventListener('click', () => tree.expandAll());
  get('collapse-all').addEventListener('click', () => tree.collapseAll());
  output.addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button || !output.contains(button)) return;
    const path = tree.getJsonPath(button);
    if (button.dataset.action === 'toggle') {
      tree.toggleNode(path);
      return;
    }
    pathField.value = path;
    status.classList.remove('error');
    try {
      await navigator.clipboard.writeText(path);
      status.textContent = 'Copied ' + path;
    } catch {
      pathField.focus();
      pathField.select();
      status.textContent = 'Clipboard unavailable. The path is selected below for manual copying.';
    }
  });
  parse();
}

if (typeof document !== 'undefined' && document.getElementById('json-explorer')) mountExplorer();

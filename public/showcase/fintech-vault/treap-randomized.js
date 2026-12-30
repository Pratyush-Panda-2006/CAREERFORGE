const size = root => root?.size ?? 0;

function validate(value) {
  if (!Number.isFinite(value)) throw new TypeError('Enter a finite number.');
}

// Copy only the search path. A split can be inspected without mutating the index.
function node({ key, priority }, left = null, right = null) {
  return Object.freeze({ key, priority, left, right, size: 1 + size(left) + size(right) });
}

function partition(root, key) {
  if (!root) return [null, null];
  if (root.key <= key) {
    const [left, right] = partition(root.right, key);
    return [node(root, root.left, left), right];
  }
  const [left, right] = partition(root.left, key);
  return [left, node(root, right, root.right)];
}

function join(left, right) {
  if (!left || !right) return left ?? right;
  // Equal priorities favor the smaller key for a deterministic max-heap.
  if (left.priority >= right.priority) {
    return node(left, left.left, join(left.right, right));
  }
  return node(right, join(left, right.left), right.right);
}

function remove(root, key) {
  if (!root) return null;
  if (root.key === key) return join(root.left, root.right);
  if (key < root.key) return node(root, remove(root.left, key), root.right);
  return node(root, root.left, remove(root.right, key));
}

export class FintechVaultTreap {
  root = null;

  get size() {
    return size(this.root);
  }

  insert(key, priority = Math.floor(Math.random() * 1_000_000) / 10_000) {
    validate(key);
    validate(priority);
    let current = this.root;
    while (current) {
      if (current.key === key) return false;
      current = key < current.key ? current.left : current.right;
    }
    const [left, right] = this.split(key);
    this.root = join(join(left, node({ key, priority })), right);
    return true;
  }

  erase(key) {
    validate(key);
    const next = remove(this.root, key);
    if (size(next) === this.size) return false;
    this.root = next;
    return true;
  }

  // Return two roots containing keys <= key and > key respectively.
  split(key) {
    validate(key);
    return partition(this.root, key);
  }

  merge(left, right) {
    let max = left;
    let min = right;
    while (max?.right) max = max.right;
    while (min?.left) min = min.left;
    if (max && min && max.key >= min.key) throw new RangeError('Key ranges must be ordered and disjoint.');
    this.root = join(left, right);
    return this.root;
  }

  kthElement(k, visit) {
    return selectRank(this.root, k, visit);
  }
}

function selectRank(root, k, visit) {
  if (!Number.isInteger(k) || k < 1 || k > size(root)) return null;
  let current = root;
  while (current) {
    const rank = size(current.left) + 1;
    visit?.(current.key, k, rank);
    if (k === rank) return current.key;
    if (k > rank) {
      k -= rank;
      current = current.right;
    } else {
      current = current.left;
    }
  }
}

function mount(form) {
  const get = id => document.getElementById(id);
  const tree = new FintechVaultTreap();
  for (const [key, priority] of [[100, 97], [25, 81], [250, 72], [10, 23], [50, 56], [180, 48], [400, 12]]) {
    tree.insert(key, priority);
  }
  let parts = null;
  let threshold;

  function draw(root, title, highlight) {
    const panel = document.createElement('article');
    const heading = document.createElement('h3');
    heading.textContent = title + ' · ' + size(root) + ' keys';
    const canvas = document.createElement('div');
    canvas.className = 'canvas';
    canvas.style.width = Math.max(120, size(root) * 104) + 'px';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    canvas.append(svg);
    let height = 0;

    // In-order rank sets horizontal position, depth sets vertical position.
    function visit(item, offset, depth, parent) {
      if (!item) return;
      const rank = offset + size(item.left);
      const x = rank * 104 + 52;
      const y = depth * 108 + 44;
      height = Math.max(height, y + 48);
      if (parent) {
        const line = document.createElementNS(svg.namespaceURI, 'line');
        for (const [name, value] of Object.entries({ x1: parent.x, y1: parent.y, x2: x, y2: y })) {
          line.setAttribute(name, value);
        }
        svg.append(line);
      }
      const card = document.createElement('div');
      card.className = item.key === highlight ? 'node selected' : 'node';
      if (parts && item.key === threshold) card.classList.add('boundary');
      card.style.left = x + 'px';
      card.style.top = y + 'px';
      for (const value of [item.key, 'P ' + item.priority, 'size ' + item.size]) {
        const badge = document.createElement('span');
        badge.textContent = value;
        card.append(badge);
      }
      card.title = 'Rate ' + item.key + ' basis points, priority ' + item.priority + ', size ' + item.size;
      canvas.append(card);
      visit(item.left, offset, depth + 1, { x, y });
      visit(item.right, rank + 1, depth + 1, { x, y });
    }
    visit(root, 0, 0);
    if (!root) canvas.append('Empty');
    canvas.style.height = Math.max(height, 48) + 'px';
    panel.append(heading, canvas);
    get('view').append(panel);
  }

  function render(message, highlight) {
    get('status').textContent = message;
    get('steps').replaceChildren();
    get('view').replaceChildren();
    get('merge').disabled = !parts;
    get('edit').disabled = Boolean(parts);
    get('threshold').disabled = Boolean(parts);
    get('split').disabled = Boolean(parts);
    if (parts) {
      draw(parts[0], 'Keys ≤ ' + threshold, highlight);
      draw(parts[1], 'Keys > ' + threshold, highlight);
    } else {
      draw(tree.root, 'Treap', highlight);
    }
    get('view').querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function number(id) {
    const value = get(id).valueAsNumber;
    validate(value);
    return value;
  }

  form.onkeydown = event => {
    if (event.key !== 'Enter' || event.target.tagName !== 'INPUT') return;
    event.preventDefault();
    const action = { rank: 'lookup', threshold: 'split' }[event.target.id] ?? 'insert';
    get(action).click();
  };

  form.onsubmit = event => {
    event.preventDefault();
    try {
      switch (event.submitter?.id) {
        case 'insert': {
          const key = number('key');
          const input = get('priority');
          if (input.validity.badInput) throw new TypeError('Enter a numeric priority or leave it blank.');
          const priority = input.value ? number('priority') : undefined;
          render(tree.insert(key, priority) ? 'Inserted ' + key : 'Key already exists.', key);
          break;
        }
        case 'erase':
          render(tree.erase(number('key')) ? 'Key deleted.' : 'Key not found.');
          break;
        case 'lookup': {
          const k = number('rank');
          const steps = [];
          const leftSize = parts ? size(parts[0]) : 0;
          const right = parts && k > leftSize;
          const root = parts ? parts[right ? 1 : 0] : tree.root;
          const localRank = right ? k - leftSize : k;
          if (parts) {
            const choice = document.createElement('li');
            choice.textContent = right ? 'Skip ' + leftSize + ' keys and search the right partition.' :
              'Search the left partition.';
            steps.push(choice);
          }
          const key = selectRank(root, localRank, (value, target, rank) => {
            const step = document.createElement('li');
            const action = target === rank ? 'Found' : target < rank ? 'Go left' : 'Go right and skip ' + rank;
            step.textContent = 'Key ' + value + ' · local rank ' + rank + ' · seeking ' + target + ' · ' + action;
            steps.push(step);
          });
          if (key === null) {
            render(tree.size ? 'Choose a whole rank from 1 to ' + tree.size : 'The tree is empty.');
          } else {
            render('Rank ' + k + ' → key ' + key, key);
            get('steps').append(...steps);
          }
          break;
        }
        case 'split':
          threshold = number('threshold');
          parts = tree.split(threshold);
          render(size(parts[0]) + ' rates at or below ' + threshold + ' and ' +
            size(parts[1]) + ' above. Merge to resume editing.');
          break;
        case 'merge':
          tree.merge(...parts);
          parts = null;
          render('Merged both partitions.');
          break;
      }
    } catch (error) {
      render(error.message);
    }
  };
  render('Select a rank to highlight its key.');
}

if (typeof document !== 'undefined') {
  const form = document.getElementById('treap');
  if (form) mount(form);
}

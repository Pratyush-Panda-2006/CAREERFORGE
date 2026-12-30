// A missing leaf represents a singleton. Copy only the path to a changed leaf
// so older checkpoints keep their parent pointers and ranks intact.
function write(tree, lo, hi, index, value) {
  if (lo === hi) return value;
  const mid = lo + Math.floor((hi - lo) / 2);
  if (index <= mid) {
    return { left: write(tree?.left, lo, mid, index, value), right: tree?.right };
  }
  return { left: tree?.left, right: write(tree?.right, mid + 1, hi, index, value) };
}

export class DeveloperPortfolioRollbackDsu {
  #size;
  #version;
  #checkpoints = new WeakMap();

  constructor(size) {
    if (!Number.isSafeInteger(size) || size < 0) throw new RangeError('Invalid DSU size');
    this.#size = size;
    this.#version = { tree: null, count: size };
  }

  #read(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#size) {
      throw new RangeError('Node outside the forest');
    }
    let tree = this.#version.tree;
    let lo = 0;
    let hi = this.#size - 1;
    while (tree && lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (index <= mid) {
        tree = tree.left;
        hi = mid;
      } else {
        tree = tree.right;
        lo = mid + 1;
      }
    }
    return tree ?? { parent: index, rank: 0 };
  }

  getRank(index) {
    return this.#read(index).rank;
  }

  getParent(index) {
    return this.#read(index).parent;
  }

  find(x) {
    // Reads never compress paths, so queries cannot alter a saved forest.
    let parent = this.getParent(x);
    while (parent !== x) {
      x = parent;
      parent = this.getParent(x);
    }
    return x;
  }

  union(a, b) {
    let root = this.find(a);
    let child = this.find(b);
    if (root === child) return false;
    const rankA = this.#read(root).rank;
    const rankB = this.#read(child).rank;
    if (rankA < rankB) [root, child] = [child, root];
    const last = this.#size - 1;
    let tree = write(this.#version.tree, 0, last, child, {
      parent: root, rank: Math.min(rankA, rankB)
    });
    if (rankA === rankB) {
      tree = write(tree, 0, last, root, { parent: root, rank: rankA + 1 });
    }
    this.#version = { tree, count: this.#version.count - 1 };
    return true;
  }

  snapshot() {
    const token = Object.freeze({});
    this.#checkpoints.set(token, this.#version);
    return token;
  }

  rollback(checkpoint) {
    const version = this.#checkpoints.get(checkpoint);
    if (!version) throw new RangeError('Unknown checkpoint');
    this.#version = version;
  }

  getComponentCount() {
    return this.#version.count;
  }
}

function mount(form) {
  const get = id => document.getElementById(id);
  const projects = Array.from({ length: 12 }, (_, i) => 'T' + String(i + 1).padStart(2, '0'));
  const nodes = projects.map((_, i) => i);
  const dsu = new DeveloperPortfolioRollbackDsu(nodes.length);
  const stack = [];
  let serial = 0;

  for (const id of ['u', 'v']) {
    for (const node of nodes) get(id).add(new Option(projects[node], node));
  }
  get('v').value = '1';

  function highlightProjects() {
    const selected = new Set([get('u').value, get('v').value]);
    for (const label of get('forest').querySelectorAll('[data-project]')) {
      label.classList.toggle('selected', selected.has(label.dataset.project));
    }
  }
  form.onchange = highlightProjects;

  function render(message) {
    get('message').textContent = message;
    const count = dsu.getComponentCount();
    get('count').textContent = count + (count === 1 ? ' component' : ' components');
    const children = nodes.map(() => []);
    const roots = [];
    for (const node of nodes) {
      const parent = dsu.getParent(node);
      if (parent === node) roots.push(node);
      else children[parent].push(node);
    }

    function branch(node) {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.dataset.project = node;
      label.textContent = projects[node];
      const parent = dsu.getParent(node);
      if (parent === node) {
        const badge = document.createElement('small');
        badge.textContent = 'Rank ' + dsu.getRank(node);
        item.append(badge);
      }
      label.title = parent === node ? 'Leader' : 'Parent ' + projects[parent];
      item.append(label);
      if (children[node].length) {
        const list = document.createElement('ul');
        list.append(...children[node].map(branch));
        item.append(list);
      }
      return item;
    }

    get('forest').replaceChildren(...roots.map(branch));
    highlightProjects();
    get('rollback').disabled = !stack.length;
    const cards = stack.map(({ id, count }, index) => {
      const card = document.createElement('button');
      card.textContent = 'Restore #' + id + ' · ' + count + (count === 1 ? ' component' : ' components');
      card.onclick = () => restore(index);
      return card;
    });
    get('stack').replaceChildren(...cards.reverse());
  }

  function restore(index) {
    const checkpoint = stack[index];
    dsu.rollback(checkpoint.token);
    stack.length = index;
    render('Restored checkpoint #' + checkpoint.id + '.');
  }

  get('check').onclick = () => {
    const u = Number(get('u').value);
    const v = Number(get('v').value);
    const leader = dsu.find(u);
    const pair = projects[u] + ' and ' + projects[v];
    get('message').textContent = leader === dsu.find(v) ?
      pair + ' share leader ' + projects[leader] + '.' : pair + ' belong to separate dependency groups.';
  };

  form.onsubmit = event => {
    event.preventDefault();
    const u = Number(get('u').value);
    const v = Number(get('v').value);
    const a = dsu.find(u);
    const b = dsu.find(v);
    const tied = dsu.getRank(a) === dsu.getRank(b);
    if (!dsu.union(u, v)) {
      render('Already connected. The forest is unchanged.');
      return;
    }
    const leader = dsu.find(u);
    const child = leader === a ? b : a;
    const reason = tied ? 'Equal ranks. Leader ' + projects[leader] + ' advances to rank ' + dsu.getRank(leader) :
      'Leader ' + projects[leader] + ' keeps its higher rank';
    render(reason + '. ' + projects[child] + ' now points to ' + projects[leader] + '.');
  };
  get('save').onclick = () => {
    stack.push({ id: ++serial, count: dsu.getComponentCount(), token: dsu.snapshot() });
    render('Saved checkpoint #' + serial + '.');
  };
  get('rollback').onclick = () => restore(stack.length - 1);
  render('Choose two projects to connect their dependency groups.');
}

if (typeof document !== 'undefined') {
  const form = document.getElementById('union-form');
  if (form) mount(form);
}

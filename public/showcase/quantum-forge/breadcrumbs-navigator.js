// Quantum Forge breadcrumbs: a trail of parent pages plus a stack of recently viewed pages.
// QuantumForgeBreadcrumbNav keeps the state; renderTrail() only needs a list element, so tests can pass a fake one.

const SVG_NS = 'http://www.w3.org/2000/svg';
const HOME_ICON = 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6h-5v6H4a1 1 0 0 1-1-1v-9.5Z';

export class QuantumForgeBreadcrumbNav {
  constructor({ home = { segment: 'Quantum Forge', url: '#/' }, historyLimit = 6, list = null, onChange = () => {} } = {}) {
    this.home = { segment: String(home.segment), url: String(home.url) };
    this.trail = [this.home];
    this.history = [];
    this.historyLimit = Math.max(1, historyLimit);
    this.list = list;
    this.onChange = onChange;
  }

  get current() {
    return this.trail[this.trail.length - 1];
  }

  get depth() {
    return this.trail.length - 1;
  }

  // Adds a level under the current page. A url that is already on the trail jumps back to it
  // instead of adding a loop. Returns false for a blank segment or url, or when nothing changed.
  // { record: false } skips the history stack (used by goTo for the levels it walks through).
  pushRoute(segment, url, { record = true } = {}) {
    const name = typeof segment === 'string' ? segment.trim() : '';
    const href = typeof url === 'string' ? url.trim() : '';
    if (!name || !href) return false;
    const existing = this.trail.findIndex((crumb) => crumb.url === href);
    if (existing === this.trail.length - 1) return false;
    if (existing >= 0) this.trail = this.trail.slice(0, existing + 1);
    else this.trail = [...this.trail, { segment: name, url: href }];
    if (record) this.visit();
    return true;
  }

  // Goes up one level and returns the crumb that was left, or null when already at home.
  popRoute({ record = true } = {}) {
    if (this.trail.length === 1) return null;
    const left = this.trail[this.trail.length - 1];
    this.trail = this.trail.slice(0, -1);
    if (record) this.visit();
    return left;
  }

  // Jumps anywhere in the tree. crumbs is the full path from home down to the target.
  // It pops back to the shared parent, pushes the rest, and only the target lands in the history.
  goTo(crumbs) {
    if (!Array.isArray(crumbs) || !crumbs.length || crumbs[0]?.url !== this.home.url) return false;
    const before = this.current.url;
    let shared = 1;
    while (shared < Math.min(this.trail.length, crumbs.length) && this.trail[shared].url === crumbs[shared].url) shared += 1;
    while (this.trail.length > shared) this.popRoute({ record: false });
    for (const crumb of crumbs.slice(shared)) {
      if (!this.pushRoute(crumb.segment, crumb.url, { record: false })) break;
    }
    if (this.current.url === before) return false;
    this.visit();
    return true;
  }

  // Newest first, each url once, capped at historyLimit.
  visit() {
    const page = this.current;
    this.history = [page, ...this.history.filter((entry) => entry.url !== page.url)].slice(0, this.historyLimit);
    this.onChange(page, this);
  }

  // Draws the trail into an <ol>: home icon link first, chevrons come from CSS,
  // and the last crumb is the active page pill with aria-current="page".
  renderTrail(list = this.list) {
    if (!list) return 0;
    const doc = list.ownerDocument;
    const last = this.trail.length - 1;
    const items = this.trail.map((crumb, index) => {
      const item = doc.createElement('li');
      item.className = 'crumb';
      const link = doc.createElement('a');
      link.href = crumb.url;
      if (index === 0) {
        link.className = 'crumb-home';
        const icon = doc.createElementNS(SVG_NS, 'svg');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('aria-hidden', 'true');
        icon.setAttribute('focusable', 'false');
        const path = doc.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', HOME_ICON);
        icon.append(path);
        const label = doc.createElement('span');
        label.className = 'crumb-home-label';
        label.textContent = crumb.segment;
        link.append(icon, label);
      } else {
        link.textContent = crumb.segment;
      }
      if (index === last) {
        link.setAttribute('aria-current', 'page');
        link.className = `${link.className} crumb-current`.trim();
      }
      item.append(link);
      return item;
    });
    list.replaceChildren(...items);
    return items.length;
  }

  /** Returns the current trail depth and formatted slash summary. */
  getBreadcrumbSummary() {
    const items = Array.isArray(this.trail) ? this.trail : [];
    return {
      depth: items.length,
      summary: items.map((c) => c.segment ?? c.label ?? '').filter(Boolean).join(' / '),
    };
  }
}

// Site map for the demo. Paths double as hash routes, so links, Back and Forward all work.
const PAGES = {
  '/': { title: 'Quantum Forge', summary: 'Start here. Pick a section to explore ready-made circuits, algorithms or single gates.' },
  '/circuits': { title: 'Circuits', summary: 'Ready-made circuits you can rebuild in the circuit designer.' },
  '/circuits/bell-pair': { title: 'Bell pair', summary: 'Two qubits, one Hadamard and one CNOT. Measuring gives 00 or 11, each about half the time.' },
  '/circuits/ghz-state': { title: 'GHZ state', summary: 'The Bell pair stretched to three qubits: one Hadamard and two CNOTs give 000 or 111.' },
  '/circuits/teleportation': { title: 'Quantum teleportation', summary: 'Moves an unknown qubit state onto another qubit using a shared Bell pair and two classical bits.' },
  '/algorithms': { title: 'Algorithms', summary: 'Classic algorithms that show where quantum circuits pull ahead of classical code.' },
  '/algorithms/grover': { title: 'Grover search', summary: 'Finds one marked item among N in about the square root of N oracle calls instead of N.' },
  '/algorithms/grover/oracle': { title: 'Oracle', summary: 'Flips the phase of the marked state and leaves every other state alone.' },
  '/algorithms/grover/diffusion': { title: 'Diffusion operator', summary: 'Reflects every amplitude about the average, which grows the marked state a little each round.' },
  '/algorithms/deutsch-jozsa': { title: 'Deutsch-Jozsa', summary: 'Tells a constant function from a balanced one with a single query.' },
  '/algorithms/qft': { title: 'Quantum Fourier transform', summary: 'The quantum version of the discrete Fourier transform, used inside Shor\'s algorithm and phase estimation.' },
  '/gates': { title: 'Gates', summary: 'The single and two-qubit gates the circuit designer offers.' },
  '/gates/hadamard': { title: 'Hadamard', summary: 'Turns |0⟩ into an equal superposition of |0⟩ and |1⟩. Applying it twice gets you back where you started.' },
  '/gates/pauli-x': { title: 'Pauli-X', summary: 'The quantum NOT gate. It swaps |0⟩ and |1⟩.' },
  '/gates/cnot': { title: 'CNOT', summary: 'Flips the target qubit when the control qubit is |1⟩. After a Hadamard it creates entanglement.' },
};

export function parentPath(path) {
  if (path === '/') return null;
  const cut = path.lastIndexOf('/');
  return cut <= 0 ? '/' : path.slice(0, cut);
}

// '#/algorithms/grover' -> ['/', '/algorithms', '/algorithms/grover']. Unknown paths fall back to home.
export function chainFor(hash, pages = PAGES) {
  let path = String(hash || '').replace(/^#/, '').replace(/\/+$/, '') || '/';
  if (!Object.hasOwn(pages, path)) path = '/';
  const chain = [];
  for (let p = path; p !== null; p = parentPath(p)) chain.unshift(p);
  return chain;
}

function mount() {
  const $ = (id) => document.getElementById(id);
  const title = $('page-title');
  const summary = $('page-summary');
  const depthText = $('page-depth');
  const children = $('children');
  const childrenBlock = $('children-block');
  const recent = $('recent');
  const up = $('up');
  let moveFocus = false;

  const nav = new QuantumForgeBreadcrumbNav({ list: $('trail') });
  const pathOf = (crumb) => crumb.url.replace(/^#/, '');

  function render() {
    const path = pathOf(nav.current);
    const page = PAGES[path];
    nav.renderTrail();
    document.title = `${page.title} | Quantum Forge Breadcrumbs`;
    title.textContent = page.title;
    summary.textContent = page.summary;
    depthText.textContent = nav.depth === 0 ? 'Top level' : `Level ${nav.depth} below the home page`;
    up.disabled = nav.depth === 0;

    const kids = Object.keys(PAGES).filter((p) => parentPath(p) === path);
    childrenBlock.hidden = kids.length === 0;
    children.replaceChildren(...kids.map((p) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${p}`;
      link.textContent = PAGES[p].title;
      item.append(link);
      return item;
    }));

    // The page being viewed is already in the trail, so the stack lists the others.
    const others = nav.history.filter((entry) => entry.url !== nav.current.url);
    recent.replaceChildren(...(others.length ? others.map((entry) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = entry.url;
      link.textContent = entry.segment;
      item.append(link);
      return item;
    }) : [Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Nothing yet. Pages you open show up here.' })]));

    if (moveFocus) title.focus();
    moveFocus = false;
  }

  const syncTo = (hash) => nav.goTo(chainFor(hash).map((p) => ({ segment: PAGES[p].title, url: `#${p}` })));

  window.addEventListener('hashchange', () => {
    moveFocus = true;
    syncTo(location.hash);
    render();
  });

  const goUp = () => {
    if (nav.depth === 0) return;
    nav.popRoute();
    moveFocus = true;
    location.hash = nav.current.url;
    render();
  };
  up.addEventListener('click', goUp);
  document.addEventListener('keydown', (event) => {
    if (event.altKey && event.key === 'ArrowUp') {
      event.preventDefault();
      goUp();
    }
  });
  $('clear-history').addEventListener('click', () => {
    nav.history = [nav.current];
    render();
  });

  // The first page counts as viewed too, even when it is the home page.
  if (!syncTo(location.hash)) nav.visit();
  render();
}

if (typeof document !== 'undefined') mount();

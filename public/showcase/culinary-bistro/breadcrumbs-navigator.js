// Breadcrumb trail and recent views for Lumière Bistro. The class keeps the route
// stack and the history stack. It only touches the page inside renderTrail, and only
// when it is handed a list element, so the logic can be tested on its own.

const slug = (text) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const copy = (crumb) => ({ segment: crumb.segment, url: crumb.url });

export class CulinaryBistroBreadcrumbNav {
  constructor({ rootLabel = 'Lumière', rootUrl = '#/', historyLimit = 5 } = {}) {
    this.trail = [{ segment: rootLabel, url: rootUrl }];
    // Pages you have left, most recent first. The page you are on is never in here.
    this.history = [];
    this.historyLimit = Math.max(1, Math.floor(Number(historyLimit)) || 5);
  }

  get depth() {
    return this.trail.length - 1;
  }

  get current() {
    return copy(this.trail[this.trail.length - 1]);
  }

  // Adds a child page under the current one. Without a url, one is built from the
  // parent's url and the segment. A url that is already in the trail jumps back to
  // that crumb instead of adding a loop, and the page you are on is left alone.
  pushRoute(segment, url) {
    const label = String(segment ?? '').trim();
    if (!label) throw new TypeError('A route needs a non-empty segment label.');
    const parent = this.trail[this.trail.length - 1];
    const href = String(url ?? '').trim() || `${parent.url.replace(/\/$/, '')}/${slug(label)}`;
    const existing = this.trail.findIndex((crumb) => crumb.url === href);
    if (existing !== -1) {
      this.goTo(existing);
      return this.current;
    }

    this.leave();
    this.trail.push({ segment: label, url: href });
    this.settle();
    return this.current;
  }

  // Steps up one level. The root crumb always stays, so this returns null there.
  popRoute() {
    if (this.trail.length <= 1) return null;
    this.leave();
    const removed = this.trail.pop();
    this.settle();
    return copy(removed);
  }

  // Jumps back to an ancestor (0 is the root). Returns the crumbs that were dropped.
  goTo(depth) {
    if (!Number.isInteger(depth) || depth < 0 || depth >= this.depth) return [];
    this.leave();
    const removed = this.trail.splice(depth + 1);
    this.settle();
    return removed.map(copy);
  }

  // Reopens a page from the history stack with the full trail it had then.
  restore(index) {
    const entry = this.history[index];
    if (!entry) return null;
    this.leave();
    this.trail = entry.path.map(copy);
    this.settle();
    return this.current;
  }

  clearHistory() {
    this.history = [];
  }

  getTrail() {
    return this.trail.map(copy);
  }

  getHistory() {
    return this.history.map((entry) => ({ ...copy(entry), depth: entry.path.length - 1 }));
  }

  // Returns one entry per crumb. When given an <ol>, it also fills it with links, the
  // last one marked aria-current="page". Labels go in as text, never as HTML.
  renderTrail(list) {
    const last = this.trail.length - 1;
    const crumbs = this.trail.map((crumb, depth) => ({ ...copy(crumb), depth, current: depth === last }));
    if (!list) return crumbs;

    const doc = list.ownerDocument;
    list.replaceChildren(...crumbs.map((crumb) => {
      const item = doc.createElement('li');
      item.className = 'crumb';
      const link = doc.createElement('a');
      link.className = crumb.depth === 0 ? 'crumb-link crumb-home' : 'crumb-link';
      link.setAttribute('href', crumb.url);
      link.setAttribute('data-depth', String(crumb.depth));
      if (crumb.current) link.setAttribute('aria-current', 'page');
      link.textContent = crumb.segment;
      item.append(link);
      return item;
    }));
    return crumbs;
  }

  leave() {
    const here = this.trail[this.trail.length - 1];
    const entry = { ...copy(here), path: this.trail.map(copy) };
    this.history = [entry, ...this.history.filter((e) => e.url !== here.url)];
  }

  settle() {
    const { url } = this.trail[this.trail.length - 1];
    this.history = this.history.filter((e) => e.url !== url).slice(0, this.historyLimit);
  }
}

// Bistro sections used by the demo page. Each child url extends its parent's.
export const BISTRO_MAP = {
  label: 'Lumière',
  title: 'Lumière Bistro',
  text: 'Seasonal farm-to-table cooking from Chef Gabriel Laurent. Pick a section to go one level deeper.',
  children: [
    {
      key: 'menu', label: 'Menu', text: 'Everything coming out of the kitchen tonight.',
      children: [
        {
          key: 'highlights', label: "Tonight's highlights", text: 'The two plates guests ask about most.',
          children: [
            { key: 'wagyu', label: 'Seared Wagyu Ribeye', text: 'Truffled potato purée, wild chanterelles and an aged Bordeaux reduction.' },
            { key: 'bisque', label: 'Brittany Lobster Bisque', text: 'Cognac flambéed lobster foam, saffron tuile and micro tarragon. Contains shellfish.' },
          ],
        },
        {
          key: 'tasting', label: 'Chef tasting journey', text: 'Seven courses, from savory openers to cheese and dessert.',
          children: [
            { key: 'savory', label: 'Savory courses', text: 'Courses one to five, built around wild-foraged harvests.' },
            { key: 'sweet', label: 'Cheese and dessert', text: 'Courses six and seven, with a dessert wine on request.' },
          ],
        },
      ],
    },
    {
      key: 'bar', label: 'Bar and cellar', text: 'Cocktails from the mixology lab and the wine list.',
      children: [
        { key: 'mixology', label: 'Mixology lab', text: 'Pick a spirit base and build a cocktail with the bartender.' },
        {
          key: 'cellar', label: 'Wine cellar', text: 'French bottles grouped by region.',
          children: [
            { key: 'bordeaux', label: 'Bordeaux', text: 'Structured reds that sit well next to the ribeye.' },
            { key: 'burgundy', label: 'Burgundy', text: 'Pinot noir and chardonnay for lighter plates.' },
          ],
        },
      ],
    },
    {
      key: 'visit', label: 'Visit', text: 'Plan a visit to the bistro.',
      children: [
        { key: 'reservations', label: 'Reservations', text: 'Book a table or the chef counter.' },
        { key: 'gift-cards', label: 'Gift cards', text: 'Digital gift cards with a custom balance.' },
      ],
    },
  ],
};

// Finds the map node for a url like "#/menu/highlights", plus the chain of nodes on the way.
export function resolvePath(map, url) {
  const keys = String(url || '').replace(/^#?\/?/, '').split('/').filter(Boolean);
  const chain = [map];
  for (const key of keys) {
    const next = (chain[chain.length - 1].children || []).find((child) => child.key === key);
    if (!next) return null;
    chain.push(next);
  }
  return chain;
}

export function mountBreadcrumbNav(doc, nav, map = BISTRO_MAP) {
  const list = doc.getElementById('trail');
  const title = doc.getElementById('page-title');
  const text = doc.getElementById('page-text');
  const level = doc.getElementById('page-level');
  const children = doc.getElementById('children');
  const childrenBlock = doc.getElementById('children-block');
  const leafNote = doc.getElementById('leaf-note');
  const up = doc.getElementById('up');
  const recent = doc.getElementById('recent');
  const recentEmpty = doc.getElementById('recent-empty');
  const clear = doc.getElementById('clear-recent');
  const recentTitle = doc.getElementById('recent-title');

  const nodeFor = (url) => {
    const chain = resolvePath(map, url);
    return chain ? chain[chain.length - 1] : map;
  };

  function renderPage() {
    const { url } = nav.current;
    const node = nodeFor(url);
    title.textContent = node.title || node.label;
    text.textContent = node.text;
    level.textContent = nav.depth === 0 ? 'Top level' : `Level ${nav.depth}`;

    const kids = node.children || [];
    children.replaceChildren(...kids.map((child) => {
      const item = doc.createElement('li');
      const link = doc.createElement('a');
      link.className = 'child-link';
      link.setAttribute('href', `${url.replace(/\/$/, '')}/${child.key}`);
      link.dataset.label = child.label;
      link.textContent = child.label;
      item.append(link);
      return item;
    }));
    childrenBlock.hidden = kids.length === 0;
    leafNote.hidden = kids.length > 0;
    up.disabled = nav.depth === 0;
  }

  function renderRecent() {
    const entries = nav.getHistory();
    recent.replaceChildren(...entries.map((entry, index) => {
      const item = doc.createElement('li');
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'recent-item';
      button.dataset.index = String(index);
      const name = doc.createElement('span');
      name.textContent = entry.segment;
      const depth = doc.createElement('span');
      depth.className = 'recent-depth';
      depth.textContent = entry.depth === 0 ? 'top level' : `level ${entry.depth}`;
      button.append(name, ' ', depth);
      item.append(button);
      return item;
    }));
    recentEmpty.hidden = entries.length > 0;
    clear.hidden = entries.length === 0;
  }

  function update({ focus = true } = {}) {
    nav.renderTrail(list);
    renderPage();
    renderRecent();
    try {
      globalThis.history?.replaceState(null, '', nav.current.url);
    } catch {
      // Some sandboxed frames block history changes. The trail still works.
    }
    // Move focus to the new page heading so keyboard and screen reader users land on it.
    if (focus) title.focus();
  }

  list.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-depth]');
    if (!link) return;
    event.preventDefault();
    if (link.getAttribute('aria-current') === 'page') return;
    nav.goTo(Number(link.dataset.depth));
    update();
  });

  children.addEventListener('click', (event) => {
    const link = event.target.closest('a.child-link');
    if (!link) return;
    event.preventDefault();
    nav.pushRoute(link.dataset.label, link.getAttribute('href'));
    update();
  });

  up.addEventListener('click', () => {
    nav.popRoute();
    update();
  });

  recent.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-index]');
    if (!button) return;
    nav.restore(Number(button.dataset.index));
    update();
  });

  clear.addEventListener('click', () => {
    nav.clearHistory();
    renderRecent();
    // The Clear button hides itself, so park focus on the section heading.
    recentTitle.focus();
  });

  // Open straight on a section when the page is loaded with one in the address.
  const chain = resolvePath(map, globalThis.location?.hash);
  if (chain) {
    chain.slice(1).reduce((url, node) => {
      const next = `${url.replace(/\/$/, '')}/${node.key}`;
      nav.pushRoute(node.label, next);
      return next;
    }, nav.current.url);
    nav.clearHistory();
  }
  update({ focus: false });
  return { update };
}

if (typeof document !== 'undefined') {
  mountBreadcrumbNav(document, new CulinaryBistroBreadcrumbNav({ rootLabel: BISTRO_MAP.label }));
}

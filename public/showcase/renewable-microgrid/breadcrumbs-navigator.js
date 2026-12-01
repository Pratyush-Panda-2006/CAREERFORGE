/**
 * SOLIS-GRID - breadcrumb trail and recent views for the microgrid asset tree
 * The class only keeps state (trail + history). renderTrail() turns the trail into
 * <li> items for a <nav aria-label="Breadcrumb"><ol>, with aria-current on the last one.
 */

export class RenewableMicrogridBreadcrumbNav {
  constructor(options = {}) {
    this.home = { segment: 'Grid overview', url: '#/', ...(options.home || {}) };
    this.historyLimit = options.historyLimit ?? 6;
    this.onChange = options.onChange || (() => {});
    this.trail = [{ ...this.home }];
    this.history = [];
  }

  get current() {
    return this.trail[this.trail.length - 1];
  }

  get depth() {
    return this.trail.length - 1;
  }

  // Adds a level under the current page. A url that is already on the trail
  // jumps back to that crumb instead of adding it twice.
  pushRoute(segment, url) {
    const name = typeof segment === 'string' ? segment.trim() : '';
    if (!name || typeof url !== 'string' || !url.trim()) {
      throw new TypeError('pushRoute needs a segment name and a url.');
    }
    if (url === this.current.url) return this.current;
    const existing = this.trail.findIndex((crumb) => crumb.url === url);
    this.trail = existing >= 0 ? this.trail.slice(0, existing + 1) : [...this.trail, { segment: name, url }];
    this.visit(existing >= 0 ? 'jump' : 'push');
    return this.current;
  }

  // Goes up one level. Returns the crumb that was left, or null on the home page.
  popRoute() {
    if (this.trail.length === 1) return null;
    const left = this.current;
    this.trail = this.trail.slice(0, -1);
    this.visit('pop');
    return left;
  }

  // Puts back a whole trail, used by the recent views list.
  restoreTrail(trail) {
    if (!Array.isArray(trail) || !trail.length || trail[0].url !== this.home.url) return false;
    this.trail = trail.map(({ segment, url }) => ({ segment, url }));
    this.visit('restore');
    return true;
  }

  clearHistory() {
    this.history = [];
  }

  // Newest visit first, one entry per page, each with the trail that led to it.
  visit(action) {
    const page = this.current;
    const entry = { segment: page.segment, url: page.url, trail: this.trail.map((c) => ({ ...c })) };
    this.history = [entry, ...this.history.filter((h) => h.url !== page.url)].slice(0, this.historyLimit);
    this.onChange({ action, current: page, trail: this.trail });
  }

  // Builds the crumbs into `list` (an <ol>) when given and always returns the plain model.
  renderTrail(list) {
    const last = this.trail.length - 1;
    const model = this.trail.map((crumb, index) => ({
      ...crumb,
      index,
      isHome: index === 0,
      isCurrent: index === last,
    }));
    if (!list) return model;

    const doc = list.ownerDocument;
    list.replaceChildren(...model.map((crumb) => {
      const item = doc.createElement('li');
      item.className = 'bc-item';
      const el = doc.createElement(crumb.isCurrent ? 'span' : 'a');
      el.className = crumb.isCurrent ? 'bc-current' : 'bc-link';
      if (crumb.isCurrent) {
        el.setAttribute('aria-current', 'page');
      } else {
        el.setAttribute('href', crumb.url);
        el.addEventListener('click', (event) => {
          event.preventDefault();
          this.pushRoute(crumb.segment, crumb.url);
        });
      }
      if (crumb.isHome) {
        el.classList.add('bc-home');
        el.append(homeIcon(doc));
      }
      const label = doc.createElement('span');
      label.textContent = crumb.segment;
      el.append(label);
      item.append(el);
      return item;
    }));
    return model;
  }
}

function homeIcon(doc) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = doc.createElementNS(ns, 'path');
  path.setAttribute('d', 'M3 11.5 12 4l9 7.5M5.5 9.5V20h5v-5h3v5h5V9.5');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

// Asset tree for the demo page. Urls are built from the ids: #/storage/battery-bank-1
export const ASSET_TREE = {
  id: '',
  name: 'Grid overview',
  info: 'Every generation, storage and distribution asset on the microgrid.',
  children: [
    {
      id: 'generation',
      name: 'Generation',
      info: 'Renewable sources feeding the shared bus.',
      children: [
        {
          id: 'solar-array-a',
          name: 'Solar array A',
          info: 'Rooftop PV strings across the depot roofs.',
          children: [
            { id: 'inverter-a1', name: 'Inverter A1', info: 'Turns the array DC output into grid AC.' },
            { id: 'string-monitor', name: 'String monitor', info: 'Watches current on each PV string to catch shading or faults.' },
          ],
        },
        {
          id: 'wind-turbine-2',
          name: 'Wind turbine 2',
          info: 'Small turbine on the ridge line.',
          children: [
            { id: 'pitch-control', name: 'Pitch control', info: 'Turns the blades to cap power in high wind.' },
            { id: 'yaw-drive', name: 'Yaw drive', info: 'Keeps the rotor facing into the wind.' },
          ],
        },
      ],
    },
    {
      id: 'storage',
      name: 'Storage',
      info: 'Batteries that soak up surplus and cover shortfalls.',
      children: [
        {
          id: 'battery-bank-1',
          name: 'Battery bank 1',
          info: 'Main lithium bank next to the substation.',
          children: [
            { id: 'cell-modules', name: 'Cell modules', info: 'Racks of cells with their own voltage balancing.' },
            { id: 'thermal-loop', name: 'Thermal loop', info: 'Coolant loop that keeps the cells in range.' },
          ],
        },
        { id: 'battery-bank-2', name: 'Battery bank 2', info: 'Smaller backup bank for the critical loads.' },
      ],
    },
    {
      id: 'distribution',
      name: 'Distribution',
      info: 'Feeders that carry power out to the city blocks.',
      children: [
        {
          id: 'feeder-north',
          name: 'Feeder North',
          info: 'Serves the housing blocks north of the river.',
          children: [{ id: 'substation-n1', name: 'Substation N1', info: 'Steps the feeder down to street voltage.' }],
        },
        { id: 'feeder-south', name: 'Feeder South', info: 'Serves the market and the hospital.' },
      ],
    },
  ],
};

export const childUrl = (url, id) => `${url}${url.endsWith('/') ? '' : '/'}${id}`;

// Maps every url to its node and the trail that leads to it,
// e.g. '#/storage' -> { node, trail: [{ segment: 'Grid overview', url: '#/' }, { segment: 'Storage', url: '#/storage' }] }.
export function indexTree(tree) {
  const index = new Map();
  const walk = (node, trail, url) => {
    const here = [...trail, { segment: node.name, url }];
    index.set(url, { node, trail: here });
    (node.children || []).forEach((child) => walk(child, here, childUrl(url, child.id)));
  };
  walk(tree, [], '#/');
  return index;
}

function mount(root) {
  const $ = (sel) => root.querySelector(sel);
  const index = indexTree(ASSET_TREE);
  const list = $('#bc-trail');
  const title = $('#bc-title');
  const childList = $('#bc-children');
  const recent = $('#bc-recent');
  const upBtn = $('#bc-up');
  let moveFocus = false;

  const nav = new RenewableMicrogridBreadcrumbNav({
    home: { segment: ASSET_TREE.name, url: '#/' },
    onChange: () => render(),
  });

  function render() {
    const { url } = nav.current;
    const { node } = index.get(url);
    nav.renderTrail(list);
    title.textContent = node.name;
    $('#bc-info').textContent = node.info;
    $('#bc-depth').textContent = nav.depth === 0 ? 'Top level' : `Level ${nav.depth} of 3`;
    upBtn.disabled = nav.depth === 0;

    const kids = node.children || [];
    $('#bc-no-children').hidden = kids.length > 0;
    $('#bc-children-label').hidden = kids.length === 0;
    childList.replaceChildren(...kids.map((child) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bc-child';
      btn.textContent = child.name;
      btn.addEventListener('click', () => { moveFocus = true; nav.pushRoute(child.name, childUrl(url, child.id)); });
      li.append(btn);
      return li;
    }));

    $('#bc-recent-empty').hidden = nav.history.length > 0;
    recent.replaceChildren(...nav.history.map((entry) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bc-recent-btn';
      const name = document.createElement('span');
      name.textContent = entry.segment;
      const path = document.createElement('span');
      path.className = 'bc-recent-path';
      path.textContent = entry.trail.slice(0, -1).map((c) => c.segment).join(' / ') || 'Home';
      btn.append(name, path);
      if (entry.url === url) btn.setAttribute('aria-current', 'page');
      btn.addEventListener('click', () => { moveFocus = true; nav.restoreTrail(entry.trail); });
      li.append(btn);
      return li;
    }));

    if (window.location.hash !== url) history.replaceState(null, '', url);
    // The button that was used may be gone now, so focus goes to the new page title.
    if (moveFocus) title.focus();
    moveFocus = false;
  }

  // Crumb links get their click handler from renderTrail. This capture listener runs
  // before it, so focus also moves to the title after a crumb click.
  list.addEventListener('click', (event) => { if (event.target.closest('a')) moveFocus = true; }, true);
  upBtn.addEventListener('click', () => { moveFocus = true; nav.popRoute(); });
  $('#bc-clear').addEventListener('click', () => {
    nav.clearHistory();
    render();
  });

  // Open at the asset named in the url hash (deep link or a hand-edited url).
  const openFromHash = () => {
    const entry = index.get(window.location.hash);
    if (entry && entry.trail.at(-1).url !== nav.current.url) {
      nav.restoreTrail(entry.trail);
      return true;
    }
    // Unknown asset in the url: stay put and show the real location again.
    if (!entry) history.replaceState(null, '', nav.current.url);
    return false;
  };
  window.addEventListener('hashchange', openFromHash);
  if (!openFromHash()) render();
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-breadcrumbs]');
  if (root) mount(root);
}

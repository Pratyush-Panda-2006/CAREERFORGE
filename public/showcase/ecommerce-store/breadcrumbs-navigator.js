// Category breadcrumbs and a "recently browsed" stack for Nexus Store. The class keeps
// the route stack and history with no page code, except renderTrail, which fills a list
// element when one is passed in. Long trails can fold their middle crumbs on small screens.

const toSlug = (text) => text.toLowerCase().replace(/["']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const clone = ({ segment, url }) => ({ segment, url });

export class EcommerceStoreBreadcrumbNav {
  constructor({ rootLabel = 'Nexus Store', rootUrl = '#/', historyLimit = 6 } = {}) {
    this.routes = [{ segment: rootLabel, url: rootUrl }];
    this.recent = [];
    this.historyLimit = Math.max(1, Math.floor(Number(historyLimit)) || 6);
    this.expanded = false;
  }

  get depth() {
    return this.routes.length - 1;
  }

  get current() {
    return clone(this.routes[this.depth]);
  }

  // Goes one level deeper. With no url, the parent's url plus a slug of the segment is used.
  // A url that is already in the trail moves back to it, so the trail never loops.
  pushRoute(segment, url) {
    const label = typeof segment === 'string' ? segment.trim() : '';
    if (!label) throw new TypeError('pushRoute needs a non-empty segment label.');
    const href = (typeof url === 'string' && url.trim()) || `${this.routes[this.depth].url.replace(/\/$/, '')}/${toSlug(label)}`;
    const at = this.routes.findIndex((route) => route.url === href);
    if (at !== -1) {
      this.jumpTo(at);
      return this.current;
    }
    this.move(() => this.routes.push({ segment: label, url: href }));
    return this.current;
  }

  // Goes up one level and returns the route that was left, or null at the store root.
  popRoute() {
    if (this.depth === 0) return null;
    let left = null;
    this.move(() => { left = this.routes.pop(); });
    return clone(left);
  }

  // Moves back to the crumb at `depth`. Anything that is not an earlier crumb is ignored.
  jumpTo(depth) {
    if (!Number.isInteger(depth) || depth < 0 || depth >= this.depth) return false;
    this.move(() => this.routes.splice(depth + 1));
    return true;
  }

  // Reopens an entry from the recently browsed list with the trail it had.
  reopen(index) {
    const entry = this.recent[index];
    if (!entry) return false;
    this.move(() => { this.routes = entry.trail.map(clone); });
    return true;
  }

  getTrail() {
    return this.routes.map(clone);
  }

  getHistory() {
    return this.recent.map((entry) => ({ ...clone(entry), parent: entry.trail.length > 1 ? entry.trail[entry.trail.length - 2].segment : null }));
  }

  clearHistory() {
    this.recent = [];
  }

  // What to draw: the root, an ellipsis standing in for the middle crumbs, and the last
  // few crumbs, when the trail is longer than maxVisible and has not been expanded.
  getVisibleCrumbs(maxVisible = Infinity) {
    const crumbs = this.routes.map((route, depth) => ({ type: 'crumb', ...clone(route), depth, current: depth === this.depth }));
    const limit = Math.max(2, Math.floor(maxVisible) || 2);
    if (this.expanded || crumbs.length <= limit) return crumbs;
    const tail = crumbs.slice(crumbs.length - (limit - 1));
    const hidden = crumbs.slice(1, crumbs.length - (limit - 1));
    return [crumbs[0], { type: 'ellipsis', hidden }, ...tail];
  }

  // Fills an <ol> with the trail and returns what was drawn. The last crumb gets
  // aria-current="page". Labels are set as text so nothing in them is parsed as HTML.
  renderTrail(list, { maxVisible = Infinity } = {}) {
    const items = this.getVisibleCrumbs(maxVisible);
    if (!list) return items;

    const doc = list.ownerDocument;
    list.replaceChildren(...items.map((item) => {
      const li = doc.createElement('li');
      if (item.type === 'ellipsis') {
        li.className = 'crumb crumb-more';
        const more = doc.createElement('button');
        more.setAttribute('type', 'button');
        more.className = 'crumb-ellipsis';
        more.setAttribute('aria-expanded', 'false');
        more.setAttribute('aria-label', `Show ${item.hidden.length} hidden ${item.hidden.length === 1 ? 'level' : 'levels'}: ${item.hidden.map((c) => c.segment).join(', ')}`);
        more.textContent = '…';
        li.append(more);
        return li;
      }
      li.className = 'crumb';
      const link = doc.createElement('a');
      link.className = item.depth === 0 ? 'crumb-link crumb-home' : 'crumb-link';
      link.setAttribute('href', item.url);
      link.setAttribute('data-depth', String(item.depth));
      if (item.current) link.setAttribute('aria-current', 'page');
      link.textContent = item.segment;
      li.append(link);
      return li;
    }));
    return items;
  }

  // Runs one change to the trail and keeps the recently browsed stack in order: the page
  // being left goes on top, the page arrived at is taken out, and the list is capped.
  move(change) {
    const leaving = this.routes[this.depth];
    const snapshot = { ...clone(leaving), trail: this.routes.map(clone) };
    change();
    this.expanded = false;
    const arrived = this.routes[this.depth].url;
    this.recent = [snapshot, ...this.recent.filter((entry) => entry.url !== leaving.url)]
      .filter((entry) => entry.url !== arrived)
      .slice(0, this.historyLimit);
  }
}

// Store catalog used by the demo page. Products and prices come from the Nexus Store
// home page.
export const STORE_CATALOG = {
  label: 'Nexus Store',
  blurb: 'Developer and creator gear. Pick a department to drill down.',
  children: [
    {
      key: 'keyboards', label: 'Keyboards', blurb: 'Mechanical, low-profile and ergonomic boards.',
      children: [
        {
          key: 'mechanical', label: 'Mechanical', blurb: 'Full-travel switches and custom builds.',
          children: [
            { key: 'cyberdeck-pro', label: 'CyberDeck Pro Mechanical', price: 249, blurb: 'Wireless split ergonomic keyboard with hot-swappable switches and an RGB OLED matrix.' },
            { key: 'ergo-alice', label: 'Keychronix Ergo Alice Custom', price: 289, blurb: 'Alice layout with a rotary media knob, brass counterweight and gasket mount.' },
          ],
        },
        {
          key: 'low-profile', label: 'Low-profile', blurb: 'Thin boards that sit flat on the desk.',
          children: [
            { key: 'nexus-neo-65', label: 'Nexus Neo 65% Low-Profile', price: 149, blurb: 'Low-profile optical switches in a CNC aluminum chassis.' },
          ],
        },
      ],
    },
    {
      key: 'audio', label: 'Audio', blurb: 'Headphones, monitors and microphones.',
      children: [
        {
          key: 'headphones', label: 'Headphones', blurb: 'Noise cancelling and studio listening.',
          children: [
            { key: 'acoustic-pulse', label: 'Acoustic Pulse ANC Headset', price: 199, blurb: 'Active noise cancelling with low latency spatial audio.' },
          ],
        },
        {
          key: 'studio', label: 'Studio', blurb: 'Gear for recording and mixing.',
          children: [
            { key: 'vortex-monitors', label: 'Vortex Reference Studio Monitors', price: 349, blurb: 'Bi-amplified reference speakers with DSP room correction.' },
            { key: 'hyperstream-mic', label: 'HyperStream Studio Mic & Arm', price: 179, blurb: '24-bit 192kHz condenser mic with a metal boom arm.' },
          ],
        },
      ],
    },
    {
      key: 'displays', label: 'Displays', blurb: 'OLED and ultrawide monitors.',
      children: [
        { key: 'horizon-32', label: 'Horizon 32" Curved OLED', price: 899, blurb: '240Hz 4K QD-OLED panel tuned for colour accuracy.' },
        { key: 'apex-49', label: 'Apex UltraWide 49" 240Hz', price: 1199, blurb: 'Super ultrawide 32:9 curved monitor with a built-in KVM switch.' },
      ],
    },
  ],
};

// Walks the catalog along a url such as "#/audio/studio". Returns the nodes passed on the
// way (root first), or null if a key does not exist.
export function findCatalogPath(catalog, url) {
  const keys = String(url ?? '').replace(/^#?\/?/, '').split('/').filter(Boolean);
  const path = [catalog];
  for (const key of keys) {
    const child = path[path.length - 1].children?.find((node) => node.key === key);
    if (!child) return null;
    path.push(child);
  }
  return path;
}

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function mountStoreBreadcrumbs(doc, nav, catalog = STORE_CATALOG) {
  const $ = (id) => doc.getElementById(id);
  const list = $('trail');
  const heading = $('view-title');
  const blurb = $('view-blurb');
  const price = $('view-price');
  const count = $('view-count');
  const grid = $('children');
  const upBtn = $('up');
  const recentList = $('recent');
  const recentEmpty = $('recent-empty');
  const clearBtn = $('clear-recent');
  const recentTitle = $('recent-title');
  const narrow = globalThis.matchMedia?.('(max-width: 600px)');
  const maxVisible = () => (narrow?.matches ? 3 : Infinity);

  const nodeAt = (url) => findCatalogPath(catalog, url)?.at(-1) ?? catalog;

  function drawTrail() {
    nav.renderTrail(list, { maxVisible: maxVisible() });
  }

  function drawView() {
    const { url } = nav.current;
    const node = nodeAt(url);
    heading.textContent = node.label;
    blurb.textContent = node.blurb;
    price.hidden = node.price === undefined;
    price.textContent = node.price === undefined ? '' : money.format(node.price);

    const kids = node.children ?? [];
    count.textContent = kids.length ? `${kids.length} ${node.children[0].price === undefined ? 'sections' : 'products'}` : '';
    grid.replaceChildren(...kids.map((child) => {
      const li = doc.createElement('li');
      const link = doc.createElement('a');
      link.className = 'tile';
      link.setAttribute('href', `${url.replace(/\/$/, '')}/${child.key}`);
      link.dataset.label = child.label;
      const name = doc.createElement('span');
      name.className = 'tile-name';
      name.textContent = child.label;
      const meta = doc.createElement('span');
      meta.className = 'tile-meta';
      meta.textContent = child.price === undefined ? `${child.children?.length ?? 0} inside` : money.format(child.price);
      link.append(name, ' ', meta);
      li.append(link);
      return li;
    }));
    grid.hidden = kids.length === 0;
    upBtn.disabled = nav.depth === 0;
  }

  function drawRecent() {
    const entries = nav.getHistory();
    recentList.replaceChildren(...entries.map((entry, index) => {
      const li = doc.createElement('li');
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.dataset.index = String(index);
      btn.textContent = entry.segment;
      if (entry.parent) {
        const where = doc.createElement('span');
        where.className = 'chip-parent';
        where.textContent = ` in ${entry.parent}`;
        btn.append(where);
      }
      li.append(btn);
      return li;
    }));
    recentEmpty.hidden = entries.length > 0;
    clearBtn.hidden = entries.length === 0;
  }

  function refresh({ focus = true } = {}) {
    drawTrail();
    drawView();
    drawRecent();
    try {
      globalThis.history?.replaceState(null, '', nav.current.url);
    } catch {
      // Ignore pages that are not allowed to change the address.
    }
    if (focus) heading.focus();
  }

  list.addEventListener('click', (event) => {
    const more = event.target.closest('.crumb-ellipsis');
    if (more) {
      nav.expanded = true;
      drawTrail();
      // The ellipsis is gone now, so send focus to the first crumb it was hiding.
      list.querySelector('a[data-depth="1"]')?.focus();
      return;
    }
    const link = event.target.closest('a[data-depth]');
    if (!link) return;
    event.preventDefault();
    if (link.getAttribute('aria-current') === 'page') return;
    nav.jumpTo(Number(link.dataset.depth));
    refresh();
  });

  grid.addEventListener('click', (event) => {
    const tile = event.target.closest('a.tile');
    if (!tile) return;
    event.preventDefault();
    nav.pushRoute(tile.dataset.label, tile.getAttribute('href'));
    refresh();
  });

  upBtn.addEventListener('click', () => {
    nav.popRoute();
    refresh();
  });

  recentList.addEventListener('click', (event) => {
    const chip = event.target.closest('button[data-index]');
    if (!chip) return;
    nav.reopen(Number(chip.dataset.index));
    refresh();
  });

  clearBtn.addEventListener('click', () => {
    nav.clearHistory();
    drawRecent();
    recentTitle.focus();
  });

  narrow?.addEventListener?.('change', drawTrail);

  // Load straight into a department when the address already has one.
  const start = findCatalogPath(catalog, globalThis.location?.hash);
  if (start) {
    let url = nav.current.url;
    for (const node of start.slice(1)) {
      url = `${url.replace(/\/$/, '')}/${node.key}`;
      nav.pushRoute(node.label, url);
    }
    nav.clearHistory();
  }
  refresh({ focus: false });
  return { refresh };
}

if (typeof document !== 'undefined') {
  mountStoreBreadcrumbs(document, new EcommerceStoreBreadcrumbNav());
}

/**
 * Smart IoT Nexus - breadcrumb trail and recent view history for the sensor tree
 * (site > zone > gateway > sensor). The class keeps the trail and history; the page
 * code at the bottom only wires it to the DOM.
 */

const HOME = { segment: 'Sensor matrix', url: '#/' };

const copyTrail = (trail) => trail.map((crumb) => ({ segment: crumb.segment, url: crumb.url }));

export class SmartIotNexusBreadcrumbNav {
  constructor({ home = HOME, historyLimit = 6, list = null, onChange = () => {} } = {}) {
    this.trail = [{ segment: home.segment, url: home.url }];
    this.history = [];
    this.historyLimit = historyLimit;
    this.list = list;
    this.onChange = onChange;
    this.remember();
  }

  get current() {
    return this.trail[this.trail.length - 1];
  }

  get depth() {
    return this.trail.length - 1;
  }

  // Opening a node that is already on the trail cuts back to it instead of adding it twice.
  pushRoute(segment, url) {
    const name = typeof segment === 'string' ? segment.trim() : '';
    const href = typeof url === 'string' ? url.trim() : '';
    if (!name || !href || href === this.current.url) return false;
    const existing = this.trail.findIndex((crumb) => crumb.url === href);
    this.trail = existing >= 0 ? this.trail.slice(0, existing + 1) : [...this.trail, { segment: name, url: href }];
    this.changed();
    return true;
  }

  // Goes up one level. Returns the crumb that was left, or null when already at home.
  popRoute() {
    if (this.trail.length === 1) return null;
    const left = this.current;
    this.trail = this.trail.slice(0, -1);
    this.changed();
    return left;
  }

  // Jumps straight to an ancestor crumb by its position in the trail.
  jumpTo(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.trail.length - 1) return false;
    this.trail = this.trail.slice(0, index + 1);
    this.changed();
    return true;
  }

  // History entries keep the full trail, so going back to one restores the whole path.
  openFromHistory(index) {
    const entry = this.history[index];
    if (!entry || entry.url === this.current.url) return false;
    this.trail = copyTrail(entry.trail);
    this.changed();
    return true;
  }

  // Rebuilds the whole trail below home in one go (used for deep links). Only the final page is added to history.
  restoreTrail(routes) {
    const crumbs = (Array.isArray(routes) ? routes : [])
      .filter((crumb) => typeof crumb?.segment === 'string' && crumb.segment.trim() && typeof crumb.url === 'string' && crumb.url)
      .map((crumb) => ({ segment: crumb.segment.trim(), url: crumb.url }));
    this.trail = [this.trail[0], ...crumbs];
    this.remember();
    return this.depth;
  }

  remember() {
    const page = this.current;
    const entry = { segment: page.segment, url: page.url, trail: copyTrail(this.trail) };
    this.history = [entry, ...this.history.filter((item) => item.url !== page.url)].slice(0, this.historyLimit);
  }

  changed() {
    this.remember();
    this.onChange(this.current, this);
  }

  // Draws the trail into the given <ol> (or the one passed to the constructor). Returns the crumb count.
  renderTrail(list = this.list) {
    if (!list) return 0;
    const doc = list.ownerDocument;
    const last = this.trail.length - 1;
    const items = this.trail.map((crumb, index) => {
      const item = doc.createElement('li');
      item.className = 'crumb-item';
      const link = doc.createElement('a');
      link.href = crumb.url;
      link.textContent = crumb.segment;
      link.className = index === 0 ? 'crumb-link crumb-home' : 'crumb-link';
      if (index === last) {
        link.className += ' crumb-current';
        link.setAttribute('aria-current', 'page');
      }
      link.addEventListener('click', (event) => {
        event.preventDefault();
        this.jumpTo(index);
      });
      item.append(link);
      return item;
    });
    list.replaceChildren(...items);
    return items.length;
  }
}

const TREE = {
  label: 'Sensor matrix',
  kind: 'All sites',
  children: [
    {
      label: 'Plant North', slug: 'plant-north', kind: 'Site',
      children: [
        {
          label: 'Boiler hall', slug: 'boiler-hall', kind: 'Zone',
          children: [{
            label: 'Gateway GW-07', slug: 'gw-07', kind: 'Gateway',
            children: [
              { label: 'Temperature probe TP-03', slug: 'tp-03', kind: 'Sensor' },
              { label: 'Pressure probe PP-11', slug: 'pp-11', kind: 'Sensor' },
            ],
          }],
        },
        {
          label: 'Assembly line 2', slug: 'line-2', kind: 'Zone',
          children: [{
            label: 'Gateway GW-12', slug: 'gw-12', kind: 'Gateway',
            children: [
              { label: 'Vibration probe VP-12', slug: 'vp-12', kind: 'Sensor' },
              { label: 'Flow meter FM-04', slug: 'fm-04', kind: 'Sensor' },
            ],
          }],
        },
      ],
    },
    {
      label: 'Plant South', slug: 'plant-south', kind: 'Site',
      children: [{
        label: 'Cooling tower', slug: 'cooling-tower', kind: 'Zone',
        children: [{
          label: 'Gateway GW-21', slug: 'gw-21', kind: 'Gateway',
          children: [
            { label: 'Flow meter FM-09', slug: 'fm-09', kind: 'Sensor' },
            { label: 'Temperature probe TP-17', slug: 'tp-17', kind: 'Sensor' },
          ],
        }],
      }],
    },
  ],
};

// Gives every node its hash url, e.g. #/plant-north/boiler-hall.
export function indexTree(node, parentUrl = '#', map = new Map()) {
  const url = node.slug ? `${parentUrl}/${node.slug}` : '#/';
  map.set(url, node);
  for (const child of node.children ?? []) indexTree(child, url === '#/' ? '#' : url, map);
  node.url = url;
  return map;
}

// Turns a hash like #/plant-north/boiler-hall into its crumbs below home, stopping at the first unknown part.
export function routesFor(url, nodes) {
  const parts = String(url ?? '').replace(/^#\/?/, '').split('/').filter(Boolean);
  const routes = [];
  let path = '#';
  for (const part of parts) {
    path += `/${part}`;
    const node = nodes.get(path);
    if (!node) break;
    routes.push({ segment: node.label, url: path });
  }
  return routes;
}

function initBreadcrumbPage() {
  const $ = (id) => document.getElementById(id);
  const nodes = indexTree(TREE);
  const heading = $('nodeTitle');

  const show = (page, nav) => {
    const node = nodes.get(page.url) ?? TREE;
    nav.renderTrail();
    heading.textContent = node.label;
    $('nodeKind').textContent = node.kind;
    $('nodeDepth').textContent = nav.depth === 0 ? 'Top level' : `Level ${nav.depth} of 4`;
    $('upLevel').disabled = nav.depth === 0;

    const children = node.children ?? [];
    $('childHint').textContent = children.length
      ? `${children.length} ${children[0].kind.toLowerCase()}${children.length === 1 ? '' : 's'} inside. Pick one to go deeper.`
      : 'This is a single sensor, the deepest level of the tree. Use the trail above to go back.';
    $('children').replaceChildren(...children.map((child) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'child-btn';
      const kind = document.createElement('span');
      kind.className = 'child-kind';
      kind.textContent = child.kind;
      button.append(kind, child.label);
      button.addEventListener('click', () => nav.pushRoute(child.label, child.url));
      item.append(button);
      return item;
    }));

    $('history').replaceChildren(...nav.history.map((entry, index) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'history-btn';
      button.textContent = entry.segment;
      const path = document.createElement('span');
      path.className = 'history-path';
      path.textContent = entry.trail.map((crumb) => crumb.segment).join(' / ');
      button.append(path);
      if (entry.url === page.url) {
        const here = document.createElement('span');
        here.className = 'history-here';
        here.textContent = 'Viewing now';
        button.append(here);
        button.disabled = true;
      }
      button.addEventListener('click', () => nav.openFromHistory(index));
      item.append(button);
      return item;
    }));
  };

  // The control that was used may disappear on re-render, so focus goes to the node title.
  const nav = new SmartIotNexusBreadcrumbNav({ list: $('trail') });

  // Opening a crumb link in a new tab lands on the same node, so the trail is rebuilt from the hash.
  nav.restoreTrail(routesFor(location.hash, nodes));

  nav.onChange = (page, self) => {
    show(page, self);
    history.replaceState(null, '', page.url);
    heading.focus();
  };
  $('upLevel').addEventListener('click', () => nav.popRoute());
  show(nav.current, nav);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBreadcrumbPage);
  else initBreadcrumbPage();
}

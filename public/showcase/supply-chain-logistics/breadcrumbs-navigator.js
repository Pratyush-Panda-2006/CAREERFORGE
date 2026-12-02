/**
 * Freight Flow - breadcrumb trail and recent stops for the corridor network
 * (trade lane > port > terminal > berth or yard block). The class keeps the trail and
 * history; the page code at the bottom only wires it to the DOM.
 */

const HOME = { segment: 'Freight network', url: '#/' };

const copyTrail = (trail) => trail.map((crumb) => ({ segment: crumb.segment, url: crumb.url }));

export class SupplyChainLogisticsBreadcrumbNav {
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

export const CORRIDOR_TREE = {
  label: 'Freight network',
  kind: 'Network',
  children: [
    {
      label: 'Asia - Europe lane', slug: 'asia-europe', kind: 'Trade lane',
      children: [
        {
          label: 'Port of Singapore', slug: 'singapore', kind: 'Port',
          children: [{
            label: 'Pasir Panjang terminal', slug: 'pasir-panjang', kind: 'Terminal',
            children: [
              { label: 'Berth P4', slug: 'berth-p4', kind: 'Berth' },
              { label: 'Yard block C12', slug: 'yard-c12', kind: 'Yard block' },
            ],
          }],
        },
        {
          label: 'Port of Rotterdam', slug: 'rotterdam', kind: 'Port',
          children: [{
            label: 'Maasvlakte terminal', slug: 'maasvlakte', kind: 'Terminal',
            children: [
              { label: 'Berth M2', slug: 'berth-m2', kind: 'Berth' },
              { label: 'Reefer yard R3', slug: 'reefer-r3', kind: 'Yard block' },
            ],
          }],
        },
      ],
    },
    {
      label: 'Transpacific lane', slug: 'transpacific', kind: 'Trade lane',
      children: [{
        label: 'Port of Los Angeles', slug: 'los-angeles', kind: 'Port',
        children: [{
          label: 'Pier 400 terminal', slug: 'pier-400', kind: 'Terminal',
          children: [
            { label: 'Berth 401', slug: 'berth-401', kind: 'Berth' },
            { label: 'Rail ramp RR-2', slug: 'rail-rr2', kind: 'Rail ramp' },
          ],
        }],
      }],
    },
  ],
};

// Gives every node its hash url, e.g. #/asia-europe/singapore.
export function indexTree(node, parentUrl = '#', map = new Map()) {
  const url = node.slug ? `${parentUrl}/${node.slug}` : '#/';
  map.set(url, node);
  for (const child of node.children ?? []) indexTree(child, url === '#/' ? '#' : url, map);
  node.url = url;
  return map;
}

// Turns a hash like #/asia-europe/singapore into its crumbs below home, stopping at the first unknown part.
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
  const nodes = indexTree(CORRIDOR_TREE);
  const heading = $('nodeTitle');

  const show = (page, nav) => {
    const node = nodes.get(page.url) ?? CORRIDOR_TREE;
    nav.renderTrail();
    heading.textContent = node.label;
    $('nodeKind').textContent = node.kind;
    $('nodeDepth').textContent = nav.depth === 0 ? 'Top level' : `Level ${nav.depth} of 4`;
    $('upLevel').disabled = nav.depth === 0;

    const children = node.children ?? [];
    $('childHint').textContent = children.length
      ? `${children.length} ${children.length === 1 ? 'place' : 'places'} one level down. Pick one to go deeper.`
      : `This ${node.kind.toLowerCase()} is the deepest level of the network. Use the trail above to go back.`;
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

  // The control that was used may disappear on re-render, so focus goes to the place title.
  const nav = new SupplyChainLogisticsBreadcrumbNav({ list: $('trail') });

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

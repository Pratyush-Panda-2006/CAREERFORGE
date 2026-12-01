/**
 * SYNAPSE-EEG - breadcrumb trail and recent views for the electrode map
 * (headset montage > scalp region > electrode > frequency band).
 * The class only keeps the trail and the history stack; the page code at the bottom wires it to the DOM.
 */

const HOME = { segment: 'Headset montage', url: '#/' };
const SVG_NS = 'http://www.w3.org/2000/svg';

const cloneTrail = (trail) => trail.map(({ segment, url }) => ({ segment, url }));
const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

export class NeurotechInterfaceBreadcrumbNav {
  constructor({ home = HOME, historyLimit = 5, list = null, onChange = () => {} } = {}) {
    this.trail = [{ segment: home.segment, url: home.url }];
    this.history = [];
    this.historyLimit = historyLimit;
    this.list = list;
    this.onChange = onChange;
    this.record();
  }

  get current() {
    return this.trail[this.trail.length - 1];
  }

  get depth() {
    return this.trail.length - 1;
  }

  // Adds one level below the current page. Going to a page that is already on the trail
  // cuts the trail back to it, so the same node never shows up twice.
  pushRoute(segment, url) {
    const name = cleanText(segment);
    const href = cleanText(url);
    if (!name || !href || href === this.current.url) return false;
    const onTrail = this.trail.findIndex((crumb) => crumb.url === href);
    this.trail = onTrail >= 0 ? this.trail.slice(0, onTrail + 1) : [...this.trail, { segment: name, url: href }];
    this.changed();
    return true;
  }

  // Goes up one level and returns the crumb that was left, or null at the montage root.
  popRoute() {
    if (this.depth === 0) return null;
    const left = this.current;
    this.trail = this.trail.slice(0, -1);
    this.changed();
    return left;
  }

  // Jumps back to a parent crumb by its index in the trail (0 is the root).
  jumpTo(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.depth) return false;
    this.trail = this.trail.slice(0, index + 1);
    this.changed();
    return true;
  }

  // Each recent view stores its whole trail, so reopening it restores every parent too.
  openRecent(index) {
    const entry = this.history[index];
    if (!entry || entry.url === this.current.url) return false;
    this.trail = cloneTrail(entry.trail);
    this.changed();
    return true;
  }

  // Replaces everything below the root in one go (used for deep links). Only the final page is
  // recorded in the history, not every step on the way down.
  restoreTrail(routes) {
    const crumbs = (Array.isArray(routes) ? routes : [])
      .filter((crumb) => cleanText(crumb?.segment) && cleanText(crumb?.url))
      .map((crumb) => ({ segment: cleanText(crumb.segment), url: cleanText(crumb.url) }));
    this.trail = [this.trail[0], ...crumbs];
    this.record();
    return this.depth;
  }

  // Newest first, one entry per page, capped at historyLimit.
  record() {
    const page = this.current;
    const entry = { segment: page.segment, url: page.url, trail: cloneTrail(this.trail) };
    this.history = [entry, ...this.history.filter((item) => item.url !== page.url)].slice(0, this.historyLimit);
  }

  changed() {
    this.record();
    this.onChange(this.current, this);
  }

  // Draws the trail as <li><a> items into an <ol>. The root gets a home icon, the last crumb
  // gets aria-current="page". Returns how many crumbs were drawn.
  renderTrail(list = this.list) {
    if (!list) return 0;
    const doc = list.ownerDocument;
    const lastIndex = this.trail.length - 1;
    const items = this.trail.map((crumb, index) => {
      const item = doc.createElement('li');
      item.className = 'nt-crumb';
      const link = doc.createElement('a');
      link.href = crumb.url;
      link.className = 'nt-crumb-link';
      if (index === 0) {
        link.classList.add('nt-crumb-home');
        link.append(homeIcon(doc));
      }
      const label = doc.createElement('span');
      label.textContent = crumb.segment;
      link.append(label);
      if (index === lastIndex) {
        link.classList.add('nt-crumb-current');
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

function homeIcon(doc) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'nt-home-icon');
  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M4 11.5 12 4l8 7.5M6.5 9.5V20h4v-5.5h3V20h4V9.5');
  svg.append(path);
  return svg;
}

// Standard EEG bands with their usual frequency ranges.
export const BANDS = [
  { slug: 'delta', label: 'Delta band', range: '0.5 to 4 Hz', note: 'Slow, large waves that are strongest in deep sleep.' },
  { slug: 'theta', label: 'Theta band', range: '4 to 8 Hz', note: 'Often rises with drowsiness and during some memory tasks.' },
  { slug: 'alpha', label: 'Alpha band', range: '8 to 13 Hz', note: 'Grows during relaxed, eyes-closed rest and drops when you focus.' },
  { slug: 'beta', label: 'Beta band', range: '13 to 30 Hz', note: 'Linked with active thinking, concentration and movement planning.' },
];

// Electrode names from the 10-20 placement system: odd numbers sit on the left, even on the right, z on the midline.
const REGIONS = [
  { slug: 'frontal', label: 'Frontal', area: 'frontal lobe', electrodes: ['Fp1', 'Fp2', 'F3', 'Fz', 'F4'] },
  { slug: 'central', label: 'Central', area: 'motor strip', electrodes: ['C3', 'Cz', 'C4'] },
  { slug: 'temporal', label: 'Temporal', area: 'temporal lobe', electrodes: ['T7', 'T8'] },
  { slug: 'parietal', label: 'Parietal', area: 'parietal lobe', electrodes: ['P3', 'Pz', 'P4'] },
  { slug: 'occipital', label: 'Occipital', area: 'occipital lobe', electrodes: ['O1', 'O2'] },
];

export function sideOf(name) {
  const tail = name.slice(-1).toLowerCase();
  if (tail === 'z') return 'midline';
  return Number(tail) % 2 === 1 ? 'left' : 'right';
}

export function buildMontage() {
  const total = REGIONS.reduce((sum, region) => sum + region.electrodes.length, 0);
  return {
    label: 'Headset montage',
    kind: 'Montage',
    about: `A ${total} electrode layout based on the 10-20 placement system. Pick a scalp region to see its electrodes.`,
    children: REGIONS.map((region) => ({
      label: `${region.label} region`,
      slug: region.slug,
      kind: 'Region',
      about: `${region.electrodes.length} electrodes over the ${region.area}.`,
      children: region.electrodes.map((name) => ({
        label: `Electrode ${name}`,
        slug: name.toLowerCase(),
        kind: 'Electrode',
        about: sideOf(name) === 'midline'
          ? `${name} sits on the midline of the ${region.area}.`
          : `${name} sits over the ${sideOf(name)} side of the ${region.area}.`,
        children: BANDS.map((band) => ({
          label: band.label,
          slug: band.slug,
          kind: 'Band',
          about: `${band.range}. ${band.note}`,
        })),
      })),
    })),
  };
}

// Gives every node its hash url (for example #/frontal/f3/alpha) and returns a url -> node map.
export function indexMontage(node, parentPath = '', map = new Map()) {
  const path = node.slug ? `${parentPath}/${node.slug}` : '';
  node.url = path ? `#${path}` : '#/';
  map.set(node.url, node);
  for (const child of node.children ?? []) indexMontage(child, path, map);
  return map;
}

// Turns a hash into the crumbs below the root, stopping at the first part that does not exist.
export function routesFor(hash, nodes) {
  const parts = String(hash ?? '').replace(/^#\/?/, '').split('/').filter(Boolean);
  const routes = [];
  let path = '#';
  for (const part of parts) {
    path += `/${part.toLowerCase()}`;
    const node = nodes.get(path);
    if (!node) break;
    routes.push({ segment: node.label, url: path });
  }
  return routes;
}

function initBreadcrumbPage() {
  const $ = (id) => document.getElementById(id);
  const montage = buildMontage();
  const nodes = indexMontage(montage);
  const heading = $('ntNodeTitle');
  const levels = 3;

  const show = (page, nav) => {
    const node = nodes.get(page.url) ?? montage;
    nav.renderTrail();
    heading.textContent = node.label;
    $('ntNodeKind').textContent = node.kind;
    $('ntNodeDepth').textContent = nav.depth === 0 ? 'Root' : `Level ${nav.depth} of ${levels}`;
    $('ntNodeAbout').textContent = node.about;
    $('ntUp').disabled = nav.depth === 0;

    const children = node.children ?? [];
    $('ntChildHint').textContent = children.length
      ? `${children.length} options one level down.`
      : 'This is the deepest level. Use the trail or Up one level to go back.';
    $('ntChildren').replaceChildren(...children.map((child) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nt-child';
      const kind = document.createElement('span');
      kind.className = 'nt-child-kind';
      kind.textContent = child.kind;
      const name = document.createElement('span');
      name.className = 'nt-child-name';
      name.textContent = child.label;
      button.append(kind, name);
      button.addEventListener('click', () => nav.pushRoute(child.label, child.url));
      item.append(button);
      return item;
    }));

    $('ntRecent').replaceChildren(...nav.history.map((entry, index) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nt-recent-btn';
      const name = document.createElement('span');
      name.className = 'nt-recent-name';
      name.textContent = entry.segment;
      const path = document.createElement('span');
      path.className = 'nt-recent-path';
      path.textContent = entry.trail.map((crumb) => crumb.segment).join(' / ');
      button.append(name, path);
      if (entry.url === page.url) {
        button.disabled = true;
        const here = document.createElement('span');
        here.className = 'nt-recent-here';
        here.textContent = 'Open now';
        button.append(here);
      }
      button.addEventListener('click', () => nav.openRecent(index));
      item.append(button);
      return item;
    }));
  };

  const nav = new NeurotechInterfaceBreadcrumbNav({ list: $('ntTrail') });
  // A crumb link opened in a new tab lands on the same node, so the trail is rebuilt from the hash.
  nav.restoreTrail(routesFor(location.hash, nodes));

  nav.onChange = (page, self) => {
    show(page, self);
    history.replaceState(null, '', page.url);
    // The button that was used is gone after a re-render, so focus goes to the new page title.
    heading.focus();
  };

  window.addEventListener('hashchange', () => {
    nav.restoreTrail(routesFor(location.hash, nodes));
    show(nav.current, nav);
  });

  $('ntUp').addEventListener('click', () => nav.popRoute());
  show(nav.current, nav);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBreadcrumbPage);
  else initBreadcrumbPage();
}

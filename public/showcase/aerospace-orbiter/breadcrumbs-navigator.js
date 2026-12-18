/**
 * ORBITER-X - breadcrumb path navigator with a recent views stack.
 * AerospaceOrbiterBreadcrumbNav keeps the trail and history as plain arrays and only
 * touches the DOM when it was given a container, so the logic runs in Node tests too.
 */

export const MISSION_TREE = {
  label: 'Mission Control',
  slug: '',
  note: 'Top of the console. Pick an area to drill into.',
  children: [
    {
      label: 'Missions',
      slug: 'missions',
      note: 'Active and planned flights tracked by this console.',
      children: [
        {
          label: 'Gateway Resupply 3',
          slug: 'gateway-resupply-3',
          note: 'Cargo run to a lunar orbit outpost.',
          children: [
            {
              label: 'Launch Vehicle',
              slug: 'launch-vehicle',
              note: 'Two stage rocket that lifts the cargo module.',
              children: [
                { label: 'First Stage', slug: 'first-stage', note: 'Booster stage, burns from liftoff to staging.', children: [
                  { label: 'Engine Bay', slug: 'engine-bay', note: 'Turbopumps, gimbal actuators and the engine health sensors.' },
                  { label: 'Propellant Tanks', slug: 'propellant-tanks', note: 'Tank pressure and fill level channels.' },
                ] },
                { label: 'Upper Stage', slug: 'upper-stage', note: 'Second stage that raises the orbit after staging.' },
              ],
            },
            {
              label: 'Cargo Module',
              slug: 'cargo-module',
              note: 'Pressurised module with the supplies.',
              children: [
                { label: 'Life Support Spares', slug: 'life-support-spares', note: 'Filters, scrubber cartridges and water kits.' },
                { label: 'Science Racks', slug: 'science-racks', note: 'Experiments going up with this flight.' },
              ],
            },
          ],
        },
        { label: 'Polar Weather Sat', slug: 'polar-weather-sat', note: 'Sun synchronous orbit, about 98 degrees inclination.' },
      ],
    },
    {
      label: 'Ground Stations',
      slug: 'ground-stations',
      note: 'Antennas that pick up telemetry during each pass.',
      children: [
        { label: 'Svalbard', slug: 'svalbard', note: 'High latitude site, sees most polar passes.' },
        { label: 'Kourou', slug: 'kourou', note: 'Near the equator, handy for low inclination launches.' },
        { label: 'Canberra', slug: 'canberra', note: 'Deep space dish in the southern hemisphere.' },
      ],
    },
    {
      label: 'Telemetry',
      slug: 'telemetry',
      note: 'Spacecraft health channels grouped by subsystem.',
      children: [
        { label: 'Attitude Control', slug: 'attitude-control', note: 'Reaction wheels, thrusters and star tracker.' },
        { label: 'Power Bus', slug: 'power-bus', note: 'Solar array current and battery state.' },
        { label: 'Thermal', slug: 'thermal', note: 'Radiators, heaters and sensor temperatures.' },
      ],
    },
  ],
};

// Only same page hashes and relative paths are allowed, so a crumb can never become a script URL.
export function safeUrl(url) {
  const value = String(url ?? '').trim();
  if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) return '#';
  return value;
}

export function pathUrl(slugs) {
  return `#/${slugs.filter(Boolean).join('/')}`;
}

// Walks the tree along the given slugs and returns the nodes it passed, or null if one is missing.
export function findPath(tree, slugs) {
  const nodes = [];
  let node = tree;
  for (const slug of slugs) {
    node = (node.children ?? []).find((child) => child.slug === slug);
    if (!node) return null;
    nodes.push(node);
  }
  return nodes;
}

export function slugsFromHash(hash) {
  return String(hash ?? '').replace(/^#\/?/, '').split('/').filter(Boolean);
}

export class AerospaceOrbiterBreadcrumbNav {
  constructor(container = null, options = {}) {
    this.container = container;
    this.home = { segment: options.homeLabel ?? 'Mission Control', url: safeUrl(options.homeUrl ?? '#/') };
    this.maxHistory = options.maxHistory ?? 6;
    this.collapseAfter = options.collapseAfter ?? 4;
    this.compact = false;
    this.expanded = false;
    this.trail = [];
    this.history = [];
    this.onNavigate = options.onNavigate ?? null;
    if (container) this.#bind();
  }

  get depth() {
    return this.trail.length;
  }

  current() {
    return this.trail.at(-1) ?? this.home;
  }

  // Adds a level under the current one. If the url is already on the trail it jumps back up to it.
  pushRoute(segment, url) {
    const label = String(segment ?? '').trim();
    if (!label) throw new TypeError('pushRoute needs a segment label');
    const href = safeUrl(url);
    const onTrail = this.trail.findIndex((crumb) => crumb.url === href);
    if (href === this.home.url) this.trail = [];
    else if (onTrail !== -1) this.trail = this.trail.slice(0, onTrail + 1);
    else this.trail.push({ segment: label.slice(0, 60), url: href });
    return this.#changed('push');
  }

  // Goes up one level. Returns the removed crumb, or null when already at home.
  popRoute() {
    if (!this.trail.length) return null;
    const removed = this.trail.pop();
    this.#changed('pop');
    return removed;
  }

  // 0 is home, 1 is the first crumb after it, and so on.
  goTo(index) {
    const level = Math.trunc(Number(index));
    if (!Number.isFinite(level) || level < 0 || level > this.trail.length) return this.current();
    this.trail = this.trail.slice(0, level);
    return this.#changed('jump');
  }

  // Replaces the whole trail, used when restoring from the hash or a recent view.
  setTrail(crumbs) {
    this.trail = (crumbs ?? [])
      .filter((crumb) => String(crumb?.segment ?? '').trim())
      .map((crumb) => ({ segment: String(crumb.segment).trim().slice(0, 60), url: safeUrl(crumb.url) }));
    return this.#changed('restore');
  }

  openRecent(position) {
    const entry = this.history[position];
    return entry ? this.setTrail(entry.trail) : this.current();
  }

  // Drops every recent view except the page you are on.
  clearHistory() {
    this.history = this.history.slice(0, 1);
    this.#changed('clear', { record: false });
  }

  getCrumbs() {
    return [this.home, ...this.trail].map((crumb, index, all) => ({
      segment: crumb.segment,
      url: crumb.url,
      index,
      current: index === all.length - 1,
    }));
  }

  // On narrow screens long trails keep home, the parent and the current page, with a "more" button between.
  getVisibleCrumbs() {
    const crumbs = this.getCrumbs();
    if (!this.compact || this.expanded || crumbs.length <= this.collapseAfter) return crumbs;
    const hidden = crumbs.slice(1, -2);
    return [crumbs[0], { more: true, hidden: hidden.length }, ...crumbs.slice(-2)];
  }

  setCompact(compact) {
    this.compact = Boolean(compact);
    if (!this.compact) this.expanded = false;
    this.renderTrail();
  }

  expand() {
    this.expanded = true;
    this.renderTrail();
  }

  renderTrail() {
    const visible = this.getVisibleCrumbs();
    if (!this.container) return visible;
    const doc = this.container.ownerDocument;
    const list = doc.createElement('ol');
    list.className = 'crumbs';
    for (const crumb of visible) {
      const item = doc.createElement('li');
      item.className = 'crumb';
      if (crumb.more) {
        item.classList.add('crumb-more');
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'crumb-more-btn';
        button.dataset.action = 'expand';
        button.setAttribute('aria-expanded', 'false');
        button.setAttribute('aria-label', `Show ${crumb.hidden} hidden ${crumb.hidden === 1 ? 'level' : 'levels'}`);
        button.textContent = '...';
        item.append(button);
      } else {
        const link = doc.createElement('a');
        link.href = crumb.url;
        link.dataset.index = String(crumb.index);
        if (crumb.index === 0) {
          item.classList.add('crumb-home');
          const icon = doc.createElement('span');
          icon.className = 'home-icon';
          icon.setAttribute('aria-hidden', 'true');
          link.append(icon);
        }
        const text = doc.createElement('span');
        text.textContent = crumb.segment;
        link.append(text);
        if (crumb.current) {
          item.classList.add('crumb-current');
          link.setAttribute('aria-current', 'page');
        }
        item.append(link);
      }
      list.append(item);
    }
    this.container.replaceChildren(list);
    return visible;
  }

  #changed(reason, { record = true } = {}) {
    this.expanded = false;
    if (record) this.#record();
    this.renderTrail();
    const current = this.current();
    this.onNavigate?.({ reason, current, depth: this.depth, crumbs: this.getCrumbs() });
    return current;
  }

  #record() {
    const current = this.current();
    const entry = { segment: current.segment, url: current.url, trail: this.trail.map((crumb) => ({ ...crumb })) };
    this.history = [entry, ...this.history.filter((item) => item.url !== entry.url)].slice(0, this.maxHistory);
  }

  #bind() {
    this.container.addEventListener('click', (event) => {
      const target = event.target.closest('a[data-index], button[data-action="expand"]');
      if (!target) return;
      event.preventDefault();
      if (target.dataset.action === 'expand') {
        this.expand();
        this.container.querySelector('a[data-index="1"]')?.focus();
        return;
      }
      const index = Number(target.dataset.index);
      if (target.getAttribute('aria-current') === 'page') return;
      this.goTo(index);
    });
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

function initBreadcrumbPage() {
  const $ = (id) => document.getElementById(id);
  const nav = $('crumbNav');
  if (!nav) return;
  const title = $('nodeTitle');
  const status = $('crumbStatus');
  let ready = false;

  const slugsOf = (crumbs) => slugsFromHash(crumbs.at(-1)?.url ?? '#/');

  const button = (className, label, detail, onClick) => {
    const item = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    const name = document.createElement('strong');
    name.textContent = label;
    const note = document.createElement('span');
    note.textContent = detail;
    btn.append(name, note);
    btn.addEventListener('click', onClick);
    item.append(btn);
    return item;
  };

  const renderNode = () => {
    const crumbs = crumbNav.trail;
    const node = findPath(MISSION_TREE, slugsOf(crumbs))?.at(-1) ?? MISSION_TREE;
    title.textContent = node.label;
    $('nodeNote').textContent = node.note;
    $('nodeDepth').textContent = crumbs.length === 0 ? 'Top level' : `Level ${crumbs.length} below Mission Control`;
    $('upButton').disabled = crumbs.length === 0;
    const children = node.children ?? [];
    $('childEmpty').hidden = children.length > 0;
    $('childList').replaceChildren(...children.map((child) => button('child-btn', child.label, child.note, () => {
      crumbNav.pushRoute(child.label, pathUrl([...slugsOf(crumbs), child.slug]));
    })));

    const recent = crumbNav.history.slice(1);
    $('recentEmpty').hidden = recent.length > 0;
    $('clearRecent').disabled = recent.length === 0;
    $('recentList').replaceChildren(...recent.map((entry, position) => button(
      'recent-btn',
      entry.segment,
      [crumbNav.home.segment, ...entry.trail.map((crumb) => crumb.segment)].join(' / '),
      () => crumbNav.openRecent(position + 1),
    )));
  };

  const crumbNav = new AerospaceOrbiterBreadcrumbNav(nav, {
    onNavigate: ({ reason, current, depth }) => {
      renderNode();
      if (!ready) return;
      if (reason === 'clear') {
        status.textContent = 'Recent views cleared.';
      } else {
        history.replaceState?.(null, '', current.url);
        status.textContent = `Now at ${current.segment}, ${depth === 0 ? 'top level' : `level ${depth}`}.`;
      }
      title.focus();
    },
  });

  $('upButton').addEventListener('click', () => crumbNav.popRoute());
  $('clearRecent').addEventListener('click', () => crumbNav.clearHistory());

  const narrow = window.matchMedia('(max-width: 560px)');
  crumbNav.setCompact(narrow.matches);
  narrow.addEventListener?.('change', (event) => crumbNav.setCompact(event.matches));

  // Restore a deep link like #/missions/gateway-resupply-3 when it matches the tree.
  const restored = findPath(MISSION_TREE, slugsFromHash(location.hash)) ?? [];
  crumbNav.setTrail(restored.map((node, index) => ({
    segment: node.label,
    url: pathUrl(restored.slice(0, index + 1).map((item) => item.slug)),
  })));
  ready = true;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBreadcrumbPage);
  else initBreadcrumbPage();
}

// Skyway Express airspace breadcrumbs. DroneDeliverySkywayBreadcrumbNav keeps the route trail
// (network > zone > vertiport > corridor > drone) and a short "recently viewed" stack. It only
// touches the DOM inside renderTrail(), and only when it was given a list element, so the tests
// run it in Node. The page uses hash URLs, so links, reloads and the browser back button work.

export const ROOT_ROUTE = Object.freeze({ segment: 'Skyway', url: '#/' });
export const RECENT_LIMIT = 6;

const clean = (value) => String(value ?? '').trim();

export class DroneDeliverySkywayBreadcrumbNav {
  constructor({ root = ROOT_ROUTE, recentLimit = RECENT_LIMIT, trailList = null } = {}) {
    this.trail = [{ segment: clean(root.segment), url: clean(root.url) }];
    this.recent = [];
    this.recentLimit = recentLimit;
    this.trailList = trailList;
  }

  get current() {
    return this.trail[this.trail.length - 1];
  }

  // 0 is the network root, 1 a zone, 2 a vertiport and so on.
  get depth() {
    return this.trail.length - 1;
  }

  // Drills one level down. Returns the new crumb, or null for a blank segment/url or a repeat
  // of the page you are already on.
  pushRoute(segment, url) {
    const crumb = { segment: clean(segment), url: clean(url) };
    if (!crumb.segment || !crumb.url || crumb.url === this.current.url) return null;
    this.trail.push(crumb);
    this.logVisit();
    return { ...crumb };
  }

  // Climbs one level and returns the crumb it left. The root crumb always stays.
  popRoute() {
    if (this.depth === 0) return null;
    const left = this.trail.pop();
    this.logVisit();
    return left;
  }

  // Jumps back to the crumb at `depth` and returns how many levels were dropped.
  jumpTo(depth) {
    const target = Math.min(Math.max(Math.trunc(Number(depth)) || 0, 0), this.depth);
    const dropped = this.depth - target;
    if (dropped === 0) return 0;
    this.trail.length = target + 1;
    this.logVisit();
    return dropped;
  }

  // Lines the trail up with a full path from the root down (used for typed or reloaded URLs and
  // the back button). The shared start is kept, and only the page you land on is logged, not
  // every level in between. Returns true when the trail changed.
  syncPath(routes) {
    const path = (Array.isArray(routes) ? routes : [])
      .map((route) => ({ segment: clean(route?.segment), url: clean(route?.url) }))
      .filter((route) => route.segment && route.url);
    let keep = 1;
    while (keep < this.trail.length && keep < path.length && this.trail[keep].url === path[keep].url) keep += 1;
    const added = path.slice(keep);
    if (keep === this.trail.length && added.length === 0) return false;
    this.trail.length = keep;
    this.trail.push(...added);
    this.logVisit();
    return true;
  }

  // Puts the current page on top of the recent stack, once, capped at recentLimit.
  logVisit() {
    const { segment, url } = this.current;
    const entry = { segment, url, parents: this.trail.slice(0, -1).map((crumb) => crumb.segment) };
    this.recent = [entry, ...this.recent.filter((item) => item.url !== url)].slice(0, this.recentLimit);
    return entry;
  }

  getRecent() {
    return this.recent.map((entry) => ({ ...entry, parents: [...entry.parents] }));
  }

  // Returns the crumbs with their depth and which one is current. With a list element it also
  // rebuilds the <ol>: one link per crumb, a house icon on the root, aria-current on the last.
  renderTrail() {
    const crumbs = this.trail.map((crumb, index) => ({
      segment: crumb.segment,
      url: crumb.url,
      depth: index,
      current: index === this.depth,
    }));
    if (!this.trailList) return crumbs;

    const doc = this.trailList.ownerDocument;
    this.trailList.replaceChildren(...crumbs.map((crumb) => {
      const item = doc.createElement('li');
      item.className = 'sk-crumb';
      const link = doc.createElement('a');
      link.className = crumb.depth === 0 ? 'sk-crumb-link sk-crumb-home' : 'sk-crumb-link';
      link.href = crumb.url;
      if (crumb.depth === 0) {
        const icon = doc.createElement('span');
        icon.className = 'sk-home-icon';
        icon.setAttribute('aria-hidden', 'true');
        link.append(icon);
      }
      const label = doc.createElement('span');
      label.textContent = crumb.segment;
      link.append(label);
      if (crumb.current) link.setAttribute('aria-current', 'page');
      item.append(link);
      return item;
    }));
    return crumbs;
  }
}

// ---- Page wiring (browser only) ----

// A small sample network. Slugs make up the hash path, e.g. #/harbor/pier-9/c4-north/sky-204.
export const AIRSPACE = {
  slug: '',
  name: 'Skyway network',
  kind: 'Network',
  note: 'Every zone in this sample network, with its vertiports, air corridors and the drones flying them.',
  children: [
    {
      slug: 'harbor',
      name: 'Harbor District',
      kind: 'Zone',
      note: 'Docks and warehouses along the waterfront. Flights stay under a 120 m ceiling.',
      children: [
        {
          slug: 'pier-9',
          name: 'Pier 9 Vertiport',
          kind: 'Vertiport',
          note: 'Rooftop pad with six charging bays and a parcel locker wall for pickups.',
          children: [
            {
              slug: 'c4-north',
              name: 'Corridor C-4 North',
              kind: 'Corridor',
              note: 'Northbound lane at 90 to 110 m over the river, about 2 km to Midtown.',
              children: [
                { slug: 'sky-204', name: 'SKY-204', kind: 'Drone', note: 'Quad-rotor with a 2.5 kg payload limit, on a pharmacy run.' },
                { slug: 'sky-219', name: 'SKY-219', kind: 'Drone', note: 'Hexa-rotor with a 5 kg payload limit, carrying a grocery crate.' },
              ],
            },
            {
              slug: 'c4-south',
              name: 'Corridor C-4 South',
              kind: 'Corridor',
              note: 'Southbound return lane at 60 to 80 m, kept below the northbound lane so the two never cross.',
              children: [
                { slug: 'sky-187', name: 'SKY-187', kind: 'Drone', note: 'Flying back empty to Pier 9 to recharge.' },
              ],
            },
          ],
        },
        {
          slug: 'dockyard',
          name: 'Dockyard Vertiport',
          kind: 'Vertiport',
          note: 'Ground level pad next to the container cranes. Closed when wind passes 25 knots.',
        },
      ],
    },
    {
      slug: 'midtown',
      name: 'Midtown',
      kind: 'Zone',
      note: 'High-rise blocks. Drones cruise above 100 m and only descend over rooftop pads.',
      children: [
        {
          slug: 'market-tower',
          name: 'Market St Tower Pad',
          kind: 'Vertiport',
          note: 'Two landing spots on the 32nd floor roof, shared by the office tenants.',
          children: [
            {
              slug: 'c7-east',
              name: 'Corridor C-7 East',
              kind: 'Corridor',
              note: 'Eastbound lane at 110 to 130 m between the tower pads.',
              children: [
                { slug: 'sky-231', name: 'SKY-231', kind: 'Drone', note: 'Quad-rotor carrying lab samples between two clinics.' },
              ],
            },
          ],
        },
      ],
    },
    {
      slug: 'riverside',
      name: 'Riverside',
      kind: 'Zone',
      note: 'Homes and parks. Quiet hours from 22:00 to 07:00, and no flights below 60 m.',
      children: [
        { slug: 'garden-row', name: 'Garden Row Hub', kind: 'Vertiport', note: 'Small hub behind the community garden with two charging bays.' },
      ],
    },
  ],
};

// Walks the tree along the hash path. Returns the nodes from the root down and the first slug
// that did not match (or null when the whole path is known).
export function resolvePath(hash, tree = AIRSPACE) {
  const slugs = String(hash ?? '').replace(/^#?\/?/, '').split('/').filter(Boolean);
  const nodes = [{ node: tree, url: '#/' }];
  for (const slug of slugs) {
    const parent = nodes[nodes.length - 1];
    const child = (parent.node.children ?? []).find((item) => item.slug === slug);
    if (!child) return { nodes, missing: slug };
    nodes.push({ node: child, url: `${parent.url}${child.slug}/` });
  }
  return { nodes, missing: null };
}

if (typeof document !== 'undefined') {
  const byId = (id) => document.getElementById(id);
  const nav = new DroneDeliverySkywayBreadcrumbNav({ trailList: byId('sk-trail') });
  const title = byId('sk-node-title');
  const children = byId('sk-children');
  const upButton = byId('sk-up');
  const recentList = byId('sk-recent');

  const link = (href, text) => {
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.textContent = text;
    return anchor;
  };

  const show = (moveFocus) => {
    const { nodes, missing } = resolvePath(decodeURIComponent(location.hash));
    const here = nodes[nodes.length - 1];
    nav.syncPath(nodes.map((item, index) => ({ segment: index === 0 ? ROOT_ROUTE.segment : item.node.name, url: item.url })));
    if (nav.recent.length === 0) nav.logVisit();
    nav.renderTrail();

    byId('sk-missing').hidden = missing === null;
    if (missing !== null) byId('sk-missing').textContent = `"${missing}" is not in this sample network, so you are on ${here.node.name} instead.`;
    document.title = `${here.node.name} | Skyway Express - Airspace Breadcrumbs`;
    byId('sk-kind').textContent = here.node.kind;
    byId('sk-level').textContent = nav.depth === 0 ? 'Top level' : `Level ${nav.depth}`;
    title.textContent = here.node.name;
    byId('sk-node-note').textContent = here.node.note;

    const kids = here.node.children ?? [];
    children.replaceChildren(...kids.map((child) => {
      const item = document.createElement('li');
      const anchor = link(`${here.url}${child.slug}/`, child.name);
      // Drilling down pushes the crumb right away; the hashchange that follows finds the trail
      // already in place and leaves it alone.
      anchor.addEventListener('click', () => nav.pushRoute(child.name, anchor.getAttribute('href')));
      const kind = document.createElement('span');
      kind.className = 'sk-kind sk-kind-small';
      kind.textContent = child.kind;
      const note = document.createElement('span');
      note.className = 'sk-child-note';
      note.textContent = child.note;
      item.append(anchor, kind, note);
      return item;
    }));
    byId('sk-children-empty').hidden = kids.length > 0;
    byId('sk-children-title').hidden = kids.length === 0;

    upButton.hidden = nav.depth === 0;
    if (nav.depth > 0) byId('sk-up-label').textContent = nav.trail[nav.depth - 1].segment;

    const others = nav.getRecent().filter((entry) => entry.url !== nav.current.url);
    recentList.replaceChildren(...others.map((entry) => {
      const item = document.createElement('li');
      const where = document.createElement('span');
      where.textContent = entry.parents.join(' / ') || 'Top level';
      item.append(link(entry.url, entry.segment), where);
      return item;
    }));
    byId('sk-recent-empty').hidden = others.length > 0;

    if (moveFocus) title.focus();
  };

  upButton.addEventListener('click', () => {
    if (nav.popRoute()) location.hash = nav.current.url.slice(1);
  });
  window.addEventListener('hashchange', () => show(true));
  show(false);
}

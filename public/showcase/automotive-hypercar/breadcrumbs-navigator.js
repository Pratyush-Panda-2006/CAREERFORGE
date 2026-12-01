// Apex Zero explorer breadcrumbs: a trail from the model home down to the page you are on,
// plus a short "recently viewed" stack. AutomotiveHypercarBreadcrumbNav holds the state and
// only touches the DOM in renderTrail(), which takes the list element as an argument.

const SVG_NS = 'http://www.w3.org/2000/svg';
// A small car-garage style home glyph.
const HOME_PATH = 'M12 3 2.5 10.2V21h7v-6h5v6h7V10.2L12 3Z';

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

export class AutomotiveHypercarBreadcrumbNav {
  #quiet = false;

  constructor({ home = { segment: 'Apex Zero', url: '#/' }, recentLimit = 5, list = null, onChange = () => {} } = {}) {
    this.home = { segment: clean(home.segment) || 'Home', url: clean(home.url) || '#/' };
    this.stack = [this.home];
    this.recent = [];
    this.recentLimit = Math.max(1, Math.floor(recentLimit) || 5);
    this.list = list;
    this.onChange = onChange;
  }

  get current() {
    return this.stack[this.stack.length - 1];
  }

  get depth() {
    return this.stack.length - 1;
  }

  // Goes one level deeper. A url that is already on the trail cuts the trail back to it, so the
  // trail never loops. Returns false for a blank segment or url, or when it is the current page.
  pushRoute(segment, url) {
    const name = clean(segment);
    const href = clean(url);
    if (!name || !href || href === this.current.url) return false;
    const onTrail = this.stack.findIndex((crumb) => crumb.url === href);
    if (onTrail >= 0) this.stack = this.stack.slice(0, onTrail + 1);
    else this.stack = [...this.stack, { segment: name, url: href }];
    this.#changed();
    return true;
  }

  // Goes up one level and returns the crumb that was left. The home crumb is never removed.
  popRoute() {
    if (this.stack.length === 1) return null;
    const left = this.stack[this.stack.length - 1];
    this.stack = this.stack.slice(0, -1);
    this.#changed();
    return left;
  }

  // Jumps straight back to a parent on the trail (index 0 is home). Returns the crumbs it removed.
  jumpTo(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.depth) return [];
    const removed = [];
    this.#batch(() => {
      while (this.stack.length > index + 1) removed.unshift(this.popRoute());
    });
    return removed;
  }

  // Brings the trail in line with a full path (home first), for example after the browser's
  // Back button. Keeps the shared start, pops the rest, pushes the new levels, and records
  // only the final page in the recent list.
  followPath(crumbs) {
    if (!Array.isArray(crumbs) || clean(crumbs[0]?.url) !== this.home.url) return false;
    const before = this.stack.map((crumb) => crumb.url).join(' ');
    let shared = 1;
    while (shared < this.stack.length && shared < crumbs.length && this.stack[shared].url === clean(crumbs[shared]?.url)) shared += 1;
    this.#batch(() => {
      while (this.stack.length > shared) this.popRoute();
      for (const crumb of crumbs.slice(shared)) {
        if (!this.pushRoute(crumb?.segment, crumb?.url)) break;
      }
    });
    return this.stack.map((crumb) => crumb.url).join(' ') !== before;
  }

  clearRecent() {
    this.recent = [];
    this.onChange(this);
  }

  // Draws the trail into an <ol>. The first item is the home icon link, chevrons come from CSS,
  // and the last item is the active page pill with aria-current="page".
  renderTrail(list = this.list) {
    if (!list?.ownerDocument) return 0;
    const doc = list.ownerDocument;
    const last = this.stack.length - 1;
    const items = this.stack.map((crumb, index) => {
      const item = doc.createElement('li');
      item.className = 'bc-item';
      const link = doc.createElement('a');
      link.href = crumb.url;
      link.className = 'bc-link';
      if (index === 0) {
        link.className += ' bc-home';
        const icon = doc.createElementNS(SVG_NS, 'svg');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('aria-hidden', 'true');
        icon.setAttribute('focusable', 'false');
        const path = doc.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', HOME_PATH);
        icon.append(path);
        const text = doc.createElement('span');
        text.className = 'bc-home-text';
        text.textContent = crumb.segment;
        link.append(icon, text);
      } else {
        link.textContent = crumb.segment;
      }
      if (index === last) {
        link.className += ' bc-current';
        link.setAttribute('aria-current', 'page');
      }
      item.append(link);
      return item;
    });
    list.replaceChildren(...items);
    return items.length;
  }

  #batch(work) {
    const before = this.current.url;
    this.#quiet = true;
    try {
      work();
    } finally {
      this.#quiet = false;
    }
    if (this.current.url !== before) this.#changed();
  }

  // Newest first, each page once, capped at recentLimit. Each entry keeps its full trail.
  #changed() {
    if (this.#quiet) return;
    const page = { ...this.current, trail: this.stack.map((crumb) => crumb.segment) };
    this.recent = [page, ...this.recent.filter((entry) => entry.url !== page.url)].slice(0, this.recentLimit);
    this.onChange(this);
  }
}

// The explorer's map. The path doubles as the hash route, so links, Back and Forward all work.
// section points at the matching block on the main Apex Zero page.
export const PAGES = {
  '/': { title: 'Apex Zero', summary: 'All-electric hypercar concept: 1,900 hp, all-wheel torque vectoring and 0 to 60 mph in 1.74 s. Pick an area to explore.' },
  '/performance': { title: 'Performance', summary: 'Launch, cornering and lap tools for the quad-motor drivetrain.' },
  '/performance/launch-control': { title: 'Launch control', section: 'launch-control', summary: 'The 0 to 60 mph simulator with a staging tree and a live G-meter, built around the 1.74 second run.' },
  '/performance/torque-vectoring': { title: 'Torque vectoring', section: 'torque-vectoring', summary: 'Set up a high-speed corner and watch yaw response, left-to-right motor torque transfer, tire slip and grip use. It is an illustrative model, not measured test data.' },
  '/performance/lap-simulator': { title: 'Lap simulator', section: 'lap-simulator', summary: 'Pick a circuit profile, tire compound and surface, then watch the three sector times fill in.' },
  '/performance/lap-simulator/nordschleife': { title: 'Nordschleife', section: 'lap-simulator', summary: 'The Nürburgring Nordschleife profile. Pick it in the Circuit menu, then swap between soft slick, medium and wet tires to see the sectors move.' },
  '/performance/lap-simulator/silverstone': { title: 'Silverstone', section: 'lap-simulator', summary: 'The Silverstone profile. Switch the surface between dry and wet to see what the rain costs in each sector.' },
  '/performance/lap-simulator/laguna-seca': { title: 'Laguna Seca', section: 'lap-simulator', summary: 'The Laguna Seca profile. Set playback to 10x, 30x or 60x to watch the lap slower or faster.' },
  '/aero': { title: 'Aerodynamics', summary: 'Downforce and drag: the wind tunnel and the active rear wing.' },
  '/aero/wind-tunnel': { title: 'Virtual wind tunnel', section: 'wind-tunnel', summary: 'Switch the active aero wing and push the wind speed to see drag and downforce change. A simplified model, not a CFD result.' },
  '/aero/rear-wing': { title: 'Active rear wing', section: 'activeWingTelemetry', summary: 'Angle-of-attack telemetry with preset aero profiles, from DRS low drag upward.' },
  '/energy': { title: 'Energy', summary: 'Range, charging and brake regen for the 130 kWh pack.' },
  '/energy/range': { title: 'Range estimator', section: 'ev-range-estimator', summary: 'Plan a road trip with climate control draw, regen recovery, weather and hills in the mix.' },
  '/energy/charging': { title: 'Charging 10 to 80%', section: 'charging-comparison', summary: 'Illustrative recharge times for the 130 kWh pack, from Level 2 AC at 11 kW up to 800V DC at 350 kW.' },
  '/energy/regen': { title: 'Regenerative braking', section: 'regenSimulator', summary: 'The KERS simulator: pick a regen calibration level and watch deceleration and recovered energy.' },
  '/configurator': { title: 'Configurator', section: 'configurator', summary: 'Spec your allocation in three steps, with a 360 degree view of the car.' },
  '/configurator/paint': { title: 'Exterior paint', section: 'configurator', summary: 'Step 1: the paint finish, starting from Stealth Black in satin carbon weave with an anti-static ceramic coat.' },
  '/configurator/wheels': { title: 'Wheels', section: 'configurator', summary: 'Step 2: the wheel design, starting from the Aero-Turbine.' },
  '/configurator/calipers': { title: 'Brake calipers', section: 'configurator', summary: 'Step 3: caliper colour and extras like the Track Aerodynamics Package and Cyber Laser Matrix headlights.' },
  '/compare': { title: 'Performance matrix', section: 'comparator', summary: 'The Apex Zero next to the Bugatti Chiron Super Sport 300+, Koenigsegg Jesko Attack and SSC Tuatara.' },
};

export function parentOf(path) {
  if (path === '/') return null;
  const cut = path.lastIndexOf('/');
  return cut <= 0 ? '/' : path.slice(0, cut);
}

export const childrenOf = (path) => Object.keys(PAGES).filter((key) => key !== '/' && parentOf(key) === path);

// Full crumb list from home down to path, or null for a path that is not on the map.
export function crumbsFor(path) {
  if (!PAGES[path]) return null;
  const chain = [];
  for (let at = path; at !== null; at = parentOf(at)) chain.unshift({ segment: PAGES[at].title, url: `#${at}` });
  return chain;
}

function mount() {
  const trail = document.getElementById('bc-trail');
  if (!trail) return;
  const $ = (id) => document.getElementById(id);
  const title = $('bc-title');
  const nav = new AutomotiveHypercarBreadcrumbNav({ home: { segment: PAGES['/'].title, url: '#/' }, list: trail });

  const linkTo = (path, text) => {
    const link = document.createElement('a');
    link.href = `#${path}`;
    link.textContent = text;
    return link;
  };

  const draw = () => {
    const path = nav.current.url.slice(1) || '/';
    const page = PAGES[path];
    nav.renderTrail();
    title.textContent = page.title;
    $('bc-depth').textContent = nav.depth === 0 ? 'Top level' : `Level ${nav.depth} of the explorer`;
    $('bc-summary').textContent = page.summary;

    const kids = childrenOf(path);
    $('bc-children-block').hidden = kids.length === 0;
    $('bc-children').replaceChildren(...kids.map((kid) => {
      const item = document.createElement('li');
      item.append(linkTo(kid, PAGES[kid].title));
      return item;
    }));

    const section = $('bc-section');
    section.hidden = !page.section;
    if (page.section) section.href = `index.html#${page.section}`;
    $('bc-up').disabled = nav.depth === 0;

    $('bc-recent').replaceChildren(...nav.recent.map((entry) => {
      const item = document.createElement('li');
      const link = linkTo(entry.url.slice(1), entry.segment);
      if (entry.url === nav.current.url) link.setAttribute('aria-current', 'page');
      const where = document.createElement('span');
      where.className = 'bc-where';
      where.textContent = entry.trail.slice(0, -1).join(' / ') || 'Top level';
      item.append(link, where);
      return item;
    }));
    $('bc-clear').disabled = nav.recent.length === 0;
    document.title = `${page.title} | Apex Zero explorer`;
  };

  // The hash is the source of truth: crumb links, child links, recent links and Back/Forward all
  // change it, and this brings the trail in line. Unknown hashes fall back to the top level.
  const sync = ({ focus }) => {
    let path = '';
    try {
      path = decodeURIComponent(location.hash.slice(1)) || '/';
    } catch {
      // A malformed escape like "#/%E0" is treated as an unknown page.
    }
    const crumbs = crumbsFor(path);
    if (!crumbs) {
      history.replaceState(null, '', '#/');
      nav.followPath(crumbsFor('/'));
    } else {
      nav.followPath(crumbs);
    }
    draw();
    if (focus) title.focus();
  };

  const goUp = () => {
    if (nav.depth === 0) return;
    location.hash = nav.stack[nav.depth - 1].url;
  };

  window.addEventListener('hashchange', () => sync({ focus: true }));
  $('bc-up').addEventListener('click', goUp);
  $('bc-clear').addEventListener('click', () => {
    nav.clearRecent();
    draw();
    $('bc-up').disabled ? title.focus() : $('bc-up').focus();
  });
  document.addEventListener('keydown', (event) => {
    if (event.altKey && event.key === 'ArrowUp') {
      event.preventDefault();
      goUp();
    }
  });

  sync({ focus: false });
}

if (typeof document !== 'undefined') mount();

const HOME_ICON = 'M3 11.5 12 4l9 7.5M5.5 9.5V20h5v-5.5h3V20h5V9.5';

export class VirtualMuseum3dBreadcrumbNav {
  // `start` is an optional path below home to open on, for example one read from the URL.
  constructor({ home = { segment: 'Lobby', url: '#/' }, start = [], historyLimit = 6, onChange = () => {} } = {}) {
    this.home = { segment: home.segment, url: home.url };
    this.trail = [this.home, ...start.map((crumb) => ({ segment: crumb.segment, url: crumb.url }))];
    this.historyLimit = historyLimit;
    this.history = [this.snapshot()];
    this.onChange = onChange;
  }

  get current() {
    return this.trail[this.trail.length - 1];
  }

  // Opening a room that is already on the trail cuts the trail back to it, so a crumb never shows up twice.
  pushRoute(segment, url) {
    const name = String(segment ?? '').trim();
    const href = String(url ?? '').trim();
    if (!name || !href) return false;
    const index = this.trail.findIndex((crumb) => crumb.url === href);
    this.trail = index >= 0 ? this.trail.slice(0, index + 1) : [...this.trail, { segment: name, url: href }];
    this.record();
    return true;
  }

  // Goes up one level. Returns the crumb that was left, or null when already in the lobby.
  popRoute() {
    if (this.trail.length === 1) return null;
    const left = this.current;
    this.trail = this.trail.slice(0, -1);
    this.record();
    return left;
  }

  // Jumps back to a crumb that is on the trail right now (used by the crumb links).
  jumpTo(url) {
    const index = this.trail.findIndex((crumb) => crumb.url === url);
    if (index < 0) return false;
    if (index === this.trail.length - 1) return true;
    this.trail = this.trail.slice(0, index + 1);
    this.record();
    return true;
  }

  // Brings back the whole path of a recently viewed room, even from another wing.
  restore(url) {
    const entry = this.history.find((item) => item.url === url);
    if (!entry) return false;
    this.trail = entry.path.map((crumb) => ({ ...crumb }));
    this.record();
    return true;
  }

  snapshot() {
    const page = this.current;
    return { segment: page.segment, url: page.url, path: this.trail.map((crumb) => ({ ...crumb })) };
  }

  // Newest first, each room once, capped at historyLimit.
  record() {
    const entry = this.snapshot();
    this.history = [entry, ...this.history.filter((item) => item.url !== entry.url)].slice(0, this.historyLimit);
    this.onChange(this.current);
  }

  renderTrail(list) {
    const doc = list.ownerDocument;
    const last = this.trail.length - 1;
    const items = this.trail.map((crumb, i) => {
      const item = doc.createElement('li');
      const link = doc.createElement('a');
      link.href = crumb.url;
      link.className = 'crumb';
      if (i === 0) {
        link.classList.add('crumb-home');
        link.append(homeIcon(doc));
      }
      const label = doc.createElement('span');
      label.textContent = crumb.segment;
      link.append(label);
      if (i === last) link.setAttribute('aria-current', 'page');
      link.addEventListener('click', (event) => {
        event.preventDefault();
        this.jumpTo(crumb.url);
      });
      item.append(link);
      return item;
    });
    list.replaceChildren(...items);
    return items.length;
  }
}

function homeIcon(doc) {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', HOME_ICON);
  svg.append(path);
  return svg;
}

// Demo floor plan: wings hold rooms, rooms hold the artifacts on display.
const FLOOR_PLAN = {
  'Egyptian Antiquities': {
    note: 'Ground floor, east wing.',
    'Old Kingdom Hall': { note: 'Limestone and painted wood, roughly 2700 to 2200 BCE.', items: ['Seated scribe figure', 'Painted false door', 'Offering table'] },
    'Papyrus Room': { note: 'Low light room for scrolls and ink drawings.', items: ['Book of the Dead scroll', 'Scribal palette'] },
  },
  'Greek and Roman Sculpture': {
    note: 'First floor, south wing.',
    'Marble Gallery': { note: 'Full size statues scanned in 3D for close inspection.', items: ['Winged victory cast', 'Athlete torso'] },
    'Bronze Room': { note: 'Small cast figures and tools.', items: ['Horse figurine', 'Oil lamp'] },
  },
  'Renaissance Paintings': {
    note: 'Second floor, grand corridor.',
    'Italian Panels': { note: 'Tempera on wood panels.', items: ['Annunciation panel', 'Portrait of a merchant'] },
    'Northern Studio': { note: 'Oil on oak, with infrared underdrawing views.', items: ['River landscape', 'Still life with lemons'] },
  },
};

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Children of the node at the end of the trail, as { segment, url } pairs.
function childrenOf(trail) {
  let node = FLOOR_PLAN;
  for (const crumb of trail.slice(1)) {
    if (Array.isArray(node.items)) return { note: '', list: [] };
    node = node[crumb.segment] ?? {};
  }
  const base = trail[trail.length - 1].url.replace(/\/$/, '');
  const names = Array.isArray(node.items) ? node.items : Object.keys(node).filter((key) => key !== 'note');
  return {
    note: node.note ?? '',
    list: names.map((name) => ({ segment: name, url: `${base}/${slug(name)}` })),
  };
}

const KIND = ['Wings', 'Rooms in this wing', 'On display in this room', ''];

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const HOME = { segment: 'Lobby', url: '#/' };

  // A reload or a shared link like #/egyptian-antiquities/papyrus-room opens on that room.
  const pathFromHash = () => {
    const path = [];
    for (const part of location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)) {
      const match = childrenOf([HOME, ...path]).list.find((child) => child.url.endsWith(`/${part}`));
      if (!match) break;
      path.push(match);
    }
    return path;
  };

  const show = () => {
    const depth = nav.trail.length - 1;
    const { note, list } = childrenOf(nav.trail);
    nav.renderTrail($('trail'));
    $('room').textContent = nav.current.segment;
    $('room-note').textContent = depth === 0
      ? 'Pick a wing to start your tour. The trail above keeps track of where you are.'
      : depth === 3 ? 'Artifact view. Use the trail or "Up one level" to keep exploring.' : note;
    $('children-title').textContent = KIND[depth];
    $('children-title').hidden = list.length === 0;
    $('children').replaceChildren(...list.map((child) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = child.segment;
      button.addEventListener('click', () => nav.pushRoute(child.segment, child.url));
      item.append(button);
      return item;
    }));
    $('up').disabled = depth === 0;
    $('history').replaceChildren(...nav.history.map((entry) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'link-button';
      button.textContent = entry.segment;
      button.title = entry.path.map((crumb) => crumb.segment).join(' / ');
      if (entry.url === nav.current.url) button.setAttribute('aria-current', 'page');
      button.addEventListener('click', () => nav.restore(entry.url));
      item.append(button);
      return item;
    }));
  };

  // Focus moves to the room heading, because the button that was pressed is usually gone after a re-render.
  const nav = new VirtualMuseum3dBreadcrumbNav({
    home: HOME,
    start: pathFromHash(),
    onChange: (page) => {
      show();
      history.replaceState(null, '', page.url);
      $('room').focus();
    },
  });

  $('up').addEventListener('click', () => nav.popRoute());
  show();
}

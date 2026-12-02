// CINE-STREAM breadcrumbs: where you are in the lounge map, plus a stack of recently viewed pages.
// StreamingCinemaHubBreadcrumbNav holds the state and never touches the page by itself;
// renderTrail() is handed an <ol>, so the tests can pass a small fake one.

const SVG_NS = 'http://www.w3.org/2000/svg';
// Clapperboard outline used as the home crumb icon.
const HOME_ICON = 'M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9Zm-.4-2.2L18.7 3l.7 2.6L4.3 9.4 3.6 6.8Zm5.3-1.4 2.6 2.7m1.6-4 2.6 2.7';

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

export class StreamingCinemaHubBreadcrumbNav {
  constructor({ root = { segment: 'Lobby', url: '#/' }, maxHistory = 5, list = null, onNavigate = () => {} } = {}) {
    this.root = { segment: clean(root.segment) || 'Lobby', url: clean(root.url) || '#/' };
    this.stack = [this.root];
    this.history = [];
    this.maxHistory = Math.max(1, Math.floor(maxHistory) || 1);
    this.list = list;
    this.onNavigate = onNavigate;
  }

  get depth() {
    return this.stack.length - 1;
  }

  get active() {
    return this.stack[this.stack.length - 1];
  }

  get parent() {
    return this.stack.length > 1 ? this.stack[this.stack.length - 2] : null;
  }

  // Opens a page one level below the active one and returns true.
  // If the url is already somewhere on the trail, the trail is cut back to it instead,
  // so the same page never shows up twice. Blank input, or the page you are on, returns false.
  pushRoute(segment, url, { remember = true } = {}) {
    const name = clean(segment);
    const href = clean(url);
    if (!name || !href || href === this.active.url) return false;
    const at = this.stack.findIndex((crumb) => crumb.url === href);
    this.stack = at >= 0 ? this.stack.slice(0, at + 1) : [...this.stack, { segment: name, url: href }];
    if (remember) this.remember();
    return true;
  }

  // Steps up to the parent and returns the crumb it left, or null in the Lobby.
  popRoute({ remember = true } = {}) {
    if (this.stack.length < 2) return null;
    const left = this.active;
    this.stack = this.stack.slice(0, -1);
    if (remember) this.remember();
    return left;
  }

  // Moves to any page given its full path from the Lobby down. It pops back to the
  // shared parent, pushes the rest, and only the page you end up on goes into history.
  openPath(crumbs) {
    if (!Array.isArray(crumbs) || !crumbs.length || clean(crumbs[0]?.url) !== this.root.url) return false;
    const before = this.active.url;
    let keep = 1;
    while (keep < this.stack.length && keep < crumbs.length && this.stack[keep].url === clean(crumbs[keep]?.url)) keep += 1;
    while (this.stack.length > keep) this.popRoute({ remember: false });
    for (const crumb of crumbs.slice(keep)) {
      if (!this.pushRoute(crumb?.segment, crumb?.url, { remember: false })) break;
    }
    if (this.active.url === before) return false;
    this.remember();
    return true;
  }

  // History stack: newest on top, each page once, at most maxHistory entries.
  // Each entry keeps the names of its parents so the list can say where it lives.
  remember() {
    const page = this.active;
    const entry = { segment: page.segment, url: page.url, parents: this.stack.slice(0, -1).map((crumb) => crumb.segment) };
    this.history = [entry, ...this.history.filter((item) => item.url !== page.url)].slice(0, this.maxHistory);
    this.onNavigate(page, this);
  }

  clearHistory() {
    this.history = this.history.filter((item) => item.url === this.active.url);
  }

  // Fills the <ol>: a clapperboard home link first, then one link per level.
  // The last link is the active page pill with aria-current="page". Chevrons are CSS only.
  renderTrail(list = this.list) {
    if (!list) return 0;
    const doc = list.ownerDocument;
    const lastIndex = this.stack.length - 1;
    const items = this.stack.map((crumb, index) => {
      const item = doc.createElement('li');
      item.className = 'sc-crumb';
      const link = doc.createElement('a');
      link.href = crumb.url;
      const classes = [];
      if (index === 0) {
        classes.push('sc-crumb-home');
        const icon = doc.createElementNS(SVG_NS, 'svg');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('aria-hidden', 'true');
        icon.setAttribute('focusable', 'false');
        const path = doc.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', HOME_ICON);
        icon.append(path);
        const text = doc.createElement('span');
        text.className = 'sc-home-text';
        text.textContent = crumb.segment;
        link.append(icon, text);
      } else {
        link.textContent = crumb.segment;
      }
      if (index === lastIndex) {
        classes.push('sc-crumb-active');
        link.setAttribute('aria-current', 'page');
      }
      link.className = classes.join(' ');
      item.append(link);
      return item;
    });
    list.replaceChildren(...items);
    return items.length;
  }
}

// Demo lounge map. The keys double as hash routes, so crumbs, Back/Forward and deep links all work.
// Film titles are sample entries for this demo, not a real catalogue.
export const LOUNGE_MAP = {
  '/': { title: 'Lobby', blurb: 'Start here. Pick a room to browse the festival lineup, genres, watch parties or your own lounge.' },
  '/festival': { title: 'Festival lineup', blurb: 'This season\'s indie festival programme, split into competition strands.' },
  '/festival/narrative': { title: 'Narrative competition', blurb: 'Feature-length fiction from first and second time directors.' },
  '/festival/narrative/paper-lanterns': { title: 'Paper Lanterns', blurb: 'Sample entry. A night market drama, 104 min, streams in 4K HDR with English subtitles.' },
  '/festival/narrative/paper-lanterns/screening': { title: 'Screening room', blurb: 'Pick a 4K or 1080p stream and see the next scheduled start time.' },
  '/festival/narrative/salt-roads': { title: 'Salt Roads', blurb: 'Sample entry. A road movie across a dried-up lake, 96 min.' },
  '/festival/documentary': { title: 'Documentary', blurb: 'True stories, from tiny portraits to big investigations.' },
  '/festival/documentary/last-projectionist': { title: 'The Last Projectionist', blurb: 'Sample entry. A small-town cinema runs its final reel of 35mm film, 82 min.' },
  '/festival/shorts': { title: 'Shorts block', blurb: 'Six short films under 20 minutes each, played back to back.' },
  '/genres': { title: 'Genres', blurb: 'Browse the whole library by mood instead of by festival strand.' },
  '/genres/drama': { title: 'Drama', blurb: 'Character pieces and slow burners.' },
  '/genres/sci-fi': { title: 'Sci-fi', blurb: 'Low budget, big ideas.' },
  '/genres/animation': { title: 'Animation', blurb: 'Hand drawn, stop motion and everything between.' },
  '/watch-parties': { title: 'Watch parties', blurb: 'Synchronised rooms where everyone presses play at the same moment.' },
  '/watch-parties/friday-premiere': { title: 'Friday premiere', blurb: 'The weekly premiere room. Playback stays in sync for every guest.' },
  '/watch-parties/friday-premiere/chat': { title: 'Lounge chat', blurb: 'Talk about the film without spoiling it for people a few seconds behind.' },
  '/watch-parties/friday-premiere/ratings': { title: 'Audience ratings', blurb: 'Star ratings guests left after the credits rolled.' },
  '/my-lounge': { title: 'My lounge', blurb: 'Your own corner: watchlist and playback settings.' },
  '/my-lounge/watchlist': { title: 'Watchlist', blurb: 'Films you saved for later.' },
  '/my-lounge/playback': { title: 'Playback settings', blurb: 'Default stream quality, subtitles and autoplay.' },
};

export function parentOf(path) {
  if (path === '/') return null;
  const cut = path.lastIndexOf('/');
  return cut <= 0 ? '/' : path.slice(0, cut);
}

// '#/festival/shorts' -> { found: true, chain: ['/', '/festival', '/festival/shorts'] }.
// Anything not in the map falls back to the Lobby with found: false.
export function resolveHash(hash, map = LOUNGE_MAP) {
  const raw = String(hash || '').replace(/^#/, '').replace(/\/+$/, '') || '/';
  const found = Object.hasOwn(map, raw);
  const chain = [];
  for (let path = found ? raw : '/'; path !== null; path = parentOf(path)) chain.unshift(path);
  return { found, chain };
}

function mount() {
  const byId = (id) => document.getElementById(id);
  const heading = byId('sc-title');
  const blurb = byId('sc-blurb');
  const level = byId('sc-level');
  const rooms = byId('sc-rooms');
  const roomsBlock = byId('sc-rooms-block');
  const recent = byId('sc-recent');
  const upButton = byId('sc-up');
  const status = byId('sc-status');
  let focusHeading = false;

  const nav = new StreamingCinemaHubBreadcrumbNav({ list: byId('sc-trail') });
  const pathOf = (crumb) => crumb.url.replace(/^#/, '');
  const linkTo = (href, text) => Object.assign(document.createElement('a'), { href, textContent: text });

  function render() {
    const path = pathOf(nav.active);
    const page = LOUNGE_MAP[path];
    nav.renderTrail();
    document.title = `${page.title} | CINE-STREAM Breadcrumbs`;
    heading.textContent = page.title;
    blurb.textContent = page.blurb;
    level.textContent = nav.depth === 0 ? 'Lobby' : `Level ${nav.depth} of the lounge map`;
    upButton.disabled = nav.depth === 0;
    upButton.textContent = nav.parent ? `Up to ${nav.parent.segment}` : 'Already in the Lobby';

    const kids = Object.keys(LOUNGE_MAP).filter((key) => parentOf(key) === path);
    roomsBlock.hidden = kids.length === 0;
    rooms.replaceChildren(...kids.map((key) => {
      const item = document.createElement('li');
      item.append(linkTo(`#${key}`, LOUNGE_MAP[key].title));
      return item;
    }));

    // The active page is already in the trail, so the stack lists the others.
    const others = nav.history.filter((entry) => entry.url !== nav.active.url);
    if (!others.length) {
      const empty = Object.assign(document.createElement('li'), { className: 'sc-empty', textContent: 'Nothing yet. Pages you open land here.' });
      recent.replaceChildren(empty);
    } else {
      recent.replaceChildren(...others.map((entry) => {
        const item = document.createElement('li');
        const where = Object.assign(document.createElement('span'), { className: 'sc-where', textContent: entry.parents.join(' / ') });
        item.append(linkTo(entry.url, entry.segment), where);
        return item;
      }));
    }

    if (focusHeading) heading.focus();
    focusHeading = false;
  }

  function syncTo(hash) {
    const { found, chain } = resolveHash(hash);
    status.textContent = found ? '' : 'That page is not in the lounge map, so you are back in the Lobby.';
    // Swap a broken address for the Lobby one without adding a history entry.
    if (!found) history.replaceState(null, '', '#/');
    return nav.openPath(chain.map((key) => ({ segment: LOUNGE_MAP[key].title, url: `#${key}` })));
  }

  window.addEventListener('hashchange', () => {
    focusHeading = true;
    syncTo(location.hash);
    render();
  });

  upButton.addEventListener('click', () => {
    if (!nav.popRoute()) return;
    focusHeading = true;
    // Keep the address bar in step; the hashchange that follows finds nothing left to do.
    location.hash = nav.active.url;
    render();
  });

  byId('sc-clear').addEventListener('click', () => {
    nav.clearHistory();
    status.textContent = 'Recently viewed list cleared.';
    render();
  });

  // The first page counts as viewed, even when it is the Lobby.
  if (!syncTo(location.hash)) nav.remember();
  render();
}

if (typeof document !== 'undefined') mount();

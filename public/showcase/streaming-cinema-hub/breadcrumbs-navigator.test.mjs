import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StreamingCinemaHubBreadcrumbNav, LOUNGE_MAP, parentOf, resolveHash } from './breadcrumbs-navigator.js';

// Tiny stand-in for the DOM: enough for renderTrail to build list items, links and an svg.
function fakeDoc() {
  const doc = {};
  const node = (tag) => ({
    tagName: tag.toUpperCase(),
    ownerDocument: doc,
    attrs: {},
    children: [],
    className: '',
    href: '',
    text: '',
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; },
    append(...kids) { this.children.push(...kids); },
    replaceChildren(...kids) { this.children = kids; },
    set textContent(value) { this.text = String(value); this.children = []; },
    get textContent() { return this.text + this.children.map((kid) => kid.textContent || '').join(''); },
  });
  doc.createElement = node;
  doc.createElementNS = (_ns, tag) => node(tag);
  return doc;
}

const names = (nav) => nav.stack.map((crumb) => crumb.segment);
const path = (...keys) => keys.map((key) => ({ segment: LOUNGE_MAP[key].title, url: `#${key}` }));

test('starts in the Lobby with nothing in history', () => {
  const nav = new StreamingCinemaHubBreadcrumbNav();
  assert.deepEqual(nav.stack, [{ segment: 'Lobby', url: '#/' }]);
  assert.equal(nav.depth, 0);
  assert.equal(nav.parent, null);
  assert.deepEqual(nav.history, []);
});

test('pushRoute goes one level deeper and records the view', () => {
  const seen = [];
  const nav = new StreamingCinemaHubBreadcrumbNav({ onNavigate: (page) => seen.push(page.segment) });
  assert.equal(nav.pushRoute('Festival lineup', '#/festival'), true);
  assert.equal(nav.pushRoute('  Shorts block ', ' #/festival/shorts '), true);
  assert.deepEqual(names(nav), ['Lobby', 'Festival lineup', 'Shorts block']);
  assert.equal(nav.active.url, '#/festival/shorts', 'url is trimmed');
  assert.equal(nav.parent.segment, 'Festival lineup');
  assert.equal(nav.depth, 2);
  assert.deepEqual(seen, ['Festival lineup', 'Shorts block']);
  assert.deepEqual(nav.history[0], { segment: 'Shorts block', url: '#/festival/shorts', parents: ['Lobby', 'Festival lineup'] });
});

test('pushRoute refuses blank input and the page you are already on', () => {
  const nav = new StreamingCinemaHubBreadcrumbNav();
  assert.equal(nav.pushRoute('', '#/genres'), false);
  assert.equal(nav.pushRoute('Genres', '   '), false);
  assert.equal(nav.pushRoute(undefined, null), false);
  assert.equal(nav.pushRoute('Lobby again', '#/'), false);
  nav.pushRoute('Genres', '#/genres');
  assert.equal(nav.pushRoute('Genres', '#/genres'), false);
  assert.equal(nav.depth, 1);
  assert.equal(nav.history.length, 1);
});

test('pushRoute to a page already on the trail cuts back to it', () => {
  const nav = new StreamingCinemaHubBreadcrumbNav();
  nav.pushRoute('Watch parties', '#/watch-parties');
  nav.pushRoute('Friday premiere', '#/watch-parties/friday-premiere');
  nav.pushRoute('Lounge chat', '#/watch-parties/friday-premiere/chat');
  assert.equal(nav.pushRoute('Watch parties', '#/watch-parties'), true);
  assert.deepEqual(names(nav), ['Lobby', 'Watch parties']);
});

test('popRoute steps up one level at a time and stops at the Lobby', () => {
  const nav = new StreamingCinemaHubBreadcrumbNav();
  nav.pushRoute('My lounge', '#/my-lounge');
  nav.pushRoute('Watchlist', '#/my-lounge/watchlist');
  assert.deepEqual(nav.popRoute(), { segment: 'Watchlist', url: '#/my-lounge/watchlist' });
  assert.equal(nav.history[0].segment, 'My lounge', 'stepping up counts as viewing the parent');
  assert.equal(nav.popRoute().segment, 'My lounge');
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(names(nav), ['Lobby']);
});

test('history stack keeps each page once, newest first, up to maxHistory', () => {
  const nav = new StreamingCinemaHubBreadcrumbNav({ maxHistory: 3 });
  nav.pushRoute('Genres', '#/genres');
  nav.pushRoute('Drama', '#/genres/drama');
  nav.popRoute();
  nav.pushRoute('Sci-fi', '#/genres/sci-fi');
  nav.popRoute();
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Genres', 'Sci-fi', 'Drama']);
  nav.clearHistory();
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Genres'], 'clearing keeps only the page you are on');
});

test('openPath jumps across branches and only the target lands in history', () => {
  const nav = new StreamingCinemaHubBreadcrumbNav();
  assert.equal(nav.openPath(path('/', '/festival', '/festival/narrative', '/festival/narrative/paper-lanterns', '/festival/narrative/paper-lanterns/screening')), true);
  assert.equal(nav.depth, 4);
  assert.equal(nav.openPath(path('/', '/watch-parties', '/watch-parties/friday-premiere', '/watch-parties/friday-premiere/ratings')), true);
  assert.deepEqual(names(nav), ['Lobby', 'Watch parties', 'Friday premiere', 'Audience ratings']);
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Audience ratings', 'Screening room']);
  assert.deepEqual(nav.history[1].parents, ['Lobby', 'Festival lineup', 'Narrative competition', 'Paper Lanterns']);
  assert.equal(nav.openPath(path('/', '/watch-parties', '/watch-parties/friday-premiere', '/watch-parties/friday-premiere/ratings')), false, 'already there');
  assert.equal(nav.openPath([{ segment: 'Somewhere', url: '#/elsewhere' }]), false, 'must start at the Lobby');
  assert.equal(nav.openPath([]), false);
  assert.equal(nav.openPath(null), false);
});

test('renderTrail draws the home icon link, plain crumbs and aria-current on the active pill', () => {
  const doc = fakeDoc();
  const list = doc.createElement('ol');
  const nav = new StreamingCinemaHubBreadcrumbNav({ list });
  nav.pushRoute('Festival lineup', '#/festival');
  nav.pushRoute('Documentary', '#/festival/documentary');
  assert.equal(nav.renderTrail(), 3);
  const links = list.children.map((item) => item.children[0]);
  assert.deepEqual(list.children.map((item) => item.tagName), ['LI', 'LI', 'LI']);
  assert.deepEqual(links.map((link) => link.href), ['#/', '#/festival', '#/festival/documentary']);
  assert.equal(links[0].className, 'sc-crumb-home');
  assert.equal(links[0].children[0].tagName, 'SVG');
  assert.equal(links[0].children[0].getAttribute('aria-hidden'), 'true');
  assert.equal(links[0].textContent, 'Lobby', 'the icon link still has a text name');
  assert.deepEqual(links.map((link) => link.getAttribute('aria-current')), [null, null, 'page']);
  assert.equal(links[2].className, 'sc-crumb-active');
});

test('renderTrail treats markup in a segment as plain text and needs a list', () => {
  const doc = fakeDoc();
  const list = doc.createElement('ol');
  const nav = new StreamingCinemaHubBreadcrumbNav();
  assert.equal(nav.renderTrail(), 0, 'no list given');
  nav.renderTrail(list);
  assert.equal(list.children[0].children[0].className, 'sc-crumb-home sc-crumb-active', 'Lobby alone is the active page');
  nav.pushRoute('<img src=x onerror=alert(1)>', '#/odd');
  nav.renderTrail(list);
  const odd = list.children[1].children[0];
  assert.equal(odd.text, '<img src=x onerror=alert(1)>');
  assert.equal(odd.children.length, 0);
});

test('parentOf and resolveHash turn a hash into the chain of parent pages', () => {
  assert.equal(parentOf('/'), null);
  assert.equal(parentOf('/genres'), '/');
  assert.equal(parentOf('/festival/narrative/salt-roads'), '/festival/narrative');
  assert.deepEqual(resolveHash('#/festival/documentary/last-projectionist'), {
    found: true,
    chain: ['/', '/festival', '/festival/documentary', '/festival/documentary/last-projectionist'],
  });
  assert.deepEqual(resolveHash('#/my-lounge/'), { found: true, chain: ['/', '/my-lounge'] });
  assert.deepEqual(resolveHash('#/no-such-room'), { found: false, chain: ['/'] });
  assert.deepEqual(resolveHash(''), { found: true, chain: ['/'] });
});

test('every page in the lounge map has a parent that is also in the map', () => {
  for (const key of Object.keys(LOUNGE_MAP)) {
    const up = parentOf(key);
    if (up !== null) assert.ok(Object.hasOwn(LOUNGE_MAP, up), `${key} is missing its parent`);
    assert.ok(LOUNGE_MAP[key].title && LOUNGE_MAP[key].blurb, `${key} needs a title and blurb`);
  }
});

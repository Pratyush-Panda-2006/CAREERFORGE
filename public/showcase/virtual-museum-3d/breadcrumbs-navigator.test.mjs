import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VirtualMuseum3dBreadcrumbNav } from './breadcrumbs-navigator.js';

// Just enough of the DOM for renderTrail.
function fakeList() {
  const make = (tag) => {
    const node = { tag, children: [], attributes: {}, listeners: {}, classes: new Set(), textContent: '' };
    node.append = (...kids) => node.children.push(...kids);
    node.setAttribute = (name, value) => { node.attributes[name] = value; };
    node.addEventListener = (name, fn) => { node.listeners[name] = fn; };
    node.classList = { add: (name) => node.classes.add(name) };
    return node;
  };
  const ownerDocument = { createElement: make, createElementNS: (_ns, tag) => make(tag) };
  const list = { ownerDocument, items: [] };
  list.replaceChildren = (...items) => { list.items = items; };
  return list;
}

const names = (nav) => nav.trail.map((crumb) => crumb.segment);

const walkToPapyrus = (nav) => {
  nav.pushRoute('Egyptian Antiquities', '#/egyptian');
  nav.pushRoute('Papyrus Room', '#/egyptian/papyrus');
};

test('starts in the lobby with one history entry', () => {
  const nav = new VirtualMuseum3dBreadcrumbNav();
  assert.deepEqual(names(nav), ['Lobby']);
  assert.deepEqual(nav.history.map((entry) => entry.url), ['#/']);
});

test('pushRoute adds levels and popRoute never removes the lobby', () => {
  const seen = [];
  const nav = new VirtualMuseum3dBreadcrumbNav({ onChange: (page) => seen.push(page.segment) });
  walkToPapyrus(nav);
  assert.deepEqual(names(nav), ['Lobby', 'Egyptian Antiquities', 'Papyrus Room']);
  assert.equal(nav.popRoute().segment, 'Papyrus Room');
  assert.equal(nav.popRoute().segment, 'Egyptian Antiquities');
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(names(nav), ['Lobby']);
  assert.deepEqual(seen, ['Egyptian Antiquities', 'Papyrus Room', 'Egyptian Antiquities', 'Lobby']);
});

test('pushRoute rejects blank names or urls', () => {
  const nav = new VirtualMuseum3dBreadcrumbNav();
  assert.equal(nav.pushRoute('   ', '#/x'), false);
  assert.equal(nav.pushRoute('Bronze Room', ''), false);
  assert.equal(nav.pushRoute(undefined, undefined), false);
  assert.deepEqual(names(nav), ['Lobby']);
});

test('pushing a room already on the trail cuts back to it instead of repeating it', () => {
  const nav = new VirtualMuseum3dBreadcrumbNav();
  walkToPapyrus(nav);
  nav.pushRoute('Egyptian Antiquities', '#/egyptian');
  assert.deepEqual(names(nav), ['Lobby', 'Egyptian Antiquities']);
});

test('jumpTo only accepts crumbs that are on the trail', () => {
  const nav = new VirtualMuseum3dBreadcrumbNav();
  walkToPapyrus(nav);
  assert.equal(nav.jumpTo('#/greek'), false);
  assert.equal(nav.jumpTo('#/'), true);
  assert.deepEqual(names(nav), ['Lobby']);
});

test('history is newest first, unique and capped, and restore brings back the full path', () => {
  const nav = new VirtualMuseum3dBreadcrumbNav({ historyLimit: 3 });
  walkToPapyrus(nav);
  nav.jumpTo('#/');
  nav.pushRoute('Greek and Roman Sculpture', '#/greek');
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Greek and Roman Sculpture', 'Lobby', 'Papyrus Room']);

  assert.equal(nav.restore('#/egyptian/papyrus'), true);
  assert.deepEqual(names(nav), ['Lobby', 'Egyptian Antiquities', 'Papyrus Room']);
  assert.equal(nav.history[0].url, '#/egyptian/papyrus');
  assert.equal(nav.restore('#/nowhere'), false);
});

test('a start path from the URL opens on that room', () => {
  const nav = new VirtualMuseum3dBreadcrumbNav({ start: [{ segment: 'Renaissance Paintings', url: '#/renaissance' }] });
  assert.deepEqual(names(nav), ['Lobby', 'Renaissance Paintings']);
  assert.equal(nav.history[0].url, '#/renaissance');
});

test('renderTrail builds an ordered trail with a home icon and marks only the last crumb', () => {
  const nav = new VirtualMuseum3dBreadcrumbNav();
  walkToPapyrus(nav);
  const list = fakeList();
  assert.equal(nav.renderTrail(list), 3);

  const links = list.items.map((item) => item.children[0]);
  assert.deepEqual(links.map((link) => link.href), ['#/', '#/egyptian', '#/egyptian/papyrus']);
  assert.equal(links[0].classes.has('crumb-home'), true);
  assert.equal(links[0].children[0].tag, 'svg');
  assert.equal(links[0].children[0].attributes['aria-hidden'], 'true');
  assert.equal(links[0].children[1].textContent, 'Lobby');
  assert.deepEqual(links.map((link) => link.attributes['aria-current']), [undefined, undefined, 'page']);
});

test('clicking a crumb link jumps back without following the href', () => {
  const nav = new VirtualMuseum3dBreadcrumbNav();
  walkToPapyrus(nav);
  const list = fakeList();
  nav.renderTrail(list);
  let prevented = false;
  list.items[1].children[0].listeners.click({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(names(nav), ['Lobby', 'Egyptian Antiquities']);
});

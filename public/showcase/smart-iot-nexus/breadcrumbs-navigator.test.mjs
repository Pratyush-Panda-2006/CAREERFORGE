import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusBreadcrumbNav, indexTree, routesFor } from './breadcrumbs-navigator.js';

// Just enough of the DOM for renderTrail.
function fakeList() {
  const createElement = (tag) => {
    const el = { tag, children: [], attributes: {}, listeners: {}, className: '', textContent: '', href: '' };
    el.append = (...kids) => el.children.push(...kids);
    el.setAttribute = (name, value) => { el.attributes[name] = String(value); };
    el.addEventListener = (type, fn) => { el.listeners[type] = fn; };
    return el;
  };
  const list = { ownerDocument: { createElement }, items: [] };
  list.replaceChildren = (...items) => { list.items = items; };
  return list;
}

const names = (nav) => nav.trail.map((crumb) => crumb.segment);

function deepNav(options) {
  const nav = new SmartIotNexusBreadcrumbNav(options);
  nav.pushRoute('Plant North', '#/plant-north');
  nav.pushRoute('Boiler hall', '#/plant-north/boiler-hall');
  nav.pushRoute('Gateway GW-07', '#/plant-north/boiler-hall/gw-07');
  return nav;
}

test('starts at home and pushes routes in order', () => {
  const nav = deepNav();
  assert.deepEqual(names(nav), ['Sensor matrix', 'Plant North', 'Boiler hall', 'Gateway GW-07']);
  assert.equal(nav.depth, 3);
  assert.equal(nav.current.url, '#/plant-north/boiler-hall/gw-07');
});

test('pushRoute rejects blank names, blank urls and the page you are already on', () => {
  const nav = new SmartIotNexusBreadcrumbNav();
  assert.equal(nav.pushRoute('   ', '#/x'), false);
  assert.equal(nav.pushRoute('Plant North', ''), false);
  assert.equal(nav.pushRoute(null, '#/x'), false);
  assert.equal(nav.pushRoute('Sensor matrix', '#/'), false);
  nav.pushRoute('  Plant North  ', '#/plant-north');
  assert.deepEqual(names(nav), ['Sensor matrix', 'Plant North']);
  assert.equal(nav.pushRoute('Plant North', '#/plant-north'), false);
});

test('pushing an ancestor cuts the trail back instead of repeating it', () => {
  const nav = deepNav();
  assert.equal(nav.pushRoute('Plant North', '#/plant-north'), true);
  assert.deepEqual(names(nav), ['Sensor matrix', 'Plant North']);
});

test('popRoute goes up one level and never removes home', () => {
  const nav = deepNav();
  assert.equal(nav.popRoute().segment, 'Gateway GW-07');
  assert.equal(nav.popRoute().segment, 'Boiler hall');
  assert.equal(nav.popRoute().segment, 'Plant North');
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(names(nav), ['Sensor matrix']);
});

test('jumpTo only accepts ancestors', () => {
  const nav = deepNav();
  assert.equal(nav.jumpTo(3), false);
  assert.equal(nav.jumpTo(-1), false);
  assert.equal(nav.jumpTo(1.5), false);
  assert.equal(nav.jumpTo(1), true);
  assert.deepEqual(names(nav), ['Sensor matrix', 'Plant North']);
});

test('history is newest first, unique and capped, and restores the full path', () => {
  const nav = deepNav({ historyLimit: 3 });
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Gateway GW-07', 'Boiler hall', 'Plant North']);

  nav.jumpTo(0);
  nav.pushRoute('Plant South', '#/plant-south');
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Plant South', 'Sensor matrix', 'Gateway GW-07']);

  assert.equal(nav.openFromHistory(2), true);
  assert.deepEqual(names(nav), ['Sensor matrix', 'Plant North', 'Boiler hall', 'Gateway GW-07']);
  assert.equal(nav.history[0].segment, 'Gateway GW-07');
  assert.equal(nav.openFromHistory(0), false, 'already viewing it');
  assert.equal(nav.openFromHistory(9), false);
});

test('history snapshots do not change when the live trail does', () => {
  const nav = deepNav();
  const saved = nav.history[0].trail;
  nav.popRoute();
  assert.equal(saved.length, 4);
});

test('onChange fires on every move with the new current crumb', () => {
  const seen = [];
  const nav = new SmartIotNexusBreadcrumbNav({ onChange: (page) => seen.push(page.segment) });
  nav.pushRoute('Plant North', '#/plant-north');
  nav.popRoute();
  nav.popRoute();
  assert.deepEqual(seen, ['Plant North', 'Sensor matrix']);
});

test('renderTrail marks only the last crumb as the current page and links jump back', () => {
  const nav = deepNav();
  const list = fakeList();
  assert.equal(nav.renderTrail(list), 4);

  const links = list.items.map((item) => item.children[0]);
  assert.deepEqual(links.map((link) => link.attributes['aria-current']), [undefined, undefined, undefined, 'page']);
  assert.match(links[0].className, /crumb-home/);
  assert.match(links[3].className, /crumb-current/);
  assert.equal(links[1].href, '#/plant-north');

  let prevented = false;
  links[1].listeners.click({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(names(nav), ['Sensor matrix', 'Plant North']);
});

test('renderTrail falls back to the list given to the constructor', () => {
  assert.equal(new SmartIotNexusBreadcrumbNav().renderTrail(), 0);
  const list = fakeList();
  const nav = new SmartIotNexusBreadcrumbNav({ list });
  nav.pushRoute('Plant North', '#/plant-north');
  assert.equal(nav.renderTrail(), 2);
  assert.equal(list.items[1].children[0].textContent, 'Plant North');
});

test('indexTree builds nested hash urls', () => {
  const tree = { label: 'Root', children: [{ label: 'A', slug: 'a', children: [{ label: 'B', slug: 'b' }] }] };
  const map = indexTree(tree);
  assert.deepEqual([...map.keys()], ['#/', '#/a', '#/a/b']);
  assert.equal(map.get('#/a/b').label, 'B');
});

test('a deep link hash restores the full trail with only the final page in history', () => {
  const tree = { label: 'Root', children: [{ label: 'A', slug: 'a', children: [{ label: 'B', slug: 'b' }] }] };
  const map = indexTree(tree);
  assert.deepEqual(routesFor('#/a/b', map), [{ segment: 'A', url: '#/a' }, { segment: 'B', url: '#/a/b' }]);
  assert.deepEqual(routesFor('#/a/nope/b', map), [{ segment: 'A', url: '#/a' }]);
  assert.deepEqual(routesFor('', map), []);

  const nav = new SmartIotNexusBreadcrumbNav();
  assert.equal(nav.restoreTrail(routesFor('#/a/b', map)), 2);
  assert.deepEqual(names(nav), ['Sensor matrix', 'A', 'B']);
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['B', 'Sensor matrix']);
  assert.equal(nav.restoreTrail([{ segment: ' ', url: '#/x' }, null]), 0);
});

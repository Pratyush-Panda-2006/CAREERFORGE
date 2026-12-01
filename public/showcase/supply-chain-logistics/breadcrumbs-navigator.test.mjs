import test from 'node:test';
import assert from 'node:assert/strict';
import { SupplyChainLogisticsBreadcrumbNav, CORRIDOR_TREE, indexTree, routesFor } from './breadcrumbs-navigator.js';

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
  const nav = new SupplyChainLogisticsBreadcrumbNav(options);
  nav.pushRoute('Asia - Europe lane', '#/asia-europe');
  nav.pushRoute('Port of Singapore', '#/asia-europe/singapore');
  nav.pushRoute('Pasir Panjang terminal', '#/asia-europe/singapore/pasir-panjang');
  return nav;
}

test('starts at home and pushes routes in order', () => {
  const nav = deepNav();
  assert.deepEqual(names(nav), ['Freight network', 'Asia - Europe lane', 'Port of Singapore', 'Pasir Panjang terminal']);
  assert.equal(nav.depth, 3);
  assert.equal(nav.current.url, '#/asia-europe/singapore/pasir-panjang');
});

test('pushRoute rejects blank names, blank urls and the page you are already on', () => {
  const nav = new SupplyChainLogisticsBreadcrumbNav();
  assert.equal(nav.pushRoute('   ', '#/x'), false);
  assert.equal(nav.pushRoute('Asia - Europe lane', ''), false);
  assert.equal(nav.pushRoute(null, '#/x'), false);
  assert.equal(nav.pushRoute('Freight network', '#/'), false);
  nav.pushRoute('  Asia - Europe lane  ', '#/asia-europe');
  assert.deepEqual(names(nav), ['Freight network', 'Asia - Europe lane']);
  assert.equal(nav.pushRoute('Asia - Europe lane', '#/asia-europe'), false);
});

test('pushing an ancestor cuts the trail back instead of repeating it', () => {
  const nav = deepNav();
  assert.equal(nav.pushRoute('Asia - Europe lane', '#/asia-europe'), true);
  assert.deepEqual(names(nav), ['Freight network', 'Asia - Europe lane']);
});

test('popRoute goes up one level and never removes home', () => {
  const nav = deepNav();
  assert.equal(nav.popRoute().segment, 'Pasir Panjang terminal');
  assert.equal(nav.popRoute().segment, 'Port of Singapore');
  assert.equal(nav.popRoute().segment, 'Asia - Europe lane');
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(names(nav), ['Freight network']);
});

test('jumpTo only accepts ancestors', () => {
  const nav = deepNav();
  assert.equal(nav.jumpTo(3), false);
  assert.equal(nav.jumpTo(-1), false);
  assert.equal(nav.jumpTo(1.5), false);
  assert.equal(nav.jumpTo(1), true);
  assert.deepEqual(names(nav), ['Freight network', 'Asia - Europe lane']);
});

test('history is newest first, unique and capped, and restores the full path', () => {
  const nav = deepNav({ historyLimit: 3 });
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Pasir Panjang terminal', 'Port of Singapore', 'Asia - Europe lane']);

  nav.jumpTo(0);
  nav.pushRoute('Transpacific lane', '#/transpacific');
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Transpacific lane', 'Freight network', 'Pasir Panjang terminal']);

  assert.equal(nav.openFromHistory(2), true);
  assert.deepEqual(names(nav), ['Freight network', 'Asia - Europe lane', 'Port of Singapore', 'Pasir Panjang terminal']);
  assert.equal(nav.history[0].segment, 'Pasir Panjang terminal');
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
  const nav = new SupplyChainLogisticsBreadcrumbNav({ onChange: (page) => seen.push(page.segment) });
  nav.pushRoute('Asia - Europe lane', '#/asia-europe');
  nav.popRoute();
  nav.popRoute();
  assert.deepEqual(seen, ['Asia - Europe lane', 'Freight network']);
});

test('renderTrail marks only the last crumb as the current page and links jump back', () => {
  const nav = deepNav();
  const list = fakeList();
  assert.equal(nav.renderTrail(list), 4);

  const links = list.items.map((item) => item.children[0]);
  assert.deepEqual(links.map((link) => link.attributes['aria-current']), [undefined, undefined, undefined, 'page']);
  assert.match(links[0].className, /crumb-home/);
  assert.match(links[3].className, /crumb-current/);
  assert.equal(links[1].href, '#/asia-europe');

  let prevented = false;
  links[1].listeners.click({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(names(nav), ['Freight network', 'Asia - Europe lane']);
});

test('renderTrail falls back to the list given to the constructor', () => {
  assert.equal(new SupplyChainLogisticsBreadcrumbNav().renderTrail(), 0);
  const list = fakeList();
  const nav = new SupplyChainLogisticsBreadcrumbNav({ list });
  nav.pushRoute('Asia - Europe lane', '#/asia-europe');
  assert.equal(nav.renderTrail(), 2);
  assert.equal(list.items[1].children[0].textContent, 'Asia - Europe lane');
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

  const nav = new SupplyChainLogisticsBreadcrumbNav();
  assert.equal(nav.restoreTrail(routesFor('#/a/b', map)), 2);
  assert.deepEqual(names(nav), ['Freight network', 'A', 'B']);
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['B', 'Freight network']);
  assert.equal(nav.restoreTrail([{ segment: ' ', url: '#/x' }, null]), 0);
});

test('the corridor tree has unique urls and every leaf sits four levels down', () => {
  const map = indexTree(CORRIDOR_TREE);
  const leaves = [...map.values()].filter((node) => !node.children);
  assert.equal(new Set(map.keys()).size, map.size);
  assert.ok(leaves.length > 0);
  for (const leaf of leaves) assert.equal(routesFor(leaf.url, map).length, 4, leaf.url);
  assert.deepEqual(
    routesFor('#/asia-europe/rotterdam/maasvlakte/reefer-r3', map).map((route) => route.segment),
    ['Asia - Europe lane', 'Port of Rotterdam', 'Maasvlakte terminal', 'Reefer yard R3'],
  );
});

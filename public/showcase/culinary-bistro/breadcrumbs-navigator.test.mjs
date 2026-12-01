import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BISTRO_MAP, CulinaryBistroBreadcrumbNav, resolvePath } from './breadcrumbs-navigator.js';

const labels = (nav) => nav.getTrail().map((crumb) => crumb.segment);

// Just enough of a DOM for renderTrail to build its list.
function fakeList() {
  const make = (tag) => ({
    tagName: tag.toUpperCase(),
    children: [],
    attributes: {},
    className: '',
    textContent: '',
    append(...nodes) { this.children.push(...nodes); },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] ?? null; },
  });
  const list = make('ol');
  list.ownerDocument = { createElement: make };
  list.replaceChildren = (...nodes) => { list.children = nodes; };
  return list;
}

test('starts with only the root crumb and an empty history', () => {
  const nav = new CulinaryBistroBreadcrumbNav();
  assert.deepEqual(nav.getTrail(), [{ segment: 'Lumière', url: '#/' }]);
  assert.equal(nav.depth, 0);
  assert.deepEqual(nav.getHistory(), []);
});

test('pushRoute adds crumbs and builds a url when none is given', () => {
  const nav = new CulinaryBistroBreadcrumbNav();
  nav.pushRoute('Menu', '#/menu');
  const crumb = nav.pushRoute("Tonight's Highlights");
  assert.deepEqual(crumb, { segment: "Tonight's Highlights", url: '#/menu/tonight-s-highlights' });
  assert.deepEqual(labels(nav), ['Lumière', 'Menu', "Tonight's Highlights"]);
  assert.equal(nav.depth, 2);
});

test('pushRoute rejects empty labels and ignores the page you are on', () => {
  const nav = new CulinaryBistroBreadcrumbNav();
  assert.throws(() => nav.pushRoute('   ', '#/x'), TypeError);
  assert.throws(() => nav.pushRoute(undefined), TypeError);
  nav.pushRoute('Menu', '#/menu');
  nav.pushRoute('Menu', '#/menu');
  assert.deepEqual(labels(nav), ['Lumière', 'Menu']);
  assert.deepEqual(nav.getHistory().map((e) => e.url), ['#/']);
});

test('pushRoute with an ancestor url jumps back instead of making a loop', () => {
  const nav = new CulinaryBistroBreadcrumbNav();
  nav.pushRoute('Menu', '#/menu');
  nav.pushRoute('Tasting', '#/menu/tasting');
  nav.pushRoute('Menu again', '#/menu');
  assert.deepEqual(labels(nav), ['Lumière', 'Menu']);
});

test('popRoute steps up one level and never removes the root', () => {
  const nav = new CulinaryBistroBreadcrumbNav();
  nav.pushRoute('Bar and cellar', '#/bar');
  nav.pushRoute('Wine cellar', '#/bar/cellar');
  assert.deepEqual(nav.popRoute(), { segment: 'Wine cellar', url: '#/bar/cellar' });
  assert.deepEqual(nav.popRoute(), { segment: 'Bar and cellar', url: '#/bar' });
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(labels(nav), ['Lumière']);
});

test('goTo jumps to any ancestor and ignores bad depths', () => {
  const nav = new CulinaryBistroBreadcrumbNav();
  nav.pushRoute('Menu', '#/menu');
  nav.pushRoute('Highlights', '#/menu/highlights');
  nav.pushRoute('Wagyu', '#/menu/highlights/wagyu');
  assert.deepEqual(nav.goTo(3), []);
  assert.deepEqual(nav.goTo(-1), []);
  assert.deepEqual(nav.goTo(1.5), []);
  const dropped = nav.goTo(1);
  assert.deepEqual(dropped.map((c) => c.segment), ['Highlights', 'Wagyu']);
  assert.deepEqual(labels(nav), ['Lumière', 'Menu']);
});

test('history keeps pages you left, newest first, without the current page or repeats', () => {
  const nav = new CulinaryBistroBreadcrumbNav({ historyLimit: 3 });
  nav.pushRoute('Menu', '#/menu');
  nav.pushRoute('Highlights', '#/menu/highlights');
  nav.popRoute();
  assert.deepEqual(nav.getHistory().map((e) => e.url), ['#/menu/highlights', '#/']);
  nav.pushRoute('Tasting', '#/menu/tasting');
  nav.goTo(0);
  nav.pushRoute('Visit', '#/visit');
  const history = nav.getHistory();
  assert.equal(history.length, 3);
  assert.deepEqual(history.map((e) => e.url), ['#/', '#/menu/tasting', '#/menu']);
  assert.deepEqual(history.map((e) => e.depth), [0, 2, 1]);
});

test('restore reopens a history entry with its whole trail', () => {
  const nav = new CulinaryBistroBreadcrumbNav();
  nav.pushRoute('Menu', '#/menu');
  nav.pushRoute('Highlights', '#/menu/highlights');
  nav.goTo(0);
  assert.equal(nav.getHistory()[0].url, '#/menu/highlights');
  nav.restore(0);
  assert.deepEqual(labels(nav), ['Lumière', 'Menu', 'Highlights']);
  assert.equal(nav.getHistory()[0].url, '#/');
  assert.equal(nav.restore(9), null);
  nav.clearHistory();
  assert.deepEqual(nav.getHistory(), []);
});

test('renderTrail returns the model and marks only the last crumb as the current page', () => {
  const nav = new CulinaryBistroBreadcrumbNav();
  nav.pushRoute('Menu', '#/menu');
  nav.pushRoute('<b>Bisque</b>', '#/menu/bisque');
  const list = fakeList();
  const model = nav.renderTrail(list);
  assert.deepEqual(model.map((c) => c.current), [false, false, true]);
  assert.equal(list.children.length, 3);
  const links = list.children.map((item) => item.children[0]);
  assert.deepEqual(links.map((a) => a.getAttribute('aria-current')), [null, null, 'page']);
  assert.deepEqual(links.map((a) => a.getAttribute('data-depth')), ['0', '1', '2']);
  assert.ok(links[0].className.includes('crumb-home'));
  // Labels go in as text, so markup in a label is shown, not parsed.
  assert.equal(links[2].textContent, '<b>Bisque</b>');
  assert.deepEqual(nav.renderTrail().length, 3);
});

test('resolvePath finds sections in the bistro map and rejects unknown ones', () => {
  const chain = resolvePath(BISTRO_MAP, '#/menu/highlights/wagyu');
  assert.deepEqual(chain.map((node) => node.label), ['Lumière', 'Menu', "Tonight's highlights", 'Seared Wagyu Ribeye']);
  assert.equal(resolvePath(BISTRO_MAP, '#/').length, 1);
  assert.equal(resolvePath(BISTRO_MAP, '').length, 1);
  assert.equal(resolvePath(BISTRO_MAP, '#/menu/nope'), null);
});

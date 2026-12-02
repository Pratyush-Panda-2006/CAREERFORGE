import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EcommerceStoreBreadcrumbNav, STORE_CATALOG, findCatalogPath } from './breadcrumbs-navigator.js';

const names = (nav) => nav.getTrail().map((route) => route.segment);
const urls = (entries) => entries.map((entry) => entry.url);

// Tiny stand-in for the DOM bits renderTrail uses.
function fakeOl() {
  const node = (tag) => ({
    tag,
    children: [],
    attrs: {},
    className: '',
    textContent: '',
    append(...kids) { this.children.push(...kids); },
    setAttribute(key, value) { this.attrs[key] = String(value); },
    getAttribute(key) { return this.attrs[key] ?? null; },
  });
  const ol = node('ol');
  ol.ownerDocument = { createElement: node };
  ol.replaceChildren = (...kids) => { ol.children = kids; };
  return ol;
}

function deepNav() {
  const nav = new EcommerceStoreBreadcrumbNav();
  nav.pushRoute('Audio', '#/audio');
  nav.pushRoute('Studio', '#/audio/studio');
  nav.pushRoute('Vortex Reference Studio Monitors', '#/audio/studio/vortex-monitors');
  return nav;
}

test('pushRoute walks down the catalog and builds urls from the label', () => {
  const nav = new EcommerceStoreBreadcrumbNav();
  nav.pushRoute('Displays', '#/displays');
  const crumb = nav.pushRoute('Horizon 32" Curved OLED');
  assert.deepEqual(crumb, { segment: 'Horizon 32" Curved OLED', url: '#/displays/horizon-32-curved-oled' });
  assert.deepEqual(names(nav), ['Nexus Store', 'Displays', 'Horizon 32" Curved OLED']);
  assert.equal(nav.depth, 2);
});

test('pushRoute rejects blank or non-string labels', () => {
  const nav = new EcommerceStoreBreadcrumbNav();
  assert.throws(() => nav.pushRoute(''), TypeError);
  assert.throws(() => nav.pushRoute('  '), TypeError);
  assert.throws(() => nav.pushRoute(42), TypeError);
  assert.equal(nav.depth, 0);
});

test('pushRoute to a url already in the trail moves back instead of looping', () => {
  const nav = deepNav();
  nav.pushRoute('Audio', '#/audio');
  assert.deepEqual(names(nav), ['Nexus Store', 'Audio']);
  nav.pushRoute('Audio again', '#/audio');
  assert.deepEqual(names(nav), ['Nexus Store', 'Audio'], 'pushing the current page changes nothing');
});

test('popRoute goes up one level at a time and stops at the store root', () => {
  const nav = deepNav();
  assert.equal(nav.popRoute().segment, 'Vortex Reference Studio Monitors');
  assert.equal(nav.popRoute().segment, 'Studio');
  assert.equal(nav.popRoute().segment, 'Audio');
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(names(nav), ['Nexus Store']);
});

test('jumpTo only accepts earlier crumbs', () => {
  const nav = deepNav();
  assert.equal(nav.jumpTo(3), false);
  assert.equal(nav.jumpTo(-2), false);
  assert.equal(nav.jumpTo('1'), false);
  assert.equal(nav.jumpTo(1), true);
  assert.deepEqual(names(nav), ['Nexus Store', 'Audio']);
});

test('recently browsed keeps left pages newest first, drops repeats and the current page', () => {
  const nav = new EcommerceStoreBreadcrumbNav({ historyLimit: 3 });
  nav.pushRoute('Keyboards', '#/keyboards');
  nav.pushRoute('Mechanical', '#/keyboards/mechanical');
  nav.popRoute();
  assert.deepEqual(urls(nav.getHistory()), ['#/keyboards/mechanical', '#/']);
  assert.equal(nav.getHistory()[0].parent, 'Keyboards');
  assert.equal(nav.getHistory()[1].parent, null);
  nav.pushRoute('Low-profile', '#/keyboards/low-profile');
  nav.jumpTo(0);
  nav.pushRoute('Audio', '#/audio');
  assert.deepEqual(urls(nav.getHistory()), ['#/', '#/keyboards/low-profile', '#/keyboards']);
});

test('reopen brings back a page with its full trail', () => {
  const nav = deepNav();
  nav.jumpTo(0);
  assert.equal(nav.reopen(0), true);
  assert.deepEqual(names(nav), ['Nexus Store', 'Audio', 'Studio', 'Vortex Reference Studio Monitors']);
  assert.equal(nav.getHistory()[0].url, '#/');
  assert.equal(nav.reopen(42), false);
  nav.clearHistory();
  assert.deepEqual(nav.getHistory(), []);
});

test('getVisibleCrumbs folds the middle of long trails until expanded', () => {
  const nav = deepNav();
  assert.equal(nav.getVisibleCrumbs().length, 4);
  const folded = nav.getVisibleCrumbs(3);
  assert.deepEqual(folded.map((c) => c.type), ['crumb', 'ellipsis', 'crumb', 'crumb']);
  assert.deepEqual(folded[1].hidden.map((c) => c.segment), ['Audio']);
  assert.equal(nav.getVisibleCrumbs(4).length, 4);
  nav.expanded = true;
  assert.equal(nav.getVisibleCrumbs(3).length, 4);
  nav.popRoute();
  assert.equal(nav.expanded, false, 'moving resets the folded state');
});

test('renderTrail draws links with aria-current on the last one and a labelled ellipsis', () => {
  const nav = deepNav();
  nav.pushRoute('<img src=x onerror=alert(1)>', '#/audio/studio/vortex-monitors/x');
  const ol = fakeOl();
  nav.renderTrail(ol, { maxVisible: 3 });
  assert.equal(ol.children.length, 4);
  const [home, more, , last] = ol.children.map((li) => li.children[0]);
  assert.ok(home.className.includes('crumb-home'));
  assert.equal(home.getAttribute('aria-current'), null);
  assert.equal(more.tag, 'button');
  assert.equal(more.getAttribute('aria-expanded'), 'false');
  assert.equal(more.getAttribute('aria-label'), 'Show 2 hidden levels: Audio, Studio');
  assert.equal(last.getAttribute('aria-current'), 'page');
  assert.equal(last.textContent, '<img src=x onerror=alert(1)>');
});

test('findCatalogPath follows catalog keys and returns null for unknown ones', () => {
  const path = findCatalogPath(STORE_CATALOG, '#/keyboards/mechanical/ergo-alice');
  assert.deepEqual(path.map((node) => node.label), ['Nexus Store', 'Keyboards', 'Mechanical', 'Keychronix Ergo Alice Custom']);
  assert.equal(path.at(-1).price, 289);
  assert.equal(findCatalogPath(STORE_CATALOG, '').length, 1);
  assert.equal(findCatalogPath(STORE_CATALOG, '#/audio/vinyl'), null);
});

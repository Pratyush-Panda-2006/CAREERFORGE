import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutomotiveHypercarBreadcrumbNav, PAGES, childrenOf, crumbsFor, parentOf } from './breadcrumbs-navigator.js';

// Just enough DOM for renderTrail(): elements with attributes, children and text.
function fakeElement(tag) {
  return {
    tag,
    attrs: {},
    children: [],
    className: '',
    textContent: '',
    set href(value) { this.attrs.href = value; },
    get href() { return this.attrs.href; },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return this.attrs[name] ?? null; },
    append(...nodes) { this.children.push(...nodes); },
  };
}
const fakeDoc = { createElement: fakeElement, createElementNS: (ns, tag) => fakeElement(tag) };
function fakeList() {
  return { ownerDocument: fakeDoc, items: [], replaceChildren(...nodes) { this.items = nodes; } };
}

const path = (nav) => nav.stack.map((crumb) => crumb.segment).join(' > ');
const fresh = (options) => new AutomotiveHypercarBreadcrumbNav(options);

test('starts at the home crumb with nothing in the recent list', () => {
  const nav = fresh();
  assert.equal(path(nav), 'Apex Zero');
  assert.equal(nav.depth, 0);
  assert.deepEqual(nav.recent, []);
});

test('pushRoute goes deeper and records the page in recent views', () => {
  const nav = fresh();
  assert.equal(nav.pushRoute('Performance', '#/performance'), true);
  assert.equal(nav.pushRoute('Lap simulator', '#/performance/lap-simulator'), true);
  assert.equal(path(nav), 'Apex Zero > Performance > Lap simulator');
  assert.equal(nav.depth, 2);
  assert.deepEqual(nav.recent[0], { segment: 'Lap simulator', url: '#/performance/lap-simulator', trail: ['Apex Zero', 'Performance', 'Lap simulator'] });
});

test('pushRoute rejects blank input and the page you are already on', () => {
  const nav = fresh();
  nav.pushRoute('Energy', '#/energy');
  for (const [segment, url] of [['', '#/x'], ['   ', '#/x'], ['Range', ''], [null, '#/x'], ['Range', 42], ['Energy again', '#/energy']]) {
    assert.equal(nav.pushRoute(segment, url), false, `${segment} ${url}`);
  }
  assert.equal(path(nav), 'Apex Zero > Energy');
});

test('pushRoute trims names and cuts back instead of looping', () => {
  const nav = fresh();
  nav.pushRoute('  Aerodynamics ', ' #/aero ');
  nav.pushRoute('Virtual wind tunnel', '#/aero/wind-tunnel');
  assert.equal(nav.pushRoute('Aerodynamics', '#/aero'), true);
  assert.equal(path(nav), 'Apex Zero > Aerodynamics');
  assert.equal(nav.pushRoute('Home', '#/'), true);
  assert.equal(nav.depth, 0);
});

test('popRoute goes up one level and never removes home', () => {
  const nav = fresh();
  nav.pushRoute('Configurator', '#/configurator');
  nav.pushRoute('Wheels', '#/configurator/wheels');
  assert.deepEqual(nav.popRoute(), { segment: 'Wheels', url: '#/configurator/wheels' });
  assert.equal(nav.current.url, '#/configurator');
  assert.equal(nav.popRoute().segment, 'Configurator');
  assert.equal(nav.popRoute(), null);
  assert.equal(path(nav), 'Apex Zero');
});

test('jumpTo traverses straight back to a parent and records one visit', () => {
  const changes = [];
  const nav = fresh({ onChange: (n) => changes.push(n.current.url) });
  nav.pushRoute('Performance', '#/performance');
  nav.pushRoute('Lap simulator', '#/performance/lap-simulator');
  nav.pushRoute('Silverstone', '#/performance/lap-simulator/silverstone');
  changes.length = 0;
  const removed = nav.jumpTo(1);
  assert.deepEqual(removed.map((crumb) => crumb.segment), ['Lap simulator', 'Silverstone']);
  assert.equal(path(nav), 'Apex Zero > Performance');
  assert.deepEqual(changes, ['#/performance'], 'one change, not one per level');
  assert.deepEqual(nav.jumpTo(1), [], 'already there');
  assert.deepEqual(nav.jumpTo(7), []);
  assert.deepEqual(nav.jumpTo(-1), []);
});

test('the recent list is newest first, has no duplicates and is capped', () => {
  const nav = fresh({ recentLimit: 3 });
  nav.pushRoute('Energy', '#/energy');
  nav.pushRoute('Range estimator', '#/energy/range');
  nav.popRoute();
  nav.pushRoute('Charging 10 to 80%', '#/energy/charging');
  nav.popRoute();
  assert.deepEqual(nav.recent.map((entry) => entry.segment), ['Energy', 'Charging 10 to 80%', 'Range estimator']);
  nav.clearRecent();
  assert.deepEqual(nav.recent, []);
});

test('followPath syncs the trail to a full path and only records the target', () => {
  const nav = fresh();
  nav.pushRoute('Aerodynamics', '#/aero');
  nav.pushRoute('Active rear wing', '#/aero/rear-wing');
  assert.equal(nav.followPath(crumbsFor('/performance/lap-simulator/laguna-seca')), true);
  assert.equal(path(nav), 'Apex Zero > Performance > Lap simulator > Laguna Seca');
  assert.deepEqual(nav.recent.map((entry) => entry.segment), ['Laguna Seca', 'Active rear wing', 'Aerodynamics']);
  assert.equal(nav.followPath(crumbsFor('/performance/lap-simulator/laguna-seca')), false, 'nothing changed');
  assert.equal(nav.followPath([{ segment: 'Elsewhere', url: '#/nope' }]), false, 'must start at home');
  assert.equal(nav.followPath('nope'), false);
});

test('renderTrail draws a home icon link, plain crumbs and an aria-current pill', () => {
  const list = fakeList();
  const nav = fresh({ list });
  nav.followPath(crumbsFor('/configurator/paint'));
  assert.equal(nav.renderTrail(), 3);
  const links = list.items.map((item) => item.children[0]);
  assert.deepEqual(links.map((link) => link.href), ['#/', '#/configurator', '#/configurator/paint']);
  const [icon, label] = links[0].children;
  assert.equal(icon.tag, 'svg');
  assert.equal(icon.getAttribute('aria-hidden'), 'true');
  assert.equal(label.textContent, 'Apex Zero');
  assert.equal(links[1].textContent, 'Configurator');
  assert.equal(links[1].getAttribute('aria-current'), null);
  assert.equal(links[2].getAttribute('aria-current'), 'page');
  assert.match(links[2].className, /bc-current/);
});

test('renderTrail at the top level marks home as the current page', () => {
  const list = fakeList();
  const nav = fresh();
  assert.equal(nav.renderTrail(list), 1);
  assert.equal(list.items[0].children[0].getAttribute('aria-current'), 'page');
  assert.equal(nav.renderTrail(null), 0, 'no list, nothing drawn');
});

test('the page map hangs together: every page has a parent and a crumb path', () => {
  for (const key of Object.keys(PAGES)) {
    if (key === '/') continue;
    assert.ok(PAGES[parentOf(key)], `${key} has a parent page`);
    assert.equal(crumbsFor(key)[0].url, '#/');
  }
  assert.equal(parentOf('/'), null);
  assert.equal(parentOf('/energy'), '/');
  assert.deepEqual(childrenOf('/aero'), ['/aero/wind-tunnel', '/aero/rear-wing']);
  assert.equal(crumbsFor('/missing'), null);
});

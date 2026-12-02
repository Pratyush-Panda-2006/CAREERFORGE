import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DroneDeliverySkywayBreadcrumbNav, ROOT_ROUTE, resolvePath } from './breadcrumbs-navigator.js';

const HARBOR = ['Harbor District', '#/harbor/'];
const PIER = ['Pier 9 Vertiport', '#/harbor/pier-9/'];
const CORRIDOR = ['Corridor C-4 North', '#/harbor/pier-9/c4-north/'];
const route = ([segment, url]) => ({ segment, url });
const urls = (nav) => nav.trail.map((crumb) => crumb.url);
const recentUrls = (nav) => nav.getRecent().map((entry) => entry.url);

// Enough of the DOM for renderTrail(): createElement, className, append, setAttribute, replaceChildren.
function fakeList() {
  const ownerDocument = {
    createElement: (tag) => ({
      tag,
      attrs: {},
      children: [],
      setAttribute(name, value) { this.attrs[name] = value; },
      append(...nodes) { this.children.push(...nodes); },
    }),
  };
  return { ownerDocument, children: [], replaceChildren(...nodes) { this.children = nodes; } };
}

describe('DroneDeliverySkywayBreadcrumbNav', () => {
  it('starts on the network root, which popRoute never removes', () => {
    const nav = new DroneDeliverySkywayBreadcrumbNav();
    assert.deepEqual(nav.trail, [{ ...ROOT_ROUTE }]);
    assert.equal(nav.depth, 0);
    assert.equal(nav.popRoute(), null);
    assert.equal(nav.depth, 0);
    assert.deepEqual(nav.getRecent(), [], 'nothing logged by a refused pop');
  });

  it('pushRoute drills down and refuses blanks and a repeat of the current page', () => {
    const nav = new DroneDeliverySkywayBreadcrumbNav();
    assert.deepEqual(nav.pushRoute(...HARBOR), route(HARBOR));
    assert.deepEqual(nav.pushRoute('  Pier 9 Vertiport ', ' #/harbor/pier-9/ '), route(PIER), 'trims both values');
    assert.equal(nav.pushRoute('Pier 9 again', '#/harbor/pier-9/'), null);
    assert.equal(nav.pushRoute('', '#/x/'), null);
    assert.equal(nav.pushRoute('No url', '   '), null);
    assert.equal(nav.pushRoute(undefined, undefined), null);
    assert.equal(nav.depth, 2);
    assert.deepEqual(nav.current, route(PIER));
  });

  it('popRoute climbs one level and returns the crumb it left', () => {
    const nav = new DroneDeliverySkywayBreadcrumbNav();
    [HARBOR, PIER, CORRIDOR].forEach((crumb) => nav.pushRoute(...crumb));
    assert.deepEqual(nav.popRoute(), route(CORRIDOR));
    assert.deepEqual(urls(nav), ['#/', '#/harbor/', '#/harbor/pier-9/']);
  });

  it('jumpTo goes straight back to a parent and clamps odd depths', () => {
    const nav = new DroneDeliverySkywayBreadcrumbNav();
    [HARBOR, PIER, CORRIDOR].forEach((crumb) => nav.pushRoute(...crumb));
    assert.equal(nav.jumpTo(1), 2);
    assert.deepEqual(urls(nav), ['#/', '#/harbor/']);
    assert.equal(nav.jumpTo(7), 0, 'deeper than the trail does nothing');
    assert.equal(nav.jumpTo('x'), 1, 'not a number goes to the root');
    nav.pushRoute(...HARBOR);
    assert.equal(nav.jumpTo(-4), 1, 'negative goes to the root');
    assert.equal(nav.depth, 0);
  });

  it('syncPath keeps the shared start, swaps the rest and reports whether anything changed', () => {
    const nav = new DroneDeliverySkywayBreadcrumbNav();
    const root = { ...ROOT_ROUTE };
    assert.equal(nav.syncPath([root, route(HARBOR), route(PIER), route(CORRIDOR)]), true);
    assert.deepEqual(urls(nav), ['#/', '#/harbor/', '#/harbor/pier-9/', '#/harbor/pier-9/c4-north/']);
    assert.equal(nav.syncPath([root, route(HARBOR), route(PIER), route(CORRIDOR)]), false, 'same path is a no-op');
    assert.equal(nav.syncPath([root, route(HARBOR), { segment: 'Dockyard Vertiport', url: '#/harbor/dockyard/' }]), true);
    assert.deepEqual(urls(nav), ['#/', '#/harbor/', '#/harbor/dockyard/']);
    assert.equal(nav.syncPath([root, null, { segment: '', url: '#/bad/' }]), true, 'junk entries are dropped');
    assert.deepEqual(urls(nav), ['#/']);
  });

  it('keeps a recent stack: newest first, one entry per place, capped, with parents and copies', () => {
    const nav = new DroneDeliverySkywayBreadcrumbNav({ recentLimit: 3 });
    nav.syncPath([{ ...ROOT_ROUTE }, route(HARBOR), route(PIER), route(CORRIDOR)]);
    assert.deepEqual(recentUrls(nav), ['#/harbor/pier-9/c4-north/'], 'a deep link logs only where you land');
    assert.deepEqual(nav.getRecent()[0].parents, ['Skyway', 'Harbor District', 'Pier 9 Vertiport']);
    nav.popRoute();
    nav.pushRoute('Corridor C-4 South', '#/harbor/pier-9/c4-south/');
    nav.popRoute();
    assert.deepEqual(recentUrls(nav), ['#/harbor/pier-9/', '#/harbor/pier-9/c4-south/', '#/harbor/pier-9/c4-north/']);
    nav.jumpTo(0);
    assert.deepEqual(recentUrls(nav), ['#/', '#/harbor/pier-9/', '#/harbor/pier-9/c4-south/'], 'oldest drops off');
    nav.getRecent()[1].parents.push('changed');
    assert.deepEqual(nav.recent[1].parents, ['Skyway', 'Harbor District'], 'getRecent hands out copies');
  });

  it('renderTrail returns the crumbs and builds one link each, house icon first, aria-current last', () => {
    const list = fakeList();
    const nav = new DroneDeliverySkywayBreadcrumbNav({ trailList: list });
    nav.pushRoute(...HARBOR);
    nav.pushRoute('<img src=x onerror=alert(1)>', '#/harbor/odd/');
    const crumbs = nav.renderTrail();
    assert.deepEqual(crumbs.map((crumb) => [crumb.depth, crumb.current]), [[0, false], [1, false], [2, true]]);
    const links = list.children.map((item) => item.children[0]);
    assert.equal(list.children.length, 3);
    assert.equal(links[0].className, 'sk-crumb-link sk-crumb-home');
    assert.equal(links[0].children[0].attrs['aria-hidden'], 'true', 'icon is hidden from screen readers');
    assert.equal(links[0].children[1].textContent, 'Skyway');
    assert.equal(links[1].href, '#/harbor/');
    assert.equal(links[2].children[0].textContent, '<img src=x onerror=alert(1)>', 'labels are set as text');
    assert.deepEqual(links.map((link) => link.attrs['aria-current'] ?? null), [null, null, 'page']);
    assert.equal(new DroneDeliverySkywayBreadcrumbNav().renderTrail().length, 1, 'works without a list');
  });
});

describe('resolvePath', () => {
  it('walks the sample airspace by slug, with or without a trailing slash', () => {
    const { nodes, missing } = resolvePath('#/harbor/pier-9/c4-north/sky-204');
    assert.equal(missing, null);
    assert.deepEqual(nodes.map((item) => item.node.name), ['Skyway network', 'Harbor District', 'Pier 9 Vertiport', 'Corridor C-4 North', 'SKY-204']);
    assert.equal(nodes[4].url, '#/harbor/pier-9/c4-north/sky-204/');
    assert.equal(resolvePath('#/midtown/').nodes.length, 2);
    assert.equal(resolvePath('').nodes.length, 1);
  });

  it('stops at the deepest known place and names the first unknown slug', () => {
    const { nodes, missing } = resolvePath('#/harbor/pier-9/nowhere/sky-204');
    assert.equal(missing, 'nowhere');
    assert.equal(nodes[nodes.length - 1].node.name, 'Pier 9 Vertiport');
  });
});

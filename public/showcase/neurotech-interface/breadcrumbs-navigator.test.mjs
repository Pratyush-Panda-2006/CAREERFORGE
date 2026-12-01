import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NeurotechInterfaceBreadcrumbNav,
  BANDS,
  buildMontage,
  indexMontage,
  routesFor,
  sideOf,
} from './breadcrumbs-navigator.js';

const segments = (nav) => nav.trail.map((crumb) => crumb.segment);

test('starts at the montage root with one history entry', () => {
  const nav = new NeurotechInterfaceBreadcrumbNav();
  assert.deepEqual(nav.trail, [{ segment: 'Headset montage', url: '#/' }]);
  assert.equal(nav.depth, 0);
  assert.deepEqual(nav.history.map((entry) => entry.url), ['#/']);
});

test('pushRoute adds levels and calls onChange', () => {
  const seen = [];
  const nav = new NeurotechInterfaceBreadcrumbNav({ onChange: (page) => seen.push(page.url) });
  assert.equal(nav.pushRoute('Frontal region', '#/frontal'), true);
  assert.equal(nav.pushRoute(' Electrode F3 ', '#/frontal/f3'), true);
  assert.deepEqual(segments(nav), ['Headset montage', 'Frontal region', 'Electrode F3']);
  assert.equal(nav.depth, 2);
  assert.deepEqual(seen, ['#/frontal', '#/frontal/f3']);
});

test('pushRoute ignores blanks and the current page, and cuts back to a crumb already on the trail', () => {
  const nav = new NeurotechInterfaceBreadcrumbNav();
  assert.equal(nav.pushRoute('', '#/frontal'), false);
  assert.equal(nav.pushRoute('Frontal region', '  '), false);
  assert.equal(nav.pushRoute(null, undefined), false);
  nav.pushRoute('Frontal region', '#/frontal');
  assert.equal(nav.pushRoute('Frontal region', '#/frontal'), false);
  nav.pushRoute('Electrode F3', '#/frontal/f3');
  nav.pushRoute('Alpha band', '#/frontal/f3/alpha');
  assert.equal(nav.pushRoute('Frontal region', '#/frontal'), true);
  assert.deepEqual(segments(nav), ['Headset montage', 'Frontal region']);
});

test('popRoute goes up one level and stops at the root', () => {
  const nav = new NeurotechInterfaceBreadcrumbNav();
  nav.pushRoute('Occipital region', '#/occipital');
  nav.pushRoute('Electrode O1', '#/occipital/o1');
  assert.deepEqual(nav.popRoute(), { segment: 'Electrode O1', url: '#/occipital/o1' });
  assert.deepEqual(nav.popRoute(), { segment: 'Occipital region', url: '#/occipital' });
  assert.equal(nav.popRoute(), null);
  assert.equal(nav.depth, 0);
});

test('jumpTo only accepts parent crumbs', () => {
  const nav = new NeurotechInterfaceBreadcrumbNav();
  nav.pushRoute('Central region', '#/central');
  nav.pushRoute('Electrode Cz', '#/central/cz');
  nav.pushRoute('Beta band', '#/central/cz/beta');
  for (const bad of [-1, 3, 1.5, '1', undefined]) assert.equal(nav.jumpTo(bad), false);
  assert.equal(nav.jumpTo(1), true);
  assert.deepEqual(segments(nav), ['Headset montage', 'Central region']);
  assert.equal(nav.jumpTo(1), false, 'already on that page');
});

test('history is newest first, one entry per page, capped, and restores the full trail', () => {
  const nav = new NeurotechInterfaceBreadcrumbNav({ historyLimit: 3 });
  nav.pushRoute('Frontal region', '#/frontal');
  nav.pushRoute('Electrode Fp1', '#/frontal/fp1');
  nav.popRoute();
  assert.deepEqual(nav.history.map((entry) => entry.url), ['#/frontal', '#/frontal/fp1', '#/']);
  nav.pushRoute('Electrode Fz', '#/frontal/fz');
  assert.deepEqual(nav.history.map((entry) => entry.url), ['#/frontal/fz', '#/frontal', '#/frontal/fp1']);

  nav.jumpTo(0);
  const index = nav.history.findIndex((entry) => entry.url === '#/frontal/fz');
  assert.equal(nav.openRecent(index), true);
  assert.deepEqual(segments(nav), ['Headset montage', 'Frontal region', 'Electrode Fz']);
  assert.equal(nav.openRecent(0), false, 'the open page is not reopened');
  assert.equal(nav.openRecent(9), false);
});

test('history entries are copies, so later moves do not change them', () => {
  const nav = new NeurotechInterfaceBreadcrumbNav();
  nav.pushRoute('Temporal region', '#/temporal');
  const saved = nav.history[0].trail;
  nav.pushRoute('Electrode T7', '#/temporal/t7');
  assert.deepEqual(saved.map((crumb) => crumb.url), ['#/', '#/temporal']);
});

test('restoreTrail rebuilds a deep link and records only the final page', () => {
  const nav = new NeurotechInterfaceBreadcrumbNav();
  const depth = nav.restoreTrail([
    { segment: 'Parietal region', url: '#/parietal' },
    { segment: '', url: '#/broken' },
    { segment: 'Electrode P4', url: '#/parietal/p4' },
  ]);
  assert.equal(depth, 2);
  assert.deepEqual(segments(nav), ['Headset montage', 'Parietal region', 'Electrode P4']);
  assert.deepEqual(nav.history.map((entry) => entry.url), ['#/parietal/p4', '#/']);
  assert.equal(nav.restoreTrail('nope'), 0);
});

// Just enough of a DOM for renderTrail.
function fakeElement(tag) {
  const el = {
    tag,
    children: [],
    attrs: {},
    listeners: {},
    textContent: '',
    className: '',
    href: '',
    classList: { add: (name) => { el.className = `${el.className} ${name}`.trim(); } },
    setAttribute: (key, value) => { el.attrs[key] = String(value); },
    getAttribute: (key) => el.attrs[key] ?? null,
    append: (...nodes) => { el.children.push(...nodes); },
    replaceChildren: (...nodes) => { el.children = nodes; },
    addEventListener: (type, fn) => { el.listeners[type] = fn; },
  };
  return el;
}
const fakeDoc = { createElement: fakeElement, createElementNS: (_ns, tag) => fakeElement(tag) };
const textOf = (el) => el.textContent + el.children.map((child) => (typeof child === 'object' ? textOf(child) : '')).join('');

test('renderTrail draws links, marks the current page and wires clicks to jumpTo', () => {
  const list = fakeElement('ol');
  list.ownerDocument = fakeDoc;
  const nav = new NeurotechInterfaceBreadcrumbNav({ list });
  assert.equal(new NeurotechInterfaceBreadcrumbNav().renderTrail(), 0, 'no list, nothing drawn');

  nav.pushRoute('Frontal region', '#/frontal');
  nav.pushRoute('Electrode F4', '#/frontal/f4');
  assert.equal(nav.renderTrail(), 3);

  const links = list.children.map((item) => item.children[0]);
  assert.deepEqual(links.map((link) => link.href), ['#/', '#/frontal', '#/frontal/f4']);
  assert.deepEqual(links.map(textOf), ['Headset montage', 'Frontal region', 'Electrode F4']);
  assert.equal(links[0].children[0].tag, 'svg', 'home crumb has an icon');
  assert.equal(links[0].children[0].attrs['aria-hidden'], 'true');
  assert.deepEqual(links.map((link) => link.getAttribute('aria-current')), [null, null, 'page']);
  assert.match(links[2].className, /nt-crumb-current/);

  let prevented = false;
  links[1].listeners.click({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(segments(nav), ['Headset montage', 'Frontal region']);
});

test('the montage tree has unique urls and every leaf is a band three levels down', () => {
  const montage = buildMontage();
  const nodes = indexMontage(montage);
  const walk = (node, depth, leaves = []) => {
    if (!node.children?.length) leaves.push({ node, depth });
    for (const child of node.children ?? []) walk(child, depth + 1, leaves);
    return leaves;
  };
  const leaves = walk(montage, 0);
  assert.equal(leaves.length, 15 * BANDS.length);
  assert.ok(leaves.every(({ node, depth }) => depth === 3 && node.kind === 'Band'));
  assert.equal(nodes.size, 1 + 5 + 15 + 15 * BANDS.length, 'no two nodes share a url');
  assert.equal(nodes.get('#/frontal/f3/alpha').about, '8 to 13 Hz. Grows during relaxed, eyes-closed rest and drops when you focus.');
  assert.match(montage.about, /^A 15 electrode layout/);
});

test('routesFor turns a hash into crumbs and stops at the first unknown part', () => {
  const nodes = indexMontage(buildMontage());
  assert.deepEqual(routesFor('#/central/c3/theta', nodes), [
    { segment: 'Central region', url: '#/central' },
    { segment: 'Electrode C3', url: '#/central/c3' },
    { segment: 'Theta band', url: '#/central/c3/theta' },
  ]);
  assert.deepEqual(routesFor('#/Occipital/O2', nodes).map((route) => route.url), ['#/occipital', '#/occipital/o2']);
  assert.deepEqual(routesFor('#/frontal/zz/alpha', nodes).map((route) => route.url), ['#/frontal']);
  assert.deepEqual(routesFor('', nodes), []);
  assert.deepEqual(routesFor(undefined, nodes), []);
});

test('sideOf follows the 10-20 naming rule', () => {
  assert.equal(sideOf('Fp1'), 'left');
  assert.equal(sideOf('T8'), 'right');
  assert.equal(sideOf('Cz'), 'midline');
});

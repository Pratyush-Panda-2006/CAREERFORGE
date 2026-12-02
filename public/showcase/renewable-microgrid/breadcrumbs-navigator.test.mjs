import test from 'node:test';
import assert from 'node:assert/strict';
import { RenewableMicrogridBreadcrumbNav, ASSET_TREE, indexTree, childUrl } from './breadcrumbs-navigator.js';

// Just enough DOM for renderTrail().
class FakeEl {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.attrs = {};
    this.children = [];
    this.listeners = {};
    this.className = '';
    this.textContent = '';
    this.classList = { add: (c) => { this.className = `${this.className} ${c}`.trim(); } };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  append(...kids) { this.children.push(...kids); }
  replaceChildren(...kids) { this.children = kids; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  get text() { return this.textContent + this.children.map((c) => (c instanceof FakeEl ? c.text : '')).join(''); }
}
const fakeDoc = () => {
  const doc = {};
  doc.createElement = (tag) => new FakeEl(tag, doc);
  doc.createElementNS = (_ns, tag) => new FakeEl(tag, doc);
  return doc;
};

const crumbs = (nav) => nav.trail.map((c) => c.segment);

test('starts at the home crumb', () => {
  const nav = new RenewableMicrogridBreadcrumbNav();
  assert.deepEqual(nav.trail, [{ segment: 'Grid overview', url: '#/' }]);
  assert.equal(nav.depth, 0);
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(nav.history, []);
});

test('pushRoute adds levels and a known url jumps back instead of duplicating', () => {
  const changes = [];
  const nav = new RenewableMicrogridBreadcrumbNav({ onChange: (e) => changes.push(e.action) });
  nav.pushRoute('Storage', '#/storage');
  nav.pushRoute('Battery bank 1', '#/storage/battery-bank-1');
  nav.pushRoute('Thermal loop', '#/storage/battery-bank-1/thermal-loop');
  assert.deepEqual(crumbs(nav), ['Grid overview', 'Storage', 'Battery bank 1', 'Thermal loop']);
  assert.equal(nav.depth, 3);

  assert.equal(nav.pushRoute('Storage', '#/storage').url, '#/storage');
  assert.deepEqual(crumbs(nav), ['Grid overview', 'Storage']);
  nav.pushRoute('Storage', '#/storage');
  assert.deepEqual(changes, ['push', 'push', 'push', 'jump']);
});

test('pushRoute rejects a missing name or url', () => {
  const nav = new RenewableMicrogridBreadcrumbNav();
  assert.throws(() => nav.pushRoute('   ', '#/x'), TypeError);
  assert.throws(() => nav.pushRoute('Storage'), TypeError);
  assert.throws(() => nav.pushRoute(null, '#/x'), TypeError);
  assert.equal(nav.trail.length, 1);
});

test('popRoute goes up one level and returns the page it left', () => {
  const nav = new RenewableMicrogridBreadcrumbNav();
  nav.pushRoute('Generation', '#/generation');
  nav.pushRoute('Solar array A', '#/generation/solar-array-a');
  assert.deepEqual(nav.popRoute(), { segment: 'Solar array A', url: '#/generation/solar-array-a' });
  assert.equal(nav.current.segment, 'Generation');
  nav.popRoute();
  assert.equal(nav.popRoute(), null);
});

test('history keeps newest first, once per page, with a cap', () => {
  const nav = new RenewableMicrogridBreadcrumbNav({ historyLimit: 3 });
  nav.pushRoute('Storage', '#/storage');
  nav.pushRoute('Battery bank 2', '#/storage/battery-bank-2');
  nav.popRoute();
  nav.pushRoute('Battery bank 1', '#/storage/battery-bank-1');
  nav.pushRoute('Cell modules', '#/storage/battery-bank-1/cell-modules');
  assert.deepEqual(nav.history.map((h) => h.segment), ['Cell modules', 'Battery bank 1', 'Storage']);
  assert.deepEqual(nav.history[0].trail.map((c) => c.segment), ['Grid overview', 'Storage', 'Battery bank 1', 'Cell modules']);
  nav.clearHistory();
  assert.deepEqual(nav.history, []);
});

test('restoreTrail puts back a saved trail and refuses one without the home crumb', () => {
  const nav = new RenewableMicrogridBreadcrumbNav();
  const saved = indexTree(ASSET_TREE).get('#/distribution/feeder-north/substation-n1').trail;
  assert.equal(nav.restoreTrail(saved), true);
  assert.deepEqual(crumbs(nav), ['Grid overview', 'Distribution', 'Feeder North', 'Substation N1']);
  assert.equal(nav.restoreTrail([{ segment: 'Storage', url: '#/storage' }]), false);
  assert.equal(nav.restoreTrail([]), false);
  assert.equal(nav.depth, 3);
});

test('renderTrail returns the model and marks only the last crumb as the current page', () => {
  const nav = new RenewableMicrogridBreadcrumbNav();
  nav.pushRoute('Generation', '#/generation');
  nav.pushRoute('Wind turbine 2', '#/generation/wind-turbine-2');
  const model = nav.renderTrail();
  assert.deepEqual(model.map((c) => [c.segment, c.isHome, c.isCurrent]), [
    ['Grid overview', true, false],
    ['Generation', false, false],
    ['Wind turbine 2', false, true],
  ]);

  const list = new FakeEl('ol', fakeDoc());
  nav.renderTrail(list);
  const [home, mid, last] = list.children.map((li) => li.children[0]);
  assert.equal(list.children.length, 3);
  assert.equal(home.tagName, 'A');
  assert.equal(home.getAttribute('href'), '#/');
  assert.equal(home.children[0].tagName, 'SVG');
  assert.equal(home.children[0].getAttribute('aria-hidden'), 'true');
  assert.equal(mid.getAttribute('aria-current'), null);
  assert.equal(last.tagName, 'SPAN');
  assert.equal(last.getAttribute('aria-current'), 'page');
  assert.equal(last.text, 'Wind turbine 2');

  // Clicking a parent crumb jumps back to it.
  let prevented = false;
  mid.listeners.click({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(crumbs(nav), ['Grid overview', 'Generation']);
});

test('indexTree gives every asset a unique url and a trail that starts at home', () => {
  const index = indexTree(ASSET_TREE);
  assert.equal(childUrl('#/', 'storage'), '#/storage');
  assert.equal(childUrl('#/storage', 'battery-bank-1'), '#/storage/battery-bank-1');
  assert.equal(index.size, 17);
  for (const [url, { trail }] of index) {
    assert.equal(trail[0].url, '#/');
    assert.equal(trail.at(-1).url, url);
  }
});

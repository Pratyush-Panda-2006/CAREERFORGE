import assert from 'node:assert/strict';
import { test } from 'node:test';
import { childUrl, HealthVitalityBreadcrumbNav, indexTree, RECORD_TREE } from './breadcrumbs-navigator.js';

// Just enough DOM for renderTrail().
class FakeNode {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.attributes = {};
    this.children = [];
    this.listeners = {};
    this.className = '';
    this.textContent = '';
    this.classList = { add: (name) => { this.className = `${this.className} ${name}`.trim(); } };
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  get text() { return this.textContent + this.children.map((child) => child.text).join(''); }
}
function fakeList() {
  const doc = {};
  doc.createElement = (tag) => new FakeNode(tag, doc);
  doc.createElementNS = (_ns, tag) => new FakeNode(tag, doc);
  return doc.createElement('ol');
}

const names = (nav) => nav.trail.map((crumb) => crumb.segment);
const walkToHbA1c = (nav) => {
  nav.pushRoute('Biomarkers', '#/biomarkers');
  nav.pushRoute('Metabolic panel', '#/biomarkers/metabolic-panel');
  nav.pushRoute('HbA1c', '#/biomarkers/metabolic-panel/hba1c');
};

test('starts on the dashboard with nothing to go back to', () => {
  const nav = new HealthVitalityBreadcrumbNav();
  assert.deepEqual(nav.trail, [{ segment: 'Dashboard', url: '#/' }]);
  assert.equal(nav.depth, 0);
  assert.equal(nav.popRoute(), null);
  assert.equal(nav.goBack(), false);
  assert.equal(nav.peekBack(), null);
  assert.deepEqual(nav.recentViews(), []);
});

test('pushRoute goes deeper, and a parent url cuts the trail back instead of repeating it', () => {
  const actions = [];
  const nav = new HealthVitalityBreadcrumbNav({ onChange: ({ action }) => actions.push(action) });
  walkToHbA1c(nav);
  assert.deepEqual(names(nav), ['Dashboard', 'Biomarkers', 'Metabolic panel', 'HbA1c']);
  assert.equal(nav.depth, 3);
  assert.equal(nav.pushRoute('Biomarkers', '#/biomarkers').url, '#/biomarkers');
  assert.deepEqual(names(nav), ['Dashboard', 'Biomarkers']);
  nav.pushRoute('Biomarkers', '#/biomarkers'); // already here, nothing happens
  assert.deepEqual(actions, ['push', 'push', 'push', 'jump']);
});

test('pushRoute needs a segment name and a url', () => {
  const nav = new HealthVitalityBreadcrumbNav();
  assert.throws(() => nav.pushRoute('  ', '#/sleep'), TypeError);
  assert.throws(() => nav.pushRoute('Sleep'), TypeError);
  assert.throws(() => nav.pushRoute(42, '#/sleep'), TypeError);
  assert.throws(() => nav.pushRoute('Sleep', '   '), TypeError);
  assert.equal(nav.pushRoute('  Sleep ', ' #/sleep ').segment, 'Sleep');
});

test('popRoute goes up one level and returns the crumb it left', () => {
  const nav = new HealthVitalityBreadcrumbNav();
  walkToHbA1c(nav);
  assert.deepEqual(nav.popRoute(), { segment: 'HbA1c', url: '#/biomarkers/metabolic-panel/hba1c' });
  assert.deepEqual(names(nav), ['Dashboard', 'Biomarkers', 'Metabolic panel']);
  nav.popRoute();
  nav.popRoute();
  assert.equal(nav.popRoute(), null);
  assert.equal(nav.depth, 0);
});

test('goBack returns to the previous view, which is not always the parent', () => {
  const nav = new HealthVitalityBreadcrumbNav();
  nav.pushRoute('Sleep', '#/sleep');
  nav.pushRoute('Sleep stages', '#/sleep/sleep-stages');
  nav.openTrail(indexTree(RECORD_TREE).get('#/activity/daily-steps').trail);
  assert.deepEqual(names(nav), ['Dashboard', 'Activity', 'Daily steps']);
  assert.equal(nav.peekBack().segment, 'Sleep stages');
  assert.equal(nav.goBack(), true);
  assert.deepEqual(names(nav), ['Dashboard', 'Sleep', 'Sleep stages']);
  nav.goBack();
  nav.goBack();
  assert.equal(nav.current.url, '#/');
  assert.equal(nav.goBack(), false);
});

test('recentViews lists each page once, newest first, without the current page', () => {
  const nav = new HealthVitalityBreadcrumbNav();
  nav.pushRoute('Sleep', '#/sleep');
  nav.pushRoute('Sleep stages', '#/sleep/sleep-stages');
  nav.pushRoute('Dashboard', '#/'); // home crumb clicked
  nav.pushRoute('Biomarkers', '#/biomarkers');
  nav.pushRoute('Inflammation', '#/biomarkers/inflammation');
  nav.popRoute(); // now on Biomarkers
  const views = nav.recentViews();
  assert.deepEqual(views.map((view) => view.segment), ['Inflammation', 'Dashboard', 'Sleep stages', 'Sleep']);
  assert.deepEqual(views[0].trail.map((crumb) => crumb.segment), ['Dashboard', 'Biomarkers', 'Inflammation']);
  assert.deepEqual(nav.recentViews(2).map((view) => view.segment), ['Inflammation', 'Dashboard']);
  nav.clearHistory();
  assert.deepEqual(nav.recentViews(), []);
  assert.equal(nav.goBack(), false);
});

test('the back stack keeps only the newest entries', () => {
  const nav = new HealthVitalityBreadcrumbNav({ historyLimit: 3 });
  ['sleep', 'activity', 'nutrition', 'biomarkers', 'sleep'].forEach((id) => {
    nav.pushRoute(id, `#/${id}`);
    nav.popRoute();
  });
  assert.equal(nav.backStack.length, 3);
});

test('openTrail only accepts a well formed trail that starts at home', () => {
  const nav = new HealthVitalityBreadcrumbNav();
  assert.equal(nav.openTrail([]), false);
  assert.equal(nav.openTrail('#/sleep'), false);
  assert.equal(nav.openTrail([{ segment: 'Sleep', url: '#/sleep' }]), false);
  assert.equal(nav.openTrail([{ segment: 'Dashboard', url: '#/' }, { segment: 'Sleep' }]), false);
  assert.equal(nav.openTrail([{ segment: 'Dashboard', url: '#/' }]), false, 'already there');
  const trail = [{ segment: 'Dashboard', url: '#/' }, { segment: 'Sleep', url: '#/sleep', extra: true }];
  assert.equal(nav.openTrail(trail), true);
  assert.deepEqual(nav.current, { segment: 'Sleep', url: '#/sleep' });
  trail[1].segment = 'changed later';
  assert.equal(nav.current.segment, 'Sleep', 'the trail is copied, not shared');
});

test('renderTrail builds links, a home icon and an aria-current pill for the last crumb', () => {
  const nav = new HealthVitalityBreadcrumbNav();
  nav.pushRoute('Sleep', '#/sleep');
  nav.pushRoute('Sleep stages', '#/sleep/sleep-stages');
  const list = fakeList();
  const model = nav.renderTrail(list);
  assert.deepEqual(model.map((crumb) => [crumb.segment, crumb.isHome, crumb.isCurrent]), [
    ['Dashboard', true, false], ['Sleep', false, false], ['Sleep stages', false, true],
  ]);
  const [home, sleep, stages] = list.children.map((li) => li.children[0]);
  assert.equal(home.tagName, 'A');
  assert.equal(home.getAttribute('href'), '#/');
  assert.equal(home.children[0].tagName, 'SVG');
  assert.equal(home.children[0].getAttribute('aria-hidden'), 'true');
  assert.equal(home.text, 'Dashboard');
  assert.equal(sleep.getAttribute('aria-current'), null);
  assert.equal(stages.tagName, 'SPAN');
  assert.equal(stages.getAttribute('aria-current'), 'page');
  assert.equal(stages.getAttribute('href'), null);

  let prevented = false;
  sleep.listeners.click({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(names(nav), ['Dashboard', 'Sleep']);
  assert.equal(nav.renderTrail().length, 2);
});

test('the record tree gives every section a url and a trail from the dashboard', () => {
  const index = indexTree(RECORD_TREE);
  assert.equal(childUrl('#/', 'sleep'), '#/sleep');
  assert.equal(childUrl('#/sleep', 'rem-sleep'), '#/sleep/rem-sleep');
  const deep = index.get('#/sleep/sleep-stages/deep-sleep');
  assert.equal(deep.node.name, 'Deep sleep');
  assert.deepEqual(deep.trail.map((crumb) => crumb.segment), ['Dashboard', 'Sleep', 'Sleep stages', 'Deep sleep']);
  assert.ok([...index.values()].every(({ trail }) => trail.length <= 4), 'never more than 3 levels below home');
  assert.equal(index.has('#/sleep/unknown'), false);
});

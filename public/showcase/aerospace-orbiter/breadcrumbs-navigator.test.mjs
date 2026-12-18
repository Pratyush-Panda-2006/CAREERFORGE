import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AerospaceOrbiterBreadcrumbNav,
  MISSION_TREE,
  findPath,
  pathUrl,
  safeUrl,
  slugsFromHash,
} from './breadcrumbs-navigator.js';

const labels = (nav) => nav.getCrumbs().map((crumb) => crumb.segment);

function deepNav(options = {}) {
  const nav = new AerospaceOrbiterBreadcrumbNav(null, options);
  nav.pushRoute('Missions', '#/missions');
  nav.pushRoute('Gateway Resupply 3', '#/missions/gateway-resupply-3');
  nav.pushRoute('Launch Vehicle', '#/missions/gateway-resupply-3/launch-vehicle');
  nav.pushRoute('First Stage', '#/missions/gateway-resupply-3/launch-vehicle/first-stage');
  return nav;
}

test('pushRoute builds the trail and marks only the last crumb as current', () => {
  const nav = deepNav();
  assert.deepEqual(labels(nav), ['Mission Control', 'Missions', 'Gateway Resupply 3', 'Launch Vehicle', 'First Stage']);
  assert.equal(nav.depth, 4);
  assert.deepEqual(nav.getCrumbs().map((crumb) => crumb.current), [false, false, false, false, true]);
  assert.equal(nav.current().url, '#/missions/gateway-resupply-3/launch-vehicle/first-stage');
});

test('pushRoute with a url already on the trail jumps back up instead of duplicating it', () => {
  const nav = deepNav();
  nav.pushRoute('Gateway Resupply 3', '#/missions/gateway-resupply-3');
  assert.deepEqual(labels(nav), ['Mission Control', 'Missions', 'Gateway Resupply 3']);
  nav.pushRoute('Home', '#/');
  assert.equal(nav.depth, 0);
});

test('pushRoute rejects empty labels and never keeps a script url', () => {
  const nav = new AerospaceOrbiterBreadcrumbNav();
  assert.throws(() => nav.pushRoute('   ', '#/x'), TypeError);
  nav.pushRoute('Bad link', 'javascript:alert(1)');
  assert.equal(nav.current().url, '#');
  assert.equal(safeUrl('//evil.example/x'), '#');
  assert.equal(safeUrl('data:text/html,hi'), '#');
  assert.equal(safeUrl('#/telemetry'), '#/telemetry');
  assert.equal(safeUrl('breadcrumbs-navigator.html'), 'breadcrumbs-navigator.html');
});

test('popRoute goes up one level and returns null at the top', () => {
  const nav = deepNav();
  assert.equal(nav.popRoute().segment, 'First Stage');
  assert.equal(nav.current().segment, 'Launch Vehicle');
  nav.popRoute();
  nav.popRoute();
  nav.popRoute();
  assert.equal(nav.depth, 0);
  assert.equal(nav.popRoute(), null);
  assert.equal(nav.current().segment, 'Mission Control');
});

test('goTo cuts the trail at a crumb and ignores out of range values', () => {
  const nav = deepNav();
  nav.goTo(9);
  nav.goTo(-1);
  nav.goTo('abc');
  assert.equal(nav.depth, 4);
  nav.goTo(2);
  assert.deepEqual(labels(nav), ['Mission Control', 'Missions', 'Gateway Resupply 3']);
  nav.goTo(0);
  assert.deepEqual(labels(nav), ['Mission Control']);
});

test('history keeps recent views newest first, without duplicates, capped', () => {
  const nav = deepNav({ maxHistory: 3 });
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['First Stage', 'Launch Vehicle', 'Gateway Resupply 3']);
  nav.goTo(1);
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Missions', 'First Stage', 'Launch Vehicle']);
  nav.openRecent(1);
  assert.equal(nav.current().segment, 'First Stage');
  assert.equal(nav.depth, 4);
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['First Stage', 'Missions', 'Launch Vehicle']);
  nav.clearHistory();
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['First Stage']);
});

test('history entries are copies, so later moves do not change them', () => {
  const nav = deepNav();
  const saved = nav.history[0].trail;
  nav.popRoute();
  assert.equal(saved.length, 4);
});

test('compact mode folds the middle of long trails until expanded', () => {
  const nav = deepNav();
  assert.equal(nav.renderTrail().length, 5);
  nav.setCompact(true);
  const folded = nav.renderTrail();
  assert.deepEqual(folded.map((crumb) => crumb.more ? `...${crumb.hidden}` : crumb.segment), ['Mission Control', '...2', 'Launch Vehicle', 'First Stage']);
  nav.expand();
  assert.equal(nav.renderTrail().length, 5);
  nav.popRoute();
  assert.equal(nav.expanded, false);
  nav.popRoute();
  assert.equal(nav.renderTrail().length, 3);
});

test('onNavigate reports the reason, the current crumb and the depth', () => {
  const calls = [];
  const nav = new AerospaceOrbiterBreadcrumbNav(null, { onNavigate: (info) => calls.push([info.reason, info.current.segment, info.depth]) });
  nav.pushRoute('Telemetry', '#/telemetry');
  nav.popRoute();
  nav.setTrail([{ segment: 'Ground Stations', url: '#/ground-stations' }, { segment: '', url: '#/x' }]);
  assert.deepEqual(calls, [['push', 'Telemetry', 1], ['pop', 'Mission Control', 0], ['restore', 'Ground Stations', 1]]);
});

test('tree helpers map hashes to nodes and back', () => {
  assert.deepEqual(slugsFromHash('#/missions/gateway-resupply-3'), ['missions', 'gateway-resupply-3']);
  assert.deepEqual(slugsFromHash(''), []);
  const path = findPath(MISSION_TREE, ['missions', 'gateway-resupply-3', 'launch-vehicle', 'first-stage', 'engine-bay']);
  assert.equal(path.at(-1).label, 'Engine Bay');
  assert.equal(findPath(MISSION_TREE, ['missions', 'nope']), null);
  assert.equal(pathUrl(['telemetry', 'thermal']), '#/telemetry/thermal');
});

test('getBreadcrumbSummary reports current trail depth and formatted path', () => {
  const nav = new AerospaceOrbiterBreadcrumbNav();
  nav.pushRoute('Section', '#section');
  const info = nav.getBreadcrumbSummary();
  assert.equal(info.depth, nav.trail.length);
  assert.ok(info.summary.includes('Section'));
});

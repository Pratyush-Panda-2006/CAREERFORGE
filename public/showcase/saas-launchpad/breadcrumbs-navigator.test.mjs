import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePath, SaasLaunchpadBreadcrumbNav } from './breadcrumbs-navigator.js';

const names = (nav) => nav.trail.map((crumb) => crumb.segment);
const urls = (entries) => entries.map((entry) => entry.url);

function deep() {
  const nav = new SaasLaunchpadBreadcrumbNav();
  nav.pushRoute('Workspaces', '#/workspaces');
  nav.pushRoute('Production', '#/workspaces/production');
  nav.pushRoute('Services', '#/workspaces/production/services');
  nav.pushRoute('inference-gateway', '#/workspaces/production/services/inference-gateway');
  return nav;
}

test('the trail starts at home', () => {
  const nav = new SaasLaunchpadBreadcrumbNav();
  assert.deepEqual(nav.trail, [{ segment: 'Home', url: '#/' }]);
  assert.equal(nav.current.url, '#/');
});

test('pushRoute adds a level and trims the name', () => {
  const nav = new SaasLaunchpadBreadcrumbNav();
  assert.deepEqual(nav.pushRoute('  Billing ', '#/billing'), { segment: 'Billing', url: '#/billing' });
  assert.deepEqual(names(nav), ['Home', 'Billing']);
});

test('pushRoute rejects an empty name or url', () => {
  const nav = new SaasLaunchpadBreadcrumbNav();
  assert.throws(() => nav.pushRoute('', '#/x'), TypeError);
  assert.throws(() => nav.pushRoute('X', '  '), TypeError);
  assert.throws(() => nav.pushRoute(null, null), TypeError);
  assert.equal(nav.trail.length, 1);
});

test('pushing a url already on the trail goes back to it instead of repeating it', () => {
  const nav = deep();
  nav.pushRoute('Production', '#/workspaces/production');
  assert.deepEqual(names(nav), ['Home', 'Workspaces', 'Production']);
});

test('popRoute goes up one level and stops at home', () => {
  const nav = new SaasLaunchpadBreadcrumbNav();
  nav.pushRoute('Settings', '#/settings');
  assert.deepEqual(nav.popRoute(), { segment: 'Settings', url: '#/settings' });
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(names(nav), ['Home']);
});

test('history keeps newest first, once each, up to the limit', () => {
  const nav = new SaasLaunchpadBreadcrumbNav({ historyLimit: 3 });
  nav.pushRoute('Billing', '#/billing');
  nav.popRoute();
  nav.pushRoute('Settings', '#/settings');
  nav.pushRoute('API keys', '#/settings/api-keys');
  assert.deepEqual(urls(nav.history), ['#/settings/api-keys', '#/settings', '#/']);
  assert.deepEqual(urls(nav.getRecent()), ['#/settings', '#/']);
});

test('navigateTo reuses the shared part of the trail and counts one visit', () => {
  const nav = deep();
  nav.navigateTo([
    { segment: 'Workspaces', url: '#/workspaces' },
    { segment: 'Staging', url: '#/workspaces/staging' },
  ]);
  assert.deepEqual(names(nav), ['Home', 'Workspaces', 'Staging']);
  // The pops on the way did not count as visits, so Workspaces did not jump to the front.
  assert.deepEqual(urls(nav.history), [
    '#/workspaces/staging',
    '#/workspaces/production/services/inference-gateway',
    '#/workspaces/production/services',
    '#/workspaces/production',
    '#/workspaces',
    '#/',
  ]);
  nav.navigateTo([]);
  assert.deepEqual(names(nav), ['Home']);
});

test('long trails fold the middle levels into one item until expanded', () => {
  const nav = deep();
  const items = nav.renderTrail();
  assert.deepEqual(items.map((i) => i.type), ['crumb', 'more', 'crumb', 'crumb']);
  assert.deepEqual(items[1].hidden.map((h) => h.segment), ['Workspaces', 'Production']);
  assert.equal(items.at(-1).current, true);
  assert.equal(items.filter((i) => i.current).length, 1);

  nav.expanded = true;
  assert.equal(nav.renderTrail().length, 5);
  nav.popRoute();
  assert.equal(nav.expanded, false);
  assert.equal(nav.renderTrail().length, 4);
  assert.ok(nav.renderTrail().every((i) => i.type === 'crumb'));
});

test('resolvePath maps a hash to crumbs and drops unknown parts', () => {
  assert.deepEqual(resolvePath('#/workspaces/production').crumbs, [
    { segment: 'Workspaces', url: '#/workspaces' },
    { segment: 'Production', url: '#/workspaces/production' },
  ]);
  assert.deepEqual(resolvePath('').crumbs, []);
  assert.deepEqual(resolvePath('#/').crumbs, []);
  const missing = resolvePath('#/billing/nope/deeper');
  assert.equal(missing.unknown, true);
  assert.deepEqual(missing.crumbs.map((c) => c.segment), ['Billing']);
  assert.equal(resolvePath('#/%E0%A4%A').unknown, true);
  assert.equal(resolvePath('#/toString').unknown, true);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CybersecuritySentinelBreadcrumbNav, KIND_TAGS } from './breadcrumbs-navigator.js';

const names = (nav) => nav.trail.map((crumb) => crumb.segment);

// Console > Incidents > INC-2048 > WS-FIN-114 > powershell.exe
function deepNav(options) {
  const nav = new CybersecuritySentinelBreadcrumbNav(options);
  nav.pushRoute('Incidents', '#/incidents');
  nav.pushRoute('INC-2048', '#/incidents/inc-2048', 'incident');
  nav.pushRoute('WS-FIN-114', '#/incidents/inc-2048/ws-fin-114', 'host');
  nav.pushRoute('powershell.exe', '#/incidents/inc-2048/ws-fin-114/pid-4312', 'process');
  return nav;
}

// Just enough of a DOM for renderTrail: elements with children, attributes and text.
function fakeList() {
  const make = (tag) => {
    const el = {
      tagName: tag.toUpperCase(), className: '', dataset: {}, attrs: {}, children: [], type: '',
      append(...kids) { this.children.push(...kids); },
      setAttribute(name, value) { this.attrs[name] = String(value); },
      getAttribute(name) { return this.attrs[name] ?? null; },
      replaceChildren(...kids) { this.children = kids; },
      get text() { return this.children.map((kid) => (typeof kid === 'string' ? kid : kid.text)).join('') + (this.ownText ?? ''); },
      set textContent(value) { this.ownText = String(value); this.children = []; },
    };
    el.ownerDocument = doc;
    return el;
  };
  const doc = { createElement: make };
  return make('ol');
}

test('starts at the console and pushRoute drills down one level at a time', () => {
  const nav = new CybersecuritySentinelBreadcrumbNav();
  assert.deepEqual(nav.trail, [{ segment: 'Console', url: '#/', kind: 'home' }]);
  const nav2 = deepNav();
  assert.deepEqual(names(nav2), ['Console', 'Incidents', 'INC-2048', 'WS-FIN-114', 'powershell.exe']);
  assert.equal(nav2.current.kind, 'process');
});

test('pushRoute rejects blank names, blank urls and script urls, and cuts back to a known url', () => {
  const nav = deepNav();
  assert.equal(nav.pushRoute('  ', '#/x'), null);
  assert.equal(nav.pushRoute('Hosts', ''), null);
  assert.equal(nav.pushRoute('Evil', 'javascript:alert(1)'), null);
  assert.equal(nav.pushRoute('Evil', ' DATA:text/html,hi'), null);
  assert.equal(nav.pushRoute(42, '#/n'), null);
  assert.equal(nav.trail.length, 5);

  assert.equal(nav.pushRoute('INC-2048', '#/incidents/inc-2048').segment, 'INC-2048');
  assert.deepEqual(names(nav), ['Console', 'Incidents', 'INC-2048']);
  assert.throws(() => new CybersecuritySentinelBreadcrumbNav({ home: { segment: 'Home', url: 'javascript:void 0' } }), TypeError);
});

test('popRoute goes up one level and stops at the console', () => {
  const nav = deepNav();
  assert.equal(nav.popRoute().segment, 'powershell.exe');
  assert.equal(nav.current.segment, 'WS-FIN-114');
  nav.popRoute();
  nav.popRoute();
  nav.popRoute();
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(names(nav), ['Console']);
});

test('popTo jumps back to a parent and reports how many levels were left', () => {
  const nav = deepNav();
  assert.equal(nav.popTo('#/incidents'), 3);
  assert.deepEqual(names(nav), ['Console', 'Incidents']);
  assert.equal(nav.popTo('#/incidents'), 0);
  assert.equal(nav.popTo('#/not-on-trail'), 0);
  assert.equal(nav.trail.length, 2);
});

test('replaceTrail switches branch, keeps the console first and drops bad entries', () => {
  const nav = deepNav();
  nav.replaceTrail([
    { segment: 'Console', url: '#/' },
    { segment: 'Assets', url: '#/assets' },
    null,
    { segment: 'Bad', url: 'javascript:1' },
    { segment: 'db-prod-02', url: '#/assets/servers/db-prod-02', kind: 'host' },
  ]);
  assert.deepEqual(names(nav), ['Console', 'Assets', 'db-prod-02']);
  nav.replaceTrail('not a list');
  assert.deepEqual(names(nav), ['Console']);
});

test('the history stack is newest first, one entry per node, capped, and keeps the path', () => {
  const nav = deepNav({ historySize: 3 });
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['powershell.exe', 'WS-FIN-114', 'INC-2048']);
  assert.deepEqual(nav.history[0].path.map((crumb) => crumb.segment), ['Console', 'Incidents', 'INC-2048', 'WS-FIN-114', 'powershell.exe']);

  nav.popTo('#/incidents/inc-2048');
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['INC-2048', 'powershell.exe', 'WS-FIN-114']);

  nav.clearHistory();
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['INC-2048']);
});

test('renderTrail collapses the middle of a long trail only in compact mode until expanded', () => {
  const nav = deepNav();
  const full = nav.renderTrail();
  assert.equal(full.length, 5);
  assert.deepEqual(full.map((item) => item.current), [false, false, false, false, true]);

  nav.setCompact(true);
  const short = nav.renderTrail();
  assert.deepEqual(short.map((item) => item.type === 'more' ? `more:${item.hidden}` : item.segment), ['Console', 'more:2', 'WS-FIN-114', 'powershell.exe']);

  assert.equal(nav.expand().length, 5);
  // Moving resets the expanded state, and a short trail is never collapsed.
  nav.pushRoute('10.0.4.22:445', '#/incidents/inc-2048/ws-fin-114/pid-4312/conn-445', 'connection');
  assert.equal(nav.renderTrail()[1].hidden, 3);
  nav.popTo('#/incidents');
  assert.equal(nav.renderTrail().length, 2);
});

test('renderTrail draws links for parents, aria-current on the last crumb and type tags', () => {
  const list = fakeList();
  const nav = deepNav({ list });
  nav.renderTrail();
  const items = list.children;
  assert.equal(items.length, 5);
  const [home, , incident, , current] = items.map((li) => li.children[0]);
  assert.equal(home.tagName, 'A');
  assert.equal(home.getAttribute('href'), '#/');
  assert.equal(home.children[0].className, 'home-icon');
  assert.equal(home.children[0].getAttribute('aria-hidden'), 'true');
  assert.equal(incident.text, `${KIND_TAGS.incident} INC-2048`);
  assert.equal(current.tagName, 'SPAN');
  assert.equal(current.getAttribute('aria-current'), 'page');
  assert.equal(current.getAttribute('href'), null);
  assert.equal(items.filter((li) => li.children[0].getAttribute('aria-current') === 'page').length, 1);

  nav.setCompact(true);
  const more = list.children[1].children[0];
  assert.equal(more.tagName, 'BUTTON');
  assert.equal(more.getAttribute('aria-label'), 'Show 2 hidden levels');
});

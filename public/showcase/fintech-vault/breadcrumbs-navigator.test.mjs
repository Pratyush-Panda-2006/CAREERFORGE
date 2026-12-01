import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FintechVaultBreadcrumbNav } from './breadcrumbs-navigator.js';

const segments = (nav) => nav.trail.map((crumb) => crumb.segment);

function build() {
  const nav = new FintechVaultBreadcrumbNav();
  nav.pushRoute('Accounts', '#/accounts');
  nav.pushRoute('Everyday checking', '#/accounts/checking');
  nav.pushRoute('Statements', '#/accounts/checking/statements');
  return nav;
}

test('starts at home and pushRoute adds levels', () => {
  const nav = new FintechVaultBreadcrumbNav();
  assert.deepEqual(nav.trail, [{ segment: 'Home', url: '#/' }]);
  assert.deepEqual(build().current, { segment: 'Statements', url: '#/accounts/checking/statements' });
  assert.deepEqual(segments(build()), ['Home', 'Accounts', 'Everyday checking', 'Statements']);
});

test('pushRoute ignores blank input and jumps back to a crumb already on the trail', () => {
  const nav = build();
  assert.equal(nav.pushRoute('   ', '#/x'), null);
  assert.equal(nav.pushRoute('Cards', ''), null);
  assert.equal(nav.trail.length, 4);
  assert.deepEqual(nav.pushRoute('Accounts', '#/accounts'), { segment: 'Accounts', url: '#/accounts' });
  assert.deepEqual(segments(nav), ['Home', 'Accounts']);
});

test('popRoute goes up one level and stops at home', () => {
  const nav = build();
  assert.equal(nav.popRoute().segment, 'Statements');
  assert.equal(nav.current.segment, 'Everyday checking');
  nav.popRoute();
  nav.popRoute();
  assert.equal(nav.popRoute(), null);
  assert.deepEqual(segments(nav), ['Home']);
});

test('restore swaps the branch but always keeps home first', () => {
  const nav = build();
  nav.restore([{ segment: 'Home', url: '#/' }, { segment: 'Cards', url: '#/cards' }, { segment: 'Virtual card', url: '#/cards/virtual' }, null]);
  assert.deepEqual(segments(nav), ['Home', 'Cards', 'Virtual card']);
  nav.restore('nonsense');
  assert.deepEqual(segments(nav), ['Home']);
});

test('history lists recent pages newest first, once each, with their trail', () => {
  const nav = new FintechVaultBreadcrumbNav({ historyLimit: 3 });
  nav.pushRoute('Investments', '#/investments');
  nav.pushRoute('DCA plans', '#/investments/dca');
  nav.popRoute();
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Investments', 'DCA plans', 'Home']);
  nav.pushRoute('Growth simulator', '#/investments/growth');
  assert.deepEqual(nav.history.map((entry) => entry.segment), ['Growth simulator', 'Investments', 'DCA plans']);
  assert.deepEqual(nav.history[0].trail.map((crumb) => crumb.segment), ['Home', 'Investments', 'Growth simulator']);
  // The stored trail is a copy, so later moves do not change it.
  nav.popRoute();
  assert.equal(nav.history[1].trail.length, 3);
});

// Just enough of a DOM for renderTrail.
function fakeDocument() {
  const doc = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        ownerDocument: doc,
        attributes: {},
        children: [],
        className: '',
        setAttribute(name, value) { this.attributes[name] = String(value); },
        append(...nodes) { this.children.push(...nodes); },
        replaceChildren(...nodes) { this.children = nodes; },
        get text() { return this.children.map((child) => (typeof child === 'string' ? child : child.text)).join(''); },
      };
    },
  };
  return doc;
}

test('renderTrail draws links for parents and marks only the current page', () => {
  const list = fakeDocument().createElement('ol');
  const nav = build();
  assert.equal(nav.renderTrail(list), 4);
  const nodes = list.children.map((item) => item.children[0]);
  assert.deepEqual(nodes.map((node) => node.tagName), ['A', 'A', 'A', 'SPAN']);
  assert.deepEqual(nodes.map((node) => node.text), ['Home', 'Accounts', 'Everyday checking', 'Statements']);
  assert.equal(nodes[1].attributes.href, '#/accounts');
  assert.equal(nodes[3].attributes['aria-current'], 'page');
  assert.ok(nodes.slice(0, 3).every((node) => !('aria-current' in node.attributes)));
  assert.equal(nodes[0].children[0].attributes['aria-hidden'], 'true');

  nav.popRoute();
  nav.renderTrail(list);
  assert.equal(list.children.length, 3);
  assert.equal(list.children[2].children[0].attributes['aria-current'], 'page');
});

test('renderTrail never parses segment text as HTML', () => {
  const list = fakeDocument().createElement('ol');
  const nav = new FintechVaultBreadcrumbNav();
  nav.pushRoute('<img src=x onerror=alert(1)>', '#/x');
  nav.renderTrail(list);
  assert.equal(list.children[1].children[0].children[0], '<img src=x onerror=alert(1)>');
});

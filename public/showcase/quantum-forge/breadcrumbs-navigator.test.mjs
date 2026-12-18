import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumForgeBreadcrumbNav, chainFor, parentPath } from './breadcrumbs-navigator.js';

// Just enough DOM for renderTrail: elements with attributes, children and text.
function fakeDocument() {
  const doc = {};
  const make = (tag) => ({
    tagName: tag.toUpperCase(),
    ownerDocument: doc,
    attributes: {},
    children: [],
    className: '',
    href: '',
    _text: '',
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] ?? null; },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = [...nodes]; },
    set textContent(value) { this._text = value; this.children = []; },
    get textContent() { return this._text + this.children.map((c) => c.textContent ?? '').join(''); },
  });
  doc.createElement = make;
  doc.createElementNS = (_ns, tag) => make(tag);
  return doc;
}

const crumbs = (nav) => nav.trail.map((c) => c.segment);

test('starts at home with an empty history', () => {
  const nav = new QuantumForgeBreadcrumbNav();
  assert.deepEqual(nav.trail, [{ segment: 'Quantum Forge', url: '#/' }]);
  assert.equal(nav.depth, 0);
  assert.deepEqual(nav.history, []);
});

test('pushRoute adds levels and records each view newest first', () => {
  const seen = [];
  const nav = new QuantumForgeBreadcrumbNav({ onChange: (page) => seen.push(page.segment) });
  assert.equal(nav.pushRoute('Algorithms', '#/algorithms'), true);
  assert.equal(nav.pushRoute('  Grover search ', '#/algorithms/grover'), true);
  assert.deepEqual(crumbs(nav), ['Quantum Forge', 'Algorithms', 'Grover search']);
  assert.equal(nav.depth, 2);
  assert.deepEqual(nav.history.map((h) => h.segment), ['Grover search', 'Algorithms']);
  assert.deepEqual(seen, ['Algorithms', 'Grover search']);
});

test('pushRoute rejects blanks and ignores the page you are already on', () => {
  const nav = new QuantumForgeBreadcrumbNav();
  assert.equal(nav.pushRoute('', '#/x'), false);
  assert.equal(nav.pushRoute('Gates', ''), false);
  assert.equal(nav.pushRoute(null, undefined), false);
  nav.pushRoute('Gates', '#/gates');
  assert.equal(nav.pushRoute('Gates', '#/gates'), false);
  assert.equal(nav.depth, 1);
});

test('pushRoute to a url already on the trail jumps back instead of looping', () => {
  const nav = new QuantumForgeBreadcrumbNav();
  nav.pushRoute('Algorithms', '#/algorithms');
  nav.pushRoute('Grover search', '#/algorithms/grover');
  nav.pushRoute('Oracle', '#/algorithms/grover/oracle');
  assert.equal(nav.pushRoute('Algorithms', '#/algorithms'), true);
  assert.deepEqual(crumbs(nav), ['Quantum Forge', 'Algorithms']);
});

test('popRoute goes up one level and stops at home', () => {
  const nav = new QuantumForgeBreadcrumbNav();
  nav.pushRoute('Gates', '#/gates');
  nav.pushRoute('CNOT', '#/gates/cnot');
  assert.deepEqual(nav.popRoute(), { segment: 'CNOT', url: '#/gates/cnot' });
  assert.deepEqual(crumbs(nav), ['Quantum Forge', 'Gates']);
  assert.equal(nav.history[0].segment, 'Gates', 'going up counts as viewing the parent');
  nav.popRoute();
  assert.equal(nav.popRoute(), null);
  assert.equal(nav.depth, 0);
});

test('history keeps each page once and respects the limit', () => {
  const nav = new QuantumForgeBreadcrumbNav({ historyLimit: 3 });
  nav.pushRoute('Gates', '#/gates');
  nav.pushRoute('Hadamard', '#/gates/hadamard');
  nav.popRoute();
  nav.pushRoute('Pauli-X', '#/gates/pauli-x');
  nav.popRoute();
  assert.deepEqual(nav.history.map((h) => h.segment), ['Gates', 'Pauli-X', 'Hadamard']);
});

test('goTo jumps across branches and only records the target', () => {
  const nav = new QuantumForgeBreadcrumbNav();
  const to = (...paths) => paths.map((p) => ({ segment: p === '/' ? 'Quantum Forge' : p.split('/').pop(), url: `#${p}` }));
  assert.equal(nav.goTo(to('/', '/algorithms', '/algorithms/grover', '/algorithms/grover/oracle')), true);
  assert.equal(nav.goTo(to('/', '/gates', '/gates/cnot')), true);
  assert.deepEqual(nav.trail.map((c) => c.url), ['#/', '#/gates', '#/gates/cnot']);
  assert.deepEqual(nav.history.map((h) => h.url), ['#/gates/cnot', '#/algorithms/grover/oracle']);
  assert.equal(nav.goTo(to('/', '/gates', '/gates/cnot')), false, 'already there');
  assert.equal(nav.goTo([{ segment: 'Elsewhere', url: '#/x' }]), false, 'must start at home');
});

test('renderTrail draws a home icon link, plain crumbs and aria-current on the last one', () => {
  const doc = fakeDocument();
  const list = doc.createElement('ol');
  const nav = new QuantumForgeBreadcrumbNav({ list });
  nav.pushRoute('Circuits', '#/circuits');
  nav.pushRoute('Bell pair', '#/circuits/bell-pair');
  assert.equal(nav.renderTrail(), 3);
  const links = list.children.map((li) => li.children[0]);
  assert.deepEqual(links.map((a) => a.href), ['#/', '#/circuits', '#/circuits/bell-pair']);
  assert.equal(links[0].className, 'crumb-home');
  assert.equal(links[0].children[0].tagName, 'SVG');
  assert.equal(links[0].children[0].getAttribute('aria-hidden'), 'true');
  assert.equal(links[0].textContent, 'Quantum Forge', 'the home link keeps a text name');
  assert.deepEqual(links.map((a) => a.getAttribute('aria-current')), [null, null, 'page']);
  assert.equal(links[2].className, 'crumb-current');
});

test('renderTrail marks home as current when it is the only crumb, and needs a list', () => {
  const doc = fakeDocument();
  const list = doc.createElement('ol');
  const nav = new QuantumForgeBreadcrumbNav();
  assert.equal(nav.renderTrail(), 0, 'no list given');
  nav.renderTrail(list);
  assert.equal(list.children[0].children[0].className, 'crumb-home crumb-current');
  assert.equal(list.children[0].children[0].getAttribute('aria-current'), 'page');
});

test('chainFor and parentPath turn a hash into the list of parent paths', () => {
  assert.equal(parentPath('/'), null);
  assert.equal(parentPath('/gates'), '/');
  assert.equal(parentPath('/algorithms/grover/oracle'), '/algorithms/grover');
  assert.deepEqual(chainFor('#/algorithms/grover/oracle'), ['/', '/algorithms', '/algorithms/grover', '/algorithms/grover/oracle']);
  assert.deepEqual(chainFor('#/gates/'), ['/', '/gates']);
  assert.deepEqual(chainFor('#/no-such-page'), ['/']);
  assert.deepEqual(chainFor(''), ['/']);
});

test('getBreadcrumbSummary reports current trail depth and formatted path', () => {
  const nav = new QuantumForgeBreadcrumbNav();
  nav.pushRoute('Section', '#section');
  const info = nav.getBreadcrumbSummary();
  assert.equal(info.depth, nav.trail.length);
  assert.ok(info.summary.includes('Section'));
});

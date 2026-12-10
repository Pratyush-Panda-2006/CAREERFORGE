import test from 'node:test';
import assert from 'node:assert/strict';
import { AgritechPrecisionFarmingAccordion, toggleInSet, nextIndex, normalizeMode } from './accordion-faq.js';

function fakeEl(extra = {}) {
  const attrs = {};
  const listeners = {};
  return {
    attrs, listeners, textContent: '', focused: false, checked: false,
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => attrs[k] ?? null,
    addEventListener: (t, h) => { (listeners[t] ||= []).push(h); },
    removeEventListener: (t, h) => { listeners[t] = (listeners[t] || []).filter((x) => x !== h); },
    focus() { this.focused = true; },
    fire(type, event = {}) { (listeners[type] || []).forEach((h) => h({ target: this, ...event })); },
    ...extra
  };
}

function build(count = 4, mode) {
  const items = Array.from({ length: count }, () => fakeEl());
  const headers = items.map((item) => fakeEl({ closest: () => item }));
  headers.forEach((h) => h.setAttribute('aria-expanded', 'false'));
  const els = {
    '[data-acc-mode-toggle]': fakeEl(),
    '[data-acc-status]': fakeEl(),
    '[data-acc-action="expand"]': fakeEl(),
    '[data-acc-action="collapse"]': fakeEl()
  };
  const root = fakeEl({
    querySelector: (sel) => els[sel] || null,
    querySelectorAll: (sel) => (sel === '[data-acc-header]' ? headers : [])
  });
  if (mode) root.setAttribute('data-acc-mode', mode);
  const acc = new AgritechPrecisionFarmingAccordion(root);
  return { root, items, headers, els, acc };
}

test('normalizeMode defaults to single', () => {
  assert.equal(normalizeMode('multi'), 'multi');
  assert.equal(normalizeMode('single'), 'single');
  assert.equal(normalizeMode('both'), 'single');
  assert.equal(normalizeMode(undefined), 'single');
});

test('toggleInSet keeps one item open in single mode', () => {
  let open = toggleInSet(new Set(), 1, 'single');
  assert.deepEqual([...open], [1]);
  open = toggleInSet(open, 2, 'single');
  assert.deepEqual([...open], [2]);
  open = toggleInSet(open, 2, 'single');
  assert.deepEqual([...open], []);
});

test('toggleInSet allows several items in multi mode and does not mutate', () => {
  const start = new Set([0]);
  const open = toggleInSet(start, 3, 'multi');
  assert.deepEqual([...open].sort(), [0, 3]);
  assert.deepEqual([...start], [0]);
});

test('nextIndex wraps and handles Home/End', () => {
  assert.equal(nextIndex(0, 'ArrowDown', 4), 1);
  assert.equal(nextIndex(3, 'ArrowDown', 4), 0);
  assert.equal(nextIndex(0, 'ArrowUp', 4), 3);
  assert.equal(nextIndex(2, 'Home', 4), 0);
  assert.equal(nextIndex(1, 'End', 4), 3);
  assert.equal(nextIndex(1, 'Enter', 4), null);
  assert.equal(nextIndex(0, 'ArrowDown', 0), null);
});

test('toggleItem updates aria-expanded and data-open', () => {
  const { items, headers, acc } = build();
  assert.equal(acc.toggleItem(1), true);
  assert.equal(headers[1].attrs['aria-expanded'], 'true');
  assert.equal(items[1].attrs['data-open'], 'true');
  assert.equal(acc.toggleItem(2), true);
  assert.equal(headers[1].attrs['aria-expanded'], 'false', 'single mode closes the other item');
  assert.equal(acc.toggleItem(2), false);
  assert.equal(acc.toggleItem(99), false);
  assert.equal(acc.toggleItem('x'), false);
});

test('multi mode keeps several items open', () => {
  const { headers, acc } = build(3, 'multi');
  acc.toggleItem(0);
  acc.toggleItem(2);
  assert.deepEqual(headers.map((h) => h.attrs['aria-expanded']), ['true', 'false', 'true']);
});

test('expandAll switches to multi mode; collapseAll closes everything', () => {
  const { els, headers, acc } = build();
  assert.equal(acc.expandAll(), 4);
  assert.equal(acc.mode, 'multi');
  assert.equal(els['[data-acc-mode-toggle]'].checked, true);
  assert.ok(headers.every((h) => h.attrs['aria-expanded'] === 'true'));
  assert.equal(els['[data-acc-status]'].textContent, 'All answers expanded');
  assert.equal(acc.collapseAll(), 0);
  assert.ok(headers.every((h) => h.attrs['aria-expanded'] === 'false'));
});

test('switching back to single mode keeps only the first open item', () => {
  const { acc } = build();
  acc.expandAll();
  acc.setMode('single');
  assert.deepEqual([...acc.open], [0]);
});

test('handleKeyNavigation moves focus between headers', () => {
  const { headers, acc } = build();
  let prevented = false;
  const result = acc.handleKeyNavigation({ key: 'ArrowUp', target: headers[0], preventDefault: () => { prevented = true; } });
  assert.equal(result, 3);
  assert.equal(headers[3].focused, true);
  assert.equal(prevented, true);
  assert.equal(acc.handleKeyNavigation({ key: 'Tab', target: headers[0] }), null);
  assert.equal(acc.handleKeyNavigation({ key: 'ArrowDown', target: {} }), null);
});

test('bind wires header clicks, keys, toolbar buttons and the mode switch', () => {
  const { els, headers, acc } = build();
  acc.bind();
  headers[0].fire('click');
  assert.equal(acc.isOpen(0), true);
  headers[0].fire('keydown', { key: 'End', preventDefault() {} });
  assert.equal(headers[3].focused, true);
  els['[data-acc-mode-toggle]'].checked = true;
  els['[data-acc-mode-toggle]'].fire('change');
  assert.equal(acc.mode, 'multi');
  headers[1].fire('click');
  assert.equal(acc.open.size, 2);
  els['[data-acc-action="collapse"]'].fire('click');
  assert.equal(acc.open.size, 0);
  els['[data-acc-action="expand"]'].fire('click');
  assert.equal(acc.open.size, 4);
  acc.destroy();
  assert.equal(headers[0].listeners.click.length, 0);
});

test('works without a DOM root', () => {
  const acc = new AgritechPrecisionFarmingAccordion(null, { count: 3, mode: 'multi' });
  acc.toggleItem(0);
  acc.toggleItem(1);
  assert.deepEqual([...acc.open], [0, 1]);
  assert.equal(acc.expandAll(), 3);
  assert.equal(acc.handleKeyNavigation({ key: 'ArrowDown', target: null }), null);
});

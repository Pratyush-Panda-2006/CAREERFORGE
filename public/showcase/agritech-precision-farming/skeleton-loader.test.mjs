import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgritechPrecisionFarmingSkeletonLoader, normalizeDelay, normalizeItems, DEFAULT_ITEMS, DEFAULT_DELAY_MS, MAX_DELAY_MS
} from './skeleton-loader.js';

function fakeTimers() {
  let next = 1;
  const queue = new Map();
  return {
    queue,
    setTimeout: (fn, ms) => { const id = next++; queue.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { queue.delete(id); },
    runAll() { for (const [id, t] of [...queue]) { queue.delete(id); t.fn(); } }
  };
}

function fakeNode(tag) {
  const attrs = {};
  const listeners = {};
  return {
    tagName: tag.toUpperCase(), className: '', textContent: '', children: [], attrs, listeners,
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => attrs[k] ?? null,
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    addEventListener: (t, h) => { (listeners[t] ||= []).push(h); },
    removeEventListener: (t, h) => { listeners[t] = (listeners[t] || []).filter((x) => x !== h); },
    fire(type) { (listeners[type] || []).forEach((h) => h({})); }
  };
}

function build(options = {}) {
  const doc = { createElement: (tag) => fakeNode(tag) };
  const grid = fakeNode('ul');
  const status = fakeNode('p');
  const delay = Object.assign(fakeNode('select'), { value: '600' });
  const buttons = ['skeleton', 'loaded', 'fetch'].map((action) => {
    const b = fakeNode('button');
    b.setAttribute('data-sk-action', action);
    return b;
  });
  const root = fakeNode('section');
  root.querySelector = (sel) => ({ '[data-sk-grid]': grid, '[data-sk-status]': status, '[data-sk-delay]': delay }[sel] || null);
  root.querySelectorAll = (sel) => (sel === '[data-sk-action]' ? buttons : []);
  const timers = fakeTimers();
  const loader = new AgritechPrecisionFarmingSkeletonLoader(root, { document: doc, timers, ...options });
  return { root, grid, status, delay, buttons, timers, loader };
}

test('default items come from the page content and are frozen', () => {
  assert.equal(DEFAULT_ITEMS.length, 6);
  assert.ok(Object.isFrozen(DEFAULT_ITEMS));
  for (const item of DEFAULT_ITEMS) {
    assert.ok(item.title && item.meta && item.stat && item.body);
  }
});

test('normalizeDelay clamps and falls back', () => {
  assert.equal(normalizeDelay(undefined), DEFAULT_DELAY_MS);
  assert.equal(normalizeDelay('abc'), DEFAULT_DELAY_MS);
  assert.equal(normalizeDelay(-50), 0);
  assert.equal(normalizeDelay('600'), 600);
  assert.equal(normalizeDelay(10 ** 9), MAX_DELAY_MS);
});

test('normalizeItems trims fields and drops junk', () => {
  const out = normalizeItems([{ title: '  A ', meta: 1, stat: null, body: ' b ' }, null, { title: '   ' }, 'x']);
  assert.deepEqual(out, [{ title: 'A', meta: '1', stat: '', body: 'b' }]);
  assert.deepEqual(normalizeItems('nope'), []);
});

test('showSkeleton renders hidden placeholders and marks the grid busy', () => {
  const { root, grid, status, loader } = build();
  assert.equal(loader.showSkeleton(), 6);
  assert.equal(loader.state, 'loading');
  assert.equal(root.attrs['data-sk-state'], 'loading');
  assert.equal(grid.attrs['aria-busy'], 'true');
  assert.equal(grid.children.length, 6);
  assert.equal(grid.children[0].attrs['aria-hidden'], 'true');
  assert.match(grid.children[0].className, /sk-card--skeleton/);
  assert.equal(status.textContent, 'Loading 6 cards');
});

test('hydrateContent renders cards with text only', () => {
  const { grid, status, loader } = build();
  const items = loader.hydrateContent([{ title: '<b>Bold?</b>', meta: 'Tag', stat: '7', body: 'Body' }]);
  assert.equal(items.length, 1);
  assert.equal(loader.state, 'loaded');
  assert.equal(grid.attrs['aria-busy'], 'false');
  const [head, title, body] = grid.children[0].children;
  assert.equal(title.textContent, '<b>Bold?</b>', 'markup is shown as text, not parsed');
  assert.equal(head.children[0].textContent, 'Tag');
  assert.equal(body.textContent, 'Body');
  assert.equal(status.textContent, '1 cards loaded');
  loader.hydrateContent([]);
  assert.equal(status.textContent, 'Nothing to show');
});

test('simulateFetch shows the skeleton, then hydrates after the delay', async () => {
  const { grid, timers, loader } = build();
  const promise = loader.simulateFetch(900);
  assert.equal(loader.state, 'loading');
  assert.equal([...timers.queue.values()][0].ms, 900);
  timers.runAll();
  const items = await promise;
  assert.equal(items.length, 6);
  assert.equal(loader.state, 'loaded');
  assert.match(grid.children[0].className, /sk-card--loaded/);
});

test('a newer fetch supersedes the older one', async () => {
  const { timers, loader } = build();
  const first = loader.simulateFetch(500);
  const second = loader.simulateFetch(500);
  assert.equal(await first, null);
  assert.equal(timers.queue.size, 1, 'old timer was cleared');
  timers.runAll();
  assert.equal((await second).length, 6);
});

test('controls switch states and fetch with the chosen delay', async () => {
  const { buttons, timers, loader } = build();
  loader.bindControls();
  const [skeletonBtn, loadedBtn, fetchBtn] = buttons;
  loadedBtn.fire('click');
  assert.equal(loader.state, 'loaded');
  assert.equal(loadedBtn.attrs['aria-pressed'], 'true');
  skeletonBtn.fire('click');
  assert.equal(loader.state, 'loading');
  assert.equal(skeletonBtn.attrs['aria-pressed'], 'true');
  assert.equal(timers.queue.size, 0, 'holding the skeleton does not start a timer');
  fetchBtn.fire('click');
  assert.equal([...timers.queue.values()][0].ms, 600);
  loader.destroy();
  assert.equal(timers.queue.size, 0);
  assert.equal(fetchBtn.listeners.click.length, 0);
});

test('works without a DOM root', async () => {
  const timers = fakeTimers();
  const loader = new AgritechPrecisionFarmingSkeletonLoader(null, { timers, items: [{ title: 'Only', meta: 'm', stat: '1', body: 'b' }] });
  assert.equal(loader.showSkeleton(), 1);
  const promise = loader.simulateFetch(0);
  timers.runAll();
  assert.deepEqual(await promise, [{ title: 'Only', meta: 'm', stat: '1', body: 'b' }]);
});

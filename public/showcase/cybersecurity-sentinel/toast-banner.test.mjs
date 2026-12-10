import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CybersecuritySentinelToastManager, normalizeVariant, normalizeDuration, VARIANTS, DEFAULT_DURATION_MS,
  MIN_DURATION_MS, MAX_DURATION_MS, MAX_VISIBLE
} from './toast-banner.js';

function fakeTimers() {
  let next = 1;
  let clock = 0;
  const queue = new Map();
  return {
    queue,
    now: () => clock,
    setTimeout: (fn, ms) => { const id = next++; queue.set(id, { fn, at: clock + ms }); return id; },
    clearTimeout: (id) => { queue.delete(id); },
    advance(ms) {
      clock += ms;
      for (const [id, t] of [...queue].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at <= clock && queue.has(id)) { queue.delete(id); t.fn(); }
      }
    }
  };
}

function fakeNode(tag) {
  const attrs = {};
  const listeners = {};
  const styles = {};
  return {
    tagName: tag.toUpperCase(), className: '', textContent: '', id: '', type: '', children: [],
    attrs, listeners, styles, removed: false, value: '',
    style: { setProperty: (k, v) => { styles[k] = v; } },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => attrs[k] ?? null,
    append(...nodes) { this.children.push(...nodes); },
    remove() { this.removed = true; },
    addEventListener: (t, h) => { (listeners[t] ||= []).push(h); },
    removeEventListener: (t, h) => { listeners[t] = (listeners[t] || []).filter((x) => x !== h); },
    fire(type, event = {}) { (listeners[type] || []).forEach((h) => h(event)); }
  };
}

function build(options = {}) {
  const doc = { createElement: (tag) => fakeNode(tag) };
  const stack = fakeNode('div');
  const queueEl = fakeNode('span');
  const duration = Object.assign(fakeNode('select'), { value: '4000' });
  const clear = fakeNode('button');
  const buttons = VARIANTS.map((variant) => {
    const b = fakeNode('button');
    b.setAttribute('data-toast-variant', variant);
    b.setAttribute('data-toast-message', `${variant} message`);
    return b;
  });
  const root = fakeNode('section');
  root.querySelector = (sel) => ({
    '[data-toast-stack]': stack, '[data-toast-queue]': queueEl,
    '[data-toast-duration]': duration, '[data-toast-action="clear"]': clear
  }[sel] || null);
  root.querySelectorAll = (sel) => (sel === '[data-toast-variant]' ? buttons : []);
  const timers = fakeTimers();
  const manager = new CybersecuritySentinelToastManager(root, { document: doc, timers, ...options });
  return { root, stack, queueEl, duration, clear, buttons, timers, manager };
}

test('normalizeVariant falls back to info', () => {
  assert.equal(normalizeVariant('ERROR'), 'error');
  assert.equal(normalizeVariant('success'), 'success');
  assert.equal(normalizeVariant('loud'), 'info');
  assert.equal(normalizeVariant(undefined), 'info');
});

test('normalizeDuration clamps, keeps 0 as sticky', () => {
  assert.equal(normalizeDuration(0), 0);
  assert.equal(normalizeDuration(undefined), DEFAULT_DURATION_MS);
  assert.equal(normalizeDuration('abc'), DEFAULT_DURATION_MS);
  assert.equal(normalizeDuration(10), MIN_DURATION_MS);
  assert.equal(normalizeDuration(10 ** 7), MAX_DURATION_MS);
  assert.equal(normalizeDuration('3000'), 3000);
});

test('showToast renders an accessible toast with a countdown bar', () => {
  const { stack, manager } = build();
  const id = manager.showToast('Saved', 'success', 3000);
  assert.equal(id, 'toast-1');
  const el = stack.children[0];
  assert.equal(el.id, 'toast-1');
  assert.equal(el.attrs.role, 'status');
  assert.equal(el.styles['--tst-duration'], '3000ms');
  const [label, text, close, bar] = el.children;
  assert.equal(label.textContent, 'Success');
  assert.equal(text.textContent, 'Saved');
  assert.equal(close.attrs['aria-label'], 'Dismiss success notification');
  assert.equal(bar.className, 'tst-timer');
});

test('errors and warnings use role=alert', () => {
  const { stack, manager } = build();
  manager.showToast('Boom', 'error');
  manager.showToast('Careful', 'warning');
  assert.equal(stack.children[0].attrs.role, 'alert');
  assert.equal(stack.children[1].attrs.role, 'alert');
});

test('toasts auto-dismiss after their duration', () => {
  const { stack, timers, manager } = build();
  manager.showToast('Bye', 'info', 2000);
  timers.advance(1999);
  assert.equal(manager.getState().visible.length, 1);
  timers.advance(1);
  assert.equal(manager.getState().visible.length, 0);
  assert.equal(stack.children[0].attrs['data-leaving'], 'true');
  timers.advance(300);
  assert.equal(stack.children[0].removed, true, 'removed after the exit animation');
});

test('sticky toasts (0 ms) stay until dismissed', () => {
  const { stack, timers, manager } = build();
  const id = manager.showToast('Stay', 'error', 0);
  timers.advance(60000);
  assert.equal(manager.getState().visible.length, 1);
  assert.equal(stack.children[0].children.length, 3, 'no countdown bar');
  assert.equal(manager.dismissToast(id), true);
  assert.equal(manager.dismissToast(id), false);
});

test('extra toasts wait in a queue and slide in as others close', () => {
  const { queueEl, manager } = build();
  const ids = Array.from({ length: MAX_VISIBLE + 2 }, (_, i) => manager.showToast(`n${i}`, 'info', 5000));
  assert.equal(manager.getState().visible.length, MAX_VISIBLE);
  assert.equal(manager.getState().queued.length, 2);
  assert.equal(queueEl.textContent, '2 more waiting');
  manager.dismissToast(ids[0]);
  assert.deepEqual(manager.getState().visible.map((t) => t.message), ['n1', 'n2', 'n3']);
  assert.equal(queueEl.textContent, '1 more waiting');
  assert.equal(manager.dismissToast(ids[MAX_VISIBLE + 1]), true, 'queued toast can be dropped');
  assert.equal(queueEl.textContent, '');
});

test('clearAll removes visible and queued toasts', () => {
  const { timers, manager } = build();
  for (let i = 0; i < 5; i += 1) manager.showToast(`t${i}`, 'warning');
  assert.equal(manager.clearAll(), 5);
  assert.deepEqual(manager.getState(), { visible: [], queued: [] });
  timers.advance(10000);
  assert.equal(manager.getState().visible.length, 0, 'no queued toast reappears');
});

test('hover pauses the countdown and resumes with the time left', () => {
  const { stack, timers, manager } = build();
  manager.showToast('Pause me', 'info', 4000);
  const el = stack.children[0];
  timers.advance(1000);
  el.fire('mouseenter');
  assert.equal(el.attrs['data-paused'], 'true');
  timers.advance(10000);
  assert.equal(manager.getState().visible.length, 1, 'paused toast stays');
  el.fire('mouseleave');
  timers.advance(2999);
  assert.equal(manager.getState().visible.length, 1);
  timers.advance(1);
  assert.equal(manager.getState().visible.length, 0);
});

test('controls trigger each variant with the chosen duration; Escape closes the newest', () => {
  const { stack, clear, buttons, manager } = build();
  manager.bindControls();
  buttons.forEach((b) => b.fire('click'));
  const state = manager.getState();
  assert.deepEqual(state.visible.map((t) => t.variant), ['info', 'success', 'warning']);
  assert.deepEqual(state.queued.map((t) => t.variant), ['error']);
  assert.equal(stack.children[0].styles['--tst-duration'], '4000ms');
  stack.fire('keydown', { key: 'Escape' });
  assert.deepEqual(manager.getState().visible.map((t) => t.variant), ['info', 'success', 'error']);
  clear.fire('click');
  assert.equal(manager.getState().visible.length, 0);
  manager.destroy();
  assert.equal(buttons[0].listeners.click.length, 0);
});

test('works without a DOM root', () => {
  const timers = fakeTimers();
  const manager = new CybersecuritySentinelToastManager(null, { timers, maxVisible: 1 });
  const a = manager.showToast('', 'nope', 2000);
  manager.showToast('second', 'success');
  assert.deepEqual(manager.getState().visible, [{ id: a, variant: 'info', message: 'Notification' }]);
  timers.advance(2000);
  assert.equal(manager.getState().visible[0].message, 'second');
});
